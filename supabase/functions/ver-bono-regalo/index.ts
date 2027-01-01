import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { crearLimitador, ipDe } from "../_shared/bonos.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const limitado = crearLimitador(30);
const Schema = z.object({ token: z.string().regex(/^[a-f0-9]{40}$/) });

// Pública: quien tiene el enlace privado del correo puede ver e imprimir el bono.
// Solo devuelve lo que aparece impreso; nunca los datos del comprador.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  if (limitado(ipDe(req))) return json({ error: "Demasiadas solicitudes." }, 429);

  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: "Bono no encontrado" }, 404);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await supabase
    .from("bonos_regalo")
    .select("codigo, experiencia, num_personas, destinatario_nombre, de_nombre, dedicatoria, estado, caduca_at")
    .eq("token", parsed.data.token)
    .in("estado", ["activo", "canjeado"])
    .maybeSingle();
  if (error) return json({ error: "No se pudo cargar el bono." }, 500);
  if (!data) return json({ error: "Bono no encontrado" }, 404);
  return json({ bono: data });
});
