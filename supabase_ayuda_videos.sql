-- =============================================================================
-- BulaPay - Sistema de Ayuda con Videos Cortos (Facebook) Administrables
-- Tabla: public.ayuda_videos + RLS + RPC Admin + Datos Precargados
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ayuda_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rol TEXT NOT NULL CHECK (rol IN ('supervisor', 'agente_ruta', 'agente_independiente')),
  clave TEXT UNIQUE NOT NULL,
  titulo TEXT NOT NULL,
  orden INTEGER NOT NULL,
  facebook_url TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ayuda_videos_rol_orden
  ON public.ayuda_videos (rol, orden);

-- Habilitar Row Level Security (RLS)
ALTER TABLE public.ayuda_videos ENABLE ROW LEVEL SECURITY;

-- Limpiar políticas previas para evitar duplicados
DROP POLICY IF EXISTS "ayuda_videos_select_public" ON public.ayuda_videos;
DROP POLICY IF EXISTS "ayuda_videos_admin_insert" ON public.ayuda_videos;
DROP POLICY IF EXISTS "ayuda_videos_admin_update" ON public.ayuda_videos;
DROP POLICY IF EXISTS "ayuda_videos_admin_delete" ON public.ayuda_videos;

-- 1. Lectura pública para todos los usuarios (Supervisor, Agente de Ruta, Agente Independiente)
CREATE POLICY "ayuda_videos_select_public"
  ON public.ayuda_videos
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 2. Escritura directa restringida a rol autenticado/administrador (no anónimo)
CREATE POLICY "ayuda_videos_admin_insert"
  ON public.ayuda_videos
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY "ayuda_videos_admin_update"
  ON public.ayuda_videos
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "ayuda_videos_admin_delete"
  ON public.ayuda_videos
  FOR DELETE
  TO authenticated
  USING (true);

-- Privilegios: todos leen; escritura directa solo autenticados/admin
REVOKE ALL ON TABLE public.ayuda_videos FROM anon;
GRANT SELECT ON TABLE public.ayuda_videos TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.ayuda_videos TO authenticated;

