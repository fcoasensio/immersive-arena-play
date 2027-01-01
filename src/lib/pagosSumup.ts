import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { EstadoPago } from "../../supabase/functions/_shared/pagos-reglas";

export type { EstadoPago };
export type MetodoPago = "tarjeta" | "bizum";

export type PagoEstado = {
  estado: EstadoPago;
  tipo: "bono" | "reserva";
  importe: number;
  entidadId: string;
  referenciaBizum: string | null;
  reintentable: boolean;
};

async function llamar<T>(body: Record<string, unknown>, porDefecto: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("pago-sumup", { body });
  if (error) {
    const res = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
    throw new Error(res?.error || porDefecto);
  }
  return data as T;
}

/** Crea el cobro y devuelve la dirección de la página de pago segura de SumUp. */
export async function iniciarPagoTarjeta(tipo: "bono" | "reserva", id: string): Promise<string> {
  const res = await llamar<{ url: string }>({ accion: "crear", tipo, id }, "No se pudo abrir el pago con tarjeta.");
  return res.url;
}

export const consultarPago = (pagoId: string) =>
  llamar<PagoEstado>({ accion: "estado", pago_id: pagoId }, "No se pudo comprobar el pago.");

/** Pagos con tarjeta más recientes por bono o reserva (solo administración). */
export type PagoAdmin = { estado: EstadoPago; pagado_at: string | null; bono_id: string | null; reserva_id: string | null };
export const ETIQUETA_PAGO_TARJETA: Record<EstadoPago, string> = {
  pagado: "Pagado con tarjeta (SumUp)",
  pendiente: "Pago con tarjeta en curso",
  fallido: "Pago con tarjeta no completado",
  caducado: "Pago con tarjeta no completado",
};
export async function pagosTarjetaPor(campo: "bono_id" | "reserva_id"): Promise<Map<string, PagoAdmin>> {
  const { data, error } = await supabase
    .from("pagos_sumup")
    .select("estado, pagado_at, bono_id, reserva_id, created_at")
    .not(campo, "is", null)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(1000);
  if (error) throw error;
  const mapa = new Map<string, PagoAdmin>();
  for (const p of (data ?? []) as unknown as PagoAdmin[]) {
    const clave = p[campo]!;
    const previo = mapa.get(clave);
    // Se muestra el cobro pagado si lo hay; si no, el intento más reciente.
    if (!previo || (p.estado === "pagado" && previo.estado !== "pagado")) mapa.set(clave, p);
  }
  return mapa;
}
