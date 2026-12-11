-- ==============================================================================
-- BULAPAY: MIGRACIÓN DE AISLAMIENTO MULTI-SUPERVISOR (MULTI-TENANT STRICT)
-- Ejecutar en: Supabase -> SQL Editor -> New Query -> Run
-- Script idempotente: preserva todos los datos existentes (ej. erick26)
-- y garantiza aislamiento total para nuevos y actuales supervisores.
-- ==============================================================================

-- 1. GARANTIZAR COLUMNAS DE PROPIETARIO (`supervisor_id` / `target_username`) E ÍNDICES
ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS "supervisor" TEXT;
ALTER TABLE IF EXISTS routes ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS routes ADD COLUMN IF NOT EXISTS "agent_id" TEXT;
ALTER TABLE IF EXISTS clients ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS clients ADD COLUMN IF NOT EXISTS "agent_id" TEXT;
ALTER TABLE IF EXISTS clients ADD COLUMN IF NOT EXISTS "routeId" TEXT;
ALTER TABLE IF EXISTS cartones ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS cartones ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE IF EXISTS cartones ADD COLUMN IF NOT EXISTS "agent_id" TEXT;
ALTER TABLE IF EXISTS payments ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS payments ADD COLUMN IF NOT EXISTS "routeId" TEXT;
ALTER TABLE IF EXISTS payments ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE IF EXISTS capital_injections ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS capital_injections ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE IF EXISTS capital_injections ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE IF EXISTS caja_movimientos ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS caja_movimientos ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE IF EXISTS caja_movimientos ADD COLUMN IF NOT EXISTS "concept" TEXT;
ALTER TABLE IF EXISTS caja_movimientos ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE IF EXISTS cierres_jornada ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS jornadas_archivadas ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS commerce_buyers ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS bulapay_notificaciones ADD COLUMN IF NOT EXISTS "target_username" TEXT;
ALTER TABLE IF EXISTS bulapay_notificaciones ADD COLUMN IF NOT EXISTS "username" TEXT;

