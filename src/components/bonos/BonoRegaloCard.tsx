import { QRCodeSVG } from "qrcode.react";
import { Crosshair, Gift } from "lucide-react";
import { CONDICIONES_BONO, edadMinimaTexto, type ExperienciaBono } from "@/lib/bonosRegalo";
import { SITE_URL } from "@/lib/siteData";
import fondoBono from "@/assets/bonos/fondo-amarillo.webp.asset.json";

// Serve the CDN asset through the published Lovable host, including on custom domains.
const fondoBonoUrl = new URL(fondoBono.url, "https://shootandrunweb.lovable.app").href;

export type TemaBono = "neon" | "claro";

export type BonoRegaloCardProps = {
  experiencia: ExperienciaBono;
  numPersonas: number;
  destinatario: string;
  de: string;
  dedicatoria?: string | null;
  /** Sin código se muestra como vista previa. */
  codigo?: string | null;
  caducaAt?: string | null;
  canjeado?: boolean;
  tema?: TemaBono;
  className?: string;
};

const fecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" });

const BonoRegaloCard = ({
  experiencia, numPersonas, destinatario, de, dedicatoria, codigo, caducaAt, canjeado, tema = "neon", className = "",
}: BonoRegaloCardProps) => (
  <div className={`bono-card ${className}`} data-tema={tema}>
    <img className="bono-art" src={fondoBonoUrl} alt="" aria-hidden="true" />
    <div className="bono-inner">
          <div className="bono-brand">
            <span className="bono-brand-name" translate="no"><Crosshair strokeWidth={2.5} />shootandrun</span>
            <span className="bono-brand-sub">Laser Tag y realidad virtual en Murcia</span>
          </div>
          <div className="bono-tag">Bono regalo</div>
          <div className="bono-center" data-detallado={destinatario.length + de.length + (dedicatoria?.length || 0) > 120}>
          <div className="bono-personal">
            <span className="bono-etq">Para</span>
            <div className="bono-para">{destinatario || "…"}</div>
          </div>
          <div className="bono-exp" data-largo={experiencia !== "laser_tag"}>
            {experiencia === "laser_tag" && "Laser Tag"}
            {experiencia === "realidad_virtual" && "Realidad Virtual"}
            {experiencia === "a_elegir" && (<>Laser Tag <em>o</em> Realidad Virtual</>)}
          </div>
          <div className="bono-sub">
            {experiencia === "a_elegir" ? "Una experiencia a elegir · " : ""}
            {numPersonas} {numPersonas === 1 ? "persona" : "personas"} · {edadMinimaTexto(experiencia)}
          </div>

            {dedicatoria && <p className="bono-dedic">«{dedicatoria}»</p>}
            <div className="bono-de"><span className="bono-etq">De</span>{de || "…"}</div>
          </div>
        <div className="bono-side">
          {codigo ? (
            <div className="bono-qr">
              <QRCodeSVG value={`${SITE_URL}/admin?tab=bonos&bono=${codigo}`} level="M" marginSize={0} bgColor="#ffffff" fgColor="#0a0d14" />
            </div>
          ) : (
            <div className="bono-qr" data-vacio="true"><Gift /></div>
          )}
          <div className="bono-code-panel">
          <div className="bono-code-label">Código de canje</div>
          <div className="bono-codigo">{codigo || "BR-XXXX-XXXX"}</div>
          <div className="bono-validez">
            {caducaAt ? <>Válido hasta el <strong>{fecha(caducaAt)}</strong></> : "Válido 6 meses desde el pago"}
          </div>
          </div>
        </div>

      <div className="bono-foot">
        <div className="bono-cond-titulo">Condiciones de canje</div>
        <ol className="bono-cond">
          {CONDICIONES_BONO.map((c) => <li key={c}>{c}</li>)}
        </ol>
        <div className="bono-contacto">
          Reserva en <span translate="no">shootandrun.es/reservar</span> · 606 323 053 · Avda. Fernando III El Santo, 24 · Alcantarilla (Murcia)
        </div>
      </div>
    </div>
    {canjeado && <div className="bono-sello">Canjeado</div>}
  </div>
);

export default BonoRegaloCard;
