import { describe, it, expect } from "vitest";
import {
  importeBono, caducidadBono, comprobarBono, bonoSirveParaActividad,
  normalizarCodigoBono, type BonoParaComprobar,
} from "./bonosRegalo";

const ahora = new Date("2027-01-10T12:00:00Z");
const activo = (extra: Partial<BonoParaComprobar> = {}): BonoParaComprobar => ({
  estado: "activo", experiencia: "laser_tag", importe: 80, caduca_at: "2027-07-01T12:00:00Z", ...extra,
});

describe("bonos-regalo", () => {
  it("cuesta 20 € por persona, sin mínimo de personas", () => {
    expect(importeBono(1)).toBe(20);
    expect(importeBono(4)).toBe(80);
  });

  it("caduca a los 6 meses de confirmar el pago", () => {
    expect(caducidadBono(new Date("2027-01-01T10:00:00Z")).toISOString()).toBe("2027-07-01T10:00:00.000Z");
    expect(caducidadBono(new Date("2026-08-31T10:00:00Z")).toISOString()).toBe("2027-02-28T10:00:00.000Z");
  });

  it("no mezcla experiencias: cada bono vale para una sola actividad", () => {
    expect(bonoSirveParaActividad("laser_tag", "realidad_virtual")).toBe(false);
    expect(bonoSirveParaActividad("realidad_virtual", "laser_tag")).toBe(false);
    expect(bonoSirveParaActividad("a_elegir", "laser_tag")).toBe(true);
    expect(bonoSirveParaActividad("a_elegir", "realidad_virtual")).toBe(true);
    expect(bonoSirveParaActividad("a_elegir", "combinada")).toBe(false);
  });

  it("exige el mínimo de reserva: 6 en Laser Tag y 2 en Realidad Virtual", () => {
    expect(comprobarBono(activo(), { actividad: "laser_tag", numParticipantes: 5 }, ahora).ok).toBe(false);
    expect(comprobarBono(activo(), { actividad: "laser_tag", numParticipantes: 6 }, ahora).ok).toBe(true);
    const vr = activo({ experiencia: "realidad_virtual" });
    expect(comprobarBono(vr, { actividad: "realidad_virtual", numParticipantes: 1 }, ahora).ok).toBe(false);
    expect(comprobarBono(vr, { actividad: "realidad_virtual", numParticipantes: 2 }, ahora).ok).toBe(true);
  });

  it("rechaza bonos sin pagar, usados, anulados, caducados o inexistentes", () => {
    const reserva = { actividad: "laser_tag", numParticipantes: 8 };
    expect(comprobarBono(null, reserva, ahora).ok).toBe(false);
    expect(comprobarBono(activo({ estado: "pendiente_pago" }), reserva, ahora).ok).toBe(false);
    expect(comprobarBono(activo({ estado: "canjeado" }), reserva, ahora).ok).toBe(false);
    expect(comprobarBono(activo({ estado: "anulado" }), reserva, ahora).ok).toBe(false);
    expect(comprobarBono(activo({ caduca_at: "2027-01-09T12:00:00Z" }), reserva, ahora).ok).toBe(false);
  });

  it("descuenta el importe del bono sin superar el precio de la reserva", () => {
    const r = comprobarBono(activo({ importe: 200 }), { actividad: "laser_tag", numParticipantes: 6, precioFinal: 108 }, ahora);
    expect(r).toEqual({ ok: true, descuento: 108, sinAnticipo: true });
  });

  it("no pide anticipo solo si el bono vale 50 € o más", () => {
    const reserva = { actividad: "laser_tag", numParticipantes: 6, precioFinal: 108 };
    expect(comprobarBono(activo({ importe: 40 }), reserva, ahora)).toEqual({ ok: true, descuento: 40, sinAnticipo: false });
    expect(comprobarBono(activo({ importe: 60 }), reserva, ahora)).toEqual({ ok: true, descuento: 60, sinAnticipo: true });
  });

  it("acepta el código escrito con o sin guiones y rechaza otros formatos", () => {
    expect(normalizarCodigoBono("br-k7m2 9xq4")).toBe("BR-K7M2-9XQ4");
    expect(normalizarCodigoBono("SR-2140-ABCD-EFGH")).toBeNull();
    expect(normalizarCodigoBono("BR-1234")).toBeNull();
  });
});
