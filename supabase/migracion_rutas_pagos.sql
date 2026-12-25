-- BulaPay: Regla Automática de 24 Horas de Migración de Rutas, Créditos y Pagos Migrados
-- Ejecutar en el Editor SQL de Supabase.
-- No altera rutas existentes ni cobros/desembolsos reales del día.

ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS es_ruta_migrada BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS capital_migrado_referencia NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS migracion_expira_en TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS es_pago_migrado BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.cartones
  ADD COLUMN IF NOT EXISTS es_credito_migrado BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS es_credito_migrado BOOLEAN NOT NULL DEFAULT false;

-- Índices parciales para auditoría, ventana 24h y exclusión rápida en arqueos/cierres
CREATE INDEX IF NOT EXISTS idx_routes_es_ruta_migrada
  ON public.routes (es_ruta_migrada, migracion_expira_en)
  WHERE es_ruta_migrada = true;

CREATE INDEX IF NOT EXISTS idx_payments_es_pago_migrado
  ON public.payments (es_pago_migrado)
  WHERE es_pago_migrado = true;

CREATE INDEX IF NOT EXISTS idx_cartones_es_credito_migrado
  ON public.cartones (es_credito_migrado)
  WHERE es_credito_migrado = true;
