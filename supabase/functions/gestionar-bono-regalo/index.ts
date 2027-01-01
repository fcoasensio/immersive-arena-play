import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { caducidadBono } from "../_shared/bonos-reglas.ts";
import { enviarBonoActivo, type BonoFila } from "../_shared/bonos.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Schema = z.object({
  id: z.string().uuid(),
  accion: z.enum(["confirmar_pago", "reenviar"]),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: userData } = await supabase.auth.getUser(token);
  if (!userData.user) return json({ error: "No autorizado" }, 401);
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
  if (!isAdmin) return json({ error: "No autorizado" }, 403);

  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: "Datos inválidos" }, 400);
  const { id, accion } = parsed.data;

  let bono: BonoFila | null = null;
  if (accion === "confirmar_pago") {
    const ahora = new Date();
    const { data, error } = await supabase
      .from("bonos_regalo")
      .update({ estado: "activo", pagado_at: ahora.toISOString(), caduca_at: caducidadBono(ahora).toISOString() })
      .eq("id", id)
      .eq("estado", "pendiente_pago")
      .select("*")
      .maybeSingle();
    if (error) return json({ error: "No se pudo confirmar el pago." }, 500);
    if (!data) return json({ error: "Este bono no está pendiente de pago." }, 409);
    bono = data as BonoFila;
  } else {
    const { data, error } = await supabase.from("bonos_regalo").select("*").eq("id", id).maybeSingle();
    if (error) return json({ error: "No se pudo leer el bono." }, 500);
    if (!data) return json({ error: "Bono no encontrado." }, 404);
    if (data.estado !== "activo") return json({ error: "Solo se puede reenviar un bono activo." }, 409);
    bono = data as BonoFila;
  }

  const emailEnviado = await enviarBonoActivo(bono).catch((e) => (console.error(e), false));
  if (emailEnviado) {
    await supabase.from("bonos_regalo").update({ email_enviado_at: new Date().toISOString() }).eq("id", id);
  }
  return json({ ok: true, emailEnviado });
});
