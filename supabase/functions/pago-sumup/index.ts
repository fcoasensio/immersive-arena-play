import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { SITE_URL, crearLimitador, ipDe, referenciaBono } from "../_shared/bonos.ts";
import { crearCheckout, sincronizarPago, type PagoFila } from "../_shared/sumup.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const limiteCrear = crearLimitador(6);
const limiteEstado = crearLimitador(60);

const Schema = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("crear"), tipo: z.enum(["bono", "reserva"]), id: z.string().uuid() }),
  z.object({ accion: z.literal("estado"), pago_id: z.string().uuid() }),
]);

/** Solo se vuelve a direcciones de la propia web. */
function origenPermitido(req: Request): string {
  const origen = req.headers.get("origin") || "";
  try {
    const { hostname, protocol } = new URL(origen);
    const propio = hostname === "shootandrun.es" || hostname === "www.shootandrun.es"
      || hostname.endsWith(".lovable.app") || hostname.endsWith(".lovableproject.com") || hostname === "localhost";
    if (propio && (protocol === "https:" || hostname === "localhost")) return origen;
  } catch { /* sin origen válido */ }
  return SITE_URL;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: "Datos inválidos", details: parsed.error.flatten().fieldErrors }, 400);
  const d = parsed.data;
  const ip = ipDe(req);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    if (d.accion === "estado") {
      if (limiteEstado(ip)) return json({ error: "Demasiadas solicitudes. Inténtalo de nuevo en un minuto." }, 429);
      const { data: pago, error } = await supabase.from("pagos_sumup").select("*").eq("id", d.pago_id).maybeSingle();
      if (error) throw error;
      if (!pago) return json({ error: "Pago no encontrado." }, 404);
      const estado = await sincronizarPago(supabase, pago as PagoFila);

      // ¿Sigue pendiente lo que se quería pagar? Si no, no tiene sentido reintentar.
      let reintentable = false;
      if (estado !== "pagado") {
        if (pago.tipo === "bono") {
          const { data: b } = await supabase.from("bonos_regalo").select("estado").eq("id", pago.bono_id).maybeSingle();
          reintentable = b?.estado === "pendiente_pago";
        } else {
          const { data: r } = await supabase.from("reservas").select("estado, expira_at").eq("id", pago.reserva_id).maybeSingle();
          reintentable = r?.estado === "pendiente_pago" && (!r.expira_at || new Date(r.expira_at) > new Date());
        }
      }
      return json({
        estado,
        tipo: pago.tipo,
        importe: Number(pago.importe),
        entidadId: pago.tipo === "bono" ? pago.bono_id : pago.reserva_id,
        referenciaBizum: pago.tipo === "bono" ? referenciaBono(pago.bono_id) : null,
        reintentable,
      });
    }

    if (limiteCrear(ip)) return json({ error: "Demasiadas solicitudes. Inténtalo de nuevo en un minuto." }, 429);

    let importe = 0;
    let descripcion = "";
    if (d.tipo === "bono") {
      const { data: b, error } = await supabase.from("bonos_regalo").select("id, estado, importe").eq("id", d.id).maybeSingle();
      if (error) throw error;
      if (!b) return json({ error: "Bono no encontrado." }, 404);
      if (b.estado !== "pendiente_pago") return json({ error: "Este bono ya no está pendiente de pago." }, 409);
      importe = Number(b.importe);
      descripcion = `Bono-regalo shootandrun ${referenciaBono(b.id)}`;
    } else {
      const { data: r, error } = await supabase.from("reservas").select("id, estado, anticipo, expira_at, fecha, hora").eq("id", d.id).maybeSingle();
      if (error) throw error;
      if (!r) return json({ error: "Reserva no encontrada." }, 404);
      if (r.estado !== "pendiente_pago" || (r.expira_at && new Date(r.expira_at) <= new Date())) {
        return json({ error: "Esta reserva ya no está pendiente de pago." }, 409);
      }
      importe = Number(r.anticipo);
      descripcion = `Anticipo reserva shootandrun ${r.fecha} ${String(r.hora).slice(0, 5)}`;
    }
    if (!(importe > 0)) return json({ error: "No hay ningún importe pendiente." }, 409);

    const { data: pago, error: insErr } = await supabase
      .from("pagos_sumup")
      .insert({ tipo: d.tipo, importe, bono_id: d.tipo === "bono" ? d.id : null, reserva_id: d.tipo === "reserva" ? d.id : null })
      .select("id")
      .single();
    if (insErr) throw insErr;

    let checkout: { id: string; url: string };
    try {
      checkout = await crearCheckout({
        referencia: pago.id,
        importe,
        descripcion,
        redirectUrl: `${origenPermitido(req)}/pago/${pago.id}`,
        returnUrl: `${Deno.env.get("SUPABASE_URL")}/functions/v1/sumup-webhook`,
      });
    } catch (e) {
      console.error("Error creando el cobro en SumUp:", e);
      await supabase.from("pagos_sumup").update({ estado: "fallido", updated_at: new Date().toISOString() }).eq("id", pago.id);
      return json({ error: "No se pudo abrir el pago con tarjeta. Puedes pagar por Bizum." }, 502);
    }
    await supabase.from("pagos_sumup").update({ checkout_id: checkout.id }).eq("id", pago.id);
    return json({ ok: true, pagoId: pago.id, url: checkout.url });
  } catch (e) {
    console.error("Error en pago-sumup:", e);
    return json({ error: "No se pudo completar la operación." }, 500);
  }
});
