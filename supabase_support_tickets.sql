-- ============================================================================
-- BulaPay - Tabla y Políticas RLS para Mensajería Interna de Soporte
-- Modal "Contáctanos" -> Panel Superadministrador (#superadmin -> 4. Soporte y Mensajes)
-- ============================================================================

-- 1. Crear tabla si no existe con todas las columnas sincronizadas
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  document_number TEXT,
  role TEXT NOT NULL DEFAULT 'Usuario',
  whatsapp TEXT,
  category TEXT DEFAULT 'hablar_asesor',
  message TEXT NOT NULL,
  attachment JSONB DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'Pendiente',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Asegurar columnas en caso de que la tabla ya existiera con un esquema anterior
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS document_number TEXT;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS whatsapp TEXT;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'hablar_asesor';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS attachment JSONB DEFAULT NULL;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Pendiente';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 3. Índice para lectura ordenada por fecha descendente en #superadmin
CREATE INDEX IF NOT EXISTS idx_support_tickets_created_at
  ON public.support_tickets (created_at DESC);

-- 4. Habilitar Row Level Security (RLS)
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

-- 5. Limpiar políticas anteriores para evitar duplicados o conflictos
DROP POLICY IF EXISTS "Permitir todo a anonimos en support_tickets" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_public_insert" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_select" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_update" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_delete" ON public.support_tickets;

-- 6. INSERT público (anon y authenticated) para enviar desde #agent-login, #customer o cualquier pantalla sin sesión
CREATE POLICY "support_tickets_public_insert"
  ON public.support_tickets
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- 7. SELECT en #superadmin (y Realtime)
CREATE POLICY "support_tickets_superadmin_select"
  ON public.support_tickets
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 8. UPDATE en #superadmin (marcar como Resuelto / Pendiente)
CREATE POLICY "support_tickets_superadmin_update"
  ON public.support_tickets
  FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- 9. DELETE en #superadmin (eliminar registros de soporte)
CREATE POLICY "support_tickets_superadmin_delete"
  ON public.support_tickets
  FOR DELETE
  TO anon, authenticated
  USING (true);

-- 10. Permisos de tabla para roles anon y authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_tickets TO anon, authenticated;

-- 11. Habilitar Realtime en public.support_tickets (si aún no está agregada a la publicación)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'support_tickets'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.support_tickets;
  END IF;
END $$;

-- 12. Recargar caché de esquema de PostgREST inmediatamente
NOTIFY pgrst, 'reload schema';
