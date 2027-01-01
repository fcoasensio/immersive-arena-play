import { useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { toast } from "sonner";
import { CheckCircle2, Crosshair, Glasses, Loader2, Minus, Plus, Shuffle } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import BonoRegaloCard, { type TemaBono } from "@/components/bonos/BonoRegaloCard";
import MetodoPagoSelector from "@/components/pagos/MetodoPagoSelector";
import { iniciarPagoTarjeta, type MetodoPago } from "@/lib/pagosSumup";
import { supabase } from "@/integrations/supabase/client";
import { absoluteUrl, breadcrumbJsonLd } from "@/lib/siteData";
import {
  CONDICIONES_BONO, MAX_PERSONAS_BONO, PRECIO_BONO_POR_PERSONA, importeBono, type ExperienciaBono,
} from "@/lib/bonosRegalo";

const experiencias: { value: ExperienciaBono; label: string; desc: string; edad: string; icon: typeof Crosshair }[] = [
  { value: "laser_tag", label: "Laser Tag", desc: "Combates tácticos en la pista", edad: "Edad mínima: 8 años", icon: Crosshair },
  { value: "realidad_virtual", label: "Realidad Virtual", desc: "Free roaming multijugador", edad: "Edad mínima: 12 años", icon: Glasses },
  { value: "a_elegir", label: "A elegir", desc: "Quien lo recibe decide entre las dos", edad: "Según la experiencia elegida", icon: Shuffle },
];

const schema = z.object({
  experiencia: z.enum(["laser_tag", "realidad_virtual", "a_elegir"]),
  num_personas: z.number().int().min(1).max(MAX_PERSONAS_BONO),
  destinatario_nombre: z.string().trim().min(1, "Indica para quién es el bono").max(60, "Máximo 60 caracteres"),
  de_nombre: z.string().trim().min(1, "Indica de parte de quién").max(60, "Máximo 60 caracteres"),
  dedicatoria: z.string().trim().max(180, "Máximo 180 caracteres").optional(),
  comprador_nombre: z.string().trim().min(2, "Nombre requerido").max(120),
  comprador_email: z.string().trim().email("Email no válido").max(255),
  comprador_telefono: z.string().trim().min(9, "Teléfono no válido").max(20).regex(/^[+\d\s-]+$/, "Teléfono no válido"),
  acepta_condiciones: z.boolean().refine((v) => v === true, "Debes aceptar las condiciones para continuar"),
});
type Values = z.infer<typeof schema>;

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Bonos-regalo de Laser Tag y Realidad Virtual",
    description: "Regala una experiencia de Laser Tag o Realidad Virtual en shootandrun, Alcantarilla (Murcia).",
    url: absoluteUrl("/bonos-regalo"),
  },
  breadcrumbJsonLd([
    { name: "Inicio", path: "/" },
    { name: "Bonos-regalo", path: "/bonos-regalo" },
  ]),
];

