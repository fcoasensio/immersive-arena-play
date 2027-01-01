import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Helmet } from "react-helmet-async";
import { Loader2, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import BonoRegaloCard, { type TemaBono } from "@/components/bonos/BonoRegaloCard";
import type { ExperienciaBono } from "@/lib/bonosRegalo";

type BonoPublico = {
  codigo: string;
  experiencia: ExperienciaBono;
  num_personas: number;
  destinatario_nombre: string;
  de_nombre: string;
  dedicatoria: string | null;
  estado: "activo" | "canjeado";
  caduca_at: string | null;
};

const PRINT_CSS = `
@media print {
  @page { size: A5 landscape; margin: 0; }
  html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  body * { visibility: hidden !important; }
  .bono-print, .bono-print * { visibility: visible !important; }
  .bono-print { position: fixed !important; left: 0 !important; top: 0 !important; width: 210mm !important; height: 148mm !important; border-radius: 0 !important; border: 0 !important; }
}`;

const BonoImprimible = () => {
  const { token } = useParams();
  const [tema, setTema] = useState<TemaBono>("neon");
  const tokenValido = !!token && /^[a-f0-9]{40}$/.test(token);

  const { data: bono, isLoading, isError } = useQuery({
    queryKey: ["bono-regalo", token],
    enabled: tokenValido,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("ver-bono-regalo", { body: { token } });
      if (error) throw error;
      return (data as { bono: BonoPublico }).bono;
    },
  });

  return (
    <main className="min-h-screen bg-background text-foreground px-4 py-8">
      <Helmet>
        <title>Tu bono-regalo | shootandrun</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <style>{PRINT_CSS}</style>

      <div className="mx-auto max-w-[210mm] space-y-6">
        {isLoading && tokenValido && (
          <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={32} /></div>
        )}

        {(!tokenValido || isError) && (
          <div className="text-center py-24 space-y-4">
            <h1 className="font-display text-2xl font-bold">No encontramos este bono</h1>
            <p className="text-muted-foreground">El enlace no es correcto o el bono todavía no está activo. Si acabas de pagarlo, espera a recibir el correo de confirmación.</p>
            <Button asChild variant="outline"><Link to="/bonos-regalo">Ir a bonos-regalo</Link></Button>
          </div>
        )}

        {bono && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-display text-xl font-bold">Tu bono-regalo</h1>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-md border border-border overflow-hidden text-sm" role="group" aria-label="Diseño del bono">
                  {(["neon", "claro"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTema(t)}
                      aria-pressed={tema === t}
                      className={`px-3 py-2 font-semibold transition-colors ${tema === t ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
                    >
                      {t === "neon" ? "Ilustrado" : "Claro (menos tinta)"}
                    </button>
                  ))}
                </div>
                <Button onClick={() => window.print()}><Printer /> Imprimir o guardar PDF</Button>
              </div>
            </div>

            <BonoRegaloCard
              className="bono-print"
              tema={tema}
              experiencia={bono.experiencia}
              numPersonas={bono.num_personas}
              destinatario={bono.destinatario_nombre}
              de={bono.de_nombre}
              dedicatoria={bono.dedicatoria}
              codigo={bono.codigo}
              caducaAt={bono.caduca_at}
              canjeado={bono.estado === "canjeado"}
            />

            <div className="text-sm text-muted-foreground space-y-1">
              <p>El bono está preparado para papel <strong className="text-foreground">A5 en horizontal</strong>. En la ventana de impresión elige «A5», orientación horizontal, sin márgenes y activa «Gráficos de fondo» para conservar los colores.</p>
              <p>Para usarlo, escribe el código en el apartado «¿Tienes un bono-regalo?» al <Link to="/reservar" className="text-primary underline">hacer la reserva</Link>.</p>
            </div>
          </>
        )}
      </div>
    </main>
  );
};

export default BonoImprimible;
