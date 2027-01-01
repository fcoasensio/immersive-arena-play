CREATE TABLE public.bonos_regalo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  codigo text NOT NULL UNIQUE,
  token text NOT NULL UNIQUE,
  experiencia text NOT NULL CHECK (experiencia IN ('laser_tag','realidad_virtual','a_elegir')),
  num_personas integer NOT NULL CHECK (num_personas BETWEEN 1 AND 50),
  importe numeric NOT NULL CHECK (importe > 0),
  destinatario_nombre text NOT NULL,
  de_nombre text NOT NULL,
  dedicatoria text,
  comprador_nombre text NOT NULL,
  comprador_email text NOT NULL,
  comprador_telefono text NOT NULL,
  estado text NOT NULL DEFAULT 'pendiente_pago' CHECK (estado IN ('pendiente_pago','activo','canjeado','anulado')),
  pagado_at timestamptz,
  caduca_at timestamptz,
  canjeado_at timestamptz,
  email_enviado_at timestamptz
);

CREATE INDEX bonos_regalo_created_at_idx ON public.bonos_regalo (created_at DESC);

GRANT SELECT, UPDATE ON public.bonos_regalo TO authenticated;
GRANT ALL ON public.bonos_regalo TO service_role;

ALTER TABLE public.bonos_regalo ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read bonos_regalo" ON public.bonos_regalo
  FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::app_role)));

CREATE POLICY "Admins update bonos_regalo" ON public.bonos_regalo
  FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::app_role)))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::app_role)));

ALTER TABLE public.reservas
  ADD COLUMN bono_id uuid REFERENCES public.bonos_regalo(id) ON DELETE SET NULL,
  ADD COLUMN descuento_bono numeric;

CREATE UNIQUE INDEX reservas_bono_en_uso_idx ON public.reservas (bono_id)
  WHERE bono_id IS NOT NULL AND estado <> 'cancelada'::estado_reserva;