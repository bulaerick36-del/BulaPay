-- =============================================================================
-- BulaPay - Migración Multimedia para Comunicados Gerenciales (Campanita PWA)
-- Tabla: public.bulapay_notificaciones + Storage Bucket: bulapay-multimedia
-- =============================================================================

-- 1. Columnas multimedia en bulapay_notificaciones
ALTER TABLE public.bulapay_notificaciones
  ADD COLUMN IF NOT EXISTS media_url TEXT;

ALTER TABLE public.bulapay_notificaciones
  ADD COLUMN IF NOT EXISTS media_type TEXT;

-- 2. Asegurar permisos públicos/autenticados sobre bulapay_notificaciones
ALTER TABLE public.bulapay_notificaciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en bulapay_notificaciones" ON public.bulapay_notificaciones;
CREATE POLICY "Permitir todo a anonimos y autenticados en bulapay_notificaciones"
  ON public.bulapay_notificaciones
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.bulapay_notificaciones TO anon, authenticated;

-- 3. Asegurar Bucket público 'bulapay-multimedia' en Supabase Storage
INSERT INTO storage.buckets (id, name, public)
VALUES ('bulapay-multimedia', 'bulapay-multimedia', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 4. Políticas RLS en storage.objects para 'bulapay-multimedia'
DROP POLICY IF EXISTS "Acceso publico lectura bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico lectura bulapay-multimedia"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'bulapay-multimedia');

DROP POLICY IF EXISTS "Acceso publico insercion bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico insercion bulapay-multimedia"
  ON storage.objects FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'bulapay-multimedia');

DROP POLICY IF EXISTS "Acceso publico actualizacion bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico actualizacion bulapay-multimedia"
  ON storage.objects FOR UPDATE
  TO public
  USING (bucket_id = 'bulapay-multimedia');

DROP POLICY IF EXISTS "Acceso publico eliminacion bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico eliminacion bulapay-multimedia"
  ON storage.objects FOR DELETE
  TO public
  USING (bucket_id = 'bulapay-multimedia');

-- 5. Recargar caché de esquema de PostgREST inmediatamente
NOTIFY pgrst, 'reload schema';
