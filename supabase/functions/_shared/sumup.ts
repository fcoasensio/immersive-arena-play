import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ESTADO_RESERVA_TRAS_PAGO_SUMUP, estadoDesdeCheckout, type CheckoutSumup, type EstadoPago } from "./pagos-reglas.ts";
import { activarBono, enviarAvisoPagoTarjeta, enviarBonoActivo } from "./bonos.ts";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/udc_sumup";

export type PagoFila = {
  id: string;
  created_at: string;
  tipo: "bono" | "reserva";
  bono_id: string | null;
  reserva_id: string | null;
  importe: number;
  checkout_id: string | null;
  estado: EstadoPago;
};

async function sumup<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const lovableKey = Deno.env.get("LOVABLE_API_KEY");
  const sumupKey = Deno.env.get("UDC_SUMUP_API_KEY");
  if (!lovableKey || !sumupKey) throw new Error("Falta la conexión con SumUp");
  const res = await fetch(`${GATEWAY_URL}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": sumupKey,
      "Content-Type": "application/json",
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const texto = await res.text();
  if (!res.ok) throw new Error(`SumUp [${res.status}]: ${texto}`);
  return JSON.parse(texto) as T;
}

export async function crearCheckout(o: {
  referencia: string; importe: number; descripcion: string; redirectUrl: string; returnUrl: string;
}): Promise<{ id: string; url: string }> {
  const yo = await sumup<{ merchant_profile?: { merchant_code?: string } }>("/v0.1/me");
  const merchantCode = yo.merchant_profile?.merchant_code;
  if (!merchantCode) throw new Error("SumUp no devolvió el código de comercio");
  const c = await sumup<{ id: string; hosted_checkout_url?: string }>("/v0.1/checkouts", {
    method: "POST",
    body: {
      checkout_reference: o.referencia,
      amount: o.importe,
      currency: "EUR",
      merchant_code: merchantCode,
      description: o.descripcion,
      redirect_url: o.redirectUrl,
      return_url: o.returnUrl,
      hosted_checkout: { enabled: true },
    },
  });
  if (!c.id || !c.hosted_checkout_url) throw new Error("SumUp no devolvió la página de pago");
  return { id: c.id, url: c.hosted_checkout_url };
}

export const leerCheckout = (id: string) => sumup<CheckoutSumup>(`/v0.1/checkouts/${encodeURIComponent(id)}`);

/**
 * Pregunta a SumUp por el cobro y, si está pagado, aplica el efecto una sola vez:
 * activa y envía el bono, o deja la reserva en «pago recibido» para que la revise el administrador.
 */
export async function sincronizarPago(supabase: SupabaseClient, pago: PagoFila): Promise<EstadoPago> {
  if (pago.estado === "pagado" || pago.estado === "caducado" || !pago.checkout_id) return pago.estado;

  let checkout: CheckoutSumup | null = null;
  try {
    checkout = await leerCheckout(pago.checkout_id);
  } catch (e) {
    console.error("No se pudo leer el cobro de SumUp:", e);
    return pago.estado;
  }
  const nuevo = estadoDesdeCheckout(checkout, pago);
  if (nuevo === pago.estado) return nuevo;

  const ahora = new Date().toISOString();
  const { data: cambiado, error } = await supabase
    .from("pagos_sumup")
    .update({ estado: nuevo, updated_at: ahora, pagado_at: nuevo === "pagado" ? ahora : null })
    .eq("id", pago.id)
    .neq("estado", "pagado")
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("No se pudo actualizar el pago:", error);
    return pago.estado;
  }
  // Otro aviso ya lo marcó como pagado y aplicó el efecto.
  if (!cambiado) return "pagado";
  if (nuevo !== "pagado") return nuevo;

  if (pago.tipo === "bono" && pago.bono_id) {
    const bono = await activarBono(supabase, pago.bono_id);
    if (bono) {
      const enviado = await enviarBonoActivo(bono).catch((e) => (console.error(e), false));
      if (enviado) await supabase.from("bonos_regalo").update({ email_enviado_at: new Date().toISOString() }).eq("id", bono.id);
      await enviarAvisoPagoTarjeta(bono, enviado).catch((e) => console.error(e));
    } else {
      console.error(`Pago ${pago.id} cobrado, pero el bono ${pago.bono_id} ya no estaba pendiente de pago.`);
    }
  }

  if (pago.tipo === "reserva" && pago.reserva_id) {
    const { data: r } = await supabase
      .from("reservas")
      .update({ estado: ESTADO_RESERVA_TRAS_PAGO_SUMUP, expira_at: null })
      .eq("id", pago.reserva_id)
      .eq("estado", "pendiente_pago")
      .select("nombre_completo, email, telefono, fecha, hora, num_participantes, actividad, tipo_reserva, duracion, precio_final")
      .maybeSingle();
    if (r) {
      const { error: avisoError } = await supabase.functions.invoke("send-status-change-notification", {
        body: {
          customerName: r.nombre_completo,
          customerEmail: r.email,
          customerPhone: r.telefono,
          reservationDate: r.fecha,
          reservationTime: String(r.hora).slice(0, 5),
          numberOfPeople: r.num_participantes,
          activityType: r.actividad,
          reservationType: r.tipo_reserva,
          duration: r.duracion,
          priceFinal: r.precio_final,
          newStatus: ESTADO_RESERVA_TRAS_PAGO_SUMUP,
          previousStatus: "pendiente_pago",
        },
      });
      if (avisoError) console.error("No se pudo enviar el aviso de pago recibido:", avisoError);
    } else {
      console.error(`Pago ${pago.id} cobrado, pero la reserva ${pago.reserva_id} ya no estaba pendiente de pago.`);
    }
  }
  return "pagado";
}
