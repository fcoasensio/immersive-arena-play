import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { toast } from "sonner";
import { ExternalLink, Loader2, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EXPERIENCIA_LABEL, bonoCaducado, type ExperienciaBono } from "@/lib/bonosRegalo";
import { ETIQUETA_PAGO_TARJETA, pagosTarjetaPor } from "@/lib/pagosSumup";

type Bono = {
  id: string;
  created_at: string;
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
  estado: "pendiente_pago" | "activo" | "canjeado" | "anulado";
  pagado_at: string | null;
  caduca_at: string | null;
  canjeado_at: string | null;
  email_enviado_at: string | null;
};
type ReservaBono = { id: string; bono_id: string; fecha: string; hora: string; estado: string; nombre_completo: string };
type Vista = "pendiente_pago" | "activo" | "caducado" | "canjeado" | "anulado";

const vistaDe = (b: Bono): Vista => (b.estado === "activo" && bonoCaducado(b) ? "caducado" : b.estado);
const VISTA: Record<Vista, { label: string; cls: string }> = {
  pendiente_pago: { label: "Pendiente de pago", cls: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30" },
  activo: { label: "Activo", cls: "bg-neon-green/20 text-neon-green border-neon-green/30" },
  caducado: { label: "Caducado", cls: "bg-orange-500/20 text-orange-400 border-orange-500/30" },
  canjeado: { label: "Canjeado", cls: "bg-neon-blue/20 text-neon-blue border-neon-blue/30" },
  anulado: { label: "Anulado", cls: "bg-neon-red/20 text-neon-red border-neon-red/30" },
};
const FILTROS: { value: "todos" | Vista; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "pendiente_pago", label: "Pendientes" },
  { value: "activo", label: "Activos" },
  { value: "canjeado", label: "Canjeados" },
  { value: "caducado", label: "Caducados" },
  { value: "anulado", label: "Anulados" },
];
const fmt = (d: string) => new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
const referencia = (id: string) => `BONO-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
const limpiar = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

const AdminBonos = () => {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const busqueda = params.get("bono") ?? "";
  const filtro = (params.get("estado") as "todos" | Vista) || "todos";
  const [ocupado, setOcupado] = useState<string | null>(null);

  const setParam = (clave: string, valor: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (valor) next.set(clave, valor); else next.delete(clave);
      return next;
    }, { replace: true });

  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin-bonos"],
    queryFn: async () => {
      const [bonos, reservas, pagos] = await Promise.all([
        supabase.from("bonos_regalo").select("*").order("created_at", { ascending: false }).order("id").limit(500),
        supabase.from("reservas").select("id, bono_id, fecha, hora, estado, nombre_completo").not("bono_id", "is", null).neq("estado", "cancelada"),
        pagosTarjetaPor("bono_id"),
      ]);
      if (bonos.error) throw bonos.error;
      if (reservas.error) throw reservas.error;
      const porBono = new Map<string, ReservaBono>();
      (reservas.data as unknown as ReservaBono[]).forEach((r) => porBono.set(r.bono_id, r));
      return { bonos: bonos.data as unknown as Bono[], porBono, pagos };
    },
  });

  const refrescar = () => qc.invalidateQueries({ queryKey: ["admin-bonos"] });

  const gestionar = useMutation({
    mutationFn: async ({ id, accion }: { id: string; accion: "confirmar_pago" | "reenviar" }) => {
      const { data: res, error } = await supabase.functions.invoke("gestionar-bono-regalo", { body: { id, accion } });
      if (error) {
        const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
        throw new Error(body?.error || "No se pudo completar la acción.");
      }
      return { accion, emailEnviado: !!res?.emailEnviado };
    },
    onMutate: ({ id }) => setOcupado(id),
    onSettled: () => { setOcupado(null); refrescar(); },
    onError: (e: Error) => toast.error(e.message),
    onSuccess: ({ accion, emailEnviado }) => {
      if (!emailEnviado) toast.warning(accion === "confirmar_pago" ? "Pago confirmado, pero el correo no se pudo enviar. Pulsa «Reenviar correo»." : "El correo no se pudo enviar.");
      else toast.success(accion === "confirmar_pago" ? "Pago confirmado y bono enviado al comprador" : "Bono reenviado al comprador");
    },
  });

  const cambiarEstado = useMutation({
    mutationFn: async ({ b, estado }: { b: Bono; estado: Bono["estado"] }) => {
      const patch = estado === "canjeado"
        ? { estado, canjeado_at: new Date().toISOString() }
        : estado === "activo" ? { estado, canjeado_at: null } : { estado };
      const { error } = await supabase.from("bonos_regalo").update(patch).eq("id", b.id).eq("estado", b.estado);
      if (error) throw error;
      return estado;
    },
    onMutate: ({ b }) => setOcupado(b.id),
    onSettled: () => { setOcupado(null); refrescar(); },
    onError: () => toast.error("No se pudo actualizar el bono."),
    onSuccess: (estado) => toast.success(estado === "canjeado" ? "Bono marcado como canjeado" : estado === "anulado" ? "Bono anulado" : "Bono activo de nuevo"),
  });

  const q = limpiar(busqueda);
  const texto = busqueda.trim().toLowerCase();
  const lista = (data?.bonos ?? []).filter((b) => {
    if (filtro !== "todos" && vistaDe(b) !== filtro) return false;
    if (!texto) return true;
    return (q && limpiar(b.codigo).includes(q)) || referencia(b.id).replace("-", "").includes(q || "·")
      || [b.comprador_nombre, b.comprador_email, b.destinatario_nombre, b.comprador_telefono].some((s) => s.toLowerCase().includes(texto));
  });
  const pendientes = (data?.bonos ?? []).filter((b) => b.estado === "pendiente_pago").length;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-bold">Bonos-regalo</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Al confirmar el pago, el bono se activa durante 6 meses y se envía por correo solo al comprador. Los bonos pagados con tarjeta (SumUp) se activan y se envían solos; los de Bizum los confirmas tú. Un bono aplicado a una reserva se marca como canjeado cuando confirmas esa reserva.
        </p>
        <p className="text-xs text-muted-foreground mt-1">Página para clientes: <span className="text-foreground select-all">https://shootandrun.es/bonos-regalo</span></p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
          <Input value={busqueda} onChange={(e) => setParam("bono", e.target.value)} placeholder="Buscar por código, nombre, email o referencia" className="pl-9" aria-label="Buscar bono" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTROS.map((f) => (
            <Button key={f.value} size="sm" variant={filtro === f.value ? "default" : "ghost"} onClick={() => setParam("estado", f.value === "todos" ? "" : f.value)}>
              {f.label}{f.value === "pendiente_pago" && pendientes > 0 ? ` (${pendientes})` : ""}
            </Button>
          ))}
        </div>
      </div>

      {isLoading && <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" size={28} /></div>}
      {isError && <p className="text-sm text-destructive">No se pudieron cargar los bonos. Recarga la página.</p>}
      {data && lista.length === 0 && (
        <p className="text-sm text-muted-foreground py-8 text-center">{data.bonos.length === 0 ? "Todavía no hay bonos-regalo." : "Ningún bono coincide con la búsqueda."}</p>
      )}

      <ul className="space-y-3">
        {lista.map((b) => {
          const vista = vistaDe(b);
          const reserva = data?.porBono.get(b.id);
          const busy = ocupado === b.id;
          const pagoTarjeta = data?.pagos.get(b.id);
          return (
            <li key={b.id} className="rounded-xl border border-border bg-card p-4 space-y-3" data-testid={`bono-${b.codigo}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-display font-bold tracking-wider">{b.codigo}</div>
                  <div className="text-xs text-muted-foreground">Solicitado el {fmt(b.created_at)} · Ref. Bizum {referencia(b.id)}</div>
                </div>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {pagoTarjeta && (pagoTarjeta.estado === "pagado" || b.estado === "pendiente_pago") && (
                    <Badge variant="outline" className={pagoTarjeta.estado === "pagado" ? "bg-primary/15 text-primary border-primary/30" : "text-muted-foreground"}>{ETIQUETA_PAGO_TARJETA[pagoTarjeta.estado]}</Badge>
                  )}
                  <Badge variant="outline" className={VISTA[vista].cls}>{VISTA[vista].label}</Badge>
                </div>
              </div>

              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                <div><dt className="inline text-muted-foreground">Experiencia: </dt><dd className="inline font-medium">{EXPERIENCIA_LABEL[b.experiencia]}</dd></div>
                <div><dt className="inline text-muted-foreground">Personas e importe: </dt><dd className="inline font-medium">{b.num_personas} · {Number(b.importe)} €</dd></div>
                <div><dt className="inline text-muted-foreground">Para: </dt><dd className="inline font-medium">{b.destinatario_nombre}</dd> <span className="text-muted-foreground">· De:</span> <span className="font-medium">{b.de_nombre}</span></div>
                <div><dt className="inline text-muted-foreground">Comprador: </dt><dd className="inline font-medium">{b.comprador_nombre}</dd></div>
                <div className="break-all"><dt className="inline text-muted-foreground">Contacto: </dt><dd className="inline">{b.comprador_email} · {b.comprador_telefono}</dd></div>
                {b.caduca_at && <div><dt className="inline text-muted-foreground">Válido hasta: </dt><dd className="inline font-medium">{fmt(b.caduca_at)}</dd></div>}
                {b.canjeado_at && <div><dt className="inline text-muted-foreground">Canjeado el: </dt><dd className="inline font-medium">{fmt(b.canjeado_at)}</dd></div>}
                {b.estado !== "pendiente_pago" && <div><dt className="inline text-muted-foreground">Correo con el bono: </dt><dd className="inline font-medium">{b.email_enviado_at ? `enviado el ${fmt(b.email_enviado_at)}` : "no enviado"}</dd></div>}
              </dl>
              {b.dedicatoria && <p className="text-sm italic text-muted-foreground">«{b.dedicatoria}»</p>}
              {reserva && (
                <p className="text-sm rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
                  Aplicado a la reserva de <span className="font-medium">{reserva.nombre_completo}</span> del {fmt(reserva.fecha)} a las {reserva.hora.slice(0, 5)}.
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                {b.estado === "pendiente_pago" && (
                  <Button size="sm" disabled={busy} onClick={() => gestionar.mutate({ id: b.id, accion: "confirmar_pago" })}>
                    {busy && <Loader2 className="animate-spin" />} Confirmar pago y enviar bono
                  </Button>
                )}
                {(b.estado === "activo" || b.estado === "canjeado") && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={`/bono/${b.token}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> Ver e imprimir</a>
                  </Button>
                )}
                {vista === "activo" && (
                  <>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => gestionar.mutate({ id: b.id, accion: "reenviar" })}>Reenviar correo</Button>
                    <Button size="sm" disabled={busy} onClick={() => { if (window.confirm(`¿Marcar el bono ${b.codigo} como canjeado?`)) cambiarEstado.mutate({ b, estado: "canjeado" }); }}>Marcar canjeado</Button>
                  </>
                )}
                {b.estado === "canjeado" && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`¿Volver a activar el bono ${b.codigo}?`)) cambiarEstado.mutate({ b, estado: "activo" }); }}>Volver a activar</Button>
                )}
                {(b.estado === "pendiente_pago" || b.estado === "activo") && (
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => { if (window.confirm(`¿Anular el bono ${b.codigo}? No se podrá usar.`)) cambiarEstado.mutate({ b, estado: "anulado" }); }}>Anular</Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default AdminBonos;
