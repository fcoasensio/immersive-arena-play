import {
  CONDICIONES_BONO,
  EXPERIENCIA_LABEL,
  edadMinimaTexto,
  type ExperienciaBono,
} from "./bonos-reglas.ts";

export const BONO_FONDO_EMAIL_URL = "https://pbfvhwgnpewmljkvckfw.supabase.co/storage/v1/object/public/email-assets/bonos%2Ffondo-amarillo.webp";
const SITE_URL = "https://shootandrunweb.lovable.app";
const LOGO_URL = "https://pbfvhwgnpewmljkvckfw.supabase.co/storage/v1/object/public/email-assets/logo-shootandrun.png";

export function plantilla(titulo: string, cuerpo: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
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
    @media (max-width: 600px) { body { padding: 0; } .content { padding: 18px; } .header { padding: 22px 18px; } }
  </style></head><body>
    <div class="container">
      <div class="logo-bar"><img src="${LOGO_URL}" alt="shootandrun" /></div>
      <div class="header"><h1>${titulo}</h1></div>
      <div class="content">${cuerpo}</div>
      <div class="footer">shootandrun · Avda. Fernando III El Santo, 24. 30820 Alcantarilla (Murcia) · +34 606 323 053</div>
    </div>
  </body></html>`;
}

export type BonoCorreoActivo = {
  codigo: string;
  token: string;
  experiencia: ExperienciaBono;
  num_personas: number;
  destinatario_nombre: string;
  de_nombre: string;
  dedicatoria: string | null;
  comprador_nombre: string;
  caduca_at: string | null;
};

const esc = (s: string) =>
  String(s ?? "").replace(/[<>"'&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "&": "&amp;" }[c] || c));

const fechaMadrid = (iso: string) =>
  new Date(iso).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "long", year: "numeric" });

const condiciones = () => `<ol class="cond">${CONDICIONES_BONO.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>`;

/**
 * Vista previa del bono en el correo. Usa tablas y estilos en línea para que
 * los gestores de correo conserven el diseño; el fondo negro sirve de respaldo
 * cuando un cliente de correo bloquea las imágenes.
 */
function vistaPreviaBono(b: BonoCorreoActivo): string {
  const experiencia = b.experiencia === "a_elegir"
    ? "Laser Tag o Realidad Virtual"
    : EXPERIENCIA_LABEL[b.experiencia];
  const personas = `${b.num_personas} ${b.num_personas === 1 ? "persona" : "personas"}`;

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" background="${BONO_FONDO_EMAIL_URL}" style="width:100%;max-width:540px;margin:22px auto;background-color:#050505;background-image:url('${BONO_FONDO_EMAIL_URL}');background-position:center;background-size:cover;border:2px solid #ffe600;border-radius:8px;box-sizing:border-box;overflow:hidden">
    <tr>
      <td width="21%" style="width:21%">&nbsp;</td>
      <td width="58%" align="center" style="width:58%;padding:20px 2px 18px;text-align:center">
        <div style="font-size:19px;line-height:1.1;font-weight:900;letter-spacing:1px;color:#ffffff" translate="no">shootandrun</div>
        <div style="margin-top:4px;font-size:8px;line-height:1.3;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#ffffff">Laser Tag y realidad virtual en Murcia</div>
        <div style="display:inline-block;margin-top:12px;padding:5px 14px;background:#ffe600;color:#090909;font-size:23px;line-height:1.1;font-weight:900;text-transform:uppercase;letter-spacing:1px">Bono regalo</div>
        <div style="margin-top:13px;font-size:11px;font-style:italic;color:#ffffff">Para</div>
        <div style="margin-top:4px;padding:6px 10px;background:#fff4b8;border:2px solid #ffe600;border-radius:8px;color:#090909;font-size:18px;line-height:1.15;font-weight:700;font-style:italic;overflow-wrap:anywhere">${esc(b.destinatario_nombre)}</div>
        <div style="margin-top:10px;color:#ffe600;font-size:16px;line-height:1.15;font-weight:800;text-transform:uppercase">${esc(experiencia)}</div>
        <div style="margin-top:5px;color:#ffffff;font-size:11px;line-height:1.35;font-weight:600">${personas} · ${esc(edadMinimaTexto(b.experiencia))}</div>
        ${b.dedicatoria ? `<div style="margin-top:9px;color:#ffffff;font-size:12px;line-height:1.3;font-style:italic;overflow-wrap:anywhere">«${esc(b.dedicatoria)}»</div>` : ""}
        <div style="margin-top:7px;color:#ffffff;font-size:12px;line-height:1.3;font-weight:600;overflow-wrap:anywhere"><span style="font-style:italic">De:</span> ${esc(b.de_nombre)}</div>
        <div style="margin-top:13px;padding:7px 12px;background:#ffe600;border-radius:6px;color:#090909">
          <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:1px">Código de canje</div>
          <div style="margin-top:2px;font-size:18px;line-height:1.2;font-weight:900;letter-spacing:1px;white-space:nowrap">${esc(b.codigo)}</div>
          ${b.caduca_at ? `<div style="margin-top:3px;font-size:10px;font-weight:600">Válido hasta el ${fechaMadrid(b.caduca_at)}</div>` : ""}
        </div>
      </td>
      <td width="21%" style="width:21%">&nbsp;</td>
    </tr>
  </table>`;
}

export function construirCorreoBonoActivo(b: BonoCorreoActivo): { html: string; subject: string } {
  const cuerpo = construirCuerpoBonoActivo(b);
  return {
    html: plantilla("¡Tu bono-regalo está listo!", cuerpo),
    subject: `🎁 Tu bono-regalo de shootandrun para ${b.destinatario_nombre}`,
  };
}

export function construirCuerpoBonoActivo(b: BonoCorreoActivo): string {
  const url = `${SITE_URL}/bono/${encodeURIComponent(b.token)}`;
  return `
    <p style="font-size:18px;margin-top:0">¡Hola ${esc(b.comprador_nombre)}! 🎉</p>
    <p>Hemos confirmado el pago. Aquí tienes el bono-regalo para <strong style="color:#fff">${esc(b.destinatario_nombre)}</strong>.</p>
    ${vistaPreviaBono(b)}
    <p style="text-align:center;margin:22px 0 8px"><a href="${url}" style="display:inline-block;background:#ffe600;color:#090909 !important;text-decoration:none;padding:14px 24px;border-radius:7px;font-weight:800">Descargar o imprimir el bono en A5</a></p>
    <p style="text-align:center;font-size:12px;color:#aaa">Si el botón no funciona, abre este enlace:<br><a href="${url}" style="color:#ffe600;overflow-wrap:anywhere">${url}</a></p>
    <p>Desde ese enlace puedes imprimirlo en tamaño A5 horizontal, guardarlo como PDF o reenviarlo a quien quieras. Este correo solo te llega a ti, así que la sorpresa está a salvo.</p>
    <p><strong style="color:#fff">¿Cómo se usa?</strong> Al reservar en <a href="${SITE_URL}/reservar">${SITE_URL.replace("https://", "")}/reservar</a>, se escribe el código en el apartado «¿Tienes un bono-regalo?».</p>
    <p style="font-size:13px;color:#aaa;margin-bottom:6px"><strong>Condiciones de canje</strong></p>
    ${condiciones()}
  `;
}