-- Asegurar tabla lista_negra con supervisor_id y estructura completa
CREATE TABLE IF NOT EXISTS lista_negra (
    "id" TEXT PRIMARY KEY DEFAULT ('ln_' || floor(extract(epoch from now()) * 1000)::text),
    "cliente_id" TEXT,
    "cedula" TEXT,
    "nombre" TEXT,
    "monto" NUMERIC DEFAULT 0,
    "outstanding" NUMERIC DEFAULT 0,
    "total_debt" NUMERIC DEFAULT 0,
    "carton_id" TEXT,
    "route_id" TEXT,
    "supervisor_id" TEXT,
    "agent_id" TEXT,
    "motivo" TEXT,
    "created_at" TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE IF EXISTS lista_negra ADD COLUMN IF NOT EXISTS "supervisor_id" TEXT;
ALTER TABLE IF EXISTS lista_negra ADD COLUMN IF NOT EXISTS "route_id" TEXT;
ALTER TABLE IF EXISTS lista_negra ADD COLUMN IF NOT EXISTS "agent_id" TEXT;
ALTER TABLE IF EXISTS lista_negra ADD COLUMN IF NOT EXISTS "carton_id" TEXT;

-- Índices para consultas rápidas filtradas por supervisor_id
CREATE INDEX IF NOT EXISTS idx_users_supervisor_id ON users("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_routes_supervisor_id ON routes("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_clients_supervisor_id ON clients("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_cartones_supervisor_id ON cartones("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_payments_supervisor_id ON payments("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_capital_injections_supervisor_id ON capital_injections("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_caja_movimientos_supervisor_id ON caja_movimientos("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_cierres_jornada_supervisor_id ON cierres_jornada("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_jornadas_archivadas_supervisor_id ON jornadas_archivadas("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_lista_negra_supervisor_id ON lista_negra("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_commerce_buyers_supervisor_id ON commerce_buyers("supervisor_id");
CREATE INDEX IF NOT EXISTS idx_notificaciones_target_username ON bulapay_notificaciones("target_username");

-- 2. BACKFILL SEGURO DE REGISTROS ANTIGUOS SIN supervisor_id (NO TOCA REGISTROS YA ASIGNADOS)
-- 2a. Supervisores / Comerciantes / Independientes: propietarios de sí mismos
UPDATE users
SET
    supervisor_id = COALESCE(NULLIF(TRIM(supervisor_id), ''), NULLIF(TRIM(supervisor), ''), username),
    supervisor = COALESCE(NULLIF(TRIM(supervisor), ''), NULLIF(TRIM(supervisor_id), ''), username)
WHERE role IN ('Usuario Supervisor', 'Supervisor', 'supervisor', 'Administrador', 'Administrador de Rutas', 'Comercio Independiente', 'Agente Independiente', 'Otros (Comercios, Compraventas, Mercados)')
  AND (supervisor_id IS NULL OR TRIM(supervisor_id) = '');

-- 2b. Agentes de Ruta: heredar desde supervisor o ruta asignada
UPDATE users u
SET
    supervisor_id = COALESCE(
        NULLIF(TRIM(u.supervisor_id), ''),
        NULLIF(TRIM(u.supervisor), ''),
        (SELECT r.supervisor_id FROM routes r WHERE r.id = u."routeId" AND r.supervisor_id IS NOT NULL LIMIT 1)
    ),
    supervisor = COALESCE(
        NULLIF(TRIM(u.supervisor), ''),
        NULLIF(TRIM(u.supervisor_id), ''),
        (SELECT r.supervisor_id FROM routes r WHERE r.id = u."routeId" AND r.supervisor_id IS NOT NULL LIMIT 1)
    )
WHERE u.role IN ('Agente de Ruta', 'agent', 'Cobrador')
  AND (u.supervisor_id IS NULL OR TRIM(u.supervisor_id) = '');

-- 2c. Rutas sin supervisor_id: resolver desde el agente asignado en users o agentes_ruta
UPDATE routes r
SET supervisor_id = COALESCE(
    (SELECT COALESCE(u.supervisor_id, u.supervisor) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(r.agent_id, r."agentUsername", '')) AND COALESCE(u.supervisor_id, u.supervisor) IS NOT NULL LIMIT 1),
    (SELECT ar.supervisor_id FROM agentes_ruta ar WHERE ar.ruta_id = r.id AND ar.supervisor_id IS NOT NULL LIMIT 1)
)
WHERE r.supervisor_id IS NULL OR TRIM(r.supervisor_id) = '';

-- 2d. Clientes sin supervisor_id: resolver desde routes o users
UPDATE clients c
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = c."routeId" AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor, u.username) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(c.agent_id, '')) LIMIT 1)
)
WHERE c.supervisor_id IS NULL OR TRIM(c.supervisor_id) = '';

-- 2e. Cartones sin supervisor_id: resolver desde routes, clients o users
UPDATE cartones ct
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = ct.route_id AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT cl.supervisor_id FROM clients cl WHERE cl.cedula = ct.cliente_id AND cl.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor, u.username) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(ct.agent_id, '')) LIMIT 1)
)
WHERE ct.supervisor_id IS NULL OR TRIM(ct.supervisor_id) = '';

-- 2f. Pagos sin supervisor_id: resolver desde cartones, routes o users
UPDATE payments p
SET supervisor_id = COALESCE(
    (SELECT ct.supervisor_id FROM cartones ct WHERE ct.id::text = p.carton_id::text AND ct.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT r.supervisor_id FROM routes r WHERE r.id = COALESCE(p."routeId", p.route_id) AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor, u.username) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(p.agent_id, '')) LIMIT 1)
)
WHERE p.supervisor_id IS NULL OR TRIM(p.supervisor_id) = '';

-- 2g. Inyecciones, movimientos de caja, cierres y lista negra sin supervisor_id
UPDATE capital_injections ci
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = COALESCE(ci."routeId", ci.route_id) AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor, u.username) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(ci.agent_id, '')) LIMIT 1)
)
WHERE ci.supervisor_id IS NULL OR TRIM(ci.supervisor_id) = '';

UPDATE caja_movimientos cm
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = COALESCE(cm.route_id, cm."routeId") AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor, u.username) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(cm.agent_id, '')) LIMIT 1)
)
WHERE cm.supervisor_id IS NULL OR TRIM(cm.supervisor_id) = '';

UPDATE cierres_jornada cj
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = cj.route_id AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(cj.agent_id, '')) LIMIT 1)
)
WHERE cj.supervisor_id IS NULL OR TRIM(cj.supervisor_id) = '';

UPDATE jornadas_archivadas ja
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = ja.route_id AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(ja.agent_id, '')) LIMIT 1)
)
WHERE ja.supervisor_id IS NULL OR TRIM(ja.supervisor_id) = '';

