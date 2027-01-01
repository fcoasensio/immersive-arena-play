import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { MAX_PERSONAS_BONO, generarCodigoBono, importeBono } from "../_shared/bonos-reglas.ts";
import {
  crearLimitador, enviarAvisoInterno, enviarInstruccionesPago, ipDe, referenciaBono, type BonoFila,
} from "../_shared/bonos.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const limitado = crearLimitador(5);

const Schema = z.object({
  experiencia: z.enum(["laser_tag", "realidad_virtual", "a_elegir"]),
  num_personas: z.number().int().min(1).max(MAX_PERSONAS_BONO),
  destinatario_nombre: z.string().trim().min(1).max(60),
  de_nombre: z.string().trim().min(1).max(60),
  dedicatoria: z.string().trim().max(180).optional().nullable(),
  comprador_nombre: z.string().trim().min(2).max(120),
  comprador_email: z.string().trim().toLowerCase().email().max(255),
  comprador_telefono: z.string().trim().min(9).max(20).regex(/^[+\d\s-]+$/),
  acepta_condiciones: z.literal(true),
  metodo_pago: z.enum(["tarjeta", "bizum"]).default("bizum"),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  if (limitado(ipDe(req))) return json({ error: "Demasiadas solicitudes. Inténtalo de nuevo en un minuto." }, 429);

  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: "Datos inválidos", details: parsed.error.flatten().fieldErrors }, 400);
  const d = parsed.data;

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let bono: BonoFila | null = null;
  for (let intento = 0; intento < 4 && !bono; intento++) {
    const codigo = generarCodigoBono(crypto.getRandomValues(new Uint8Array(8)));
    const token = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("");
    const { data, error } = await supabase
      .from("bonos_regalo")
      .insert({
        codigo,
        token,
        experiencia: d.experiencia,
        num_personas: d.num_personas,
        importe: importeBono(d.num_personas),
        destinatario_nombre: d.destinatario_nombre,
        de_nombre: d.de_nombre,
        dedicatoria: d.dedicatoria || null,
        comprador_nombre: d.comprador_nombre,
        comprador_email: d.comprador_email,
        comprador_telefono: d.comprador_telefono,
      })
      .select("*")
      .single();
    if (error && error.code !== "23505") {
      console.error("Error creando bono:", error);
      return json({ error: "No se pudo registrar el bono. Inténtalo de nuevo." }, 500);
    }
    if (data) bono = data as BonoFila;
  }
  if (!bono) return json({ error: "No se pudo registrar el bono. Inténtalo de nuevo." }, 500);

  const [emailCliente] = await Promise.all([
    enviarInstruccionesPago(bono, d.metodo_pago).catch((e) => (console.error(e), false)),
    enviarAvisoInterno(bono, d.metodo_pago).catch((e) => (console.error(e), false)),
  ]);

  return json({ ok: true, id: bono.id, importe: Number(bono.importe), referencia: referenciaBono(bono.id), emailEnviado: emailCliente });
});
