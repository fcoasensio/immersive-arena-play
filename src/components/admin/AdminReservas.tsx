import { FunctionsHttpError } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ETIQUETA_PAGO_TARJETA, pagosTarjetaPor, type PagoAdmin } from "@/lib/pagosSumup";
import { toast } from "sonner";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Loader2, Search, Eye, CalendarClock, Percent, Tag, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

type Reserva = {
  id: string;
  created_at: string;
  tipo_reserva: string;
  actividad: string;
  estado: string;
  nombre_completo: string;
  telefono: string;
  email: string;
  dni_cif: string;
  direccion: string;
  codigo_postal: string;
  poblacion?: string | null;
  provincia?: string | null;
  fecha: string;
  hora: string;
  duracion: string;
  num_participantes: number;
  nombre_menor: string | null;
  edad_menor: number | null;
  tematica_invitacion: string | null;
  precio_base: number | null;
  precio_final: number | null;
  anticipo: number | null;
  notas: string | null;
  google_calendar_event_id: string | null;
  score_sospecha?: number | null;
  motivos_sospecha?: string[] | null;
  expira_at?: string | null;
  recordatorio_enviado_at?: string | null;
  cancelada_motivo?: string | null;
  bono_id?: string | null;
  descuento_bono?: number | null;
  bono?: { codigo: string } | null;
};

const tiempoRestante = (expiraAt: string): { texto: string; vencido: boolean } => {
  const ms = new Date(expiraAt).getTime() - Date.now();
  if (ms <= 0) return { texto: "plazo vencido", vencido: true };
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return { texto: h > 0 ? `quedan ${h}h ${m}min` : `quedan ${m}min`, vencido: false };
};

const estadoColors: Record<string, string> = {
  pendiente_pago: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  pago_recibido: "bg-neon-blue/20 text-neon-blue border-neon-blue/30",
  confirmada: "bg-neon-green/20 text-neon-green border-neon-green/30",
  cancelada: "bg-neon-red/20 text-neon-red border-neon-red/30",
  sospechosa: "bg-orange-500/20 text-orange-400 border-orange-500/30",
};

const estadoLabels: Record<string, string> = {
  pendiente_pago: "Pendiente pago",
  pago_recibido: "Pago recibido",
  confirmada: "Confirmada",
  cancelada: "Cancelada",
  sospechosa: "⚠️ Sospechosa",
};

