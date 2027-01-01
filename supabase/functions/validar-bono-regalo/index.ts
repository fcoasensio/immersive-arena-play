import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { comprobarBono, normalizarCodigoBono, type BonoParaComprobar } from "../_shared/bonos-reglas.ts";
import { crearLimitador, ipDe } from "../_shared/bonos.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const limitado = crearLimitador(10);
const Schema = z.object({
  codigo: z.string().trim().min(1).max(40),
  actividad: z.enum(["laser_tag", "realidad_virtual"]),
  num_participantes: z.number().int().min(1).max(100),
});

// Pública: el formulario de reserva la usa para comprobar un código antes de enviar.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  if (limitado(ipDe(req))) return json({ valido: false, motivo: "Demasiados intentos. Espera un minuto y vuelve a probar." }, 429);

  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ valido: false, motivo: "Datos inválidos" }, 400);
  const codigo = normalizarCodigoBono(parsed.data.codigo);
  if (!codigo) return json({ valido: false, motivo: "El código no tiene el formato correcto (BR-XXXX-XXXX)." });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: bono, error } = await supabase
    .from("bonos_regalo")
    .select("id, estado, experiencia, importe, caduca_at, num_personas")
    .eq("codigo", codigo)
    .maybeSingle();
  if (error) return json({ valido: false, motivo: "No se pudo comprobar el bono. Inténtalo de nuevo." }, 500);

  const r = comprobarBono(bono as BonoParaComprobar | null, {
    actividad: parsed.data.actividad,
    numParticipantes: parsed.data.num_participantes,
  });
  if (r.ok === false) return json({ valido: false, motivo: r.motivo });

  const { count } = await supabase
    .from("reservas")
    .select("id", { count: "exact", head: true })
    .eq("bono_id", bono!.id)
    .neq("estado", "cancelada");
  if ((count ?? 0) > 0) return json({ valido: false, motivo: "Este bono ya está aplicado a otra reserva." });

  return json({
    valido: true,
    codigo,
    importe: Number(bono!.importe),
    num_personas: bono!.num_personas,
    experiencia: bono!.experiencia,
    sinAnticipo: r.sinAnticipo,
  });
});
