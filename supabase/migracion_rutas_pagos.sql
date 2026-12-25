-- BulaPay: Regla Automática de 24 Horas de Migración de Rutas, Créditos y Pagos Migrados
-- Ejecutar en el Editor SQL de Supabase (100% idempotente y tolerante a columnas opcionales).
-- No altera rutas existentes ni cobros/desembolsos reales del día.

ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS es_ruta_migrada BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS capital_migrado_referencia NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS migracion_expira_en TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS es_pago_migrado BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_mass_payment BOOLEAN NOT NULL DEFAULT false;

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
  AND COALESCE(to_jsonb(c)->>'route_id', to_jsonb(c)->>'routeId', '') = r.id::text
  AND COALESCE(
        NULLIF(to_jsonb(c)->>'created_at', '')::timestamptz,
        NULLIF(to_jsonb(c)->>'fecha_apertura', '')::timestamptz
      ) <= r.migracion_expira_en
  AND COALESCE(c.es_credito_migrado, false) = false;

UPDATE public.clients cl
SET es_credito_migrado = true
FROM public.routes r
WHERE r.es_ruta_migrada = true
  AND r.migracion_expira_en IS NOT NULL
  AND COALESCE(to_jsonb(cl)->>'routeId', to_jsonb(cl)->>'route_id', '') = r.id::text
  AND NULLIF(to_jsonb(cl)->>'created_at', '')::timestamptz <= r.migracion_expira_en
  AND COALESCE(cl.es_credito_migrado, false) = false;

UPDATE public.payments p
SET es_pago_migrado = true
FROM public.routes r
WHERE r.es_ruta_migrada = true
  AND r.migracion_expira_en IS NOT NULL
  AND COALESCE(to_jsonb(p)->>'route_id', to_jsonb(p)->>'routeId', '') = r.id::text
  AND NULLIF(to_jsonb(p)->>'created_at', '')::timestamptz <= r.migracion_expira_en
  AND (
    COALESCE(p.is_mass_payment, false) = true
    OR LOWER(COALESCE(p.status, '')) LIKE '%masivo%'
    OR LOWER(COALESCE(p.status, '')) LIKE '%migrado%'
    OR LOWER(COALESCE(p.id::text, '')) LIKE 'pay_mig_%'
  )
  AND COALESCE(p.es_pago_migrado, false) = false;

-- Limpieza idempotente: eliminar filas de caja_movimientos (egreso_capital_asignado) disparadas durante las 24h
DO $$
BEGIN
  IF to_regclass('public.caja_movimientos') IS NOT NULL THEN
    DELETE FROM public.caja_movimientos m
    USING public.routes r
    WHERE r.es_ruta_migrada = true
      AND r.migracion_expira_en IS NOT NULL
      AND COALESCE(to_jsonb(m)->>'route_id', to_jsonb(m)->>'routeId', '') = r.id::text
      AND COALESCE(to_jsonb(m)->>'type', to_jsonb(m)->>'tipo', '') = 'egreso_capital_asignado'
      AND NULLIF(to_jsonb(m)->>'created_at', '')::timestamptz <= r.migracion_expira_en;
  END IF;
END $$;