const AdminReservas = () => {
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [pagosTarjeta, setPagosTarjeta] = useState<Map<string, PagoAdmin>>(new Map());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterEstado, setFilterEstado] = useState<string>("all");
  const [selected, setSelected] = useState<Reserva | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [rescheduling, setRescheduling] = useState(false);
  const [discountValue, setDiscountValue] = useState<string>("");
  const [discountType, setDiscountType] = useState<"eur" | "pct">("eur");
  const [applyingDiscount, setApplyingDiscount] = useState(false);

  const computeDiscountedPrice = (): number | null => {
    if (!selected || selected.precio_base == null) return null;
    const base = Number(selected.precio_base);
    const v = parseFloat(discountValue.replace(",", "."));
    if (isNaN(v) || v < 0) return null;
    const final = discountType === "pct" ? base * (1 - v / 100) : base - v;
    return Math.max(0, Math.round(final * 100) / 100);
  };

  const applyDiscount = async () => {
    if (!selected) return;
    const nuevoPrecio = computeDiscountedPrice();
    if (nuevoPrecio == null) {
      toast.error("Introduce un descuento válido");
      return;
    }
    setApplyingDiscount(true);
    const { error } = await supabase
      .from("reservas")
      .update({ precio_final: nuevoPrecio } as any)
      .eq("id", selected.id);
    setApplyingDiscount(false);
    if (error) {
      console.error(error);
      toast.error("Error aplicando descuento");
      return;
    }
    setReservas((prev) => prev.map((r) => r.id === selected.id ? { ...r, precio_final: nuevoPrecio } : r));
    setSelected({ ...selected, precio_final: nuevoPrecio });
    setDiscountValue("");
    toast.success(`Precio actualizado a ${nuevoPrecio}€`);
  };

  const resetPrecio = async () => {
    if (!selected || selected.precio_base == null) return;
    const base = Number(selected.precio_base);
    // recalcular con recargo: si precio_final original era base + recargo*part, no lo sabemos sin recalcular.
    // Simplificación: restablecer a precio_base.
    setApplyingDiscount(true);
    const { error } = await supabase
      .from("reservas")
      .update({ precio_final: base } as any)
      .eq("id", selected.id);
    setApplyingDiscount(false);
    if (error) { toast.error("Error restableciendo precio"); return; }
    setReservas((prev) => prev.map((r) => r.id === selected.id ? { ...r, precio_final: base } : r));
    setSelected({ ...selected, precio_final: base });
    toast.success("Precio restablecido al base");
  };

  const openReschedule = (r: Reserva) => {
    setSelected(r);
    setNewDate(r.fecha);
    setNewTime(r.hora.slice(0, 5));
    setRescheduleOpen(true);
  };

  const [ampliandoPlazo, setAmpliandoPlazo] = useState(false);
  const ampliarPlazo = async (r: Reserva) => {
    if (!r.expira_at) return;
    setAmpliandoPlazo(true);
    const nueva = new Date(new Date(r.expira_at).getTime() + 5 * 60 * 60 * 1000).toISOString();
    const { error } = await supabase
      .from("reservas")
      .update({ expira_at: nueva, recordatorio_enviado_at: null } as any)
      .eq("id", r.id);
    setAmpliandoPlazo(false);
    if (error) { toast.error("Error ampliando el plazo"); return; }
    setReservas((prev) => prev.map((x) => x.id === r.id ? { ...x, expira_at: nueva, recordatorio_enviado_at: null } : x));
    if (selected?.id === r.id) setSelected({ ...r, expira_at: nueva, recordatorio_enviado_at: null });
    toast.success("Plazo ampliado 5 horas");
  };

  const handleReschedule = async () => {
    if (!selected) return;
    if (!newDate || !newTime) {
      toast.error("Indica fecha y hora");
      return;
    }
    if (newDate === selected.fecha && newTime === selected.hora.slice(0, 5)) {
      toast.info("No has cambiado la fecha ni la hora");
      return;
    }

    setRescheduling(true);
    try {
      // 1. Check availability for the new slot (1-min window to avoid blocking other slots)
      const { data: availData, error: availError } = await supabase.functions.invoke(
        "check-calendar-availability",
        { body: { date: newDate, time: newTime, duration: "1" } }
      );
      if (availError) throw availError;
      if (availData && (availData as any).available === false) {
        toast.error("Esa fecha y hora no está disponible");
        setRescheduling(false);
        return;
      }

      const previousDate = selected.fecha;
      const previousTime = selected.hora;
      const previousEventId = selected.google_calendar_event_id;

      // 2. Update DB
      const { error: updateError } = await supabase
        .from("reservas")
        .update({ fecha: newDate, hora: newTime } as any)
        .eq("id", selected.id);
      if (updateError) throw updateError;

      // 3. Update Google Calendar (delete old, create new) if there was an event
      let nextEventId: string | null = previousEventId;
      if (previousEventId) {
        try {
          await supabase.functions.invoke("check-calendar-availability", {
            body: { action: "delete", eventId: previousEventId },
          });
        } catch (e) {
          console.error("Error deleting old calendar event:", e);
        }

        // Clear the old event ID from DB so the create step actually creates a new one
        // (the create endpoint skips creation if the reservation already has an event ID).
        const { error: clearError } = await supabase
          .from("reservas")
          .update({ google_calendar_event_id: null } as any)
          .eq("id", selected.id);
        if (clearError) {
          console.error("Error clearing old calendar event ID:", clearError);
        }
        nextEventId = null;

        try {
          const { data: createData, error: createError } = await supabase.functions.invoke(
            "check-calendar-availability",
            {
              body: {
                action: "create",
                reservationId: selected.id,
                date: newDate,
                time: newTime,
                duration: selected.duracion,
                customerName: selected.nombre_completo,
                customerPhone: selected.telefono,
                customerEmail: selected.email,
                activityType: selected.actividad,
                reservationType: selected.tipo_reserva,
                numberOfPeople: selected.num_participantes,
                notes: selected.notas || undefined,
              },
            }
          );
          if (createError) throw createError;
          nextEventId = (createData as { eventId?: string } | null)?.eventId ?? null;
        } catch (e) {
          console.error("Error creating new calendar event:", e);
          toast.warning("Reserva actualizada, pero no se pudo recrear el evento del calendario");
        }
      }

      // 4. Send notification emails (fire-and-forget)
      supabase.functions.invoke("send-reschedule-notification", {
        body: {
          customerName: selected.nombre_completo,
          customerEmail: selected.email,
          customerPhone: selected.telefono,
          previousDate,
          previousTime,
          newDate,
          newTime,
          numberOfPeople: selected.num_participantes,
          activityType: selected.actividad,
          reservationType: selected.tipo_reserva,
        },
      }).then(({ error: emailError }) => {
        if (emailError) console.error("Error sending reschedule emails:", emailError);
      });

      // 5. Update local state
      const updated = { ...selected, fecha: newDate, hora: newTime, google_calendar_event_id: nextEventId };
      setReservas((prev) => prev.map((r) => r.id === selected.id ? updated : r));
      setSelected(updated);
      setRescheduleOpen(false);
      toast.success("Reserva reprogramada y notificaciones enviadas");
    } catch (e: any) {
      console.error("Error rescheduling:", e);
      toast.error("Error al reprogramar la reserva");
    } finally {
      setRescheduling(false);
    }
  };

  const syncCalendarEvent = async (reserva: Reserva) => {
    const { data, error } = await supabase.functions.invoke("check-calendar-availability", {
      body: {
        action: "create",
        reservationId: reserva.id,
        date: reserva.fecha,
        time: reserva.hora.slice(0, 5),
        duration: reserva.duracion,
        customerName: reserva.nombre_completo,
        customerPhone: reserva.telefono,
        customerEmail: reserva.email,
        activityType: reserva.actividad,
        reservationType: reserva.tipo_reserva,
        numberOfPeople: reserva.num_participantes,
        notes: reserva.notas || undefined,
      },
    });

    if (error) throw error;

    return (data as { eventId?: string } | null)?.eventId ?? null;
  };

  const fetchReservas = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("reservas")
      .select("*, bono:bonos_regalo(codigo)")
      .order("created_at", { ascending: false });

    if (error) { toast.error("Error cargando reservas"); console.error(error); }
    else setReservas((data as any) || []);
    pagosTarjetaPor("reserva_id").then(setPagosTarjeta).catch((e) => console.error(e));
    setLoading(false);
  };

  useEffect(() => { fetchReservas(); }, []);

  const updateEstado = async (id: string, estado: string) => {
    const reserva = reservas.find((r) => r.id === id);
    if (!reserva) return;

    const previousEstado = reserva.estado;
    let nextCalendarEventId = reserva.google_calendar_event_id;

    const { error } = await supabase
      .from("reservas")
      .update({ estado } as any)
      .eq("id", id);

    if (error) { toast.error("Error actualizando estado"); return; }

    // Send status change notification emails
    supabase.functions.invoke("send-status-change-notification", {
      body: {
        customerName: reserva.nombre_completo,
        customerEmail: reserva.email,
        customerPhone: reserva.telefono,
        reservationDate: reserva.fecha,
        reservationTime: reserva.hora,
        numberOfPeople: reserva.num_participantes,
        activityType: reserva.actividad,
        reservationType: reserva.tipo_reserva,
        duration: reserva.duracion,
        priceFinal: reserva.precio_final,
        newStatus: estado,
        previousStatus: previousEstado,
      },
    }).then(({ error: emailError }) => {
      if (emailError) console.error("Error sending status change email:", emailError);
    });

    if (estado === "confirmada" && !reserva.google_calendar_event_id) {
      try {
        nextCalendarEventId = await syncCalendarEvent(reserva);
        toast.success("Estado actualizado y evento creado en Google Calendar");
      } catch (calendarError) {
        console.error("Error creating calendar event on confirmation:", calendarError);
        toast.warning("Estado actualizado, pero no se pudo sincronizar con Google Calendar");
      }
    }

    // If cancelling and there's a calendar event, delete it
    if (estado === "cancelada" && reserva?.google_calendar_event_id) {
      const { error: calError } = await supabase.functions.invoke("check-calendar-availability", {
        body: { action: "delete", eventId: reserva.google_calendar_event_id },
      });

      if (calError) {
        console.error("Error deleting calendar event:", calError);
        toast.warning("Reserva cancelada, pero no se pudo eliminar del calendario");
      } else {
        await supabase.from("reservas").update({ google_calendar_event_id: null } as any).eq("id", id);
        nextCalendarEventId = null;
        toast.success("Estado actualizado y evento eliminado del calendario");
      }
    } else if (!(estado === "confirmada" && !reserva.google_calendar_event_id)) {
      toast.success("Estado actualizado");
    }

    if (estado === "confirmada") void enviarAOdoo(id);
    if (estado === "confirmada") void canjearBono(reserva);

    setReservas((prev) => prev.map((r) => r.id === id ? { ...r, estado, google_calendar_event_id: nextCalendarEventId } : r));
    if (selected?.id === id) setSelected({ ...selected, estado, google_calendar_event_id: nextCalendarEventId });
  };

  // Al confirmar una reserva con bono-regalo, el bono queda canjeado (un único uso).
  const canjearBono = async (r: Reserva) => {
    if (!r.bono_id) return;
    const { error } = await supabase
      .from("bonos_regalo")
      .update({ estado: "canjeado", canjeado_at: new Date().toISOString() })
      .eq("id", r.bono_id)
      .eq("estado", "activo");
    if (error) toast.warning("Reserva confirmada, pero no se pudo marcar el bono como canjeado. Hazlo desde la pestaña Bonos.");
    else toast.success(`Bono-regalo ${r.bono?.codigo ?? ""} marcado como canjeado`);
  };

  const [reactivando, setReactivando] = useState(false);
  const enviarAOdoo = async (id: string) => {
    const { error } = await supabase.functions.invoke("sync-odoo-cliente", { body: { reservaId: id } });
    if (error) {
      const det = error instanceof FunctionsHttpError ? await error.context.text() : error.message;
      console.error("Odoo:", det);
      toast.warning("No se pudo crear el cliente en Odoo. Puedes reintentarlo desde el detalle.");
    } else toast.success("Cliente creado/actualizado en Odoo");
  };

  const reactivarReserva = async (r: Reserva, estado: "pendiente_pago" | "confirmada") => {
    setReactivando(true);
    try {
      const { data: availData, error: availError } = await supabase.functions.invoke(
        "check-calendar-availability",
        { body: { date: r.fecha, time: r.hora.slice(0, 5), duration: "1" } }
      );
      if (availError) throw availError;
      if (availData && (availData as any).available === false) {
        toast.error("Esa hora ya está ocupada. Reprograma la reserva a otra fecha/hora.");
        return;
      }
      let eventId: string | null = null;
      try { eventId = await syncCalendarEvent(r); } catch (e) {
        console.error(e);
        toast.warning("No se pudo crear el evento en Google Calendar");
      }
      const expira = estado === "pendiente_pago"
        ? new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString()
        : r.expira_at ?? null;
      const patch = { estado, cancelada_motivo: null, recordatorio_enviado_at: null, expira_at: expira, google_calendar_event_id: eventId };
      const { error } = await supabase.from("reservas").update(patch as any).eq("id", r.id);
      if (error) throw error;
      supabase.functions.invoke("send-status-change-notification", {
        body: {
          customerName: r.nombre_completo, customerEmail: r.email, customerPhone: r.telefono,
          reservationDate: r.fecha, reservationTime: r.hora, numberOfPeople: r.num_participantes,
          activityType: r.actividad, reservationType: r.tipo_reserva, duration: r.duracion,
          priceFinal: r.precio_final, newStatus: estado, previousStatus: "cancelada",
        },
      });
      const updated = { ...r, ...patch } as Reserva;
      setReservas((prev) => prev.map((x) => x.id === r.id ? updated : x));
      if (selected?.id === r.id) setSelected(updated);
      toast.success("Reserva reactivada");
      if (estado === "confirmada") void enviarAOdoo(r.id);
      if (estado === "confirmada") void canjearBono(r);
    } catch (e) {
      console.error(e);
      toast.error("No se pudo reactivar la reserva");
    } finally {
      setReactivando(false);
    }
  };

  const filtered = reservas.filter((r) => {
    const matchSearch = !search || 
      r.nombre_completo.toLowerCase().includes(search.toLowerCase()) ||
      r.email.toLowerCase().includes(search.toLowerCase()) ||
      r.telefono.includes(search);
    const matchEstado = filterEstado === "all" || r.estado === filterEstado;
    return matchSearch && matchEstado;
  });

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" size={32} /></div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nombre, email o teléfono..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={filterEstado} onValueChange={setFilterEstado}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Filtrar estado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="sospechosa">⚠️ Sospechosas</SelectItem>
            <SelectItem value="pendiente_pago">Pendiente pago</SelectItem>
            <SelectItem value="pago_recibido">Pago recibido</SelectItem>
            <SelectItem value="confirmada">Confirmada</SelectItem>
            <SelectItem value="cancelada">Cancelada</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          onClick={() => {
            const rows = filtered;
            if (rows.length === 0) {
              toast.error("No hay clientes para exportar");
              return;
            }
            const headers = [
              "Nombre completo","DNI/CIF","Dirección","Código postal","Email","Teléfono",
              "Fecha","Hora","Actividad","Tipo","Participantes","Precio final (€)","Anticipo (€)","Estado","Creada",
            ];
            const esc = (v: unknown) => {
              const s = v == null ? "" : String(v);
              return `"${s.replace(/"/g, '""')}"`;
            };
            const csv = [
              headers.join(";"),
              ...rows.map(r => [
                r.nombre_completo, r.dni_cif, r.direccion, r.codigo_postal, r.email, r.telefono,
                r.fecha, r.hora, r.actividad, r.tipo_reserva, r.num_participantes,
                r.precio_final ?? "", r.anticipo ?? "", r.estado,
                new Date(r.created_at).toLocaleString("es-ES"),
              ].map(esc).join(";")),
            ].join("\n");
            const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `clientes-shootandrun-${new Date().toISOString().slice(0,10)}.csv`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success(`${rows.length} cliente(s) exportado(s)`);
          }}
        >
          <Download size={16} className="mr-2" />
          Descargar CSV
        </Button>
      </div>


      <div className="text-sm text-muted-foreground">{filtered.length} reserva(s)</div>

      <div className="rounded-xl border border-border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Hora</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Actividad</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Part.</TableHead>
              <TableHead>Precio</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs">{r.fecha}</TableCell>
                <TableCell className="font-mono text-xs">{r.hora}</TableCell>
                <TableCell>
                  <div className="text-sm font-medium">{r.nombre_completo}</div>
                  <div className="text-xs text-muted-foreground">{r.email}</div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-xs">
                    {r.actividad === "laser_tag" ? "Láser Tag" : "VR"}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs capitalize">{r.tipo_reserva.replace("_", " ")}</TableCell>
                <TableCell className="text-center">{r.num_participantes}</TableCell>
                <TableCell className="font-mono text-sm">{r.precio_final}€</TableCell>
                <TableCell>
                  <Select value={r.estado} onValueChange={(v) => updateEstado(r.id, v)}>
                    <SelectTrigger className="h-7 text-xs w-36 border-0 p-0">
                      <Badge className={`${estadoColors[r.estado]} border text-xs`}>
                        {estadoLabels[r.estado]}
                      </Badge>
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(estadoLabels).map(([k, v]) => (
                        <SelectItem key={k} value={k}>{v}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {r.estado === "pendiente_pago" && r.expira_at && (
                    <div className={`text-[10px] mt-1 ${tiempoRestante(r.expira_at).vencido ? "text-neon-red" : "text-yellow-400"}`}>
                      ⏰ {tiempoRestante(r.expira_at).texto}
                    </div>
                  )}
                  {pagosTarjeta.get(r.id) && (pagosTarjeta.get(r.id)!.estado === "pagado" || r.estado === "pendiente_pago") && (
                    <div className={`text-[10px] mt-1 ${pagosTarjeta.get(r.id)!.estado === "pagado" ? "text-primary" : "text-muted-foreground"}`}>
                      💳 {ETIQUETA_PAGO_TARJETA[pagosTarjeta.get(r.id)!.estado]}
                    </div>
                  )}
                  {r.estado === "cancelada" && r.cancelada_motivo === "no_confirmada" && (
                    <div className="text-[10px] mt-1 text-neon-red">sin Bizum</div>
                  )}
                </TableCell>
                <TableCell>
                  <Button variant="ghost" size="icon" onClick={() => setSelected(r)}>
                    <Eye size={16} />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  No hay reservas
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Detalle de Reserva</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <Detail label="Cliente" value={selected.nombre_completo} />
              <Detail label="Teléfono" value={selected.telefono} />
              <Detail label="Email" value={selected.email} full />
              <Detail label="DNI/CIF" value={selected.dni_cif} />
              <Detail label="Dirección" value={[selected.direccion, selected.codigo_postal, selected.poblacion, selected.provincia].filter(Boolean).join(", ")} />
              {selected.estado === "confirmada" && (
                <Button size="sm" variant="outline" onClick={() => enviarAOdoo(selected.id)}>Enviar cliente a Odoo</Button>
              )}
              <Detail label="Fecha" value={selected.fecha} />
              <Detail label="Hora" value={selected.hora} />
              <Detail label="Duración" value={`${selected.duracion} min`} />
              <Detail label="Actividad" value={selected.actividad === "laser_tag" ? "Láser Tag" : "Realidad Virtual"} />
              <Detail label="Tipo" value={selected.tipo_reserva} />
              <Detail label="Participantes" value={String(selected.num_participantes)} />
              <Detail label="Precio base" value={`${selected.precio_base}€`} />
              <Detail label="Precio final" value={`${selected.precio_final}€`} />
              <Detail label="Anticipo" value={`${selected.anticipo}€`} />
              {selected.bono_id && (
                <Detail
                  label="Bono-regalo"
                  value={`${selected.bono?.codigo ?? "Aplicado"} · −${Number(selected.descuento_bono ?? 0)}€ · Resto a pagar: ${Math.max(0, Number(selected.precio_final ?? 0) - Number(selected.descuento_bono ?? 0))}€`}
                  full
                />
              )}
              {selected.nombre_menor && <Detail label="Menor" value={`${selected.nombre_menor} (${selected.edad_menor} años)`} full />}
              {selected.tematica_invitacion && <Detail label="Temática" value={selected.tematica_invitacion} full />}
              {selected.notas && <Detail label="Notas" value={selected.notas} full />}
              {selected.estado === "sospechosa" && (
                <div className="col-span-2 p-3 rounded-md border border-orange-500/40 bg-orange-500/5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-orange-400 uppercase tracking-wide">
                      ⚠️ Reserva sospechosa · score {selected.score_sospecha ?? 0}/100
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-orange-500/40 text-orange-300 hover:bg-orange-500/10"
                      onClick={() => updateEstado(selected.id, "pendiente_pago")}
                    >
                      Aprobar
                    </Button>
                  </div>
                  {selected.motivos_sospecha && selected.motivos_sospecha.length > 0 && (
                    <ul className="text-xs text-orange-200/90 list-disc pl-5 space-y-0.5">
                      {selected.motivos_sospecha.map((m, i) => <li key={i}>{m}</li>)}
                    </ul>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    No se ha enviado email al cliente ni evento al calendario. Aprueba si es válida o cambia el estado a "Cancelada" para descartarla.
                  </p>
                </div>
              )}
              {selected.estado === "pendiente_pago" && selected.expira_at && (
                <div className="col-span-2 p-3 rounded-md border border-yellow-500/40 bg-yellow-500/5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-yellow-400 uppercase tracking-wide">
                      ⏰ Pendiente de Bizum · {tiempoRestante(selected.expira_at).texto}
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-yellow-500/40 text-yellow-300 hover:bg-yellow-500/10"
                      onClick={() => ampliarPlazo(selected)}
                      disabled={ampliandoPlazo}
                    >
                      {ampliandoPlazo ? <Loader2 size={12} className="animate-spin" /> : "+5h Ampliar plazo"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Si el Bizum de {selected.anticipo}€ no llega antes de las{" "}
                    <span className="font-mono text-foreground">
                      {new Date(selected.expira_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                    , la reserva se cancelará sola y la hora quedará libre.
                    {selected.recordatorio_enviado_at ? " Recordatorio enviado al cliente." : " Se enviará un recordatorio 1h antes."}
                  </p>
                </div>
              )}
              {selected.estado === "cancelada" && (
                <div className="col-span-2 p-3 rounded-md border border-primary/40 bg-primary/5 space-y-2">
                  <div className="text-xs font-bold text-primary uppercase tracking-wide">♻️ Recuperar reserva</div>
                  <p className="text-[11px] text-muted-foreground">Se comprobará que la hora sigue libre y se volverá a apuntar en el calendario. Se avisará al cliente por email.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={reactivando} onClick={() => reactivarReserva(selected, "pendiente_pago")}>
                      Reactivar (pendiente de Bizum, +5 h)
                    </Button>
                    <Button size="sm" disabled={reactivando} onClick={() => reactivarReserva(selected, "confirmada")}>
                      Reactivar como confirmada
                    </Button>
                  </div>
                </div>
              )}
              {selected.estado === "cancelada" && selected.cancelada_motivo === "no_confirmada" && (
                <div className="col-span-2 p-3 rounded-md border border-neon-red/40 bg-neon-red/5">
                  <div className="text-xs font-bold text-neon-red uppercase tracking-wide">❌ Cancelada automáticamente</div>
                  <p className="text-[11px] text-muted-foreground mt-1">No se recibió el Bizum dentro del plazo. El evento se eliminó del calendario y la hora volvió a quedar libre.</p>
                </div>
              )}
              <div className="col-span-2 p-3 rounded-md border border-border bg-muted/30 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide text-primary flex items-center gap-1.5">
                  <Tag size={14} /> Aplicar descuento
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Base: {selected.precio_base}€ · Actual: <span className="font-semibold text-foreground">{selected.precio_final}€</span>
                </div>
                <div className="flex gap-2 items-center">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="h-8 text-sm"
                  />
                  <Select value={discountType} onValueChange={(v) => setDiscountType(v as "eur" | "pct")}>
                    <SelectTrigger className="h-8 w-20 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="eur">€</SelectItem>
                      <SelectItem value="pct">%</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button size="sm" className="h-8" onClick={applyDiscount} disabled={applyingDiscount || !discountValue}>
                    {applyingDiscount ? <Loader2 size={14} className="animate-spin" /> : "Aplicar"}
                  </Button>
                </div>
                {discountValue && computeDiscountedPrice() != null && (
                  <div className="text-xs text-neon-green">
                    Nuevo precio: <span className="font-bold">{computeDiscountedPrice()}€</span>
                  </div>
                )}
                {selected.precio_base != null && Number(selected.precio_final) !== Number(selected.precio_base) && (
                  <button
                    type="button"
                    onClick={resetPrecio}
                    disabled={applyingDiscount}
                    className="text-[11px] text-muted-foreground hover:text-foreground underline"
                  >
                    Restablecer precio al base ({selected.precio_base}€)
                  </button>
                )}
                <p className="text-[11px] text-muted-foreground">
                  El descuento se aplica sobre el precio base. El cliente verá el nuevo importe en los emails de cambio de estado.
                </p>
              </div>
              <div className="col-span-2 pt-2">
                <span className="text-muted-foreground text-xs">Estado:</span>
                <Select value={selected.estado} onValueChange={(v) => updateEstado(selected.id, v)}>
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(estadoLabels).map(([k, v]) => (
                      <SelectItem key={k} value={k}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full gap-2"
                  onClick={() => openReschedule(selected)}
                >
                  <CalendarClock size={16} /> Cambiar fecha u hora
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={rescheduleOpen} onOpenChange={setRescheduleOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <CalendarClock size={18} /> Cambiar fecha u hora
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                Cliente: <span className="font-medium text-foreground">{selected.nombre_completo}</span>
              </div>
              <div className="text-xs p-3 rounded-md bg-muted">
                Actual: <span className="font-mono">{selected.fecha} · {selected.hora.slice(0, 5)}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="new-date" className="text-xs">Nueva fecha</Label>
                  <Input
                    id="new-date"
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="new-time" className="text-xs">Nueva hora</Label>
                  <Input
                    id="new-time"
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Se actualizará la reserva, se reprogramará el evento del calendario (si existe) y se enviará un email de confirmación al cliente y al administrador.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRescheduleOpen(false)} disabled={rescheduling}>
              Cancelar
            </Button>
            <Button onClick={handleReschedule} disabled={rescheduling}>
              {rescheduling ? <><Loader2 size={14} className="animate-spin mr-1" /> Procesando...</> : "Confirmar cambio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const Detail = ({ label, value, full }: { label: string; value: string; full?: boolean }) => (
  <div className={full ? "col-span-2" : ""}>
    <div className="text-muted-foreground text-xs">{label}</div>
    <div className="font-medium">{value}</div>
  </div>
);

export default AdminReservas;