UPDATE lista_negra ln
SET supervisor_id = COALESCE(
    (SELECT r.supervisor_id FROM routes r WHERE r.id = ln.route_id AND r.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT ct.supervisor_id FROM cartones ct WHERE ct.id::text = ln.carton_id::text AND ct.supervisor_id IS NOT NULL LIMIT 1),
    (SELECT COALESCE(u.supervisor_id, u.supervisor) FROM users u WHERE LOWER(u.username) = LOWER(COALESCE(ln.agent_id, '')) LIMIT 1)
)
WHERE ln.supervisor_id IS NULL OR TRIM(ln.supervisor_id) = '';

-- 3. TRIGGERS AUTOMÁTICOS PARA EVITAR QUE CUALQUIER INSERCIÓN QUEDE HUÉRFANA SIN supervisor_id
CREATE OR REPLACE FUNCTION fn_normalize_user_supervisor_id()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.role IN ('Usuario Supervisor', 'Supervisor', 'supervisor', 'Administrador', 'Administrador de Rutas', 'Comercio Independiente', 'Agente Independiente', 'Otros (Comercios, Compraventas, Mercados)') THEN
        IF NEW.supervisor_id IS NULL OR TRIM(NEW.supervisor_id) = '' THEN
            NEW.supervisor_id := NEW.username;
        END IF;
        IF NEW.supervisor IS NULL OR TRIM(NEW.supervisor) = '' THEN
            NEW.supervisor := NEW.supervisor_id;
        END IF;
    ELSIF NEW.role IN ('Agente de Ruta', 'agent', 'Cobrador') THEN
        IF (NEW.supervisor_id IS NULL OR TRIM(NEW.supervisor_id) = '') AND NEW.supervisor IS NOT NULL THEN
            NEW.supervisor_id := NEW.supervisor;
        ELSIF (NEW.supervisor IS NULL OR TRIM(NEW.supervisor) = '') AND NEW.supervisor_id IS NOT NULL THEN
            NEW.supervisor := NEW.supervisor_id;
        END IF;
        IF (NEW.supervisor_id IS NULL OR TRIM(NEW.supervisor_id) = '') AND NEW."routeId" IS NOT NULL THEN
            SELECT supervisor_id INTO NEW.supervisor_id FROM routes WHERE id = NEW."routeId" LIMIT 1;
            NEW.supervisor := COALESCE(NEW.supervisor, NEW.supervisor_id);
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_normalize_user_supervisor_id ON users;
CREATE TRIGGER trg_normalize_user_supervisor_id
BEFORE INSERT OR UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION fn_normalize_user_supervisor_id();

CREATE OR REPLACE FUNCTION fn_resolve_operational_supervisor_id()
RETURNS TRIGGER AS $$
DECLARE
    v_row JSONB;
    v_route TEXT;
    v_agent TEXT;
    v_carton TEXT;
    v_sup TEXT;
BEGIN
    IF NEW.supervisor_id IS NOT NULL AND TRIM(NEW.supervisor_id) <> '' THEN
        RETURN NEW;
    END IF;

    v_row := to_jsonb(NEW);
    v_route := NULLIF(TRIM(COALESCE(v_row->>'route_id', v_row->>'routeId', '')), '');
    v_agent := NULLIF(TRIM(COALESCE(v_row->>'agent_id', v_row->>'agentUsername', '')), '');
    v_carton := NULLIF(TRIM(COALESCE(v_row->>'carton_id', '')), '');

    IF v_sup IS NULL AND v_carton IS NOT NULL THEN
        SELECT supervisor_id INTO v_sup FROM cartones WHERE id::text = v_carton AND supervisor_id IS NOT NULL LIMIT 1;
    END IF;

    IF v_sup IS NULL AND v_route IS NOT NULL THEN
        SELECT supervisor_id INTO v_sup FROM routes WHERE id = v_route AND supervisor_id IS NOT NULL LIMIT 1;
    END IF;

    IF v_sup IS NULL AND v_agent IS NOT NULL THEN
        SELECT COALESCE(NULLIF(TRIM(supervisor_id), ''), NULLIF(TRIM(supervisor), ''), username)
        INTO v_sup
        FROM users
        WHERE LOWER(username) = LOWER(v_agent)
        LIMIT 1;
    END IF;

    IF v_sup IS NOT NULL THEN
        NEW.supervisor_id := v_sup;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_resolve_sup_clients ON clients;
