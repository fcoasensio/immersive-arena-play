import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { z } from "https://esm.sh/zod@3.23.8";
import { validarDocumentoEspanol, normalizarDocumento, normalizarNombre, provinciaDesdeCP } from "../_shared/validacion-es.ts";
import { comprobarBono, normalizarCodigoBono, type BonoParaComprobar } from "../_shared/bonos-reglas.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ── Rate limiting (in-memory, per IP) ────────────────────────────────
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 5;
const ipRequests = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = ipRequests.get(ip);
  if (!entry || now > entry.resetAt) {
    ipRequests.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count++;
  return entry.count > RATE_LIMIT_MAX;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of ipRequests) {
    if (now > entry.resetAt) ipRequests.delete(ip);
  }
}, 300_000);

// ── Recent reservations per IP (for sospecha score) ──────────────────
const recentByIp = new Map<string, number[]>();
function trackIpReservation(ip: string): number {
  const now = Date.now();
  const arr = (recentByIp.get(ip) || []).filter((t) => now - t < 600_000);
  arr.push(now);
  recentByIp.set(ip, arr);
  return arr.length;
}

// ── Helpers de validación ────────────────────────────────────────────
function hasRepeatedChars(s: string, n = 4): boolean {
  return new RegExp(`(.)\\1{${n - 1},}`, "i").test(s);
}

