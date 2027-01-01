import { CreditCard, Smartphone } from "lucide-react";
import type { MetodoPago } from "@/lib/pagosSumup";

const opciones: { value: MetodoPago; label: string; desc: string; icon: typeof CreditCard }[] = [
  { value: "tarjeta", label: "Tarjeta", desc: "Pago seguro al momento. También Apple Pay y Google Pay.", icon: CreditCard },
  { value: "bizum", label: "Bizum", desc: "Te enviamos los datos por correo y lo confirmamos a mano.", icon: Smartphone },
];

const MetodoPagoSelector = ({ value, onChange }: { value: MetodoPago; onChange: (m: MetodoPago) => void }) => (
  <div className="grid sm:grid-cols-2 gap-3" role="group" aria-label="Forma de pago">
    {opciones.map((o) => {
      const selected = value === o.value;
      return (
        <button
          key={o.value}
          type="button"
          aria-pressed={selected}
          onClick={() => onChange(o.value)}
          className={`p-4 rounded-xl border-2 transition-all text-left flex gap-3 ${selected ? "border-primary bg-primary/10" : "border-border bg-background hover:border-muted-foreground"}`}
        >
          <o.icon size={22} className={`shrink-0 mt-0.5 ${selected ? "text-primary" : "text-muted-foreground"}`} />
          <span>
            <span className={`block font-display text-sm font-bold ${selected ? "text-primary" : "text-foreground"}`}>{o.label}</span>
            <span className="block text-xs text-muted-foreground mt-1">{o.desc}</span>
          </span>
        </button>
      );
    })}
  </div>
);

export default MetodoPagoSelector;