CREATE TRIGGER trg_resolve_sup_clients BEFORE INSERT ON clients FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_cartones ON cartones;
CREATE TRIGGER trg_resolve_sup_cartones BEFORE INSERT ON cartones FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_payments ON payments;
CREATE TRIGGER trg_resolve_sup_payments BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_cap_inj ON capital_injections;
CREATE TRIGGER trg_resolve_sup_cap_inj BEFORE INSERT ON capital_injections FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_caja_mov ON caja_movimientos;
CREATE TRIGGER trg_resolve_sup_caja_mov BEFORE INSERT ON caja_movimientos FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_cierres ON cierres_jornada;
CREATE TRIGGER trg_resolve_sup_cierres BEFORE INSERT ON cierres_jornada FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_jornadas ON jornadas_archivadas;
CREATE TRIGGER trg_resolve_sup_jornadas BEFORE INSERT ON jornadas_archivadas FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

DROP TRIGGER IF EXISTS trg_resolve_sup_lista_negra ON lista_negra;
CREATE TRIGGER trg_resolve_sup_lista_negra BEFORE INSERT ON lista_negra FOR EACH ROW EXECUTE FUNCTION fn_resolve_operational_supervisor_id();

-- 4. ACTUALIZAR RPCs PARA PRESERVAR `supervisor_id` Y AISLAR NOTIFICACIONES
CREATE OR REPLACE FUNCTION cerrar_jornada_ruta(
    p_route_id text DEFAULT NULL,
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
    v_clean_route text := NULLIF(TRIM(p_route_id), '');
    v_clean_agent text := NULLIF(TRIM(p_agent_id), '');
    v_sup_final text := NULLIF(TRIM(p_supervisor_id), '');
    v_agent_name text;
    v_opening_time text := '06:00';
    v_open_time_val time;
    v_now timestamptz := NOW();
    v_now_bogota timestamp;
    v_today_date date;
    v_shift_today timestamp;
    v_shift_start_local timestamp;
    v_shift_end_local timestamp;
    v_shift_start timestamptz;
    v_shift_end timestamptz;
    v_shift_date_str text;
    v_recaudo_actual numeric := 0;
    v_cierre_id text;
    v_result jsonb;
BEGIN
    IF v_clean_route = 'ALL' THEN
        v_clean_route := NULL;
    END IF;

    IF v_clean_route IS NULL AND v_clean_agent IS NOT NULL THEN
        SELECT r.id, r."agentName", r.supervisor_id, COALESCE(NULLIF(TRIM(r.opening_time), ''), '06:00')
        INTO v_clean_route, v_agent_name, v_sup_final, v_opening_time
        FROM routes r
        WHERE LOWER(COALESCE(r."agentUsername", '')) = LOWER(v_clean_agent)
           OR LOWER(COALESCE(r.agent_id, '')) = LOWER(v_clean_agent)
           OR LOWER(COALESCE(r."agentName", '')) = LOWER(v_clean_agent)
           OR r.id IN (SELECT u."routeId" FROM users u WHERE LOWER(u.username) = LOWER(v_clean_agent))
        LIMIT 1;
    ELSIF v_clean_route IS NOT NULL THEN
        SELECT "agentUsername", "agentName", COALESCE(v_sup_final, supervisor_id), COALESCE(NULLIF(TRIM(opening_time), ''), '06:00')
        INTO v_clean_agent, v_agent_name, v_sup_final, v_opening_time
        FROM routes
        WHERE id = v_clean_route
        LIMIT 1;
    END IF;

    IF v_clean_agent IS NULL THEN
        v_clean_agent := p_agent_id;
    END IF;

    IF v_sup_final IS NULL AND v_clean_agent IS NOT NULL THEN
        SELECT COALESCE(NULLIF(TRIM(supervisor_id), ''), NULLIF(TRIM(supervisor), ''))
        INTO v_sup_final
        FROM users
        WHERE LOWER(username) = LOWER(v_clean_agent)
        LIMIT 1;
    END IF;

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

    v_recaudo_actual := get_agent_recaudo_hoy(v_clean_agent, v_shift_date_str, v_clean_route);
    v_cierre_id := 'cierre_' || COALESCE(v_clean_route, 'gral') || '_' || v_shift_date_str || '_' || EXTRACT(EPOCH FROM v_now)::bigint::text;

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
        v_sup_final,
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
        supervisor_id = COALESCE(EXCLUDED.supervisor_id, cierres_jornada.supervisor_id),
        detalles = EXCLUDED.detalles;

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
        'supervisor_id', v_sup_final,
        'fecha_jornada', v_shift_date_str,
        'total_recaudado_cerrado', v_recaudo_actual,
        'fecha_cierre', v_now
    );

    RETURN v_result;