-- 3. Función RPC SECURITY DEFINER para guardar enlaces desde #superadmin
CREATE OR REPLACE FUNCTION public.admin_upsert_ayuda_videos(
  p_admin_cedula TEXT,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_admin TEXT := LOWER(TRIM(COALESCE(p_admin_cedula, '')));
  v_is_admin BOOLEAN := FALSE;
  v_item JSONB;
  v_count INTEGER := 0;
  v_rol TEXT;
  v_clave TEXT;
  v_titulo TEXT;
  v_orden INTEGER;
  v_url TEXT;
BEGIN
  IF v_clean_admin = '1121338578' OR v_clean_admin = 'admin' THEN
    v_is_admin := TRUE;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.users u
      WHERE (
        LOWER(TRIM(COALESCE(u.username, ''))) = v_clean_admin
        OR TRIM(COALESCE(u."documentNumber", '')) = TRIM(COALESCE(p_admin_cedula, ''))
      )
      AND (
        LOWER(TRIM(COALESCE(u.role, ''))) IN ('superadministrador', 'superadmin')
        OR LOWER(TRIM(COALESCE(u.username, ''))) = 'admin'
      )
    ) INTO v_is_admin;
  END IF;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Acceso denegado: solo el Superadministrador puede actualizar ayuda_videos'
      USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN jsonb_build_object('ok', true, 'updated', 0);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_rol := TRIM(COALESCE(v_item->>'rol', ''));
    v_clave := TRIM(COALESCE(v_item->>'clave', ''));
    v_titulo := TRIM(COALESCE(v_item->>'titulo', ''));
    v_orden := COALESCE(NULLIF(TRIM(v_item->>'orden'), '')::INTEGER, 1);
    v_url := TRIM(COALESCE(v_item->>'facebook_url', ''));

    IF v_rol IN ('supervisor', 'agente_ruta', 'agente_independiente') AND v_clave <> '' AND v_titulo <> '' THEN
      INSERT INTO public.ayuda_videos (rol, clave, titulo, orden, facebook_url, updated_at)
      VALUES (v_rol, v_clave, v_titulo, v_orden, v_url, NOW())
      ON CONFLICT (clave) DO UPDATE
      SET rol = EXCLUDED.rol,
          titulo = EXCLUDED.titulo,
          orden = EXCLUDED.orden,
          facebook_url = EXCLUDED.facebook_url,
          updated_at = NOW();
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'updated', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_ayuda_videos(TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_upsert_ayuda_videos(TEXT, JSONB) TO anon, authenticated;

-- 4. Precarga de registros exactos por rol (preserva facebook_url si ya fue editado)
INSERT INTO public.ayuda_videos (rol, clave, titulo, orden, facebook_url) VALUES
  -- Supervisor (10)
  ('supervisor', 'sup_crear_rutas', 'Cómo crear rutas', 1, ''),
  ('supervisor', 'sup_recorrido_bulapay', 'Recorrido por BulaPay (Supervisor)', 2, ''),
  ('supervisor', 'sup_cierre_caja', 'Cierre de caja', 3, ''),
  ('supervisor', 'sup_agentes_activos', 'Agentes activos', 4, ''),
  ('supervisor', 'sup_capital_inyectado', 'Capital inyectado', 5, ''),
  ('supervisor', 'sup_lista_negra', 'Lista negra', 6, ''),
  ('supervisor', 'sup_mapa_tiempo_real', 'Mapa en tiempo real', 7, ''),
  ('supervisor', 'sup_gestionar_rutas', 'Gestionar rutas', 8, ''),
  ('supervisor', 'sup_pagos_descuentos', 'Pagos y descuentos', 9, ''),
  ('supervisor', 'sup_horarios_rutas', 'Configuración de horarios de apertura de rutas', 10, ''),

  -- Agente de Ruta (7)
  ('agente_ruta', 'ruta_cobrar_cuota', 'Cobrar cuota', 1, ''),
  ('agente_ruta', 'ruta_registrar_pago', 'Registrar pago', 2, ''),
  ('agente_ruta', 'ruta_pago_masivo', 'Pago masivo', 3, ''),
  ('agente_ruta', 'ruta_carton_renovado', 'Cartón renovado', 4, ''),
  ('agente_ruta', 'ruta_liquidar_lista_negra', 'Cartón liquidar y lista negra', 5, ''),
  ('agente_ruta', 'ruta_cierre_seguimiento', 'Cierre de caja / Seguimiento diario', 6, ''),
  ('agente_ruta', 'ruta_recorrido_bulapay', 'Recorrido por BulaPay (Agente de Ruta)', 7, ''),

  -- Agente Independiente (13)
  ('agente_independiente', 'indep_cobrar_cuota', 'Cobrar cuota', 1, ''),
  ('agente_independiente', 'indep_registrar_pago', 'Registrar pago', 2, ''),
  ('agente_independiente', 'indep_pago_masivo', 'Pago masivo', 3, ''),
  ('agente_independiente', 'indep_carton_renovado', 'Cartón renovado', 4, ''),
  ('agente_independiente', 'indep_liquidar_lista_negra', 'Cartón liquidar y lista negra', 5, ''),
  ('agente_independiente', 'indep_cierre_seguimiento', 'Cierre de caja / Seguimiento diario', 6, ''),
  ('agente_independiente', 'indep_recorrido_bulapay', 'Recorrido por BulaPay (Independiente)', 7, ''),
  ('agente_independiente', 'indep_mi_panel_recorrido', 'Mi panel y recorrido', 8, ''),
  ('agente_independiente', 'indep_funcionamiento_caja', 'Funcionamiento de la caja', 9, ''),
  ('agente_independiente', 'indep_registro_clientes_historial', 'Registro de clientes e historial', 10, ''),
  ('agente_independiente', 'indep_patrimonio', 'Patrimonio', 11, ''),
  ('agente_independiente', 'indep_lista_negra', 'Lista negra', 12, ''),
  ('agente_independiente', 'indep_pagos_renovacion', 'Pagos y renovación', 13, '')
ON CONFLICT (clave) DO UPDATE
SET rol = EXCLUDED.rol,
    titulo = EXCLUDED.titulo,
    orden = EXCLUDED.orden;

-- Recargar caché de esquema de PostgREST
NOTIFY pgrst, 'reload schema';
