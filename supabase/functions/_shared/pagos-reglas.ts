// Reglas de los pagos con tarjeta (SumUp). Archivo sin dependencias: lo usan el servidor y la web.

export type EstadoPago = "pendiente" | "pagado" | "fallido" | "caducado";

/** Un anticipo pagado con tarjeta NO confirma la reserva: queda a la espera de la revisión del administrador. */
export const ESTADO_RESERVA_TRAS_PAGO_SUMUP = "pago_recibido" as const;

/** SumUp mantiene abierta la página de pago 30 minutos; damos un pequeño margen antes de darla por caducada. */
export const MINUTOS_VALIDEZ_COBRO = 30;
const MARGEN_MINUTOS = 5;

export type CheckoutSumup = {
  status?: string;
  amount?: number | string;
  currency?: string;
  checkout_reference?: string;
};

export type PagoParaComprobar = { id: string; importe: number | string; created_at: string };

/**
 * Traduce lo que dice SumUp sobre un cobro al estado del pago en la web.
 * Solo se da por pagado si SumUp lo marca como PAID y coinciden la referencia, el importe y la moneda.
 */
export function estadoDesdeCheckout(
  checkout: CheckoutSumup | null,
  pago: PagoParaComprobar,
  ahora: Date = new Date(),
): EstadoPago {
  if (checkout?.status === "PAID") {
    const coincide = checkout.checkout_reference === pago.id
      && checkout.currency === "EUR"
      && Math.abs(Number(checkout.amount) - Number(pago.importe)) < 0.005;
    return coincide ? "pagado" : "fallido";
  }
  if (checkout?.status === "EXPIRED") return "caducado";
  const minutos = (ahora.getTime() - new Date(pago.created_at).getTime()) / 60_000;
  if (minutos > MINUTOS_VALIDEZ_COBRO + MARGEN_MINUTOS) return "caducado";
  if (checkout?.status === "FAILED") return "fallido";
  return "pendiente";
}
