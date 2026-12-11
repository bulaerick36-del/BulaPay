-- =============================================================================
-- BulaPay: Normalización segura de estado en cartones renovados (Supabase)
-- Objetivo:
--   1) Corregir cartones NUEVOS activos que quedaron guardados por error con
--      estado = 'RENOVADO' teniendo saldo pendiente > 0 -> 'ACTIVO POR RENOVACION'.
--   2) Unificar cartones activos con formato legado 'activo_por_renovacion'
--      con saldo pendiente > 0 -> 'ACTIVO POR RENOVACION'.
--   3) Mantener intactos los cartones anteriores ya cerrados (outstanding = 0).
-- =============================================================================

-- PASO 1 (Solo lectura): Revisar qué cartones activos quedaron marcados como 'RENOVADO'
SELECT
  id,
  cliente_id,
  numero_carton,
  estado,
  status,
  monto_prestado,
  total_debt,
  outstanding,
  fecha_apertura,
  fecha_cierre,
  created_at
FROM cartones
WHERE UPPER(TRIM(COALESCE(estado, ''))) = 'RENOVADO'
  AND COALESCE(outstanding, 0) > 0
ORDER BY created_at DESC;

-- PASO 2: Actualización segura en transacción
BEGIN;

UPDATE cartones
SET
  estado = 'ACTIVO POR RENOVACION',
  status = 'ACTIVO POR RENOVACION',
  fecha_cierre = NULL,
  updated_at = NOW()
WHERE UPPER(TRIM(COALESCE(estado, ''))) = 'RENOVADO'
  AND COALESCE(outstanding, 0) > 0;

-- Opcional: normalizar también registros activos en formato legado 'activo_por_renovacion'
UPDATE cartones
SET
  estado = 'ACTIVO POR RENOVACION',
  status = 'ACTIVO POR RENOVACION',
  updated_at = NOW()
WHERE UPPER(TRIM(COALESCE(estado, ''))) = 'ACTIVO_POR_RENOVACION'
  AND COALESCE(outstanding, 0) > 0;

COMMIT;

-- PASO 3 (Verificación): Confirmar que no queden cartones 'RENOVADO' con saldo > 0
SELECT
  estado,
  COUNT(*) AS total_cartones,
  COUNT(*) FILTER (WHERE COALESCE(outstanding, 0) > 0) AS con_saldo_pendiente
FROM cartones
WHERE UPPER(TRIM(COALESCE(estado, ''))) IN ('RENOVADO', 'ACTIVO POR RENOVACION', 'ACTIVO_POR_RENOVACION', 'ACTIVO')
GROUP BY estado
ORDER BY estado;
