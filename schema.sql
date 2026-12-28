-- Script Maestro para Supabase (BulaPay PostgreSQL Schema)

-- Habilitar RLS (Row Level Security) y políticas de acceso para la clave anon
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS clients;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS routes;

-- 1. Tabla de Rutas
CREATE TABLE routes (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "agentUsername" TEXT,
  "agentName" TEXT,
  "capital" NUMERIC NOT NULL DEFAULT 0,
  "collected" NUMERIC NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'En Ruta',
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "supervisor_id" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW(),
  "opening_time" TEXT DEFAULT '06:00',
  "has_extension" BOOLEAN DEFAULT false,
  "workingDays" TEXT DEFAULT 'Mon-Sat'
);

-- 2. Tabla de Usuarios
CREATE TABLE users (
  "username" TEXT PRIMARY KEY,
  "password" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "company" TEXT,
  "city" TEXT,
  "zone" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "supervisor" TEXT REFERENCES users("username") ON DELETE SET NULL,
  "routeId" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "documentType" TEXT,
  "documentNumber" TEXT,
  "estado_suscripcion" TEXT DEFAULT 'activa_prueba',
  "id_metodo_pago" TEXT,
  "supervisor_id" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW(),
  "last_lat" NUMERIC,
  "last_lng" NUMERIC,
  "last_location_time" TIMESTAMPTZ,
  "aceptacion_terminos" BOOLEAN DEFAULT true,
  "fecha_aceptacion_terminos" TIMESTAMPTZ DEFAULT NOW(),
  "version_terminos" TEXT DEFAULT '1.0',
  "nombre_firmante" TEXT,
  "documento_firmante" TEXT,
  "tipo_documento_firmante" TEXT,
  "hash_firma_digital" TEXT,
  "last_sign_in_at" TIMESTAMPTZ DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Tabla de Clientes
CREATE TABLE clients (
  "cedula" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "city" TEXT NOT NULL,
  "zone" TEXT NOT NULL,
  "risk" TEXT NOT NULL DEFAULT 'Verde',
  "totalDebt" NUMERIC NOT NULL DEFAULT 0,
  "outstanding" NUMERIC NOT NULL DEFAULT 0,
  "installmentsCount" INTEGER NOT NULL DEFAULT 1,
  "installmentAmount" NUMERIC NOT NULL DEFAULT 0,
  "routeId" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL,
  "supervisor_id" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Tabla de Pagos
CREATE TABLE payments (
  "id" TEXT PRIMARY KEY,
  "clientCedula" TEXT REFERENCES clients("cedula") ON DELETE CASCADE,
  "installmentNumber" INTEGER NOT NULL,
  "amount" NUMERIC NOT NULL,
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "agentName" TEXT NOT NULL,
  "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL,
  "status" TEXT NOT NULL,
  "signature" TEXT NOT NULL,
  "supervisor_id" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

-- Habilitar RLS en todas las tablas
ALTER TABLE routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

-- Crear políticas de acceso para usuarios anon y authenticated
DROP POLICY IF EXISTS "Permitir todo a anonimos en routes" ON routes;
DROP POLICY IF EXISTS "Permitir todo a usuarios en routes" ON routes;
CREATE POLICY "Permitir todo a usuarios en routes" ON routes FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Permitir todo a anonimos en users" ON users;
DROP POLICY IF EXISTS "Permitir todo a usuarios en users" ON users;
CREATE POLICY "Permitir todo a usuarios en users" ON users FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Permitir todo a anonimos en clients" ON clients;
DROP POLICY IF EXISTS "Permitir todo a usuarios en clients" ON clients;
CREATE POLICY "Permitir todo a usuarios en clients" ON clients FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Permitir todo a anonimos en payments" ON payments;
DROP POLICY IF EXISTS "Permitir todo a usuarios en payments" ON payments;
CREATE POLICY "Permitir todo a usuarios en payments" ON payments FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Otorgar privilegios explícitos a los roles anon y authenticated
GRANT ALL ON TABLE routes TO anon, authenticated;
GRANT ALL ON TABLE users TO anon, authenticated;
GRANT ALL ON TABLE clients TO anon, authenticated;
GRANT ALL ON TABLE payments TO anon, authenticated;

-- Función RPC con SECURITY DEFINER para calcular recaudo de agente sin bloqueos 401
-- =========================================================================================
-- BulaPay: Cierre de Jornada y Reinicio de Recaudo por Horario de Ruta
-- Define la Jornada Operativa según opening_time configurado en la ruta (ej: 06:00 AM)
-- Al iniciar el nuevo día laboral o al ejecutar Cierre de Caja, el contador reinicia a $0
-- y envía el recaudo acumulado de la jornada previa al historial/cierre.
-- =========================================================================================

-- 1. Campos de control de cierre en la tabla routes
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "fecha_ultimo_cierre" TIMESTAMPTZ;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "ultimo_recaudo_cierre" NUMERIC DEFAULT 0;

-- 2. Tabla de Historial de Cierres de Jornada / Caja
CREATE TABLE IF NOT EXISTS cierres_jornada (
    "id" TEXT PRIMARY KEY,
    "route_id" TEXT REFERENCES routes("id") ON DELETE SET NULL,
    "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL,
    "agent_name" TEXT,
    "supervisor_id" TEXT,
    "fecha_jornada" TEXT NOT NULL,
    "hora_apertura" TEXT DEFAULT '06:00',
    "inicio_jornada" TIMESTAMPTZ NOT NULL,
    "fin_jornada" TIMESTAMPTZ NOT NULL,
    "fecha_cierre" TIMESTAMPTZ DEFAULT NOW(),
    "total_recaudado" NUMERIC NOT NULL DEFAULT 0,
    "total_prestado" NUMERIC NOT NULL DEFAULT 0,
    "efectivo_inicial" NUMERIC NOT NULL DEFAULT 0,
    "efectivo_entregar" NUMERIC NOT NULL DEFAULT 0,
    "detalles" JSONB DEFAULT '{}'::jsonb,
    "tipo_cierre" TEXT DEFAULT 'manual', -- 'manual' (cierre de caja) o 'automatico_reinicio'
    "created_at" TIMESTAMPTZ DEFAULT NOW()
);

-- Tabla equivalente / sinónimo jornadas_archivadas para persistencia de cierres históricos
CREATE TABLE IF NOT EXISTS jornadas_archivadas (
    "id" TEXT PRIMARY KEY,
    "route_id" TEXT,
    "agent_id" TEXT,
    "agent_name" TEXT,
    "supervisor_id" TEXT,
    "fecha_jornada" TEXT NOT NULL,
    "hora_apertura" TEXT DEFAULT '06:00',
    "inicio_jornada" TIMESTAMPTZ,
    "fin_jornada" TIMESTAMPTZ,
    "fecha_cierre" TIMESTAMPTZ DEFAULT NOW(),
    "total_recaudado" NUMERIC NOT NULL DEFAULT 0,
    "total_prestado" NUMERIC NOT NULL DEFAULT 0,
    "efectivo_inicial" NUMERIC NOT NULL DEFAULT 0,
    "efectivo_entregar" NUMERIC NOT NULL DEFAULT 0,
    "detalles" JSONB DEFAULT '{}'::jsonb,
    "tipo_cierre" TEXT DEFAULT 'manual',
    "created_at" TIMESTAMPTZ DEFAULT NOW()
);

-- Permisos y Políticas RLS para cierres_jornada y jornadas_archivadas
GRANT ALL ON TABLE cierres_jornada TO anon, authenticated;
ALTER TABLE cierres_jornada ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en cierres_jornada" ON cierres_jornada;
DROP POLICY IF EXISTS "Permitir todo a usuarios en cierres_jornada" ON cierres_jornada;
CREATE POLICY "Permitir todo a usuarios en cierres_jornada" ON cierres_jornada FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

GRANT ALL ON TABLE jornadas_archivadas TO anon, authenticated;
ALTER TABLE jornadas_archivadas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en jornadas_archivadas" ON jornadas_archivadas;
DROP POLICY IF EXISTS "Permitir todo a usuarios en jornadas_archivadas" ON jornadas_archivadas;
CREATE POLICY "Permitir todo a usuarios en jornadas_archivadas" ON jornadas_archivadas FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 3. Función RPC get_agent_recaudo_hoy basada en la Jornada Operativa de la Ruta
CREATE OR REPLACE FUNCTION get_agent_recaudo_hoy(
    p_agent_id text DEFAULT NULL, 
    p_date text DEFAULT NULL, 
    p_route_id text DEFAULT NULL
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_clean_agent text;
    v_clean_route text;
    v_opening_time text := '06:00';
    v_open_time_val time := '06:00:00'::time;
    v_ultimo_cierre timestamptz;
    v_ultimo_cierre_tabla timestamptz;
    v_now_bogota timestamp;
    v_today_date date;
    v_shift_today timestamp;
    v_shift_start_local timestamp;
    v_shift_end_local timestamp;
    v_shift_start timestamptz;
    v_shift_end timestamptz;
    v_effective_start timestamptz;
    v_total numeric := 0;
BEGIN
    v_clean_agent := NULLIF(TRIM(p_agent_id), '');
    v_clean_route := NULLIF(TRIM(p_route_id), '');

    -- 1. Obtener la ruta vinculada y su horario configurado de apertura (opening_time)
    IF v_clean_route IS NOT NULL THEN
        SELECT 
            COALESCE(NULLIF(TRIM(opening_time), ''), '06:00'),
            fecha_ultimo_cierre
        INTO v_opening_time, v_ultimo_cierre
        FROM routes
        WHERE id = v_clean_route
        LIMIT 1;
    ELSIF v_clean_agent IS NOT NULL THEN
        SELECT 
            r.id,
            COALESCE(NULLIF(TRIM(r.opening_time), ''), '06:00'),
            r.fecha_ultimo_cierre
        INTO v_clean_route, v_opening_time, v_ultimo_cierre
        FROM routes r
        WHERE LOWER(r."agentUsername") = LOWER(v_clean_agent)
           OR LOWER(COALESCE(r."agentName", '')) = LOWER(v_clean_agent)
           OR r.id IN (SELECT u."routeId" FROM users u WHERE LOWER(u.username) = LOWER(v_clean_agent))
        LIMIT 1;
    END IF;

    -- Validar formato de hora de apertura (HH:MM)
    BEGIN
        v_open_time_val := (v_opening_time || ':00')::time;
    EXCEPTION WHEN OTHERS THEN
        v_opening_time := '06:00';
        v_open_time_val := '06:00:00'::time;
    END;

    -- 2. Calcular la ventana de Jornada Operativa en hora local de Colombia (America/Bogota, UTC-5)
    v_now_bogota := NOW() AT TIME ZONE 'America/Bogota';
    v_today_date := v_now_bogota::date;
    v_shift_today := v_today_date + v_open_time_val;

    IF p_date IS NOT NULL AND p_date ~ '^\d{4}-\d{2}-\d{2}$' THEN
        -- Si se especifica una fecha explícita, la jornada inicia a la hora de apertura de esa fecha
        v_shift_start_local := p_date::date + v_open_time_val;
        v_shift_end_local := v_shift_start_local + INTERVAL '1 day';
    ELSE
        -- Jornada activa actual: si la hora actual es menor que la hora de apertura (ej: 2:00 AM),
        -- pertenece a la jornada operativa iniciada ayer a las 6:00 AM
        IF v_now_bogota >= v_shift_today THEN
            v_shift_start_local := v_shift_today;
            v_shift_end_local := v_shift_today + INTERVAL '1 day';
        ELSE
            v_shift_start_local := v_shift_today - INTERVAL '1 day';
            v_shift_end_local := v_shift_today;
        END IF;
    END IF;

    v_shift_start := v_shift_start_local AT TIME ZONE 'America/Bogota';
    v_shift_end := v_shift_end_local AT TIME ZONE 'America/Bogota';

    -- 3. Verificar si se realizó cierre de caja previo dentro de esta jornada operativa
    -- Buscar el último cierre en la tabla cierres_jornada
    BEGIN
        SELECT MAX(fecha_cierre)
        INTO v_ultimo_cierre_tabla
        FROM cierres_jornada
        WHERE (
            (v_clean_route IS NOT NULL AND route_id = v_clean_route)
            OR (v_clean_agent IS NOT NULL AND LOWER(agent_id) = LOWER(v_clean_agent))
        )
        AND fecha_cierre >= v_shift_start
        AND fecha_cierre <= NOW();
    EXCEPTION WHEN OTHERS THEN
        v_ultimo_cierre_tabla := NULL;
    END;

    IF v_ultimo_cierre_tabla IS NOT NULL AND (v_ultimo_cierre IS NULL OR v_ultimo_cierre_tabla > v_ultimo_cierre) THEN
        v_ultimo_cierre := v_ultimo_cierre_tabla;
    END IF;

    -- Si hubo un cierre previo dentro de esta jornada, el contador de Recaudado Hoy reinicia desde el momento del cierre
    IF v_ultimo_cierre IS NOT NULL AND v_ultimo_cierre >= v_shift_start AND v_ultimo_cierre <= NOW() THEN
        v_effective_start := v_ultimo_cierre;
    ELSE
        v_effective_start := v_shift_start;
    END IF;

    -- 4. Sumatoria directa y bruta de la tabla payments en la jornada operativa (o posterior al último cierre)
    -- Sin depender del estado del cartón ni de llaves de cliente que colapsen múltiples retanqueos
    SELECT COALESCE(SUM(p.amount), 0)
    INTO v_total
    FROM payments p
    WHERE (
        (v_clean_agent IS NOT NULL AND (
            LOWER(COALESCE(p.agent_id, '')) = LOWER(v_clean_agent)
            OR LOWER(COALESCE(p."agentName", '')) = LOWER(v_clean_agent)
        ))
        OR
        (v_clean_route IS NOT NULL AND (
            p."routeId" = v_clean_route OR p.route_id = v_clean_route
        ))
    )
    AND (
        (p.created_at IS NOT NULL AND p.created_at >= v_effective_start AND p.created_at < v_shift_end)
        OR
        (p.created_at IS NULL AND p.date = v_shift_start_local::date AND v_effective_start <= v_shift_start)
    )
    AND COALESCE(p.id, '') NOT LIKE 'pay_init_%'
    AND COALESCE(p.id, '') NOT LIKE 'pend_%'
    AND UPPER(COALESCE(p.status, '')) NOT IN ('NO PAGO', 'PENDIENTE', 'LIQUIDADO_MORA', 'CANCELADO', 'RECHAZADO')
    AND p.amount > 0;

    RETURN v_total;
END;
$$;

GRANT EXECUTE ON FUNCTION get_agent_recaudo_hoy(text, text, text) TO anon, authenticated;

-- 4. RPC para Efectuar y Confirmar Cierre de Jornada de Ruta
CREATE OR REPLACE FUNCTION cerrar_jornada_ruta(
    p_route_id text,
    p_agent_id text DEFAULT NULL,
    p_supervisor_id text DEFAULT NULL,
    p_tipo_cierre text DEFAULT 'manual',
    p_detalles jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_clean_route text;
    v_clean_agent text;
    v_agent_name text;
    v_opening_time text := '06:00';
    v_recaudo_actual numeric := 0;
    v_shift_start timestamptz;
    v_shift_end timestamptz;
    v_shift_date_str text;
    v_cierre_id text;
    v_now timestamptz := NOW();
    v_now_bogota timestamp;
    v_open_time_val time;
    v_today_date date;
    v_shift_today timestamp;
    v_shift_start_local timestamp;
    v_shift_end_local timestamp;
    v_result jsonb;
BEGIN
    v_clean_route := NULLIF(TRIM(p_route_id), '');
    v_clean_agent := NULLIF(TRIM(p_agent_id), '');

    IF v_clean_route IS NULL AND v_clean_agent IS NOT NULL THEN
        SELECT r.id, r."agentName", COALESCE(NULLIF(TRIM(r.opening_time), ''), '06:00')
        INTO v_clean_route, v_agent_name, v_opening_time
        FROM routes r
        WHERE LOWER(r."agentUsername") = LOWER(v_clean_agent)
           OR LOWER(COALESCE(r."agentName", '')) = LOWER(v_clean_agent)
           OR r.id IN (SELECT u."routeId" FROM users u WHERE LOWER(u.username) = LOWER(v_clean_agent))
        LIMIT 1;
    ELSIF v_clean_route IS NOT NULL THEN
        SELECT "agentUsername", "agentName", COALESCE(NULLIF(TRIM(opening_time), ''), '06:00')
        INTO v_clean_agent, v_agent_name, v_opening_time
        FROM routes
        WHERE id = v_clean_route
        LIMIT 1;
    END IF;

    IF v_clean_agent IS NULL THEN
        v_clean_agent := p_agent_id;
    END IF;

    -- Calcular jornada operativa actual
    BEGIN
        v_open_time_val := (v_opening_time || ':00')::time;
    EXCEPTION WHEN OTHERS THEN
        v_open_time_val := '06:00:00'::time;
    END;

    v_now_bogota := v_now AT TIME ZONE 'America/Bogota';
    v_today_date := v_now_bogota::date;
    v_shift_today := v_today_date + v_open_time_val;

    IF v_now_bogota >= v_shift_today THEN
        v_shift_start_local := v_shift_today;
        v_shift_end_local := v_shift_today + INTERVAL '1 day';
    ELSE
        v_shift_start_local := v_shift_today - INTERVAL '1 day';
        v_shift_end_local := v_shift_today;
    END IF;

    v_shift_start := v_shift_start_local AT TIME ZONE 'America/Bogota';
    v_shift_end := v_shift_end_local AT TIME ZONE 'America/Bogota';
    v_shift_date_str := to_char(v_shift_start_local, 'YYYY-MM-DD');

    -- Calcular recaudo acumulado de la jornada antes del cierre
    v_recaudo_actual := get_agent_recaudo_hoy(v_clean_agent, v_shift_date_str, v_clean_route);

    -- Generar ID de cierre
    v_cierre_id := 'cierre_' || COALESCE(v_clean_route, 'gral') || '_' || v_shift_date_str || '_' || EXTRACT(EPOCH FROM v_now)::bigint::text;

    -- Registrar cierre en cierres_jornada
    INSERT INTO cierres_jornada (
        id, route_id, agent_id, agent_name, supervisor_id,
        fecha_jornada, hora_apertura, inicio_jornada, fin_jornada,
        fecha_cierre, total_recaudado, total_prestado,
        efectivo_inicial, efectivo_entregar, detalles, tipo_cierre, created_at
    ) VALUES (
        v_cierre_id,
        v_clean_route,
        v_clean_agent,
        COALESCE(v_agent_name, v_clean_agent),
        p_supervisor_id,
        v_shift_date_str,
        v_opening_time,
        v_shift_start,
        v_shift_end,
        v_now,
        v_recaudo_actual,
        COALESCE((p_detalles->>'total_prestado')::numeric, 0),
        COALESCE((p_detalles->>'efectivo_inicial')::numeric, 0),
        COALESCE((p_detalles->>'efectivo_entregar')::numeric, 0),
        p_detalles,
        COALESCE(p_tipo_cierre, 'manual'),
        v_now
    )
    ON CONFLICT (id) DO UPDATE SET
        total_recaudado = EXCLUDED.total_recaudado,
        fecha_cierre = EXCLUDED.fecha_cierre,
        detalles = EXCLUDED.detalles;

    -- Actualizar ruta con fecha de último cierre y reiniciar contador collected
    IF v_clean_route IS NOT NULL THEN
        UPDATE routes
        SET fecha_ultimo_cierre = v_now,
            ultimo_recaudo_cierre = v_recaudo_actual,
            collected = 0
        WHERE id = v_clean_route;
    END IF;

    v_result := jsonb_build_object(
        'success', true,
        'cierre_id', v_cierre_id,
        'route_id', v_clean_route,
        'agent_id', v_clean_agent,
        'fecha_jornada', v_shift_date_str,
        'total_recaudado_cerrado', v_recaudo_actual,
        'fecha_cierre', v_now
    );

    RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION cerrar_jornada_ruta(text, text, text, text, jsonb) TO anon, authenticated;

-- 5. RPC para Auto-Cierre / Archivo de Jornada Previa al Iniciar Nuevo Horario Laboral
CREATE OR REPLACE FUNCTION verificar_cierre_automatico_jornada(
    p_route_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    r RECORD;
    v_opening_time text;
    v_open_time_val time;
    v_now_bogota timestamp;
    v_shift_today timestamp;
    v_prev_shift_date text;
    v_prev_recaudo numeric;
    v_already_closed boolean;
    v_archived_count integer := 0;
BEGIN
    v_now_bogota := NOW() AT TIME ZONE 'America/Bogota';

    FOR r IN 
        SELECT id, "agentUsername", "agentName", supervisor_id, COALESCE(NULLIF(TRIM(opening_time), ''), '06:00') as op_time
        FROM routes
        WHERE (p_route_id IS NULL OR id = p_route_id)
    LOOP
        v_opening_time := r.op_time;
        BEGIN
            v_open_time_val := (v_opening_time || ':00')::time;
        EXCEPTION WHEN OTHERS THEN
            v_open_time_val := '06:00:00'::time;
        END;

        v_shift_today := v_now_bogota::date + v_open_time_val;

        -- Solo se auto-archiva si ya comenzó el nuevo día laboral (hora actual >= hora apertura)
        IF v_now_bogota >= v_shift_today THEN
            v_prev_shift_date := to_char(v_now_bogota::date - INTERVAL '1 day', 'YYYY-MM-DD');

            -- Verificar si ya existe cierre para esa fecha
            SELECT EXISTS (
                SELECT 1 FROM cierres_jornada 
                WHERE route_id = r.id AND fecha_jornada = v_prev_shift_date
            ) INTO v_already_closed;

            IF NOT v_already_closed THEN
                -- Obtener recaudo de esa jornada previa
                v_prev_recaudo := get_agent_recaudo_hoy(r."agentUsername", v_prev_shift_date, r.id);
                IF v_prev_recaudo > 0 THEN
                    PERFORM cerrar_jornada_ruta(
                        r.id, 
                        r."agentUsername", 
                        r.supervisor_id, 
                        'automatico_reinicio', 
                        jsonb_build_object('motivo', 'Inicio de nuevo horario laboral - Reinicio a $0')
                    );
                    v_archived_count := v_archived_count + 1;
                END IF;
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('success', true, 'archived_count', v_archived_count);
END;
$$;

GRANT EXECUTE ON FUNCTION verificar_cierre_automatico_jornada(text) TO anon, authenticated;


INSERT INTO users ("username", "password", "name", "role", "company", "city", "zone", "phone", "email") VALUES
('admin', '123', 'Carlos Mendoza', 'Usuario Supervisor', 'Logística Mendoza S.A.', 'Bogotá', 'Chapinero / Norte', '+57 315 123 4567', 'contacto@logisticamendoza.co'),
('tienda', '123', 'Almacén La Esquina', 'Comercio Independiente', 'Almacén La Esquina', 'Bogotá', 'Centro / Santa Fe', '+57 318 987 6543', 'laesquina@gmail.com'),
('medellin_sup', '123', 'Inés Restrepo', 'Usuario Supervisor', 'Inversiones Antioquia', 'Medellín', 'El Poblado / Laureles', '+57 310 444 5566', 'contacto@inversionesantioquia.com'),
('cali_sup', '123', 'Felipe Caicedo', 'Usuario Supervisor', 'CrediCali S.A.S.', 'Cali', 'Oriente / Versalles', '+57 312 888 9900', 'felipe.caicedo@credicali.com');

-- 2. Rutas Semilla
INSERT INTO routes ("id", "name", "agentUsername", "agentName", "capital", "collected", "status", "date") VALUES
('route_1', 'Ruta Centro - Norte', 'agente1', 'Juan Pérez', 500000, 180000, 'En Ruta', '2026-06-18'),
('route_2', 'Ruta Zona Sur', 'agente2', 'María López', 300000, 150000, 'Completado', '2026-06-18');

-- 3. Agentes de Ruta Semilla (que dependen de las rutas)
INSERT INTO users ("username", "password", "name", "role", "company", "city", "zone", "phone", "email", "supervisor", "routeId") VALUES
('agente1', '123', 'Juan Pérez', 'Agente de Ruta', NULL, NULL, NULL, NULL, NULL, 'admin', 'route_1'),
('agente2', '123', 'María López', 'Agente de Ruta', NULL, NULL, NULL, NULL, NULL, 'admin', 'route_2');

-- 4. Clientes Semilla
INSERT INTO clients ("cedula", "name", "phone", "email", "city", "zone", "risk", "totalDebt", "outstanding", "installmentsCount", "installmentAmount", "routeId") VALUES
('12345', 'Roberto Gómez', '3115551234', 'roberto.gomez@gmail.com', 'Bogotá', 'Centro', 'Verde', 500000, 150000, 5, 100000, 'route_1'),
('67890', 'Ana María Silva', '3125556789', 'ana.silva@outlook.com', 'Bogotá', 'Norte', 'Amarillo', 400000, 240000, 5, 80000, 'route_1'),
('11223', 'Pedro Pablo Restrepo', '3105559988', 'pedro.restrepo@yahoo.com', 'Medellín', 'Sur', 'Rojo', 600000, 450000, 6, 100000, 'route_2');

-- 5. Pagos Semilla
INSERT INTO payments ("id", "clientCedula", "installmentNumber", "amount", "date", "agentName", "agent_id", "status", "signature") VALUES
('pay_1', '12345', 1, 100000, '2026-06-01', 'Juan Pérez', 'agente1', 'Pagado', 'BulaPay-SIG-12345-01'),
('pay_2', '12345', 2, 100000, '2026-06-08', 'Juan Pérez', 'agente1', 'Pagado', 'BulaPay-SIG-12345-02'),
('pay_3', '12345', 3, 150000, '2026-06-15', 'Juan Pérez', 'agente1', 'Pagado', 'BulaPay-SIG-12345-03'),
('pay_4', '67890', 1, 80000, '2026-06-02', 'Juan Pérez', 'agente1', 'Pagado', 'BulaPay-SIG-67890-01'),
('pay_5', '67890', 2, 80000, '2026-06-12', 'Juan Pérez', 'agente1', 'Pagado', 'BulaPay-SIG-67890-02'),
('pay_6', '11223', 1, 100000, '2026-05-20', 'María López', 'agente2', 'Pagado', 'BulaPay-SIG-11223-01'),
('pay_7', '11223', 2, 50000, '2026-05-30', 'María López', 'agente2', 'Abonado', 'BulaPay-SIG-11223-02');

-- Migraciones seguras para bases de datos existentes:
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "opening_time" TEXT DEFAULT '06:00';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "closing_time" TEXT DEFAULT '18:00';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "has_extension" BOOLEAN DEFAULT false;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "representante_legal" TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "cedula_representante" TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "product_name" TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "product_category" TEXT;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "workingDays" TEXT DEFAULT 'Mon-Sat';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "amount" NUMERIC DEFAULT 0;

-- Nueva tabla de movimientos de caja
CREATE TABLE IF NOT EXISTS caja_movimientos (
  "id" TEXT PRIMARY KEY,
  "routeId" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "agent_id" TEXT,
  "type" TEXT NOT NULL,
  "amount" NUMERIC NOT NULL,
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE caja_movimientos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permitir todo a anonimos en caja_movimientos" ON caja_movimientos FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE caja_movimientos TO anon, authenticated;

-- Descuentos Iniciales
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "discount_amount" NUMERIC DEFAULT 0;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "discount_reason" TEXT;

ALTER TABLE caja_movimientos ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE caja_movimientos ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE caja_movimientos ADD COLUMN IF NOT EXISTS "concept" TEXT;
ALTER TABLE caja_movimientos ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE caja_movimientos ADD COLUMN IF NOT EXISTS "capital_remanente_nuevo" NUMERIC DEFAULT 0;
ALTER TABLE caja_movimientos ADD COLUMN IF NOT EXISTS "is_renewal" BOOLEAN DEFAULT FALSE;

ALTER TABLE capital_injections ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE capital_injections ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE capital_injections ADD COLUMN IF NOT EXISTS "route_id" TEXT;

-- Nueva tabla de inyecciones de capital
CREATE TABLE IF NOT EXISTS capital_injections (
  "id" TEXT PRIMARY KEY,
  "routeId" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "route_id" TEXT,
  "agent_id" TEXT,
  "supervisor_id" TEXT,
  "notes" TEXT,
  "amount" NUMERIC NOT NULL,
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

-- Nueva tabla de cartones (Aislamiento de Préstamos Individuales)
CREATE TABLE IF NOT EXISTS cartones (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "cliente_id" TEXT REFERENCES clients("cedula") ON DELETE CASCADE,
  "numero_carton" SERIAL,
  "fecha_apertura" TIMESTAMPTZ DEFAULT NOW(),
  "monto_prestado" NUMERIC NOT NULL DEFAULT 0,
  "estado" TEXT NOT NULL DEFAULT 'activo',
  "saldo_anterior" NUMERIC DEFAULT 0,
  "rollover_amount" NUMERIC DEFAULT 0,
  "total_debt" NUMERIC DEFAULT 0,
  "outstanding" NUMERIC DEFAULT 0,
  "installments_count" INTEGER DEFAULT 1,
  "installment_amount" NUMERIC DEFAULT 0,
  "discount_amount" NUMERIC DEFAULT 0,
  "discount_reason" TEXT,
  "net_cash" NUMERIC DEFAULT 0,
  "route_id" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL,
  "supervisor_id" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "saldo_anterior" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "rollover_amount" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "saldo_pendiente" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "discount_amount" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "discount_reason" TEXT;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "net_cash" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "pap_val" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "seg_val" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "retained_fees" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "retained_amount" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "cuotas" JSONB DEFAULT '[]'::jsonb;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "cuotas_json" JSONB DEFAULT '[]'::jsonb;

ALTER TABLE cartones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en cartones" ON cartones;
CREATE POLICY "Permitir todo a anonimos en cartones" ON cartones FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE cartones TO anon, authenticated;
GRANT ALL ON SEQUENCE cartones_numero_carton_seq TO anon, authenticated;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- 6. Tabla de Tickets de Soporte Directo
CREATE TABLE IF NOT EXISTS support_tickets (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "document_number" TEXT,
  "role" TEXT NOT NULL DEFAULT 'Usuario',
  "whatsapp" TEXT,
  "category" TEXT DEFAULT 'hablar_asesor',
  "message" TEXT NOT NULL,
  "attachment" JSONB DEFAULT NULL,
  "status" TEXT NOT NULL DEFAULT 'Pendiente',
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en support_tickets" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_public_insert" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_select" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_update" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_delete" ON support_tickets;
CREATE POLICY "support_tickets_public_insert" ON support_tickets FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "support_tickets_superadmin_select" ON support_tickets FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "support_tickets_superadmin_update" ON support_tickets FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "support_tickets_superadmin_delete" ON support_tickets FOR DELETE TO anon, authenticated USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE support_tickets TO anon, authenticated;

-- 7. Tabla de Tokens de Restablecimiento de Contraseña
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "token" TEXT NOT NULL UNIQUE,
  "user_id" TEXT NOT NULL,
  "user_name" TEXT,
  "document_number" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "used" BOOLEAN DEFAULT false
);

ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en password_reset_tokens" ON password_reset_tokens;
CREATE POLICY "Permitir todo a anonimos en password_reset_tokens" ON password_reset_tokens FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE password_reset_tokens TO anon, authenticated;

-- 8. Tablas de Anuncios y Publicidad (Módulo bulapay-v327)
CREATE TABLE IF NOT EXISTS bulapay_anuncios (
  "id" TEXT PRIMARY KEY,
  "categoria" TEXT NOT NULL,
  "fecha_inicio" DATE NOT NULL,
  "fecha_fin" DATE NOT NULL,
  "detonante_general" BOOLEAN DEFAULT false,
  "detonante_cliente" BOOLEAN DEFAULT false,
  "descripcion" TEXT NOT NULL,
  "multimedia_url" TEXT,
  "active" BOOLEAN DEFAULT true,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE bulapay_anuncios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en bulapay_anuncios" ON bulapay_anuncios;
CREATE POLICY "Permitir todo a anonimos en bulapay_anuncios" ON bulapay_anuncios FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE bulapay_anuncios TO anon, authenticated;

CREATE TABLE IF NOT EXISTS anuncios (
  "id" TEXT PRIMARY KEY,
  "categoria" TEXT NOT NULL,
  "fecha_inicio" DATE NOT NULL,
  "fecha_fin" DATE NOT NULL,
  "detonante_general" BOOLEAN DEFAULT false,
  "detonante_cliente" BOOLEAN DEFAULT false,
  "descripcion" TEXT NOT NULL,
  "multimedia_url" TEXT,
  "active" BOOLEAN DEFAULT true,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE anuncios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en anuncios" ON anuncios;
CREATE POLICY "Permitir todo a anonimos en anuncios" ON anuncios FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE anuncios TO anon, authenticated;

CREATE TABLE IF NOT EXISTS announcements (
  "id" TEXT PRIMARY KEY,
  "category" TEXT NOT NULL,
  "title_description" TEXT NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "trigger_navigation" BOOLEAN DEFAULT false,
  "trigger_client_search" BOOLEAN DEFAULT false,
  "media_url" TEXT,
  "active" BOOLEAN DEFAULT true,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en announcements" ON announcements;
CREATE POLICY "Permitir todo a anonimos en announcements" ON announcements FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE announcements TO anon, authenticated;

-- 9. Tablas de Notificaciones y Comunicados Gerenciales (Módulo bulapay-v349)
CREATE TABLE IF NOT EXISTS bulapay_notificaciones (
  "id" TEXT PRIMARY KEY,
  "titulo" TEXT NOT NULL,
  "mensaje" TEXT NOT NULL,
  "categoria" TEXT DEFAULT 'Institucional',
  "prioridad" TEXT DEFAULT 'Alta',
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE bulapay_notificaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir lectura publica en bulapay_notificaciones" ON bulapay_notificaciones;
DROP POLICY IF EXISTS "Permitir todo a anonimos en bulapay_notificaciones" ON bulapay_notificaciones;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en bulapay_notificaciones" ON bulapay_notificaciones;
CREATE POLICY "Permitir todo a anonimos y autenticados en bulapay_notificaciones" ON bulapay_notificaciones FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE bulapay_notificaciones TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

CREATE TABLE IF NOT EXISTS notificaciones (
  "id" TEXT PRIMARY KEY,
  "titulo" TEXT NOT NULL,
  "mensaje" TEXT NOT NULL,
  "categoria" TEXT DEFAULT 'Institucional',
  "prioridad" TEXT DEFAULT 'Alta',
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE notificaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir lectura publica en notificaciones" ON notificaciones;
('pay_6', '11223', 1, 100000, '2026-05-20', 'María López', 'agente2', 'Pagado', 'BulaPay-SIG-11223-01'),
('pay_7', '11223', 2, 50000, '2026-05-30', 'María López', 'agente2', 'Abonado', 'BulaPay-SIG-11223-02');

-- Migraciones seguras para bases de datos existentes:
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "opening_time" TEXT DEFAULT '06:00';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "closing_time" TEXT DEFAULT '18:00';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "has_extension" BOOLEAN DEFAULT false;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "representante_legal" TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "cedula_representante" TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "product_name" TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "product_category" TEXT;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS "workingDays" TEXT DEFAULT 'Mon-Sat';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "amount" NUMERIC DEFAULT 0;

-- Nueva tabla de movimientos de caja
CREATE TABLE IF NOT EXISTS caja_movimientos (
  "id" TEXT PRIMARY KEY,
  "routeId" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "agent_id" TEXT,
  "type" TEXT NOT NULL,
  "amount" NUMERIC NOT NULL,
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE caja_movimientos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permitir todo a anonimos en caja_movimientos" ON caja_movimientos FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE caja_movimientos TO anon, authenticated;

-- Descuentos Iniciales
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "discount_amount" NUMERIC DEFAULT 0;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS "discount_reason" TEXT;

-- Nueva tabla de inyecciones de capital
CREATE TABLE IF NOT EXISTS capital_injections (
  "id" TEXT PRIMARY KEY,
  "routeId" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "agent_id" TEXT,
  "amount" NUMERIC NOT NULL,
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

-- Nueva tabla de cartones (Aislamiento de Préstamos Individuales)
CREATE TABLE IF NOT EXISTS cartones (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "cliente_id" TEXT REFERENCES clients("cedula") ON DELETE CASCADE,
  "numero_carton" SERIAL,
  "fecha_apertura" TIMESTAMPTZ DEFAULT NOW(),
  "monto_prestado" NUMERIC NOT NULL DEFAULT 0,
  "estado" TEXT NOT NULL DEFAULT 'activo',
  "saldo_anterior" NUMERIC DEFAULT 0,
  "rollover_amount" NUMERIC DEFAULT 0,
  "total_debt" NUMERIC DEFAULT 0,
  "outstanding" NUMERIC DEFAULT 0,
  "installments_count" INTEGER DEFAULT 1,
  "installment_amount" NUMERIC DEFAULT 0,
  "discount_amount" NUMERIC DEFAULT 0,
  "discount_reason" TEXT,
  "net_cash" NUMERIC DEFAULT 0,
  "route_id" TEXT REFERENCES routes("id") ON DELETE SET NULL,
  "agent_id" TEXT REFERENCES users("username") ON DELETE SET NULL,
  "supervisor_id" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "saldo_anterior" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "rollover_amount" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "discount_amount" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "discount_reason" TEXT;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "net_cash" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "pap_val" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "seg_val" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "retained_fees" NUMERIC DEFAULT 0;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "retained_amount" NUMERIC DEFAULT 0;

ALTER TABLE cartones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en cartones" ON cartones;
CREATE POLICY "Permitir todo a anonimos en cartones" ON cartones FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE cartones TO anon, authenticated;
GRANT ALL ON SEQUENCE cartones_numero_carton_seq TO anon, authenticated;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- 6. Tabla de Tickets de Soporte Directo
CREATE TABLE IF NOT EXISTS support_tickets (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "document_number" TEXT,
  "role" TEXT NOT NULL DEFAULT 'Usuario',
  "whatsapp" TEXT,
  "category" TEXT DEFAULT 'hablar_asesor',
  "message" TEXT NOT NULL,
  "attachment" JSONB DEFAULT NULL,
  "status" TEXT NOT NULL DEFAULT 'Pendiente',
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en support_tickets" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_public_insert" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_select" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_update" ON support_tickets;
DROP POLICY IF EXISTS "support_tickets_superadmin_delete" ON support_tickets;
CREATE POLICY "support_tickets_public_insert" ON support_tickets FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "support_tickets_superadmin_select" ON support_tickets FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "support_tickets_superadmin_update" ON support_tickets FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "support_tickets_superadmin_delete" ON support_tickets FOR DELETE TO anon, authenticated USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE support_tickets TO anon, authenticated;

-- 7. Tabla de Tokens de Restablecimiento de Contraseña
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "token" TEXT NOT NULL UNIQUE,
  "user_id" TEXT NOT NULL,
  "user_name" TEXT,
  "document_number" TEXT,
  "created_at" TIMESTAMPTZ DEFAULT NOW(),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "used" BOOLEAN DEFAULT false
);

ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en password_reset_tokens" ON password_reset_tokens;
CREATE POLICY "Permitir todo a anonimos en password_reset_tokens" ON password_reset_tokens FOR ALL TO anon USING (true) WITH CHECK (true);
GRANT ALL ON TABLE password_reset_tokens TO anon, authenticated;

-- 8. Tablas de Anuncios y Publicidad (Módulo bulapay_anuncios)
CREATE TABLE IF NOT EXISTS bulapay_anuncios (
  "id" TEXT PRIMARY KEY,
  "categoria" TEXT NOT NULL DEFAULT 'Comercial',
  "fecha_inicio" DATE NOT NULL,
  "fecha_fin" DATE NOT NULL,
  "hora_inicio" TEXT DEFAULT '00:00',
  "hora_fin" TEXT DEFAULT '23:59',
  "detonante_general" BOOLEAN DEFAULT false,
  "detonante_cliente" BOOLEAN DEFAULT false,
  "descripcion" TEXT NOT NULL,
  "multimedia_url" TEXT,
  "impresiones" BIGINT DEFAULT 0,
  "clics" BIGINT DEFAULT 0,
  "active" BOOLEAN DEFAULT true,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE bulapay_anuncios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos en bulapay_anuncios" ON bulapay_anuncios;
CREATE POLICY "Permitir todo a anonimos en bulapay_anuncios" ON bulapay_anuncios FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE bulapay_anuncios TO anon, authenticated;

-- Bucket de Supabase Storage para Multimedia ('bulapay-multimedia')
INSERT INTO storage.buckets (id, name, public)
VALUES ('bulapay-multimedia', 'bulapay-multimedia', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Acceso publico lectura bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico lectura bulapay-multimedia" ON storage.objects FOR SELECT TO public USING (bucket_id = 'bulapay-multimedia');
DROP POLICY IF EXISTS "Acceso publico insercion bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico insercion bulapay-multimedia" ON storage.objects FOR INSERT TO public WITH CHECK (bucket_id = 'bulapay-multimedia');
DROP POLICY IF EXISTS "Acceso publico actualizacion bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico actualizacion bulapay-multimedia" ON storage.objects FOR UPDATE TO public USING (bucket_id = 'bulapay-multimedia');
DROP POLICY IF EXISTS "Acceso publico eliminacion bulapay-multimedia" ON storage.objects;
CREATE POLICY "Acceso publico eliminacion bulapay-multimedia" ON storage.objects FOR DELETE TO public USING (bucket_id = 'bulapay-multimedia');

-- 9. Tablas de Notificaciones y Comunicados Gerenciales (Módulo bulapay-v349)
CREATE TABLE IF NOT EXISTS bulapay_notificaciones (
  "id" TEXT PRIMARY KEY,
  "titulo" TEXT NOT NULL,
  "mensaje" TEXT NOT NULL,
  "categoria" TEXT DEFAULT 'Institucional',
  "prioridad" TEXT DEFAULT 'Alta',
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE bulapay_notificaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir lectura publica en bulapay_notificaciones" ON bulapay_notificaciones;
DROP POLICY IF EXISTS "Permitir todo a anonimos en bulapay_notificaciones" ON bulapay_notificaciones;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en bulapay_notificaciones" ON bulapay_notificaciones;
CREATE POLICY "Permitir todo a anonimos y autenticados en bulapay_notificaciones" ON bulapay_notificaciones FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE bulapay_notificaciones TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

CREATE TABLE IF NOT EXISTS notificaciones (
  "id" TEXT PRIMARY KEY,
  "titulo" TEXT NOT NULL,
  "mensaje" TEXT NOT NULL,
  "categoria" TEXT DEFAULT 'Institucional',
  "prioridad" TEXT DEFAULT 'Alta',
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE notificaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir lectura publica en notificaciones" ON notificaciones;
DROP POLICY IF EXISTS "Permitir todo a anonimos en notificaciones" ON notificaciones;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en notificaciones" ON notificaciones;
CREATE POLICY "Permitir todo a anonimos y autenticados en notificaciones" ON notificaciones FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE notificaciones TO anon, authenticated;

-- 10. Migración de Campo de Bloqueo por Mora y Programación de Cobros
ALTER TABLE users ADD COLUMN IF NOT EXISTS "bloqueado_por_mora" BOOLEAN DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "fecha_corte" DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "fecha_vencimiento" TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "subscription_start_date" TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE bulapay_notificaciones ADD COLUMN IF NOT EXISTS "target_username" TEXT;
ALTER TABLE bulapay_notificaciones ADD COLUMN IF NOT EXISTS "username" TEXT;
ALTER TABLE bulapay_notificaciones ADD COLUMN IF NOT EXISTS "media_url" TEXT;
ALTER TABLE bulapay_notificaciones ADD COLUMN IF NOT EXISTS "media_type" TEXT;
ALTER TABLE bulapay_notificaciones ADD COLUMN IF NOT EXISTS "tipo_mensaje" TEXT DEFAULT 'alerta';
ALTER TABLE notificaciones ADD COLUMN IF NOT EXISTS "target_username" TEXT;
ALTER TABLE notificaciones ADD COLUMN IF NOT EXISTS "username" TEXT;

CREATE TABLE IF NOT EXISTS bulapay_programacion_cobros (
  "id" TEXT PRIMARY KEY,
  "dias_previos" INTEGER NOT NULL,
  "titulo" TEXT NOT NULL,
  "mensaje" TEXT NOT NULL,
  "activo" BOOLEAN DEFAULT true,
  "prioridad" TEXT DEFAULT 'Alta',
  "target_roles" TEXT DEFAULT 'todos',
  "tipo_mensaje" TEXT DEFAULT 'alerta',
  "created_at" TIMESTAMPTZ DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE bulapay_programacion_cobros ADD COLUMN IF NOT EXISTS "tipo_mensaje" TEXT DEFAULT 'alerta';

ALTER TABLE bulapay_programacion_cobros ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en bulapay_programacion_cobros" ON bulapay_programacion_cobros;
CREATE POLICY "Permitir todo a anonimos y autenticados en bulapay_programacion_cobros" ON bulapay_programacion_cobros FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE bulapay_programacion_cobros TO anon, authenticated;

-- 11. Tabla para Registro de Transacciones de Pasarela y Reactivaciones Automáticas
CREATE TABLE IF NOT EXISTS historial_pagos_suscripcion (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "username" TEXT NOT NULL REFERENCES users("username") ON DELETE CASCADE,
  "transaction_id" TEXT,
  "reference" TEXT UNIQUE,
  "monto" NUMERIC NOT NULL,
  "metodo_pago" TEXT,
  "estado" TEXT NOT NULL DEFAULT 'APROBADO',
  "fecha_pago" TIMESTAMPTZ DEFAULT NOW(),
  "nueva_fecha_vencimiento" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE historial_pagos_suscripcion ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en historial_pagos_suscripcion" ON historial_pagos_suscripcion;
CREATE POLICY "Permitir todo a anonimos y autenticados en historial_pagos_suscripcion" ON historial_pagos_suscripcion FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE historial_pagos_suscripcion TO anon, authenticated;

-- 12. Función Almacenada y Programación pg_cron para Suspensión Automática por Mora
CREATE OR REPLACE FUNCTION evaluar_suspension_usuarios_por_mora()
RETURNS void AS $$
BEGIN
  UPDATE users
  SET 
    bloqueado_por_mora = true,
    estado_suscripcion = 'suspendido_impago',
    updated_at = NOW()
  WHERE 
    bloqueado_por_mora = false
    AND (role IS NULL OR role NOT IN ('Superadmin', 'Superadministrador'))
    AND (
      (fecha_vencimiento IS NOT NULL AND fecha_vencimiento < NOW())
      OR (fecha_corte IS NOT NULL AND fecha_corte < CURRENT_DATE)
    );
END;
$$ LANGUAGE plpgsql;

-- 13. Sistema de Control de Suscripciones por Ciclos y Registro de Historial
ALTER TABLE users ADD COLUMN IF NOT EXISTS "ciclo_actual" INTEGER DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "fecha_inicio_ciclo" TIMESTAMPTZ DEFAULT NOW();

CREATE TABLE IF NOT EXISTS historial_suscripciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL REFERENCES users("username") ON DELETE CASCADE,
  ciclo_numero INTEGER NOT NULL DEFAULT 1,
  anio INTEGER NOT NULL,
  nombre_ciclo TEXT NOT NULL,
  monto NUMERIC DEFAULT 50000,
  estado TEXT DEFAULT 'Pagado',
  fecha_inicio TIMESTAMPTZ,
  fecha_vencimiento TIMESTAMPTZ,
  fecha_pago TIMESTAMPTZ DEFAULT NOW(),
  metodo_pago TEXT DEFAULT 'Manual (Superadmin)',
  registrado_por TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE historial_suscripciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a todos en historial_suscripciones" ON historial_suscripciones;
CREATE POLICY "Permitir todo a todos en historial_suscripciones" ON historial_suscripciones FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE historial_suscripciones TO anon, authenticated;

-- ==============================================================================
-- 14. TABLA AGENTES DE RUTA (Relación con Rutas y Supervisores)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS agentes_ruta (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ruta_id TEXT REFERENCES routes("id") ON DELETE SET NULL ON UPDATE CASCADE,
    supervisor_id TEXT NOT NULL REFERENCES users("username") ON DELETE CASCADE ON UPDATE CASCADE,
    username TEXT UNIQUE REFERENCES users("username") ON DELETE CASCADE ON UPDATE CASCADE,
    nombre TEXT NOT NULL,
    telefono TEXT,
    email TEXT,
    documento_identidad TEXT,
    estado TEXT NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'inactivo', 'en_ruta', 'pausado', 'suspendido')),
    comision_porcentaje NUMERIC(5, 2) DEFAULT 0.00 CHECK (comision_porcentaje >= 0 AND comision_porcentaje <= 100),
    meta_diaria NUMERIC(12, 2) DEFAULT 0.00,
    base_cambio_permitida NUMERIC(12, 2) DEFAULT 0.00,
    last_lat NUMERIC(10, 8),
    last_lng NUMERIC(11, 8),
    last_location_time TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agentes_ruta_supervisor ON agentes_ruta(supervisor_id);
CREATE INDEX IF NOT EXISTS idx_agentes_ruta_ruta ON agentes_ruta(ruta_id);
CREATE INDEX IF NOT EXISTS idx_agentes_ruta_estado ON agentes_ruta(estado);

ALTER TABLE agentes_ruta ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en agentes_ruta" ON agentes_ruta;
CREATE POLICY "Permitir todo a anonimos y autenticados en agentes_ruta" ON agentes_ruta FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE agentes_ruta TO anon, authenticated, service_role;

-- ==============================================================================
-- 15. TABLAS DE AUTENTICACIÓN Y VITRINAS (usuarios y restaurants para BulaFood)
-- ==============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS usuarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    correo TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    rol TEXT NOT NULL DEFAULT 'dueño',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en usuarios" ON usuarios;
CREATE POLICY "Permitir todo a anonimos y autenticados en usuarios" ON usuarios FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE usuarios TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS restaurants (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    whatsapp TEXT,
    delivery_time TEXT DEFAULT '20-30 min',
    delivery_price NUMERIC DEFAULT 0,
    rating NUMERIC DEFAULT 5.0,
    reviews_count INTEGER DEFAULT 0,
    image TEXT,
    category TEXT DEFAULT 'Restaurante',
    dueño_id UUID REFERENCES usuarios(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS dueño_id UUID REFERENCES usuarios(id) ON DELETE CASCADE;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS dueno_id UUID REFERENCES usuarios(id) ON DELETE CASCADE;

ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a anonimos y autenticados en restaurants" ON restaurants;
CREATE POLICY "Permitir todo a anonimos y autenticados en restaurants" ON restaurants FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE restaurants TO anon, authenticated, service_role;

-- ========================================================
-- 3. Transacción Atómica de Renovación (Retanqueo) en Supabase
-- ========================================================
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "carton_id" UUID;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "payment_type" TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "routeId" TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "status" TEXT;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "fecha_cierre" TIMESTAMPTZ;
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE cartones ADD COLUMN IF NOT EXISTS "liquidation_reason" TEXT;

DROP FUNCTION IF EXISTS renovar_carton(text, text, numeric, numeric, numeric, integer, numeric, numeric, numeric, text, text, text, bigint, text);

CREATE OR REPLACE FUNCTION renovar_carton(
    p_cliente_id text,
    p_old_carton_id text DEFAULT NULL,
    p_saldo_restante numeric DEFAULT 0,
    p_monto_prestado numeric DEFAULT 0,
    p_total_debt numeric DEFAULT 0,
    p_installments_count integer DEFAULT 30,
    p_installment_amount numeric DEFAULT 0,
    p_discount_amount numeric DEFAULT 0,
    p_net_cash numeric DEFAULT 0,
    p_route_id text DEFAULT NULL,
    p_agent_id text DEFAULT NULL,
    p_supervisor_id text DEFAULT NULL,
    p_new_numero_carton bigint DEFAULT NULL,
    p_new_carton_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_old_carton cartones%ROWTYPE;
    v_target_old_id uuid := NULL;
    v_saldo_liquidar numeric := 0;
    v_recaudo_real numeric := 0;
    v_monto_prestado_anterior numeric := 0;
    v_intereses_actuales numeric := 0;
    v_is_old_carton_same_shift boolean := false;
    v_existing_payment_id text := NULL;
    v_new_id uuid;
    v_new_numero bigint;
    v_today_str text;
    v_payment_id text;
    v_agent_name text;
    v_now timestamptz := NOW();
    v_now_bogota timestamp;
    v_today_date date;
    v_shift_today timestamp;
    v_shift_start timestamptz;
    v_shift_end timestamptz;
    v_route_final text := NULL;
BEGIN
    -- Ventana de la Jornada Operativa actual (Regla estricta de las 06:00 AM en Colombia America/Bogota)
    v_now_bogota := v_now AT TIME ZONE 'America/Bogota';
    v_today_date := v_now_bogota::date;
    v_shift_today := v_today_date + '06:00:00'::time;
    IF v_now_bogota >= v_shift_today THEN
        v_shift_start := v_shift_today AT TIME ZONE 'America/Bogota';
        v_shift_end := (v_shift_today + INTERVAL '1 day') AT TIME ZONE 'America/Bogota';
        v_today_str := to_char(v_today_date, 'YYYY-MM-DD');
    ELSE
        v_shift_start := (v_shift_today - INTERVAL '1 day') AT TIME ZONE 'America/Bogota';
        v_shift_end := v_shift_today AT TIME ZONE 'America/Bogota';
        v_today_str := to_char(v_today_date - 1, 'YYYY-MM-DD');
    END IF;

    -- Paso 0: Identificar el cartón viejo a liquidar
    IF p_old_carton_id IS NOT NULL AND p_old_carton_id != '' THEN
        BEGIN
            v_target_old_id := p_old_carton_id::uuid;
        EXCEPTION WHEN OTHERS THEN
            v_target_old_id := NULL;
        END;
    END IF;

    IF v_target_old_id IS NOT NULL THEN
        SELECT * INTO v_old_carton 
        FROM cartones 
        WHERE id = v_target_old_id;
    END IF;

    IF v_old_carton.id IS NULL THEN
        SELECT * INTO v_old_carton 
        FROM cartones 
        WHERE cliente_id = p_cliente_id
          AND estado IN ('activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'liquidado_por_renovacion', 'liquidado_renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente')
        ORDER BY created_at DESC 
        LIMIT 1;
    END IF;

    IF v_old_carton.id IS NOT NULL THEN
        v_target_old_id := v_old_carton.id;
    END IF;

    -- Saldo total a liquidar
    v_saldo_liquidar := COALESCE(p_saldo_restante, 0);
    IF v_saldo_liquidar <= 0 AND v_old_carton.id IS NOT NULL THEN
        v_saldo_liquidar := COALESCE(v_old_carton.outstanding, 0);
    END IF;

    -- Determinar ruta
    v_route_final := COALESCE(p_route_id, v_old_carton.route_id);

    -- Resolver nombre de agente para payments
    SELECT COALESCE(name, username, 'Sistema') INTO v_agent_name 
    FROM users 
    WHERE username = p_agent_id 
    LIMIT 1;
    IF v_agent_name IS NULL THEN
        v_agent_name := COALESCE(p_agent_id, 'Sistema');
    END IF;

    -- Evaluar si el cartón a renovar fue creado o renovado en esta MISMA jornada operativa
    IF v_old_carton.id IS NOT NULL THEN
        IF (v_old_carton.created_at IS NOT NULL AND v_old_carton.created_at >= v_shift_start AND v_old_carton.created_at < v_shift_end)
           OR (v_old_carton.created_at IS NULL AND v_old_carton.fecha_apertura IS NOT NULL AND v_old_carton.fecha_apertura >= v_shift_start AND v_old_carton.fecha_apertura < v_shift_end) THEN
            v_is_old_carton_same_shift := true;
        END IF;
    END IF;

    -- ========================================================
    -- CÁLCULO ESTRICTO DE RECAUDO REAL:
    -- Cada liquidación por renovación es una transacción independiente
    -- ========================================================
    v_recaudo_real := v_saldo_liquidar;

    -- ========================================================
    -- PASO 1: Registro en payments (cada renovación es una transacción independiente)
    -- ========================================================
    IF v_recaudo_real > 0 THEN
        v_payment_id := 'pay_renov_' || floor(extract(epoch from v_now))::text || '_' || floor(random() * 1000)::text;
        
        BEGIN
            INSERT INTO payments (
                id,
                "clientCedula",
                carton_id,
                "installmentNumber",
                amount,
                date,
                status,
                payment_type,
                liquidado,
                "agentName",
                agent_id,
                "routeId",
                signature,
                supervisor_id,
                created_at,
                updated_at
            ) VALUES (
                v_payment_id,
                p_cliente_id,
                v_target_old_id,
                999,
                v_recaudo_real,
                v_today_str,
                'Pagado', -- Cruza directo con get_agent_recaudo_hoy
                'Renovacion',
                true,
                v_agent_name,
                p_agent_id,
                v_route_final,
                'BulaPay-SIG-' || p_cliente_id || '-RENOV',
                p_supervisor_id,
                v_now,
                v_now
            );
        EXCEPTION WHEN OTHERS THEN
            INSERT INTO payments (
                id,
                "clientCedula",
                "installmentNumber",
                amount,
                date,
                status,
                "agentName",
                agent_id,
                signature,
                supervisor_id,
                created_at
            ) VALUES (
                v_payment_id,
                p_cliente_id,
                999,
                v_recaudo_real,
                v_today_str,
                'Pagado',
                v_agent_name,
                p_agent_id,
                'BulaPay-SIG-' || p_cliente_id || '-RENOV',
                p_supervisor_id,
                v_now
            );
        END;
    END IF;

    -- ========================================================
    -- PASO 2: UPDATE al cartón viejo cambiando su estado a RENOVADO
    -- ========================================================
    IF v_target_old_id IS NOT NULL THEN
        UPDATE cartones
        SET 
            estado = 'RENOVADO',
            status = 'RENOVADO',
            outstanding = 0,
            fecha_cierre = v_now,
            updated_at = v_now,
            liquidation_reason = 'Renovación'
        WHERE id = v_target_old_id;
    END IF;

    -- Asegurar que cualquier otro cartón activo previo de este cliente también quede cerrado a deuda 0
    UPDATE cartones
    SET 
        estado = 'RENOVADO',
        status = 'RENOVADO',
        outstanding = 0,
        fecha_cierre = v_now,
        updated_at = v_now,
        liquidation_reason = 'Renovación'
    WHERE cliente_id = p_cliente_id
      AND estado IN ('activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'liquidado_por_renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente')
      AND (v_target_old_id IS NULL OR id != v_target_old_id);

    -- ========================================================
    -- PASO 3: INSERT del nuevo cartón refinanciado
    -- ========================================================
    IF p_new_carton_id IS NOT NULL AND p_new_carton_id != '' THEN
        BEGIN
            v_new_id := p_new_carton_id::uuid;
        EXCEPTION WHEN OTHERS THEN
            v_new_id := gen_random_uuid();
        END;
    ELSE
        v_new_id := gen_random_uuid();
    END IF;

    v_new_numero := COALESCE(p_new_numero_carton, floor(extract(epoch from v_now) % 100000000)::bigint);

    INSERT INTO cartones (
        id,
        cliente_id,
        numero_carton,
        fecha_apertura,
        monto_prestado,
        estado,
        status,
        saldo_anterior,
        rollover_amount,
        total_debt,
        outstanding,
        installments_count,
        installment_amount,
        discount_amount,
        net_cash,
        route_id,
        agent_id,
        supervisor_id,
        created_at,
        updated_at
    ) VALUES (
        v_new_id,
        p_cliente_id,
        v_new_numero,
        v_now,
        p_monto_prestado,
        'ACTIVO POR RENOVACION',
        'ACTIVO POR RENOVACION',
        v_saldo_liquidar,
        v_saldo_liquidar,
        p_total_debt,
        p_total_debt,
        p_installments_count,
        p_installment_amount,
        p_discount_amount,
        p_net_cash,
        p_route_id,
        p_agent_id,
        p_supervisor_id,
        v_now,
        v_now
    );

    -- Sincronizar de forma atómica la ficha del cliente en 'clients' con el nuevo crédito intacto
    UPDATE clients
    SET 
        "totalDebt" = p_total_debt,
        "outstanding" = p_total_debt,
        "installmentsCount" = p_installments_count,
        "installmentAmount" = p_installment_amount
    WHERE "cedula" = p_cliente_id;

    -- Notificación en tiempo real para el supervisor
    BEGIN
        INSERT INTO bulapay_notificaciones (
            id,
            titulo,
            mensaje,
            categoria,
            prioridad,
            created_at
        ) VALUES (
            'notif_renov_' || floor(extract(epoch from v_now))::text || '_' || floor(random() * 1000)::text,
            '🔄 Renovación / Retanqueo',
            'Agente ' || v_agent_name || ' liquidó $' || to_char(v_saldo_liquidar, 'FM999,999,999') || ' del cliente ' || p_cliente_id || '. Nuevo Cartón #' || v_new_numero::text || '.',
            'Liquidacion_Campo',
            'Alta',
            v_now
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN jsonb_build_object(
        'success', true,
        'old_carton_id', v_target_old_id,
        'saldo_liquidado', v_recaudo_real,
        'saldo_restante_total', v_saldo_liquidar,
        'new_carton_id', v_new_id,
        'new_numero_carton', v_new_numero,
        'payment_id', v_payment_id
    );
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Fallo en la transacción atómica de renovación: %', SQLERRM;
END;
$$;

GRANT EXECUTE ON FUNCTION renovar_carton(text, text, numeric, numeric, numeric, integer, numeric, numeric, numeric, text, text, text, bigint, text) TO anon, authenticated, service_role;





-- ==============================================================================
-- 15. SINCRONIZACIÓN DE SUSCRIPCIONES SUPERVISOR -> AGENTE DE RUTA (POSTGRESQL)
-- ==============================================================================

-- A. Función y Trigger de Actualización en Cadena (Cascade Update)
CREATE OR REPLACE FUNCTION cascade_supervisor_vigencia()
RETURNS TRIGGER AS $$
BEGIN
    -- Cuando se actualiza la fecha_vencimiento o fecha_corte de un Usuario Supervisor
    IF (NEW.role IN ('Usuario Supervisor', 'Supervisor', 'Administrador', 'Administrador de Rutas')) 
       AND (NEW.fecha_vencimiento IS DISTINCT FROM OLD.fecha_vencimiento OR NEW.fecha_corte IS DISTINCT FROM OLD.fecha_corte) THEN
        
        UPDATE users
        SET 
            fecha_vencimiento = NEW.fecha_vencimiento,
            fecha_corte = NEW.fecha_corte,
            bloqueado_por_mora = COALESCE(NEW.bloqueado_por_mora, false),
            estado_suscripcion = COALESCE(NEW.estado_suscripcion, 'activa'),
            ciclo_actual = COALESCE(NEW.ciclo_actual, ciclo_actual),
            fecha_inicio_ciclo = COALESCE(NEW.fecha_inicio_ciclo, fecha_inicio_ciclo),
            updated_at = NOW()
        WHERE 
            role IN ('Agente de Ruta', 'agent')
            AND (supervisor_id = NEW.username OR supervisor = NEW.username);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_cascade_supervisor_vigencia ON users;
CREATE TRIGGER trg_cascade_supervisor_vigencia
AFTER UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION cascade_supervisor_vigencia();

-- B. Función y Trigger para Heredar por Defecto Vigencia al Crear Agente de Ruta
CREATE OR REPLACE FUNCTION inherit_supervisor_vigencia_on_insert()
RETURNS TRIGGER AS $$
DECLARE
    sup_vencimiento TIMESTAMPTZ;
    sup_corte DATE;
    sup_estado TEXT;
    sup_ciclo INT;
    sup_inicio TIMESTAMPTZ;
    sup_username TEXT;
BEGIN
    IF (NEW.role IN ('Agente de Ruta', 'agent')) AND (NEW.supervisor_id IS NOT NULL OR NEW.supervisor IS NOT NULL) THEN
        sup_username := COALESCE(NEW.supervisor_id, NEW.supervisor);
        
        SELECT fecha_vencimiento, fecha_corte, estado_suscripcion, ciclo_actual, fecha_inicio_ciclo
        INTO sup_vencimiento, sup_corte, sup_estado, sup_ciclo, sup_inicio
        FROM users
        WHERE username = sup_username
        LIMIT 1;

        IF sup_vencimiento IS NOT NULL OR sup_corte IS NOT NULL THEN
            IF NEW.fecha_vencimiento IS NULL THEN
                NEW.fecha_vencimiento := sup_vencimiento;
            END IF;
            IF NEW.fecha_corte IS NULL THEN
                NEW.fecha_corte := sup_corte;
            END IF;
            IF NEW.estado_suscripcion IS NULL OR NEW.estado_suscripcion = 'activa_prueba' THEN
                NEW.estado_suscripcion := COALESCE(sup_estado, 'activa');
            END IF;
            IF NEW.ciclo_actual IS NULL THEN
                NEW.ciclo_actual := COALESCE(sup_ciclo, 1);
            END IF;
            IF NEW.fecha_inicio_ciclo IS NULL THEN
                NEW.fecha_inicio_ciclo := sup_inicio;
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inherit_supervisor_vigencia ON users;
CREATE TRIGGER trg_inherit_supervisor_vigencia
BEFORE INSERT ON users
FOR EACH ROW
EXECUTE FUNCTION inherit_supervisor_vigencia_on_insert();

-- Control por ruta: incluir o excluir descuentos iniciales (papelería/seguro/software) en Cierre de Caja del supervisor
ALTER TABLE routes
  ADD COLUMN IF NOT EXISTS incluir_descuentos_en_caja BOOLEAN NOT NULL DEFAULT true;

-- Descuento de primera cuota (20%) por referido aprobado en tabla users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS descuento_primera_cuota_pct NUMERIC NOT NULL DEFAULT 0;

UPDATE users u
SET descuento_primera_cuota_pct = 20
WHERE COALESCE(u.descuento_primera_cuota_pct, 0) = 0
  AND COALESCE(u.ciclo_actual, 1) <= 1
  AND EXISTS (
    SELECT 1 FROM referidos_descuentos r
    WHERE LOWER(TRIM(r.nuevo_usuario_id)) = LOWER(TRIM(u.username))
      AND LOWER(TRIM(r.estado)) = 'aprobado'
  );

-- Ventana de migración 24h y bandera de tour guiado para Agente Independiente
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS es_ruta_migrada BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS migracion_expira_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bula_tour_indep_completado BOOLEAN NOT NULL DEFAULT false;

-- =============================================================================
-- Sistema de Ayuda con Videos Cortos (Facebook) Administrables: ayuda_videos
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

ALTER TABLE public.ayuda_videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ayuda_videos_select_public" ON public.ayuda_videos;
DROP POLICY IF EXISTS "ayuda_videos_admin_insert" ON public.ayuda_videos;
DROP POLICY IF EXISTS "ayuda_videos_admin_update" ON public.ayuda_videos;
DROP POLICY IF EXISTS "ayuda_videos_admin_delete" ON public.ayuda_videos;

CREATE POLICY "ayuda_videos_select_public"
  ON public.ayuda_videos FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "ayuda_videos_admin_insert"
  ON public.ayuda_videos FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "ayuda_videos_admin_update"
  ON public.ayuda_videos FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "ayuda_videos_admin_delete"
  ON public.ayuda_videos FOR DELETE TO authenticated USING (true);

REVOKE ALL ON TABLE public.ayuda_videos FROM anon;
GRANT SELECT ON TABLE public.ayuda_videos TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.ayuda_videos TO authenticated;
