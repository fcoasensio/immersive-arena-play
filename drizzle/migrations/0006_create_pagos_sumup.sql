CREATE TABLE public.pagos_sumup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  tipo text NOT NULL CHECK (tipo IN ('bono', 'reserva')),
  bono_id uuid REFERENCES public.bonos_regalo(id) ON DELETE CASCADE,
  reserva_id uuid REFERENCES public.reservas(id) ON DELETE CASCADE,
  importe numeric NOT NULL CHECK (importe > 0),
  checkout_id text UNIQUE,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pagado', 'fallido', 'caducado')),
  pagado_at timestamptz,
  CHECK ((tipo = 'bono' AND bono_id IS NOT NULL AND reserva_id IS NULL)
      OR (tipo = 'reserva' AND reserva_id IS NOT NULL AND bono_id IS NULL))
);
CREATE INDEX pagos_sumup_bono_id_idx ON public.pagos_sumup (bono_id, created_at DESC);
CREATE INDEX pagos_sumup_reserva_id_idx ON public.pagos_sumup (reserva_id, created_at DESC);

GRANT SELECT ON public.pagos_sumup TO authenticated;
GRANT ALL ON public.pagos_sumup TO service_role;

ALTER TABLE public.pagos_sumup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read pagos_sumup" ON public.pagos_sumup
  FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));