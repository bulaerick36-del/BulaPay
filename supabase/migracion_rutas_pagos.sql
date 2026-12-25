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

-- Backfill idempotente: marcar créditos y pagos masivos ya creados dentro de la ventana de 24h de rutas migradas
UPDATE public.cartones c
SET es_credito_migrado = true
FROM public.routes r
WHERE r.es_ruta_migrada = true
  AND r.migracion_expira_en IS NOT NULL
  AND c.route_id::text = r.id::text
  AND COALESCE(c.created_at, c.fecha_apertura) <= r.migracion_expira_en
  AND COALESCE(c.es_credito_migrado, false) = false;

UPDATE public.clients cl
SET es_credito_migrado = true
FROM public.routes r
WHERE r.es_ruta_migrada = true
  AND r.migracion_expira_en IS NOT NULL
  AND cl."routeId"::text = r.id::text
  AND cl.created_at <= r.migracion_expira_en
  AND COALESCE(cl.es_credito_migrado, false) = false;

UPDATE public.payments p
SET es_pago_migrado = true
FROM public.routes r
WHERE r.es_ruta_migrada = true
  AND r.migracion_expira_en IS NOT NULL
  AND p.route_id::text = r.id::text
  AND p.created_at <= r.migracion_expira_en
  AND (
    COALESCE(p.is_mass_payment, false) = true
    OR LOWER(COALESCE(p.status, '')) LIKE '%masivo%'
    OR LOWER(COALESCE(p.status, '')) LIKE '%migrado%'
    OR LOWER(COALESCE(p.id, '')) LIKE 'pay_mig_%'
  )
  AND COALESCE(p.es_pago_migrado, false) = false;

-- Limpieza idempotente: eliminar filas de caja_movimientos (egreso_capital_asignado) disparadas por créditos migrados dentro de las 24h
DELETE FROM public.caja_movimientos m
USING public.routes r
WHERE r.es_ruta_migrada = true
  AND r.migracion_expira_en IS NOT NULL
  AND COALESCE(m.route_id::text, '') = r.id::text
  AND m.type = 'egreso_capital_asignado'
  AND m.created_at <= r.migracion_expira_en;
