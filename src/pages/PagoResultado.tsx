import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { consultarPago, iniciarPagoTarjeta } from "@/lib/pagosSumup";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mientras SumUp no confirme, se vuelve a preguntar cada 3 segundos durante un minuto.
const ESPERA_MAXIMA_MS = 60_000;

const PagoResultado = () => {
  const { id = "" } = useParams();
  const valido = UUID.test(id);
  const [reintentando, setReintentando] = useState(false);

  const inicio = useRef(Date.now());
  const esperando = () => Date.now() - inicio.current < ESPERA_MAXIMA_MS;
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["pago-sumup", id],
    queryFn: () => consultarPago(id),
    enabled: valido,
    retry: 1,
    refetchInterval: (q) =>
      q.state.data?.estado === "pendiente" && esperando() ? 3000 : false,
  });

  const reintentar = async () => {
    if (!data) return;
    setReintentando(true);
    try {
      window.location.assign(await iniciarPagoTarjeta(data.tipo, data.entidadId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir el pago con tarjeta.");
      setReintentando(false);
    }
  };

  const esBono = data?.tipo === "bono";
  const comprobando = data?.estado === "pendiente" && esperando();
  const bizum = data && (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-5 space-y-2 text-left">
      <p className="font-display font-bold text-primary">También puedes pagar por Bizum</p>
      <p className="text-sm text-muted-foreground">
        Envía <span className="text-foreground font-semibold">{data.importe} €</span> al <span className="text-foreground font-semibold">606 323 053</span>
        {data.referenciaBizum ? <> con el concepto <span className="text-foreground font-semibold select-all">{data.referenciaBizum}</span></> : <> indicando tu nombre y la fecha de la reserva</>}.
        Lo confirmaremos en cuanto lo recibamos.
      </p>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>Estado del pago | shootandrun</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <Navbar />
      <main className="pt-16">
        <section className="py-16 md:py-24 bg-grid">
          <div className="container mx-auto px-4 max-w-xl">
            <div className="bg-card border border-border rounded-2xl p-6 md:p-8 text-center space-y-5" aria-live="polite">
              {!valido || isError || (!isLoading && !data) ? (
                <>
                  <XCircle size={48} className="mx-auto text-destructive" />
                  <h1 className="font-display text-2xl font-bold">No encontramos este pago</h1>
                  <p className="text-muted-foreground">Si has pagado y no recibes nuestro correo en unos minutos, escríbenos al 606 323 053.</p>
                  <Button asChild variant="outline"><Link to="/">Volver al inicio</Link></Button>
                </>
              ) : isLoading || comprobando ? (
                <>
                  <Loader2 size={48} className="mx-auto animate-spin text-primary" />
                  <h1 className="font-display text-2xl font-bold">Comprobando tu pago…</h1>
                  <p className="text-muted-foreground">Estamos esperando la confirmación del banco. No cierres esta página; suele tardar unos segundos.</p>
                </>
              ) : data!.estado === "pagado" ? (
                <>
                  <div className="w-16 h-16 mx-auto rounded-full bg-primary flex items-center justify-center">
                    <CheckCircle2 size={32} className="text-primary-foreground" />
                  </div>
                  <h1 className="font-display text-2xl font-bold">¡Pago confirmado!</h1>
                  {esBono ? (
                    <p className="text-muted-foreground">
                      Hemos recibido tus <span className="text-foreground font-semibold">{data!.importe} €</span>. Tu bono-regalo ya está activo y te lo hemos enviado por correo, con su código y listo para imprimir en A5. Si no lo ves, revisa la carpeta de spam.
                    </p>
                  ) : (
                    <p className="text-muted-foreground">
                      Hemos recibido el anticipo de <span className="text-foreground font-semibold">{data!.importe} €</span>. Revisaremos tu reserva y te enviaremos la confirmación por correo. El resto se paga el día del evento.
                    </p>
                  )}
                  <Button asChild variant="outline"><Link to="/">Volver al inicio</Link></Button>
                </>
              ) : data!.estado === "pendiente" ? (
                <>
                  <Loader2 size={48} className="mx-auto text-muted-foreground" />
                  <h1 className="font-display text-2xl font-bold">Todavía no tenemos la confirmación</h1>
                  <p className="text-muted-foreground">
                    Si has completado el pago, puede tardar un poco más: te avisaremos por correo en cuanto llegue. Si no lo terminaste, puedes volver a intentarlo.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3">
                    <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>{isFetching && <Loader2 className="animate-spin" />} Comprobar de nuevo</Button>
                    {data!.reintentable && <Button onClick={reintentar} disabled={reintentando}>{reintentando && <Loader2 className="animate-spin" />} Pagar con tarjeta</Button>}
                  </div>
                  {data!.reintentable && bizum}
                </>
              ) : (
                <>
                  <XCircle size={48} className="mx-auto text-destructive" />
                  <h1 className="font-display text-2xl font-bold">El pago no se ha completado</h1>
                  <p className="text-muted-foreground">
                    No se te ha cobrado nada. {data!.reintentable
                      ? (esBono ? "Tu solicitud de bono sigue guardada: puedes intentarlo otra vez." : "Tu reserva sigue guardada con la hora bloqueada: puedes intentarlo otra vez.")
                      : (esBono ? "Esta solicitud de bono ya no está pendiente de pago." : "Esta reserva ya no está pendiente de pago.")}
                  </p>
                  {data!.reintentable && (
                    <>
                      <Button onClick={reintentar} disabled={reintentando} size="lg">{reintentando && <Loader2 className="animate-spin" />} Reintentar el pago con tarjeta</Button>
                      {bizum}
                    </>
                  )}
                  {!data!.reintentable && <Button asChild variant="outline"><Link to={esBono ? "/bonos-regalo" : "/reservar"}>{esBono ? "Ir a bonos-regalo" : "Ir a reservar"}</Link></Button>}
                </>
              )}
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default PagoResultado;
