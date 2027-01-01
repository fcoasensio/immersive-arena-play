import { Resend } from "https://esm.sh/resend@2.0.0";
import { appendGdprFooter } from "./gdpr-footer.ts";
import {
  CONDICIONES_BONO, EXPERIENCIA_LABEL, edadMinimaTexto, type ExperienciaBono,
} from "./bonos-reglas.ts";

export const SITE_URL = "https://shootandrun.es";
export const FROM_EMAIL = "shootandrun <reservas@web.shootandrun.es>";
export const OWNER_EMAIL = "hola@shootandrun.es";
export const CC_EMAIL = "fcoasensio@shootandrun.es";
export const REPLY_TO = "reservas@shootandrun.es";
const LOGO_URL = "https://pbfvhwgnpewmljkvckfw.supabase.co/storage/v1/object/public/email-assets/logo-shootandrun.png";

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

function plantilla(titulo: string, cuerpo: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #0a0a0a; color: #ffffff; padding: 20px; margin: 0; }
    .container { max-width: 600px; margin: 0 auto; background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); border-radius: 16px; overflow: hidden; }
    .logo-bar { background: #0d0d1a; padding: 20px; text-align: center; }
    .logo-bar img { height: 40px; }
    .header { background: linear-gradient(135deg, #00d4ff 0%, #8b5cf6 50%, #ff3366 100%); padding: 28px 30px; text-align: center; }
    .header h1 { margin: 0; font-size: 22px; text-transform: uppercase; letter-spacing: 2px; color: #fff; }
    .content { padding: 30px; color: #ddd; font-size: 15px; line-height: 1.6; }
    .summary { background: rgba(255,255,255,0.05); padding: 18px; border-radius: 12px; margin: 18px 0; font-size: 14px; color: #ccc; line-height: 1.8; }
    .summary strong { color: #00d4ff; }
    .box { background: rgba(0,212,255,0.08); border: 2px solid #00d4ff; border-radius: 12px; padding: 18px; margin: 20px 0; text-align: center; }
    .cta { display: inline-block; background: linear-gradient(135deg, #00d4ff, #8b5cf6); color: #fff !important; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700; margin-top: 10px; }
    .cond { font-size: 12px; color: #aaa; line-height: 1.6; padding-left: 18px; }
    .footer { background: #0d0d1a; padding: 16px; text-align: center; font-size: 11px; color: #777; }
    a { color: #00d4ff; }
  </style></head><body>
    <div class="container">
      <div class="logo-bar"><img src="${LOGO_URL}" alt="shootandrun" /></div>
      <div class="header"><h1>${titulo}</h1></div>
      <div class="content">${cuerpo}</div>
      <div class="footer">shootandrun · Avda. Fernando III El Santo, 24. 30820 Alcantarilla (Murcia) · +34 606 323 053</div>
    </div>
  </body></html>`;
}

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
export function enviarInstruccionesPago(b: BonoFila): Promise<boolean> {
  const ref = referenciaBono(b.id);
  const html = plantilla("Tu bono-regalo está reservado", `
    <p style="font-size:18px;margin-top:0">¡Hola ${esc(b.comprador_nombre)}! 🎁</p>
    <p>Hemos recibido tu solicitud de bono-regalo. Solo falta el pago para activarlo:</p>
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
export function enviarAvisoInterno(b: BonoFila): Promise<boolean> {
  const ref = referenciaBono(b.id);
  const html = plantilla("Nueva solicitud de bono-regalo", `
    <div class="box" style="border-color:#ff3366;background:rgba(255,51,102,0.12)">
      <div style="font-size:15px;font-weight:700;color:#ff3366;text-transform:uppercase;letter-spacing:1px">⏳ Pendiente de pago — Bizum ${euros(b.importe)}</div>
      <p style="margin:10px 0 0;color:#ccc;font-size:13px">Concepto esperado: <strong style="color:#fff">${ref}</strong>. Cuando llegue el pago, confírmalo en Administración → Bonos y el bono se enviará al comprador.</p>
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
  const url = `${SITE_URL}/bono/${b.token}`;
  const html = plantilla("¡Tu bono-regalo está listo!", `
    <p style="font-size:18px;margin-top:0">¡Hola ${esc(b.comprador_nombre)}! 🎉</p>
    <p>Hemos confirmado el pago. Aquí tienes el bono-regalo para <strong style="color:#fff">${esc(b.destinatario_nombre)}</strong>.</p>
    <div class="box">
      <div style="font-size:12px;color:#aaa;text-transform:uppercase;letter-spacing:2px">Código del bono</div>
      <div style="font-size:26px;font-weight:800;color:#fff;letter-spacing:3px;margin:6px 0">${esc(b.codigo)}</div>
      ${b.caduca_at ? `<div style="font-size:13px;color:#ccc">Válido hasta el <strong style="color:#fff">${fechaMadrid(b.caduca_at)}</strong></div>` : ""}
      <a class="cta" href="${url}">Ver e imprimir el bono (A5)</a>
    </div>
    <p>Desde ese enlace puedes imprimirlo en tamaño A5, guardarlo como PDF o reenviarlo a quien quieras. Este correo solo te llega a ti, así que la sorpresa está a salvo.</p>
    ${resumen(b)}
    <p><strong style="color:#fff">¿Cómo se usa?</strong> Al reservar en <a href="${SITE_URL}/reservar">shootandrun.es/reservar</a>, se escribe el código en el apartado «¿Tienes un bono-regalo?».</p>
    <p style="font-size:13px;color:#aaa;margin-bottom:6px"><strong>Condiciones de canje</strong></p>
    ${condiciones()}
  `);
  return enviar({ to: [b.comprador_email], subject: `🎁 Tu bono-regalo de shootandrun para ${b.destinatario_nombre}`, html });
}