const BonosRegalo = () => {
  const [tema, setTema] = useState<TemaBono>("neon");
  const [metodo, setMetodo] = useState<MetodoPago>("tarjeta");
  const [redirigiendo, setRedirigiendo] = useState(false);
  const [enviado, setEnviado] = useState<{ importe: number; referencia: string; email: string } | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      experiencia: "laser_tag",
      num_personas: 2,
      destinatario_nombre: "",
      de_nombre: "",
      dedicatoria: "",
      comprador_nombre: "",
      comprador_email: "",
      comprador_telefono: "",
      acepta_condiciones: false,
    },
  });
  const v = form.watch();
  const total = importeBono(v.num_personas || 1);

  const onSubmit = async (data: Values) => {
    const { data: res, error } = await supabase.functions.invoke("solicitar-bono-regalo", { body: { ...data, metodo_pago: metodo } });
    if (error) {
      const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
      toast.error(body?.error || "No se pudo enviar la solicitud. Inténtalo de nuevo.");
      return;
    }
    if (metodo === "tarjeta") {
      try {
        setRedirigiendo(true);
        window.location.assign(await iniciarPagoTarjeta("bono", res.id));
        return;
      } catch (e) {
        // La solicitud ya está guardada: se ofrece el pago por Bizum.
        setRedirigiendo(false);
        toast.warning(`${e instanceof Error ? e.message : "No se pudo abrir el pago con tarjeta."} Tu solicitud está guardada: puedes pagarla por Bizum.`);
      }
    }
    setEnviado({ importe: res.importe, referencia: res.referencia, email: data.comprador_email });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const title = "Bonos-regalo de Laser Tag y Realidad Virtual | shootandrun";
  const description = "Regala una experiencia de Laser Tag o Realidad Virtual en Alcantarilla (Murcia). Bono personalizado con dedicatoria, listo para imprimir. 20 € por persona.";

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href="https://shootandrun.es/bonos-regalo" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content="https://shootandrun.es/bonos-regalo" />
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      </Helmet>
      <Navbar />

      <main className="pt-16">
        <section className="py-12 md:py-20 bg-grid">
          <div className="container mx-auto px-4 max-w-6xl">
            <div className="text-center mb-10">
              <h1 className="font-display text-3xl md:text-4xl font-bold uppercase tracking-tight">
                Regala una <span className="text-primary text-glow-blue">experiencia</span>
              </h1>
              <p className="mt-3 text-muted-foreground font-body text-lg max-w-2xl mx-auto">
                Bono-regalo de Laser Tag o Realidad Virtual, con nombre y dedicatoria, listo para imprimir. {PRECIO_BONO_POR_PERSONA} € por persona.
              </p>
            </div>

            {enviado ? (
              <div className="max-w-xl mx-auto bg-card border border-border rounded-2xl p-6 md:p-8 text-center space-y-5">
                <div className="w-16 h-16 mx-auto rounded-full bg-primary flex items-center justify-center">
                  <CheckCircle2 size={32} className="text-primary-foreground" />
                </div>
                <h2 className="font-display text-2xl font-bold">¡Solicitud recibida!</h2>
                <p className="text-muted-foreground">Solo falta el pago para activar tu bono:</p>
                <div className="rounded-xl border border-primary/40 bg-primary/5 p-5 space-y-2">
                  <p className="font-display text-lg font-bold text-primary">Bizum de {enviado.importe} € al 606 323 053</p>
                  <p className="text-sm text-muted-foreground">Concepto: <span className="text-foreground font-semibold select-all">{enviado.referencia}</span></p>
                  <p className="text-xs text-muted-foreground">También puedes pagarlo en nuestro local.</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  En cuanto confirmemos el pago, enviaremos el bono con su código a <span className="text-foreground font-medium">{enviado.email}</span>, listo para imprimir en A5. Te hemos mandado estas instrucciones por correo; si no lo ves, revisa la carpeta de spam.
                </p>
                <Button variant="outline" onClick={() => { setEnviado(null); form.reset(); }}>Regalar otro bono</Button>
              </div>
            ) : (
              <div className="grid lg:grid-cols-2 gap-8 items-start">
                <div className="lg:sticky lg:top-24 space-y-3 lg:order-2">
                  <BonoRegaloCard
                    tema={tema}
                    experiencia={v.experiencia}
                    numPersonas={v.num_personas || 1}
                    destinatario={v.destinatario_nombre}
                    de={v.de_nombre}
                    dedicatoria={v.dedicatoria}
                  />
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">Vista previa del bono (A5)</span>
                    <div className="flex rounded-md border border-border overflow-hidden" role="group" aria-label="Diseño del bono">
                      {(["neon", "claro"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTema(t)}
                          aria-pressed={tema === t}
                          className={`px-3 py-1.5 font-semibold transition-colors ${tema === t ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
                        >
                          {t === "neon" ? "Ilustrado" : "Claro"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">Podrás elegir el diseño ilustrado o el claro (gasta menos tinta) en el momento de imprimirlo.</p>
                </div>

                <div className="bg-card border border-border rounded-2xl p-6 md:p-8 lg:order-1">
                  <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
                      <fieldset>
                        <legend className="font-display text-lg font-bold mb-3">1. ¿Qué experiencia regalas?</legend>
                        <div className="grid sm:grid-cols-3 gap-3">
                          {experiencias.map((opt) => {
                            const selected = v.experiencia === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => form.setValue("experiencia", opt.value)}
                                className={`p-4 rounded-xl border-2 transition-all text-center ${selected ? "border-primary bg-primary/10 box-glow-blue" : "border-border bg-background hover:border-muted-foreground"}`}
                              >
                                <opt.icon size={28} className={`mx-auto mb-2 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                                <div className={`font-display text-sm font-bold ${selected ? "text-primary" : "text-foreground"}`}>{opt.label}</div>
                                <div className="text-xs text-muted-foreground mt-1">{opt.desc}</div>
                                <div className="text-[11px] text-muted-foreground mt-1">{opt.edad}</div>
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-xs text-muted-foreground mt-2">Cada bono vale para una sola experiencia: Laser Tag y Realidad Virtual no se combinan.</p>
                      </fieldset>

                      <fieldset>
                        <legend className="font-display text-lg font-bold mb-3">2. ¿Para cuántas personas?</legend>
                        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background p-4">
                          <div className="flex items-center gap-3">
                            <Button type="button" variant="outline" size="icon" aria-label="Quitar una persona" disabled={v.num_personas <= 1} onClick={() => form.setValue("num_personas", v.num_personas - 1)}><Minus /></Button>
                            <span className="font-display text-2xl font-bold w-10 text-center" aria-live="polite">{v.num_personas}</span>
                            <Button type="button" variant="outline" size="icon" aria-label="Añadir una persona" disabled={v.num_personas >= MAX_PERSONAS_BONO} onClick={() => form.setValue("num_personas", v.num_personas + 1)}><Plus /></Button>
                          </div>
                          <div className="text-right">
                            <div className="text-xs text-muted-foreground">{v.num_personas} × {PRECIO_BONO_POR_PERSONA} €</div>
                            <div className="font-display text-2xl font-bold text-primary">{total} €</div>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground mt-2">
                          Puedes regalar desde 1 persona. Al reservar, el grupo debe ser de al menos 6 personas en Laser Tag o 2 en Realidad Virtual; si el bono cubre a menos, se abona la diferencia.
                        </p>
                      </fieldset>

                      <fieldset className="space-y-4">
                        <legend className="font-display text-lg font-bold mb-3">3. Personaliza el bono</legend>
                        <div className="grid sm:grid-cols-2 gap-4">
                          <FormField control={form.control} name="destinatario_nombre" render={({ field }) => (
                            <FormItem><FormLabel>Para (quien lo recibe)</FormLabel><FormControl><Input placeholder="Lucía" maxLength={60} {...field} /></FormControl><FormMessage /></FormItem>
                          )} />
                          <FormField control={form.control} name="de_nombre" render={({ field }) => (
                            <FormItem><FormLabel>De parte de</FormLabel><FormControl><Input placeholder="Tus tíos" maxLength={60} {...field} /></FormControl><FormMessage /></FormItem>
                          )} />
                        </div>
                        <FormField control={form.control} name="dedicatoria" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Dedicatoria (opcional)</FormLabel>
                            <FormControl><Textarea rows={3} maxLength={180} placeholder="¡Feliz cumpleaños! Prepárate para la batalla." {...field} /></FormControl>
                            <div className="text-xs text-muted-foreground text-right">{(field.value || "").length}/180</div>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </fieldset>

                      <fieldset className="space-y-4">
                        <legend className="font-display text-lg font-bold mb-1">4. Tus datos</legend>
                        <p className="text-xs text-muted-foreground">El bono se envía solo a tu correo, nunca a quien lo recibe: tú decides cuándo dárselo.</p>
                        <FormField control={form.control} name="comprador_nombre" render={({ field }) => (
                          <FormItem><FormLabel>Nombre y apellidos</FormLabel><FormControl><Input autoComplete="name" placeholder="Juan Pérez" {...field} /></FormControl><FormMessage /></FormItem>
                        )} />
                        <div className="grid sm:grid-cols-2 gap-4">
                          <FormField control={form.control} name="comprador_email" render={({ field }) => (
                            <FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" autoComplete="email" placeholder="tu@email.com" {...field} /></FormControl><FormMessage /></FormItem>
                          )} />
                          <FormField control={form.control} name="comprador_telefono" render={({ field }) => (
                            <FormItem><FormLabel>Teléfono</FormLabel><FormControl><Input type="tel" autoComplete="tel" placeholder="600 000 000" {...field} /></FormControl><FormMessage /></FormItem>
                          )} />
                        </div>
                        <FormField control={form.control} name="acepta_condiciones" render={({ field }) => (
                          <FormItem>
                            <div className="flex items-start gap-3">
                              <FormControl><Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" /></FormControl>
                              <FormLabel className="text-sm font-normal text-muted-foreground leading-snug">
                                Acepto las <a href="#condiciones" className="text-primary underline">condiciones de canje</a> y la <Link to="/politica-privacidad" className="text-primary underline">política de privacidad</Link>.
                              </FormLabel>
                            </div>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </fieldset>

                      <fieldset>
                        <legend className="font-display text-lg font-bold mb-3">5. ¿Cómo quieres pagar?</legend>
                        <MetodoPagoSelector value={metodo} onChange={setMetodo} />
                      </fieldset>

                      <div className="space-y-2">
                        <Button type="submit" size="lg" className="w-full font-display tracking-wide" disabled={form.formState.isSubmitting || redirigiendo}>
                          {form.formState.isSubmitting || redirigiendo ? <Loader2 className="animate-spin" /> : null}
                          {redirigiendo ? "Abriendo el pago seguro…" : form.formState.isSubmitting ? "Enviando…" : metodo === "tarjeta" ? `Pagar con tarjeta · ${total} €` : `Solicitar bono · ${total} €`}
                        </Button>
                        <p className="text-xs text-muted-foreground text-center">
                          {metodo === "tarjeta"
                            ? "Te llevaremos a la página de pago seguro de SumUp. Al completar el pago recibirás el bono por correo al momento."
                            : "Pago por Bizum o en el local. Recibirás el bono por correo cuando confirmemos el pago."}
                        </p>
                      </div>
                    </form>
                  </Form>
                </div>
              </div>
            )}

            <section id="condiciones" className="mt-14 max-w-3xl mx-auto scroll-mt-24">
              <h2 className="font-display text-xl font-bold mb-4">Condiciones de canje</h2>
              <ol className="list-decimal pl-5 space-y-2 text-muted-foreground font-body">
                {CONDICIONES_BONO.map((c) => <li key={c}>{c}</li>)}
              </ol>
              <p className="mt-4 text-sm text-muted-foreground">
                ¿Ya tienes un bono? Escribe su código al <Link to="/reservar" className="text-primary underline">hacer tu reserva</Link>.
              </p>
            </section>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default BonosRegalo;
