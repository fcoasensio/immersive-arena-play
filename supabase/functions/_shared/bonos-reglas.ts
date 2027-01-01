// Reglas de los bonos-regalo. Archivo sin dependencias: lo usan las funciones
// del servidor y también la web (src/lib/bonosRegalo.ts lo reexporta).

export const PRECIO_BONO_POR_PERSONA = 20;
export const MESES_VALIDEZ_BONO = 6;
export const MAX_PERSONAS_BONO = 30;
export const ANTICIPO_RESERVA = 50;

export type ExperienciaBono = "laser_tag" | "realidad_virtual" | "a_elegir";
export type ActividadReserva = "laser_tag" | "realidad_virtual";
export type EstadoBono = "pendiente_pago" | "activo" | "canjeado" | "anulado";

export const EXPERIENCIA_LABEL: Record<ExperienciaBono, string> = {
  laser_tag: "Laser Tag",
  realidad_virtual: "Realidad Virtual",
  a_elegir: "Laser Tag o Realidad Virtual, a elegir",
};

export const ACTIVIDAD_LABEL: Record<ActividadReserva, string> = {
  laser_tag: "Laser Tag",
  realidad_virtual: "Realidad Virtual",
};

/** Mínimo de personas por reserva: los grupos no se mezclan. */
export const MIN_PERSONAS_RESERVA: Record<ActividadReserva, number> = {
  laser_tag: 6,
  realidad_virtual: 2,
};

export const EDAD_MINIMA: Record<ActividadReserva, number> = {
  laser_tag: 8,
  realidad_virtual: 12,
};

export function edadMinimaTexto(experiencia: ExperienciaBono): string {
  if (experiencia === "laser_tag") return "Edad mínima: 8 años";
  if (experiencia === "realidad_virtual") return "Edad mínima: 12 años";
  return "Edad mínima: 8 años (Laser Tag) · 12 años (Realidad Virtual)";
}

export function importeBono(numPersonas: number): number {
  return numPersonas * PRECIO_BONO_POR_PERSONA;
}

/** Fecha de caducidad: 6 meses desde la confirmación del pago. */
export function caducidadBono(pagado: Date): Date {
  const d = new Date(pagado.getTime());
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + MESES_VALIDEZ_BONO);
  const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimoDia));
  return d;
}

const ALFABETO_CODIGO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Devuelve el código con formato BR-XXXX-XXXX, o null si no tiene ese formato. */
export function normalizarCodigoBono(raw: string): string | null {
  const limpio = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = limpio.match(/^BR([A-Z0-9]{8})$/);
  if (!m) return null;
  for (const c of m[1]) if (!ALFABETO_CODIGO.includes(c)) return null;
  return `BR-${m[1].slice(0, 4)}-${m[1].slice(4)}`;
}

export function generarCodigoBono(aleatorios: Uint8Array | number[]): string {
  let cuerpo = "";
  for (let i = 0; i < 8; i++) cuerpo += ALFABETO_CODIGO[aleatorios[i] % ALFABETO_CODIGO.length];
  return `BR-${cuerpo.slice(0, 4)}-${cuerpo.slice(4)}`;
}

/** Las dos experiencias no se mezclan: un bono vale para una sola actividad. */
export function bonoSirveParaActividad(experiencia: ExperienciaBono, actividad: string): boolean {
  if (actividad !== "laser_tag" && actividad !== "realidad_virtual") return false;
  return experiencia === "a_elegir" || experiencia === actividad;
}

export type BonoParaComprobar = {
  estado: EstadoBono;
  experiencia: ExperienciaBono;
  importe: number;
  caduca_at: string | null;
};

export type ResultadoBono =
  | { ok: true; descuento: number; sinAnticipo: boolean }
  | { ok: false; motivo: string };

export function bonoCaducado(bono: Pick<BonoParaComprobar, "caduca_at">, ahora: Date = new Date()): boolean {
  return !!bono.caduca_at && new Date(bono.caduca_at).getTime() < ahora.getTime();
}

/**
 * Comprueba si un bono puede aplicarse a una reserva.
 * `precioFinal` es opcional: sin él, el descuento es el importe del bono.
 */
export function comprobarBono(
  bono: BonoParaComprobar | null,
  reserva: { actividad: string; numParticipantes: number; precioFinal?: number },
  ahora: Date = new Date(),
): ResultadoBono {
  if (!bono) return { ok: false, motivo: "No encontramos ningún bono con ese código. Revisa que esté bien escrito." };
  if (bono.estado === "pendiente_pago") return { ok: false, motivo: "Este bono todavía no está activo: falta confirmar su pago." };
  if (bono.estado === "canjeado") return { ok: false, motivo: "Este bono ya se ha utilizado." };
  if (bono.estado === "anulado") return { ok: false, motivo: "Este bono está anulado." };
  if (bonoCaducado(bono, ahora)) return { ok: false, motivo: "Este bono ha caducado (validez de 6 meses desde el pago)." };
  if (!bonoSirveParaActividad(bono.experiencia, reserva.actividad)) {
    return { ok: false, motivo: `Este bono es solo para ${EXPERIENCIA_LABEL[bono.experiencia]}. Cambia la actividad de la reserva para usarlo.` };
  }
  const minimo = MIN_PERSONAS_RESERVA[reserva.actividad as ActividadReserva];
  if (reserva.numParticipantes < minimo) {
    return { ok: false, motivo: `La reserva de ${ACTIVIDAD_LABEL[reserva.actividad as ActividadReserva]} necesita un mínimo de ${minimo} personas.` };
  }
  const importe = Number(bono.importe);
  const descuento = reserva.precioFinal === undefined ? importe : Math.min(importe, reserva.precioFinal);
  return { ok: true, descuento, sinAnticipo: importe >= ANTICIPO_RESERVA };
}

export const CONDICIONES_BONO: string[] = [
  "Válido durante 6 meses desde la confirmación del pago.",
  "Reserva previa obligatoria indicando el código del bono, sujeta a disponibilidad.",
  "Mínimo por reserva: 6 personas en Laser Tag y 2 en Realidad Virtual (no se mezclan grupos). Si el bono es para menos personas, se abona la diferencia.",
  "Edad mínima: 8 años en Laser Tag y 12 años en Realidad Virtual.",
  "Válido para una sola experiencia en sesión indoor. Las dos experiencias no se combinan en un mismo bono.",
  "Un único uso. No reembolsable ni canjeable por dinero. Transferible a otra persona.",
  "Cambios de fecha con al menos 48 horas de antelación.",
];