END;
$$;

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
    v_sup_final text := NULLIF(TRIM(p_supervisor_id), '');
BEGIN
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

    -- Resolver supervisor_id antes de buscar cartones si viene nulo
    IF v_sup_final IS NULL AND p_route_id IS NOT NULL THEN
        SELECT supervisor_id INTO v_sup_final FROM routes WHERE id = p_route_id LIMIT 1;
    END IF;
    IF v_sup_final IS NULL AND p_agent_id IS NOT NULL THEN
        SELECT COALESCE(NULLIF(TRIM(supervisor_id), ''), NULLIF(TRIM(supervisor), ''))
        INTO v_sup_final FROM users WHERE LOWER(username) = LOWER(p_agent_id) LIMIT 1;
    END IF;

    IF p_old_carton_id IS NOT NULL AND p_old_carton_id != '' THEN
        BEGIN
            v_target_old_id := p_old_carton_id::uuid;
        EXCEPTION WHEN OTHERS THEN
            v_target_old_id := NULL;
        END;
    END IF;

    IF v_target_old_id IS NOT NULL THEN
        SELECT * INTO v_old_carton FROM cartones WHERE id = v_target_old_id;
    END IF;

    IF v_old_carton.id IS NULL THEN
        SELECT * INTO v_old_carton
        FROM cartones
        WHERE cliente_id = p_cliente_id
          AND estado IN ('activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'liquidado_por_renovacion', 'liquidado_renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente')
          AND (v_sup_final IS NULL OR supervisor_id IS NULL OR LOWER(supervisor_id) = LOWER(v_sup_final))
        ORDER BY created_at DESC
        LIMIT 1;
    END IF;

    IF v_old_carton.id IS NOT NULL THEN
        v_target_old_id := v_old_carton.id;
        v_sup_final := COALESCE(v_sup_final, v_old_carton.supervisor_id);
    END IF;

    v_saldo_liquidar := COALESCE(p_saldo_restante, 0);
    IF v_saldo_liquidar <= 0 AND v_old_carton.id IS NOT NULL THEN
        v_saldo_liquidar := COALESCE(v_old_carton.outstanding, 0);
    END IF;

    v_route_final := COALESCE(p_route_id, v_old_carton.route_id);
    IF v_sup_final IS NULL AND v_route_final IS NOT NULL THEN
        SELECT supervisor_id INTO v_sup_final FROM routes WHERE id = v_route_final LIMIT 1;
    END IF;

    SELECT COALESCE(name, username, 'Sistema') INTO v_agent_name
    FROM users WHERE username = p_agent_id LIMIT 1;
    IF v_agent_name IS NULL THEN
        v_agent_name := COALESCE(p_agent_id, 'Sistema');
    END IF;

    v_recaudo_real := v_saldo_liquidar;

    IF v_recaudo_real > 0 THEN
        v_payment_id := 'pay_renov_' || floor(extract(epoch from v_now))::text || '_' || floor(random() * 1000)::text;
        BEGIN
            INSERT INTO payments (
                id, "clientCedula", carton_id, "installmentNumber", amount, date, status, payment_type,
                liquidado, "agentName", agent_id, "routeId", route_id, signature, supervisor_id, created_at, updated_at
            ) VALUES (
                v_payment_id, p_cliente_id, v_target_old_id, 999, v_recaudo_real, v_today_str, 'Pagado', 'Renovacion',
                true, v_agent_name, p_agent_id, v_route_final, v_route_final,
                'BulaPay-SIG-' || p_cliente_id || '-RENOV', v_sup_final, v_now, v_now
            );
        EXCEPTION WHEN OTHERS THEN
            INSERT INTO payments (
                id, "clientCedula", "installmentNumber", amount, date, status, "agentName", agent_id, signature, supervisor_id, created_at
            ) VALUES (
                v_payment_id, p_cliente_id, 999, v_recaudo_real, v_today_str, 'Pagado', v_agent_name, p_agent_id,
                'BulaPay-SIG-' || p_cliente_id || '-RENOV', v_sup_final, v_now
            );
        END;
    END IF;

    IF v_target_old_id IS NOT NULL THEN
        UPDATE cartones
        SET estado = 'RENOVADO', status = 'RENOVADO', outstanding = 0, fecha_cierre = v_now, updated_at = v_now, liquidation_reason = 'Renovación'
        WHERE id = v_target_old_id;
    END IF;

    -- Solo cerrar otros cartones activos del mismo cliente DENTRO del mismo supervisor
    UPDATE cartones
    SET estado = 'RENOVADO', status = 'RENOVADO', outstanding = 0, fecha_cierre = v_now, updated_at = v_now, liquidation_reason = 'Renovación'
    WHERE cliente_id = p_cliente_id
      AND estado IN ('activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'liquidado_por_renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente')
      AND (v_target_old_id IS NULL OR id != v_target_old_id)
      AND (v_sup_final IS NULL OR LOWER(supervisor_id) = LOWER(v_sup_final));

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
        id, cliente_id, numero_carton, fecha_apertura, monto_prestado, estado, status,
        saldo_anterior, rollover_amount, total_debt, outstanding, installments_count,
        installment_amount, discount_amount, net_cash, route_id, agent_id, supervisor_id,
        created_at, updated_at
    ) VALUES (
        v_new_id, p_cliente_id, v_new_numero, v_now, p_monto_prestado, 'ACTIVO POR RENOVACION', 'ACTIVO POR RENOVACION',
        v_saldo_liquidar, v_saldo_liquidar, p_total_debt, p_total_debt, p_installments_count,
        p_installment_amount, p_discount_amount, p_net_cash, v_route_final, p_agent_id, v_sup_final,
        v_now, v_now
    );

    UPDATE clients
    SET "totalDebt" = p_total_debt,
        "outstanding" = p_total_debt,
        "installmentsCount" = p_installments_count,
        "installmentAmount" = p_installment_amount
    WHERE "cedula" = p_cliente_id
      AND (v_sup_final IS NULL OR supervisor_id IS NULL OR LOWER(supervisor_id) = LOWER(v_sup_final));

    -- Notificación privada dirigida estrictamente al supervisor propietario (target_username)
    BEGIN
        INSERT INTO bulapay_notificaciones (
            id, titulo, mensaje, categoria, prioridad, target_username, username, created_at
        ) VALUES (
            'notif_renov_' || floor(extract(epoch from v_now))::text || '_' || floor(random() * 1000)::text,
            '🔄 Renovación / Retanqueo',
            'Agente ' || v_agent_name || ' liquidó $' || to_char(v_saldo_liquidar, 'FM999,999,999') || ' del cliente ' || p_cliente_id || '. Nuevo Cartón #' || v_new_numero::text || '.',
            'Liquidacion_Campo',
            'Alta',
            v_sup_final,
            COALESCE(v_sup_final, p_agent_id),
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
        'payment_id', v_payment_id,
        'supervisor_id', v_sup_final
    );
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Fallo en la transacción atómica de renovación: %', SQLERRM;
END;
$$;

GRANT EXECUTE ON FUNCTION renovar_carton(text, text, numeric, numeric, numeric, integer, numeric, numeric, numeric, text, text, text, bigint, text) TO anon, authenticated, service_role;

-- 5. RLS Y PERMISOS CONSISTENTES (BulaPay usa tabla users propia con anon key; NO usar auth.uid())
ALTER TABLE IF EXISTS lista_negra ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo a usuarios en lista_negra" ON lista_negra;
CREATE POLICY "Permitir todo a usuarios en lista_negra" ON lista_negra FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE lista_negra TO anon, authenticated;

-- 6. VERIFICACIÓN DE SALUD MULTI-SUPERVISOR (Opcional: revisa resultados tras ejecutar)
SELECT 'routes_sin_supervisor' AS check_name, COUNT(*) AS total FROM routes WHERE supervisor_id IS NULL OR TRIM(supervisor_id) = ''
UNION ALL
SELECT 'clients_sin_supervisor', COUNT(*) FROM clients WHERE supervisor_id IS NULL OR TRIM(supervisor_id) = ''
UNION ALL
SELECT 'cartones_sin_supervisor', COUNT(*) FROM cartones WHERE supervisor_id IS NULL OR TRIM(supervisor_id) = ''
UNION ALL
SELECT 'payments_sin_supervisor', COUNT(*) FROM payments WHERE supervisor_id IS NULL OR TRIM(supervisor_id) = ''
UNION ALL
SELECT 'cierres_sin_supervisor', COUNT(*) FROM cierres_jornada WHERE supervisor_id IS NULL OR TRIM(supervisor_id) = '';
