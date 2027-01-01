import { describe, expect, it } from "vitest";
import { ESTADO_RESERVA_TRAS_PAGO_SUMUP, estadoDesdeCheckout } from "../../supabase/functions/_shared/pagos-reglas";

const pago = { id: "11111111-1111-1111-1111-111111111111", importe: 50, created_at: "2027-01-01T10:00:00Z" };
const ahora = new Date("2027-01-01T10:05:00Z");
const cobro = { status: "PAID", amount: 50, currency: "EUR", checkout_reference: pago.id };

describe("pagos con tarjeta (SumUp)", () => {
  it("un anticipo pagado con tarjeta deja la reserva en «pago recibido», no confirmada", () => {
    expect(ESTADO_RESERVA_TRAS_PAGO_SUMUP).toBe("pago_recibido");
  });

  it("da por pagado un cobro PAID con la misma referencia, importe y moneda", () => {
    expect(estadoDesdeCheckout(cobro, pago, ahora)).toBe("pagado");
  });

  it("no da por pagado un cobro de otro importe, otra referencia u otra moneda", () => {
    expect(estadoDesdeCheckout({ ...cobro, amount: 1 }, pago, ahora)).toBe("fallido");
    expect(estadoDesdeCheckout({ ...cobro, checkout_reference: "otro" }, pago, ahora)).toBe("fallido");
    expect(estadoDesdeCheckout({ ...cobro, currency: "USD" }, pago, ahora)).toBe("fallido");
  });

  it("sigue pendiente mientras SumUp no confirme el cobro", () => {
    expect(estadoDesdeCheckout({ ...cobro, status: "PENDING" }, pago, ahora)).toBe("pendiente");
    expect(estadoDesdeCheckout(null, pago, ahora)).toBe("pendiente");
  });

  it("marca el intento fallido o caducado", () => {
    expect(estadoDesdeCheckout({ ...cobro, status: "FAILED" }, pago, ahora)).toBe("fallido");
    expect(estadoDesdeCheckout({ ...cobro, status: "EXPIRED" }, pago, ahora)).toBe("caducado");
    expect(estadoDesdeCheckout({ ...cobro, status: "PENDING" }, pago, new Date("2027-01-01T10:36:00Z"))).toBe("caducado");
  });
});
