-- =========================================================================================
-- BulaPay: Sistema de Códigos de Referidos y Descuentos
-- Exclusivo para roles Supervisor ($100.000/mes) y Agente Independiente ($50.000/mes)
-- NO altera Agentes de Ruta, fórmulas de créditos/caja ni la Cadena Progresiva de Cobro
-- =========================================================================================

-- 1. Columnas en la tabla de usuarios (public.users)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS "codigo_referido" TEXT;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS "descuento_acumulado_pct" NUMERIC NOT NULL DEFAULT 0;

-- Índice único insensible a mayúsculas/minúsculas para códigos de referido
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_codigo_referido_unique
  ON public.users (UPPER(TRIM("codigo_referido")))
  WHERE "codigo_referido" IS NOT NULL AND TRIM("codigo_referido") <> '';

-- Generar código personal único para Supervisores y Agentes Independientes existentes sin código
UPDATE public.users
SET "codigo_referido" = 'BULA-' || UPPER(SUBSTRING(MD5(username || COALESCE(created_at::text, '')), 1, 6))
WHERE ("codigo_referido" IS NULL OR TRIM("codigo_referido") = '')
  AND (
    LOWER(TRIM(COALESCE(role, ''))) IN (
      'usuario supervisor',
      'supervisor',
      'administrador',
      'administrador de rutas',
      'agente independiente',
      'agente_independiente',
      'independiente'
    )
  );

-- 2. Tabla de solicitudes/canjes de descuento por referidos
CREATE TABLE IF NOT EXISTS public.referidos_descuentos (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "referidor_id" TEXT NOT NULL REFERENCES public.users("username") ON DELETE CASCADE ON UPDATE CASCADE,
  "nuevo_usuario_id" TEXT NOT NULL REFERENCES public.users("username") ON DELETE CASCADE ON UPDATE CASCADE,
  "codigo_usado" TEXT NOT NULL,
  "rol_nuevo_usuario" TEXT NOT NULL CHECK ("rol_nuevo_usuario" IN ('supervisor', 'agente_independiente')),
  "estado" TEXT NOT NULL DEFAULT 'pendiente' CHECK ("estado" IN ('pendiente', 'aprobado', 'rechazado')),
  "fecha_registro" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "fecha_resolucion" TIMESTAMPTZ
);

-- Índices para consultas rápidas en #superadmin y validaciones
CREATE INDEX IF NOT EXISTS idx_referidos_descuentos_estado
  ON public.referidos_descuentos ("estado");

CREATE INDEX IF NOT EXISTS idx_referidos_descuentos_referidor
  ON public.referidos_descuentos ("referidor_id");

CREATE INDEX IF NOT EXISTS idx_referidos_descuentos_nuevo_usuario
  ON public.referidos_descuentos ("nuevo_usuario_id");

CREATE INDEX IF NOT EXISTS idx_referidos_descuentos_codigo
  ON public.referidos_descuentos (UPPER(TRIM("codigo_usado")));

-- Evitar duplicados pendientes/aprobados para un mismo nuevo usuario
CREATE UNIQUE INDEX IF NOT EXISTS idx_referidos_descuentos_nuevo_unico
  ON public.referidos_descuentos ("nuevo_usuario_id")
  WHERE "estado" IN ('pendiente', 'aprobado');

-- 3. Permisos y Políticas RLS para referidos_descuentos (compatible con SPA BulaPay)
ALTER TABLE public.referidos_descuentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir todo a usuarios en referidos_descuentos" ON public.referidos_descuentos;
CREATE POLICY "Permitir todo a usuarios en referidos_descuentos"
  ON public.referidos_descuentos
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.referidos_descuentos TO anon, authenticated, service_role;

-- 4. Asegurar columnas de destinatario privado en bulapay_notificaciones
ALTER TABLE public.bulapay_notificaciones
  ADD COLUMN IF NOT EXISTS "target_username" TEXT;

ALTER TABLE public.bulapay_notificaciones
  ADD COLUMN IF NOT EXISTS "username" TEXT;
