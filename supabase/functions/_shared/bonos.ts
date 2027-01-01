import { Resend } from "https://esm.sh/resend@2.0.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { appendGdprFooter } from "./gdpr-footer.ts";
import { construirCorreoBonoActivo, plantilla } from "./bonos-correo.ts";
import {
  CONDICIONES_BONO, EXPERIENCIA_LABEL, caducidadBono, edadMinimaTexto, type ExperienciaBono,
} from "./bonos-reglas.ts";

export const SITE_URL = "https://shootandrun.es";
export const FROM_EMAIL = "shootandrun <reservas@web.shootandrun.es>";
export const OWNER_EMAIL = "hola@shootandrun.es";
export const CC_EMAIL = "fcoasensio@shootandrun.es";
export const REPLY_TO = "reservas@shootandrun.es";

const resendApiKey = Deno.env.get("RESEND_API_KEY");
const resend = resendApiKey ? new Resend(resendApiKey) : null;

export const esc = (s: string) =>
  String(s ?? "").replace(/[<>"'&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "&": "&amp;" }[c] || c));

export const euros = (n: number) => `${Number(n).toFixed(2).replace(".", ",")} €`;

export const fechaMadrid = (iso: string) =>
  new Date(iso).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "long", year: "numeric" });

/** Referencia corta para el concepto del Bizum (no es el código del bono). */
export const referenciaBono = (id: string) => `BONO-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

export function crearLimitador(max: number, ventanaMs = 60_000) {
  const mapa = new Map<string, { count: number; resetAt: number }>();
  return (clave: string): boolean => {
    const ahora = Date.now();
    if (mapa.size > 5000) for (const [k, v] of mapa) if (ahora > v.resetAt) mapa.delete(k);
    const e = mapa.get(clave);
    if (!e || ahora > e.resetAt) {
      mapa.set(clave, { count: 1, resetAt: ahora + ventanaMs });
      return false;
    }
    e.count++;
    return e.count > max;
  };
}

export const ipDe = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("cf-connecting-ip") || "unknown";

export type BonoFila = {
  id: string;
  codigo: string;
  token: string;
  experiencia: ExperienciaBono;
  num_personas: number;
  importe: number;
  destinatario_nombre: string;
  de_nombre: string;
  dedicatoria: string | null;
  comprador_nombre: string;
  comprador_email: string;
  comprador_telefono: string;
  estado: string;
  caduca_at: string | null;
};

function resumen(b: BonoFila): string {
  return `<div class="summary">
    <strong>Experiencia:</strong> ${esc(EXPERIENCIA_LABEL[b.experiencia])}<br>
    <strong>Personas:</strong> ${b.num_personas} (${esc(edadMinimaTexto(b.experiencia).toLowerCase())})<br>
    <strong>Para:</strong> ${esc(b.destinatario_nombre)}<br>
    <strong>De:</strong> ${esc(b.de_nombre)}<br>
    ${b.dedicatoria ? `<strong>Dedicatoria:</strong> «${esc(b.dedicatoria)}»<br>` : ""}
    <strong>Importe:</strong> ${euros(b.importe)}
  </div>`;
}

const condiciones = () => `<ol class="cond">${CONDICIONES_BONO.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>`;

async function enviar(opts: { to: string[]; cc?: string[]; subject: string; html: string }): Promise<boolean> {
  if (!resend) {
    console.error("Falta RESEND_API_KEY");
    return false;
  }
  const r = await resend.emails.send({ from: FROM_EMAIL, reply_to: REPLY_TO, ...opts, html: appendGdprFooter(opts.html) });
  if (r.error) {
    console.error("Error de Resend:", r.error);
    return false;
  }
  return true;
}

/** Al comprador: cómo pagar el bono que acaba de pedir. */
export function enviarInstruccionesPago(b: BonoFila, metodo: "tarjeta" | "bizum" = "bizum"): Promise<boolean> {
  const ref = referenciaBono(b.id);
  const html = plantilla("Tu bono-regalo está reservado", `
    <p style="font-size:18px;margin-top:0">¡Hola ${esc(b.comprador_nombre)}! 🎁</p>
    ${metodo === "tarjeta"
      ? `<p>Hemos recibido tu solicitud de bono-regalo. <strong>Si ya has pagado con tarjeta, no tienes que hacer nada más:</strong> recibirás el bono en otro correo en unos minutos.</p>
    <p>Si no pudiste completar el pago con tarjeta, puedes hacerlo así:</p>`
      : `<p>Hemos recibido tu solicitud de bono-regalo. Solo falta el pago para activarlo:</p>`}
    <div class="box">
      <div style="font-size:15px;font-weight:700;color:#00d4ff;text-transform:uppercase;letter-spacing:1px">Bizum de ${euros(b.importe)} al 606 323 053</div>
      <p style="margin:10px 0 0;color:#ccc;font-size:14px">Indica en el concepto: <strong style="color:#fff">${ref}</strong></p>
      <p style="margin:8px 0 0;color:#aaa;font-size:13px">Si lo prefieres, también puedes pagarlo en nuestro local.</p>
    </div>
    <p>En cuanto confirmemos el pago te enviaremos a este correo el bono con su código, listo para imprimir en tamaño A5 o para reenviarlo.</p>
    ${resumen(b)}
    <p style="font-size:13px;color:#aaa;margin-bottom:6px"><strong>Condiciones de canje</strong></p>
    ${condiciones()}
  `);
  return enviar({ to: [b.comprador_email], subject: `🎁 Tu bono-regalo de shootandrun: pendiente de pago (${ref})`, html });
}

/** Aviso interno de nueva solicitud de bono. */
export function enviarAvisoInterno(b: BonoFila, metodo: "tarjeta" | "bizum" = "bizum"): Promise<boolean> {
  const ref = referenciaBono(b.id);
  const html = plantilla("Nueva solicitud de bono-regalo", `
    <div class="box" style="border-color:#ff3366;background:rgba(255,51,102,0.12)">
      <div style="font-size:15px;font-weight:700;color:#ff3366;text-transform:uppercase;letter-spacing:1px">⏳ Pendiente de pago — ${metodo === "tarjeta" ? "tarjeta (SumUp)" : "Bizum"} ${euros(b.importe)}</div>
      ${metodo === "tarjeta"
        ? `<p style="margin:10px 0 0;color:#ccc;font-size:13px">El cliente ha elegido pagar con tarjeta. Si completa el pago, el bono se activará y se le enviará automáticamente, y recibirás otro aviso. Si al final paga por Bizum (concepto <strong style="color:#fff">${ref}</strong>), confírmalo en Administración → Bonos.</p>`
        : `<p style="margin:10px 0 0;color:#ccc;font-size:13px">Concepto esperado: <strong style="color:#fff">${ref}</strong>. Cuando llegue el pago, confírmalo en Administración → Bonos y el bono se enviará al comprador.</p>`}
    </div>
    <div class="summary">
      <strong>Comprador:</strong> ${esc(b.comprador_nombre)}<br>
      <strong>Email:</strong> <a href="mailto:${esc(b.comprador_email)}">${esc(b.comprador_email)}</a><br>
      <strong>Teléfono:</strong> ${esc(b.comprador_telefono)}
    </div>
    ${resumen(b)}
    <p style="text-align:center"><a class="cta" href="${SITE_URL}/admin?tab=bonos">Abrir administración</a></p>
  `);
  return enviar({ to: [OWNER_EMAIL], cc: [CC_EMAIL], subject: `🎁 Nuevo bono-regalo pendiente de pago (${euros(b.importe)}) - ${b.comprador_nombre} - ${ref}`, html });
}

/** Al comprador (solo a él): el bono ya activo, con enlace para imprimirlo. */
export function enviarBonoActivo(b: BonoFila): Promise<boolean> {
  const { html, subject } = construirCorreoBonoActivo(b);
  return enviar({ to: [b.comprador_email], subject, html });
}

/** Activa un bono pendiente de pago durante su periodo de validez. Devuelve null si ya no estaba pendiente. */
export async function activarBono(supabase: SupabaseClient, id: string): Promise<BonoFila | null> {
  const ahora = new Date();
  const { data, error } = await supabase
    .from("bonos_regalo")
    .update({ estado: "activo", pagado_at: ahora.toISOString(), caduca_at: caducidadBono(ahora).toISOString() })
    .eq("id", id)
    .eq("estado", "pendiente_pago")
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return (data as BonoFila | null) ?? null;
}

/** Aviso interno: un bono se ha pagado con tarjeta y se ha activado solo. */
export function enviarAvisoPagoTarjeta(b: BonoFila, bonoEnviado: boolean): Promise<boolean> {
  const html = plantilla("Bono-regalo pagado con tarjeta", `
    <div class="box">
      <div style="font-size:15px;font-weight:700;color:#00d4ff;text-transform:uppercase;letter-spacing:1px">✅ Pagado con tarjeta (SumUp) — ${euros(b.importe)}</div>
      <p style="margin:10px 0 0;color:#ccc;font-size:13px">El bono <strong style="color:#fff">${esc(b.codigo)}</strong> se ha activado automáticamente. ${bonoEnviado
        ? "El comprador ya ha recibido el correo con el bono."
        : "<strong style=\"color:#ff3366\">No se pudo enviar el correo al comprador:</strong> pulsa «Reenviar correo» en Administración → Bonos."}</p>
    </div>
    <div class="summary">
      <strong>Comprador:</strong> ${esc(b.comprador_nombre)}<br>
      <strong>Email:</strong> <a href="mailto:${esc(b.comprador_email)}">${esc(b.comprador_email)}</a><br>
      <strong>Teléfono:</strong> ${esc(b.comprador_telefono)}
    </div>
    ${resumen(b)}
    <p style="text-align:center"><a class="cta" href="${SITE_URL}/admin?tab=bonos">Abrir administración</a></p>
  `);
  return enviar({ to: [OWNER_EMAIL], cc: [CC_EMAIL], subject: `✅ Bono-regalo pagado con tarjeta (${euros(b.importe)}) - ${b.comprador_nombre} - ${b.codigo}`, html });
}
