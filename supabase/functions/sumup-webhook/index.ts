import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3.23.8";
import { sincronizarPago, type PagoFila } from "../_shared/sumup.ts";

// Aviso de SumUp cuando cambia un cobro. SumUp no firma el aviso, así que no nos fiamos de su contenido:
// solo tomamos el identificador y preguntamos a SumUp el estado real antes de tocar nada.
const Schema = z.object({ id: z.string().min(1).max(100) }).passthrough();

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Método no permitido", { status: 405 });
  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return new Response("Datos inválidos", { status: 400 });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: pago, error } = await supabase.from("pagos_sumup").select("*").eq("checkout_id", parsed.data.id).maybeSingle();
  if (error) {
    console.error("Error leyendo el pago:", error);
    return new Response("Error", { status: 500 });
  }
  if (pago) await sincronizarPago(supabase, pago as PagoFila);
  return new Response(null, { status: 204 });
});
