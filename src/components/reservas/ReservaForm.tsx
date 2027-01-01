import { validarDocumentoEspanol, normalizarDocumento, normalizarNombre, provinciaDesdeCP } from "@/lib/validacionEs";
import { useState, useEffect, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { addHours, format } from "date-fns";
import { es } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  Crosshair, Glasses, PartyPopper, Users, Wine,
  ArrowLeft, ArrowRight, Loader2, CheckCircle2, CreditCard, Gift, X,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { MIN_PERSONAS_RESERVA } from "@/lib/bonosRegalo";
import MetodoPagoSelector from "@/components/pagos/MetodoPagoSelector";
import { iniciarPagoTarjeta, type MetodoPago } from "@/lib/pagosSumup";
import { useConfiguracion, type ConfigValues } from "@/hooks/useConfiguracion";

const tipoOptions = [
  { value: "cumpleanos", label: "Cumpleaños", icon: PartyPopper, desc: "El cumple más épico", hasMenu: true },
  { value: "grupos", label: "Grupos / Amigos", icon: Users, desc: "Acción con tu grupo", hasMenu: false },
  { value: "despedida", label: "Despedida", icon: Wine, desc: "Despedida inolvidable", hasMenu: false },
] as const;

const actividadOptions = [
  { value: "laser_tag", label: "Láser Tag", icon: Crosshair, desc: "Combates tácticos en 1200m²" },
  { value: "realidad_virtual", label: "Realidad Virtual", icon: Glasses, desc: "Free roam multijugador" },
] as const;

function calcularPrecio(
  fecha: Date | undefined,
  numParticipantes: number,
  config: ConfigValues,
  festivos: string[],
  precioPorPersona: number
): { base: number; final: number; recargo: number } {
  let recargo = 0;

  if (fecha) {
    const dia = fecha.getDay();
    const fechaStr = format(fecha, "yyyy-MM-dd");
    const esFestivo = festivos.includes(fechaStr);
    if (dia === 6 || dia === 0 || esFestivo) {
      recargo = config.recargo_finde_festivo;
    }
  }

  const base = precioPorPersona * numParticipantes;
  const final_ = base + recargo * numParticipantes;
  return { base, final: final_, recargo };
}

function getDuracion(tipo: string, _actividad: string): "90" | "150" {
  return tipo === "cumpleanos" ? "150" : "90";
}

function getMaxParticipantes(actividad: string, config: ConfigValues): number {
  if (actividad === "realidad_virtual") return config.max_participantes_realidad_virtual;
  
  return config.max_participantes_laser_tag;
}

// Los grupos no se mezclan: Realidad Virtual admite reservas desde 2 personas.
function getMinParticipantes(actividad: string, config: ConfigValues): number {
  if (actividad === "realidad_virtual") return MIN_PERSONAS_RESERVA.realidad_virtual;
  return config.min_participantes;
}

type BonoAplicado = { codigo: string; importe: number; sinAnticipo: boolean };

function buildSchema(config: ConfigValues) {
  const minDate = addHours(new Date(), config.antelacion_horas);
  return {
    minDate,
    schema: z.object({
      tipo_reserva: z.enum(["cumpleanos", "grupos", "despedida"]),
      actividad: z.enum(["laser_tag", "realidad_virtual"]),
      nombre_completo: z.string().trim().min(2, "Nombre requerido").max(200),
      telefono: z.string().trim().min(9, "Teléfono inválido").max(15),
      email: z.string().trim().email("Email inválido"),
      dni_cif: z.string().trim().min(8, "DNI/NIE/CIF requerido").max(20)
        .refine(validarDocumentoEspanol, "Documento no válido: revisa números y letra"),
      direccion: z.string().trim().min(5, "Dirección requerida").max(300),
      codigo_postal: z.string().trim().refine((c) => provinciaDesdeCP(c) !== null, "Código postal no válido (5 cifras)"),
      poblacion: z.string().trim().min(2, "Población requerida").max(120),
      provincia: z.string().trim().min(2, "Provincia requerida"),
      fecha: z.date({ required_error: "Selecciona una fecha" }).refine(
        (d) => d >= minDate, `La reserva debe hacerse con al menos ${config.antelacion_horas}h de antelación`
      ),
      hora: z.string().min(1, "Selecciona una hora"),
      duracion: z.enum(["90", "150", "270"]),
      num_participantes: z.number()
        .min(Math.min(config.min_participantes, MIN_PERSONAS_RESERVA.realidad_virtual), "Número de participantes no válido"),
      nombre_menor: z.string().optional(),
      edad_menor: z.number().optional(),
      tematica_invitacion: z.string().optional(),
      notas: z.string().max(500).optional(),
    }).refine((data) => {
      if (data.tipo_reserva === "cumpleanos") {
        return !!data.nombre_menor && !!data.edad_menor;
      }
      return true;
    }, { message: "Datos del menor requeridos para cumpleaños", path: ["nombre_menor"] })
    .refine((data) => {
      if (data.tipo_reserva === "cumpleanos" && data.edad_menor) {
        if (data.actividad === "realidad_virtual") return data.edad_menor >= 12;
        if (data.actividad === "laser_tag") return data.edad_menor >= 8;
      }
      return true;
    }, { message: "Edad mínima: 8 años para Láser Tag, 12 años para Realidad Virtual", path: ["edad_menor"] })
    .refine((data) => data.num_participantes >= getMinParticipantes(data.actividad, config), {
      message: "El grupo no llega al mínimo de participantes de esta actividad", path: ["num_participantes"],
    }),
  };
}

type ReservaValues = z.infer<ReturnType<typeof buildSchema>["schema"]>;

const STEPS = ["Tipo y Actividad", "Fecha y Hora", "Datos personales", "Confirmar"];

const ReservaForm = () => {
  const { config, loading: configLoading } = useConfiguracion();
  const { minDate, schema } = buildSchema(config);

  const [step, setStep] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [expiraAt, setExpiraAt] = useState<string | null>(null);
  const [bonoInput, setBonoInput] = useState("");
  const [bono, setBono] = useState<BonoAplicado | null>(null);
  const [bonoError, setBonoError] = useState<string | null>(null);
  const [checkingBono, setCheckingBono] = useState(false);
  const [sinAnticipoFinal, setSinAnticipoFinal] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("tarjeta");
  const [redirigiendo, setRedirigiendo] = useState(false);
  const [festivos, setFestivos] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [busyHours, setBusyHours] = useState<Record<string, boolean>>({});
  const [loadingHours, setLoadingHours] = useState(false);
  const [packPrices, setPackPrices] = useState<Record<string, number>>({ cumpleanos: 25, despedida: 20, grupos: 18 });

  useEffect(() => {
    supabase.from("festivos").select("fecha").then(({ data }) => {
      if (data) setFestivos(data.map((d: any) => d.fecha));
    });
    // Fetch pack prices
    supabase.from("packs").select("nombre, precio").eq("activo", true).then(({ data }) => {
      if (data) {
        const prices: Record<string, number> = { cumpleanos: 25, despedida: 20, grupos: 18 };
        data.forEach((p: any) => {
          const num = parseFloat((p.precio || "").replace(/[^0-9.,]/g, "").replace(",", "."));
          if (isNaN(num)) return;
          const n = (p.nombre || "").toLowerCase();
          if (n.includes("cumpleaños") || n.includes("cumpleanos")) prices.cumpleanos = num;
          else if (n.includes("despedida")) prices.despedida = num;
          else prices.grupos = num;
        });
        setPackPrices(prices);
      }
    });
  }, []);

  const fetchHoursAvailability = useCallback(async (fecha: Date) => {
    setLoadingHours(true);
    setBusyHours({});
    const dateStr = format(fecha, "yyyy-MM-dd");
    const duracion = form.getValues("duracion") || "90";

    try {
      // Use a short window (1 min) so each slot only checks its own start time,
      // not the full event duration which would block adjacent slots.
      const checks = config.horas_disponibles.map(async (hora) => {
        const { data } = await supabase.functions.invoke("check-calendar-availability", {
          body: { date: dateStr, time: hora, duration: "1" },
        });
        return { hora, busy: data?.available === false };
      });

      const results = await Promise.all(checks);
      const map: Record<string, boolean> = {};
      results.forEach((r) => { map[r.hora] = r.busy; });
      setBusyHours(map);
    } catch (e) {
      console.error("Error fetching hours availability:", e);
    } finally {
      setLoadingHours(false);
    }
  }, [config.horas_disponibles]);

  const form = useForm<ReservaValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      tipo_reserva: "grupos",
      actividad: "laser_tag",
      duracion: "90",
      num_participantes: 10,
      nombre_completo: "",
      telefono: "",
      email: "",
      dni_cif: "",
      direccion: "",
      codigo_postal: "",
      poblacion: "",
      provincia: "",
      hora: "",
      notas: "",
      nombre_menor: "",
      tematica_invitacion: "",
    },
  });

  const [poblaciones, setPoblaciones] = useState<string[]>([]);
  const onCpChange = async (cp: string) => {
    const prov = provinciaDesdeCP(cp);
    form.setValue("provincia", prov ?? "", { shouldValidate: !!prov });
    setPoblaciones([]);
    if (!prov) return;
    try {
      const r = await fetch(`https://api.zippopotam.us/es/${cp.trim()}`);
      if (!r.ok) return;
      const j = await r.json();
      const lista: string[] = Array.from(new Set<string>((j.places || []).map((p: any) => String(p["place name"]).toLocaleUpperCase("es-ES"))));
      setPoblaciones(lista);
      if (lista.length === 1) form.setValue("poblacion", lista[0], { shouldValidate: true });
      else if (lista.length > 1) form.setValue("poblacion", "");
    } catch { /* el cliente la escribe a mano */ }
  };
  const watchAll = form.watch();
  const precioPorPersona = packPrices[watchAll.tipo_reserva] || packPrices.grupos;
  const precio = calcularPrecio(watchAll.fecha, watchAll.num_participantes || 10, config, festivos, precioPorPersona);

  const descuentoBono = bono ? Math.min(bono.importe, precio.final) : 0;

  // El bono se valida para una actividad y un grupo concretos: si cambian, hay que volver a aplicarlo.
  useEffect(() => {
    setBono(null);
    setBonoError(null);
  }, [watchAll.actividad, watchAll.num_participantes]);

  const aplicarBono = async () => {
    if (!bonoInput.trim()) return;
    setCheckingBono(true);
    setBonoError(null);
    try {
      const { data, error } = await supabase.functions.invoke("validar-bono-regalo", {
        body: { codigo: bonoInput, actividad: watchAll.actividad, num_participantes: watchAll.num_participantes },
      });
      if (error) {
        const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
        setBono(null);
        setBonoError(body?.motivo || "No se pudo comprobar el bono. Inténtalo de nuevo.");
        return;
      }
      if (!data?.valido) {
        setBono(null);
        setBonoError(data?.motivo || "Este bono no se puede aplicar.");
        return;
      }
      setBono({ codigo: data.codigo, importe: data.importe, sinAnticipo: data.sinAnticipo });
      setBonoInput(data.codigo);
    } finally {
      setCheckingBono(false);
    }
  };

  const canAdvance = async () => {
    if (step === 0) return true;
    if (step === 1) {
      return await form.trigger(["fecha", "hora", "duracion", "num_participantes"]);
    }
    if (step === 2) {
      const fields: (keyof ReservaValues)[] = ["nombre_completo", "telefono", "email", "dni_cif", "direccion", "codigo_postal", "poblacion", "provincia"];
      if (watchAll.tipo_reserva === "cumpleanos") fields.push("nombre_menor", "edad_menor");
      return await form.trigger(fields);
    }
    return true;
  };

  const checkCalendarAvailability = async (): Promise<boolean> => {
    const fecha = form.getValues("fecha");
    const hora = form.getValues("hora");
    const duracion = form.getValues("duracion");
    if (!fecha || !hora) return true;

    setCheckingAvailability(true);
    try {
      const { data, error } = await supabase.functions.invoke("check-calendar-availability", {
        body: {
          date: format(fecha, "yyyy-MM-dd"),
          time: hora,
          duration: "1", // Only check the exact slot, not the full event duration
        },
      });

      if (error) {
        console.error("Error checking availability:", error);
        // Don't block reservation if calendar check fails
        return true;
      }

      if (data?.available === false) {
        toast.error(data.message || "Esa franja horaria no está disponible. Elige otra hora.");
        return false;
      }

      return true;
    } catch (e) {
      console.error("Calendar check error:", e);
      return true; // Don't block on error
    } finally {
      setCheckingAvailability(false);
    }
  };

  const next = async () => {
    if (!(await canAdvance())) return;
    // Check calendar availability when leaving step 1 (date/time)
    if (step === 1) {
      const available = await checkCalendarAvailability();
      if (!available) return;
    }
    setStep((s) => Math.min(s + 1, 3));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const prev = () => setStep((s) => Math.max(s - 1, 0));

  const onSubmit = async (raw: ReservaValues) => {
    const data = {
      ...raw,
      nombre_completo: normalizarNombre(raw.nombre_completo),
      dni_cif: normalizarDocumento(raw.dni_cif),
      poblacion: raw.poblacion.trim().toLocaleUpperCase("es-ES"),
    };
    setIsSubmitting(true);
    try {
      // Create reservation via secure edge function with rate limiting
      const { data: responseData, error } = await supabase.functions.invoke("create-reservation", {
        body: {
          tipo_reserva: data.tipo_reserva,
          actividad: data.actividad,
          nombre_completo: data.nombre_completo,
          telefono: data.telefono,
          email: data.email,
          dni_cif: data.dni_cif,
          direccion: data.direccion,
          codigo_postal: data.codigo_postal,
          poblacion: data.poblacion,
          provincia: data.provincia,
          fecha: format(data.fecha, "yyyy-MM-dd"),
          hora: data.hora,
          duracion: data.duracion,
          num_participantes: data.num_participantes,
          nombre_menor: data.nombre_menor || null,
          edad_menor: data.edad_menor || null,
          tematica_invitacion: data.tematica_invitacion || null,
          notas: data.notas || null,
          bono_codigo: bono?.codigo || null,
        },
      });

      if (error) {
        const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
        if (body?.campo === "bono") {
          setBono(null);
          setBonoError(body.error);
          toast.error(body.error);
          return;
        }
        throw error;
      }
      const bonoFinal = responseData?.bono as { codigo: string; descuento: number; sinAnticipo: boolean } | null;
      setSinAnticipoFinal(!!bonoFinal?.sinAnticipo);
      const insertedReserva = { id: responseData.id };
      setExpiraAt(responseData.expiraAt || null);

      // Si la reserva es sospechosa, no enviamos email al cliente ni creamos evento.
      // El backend ya ha avisado al admin internamente.
      if (responseData?.sospechosa) {
        setSubmitted(true);
        toast.success("¡Reserva recibida! Te contactaremos en breve para confirmarla.");
        return;
      }

      // Send email notifications via Resend edge function
      const tipoLabel = tipoOptions.find(t => t.value === data.tipo_reserva)?.label || data.tipo_reserva;
      const actLabel = actividadOptions.find(a => a.value === data.actividad)?.label || data.actividad;

      const ppPrice = packPrices[data.tipo_reserva] || packPrices.grupos;
      const precio = calcularPrecio(data.fecha, data.num_participantes, config, festivos, ppPrice);
      const { error: emailError } = await supabase.functions.invoke("send-reservation-notification", {
        body: {
          customerName: data.nombre_completo,
          customerEmail: data.email,
          customerPhone: data.telefono,
          customerDni: data.dni_cif,
          customerAddress: `${data.direccion}, ${data.poblacion} (${data.provincia})`,
          customerPostalCode: data.codigo_postal,
          reservationDate: format(data.fecha, "yyyy-MM-dd"),
          reservationTime: data.hora,
          numberOfPeople: data.num_participantes,
          activityType: data.actividad,
          reservationType: data.tipo_reserva,
          duration: data.duracion,
          priceBase: precio.base,
          priceFinal: precio.final,
          childName: data.nombre_menor || undefined,
          childAge: data.edad_menor || undefined,
          specialRequests: data.notas || undefined,
          videoInvitationTheme: data.tematica_invitacion || undefined,
          expiraAt: responseData.expiraAt || undefined,
          bonoCodigo: bonoFinal?.codigo,
          bonoDescuento: bonoFinal?.descuento,
          sinAnticipo: bonoFinal?.sinAnticipo,
        },
      });

      if (emailError) {
        console.error("Error sending email notification:", emailError);
      }

      // Create Google Calendar event (edge function saves event ID to DB)
      const { error: calError } = await supabase.functions.invoke("check-calendar-availability", {
        body: {
          action: "create",
          reservationId: insertedReserva.id,
          date: format(data.fecha, "yyyy-MM-dd"),
          time: data.hora,
          duration: data.duracion,
          customerName: data.nombre_completo,
          customerPhone: data.telefono,
          customerEmail: data.email,
          activityType: data.actividad,
          reservationType: data.tipo_reserva,
          numberOfPeople: data.num_participantes,
          notes: data.notas || undefined,
        },
      });

      if (calError) {
        console.error("Error creating calendar event:", calError);
      }

      // Anticipo con tarjeta: la reserva ya está guardada y se abre la página de pago segura.
      if (metodoPago === "tarjeta" && !bonoFinal?.sinAnticipo) {
        try {
          setRedirigiendo(true);
          window.location.assign(await iniciarPagoTarjeta("reserva", insertedReserva.id));
          return;
        } catch (e) {
          setRedirigiendo(false);
          setSubmitted(true);
          toast.warning(`${e instanceof Error ? e.message : "No se pudo abrir el pago con tarjeta."} Tu reserva está guardada: puedes pagar el anticipo por Bizum.`);
          return;
        }
      }

      setSubmitted(true);
      toast.success("¡Reserva registrada! Te hemos enviado un email de confirmación.");
    } catch (e: any) {
      console.error(e);
      toast.error("Error al enviar la reserva. Inténtalo de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (configLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    );
  }

  if (submitted) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="text-center py-12 space-y-6"
      >
        <div className="w-20 h-20 mx-auto rounded-full bg-primary flex items-center justify-center">
          <CheckCircle2 size={40} className="text-primary-foreground" />
        </div>
        <h3 className="font-display text-2xl font-bold">¡Reserva Registrada!</h3>
        {sinAnticipoFinal ? (
          <p className="text-muted-foreground max-w-md mx-auto">
            Te hemos enviado un email con los detalles. Tu bono-regalo cubre el anticipo, así que <span className="text-primary font-bold">no tienes que hacer ningún Bizum</span>: revisaremos la reserva y te la confirmaremos por correo.
          </p>
        ) : (
          <p className="text-muted-foreground max-w-md mx-auto">
            Te hemos enviado un email de confirmación con los detalles de tu reserva. Nos pondremos en contacto contigo para confirmar y gestionar el anticipo de <span className="text-primary font-bold">{config.anticipo}€</span>.
          </p>
        )}
        {expiraAt && (
          <div className="max-w-md mx-auto bg-destructive/10 border border-destructive/30 rounded-xl p-4 text-sm">
            <p className="font-semibold text-destructive">⏰ Tu hora queda bloqueada por tiempo limitado</p>
            <p className="text-muted-foreground mt-1">
              Tienes hasta las <span className="text-foreground font-medium">{format(new Date(expiraAt), "HH:mm 'del' EEEE d 'de' MMMM", { locale: es })}</span> para hacer el Bizum de {config.anticipo}€ al <span className="text-foreground font-medium">606 323 053</span>. Si no se recibe a tiempo, la reserva se cancelará automáticamente y la hora quedará disponible para otros clientes.
            </p>
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          Si no recibes el email, revisa tu carpeta de spam.
        </p>
      </motion.div>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        {/* Progress */}
        <div className="flex items-center gap-1 mb-8">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1 flex flex-col items-center gap-1">
              <div
                className={`w-full h-1.5 rounded-full transition-colors ${
                  i <= step ? "bg-primary" : "bg-muted"
                }`}
              />
              <span className={`text-[10px] font-medium hidden sm:block ${
                i <= step ? "text-primary" : "text-muted-foreground"
              }`}>{s}</span>
            </div>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
          >
            {/* STEP 0: Tipo y Actividad */}
            {step === 0 && (
              <div className="space-y-6">
                <div>
                  <h3 className="font-display text-lg font-bold mb-3">¿Qué tipo de evento?</h3>
                  <div className="grid grid-cols-3 gap-3">
                    {tipoOptions.map((opt) => {
                      const selected = watchAll.tipo_reserva === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            form.setValue("tipo_reserva", opt.value);
                            form.setValue("duracion", getDuracion(opt.value, form.getValues("actividad")));
                          }}
                          className={`p-4 rounded-xl border-2 transition-all text-center ${
                            selected
                              ? "border-primary bg-primary/10 box-glow-blue"
                              : "border-border bg-card hover:border-muted-foreground"
                          }`}
                        >
                          <opt.icon size={28} className={`mx-auto mb-2 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                          <div className={`font-display text-sm font-bold ${selected ? "text-primary" : "text-foreground"}`}>{opt.label}</div>
                          <div className="text-[11px] text-muted-foreground mt-1">
                            {opt.desc}
                            {opt.hasMenu && (
                              <>
                                {" · "}
                                <span
                                  role="button"
                                  className="underline text-primary hover:text-primary/80 cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMenuOpen(true);
                                  }}
                                >
                                  menú
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-lg font-bold mb-3">¿Qué actividad?</h3>
                  <div className="grid grid-cols-2 gap-3">
                    {actividadOptions.map((opt) => {
                      const selected = watchAll.actividad === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            form.setValue("actividad", opt.value);
                            form.setValue("duracion", getDuracion(form.getValues("tipo_reserva"), opt.value));
                            const newMax = getMaxParticipantes(opt.value, config);
                            const current = form.getValues("num_participantes");
                            const newMin = getMinParticipantes(opt.value, config);
                            if (current > newMax) form.setValue("num_participantes", newMax);
                            else if (current < newMin) form.setValue("num_participantes", newMin);
                          }}
                          className={`p-5 rounded-xl border-2 transition-all text-center ${
                            selected
                              ? "border-primary bg-primary/10 box-glow-blue"
                              : "border-border bg-card hover:border-muted-foreground"
                          }`}
                        >
                          <opt.icon size={32} className={`mx-auto mb-2 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                          <div className={`font-display text-base font-bold ${selected ? "text-primary" : "text-foreground"}`}>{opt.label}</div>
                          <div className="text-xs text-muted-foreground mt-1 whitespace-pre-line">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: Fecha y hora */}
            {step === 1 && (
              <div className="space-y-6">
                <FormField
                  control={form.control}
                  name="fecha"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-display text-lg font-bold">Fecha</FormLabel>
                      <div className="flex justify-center">
                        <Calendar
                          mode="single"
                          selected={field.value}
                          onSelect={(date) => {
                            field.onChange(date);
                            form.setValue("hora", "");
                            if (date) fetchHoursAvailability(date);
                          }}
                          disabled={(date) => date < minDate}
                          locale={es}
                          className="rounded-xl border border-border bg-card"
                        />
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="hora"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-display text-base font-bold">Hora</FormLabel>
                        {!watchAll.fecha ? (
                          <p className="text-sm text-muted-foreground">Selecciona una fecha primero</p>
                        ) : loadingHours ? (
                          <div className="flex items-center gap-2 text-sm text-muted-foreground py-3">
                            <Loader2 size={16} className="animate-spin" />
                            Comprobando disponibilidad...
                          </div>
                        ) : (
                          <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                            {config.horas_disponibles.map((h) => {
                              const isBusy = busyHours[h] === true;
                              const isSelected = field.value === h;
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => field.onChange(h)}
                                  className={`relative py-2.5 px-1 rounded-lg border-2 text-sm font-medium transition-all ${
                                    isBusy
                                      ? "border-destructive/30 bg-destructive/10 text-destructive/50 cursor-not-allowed line-through"
                                      : isSelected
                                        ? "border-primary bg-primary/15 text-primary box-glow-blue"
                                        : "border-border bg-card text-foreground hover:border-primary/50"
                                  }`}
                                >
                                  {h}
                                  {isBusy && (
                                    <span className="absolute -top-1.5 -right-1.5 text-[10px] bg-destructive text-destructive-foreground rounded-full w-4 h-4 flex items-center justify-center">✕</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {watchAll.tipo_reserva !== "cumpleanos" && (
                    <div className="space-y-2">
                      <FormLabel>Duración</FormLabel>
                      <div className="h-10 px-3 flex items-center rounded-md border border-border bg-muted text-sm text-foreground">
                        {watchAll.duracion === "270"
                          ? "270 min"
                          : watchAll.duracion === "150"
                            ? "150 min"
                            : "90 min"}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Duración estándar de {watchAll.duracion} min
                      </p>
                    </div>
                  )}
                </div>

                <FormField
                  control={form.control}
                  name="num_participantes"
                  render={({ field }) => {
                    const maxP = getMaxParticipantes(watchAll.actividad, config);
                    const minP = getMinParticipantes(watchAll.actividad, config);
                    return (
                      <FormItem>
                        <FormLabel>Nº de participantes ({field.value})</FormLabel>
                        <FormControl>
                          <input
                            type="range"
                            min={minP}
                            max={maxP}
                            value={field.value}
                            onChange={(e) => field.onChange(Number(e.target.value))}
                            className="w-full accent-[hsl(var(--primary))]"
                          />
                        </FormControl>
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>{minP}</span><span>{maxP}</span>
                        </div>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />

                {/* Price preview */}
                {watchAll.fecha && (
                  <div className="bg-card border border-border rounded-xl p-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Precio estimado</span>
                      <span className="font-display font-bold text-primary">{precio.final.toFixed(2)}€</span>
                    </div>
                    {precio.recargo > 0 && (
                      <div className="text-xs text-muted-foreground mt-1">
                        +{precio.recargo}€/jugador recargo fin de semana / festivo
                      </div>
                    )}
                    <div className="text-xs text-muted-foreground mt-1">
                      Anticipo requerido: <span className="text-primary font-semibold">{config.anticipo}€</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: Datos personales */}
            {step === 2 && (
              <div className="space-y-5">
                <h3 className="font-display text-lg font-bold">Datos de contacto y facturación</h3>
                <div className="grid sm:grid-cols-2 gap-4">
                  <FormField control={form.control} name="nombre_completo" render={({ field }) => (
                    <FormItem><FormLabel>Nombre completo</FormLabel><FormControl><Input placeholder="Juan Pérez" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="telefono" render={({ field }) => (
                    <FormItem><FormLabel>Teléfono</FormLabel><FormControl><Input type="tel" placeholder="600 000 000" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" placeholder="tu@email.com" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="grid sm:grid-cols-3 gap-4">
                  <FormField control={form.control} name="dni_cif" render={({ field }) => (
                    <FormItem><FormLabel>DNI / CIF</FormLabel><FormControl><Input placeholder="12345678A" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="direccion" render={({ field }) => (
                    <FormItem className="sm:col-span-2"><FormLabel>Dirección</FormLabel><FormControl><Input placeholder="Calle Mayor 1, Murcia" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <div className="grid sm:grid-cols-3 gap-4">
                  <FormField control={form.control} name="codigo_postal" render={({ field }) => (
                    <FormItem><FormLabel>Código Postal</FormLabel><FormControl><Input inputMode="numeric" maxLength={5} placeholder="30820" {...field} onChange={(e) => { field.onChange(e); onCpChange(e.target.value); }} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="poblacion" render={({ field }) => (
                    <FormItem><FormLabel>Población</FormLabel><FormControl>
                      {poblaciones.length > 1 ? (
                        <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={field.value} onChange={field.onChange}>
                          <option value="">Elige población</option>
                          {poblaciones.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      ) : (
                        <Input placeholder="Alcantarilla" {...field} />
                      )}
                    </FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="provincia" render={({ field }) => (
                    <FormItem><FormLabel>Provincia</FormLabel><FormControl><Input readOnly placeholder="Se rellena con el CP" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>

                {watchAll.tipo_reserva === "cumpleanos" && (
                  <div className="border-t border-border pt-5 space-y-4">
                    <h4 className="font-display text-base font-bold text-primary">Datos del cumpleañero/a</h4>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <FormField control={form.control} name="nombre_menor" render={({ field }) => (
                        <FormItem><FormLabel>Nombre del menor</FormLabel><FormControl><Input placeholder="Pablo" {...field} /></FormControl><FormMessage /></FormItem>
                      )} />
                      <FormField control={form.control} name="edad_menor" render={({ field }) => {
                        const minEdad = watchAll.actividad === "realidad_virtual" ? 12 : 8;
                        return (
                          <FormItem>
                            <FormLabel>Edad {watchAll.actividad === "realidad_virtual" ? <span className="text-xs text-muted-foreground">(mín. 12 años para RV)</span> : <span className="text-xs text-muted-foreground">(mín. 8 años para Láser Tag)</span>}</FormLabel>
                            <FormControl><Input type="number" min={minEdad} max={17} placeholder={String(minEdad)} {...field} onChange={(e) => field.onChange(Number(e.target.value))} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        );
                      }} />
                    </div>
                    <FormField control={form.control} name="tematica_invitacion" render={({ field }) => (
                      <FormItem><FormLabel>Temática invitación (opcional)</FormLabel><FormControl><Input placeholder="Militar, Sci-Fi, Neón..." {...field} /></FormControl><FormMessage /></FormItem>
                    )} />
                  </div>
                )}

                <FormField control={form.control} name="notas" render={({ field }) => (
                  <FormItem><FormLabel>Notas adicionales (opcional)</FormLabel><FormControl><Textarea placeholder="Algún detalle que debamos saber..." rows={3} {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
            )}

            {/* STEP 3: Confirmar */}
            {step === 3 && (
              <div className="space-y-5">
                <h3 className="font-display text-lg font-bold">Resumen de tu reserva</h3>
                <div className="bg-card border border-border rounded-xl divide-y divide-border">
                  <Row label="Tipo" value={tipoOptions.find(t => t.value === watchAll.tipo_reserva)?.label || ""} />
                  <Row label="Actividad" value={actividadOptions.find(a => a.value === watchAll.actividad)?.label || ""} />
                  <Row label="Fecha" value={watchAll.fecha ? format(watchAll.fecha, "EEEE d 'de' MMMM yyyy", { locale: es }) : ""} />
                  <Row label="Hora" value={watchAll.hora} />
                  <Row label="Duración" value={`${watchAll.duracion} min`} />
                  <Row label="Participantes" value={String(watchAll.num_participantes)} />
                  <Row label="Precio total" value={`${precio.final.toFixed(2)}€`} highlight />
                  {bono && <Row label={`Bono-regalo ${bono.codigo}`} value={`−${descuentoBono.toFixed(2)}€`} highlight />}
                  {bono && <Row label="Resto a pagar" value={`${(precio.final - descuentoBono).toFixed(2)}€`} highlight />}
                  <Row label="Anticipo" value={bono?.sinAnticipo ? "No necesario" : `${config.anticipo}€`} highlight />
                </div>

                <div className="bg-card border border-border rounded-xl p-4 space-y-3">
                  <label htmlFor="bono-codigo" className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <Gift size={18} className="text-primary" /> ¿Tienes un bono-regalo?
                  </label>
                  {bono ? (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2">
                      <p className="text-sm">
                        <span className="font-display font-bold text-primary">{bono.codigo}</span> aplicado: −{descuentoBono.toFixed(2)}€
                      </p>
                      <Button type="button" variant="ghost" size="sm" onClick={() => { setBono(null); setBonoInput(""); }}>
                        <X /> Quitar
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Input
                        id="bono-codigo"
                        value={bonoInput}
                        onChange={(e) => { setBonoInput(e.target.value); setBonoError(null); }}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void aplicarBono(); } }}
                        placeholder="BR-XXXX-XXXX"
                        className="uppercase font-display tracking-wider"
                        autoComplete="off"
                      />
                      <Button type="button" variant="outline" onClick={aplicarBono} disabled={checkingBono || !bonoInput.trim()}>
                        {checkingBono ? <Loader2 className="animate-spin" /> : null} Aplicar
                      </Button>
                    </div>
                  )}
                  {bonoError && <p role="alert" className="text-sm text-destructive">{bonoError}</p>}
                </div>

                {bono?.sinAnticipo ? (
                  <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex gap-3">
                    <Gift size={20} className="text-primary shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-medium text-foreground">Tu bono-regalo cubre el anticipo</p>
                      <p className="text-muted-foreground mt-1">
                        No tienes que hacer ningún Bizum. Revisaremos la reserva y te la confirmaremos por correo. El resto, si lo hay, se paga el día del evento.
                      </p>
                    </div>
                  </div>
                ) : (
                <div className="space-y-3">
                  <p className="font-display text-sm font-bold text-foreground">¿Cómo quieres pagar el anticipo de {config.anticipo}€?</p>
                  <MetodoPagoSelector value={metodoPago} onChange={setMetodoPago} />
                </div>
                )}
                {!bono?.sinAnticipo && (
                <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex gap-3">
                  <CreditCard size={20} className="text-primary shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-medium text-foreground">{metodoPago === "tarjeta" ? "Pago con tarjeta" : "Pago por Bizum o transferencia"}</p>
                    <p className="text-muted-foreground mt-1">
                      {metodoPago === "tarjeta"
                        ? `Al confirmar te llevaremos a la página de pago seguro de SumUp para abonar el anticipo de ${config.anticipo}€. Después revisaremos tu reserva y te la confirmaremos por correo.`
                        : `Tras enviar la reserva recibirás un email con los datos para realizar el anticipo de ${config.anticipo}€. La reserva se confirma al recibir el pago.`}
                    </p>
                    <p className="text-destructive mt-2 text-xs font-medium">
                      ⏰ Importante: tu franja horaria queda bloqueada durante 5 horas. Si en ese plazo no recibimos el pago, la reserva se cancelará automáticamente y la hora quedará libre para otros clientes.
                    </p>
                  </div>
                </div>
                )}
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Navigation */}
        <div className="flex gap-3 pt-4">
          {step > 0 && (
            <Button type="button" variant="outline" onClick={prev} className="flex-1">
              <ArrowLeft size={16} /> Anterior
            </Button>
          )}
          {step < 3 ? (
            // Las claves distintas evitan que el botón «Siguiente» se convierta en el de envío
            // durante el mismo clic, lo que enviaba la reserva sin mostrar el resumen.
            <Button key="siguiente" type="button" onClick={next} disabled={checkingAvailability} className="flex-1 font-display tracking-wide">
              {checkingAvailability ? (
                <><Loader2 size={16} className="animate-spin mr-1" /> Comprobando...</>
              ) : (
                <>Siguiente <ArrowRight size={16} /></>
              )}
            </Button>
          ) : (
            <Button
              key="confirmar"
              type="submit"
              disabled={isSubmitting || redirigiendo}
              className="flex-1 font-display tracking-wide h-12"
            >
              {isSubmitting || redirigiendo ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle2 size={18} />}
              {redirigiendo ? "Abriendo el pago seguro..." : isSubmitting ? "Enviando..." : metodoPago === "tarjeta" && !bono?.sinAnticipo ? "Confirmar y pagar anticipo" : "Confirmar Reserva"}
            </Button>
          )}
        </div>
      </form>

      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">🎂 Menú Cumpleaños</DialogTitle>
          </DialogHeader>
          <ul className="space-y-3 py-4">
            {["Agua", "Refresco individual", "Bolsa de snack", "Perrito o pizza individual", "Chocolatina"].map((item) => (
              <li key={item} className="flex items-center gap-3 text-sm text-foreground">
                <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </Form>
  );
};

function Row({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex justify-between px-4 py-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={`text-sm font-medium ${highlight ? "text-primary font-display font-bold" : "text-foreground"}`}>{value}</span>
    </div>
  );
}

export default ReservaForm;