function isLikelyValidName(name: string): boolean {
  // Mínimo 2 palabras, cada palabra >=2 letras, con vocal, solo letras/espacios/guiones/apóstrofes
  const trimmed = name.trim();
  if (!/^[\p{L}\s'\-]+$/u.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  return words.every((w) => w.length >= 2 && /[aeiouáéíóúü]/i.test(w));
}

function looksSpanishPhone(tel: string): boolean {
  const t = tel.replace(/[\s-]/g, "");
  return /^(\+34)?[6-9]\d{8}$/.test(t);
}

async function dominioTieneMX(domain: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`,
      { headers: { accept: "application/dns-json" } }
    );
    if (!res.ok) return true; // ante fallo, no penalizar
    const json = await res.json();
    if (json.Status !== 0) return false;
    const answers = json.Answer || [];
    return answers.some((a: any) => a.type === 15);
  } catch {
    return true; // ante fallo de red, no penalizar
  }
}

// ── Input validation ─────────────────────────────────────────────────
const ReservationSchema = z.object({
  tipo_reserva: z.enum(["cumpleanos", "grupos", "despedida"]),
  actividad: z.enum(["laser_tag", "realidad_virtual", "combinada"]),
  nombre_completo: z.string().trim().min(2).max(200).transform(normalizarNombre),
  telefono: z.string().trim().min(6).max(20),
  email: z.string().trim().email().max(255),
  dni_cif: z.string().trim().min(5).max(20).transform(normalizarDocumento)
    .refine(validarDocumentoEspanol, "DNI/NIE/CIF no válido"),
  direccion: z.string().trim().min(3).max(300),
  codigo_postal: z.string().trim().refine((c) => provinciaDesdeCP(c) !== null, "Código postal no válido"),
  poblacion: z.string().trim().min(2).max(120),
  provincia: z.string().trim().max(80).optional(),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hora: z.string().regex(/^\d{2}:\d{2}$/),
  duracion: z.enum(["90", "150", "270"]).default("90"),
  num_participantes: z.number().int().min(1).max(100),
  nombre_menor: z.string().trim().max(200).nullable().optional(),
  edad_menor: z.number().int().min(1).max(17).nullable().optional(),
  tematica_invitacion: z.string().trim().max(500).nullable().optional(),
  notas: z.string().trim().max(2000).nullable().optional(),
  bono_codigo: z.string().trim().max(40).nullable().optional(),
});

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const headers = { ...corsHeaders, "Content-Type": "application/json" };

  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("cf-connecting-ip") ||
      "unknown";

    if (isRateLimited(ip)) {
      return new Response(
        JSON.stringify({ error: "Demasiadas solicitudes. Inténtelo de nuevo en un minuto." }),
        { status: 429, headers }
      );
    }

    const raw = await req.json();
    const parsed = ReservationSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: "Datos inválidos", details: parsed.error.flatten().fieldErrors }),
        { status: 400, headers }
      );
    }

    const data = parsed.data;

    // Validate date is in the future
    const reservationDate = new Date(data.fecha + "T00:00:00");
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (reservationDate < today) {
      return new Response(
        JSON.stringify({ error: "La fecha de reserva debe ser futura." }),
        { status: 400, headers }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // ── Calculate prices from packs ──────────────────────────────────
    let precioPorPersona = 18;
    const { data: packs } = await supabase.from("packs").select("nombre, precio").eq("activo", true);
    if (packs) {
      for (const p of packs) {
        const num = parseFloat((p.precio || "").replace(/[^0-9.,]/g, "").replace(",", "."));
        if (isNaN(num)) continue;
        const n = (p.nombre || "").toLowerCase();
        if (data.tipo_reserva === "cumpleanos" && (n.includes("cumpleaños") || n.includes("cumpleanos"))) {
          precioPorPersona = num; break;
        } else if (data.tipo_reserva === "despedida" && n.includes("despedida")) {
          precioPorPersona = num; break;
        } else if (data.tipo_reserva === "grupos" && !n.includes("cumpleaños") && !n.includes("cumpleanos") && !n.includes("despedida")) {
          precioPorPersona = num;
        }
      }
    }

    let recargo = 0;
    const fecha = new Date(data.fecha + "T00:00:00");
    const dow = fecha.getDay();
    if (dow === 0 || dow === 6) {
      recargo = 2;
    } else {
      const { data: festivo } = await supabase.from("festivos").select("id").eq("fecha", data.fecha).limit(1);
      if (festivo && festivo.length > 0) recargo = 2;
    }
    const { data: recargoConfig } = await supabase.from("configuracion").select("valor").eq("clave", "recargo_finde_festivo").single();
    if (recargoConfig && recargo > 0) {
      const rv = typeof recargoConfig.valor === "number" ? recargoConfig.valor : parseFloat(String(recargoConfig.valor));
      if (!isNaN(rv)) recargo = rv;
    }

    // ── Plazo de retención de la reserva sin Bizum ────────────────────
    let holdHoras = 5;
    const { data: holdConfig } = await supabase.from("configuracion").select("valor").eq("clave", "reserva_hold_horas").maybeSingle();
    if (holdConfig) {
      const hv = typeof holdConfig.valor === "number" ? holdConfig.valor : parseFloat(String(holdConfig.valor));
      if (!isNaN(hv) && hv > 0 && hv <= 168) holdHoras = hv;
    }
    const expiraAt = new Date(Date.now() + holdHoras * 60 * 60 * 1000).toISOString();

    const precioBase = precioPorPersona * data.num_participantes;
    const precioFinal = (precioPorPersona + recargo) * data.num_participantes;

    // ── Bono-regalo (opcional) ───────────────────────────────────────
    let bonoId: string | null = null;
    let bonoCodigo: string | null = null;
    let descuentoBono: number | null = null;
    let sinAnticipo = false;
    if (data.bono_codigo) {
      const bonoError = (motivo: string) =>
        new Response(JSON.stringify({ error: motivo, campo: "bono" }), { status: 400, headers });
      const codigo = normalizarCodigoBono(data.bono_codigo);
      if (!codigo) return bonoError("El código del bono no tiene el formato correcto (BR-XXXX-XXXX).");
      const { data: bono, error: bonoErr } = await supabase
        .from("bonos_regalo")
        .select("id, estado, experiencia, importe, caduca_at")
        .eq("codigo", codigo)
        .maybeSingle();
      if (bonoErr) {
        console.error("Error leyendo bono:", bonoErr);
        return new Response(JSON.stringify({ error: "No se pudo comprobar el bono." }), { status: 500, headers });
      }
      const r = comprobarBono(bono as BonoParaComprobar | null, {
        actividad: data.actividad,
        numParticipantes: data.num_participantes,
        precioFinal,
      });
      if (r.ok === false) return bonoError(r.motivo);
      const { count: enUso } = await supabase
        .from("reservas")
        .select("id", { count: "exact", head: true })
        .eq("bono_id", bono!.id)
        .neq("estado", "cancelada");
      if ((enUso ?? 0) > 0) return bonoError("Este bono ya está aplicado a otra reserva.");
      bonoId = bono!.id;
      bonoCodigo = codigo;
      descuentoBono = r.descuento;
      sinAnticipo = r.sinAnticipo;
    }

    // ── Cálculo del score de sospecha ───────────────────────────────
    const motivos: string[] = [];
    let score = 0;

    // Email: comprobar MX
    const emailDomain = data.email.split("@")[1] || "";
    const tieneMX = await dominioTieneMX(emailDomain);
    if (!tieneMX) {
      score += 40;
      motivos.push(`Dominio del email sin registros MX (${emailDomain})`);
    }

    // Nombre
    if (!isLikelyValidName(data.nombre_completo)) {
      score += 30;
      motivos.push("Nombre con formato improbable (caracteres no válidos, sin vocales o una sola palabra)");
    } else if (hasRepeatedChars(data.nombre_completo, 4)) {
      score += 30;
      motivos.push("Nombre con 4+ caracteres iguales seguidos");
    }

    // DNI: solo penalizar si el teléfono parece español

    // Repeticiones en otros campos
    const camposExtra: Array<[string, string]> = [
      ["dirección", data.direccion],
      ["DNI/CIF", data.dni_cif],
      ["notas", data.notas || ""],
    ];
    for (const [label, valor] of camposExtra) {
      if (valor && hasRepeatedChars(valor, 5)) {
        score += 15;
        motivos.push(`Campo "${label}" con 5+ caracteres iguales seguidos`);
      }
    }

    // Misma IP creando muchas reservas en poco tiempo
    const ipCount = trackIpReservation(ip);
    if (ipCount > 2) {
      score += 25;
      motivos.push(`Misma IP con ${ipCount} reservas en los últimos 10 min`);
    }

    const esSospechosa = score >= 50;
    // Con un bono de 50 € o más no se pide anticipo: la reserva espera la confirmación del administrador.
    const estadoFinal = esSospechosa ? "sospechosa" : sinAnticipo ? "pago_recibido" : "pendiente_pago";
    const expiraFinal = sinAnticipo ? null : expiraAt;

    const { data: inserted, error } = await supabase
      .from("reservas")
      .insert({
        tipo_reserva: data.tipo_reserva,
        actividad: data.actividad,
        nombre_completo: data.nombre_completo,
        telefono: data.telefono,
        email: data.email,
        dni_cif: data.dni_cif,
        direccion: data.direccion,
        codigo_postal: data.codigo_postal,
        poblacion: data.poblacion.toLocaleUpperCase("es-ES"),
        provincia: provinciaDesdeCP(data.codigo_postal),
        fecha: data.fecha,
        hora: data.hora,
        duracion: data.duracion,
        num_participantes: data.num_participantes,
        nombre_menor: data.nombre_menor || null,
        edad_menor: data.edad_menor || null,
        tematica_invitacion: data.tematica_invitacion || null,
        notas: data.notas || null,
        estado: estadoFinal,
        anticipo: sinAnticipo ? 0 : 50.0,
        bono_id: bonoId,
        descuento_bono: descuentoBono,
        precio_base: precioBase,
        precio_final: precioFinal,
        score_sospecha: score,
        motivos_sospecha: motivos,
        expira_at: expiraFinal,
      } as any)
      .select("id")
      .single();

    if (error?.code === "23505" && bonoId) {
      return new Response(
        JSON.stringify({ error: "Este bono ya está aplicado a otra reserva.", campo: "bono" }),
        { status: 400, headers }
      );
    }
    if (error) {
      console.error("Error inserting reservation:", error);
      return new Response(
        JSON.stringify({ error: "Error al crear la reserva." }),
        { status: 500, headers }
      );
    }

    // Si es sospechosa: aviso al admin (no enviar email al cliente ni crear evento en Calendar)
    if (esSospechosa) {
      try {
        await supabase.functions.invoke("send-suspicious-reservation-alert", {
          body: {
            reservaId: inserted.id,
            score,
            motivos,
            datos: {
              nombre_completo: data.nombre_completo,
              email: data.email,
              telefono: data.telefono,
              dni_cif: data.dni_cif,
              direccion: data.direccion,
              codigo_postal: data.codigo_postal,
              fecha: data.fecha,
              hora: data.hora,
              actividad: data.actividad,
              tipo_reserva: data.tipo_reserva,
              num_participantes: data.num_participantes,
              notas: data.notas || null,
            },
          },
        });
      } catch (e) {
        console.error("Error sending suspicious alert:", e);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        id: inserted.id,
        sospechosa: esSospechosa,
        score,
        motivos,
        expiraAt: esSospechosa ? null : expiraFinal,
        bono: bonoCodigo ? { codigo: bonoCodigo, descuento: descuentoBono, sinAnticipo } : null,
        holdHoras,
      }),
      { status: 200, headers }
    );
  } catch (err) {
    console.error("Unexpected error in create-reservation:", err);
    return new Response(
      JSON.stringify({ error: "Error interno del servidor." }),
      { status: 500, headers }
    );
  }
});
