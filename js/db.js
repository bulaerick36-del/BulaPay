// Módulo de Base de Datos Real de Supabase (BulaPay DB)

const DB_KEYS = {
  CURRENT_USER: 'bulapay_current_user'
};

const SUPABASE_URL = 'https://vxvyiklzyfmfbrgwqgxv.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_gXixzFlqN8TgbAwq6BsgWQ_LFfhnU4X';

let supabaseInstance = null;

async function initSupabase() {
  if (supabaseInstance) return supabaseInstance;

  if (window.supabase && typeof window.supabase.createClient === 'function') {
    try {
      supabaseInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      if (supabaseInstance) return supabaseInstance;
    } catch (err) {
      console.warn("Error al inicializar cliente directo de Supabase:", err);
    }
  }

  // 1. Inicialización con espera activa por el SDK CDN de Supabase en móvil/escritorio
  for (let attempt = 0; attempt < 15; attempt++) {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      try {
        supabaseInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        if (supabaseInstance) return supabaseInstance;
      } catch(err) {
        console.warn("Error al inicializar cliente directo de Supabase:", err);
      }
    }
    await new Promise(r => setTimeout(r, 80));
  }

  // 2. Fallback opcional a /api/config sólo en entornos Node/Vercel
  const host = window.location.hostname || '';
  if (!host.includes('bulapay.online') && !host.includes('github.io')) {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const config = await res.json();
        if (config.supabaseUrl && config.supabaseAnonKey && window.supabase) {
          supabaseInstance = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
          return supabaseInstance;
        }
      }
    } catch (e) {}
  }

  return supabaseInstance;
}

const db = {
  _memCache: {},
  _inflight: {},

  _getCachedOrFetch(key, ttlMs, fetcherFn) {
    const now = Date.now();
    const entry = this._memCache[key];
    if (entry && (now - entry.ts < ttlMs)) {
      return Promise.resolve(entry.data);
    }
    if (this._inflight[key]) {
      return this._inflight[key];
    }
    const reqGen = this._cacheGen || 0;
    const p = Promise.resolve()
      .then(() => fetcherFn())
      .then(res => {
        if ((this._cacheGen || 0) === reqGen) {
          this._memCache[key] = { ts: Date.now(), data: res };
        }
        if (this._inflight[key] === p) {
          delete this._inflight[key];
        }
        return res;
      })
      .catch(err => {
        if (this._inflight[key] === p) {
          delete this._inflight[key];
        }
        throw err;
      });
    this._inflight[key] = p;
    return p;
  },

  invalidateCache(prefix = null) {
    this._cacheGen = (this._cacheGen || 0) + 1;
    if (!prefix) {
      this._memCache = {};
      this._inflight = {};
      this._currentUserRouteCache = null;
      this._currentUserRouteCacheTime = 0;
      this.cachedUsers = null;
      this._cachedUsersOwner = null;
      return;
    }
    if (prefix === 'routes_' || prefix === 'scope_') {
      this._currentUserRouteCache = null;
      this._currentUserRouteCacheTime = 0;
    }
    Object.keys(this._memCache).forEach(k => {
      if (k.startsWith(prefix)) delete this._memCache[k];
    });
    Object.keys(this._inflight || {}).forEach(k => {
      if (k.startsWith(prefix)) delete this._inflight[k];
    });
  },

  isMasterUser(user = null) {
    const u = user || this.getCurrentUser();
    if (!u) return false;
    const uname = String(u.username || '').trim().toLowerCase();
    const role = String(u.role || '').trim();
    return uname === 'admin' || role === 'Superadministrador' || role === 'Superadmin';
  },

  isAgentRole(user = null) {
    const u = user || this.getCurrentUser();
    if (!u) return false;
    const roleLower = String(u.role || '').trim().toLowerCase();
    return roleLower === 'agente de ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';
  },

  isIndependentRole(user = null) {
    const u = user || this.getCurrentUser();
    if (!u) return false;
    const roleLower = String(u.role || '').trim().toLowerCase();
    return roleLower === 'agente independiente';
  },

  isSupervisorRole(user = null) {
    const u = user || this.getCurrentUser();
    if (!u || this.isMasterUser(u) || this.isAgentRole(u) || this.isIndependentRole(u)) return false;
    const role = String(u.role || '').trim();
    const roleLower = role.toLowerCase();
    return (
      role === 'Usuario Supervisor' ||
      role === 'Supervisor' ||
      role === 'Administrador' ||
      role === 'Administrador de Rutas' ||
      role === 'Otros (Comercios, Compraventas, Mercados)' ||
      role === 'Comercio Independiente' ||
      roleLower.includes('supervisor') ||
      roleLower.includes('comercio')
    );
  },

  _buildEqOrFilter(field, values) {
    const clean = Array.from(new Set((values || []).map(v => String(v || '').trim()).filter(Boolean)));
    if (clean.length === 0) return null;
    if (clean.length === 1) return `${field}.eq."${clean[0].replace(/"/g, '')}"`;
    return clean.map(v => `${field}.eq."${v.replace(/"/g, '')}"`).join(',');
  },

  getSupervisorScope() {
    const currentUser = this.getCurrentUser();
    if (!currentUser) {
      return {
        currentUser: null,
        isMaster: false,
        isAgent: false,
        isIndependent: false,
        isSupervisor: false,
        supId: null,
        supIdLower: '',
        supLower: '',
        username: '',
        userLower: '',
        userId: null,
        routeId: null,
        supVariants: [],
        allowedRouteIds: new Set(),
        allowedRouteIdsRaw: [],
        allowedAgentUsernames: new Set(),
        allowedAgentUsernamesRaw: [],
        allowedAgentNames: new Set(),
        allowedSupervisorIds: new Set()
      };
    }

    const uname = String(currentUser.username || currentUser.id || '').trim();
    const userLower = uname.toLowerCase();
    const cacheKey = `scope_${userLower || 'anon'}`;
    const cached = this._memCache[cacheKey];
    if (cached && cached.data && (Date.now() - cached.ts < 4000)) {
      return cached.data;
    }

    const isMaster = this.isMasterUser(currentUser);
    const isAgent = this.isAgentRole(currentUser);
    const isIndependent = this.isIndependentRole(currentUser);
    const isSupervisor = this.isSupervisorRole(currentUser);

    let supId = null;
    if (isMaster) {
      supId = 'admin';
    } else if (isSupervisor || isIndependent) {
      supId = uname || null;
    } else {
      supId = String(currentUser.supervisor_id || currentUser.supervisor || '').trim() || null;
    }

    const supIdLower = String(supId || '').trim().toLowerCase();
    const supVariants = supId
      ? Array.from(new Set([supId, supIdLower].filter(Boolean)))
      : [];

    const allowedSupervisorIds = new Set();
    if (supIdLower) allowedSupervisorIds.add(supIdLower);

    const allowedRouteIds = new Set();
    const allowedRouteIdsRaw = [];
    const allowedAgentUsernames = new Set();
    const allowedAgentUsernamesRaw = [];
    const allowedAgentNames = new Set();

    const ownRoute = currentUser.routeId || currentUser.route_id || null;
    if (ownRoute) {
      const rRaw = String(ownRoute).trim();
      allowedRouteIds.add(rRaw.toLowerCase());
      allowedRouteIdsRaw.push(rRaw);
    }

    if (isIndependent || isAgent) {
      if (userLower) {
        allowedAgentUsernames.add(userLower);
        allowedAgentUsernamesRaw.push(uname);
      }
      if (currentUser.id) {
        const idStr = String(currentUser.id).trim();
        if (idStr && !allowedAgentUsernames.has(idStr.toLowerCase())) {
          allowedAgentUsernames.add(idStr.toLowerCase());
          allowedAgentUsernamesRaw.push(idStr);
        }
      }
      if (currentUser.name) allowedAgentNames.add(String(currentUser.name).trim().toLowerCase());
    }

    return {
      currentUser,
      isMaster,
      isAgent,
      isIndependent,
      isSupervisor,
      supId,
      supIdLower,
      supLower: supIdLower,
      username: uname,
      userLower,
      userId: currentUser.id || null,
      routeId: ownRoute,
      supVariants,
      allowedRouteIds,
      allowedRouteIdsRaw,
      allowedAgentUsernames,
      allowedAgentUsernamesRaw,
      allowedAgentNames,
      allowedSupervisorIds
    };
  },

  async getSupervisorScopeAsync(forceRefresh = false) {
    const currentUser = this.getCurrentUser();
    if (!currentUser) {
      return this.getSupervisorScope();
    }

    const uname = String(currentUser.username || currentUser.id || 'anon').trim();
    const userLower = uname.toLowerCase();
    const cacheKey = `scope_${userLower}`;
    if (forceRefresh) this.invalidateCache(cacheKey);

    return this._getCachedOrFetch(cacheKey, 2500, async () => {
      const isMaster = this.isMasterUser(currentUser);
      const isAgent = this.isAgentRole(currentUser);
      const isIndependent = this.isIndependentRole(currentUser);
      const isSupervisor = this.isSupervisorRole(currentUser);

      let supId = null;
      if (isMaster) {
        supId = 'admin';
      } else if (isSupervisor || isIndependent) {
        supId = String(currentUser.username || currentUser.id || '').trim() || null;
      } else {
        supId = await this.getSupervisorIdForUser(currentUser);
      }

      const supIdLower = String(supId || '').trim().toLowerCase();
      const supVariants = supId
        ? Array.from(new Set([supId, supIdLower].filter(Boolean)))
        : [];

      const allowedSupervisorIds = new Set();
      if (supIdLower) allowedSupervisorIds.add(supIdLower);

      const allowedRouteIds = new Set();
      const allowedRouteIdsRaw = [];
      const allowedAgentUsernames = new Set();
      const allowedAgentUsernamesRaw = [];
      const allowedAgentNames = new Set();
      const ownRoute = currentUser.routeId || currentUser.route_id || null;

      if (isIndependent) {
        const uLow = String(currentUser.username || '').trim().toLowerCase();
        const idLow = String(currentUser.id || '').trim().toLowerCase();
        if (uLow) {
          allowedAgentUsernames.add(uLow);
          allowedAgentUsernamesRaw.push(String(currentUser.username).trim());
        }
        if (idLow) {
          allowedAgentUsernames.add(idLow);
          allowedAgentUsernamesRaw.push(String(currentUser.id).trim());
        }
        if (currentUser.name) allowedAgentNames.add(String(currentUser.name).trim().toLowerCase());
      } else if (!isMaster && supId) {
        try {
          const routes = await this.getRoutes(forceRefresh);
          (routes || []).forEach(r => {
            if (!r) return;
            const rIdRaw = r.id || r.route_id || r.routeId;
            if (rIdRaw) {
              const sRaw = String(rIdRaw).trim();
              const sLow = sRaw.toLowerCase();
              if (!allowedRouteIds.has(sLow)) {
                allowedRouteIds.add(sLow);
                allowedRouteIdsRaw.push(sRaw);
              }
            }
            if (r.agentUsername) {
              String(r.agentUsername).split(/[,;|]+/).forEach(u => {
                const c = u.trim();
                if (c && !allowedAgentUsernames.has(c.toLowerCase())) {
                  allowedAgentUsernames.add(c.toLowerCase());
                  allowedAgentUsernamesRaw.push(c);
                }
              });
            }
            if (r.agent_id) {
              const c = String(r.agent_id).trim();
              if (c && !allowedAgentUsernames.has(c.toLowerCase())) {
                allowedAgentUsernames.add(c.toLowerCase());
                allowedAgentUsernamesRaw.push(c);
              }
            }
            if (r.agentName) {
              String(r.agentName).split(/[,;|]+/).forEach(n => {
                const c = n.trim().toLowerCase();
                if (c) allowedAgentNames.add(c);
              });
            }
          });
        } catch (_) {}

        try {
          const users = await this.getUsers(forceRefresh);
          (users || []).forEach(u => {
            if (!u) return;
            if (this.isAgentRole(u)) {
              const un = String(u.username || '').trim();
              if (un && !allowedAgentUsernames.has(un.toLowerCase())) {
                allowedAgentUsernames.add(un.toLowerCase());
                allowedAgentUsernamesRaw.push(un);
              }
              if (u.id) {
                const uid = String(u.id).trim();
                if (uid && !allowedAgentUsernames.has(uid.toLowerCase())) {
                  allowedAgentUsernames.add(uid.toLowerCase());
                  allowedAgentUsernamesRaw.push(uid);
                }
              }
              if (u.name) allowedAgentNames.add(String(u.name).trim().toLowerCase());
            }
          });
        } catch (_) {}

        if (isAgent) {
          if (ownRoute) {
            const sRaw = String(ownRoute).trim();
            if (!allowedRouteIds.has(sRaw.toLowerCase())) {
              allowedRouteIds.add(sRaw.toLowerCase());
              allowedRouteIdsRaw.push(sRaw);
            }
          }
          if (currentUser.username) {
            const un = String(currentUser.username).trim();
            if (!allowedAgentUsernames.has(un.toLowerCase())) {
              allowedAgentUsernames.add(un.toLowerCase());
              allowedAgentUsernamesRaw.push(un);
            }
          }
        }
      }

      return {
        currentUser,
        isMaster,
        isAgent,
        isIndependent,
        isSupervisor,
        supId,
        supIdLower,
        supLower: supIdLower,
        username: uname,
        userLower,
        userId: currentUser.id || null,
        routeId: ownRoute,
        supVariants,
        allowedRouteIds,
        allowedRouteIdsRaw,
        allowedAgentUsernames,
        allowedAgentUsernamesRaw,
        allowedAgentNames,
        allowedSupervisorIds
      };
    });
  },

  recordBelongsToScope(rec, scope) {
    if (!rec || !scope || !scope.currentUser) return false;
    if (scope.isMaster) return true;

    const rSup = String(rec.supervisor_id || rec.supervisorId || rec.supervisor || '').trim().toLowerCase();
    const rRoute = String(rec.route_id || rec.routeId || rec.ruta_id || '').trim().toLowerCase();
    const rAgent = String(rec.agent_id || rec.agentId || rec.agentUsername || rec.agent_username || rec.agente || '').trim().toLowerCase();

    // Regla estricta anti-fuga: si el registro tiene supervisor_id explícito de OTRO supervisor, rechazar siempre
    if (rSup && scope.allowedSupervisorIds && scope.allowedSupervisorIds.size > 0 && !scope.allowedSupervisorIds.has(rSup)) {
      return false;
    }

    if (scope.isIndependent) {
      const uLow = String(scope.currentUser.username || '').trim().toLowerCase();
      const idLow = String(scope.currentUser.id || '').trim().toLowerCase();
      return (rSup && (rSup === uLow || (idLow && rSup === idLow))) ||
             (rAgent && (rAgent === uLow || (idLow && rAgent === idLow)));
    }

    if (scope.isAgent) {
      const uLow = String(scope.currentUser.username || '').trim().toLowerCase();
      const idLow = String(scope.currentUser.id || '').trim().toLowerCase();
      const nameLow = String(scope.currentUser.name || '').trim().toLowerCase();
      const ownRoute = String(scope.currentUser.routeId || scope.currentUser.route_id || '').trim().toLowerCase();
      const rAgentName = String(rec.agentName || '').trim().toLowerCase();
      if (ownRoute && rRoute && rRoute === ownRoute) return true;
      if (rAgent && (rAgent === uLow || (idLow && rAgent === idLow) || (nameLow && rAgent === nameLow))) return true;
      if (rAgentName && nameLow && rAgentName === nameLow) return true;
      if (!ownRoute && rSup && scope.supIdLower && rSup === scope.supIdLower && (!rAgent || rAgent === uLow || (idLow && rAgent === idLow))) return true;
      return false;
    }

    // Supervisor / Comercio
    if (rSup && scope.allowedSupervisorIds && scope.allowedSupervisorIds.has(rSup)) return true;
    if (rRoute && scope.allowedRouteIds && scope.allowedRouteIds.has(rRoute)) return true;
    if (rAgent && ((scope.allowedAgentUsernames && scope.allowedAgentUsernames.has(rAgent)) || (scope.allowedAgentNames && scope.allowedAgentNames.has(rAgent)) || (scope.supIdLower && rAgent === scope.supIdLower))) return true;
    const rAgentName = String(rec.agentName || '').trim().toLowerCase();
    if (rAgentName && scope.allowedAgentNames && scope.allowedAgentNames.has(rAgentName)) return true;
    return false;
  },

  getColombiaLocalDateStr(rawInput = new Date()) {
    if (!rawInput) rawInput = new Date();

    if (typeof rawInput === 'string') {
      const s = rawInput.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        return s;
      }
    }

    try {
      const d = rawInput instanceof Date ? rawInput : new Date(rawInput);
      if (!isNaN(d.getTime())) {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Bogota',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(d);
        if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) {
          return parts;
        }
      }
    } catch (e) {}

    try {
      const d = rawInput instanceof Date ? rawInput : new Date(rawInput);
      if (!isNaN(d.getTime())) {
        const bogotaMs = d.getTime() - (5 * 60 * 60 * 1000);
        const bd = new Date(bogotaMs);
        return bd.toISOString().split('T')[0];
      }
    } catch (e) {}

    return new Date().toISOString().split('T')[0];
  },

  getColombiaNow() {
    const now = new Date();
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false
      });
      const parts = formatter.formatToParts(now);
      const p = {};
      parts.forEach(pt => p[pt.type] = pt.value);
      const hour = parseInt(p.hour, 10) % 24;
      return {
        year: parseInt(p.year, 10),
        month: parseInt(p.month, 10),
        day: parseInt(p.day, 10),
        hour: hour,
        minute: parseInt(p.minute, 10),
        second: parseInt(p.second, 10),
        dateStr: `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`,
        dateObj: now
      };
    } catch (e) {
      const bogotaMs = now.getTime() - (5 * 60 * 60 * 1000);
      const bd = new Date(bogotaMs);
      return {
        year: bd.getUTCFullYear(),
        month: bd.getUTCMonth() + 1,
        day: bd.getUTCDate(),
        hour: bd.getUTCHours(),
        minute: bd.getUTCMinutes(),
        second: bd.getUTCSeconds(),
        dateStr: bd.toISOString().split('T')[0],
        dateObj: now
      };
    }
  },

  getColombiaOperationalDateStr(rawInput = new Date()) {
    if (!rawInput) rawInput = new Date();
    if (typeof rawInput === 'string') {
      const s = rawInput.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        return s;
      }
    }
    try {
      const d = rawInput instanceof Date ? rawInput : new Date(rawInput);
      if (!isNaN(d.getTime())) {
        // El ciclo operativo diario va estrictamente de 06:00:00 AM a 05:59:59.999 AM del día siguiente en hora de Colombia.
        const shifted = new Date(d.getTime() - (6 * 60 * 60 * 1000));
        return this.getColombiaLocalDateStr(shifted);
      }
    } catch (e) {}
    return this.getColombiaLocalDateStr(rawInput);
  },

  getRouteOperationalShiftWindowSync(routeObj, targetDate = null) {
    // Regla estricta de las 6:00 AM:
    // El rango operativo es estrictamente desde las 06:00:00 AM del día actual hasta las 05:59:59.999 AM del día siguiente.
    // Cualquier transacción hecha antes de las 06:00 AM (de la jornada anterior) queda totalmente excluida del día nuevo.
    const openH = 6;
    const openM = 0;
    const pad = (n) => String(n).padStart(2, '0');

    const colNow = this.getColombiaNow();
    let shiftDateStr;

    if (targetDate && /^\d{4}-\d{2}-\d{2}$/.test(String(targetDate).trim())) {
      shiftDateStr = String(targetDate).trim();
    } else {
      shiftDateStr = this.getColombiaOperationalDateStr(colNow.dateObj);
    }

    const startIso = `${shiftDateStr}T06:00:00-05:00`;
    const shiftStart = new Date(startIso);
    const shiftEnd = new Date(shiftStart.getTime() + (24 * 60 * 60 * 1000));
    let effectiveStart = shiftStart;

    // Respaldo inmediato desde localStorage (por si routes.fecha_ultimo_cierre no existe en Supabase)
    // REGLA CRÍTICA: Solo un cierre MANUAL de ESTA MISMA fecha de jornada (fecha_jornada === shiftDateStr)
    // puede adelantar effectiveStart. Un auto-archivo de jornadas anteriores (tipo_cierre === 'automatico_reinicio'
    // o fecha_jornada !== shiftDateStr) JAMÁS debe recortar las transacciones cobradas hoy.
    let localHistForRoute = [];
    if (routeObj && routeObj.id && typeof localStorage !== 'undefined') {
      try {
        const localHist = JSON.parse(localStorage.getItem('bulapay_cierres_jornada') || '[]');
        localHistForRoute = (Array.isArray(localHist) ? localHist : []).filter(
          item => item && String(item.route_id || '') === String(routeObj.id)
        );
      } catch (_) {
        localHistForRoute = [];
      }
    }

    let fechaUltimoCierre = null;
    if (routeObj && routeObj.fecha_ultimo_cierre) {
      const fCierre = new Date(routeObj.fecha_ultimo_cierre);
      const isPoisonedByPastArchive = (
        (routeObj.ultimo_cierre_fecha_jornada && String(routeObj.ultimo_cierre_fecha_jornada).trim() !== shiftDateStr) ||
        localHistForRoute.some(item => {
          const isAutoOrPast = String(item.tipo_cierre || '').toLowerCase() === 'automatico_reinicio' ||
            (item.fecha_jornada && String(item.fecha_jornada).trim() !== shiftDateStr);
          if (!isAutoOrPast) return false;
          const tItem = new Date(item.fecha_cierre || item.created_at || 0).getTime();
          return !isNaN(tItem) && !isNaN(fCierre.getTime()) && Math.abs(tItem - fCierre.getTime()) <= 10000;
        })
      );
      if (!isPoisonedByPastArchive && !isNaN(fCierre.getTime())) {
        fechaUltimoCierre = fCierre;
        if (fCierre.getTime() >= shiftStart.getTime() && fCierre.getTime() <= Date.now()) {
          effectiveStart = fCierre;
        }
      }
    }

    for (const item of localHistForRoute) {
      const tipoLow = String(item.tipo_cierre || '').trim().toLowerCase();
      if (tipoLow === 'automatico_reinicio') continue;
      const itemFechaJornada = String(item.fecha_jornada || item.detalles?.fecha_jornada || '').trim();
      if (itemFechaJornada && itemFechaJornada !== shiftDateStr) continue;
      const rawCierre = item.fecha_cierre || item.created_at;
      if (!rawCierre) continue;
      const fLoc = new Date(rawCierre);
      if (!isNaN(fLoc.getTime()) && fLoc.getTime() >= shiftStart.getTime() && fLoc.getTime() <= Date.now()) {
        if (!fechaUltimoCierre || fLoc.getTime() > fechaUltimoCierre.getTime()) {
          fechaUltimoCierre = fLoc;
        }
        if (fLoc.getTime() > effectiveStart.getTime()) {
          effectiveStart = fLoc;
        }
      }
    }

    return {
      routeId: routeObj?.id || null,
      openingTime: `${pad(openH)}:${pad(openM)}`,
      openHour: openH,
      openMinute: openM,
      shiftDateStr,
      shiftStart,
      shiftEnd,
      effectiveStart,
      fechaUltimoCierre,
      isCurrentShift: (!targetDate || targetDate === shiftDateStr)
    };
  },

  /**
   * Evalúa estrictamente si un registro (pago, cartón, movimiento) ocurrió dentro de la ventana
   * operativa [06:00:00 AM del día actual, 05:59:59.999 AM del día siguiente).
   * Si el registro tiene un timestamp con hora (ej. created_at), manda EXCLUSIVAMENTE ese timestamp,
   * jamás haciendo fallback a una fecha plana YYYY-MM-DD que arrastraría transacciones previas a las 6:00 AM.
   */
  isRecordInOperationalShift(rec, shiftWindow = null, useEffective = false) {
    if (!rec) return false;
    const sWin = shiftWindow || this.getRouteOperationalShiftWindowSync();
    const startMs = useEffective ? sWin.effectiveStart.getTime() : sWin.shiftStart.getTime();
    const endMs = sWin.shiftEnd.getTime();

    // 1. Prioridad absoluta: cualquier campo con timestamp completo (con hora)
    const exactFields = [rec.created_at, rec.fecha_pago, rec.fecha_apertura, rec.fecha_inicio, rec.fecha];
    for (const raw of exactFields) {
      if (!raw) continue;
      if (raw instanceof Date && !isNaN(raw.getTime())) {
        const ms = raw.getTime();
        return ms >= startMs && ms < endMs;
      }
      const str = String(raw).trim();
      if (str.includes('T') || str.includes(':')) {
        const d = new Date(str);
        if (!isNaN(d.getTime())) {
          const ms = d.getTime();
          return ms >= startMs && ms < endMs;
        }
      }
    }

    // 2. Solo si el registro carece por completo de timestamp con hora, evaluar fecha YYYY-MM-DD
    const dateOnlyRaw = rec.date || rec.fecha_pago || rec.fecha || rec.fecha_apertura || rec.fecha_inicio;
    if (!dateOnlyRaw) return false;
    if (useEffective && sWin.effectiveStart.getTime() > sWin.shiftStart.getTime()) {
      return false;
    }
    const s = String(dateOnlyRaw).trim().split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return s === sWin.shiftDateStr;
    }
    return false;
  },

  async getRouteOperationalShiftWindow(routeOrRouteId, targetDate = null, agentId = null) {
    let route = null;
    if (routeOrRouteId && typeof routeOrRouteId === 'object' && routeOrRouteId.id) {
      route = routeOrRouteId;
    } else if (typeof routeOrRouteId === 'string' && routeOrRouteId.trim() && routeOrRouteId.trim() !== 'ALL') {
      const routes = await this.getRoutes();
      const targetId = routeOrRouteId.trim();
      route = (routes || []).find(r => r && String(r.id) === targetId) || null;
    }

    if (!route && agentId) {
      const routes = await this.getRoutes();
      const cleanAgent = String(agentId).trim().toLowerCase();
      route = (routes || []).find(r => 
        (r.agentUsername && String(r.agentUsername).trim().toLowerCase() === cleanAgent) ||
        (r.agentName && String(r.agentName).trim().toLowerCase() === cleanAgent) ||
        (r.agent_id && String(r.agent_id).trim().toLowerCase() === cleanAgent)
      );
    }

    const win = this.getRouteOperationalShiftWindowSync(route, targetDate);

    // Sincronizar último cierre desde caja_movimientos en Supabase (funciona entre dispositivos)
    if (route && route.id && win.isCurrentShift) {
      try {
        const cierreMov = await this._getCachedOrFetch(`cierre_mov_${route.id}_${win.shiftDateStr}`, 2500, async () => {
          const supabase = await initSupabase();
          if (!supabase) return null;
          const { data, error } = await supabase
            .from('caja_movimientos')
            .select('created_at')
            .eq('type', 'cierre_jornada')
            .eq('route_id', String(route.id))
            .eq('date', win.shiftDateStr)
            .order('created_at', { ascending: false })
            .limit(1);
          if (!error && data && data.length > 0) return data[0];
          return null;
        });
        if (cierreMov && cierreMov.created_at) {
          const fDb = new Date(cierreMov.created_at);
          if (!isNaN(fDb.getTime()) && fDb.getTime() >= win.shiftStart.getTime() && fDb.getTime() <= Date.now()) {
            if (!win.fechaUltimoCierre || fDb.getTime() > win.fechaUltimoCierre.getTime()) {
              win.fechaUltimoCierre = fDb;
            }
            if (fDb.getTime() > win.effectiveStart.getTime()) {
              win.effectiveStart = fDb;
            }
          }
        }
      } catch (_) {}
    }

    return win;
  },

  async getCartones(forceRefresh = false) {
    try {
      const currentUser = this.getCurrentUser();
      if (!currentUser) return [];
      const supId = await this.getSupervisorIdForUser(currentUser);
      const cacheKey = `cartones_${supId || currentUser.username || 'anon'}_${currentUser.role || ''}`;
      if (forceRefresh) this.invalidateCache('cartones_');

      return await this._getCachedOrFetch(cacheKey, 4000, async () => {
        const supabase = await initSupabase();
        const scope = await this.getSupervisorScopeAsync(forceRefresh);

        let query = supabase.from('cartones').select('*').order('created_at', { ascending: false });

        if (!scope.isMaster) {
          if (scope.isIndependent) {
            const uName = String(currentUser.username || '').trim();
            query = query.or(`supervisor_id.eq."${uName}",agent_id.eq."${uName}"`);
          } else if (scope.isAgent) {
            const uName = String(currentUser.username || '').trim();
            const uId = String(currentUser.id || '').trim();
            const ownRoute = currentUser.routeId || currentUser.route_id;
            const clauses = [];
            if (uName) clauses.push(`agent_id.eq."${uName}"`);
            if (uId && uId !== uName) clauses.push(`agent_id.eq."${uId}"`);
            if (ownRoute) clauses.push(`route_id.eq."${ownRoute}"`);
            if (clauses.length === 0) return [];
            query = query.or(clauses.join(','));
          } else {
            const clauses = [];
            if (scope.supVariants.length > 0) {
              scope.supVariants.forEach(s => clauses.push(`supervisor_id.eq."${s}"`));
            }
            if (scope.allowedRouteIdsRaw.length > 0) {
              clauses.push(`route_id.in.(${scope.allowedRouteIdsRaw.map(x => `"${x}"`).join(',')})`);
            }
            if (scope.allowedAgentUsernamesRaw.length > 0) {
              clauses.push(`agent_id.in.(${scope.allowedAgentUsernamesRaw.map(x => `"${x}"`).join(',')})`);
            }
            if (clauses.length === 0) return [];
            query = query.or(clauses.join(','));
          }
        }

        const { data, error } = await query;
        if (error) {
          console.warn("Aviso al obtener cartones filtrados:", error.message);
          return [];
        }
        const rawCartones = data || [];
        if (scope.isMaster) return rawCartones;
        return rawCartones.filter(c => this.recordBelongsToScope(c, scope));
      });
    } catch (e) {
      console.warn("Error consultando la tabla cartones:", e.message);
      return [];
    }
  },

  async initSupabase() {
    return await initSupabase();
  },

  async init() {
    await initSupabase();
  },

  async mapExistingClientsToCartones() {
    try {
      const supabase = await initSupabase();
      // 1. Obtener clientes de la tabla 'clients'
      const { data: clients, error: clientsErr } = await supabase.from('clients').select('*');
      if (clientsErr || !clients || clients.length === 0) return;

      // 2. Obtener cartones existentes para no duplicar
      const { data: cartones, error: cartonesErr } = await supabase.from('cartones').select('*');
      const existingCartonsSet = new Set();
      if (!cartonesErr && cartones) {
        cartones.forEach(c => {
          if (c.cliente_id) existingCartonsSet.add(String(c.cliente_id).trim());
        });
      }

      // 3. Mapear cada cliente que aún no esté en la tabla 'cartones'
      const newCartones = [];
      for (const client of clients) {
        const cedula = String(client.cedula).trim();
        if (!existingCartonsSet.has(cedula)) {
          const amount = Number(client.amount || 0);
          const outstanding = Number(client.outstanding || 0);
          const totalDebt = Number(client.totalDebt || 0);
          newCartones.push({
            cliente_id: cedula,
            numero_carton: Math.floor(Date.now() % 100000000) + Math.floor(Math.random() * 1000),
            fecha_apertura: client.created_at || new Date().toISOString(),
            monto_prestado: amount > 0 ? amount : (totalDebt > 0 ? totalDebt : 0),
            estado: outstanding > 0 ? 'activo' : 'liquidado',
            total_debt: totalDebt,
            outstanding: outstanding,
            installments_count: Number(client.installmentsCount || 1),
            installment_amount: Number(client.installmentAmount || 0),
            discount_amount: Number(client.discount_amount || 0),
            discount_reason: client.discount_reason || null,
            net_cash: Math.max(0, amount - Number(client.discount_amount || 0)),
            route_id: client.routeId || null,
            agent_id: client.agent_id || null,
            supervisor_id: client.supervisor_id || null,
            created_at: client.created_at || new Date().toISOString()
          });
        }
      }

      if (newCartones.length > 0) {
        console.log(`[MIGRACIÓN] Mapeando ${newCartones.length} préstamos actuales a la tabla 'cartones'...`);
        const { error: insertErr } = await supabase.from('cartones').insert(newCartones);
        if (insertErr) {
          console.warn("[MIGRACIÓN] Aviso al mapear a 'cartones':", insertErr.message);
        } else {
          console.log("✅ [MIGRACIÓN] Mapeo a 'cartones' completado con éxito.");
        }
      }
    } catch (e) {
      console.warn("Tabla cartones no disponible para mapeo automático:", e.message);
    }
  },

  // (getCartones unificado arriba con aislamiento estricto por supervisor)

  async reseed() {
    const supabase = await initSupabase();
    
    // Eliminar datos en cascada (siguiendo el orden de relaciones de llaves foráneas)
    await supabase.from('payments').delete().neq('id', '');
    await supabase.from('clients').delete().neq('cedula', '');
    
    // Para eliminar usuarios y rutas, primero desvinculamos routeId en users para evitar FK cycles
    await supabase.from('users').update({ routeId: null }).neq('username', '');
    await supabase.from('routes').delete().neq('id', '');
    await supabase.from('users').delete().neq('username', '');
    
    // Insertar Supervisores y Comercios Semilla
    const { error: usersErr } = await supabase.from('users').insert([
      { username: 'admin', password: '123', name: 'Carlos Mendoza', role: 'Usuario Supervisor', company: 'Logística Mendoza S.A.', city: 'Bogotá', zone: 'Chapinero / Norte', phone: '+57 315 123 4567', email: 'contacto@logisticamendoza.co', supervisor_id: 'admin' },
      { username: 'tienda', password: '123', name: 'Almacén La Esquina', role: 'Comercio Independiente', company: 'Almacén La Esquina', city: 'Bogotá', zone: 'Centro / Santa Fe', phone: '+57 318 987 6543', email: 'laesquina@gmail.com', supervisor_id: 'tienda' },
      { username: 'medellin_sup', password: '123', name: 'Inés Restrepo', role: 'Usuario Supervisor', company: 'Inversiones Antioquia', city: 'Medellín', zone: 'El Poblado / Laureles', phone: '+57 310 444 5566', email: 'contacto@inversionesantioquia.com', supervisor_id: 'medellin_sup' },
      { username: 'cali_sup', password: '123', name: 'Felipe Caicedo', role: 'Usuario Supervisor', company: 'CrediCali S.A.S.', city: 'Cali', zone: 'Oriente / Versalles', phone: '+57 312 888 9900', email: 'felipe.caicedo@credicali.com', supervisor_id: 'cali_sup' }
    ]);
    if (usersErr) console.error("Error al sembrar usuarios semilla:", usersErr);
    
    // Insertar Rutas Semilla
    const { error: routesErr } = await supabase.from('routes').insert([
      { id: 'route_1', name: 'Ruta Centro - Norte', agentUsername: 'agente1', agentName: 'Juan Pérez', capital: 500000, collected: 180000, status: 'En Ruta', date: '2026-06-18', supervisor_id: 'admin', opening_time: '06:00', closing_time: '18:00', has_extension: false },
      { id: 'route_2', name: 'Ruta Zona Sur', agentUsername: 'agente2', agentName: 'María López', capital: 300000, collected: 150000, status: 'Completado', date: '2026-06-18', supervisor_id: 'admin', opening_time: '06:00', closing_time: '18:00', has_extension: false }
    ]);
    if (routesErr) console.error("Error al sembrar rutas semilla:", routesErr);
    
    // Insertar Agentes de Ruta Semilla (que dependen de la ruta creada previamente)
    const { error: agentsErr } = await supabase.from('users').insert([
      { username: 'agente1', password: '123', name: 'Juan Pérez', role: 'Agente de Ruta', supervisor: 'admin', routeId: 'route_1', supervisor_id: 'admin' },
      { username: 'agente2', password: '123', name: 'María López', role: 'Agente de Ruta', supervisor: 'admin', routeId: 'route_2', supervisor_id: 'admin' }
    ]);
    if (agentsErr) console.error("Error al sembrar agentes semilla:", agentsErr);
    
    // Insertar Clientes Semilla
    const { error: clientsErr } = await supabase.from('clients').insert([
      { cedula: '12345', name: 'Roberto Gómez', phone: '3115551234', email: 'roberto.gomez@gmail.com', city: 'Bogotá', zone: 'Centro', risk: 'Verde', totalDebt: 500000, outstanding: 150000, installmentsCount: 5, installmentAmount: 100000, routeId: 'route_1', supervisor_id: 'admin' },
      { cedula: '67890', name: 'Ana María Silva', phone: '3125556789', email: 'ana.silva@outlook.com', city: 'Bogotá', zone: 'Norte', risk: 'Amarillo', totalDebt: 400000, outstanding: 240000, installmentsCount: 5, installmentAmount: 80000, routeId: 'route_1', supervisor_id: 'admin' },
      { cedula: '11223', name: 'Pedro Pablo Restrepo', phone: '3105559988', email: 'pedro.restrepo@yahoo.com', city: 'Medellín', zone: 'Sur', risk: 'Rojo', totalDebt: 600000, outstanding: 450000, installmentsCount: 6, installmentAmount: 100000, routeId: 'route_2', supervisor_id: 'admin' }
    ]);
    if (clientsErr) console.error("Error al sembrar clientes semilla:", clientsErr);
    
    // Insertar Pagos Semilla
    const { error: paymentsErr } = await supabase.from('payments').insert([
      { id: 'pay_1', clientCedula: '12345', installmentNumber: 1, amount: 100000, date: '2026-06-01', agentName: 'Juan Pérez', status: 'Pagado', signature: 'BulaPay-SIG-12345-01', supervisor_id: 'admin' },
      { id: 'pay_2', clientCedula: '12345', installmentNumber: 2, amount: 100000, date: '2026-06-08', agentName: 'Juan Pérez', status: 'Pagado', signature: 'BulaPay-SIG-12345-02', supervisor_id: 'admin' },
      { id: 'pay_3', clientCedula: '12345', installmentNumber: 3, amount: 150000, date: '2026-06-15', agentName: 'Juan Pérez', status: 'Pagado', signature: 'BulaPay-SIG-12345-03', supervisor_id: 'admin' },
      { id: 'pay_4', clientCedula: '67890', installmentNumber: 1, amount: 80000, date: '2026-06-02', agentName: 'Juan Pérez', status: 'Pagado', signature: 'BulaPay-SIG-67890-01', supervisor_id: 'admin' },
      { id: 'pay_5', clientCedula: '67890', installmentNumber: 2, amount: 80000, date: '2026-06-12', agentName: 'Juan Pérez', status: 'Pagado', signature: 'BulaPay-SIG-67890-02', supervisor_id: 'admin' },
      { id: 'pay_6', clientCedula: '11223', installmentNumber: 1, amount: 100000, date: '2026-05-20', agentName: 'María López', status: 'Pagado', signature: 'BulaPay-SIG-11223-01', supervisor_id: 'admin' },
      { id: 'pay_7', clientCedula: '11223', installmentNumber: 2, amount: 50000, date: '2026-05-30', agentName: 'María López', status: 'Abonado', signature: 'BulaPay-SIG-11223-02', supervisor_id: 'admin' }
    ]);
    if (paymentsErr) console.error("Error al sembrar pagos semilla:", paymentsErr);

    localStorage.removeItem(DB_KEYS.CURRENT_USER);
  },

  cachedUsers: null,
  _cachedUsersOwner: null,

  async getCachedUsers(forceRefresh = false) {
    const currentUser = this.getCurrentUser();
    const ownerKey = currentUser ? String(currentUser.username || currentUser.id || '').toLowerCase() : null;
    if (!currentUser) {
      this.cachedUsers = [];
      this._cachedUsersOwner = null;
      return [];
    }
    if (!this.cachedUsers || forceRefresh || this._cachedUsersOwner !== ownerKey) {
      try {
        let users = [];
        if (typeof this.getUsers === 'function') {
          users = await this.getUsers(forceRefresh);
        }
        if (this.isMasterUser(currentUser) && (!users || users.length === 0) && typeof this.getAllUsers === 'function') {
          users = await this.getAllUsers();
        }
        this.cachedUsers = Array.isArray(users) ? users : [];
        this._cachedUsersOwner = ownerKey;
      } catch (e) {
        console.warn("Aviso en db.getCachedUsers:", e);
        this.cachedUsers = this._cachedUsersOwner === ownerKey ? (this.cachedUsers || []) : [];
      }
    }
    return this.cachedUsers || [];
  },

  // USERS (Aislado estrictamente por supervisor / tenant)
  async getUsers(forceRefresh = false) {
    const currentUser = this.getCurrentUser();
    if (!currentUser) return [];
    const cacheKey = `users_${currentUser.username || currentUser.id || 'anon'}`;
    if (forceRefresh) this.invalidateCache('users_');

    return this._getCachedOrFetch(cacheKey, 4000, async () => {
      const supabase = await initSupabase();
      let rawList = [];

      if (this.isMasterUser(currentUser)) {
        const { data, error } = await supabase.from('users').select('*');
        if (error) {
          console.error('Error de Supabase al cargar usuarios:', error);
          rawList = [];
        } else {
          rawList = data || [];
        }
      } else if (this.isIndependentRole(currentUser)) {
        const { data } = await supabase
          .from('users')
          .select('*')
          .eq('username', currentUser.username);
        rawList = (data && data.length > 0) ? data : [currentUser];
      } else {
        const supId = await this.getSupervisorIdForUser(currentUser);
        if (!supId) return [currentUser];
        const supClean = String(supId).trim().replace(/"/g, '');
        const supLower = supClean.toLowerCase();
        const supClauses = [
          `supervisor_id.eq."${supClean}"`,
          `supervisor.eq."${supClean}"`,
          `username.eq."${supClean}"`
        ];
        if (supLower !== supClean) {
          supClauses.push(
            `supervisor_id.eq."${supLower}"`,
            `supervisor.eq."${supLower}"`,
            `username.eq."${supLower}"`
          );
        }
        let { data, error } = await supabase
          .from('users')
          .select('*')
          .or(supClauses.join(','));
        if (error) {
          const fallbackRes = await supabase
            .from('users')
            .select('*')
            .or(`supervisor.eq."${supClean}",username.eq."${supClean}"`);
          rawList = fallbackRes.data || [];
        } else {
          rawList = data || [];
        }

        // Doble verificación en memoria para garantizar aislamiento absoluto por supervisor
        rawList = (rawList || []).filter(u => {
          if (!u) return false;
          const uUser = String(u.username || '').trim().toLowerCase();
          const uSupId = String(u.supervisor_id || '').trim().toLowerCase();
          const uSup = String(u.supervisor || '').trim().toLowerCase();
          return uUser === supLower || uSupId === supLower || uSup === supLower;
        });
      }

      // Normalización de campos clave (routeId, supervisor_id)
      const userList = (rawList || []).map(u => ({
        ...u,
        routeId: u.routeId || u.route_id || u.routeid || u.ruta_id || null,
        route_id: u.routeId || u.route_id || u.routeid || u.ruta_id || null,
        supervisor_id: u.supervisor_id || u.supervisor || null,
        supervisor: u.supervisor_id || u.supervisor || null
      }));

      return userList;
    });
  },

  async saveUser(user) {
    this.invalidateCache('users_');
    this.invalidateCache('scope_');
    const supabase = await initSupabase();
    console.log('💾 [BulaPay DB saveUser] Recibido usuario para inserción con rol:', user.role);

    let supId = null;
    if (this.isSupervisorRole(user) || this.isIndependentRole(user)) {
      // Un nuevo Supervisor / Comercio / Independiente SIEMPRE es dueño único de su propio tenant
      user.supervisor_id = String(user.username || '').trim().toLowerCase();
      user.supervisor = user.supervisor_id;
      supId = user.supervisor_id;
    } else {
      supId = this.getSupervisorId();
      if (supId && !user.supervisor_id) {
        user.supervisor_id = supId;
      }
      if (!user.supervisor && user.supervisor_id) {
        user.supervisor = user.supervisor_id;
      }
    }

    const nowIso = new Date().toISOString();

    // HERENCIA DE SUSCRIPCIÓN PARA AGENTES DE RUTA:
    // Al crear un nuevo agente de ruta, hereda por defecto la fecha_vencimiento actual de su supervisor
    if (user.role === 'Agente de Ruta' || user.role === 'agent') {
      const supTargetId = user.supervisor_id || user.supervisor || supId;
      if (supTargetId) {
        try {
          const supervisorUser = await this.getUserByUsername(supTargetId);
          if (supervisorUser) {
            user.supervisor_id = user.supervisor_id || supervisorUser.username;
            user.supervisor = user.supervisor || supervisorUser.username;

            if (supervisorUser.fecha_vencimiento || supervisorUser.fecha_corte) {
              if (!user.fecha_vencimiento) {
                user.fecha_vencimiento = supervisorUser.fecha_vencimiento || (supervisorUser.fecha_corte ? (String(supervisorUser.fecha_corte).includes('T') ? supervisorUser.fecha_corte : `${supervisorUser.fecha_corte}T23:59:59.999Z`) : null);
              }
              if (!user.fecha_corte) {
                user.fecha_corte = supervisorUser.fecha_corte || (user.fecha_vencimiento ? String(user.fecha_vencimiento).split('T')[0] : null);
              }
            }
            if (!user.ciclo_actual && supervisorUser.ciclo_actual) {
              user.ciclo_actual = supervisorUser.ciclo_actual;
            }
            if (!user.fecha_inicio_ciclo && (supervisorUser.fecha_inicio_ciclo || supervisorUser.subscription_start_date)) {
              user.fecha_inicio_ciclo = supervisorUser.fecha_inicio_ciclo || supervisorUser.subscription_start_date;
            }
            if (!user.subscription_start_date && supervisorUser.subscription_start_date) {
              user.subscription_start_date = supervisorUser.subscription_start_date;
            }
            if (!user.estado_suscripcion || user.estado_suscripcion === 'activa_prueba') {
              user.estado_suscripcion = supervisorUser.estado_suscripcion || 'activa';
            }
            if (user.bloqueado_por_mora === undefined && supervisorUser.bloqueado_por_mora !== undefined) {
              user.bloqueado_por_mora = supervisorUser.bloqueado_por_mora === true;
            }
          }
        } catch (supErr) {
          console.warn("⚠️ [saveUser] Aviso buscando supervisor para herencia de vigencia del agente:", supErr);
        }
      }
    }

    // Inicializar ciclo de vigencia de 30 días para nuevos usuarios si no venía definido
    if (!user.ciclo_actual) {
      user.ciclo_actual = 1;
    }
    if (!user.fecha_inicio_ciclo) {
      user.fecha_inicio_ciclo = nowIso;
    }
    if (!user.subscription_start_date) {
      user.subscription_start_date = nowIso;
    }
    if (!user.fecha_corte && !user.fecha_vencimiento) {
      const baseDate = new Date(user.subscription_start_date);
      const corteDate = new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000);
      const yyyy = corteDate.getFullYear();
      const mm = String(corteDate.getMonth() + 1).padStart(2, '0');
      const dd = String(corteDate.getDate()).padStart(2, '0');
      user.fecha_corte = `${yyyy}-${mm}-${dd}`;
      user.fecha_vencimiento = corteDate.toISOString();
    } else {
      if (!user.fecha_vencimiento && user.fecha_corte) {
        user.fecha_vencimiento = user.fecha_corte.includes('T') ? user.fecha_corte : `${user.fecha_corte}T23:59:59.999Z`;
      }
      if (!user.fecha_corte && user.fecha_vencimiento) {
        user.fecha_corte = String(user.fecha_vencimiento).split('T')[0];
      }
    }

    // Sistema de Códigos de Referidos: exclusivo para Supervisor y Agente Independiente (nunca Agentes de Ruta)
    const eligibleReferralRole = this.getReferralEligibleRoleKey ? this.getReferralEligibleRoleKey(user) : null;
    if (eligibleReferralRole) {
      if (!user.codigo_referido || !String(user.codigo_referido).trim()) {
        user.codigo_referido = this.generatePersonalReferralCode(user.username);
      } else {
        user.codigo_referido = String(user.codigo_referido).trim().toUpperCase();
      }
      if (user.descuento_acumulado_pct === undefined || user.descuento_acumulado_pct === null || isNaN(Number(user.descuento_acumulado_pct))) {
        user.descuento_acumulado_pct = 0;
      }
      if (user.descuento_primera_cuota_pct === undefined || user.descuento_primera_cuota_pct === null || isNaN(Number(user.descuento_primera_cuota_pct))) {
        user.descuento_primera_cuota_pct = 0;
      }
    }

    // Limpiar campos undefined o nulos propensos a romper restricciones FK (como routeId o supervisor)
    const primaryPayload = { ...user };
    if (!primaryPayload.routeId) {
      delete primaryPayload.routeId;
    }
    if (!primaryPayload.supervisor) {
      delete primaryPayload.supervisor;
    }

    console.log('[DEBUG DB] Intentando guardar usuario en Supabase (tabla users):', primaryPayload);

    // Intento 1: Payload Completo
    let { data, error } = await supabase
      .from('users')
      .insert([primaryPayload])
      .select();

    if (!error && data && data.length > 0) {
      console.log('✅ Usuario registrado exitosamente en Supabase (Intento 1):', data[0]);
      const saved = data[0];
      await this.checkAndSaveVitrina(user);
      return saved;
    }

    if (error) {
      console.warn("⚠️ Intento 1 de inserción en users falló:", error.message || error);

      // Intento 2: Sin columnas legales extendidas o fechas no reconocidas
      const fallbackPayload1 = { ...primaryPayload };
      delete fallbackPayload1.representante_legal;
      delete fallbackPayload1.cedula_representante;
      delete fallbackPayload1.aceptacion_terminos;
      delete fallbackPayload1.fecha_aceptacion_terminos;
      delete fallbackPayload1.version_terminos;
      delete fallbackPayload1.nombre_firmante;
      delete fallbackPayload1.documento_firmante;
      delete fallbackPayload1.tipo_documento_firmante;
      delete fallbackPayload1.hash_firma_digital;
      delete fallbackPayload1.subscription_start_date;
      delete fallbackPayload1.fecha_corte;
      delete fallbackPayload1.fecha_vencimiento;
      delete fallbackPayload1.codigo_referido;
      delete fallbackPayload1.descuento_acumulado_pct;
      delete fallbackPayload1.descuento_primera_cuota_pct;

      const res2 = await supabase
        .from('users')
        .insert([fallbackPayload1])
        .select();

      if (!res2.error && res2.data && res2.data.length > 0) {
        console.log('✅ Usuario registrado exitosamente en Supabase (Intento 2):', res2.data[0]);
        const saved = res2.data[0];
        await this.checkAndSaveVitrina(user);
        return saved;
      }

      console.warn("⚠️ Intento 2 de inserción en users falló:", res2.error ? res2.error.message : res2.error);

      // Intento 3: Esquema Esencial Garantizado (preservando supervisor_id y routeId)
      const essentialPayload = {
        username: String(user.username).trim().toLowerCase(),
        password: String(user.password),
        name: String(user.name || user.username).trim(),
        role: String(user.role).trim(),
        documentType: String(user.documentType || 'CC').trim(),
        documentNumber: String(user.documentNumber || user.username).trim(),
        phone: String(user.phone || '').trim(),
        email: String(user.email || '').trim(),
        company: String(user.company || user.name || '').trim(),
        supervisor_id: user.supervisor_id || user.supervisor || null,
        supervisor: user.supervisor || user.supervisor_id || null
      };
      if (user.routeId) essentialPayload.routeId = user.routeId;

      const res3 = await supabase
        .from('users')
        .insert([essentialPayload])
        .select();

      if (!res3.error && res3.data && res3.data.length > 0) {
        console.log('✅ Usuario registrado exitosamente en Supabase (Intento 3):', res3.data[0]);
        const saved = res3.data[0];
        await this.checkAndSaveVitrina(user);
        return saved;
      }

      console.warn("⚠️ Intento 3 de inserción en users falló:", res3.error ? res3.error.message : res3.error);

      // Intento 4: Esquema Mínimo Estricto (preservando supervisor_id)
      const barePayload = {
        username: String(user.username).trim().toLowerCase(),
        password: String(user.password),
        name: String(user.name || user.username).trim(),
        role: String(user.role).trim(),
        supervisor_id: user.supervisor_id || user.supervisor || null
      };

      const res4 = await supabase
        .from('users')
        .insert([barePayload])
        .select();

      if (!res4.error && res4.data && res4.data.length > 0) {
        console.log('✅ Usuario registrado exitosamente en Supabase (Intento 4 Mínimo):', res4.data[0]);
        const saved = res4.data[0];
        await this.checkAndSaveVitrina(user);
        return saved;
      }

      if (res4.error) {
        console.error("❌ Todos los intentos de guardar usuario en Supabase fallaron:", res4.error);
        throw res4.error;
      }
      const saved = res4.data ? res4.data[0] : user;
      await this.checkAndSaveVitrina(user);
      return saved;
    }

    const saved = data ? data[0] : user;
    await this.checkAndSaveVitrina(user);
    return saved;
  },

  async checkAndSaveVitrina(user) {
    if (user && (user.role === 'Otros (Comercios, Compraventas, Mercados)' || 
                 user.role === 'Comercio Independiente' || 
                 (user.role && (String(user.role).toLowerCase().includes('comercio') || String(user.role).toLowerCase().includes('vitrina'))))) {
      try {
        await this.saveRestaurant(user);
      } catch (e) {
        console.warn("⚠️ Aviso al sincronizar vitrina con Neon PostgreSQL (/api/restaurants):", e);
      }
    }
  },

  async saveRestaurant(restaurantData) {
    if (!restaurantData) return null;
    const payload = {
      nombre: String(restaurantData.name || restaurantData.nombre || restaurantData.company || restaurantData.username || 'Nueva Vitrina Digital').trim(),
      correo: String(restaurantData.email || restaurantData.correo || '').trim(),
      password: String(restaurantData.password || restaurantData.contrasena || '').trim(),
      rol: 'dueño',
      restaurant_name: String(restaurantData.name || restaurantData.nombre || restaurantData.company || restaurantData.username || 'Nueva Vitrina Digital').trim(),
      name: String(restaurantData.name || restaurantData.nombre || restaurantData.company || restaurantData.username || 'Nueva Vitrina Digital').trim(),
      whatsapp: String(restaurantData.whatsapp || restaurantData.phone || restaurantData.telefono || restaurantData.celular || '').trim(),
      delivery_time: String(restaurantData.delivery_time || restaurantData.deliveryTime || restaurantData.tiempoEntrega || '20-30 min').trim(),
      delivery_price: restaurantData.delivery_price !== undefined ? Number(restaurantData.delivery_price) : (restaurantData.delivery_fee !== undefined ? Number(restaurantData.delivery_fee) : 0),
      rating: restaurantData.rating !== undefined ? Number(restaurantData.rating) : 5.0,
      reviews_count: restaurantData.reviews_count !== undefined ? Number(restaurantData.reviews_count) : 0,
      image: String(restaurantData.image || restaurantData.logo_url || restaurantData.logo || restaurantData.logoUrl || restaurantData.cover_url || '').trim()
    };

    const endpoint = (payload.correo && payload.password) ? '/api/register' : '/api/restaurants';
    console.log(`📡 [BulaPay DB saveRestaurant] Enviando registro de vitrina a ${endpoint} (Neon PostgreSQL):`, payload);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const resData = await response.json();
      console.log(`✅ [BulaPay DB saveRestaurant] Respuesta de ${endpoint}:`, resData);
      return resData;
    } catch (err) {
      console.error(`❌ [BulaPay DB saveRestaurant] Error en fetch ${endpoint}:`, err);
      throw err;
    }
  },

  async getUserByUsername(username, skipSupervisorInheritance = false, forceFresh = false, exactOnly = false) {
    if (!username) return null;
    try {
      const cleanInput = String(username).trim();
      const lowerInput = cleanInput.toLowerCase();

      // Atajo rápido en memoria si la lista de usuarios ya está en caché y no se fuerza lectura fresca
      const curUser = this.getCurrentUser();
      const cacheKey = curUser ? `users_${curUser.username || curUser.id || 'anon'}` : null;
      if (!forceFresh && cacheKey && this._memCache[cacheKey] && (Date.now() - this._memCache[cacheKey].ts < 5000)) {
        const cachedMatch = (this._memCache[cacheKey].data || []).find(u =>
          u && (
            String(u.username || '').toLowerCase() === lowerInput ||
            (!exactOnly && String(u.documentNumber || '').trim() === cleanInput)
          )
        );
        if (cachedMatch) return cachedMatch;
      }

      const supabase = await initSupabase();

      let foundUser = null;
      let dbReachable = !!supabase;

      if (supabase) {
        const normIn = cleanInput.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

        // 1.1 Coincidencia exacta por username (respetando _ literal en lugar de wildcard de ILIKE)
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .or(`username.eq."${cleanInput.replace(/"/g, '')}",username.eq."${lowerInput.replace(/"/g, '')}"`);

        if (error) dbReachable = false;

        if (!error && data && data.length > 0) {
          foundUser = data.find(u => String(u.username || '').trim().toLowerCase() === lowerInput) || data[0];
        } else if (!exactOnly) {
          // 1.2 Búsqueda por documento o correo (sin subcadenas ambiguas sobre nombres)
          const { data: dataAlt, error: errAlt } = await supabase
            .from('users')
            .select('*')
            .or(`documentNumber.eq."${cleanInput.replace(/"/g, '')}",email.eq."${lowerInput.replace(/"/g, '')}"`);

          if (errAlt) dbReachable = false;

          if (dataAlt && dataAlt.length > 0) {
            foundUser = dataAlt.find(u => {
              const uUser = String(u.username || '').toLowerCase();
              const uDoc = String(u.documentNumber || '').trim();
              const uEmail = String(u.email || '').toLowerCase();
              return uUser === lowerInput || uDoc === cleanInput || uEmail === lowerInput;
            }) || dataAlt[0];
          }
        }

        // 3. Búsqueda en la tabla 'agentes_ruta' si no se halló en 'users'
        if (!foundUser && !exactOnly) {
          try {
            const { data: dataAgent } = await supabase
              .from('agentes_ruta')
              .select('*')
              .or(`username.eq."${lowerInput.replace(/"/g, '')}",phone.eq."${cleanInput.replace(/"/g, '')}"`);

            if (dataAgent && dataAgent.length > 0) {
              const ag = dataAgent[0];
              foundUser = {
                id: ag.id || ag.username,
                username: ag.username || cleanInput,
                password: ag.password || ag.clave || ag.pin || '123456',
                name: ag.name || ag.nombre || ag.username,
                role: 'Agente de Ruta',
                supervisor: ag.supervisor_id || ag.supervisor || null,
                supervisor_id: ag.supervisor_id || ag.supervisor || null,
                routeId: ag.ruta_id || ag.route_id || ag.routeId || null,
                route_id: ag.ruta_id || ag.route_id || ag.routeId || null,
                phone: ag.phone || ag.telefono || null
              };
            }
          } catch (eAg) {
            console.warn("Aviso consultando tabla agentes_ruta en getUserByUsername:", eAg);
          }
        }
      }

      // 3.5 Fallback de emergencia offline SOLO para cuentas exactas legacy si Supabase falló
      if (!foundUser && !exactOnly && !dbReachable) {
        if (lowerInput === 'carlos26') {
          foundUser = {
            username: 'carlos26', password: '123', name: 'Carlo Mario Galindo',
            role: 'Agente de Ruta', supervisor: 'erick26', supervisor_id: 'erick26',
            routeId: 'route_1790996024915', route_id: 'route_1790996024915'
          };
        } else if (lowerInput === 'cesar26') {
          foundUser = {
            username: 'cesar26', password: '123', name: 'Cesar baleta',
            role: 'Agente de Ruta', supervisor: 'erick26', supervisor_id: 'erick26',
            routeId: 'route_1791162272449', route_id: 'route_1791162272449'
          };
        } else if (lowerInput === 'jesus26') {
          foundUser = {
            username: 'jesus26', password: '123', name: 'Jesús Alberto galindo',
            role: 'Agente de Ruta', supervisor: 'erick26', supervisor_id: 'erick26',
            routeId: 'route_1791163029766', route_id: 'route_1791163029766'
          };
        }
      }

      // 4. Fallback a caché local (bulapay_users)
      if (!foundUser && !exactOnly) {
        const localUsers = JSON.parse(localStorage.getItem('bulapay_users') || '[]');
        const localMatch = localUsers.find(u => 
          String(u.username || '').toLowerCase() === lowerInput ||
          String(u.documentNumber || '').trim() === cleanInput ||
          String(u.email || '').toLowerCase() === lowerInput
        );
        if (localMatch) {
          foundUser = localMatch;
        }
      }

      if (foundUser) {
        const uName = String(foundUser.username || '').toLowerCase();
        const uDoc = String(foundUser.documentNumber || '').trim();
        if (uName === 'erick26' || uDoc === '1121338578' || uName === 'admin') {
          foundUser.role = 'Usuario Supervisor';
        } else if (!foundUser.role) {
          foundUser.role = 'Agente de Ruta';
        }

        // VIGENCIA HEREDADA DEL SUPERVISOR PARA AGENTES DE RUTA AL RENOVAR:
        const rLower = String(foundUser.role || '').toLowerCase();
        const isAgent = rLower === 'agente de ruta' || rLower === 'agent' || rLower === 'agente' || rLower === 'cobrador';
        if (isAgent && !skipSupervisorInheritance) {
          const supId = foundUser.supervisor_id || foundUser.supervisor || (
            (uName === 'carlos26' || uName === 'cesar26' || uName === 'jesus26') ? 'erick26' : null
          );
          if (supId) {
            try {
              const supervisorUser = await this.getUserByUsername(supId, true);
              if (supervisorUser) {
                foundUser.supervisor_id = foundUser.supervisor_id || supervisorUser.username;
                foundUser.supervisor = foundUser.supervisor || supervisorUser.username;
                foundUser._supervisorUser = supervisorUser;

                const supDias = this.getDiasRestantes(supervisorUser);
                const isSupActive = (supervisorUser.bloqueado_por_mora !== true && supervisorUser.bloqueado_por_mora !== 'true') &&
                                    supDias.status !== 'suspendido' &&
                                    supDias.dias > 0;

                if (isSupActive) {
                  // El supervisor renovó / está al día: el agente queda habilitado automáticamente
                  foundUser.bloqueado_por_mora = false;
                  foundUser.fecha_vencimiento = supervisorUser.fecha_vencimiento || supervisorUser.fecha_corte;
                  foundUser.fecha_corte = supervisorUser.fecha_corte || supervisorUser.fecha_vencimiento;
                  foundUser.estado_suscripcion = supervisorUser.estado_suscripcion || 'activa';
                  foundUser.ciclo_actual = supervisorUser.ciclo_actual || 1;
                  foundUser.fecha_inicio_ciclo = supervisorUser.fecha_inicio_ciclo;

                  // Sincronizar en segundo plano si los datos del agente en Supabase estaban desfasados
                  if (typeof this.syncAgentVigenciaWithSupervisor === 'function') {
                    this.syncAgentVigenciaWithSupervisor(foundUser.username, supervisorUser).catch(e => console.warn(e));
                  }
                } else {
                  // Supervisor efectivamente suspendido por mora
                  foundUser.bloqueado_por_mora = true;
                  foundUser.estado_suscripcion = supervisorUser.estado_suscripcion || 'suspendida';
                }
              }
            } catch (supErr) {
              console.warn("⚠️ [getUserByUsername] Aviso sincronizando vigencia heredada del supervisor:", supErr);
            }
          }
        }
        // UNIFICAR FUENTE CANÓNICA DE FECHA EN EL USUARIO:
        const canonDate = this.getCanonicalVigenciaDate(foundUser);
        if (canonDate) {
          foundUser.fecha_vencimiento = canonDate;
          foundUser.fecha_corte = canonDate.includes('T') ? canonDate.split('T')[0] : canonDate;
        }

        // Si es el usuario en sesión activa, mantener sincronizado localStorage en tiempo real
        try {
          const curUser = this.getCurrentUser();
          if (curUser && (
            String(curUser.username || '').toLowerCase() === String(foundUser.username || '').toLowerCase() ||
            (curUser.documentNumber && foundUser.documentNumber && String(curUser.documentNumber).trim() === String(foundUser.documentNumber).trim())
          )) {
            this.setCurrentUser(foundUser);
          }
        } catch(e) {}
      }
      return foundUser;
    } catch (e) {
      console.warn("Error consultando usuario por username en Supabase:", e);
      return null;
    }
  },

  async getAllUsers() {
    const supabase = await initSupabase();
    let { data, error } = await supabase
      .from('users')
      .select('*');

    if (error) {
      console.error('Error de Supabase al cargar usuarios:', error);
      return [];
    }

    if (data && Array.isArray(data)) {
      data.forEach(u => {
        if (!u) return;
        const rLower = String(u.role || '').toLowerCase();
        const isAgent = rLower === 'agente de ruta' || rLower === 'agent' || rLower === 'agente' || rLower === 'cobrador';
        if (isAgent) {
          let supId = u.supervisor_id || u.supervisor || (
            (['carlos26', 'cesar26', 'jesus26'].includes(String(u.username || '').toLowerCase())) ? 'erick26' : null
          );
          if (supId) {
            const sLow = String(supId).toLowerCase().trim();
            const sup = data.find(s => s && (
              String(s.username || '').toLowerCase().trim() === sLow ||
              String(s.documentNumber || s.documento_firmante || '').trim() === sLow ||
              String(s.id || '').trim() === sLow
            ));
            if (sup) {
              u._supervisorUser = sup;
              u.supervisor_id = u.supervisor_id || sup.username;
              u.supervisor = u.supervisor || sup.username;
            }
          }
        }
      });
    }

    this.cachedUsers = data || [];
    return data || [];
  },

  async updateUserLastSignIn(username) {
    if (!username) return;
    try {
      const supabase = await initSupabase();
      const nowIso = new Date().toISOString();
      await supabase
        .from('users')
        .update({ 
          last_location_time: nowIso 
        })
        .eq('username', String(username).toLowerCase());
      console.log(`⏱️ [BulaPay DB] Último acceso registrado para '${username}': ${nowIso}`);
    } catch (e) {
      console.warn("Aviso actualizando fecha de último acceso en Supabase:", e);
    }
  },

  async getAllRoutes() {
    const supabase = await initSupabase();
    const { data, error } = await supabase
      .from('routes')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      console.error("Error al obtener todas las rutas de Supabase:", error);
      return [];
    }
    return data || [];
  },

  async deleteUser(username) {
    this.invalidateCache('users_');
    const supabase = await initSupabase();
    const { error } = await supabase
      .from('users')
      .delete()
      .eq('username', username.toLowerCase());
    if (error) {
      console.error(`Error al eliminar usuario "${username}" en Supabase:`, error);
      throw error;
    }
  },

  // CURRENT SESSION
  getCurrentUser() {
    try {
      const keys = [DB_KEYS.CURRENT_USER, 'bulapay_user', 'currentUser', 'credi_user'];
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        if (raw && raw !== 'null' && raw !== '{}' && raw !== 'undefined') {
          const u = JSON.parse(raw);
          if (u && (u.username || u.id || u.cedula || u.name)) {
            if (u.route_id && !u.routeId) u.routeId = u.route_id;
            if (u.routeId && !u.route_id) u.route_id = u.routeId;
            if (u.supervisor && !u.supervisor_id) u.supervisor_id = u.supervisor;
            if (u.supervisor_id && !u.supervisor) u.supervisor = u.supervisor_id;
            return u;
          }
        }
      }
      return null;
    } catch(e) {
      console.warn("Acceso a localStorage bloqueado en getCurrentUser:", e);
      return null;
    }
  },

  getSupervisorId() {
    const user = this.getCurrentUser();
    if (!user) return null;
    if (this.isAgentRole(user)) {
      return user.supervisor_id || user.supervisor || null;
    }
    return user.username || null;
  },

  async getActiveRouteIdForUser(user) {
    if (!user) return null;
    if (user.routeId || user.route_id) return user.routeId || user.route_id;
    const route = await this.getRouteForCurrentUser(true);
    return route ? route.id : null;
  },

  async getRouteForCurrentUser(forceRefresh = false) {
    const currentUser = this.getCurrentUser();
    if (!currentUser) return null;

    const now = Date.now();
    if (!forceRefresh && this._currentUserRouteCache && (now - (this._currentUserRouteCacheTime || 0) < 3000)) {
      return this._currentUserRouteCache;
    }

    try {
      const supabase = await initSupabase();
      let routeId = currentUser.routeId || currentUser.route_id;
      let route = null;

      // Función auxiliar de normalización (quita acentos, minúsculas, espacios)
      const norm = s => String(s || '').normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

      const cleanUser = norm(currentUser.username);
      const cleanName = norm(currentUser.name);
      const cleanCed = String(currentUser.documentNumber || currentUser.id || '').trim();
      const ownSupNorm = norm(currentUser.supervisor_id || currentUser.supervisor);

      // 0. Asignación solo por username exacto heredado cuando pertenece a erick26 (jamás por nombre común)
      if (!routeId && (!ownSupNorm || ownSupNorm === 'erick26')) {
        if (cleanUser === 'carlos26') {
          routeId = 'route_1790996024915';
        } else if (cleanUser === 'cesar26') {
          routeId = 'route_1791162272449';
        } else if (cleanUser === 'jesus26') {
          routeId = 'route_1791163029766';
        }
        if (routeId) {
          currentUser.routeId = routeId;
          currentUser.route_id = routeId;
        }
      }

      // 1. Si ya tiene routeId explícito, buscar la ruta directamente por ID en Supabase
      if (routeId && supabase) {
        const { data, error } = await supabase
          .from('routes')
          .select('*')
          .eq('id', routeId)
          .maybeSingle();
        if (!error && data) {
          if (!ownSupNorm || !data.supervisor_id || norm(data.supervisor_id) === ownSupNorm) {
            route = data;
          }
        }
      }

      // 2. Si no se encontró por ID directo, búsqueda acotada estrictamente al supervisor del agente
      if (!route && supabase) {
        let qRoutes = supabase.from('routes').select('*');
        if (currentUser.supervisor_id || currentUser.supervisor) {
          const rawSup = String(currentUser.supervisor_id || currentUser.supervisor).trim();
          qRoutes = qRoutes.eq('supervisor_id', rawSup);
        } else {
          // Sin supervisor_id conocido, filtrar por coincidencia exacta de agente
          qRoutes = qRoutes.or(`agentUsername.ilike.%${cleanUser}%,agent_id.eq."${cleanUser}"`);
        }
        const { data: scopedRoutes, error: errRoutes } = await qRoutes;
        if (!errRoutes && scopedRoutes && scopedRoutes.length > 0) {
          route = scopedRoutes.find(r => {
            if (!r) return false;
            if (routeId && String(r.id) === String(routeId)) return true;

            const rAgentUserNorm = norm(r.agentUsername);
            const rAgentNameNorm = norm(r.agentName);
            const rAgentIdNorm = norm(r.agent_id);

            if (r.agentUsername) {
              const uList = rAgentUserNorm.split(/[,;|\s]+/).filter(Boolean);
              if (cleanUser && uList.includes(cleanUser)) return true;
            }
            if (r.agent_id) {
              if (cleanUser && rAgentIdNorm === cleanUser) return true;
              if (cleanCed && rAgentIdNorm === cleanCed.toLowerCase()) return true;
            }
            if (r.agentName && cleanName && rAgentNameNorm === cleanName) {
              return true;
            }
            return false;
          });

          // B. Buscar en 'agentes_ruta' acotado por username exacto (y supervisor si aplica)
          if (!route && cleanUser) {
            try {
              let qAg = supabase.from('agentes_ruta').select('*').eq('username', cleanUser);
              if (currentUser.supervisor_id) {
                qAg = qAg.eq('supervisor_id', String(currentUser.supervisor_id).trim());
              }
              const { data: agData } = await qAg;
              if (agData && agData.length > 0) {
                const ag = agData[0];
                const matchedRutaId = ag.ruta_id || ag.route_id || ag.routeId;
                if (matchedRutaId) {
                  route = scopedRoutes.find(r => String(r.id) === String(matchedRutaId));
                }
              }
            } catch (eAg) {
              console.warn("Aviso consultando agentes_ruta:", eAg);
            }
          }

          // C. Solo si pertenece explícitamente a un supervisor conocido y aún no tiene ruta directa asignada
          if (!route && ownSupNorm) {
            route = scopedRoutes.find(r => {
              const rSup = norm(r.supervisor_id || r.supervisor);
              if (rSup !== ownSupNorm) return false;
              const uList = norm(r.agentUsername).split(/[,;|\s]+/).filter(Boolean);
              return uList.length === 0 || (cleanUser && uList.includes(cleanUser));
            }) || null;
          }
        }
      }

      // 2.5 Fallback inmediato solo para cuentas legacy exactas de erick26 si Supabase falló
      if (!route && routeId && (!ownSupNorm || ownSupNorm === 'erick26')) {
        if (String(routeId) === 'route_1790996024915' && cleanUser === 'carlos26') {
          route = { id: 'route_1790996024915', name: 'Sandiego', supervisor_id: 'erick26', agentUsername: 'carlos26', agentName: 'Carlo Mario Galindo', capital: 800000 };
        } else if (String(routeId) === 'route_1791162272449' && cleanUser === 'cesar26') {
          route = { id: 'route_1791162272449', name: 'varas blanca y la paz', supervisor_id: 'erick26', agentUsername: 'cesar26', agentName: 'Cesar baleta', capital: 800000 };
        } else if (String(routeId) === 'route_1791163029766' && cleanUser === 'jesus26') {
          route = { id: 'route_1791163029766', name: 'cuatecita Albania y hato nuevo', supervisor_id: 'erick26', agentUsername: 'jesus26', agentName: 'Jesús Alberto galindo', capital: 800000 };
        }
      }

      // 3. Fallback a caché local bulapay_routes SOLO filtrando por coincidencia real del usuario/supervisor
      if (!route) {
        const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
        if (localRoutes.length > 0) {
          route = localRoutes.find(r => {
            if (!r) return false;
            if (ownSupNorm && norm(r.supervisor_id || r.supervisor) !== ownSupNorm) return false;
            if (routeId && String(r.id) === String(routeId)) return true;
            const uList = norm(r.agentUsername).split(/[,;|\s]+/).filter(Boolean);
            if (cleanUser && uList.includes(cleanUser)) return true;
            return false;
          }) || null;
        }
      }

      // 4. Vincular y persistir de inmediato la ruta hallada al currentUser
      if (route) {
        currentUser.routeId = route.id;
        currentUser.route_id = route.id;
        if (route.supervisor_id && !currentUser.supervisor_id) {
          currentUser.supervisor_id = route.supervisor_id;
          currentUser.supervisor = route.supervisor_id;
        }
        this.setCurrentUser(currentUser);
        this._currentUserRouteCache = route;
        this._currentUserRouteCacheTime = now;
      }

      return route;
    } catch (e) {
      console.warn("Fallo al resolver ruta para usuario actual:", e);
      return this._currentUserRouteCache || null;
    }
  },

  async getAgentRecaudoHoyDirect(agentId, dateStr = null, routeId = null) {
    if (!agentId && !routeId) return 0;
    try {
      const cleanAgentId = agentId ? String(agentId).trim() : null;
      const cleanRouteId = routeId ? String(routeId).trim() : null;

      if (!dateStr) {
        this.invalidateCache('payments_');
        this.invalidateCache('routes_');
        this.invalidateCache('cartones_');
        this.invalidateCache('scope_');
      }

      let userObj = null;
      if (cleanAgentId) {
        try {
          userObj = await this.getUserByUsername(cleanAgentId);
        } catch (_) {}
      }

      const effectiveRouteId = cleanRouteId || (userObj && (userObj.routeId || userObj.route_id)) || null;
      const agentArg = userObj || (cleanAgentId ? { username: cleanAgentId, routeId: effectiveRouteId, route_id: effectiveRouteId } : null);

      // Fuente única y unificada de verdad: incluye el 100% de abonos individuales, pagos masivos,
      // entradas por renovación, liquidaciones por mora y descuentos retenidos de la jornada operativa actual.
      const cierreData = await this.getCierreCajaDataForRoute(effectiveRouteId, agentArg, dateStr || null);
      if (cierreData && cierreData.totalRecaudado !== undefined && cierreData.totalRecaudado !== null) {
        return Math.max(0, Math.round(Number(cierreData.totalRecaudado) || 0));
      }
      return 0;
    } catch (e) {
      console.error("❌ Excepción inesperada en getAgentRecaudoHoyDirect:", e);
      return 0;
    }
  },

    _reviewedLiquidationsSet: null,
    _reviewedLiquidationsOwner: null,

  _getLiquidacionesAtendidasStorageKey() {
    const scope = this.getSupervisorScope ? this.getSupervisorScope() : { supLower: '', userLower: '' };
    const owner = scope.supLower || scope.userLower || 'anon';
    return 'bulapay_liquidaciones_atendidas_' + owner;
  },

  getReviewedLiquidationsSetSync() {
    const storageKey = this._getLiquidacionesAtendidasStorageKey();
    if (this._reviewedLiquidationsSet && this._reviewedLiquidationsOwner === storageKey) {
      return this._reviewedLiquidationsSet;
    }
    this._reviewedLiquidationsSet = new Set();
    this._reviewedLiquidationsOwner = storageKey;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          arr.forEach(id => {
            if (id != null) this._reviewedLiquidationsSet.add(String(id).trim().toLowerCase());
          });
        }
      }
    } catch (_) {}
    return this._reviewedLiquidationsSet;
  },

  removeLiquidacionAtendidaSync(key) {
    if (!key) return;
    const cleanKey = String(key).trim().toLowerCase();
    const storageKey = this._getLiquidacionesAtendidasStorageKey();
    const set = this.getReviewedLiquidationsSetSync();
    set.delete(cleanKey);
    set.delete('carton_' + cleanKey);
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        let list = JSON.parse(raw);
        if (Array.isArray(list)) {
          list = list.filter(k => {
            const s = String(k).trim().toLowerCase();
            return s !== cleanKey && s !== ('carton_' + cleanKey);
          });
          localStorage.setItem(storageKey, JSON.stringify(list));
        }
      }
    } catch (_) {}
  },

  isLiquidacionAtendida(cartonId, numeroCarton = null) {
    const set = this.getReviewedLiquidationsSetSync();
    if (cartonId) {
      const idStr = String(cartonId).trim().toLowerCase();
      if (set.has(idStr)) return true;
    }
    if (numeroCarton != null) {
      const numStr = String(numeroCarton).trim().toLowerCase();
      if (set.has(numStr) || set.has('carton_' + numStr)) return true;
    }
    return false;
  },

  async marcarLiquidacionesAtendidas(cartonIds = [], agentUsername = null) {
    if (!Array.isArray(cartonIds) || cartonIds.length === 0) return;
    const scope = this.getSupervisorScope();
    const supId = scope.supId || this.getSupervisorId();
    const storageKey = this._getLiquidacionesAtendidasStorageKey();
    const set = this.getReviewedLiquidationsSetSync();
    let currentStorageList = [];
    try {
      currentStorageList = JSON.parse(localStorage.getItem(storageKey) || '[]');
    } catch (_) {
      currentStorageList = [];
    }

    cartonIds.forEach(id => {
      if (!id) return;
      const s = String(id).trim().toLowerCase();
      set.add(s);
      if (!currentStorageList.includes(s)) currentStorageList.push(s);
    });

    try {
      localStorage.setItem(storageKey, JSON.stringify(currentStorageList));
    } catch (_) {}

    // Persistir en Supabase: bulapay_notificaciones y estado supervisor_atendido en cartones (aislado por supervisor)
    try {
      const supabase = await initSupabase();
      if (supabase && (supId || scope.isMaster)) {
        const cleanAgent = agentUsername ? String(agentUsername).trim() : '';
        // Dirigir LIQUIDACION_REVISADA explícitamente al agente responsable (NUNCA al supervisor)
        if (cleanAgent) {
          const recordsToInsert = cartonIds.map(id => ({
            titulo: 'Liquidacion Atendida',
            mensaje: 'liq_atendida:' + String(id).trim().toLowerCase(),
            categoria: 'Liquidacion_Revisada',
            username: cleanAgent,
            target_username: cleanAgent,
            created_at: new Date().toISOString()
          }));
          try {
            let { error: insErr } = await supabase.from('bulapay_notificaciones').insert(recordsToInsert);
            if (insErr && String(insErr.message || '').toLowerCase().includes('target_username')) {
              const fallbackRecs = recordsToInsert.map(({ target_username, ...rest }) => rest);
              insErr = (await supabase.from('bulapay_notificaciones').insert(fallbackRecs)).error;
            }
            if (insErr) console.warn("Aviso al insertar liquidaciones atendidas:", insErr.message);
          } catch (eIns) {
            console.warn("Excepción al insertar liquidaciones atendidas:", eIns);
          }
        }

        for (const id of cartonIds) {
          const idStr = String(id || '').trim();
          if (!idStr) continue;
          const updateObj = { updated_at: new Date().toISOString() };
          try {
            let qId = supabase.from('cartones').update(updateObj).eq('id', idStr);
            if (!scope.isMaster && supId) qId = qId.eq('supervisor_id', supId);
            const { error: errUpdId } = await qId;
            if (errUpdId) console.warn("Aviso update cartón atendido por id:", errUpdId.message);
            if (!isNaN(Number(idStr)) && supId) {
              let qNum = supabase.from('cartones').update(updateObj).eq('numero_carton', Number(idStr));
              if (!scope.isMaster && supId) qNum = qNum.eq('supervisor_id', supId);
              const { error: errUpdNum } = await qNum;
              if (errUpdNum) console.warn("Aviso update cartón atendido por numero:", errUpdNum.message);
            }
          } catch (_) {}

          // Actualizar en localStorage solo para cartones del supervisor actual
          try {
            const rawLocal = localStorage.getItem('bulapay_cartones');
            if (rawLocal) {
              const localCartones = JSON.parse(rawLocal);
              if (Array.isArray(localCartones)) {
                let changed = false;
                localCartones.forEach(lc => {
                  if (!scope.isMaster && !this.recordBelongsToScope(lc, scope)) return;
                  const matchId = String(lc.id || '').trim().toLowerCase() === idStr.toLowerCase();
                  const matchNum = String(lc.numero_carton || lc.numeroCarton || '') === idStr;
                  if (matchId || matchNum) {
                    lc.supervisor_atendido = true;
                    changed = true;
                  }
                });
                if (changed) localStorage.setItem('bulapay_cartones', JSON.stringify(localCartones));
              }
            }
          } catch (_) {}
        }
      }
    } catch (eCloud) {
      console.warn("Aviso al guardar liquidaciones atendidas en Supabase:", eCloud);
    }

    // Notificar reactivamente a toda la interfaz
    window.dispatchEvent(new CustomEvent('bulapay:liquidaciones_atendidas', {
      detail: { cartonIds, agentUsername }
    }));
  },

  async getAgentPendingLiquidations(agentUsername, routeId = null) {
    try {
      const todayCards = (await this.getAgentLiquidatedCartonesToday(agentUsername, routeId)) || [];
      const historical = (await this.getAgentLiquidatedCartonesHistorical(agentUsername, routeId)) || [];
      const pendingHistorical = historical.filter(c => !c.isAtendido && !c.supervisor_atendido && !this.isLiquidacionAtendida(c.id, c.numeroCarton));

      const mergedMap = new Map();
      [...todayCards, ...pendingHistorical].forEach(c => {
        const key = String(c.id || c.numeroCarton || '').toLowerCase();
        if (key && !mergedMap.has(key)) {
          mergedMap.set(key, c);
        }
      });

      return Array.from(mergedMap.values()).filter(c => !c.isAtendido && !c.supervisor_atendido && !this.isLiquidacionAtendida(c.id, c.numeroCarton));
    } catch (e) {
      console.error("Error al obtener liquidaciones pendientes:", e);
      return [];
    }
  },

  // Purga toda campana fantasma: marca como atendidos todos los cartones historicos
  // (anteriores al turno de hoy) para que el contador arranque en 0 limpio.
  async purgeLegacyBellNotifications() {
    try {
      const supabase = await initSupabase();
      const scope = this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) return;
      const storageKey = this._getLiquidacionesAtendidasStorageKey();
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayStr = today.toISOString().split('T')[0];

      if (supabase) {
        let qOld = supabase
          .from('cartones')
          .select('id, numero_carton, supervisor_id, route_id, agent_id')
          .in('estado', ['liquidado', 'liquidado_exitoso', 'liquidado_perdida', 'liquidado_mora', 'liquidado_renovacion', 'renovado', 'RENOVADO', 'cerrado', 'pagado'])
          .lt('updated_at', todayStr + 'T00:00:00.000Z');
        if (!scope.isMaster && scope.supId) {
          qOld = qOld.eq('supervisor_id', scope.supId);
        }
        const { data: oldCartones } = await qOld;

        const scopedOld = (oldCartones || []).filter(c => scope.isMaster || this.recordBelongsToScope(c, scope));
        if (scopedOld.length > 0) {
          const ids = scopedOld.map(c => c.id).filter(Boolean);
          const nums = scopedOld.map(c => String(c.numero_carton || '')).filter(Boolean);
          const allKeys = [...ids, ...nums].map(x => String(x).trim().toLowerCase()).filter(Boolean);

          const set = this.getReviewedLiquidationsSetSync();
          allKeys.forEach(k => set.add(k));

          try {
            const raw = localStorage.getItem(storageKey);
            const cur = raw ? JSON.parse(raw) : [];
            const merged = Array.from(new Set([...cur, ...allKeys]));
            localStorage.setItem(storageKey, JSON.stringify(merged));
          } catch (_) {}

          console.log('[BulaPay] Purga completada: ' + allKeys.length + ' notificaciones historicas limpiadas.');
        }
      }
    } catch (err) {
      console.warn('[BulaPay] Aviso en purgeLegacyBellNotifications:', err.message);
    }
  },

  async syncCloudLiquidacionesAtendidas() {
    try {
      const supabase = await initSupabase();
      const scope = this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) return;
      const storageKey = this._getLiquidacionesAtendidasStorageKey();

      // Recolectar los usernames permitidos para el supervisor actual (incluyendo sus agentes de ruta)
      const allowedTargets = new Set();
      if (scope.supLower) allowedTargets.add(scope.supLower);
      if (scope.userLower) allowedTargets.add(scope.userLower);
      if (!scope.isMaster) {
        try {
          const [supRoutes, supUsers] = await Promise.all([
            this.getRoutes().catch(() => []),
            this.getUsers().catch(() => [])
          ]);
          (supRoutes || []).forEach(r => {
            if (r && r.agentUsername) {
              String(r.agentUsername).split(/[,;|\s]+/).forEach(u => {
                if (u.trim()) allowedTargets.add(u.trim().toLowerCase());
              });
            }
          });
          (supUsers || []).forEach(u => {
            if (u && u.username) allowedTargets.add(String(u.username).trim().toLowerCase());
          });
        } catch (_) {}
      }

      const { data } = await supabase.from('bulapay_notificaciones')
        .select('mensaje, target_username, username')
        .eq('categoria', 'Liquidacion_Revisada');
      if (Array.isArray(data)) {
        const set = this.getReviewedLiquidationsSetSync();
        let currentStorageList = [];
        try {
          currentStorageList = JSON.parse(localStorage.getItem(storageKey) || '[]');
        } catch (_) {}
        data.forEach(item => {
          const tUser = String(item.target_username || '').trim().toLowerCase();
          const uUser = String(item.username || '').trim().toLowerCase();
          if (!scope.isMaster && allowedTargets.size > 0) {
            const matchesScope = (tUser && allowedTargets.has(tUser)) || (uUser && allowedTargets.has(uUser));
            if (!matchesScope) return;
          }
          const msg = String(item.mensaje || '');
          if (msg.startsWith('liq_atendida:')) {
            const cId = msg.replace('liq_atendida:', '').trim().toLowerCase();
            if (cId) {
              set.add(cId);
              if (!currentStorageList.includes(cId)) currentStorageList.push(cId);
            }
          }
        });
        localStorage.setItem(storageKey, JSON.stringify(currentStorageList));
      }
    } catch (_) {}
  },

  // Conteo en tiempo real y estricto desde la tabla 'clients' de Supabase
  // para los agentes de ruta (Jesús Alberto, Carlo Mario, Cesar, etc.)
  async getAgentPendingClientsCount(agentUsername, routeId = null) {
    try {
      const supabase = await initSupabase();
      if (!supabase) return 0;

      const self = (this && typeof this.getCachedUsers === 'function') ? this : (window.BulaPayDB || db);
      let users = [];
      try {
        if (self && typeof self.getCachedUsers === 'function') {
          users = await self.getCachedUsers();
        } else if (self && typeof self.getUsers === 'function') {
          users = await self.getUsers();
        }
      } catch (_) {}

      const cleanUser = String(agentUsername || '').trim().toLowerCase();
      const matchedUser = (users || []).find(u => {
        const uName = String(u.username || '').trim().toLowerCase();
        const uId = String(u.id || '').trim().toLowerCase();
        return (cleanUser && (uName === cleanUser || uId === cleanUser));
      });

      let effectiveRouteId = routeId || matchedUser?.routeId || matchedUser?.route_id || null;
      let effectiveUsername = matchedUser?.username || agentUsername;
      const scope = this.getSupervisorScope();
      const supId = matchedUser?.supervisor_id || matchedUser?.supervisor || scope.supId;

      if (!effectiveRouteId && !effectiveUsername) return 0;

      // Consulta estricta y aislada por supervisor a la tabla 'clients' en Supabase
      let query = supabase
        .from('clients')
        .select('cedula, outstanding, totalDebt, risk, routeId, agent_id, supervisor_id');

      if (!scope.isMaster && supId) {
        query = query.eq('supervisor_id', supId);
      }
      if (effectiveRouteId && effectiveUsername) {
        query = query.or(`routeId.eq.${effectiveRouteId},agent_id.eq.${effectiveUsername}`);
      } else if (effectiveRouteId) {
        query = query.eq('routeId', effectiveRouteId);
      } else if (effectiveUsername) {
        query = query.eq('agent_id', effectiveUsername);
      }

      const { data, error } = await query;
      if (error) {
        console.warn("Aviso al consultar clientes en Supabase para campana:", error);
        const allClients = await this.getClients();
        const pending = (allClients || []).filter(c => {
          if (!scope.isMaster && !this.recordBelongsToScope(c, scope)) return false;
          const cRoute = c.routeId || c.route_id;
          const cAgent = String(c.agent_id || c.agentId || '').trim().toLowerCase();
          const matchesRoute = effectiveRouteId && String(cRoute) === String(effectiveRouteId);
          const matchesAgent = effectiveUsername && cAgent === String(effectiveUsername).toLowerCase();
          if (!matchesRoute && !matchesAgent) return false;
          return Number(c.outstanding || 0) > 0 || String(c.risk || '').toLowerCase() === 'rojo';
        });
        return pending.length;
      }

      if (Array.isArray(data)) {
        const pendingCount = data.filter(c => {
          if (!scope.isMaster && supId && c.supervisor_id && String(c.supervisor_id).trim().toLowerCase() !== String(supId).trim().toLowerCase()) {
            return false;
          }
          const out = Number(c.outstanding || 0);
          const isMora = String(c.risk || '').trim().toLowerCase() === 'rojo';
          return out > 0 || isMora;
        }).length;
        return pendingCount;
      }

      return 0;
    } catch (e) {
      console.warn("Aviso en getAgentPendingClientsCount:", e);
      return 0;
    }
  },

  async getAgentUnreadLiquidationsCount(agentUsername, routeId = null) {
    try {
      const cards = await this.getAgentPendingLiquidations(agentUsername, routeId);
      return (cards || []).filter(c => !c.isAtendido).length;
    } catch (e) {
      console.warn("Aviso en getAgentUnreadLiquidationsCount:", e);
      return 0;
    }
  },

  // Notificación de liquidación / retanqueo al supervisor en tiempo real
  async notificarLiquidacionSupervisor({ agentId, agentName, routeId, routeName, clientName, clientId, amountLiquidated, newCartonNumber, cartonId, type }) {
    try {
      const supabase = await initSupabase();
      const now = new Date();
      const stringId = 'notif_liq_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const isRenov = type === 'Renovacion' || String(type).toLowerCase().includes('renov');
      const isMora = type === 'Mora' || String(type).toLowerCase().includes('mora');
      const isVencido = type === 'Vencimiento' || String(type).toLowerCase().includes('venc');

      let titulo = '✅ Liquidación de Cartón';
      if (isRenov) titulo = '🔄 Nuevo Retanqueo / Renovación';
      else if (isMora) titulo = '🔴 Liquidación por Mora / Castigo';
      else if (isVencido) titulo = '⏳ Liquidación por Vencimiento';

      const motivoStr = isRenov ? 'Renovación' : (isMora ? 'Mora / Castigo' : (isVencido ? 'Vencimiento' : 'Pago Exitoso 100%'));
      const mensaje = `Agente ${agentName || agentId} liquidó $${Number(amountLiquidated || 0).toLocaleString('es-CO')} del cliente ${clientName || clientId} (Motivo: ${motivoStr})${newCartonNumber ? ' [Nuevo Cartón #' + newCartonNumber + ']' : ''}.`;

      // Activar campana: eliminar de las atendidas para que figure estrictamente como NO LEÍDA
      if (cartonId) this.removeLiquidacionAtendidaSync(cartonId);
      if (newCartonNumber) this.removeLiquidacionAtendidaSync(newCartonNumber);

      // Resolver supervisor_id propietario para aislamiento multi-supervisor de alertas
      let supId = null;
      try {
        if (routeId && typeof this.getRouteById === 'function') {
          const rObj = await this.getRouteById(routeId);
          supId = rObj?.supervisor_id || rObj?.supervisor || null;
        }
        if (!supId && typeof this.getSupervisorIdForUser === 'function') {
          const curU = this.getCurrentUser();
          if (curU) supId = await this.getSupervisorIdForUser(curU);
        }
        if (!supId) supId = this.getSupervisorId();
      } catch (_) {}

      // 1. Persistir en Supabase bulapay_notificaciones
      if (supabase) {
        try {
          const notifPayload = {
            id: stringId,
            titulo: titulo,
            mensaje: mensaje,
            categoria: 'Liquidacion_Campo',
            prioridad: 'Alta',
            target_username: supId || null,
            username: supId || agentId || null,
            created_at: now.toISOString()
          };
          let { error: insErr } = await supabase.from('bulapay_notificaciones').insert([notifPayload]);
          if (insErr && String(insErr.message || '').toLowerCase().includes('target_username')) {
            const { target_username, ...fallbackPayload } = notifPayload;
            insErr = (await supabase.from('bulapay_notificaciones').insert([fallbackPayload])).error;
          }
          if (insErr) console.warn("Aviso al insertar notificación de liquidación en Supabase:", insErr.message);
        } catch (eIns) {
          console.warn("Excepción al insertar notificación de liquidación:", eIns);
        }
      }

      // 2. BroadcastChannel para sincronización inmediata entre pestañas/dispositivos
      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({
          type: 'carton-liquidado-renovado',
          notifId: stringId,
          supervisorId: supId || null,
          agentId,
          agentName: agentName || agentId,
          routeId,
          routeName,
          clientName: clientName || clientId,
          clientId,
          amountLiquidated: Number(amountLiquidated || 0),
          newCartonNumber: newCartonNumber || null,
          cartonId: cartonId || null,
          liquidationType: type,
          isRenov,
          isMora,
          isVencido,
          titulo,
          mensaje,
          timestamp: now.toISOString()
        });
      } catch (_) {}

      // 3. Evento reactivo en la ventana actual
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bulapay:alerta_supervisor', {
          detail: {
            notifId: stringId,
            supervisorId: supId || null,
            titulo,
            mensaje,
            agentId,
            agentName: agentName || agentId,
            routeId,
            routeName,
            clientName: clientName || clientId,
            clientId,
            amountLiquidated: Number(amountLiquidated || 0),
            newCartonNumber: newCartonNumber || null,
            cartonId: cartonId || null,
            liquidationType: type,
            isRenov,
            isMora,
            isVencido
          }
        }));

        window.dispatchEvent(new CustomEvent('bulapay:carton_liquidated', {
          detail: {
            supervisorId: supId || null,
            titulo,
            mensaje,
            agentId,
            agentName: agentName || agentId,
            routeId,
            routeName,
            clientName: clientName || clientId,
            clientId,
            amountLiquidated: Number(amountLiquidated || 0),
            newCartonNumber: newCartonNumber || null,
            cartonId: cartonId || null,
            liquidationType: type,
            isRenov,
            isMora,
            isVencido
          }
        }));
      }
    } catch (eNotif) {
      console.warn("Aviso en notificarLiquidacionSupervisor:", eNotif);
    }
  },

  // Notificación de cierre de jornada al supervisor en tiempo real
  async notificarCierreJornadaSupervisor({ routeId, routeName, agentId, agentName, totalRecaudado, totalEntregar }) {
    try {
      const supabase = await initSupabase();
      const now = new Date();
      const stringId = 'notif_cls_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const titulo = '🏁 Cierre de Jornada de Ruta';
      const mensaje = `Agente ${agentName || agentId} realizó el cierre de jornada en la ruta ${routeName || routeId}. Total Recaudado: $${Number(totalRecaudado || 0).toLocaleString('es-CO')}.`;

      let supId = null;
      try {
        if (routeId && typeof this.getRouteById === 'function') {
          const rObj = await this.getRouteById(routeId);
          supId = rObj?.supervisor_id || rObj?.supervisor || null;
        }
        if (!supId && typeof this.getSupervisorIdForUser === 'function') {
          const curU = this.getCurrentUser();
          if (curU) supId = await this.getSupervisorIdForUser(curU);
        }
        if (!supId) supId = this.getSupervisorId();
      } catch (_) {}

      if (supabase) {
        try {
          const notifPayload = {
            id: stringId,
            titulo: titulo,
            mensaje: mensaje,
            categoria: 'Cierre_Jornada',
            prioridad: 'Alta',
            target_username: supId || null,
            username: supId || agentId || null,
            created_at: now.toISOString()
          };
          let { error: insErr } = await supabase.from('bulapay_notificaciones').insert([notifPayload]);
          if (insErr && String(insErr.message || '').toLowerCase().includes('target_username')) {
            const { target_username, ...fallbackPayload } = notifPayload;
            insErr = (await supabase.from('bulapay_notificaciones').insert([fallbackPayload])).error;
          }
          if (insErr) console.warn("Aviso al insertar notificación de cierre en Supabase:", insErr.message);
        } catch (eIns) {
          console.warn("Excepción al insertar notificación de cierre:", eIns);
        }
      }

      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({
          type: 'cierre-jornada-campo',
          notifId: stringId,
          supervisorId: supId || null,
          titulo,
          mensaje,
          routeId,
          routeName,
          agentId,
          agentName: agentName || agentId,
          totalRecaudado: Number(totalRecaudado || 0),
          totalEntregar: Number(totalEntregar || 0),
          timestamp: now.toISOString()
        });
      } catch (_) {}

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bulapay:alerta_supervisor', {
          detail: {
            notifId: stringId,
            supervisorId: supId || null,
            titulo,
            mensaje,
            routeId,
            agentId,
            agentName: agentName || agentId,
            routeName,
            totalRecaudado: Number(totalRecaudado || 0),
            isCierre: true
          }
        }));
      }
    } catch (eNotif) {
      console.warn("Aviso en notificarCierreJornadaSupervisor:", eNotif);
    }
  },

  async getAgentLiquidatedCartonesToday(agentUsername, routeId = null) {
    if (!agentUsername && !routeId) return [];
    try {
      const self = (this && typeof this.getCachedUsers === 'function') ? this : (window.BulaPayDB || db);
      const supabase = await initSupabase();
      let allUsers = [];
      if (self && typeof self.getCachedUsers === 'function') {
        allUsers = await self.getCachedUsers();
      } else if (typeof db !== 'undefined' && typeof db.getCachedUsers === 'function') {
        allUsers = await db.getCachedUsers();
      } else if (self && typeof self.getUsers === 'function') {
        allUsers = await self.getUsers();
      } else if (typeof db !== 'undefined' && typeof db.getUsers === 'function') {
        allUsers = await db.getUsers();
      } else {
        try {
          allUsers = JSON.parse(localStorage.getItem('bulapay_users') || '[]');
        } catch(e) {
          allUsers = [];
        }
      }
      const cleanUser = agentUsername ? String(agentUsername).trim().toLowerCase() : '';
      const agentUser = (allUsers || []).find(u => 
        String(u.username || '').toLowerCase() === cleanUser ||
        String(u.id || '').toLowerCase() === cleanUser
      );

      const targetRouteId = routeId || agentUser?.routeId || agentUser?.route_id || null;
      const targetAgentId = agentUser?.id || agentUsername;
      const targetAgentUsername = agentUser?.username || agentUsername;
      const targetAgentUserLower = String(targetAgentUsername || '').trim().toLowerCase();
      const targetAgentIdLower = String(targetAgentId || '').trim().toLowerCase();
      const targetAgentNameLower = agentUser?.name ? String(agentUser.name).trim().toLowerCase() : '';
      const targetRouteIdStr = targetRouteId ? String(targetRouteId).trim() : '';

      // Obtener ventana estricta de la jornada operativa actual de la ruta/agente (respeta horario y cierres de jornada)
      const shiftWindow = await this.getRouteOperationalShiftWindow(targetRouteIdStr || null, null, targetAgentUsername);
      const hasMidShiftClosure = Boolean(
        shiftWindow.fechaUltimoCierre &&
        shiftWindow.effectiveStart.getTime() > shiftWindow.shiftStart.getTime()
      );

      // Verificador estricto de timestamp dentro de la jornada operativa actual [effectiveStart, shiftEnd)
      const isDateInOperationalShift = (rawVal) => {
        if (!rawVal) return false;
        if (rawVal instanceof Date) {
          if (isNaN(rawVal.getTime())) return false;
          const ms = rawVal.getTime();
          return ms >= shiftWindow.effectiveStart.getTime() && ms < shiftWindow.shiftEnd.getTime();
        }
        const s = String(rawVal).trim();
        if (!s) return false;
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
          // Si hubo un cierre de jornada manual hoy, una fecha sin hora (YYYY-MM-DD) no puede garantizar ser posterior al cierre
          if (hasMidShiftClosure) return false;
          return s === shiftWindow.shiftDateStr;
        }
        const d = new Date(s);
        if (isNaN(d.getTime())) return false;
        const ms = d.getTime();
        return ms >= shiftWindow.effectiveStart.getTime() && ms < shiftWindow.shiftEnd.getTime();
      };

      // 1. Consultar cartones en Supabase (aislado por supervisor actual)
      const scope = self.getSupervisorScope ? self.getSupervisorScope() : this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) return [];
      const supId = agentUser?.supervisor_id || agentUser?.supervisor || scope.supId;

      let cartones = [];
      try {
        let q = supabase.from('cartones').select('*');
        if (!scope.isMaster && supId) {
          q = q.eq('supervisor_id', supId);
        }
        if (targetRouteIdStr && targetAgentUsername) {
          q = q.or(`route_id.eq.${targetRouteIdStr},agent_id.eq.${targetAgentUsername},agent_id.eq.${targetAgentId}`);
        } else if (targetRouteIdStr) {
          q = q.eq('route_id', targetRouteIdStr);
        } else if (targetAgentUsername) {
          q = q.or(`agent_id.eq.${targetAgentUsername},agent_id.eq.${targetAgentId}`);
        }

        const { data, error } = await q;
        if (!error && data) {
          cartones = data;
        } else if (error) {
          console.warn("Aviso en consulta filtrada de cartones, usando getCartones:", error?.message);
          cartones = (await self.getCartones(true)) || [];
        }
      } catch (eQ) {
        console.warn("Aviso al consultar cartones por agente:", eQ?.message);
        try {
          cartones = (await self.getCartones(true)) || [];
        } catch(e) {}
      }

      if (!cartones || cartones.length === 0) {
        try {
          const localCartones = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
          cartones = localCartones.filter(lc => scope.isMaster || self.recordBelongsToScope(lc, scope));
        } catch(e) {}
      }

      // Función estricta de pertenencia del cartón al agente/supervisor consultado
      const cartonBelongsToAgent = (c) => {
        if (!c) return false;
        if (!scope.isMaster && !self.recordBelongsToScope(c, scope)) return false;
        const cRoute = String(c.route_id || c.ruta_id || c.routeId || '').trim();
        const cAgent = String(c.agent_id || c.agent_username || c.agentId || '').trim().toLowerCase();

        if (targetAgentUserLower) {
          if (cAgent) {
            return cAgent === targetAgentUserLower ||
                   (targetAgentIdLower && cAgent === targetAgentIdLower) ||
                   (targetAgentNameLower && cAgent === targetAgentNameLower);
          }
          if (targetRouteIdStr && cRoute) {
            return cRoute === targetRouteIdStr;
          }
          return false;
        }
        if (targetRouteIdStr) {
          return cRoute === targetRouteIdStr;
        }
        return scope.isMaster || self.recordBelongsToScope(c, scope);
      };

      // 2. Consultar pagos para verificar cierres/renovaciones reales ocurridas en esta misma jornada operativa
      let allPayments = [];
      try {
        if (typeof this.getPayments === 'function') {
          allPayments = await this.getPayments();
        } else {
          const { data: pData } = await supabase.from('payments').select('*');
          if (pData) allPayments = pData;
        }
      } catch (ePay) {
        allPayments = [];
      }

      // Pre-identificar eventos reales de la jornada operativa actual:
      // A) Nuevos cartones abiertos por renovación HOY (en esta jornada operativa) por cada cliente
      const newRenewalCartonsTodayByCedula = new Map();
      (cartones || []).forEach(c => {
        if (!c || !cartonBelongsToAgent(c)) return;
        const rawEst = String(c.estado || c.status || '').trim().toLowerCase();
        const rollover = Math.round(Number(c.saldo_anterior || c.rollover_amount || 0));
        const isNewRenovCarton = (rawEst === 'activo_por_renovacion' || rawEst === 'activo por renovacion' || rollover > 0);
        if (!isNewRenovCarton) return;

        // Un cartón nuevo de renovación debe haberse CREADO/ABIERTO estrictamente en la jornada operativa actual
        const openedInShift = isDateInOperationalShift(c.created_at) || isDateInOperationalShift(c.fecha_apertura) || isDateInOperationalShift(c.fecha_inicio);
        if (!openedInShift) return;

        const ced = String(c.cliente_id || c.client_id || c.cedula || '').trim();
        if (!ced) return;
        if (!newRenewalCartonsTodayByCedula.has(ced)) {
          newRenewalCartonsTodayByCedula.set(ced, []);
        }
        newRenewalCartonsTodayByCedula.get(ced).push(c);
      });

      // B) Pagos reales registrados en la jornada operativa actual (separando renovaciones reales vs pagos normales/masivos)
      const renewalPayCartonIdsToday = new Set();
      const renewalPayCedulasToday = new Set();
      const realPayoffCartonIdsToday = new Set();
      const realPayoffCedulasToday = new Set();

      (allPayments || []).forEach(p => {
        if (!p) return;
        const rawId = String(p.id || '').trim();
        if (rawId.startsWith('pay_init_') || rawId.startsWith('pend_')) return;

        const amount = Number(p.amount || 0);
        if (amount <= 0) return;

        const pStatus = String(p.status || '').trim().toUpperCase();
        if (pStatus === 'NO PAGO' || pStatus === 'PENDIENTE' || pStatus === 'LIQUIDADO_MORA' || pStatus.includes('CANCEL') || pStatus.includes('RECHAZ')) return;

        // Exigir que el pago haya sido creado/registrado en la jornada operativa actual
        const paidInShift = p.created_at
          ? isDateInOperationalShift(p.created_at)
          : (isDateInOperationalShift(p.fecha_pago) || isDateInOperationalShift(p.fecha) || isDateInOperationalShift(p.date));
        if (!paidInShift) return;

        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const isMassPay = p.is_mass_payment === true || p.is_mass_payment === 'true' || pStatus.includes('MASIVO');
        const instNum = Number(p.installmentNumber || 0);
        const pCartonId = p.carton_id ? String(p.carton_id).trim().toLowerCase() : null;
        const pCedula = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();

        const isGenuineRenovPayment =
          !isMassPay &&
          !rawId.startsWith('pay_liq_') &&
          (rawId.startsWith('pay_renov_') || instNum === 999 || (pType === 'renovacion' && (instNum === 999 || instNum === 0)));

        if (isGenuineRenovPayment) {
          if (pCartonId) renewalPayCartonIdsToday.add(pCartonId);
          if (pCedula) renewalPayCedulasToday.add(pCedula);
        } else {
          if (pCartonId) realPayoffCartonIdsToday.add(pCartonId);
          if (pCedula) realPayoffCedulasToday.add(pCedula);
        }
      });

      // 3. Mapear clientes para obtener nombre y datos de contacto
      let allClients = [];
      if (self && typeof self.getClients === 'function') {
        allClients = await self.getClients();
      } else if (typeof db !== 'undefined' && typeof db.getClients === 'function') {
        allClients = await db.getClients();
      } else {
        try {
          allClients = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
        } catch(e) {
          allClients = [];
        }
      }
      const clientMap = new Map();
      (allClients || []).forEach(cl => {
        const cCed = String(cl.cedula || '').trim();
        if (cCed) clientMap.set(cCed, cl);
      });

      // 4. Filtrar estrictamente cartones que pertenecen al agente y fueron CERRADOS o RENOVADOS en la jornada operativa actual
      const candidateList = [];
      const seenCartonIds = new Set();

      (cartones || []).forEach(c => {
        if (!c) return;
        const cId = String(c.id || `${c.cliente_id}_${c.numero_carton}_${c.updated_at}`).trim();
        const cIdLower = cId.toLowerCase();
        if (seenCartonIds.has(cIdLower)) return;

        if (!cartonBelongsToAgent(c)) return;

        const rawEstado = String(c.estado || c.status || '').trim().toLowerCase();
        const rawReason = String(c.liquidation_reason || c.motivo || c.motivo_liquidacion || '').trim().toLowerCase();

        // REGLA CRÍTICA 1: Excluir rotundamente cualquier cartón ACTIVO ('activo' o 'activo_por_renovacion').
        // Un cartón 'activo_por_renovacion' que hoy recibe un pago normal o pago masivo actualiza su updated_at,
        // pero SIGUE ACTIVO y jamás debe aparecer como cartón liquidado ni como renovación hoy.
        if (!rawEstado || rawEstado === 'activo' || rawEstado === 'activo_por_renovacion' || rawEstado.startsWith('activo')) {
          return;
        }

        // Clasificar estado real de cierre
        // 1. ROJO: En Mora / Lista Negra (Cualquier cartón cerrado/liquidado con saldo sin cobrar o por pérdida/mora)
        const currentOutstanding = Number(c.outstanding ?? c.saldo_pendiente ?? c.saldo_restante ?? 0);
        const hasUnpaidLoss = currentOutstanding > 0 && (
          rawEstado.includes('liquid') || 
          rawEstado.includes('cerr') || 
          rawEstado.includes('venc') || 
          rawEstado.includes('mora') || 
          rawEstado.includes('perd') ||
          rawReason.includes('mora') ||
          rawReason.includes('perd') ||
          rawReason.includes('venc')
        );

        const isMora = hasUnpaidLoss ||
                       rawEstado === 'liquidado_perdida' ||
                       rawEstado === 'liquidado_mora' ||
                       rawEstado === 'castigado' ||
                       rawEstado === 'lista negra' ||
                       rawEstado.includes('perdida') ||
                       rawEstado.includes('mora') ||
                       rawEstado.includes('castig') ||
                       rawEstado.includes('negra') ||
                       rawReason.includes('mora') ||
                       rawReason.includes('perdida') ||
                       rawReason.includes('castigo') ||
                       rawReason.includes('incobrable') ||
                       rawReason.includes('negra');

        // 2. AZUL: Renovación (Retanqueo)
        // NOTA CRÍTICA: NUNCA usar saldo_anterior / rollover_amount para clasificar un cartón como cerrado por renovación,
        // porque saldo_anterior pertenece al cartón nuevo cuando se abrió, no al motivo de cierre cuando termina de pagarse.
        const isRenovacion = !isMora && (
          rawEstado === 'renovado' ||
          rawEstado === 'liquidado_renovacion' ||
          rawEstado === 'liquidado_por_renovacion' ||
          rawEstado.includes('renov') ||
          rawReason.includes('renov') ||
          rawReason.includes('retanqueo')
        ) && !rawReason.includes('exitoso');

        // 3. VERDE: Exitoso (Pago natural o masivo completo)
        const isExitoso = !isMora && !isRenovacion && (
          rawEstado === 'liquidado' ||
          rawEstado === 'liquidado_exitoso' ||
          rawEstado === 'liquidado_pagado' ||
          rawEstado === 'liquidado_retraso' ||
          rawEstado === 'pagado' ||
          rawEstado === 'cerrado' ||
          rawReason.includes('exitoso') ||
          rawReason.includes('pago')
        );

        if (!isMora && !isRenovacion && !isExitoso) return;

        // REGLA CRÍTICA 2: Si no es liquidación por mora, el cartón DEBE tener saldo pendiente <= 0 para estar realmente cerrado
        if (!isMora && currentOutstanding > 0) return;

        // REGLA CRÍTICA 3: Verificación estricta de fecha dentro de la jornada operativa actual
        const rawCloseDate = c.fecha_cierre || c.closed_at || c.fecha_liquidacion || null;
        if (rawCloseDate) {
          // Si existe fecha_cierre explícita, manda sobre updated_at: si fecha_cierre es de un día/jornada anterior, descartar
          if (!isDateInOperationalShift(rawCloseDate)) return;
        } else {
          // Si no tiene fecha_cierre explícita, updated_at debe pertenecer estrictamente a la jornada operativa actual
          if (!isDateInOperationalShift(c.updated_at)) return;
        }

        const cedStr = String(c.cliente_id || c.client_id || c.cedula || '').trim();

        // REGLA CRÍTICA 4: Verificación anti-fantasmas para Renovaciones
        // Para que un cartón figure como Renovación (🔵) en la jornada actual, debe haberse ejecutado una renovación REAL
        // en esta misma jornada (nuevo cartón activo_por_renovacion creado hoy para el cliente o pago pay_renov_ hoy para este cartón).
        // Si el cliente hoy solo tuvo pagos normales o pagos masivos sobre su cartón activo, se descarta cualquier registro antiguo.
        if (isRenovacion) {
          const hasDirectRenovPayToday = renewalPayCartonIdsToday.has(cIdLower);
          const hasNewRenovCartonToday = cedStr && newRenewalCartonsTodayByCedula.has(cedStr);
          const hasClientRenovPayToday = cedStr && renewalPayCedulasToday.has(cedStr);

          if (!hasDirectRenovPayToday && !hasNewRenovCartonToday && !hasClientRenovPayToday) {
            return;
          }

          // Si el cliente tuvo un nuevo cartón de renovación creado hoy, el cartón cerrado debe ser anterior o igual al nuevo cartón
          if (hasNewRenovCartonToday && !hasDirectRenovPayToday) {
            const newCartons = newRenewalCartonsTodayByCedula.get(cedStr) || [];
            const isSameAsNew = newCartons.some(nc => String(nc.id || '').trim().toLowerCase() === cIdLower);
            if (isSameAsNew) return;
          }
        }

        // REGLA CRÍTICA 5: Verificación anti-fantasmas para Liquidaciones Exitosas sin fecha_cierre
        if (isExitoso && !rawCloseDate) {
          const hasPayoffToday = realPayoffCartonIdsToday.has(cIdLower) || (cedStr && realPayoffCedulasToday.has(cedStr));
          if (!hasPayoffToday) return;
        }

        let category = 'green';
        let categoryLabel = 'Exitoso';
        let categoryColor = '#10b981';
        let categoryBg = 'rgba(16, 185, 129, 0.12)';
        let categoryBorder = '#10b981';
        let categoryIcon = '🟢';
        let explanation = 'El cliente pagó la totalidad del crédito de forma natural.';

        if (isMora) {
          category = 'red';
          categoryLabel = 'En Mora / Lista Negra';
          categoryColor = '#ef4444';
          categoryBg = 'rgba(239, 68, 68, 0.12)';
          categoryBorder = '#ef4444';
          categoryIcon = '🔴';
          explanation = 'El cartón fue liquidado por castigo, incobrable o enviado a lista negra.';
        } else if (isRenovacion) {
          category = 'blue';
          categoryLabel = 'Renovación';
          categoryColor = '#3b82f6';
          categoryBg = 'rgba(59, 130, 246, 0.12)';
          categoryBorder = '#3b82f6';
          categoryIcon = '🔵';
          explanation = 'El cliente canceló el saldo anterior usando un nuevo crédito (Retanqueo).';
        }

        const clientObj = clientMap.get(cedStr) || {};
        const clientName = clientObj.name || clientObj.nombre || c.client_name || c.cliente_nombre || (cedStr ? `Cliente C.C. ${cedStr}` : 'Cliente Sin Nombre');

        const cartonStartStr = c.fecha_apertura || c.fecha_inicio || c.created_at;
        let cartonDueDateStr = c.fecha_vencimiento || c.fechaVencimiento || null;
        if (!cartonDueDateStr && cartonStartStr) {
          try {
            const vInfo = self.calculateCartonVencimiento ? self.calculateCartonVencimiento(c) : null;
            if (vInfo && (vInfo.fechaLimiteGabelaStr || vInfo.fechaFinPlazoStr)) {
              cartonDueDateStr = vInfo.fechaLimiteGabelaStr || vInfo.fechaFinPlazoStr;
            } else {
              const sDate = self.parseLocalCartonDate ? self.parseLocalCartonDate(cartonStartStr) : new Date(cartonStartStr);
              if (!isNaN(sDate.getTime())) {
                const totInst = Number(c.installments_count || c.installmentsCount || 30);
                let dCount = 0;
                let cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate(), 12, 0, 0);
                while (dCount < totInst) {
                  cur.setDate(cur.getDate() + 1);
                  if (cur.getDay() !== 0) dCount++;
                }
                cur.setDate(cur.getDate() + 5); // +5 días de gracia / gabela
                cartonDueDateStr = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
              }
            }
          } catch (_) {}
        }

        seenCartonIds.add(cIdLower);
        candidateList.push({
          ...c,
          _cIdLower: cIdLower,
          _hasDirectRenovPayToday: renewalPayCartonIdsToday.has(cIdLower),
          clientName,
          cedula: cedStr,
          numeroCarton: c.numero_carton || c.numeroCarton || 'S/N',
          montoPrestado: Number(c.monto_prestado || c.amount || clientObj.amount || 0),
          totalDeuda: Number(c.total_debt || c.totalDebt || clientObj.totalDebt || (Number(c.monto_prestado || c.amount || clientObj.amount || 0) * 1.2)),
          saldoPendiente: Number(c.outstanding || c.saldo_pendiente || c.saldo_restante || clientObj.outstanding || 0),
          moraLossAmount: Number(c.outstanding || c.saldo_pendiente || c.saldo_restante || clientObj.outstanding || 0),
          fecha_vencimiento: cartonDueDateStr,
          fechaVencimiento: cartonDueDateStr,
          category,
          categoryLabel,
          categoryColor,
          categoryBg,
          categoryBorder,
          categoryIcon,
          explanation,
          fecha_cierre: rawCloseDate || c.fecha_cierre || c.fecha_liquidacion || null,
          fecha_liquidacion: rawCloseDate || c.fecha_cierre || c.fecha_liquidacion || null,
          fechaLiquidacion: rawCloseDate || c.fecha_cierre || c.fecha_liquidacion || c.updated_at || new Date().toISOString()
        });
      });

      // 5. Deduplicación final anti-fantasmas por cliente en Renovaciones:
      // Si un cliente tiene múltiples cartones históricos con estado 'RENOVADO' cuyo updated_at fue tocado en masa,
      // solo permitir la cantidad real de renovaciones ejecutadas en esta jornada para ese cliente (priorizando coincidencia exacta por carton_id o el cartón más reciente).
      const renewalsByCedula = new Map();
      const nonRenewals = [];

      candidateList.forEach(item => {
        if (item.category === 'blue' && item.cedula) {
          if (!renewalsByCedula.has(item.cedula)) {
            renewalsByCedula.set(item.cedula, []);
          }
          renewalsByCedula.get(item.cedula).push(item);
        } else {
          nonRenewals.push(item);
        }
      });

      const verifiedRenewals = [];
      renewalsByCedula.forEach((items, ced) => {
        const newCartonsTodayCount = (newRenewalCartonsTodayByCedula.get(ced) || []).length;
        const directMatched = items.filter(it => it._hasDirectRenovPayToday);
        const remainingItems = items.filter(it => !it._hasDirectRenovPayToday);

        verifiedRenewals.push(...directMatched);

        const needed = Math.max(0, newCartonsTodayCount - directMatched.length);
        if (needed > 0 && remainingItems.length > 0) {
          remainingItems.sort((a, b) => {
            const tA = new Date(a.fecha_cierre || a.created_at || a.fecha_apertura || a.updated_at || 0).getTime();
            const tB = new Date(b.fecha_cierre || b.created_at || b.fecha_apertura || b.updated_at || 0).getTime();
            if (tB !== tA) return tB - tA;
            return Number(b.numeroCarton || 0) - Number(a.numeroCarton || 0);
          });
          verifiedRenewals.push(...remainingItems.slice(0, needed));
        } else if (directMatched.length === 0 && items.length > 0) {
          items.sort((a, b) => {
            const tA = new Date(a.fecha_cierre || a.created_at || a.fecha_apertura || a.updated_at || 0).getTime();
            const tB = new Date(b.fecha_cierre || b.created_at || b.fecha_apertura || b.updated_at || 0).getTime();
            if (tB !== tA) return tB - tA;
            return Number(b.numeroCarton || 0) - Number(a.numeroCarton || 0);
          });
          const maxAllowed = Math.max(1, newCartonsTodayCount);
          verifiedRenewals.push(...items.slice(0, maxAllowed));
        }
      });

      const liquidatedList = [...nonRenewals, ...verifiedRenewals].map(item => {
        const cleanItem = { ...item };
        delete cleanItem._cIdLower;
        delete cleanItem._hasDirectRenovPayToday;
        cleanItem.isAtendido = Boolean(
          cleanItem.supervisor_atendido || 
          self.isLiquidacionAtendida(cleanItem.id, cleanItem.numeroCarton)
        );
        return cleanItem;
      });

      liquidatedList.sort((a, b) => {
        const tA = new Date(a.fechaLiquidacion || 0).getTime();
        const tB = new Date(b.fechaLiquidacion || 0).getTime();
        return tB - tA;
      });

      return liquidatedList;
    } catch (e) {
      console.error("Error al obtener cartones liquidados hoy:", e);
      return [];
    }
  },

  async getAgentLiquidatedCartonesHistorical(agentUsername, routeId = null, filterOptions = {}) {
    try {
      const self = (this && typeof this.getCachedUsers === 'function') ? this : (window.BulaPayDB || db);
      const supabase = await initSupabase();
      let allUsers = [];
      if (self && typeof self.getCachedUsers === 'function') {
        allUsers = await self.getCachedUsers();
      } else {
        try {
          allUsers = JSON.parse(localStorage.getItem('bulapay_users') || '[]');
        } catch(e) {
          allUsers = [];
        }
      }
      const cleanUser = agentUsername ? String(agentUsername).trim().toLowerCase() : '';
      const agentUser = cleanUser ? (allUsers || []).find(u => 
        (u.username && String(u.username).trim().toLowerCase() === cleanUser) ||
        (u.id && String(u.id).trim().toLowerCase() === cleanUser) ||
        (u.name && String(u.name).trim().toLowerCase() === cleanUser)
      ) : null;

      const scope = self.getSupervisorScope ? self.getSupervisorScope() : this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) return [];
      const supId = agentUser?.supervisor_id || agentUser?.supervisor || scope.supId;

      let targetRouteId = (routeId && routeId !== 'undefined' && routeId !== 'null') ? String(routeId).trim() : (agentUser?.routeId || agentUser?.route_id || null);
      if (!targetRouteId && cleanUser) {
        try {
          const routes = (self && typeof self.getRoutes === 'function') ? await self.getRoutes() : [];
          const matchingRoute = routes.find(r => 
            (cleanUser && r.agentUsername && String(r.agentUsername).toLowerCase() === cleanUser) ||
            (agentUser?.name && r.agentName && String(r.agentName).toLowerCase() === String(agentUser.name).toLowerCase())
          );
          if (matchingRoute) targetRouteId = matchingRoute.id;
        } catch (_) {}
      }

      const targetAgentId = agentUser?.id || (cleanUser ? agentUsername : null);
      const targetAgentUsername = agentUser?.username || (cleanUser ? agentUsername : null);
      const targetAgentUserLower = targetAgentUsername ? String(targetAgentUsername).trim().toLowerCase() : '';
      const targetAgentIdLower = targetAgentId ? String(targetAgentId).trim().toLowerCase() : '';
      const targetAgentNameLower = agentUser?.name ? String(agentUser.name).trim().toLowerCase() : '';
      const targetRouteIdStr = targetRouteId ? String(targetRouteId).trim() : '';

      // 1. Consultar cartones del supervisor actual (Supabase + cache local aislada)
      let cartones = [];
      try {
        let q = supabase.from('cartones').select('*');
        if (!scope.isMaster && supId) {
          q = q.eq('supervisor_id', supId);
        }
        const { data: allData, error } = await q;
        if (!error && Array.isArray(allData)) {
          cartones = allData.filter(ct => scope.isMaster || self.recordBelongsToScope(ct, scope));
        } else {
          const localList = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
          cartones = localList.filter(ct => scope.isMaster || self.recordBelongsToScope(ct, scope));
        }
      } catch (eQ) {
        try {
          const localList = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
          cartones = localList.filter(ct => scope.isMaster || self.recordBelongsToScope(ct, scope));
        } catch (_) {}
      }

      // Fusionar cualquier cartón del mismo supervisor registrado en caché local
      try {
        const localList = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
        if (Array.isArray(localList) && localList.length > 0) {
          const mapId = new Set(cartones.map(ct => String(ct.id || ct.numero_carton || '').toLowerCase()));
          localList.forEach(loc => {
            if (!scope.isMaster && !self.recordBelongsToScope(loc, scope)) return;
            const locKey = String(loc.id || loc.numero_carton || '').toLowerCase();
            if (locKey && !mapId.has(locKey)) {
              cartones.push(loc);
              mapId.add(locKey);
            }
          });
        }
      } catch (_) {}

      // 2. Clientes aislados para nombres y asociación de agente/ruta
      let clients = [];
      try {
        clients = (self && typeof self.getClients === 'function') ? await self.getClients() : [];
      } catch(_) {
        clients = [];
      }
      const clientMap = new Map();
      (clients || []).forEach(cl => {
        const ced = String(cl.cedula || cl.cliente_id || '').trim();
        if (ced) clientMap.set(ced, cl);
      });

      const candidateList = [];
      (cartones || []).forEach(c => {
        if (!c) return;
        if (!scope.isMaster && !self.recordBelongsToScope(c, scope)) return;
        const rawEstado = String(c.estado || c.status || '').trim().toLowerCase();
        const rawReason = String(c.liquidation_reason || c.motivo || c.motivo_liquidacion || '').trim().toLowerCase();

        // Excluir activos
        if (!rawEstado || rawEstado === 'activo' || rawEstado === 'activo_por_renovacion' || rawEstado.startsWith('activo')) {
          return;
        }

        // Filtro estricto de pertenencia al agente o ruta (incluyendo coincidencia por cliente)
        if (targetAgentUserLower || targetRouteIdStr) {
          const cRoute = String(c.route_id || c.ruta_id || c.routeId || '').trim();
          const cAgent = String(c.agent_id || c.agent_username || c.agentId || '').trim().toLowerCase();
          const cCed = String(c.cliente_id || c.client_id || c.cedula || '').trim();
          const clientObj = clientMap.get(cCed);
          const clRoute = String(clientObj?.routeId || clientObj?.route_id || '').trim();
          const clAgent = String(clientObj?.agent_id || clientObj?.agentUsername || clientObj?.agentId || '').trim().toLowerCase();

          const matchesAgent = targetAgentUserLower && (
            cAgent === targetAgentUserLower ||
            (targetAgentIdLower && cAgent === targetAgentIdLower) ||
            (targetAgentNameLower && cAgent === targetAgentNameLower) ||
            clAgent === targetAgentUserLower ||
            (targetAgentIdLower && clAgent === targetAgentIdLower)
          );
          const matchesRoute = targetRouteIdStr && (
            cRoute === targetRouteIdStr || clRoute === targetRouteIdStr
          );

          if (!matchesAgent && !matchesRoute) {
            return;
          }
        }

        const currentOutstanding = Number(c.outstanding ?? c.saldo_pendiente ?? c.saldo_restante ?? 0);
        const hasUnpaidLoss = currentOutstanding > 0 && (
          rawEstado.includes('liquid') || 
          rawEstado.includes('cerr') || 
          rawEstado.includes('venc') || 
          rawEstado.includes('mora') || 
          rawEstado.includes('perd') ||
          rawReason.includes('mora') ||
          rawReason.includes('perd') ||
          rawReason.includes('venc')
        );

        const isMora = hasUnpaidLoss ||
                       rawEstado === 'liquidado_perdida' ||
                       rawEstado === 'liquidado_mora' ||
                       rawEstado === 'castigado' ||
                       rawEstado === 'lista negra' ||
                       rawEstado.includes('perdida') ||
                       rawEstado.includes('mora') ||
                       rawEstado.includes('castig') ||
                       rawEstado.includes('negra') ||
                       rawReason.includes('mora') ||
                       rawReason.includes('perdida') ||
                       rawReason.includes('castigo') ||
                       rawReason.includes('incobrable') ||
                       rawReason.includes('negra');

        const isRenovacion = !isMora && (
          rawEstado === 'renovado' ||
          rawEstado === 'liquidado_renovacion' ||
          rawEstado === 'liquidado_por_renovacion' ||
          rawEstado.includes('renov') ||
          rawReason.includes('renov') ||
          rawReason.includes('retanqueo')
        ) && !rawReason.includes('exitoso');

        const isExitoso = !isMora && !isRenovacion && (
          rawEstado === 'liquidado' ||
          rawEstado === 'liquidado_exitoso' ||
          rawEstado === 'liquidado_pagado' ||
          rawEstado === 'liquidado_retraso' ||
          rawEstado === 'pagado' ||
          rawEstado === 'cerrado' ||
          rawReason.includes('exitoso') ||
          rawReason.includes('pago')
        );

        if (!isMora && !isRenovacion && !isExitoso) return;

        if (!isMora && currentOutstanding > 0) return;

        let category = 'green';
        let categoryLabel = 'Exitoso';
        let categoryColor = '#10b981';
        let categoryBg = 'rgba(16, 185, 129, 0.12)';
        let categoryBorder = '#10b981';
        let categoryIcon = '🟢';
        let explanation = 'El cliente pagó la totalidad del crédito de forma natural.';

        if (isMora) {
          category = 'red';
          categoryLabel = 'En Mora / Lista Negra';
          categoryColor = '#ef4444';
          categoryBg = 'rgba(239, 68, 68, 0.12)';
          categoryBorder = '#ef4444';
          categoryIcon = '🔴';
          explanation = 'El cartón fue liquidado por castigo, incobrable o enviado a lista negra.';
        } else if (isRenovacion) {
          category = 'blue';
          categoryLabel = 'Renovación';
          categoryColor = '#3b82f6';
          categoryBg = 'rgba(59, 130, 246, 0.12)';
          categoryBorder = '#3b82f6';
          categoryIcon = '🔵';
          explanation = 'El cliente canceló el saldo anterior usando un nuevo crédito (Retanqueo).';
        }

        const cedStr = String(c.cliente_id || c.client_id || c.cedula || '').trim();
        const clientObj = clientMap.get(cedStr) || {};
        const clientName = clientObj.name || clientObj.nombre || c.client_name || c.cliente_nombre || (cedStr ? 'Cliente C.C. ' + cedStr : 'Cliente Sin Nombre');
        const rawCloseDate = c.fecha_cierre || c.fecha_liquidacion || c.closed_at || c.updated_at || c.created_at || new Date().toISOString();

        const cartonStartStr = c.fecha_apertura || c.fecha_inicio || c.created_at;
        let cartonDueDateStr = c.fecha_vencimiento || c.fechaVencimiento || null;
        if (!cartonDueDateStr && cartonStartStr) {
          try {
            const vInfo = self.calculateCartonVencimiento ? self.calculateCartonVencimiento(c) : null;
            if (vInfo && (vInfo.fechaLimiteGabelaStr || vInfo.fechaFinPlazoStr)) {
              cartonDueDateStr = vInfo.fechaLimiteGabelaStr || vInfo.fechaFinPlazoStr;
            } else {
              const sDate = self.parseLocalCartonDate ? self.parseLocalCartonDate(cartonStartStr) : new Date(cartonStartStr);
              if (!isNaN(sDate.getTime())) {
                const totInst = Number(c.installments_count || c.installmentsCount || 30);
                let dCount = 0;
                let cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate(), 12, 0, 0);
                while (dCount < totInst) {
                  cur.setDate(cur.getDate() + 1);
                  if (cur.getDay() !== 0) dCount++;
                }
                cur.setDate(cur.getDate() + 5); // +5 días de gracia / gabela
                cartonDueDateStr = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
              }
            }
          } catch (_) {}
        }

        candidateList.push({
          ...c,
          clientName,
          cedula: cedStr,
          numeroCarton: c.numero_carton || c.numeroCarton || 'S/N',
          montoPrestado: Number(c.monto_prestado || c.amount || clientObj.amount || 0),
          totalDeuda: Number(c.total_debt || c.totalDebt || clientObj.totalDebt || (Number(c.monto_prestado || c.amount || clientObj.amount || 0) * 1.2)),
          saldoPendiente: Number(c.outstanding || c.saldo_pendiente || c.saldo_restante || clientObj.outstanding || 0),
          moraLossAmount: Number(c.outstanding || c.saldo_pendiente || c.saldo_restante || clientObj.outstanding || 0),
          fecha_vencimiento: cartonDueDateStr,
          fechaVencimiento: cartonDueDateStr,
          category,
          categoryLabel,
          categoryColor,
          categoryBg,
          categoryBorder,
          categoryIcon,
          explanation,
          fecha_cierre: rawCloseDate || c.fecha_cierre || c.fecha_liquidacion || null,
          fecha_liquidacion: rawCloseDate || c.fecha_cierre || c.fecha_liquidacion || null,
          fechaLiquidacion: rawCloseDate,
          isAtendido: Boolean(
            c.supervisor_atendido ||
            self.isLiquidacionAtendida(c.id, c.numero_carton || c.numeroCarton)
          )
        });
      });

      // Orden cronológico descendente por defecto
      candidateList.sort((a, b) => {
        const tA = new Date(a.fechaLiquidacion || 0).getTime();
        const tB = new Date(b.fechaLiquidacion || 0).getTime();
        return tB - tA;
      });

      return candidateList;
    } catch(err) {
      console.error("Error al obtener histórico de liquidaciones:", err);
      return [];
    }
  },

  async getSupervisorIdForUser(user) {
    if (!user) return null;
    if (this.isSupervisorRole(user) || this.isIndependentRole(user)) {
      return user.username || null;
    }
    if (user.supervisor) return user.supervisor;
    if (user.supervisor_id) return user.supervisor_id;

    try {
      const supabase = await initSupabase();
      const { data } = await supabase
        .from('users')
        .select('*')
        .eq('username', user.username || user.id)
        .maybeSingle();

      if (data) {
        const sup = data.supervisor || data.supervisor_id;
        if (sup) {
          user.supervisor = sup;
          user.supervisor_id = sup;
          this.setCurrentUser(user);
          return sup;
        }
      }

      // Intentar resolver desde la ruta asignada si aún no hay supervisor_id en users
      const rId = user.routeId || user.route_id;
      if (rId) {
        const { data: rData } = await supabase
          .from('routes')
          .select('supervisor_id')
          .eq('id', rId)
          .maybeSingle();
        if (rData && rData.supervisor_id) {
          user.supervisor = rData.supervisor_id;
          user.supervisor_id = rData.supervisor_id;
          this.setCurrentUser(user);
          return rData.supervisor_id;
        }
      }
    } catch (e) {
      console.warn("Fallo al resolver supervisor_id para el usuario:", e);
    }
    return this.getSupervisorId();
  },

  setCurrentUser(user) {
    if (!user) {
      localStorage.removeItem(DB_KEYS.CURRENT_USER);
      localStorage.removeItem('bulapay_user');
      localStorage.removeItem('currentUser');
      return;
    }
    // Normalizar identificadores de ruta y supervisor
    if (user.route_id && !user.routeId) user.routeId = user.route_id;
    if (user.routeId && !user.route_id) user.route_id = user.routeId;
    if (user.supervisor && !user.supervisor_id) user.supervisor_id = user.supervisor;
    if (user.supervisor_id && !user.supervisor) user.supervisor = user.supervisor_id;

    const userJson = JSON.stringify(user);
    localStorage.setItem(DB_KEYS.CURRENT_USER, userJson);
    localStorage.setItem('bulapay_user', userJson);
    localStorage.setItem('currentUser', userJson);
  },

  logout() {
    // 1. Limpieza total de claves de usuario, caché operativa y tema en localStorage y sessionStorage
    const purgeKeys = [
      DB_KEYS.CURRENT_USER, 'bulapay_user', 'currentUser', 'credi_user',
      'crediRole', 'credi_superadmin_active', 'credi_supervisor_active', 'credi_agent_active',
      'bulapay_routes', 'bulapay_clients', 'bulapay_cartones', 'bulapay_payments',
      'bulapay_cierres_jornada', 'bulapay_capital_autorizado_uso', 'bulapay_liquidaciones_atendidas',
      'bulapay_active_route', 'bulapay_capital_injections', 'bulapay_caja_movimientos',
      'bulapay_users', 'credi_read_notif_ids', 'bulapay_blacklist_last_update',
      'bulapay_cuentas', 'bulapay_whatsapp_recaudo'
    ];
    purgeKeys.forEach(k => {
      try { localStorage.removeItem(k); } catch(e) {}
      try { sessionStorage.removeItem(k); } catch(e) {}
    });
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('bulapay_liquidaciones_atendidas_')) {
          localStorage.removeItem(k);
        }
      });
    } catch(e) {}

    // 2. Limpieza total de memorias volátiles de BulaPayDB
    this.invalidateCache();
    this._memCache = {};
    this._currentUserRouteCache = null;
    this._currentUserRouteCacheTime = 0;
    this._reviewedLiquidationsSet = null;
    this._reviewedLiquidationsOwner = null;
    this.cachedUsers = null;
    this._cachedUsersOwner = null;

    // 3. Resetear módulos de interfaz
    if (window.agentModule) {
      try {
        window.agentModule.currentClient = null;
        window.agentModule.activeCarton = null;
        window.agentModule.currentCashReportData = null;
      } catch(e) {}
    }
    if (window.supervisorModule) {
      try {
        window.supervisorModule.cachedUsers = null;
        window.supervisorModule._allArchivedJornadas = [];
        window.supervisorModule.cajaGlobalCacheData = null;
        window.supervisorModule.selectedCajaRouteId = '';
        window.supervisorModule.selectedAuditAgentUsername = null;
        window.supervisorModule.currentAuditAgentId = null;
        window.supervisorModule.currentLiqAgentUsername = null;
        window.supervisorModule.currentLiqRouteId = null;
      } catch(e) {}
    }
  },

  // ROUTES (Aislado estrictamente por supervisor)
  async getRoutes(forceRefresh = false) {
    const currentUser = this.getCurrentUser();
    if (!currentUser) return [];
    const isMaster = this.isMasterUser(currentUser);
    const isAgent = this.isAgentRole(currentUser);
    const supId = await this.getSupervisorIdForUser(currentUser);
    const cacheKey = `routes_${isMaster ? 'master' : (supId || currentUser.username || 'none')}_${currentUser.role || ''}`;
    if (forceRefresh) this.invalidateCache('routes_');

    return await this._getCachedOrFetch(cacheKey, 3000, async () => {
      const supabase = await initSupabase();
      let routes = [];

      if (isMaster) {
        const { data, error } = await supabase.from('routes').select('*');
        if (!error && data) routes = data;
      } else if (!isAgent) {
        // Supervisor, Comercio o Agente Independiente: consultar estrictamente sus rutas por supervisor_id
        if (!supId) return [];
        const supClean = String(supId).trim();
        const supLow = supClean.toLowerCase();
        const supFilter = supLow !== supClean
          ? `supervisor_id.eq."${supClean.replace(/"/g, '')}",supervisor_id.eq."${supLow.replace(/"/g, '')}"`
          : null;

        let q = supabase.from('routes').select('*');
        q = supFilter ? q.or(supFilter) : q.eq('supervisor_id', supClean);
        const { data, error } = await q;
        if (!error && data) {
          routes = data.filter(r => r && String(r.supervisor_id || '').trim().toLowerCase() === supLow);
        }
      } else {
        // Agente de Ruta: consultar únicamente rutas de su supervisor / ruta asignada
        const uName = String(currentUser.username || '').trim();
        const uNameLow = uName.toLowerCase();
        const ownRouteId = currentUser.routeId || currentUser.route_id || null;
        const supClean = supId ? String(supId).trim() : null;
        const supLow = supClean ? supClean.toLowerCase() : null;

        const clauses = [];
        if (supClean) clauses.push(`supervisor_id.eq."${supClean.replace(/"/g, '')}"`);
        if (ownRouteId) clauses.push(`id.eq."${String(ownRouteId).replace(/"/g, '')}"`);
        if (uName) clauses.push(`agentUsername.ilike.%${uName}%`);
        if (clauses.length === 0) return [];

        const { data, error } = await supabase.from('routes').select('*').or(clauses.join(','));
        if (!error && data) {
          routes = data.filter(r => {
            if (!r) return false;
            if (supLow && String(r.supervisor_id || '').trim().toLowerCase() === supLow) return true;
            if (ownRouteId && String(r.id) === String(ownRouteId)) return true;
            if (uNameLow && r.agentUsername) {
              const uList = String(r.agentUsername).toLowerCase().split(/[,;|\s]+/).filter(Boolean);
              if (uList.includes(uNameLow)) return true;
            }
            return false;
          });
        }
      }

      const dedupedRoutes = [];
      const seenRouteIds = new Set();
      (routes || []).forEach(r => {
        if (!r) return;
        const rKey = r.id != null && String(r.id).trim() !== ''
          ? String(r.id).trim().toLowerCase()
          : `name::${String(r.name || '').trim().toLowerCase()}`;
        if (seenRouteIds.has(rKey)) return;
        seenRouteIds.add(rKey);
        dedupedRoutes.push(r);
      });

      return dedupedRoutes;
    });
  },

  async getRouteById(id, forceRefresh = false) {
    if (!id) return null;
    const routes = await this.getRoutes(forceRefresh);
    const cached = (routes || []).find(r => String(r.id) === String(id));
    if (cached) return cached;

    const currentUser = this.getCurrentUser();
    if (!currentUser) return null;
    const isMaster = this.isMasterUser(currentUser);
    const supId = await this.getSupervisorIdForUser(currentUser);

    const supabase = await initSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('routes')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) {
      if (error) console.warn(`Aviso al consultar ruta por ID "${id}":`, error);
      return null;
    }
    if (isMaster) return data;
    const dataSup = String(data.supervisor_id || '').trim().toLowerCase();
    const mySup = String(supId || '').trim().toLowerCase();
    const myUser = String(currentUser.username || '').trim().toLowerCase();
    if (mySup && dataSup === mySup) return data;
    if (String(currentUser.routeId || currentUser.route_id || '') === String(data.id)) return data;
    if (myUser && data.agentUsername && String(data.agentUsername).toLowerCase().split(/[,;|\s]+/).includes(myUser)) return data;
    return null;
  },

  async saveRoute(route) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const supId = (await this.getSupervisorIdForUser(currentUser)) || this.getSupervisorId();
    if (!supId) {
      throw new Error('Sesión de supervisor inválida. Por favor inicie sesión nuevamente.');
    }
    route.supervisor_id = supId;

    // Límite máximo de 3 rutas por supervisor
    const MAX_ROUTES_PER_SUPERVISOR = 3;
    const supLow = String(supId).trim().toLowerCase();
    let existingRoutes = [];
    try {
      const freshRoutes = await this.getRoutes(true);
      const seenOwnedIds = new Set();
      existingRoutes = (freshRoutes || []).filter(r => {
        if (!r) return false;
        const rSup = String(r.supervisor_id || r.supervisor || '').trim().toLowerCase();
        if (rSup && rSup !== supLow) return false;
        const rKey = r.id != null && String(r.id).trim() !== ''
          ? String(r.id).trim().toLowerCase()
          : `name::${String(r.name || '').trim().toLowerCase()}`;
        if (seenOwnedIds.has(rKey)) return false;
        seenOwnedIds.add(rKey);
        return true;
      });
    } catch (e) {
      console.warn("Aviso al verificar rutas existentes del supervisor:", e);
    }

    if (existingRoutes.length >= MAX_ROUTES_PER_SUPERVISOR) {
      throw new Error(
        `Has alcanzado el límite incluido de ${MAX_ROUTES_PER_SUPERVISOR} rutas por supervisor. Para habilitar más rutas, debes solicitar o pagar una ampliación de plan o cupo adicional.`
      );
    }
    
    // Heredar horas de apertura/cierre de rutas existentes del supervisor para mantener consistencia
    try {
      if (existingRoutes && existingRoutes.length > 0) {
        route.opening_time = existingRoutes[0].opening_time || '06:00';
        route.closing_time = existingRoutes[0].closing_time || '18:00';
      } else {
        route.opening_time = '06:00';
        route.closing_time = '18:00';
      }
    } catch (e) {
      console.warn("Error al heredar horario para nueva ruta:", e);
      route.opening_time = '06:00';
      route.closing_time = '18:00';
    }
    route.has_extension = false;

    // Migración de Ruta: ventana automática de 24h y capital en 0 (sin movimientos en capital_injections ni caja_movimientos)
    const isMigratedRoute = route.es_ruta_migrada === true || route.es_ruta_migrada === 'true';
    route.es_ruta_migrada = isMigratedRoute;
    route.capital_migrado_referencia = 0;
    route.migracion_expira_en = isMigratedRoute
      ? (route.migracion_expira_en || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString())
      : null;
    if (isMigratedRoute) {
      route.capital = 0;
    }

    // Preferencia de caja: si los descuentos iniciales (papelería/seguro/software) suman a la caja del supervisor o quedan como bono del cobrador
    route.incluir_descuentos_en_caja = !(route.incluir_descuentos_en_caja === false || route.incluir_descuentos_en_caja === 'false');

    const optionalRouteCols = ['es_ruta_migrada', 'capital_migrado_referencia', 'migracion_expira_en', 'incluir_descuentos_en_caja'];
    let routePayload = { ...route };
    let data = null;
    let error = null;
    for (let attempt = 0; attempt <= optionalRouteCols.length; attempt++) {
      const res = await supabase
        .from('routes')
        .insert([routePayload])
        .select();
      data = res.data;
      error = res.error;
      if (!error) break;
      const errMsg = String(error.message || '').toLowerCase();
      const missingCol =
        optionalRouteCols.find(col => (col in routePayload) && errMsg.includes(col.toLowerCase())) ||
        optionalRouteCols.find(col => (col in routePayload) && (error.code === 'PGRST204' || error.code === '42703'));
      if (!missingCol) break;
      console.warn(`Columna opcional "${missingCol}" aún no existe en routes; reintentando insert sin ella.`);
      delete routePayload[missingCol];
    }
    if (error) {
      console.error("Error al crear ruta en Supabase:", error);
      throw error;
    }
    this.invalidateCache('routes_');
    this.invalidateCache('scope_');

    const savedRoute = (data && data[0]) ? data[0] : routePayload;

    // AUTOMATIZACIÓN EN BACKEND / DB:
    // Al crear una nueva ruta logística normal (NO migrada), si el capital_asignado es mayor a 0,
    // el sistema realiza automáticamente un INSERT en la tabla capital_injections.
    const capitalAsignado = Number(savedRoute.capital || savedRoute.capital_asignado || route.capital || route.capital_asignado || 0);
    if (!isMigratedRoute && capitalAsignado > 0) {
      const injectionRecord = {
        id: 'inj_route_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        amount: capitalAsignado,
        supervisor_id: supId,
        agent_id: supId,
        route_id: savedRoute.id || route.id,
        routeId: savedRoute.id || route.id,
        notes: "Capital inicial asignado a la ruta",
        date: new Date().toISOString().split('T')[0],
        created_at: new Date().toISOString()
      };

      try {
        const { error: injErr } = await supabase
          .from('capital_injections')
          .insert([injectionRecord]);
        if (injErr) {
          console.error("Error al realizar el INSERT automático en capital_injections al crear ruta:", injErr);
        }
      } catch (e) {
        console.error("Excepción al realizar el INSERT automático en capital_injections:", e);
      }

      try {
        const currentLocal = JSON.parse(localStorage.getItem('bulapay_capital_injections') || '[]');
        currentLocal.push(injectionRecord);
        localStorage.setItem('bulapay_capital_injections', JSON.stringify(currentLocal));
      } catch (e) {
        console.warn("Error guardando capital_injection en localStorage:", e);
      }
    }

    return savedRoute;
  },

  _resolveRouteForMigrationCheck(record, routeOrMap = null) {
    if (!record) return null;
    const recRouteId = String(record.route_id || record.routeId || '').trim().toLowerCase();
    const recAgent = String(record.agent_id || record.agentId || record.agentUsername || '').trim().toLowerCase();

    const matchInList = (list) => {
      if (!Array.isArray(list) || list.length === 0) return null;
      if (recRouteId) {
        const byId = list.find(r => r && String(r.id || '').trim().toLowerCase() === recRouteId);
        if (byId) return byId;
      }
      if (recAgent) {
        const byAgent = list.find(r => {
          if (!r) return false;
          const rAg = String(r.agent_id || '').trim().toLowerCase();
          if (rAg && rAg === recAgent) return true;
          if (r.agentUsername) {
            const parts = String(r.agentUsername).toLowerCase().split(/[,;|\s]+/).filter(Boolean);
            if (parts.includes(recAgent)) return true;
          }
          return false;
        });
        if (byAgent) return byAgent;
      }
      return null;
    };

    if (routeOrMap) {
      if (routeOrMap instanceof Map) {
        if (recRouteId && routeOrMap.has(recRouteId)) return routeOrMap.get(recRouteId);
        if (recAgent && routeOrMap.has(recAgent)) return routeOrMap.get(recAgent);
        return matchInList(Array.from(routeOrMap.values()));
      }
      if (Array.isArray(routeOrMap)) {
        const found = matchInList(routeOrMap);
        if (found) return found;
      } else if (typeof routeOrMap === 'object') {
        const singleId = String(routeOrMap.id || '').trim().toLowerCase();
        if (!recRouteId || !singleId || recRouteId === singleId) {
          return routeOrMap;
        }
      }
    }

    if (Array.isArray(this.routesCache) && this.routesCache.length > 0) {
      return matchInList(this.routesCache);
    }
    return null;
  },

  _getRecordTimestampMs(rec) {
    if (!rec) return 0;
    const raw = rec.created_at || rec.fecha_apertura || rec.fecha_inicio || rec.fecha_pago || rec.fecha || rec.timestamp || rec.date;
    if (!raw) return 0;
    if (raw instanceof Date) return isNaN(raw.getTime()) ? 0 : raw.getTime();
    const s = String(raw).trim();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00-05:00`) : new Date(s);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  },

  isIndependentAgentUser(userObj = null) {
    const u = userObj || this.getCurrentUser();
    if (!u) return false;
    const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
    return roleLower === 'agente independiente' || roleLower === 'agente_independiente';
  },

  _getIndepMigrationStorageKey(userObj = null) {
    const u = userObj || this.getCurrentUser();
    const uname = String(u && u.username ? u.username : '').trim().toLowerCase();
    return uname ? `bulapay_indep_migration_${uname}` : 'bulapay_indep_migration_default';
  },

  getIndependentMigrationState(userObj = null, nowDate = new Date()) {
    const u = userObj || this.getCurrentUser();
    if (!u || !this.isIndependentAgentUser(u)) {
      return { es_ruta_migrada: false, migracion_iniciada_en: null, migracion_expira_en: null, isActive: false, remainingMs: 0 };
    }
    let esMigrada = u.es_ruta_migrada === true || u.es_ruta_migrada === 'true';
    let expiraEn = u.migracion_expira_en || null;
    let iniciadaEn = u.migracion_iniciada_en || null;

    if (!esMigrada || !expiraEn || !iniciadaEn) {
      try {
        const raw = localStorage.getItem(this._getIndepMigrationStorageKey(u));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.es_ruta_migrada === true || parsed.es_ruta_migrada === 'true') && parsed.migracion_expira_en) {
            esMigrada = true;
            if (!expiraEn) expiraEn = parsed.migracion_expira_en;
            if (!iniciadaEn && parsed.migracion_iniciada_en) iniciadaEn = parsed.migracion_iniciada_en;
          }
        }
      } catch (_) {}
    }

    if (!esMigrada || !expiraEn) {
      return { es_ruta_migrada: false, migracion_iniciada_en: null, migracion_expira_en: null, isActive: false, remainingMs: 0 };
    }
    const expMs = new Date(expiraEn).getTime();
    if (!iniciadaEn && !isNaN(expMs)) {
      iniciadaEn = new Date(expMs - 24 * 60 * 60 * 1000).toISOString();
    }
    const nowMs = (nowDate instanceof Date ? nowDate : new Date(nowDate)).getTime();
    const remainingMs = !isNaN(expMs) ? Math.max(0, expMs - nowMs) : 0;
    return {
      id: `indep_${String(u.username || '').trim().toLowerCase()}`,
      name: 'Mi Negocio (Independiente)',
      es_ruta_migrada: true,
      migracion_iniciada_en: iniciadaEn,
      migracion_expira_en: expiraEn,
      isActive: remainingMs > 0,
      remainingMs
    };
  },

  async activateIndependentMigrationWindow(userObj = null) {
    const u = userObj || this.getCurrentUser();
    if (!u || !u.username) throw new Error('Sesión de usuario no válida.');
    const nowMs = Date.now();
    const startedIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();

    // Persistir localmente de inmediato para respuesta instantánea
    try {
      localStorage.setItem(this._getIndepMigrationStorageKey(u), JSON.stringify({
        es_ruta_migrada: true,
        migracion_iniciada_en: startedIso,
        migracion_expira_en: expiresIso
      }));
      u.es_ruta_migrada = true;
      u.migracion_iniciada_en = startedIso;
      u.migracion_expira_en = expiresIso;
      if (typeof this.setCurrentUser === 'function') {
        this.setCurrentUser(u);
      }
    } catch (_) {}

    // Persistir en Supabase (tabla users: es_ruta_migrada + migracion_expira_en)
    try {
      const supabase = await initSupabase();
      if (supabase) {
        let { error } = await supabase
          .from('users')
          .update({ es_ruta_migrada: true, migracion_expira_en: expiresIso })
          .eq('username', u.username);
        if (error) {
          console.warn('Aviso guardando ventana de migración en users (Supabase):', error.message || error);
        }
      }
    } catch (eSup) {
      console.warn('Excepción guardando ventana de migración en users:', eSup);
    }

    this.invalidateCache('users_');
    return this.getIndependentMigrationState(u, new Date());
  },

  isMigratedPayment(p, routeOrMap = null) {
    if (!p) return false;
    if (p.es_pago_migrado === true || p.es_pago_migrado === 'true') return true;
    if (p.es_pago_migrado === false || p.es_pago_migrado === 'false') return false;
    const pId = String(p.id || '').trim().toLowerCase();
    if (pId.startsWith('pay_mig_')) return true;
    const st = String(p.status || '').trim().toLowerCase();
    if (st.includes('migrado')) return true;

    const pType = String(p.payment_type || '').trim().toLowerCase();
    const pNotes = String(p.notes || p.nota || '').trim().toLowerCase();
    const isMassOrMigratedRenov = (
      p.is_mass_payment === true ||
      p.is_mass_payment === 'true' ||
      st.includes('masivo') ||
      pType.includes('masivo') ||
      pNotes.includes('masivo')
    );
    if (isMassOrMigratedRenov) {
      const r = this._resolveRouteForMigrationCheck(p, routeOrMap);
      if (r && (r.es_ruta_migrada === true || r.es_ruta_migrada === 'true') && r.migracion_expira_en) {
        const expMs = new Date(r.migracion_expira_en).getTime();
        const recMs = this._getRecordTimestampMs(p);
        if (!isNaN(expMs) && recMs > 0 && recMs <= expMs) return true;
      }
      // Soporte para Agente Independiente SOLO dentro de la ventana [inicio, expira] de 24h (sin afectar pagos previos)
      const curUser = this.getCurrentUser();
      if (curUser && this.isIndependentAgentUser(curUser)) {
        const indepMig = this.getIndependentMigrationState(curUser);
        if (indepMig.es_ruta_migrada && indepMig.migracion_expira_en) {
          const recOwner = String(p.agent_id || p.agentId || p.supervisor_id || '').trim().toLowerCase();
          const curUname = String(curUser.username || '').trim().toLowerCase();
          if (!recOwner || recOwner === curUname) {
            const expMs = new Date(indepMig.migracion_expira_en).getTime();
            const startMs = indepMig.migracion_iniciada_en
              ? new Date(indepMig.migracion_iniciada_en).getTime()
              : (expMs - 24 * 60 * 60 * 1000);
            const recMs = this._getRecordTimestampMs(p);
            if (!isNaN(expMs) && !isNaN(startMs) && recMs >= startMs && recMs <= expMs) return true;
          }
        }
      }
    }
    return false;
  },

  isMigratedCredit(c, routeOrMap = null) {
    if (!c) return false;
    if (c.es_credito_migrado === true || c.es_credito_migrado === 'true') return true;
    if (c.es_credito_migrado === false || c.es_credito_migrado === 'false') return false;
    const r = this._resolveRouteForMigrationCheck(c, routeOrMap);
    if (r && (r.es_ruta_migrada === true || r.es_ruta_migrada === 'true') && r.migracion_expira_en) {
      const expMs = new Date(r.migracion_expira_en).getTime();
      const recMs = this._getRecordTimestampMs(c);
      if (!isNaN(expMs) && recMs > 0 && recMs <= expMs) return true;
    }
    // Soporte para Agente Independiente SOLO dentro de la ventana [inicio, expira] de 24h
    // (evita reclasificar créditos normales anteriores y sumar erróneamente su monto a Capital en Caja)
    const curUser = this.getCurrentUser();
    if (curUser && this.isIndependentAgentUser(curUser)) {
      const indepMig = this.getIndependentMigrationState(curUser);
      if (indepMig.es_ruta_migrada && indepMig.migracion_expira_en) {
        const recOwner = String(c.agent_id || c.agente_id || c.supervisor_id || '').trim().toLowerCase();
        const curUname = String(curUser.username || '').trim().toLowerCase();
        if (!recOwner || recOwner === curUname) {
          const expMs = new Date(indepMig.migracion_expira_en).getTime();
          const startMs = indepMig.migracion_iniciada_en
            ? new Date(indepMig.migracion_iniciada_en).getTime()
            : (expMs - 24 * 60 * 60 * 1000);
          const recMs = this._getRecordTimestampMs(c);
          if (!isNaN(expMs) && !isNaN(startMs) && recMs >= startMs && recMs <= expMs) return true;
        }
      }
    }
    return false;
  },

  isMigratedCashMovement(m, routeOrMap = null) {
    if (!m) return false;
    if (m.es_migrado === true || m.es_pago_migrado === true || m.es_credito_migrado === true) return true;
    const concept = String(m.concept || m.concepto || m.notes || '').toLowerCase();
    if (concept.includes('migrado')) return true;
    const typeStr = String(m.type || m.tipo || '').toLowerCase();
    const isLoanOrMigrationMove = (
      typeStr === 'egreso_capital_asignado' ||
      m.aceptadoPorAgente === true ||
      Number(m.capitalAsignadoUtilizado || 0) > 0
    );
    if (isLoanOrMigrationMove) {
      const r = this._resolveRouteForMigrationCheck(m, routeOrMap);
      if (r && (r.es_ruta_migrada === true || r.es_ruta_migrada === 'true') && r.migracion_expira_en) {
        const expMs = new Date(r.migracion_expira_en).getTime();
        const recMs = this._getRecordTimestampMs(m);
        if (!isNaN(expMs) && recMs > 0 && recMs <= expMs) return true;
      }
    }
    return false;
  },

  isRouteInMigrationWindow(route, nowDate = new Date()) {
    if (!route) return false;
    const isFlagged = route.es_ruta_migrada === true || route.es_ruta_migrada === 'true';
    if (!isFlagged || !route.migracion_expira_en) return false;
    const expMs = new Date(route.migracion_expira_en).getTime();
    const nowMs = (nowDate instanceof Date ? nowDate : new Date(nowDate)).getTime();
    return !isNaN(expMs) && !isNaN(nowMs) && expMs > nowMs;
  },

  getRouteMigrationRemainingMs(route, nowDate = new Date()) {
    if (!this.isRouteInMigrationWindow(route, nowDate)) return 0;
    const expMs = new Date(route.migracion_expira_en).getTime();
    const nowMs = (nowDate instanceof Date ? nowDate : new Date(nowDate)).getTime();
    return Math.max(0, expMs - nowMs);
  },

  async updateRouteCapital(routeId, capitalAdd) {
    const supabase = await initSupabase();
    const route = await this.getRouteById(routeId);
    if (route) {
      const capitalActual = parseFloat(route.capital) || 0;
      const montoSeguro = parseFloat(capitalAdd) || 0;
      const newCapital = capitalActual + montoSeguro;
      const { error } = await supabase
        .from('routes')
        .update({ capital: newCapital })
        .eq('id', routeId);
      this.invalidateCache('routes_');
      if (error) {
        console.error(`Error al actualizar capital de ruta "${routeId}":`, error);
        throw error;
      }
    }
  },

  async updateRouteCollected(routeId, collectedAdd) {
    const supabase = await initSupabase();
    const route = await this.getRouteById(routeId);
    if (route) {
      const newCollected = Number(route.collected) + Number(collectedAdd);
      const { error } = await supabase
        .from('routes')
        .update({ collected: newCollected })
        .eq('id', routeId);
      this.invalidateCache('routes_');
      if (error) {
        console.error(`Error al actualizar recaudo de ruta "${routeId}":`, error);
        throw error;
      }
    }
  },

  async deleteRoute(routeId) {
    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    if (!scope.isMaster && !scope.supId) throw new Error('Sin supervisor autenticado');

    if (!scope.isMaster) {
      const route = await this.getRouteById(routeId);
      if (!route) throw new Error('No tiene permisos para eliminar esta ruta o no existe.');
    }

    // 1. Eliminar agentes asignados a esta ruta (en users y agentes_ruta)
    let qUser = supabase
      .from('users')
      .delete()
      .eq('routeId', routeId)
      .in('role', ['Agente de Ruta', 'agent']);
    if (!scope.isMaster && scope.supId) {
      qUser = qUser.or(`supervisor_id.eq."${scope.supId}",supervisor.eq."${scope.supId}"`);
    }
    const { error: userErr } = await qUser;
    if (userErr) console.error("Error al eliminar agentes asociados a la ruta:", userErr);

    try {
      let qAgRuta = supabase.from('agentes_ruta').delete().eq('route_id', routeId);
      if (!scope.isMaster && scope.supId) qAgRuta = qAgRuta.eq('supervisor_id', scope.supId);
      await qAgRuta;
    } catch (_) {}

    // 2. Desvincular clientes asignados a esta ruta
    let qClients = supabase
      .from('clients')
      .update({ routeId: null })
      .eq('routeId', routeId);
    if (!scope.isMaster && scope.supId) {
      qClients = qClients.eq('supervisor_id', scope.supId);
    }
    const { error: clientErr } = await qClients;
    if (clientErr) console.error("Error al desvincular clientes de la ruta:", clientErr);

    // 3. Eliminar la ruta en sí
    let qRoute = supabase
      .from('routes')
      .delete()
      .eq('id', routeId);
    if (!scope.isMaster && scope.supId) {
      qRoute = qRoute.eq('supervisor_id', scope.supId);
    }
    const { error } = await qRoute;
    this.invalidateCache();
    if (error) {
      console.error(`Error al eliminar ruta "${routeId}" en Supabase:`, error);
      throw error;
    }
  },

  async updateRouteAgents(routeId, agentUsernames, agentNames) {
    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    if (!scope.isMaster && !scope.supId) throw new Error('Sin supervisor autenticado');

    const cleanUsername = (agentUsernames && String(agentUsernames).trim()) ? String(agentUsernames).trim() : null;
    const cleanName = (agentNames && String(agentNames).trim()) ? String(agentNames).trim() : null;

    let q = supabase
      .from('routes')
      .update({ agentUsername: cleanUsername, agentName: cleanName })
      .eq('id', routeId);
    if (!scope.isMaster && scope.supId) {
      q = q.eq('supervisor_id', scope.supId);
    }
    const { error } = await q;
    this.invalidateCache('routes_');
    if (error) {
      console.error(`Error al actualizar agentes de la ruta "${routeId}" en Supabase:`, error);
      throw error;
    }
  },

  async clearRouteCurrentAgents(routeId, exceptUsername = null) {
    const cleanRouteId = routeId ? String(routeId).trim() : null;
    if (!cleanRouteId) return;
    const exceptLower = exceptUsername ? String(exceptUsername).trim().toLowerCase() : null;

    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    if (!scope.isMaster && !scope.supId) throw new Error('Sin supervisor autenticado');

    // Desvincular sin eliminar registros ni historial de cobros/cartones
    const currentUsers = await this.getUsers(true);
    const toUnlink = (currentUsers || []).filter(u => {
      if (!u) return false;
      const uRoute = String(u.routeId || u.route_id || u.ruta_id || '').trim();
      const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
      const isAgent = roleLower === 'agente de ruta' || roleLower === 'agent';
      const uLower = String(u.username || '').trim().toLowerCase();
      return isAgent && uRoute === cleanRouteId && (!exceptLower || uLower !== exceptLower);
    });

    for (const ag of toUnlink) {
      const agUser = String(ag.username || '').trim();
      if (!agUser) continue;

      let qUser = supabase
        .from('users')
        .update({ routeId: null })
        .eq('username', agUser);
      if (!scope.isMaster && scope.supId) {
        qUser = qUser.or(`supervisor_id.eq."${scope.supId}",supervisor.eq."${scope.supId}"`);
      }
      const { error: uErr } = await qUser;
      if (uErr) {
        await supabase.from('users').update({ routeId: null }).ilike('username', agUser);
      }

      try {
        let qAg = supabase
          .from('agentes_ruta')
          .update({ ruta_id: null, estado: 'inactivo' })
          .ilike('username', agUser);
        if (!scope.isMaster && scope.supId) qAg = qAg.eq('supervisor_id', scope.supId);
        await qAg;
      } catch (_) {}
    }

    // Limpiar respaldo local para evitar caché obsoleta
    try {
      const unlinkedSet = new Set(toUnlink.map(u => String(u.username || '').trim().toLowerCase()));
      const localUsers = JSON.parse(localStorage.getItem('bulapay_users') || '[]');
      if (Array.isArray(localUsers) && unlinkedSet.size > 0) {
        let changed = false;
        localUsers.forEach(u => {
          if (u && unlinkedSet.has(String(u.username || '').trim().toLowerCase())) {
            u.routeId = null;
            u.route_id = null;
            changed = true;
          }
        });
        if (changed) localStorage.setItem('bulapay_users', JSON.stringify(localUsers));
      }
    } catch (_) {}

    this.invalidateCache('users_');
    this.invalidateCache('routes_');
    this.invalidateCache('scope_');
  },

  async unlinkAgentFromRoute(username, routeId) {
    const cleanUser = String(username || '').trim();
    const lowerUser = cleanUser.toLowerCase();
    const cleanRouteId = routeId ? String(routeId).trim() : null;
    if (!cleanUser) throw new Error('Usuario de agente inválido.');

    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    if (!scope.isMaster && !scope.supId) throw new Error('Sin supervisor autenticado');

    // 1. Limpiar asignación de ruta en 'users' conservando el usuario y todo su historial de cobros/cartones
    let qUser = supabase
      .from('users')
      .update({ routeId: null })
      .ilike('username', cleanUser);
    if (!scope.isMaster && scope.supId) {
      qUser = qUser.or(`supervisor_id.eq."${scope.supId}",supervisor.eq."${scope.supId}"`);
    }
    const { error: userErr } = await qUser;
    if (userErr) {
      const { error: fbErr } = await supabase
        .from('users')
        .update({ routeId: null })
        .eq('username', lowerUser);
      if (fbErr) {
        console.error(`Error al desvincular agente "${cleanUser}" en Supabase:`, fbErr);
        throw fbErr;
      }
    }

    // 2. Limpiar asignación en 'agentes_ruta' si existe registro
    try {
      let qAg = supabase
        .from('agentes_ruta')
        .update({ ruta_id: null, estado: 'inactivo' })
        .ilike('username', cleanUser);
      if (!scope.isMaster && scope.supId) {
        qAg = qAg.eq('supervisor_id', scope.supId);
      }
      await qAg;
    } catch (_) {}

    // 3. Limpiar referencia en caché local 'bulapay_users'
    try {
      const localUsers = JSON.parse(localStorage.getItem('bulapay_users') || '[]');
      if (Array.isArray(localUsers)) {
        let changed = false;
        localUsers.forEach(u => {
          if (u && String(u.username || '').trim().toLowerCase() === lowerUser) {
            u.routeId = null;
            u.route_id = null;
            changed = true;
          }
        });
        if (changed) localStorage.setItem('bulapay_users', JSON.stringify(localUsers));
      }
    } catch (_) {}

    this.invalidateCache('users_');
    this.invalidateCache('routes_');
    this.invalidateCache('scope_');

    // 4. Actualizar el registro de la ruta en 'routes' con el único responsable activo restante (o null)
    if (cleanRouteId) {
      const freshUsers = await this.getUsers(true);
      const remainingAgents = [];
      const seen = new Set();
      (freshUsers || []).forEach(u => {
        if (!u) return;
        const rId = String(u.routeId || u.route_id || u.ruta_id || '').trim();
        const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
        const isAgent = roleLower === 'agente de ruta' || roleLower === 'agent';
        const uKey = String(u.username || '').trim().toLowerCase();
        if (isAgent && uKey && uKey !== lowerUser && rId === cleanRouteId && !seen.has(uKey)) {
          seen.add(uKey);
          remainingAgents.push(u);
        }
      });

      const activeAgent = remainingAgents.length > 0 ? remainingAgents[remainingAgents.length - 1] : null;
      await this.updateRouteAgents(
        cleanRouteId,
        activeAgent ? activeAgent.username : null,
        activeAgent ? activeAgent.name : null
      );
    }

    this.invalidateCache('users_');
    this.invalidateCache('routes_');
    this.invalidateCache('scope_');
  },

  async updateRoutesSchedule(openingTime, closingTime, startDay, endDay) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const supId = this.getSupervisorId() || (currentUser ? await this.getSupervisorIdForUser(currentUser) : null);
    if (!supId) return;

    // Serializar ambos valores como un JSON en la columna 'workingDays'
    const workingDaysJSON = JSON.stringify({ startDay, endDay });

    // Guardar fallback en localStorage
    localStorage.setItem(`workingDays_${supId}`, workingDaysJSON);

    try {
      const { error } = await supabase
        .from('routes')
        .update({ 
          opening_time: openingTime, 
          closing_time: closingTime, 
          workingDays: workingDaysJSON 
        })
        .eq('supervisor_id', supId);
      this.invalidateCache('routes_');

      if (error) {
        console.error("Error al actualizar horario de rutas con workingDays:", error);
        if (error.code === 'PGRST204' || (error.message && (error.message.includes('column') || error.message.includes('does not exist')))) {
          console.warn("La columna 'workingDays' no existe en Supabase. Guardando solo horarios y usando localStorage como fallback.", error);
          const { error: retryError } = await supabase
            .from('routes')
            .update({ opening_time: openingTime, closing_time: closingTime })
            .eq('supervisor_id', supId);
          this.invalidateCache('routes_');
          if (retryError) throw retryError;
        } else {
          throw error;
        }
      }
    } catch (e) {
      console.error("Error detallado al actualizar horario de rutas en Supabase:", e);
      try {
        const { error: fallbackError } = await supabase
          .from('routes')
          .update({ opening_time: openingTime, closing_time: closingTime })
          .eq('supervisor_id', supId);
        this.invalidateCache('routes_');
        if (fallbackError) throw fallbackError;
      } catch (err2) {
        console.error("Error en el fallback de actualización de horario:", err2);
        throw err2;
      }
    }
  },

  async toggleRouteExtension(routeId, hasExtension) {
    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    if (!scope.isMaster && !scope.supId) throw new Error('Sin supervisor autenticado');
    const boolValue = Boolean(hasExtension);
    let q = supabase
      .from('routes')
      .update({ has_extension: boolValue })
      .eq('id', routeId);
    if (!scope.isMaster && scope.supId) {
      q = q.eq('supervisor_id', scope.supId);
    }
    const { error } = await q;
    if (error) {
      console.error(`Error al cambiar prórroga de la ruta "${routeId}":`, error);
      throw error;
    }

    // Invalida cache de la ruta actual
    this._currentUserRouteCache = null;
    this._currentUserRouteCacheTime = 0;
    this.invalidateCache('routes_');

    // Actualizar en localStorage fallback
    try {
      const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
      const idx = localRoutes.findIndex(r => r.id === routeId);
      if (idx !== -1) {
        localRoutes[idx].has_extension = boolValue;
        localStorage.setItem('bulapay_routes', JSON.stringify(localRoutes));
      }
    } catch (e) {}

    // Notificar en tiempo real a la aplicación
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bulapay-route-extension-updated', {
        detail: { routeId, hasExtension: boolValue }
      }));
    }
  },

  async getAgents() {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    
    // Un Agente Independiente no administra sub-agentes
    if (currentUser && currentUser.role === 'Agente Independiente') {
      return [];
    }

    const supId = this.getSupervisorId();
    if (!supId) return [];

    let query = supabase.from('users').select('*').in('role', ['Agente de Ruta', 'agent']);
    if (supId) {
      query = query.or(`supervisor_id.eq."${supId}",supervisor.eq."${supId}"`);
    }
    const { data, error } = await query;
    if (error) {
      console.error("Error al obtener agentes en Supabase:", error);
      return [];
    }
    return data || [];
  },

  // CLIENTS & CARTONES JOIN (v113 SIMPLIFICADO Y OPTIMIZADO EN PARALELO)
  async loadActiveCredits(options = {}) {
    const currentUser = this.getCurrentUser();
    if (!currentUser) return [];
    const cacheKey = `active_credits_${currentUser.username || currentUser.id || 'anon'}_${currentUser.role || ''}`;
    if (options && options.forceRefresh) this.invalidateCache(cacheKey);

    return await this._getCachedOrFetch(cacheKey, 4000, async () => {
      try {
        const supabase = await initSupabase();
        const scope = await this.getSupervisorScopeAsync(!!(options && options.forceRefresh));
        if (!scope.isMaster && !scope.supId && !scope.username) return [];

        const [supIdResolved, resolvedRouteId, allCartones, listaNegraRes] = await Promise.all([
          this.getSupervisorIdForUser(currentUser),
          currentUser.routeId || currentUser.route_id ? Promise.resolve(currentUser.routeId || currentUser.route_id) : this.getActiveRouteIdForUser(currentUser),
          this.getCartones(!!(options && options.forceRefresh)),
          supabase.from('lista_negra').select('*').then(r => r, () => ({ data: [], error: null }))
        ]);
        const supId = supIdResolved || scope.supId;

        let clientsQ = supabase.from('clients').select('*');
        if (!scope.isMaster) {
          if (scope.isAgent) {
            const orParts = [];
            if (resolvedRouteId) orParts.push(`routeId.eq."${resolvedRouteId}"`);
            if (currentUser.username) orParts.push(`agent_id.eq."${currentUser.username}"`);
            if (currentUser.id) orParts.push(`agent_id.eq."${currentUser.id}"`);
            if (orParts.length > 0) clientsQ = clientsQ.or(orParts.join(','));
            else if (supId) clientsQ = clientsQ.eq('supervisor_id', supId);
            else return [];
          } else if (scope.isIndependent) {
            const ids = [currentUser.username, currentUser.id].filter(Boolean);
            const orParts = [];
            ids.forEach(v => {
              orParts.push(`supervisor_id.eq."${v}"`);
              orParts.push(`agent_id.eq."${v}"`);
            });
            if (orParts.length > 0) clientsQ = clientsQ.or(orParts.join(','));
            else return [];
          } else if (supId) {
            clientsQ = clientsQ.eq('supervisor_id', supId);
          } else {
            return [];
          }
        }
        const rawClientsRes = await clientsQ;

        const isCartonClosedOrLoss = (c) => {
          if (!c) return true;
          const est = String(c.estado || '').trim().toLowerCase();
          const st = String(c.status || '').trim().toLowerCase();
          if (est === 'activo por renovacion' || est === 'activo_por_renovacion' || st === 'activo por renovacion' || st === 'activo_por_renovacion') {
            return false;
          }
          const reason = String(c.liquidation_reason || c.motivo || '').trim().toLowerCase();
          const checkClosedToken = (val) => (
            val.includes('liquidado') ||
            val.includes('cancelad') ||
            val.includes('perdida') ||
            val.includes('negra') ||
            val.includes('castigado') ||
            val.includes('renovad') ||
            val === 'cerrado'
          );
          if (checkClosedToken(est) || checkClosedToken(st)) return true;
          if (reason.includes('mora') || reason.includes('perdida') || reason.includes('venc') || reason.includes('negra') || reason.includes('castig')) return true;
          return false;
        };

        const activeStates = new Set(['activo', 'activo_por_renovacion', 'activo por renovacion', 'vencido', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente']);
        const cartonesData = (allCartones || []).filter(c => {
          if (!c || isCartonClosedOrLoss(c)) return false;
          const st = String(c.estado || c.status || '').trim().toLowerCase();
          const out = Number(c.outstanding != null ? c.outstanding : (c.saldo_restante != null ? c.saldo_restante : 1));
          if (activeStates.has(st)) return out > 0;
          return Number(c.outstanding || c.saldo_restante || 0) > 0;
        });

        // Pre-cargar mapa de la tabla clients para asociar nombres e información de contacto
        const clientsMap = new Map();
        const allRawClients = (rawClientsRes && rawClientsRes.data) ? rawClientsRes.data : [];
        allRawClients.forEach(c => {
          if (c && c.cedula) clientsMap.set(String(c.cedula).trim(), c);
        });

        const activeCreditsList = [];
        const cartones = (cartonesData || []).slice().sort((a, b) => {
          const tA = new Date(a.created_at || a.fecha_apertura || 0).getTime();
          const tB = new Date(b.created_at || b.fecha_apertura || 0).getTime();
          return tB - tA;
        });
        const isMasterUser = scope.isMaster;
        const uNameLower = String(currentUser.username || '').trim().toLowerCase();
        const uIdLower = String(currentUser.id || '').trim().toLowerCase();
        const uRouteLower = String(resolvedRouteId || '').trim().toLowerCase();
        const supIdLower = String(supId || '').trim().toLowerCase();

        const matchesCurrentUserScope = (recSupervisorId, recAgentId, recRouteId) => {
          if (isMasterUser) return true;
          const cSup = String(recSupervisorId || '').trim().toLowerCase();
          const cAgent = String(recAgentId || '').trim().toLowerCase();
          const cRoute = String(recRouteId || '').trim().toLowerCase();

          if (scope.isIndependent) {
            return (cSup && (cSup === uNameLower || (uIdLower && cSup === uIdLower))) ||
                   (cAgent && (cAgent === uNameLower || (uIdLower && cAgent === uIdLower)));
          } else if (scope.isAgent) {
            return (uRouteLower && cRoute && cRoute === uRouteLower) ||
                   (cAgent && (cAgent === uNameLower || (uIdLower && cAgent === uIdLower)));
          } else if (supIdLower) {
            if (cSup) return cSup === supIdLower;
            return Boolean(cAgent && (cAgent === supIdLower || (uIdLower && cAgent === uIdLower)));
          }
          return false;
        };

        // Pre-cargar cédulas en Lista Negra reutilizando los arrays ya obtenidos en memoria (AISLAMIENTO ESTRICTO POR RUTA/SUPERVISOR)
        const newestActiveTimeByCedula = new Map();
        cartones.forEach(c => {
          if (!matchesCurrentUserScope(c.supervisor_id, c.agent_id, c.route_id || c.routeId)) return;
          const ced = String(c.cliente_id || '').trim();
          if (!ced) return;
          const t = new Date(c.created_at || c.fecha_apertura || 0).getTime();
          if (!newestActiveTimeByCedula.has(ced) || t > newestActiveTimeByCedula.get(ced)) {
            newestActiveTimeByCedula.set(ced, t);
          }
        });

        const blacklistedCedulas = new Set();
        allRawClients.forEach(c => {
          if (!matchesCurrentUserScope(c.supervisor_id, c.agent_id, c.routeId || c.route_id)) return;
          if (this.isBlacklistedClient(c)) {
            const ced = String(c.cedula || '').trim();
            if (ced) blacklistedCedulas.add(ced);
          }
        });
        const listaNegraRows = (listaNegraRes && !listaNegraRes.error && Array.isArray(listaNegraRes.data)) ? listaNegraRes.data : [];
        listaNegraRows.forEach(ln => {
          if (!ln) return;
          if (!matchesCurrentUserScope(ln.supervisor_id || ln.supervisorId, ln.agent_id || ln.agente, ln.route_id || ln.routeId)) return;
          const ced = String(ln.cliente_id || ln.cedula || '').trim();
          if (ced) blacklistedCedulas.add(ced);
        });
        (allCartones || []).forEach(c => {
          if (!matchesCurrentUserScope(c.supervisor_id, c.agent_id, c.route_id || c.routeId)) return;
          const st = String(c.status || '').trim().toUpperCase();
          const rawEst = String(c.estado || '').trim().toLowerCase();
          const reason = String(c.liquidation_reason || c.motivo || '').trim().toLowerCase();
          const isLoss = st === 'LIQUIDADO_PERDIDA' || st === 'LIQUIDADO_MORA' || st === 'LISTA NEGRA' || st === 'CASTIGADO' || st === 'PERDIDA' ||
                         rawEst === 'liquidado_perdida' || rawEst === 'liquidado_mora' || rawEst === 'lista negra' || rawEst === 'castigado' ||
                         reason.includes('mora') || reason.includes('perdida');
          if (isLoss && c.cliente_id) {
            const ced = String(c.cliente_id).trim();
            const lossTime = new Date(c.fecha_liquidacion || c.fecha_cierre || c.updated_at || c.created_at || 0).getTime();
            const activeTime = newestActiveTimeByCedula.get(ced);
            if (ced && (activeTime === undefined || lossTime >= activeTime)) {
              blacklistedCedulas.add(ced);
            }
          }
        });

        const addedCedulasForScope = new Set();

        cartones.forEach(carton => {
          const cedula = String(carton.cliente_id || '').trim();
          if (!cedula || blacklistedCedulas.has(cedula) || addedCedulasForScope.has(cedula)) return;

          const joinedClient = (carton.clients && typeof carton.clients === 'object' && carton.clients.name)
            ? carton.clients
            : (clientsMap.get(cedula) || {});

          const montoPrestado = Number(carton.monto_prestado || (joinedClient ? joinedClient.amount : 0) || 0);
          const totalDebt = Number(carton.total_debt || carton.totalDebt || (joinedClient ? joinedClient.totalDebt : 0) || (montoPrestado ? Math.round(montoPrestado * 1.2) : 0));
          const outVal = Number(carton.outstanding);
          const tdVal = Number(carton.total_debt || carton.totalDebt || (joinedClient ? joinedClient.totalDebt : 0) || (montoPrestado ? Math.round(montoPrestado * 1.2) : 0));
          let outstanding = 0;
          if (!isNaN(outVal) && outVal > 0) {
            outstanding = Math.round(outVal);
          } else if (tdVal > 0) {
            outstanding = Math.round(tdVal);
          } else {
            outstanding = isNaN(outVal) ? 0 : Math.max(0, Math.round(outVal));
          }
          const installmentsCount = Number(carton.installments_count || carton.installmentsCount || joinedClient.installmentsCount || joinedClient.installments_count || 30);
          const installmentAmount = Number(carton.installment_amount || (installmentsCount ? Math.round(totalDebt / installmentsCount) : 0));
          const discountAmount = Number(carton.discount_amount || 0);
          const netCash = Number(carton.net_cash || (montoPrestado - discountAmount));

          const cartonSupervisorId = carton.supervisor_id || joinedClient.supervisor_id || null;
          const cartonAgentId = carton.agent_id || joinedClient.agent_id || null;
          const cartonRouteId = carton.route_id || carton.routeId || joinedClient.routeId || null;

          if (!matchesCurrentUserScope(cartonSupervisorId, cartonAgentId, cartonRouteId)) return;

          addedCedulasForScope.add(cedula);

          activeCreditsList.push({
            ...joinedClient,
            ...carton,
            cedula: cedula,
            cliente_id: cedula,
            client_id: cedula,
            name: joinedClient.name || carton.nombre_cliente || `Cliente ${cedula}`,
            phone: joinedClient.phone || '',
            email: joinedClient.email || '',
            city: joinedClient.city || '',
            zone: joinedClient.zone || '',
            risk: joinedClient.risk || 'Verde',
            monto_prestado: montoPrestado,
            amount: montoPrestado,
            total_debt: totalDebt,
            totalDebt: totalDebt,
            outstanding: outstanding,
            installments_count: installmentsCount,
            installmentsCount: installmentsCount,
            installment_amount: installmentAmount,
            installmentAmount: installmentAmount,
            discount_amount: discountAmount,
            discount_reason: carton.discount_reason || null,
            net_cash: netCash,
            estado: 'activo',
            status: 'Activo',
            routeId: carton.route_id || joinedClient.routeId || null,
            agent_id: carton.agent_id || joinedClient.agent_id || null,
            supervisor_id: carton.supervisor_id || joinedClient.supervisor_id || null,
            carton_id: carton.id,
            numero_carton: carton.numero_carton,
            fecha_apertura: carton.fecha_apertura || carton.fecha_inicio || carton.created_at || joinedClient.created_at,
            created_at: carton.created_at || carton.fecha_apertura || carton.fecha_inicio || joinedClient.created_at
          });
        });

        // Fallback para clientes con deuda activa en la tabla 'clients' cuyo cartón aún no esté activo en 'cartones'
        if (allRawClients && allRawClients.length > 0) {
          allRawClients.forEach(c => {
            const cedula = String(c.cedula || '').trim();
            if (!cedula || addedCedulasForScope.has(cedula) || blacklistedCedulas.has(cedula)) return;
            if (this.isBlacklistedClient(c)) return;
            const outVal = Number(c.outstanding || 0);
            if (outVal <= 0) return;
            if (!matchesCurrentUserScope(c.supervisor_id, c.agent_id, c.routeId || c.route_id)) return;

            const montoPrestado = Number(c.amount || c.monto_prestado || 0);
            const totalDebt = Number(c.totalDebt || c.total_debt || (montoPrestado ? Math.round(montoPrestado * 1.2) : outVal));
            const installmentsCount = Number(c.installmentsCount || c.installments_count || 30);
            const installmentAmount = Number(c.installmentAmount || c.installment_amount || (installmentsCount ? Math.round(totalDebt / installmentsCount) : 0));

            addedCedulasForScope.add(cedula);
            activeCreditsList.push({
              ...c,
              cedula: cedula,
              cliente_id: cedula,
              client_id: cedula,
              name: c.name || `Cliente ${cedula}`,
              monto_prestado: montoPrestado,
              amount: montoPrestado,
              total_debt: totalDebt,
              totalDebt: totalDebt,
              outstanding: Math.round(outVal),
              installments_count: installmentsCount,
              installmentsCount: installmentsCount,
              installment_amount: installmentAmount,
              installmentAmount: installmentAmount,
              estado: 'activo',
              status: 'Activo',
              routeId: c.routeId || c.route_id || null,
              agent_id: c.agent_id || null,
              supervisor_id: c.supervisor_id || null,
              carton_id: c.carton_id || c.id || null,
              fecha_apertura: c.fecha_apertura || c.created_at,
              created_at: c.created_at
            });
          });
        }

        return activeCreditsList;
      } catch (err) {
        console.error("Excepción en loadActiveCredits:", err);
        return [];
      }
    });
  },

  async getClients() {
    return await this.loadActiveCredits();
  },

  async getClientByCedula(cedula) {
    try {
      const activeCredits = await this.loadActiveCredits();
      const activeCredit = activeCredits.find(c => String(c.cedula).trim() === String(cedula).trim());
      if (activeCredit) return activeCredit;

      // Si no hay un cartón activo para esa cédula, consultar clients y reportar "Sin deuda activa"
      const globalClient = await this.getGlobalClientByCedula(cedula);
      if (globalClient) {
        return globalClient;
      }
      return null;
    } catch (err) {
      console.error(`Excepción en getClientByCedula para cédula "${cedula}":`, err);
      return null;
    }
  },

  async getActiveCartonByClient(cedula) {
    try {
      const supabase = await initSupabase();
      const cedStr = String(cedula).trim();
      const { data, error } = await supabase
        .from('cartones')
        .select('*')
        .eq('cliente_id', cedStr)
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) {
        console.error(`Error al obtener cartón activo para cédula "${cedula}":`, error);
        return null;
      }
      return (data && data.length > 0) ? data[0] : null;
    } catch (err) {
      console.error(`Excepción en getActiveCartonByClient para cédula "${cedula}":`, err);
      return null;
    }
  },

  async getCartonById(cartonId) {
    if (!cartonId) return null;
    try {
      const supabase = await initSupabase();
      const cId = String(cartonId).trim();
      const { data, error } = await supabase
        .from('cartones')
        .select('*')
        .eq('id', cId)
        .maybeSingle();

      if (error) {
        console.warn(`Error al obtener cartón por ID "${cartonId}":`, error.message);
        return null;
      }
      return data || null;
    } catch (err) {
      console.warn(`Excepción en getCartonById para ID "${cartonId}":`, err);
      return null;
    }
  },

  determineCartonLiquidationStatus(carton, actualDate = new Date(), options = {}) {
    if (options.isMora || options.isLoss || carton?.estado === 'liquidado_perdida' || carton?.status === 'liquidado_perdida') {
      return 'liquidado_perdida';
    }
    if (options.isRenovacion || carton?.estado === 'liquidado_renovacion' || carton?.status === 'liquidado_renovacion' || carton?.estado === 'liquidado_por_renovacion') {
      return 'liquidado_renovacion';
    }

    const cartonStartStr = carton?.fecha_apertura || carton?.fecha_inicio || carton?.created_at;
    const startDate = cartonStartStr ? new Date(cartonStartStr) : new Date();
    const totalInstallments = Number(carton?.installments_count || carton?.installmentsCount || 30);

    let expectedEndDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    let daysAdded = 0;
    while (daysAdded < totalInstallments) {
      expectedEndDate.setDate(expectedEndDate.getDate() + 1);
      if (expectedEndDate.getDay() !== 0) {
        daysAdded++;
      }
    }

    const endDate = actualDate ? new Date(actualDate) : new Date();
    expectedEndDate.setHours(0, 0, 0, 0);
    endDate.setHours(0, 0, 0, 0);

    let delayDays = 0;
    if (endDate > expectedEndDate) {
      delayDays = Math.floor((endDate.getTime() - expectedEndDate.getTime()) / (1000 * 60 * 60 * 24));
    }

    if (delayDays >= 5) {
      return 'liquidado_retraso';
    } else {
      return 'liquidado_exitoso';
    }
  },

  isBlacklistedClient(client) {
    if (!client) return false;
    const status = String(client.status || client.estado || '').trim().toUpperCase();
    const risk = String(client.risk || '').trim();
    const riskUpper = risk.toUpperCase();

    // Si el estado es explícitamente activo y no tiene marca explícita de lista negra, no es lista negra
    if (status === 'ACTIVO' && riskUpper !== 'LISTA NEGRA') {
      return false;
    }

    return riskUpper === 'LISTA NEGRA' || 
           status === 'BLACKLISTED' || 
           status === 'LISTA NEGRA' || 
           status === 'LIQUIDADO_PERDIDA' || 
           status === 'LIQUIDADO_MORA' ||
           status === 'CASTIGADO' ||
           (riskUpper === 'ROJO' && status !== 'ACTIVO');
  },

  async indultarClientFromBlacklist(cedula) {
    if (!cedula) return { success: false, message: 'Cédula requerida' };
    const cedStr = String(cedula).trim();
    try {
      const supabase = await initSupabase();
      const scope = this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) {
        return { success: false, message: 'Sesión de supervisor no válida' };
      }

      // 1. Restaurar cliente en la tabla 'clients' SOLO si pertenece al supervisor actual
      const clientUpdate = {
        risk: 'Verde'
      };
      let qUpClient = supabase
        .from('clients')
        .update(clientUpdate)
        .eq('cedula', cedStr);
      if (!scope.isMaster && scope.supId) {
        qUpClient = qUpClient.eq('supervisor_id', scope.supId);
      }
      await qUpClient;

      // 2. Restaurar cartones del cliente en la tabla 'cartones' (aislado por supervisor)
      let qCartones = supabase
        .from('cartones')
        .select('*')
        .eq('cliente_id', cedStr);
      if (!scope.isMaster && scope.supId) {
        qCartones = qCartones.eq('supervisor_id', scope.supId);
      }
      const { data: cartones } = await qCartones;

      if (cartones && cartones.length > 0) {
        for (const carton of cartones) {
          if (!scope.isMaster && !this.recordBelongsToScope(carton, scope)) continue;
          const rawEst = String(carton.estado || carton.status || '').toLowerCase();
          if (rawEst.includes('perdida') || rawEst.includes('mora') || rawEst.includes('castigado')) {
            const newEstado = Number(carton.outstanding || 0) > 0 ? 'activo' : 'liquidado_pagado';
            let qUpCarton = supabase
              .from('cartones')
              .update({ estado: newEstado, status: newEstado })
              .eq('id', carton.id);
            if (!scope.isMaster && scope.supId) {
              qUpCarton = qUpCarton.eq('supervisor_id', scope.supId);
            }
            await qUpCarton;
          }
        }
      }

      // 3. Sincronizar caché local (solo del supervisor actual)
      try {
        const localClients = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
        localClients.forEach(c => {
          if (String(c.cedula).trim() === cedStr && (scope.isMaster || this.recordBelongsToScope(c, scope))) {
            c.risk = 'Verde';
            c.status = 'Activo';
          }
        });
        localStorage.setItem('bulapay_clients', JSON.stringify(localClients));
      } catch (eCache) {}

      // 4. Eliminar de la tabla lista_negra SOLO el registro de este supervisor
      try {
        let qDel1 = supabase.from('lista_negra').delete().eq('cliente_id', cedStr);
        let qDel2 = supabase.from('lista_negra').delete().eq('cedula', cedStr);
        if (!scope.isMaster && scope.supId) {
          qDel1 = qDel1.eq('supervisor_id', scope.supId);
          qDel2 = qDel2.eq('supervisor_id', scope.supId);
        }
        await qDel1;
        await qDel2;
      } catch (eLn) {
        console.warn("Aviso al eliminar de lista_negra en indulto:", eLn?.message);
      }

      // 5. Notificación reactiva inmediata a todas las pestañas y módulos (Supervisor y Agente)
      try {
        window.dispatchEvent(new CustomEvent('bulapay-blacklist-updated', {
          detail: { cedula: cedStr, action: 'indultado' }
        }));
      } catch (eEv) {}
      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({ type: 'blacklist-updated', cedula: cedStr, action: 'indultado' });
        bc.close();
      } catch (eBc) {}
      try {
        localStorage.setItem('bulapay_blacklist_last_update', Date.now().toString());
      } catch (eLs) {}

      // 6. Recargar clientes activos en memoria
      await this.loadActiveCredits();

      return { success: true };
    } catch (e) {
      console.error("Error al indultar cliente de lista negra:", e);
      return { success: false, message: e.message || String(e) };
    }
  },

  async isClientBlacklisted(cedula, targetRouteId = null, targetSupervisorId = null) {
    if (!cedula) return false;
    const cedStr = String(cedula).trim();
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      const isMasterUser = currentUser && (currentUser.username === 'admin' || currentUser.role === 'Superadministrador' || currentUser.role === 'Superadmin');

      // Aislamiento estricto por supervisor y ruta
      const effectiveRouteId = targetRouteId || (currentUser?.routeId || currentUser?.route_id || null);
      const effectiveSupervisorId = targetSupervisorId || this.getSupervisorId();

      let qCartones = supabase
        .from('cartones')
        .select('id, estado, status, route_id, supervisor_id, agent_id')
        .eq('cliente_id', cedStr);

      if (!isMasterUser) {
        if (effectiveRouteId && effectiveSupervisorId) {
          qCartones = qCartones.or(`route_id.eq.${effectiveRouteId},supervisor_id.eq.${effectiveSupervisorId}`);
        } else if (effectiveRouteId) {
          qCartones = qCartones.eq('route_id', effectiveRouteId);
        } else if (effectiveSupervisorId) {
          qCartones = qCartones.eq('supervisor_id', effectiveSupervisorId);
        }
      }

      let qLn = supabase
        .from('lista_negra')
        .select('id, cliente_id, cedula, route_id, routeId, supervisor_id, supervisorId, agent_id')
        .or(`cliente_id.eq.${cedStr},cedula.eq.${cedStr}`);

      if (!isMasterUser) {
        if (effectiveRouteId && effectiveSupervisorId) {
          qLn = qLn.or(`route_id.eq.${effectiveRouteId},routeId.eq.${effectiveRouteId},supervisor_id.eq.${effectiveSupervisorId},supervisorId.eq.${effectiveSupervisorId}`);
        } else if (effectiveRouteId) {
          qLn = qLn.or(`route_id.eq.${effectiveRouteId},routeId.eq.${effectiveRouteId}`);
        } else if (effectiveSupervisorId) {
          qLn = qLn.or(`supervisor_id.eq.${effectiveSupervisorId},supervisorId.eq.${effectiveSupervisorId}`);
        }
      }

      const [cartonesRes, lnRes] = await Promise.all([
        Promise.resolve(qCartones).catch(() => ({ data: null })),
        Promise.resolve(qLn).catch(() => ({ data: null }))
      ]);

      const cartonesData = cartonesRes?.data;
      if (cartonesData && cartonesData.length > 0) {
        const hasLoss = cartonesData.some(c => {
          const st = String(c.estado || c.status || '').trim().toLowerCase();
          const isLossStatus = st === 'liquidado_perdida' || st === 'liquidado_mora' || st.includes('perdida') || st.includes('castigado');
          if (!isLossStatus) return false;
          if (isMasterUser) return true;

          const cRoute = String(c.route_id || '').trim().toLowerCase();
          const cSup = String(c.supervisor_id || '').trim().toLowerCase();
          const cAgent = String(c.agent_id || '').trim().toLowerCase();

          const targetRouteLower = effectiveRouteId ? String(effectiveRouteId).trim().toLowerCase() : '';
          const targetSupLower = effectiveSupervisorId ? String(effectiveSupervisorId).trim().toLowerCase() : '';
          const currentUsernameLower = currentUser?.username ? String(currentUser.username).trim().toLowerCase() : '';

          if (targetRouteLower && cRoute === targetRouteLower) return true;
          if (targetSupLower && cSup === targetSupLower) return true;
          if (currentUsernameLower && (cAgent === currentUsernameLower || cSup === currentUsernameLower)) return true;
          return false;
        });
        if (hasLoss) return true;
      }

      const lnData = lnRes?.data;
      if (lnData && lnData.length > 0) {
        const hasLnMatch = lnData.some(item => {
          if (isMasterUser) return true;
          const itemRoute = String(item.route_id || item.routeId || '').trim().toLowerCase();
          const itemSup = String(item.supervisor_id || item.supervisorId || '').trim().toLowerCase();
          const itemAgent = String(item.agent_id || '').trim().toLowerCase();

          const targetRouteLower = effectiveRouteId ? String(effectiveRouteId).trim().toLowerCase() : '';
          const targetSupLower = effectiveSupervisorId ? String(effectiveSupervisorId).trim().toLowerCase() : '';
          const currentUsernameLower = currentUser?.username ? String(currentUser.username).trim().toLowerCase() : '';

          if (targetRouteLower && itemRoute === targetRouteLower) return true;
          if (targetSupLower && itemSup === targetSupLower) return true;
          if (currentUsernameLower && (itemAgent === currentUsernameLower || itemSup === currentUsernameLower)) return true;
          return false;
        });
        if (hasLnMatch) return true;
      }

      return false;
    } catch (e) {
      console.warn("Aviso al verificar Lista Negra aislada por supervisor/ruta:", e.message);
      return false;
    }
  },

  async getRouteByIdGlobal(routeId) {
    if (!routeId) return null;
    try {
      const supabase = await initSupabase();
      const { data } = await supabase
        .from('routes')
        .select('*')
        .eq('id', String(routeId))
        .maybeSingle();
      return data || null;
    } catch (e) {
      console.warn("Aviso al consultar ruta global:", e);
      return null;
    }
  },

  async getAgentInfoGlobal(agentId) {
    if (!agentId) return null;
    try {
      const cleanInput = String(agentId).trim();
      const supabase = await initSupabase();

      const { data: userData } = await supabase
        .from('users')
        .select('*')
        .ilike('username', cleanInput);
      if (userData && userData.length > 0) return userData[0];

      const { data: agentData } = await supabase
        .from('agentes_ruta')
        .select('*')
        .ilike('username', cleanInput);
      if (agentData && agentData.length > 0) return agentData[0];

      return null;
    } catch (e) {
      return null;
    }
  },

  async getActiveCartonesForHistory(cedula) {
    if (!cedula) return [];
    const cedStr = String(cedula).trim();
    const supabase = await initSupabase();

    let userCartons = [];

    // 1. Consulta limpia a la tabla 'cartones' ignorando cualquier filtro de route_id / supervisor_id / agent_id
    try {
      const { data: cData } = await supabase
        .from('cartones')
        .select('*')
        .eq('cliente_id', cedStr);

      if (cData && cData.length > 0) {
        userCartons = cData;
      }
    } catch (e) {
      console.warn("Aviso en consulta por cédula en getActiveCartonesForHistory:", e);
    }

    // 2. Fallback: Si la consulta no trajo registros, realizar escaneo directo sobre la tabla 'cartones'
    if (!userCartons || userCartons.length === 0) {
      try {
        const { data: allCartons } = await supabase
          .from('cartones')
          .select('*');

        if (allCartons && allCartons.length > 0) {
          userCartons = allCartons.filter(c => {
            const cId = String(c.cliente_id || '').trim();
            return cId === cedStr || (!isNaN(Number(cedStr)) && Number(cId) === Number(cedStr));
          });
        }
      } catch (eAll) {
        console.warn("Aviso en fallback getActiveCartonesForHistory:", eAll);
      }
    }

    // 3. Filtrar únicamente cartones activos
    const activeCartons = userCartons.filter(c => {
      const st = String(c.estado || c.status || '').trim().toLowerCase();
      return st === 'activo' || st === 'activo_por_renovacion' || st === 'activo por renovacion';
    });

    const activeDetails = [];
    if (activeCartons.length > 0) {
      for (const carton of activeCartons) {
        const agentId = carton.agent_id || carton.agentId || carton.agentName || null;
        const routeId = carton.route_id || carton.routeId || null;

        let agentName = 'Cobrador Desconocido';
        let routeName = 'Ruta Desconocida';

        if (agentId) {
          try {
            const agentUser = await this.getAgentInfoGlobal(agentId);
            if (agentUser) {
              agentName = agentUser.name || agentUser.nombre || agentUser.username || agentId;
            } else {
              agentName = agentId;
            }
          } catch (eAg) {
            agentName = agentId;
          }
        }

        if (routeId) {
          try {
            const routeData = await this.getRouteByIdGlobal(routeId);
            if (routeData) {
              const rName = routeData.name || routeData.nombre || 'Ruta';
              const rCity = routeData.city || routeData.municipio || routeData.department || '';
              routeName = rCity ? `${rName} (${rCity})` : rName;
            } else {
              routeName = routeId;
            }
          } catch (eRt) {
            routeName = routeId;
          }
        } else if (carton.city || carton.zone) {
          routeName = carton.city || carton.zone;
        }

        // Devolver metadatos de alerta SIN saldos ni interacción de cobro
        activeDetails.push({
          carton_id: carton.id,
          agent_id: agentId,
          agentName: agentName,
          route_id: routeId,
          routeName: routeName
        });
      }
    }

    return activeDetails;
  },

  async evaluateClientModusOperandi(cedula) {
    if (!cedula) return null;
    const cedStr = String(cedula).trim();
    const supabase = await initSupabase();

    // 1. Consulta en modo solo lectura de TODOS los cartones (históricos y actuales) de la cédula
    let userCartons = [];
    try {
      const { data: cData } = await supabase
        .from('cartones')
        .select('*')
        .eq('cliente_id', cedStr)
        .order('created_at', { ascending: false });
      if (cData && cData.length > 0) {
        userCartons = cData;
      }
    } catch (e) {
      console.warn("Error al consultar cartones para Modus Operandi:", e);
    }

    if (!userCartons || userCartons.length === 0) {
      try {
        const { data: allCartons } = await supabase.from('cartones').select('*');
        if (allCartons && allCartons.length > 0) {
          userCartons = allCartons
            .filter(c => {
              const cId = String(c.cliente_id || '').trim();
              return cId === cedStr || (!isNaN(Number(cedStr)) && Number(cId) === Number(cedStr));
            })
            .sort((a, b) => new Date(b.created_at || b.fecha_apertura || 0) - new Date(a.created_at || a.fecha_apertura || 0));
        }
      } catch (eAll) {}
    }

    // Consultar también tabla lista_negra (solo lectura) para no omitir reportes negativos
    let listaNegraRows = [];
    try {
      const { data: lnData } = await supabase
        .from('lista_negra')
        .select('*')
        .or(`cliente_id.eq.${cedStr},cedula.eq.${cedStr}`);
      if (Array.isArray(lnData)) listaNegraRows = lnData;
    } catch (eLn) {
      console.warn("Aviso al consultar lista_negra para Modus Operandi:", eLn?.message);
    }

    // Resolver detalles de cartones activos (Central de Riesgo interna Multi-Ruta) sin restricciones de route_id
    const activeCartonesDetails = await this.getActiveCartonesForHistory(cedStr);

    // 2. CLASIFICACIÓN EXHAUSTIVA DE TODOS LOS CARTONES (siempre calcular desglose completo)
    let cantExitoso = 0;
    let cantRenovacion = 0;
    let cantRetraso = 0;
    let cantMora = 0;
    const moraCartonIds = new Set();
    const activeCartons = [];

    userCartons.forEach(carton => {
      if (!carton) return;
      const rawSt = String(carton.estado || carton.status || '').trim().toLowerCase();
      const rawReason = String(carton.liquidation_reason || carton.motivo || '').trim().toLowerCase();
      const cartonIdKey = carton.id ? String(carton.id).trim().toLowerCase() : '';

      // A) Liquidado por mora / Lista Negra
      const isLossCarton = (
        rawSt === 'liquidado_perdida' ||
        rawSt === 'liquidado_mora' ||
        rawSt === 'castigado' ||
        rawSt === 'blacklisted' ||
        rawSt === 'lista_negra' ||
        rawSt === 'lista negra' ||
        rawSt.includes('perdida') ||
        rawSt.includes('negra') ||
        rawSt.includes('castig') ||
        (rawSt.includes('liquidado') && (rawReason.includes('mora') || rawReason.includes('perdida') || rawReason.includes('negra')))
      );
      if (isLossCarton) {
        cantMora++;
        if (cartonIdKey) moraCartonIds.add(cartonIdKey);
        return;
      }

      // B) Cartón activo en curso (incluye ACTIVO y ACTIVO POR RENOVACION)
      const isActiveStatus = (
        rawSt === 'activo' ||
        rawSt === 'activo_por_renovacion' ||
        rawSt === 'activo por renovacion' ||
        rawSt === 'vencido' ||
        rawSt === 'en mora' ||
        rawSt === 'mora' ||
        rawSt === 'atrasado' ||
        rawSt === 'demorado' ||
        rawSt === 'pendiente'
      );
      if (isActiveStatus) {
        activeCartons.push(carton);
        return;
      }

      // C) Renovado (cartón anterior cerrado por renovación)
      const isRenovadoCarton = (
        rawSt === 'renovado' ||
        rawSt === 'liquidado_renovacion' ||
        rawSt === 'liquidado_por_renovacion' ||
        (rawSt.includes('renov') && !rawSt.startsWith('activo')) ||
        (rawSt.includes('liquid') && rawReason.includes('renov'))
      );
      if (isRenovadoCarton) {
        cantRenovacion++;
        return;
      }

      // D) Pagado fuera de límite (con retraso)
      const isExplicitDelay = (
        rawSt === 'liquidado_retraso' ||
        rawReason.includes('retraso') ||
        rawReason.includes('fuera de limite') ||
        rawReason.includes('fuera de límite')
      );
      if (isExplicitDelay) {
        cantRetraso++;
        return;
      }

      // E) Liquidado exitoso (puntual) o cerrado/pagado genérico (evaluando fecha de cierre real vs fecha límite)
      if (rawSt === 'liquidado_exitoso') {
        cantExitoso++;
        return;
      }

      const isGenericClosedPaid = (
        rawSt === 'liquidado' ||
        rawSt === 'liquidado_pagado' ||
        rawSt === 'pagado' ||
        rawSt === 'cerrado' ||
        rawSt === 'finalizado' ||
        rawSt === 'paz_y_salvo'
      );
      if (isGenericClosedPaid) {
        const closeDateStr = carton.fecha_cierre || carton.fecha_liquidacion || carton.updated_at || null;
        if (closeDateStr) {
          const calcSt = this.determineCartonLiquidationStatus(carton, new Date(closeDateStr));
          if (calcSt === 'liquidado_retraso') {
            cantRetraso++;
          } else {
            cantExitoso++;
          }
        } else {
          cantExitoso++;
        }
      }
    });

    // Complementar conteo de Lista Negra si existe reporte en tabla lista_negra no reflejado en cartones
    if (listaNegraRows.length > 0) {
      let extraBlacklistCount = 0;
      listaNegraRows.forEach(ln => {
        const lnCartonId = ln && ln.carton_id ? String(ln.carton_id).trim().toLowerCase() : '';
        if (lnCartonId) {
          if (!moraCartonIds.has(lnCartonId)) {
            moraCartonIds.add(lnCartonId);
            extraBlacklistCount++;
          }
        } else if (cantMora === 0 && extraBlacklistCount === 0) {
          extraBlacklistCount++;
        }
      });
      cantMora += extraBlacklistCount;
    }

    // 3. EVALUACIÓN DE CARTÓN ACTIVO EN CURSO (solo lectura: cuotas puntuales pagadas y atrasos actuales)
    const hasActiveCarton = activeCartons.length > 0;
    let activeCuotasPuntuales = 0;
    let activeAtrasosActuales = 0;
    let activeTotalInstallments = 0;

    if (hasActiveCarton) {
      const primaryActive = activeCartons[0];
      activeTotalInstallments = Math.max(1, Number(primaryActive.installments_count || primaryActive.installmentsCount || 30));
      let activePayments = [];
      try {
        const { data: pData } = await supabase
          .from('payments')
          .select('*')
          .eq('clientCedula', cedStr);
        if (Array.isArray(pData)) activePayments = pData;
      } catch (ePay) {
        console.warn("Aviso al consultar pagos del cartón activo en Modus Operandi:", ePay?.message);
      }

      const activeClientView = {
        ...primaryActive,
        cedula: cedStr,
        carton_id: primaryActive.id || primaryActive.carton_id || null,
        installmentsCount: activeTotalInstallments
      };
      const dailyStatus = this.getDailyPaymentStatus(activeClientView, activePayments);
      activeCuotasPuntuales = dailyStatus.filter(d => d.hasPaid).length;
      activeAtrasosActuales = dailyStatus.filter(d => d.isOverdue).length;

      // Verificar también si el cartón activo ya superó su límite de vencimiento con saldo pendiente
      try {
        const vInfo = this.calculateCartonVencimiento(activeClientView, dailyStatus);
        if (vInfo && vInfo.isOverdue && activeAtrasosActuales === 0) {
          activeAtrasosActuales = Math.max(1, Number(vInfo.diasMora || 1));
        }
      } catch (_) {}
    }

    const cantPuntuales = cantExitoso + cantRenovacion;
    const puntosPositivos = cantPuntuales;
    const puntosAdvertencia = cantRetraso;
    const totalCartonesEvaluados = userCartons.length;
    const totalCartonesPrevios = cantPuntuales + cantRetraso + cantMora;

    // 4. REGLAS DEL SEMÁFORO DE RIESGO (POR MAYORÍA EN HISTORIAL PREVIO)
    let risk = 'Verde'; // Valor compatible con columna clients.risk ('Rojo' | 'Amarillo' | 'Verde')
    let trafficLight = 'neutro'; // 'rojo' | 'amarillo' | 'verde' | 'neutro'
    let riskLabel = 'ℹ️ CLIENTE NUEVO';
    let riskCase = 'NEUTRO_NUEVO';
    let message = '';
    let secondaryMessage = '';
    let isBlacklisted = false;

    // PRIORIDAD 1 — ROJO (RIESGO ALTO): Al menos 1 cartón liquidado por mora o en Lista Negra
    if (cantMora >= 1) {
      risk = 'Rojo';
      trafficLight = 'rojo';
      isBlacklisted = true;
      riskLabel = '🔴 RIESGO ALTO (Liquidado por mora)';
      riskCase = 'ROJO_MORA';
      message = '🔴 RIESGO ALTO (Liquidado por mora) — Tiene reporte negativo en historial. Si presta un crédito es bajo su responsabilidad.';
    }
    // PRIORIDAD 2 — VERDE (RIESGO BAJO — BUEN PAGADOR): Sin mora y mayoría de pagos puntuales (exitosos + renovados > retrasos)
    else if (cantPuntuales > cantRetraso) {
      risk = 'Verde';
      trafficLight = 'verde';
      riskLabel = '🟢 VERDE (Riesgo Bajo — Buen Pagador)';
      riskCase = 'VERDE_HISTORIAL_POSITIVO';
      message = cantRetraso > 0
        ? '🟢 RIESGO BAJO — Buen Pagador. Mayoría de historial cumplido puntualmente.'
        : '🟢 RIESGO BAJO — Buen Pagador. Historial positivo y cumplimiento puntual.';
    }
    // PRIORIDAD 3 — AMARILLO (RIESGO MEDIO): Sin mora, con historial previo y empate o mayoría de pagos con retraso
    else if (totalCartonesPrevios > 0 && cantRetraso >= cantPuntuales) {
      risk = 'Amarillo';
      trafficLight = 'amarillo';
      riskLabel = '🟡 AMARILLO (Riesgo Medio)';
      riskCase = 'AMARILLO_RETRASO';
      message = '🟡 RIESGO MEDIO — Modus operandi: paga, pero con retraso.';
    }
    // SIN CARTONES PREVIOS — Mantener estado de cliente nuevo / sin historial
    else if (hasActiveCarton && activeCuotasPuntuales >= 10 && activeAtrasosActuales === 0) {
      // Primer cartón activo sin historial cerrado negativo y 10+ cuotas puntuales sin atrasos
      risk = 'Verde';
      trafficLight = 'verde';
      riskLabel = '🟢 BUEN CLIENTE';
      riskCase = 'VERDE_CARTON_EN_CURSO';
      message = '🟢 BUEN CLIENTE — Al día por el momento (10+ cuotas puntuales).';
    } else {
      // Cliente nuevo con menos de 10 cuotas en curso o sin historial cerrado previo
      risk = 'Verde';
      trafficLight = 'neutro';
      riskLabel = 'ℹ️ CLIENTE NUEVO (En Evaluación)';
      riskCase = 'NEUTRO_NUEVO';
      if (hasActiveCarton) {
        if (activeAtrasosActuales > 0) {
          message = `ℹ️ CLIENTE NUEVO — Lleva ${activeCuotasPuntuales} cuota${activeCuotasPuntuales === 1 ? '' : 's'} puntual${activeCuotasPuntuales === 1 ? '' : 'es'} pagada${activeCuotasPuntuales === 1 ? '' : 's'} y ${activeAtrasosActuales} atraso${activeAtrasosActuales === 1 ? '' : 's'} actual${activeAtrasosActuales === 1 ? '' : 'es'} en su cartón en curso.`;
        } else {
          message = `ℹ️ CLIENTE NUEVO — Lleva ${activeCuotasPuntuales} de 10 cuotas puntuales pagadas en su cartón actual (sin atrasos).`;
        }
      } else {
        message = 'ℹ️ CLIENTE NUEVO — Sin historial crediticio cerrado ni cuotas registradas en curso.';
      }
    }

    return {
      risk,
      trafficLight,
      riskLabel,
      riskCase,
      isBlacklisted,
      puntosPositivos,
      puntosAdvertencia,
      puntosPerdida: cantMora,
      cantPuntuales,
      cantExitoso,
      cantRetraso,
      cantRenovacion,
      cantMora,
      totalCartonesEvaluados,
      hasActiveCarton,
      activeCuotasPuntuales,
      activeAtrasosActuales,
      activeTotalInstallments,
      userCartons,
      activeCartonesDetails,
      message,
      secondaryMessage
    };
  },

  async getCierreCajaDataForRoute(routeId = null, agentUserObj = null, targetDate = null) {
    const scope = await this.getSupervisorScopeAsync();
    // Ejecutar consultas principales en paralelo desde caché en memoria para respuesta instantánea
    const [allRoutes, allClients, allPayments, allCartones] = await Promise.all([
      this.getRoutes(),
      this.getClients(),
      this.getPayments(),
      this.getCartones()
    ]);

    let route = null;
    let targetRouteId = routeId || (!agentUserObj ? 'ALL' : null);

    if (targetRouteId && targetRouteId !== 'ALL') {
      route = (allRoutes || []).find(r => String(r.id) === String(targetRouteId)) || (await this.getRouteById(targetRouteId));
    }

    if (!route && agentUserObj) {
      targetRouteId = agentUserObj.routeId || agentUserObj.route_id || (await this.getActiveRouteIdForUser(agentUserObj));
      if (targetRouteId && targetRouteId !== 'ALL') {
        route = (allRoutes || []).find(r => String(r.id) === String(targetRouteId)) || (await this.getRouteById(targetRouteId));
      }
    }

    if (!route && agentUserObj) {
      const uName = agentUserObj.username || agentUserObj.id;
      const uFull = agentUserObj.name;
      route = (allRoutes || []).find(r => r.agentUsername === uName || r.agent_id === uName || r.agentName === uFull || r.agentName === uName);
      if (route) targetRouteId = route.id;
    }

    // Consolidado General (Todas las rutas):
    // Cada ruta opera como una caja independiente (su propio capital en bolsillo,
    // su propia ventana de cierre y sus propios movimientos de capital asignado).
    // Consolidar sumando cada ruta individualmente evita que el uso de capital o el último log
    // de una ruta se descuente o sobrescriba el capital remanente de las demás rutas.
    if (targetRouteId === 'ALL' && !route && !agentUserObj) {
      const seenRouteIds = new Set();
      const validRoutes = (allRoutes || []).filter(r => {
        if (!r || !r.id) return false;
        const rIdStr = String(r.id).trim();
        if (!rIdStr || rIdStr === 'ALL' || seenRouteIds.has(rIdStr)) return false;
        seenRouteIds.add(rIdStr);
        return true;
      });
      if (validRoutes.length > 0) {
        const shiftWindow = await this.getRouteOperationalShiftWindow('ALL', targetDate, null);
        const perRouteData = await Promise.all(
          validRoutes.map(r => this.getCierreCajaDataForRoute(r.id, null, targetDate))
        );
        const sumField = (key) => perRouteData.reduce((acc, item) => acc + Math.round(Number(item?.[key] || 0)), 0);
        const totalRecaudadoSum = sumField('totalRecaudado');
        const totalDesembolsadoSum = sumField('totalDesembolsado');
        const capitalAsignadoRemanenteSum = sumField('capitalAsignadoRemanente');
        const agentNamesList = validRoutes.map(r => r.agentName).filter(Boolean).join(', ');
        return {
          routeId: 'ALL',
          routeName: 'Consolidado General (Todas las rutas)',
          agentName: agentNamesList || 'Agente de Ruta',
          agentUsername: '',
          dateStr: shiftWindow.shiftDateStr,
          openingTime: shiftWindow.openingTime,
          shiftStart: shiftWindow.shiftStart.toISOString(),
          shiftEnd: shiftWindow.shiftEnd.toISOString(),
          effectiveStart: shiftWindow.effectiveStart.toISOString(),
          fechaUltimoCierre: shiftWindow.fechaUltimoCierre ? shiftWindow.fechaUltimoCierre.toISOString() : null,
          capitalBase: sumField('capitalBase'),
          enCalle: sumField('enCalle'),
          enCalleInicio: sumField('enCalleInicio'),
          efectivoInicial: capitalAsignadoRemanenteSum,
          capitalAsignadoInicial: sumField('capitalAsignadoInicial'),
          capitalAsignadoRemanente: capitalAsignadoRemanenteSum,
          totalRecaudado: totalRecaudadoSum,
          recaudoCobranza: sumField('recaudoCobranza'),
          recaudoDisponible: sumField('recaudoDisponible'),
          capitalAsignadoUtilizado: sumField('capitalAsignadoUtilizado'),
          cuotasNormales: sumField('cuotasNormales'),
          totalCobrado: sumField('totalCobrado'),
          pagosMasivos: sumField('pagosMasivos'),
          entradasRenovacion: sumField('entradasRenovacion'),
          liquidacionesMora: sumField('liquidacionesMora'),
          descuentosRetenidos: sumField('descuentosRetenidos'),
          descuentosRetenidosEnCaja: sumField('descuentosRetenidosEnCaja'),
          incluirDescuentosEnCaja: perRouteData.every(item => item?.incluirDescuentosEnCaja !== false),
          tieneDescuentosBonoCobrador: perRouteData.some(item => item?.incluirDescuentosEnCaja === false),
          prestamosNuevos: sumField('prestamosNuevos'),
          totalPrestado: sumField('totalPrestado'),
          desembolsosRenovacion: sumField('desembolsosRenovacion'),
          totalDesembolsado: totalDesembolsadoSum,
          prestadoCapitalAsignado: sumField('prestadoCapitalAsignado'),
          salidaCapitalAsignadoRenovacion: sumField('salidaCapitalAsignadoRenovacion'),
          prestamosNuevosRecaudo: sumField('prestamosNuevosRecaudo'),
          desembolsosNetosRenovacion: sumField('desembolsosNetosRenovacion'),
          dineroEnCalleNuevos: sumField('dineroEnCalleNuevos'),
          flujoNetoDia: totalRecaudadoSum - totalDesembolsadoSum,
          totalEntregar: sumField('totalEntregar')
        };
      }
    }

    // Obtener ventana estricta de la jornada operativa según Regla de las 6:00 AM (06:00:00 AM hoy a 05:59:59.999 AM mañana)
    const shiftWindow = await this.getRouteOperationalShiftWindow(route || targetRouteId, targetDate, agentUserObj?.username);
    const todayStr = shiftWindow.shiftDateStr;

    // 1. Capital Base (Inversión consolidada de rutas activas o ruta individual)
    let capitalBase = 0;
    if (route) {
      capitalBase = Number(route.capital !== undefined && route.capital !== null ? route.capital : (route.monto_inicial || 0));
    } else if (targetRouteId === 'ALL') {
      capitalBase = (allRoutes || []).reduce((sum, r) => sum + Number(r.capital !== undefined && r.capital !== null ? r.capital : (r.monto_inicial || 0)), 0);
    }

    // Si no hay ruta específica ni capital definido en la ruta, consultar inyecciones de capital o liquidez real de caja (Mi Negocio)
    if (!route && capitalBase <= 0 && targetRouteId) {
      try {
        const realBase = Number(await this.getRealBaseCapital(targetRouteId)) || 0;
        if (realBase > 0) {
          capitalBase = realBase;
        } else {
          const liquid = Number(await this.getLiquidCash(targetRouteId, agentUserObj)) || 0;
          if (liquid > 0) capitalBase = liquid;
        }
      } catch (_) {}
    }

    const activeRouteIds = new Set(
      targetRouteId === 'ALL'
        ? (allRoutes || []).map(r => String(r.id || '').trim().toLowerCase()).filter(Boolean)
        : (targetRouteId ? [String(targetRouteId).trim().toLowerCase()] : [])
    );
    const activeAgentUsernames = new Set();
    const activeAgentNames = new Set();
    const addAgentTokens = (raw, targetSet) => {
      if (!raw) return;
      String(raw).split(/[,;|]+/).forEach(tok => {
        const clean = tok.trim().toLowerCase();
        if (clean) targetSet.add(clean);
      });
    };
    if (targetRouteId === 'ALL') {
      (allRoutes || []).forEach(r => {
        addAgentTokens(r?.agentUsername, activeAgentUsernames);
        addAgentTokens(r?.agent_id, activeAgentUsernames);
        addAgentTokens(r?.agentName, activeAgentNames);
      });
    } else if (route) {
      addAgentTokens(route.agentUsername, activeAgentUsernames);
      addAgentTokens(route.agent_id, activeAgentUsernames);
      addAgentTokens(route.agentName, activeAgentNames);
    }
    if (agentUserObj) {
      addAgentTokens(agentUserObj.username, activeAgentUsernames);
      addAgentTokens(agentUserObj.id, activeAgentUsernames);
      addAgentTokens(agentUserObj.name, activeAgentNames);
    }

    const agentName = route?.agentName || agentUserObj?.name || agentUserObj?.username || (targetRouteId === 'ALL' ? (allRoutes || []).map(r => r.agentName).filter(Boolean).join(', ') : 'Agente de Ruta');
    const routeName = route?.name || (targetRouteId === 'ALL' ? 'Consolidado General (Todas las rutas)' : 'Ruta sin asignar');

    // 2. En Calle (Cartera activa en poder de los clientes)
    const clientMap = new Map();
    (allClients || []).forEach(c => {
      if (c && c.cedula) clientMap.set(String(c.cedula).trim(), c);
    });

    const routeClients = (allClients || []).filter(c => {
      if (!c) return false;
      if (!scope.isMaster && !this.recordBelongsToScope(c, scope)) return false;
      const cRoute = String(c.routeId || c.route_id || '').trim().toLowerCase();
      const cAgent = String(c.agent_id || c.agentId || '').trim().toLowerCase();
      if (targetRouteId === 'ALL') {
        if (scope.isMaster || scope.isIndependent) return true;
        return activeRouteIds.has(cRoute) || activeAgentUsernames.has(cAgent) || activeAgentNames.has(cAgent);
      }
      if (cRoute && activeRouteIds.has(cRoute)) return true;
      if (cAgent && (activeAgentUsernames.has(cAgent) || activeAgentNames.has(cAgent))) return true;
      return false;
    });

    let enCalle = routeClients
      .filter(c => {
        const risk = String(c.risk || '').trim();
        const status = String(c.status || c.estado || '').toUpperCase();
        return risk !== 'Rojo' && risk !== 'Lista Negra' && status !== 'BLACKLISTED' && !status.includes('LIQUIDADO');
      })
      .reduce((sum, c) => sum + (Number(c.outstanding) || 0), 0);

    if (enCalle <= 0) {
      try {
        const metrics = await this.calculateRealFinancialMetrics(targetRouteId, agentUserObj);
        if (metrics && Number(metrics.carteraEnCalle) > 0) {
          enCalle = Number(metrics.carteraEnCalle);
        }
      } catch (eM) {}
    }

    // FÓRMULA BASE: Efectivo en Bolsillo Inicial preliminar
    let efectivoInicial = Math.round(capitalBase);

    const migrationRouteCtx = route || allRoutes;
    const doesPaymentBelong = (p) => {
      if (!p) return false;
      if (this.isMigratedPayment(p, migrationRouteCtx)) return false;
      const pId = String(p.id || '').trim();
      if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return false;
      const pStatus = String(p.status || '').toUpperCase();
      if (pStatus === 'NO PAGO' || pStatus === 'PENDIENTE' || pStatus === 'CANCELADO' || pStatus === 'RECHAZADO') return false;
      if (pStatus === 'LIQUIDADO_MORA' && !pId.startsWith('pay_rehab_') && !pId.startsWith('pay_liq_')) return false;
      if (pStatus === 'LIQUIDADO_POR_RENOVACION' && !pId.startsWith('pay_renov_') && Number(p.installmentNumber) !== 999) return false;
      if (Number(p.amount || 0) <= 0) return false;

      const client = clientMap.get(String(p.clientCedula || '').trim());
      const pRoute = String(p.routeId || p.route_id || client?.routeId || client?.route_id || '').trim().toLowerCase();
      const pAgent = String(p.agent_id || p.agentId || client?.agent_id || client?.agentId || '').trim().toLowerCase();
      const pAgentName = String(p.agentName || '').trim().toLowerCase();

      const matchesTargetRouteOrAgent = (
        (pRoute && activeRouteIds.has(pRoute)) ||
        (pAgent && (activeAgentUsernames.has(pAgent) || activeAgentNames.has(pAgent))) ||
        (pAgentName && (activeAgentNames.has(pAgentName) || activeAgentUsernames.has(pAgentName)))
      );

      if (!scope.isMaster && !this.recordBelongsToScope(p, scope)) {
        const pSupLower = String(p.supervisor_id || p.supervisorId || '').trim().toLowerCase();
        const routeSupLower = String(route?.supervisor_id || '').trim().toLowerCase();
        const belongsToOwnedRoute = Boolean(
          targetRouteId !== 'ALL' && matchesTargetRouteOrAgent &&
          (!pSupLower || (routeSupLower && pSupLower === routeSupLower) || (scope.allowedSupervisorIds && scope.allowedSupervisorIds.has(pSupLower)))
        );
        if (!belongsToOwnedRoute) return false;
      }
      if (targetRouteId === 'ALL') {
        if (scope.isMaster || scope.isIndependent) return true;
        return matchesTargetRouteOrAgent;
      }
      return matchesTargetRouteOrAgent;
    };

    // 3. Pagos estrictamente dentro de la jornada operativa [06:00:00 AM hoy, 05:59:59.999 AM mañana)
    // Cualquier transacción hecha antes de las 6:00 AM (de la jornada anterior) queda totalmente excluida.
    // Al cruzar las 6:00 AM sin cobros reales en la nueva jornada, la caja y el recaudo amanecen en $0.
    const allBelongingPayments = (allPayments || []).filter(doesPaymentBelong);
    const shiftPayments = allBelongingPayments.filter(p => this.isRecordInOperationalShift(p, shiftWindow, !targetDate));

    // Helpers de clasificación precisa de pagos
    const isRenewalPayment = (p) => {
      const pType = String(p.payment_type || '').toLowerCase();
      const pId = String(p.id || '').toLowerCase();
      const pStatus = String(p.status || '').toLowerCase();
      return pType.includes('renov') || pId.startsWith('pay_renov_') || Number(p.installmentNumber) === 999 || pStatus.includes('renov');
    };

    const isMassPayment = (p) => {
      const pStatus = String(p.status || '').toLowerCase();
      const pType = String(p.payment_type || '').toLowerCase();
      const pNotes = String(p.notes || p.nota || '').toLowerCase();
      return p.is_mass_payment === true || p.is_mass_payment === 'true' ||
             pStatus.includes('masivo') || pType.includes('masivo') || pNotes.includes('masivo');
    };

    const isMoraPayment = (p) => {
      const pStatus = String(p.status || '').toLowerCase();
      const pType = String(p.payment_type || '').toLowerCase();
      const pNotes = String(p.notes || p.nota || p.motivo || '').toLowerCase();
      const pConcept = String(p.concept || p.concepto || '').toLowerCase();
      const pId = String(p.id || '').toLowerCase();
      return pType.includes('mora') || pType.includes('rehab') || pType.includes('lista_negra') ||
             pConcept.includes('mora') || pConcept.includes('lista negra') ||
             pNotes.includes('mora') || pNotes.includes('lista negra') ||
             pId.startsWith('pay_liq_') || pId.startsWith('pay_rehab_') ||
             pStatus.includes('mora');
    };

    const isAbonoParcial = (p) => {
      const pStatus = String(p.status || '').toLowerCase();
      const pType = String(p.payment_type || '').toLowerCase();
      const pNotes = String(p.notes || p.nota || '').toLowerCase();
      if (p.is_partial === true || p.is_partial === 'true') return true;
      return pStatus.includes('abono') || pStatus.includes('parcial') ||
             pType.includes('abono') || pType.includes('parcial') ||
             pNotes.includes('abono') || pNotes.includes('parcial');
    };

    const renewalPayments = shiftPayments.filter(isRenewalPayment);
    const renewalPaymentsTotal = renewalPayments.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

    const massPayments = shiftPayments.filter(p => !isRenewalPayment(p) && isMassPayment(p));
    const pagosMasivos = massPayments.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

    const moraPayments = shiftPayments.filter(p => !isRenewalPayment(p) && !isMassPayment(p) && isMoraPayment(p));
    const liquidacionesMora = moraPayments.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

    // Cuotas y abonos individuales reales del día:
    // Incluye el 100% de los abonos/cuotas cobrados hoy que no sean renovación, pago masivo ni liquidación por mora
    // (sin descartar abonos parciales ni montos distintos a la cuota nominal diaria).
    const regularInstallmentPayments = shiftPayments.filter(p => {
      if (isRenewalPayment(p)) return false;
      if (isMassPayment(p)) return false;
      if (isMoraPayment(p)) return false;

      const amt = Math.round(Number(p.amount || 0));
      if (amt <= 0) return false;

      const pStatus = String(p.status || '').trim().toUpperCase();
      if (pStatus === 'NO PAGO' || pStatus === 'PENDIENTE' || pStatus.includes('CANCEL') || pStatus.includes('RECHAZ')) {
        return false;
      }

      return true;
    });

    const cuotasNormales = regularInstallmentPayments.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);
    const totalCobrado = (cuotasNormales + pagosMasivos);

    // 4. Créditos creados estrictamente en la jornada operativa [06:00:00 AM hoy, 05:59:59.999 AM mañana)
    // Filtramos todos los cartones/créditos reales de la jornada (excluyendo créditos migrados)
    const shiftCartones = (allCartones || []).filter(c => {
      if (!c) return false;
      if (this.isMigratedCredit(c, migrationRouteCtx)) return false;
      if (!scope.isMaster && !this.recordBelongsToScope(c, scope)) return false;
      const cRoute = String(c.route_id || c.routeId || '').trim().toLowerCase();
      const cAgent = String(c.agent_id || c.agentId || '').trim().toLowerCase();
      if (targetRouteId === 'ALL') {
        const matchesRoute = scope.isMaster || scope.isIndependent || activeRouteIds.has(cRoute) || activeAgentUsernames.has(cAgent) || activeAgentNames.has(cAgent);
        if (!matchesRoute) return false;
      } else {
        const matchesRoute = (cRoute && activeRouteIds.has(cRoute)) || (cAgent && (activeAgentUsernames.has(cAgent) || activeAgentNames.has(cAgent)));
        if (!matchesRoute) return false;
      }
      return this.isRecordInOperationalShift(c, shiftWindow, !targetDate);
    });

    const shiftCartonIds = new Set(shiftCartones.map(c => String(c.id || '').toLowerCase()).filter(Boolean));
    const shiftCartonClientIds = new Set(shiftCartones.map(c => String(c.cliente_id || '').toLowerCase()).filter(Boolean));

    // Incluir clientes de hoy que no estén duplicados en cartones (excluyendo créditos migrados)
    const shiftClients = routeClients.filter(c => {
      if (!c) return false;
      if (this.isMigratedCredit(c, migrationRouteCtx)) return false;
      const cId = String(c.id || '').toLowerCase();
      const cCed = String(c.cedula || '').toLowerCase();
      if (shiftCartonIds.has(cId) || (shiftCartonClientIds.has(cCed) && shiftCartones.length > 0)) {
        return false;
      }
      return this.isRecordInOperationalShift(c, shiftWindow, !targetDate);
    });

    const todayCredits = [...shiftCartones, ...shiftClients];

    let totalPrestado = 0;
    let desembolsosRenovacion = 0;
    let desembolsosNetosFisicosRenovacion = 0;
    let desembolsosNetosFisicosNuevos = 0;
    let entradasRenovacion = 0;
    let descuentosRetenidos = 0;

    todayCredits.forEach(c => {
      const amt = Math.round(Number(c.amount || c.monto_prestado || (c.totalDebt ? Number(c.totalDebt) / 1.2 : 0)));
      const isRenov = !!(c.isRenewal || c.is_renewal || String(c.status || c.estado || '').toLowerCase().includes('renov') || Number(c.rollover_amount || c.saldo_anterior || 0) > 0);
      const rol = Number(c.rollover_amount || c.saldo_anterior || 0);

      const seg = Number(c.segVal || c.seg_val || c.seguro || 0);
      const pap = Number(c.papVal || c.pap_val || c.papeleria || c.software || 0);
      const retFees = Number(c.retained_fees || c.retained_amount || 0);
      const discAmt = Number(c.discount_amount || c.descuento || 0);

      // Descuento exacto por papelería/software/seguro de cada transacción (ej. si hubo dos, acumula fielmente $32.000)
      let ret = Math.max(retFees, seg + pap, discAmt);
      descuentosRetenidos += Math.round(ret);

      if (isRenov) {
        desembolsosRenovacion += amt;
        const netFisico = (c.net_cash !== undefined && c.net_cash !== null && !isNaN(Number(c.net_cash)))
          ? Math.max(0, Math.round(Number(c.net_cash)))
          : Math.max(0, amt - rol - ret);
        desembolsosNetosFisicosRenovacion += netFisico;
      } else {
        totalPrestado += amt;
        const netFisico = (c.net_cash !== undefined && c.net_cash !== null && !isNaN(Number(c.net_cash)))
          ? Math.max(0, Math.round(Number(c.net_cash)))
          : Math.max(0, amt - ret);
        desembolsosNetosFisicosNuevos += netFisico;
      }
    });

    // Entradas por renovación deben reflejar única y exclusivamente el valor real de las transacciones de renovación ejecutadas en payments
    entradasRenovacion = renewalPaymentsTotal;

    // Desglose detallado de Recaudos
    // Regla de ruta: incluir_descuentos_en_caja (default true). Si es false, los descuentos quedan como bono del cobrador
    // y NO se suman a Total Recaudado Hoy ni a TOTAL EFECTIVO A ENTREGAR.
    const incluirDescuentosEnCaja = !(route && (route.incluir_descuentos_en_caja === false || route.incluir_descuentos_en_caja === 'false'));
    const descuentosParaCaja = incluirDescuentosEnCaja ? Math.round(Number(descuentosRetenidos || 0)) : 0;

    // Suma exacta del Total Recaudado Hoy:
    // Cuotas normales + pagos masivos + entradas por renovación + liquidaciones por mora + descuentosParaCaja
    const totalRecaudado = (cuotasNormales + pagosMasivos + entradasRenovacion + liquidacionesMora + descuentosParaCaja);
    const totalDesembolsado = (totalPrestado + desembolsosRenovacion);

    // Cartera en calle al inicio de la jornada (antes de los préstamos y cobros de hoy)
    const enCalleInicio = Math.max(0, enCalle - totalDesembolsado + totalCobrado);

    // Flujo operativo neto exclusivo del día (recaudos menos desembolsos):
    const flujoNetoDia = (totalRecaudado - totalDesembolsado);

    // SISTEMA INTELIGENTE DE DOBLE FUENTE DE FONDOS Y AUDITORÍA DE CAJA:
    // 1. Recaudo Disponible: Fondos frescos de cobro aún no utilizados en préstamos de hoy
    // 2. Capital Asignado Utilizado: Monto nominal total consumido para completar préstamos cuando el recaudo no alcanza
    // 3. Capital Asignado Remanente: Saldo disponible del fondo base de bolsillo del agente
    let recaudoDisponible = 0;

    // Verificar si el agente detonó explícitamente el uso de Capital Asignado mediante el botón [Aceptar] en la jornada
    let todayAuditLogs = [];
    const hasClosedToday = !targetDate && shiftWindow.effectiveStart.getTime() > shiftWindow.shiftStart.getTime();
    const effectiveStartMs = shiftWindow.effectiveStart.getTime();
    try {
      const allAuditLogs = JSON.parse(localStorage.getItem('bulapay_capital_autorizado_uso') || '[]');
      todayAuditLogs = allAuditLogs.filter(log => {
        if (this.isMigratedCashMovement(log, migrationRouteCtx)) return false;
        if (log.shiftDateStr && log.shiftDateStr === todayStr && (log.aceptadoPorAgente === true || Number(log.capitalAsignadoUtilizado) > 0)) {
          if (!scope.isMaster && log.supervisorId && scope.supLower && String(log.supervisorId).trim().toLowerCase() !== scope.supLower) return false;
          if (targetRouteId && targetRouteId !== 'ALL') {
            if (!log.routeId || String(log.routeId) !== String(targetRouteId)) return false;
          } else if (!scope.isMaster && !scope.isIndependent) {
            const logRoute = String(log.routeId || '').trim().toLowerCase();
            const logAgent = String(log.agentUsername || '').trim().toLowerCase();
            if (!(logRoute && activeRouteIds.has(logRoute)) && !(logAgent && activeAgentUsernames.has(logAgent))) return false;
          }
          if (hasClosedToday) {
            const logMs = log.timestamp ? new Date(log.timestamp).getTime() : 0;
            if (!logMs || logMs < effectiveStartMs) return false;
          }
          return true;
        }
        return false;
      });
    } catch (eA) {}

    // Sincronización transparente con caja_movimientos de Supabase (aislada por supervisor/ruta)
    try {
      const supabase = await initSupabase();
      if (supabase && (scope.isMaster || scope.supId || (targetRouteId && targetRouteId !== 'ALL'))) {
        const baseDayMs = new Date(`${todayStr}T12:00:00-05:00`).getTime();
        const prevDayStr = new Date(baseDayMs - 86400000).toISOString().split('T')[0];
        const nextDayStr = new Date(baseDayMs + 86400000).toISOString().split('T')[0];
        const buildMovQuery = (routeFilterMode = 'both') => {
          let q = supabase.from('caja_movimientos')
            .select('*')
            .eq('type', 'egreso_capital_asignado')
            .gte('date', prevDayStr)
            .lte('date', nextDayStr);
          if (targetRouteId && targetRouteId !== 'ALL') {
            if (routeFilterMode === 'both') {
              q = q.or(`route_id.eq."${targetRouteId}",routeId.eq."${targetRouteId}"`);
            } else if (routeFilterMode === 'route_id') {
              q = q.eq('route_id', targetRouteId);
            } else if (routeFilterMode === 'routeId') {
              q = q.eq('routeId', targetRouteId);
            }
          } else if (!scope.isMaster && activeRouteIds.size > 0) {
            const ownedIds = (allRoutes || []).map(r => r.id).filter(Boolean);
            if (ownedIds.length > 0 && routeFilterMode !== 'none') {
              q = q.in(routeFilterMode === 'routeId' ? 'routeId' : 'route_id', ownedIds);
            }
          } else if (!scope.isMaster && !scope.isIndependent && activeRouteIds.size === 0) {
            q = null;
          }
          return q;
        };

        let dbMovs = [];
        let errMovs = null;
        for (const mode of (targetRouteId && targetRouteId !== 'ALL' ? ['both', 'route_id', 'routeId', 'none'] : ['route_id', 'routeId', 'none'])) {
          const qAttempt = buildMovQuery(mode);
          if (!qAttempt) break;
          const res = await qAttempt;
          if (!res.error) {
            dbMovs = res.data || [];
            errMovs = null;
            break;
          }
          errMovs = res.error;
        }

        if (!errMovs && dbMovs && dbMovs.length > 0) {
          const routeCapRef = Math.max(0, Math.round(Number(route?.capital || 0)));
          const targetRouteLower = (targetRouteId && targetRouteId !== 'ALL') ? String(targetRouteId).trim().toLowerCase() : '';
          const routeSupLower = String(route?.supervisor_id || '').trim().toLowerCase();
          dbMovs.forEach(m => {
            if (this.isMigratedCashMovement(m, migrationRouteCtx)) return;
            const mRouteLower = String(m.route_id || m.routeId || '').trim().toLowerCase();
            if (targetRouteLower && mRouteLower && mRouteLower !== targetRouteLower) return;
            const mSupLower = String(m.supervisor_id || m.supervisorId || '').trim().toLowerCase();
            const mAgentLower = String(m.agent_id || m.agentId || '').trim().toLowerCase();
            const belongsToOwnedRoute = Boolean(
              route && targetRouteLower && mRouteLower === targetRouteLower &&
              (!mSupLower || mSupLower === routeSupLower || (mAgentLower && activeAgentUsernames.has(mAgentLower)))
            );
            if (!scope.isMaster && !this.recordBelongsToScope(m, scope) && !belongsToOwnedRoute) return;
            if (m.created_at) {
              if (!this.isRecordInOperationalShift(m, shiftWindow, false)) return;
            } else if (String(m.date || '').trim().split('T')[0] !== todayStr) {
              return;
            }
            if (hasClosedToday) {
              const movMs = m.created_at ? new Date(m.created_at).getTime() : 0;
              if (!movMs || movMs < effectiveStartMs) return;
            }
            if (!todayAuditLogs.some(l => l.id === m.id)) {
              const isRenovDB = m.is_renewal === true || m.is_renewal === 'true' || String(m.concept || '').toLowerCase().includes('renov');
              let parsedRem = (m.capital_remanente_nuevo !== undefined && m.capital_remanente_nuevo !== null && !isNaN(Number(m.capital_remanente_nuevo)))
                ? Number(m.capital_remanente_nuevo)
                : undefined;
              const remMatch = String(m.notes || m.concept || '').match(/\[REM:(\d+)\]/i);
              const hasExplicitRem = !!remMatch;
              if (remMatch) {
                const tagVal = Number(remMatch[1]);
                if (parsedRem === undefined || (parsedRem === 0 && (tagVal > 0 || routeCapRef > 0))) {
                  parsedRem = tagVal;
                }
              }
              todayAuditLogs.push({
                id: m.id,
                routeId: m.route_id || m.routeId,
                agentUsername: m.agent_id,
                shiftDateStr: m.date,
                timestamp: m.created_at || null,
                capitalAsignadoUtilizado: Number(m.amount || 0),
                montoPrestamo: Number(m.amount || 0),
                // capital_remanente_nuevo guardado en Supabase por registrarUsoCapitalAsignado
                capitalRemanenteNuevo: parsedRem,
                hasExplicitRem: hasExplicitRem,
                isRenewal: isRenovDB,
                is_renewal: isRenovDB
              });
            }
          });
        }
      }
    } catch (eDbMov) {
      console.warn("Aviso consultando caja_movimientos en getCierreCajaDataForRoute:", eDbMov);
    }

    // Ordenar siempre por fecha de creación para que el último log sea determinísticamente el más reciente
    todayAuditLogs.sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return ta - tb;
    });

    // Definición estricta de fondos frescos de cobranza del día (cuotas, pagos masivos, liquidaciones, entradas renovación):
    // EXCLUYE totalmente los descuentos de papelería/software (que son ingresos netos de caja a entregar, JAMÁS dinero para prestar)
    const recaudoCobranza = (cuotasNormales + pagosMasivos + entradasRenovacion + liquidacionesMora);

    // =========================================================================
    // DESGLOSE EXACTO DEL TOTAL PRESTADO EN 4 LÍNEAS NOMINALES INDEPENDIENTES:
    // 1. Capital Asignado por el Supervisor: Cualquier crédito nuevo cubierto con fondos del capital asignado
    // 2. Salida de Capital Asignado por Renovación: Renovaciones cubiertas con fondos del capital asignado
    // 3. Préstamos Nuevos / Recaudo Diario: Reservado ÚNICAMENTE para dinero que provenga de cobranzas de la calle
    // 4. Desembolsos Netos por Renovación: Renovaciones cubiertas con recaudo fresco
    // =========================================================================
    let capUsadoRenovAudit = 0;
    let capUsadoNuevosAudit = 0;
    todayAuditLogs.forEach(l => {
      const amt = Math.round(Number(l.capitalAsignadoUtilizado || l.montoPrestamo || 0));
      if (l.isRenewal === true || l.is_renewal === true) {
        capUsadoRenovAudit += amt;
      } else {
        capUsadoNuevosAudit += amt;
      }
    });

    let prestadoCapitalFinal = 0;            // 1. Capital Asignado por el Supervisor (Créditos Nuevos)
    let salidaCapitalRenovacionFinal = 0;    // 2. Salida de Capital Asignado por Renovación
    let prestamosNuevosRecaudoFinal = 0;     // 3. Préstamos Nuevos / Recaudo Diario
    let desembolsosNetosRenovacionFinal = 0; // 4. Desembolsos Netos por Renovación

    // Determinar la disponibilidad real de Capital Asignado de la ruta (Fondo Base del Supervisor)
    const capitalBaseDisponible = Math.max(0, capitalBase > 0 ? capitalBase : Number(route?.capital || 0));

    if (capUsadoNuevosAudit > 0 || capUsadoRenovAudit > 0) {
      // Uso nominal registrado explícitamente en auditoría / movimientos
      const capUsadoTotalAudit = capUsadoNuevosAudit + capUsadoRenovAudit;
      prestadoCapitalFinal = Math.min(totalPrestado, capUsadoNuevosAudit);
      salidaCapitalRenovacionFinal = Math.min(desembolsosRenovacion, capUsadoRenovAudit);
      let auditRestante = Math.max(0, capUsadoTotalAudit - prestadoCapitalFinal - salidaCapitalRenovacionFinal);
      if (auditRestante > 0) {
        const addNuevo = Math.min(Math.max(0, totalPrestado - prestadoCapitalFinal), auditRestante);
        prestadoCapitalFinal += addNuevo;
        auditRestante -= addNuevo;
        const addRenov = Math.min(Math.max(0, desembolsosRenovacion - salidaCapitalRenovacionFinal), auditRestante);
        salidaCapitalRenovacionFinal += addRenov;
      }
      prestamosNuevosRecaudoFinal = Math.max(0, totalPrestado - prestadoCapitalFinal);
      desembolsosNetosRenovacionFinal = Math.max(0, desembolsosRenovacion - salidaCapitalRenovacionFinal);
    } else if (totalDesembolsado > 0) {
      // REGLA ESTRICTA DE PRIORIDAD DE FONDO BASE DEL SUPERVISOR:
      // Cualquier crédito nuevo otorgado por el cobrador teniendo Capital Asignado asignado por el supervisor
      // se asigna DIRECTA y EXCLUSIVAMENTE a "Capital Asignado por el Supervisor",
      // preservando la línea de "Recaudo Diario" ÚNICAMENTE si no había capital base o para el exceso.
      if (capitalBaseDisponible > 0) {
        // El Capital Asignado cubre en primer lugar los créditos nuevos en su valor nominal
        prestadoCapitalFinal = Math.min(totalPrestado, capitalBaseDisponible);
        const remanenteParaRenov = Math.max(0, capitalBaseDisponible - prestadoCapitalFinal);
        salidaCapitalRenovacionFinal = Math.min(desembolsosRenovacion, remanenteParaRenov);

        // Solo el excedente de créditos que sobrepase el Capital Asignado se toma de cobranzas de la calle
        prestamosNuevosRecaudoFinal = Math.max(0, totalPrestado - prestadoCapitalFinal);
        desembolsosNetosRenovacionFinal = Math.max(0, desembolsosRenovacion - salidaCapitalRenovacionFinal);
      } else {
        // Si la ruta no cuenta con Capital Asignado del supervisor ($0 base), se financió de la cobranza diaria
        prestadoCapitalFinal = 0;
        salidaCapitalRenovacionFinal = 0;
        prestamosNuevosRecaudoFinal = totalPrestado;
        desembolsosNetosRenovacionFinal = desembolsosRenovacion;
      }
    }
    const capitalAsignadoUtilizadoFinal = Math.round(prestadoCapitalFinal + salidaCapitalRenovacionFinal);

    // Cuadre matemático estricto: la suma de las 4 líneas debe ser idéntica a totalDesembolsado
    const sumaLineas = prestadoCapitalFinal + salidaCapitalRenovacionFinal + prestamosNuevosRecaudoFinal + desembolsosNetosRenovacionFinal;
    if (sumaLineas !== totalDesembolsado) {
      const diff = totalDesembolsado - sumaLineas;
      if (totalPrestado >= (prestadoCapitalFinal + diff) && (prestadoCapitalFinal + diff) >= 0) {
        prestadoCapitalFinal += diff;
      } else {
        desembolsosNetosRenovacionFinal += diff;
      }
    }

    // Sincronización del Capital Asignado Remanente (Efectivo en Bolsillo Real del Agente)
    const routeCapitalBD = Math.max(0, Math.round(
      route && route.capital !== undefined && route.capital !== null
        ? Number(route.capital)
        : Number(capitalBase || 0)
    ));
    const capitalAsignadoInicialFinal = Math.round(capitalBase > 0 ? capitalBase : Number(route?.capital || 0));

    // El Capital Asignado Remanente (Bolsillo Actual):
    // PRIORIDAD 1: Si hay logs del día con capitalRemanenteNuevo > 0 → remanente explícito y exacto
    //              (registros donde registrarUsoCapitalAsignado lo guardó)
    // PRIORIDAD 2: Si el log tiene capitalRemanenteNuevo === 0:
    //              validar contra route.capital en BD para evitar que un DEFAULT 0 de columna omitida tumbe el saldo a $0
    // PRIORIDAD 3: Si hay log sin remanente válido, registrarUsoCapitalAsignado ya actualizó routes.capital en BD
    // PRIORIDAD 4: Sin logs → descontar el capital asignado utilizado hoy del capital base
    let capitalAsignadoRemanenteFinal = 0;
    if (todayAuditLogs.length > 0) {
      const lastLog = todayAuditLogs[todayAuditLogs.length - 1];
      const remLog = (lastLog && lastLog.capitalRemanenteNuevo !== undefined && lastLog.capitalRemanenteNuevo !== null && !isNaN(Number(lastLog.capitalRemanenteNuevo)))
        ? Number(lastLog.capitalRemanenteNuevo)
        : -1;
      if (remLog > 0) {
        // Remanente explícito positivo del log → fuente de verdad
        capitalAsignadoRemanenteFinal = Math.round(remLog);
      } else if (remLog === 0) {
        capitalAsignadoRemanenteFinal = (lastLog && lastLog.hasExplicitRem) ? 0 : (routeCapitalBD > 0 ? routeCapitalBD : 0);
      } else {
        // Log existe pero sin capitalRemanenteNuevo válido → routes.capital en BD ya refleja el descuento de registrarUsoCapitalAsignado
        capitalAsignadoRemanenteFinal = routeCapitalBD > 0
          ? routeCapitalBD
          : Math.max(0, Math.round(capitalAsignadoInicialFinal - capitalAsignadoUtilizadoFinal));
      }
    } else if (capitalAsignadoInicialFinal > 0) {
      // Sin logs de auditoría: verificar si routes.capital en BD ya refleja el descuento de hoy
      // (ej. otro supervisor consultando desde otro navegador si el log aún no coincidió) para no descontar doble.
      let handledWithoutDoubleDeduct = false;
      if (route && targetRouteId && targetRouteId !== 'ALL' && capitalAsignadoUtilizadoFinal > 0) {
        try {
          const [injList, cierresList] = await Promise.all([
            this.getCapitalInjections(targetRouteId),
            this.getHistorialCierres(targetRouteId)
          ]);
          const effectiveMs = shiftWindow.effectiveStart.getTime();
          const prevCierre = (cierresList || []).find(c => {
            const cMs = c && (c.fecha_cierre || c.created_at) ? new Date(c.fecha_cierre || c.created_at).getTime() : 0;
            return cMs > 0 && cMs < effectiveMs;
          });
          let capitalInicioJornada = 0;
          if (prevCierre) {
            const prevMs = new Date(prevCierre.fecha_cierre || prevCierre.created_at).getTime();
            const prevRem = Math.max(0, Math.round(Number(
              prevCierre.detalles?.capital_asignado_remanente ??
              prevCierre.efectivo_inicial ??
              0
            )));
            const injAfterPrev = (injList || [])
              .filter(i => {
                const st = String(i?.status || '').toLowerCase();
                if (st.includes('rechaz') || st.includes('cancel')) return false;
                const iMs = i?.created_at ? new Date(i.created_at).getTime() : (i?.date ? new Date(`${String(i.date).split('T')[0]}T12:00:00-05:00`).getTime() : 0);
                return iMs > prevMs;
              })
              .reduce((s, i) => s + Math.round(Number(i?.amount || 0)), 0);
            capitalInicioJornada = Math.max(0, prevRem + injAfterPrev);
          } else if (Array.isArray(injList) && injList.length > 0) {
            capitalInicioJornada = Math.max(0, injList
              .filter(i => {
                const st = String(i?.status || '').toLowerCase();
                return !st.includes('rechaz') && !st.includes('cancel');
              })
              .reduce((s, i) => s + Math.round(Number(i?.amount || 0)), 0));
          }

          if (capitalInicioJornada > 0) {
            if (routeCapitalBD <= Math.max(0, capitalInicioJornada - capitalAsignadoUtilizadoFinal)) {
              // routes.capital ya fue rebajado en BD por registrarUsoCapitalAsignado
              capitalAsignadoRemanenteFinal = routeCapitalBD;
            } else {
              capitalAsignadoRemanenteFinal = Math.max(0, Math.round(capitalInicioJornada - capitalAsignadoUtilizadoFinal));
            }
            handledWithoutDoubleDeduct = true;
          }
        } catch (_) {}
      }
      if (!handledWithoutDoubleDeduct) {
        capitalAsignadoRemanenteFinal = Math.max(0, Math.round(capitalAsignadoInicialFinal - capitalAsignadoUtilizadoFinal));
      }
    } else {
      capitalAsignadoRemanenteFinal = 0;
    }

    efectivoInicial = capitalAsignadoRemanenteFinal;

    // =========================================================================
    // 3. AISLAMIENTO DEL RECAUDO DIARIO Y EFECTIVO NETO A ENTREGAR
    // Solo los préstamos financiados con recaudo del día restan del recaudo físico.
    // El Capital Asignado del supervisor corre por cuerda contable separada (se descuenta completo por renovación).
    // Los conceptos descontados al cliente en renovaciones (entradasRenovacion + descuentosRetenidos)
    // se suman limpiamente al recaudo y al efectivo a entregar al supervisor sin volver al capital asignado.
    // Fórmula: (Recaudo Neto Cobranza - Préstamos con Recaudo) + Descuentos Retenidos
    // =========================================================================
    const prestadoConRecaudo = Math.max(0, Math.round(Number(prestamosNuevosRecaudoFinal || 0) + Number(desembolsosNetosRenovacionFinal || 0)));
    const recaudoNetoOperativo = Math.max(0, Math.round(Number(recaudoCobranza || 0) - prestadoConRecaudo));
    const totalEntregar = Math.round(recaudoNetoOperativo + descuentosParaCaja);
    recaudoDisponible = recaudoNetoOperativo;
    const dineroEnCalleNuevos = totalDesembolsado;
return {
      routeId: targetRouteId || null,
      routeName,
      agentName,
      agentUsername: agentUserObj?.username || route?.agentUsername || '',
      dateStr: todayStr,
      openingTime: shiftWindow.openingTime,
      shiftStart: shiftWindow.shiftStart.toISOString(),
      shiftEnd: shiftWindow.shiftEnd.toISOString(),
      effectiveStart: shiftWindow.effectiveStart.toISOString(),
      fechaUltimoCierre: shiftWindow.fechaUltimoCierre ? shiftWindow.fechaUltimoCierre.toISOString() : null,
      capitalBase: Math.round(capitalBase),
      enCalle: Math.round(enCalle),
      enCalleInicio: Math.round(enCalleInicio),
      efectivoInicial: Math.round(efectivoInicial),
      capitalAsignadoInicial: Math.round(capitalAsignadoInicialFinal),
      capitalAsignadoRemanente: Math.round(capitalAsignadoRemanenteFinal),
      totalRecaudado: Math.round(totalRecaudado),
      recaudoCobranza: Math.round(recaudoCobranza),
      recaudoDisponible: Math.round(recaudoDisponible),
      capitalAsignadoUtilizado: capitalAsignadoUtilizadoFinal,
      cuotasNormales: Math.round(cuotasNormales),
      totalCobrado: Math.round(totalCobrado),
      pagosMasivos: Math.round(pagosMasivos),
      entradasRenovacion: Math.round(entradasRenovacion),
      liquidacionesMora: Math.round(liquidacionesMora),
      descuentosRetenidos: Math.round(descuentosRetenidos),
      descuentosRetenidosEnCaja: Math.round(descuentosParaCaja),
      incluirDescuentosEnCaja: incluirDescuentosEnCaja,
      prestamosNuevos: Math.round(totalPrestado),
      totalPrestado: Math.round(totalPrestado),
      desembolsosRenovacion: Math.round(desembolsosRenovacion),
      totalDesembolsado: Math.round(totalDesembolsado),
      prestadoCapitalAsignado: Math.round(prestadoCapitalFinal),
      salidaCapitalAsignadoRenovacion: Math.round(salidaCapitalRenovacionFinal),
      prestamosNuevosRecaudo: Math.round(prestamosNuevosRecaudoFinal),
      desembolsosNetosRenovacion: Math.round(desembolsosNetosRenovacionFinal),
      dineroEnCalleNuevos: Math.round(dineroEnCalleNuevos),
      flujoNetoDia: Math.round(flujoNetoDia),
      totalEntregar: Math.round(totalEntregar)
    };
  },

  // Consulta en tiempo real de Doble Fuente de Fondos para el Agente
  async getDobleFuenteFondos(routeId = null, agentUserObj = null, forceRefresh = false) {
    try {
      if (forceRefresh) {
        this.invalidateCache('routes_');
        this.invalidateCache('scope_');
        this.invalidateCache('payments_');
        this.invalidateCache('cartones_');
        this.invalidateCache('active_credits_');
      }
      const data = await this.getCierreCajaDataForRoute(routeId, agentUserObj);
      const recaudoDisponibleHoy = Math.max(0, Math.round(Number(data.recaudoDisponible || 0)));
      const capitalAsignadoRemanente = Math.max(0, Math.round(Number(data.capitalAsignadoRemanente || 0)));
      // Regla BulaPay: El recaudo del día SOLO pasa a mostrarse en Capital Disponible cuando el capital asignado está en $0.
      const capitalDisponibleTotal = capitalAsignadoRemanente > 0 ? capitalAsignadoRemanente : recaudoDisponibleHoy;
      return {
        routeId: data.routeId,
        shiftDateStr: data.dateStr,
        recaudoTotalHoy: Number(data.totalRecaudado || 0),
        recaudoDisponibleHoy: recaudoDisponibleHoy,
        capitalAsignadoInicial: Number(data.efectivoInicial || 0),
        capitalAsignadoRemanente: capitalAsignadoRemanente,
        capitalDisponibleTotal: capitalDisponibleTotal,
        capitalAsignadoUtilizadoHoy: Number(data.capitalAsignadoUtilizado || 0),
        totalDesembolsadoHoy: Number(data.totalDesembolsado || 0),
        totalEntregar: Number(data.totalEntregar || 0)
      };
    } catch (err) {
      console.error("Error al obtener doble fuente de fondos:", err);
      return {
        routeId: routeId,
        shiftDateStr: new Date().toISOString().split('T')[0],
        recaudoTotalHoy: 0,
        recaudoDisponibleHoy: 0,
        capitalAsignadoInicial: 0,
        capitalAsignadoRemanente: 0,
        capitalDisponibleTotal: 0,
        capitalAsignadoUtilizadoHoy: 0,
        totalDesembolsadoHoy: 0,
        totalEntregar: 0
      };
    }
  },

  // Registro auditable de uso de Capital Asignado Remanente por el Agente
  async registrarUsoCapitalAsignado({ routeId, agentUsername, shiftDateStr, montoPrestamo, recaudoDisponible, capitalAsignadoUtilizado, capitalRemanenteNuevo, isRenewal = false }) {
    try {
      const currentUser = this.getCurrentUser();
      let effectiveRouteId = routeId ? String(routeId).trim() : '';
      let routeObj = null;

      if (effectiveRouteId) {
        try {
          routeObj = await this.getRouteById(effectiveRouteId, true);
        } catch (_) {}
      }
      if (!routeObj && typeof this.getRouteForCurrentUser === 'function') {
        try {
          routeObj = await this.getRouteForCurrentUser(true);
          if (routeObj && routeObj.id) {
            effectiveRouteId = String(routeObj.id).trim();
          }
        } catch (_) {}
      }
      if (!effectiveRouteId && currentUser) {
        const fallbackRouteId = currentUser.routeId || currentUser.route_id || (typeof this.getActiveRouteIdForUser === 'function' ? await this.getActiveRouteIdForUser(currentUser) : null);
        if (fallbackRouteId) effectiveRouteId = String(fallbackRouteId).trim();
      }
      if (!routeObj && effectiveRouteId) {
        try { routeObj = await this.getRouteById(effectiveRouteId, true); } catch (_) {}
      }
      if (routeObj && this.isRouteInMigrationWindow(routeObj)) {
        console.log(`[BulaPay] Modo Migración (24h) activo en ruta ${effectiveRouteId}: omitiendo descuento de capital y fila en caja_movimientos.`);
        return null;
      }

      const routeSupId = routeObj && routeObj.supervisor_id ? routeObj.supervisor_id : null;
      const supId = routeSupId || (currentUser ? await this.getSupervisorIdForUser(currentUser) : null) || this.getSupervisorId();
      const cleanMontoPrestamo = Math.max(0, Math.round(Number(montoPrestamo) || 0));
      const cleanRecaudoDisponible = Math.max(0, Math.round(Number(recaudoDisponible) || 0));
      const cleanCapitalUtilizado = Math.max(0, Math.round(Number(capitalAsignadoUtilizado) || 0));
      const computedFallbackRem = routeObj && routeObj.capital !== undefined && routeObj.capital !== null
        ? Math.max(0, Math.round(Number(routeObj.capital) - cleanCapitalUtilizado))
        : 0;
      const cleanCapitalRemanente = (capitalRemanenteNuevo !== undefined && capitalRemanenteNuevo !== null && !isNaN(Number(capitalRemanenteNuevo)))
        ? Math.max(0, Math.round(Number(capitalRemanenteNuevo)))
        : computedFallbackRem;

      const effectiveShiftDate = String(shiftDateStr || this.getColombiaOperationalDateStr(new Date()));
      const resolvedAgentUsername = String(agentUsername || (currentUser && (currentUser.username || currentUser.id)) || '').trim();

      const record = {
        id: 'cap_uso_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        supervisorId: supId || null,
        routeId: effectiveRouteId,
        agentUsername: resolvedAgentUsername,
        shiftDateStr: effectiveShiftDate,
        montoPrestamo: cleanMontoPrestamo,
        recaudoDisponible: cleanRecaudoDisponible,
        capitalAsignadoUtilizado: cleanCapitalUtilizado,
        capitalRemanenteNuevo: cleanCapitalRemanente,
        hasExplicitRem: true,
        timestamp: new Date().toISOString(),
        aceptadoPorAgente: true,
        isRenewal: !!isRenewal,
        is_renewal: !!isRenewal
      };

      const allRecords = JSON.parse(localStorage.getItem('bulapay_capital_autorizado_uso') || '[]');
      allRecords.push(record);
      localStorage.setItem('bulapay_capital_autorizado_uso', JSON.stringify(allRecords.slice(-200)));

      // 1. Restar inmediatamente y persistir en Supabase el Capital Asignado / Efectivo en Bolsillo de la ruta
      if (effectiveRouteId) {
        try {
          const supabase = await initSupabase();
          if (supabase) {
            const { data: upData, error: errUpRoute } = await supabase
              .from('routes')
              .update({ capital: cleanCapitalRemanente })
              .eq('id', effectiveRouteId)
              .select('id, capital');
            if (errUpRoute) {
              console.warn("Aviso al actualizar capital de ruta en Supabase:", errUpRoute);
            } else if (!upData || upData.length === 0) {
              console.warn(`Aviso: UPDATE en routes no afectó filas para routeId="${effectiveRouteId}".`);
            }
          }
        } catch (eUpRoute) {
          console.warn("Aviso al actualizar capital de ruta en Supabase:", eUpRoute);
        }
        if (this.routesCache) {
          const cachedRoute = this.routesCache.find(r => String(r.id) === effectiveRouteId);
          if (cachedRoute) cachedRoute.capital = cleanCapitalRemanente;
        }
        try {
          const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
          const lrIdx = Array.isArray(localRoutes) ? localRoutes.findIndex(r => String(r.id) === effectiveRouteId) : -1;
          if (lrIdx !== -1) {
            localRoutes[lrIdx].capital = cleanCapitalRemanente;
            localStorage.setItem('bulapay_routes', JSON.stringify(localRoutes));
          }
        } catch (_) {}
        try {
          const cachedActive = JSON.parse(localStorage.getItem('bulapay_active_route') || 'null');
          if (cachedActive && String(cachedActive.id) === effectiveRouteId) {
            cachedActive.capital = cleanCapitalRemanente;
            localStorage.setItem('bulapay_active_route', JSON.stringify(cachedActive));
          } else if (routeObj && String(routeObj.id) === effectiveRouteId) {
            localStorage.setItem('bulapay_active_route', JSON.stringify({ ...routeObj, capital: cleanCapitalRemanente }));
          }
        } catch (_) {}
        this._currentUserRouteCache = null;
        this._currentUserRouteCacheTime = 0;
        this.invalidateCache('routes_');
        this.invalidateCache('scope_');
        try {
          window.dispatchEvent(new CustomEvent('bulapay-capital-updated', { detail: { routeId: effectiveRouteId, newCapital: cleanCapitalRemanente } }));
          const bc = new BroadcastChannel('bulapay_sync');
          bc.postMessage({ type: 'capital-updated', routeId: effectiveRouteId, newCapital: cleanCapitalRemanente });
          bc.close();
        } catch (_) {}
      }

      // 2. Dejar constancia auditable en la base de datos (caja_movimientos)
      try {
        const supabase = await initSupabase();
        if (supabase) {
          const baseConcept = record.isRenewal
            ? `Uso de Capital Asignado por Renovación ($${record.capitalAsignadoUtilizado})`
            : `Uso de Capital Asignado Autorizado por Agente ($${record.capitalAsignadoUtilizado})`;
          const movPayload = {
            id: record.id,
            type: 'egreso_capital_asignado',
            amount: record.capitalAsignadoUtilizado,
            agent_id: record.agentUsername,
            route_id: effectiveRouteId || null,
            routeId: effectiveRouteId || null,
            supervisor_id: supId || null,
            concept: baseConcept,
            notes: `[REM:${cleanCapitalRemanente}]`,
            date: record.shiftDateStr,
            created_at: record.timestamp,
            capital_remanente_nuevo: cleanCapitalRemanente,
            is_renewal: record.isRenewal ? true : false
          };
          const optionalCols = ['supervisor_id', 'is_renewal', 'capital_remanente_nuevo', 'notes', 'concept', 'route_id', 'routeId'];
          let payloadAttempt = { ...movPayload };
          for (let attempt = 0; attempt <= optionalCols.length; attempt++) {
            const { error: movErr } = await supabase.from('caja_movimientos').insert([payloadAttempt]);
            if (!movErr) break;
            const msg = String(movErr.message || '').toLowerCase();
            const colToStrip = optionalCols.find(col => col in payloadAttempt && msg.includes(col.toLowerCase()));
            if (!colToStrip) {
              console.warn("Aviso al insertar egreso_capital_asignado en caja_movimientos:", movErr.message);
              break;
            }
            delete payloadAttempt[colToStrip];
            if (!('capital_remanente_nuevo' in payloadAttempt) && !('notes' in payloadAttempt) && ('concept' in payloadAttempt)) {
              payloadAttempt.concept = `${baseConcept} [REM:${cleanCapitalRemanente}]`;
            }
          }
        }
      } catch (eDb) {
        console.warn("Aviso al registrar auditoría en caja_movimientos:", eDb);
      }

      return record;
    } catch (err) {
      console.warn("Aviso al registrar uso de capital asignado:", err);
      return null;
    }
  },

  _isArchivedJornadaIncomplete(rec) {
    if (!rec) return false;
    if (rec._needsHydration === true) return true;
    let det = rec.detalles;
    if (typeof det === 'string') {
      try { det = JSON.parse(det); } catch (_) { det = null; }
    }
    if (!det || typeof det !== 'object') return true;
    const hasBreakdown = (
      det.prestado_capital_asignado !== undefined ||
      det.prestadoCapitalAsignado !== undefined ||
      det.capital_asignado !== undefined ||
      det.prestamos_nuevos_recaudo !== undefined ||
      det.prestamosNuevosRecaudo !== undefined ||
      det.desembolsos_netos_renovacion !== undefined ||
      det.desembolsosNetosRenovacion !== undefined ||
      det.descuentos_retenidos !== undefined ||
      det.descuentosRetenidos !== undefined ||
      det.efectivo_neto_a_entregar !== undefined ||
      det.efectivo_neto_entregar !== undefined
    );
    return !hasBreakdown;
  },

  _buildArchivedJornadaSnapshotFromData(data, { routeId = null, agentId = null, tipoCierre = 'manual', inyeccionesCapitalDia = 0, extraDetalles = {} } = {}) {
    const cleanRouteId = (data?.routeId && data.routeId !== 'ALL') ? data.routeId : (routeId && routeId !== 'ALL' ? routeId : null);
    const incluirDescuentosEnCaja = data?.incluirDescuentosEnCaja !== false;
    const descuentosRetenidosRaw = Math.round(Number(data?.descuentosRetenidos || 0));
    const descuentosEnCaja = Math.round(Number(data?.descuentosRetenidosEnCaja !== undefined ? data.descuentosRetenidosEnCaja : (incluirDescuentosEnCaja ? descuentosRetenidosRaw : 0)));
    const recaudoTotal = Math.round(Number(
      data?.totalRecaudado !== undefined
        ? data.totalRecaudado
        : ((data?.totalCobrado || 0) + (data?.entradasRenovacion || 0) + descuentosEnCaja + (data?.liquidacionesMora || 0))
    ));
    const totalPrestado = Math.round(Number(
      data?.totalDesembolsado !== undefined
        ? data.totalDesembolsado
        : ((data?.totalPrestado || 0) + (data?.desembolsosRenovacion || 0))
    ));
    const efectivoInicial = Math.round(Number(
      data?.capitalAsignadoRemanente !== undefined && data?.capitalAsignadoRemanente !== null
        ? data.capitalAsignadoRemanente
        : (data?.efectivoInicial || 0)
    ));
    const efectivoEntregar = Math.round(Number(data?.totalEntregar || 0));
    const prestadoCapitalAsignado = Math.round(Number(data?.prestadoCapitalAsignado || 0));
    const salidaCapitalRenovacion = Math.round(Number(data?.salidaCapitalAsignadoRenovacion || 0));
    const prestamosNuevosRecaudo = Math.round(Number(data?.prestamosNuevosRecaudo || 0));
    const desembolsosNetosRenovacion = Math.round(Number(data?.desembolsosNetosRenovacion || 0));
    const descuentosRetenidos = Math.round(Number(data?.descuentosRetenidos || 0));
    const capitalUtilizado = Math.round(Number(data?.capitalAsignadoUtilizado !== undefined ? data.capitalAsignadoUtilizado : (prestadoCapitalAsignado + salidaCapitalRenovacion)));
    const auditoriaAlerta = capitalUtilizado > 0;
    const inyeccionesDia = Math.round(Number(inyeccionesCapitalDia || 0));

    const snapshotCompleto = {
      ...data,
      ...extraDetalles,
      fecha: data?.dateStr || extraDetalles?.fecha_operativa || '',
      fecha_jornada: data?.dateStr || extraDetalles?.fecha_operativa || '',
      tipo_cierre: tipoCierre,
      routeId: cleanRouteId,
      route_id: cleanRouteId,
      routeName: data?.routeName || extraDetalles?.routeName || cleanRouteId || 'Ruta',
      agentUsername: agentId || data?.agentUsername || extraDetalles?.agentUsername || '',
      agentName: data?.agentName || extraDetalles?.agentName || agentId || 'Agente de Ruta',
      efectivo_inicial: efectivoInicial,
      capital_asignado_inicial: Math.round(Number(data?.capitalAsignadoInicial || 0)),
      capital_asignado_remanente: Math.round(Number(data?.capitalAsignadoRemanente || 0)),
      capital_asignado_utilizado: capitalUtilizado,
      inyecciones_capital_dia: inyeccionesDia,
      capital_asignado: prestadoCapitalAsignado,
      prestado_capital_asignado: prestadoCapitalAsignado,
      prestadoCapitalAsignado: prestadoCapitalAsignado,
      salida_capital_renovacion: salidaCapitalRenovacion,
      salida_capital_asignado_renovacion: salidaCapitalRenovacion,
      salidaCapitalAsignadoRenovacion: salidaCapitalRenovacion,
      prestamos_nuevos_recaudo: prestamosNuevosRecaudo,
      prestamosNuevosRecaudo: prestamosNuevosRecaudo,
      desembolsos_netos_renovacion: desembolsosNetosRenovacion,
      desembolsosNetosRenovacion: desembolsosNetosRenovacion,
      descuentos_retenidos: descuentosRetenidos,
      descuentosRetenidos: descuentosRetenidos,
      descuentos_retenidos_en_caja: descuentosEnCaja,
      incluir_descuentos_en_caja: incluirDescuentosEnCaja,
      recaudo_total: recaudoTotal,
      total_recaudado: recaudoTotal,
      cuotas_normales: Math.round(Number(data?.cuotasNormales || 0)),
      pagos_masivos: Math.round(Number(data?.pagosMasivos || 0)),
      entradas_renovacion: Math.round(Number(data?.entradasRenovacion || 0)),
      liquidaciones_mora: Math.round(Number(data?.liquidacionesMora || 0)),
      total_prestado: totalPrestado,
      efectivo_neto_a_entregar: efectivoEntregar,
      efectivo_neto_entregar: efectivoEntregar,
      efectivo_entregar: efectivoEntregar,
      dinero_en_calle: Math.round(Number(data?.dineroEnCalleNuevos || totalPrestado)),
      flujo_neto_dia: Math.round(Number(data?.flujoNetoDia !== undefined ? data.flujoNetoDia : (recaudoTotal - totalPrestado))),
      auditoria_alerta: auditoriaAlerta,
      auditoria_status: auditoriaAlerta ? 'ALERTA_CAMPANA_ROJA_CAPITAL_UTILIZADO' : 'NORMAL_SIN_ALERTA',
      auditoria_mensaje: auditoriaAlerta
        ? `Alerta de Auditoría: El agente utilizó ${capitalUtilizado.toLocaleString('es-CO')} de su fondo de Capital Asignado Remanente.`
        : 'Auditoría conforme: Arqueo sin uso de capital asignado.'
    };

    return {
      cleanRouteId,
      recaudoTotal,
      totalPrestado,
      efectivoInicial,
      efectivoEntregar,
      capitalUtilizado,
      snapshotCompleto
    };
  },

  async _getCapitalInjectionsForShift(routeId, dateStr) {
    if (!routeId || routeId === 'ALL' || !dateStr) return 0;
    try {
      const shiftWindow = await this.getRouteOperationalShiftWindow(routeId, dateStr);
      const injections = await this.getCapitalInjections(routeId);
      return (injections || [])
        .filter(inj => {
          if (!inj) return false;
          const st = String(inj.status || '').toLowerCase();
          if (st.includes('rechaz') || st.includes('cancel')) return false;
          return this.isRecordInOperationalShift(inj, shiftWindow, false);
        })
        .reduce((sum, inj) => sum + Math.round(Number(inj.amount || 0)), 0);
    } catch (_) {
      return 0;
    }
  },

  async hydrateArchivedJornadaSnapshot(rec) {
    if (!rec) return rec;
    if (typeof rec.detalles === 'string') {
      try { rec.detalles = JSON.parse(rec.detalles); } catch (_) { rec.detalles = {}; }
    }
    if (!this._isArchivedJornadaIncomplete(rec)) {
      return rec;
    }

    const fechaJornada = String(rec.fecha_jornada || rec.detalles?.fecha_jornada || rec.detalles?.fecha_operativa || '').trim().split('T')[0];
    const routeId = rec.route_id || rec.detalles?.routeId || null;
    const agentId = rec.agent_id || rec.detalles?.agentUsername || null;

    if (!fechaJornada || !/^\d{4}-\d{2}-\d{2}$/.test(fechaJornada) || (!routeId && !agentId)) {
      return rec;
    }

    try {
      const [data, inyDia] = await Promise.all([
        this.getCierreCajaDataForRoute(routeId, agentId ? { username: agentId } : null, fechaJornada),
        this._getCapitalInjectionsForShift(routeId, fechaJornada)
      ]);

      const built = this._buildArchivedJornadaSnapshotFromData(data, {
        routeId,
        agentId,
        tipoCierre: rec.tipo_cierre || 'automatico_reinicio',
        inyeccionesCapitalDia: inyDia,
        extraDetalles: (rec.detalles && typeof rec.detalles === 'object') ? rec.detalles : {}
      });

      const hasReconstructedActivity = (
        built.recaudoTotal > 0 ||
        built.totalPrestado > 0 ||
        built.efectivoInicial > 0 ||
        Number(built.snapshotCompleto.descuentos_retenidos || 0) > 0
      );

      const finalRecaudo = hasReconstructedActivity ? built.recaudoTotal : Math.round(Number(rec.total_recaudado || 0));
      const finalPrestado = hasReconstructedActivity ? built.totalPrestado : Math.round(Number(rec.total_prestado || 0));
      const finalEfectivoInicial = hasReconstructedActivity ? built.efectivoInicial : Math.round(Number(rec.efectivo_inicial || 0));
      const finalEfectivoEntregar = hasReconstructedActivity ? built.efectivoEntregar : Math.round(Number(rec.efectivo_entregar || finalRecaudo));

      const hydrated = {
        ...rec,
        route_id: built.cleanRouteId || rec.route_id || null,
        agent_id: rec.agent_id || built.snapshotCompleto.agentUsername || null,
        agent_name: (rec.agent_name && rec.agent_name !== rec.agent_id) ? rec.agent_name : (built.snapshotCompleto.agentName || rec.agent_name || rec.agent_id || 'Agente de Ruta'),
        fecha_jornada: fechaJornada,
        total_recaudado: finalRecaudo,
        total_prestado: finalPrestado,
        efectivo_inicial: finalEfectivoInicial,
        efectivo_entregar: finalEfectivoEntregar,
        detalles: {
          ...built.snapshotCompleto,
          recaudo_total: finalRecaudo,
          total_recaudado: finalRecaudo,
          total_prestado: finalPrestado,
          efectivo_inicial: finalEfectivoInicial,
          efectivo_neto_a_entregar: finalEfectivoEntregar,
          efectivo_neto_entregar: finalEfectivoEntregar,
          efectivo_entregar: finalEfectivoEntregar
        }
      };
      delete hydrated._needsHydration;

      // Persistir en segundo plano el arqueo hidratado para cargas futuras instantáneas
      if (hasReconstructedActivity && rec.id) {
        (async () => {
          try {
            const supabase = await initSupabase();
            if (!supabase) return;
            if (String(rec.id).startsWith('cierre_mov_')) {
              await supabase.from('caja_movimientos')
                .update({
                  amount: finalRecaudo,
                  notes: JSON.stringify(hydrated.detalles)
                })
                .eq('id', rec.id);
            } else {
              await supabase.from('cierres_jornada')
                .update({
                  agent_name: hydrated.agent_name,
                  total_recaudado: finalRecaudo,
                  total_prestado: finalPrestado,
                  efectivo_inicial: finalEfectivoInicial,
                  efectivo_entregar: finalEfectivoEntregar,
                  detalles: hydrated.detalles
                })
                .eq('id', rec.id);
            }
          } catch (_) {}
        })();
      }

      return hydrated;
    } catch (eHyd) {
      console.warn("Aviso hidratando jornada archivada:", eHyd);
      return rec;
    }
  },

  async realizarCierreJornada({ routeId = null, agentId = null, supervisorId = null, tipoCierre = 'manual', detalles = {}, precomputedData = null } = {}) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const effectiveSupId = supervisorId || (currentUser?.role?.toLowerCase().includes('sup') ? currentUser.username : this.getSupervisorId());

    // 1. Capturar el estado contable completo y riguroso de la jornada operativa ANTES de cualquier reset
    const targetDate = detalles.fecha_operativa || null;
    const data = precomputedData || await this.getCierreCajaDataForRoute(routeId, agentId ? { username: agentId } : currentUser, targetDate);
    const now = new Date();
    const currentOperationalDate = this.getColombiaOperationalDateStr(now);
    const isPastDayArchive = Boolean(
      tipoCierre === 'automatico_reinicio' ||
      (targetDate && String(targetDate).trim() !== currentOperationalDate) ||
      (data.dateStr && String(data.dateStr).trim() !== currentOperationalDate)
    );
    const cierreTimestampIso = isPastDayArchive && data.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(String(data.dateStr).trim())
      ? new Date(`${String(data.dateStr).trim()}T23:59:59-05:00`).toISOString()
      : now.toISOString();
    const cleanRouteId = (data.routeId && data.routeId !== 'ALL') ? data.routeId : (routeId && routeId !== 'ALL' ? routeId : null);
    const cierreId = isPastDayArchive
      ? `cierre_${cleanRouteId || 'gral'}_${data.dateStr}_auto`
      : `cierre_${cleanRouteId || 'gral'}_${data.dateStr}_${now.getTime()}`;

    const inyeccionesCapitalDia = await this._getCapitalInjectionsForShift(cleanRouteId, data.dateStr);
    const built = this._buildArchivedJornadaSnapshotFromData(data, {
      routeId: cleanRouteId,
      agentId: agentId || data.agentUsername || currentUser?.username || '',
      tipoCierre,
      inyeccionesCapitalDia,
      extraDetalles: detalles
    });

    const {
      recaudoTotal,
      totalPrestado,
      efectivoInicial,
      efectivoEntregar,
      snapshotCompleto
    } = built;

    const payload = {
      id: cierreId,
      route_id: cleanRouteId,
      agent_id: agentId || data.agentUsername || currentUser?.username || null,
      agent_name: data.agentName || currentUser?.name || 'Agente de Ruta',
      supervisor_id: effectiveSupId,
      fecha_jornada: data.dateStr,
      hora_apertura: data.openingTime || '06:00',
      inicio_jornada: data.shiftStart,
      fin_jornada: data.shiftEnd,
      fecha_cierre: cierreTimestampIso,
      total_recaudado: recaudoTotal,
      total_prestado: totalPrestado,
      efectivo_inicial: efectivoInicial,
      efectivo_entregar: efectivoEntregar,
      detalles: snapshotCompleto,
      tipo_cierre: tipoCierre,
      created_at: cierreTimestampIso
    };

    // 2. Persistir el arqueo completo en la base de datos ANTES de reiniciar contadores diarios a $0
    let savedInSupabase = false;
    try {
      const { error: err1 } = await supabase.from('cierres_jornada').upsert(payload);
      if (!err1) {
        savedInSupabase = true;
      } else {
        console.warn("Aviso al guardar en cierres_jornada:", err1);
        if (err1.code === '23503' || String(err1.message).includes('foreign key')) {
          const { error: errFk } = await supabase.from('cierres_jornada').upsert({
            ...payload,
            agent_id: null
          });
          if (!errFk) savedInSupabase = true;
        }
      }
    } catch (eSup1) {
      console.warn("Excepción al guardar en cierres_jornada:", eSup1);
    }

    try {
      const { error: err2 } = await supabase.from('jornadas_archivadas').upsert({
        ...payload,
        agent_id: payload.agent_id || null
      });
      if (!err2) savedInSupabase = true;
    } catch (eSup2) {}

    // Persistir también el snapshot completo en caja_movimientos (con notes JSON) ANTES del reset diario
    if (cleanRouteId) {
      try {
        const movCierreId = isPastDayArchive
          ? `cierre_mov_${cleanRouteId}_${data.dateStr}_auto`
          : `cierre_mov_${cleanRouteId}_${now.getTime()}`;
        const movCierreBase = {
          id: movCierreId,
          type: 'cierre_jornada',
          amount: recaudoTotal,
          agent_id: payload.agent_id || '',
          route_id: String(cleanRouteId),
          supervisor_id: effectiveSupId || null,
          concept: `cierre_jornada:${tipoCierre}`,
          notes: JSON.stringify(snapshotCompleto),
          date: data.dateStr,
          created_at: cierreTimestampIso
        };
        const optionalMovCols = ['notes', 'concept', 'supervisor_id'];
        let movPayload = { ...movCierreBase };
        for (let attempt = 0; attempt <= optionalMovCols.length; attempt++) {
          const { error: cErr } = await supabase.from('caja_movimientos').upsert([movPayload]);
          if (!cErr) break;
          const errMsg = String(cErr.message || '').toLowerCase();
          const missingCol = optionalMovCols.find(col => (col in movPayload) && (cErr.code === 'PGRST204' || errMsg.includes(col.toLowerCase())));
          if (!missingCol) break;
          delete movPayload[missingCol];
        }
      } catch (_) {}
    }

    // Respaldo de contingencia y aceleración en localStorage
    try {
      const localHist = JSON.parse(localStorage.getItem('bulapay_cierres_jornada') || '[]');
      const filtered = localHist.filter(x => x.id !== payload.id && !(isPastDayArchive && x.route_id === payload.route_id && x.fecha_jornada === payload.fecha_jornada && x.tipo_cierre === 'automatico_reinicio'));
      filtered.unshift(payload);
      localStorage.setItem('bulapay_cierres_jornada', JSON.stringify(filtered.slice(0, 100)));
    } catch (eLoc) {}

    // 3. Reiniciar contadores diarios a $0 y actualizar el remanente de capital en bolsillo ÚNICAMENTE en cierres de la jornada actual
    // (Un auto-archivo de jornadas pasadas jamás debe resetear el recaudo/capital de hoy ni mover fecha_ultimo_cierre a hoy)
    if (cleanRouteId) {
      if (!isPastDayArchive) {
        const routeBaseUpdate = {
          collected: 0
        };
        if (data.capitalAsignadoRemanente !== undefined && data.capitalAsignadoRemanente !== null) {
          routeBaseUpdate.capital = Math.max(0, Math.round(Number(data.capitalAsignadoRemanente)));
        }

        try {
          let qR1 = supabase.from('routes').update(routeBaseUpdate).eq('id', cleanRouteId);
          if (effectiveSupId) qR1 = qR1.eq('supervisor_id', effectiveSupId);
          await qR1;
        } catch (eUp) {
          console.warn("Aviso actualizando ruta tras cierre:", eUp);
        }

        // Intentar guardar columnas opcionales si existen en la tabla routes
        try {
          let qR2 = supabase.from('routes').update({
            fecha_ultimo_cierre: cierreTimestampIso,
            ultimo_recaudo_cierre: recaudoTotal
          }).eq('id', cleanRouteId);
          if (effectiveSupId) qR2 = qR2.eq('supervisor_id', effectiveSupId);
          await qR2;
        } catch (_) {}

        try {
          const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
          const idx = localRoutes.findIndex(r => r.id === cleanRouteId);
          if (idx !== -1) {
            localRoutes[idx] = {
              ...localRoutes[idx],
              ...routeBaseUpdate,
              fecha_ultimo_cierre: cierreTimestampIso,
              ultimo_cierre_fecha_jornada: data.dateStr,
              ultimo_recaudo_cierre: recaudoTotal
            };
            localStorage.setItem('bulapay_routes', JSON.stringify(localRoutes));
          }
        } catch (eLocR) {}
      }

      this.invalidateCache('routes_');
      this.invalidateCache(`cierre_mov_${cleanRouteId}`);

      // Notificar al supervisor del cierre de jornada en tiempo real (solo en cierres de jornada actual)
      if (!isPastDayArchive) {
        try {
          await this.notificarCierreJornadaSupervisor({
            routeId: cleanRouteId,
            routeName: (data.routeName || cleanRouteId),
            agentId: data.agentId,
            agentName: data.agentName || 'Agente de Ruta',
            totalRecaudado: recaudoTotal,
            totalEntregar: efectivoEntregar
          });
        } catch (eNotifCls) {
          console.warn("Aviso al notificar cierre al supervisor:", eNotifCls);
        }
      }
    }

    return payload;
  },

  async getHistorialCierres(routeId = null, agentId = null, dateFilter = null) {
    const scope = await this.getSupervisorScopeAsync();
    if (!scope.isMaster && !scope.supId && !scope.username) return [];
    let records = [];
    let dbSuccess = false;

    const applyScopeFilter = (q) => {
      if (scope.isMaster) return q;
      if (scope.isAgent) {
        const orParts = [];
        if (scope.routeId) orParts.push(`route_id.eq."${scope.routeId}"`);
        if (scope.username) orParts.push(`agent_id.eq."${scope.username}"`);
        if (scope.userId) orParts.push(`agent_id.eq."${scope.userId}"`);
        if (orParts.length > 0) return q.or(orParts.join(','));
        if (scope.supId) return q.eq('supervisor_id', scope.supId);
      } else if (scope.isIndependent) {
        const orParts = [];
        if (scope.supId) orParts.push(`supervisor_id.eq."${scope.supId}"`);
        if (scope.username) orParts.push(`agent_id.eq."${scope.username}"`);
        if (orParts.length > 0) return q.or(orParts.join(','));
      } else if (scope.supId) {
        return q.eq('supervisor_id', scope.supId);
      }
      return q;
    };

    // 1. Consultar en Supabase tabla cierres_jornada (aislada por supervisor)
    try {
      const supabase = await initSupabase();
      let query = applyScopeFilter(
        supabase
          .from('cierres_jornada')
          .select('*')
          .order('fecha_cierre', { ascending: false })
      );

      if (routeId && routeId !== 'ALL') {
        query = query.eq('route_id', routeId);
      }
      if (agentId && agentId !== 'ALL') {
        query = query.or(`agent_id.eq.${agentId},detalles->>agentUsername.eq.${agentId}`);
      }
      if (dateFilter) {
        query = query.or(`fecha_jornada.eq.${dateFilter},created_at.gte.${dateFilter}T00:00:00-05:00`);
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data) && data.length > 0) {
        records = data.filter(r => scope.isMaster || this.recordBelongsToScope(r, scope));
        dbSuccess = true;
      }
    } catch (e) {
      console.warn("Aviso al consultar cierres_jornada en Supabase:", e);
    }

    // 2. Si cierres_jornada no retornó o falló, consultar en jornadas_archivadas (aislada por supervisor)
    if (!dbSuccess || records.length === 0) {
      try {
        const supabase = await initSupabase();
        let query2 = applyScopeFilter(
          supabase
            .from('jornadas_archivadas')
            .select('*')
            .order('fecha_cierre', { ascending: false })
        );

        if (routeId && routeId !== 'ALL') query2 = query2.eq('route_id', routeId);
        if (agentId && agentId !== 'ALL') query2 = query2.or(`agent_id.eq.${agentId},detalles->>agentUsername.eq.${agentId}`);
        if (dateFilter) query2 = query2.or(`fecha_jornada.eq.${dateFilter},created_at.gte.${dateFilter}T00:00:00-05:00`);

        const { data: data2, error: err2 } = await query2;
        if (!err2 && Array.isArray(data2) && data2.length > 0) {
          records = data2.filter(r => scope.isMaster || this.recordBelongsToScope(r, scope));
          dbSuccess = true;
        }
      } catch (e2) {}
    }

    // 2.5 Si cierres_jornada/jornadas_archivadas no existen en Supabase, incluir cierres registrados en caja_movimientos
    // para evitar que verificarYAutoCerrarJornadaPrevia vuelva a re-archivar días anteriores ya cerrados.
    if (!dbSuccess || records.length === 0) {
      try {
        const supabase = await initSupabase();
        if (supabase) {
          let qMov = applyScopeFilter(
            supabase
              .from('caja_movimientos')
              .select('*')
              .eq('type', 'cierre_jornada')
              .order('created_at', { ascending: false })
          );
          if (routeId && routeId !== 'ALL') qMov = qMov.eq('route_id', routeId);
          if (agentId && agentId !== 'ALL') qMov = qMov.eq('agent_id', agentId);
          if (dateFilter) qMov = qMov.eq('date', dateFilter);
          const { data: movCierres, error: movErr } = await qMov;
          if (!movErr && Array.isArray(movCierres) && movCierres.length > 0) {
            records = movCierres
              .filter(m => scope.isMaster || this.recordBelongsToScope(m, scope))
              .map(m => {
                let parsedSnap = null;
                if (m.notes && typeof m.notes === 'string' && m.notes.trim().startsWith('{')) {
                  try { parsedSnap = JSON.parse(m.notes); } catch (_) { parsedSnap = null; }
                } else if (m.notes && typeof m.notes === 'object') {
                  parsedSnap = m.notes;
                }
                const conceptStr = String(m.concept || '').trim().toLowerCase();
                const inferredTipo = parsedSnap?.tipo_cierre || (conceptStr.includes('manual') ? 'manual' : 'automatico_reinicio');
                const hasSnap = Boolean(parsedSnap && typeof parsedSnap === 'object');
                const recaudoVal = hasSnap
                  ? Math.round(Number(parsedSnap.recaudo_total ?? parsedSnap.total_recaudado ?? parsedSnap.totalRecaudado ?? m.amount ?? 0))
                  : Math.round(Number(m.amount || 0));
                const prestadoVal = hasSnap
                  ? Math.round(Number(parsedSnap.total_prestado ?? parsedSnap.totalDesembolsado ?? parsedSnap.totalPrestado ?? 0))
                  : 0;
                const inicialVal = hasSnap
                  ? Math.round(Number(parsedSnap.efectivo_inicial ?? parsedSnap.efectivoInicial ?? parsedSnap.capital_asignado_remanente ?? 0))
                  : 0;
                const entregarVal = hasSnap
                  ? Math.round(Number(parsedSnap.efectivo_neto_a_entregar ?? parsedSnap.efectivo_neto_entregar ?? parsedSnap.efectivo_entregar ?? parsedSnap.totalEntregar ?? m.amount ?? 0))
                  : Math.round(Number(m.amount || 0));

                return {
                  id: m.id,
                  route_id: m.route_id || m.routeId || parsedSnap?.routeId || parsedSnap?.route_id || null,
                  agent_id: m.agent_id || parsedSnap?.agentUsername || null,
                  agent_name: parsedSnap?.agentName || m.agent_id || null,
                  supervisor_id: m.supervisor_id || null,
                  fecha_jornada: String(m.date || parsedSnap?.fecha_jornada || '').split('T')[0],
                  fecha_cierre: m.created_at || m.date,
                  total_recaudado: recaudoVal,
                  total_prestado: prestadoVal,
                  efectivo_inicial: inicialVal,
                  efectivo_entregar: entregarVal,
                  detalles: hasSnap ? parsedSnap : {},
                  tipo_cierre: inferredTipo,
                  created_at: m.created_at || m.date,
                  _needsHydration: !hasSnap
                };
              });
            dbSuccess = true;
          }
        }
      } catch (_) {}
    }

    // 3. Fusionar con registros en localStorage (aislado por supervisor actual) y deduplicar por (ruta, fecha_jornada, tipo)
    try {
      const localHist = JSON.parse(localStorage.getItem('bulapay_cierres_jornada') || '[]');
      const map = new Map();
      const autoDayKeyToId = new Map();

      const registerRecord = (r) => {
        if (!r || !r.id) return;
        if (typeof r.detalles === 'string') {
          try { r.detalles = JSON.parse(r.detalles); } catch (_) { r.detalles = {}; }
        }
        const dayKey = (r.tipo_cierre === 'automatico_reinicio' && r.route_id && r.fecha_jornada)
          ? `${String(r.route_id).toLowerCase()}|${String(r.fecha_jornada).trim()}|auto`
          : null;

        if (dayKey && autoDayKeyToId.has(dayKey)) {
          const prevId = autoDayKeyToId.get(dayKey);
          const prevRec = map.get(prevId);
          // Conservar el registro que tenga el desglose completo
          if (prevRec && this._isArchivedJornadaIncomplete(prevRec) && !this._isArchivedJornadaIncomplete(r)) {
            map.delete(prevId);
            map.set(r.id, r);
            autoDayKeyToId.set(dayKey, r.id);
          }
          return;
        }
        if (!map.has(r.id)) {
          map.set(r.id, r);
          if (dayKey) autoDayKeyToId.set(dayKey, r.id);
        }
      };

      records.forEach(registerRecord);

      localHist.forEach(r => {
        if (!r) return;
        if (!scope.isMaster && !this.recordBelongsToScope(r, scope)) return;
        const matchesRoute = !routeId || routeId === 'ALL' || r.route_id === routeId;
        const matchesAgent = !agentId || agentId === 'ALL' || r.agent_id === agentId || r.detalles?.agentUsername === agentId;
        const matchesDate = !dateFilter || r.fecha_jornada === dateFilter || 
                            (r.fecha_cierre && String(r.fecha_cierre).startsWith(dateFilter)) || 
                            (r.created_at && String(r.created_at).startsWith(dateFilter));
        if (matchesRoute && matchesAgent && matchesDate) {
          registerRecord(r);
        }
      });
      records = Array.from(map.values());
    } catch (eLocal) {}

    // 3.5 Hidratar automáticamente cualquier jornada archivada incompleta (ej. auto-reinicios previos sin desglose)
    if (records.some(r => this._isArchivedJornadaIncomplete(r))) {
      try {
        records = await Promise.all(
          records.map(r => (this._isArchivedJornadaIncomplete(r) ? this.hydrateArchivedJornadaSnapshot(r) : r))
        );
      } catch (_) {}
    }

    // 4. Ordenar estrictamente del más reciente al más antiguo
    records.sort((a, b) => {
      const timeA = new Date(a.fecha_cierre || a.created_at || a.fecha_jornada || 0).getTime();
      const timeB = new Date(b.fecha_cierre || b.created_at || b.fecha_jornada || 0).getTime();
      return timeB - timeA;
    });

    return records;
  },

  async verificarYAutoCerrarJornadaPrevia(routeId = null, agentId = null) {
    try {
      const targetRouteId = routeId;
      if (!targetRouteId || targetRouteId === 'ALL') return false;

      const currentShift = await this.getRouteOperationalShiftWindow(targetRouteId, null, agentId);
      const cleanRouteId = currentShift.routeId || targetRouteId;

      // Consultar cierres existentes de esta ruta
      const cierres = await this.getHistorialCierres(cleanRouteId, agentId);
      const fechasCerradas = new Set((cierres || []).map(c => c.fecha_jornada));

      const currentUser = this.getCurrentUser();
      const effectiveSupId = currentUser?.role?.toLowerCase().includes('sup') ? currentUser.username : this.getSupervisorId();

      let anyArchived = false;

      // Asegurar lectura fresca de movimientos antes de archivar jornadas pasadas
      this.invalidateCache('payments_');
      this.invalidateCache('cartones_');

      // Verificar los últimos 5 días anteriores a la jornada actual (en hora local Colombia -05:00)
      for (let i = 1; i <= 5; i++) {
        const pastShiftMs = currentShift.shiftStart.getTime() - (i * 24 * 60 * 60 * 1000);
        const pastDateStr = this.getColombiaLocalDateStr(new Date(pastShiftMs));

        if (fechasCerradas.has(pastDateStr)) continue;

        // Consultar el arqueo completo de esa jornada en hora local Colombia (-05:00) ANTES de archivar
        const dataJornada = await this.getCierreCajaDataForRoute(cleanRouteId, agentId ? { username: agentId } : null, pastDateStr);
        const recaudoPrevio = Math.max(
          Math.round(Number(dataJornada.totalRecaudado || 0)),
          Math.round(Number(await this.getAgentRecaudoHoyDirect(agentId, pastDateStr, cleanRouteId) || 0))
        );
        const prestadoPrevio = Math.round(Number(dataJornada.totalDesembolsado || dataJornada.totalPrestado || 0));
        const descuentosPrevios = Math.round(Number(dataJornada.descuentosRetenidos || 0));

        if (recaudoPrevio > 0 || prestadoPrevio > 0 || descuentosPrevios > 0) {
          await this.realizarCierreJornada({
            routeId: cleanRouteId,
            agentId: agentId || dataJornada.agentUsername || '',
            supervisorId: effectiveSupId,
            tipoCierre: 'automatico_reinicio',
            precomputedData: dataJornada,
            detalles: {
              motivo: 'Auto-archivo por expiración de tiempo estipulado (Reinicio a $0)',
              recaudo_archivado: recaudoPrevio,
              prestado_archivado: prestadoPrevio,
              fecha_operativa: pastDateStr
            }
          });
          fechasCerradas.add(pastDateStr);
          anyArchived = true;
        }
      }
      return anyArchived;
    } catch (e) {
      console.warn("Aviso en verificarYAutoCerrarJornadaPrevia:", e);
      return false;
    }
  },

  async getClientBasicByCedula(cedula) {
    if (!cedula) return null;
    const cedStr = String(cedula).trim();
    try {
      const supabase = await initSupabase();
      const { data, error } = await supabase
        .from('clients')
        .select('cedula, name, supervisor_id')
        .eq('cedula', cedStr)
        .limit(1);
      if (error || !data || data.length === 0) return null;
      return data[0];
    } catch (_) {
      return null;
    }
  },

  async getGlobalClientByCedula(cedula) {
    if (!cedula) return null;
    const cedStr = String(cedula).trim();
    const supabase = await initSupabase();

    let client = null;
    try {
      const { data: clientData } = await supabase
        .from('clients')
        .select('*')
        .eq('cedula', cedStr);

      if (clientData && clientData.length > 0) {
        client = clientData[0];
      }
    } catch (e) {
      console.warn("Error al obtener cliente global por cédula:", e);
    }

    if (!client) {
      try {
        const allClients = await this.getClients();
        if (allClients && allClients.length > 0) {
          client = allClients.find(c => {
            const cCed = String(c.cedula || c.cliente_id || c.client_id || c.documentNumber || '').trim();
            return cCed === cedStr || (!isNaN(Number(cedStr)) && Number(cCed) === Number(cedStr));
          });
        }
      } catch (eCl) {}
    }

    if (!client) return null;

    const modusOp = await this.evaluateClientModusOperandi(cedula);
    const calculatedRisk = modusOp ? modusOp.risk : (client.risk || 'Verde');

    // Verificar cartón activo en la tabla 'cartones' (Regla de Vigencia Indefinida sin expiración por calendario)
    try {
      const { data: cartonsData } = await supabase
        .from('cartones')
        .select('*')
        .eq('cliente_id', String(cedula).trim())
        .order('created_at', { ascending: false });

      const activeStatesSet = new Set(['activo', 'activo_por_renovacion', 'activo por renovacion', 'vencido', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente']);
      let carton = null;
      if (cartonsData && cartonsData.length > 0) {
        // Priorizar cartones con estado operativo activo o vencido
        carton = cartonsData.find(c => {
          const st = String(c.estado || c.status || '').trim().toLowerCase();
          return activeStatesSet.has(st);
        });
        // Si no hay con ese estado explícito, tomar el cartón más reciente que no sea pérdida definitiva
        if (!carton) {
          carton = cartonsData.find(c => {
            const st = String(c.estado || c.status || '').trim().toLowerCase();
            return st !== 'liquidado_perdida' && st !== 'liquidado_mora';
          }) || cartonsData[0];
        }
      }

      if (carton) {
        const cMontoPrestado = Number(carton.monto_prestado || client.amount || client.monto_prestado || 0);
        let cTotalDebt = Number(carton.total_debt || carton.totalDebt || client.totalDebt || client.total_debt || 0);
        if (cTotalDebt <= 0 && cMontoPrestado > 0) {
          cTotalDebt = Math.round(cMontoPrestado * 1.2);
        }

        // Consultar pagos reales del cartón para verificar si verdaderamente fue pagado al 100%
        let totalPagadoReal = 0;
        try {
          const cartonUuid = carton.id ? String(carton.id).trim() : null;
          let pQuery = supabase.from('payments').select('id, amount, status, payment_type, installmentNumber, carton_id').eq('clientCedula', String(cedula).trim());
          if (cartonUuid) {
            pQuery = pQuery.eq('carton_id', cartonUuid);
          }
          const { data: cPayments } = await pQuery;
          (cPayments || []).forEach(p => {
            const pId = String(p.id || '').trim();
            const pStatus = String(p.status || '').trim().toLowerCase();
            const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
            const isCanceled = pStatus.includes('cancel') || pStatus.includes('rechaz') || pStatus === 'no pago' || pStatus === 'pendiente';
            const isLiquidation = pId.startsWith('pay_liq_') || pId.startsWith('pay_renov_') || Number(p.installmentNumber) === 999 || pType === 'renovacion';
            if (!isCanceled && !isLiquidation && Number(p.amount) > 0) {
              totalPagadoReal += Math.round(Number(p.amount));
            }
          });
        } catch (ePay) {
          console.warn("Aviso al verificar pagos reales en getGlobalClientByCedula:", ePay);
        }

        // REGLA CRÍTICA BULAPAY:
        // Un cartón NUNCA expira por fecha ni se marca como Liquidado en $0 a menos que se hayan registrado pagos reales del 100%.
        const isFullyPaid = (cTotalDebt > 0 && totalPagadoReal >= cTotalDebt);
        let calculatedOutstanding = 0;
        let finalStatus = 'Activo';
        let finalEstado = 'activo';

        if (isFullyPaid) {
          calculatedOutstanding = 0;
          finalStatus = 'Liquidado_Pagado';
          finalEstado = 'liquidado';
        } else {
          // El saldo permanece activo y exigible indefinidamente
          if (totalPagadoReal > 0) {
            calculatedOutstanding = Math.max(0, cTotalDebt - totalPagadoReal);
          } else {
            const dbOut = Number(carton.outstanding);
            calculatedOutstanding = (!isNaN(dbOut) && dbOut > 0) ? dbOut : cTotalDebt;
          }
          finalStatus = 'Activo';
          finalEstado = 'activo';
        }

        const installmentsCount = Number(carton.installments_count || carton.installmentsCount || 30);
        const installmentAmount = Number(carton.installment_amount || (installmentsCount > 0 ? Math.round(cTotalDebt / installmentsCount) : 0));

        return {
          ...client,
          ...carton,
          carton_id: carton.id,
          cedula: client.cedula,
          name: client.name || client.nombre || `Cliente ${client.cedula}`,
          amount: cMontoPrestado,
          monto_prestado: cMontoPrestado,
          totalDebt: cTotalDebt,
          total_debt: cTotalDebt,
          outstanding: calculatedOutstanding,
          installmentsCount: installmentsCount,
          installments_count: installmentsCount,
          installmentAmount: installmentAmount,
          installment_amount: installmentAmount,
          status: finalStatus,
          estado: finalEstado,
          isFullyPaid: isFullyPaid,
          totalPagado: totalPagadoReal || 0,
          totalPagadoReal: totalPagadoReal || 0,
          risk: calculatedRisk
        };
      } else {
        const isLoss = modusOp ? modusOp.isBlacklisted : (client.risk === 'Rojo');
        let moraDebt = Number(client.totalToPay || client.totalDebt || client.monto_total || client.total_debt || 0);

        if (isLoss) {
          try {
            const cedStr = String(client.cedula).trim();
            const { data: lostCartons } = await supabase
              .from('cartones')
              .select('*')
              .eq('cliente_id', cedStr);
            
            const lc = lostCartons ? lostCartons.find(c => {
              const st = String(c.estado || c.status || '').toLowerCase();
              return st.includes('perdida') || st.includes('mora') || st.includes('castigado');
            }) : null;

            if (lc) {
              const cDebt = Number(
                lc.total_debt || 
                lc.totalDebt || 
                lc.monto_total || 
                (lc.monto_prestado ? Math.round(Number(lc.monto_prestado) * 1.2) : 0) || 
                (lc.amount ? Math.round(Number(lc.amount) * 1.2) : 0) || 
                0
              );
              if (cDebt > 0) moraDebt = cDebt;
            }
          } catch (eLC) {
            console.warn("Aviso al consultar cartones perdidos en getClientByCedula:", eLC);
          }

          if (moraDebt <= 0 && (client.monto_prestado || client.amount)) {
            moraDebt = Math.round(Number(client.monto_prestado || client.amount || 0) * 1.2);
          }
        }

        const fallbackStatus = isLoss ? 'liquidado_perdida' : (modusOp?.risk === 'Amarillo' ? 'liquidado_retraso' : 'liquidado_exitoso');

        return {
          ...client,
          cedula: client.cedula,
          name: client.name || client.nombre || `Cliente ${client.cedula}`,
          outstanding: isLoss ? moraDebt : 0,
          moraDebt: moraDebt,
          totalDebt: isLoss ? moraDebt : 0,
          totalToPay: isLoss ? moraDebt : 0,
          amount: Number(client.amount || 0),
          installmentsCount: 1,
          installmentAmount: 0,
          status: isLoss ? 'liquidado_perdida' : fallbackStatus,
          estado: isLoss ? 'liquidado_perdida' : fallbackStatus,
          isFullyPaid: !isLoss,
          totalPagado: Number(client.totalPagadoReal ?? client.totalPagado ?? 0),
          totalPagadoReal: Number(client.totalPagadoReal ?? client.totalPagado ?? 0),
          risk: calculatedRisk
        };
      }
    } catch (eCarton) {
      return {
        ...client,
        totalPagado: Number(client?.totalPagadoReal ?? client?.totalPagado ?? 0),
        totalPagadoReal: Number(client?.totalPagadoReal ?? client?.totalPagado ?? 0),
        risk: calculatedRisk
      };
    }
  },

  async getGlobalRouteById(routeId) {
    const supabase = await initSupabase();
    const { data, error } = await supabase
      .from('routes')
      .select('*')
      .eq('id', routeId)
      .maybeSingle();
    if (error) {
      console.error(`Error al obtener ruta global "${routeId}":`, error);
      return null;
    }
    return data;
  },

  getClientDuplicationMessage(error) {
    if (!error) return null;
    
    const isUniqueViolation = error.code === '23505' || 
                              (error.message && error.message.includes('23505')) ||
                              (error.details && error.details.includes('already exists'));
                              
    if (isUniqueViolation) {
      // Ignorar restricciones únicas sobre teléfono o zona/dirección
      const isPhoneOrZoneOnly = (error.message && (error.message.includes('phone') || error.message.includes('zone'))) ||
                                (error.details && (error.details.includes('phone') || error.details.includes('zone')));
      if (!isPhoneOrZoneOnly) {
        return 'DUPLICATE_CEDULA';
      }
    }
    
    return null;
  },

  async resolveValidCartonAgentId(rawAgentId, currentUser, routeId, supabase) {
    const cleanStr = (v) => (v !== undefined && v !== null ? String(v).trim() : '');
    const isRouteIdLike = (v) => /^route_/i.test(v);

    const rawCandidates = [
      cleanStr(rawAgentId),
      cleanStr(currentUser?.username),
      cleanStr(currentUser?.id)
    ].filter(v => v && !isRouteIdLike(v));

    const candidates = Array.from(new Set(rawCandidates));
    const currentUname = cleanStr(currentUser?.username);
    const isSameAsSession = !cleanStr(rawAgentId) || cleanStr(rawAgentId).toLowerCase() === currentUname.toLowerCase();

    const syncSessionIfNeeded = (realUsername) => {
      if (realUsername && currentUser && isSameAsSession && currentUser.username !== realUsername) {
        try {
          this.setCurrentUser({ ...currentUser, username: realUsername });
        } catch (_) {}
      }
      if (realUsername && cleanStr(rawAgentId) && cleanStr(rawAgentId) !== realUsername) {
        console.warn('[BulaPay] agent_id normalizado contra users.username para cartones:', {
          original: rawAgentId,
          resolved: realUsername
        });
      }
    };

    if (!supabase) {
      return candidates[0] || null;
    }

    let hadNetworkError = false;

    // 1. Coincidencia exacta contra PK real users.username (referenciada por cartones_agent_id_fkey)
    for (const cand of candidates) {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('username')
          .eq('username', cand)
          .limit(1);
        if (error) {
          hadNetworkError = true;
          continue;
        }
        if (data && data.length > 0 && data[0].username) {
          syncSessionIfNeeded(data[0].username);
          return data[0].username;
        }
      } catch (_) {
        hadNetworkError = true;
      }
    }

    // 2. Coincidencia insensible a mayúsculas/minúsculas (ej. 'leonardo26' -> 'Leonardo26')
    for (const cand of candidates) {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('username')
          .ilike('username', cand)
          .limit(1);
        if (error) {
          hadNetworkError = true;
          continue;
        }
        if (data && data.length > 0 && data[0].username) {
          syncSessionIfNeeded(data[0].username);
          return data[0].username;
        }
      } catch (_) {
        hadNetworkError = true;
      }
    }

    // 3. Recuperación por documento del agente en sesión (si su username fue renombrado en tabla users)
    const docNum = cleanStr(currentUser?.documentNumber);
    if (docNum && isSameAsSession) {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('username')
          .eq('documentNumber', docNum)
          .limit(1);
        if (!error && data && data.length > 0 && data[0].username) {
          syncSessionIfNeeded(data[0].username);
          return data[0].username;
        }
      } catch (_) {}
    }

    // 4. Recuperación por routeId asignado en tabla users (si la sesión local conservó un username antiguo)
    const cleanRoute = cleanStr(routeId || currentUser?.routeId || currentUser?.route_id);
    if (cleanRoute && isSameAsSession) {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('username, name, role')
          .eq('routeId', cleanRoute);
        if (!error && Array.isArray(data) && data.length > 0) {
          const curNameLow = cleanStr(currentUser?.name).toLowerCase();
          const matchedByName = curNameLow
            ? data.find(u => cleanStr(u.name).toLowerCase() === curNameLow)
            : null;
          const matchedAgent = matchedByName || (data.length === 1 ? data[0] : data.find(u => {
            const rl = cleanStr(u.role).toLowerCase();
            return rl.includes('agente') || rl === 'agent' || rl === 'cobrador';
          }));
          if (matchedAgent && matchedAgent.username) {
            syncSessionIfNeeded(matchedAgent.username);
            return matchedAgent.username;
          }
        }
      } catch (_) {}
    }

    if (hadNetworkError && candidates.length > 0) {
      return candidates[0];
    }

    return null;
  },

  async saveClient(client, options = {}) {
    console.log('[DEBUG DB] saveClient - Preparando inserción de cliente y cartón en Supabase:', client);
    const currentUser = this.getCurrentUser();
    const isIndependentUser = !!(options.isIndependentAgent || this.isIndependentRole(currentUser));
    const supabase = await initSupabase();

    let routeId = client.routeId || client.route_id || (currentUser ? (currentUser.routeId || currentUser.route_id) : null);
    if (!routeId && currentUser && !isIndependentUser) {
      routeId = await this.getActiveRouteIdForUser(currentUser);
    }

    // Resolver y validar agent_id real existente en users.username (requerido por cartones_agent_id_fkey)
    const rawAgentCandidate = client.agent_id || client.agentId || (currentUser ? (currentUser.username || currentUser.id) : null);
    const agentId = await this.resolveValidCartonAgentId(rawAgentCandidate, currentUser, routeId, supabase);
    if (!agentId) {
      throw new Error('No se pudo validar el agente en sesión (agent_id vacío o inexistente en la tabla users). Por favor cierre sesión e inicie sesión nuevamente.');
    }

    let supervisorId = client.supervisor_id || client.supervisorId || (currentUser ? (currentUser.supervisor || currentUser.supervisor_id) : null);
    if (!supervisorId && currentUser) {
      supervisorId = isIndependentUser
        ? (agentId || currentUser.username || null)
        : await this.getSupervisorIdForUser(currentUser);
    }

    client.agent_id = agentId;
    client.routeId = routeId;
    client.route_id = routeId;
    client.supervisor_id = supervisorId;

    const nowIso = new Date().toISOString();
    let newCartonUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('carton_' + Date.now() + '_' + Math.floor(Math.random() * 10000));
    const hasValidCartonUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(newCartonUuid || ''));
    const newNumeroCarton = Math.floor(Date.now() % 100000000);
    const newCreditId = 'cred_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    const cedulaStr = String(client.cedula).trim();

    // REGLA DE BLOQUEO AISLADO POR SUPERVISOR / RUTA (LISTA NEGRA)
    if (!options.skipBlacklistCheck) {
      const effectiveRouteForCheck = client.routeId || client.route_id || null;
      const effectiveSupForCheck = client.supervisor_id || supervisorId || null;
      if (await this.isClientBlacklisted(cedulaStr, effectiveRouteForCheck, effectiveSupForCheck)) {
        const blockMsg = `❌ OPERACIÓN DENEGADA: El cliente con Cédula N° ${cedulaStr} se encuentra en LISTA NEGRA por morosidad (estado liquidado_perdida). El sistema prohíbe la creación de nuevos créditos. Debe comunicarse con el agente que generó el reporte para limpiar su historial.`;
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            title: 'Cliente en Lista Negra',
            text: blockMsg,
            icon: 'error'
          });
        }
        throw new Error(blockMsg);
      }
    }

    // 1. REGLA UNIFICADA CLIENTE: Buscar por cédula en tabla 'clients'. Si no existe, crear registro en 'clients' (se crea una sola vez). Si existe, actualizar ficha.
    let isMigratedCreditFlag = Boolean(client.es_credito_migrado === true || client.es_credito_migrado === 'true');
    if (!isMigratedCreditFlag && routeId) {
      try {
        const routeCheck = await this.getRouteById(routeId);
        if (routeCheck && this.isRouteInMigrationWindow(routeCheck)) {
          isMigratedCreditFlag = true;
        }
      } catch (_) {}
    }
    const clientPayload = {
      cedula: cedulaStr,
      name: String(client.name || '').trim(),
      phone: String(client.phone || '').trim(),
      email: client.email ? String(client.email).trim() : null,
      city: client.city ? String(client.city).trim() : '',
      zone: client.zone ? String(client.zone).trim() : '',
      risk: client.risk || 'Verde',
      routeId: routeId,
      agent_id: agentId,
      supervisor_id: supervisorId,
      es_credito_migrado: isMigratedCreditFlag
    };

    // Limpiar undefined
    Object.keys(clientPayload).forEach(key => {
      if (clientPayload[key] === undefined) {
        clientPayload[key] = null;
      }
    });

    let clientDbRecord = null;
    let existingClients = null;
    if (options.existingClientChecked) {
      existingClients = options.existingClient ? [options.existingClient] : [];
    } else {
      const resExist = await supabase
        .from('clients')
        .select('*')
        .eq('cedula', cedulaStr)
        .limit(1);
      existingClients = resExist.data;
    }

    if (existingClients && existingClients.length > 0) {
      const existingOwner = String(existingClients[0].supervisor_id || '').trim().toLowerCase();
      const currentOwner = String(supervisorId || '').trim().toLowerCase();
      if (!existingOwner || !currentOwner || existingOwner === currentOwner) {
        console.log(`Paso 1: Cliente con cédula ${cedulaStr} ya existe en 'clients'. Actualizando Ficha del mismo supervisor...`);
        clientDbRecord = existingClients[0];
        const { data: updatedCls } = await supabase
          .from('clients')
          .update(clientPayload)
          .eq('cedula', cedulaStr)
          .select();
        if (updatedCls && updatedCls.length > 0) {
          clientDbRecord = updatedCls[0];
        }
      } else {
        // La cédula pertenece en tabla 'clients' a otro supervisor: preservar su propietario sin sobrescribirlo; el aislamiento del nuevo crédito vive en 'cartones'
        console.log(`Paso 1: Cliente con cédula ${cedulaStr} ya registrado bajo otro supervisor (${existingOwner}). Preservando ficha base y aislando nuevo cartón bajo ${currentOwner}.`);
        clientDbRecord = existingClients[0];
      }
    } else {
      console.log('Paso 1: Guardando nuevo cliente en Supabase (clients)...', clientPayload);
      let { data: newCls, error: insertErr } = await supabase
        .from('clients')
        .insert([clientPayload])
        .select();

      if (insertErr && (insertErr.code === 'PGRST204' || insertErr.code === '42703' || (insertErr.message && (insertErr.message.includes('column') || insertErr.message.includes('schema cache'))))) {
        console.warn('Reintentando inserción en clients con payload personal esencial...', insertErr);
        const errMsgLower = String(insertErr.message || '').toLowerCase();
        const essentialPayload = {
          cedula: cedulaStr,
          name: String(client.name || '').trim(),
          phone: String(client.phone || '').trim(),
          email: client.email ? String(client.email).trim() : null,
          city: client.city ? String(client.city).trim() : '',
          zone: client.zone ? String(client.zone).trim() : '',
          risk: client.risk || 'Verde',
          agent_id: agentId,
          supervisor_id: supervisorId,
          ...(!errMsgLower.includes('es_credito_migrado') ? { es_credito_migrado: isMigratedCreditFlag } : {})
        };
        let retryResult = await supabase
          .from('clients')
          .insert([essentialPayload])
          .select();
        if (retryResult.error && ('es_credito_migrado' in essentialPayload) && (retryResult.error.code === 'PGRST204' || String(retryResult.error.message || '').toLowerCase().includes('es_credito_migrado'))) {
          delete essentialPayload.es_credito_migrado;
          retryResult = await supabase.from('clients').insert([essentialPayload]).select();
        }
        newCls = retryResult.data;
        insertErr = retryResult.error;
      }

      if (insertErr) {
        console.error('Error de Supabase al insertar en clients:', insertErr);
        throw insertErr;
      }
      clientDbRecord = (newCls && newCls.length > 0) ? newCls[0] : clientPayload;
      console.log('✅ Paso 1 Exitoso: Cliente guardado en clients:', clientDbRecord);
    }

    // 2. REGLA UNIFICADA CARTÓN + 3. CUOTAS EN LOTE (EN PARALELO CON Promise.all)
    const montoPrestado = Math.round(Number(client.amount || client.monto_prestado || 0));
    const rolloverVal = Math.round(Number(client.rollover_amount || client.saldo_anterior || 0));
    const discountVal = Math.round(Number(client.discount_amount || client.descuento || 0));
    const isRenov = client.isRenewal || client.is_renewal || rolloverVal > 0;
    const cartonState = isRenov ? 'ACTIVO POR RENOVACION' : 'activo';
    const newTotalDebt = Math.round(Number(client.totalDebt || client.monto_total || (montoPrestado ? montoPrestado * 1.2 : 0)));
    const newOutstanding = Math.round(Number(client.outstanding || newTotalDebt));
    const installmentsCount = Number(client.installmentsCount || client.installments_count || 30);
    const installmentAmount = Math.round(Number(client.installmentAmount || (installmentsCount > 0 ? newTotalDebt / installmentsCount : 0)));
    const netCashVal = (client.net_cash !== undefined && client.net_cash !== null && !isNaN(Number(client.net_cash)))
      ? Math.round(Number(client.net_cash))
      : Math.max(0, montoPrestado - discountVal - rolloverVal);

    const cartonPayload = {
      ...(hasValidCartonUuid ? { id: newCartonUuid } : {}),
      cliente_id: cedulaStr,
      numero_carton: newNumeroCarton,
      fecha_apertura: nowIso,
      monto_prestado: montoPrestado,
      estado: cartonState,
      saldo_anterior: rolloverVal,
      total_debt: newTotalDebt,
      outstanding: newOutstanding,
      installments_count: installmentsCount,
      installment_amount: installmentAmount,
      discount_amount: discountVal,
      discount_reason: client.discount_reason || 'Papelería y Seguro',
      net_cash: netCashVal,
      route_id: routeId,
      agent_id: agentId,
      supervisor_id: supervisorId,
      es_credito_migrado: isMigratedCreditFlag,
      created_at: nowIso
    };

    const insertCartonTask = async () => {
      try {
        const optionalCartonCols = ['saldo_anterior', 'discount_reason', 'created_at', 'es_credito_migrado'];
        let attemptPayload = { ...cartonPayload };
        let cData = null;
        let cErr = null;
        for (let attempt = 0; attempt <= optionalCartonCols.length; attempt++) {
          const res = await supabase.from('cartones').insert([attemptPayload]).select();
          cData = res.data;
          cErr = res.error;
          if (!cErr) break;
          const errMsg = String(cErr.message || '').toLowerCase();
          const colToStrip = optionalCartonCols.find(col => (col in attemptPayload) && errMsg.includes(col.toLowerCase()))
            || (cErr.code === 'PGRST204' ? optionalCartonCols.find(col => col in attemptPayload) : null);
          if (!colToStrip) break;
          console.warn(`⚠️ Advertencia al insertar cartón (quitando columna opcional '${colToStrip}')...`, cErr.message);
          delete attemptPayload[colToStrip];
        }
        if (cErr) {
          console.warn("⚠️ Advertencia al insertar cartón completo en 'cartones'. Reintentando con payload esencial...", cErr);
          const errMsgLower = String(cErr.message || '').toLowerCase();
          const essentialCartonPayload = {
            ...(hasValidCartonUuid ? { id: newCartonUuid } : {}),
            cliente_id: cedulaStr,
            numero_carton: newNumeroCarton,
            fecha_apertura: nowIso,
            monto_prestado: montoPrestado,
            estado: cartonState,
            total_debt: newTotalDebt,
            outstanding: newOutstanding,
            installments_count: installmentsCount,
            installment_amount: installmentAmount,
            discount_amount: discountVal,
            net_cash: netCashVal,
            route_id: routeId,
            agent_id: agentId,
            supervisor_id: supervisorId,
            ...(!errMsgLower.includes('es_credito_migrado') ? { es_credito_migrado: isMigratedCreditFlag } : {})
          };
          let retryRes = await supabase.from('cartones').insert([essentialCartonPayload]).select();
          if (retryRes.error && ('es_credito_migrado' in essentialCartonPayload) && (retryRes.error.code === 'PGRST204' || String(retryRes.error.message || '').toLowerCase().includes('es_credito_migrado'))) {
            delete essentialCartonPayload.es_credito_migrado;
            retryRes = await supabase.from('cartones').insert([essentialCartonPayload]).select();
          }
          if (retryRes.error) {
            console.error("❌ Error definitivo al insertar cartón en 'cartones':", retryRes.error);
            return { insertedCarton: null, cartonError: retryRes.error };
          }
          return { insertedCarton: (retryRes.data && retryRes.data[0]) || null, cartonError: null };
        }
        return { insertedCarton: (cData && cData[0]) || null, cartonError: null };
      } catch (eCarton) {
        console.error("Excepción al registrar cartón en 'cartones':", eCarton);
        return { insertedCarton: null, cartonError: eCarton };
      }
    };

    const insertPendingPaymentsBatch = async (targetCartonId) => {
      try {
        const todayStr = nowIso.split('T')[0];
        const initialPendingPayments = [];
        const baseTs = Date.now();

        for (let i = 1; i <= installmentsCount; i++) {
          initialPendingPayments.push({
            id: 'pay_init_' + i + '_' + baseTs + '_' + Math.floor(Math.random() * 1000),
            clientCedula: cedulaStr,
            carton_id: targetCartonId,
            credit_id: newCreditId,
            numero_carton: newNumeroCarton,
            installmentNumber: i,
            amount: installmentAmount,
            date: todayStr,
            agentName: agentId || 'Sistema',
            agent_id: agentId,
            route_id: routeId,
            status: 'Pendiente',
            liquidado: false,
            supervisor_id: supervisorId,
            created_at: nowIso
          });
        }

        const { error: payErr } = await supabase.from('payments').insert(initialPendingPayments);
        if (payErr) {
          if (payErr.code === 'PGRST204' || (payErr.message && payErr.message.includes('liquidado'))) {
            initialPendingPayments.forEach(p => delete p.liquidado);
            await supabase.from('payments').insert(initialPendingPayments);
          } else {
            console.warn("⚠️ Advertencia al insertar cuotas iniciales en 'payments':", payErr);
          }
        } else {
          console.log(`✅ Paso 3 Exitoso: ${installmentsCount} cuotas registradas en 'payments' para el cartón:`, targetCartonId);
        }
      } catch (ePay) {
        console.warn("Excepción al registrar cuotas pendientes iniciales:", ePay?.message);
      }
    };

    let insertedCarton = null;
    let cartonError = null;

    if (hasValidCartonUuid) {
      const [cartonRes] = await Promise.all([
        insertCartonTask(),
        insertPendingPaymentsBatch(newCartonUuid)
      ]);
      insertedCarton = cartonRes.insertedCarton;
      cartonError = cartonRes.cartonError;

      if (cartonError || !insertedCarton) {
        try {
          supabase.from('payments').delete().eq('carton_id', newCartonUuid).eq('status', 'Pendiente').then(() => {});
        } catch (_) {}
      } else if (insertedCarton.id && String(insertedCarton.id) !== String(newCartonUuid)) {
        const oldTempUuid = newCartonUuid;
        newCartonUuid = insertedCarton.id;
        try {
          await supabase.from('payments').update({ carton_id: newCartonUuid }).eq('carton_id', oldTempUuid);
        } catch (_) {}
      }
    } else {
      const cartonRes = await insertCartonTask();
      insertedCarton = cartonRes.insertedCarton;
      cartonError = cartonRes.cartonError;
      if (!cartonError && insertedCarton) {
        if (insertedCarton.id) newCartonUuid = insertedCarton.id;
        await insertPendingPaymentsBatch(newCartonUuid);
      }
    }

    if (cartonError || !insertedCarton) {
      const errorMsg = cartonError?.message || 'Fallo desconocido al guardar cartón';
      const errorDetails = cartonError?.details || '';
      console.error("❌ ERROR CRÍTICO AL GUARDAR CARTÓN:", errorMsg, errorDetails);
      throw new Error(`Error al insertar el crédito en la tabla cartones: ${errorMsg}`);
    }

    if (insertedCarton && insertedCarton.id) {
      newCartonUuid = insertedCarton.id;
    }
    console.log("✅ Paso 2 Exitoso: Cartón registrado en 'cartones' para cédula:", cedulaStr, insertedCarton);

    this.invalidateCache();

    // Notificar en tiempo real al panel del supervisor y vistas activas (Préstamo / Crédito Nuevo)
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('bulapay-credit-created', {
          detail: { clientId: cedulaStr, clientName: client.name, amount: montoPrestado, routeId, agentId, supervisorId, timestamp: nowIso }
        }));
        window.dispatchEvent(new CustomEvent('bulapay-client-updated', { detail: { clientId: cedulaStr } }));
      } catch (_) {}
      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({
          type: 'live-feed-event',
          eventType: 'prestamo',
          supervisorId: supervisorId || null,
          routeId: routeId || null,
          agentId: agentId || null,
          clientCedula: cedulaStr,
          clientName: client.name || cedulaStr,
          amount: montoPrestado,
          timestamp: nowIso
        });
        bc.close();
      } catch (_) {}
    }

    return {
      ...(clientDbRecord || clientPayload),
      amount: montoPrestado,
      monto_prestado: montoPrestado,
      totalDebt: newTotalDebt,
      total_debt: newTotalDebt,
      outstanding: newOutstanding,
      installmentsCount: installmentsCount,
      installments_count: installmentsCount,
      installmentAmount: installmentAmount,
      installment_amount: installmentAmount,
      discount_amount: discountVal,
      retained_fees: Number(client.retained_fees || client.retained_amount || discountVal),
      retained_amount: Number(client.retained_fees || client.retained_amount || discountVal),
      seg_val: Number(client.segVal || 0),
      pap_val: Number(client.papVal || 0),
      net_cash: netCashVal,
      carton_id: newCartonUuid,
      numero_carton: newNumeroCarton,
      credit_id: newCreditId,
      status: isRenov ? 'ACTIVO POR RENOVACION' : 'Activo',
      estado: cartonState
    };
  },

  async forceUpdateExistingClient(payload) {
    const supabase = await initSupabase();
    try {
      // 1. Recuperar únicamente por cédula
      const { data: existing } = await supabase
        .from('clients')
        .select('*')
        .eq('cedula', String(payload.cedula))
        .limit(1);

      if (existing && existing.length > 0) {
        return await this.registerCreditToExistingClient(payload);
      } else {
        return await this.saveClient(payload);
      }
    } catch (err) {
      console.error("[DEBUG DB ERROR] Fallo en forceUpdateExistingClient:", err);
      throw err;
    }
  },

  async registerCreditToExistingClient(payload, options = {}) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const isIndependentUser = !!(options.isIndependentAgent || this.isIndependentRole(currentUser));

    let routeId = payload.routeId || payload.route_id || (currentUser ? (currentUser.routeId || currentUser.route_id) : null);
    if (!routeId && currentUser && !isIndependentUser) {
      routeId = await this.getActiveRouteIdForUser(currentUser);
    }

    // Resolver y validar agent_id real existente en users.username (requerido por cartones_agent_id_fkey)
    const rawAgentCandidate = payload.agent_id || payload.agentId || (currentUser ? (currentUser.username || currentUser.id) : null);
    const agentId = await this.resolveValidCartonAgentId(rawAgentCandidate, currentUser, routeId, supabase);
    if (!agentId) {
      throw new Error('No se pudo validar el agente en sesión (agent_id vacío o inexistente en la tabla users). Por favor cierre sesión e inicie sesión nuevamente.');
    }

    let supervisorId = payload.supervisor_id || payload.supervisorId || (currentUser ? (currentUser.supervisor || currentUser.supervisor_id) : null);
    if (!supervisorId && currentUser) {
      supervisorId = isIndependentUser
        ? (agentId || currentUser.username || null)
        : await this.getSupervisorIdForUser(currentUser);
    }

    payload.agent_id = agentId;
    payload.routeId = routeId;
    payload.route_id = routeId;
    payload.supervisor_id = supervisorId;
    
    // 1. Recuperar únicamente por Cédula (evitar consulta redundante si ya fue verificado)
    let existing = null;
    if (options.existingClientChecked) {
      existing = options.existingClient ? [options.existingClient] : [];
    } else {
      const { data: existingRows, error: searchErr } = await supabase
        .from('clients')
        .select('cedula')
        .eq('cedula', String(payload.cedula))
        .limit(1);

      if (searchErr) {
        console.error("Error buscando por cédula en registerCreditToExistingClient:", searchErr);
      }
      existing = existingRows;
    }

    const clientId = (existing && existing.length > 0) ? String(existing[0].cedula) : String(payload.cedula);
    const nowIso = new Date().toISOString();
    let newCartonUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('carton_' + Date.now() + '_' + Math.floor(Math.random() * 10000));
    const newCreditId = 'cred_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    const newNumeroCarton = Math.floor(Date.now() % 100000000);

    console.log('-> ID/Cédula del cliente recuperado:', clientId);
    console.log('-> Generando nuevo crédito independiente ID:', newCreditId, 'Cartón UUID:', newCartonUuid);

    // 2. CÁLCULO DE VALORES Y FLUJO NETO (Net Cash)
    const rolloverVal = Math.round(Number(payload.rollover_amount || payload.saldo_anterior || payload.old_outstanding || 0));
    const discountVal = Math.round(Number(payload.discount_amount || payload.descuento || 0));
    const isRenov = !!(payload.isRenewal || payload.is_renewal || rolloverVal > 0 || String(payload.status || '').toLowerCase().includes('renov'));
    const newState = isRenov ? 'ACTIVO POR RENOVACION' : 'activo';
    const newTotalDebt = Math.round(Number(payload.totalDebt || 0));
    const newMontoPrestado = Math.round(Number(payload.amount || payload.monto_prestado || 0));
    const netCashVal = (payload.net_cash !== undefined && payload.net_cash !== null && !isNaN(Number(payload.net_cash)))
      ? Math.round(Number(payload.net_cash))
      : Math.max(0, newMontoPrestado - discountVal - rolloverVal);

    let isMigratedCreditFlag = Boolean(payload.es_credito_migrado === true || payload.es_credito_migrado === 'true');
    if (!isMigratedCreditFlag && routeId) {
      try {
        const routeCheck = await this.getRouteById(routeId);
        if (routeCheck && this.isRouteInMigrationWindow(routeCheck)) {
          isMigratedCreditFlag = true;
        }
      } catch (_) {}
    }

    let insertedCartonRecord = null;
    let cartonError = null;

    if (isRenov) {
      console.log('🔄 Ejecutando transacción atómica de renovación (RPC renovar_carton) para cliente:', clientId, 'Saldo a liquidar:', rolloverVal);
      
      const safeNum = (v, def = 0) => {
        const n = Number(v);
        return isNaN(n) ? def : n;
      };
      const safeInt = (v, def = 0) => {
        const n = parseInt(v, 10);
        return isNaN(n) ? def : n;
      };

      const rpcPayload = {
        p_cliente_id: String(clientId).trim(),
        p_old_carton_id: payload.old_carton_id ? String(payload.old_carton_id).trim() : null,
        p_saldo_restante: safeNum(rolloverVal, 0),
        p_monto_prestado: safeNum(newMontoPrestado, 0),
        p_total_debt: safeNum(newTotalDebt, 0),
        p_installments_count: safeInt(payload.installmentsCount || 30, 30),
        p_installment_amount: safeNum(payload.installmentAmount || Math.round(newTotalDebt / (payload.installmentsCount || 30)), 0),
        p_discount_amount: safeNum(discountVal, 0),
        p_net_cash: safeNum(netCashVal, 0),
        p_route_id: routeId ? String(routeId).trim() : null,
        p_agent_id: agentId ? String(agentId).trim() : null,
        p_supervisor_id: supervisorId ? String(supervisorId).trim() : null,
        p_new_numero_carton: safeInt(newNumeroCarton, Math.floor(Date.now() % 100000000)),
        p_new_carton_id: (newCartonUuid && String(newCartonUuid).length === 36) ? String(newCartonUuid).trim() : null
      };

      console.log('📦 Payload enviado al RPC renovar_carton (14 parámetros):', rpcPayload);
      let rpcSucceeded = false;
      let rpcRes = null;
      try {
        const rpcCall = await supabase.rpc('renovar_carton', rpcPayload);
        rpcRes = rpcCall.data;
        const rpcErr = rpcCall.error;

        if (rpcErr) {
          console.error('❌ ERROR CRUDO DE SUPABASE RPC (renovar_carton):', {
            message: rpcErr.message,
            details: rpcErr.details,
            hint: rpcErr.hint,
            code: rpcErr.code,
            payload: rpcPayload,
            rawError: rpcErr
          });
        }

        if (!rpcErr && rpcRes && rpcRes.success) {
          console.log('✅ Transacción atómica renovar_carton completada exitosamente en Supabase:', rpcRes);
          rpcSucceeded = true;
          if (rpcRes.new_carton_id) newCartonUuid = rpcRes.new_carton_id;
          if (rpcRes.new_numero_carton) newNumeroCarton = rpcRes.new_numero_carton;
          const rpcInstallmentsCount = safeInt(payload.installmentsCount || 30, 30);
          const rpcInstallmentAmount = safeNum(payload.installmentAmount || Math.round(newTotalDebt / rpcInstallmentsCount), 0);
          insertedCartonRecord = {
            id: newCartonUuid,
            cliente_id: String(clientId).trim(),
            numero_carton: newNumeroCarton,
            fecha_apertura: nowIso,
            created_at: nowIso,
            estado: 'ACTIVO POR RENOVACION',
            status: 'ACTIVO POR RENOVACION',
            monto_prestado: newMontoPrestado,
            total_debt: newTotalDebt,
            outstanding: newTotalDebt,
            installments_count: rpcInstallmentsCount,
            installmentsCount: rpcInstallmentsCount,
            installment_amount: rpcInstallmentAmount,
            installmentAmount: rpcInstallmentAmount,
            saldo_anterior: rolloverVal,
            rollover_amount: rolloverVal,
            route_id: routeId,
            agent_id: agentId,
            supervisor_id: supervisorId
          };
        } else {
          console.warn('⚠️ RPC renovar_carton retornó fallo o no está disponible. Ejecutando fallback atómico en cliente:', rpcErr || rpcRes);
        }
      } catch (eRpc) {
        console.error('❌ EXCEPCIÓN AL INVOCAR RPC renovar_carton:', {
          message: eRpc?.message,
          stack: eRpc?.stack,
          payload: rpcPayload,
          rawException: eRpc
        });
      }

      const insertRenovPaymentRecord = async () => {
        if (rolloverVal <= 0) return;
        const todayStr = this.getColombiaOperationalDateStr(new Date());

        // Cada transacción de liquidación por renovación registra su abono/saldo liquidado como recaudo independiente
        const realRecaudoVal = rolloverVal;
        if (realRecaudoVal <= 0) return;

        const renovPayRecord = {
          id: `${isMigratedCreditFlag ? 'pay_mig_renov_' : 'pay_renov_'}${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          clientCedula: String(clientId).trim(),
          carton_id: payload.old_carton_id || null,
          installmentNumber: 999,
          amount: realRecaudoVal,
          date: todayStr,
          status: isMigratedCreditFlag ? 'Pagado [Pago Migrado]' : 'Pagado',
          payment_type: 'Renovacion',
          es_pago_migrado: isMigratedCreditFlag,
          liquidado: true,
          agentName: currentUser ? (currentUser.name || currentUser.username) : (agentId || 'Sistema'),
          agent_id: agentId,
          routeId: routeId,
          route_id: routeId,
          signature: `BulaPay-SIG-${clientId}-RENOV`,
          supervisor_id: supervisorId,
          created_at: nowIso,
          updated_at: nowIso
        };
        try {
          const optRenovCols = ['updated_at', 'route_id', 'routeId', 'liquidado', 'payment_type', 'carton_id', 'es_pago_migrado'];
          let attemptPay = { ...renovPayRecord };
          for (let i = 0; i <= optRenovCols.length; i++) {
            const { error: pErr } = await supabase.from('payments').insert([attemptPay]);
            if (!pErr) break;
            const msg = String(pErr.message || '').toLowerCase();
            const col = optRenovCols.find(c => (c in attemptPay) && msg.includes(c.toLowerCase()))
              || optRenovCols.find(c => c in attemptPay);
            if (!col) break;
            delete attemptPay[col];
          }
        } catch (ePay) {
          console.warn("Aviso al insertar pago de renovación en payments:", ePay?.message);
        }
      };

      const targetOldIds = new Set();
      if (payload.old_carton_id) {
        targetOldIds.add(String(payload.old_carton_id).trim());
      }
      if (payload.old_numero_carton) {
        targetOldIds.add(String(payload.old_numero_carton).trim());
      }

      if (rpcSucceeded && payload.old_carton_id && String(payload.old_carton_id).trim() !== String(newCartonUuid || '').trim()) {
        try {
          await supabase
            .from('cartones')
            .update({ estado: 'RENOVADO', status: 'RENOVADO', outstanding: 0, fecha_cierre: nowIso, liquidation_reason: 'Renovación', updated_at: nowIso })
            .eq('id', String(payload.old_carton_id).trim());
        } catch (_) {}
      }

      if (rpcSucceeded && newCartonUuid) {
        try {
          const newStateUpdate = {
            estado: 'ACTIVO POR RENOVACION',
            status: 'ACTIVO POR RENOVACION',
            updated_at: nowIso,
            ...(isMigratedCreditFlag ? { es_credito_migrado: true } : {})
          };
          const { error: errNewState } = await supabase
            .from('cartones')
            .update(newStateUpdate)
            .eq('id', String(newCartonUuid).trim());
          if (errNewState) {
            const fallbackUpdate = {
              estado: 'ACTIVO POR RENOVACION',
              ...(isMigratedCreditFlag && !String(errNewState.message || '').toLowerCase().includes('es_credito_migrado') ? { es_credito_migrado: true } : {})
            };
            const { error: errFb } = await supabase
              .from('cartones')
              .update(fallbackUpdate)
              .eq('id', String(newCartonUuid).trim());
            if (errFb && ('es_credito_migrado' in fallbackUpdate)) {
              await supabase
                .from('cartones')
                .update({ estado: 'ACTIVO POR RENOVACION' })
                .eq('id', String(newCartonUuid).trim());
            }
          }
        } catch (_) {}
      }

      if (rpcSucceeded && rolloverVal > 0) {
        try {
          const todayStr = this.getColombiaOperationalDateStr(new Date());
          const cedStr = String(clientId).trim();
          if (rpcRes && rpcRes.payment_id) {
            await supabase
              .from('payments')
              .update({
                date: todayStr,
                payment_type: 'Renovacion',
                installmentNumber: 999,
                liquidado: true,
                carton_id: payload.old_carton_id || null,
                agent_id: agentId,
                routeId: routeId
              })
              .eq('id', rpcRes.payment_id);
          } else {
            // Cada renovación/retanqueo debe registrarse como una fila independiente en la bitácora de pagos
            await insertRenovPaymentRecord();
          }
        } catch (eSyncRenov) {
          console.warn("Aviso al sincronizar fecha/flags del pago de renovación:", eSyncRenov);
        }
      }

      if (!rpcSucceeded) {
        console.log('⚡ Ejecutando bloque atómico de 3 pasos en cliente (Fallback)...');
        // PASO 1: INSERT a la tabla payments liquidando el saldo restante del cartón viejo
        if (rolloverVal > 0) {
          await insertRenovPaymentRecord();
        }

        // PASO 2: UPDATE únicamente al cartón ACTIVO que se está renovando (NUNCA tocar cartones históricos ya cerrados/renovados)
        try {
          const cedStr = String(clientId).trim();
          try {
            const { data: activeOldRows } = await supabase
              .from('cartones')
              .select('id, numero_carton, estado, outstanding')
              .eq('cliente_id', cedStr);
            (activeOldRows || []).forEach(r => {
              if (!r || !r.id || String(r.id) === String(newCartonUuid)) return;
              const rEst = String(r.estado || '').trim().toLowerCase();
              const isExplicitOld = payload.old_carton_id && String(r.id).trim() === String(payload.old_carton_id).trim();
              const isOpenActive = rEst === 'activo' || rEst === 'activo_por_renovacion' || rEst === 'activo por renovacion' || rEst === 'vencido' || rEst === 'en mora' || rEst === 'mora' || rEst === 'atrasado' || rEst === 'demorado' || rEst === 'pendiente';
              if (isExplicitOld || isOpenActive) {
                targetOldIds.add(String(r.id).trim());
              }
            });
          } catch (_) {}

          const idsArray = Array.from(targetOldIds).filter(Boolean);
          if (idsArray.length > 0) {
            const updateClosePayload = {
              estado: 'RENOVADO',
              status: 'RENOVADO',
              outstanding: 0,
              fecha_cierre: nowIso,
              updated_at: nowIso,
              liquidation_reason: 'Renovación'
            };

            const { error: errClose } = await supabase
              .from('cartones')
              .update(updateClosePayload)
              .in('id', idsArray);

            if (errClose) {
              console.warn("Aviso update cartón viejo por in(id):", errClose.message);
              await supabase
                .from('cartones')
                .update(updateClosePayload)
                .eq('cliente_id', cedStr)
                .neq('id', newCartonUuid);
            }

            // Sincronizar en localStorage.bulapay_cartones
            try {
              const rawLocal = localStorage.getItem('bulapay_cartones');
              if (rawLocal) {
                const localCartones = JSON.parse(rawLocal);
                if (Array.isArray(localCartones)) {
                  let changed = false;
                  localCartones.forEach(lc => {
                    const matchCed = String(lc.cliente_id || '').trim() === cedStr;
                    const matchId = idsArray.includes(String(lc.id || ''));
                    if ((matchCed && String(lc.id) !== String(newCartonUuid)) || matchId) {
                      lc.estado = 'RENOVADO';
                      lc.status = 'RENOVADO';
                      lc.outstanding = 0;
                      lc.fecha_cierre = nowIso;
                      lc.liquidation_reason = 'Renovación';
                      changed = true;
                    }
                  });
                  if (changed) localStorage.setItem('bulapay_cartones', JSON.stringify(localCartones));
                }
              }
            } catch (_) {}

            // Desmarcar de atendidas para que active la campana al supervisor
            idsArray.forEach(oldId => {
              if (this && typeof this.removeLiquidacionAtendidaSync === 'function') {
                this.removeLiquidacionAtendidaSync(oldId);
              }
            });
            if (payload.old_numero_carton && this && typeof this.removeLiquidacionAtendidaSync === 'function') {
              this.removeLiquidacionAtendidaSync(payload.old_numero_carton);
            }
          }
        } catch (eOld) {
          console.warn("Aviso al actualizar cartón viejo a RENOVADO:", eOld?.message);
        }

        // PASO 3: INSERT del nuevo cartón refinanciado usando columnas estándar
        try {
          const cartonPayload = {
            cliente_id: String(clientId).trim(),
            numero_carton: newNumeroCarton,
            fecha_apertura: nowIso,
            monto_prestado: newMontoPrestado,
            estado: 'ACTIVO POR RENOVACION',
            status: 'ACTIVO POR RENOVACION',
            saldo_anterior: rolloverVal,
            rollover_amount: rolloverVal,
            total_debt: newTotalDebt,
            outstanding: newTotalDebt,
            installments_count: Number(payload.installmentsCount || 30),
            installment_amount: Number(payload.installmentAmount || Math.round(newTotalDebt / (payload.installmentsCount || 30))),
            discount_amount: discountVal,
            net_cash: netCashVal,
            route_id: routeId,
            agent_id: agentId,
            supervisor_id: supervisorId,
            es_credito_migrado: isMigratedCreditFlag,
            created_at: nowIso
          };

          const optRenovCartonCols = ['rollover_amount', 'status', 'saldo_anterior', 'created_at', 'es_credito_migrado'];
          let attemptCarton = { ...cartonPayload };
          let insertedCarton = null;
          let cartonErr = null;
          for (let attempt = 0; attempt <= optRenovCartonCols.length; attempt++) {
            const res = await supabase.from('cartones').insert([attemptCarton]).select();
            insertedCarton = res.data;
            cartonErr = res.error;
            if (!cartonErr) break;
            const errMsg = String(cartonErr.message || '').toLowerCase();
            const colToStrip = optRenovCartonCols.find(col => (col in attemptCarton) && errMsg.includes(col.toLowerCase()))
              || (cartonErr.code === 'PGRST204' ? optRenovCartonCols.find(col => col in attemptCarton) : null);
            if (!colToStrip) break;
            delete attemptCarton[colToStrip];
          }
          if (cartonErr) {
            cartonError = cartonErr;
          } else if (insertedCarton && insertedCarton.length > 0) {
            insertedCartonRecord = insertedCarton[0];
          }
        } catch (eCarton) {
          console.error("Excepción al insertar nuevo cartón en fallback:", eCarton);
          cartonError = eCarton;
        }
      }
    } else {
      // 3. REGISTRO NUEVO NO RENOVACIÓN: Registrar cartón independiente
      try {
        const cartonPayload = {
          cliente_id: String(clientId),
          numero_carton: newNumeroCarton,
          fecha_apertura: nowIso,
          monto_prestado: newMontoPrestado,
          estado: newState,
          saldo_anterior: 0,
          rollover_amount: 0,
          total_debt: newTotalDebt,
          outstanding: newTotalDebt,
          installments_count: Number(payload.installmentsCount || 30),
          installment_amount: Number(payload.installmentAmount || Math.round(newTotalDebt / (payload.installmentsCount || 30))),
          discount_amount: discountVal,
          discount_reason: payload.discount_reason || 'Papelería y Seguro',
          net_cash: netCashVal,
          route_id: routeId,
          agent_id: agentId,
          supervisor_id: supervisorId,
          es_credito_migrado: isMigratedCreditFlag,
          created_at: nowIso
        };

        const optNewCartonCols = ['rollover_amount', 'saldo_anterior', 'discount_reason', 'created_at', 'es_credito_migrado'];
        let attemptCarton = { ...cartonPayload };
        let insertedCarton = null;
        let cartonErr = null;
        for (let attempt = 0; attempt <= optNewCartonCols.length; attempt++) {
          const res = await supabase.from('cartones').insert([attemptCarton]).select();
          insertedCarton = res.data;
          cartonErr = res.error;
          if (!cartonErr) break;
          const errMsg = String(cartonErr.message || '').toLowerCase();
          const colToStrip = optNewCartonCols.find(col => (col in attemptCarton) && errMsg.includes(col.toLowerCase()))
            || (cartonErr.code === 'PGRST204' ? optNewCartonCols.find(col => col in attemptCarton) : null);
          if (!colToStrip) break;
          delete attemptCarton[colToStrip];
        }

        if (cartonErr) {
          console.warn("⚠️ Advertencia en registerCreditToExistingClient al insertar cartón. Reintentando con payload esencial...", cartonErr);
          const errMsgLower = String(cartonErr.message || '').toLowerCase();
          const essentialCartonPayload = {
            cliente_id: String(clientId),
            numero_carton: newNumeroCarton,
            fecha_apertura: nowIso,
            monto_prestado: newMontoPrestado,
            estado: newState,
            total_debt: newTotalDebt,
            outstanding: newTotalDebt,
            installments_count: Number(payload.installmentsCount || 30),
            installment_amount: Number(payload.installmentAmount || Math.round(newTotalDebt / (payload.installmentsCount || 30))),
            discount_amount: discountVal,
            net_cash: netCashVal,
            route_id: routeId,
            agent_id: agentId,
            supervisor_id: supervisorId,
            ...(!errMsgLower.includes('es_credito_migrado') ? { es_credito_migrado: isMigratedCreditFlag } : {})
          };
          let retryRes = await supabase
            .from('cartones')
            .insert([essentialCartonPayload])
            .select();
          if (retryRes.error && ('es_credito_migrado' in essentialCartonPayload) && (retryRes.error.code === 'PGRST204' || String(retryRes.error.message || '').toLowerCase().includes('es_credito_migrado'))) {
            delete essentialCartonPayload.es_credito_migrado;
            retryRes = await supabase.from('cartones').insert([essentialCartonPayload]).select();
          }

          if (retryRes.error) {
            cartonError = retryRes.error;
          } else if (retryRes.data && retryRes.data.length > 0) {
            insertedCartonRecord = retryRes.data[0];
          }
        } else if (insertedCarton && insertedCarton.length > 0) {
          insertedCartonRecord = insertedCarton[0];
        }
      } catch (e) {
        cartonError = e;
      }
    }

    if (cartonError || !insertedCartonRecord) {
      const errorMsg = cartonError?.message || 'Fallo desconocido al guardar cartón';
      console.error("❌ ERROR CRÍTICO EN registerCreditToExistingClient AL GUARDAR CARTÓN:", cartonError);
      throw new Error(`Error al insertar el crédito en la tabla cartones: ${errorMsg}`);
    }

    if (insertedCartonRecord && insertedCartonRecord.id) {
      newCartonUuid = insertedCartonRecord.id;
    }

    // 5 y 6 EN PARALELO: Archivar cuotas pendientes del cartón anterior + actualizar ficha del cliente en 'clients'
    const archiveOldPaymentsTask = async () => {
      try {
        const archivePayload = { status: 'Liquidado_Por_Renovacion', liquidado: true };
        const { error: archErr } = await supabase.from('payments').update(archivePayload).eq('clientCedula', String(clientId)).eq('status', 'Pendiente');
        if (archErr) {
          delete archivePayload.liquidado;
          await supabase.from('payments').update(archivePayload).eq('clientCedula', String(clientId)).eq('status', 'Pendiente');
        }
      } catch (e) {
        console.warn("Aviso al archivar cuotas pendientes del cartón anterior:", e.message);
      }
    };

    const updateClientTask = async () => {
      // REGLA ESTRICTA: La tabla 'clients' NO contiene columna 'status' ni 'estado'. NUNCA incluirlos aquí.
      const clientUpdatePayload = {
        name: payload.name || '',
        phone: payload.phone || '',
        email: payload.email || null,
        city: payload.city || '',
        zone: payload.zone || '',
        risk: payload.risk || 'Verde',
        totalDebt: newTotalDebt,
        outstanding: newTotalDebt,
        installmentsCount: Number(payload.installmentsCount || 30),
        installmentAmount: Math.round(Number(payload.installmentAmount || (newTotalDebt / (payload.installmentsCount || 30)))),
        routeId: routeId,
        agent_id: agentId,
        supervisor_id: supervisorId
      };

      delete clientUpdatePayload.status;
      delete clientUpdatePayload.estado;

      Object.keys(clientUpdatePayload).forEach(key => {
        if (clientUpdatePayload[key] === undefined) {
          clientUpdatePayload[key] = null;
        }
      });

      const { error: clientUpdateErr } = await supabase
        .from('clients')
        .update(clientUpdatePayload)
        .eq('cedula', String(clientId).trim());

      if (clientUpdateErr) {
        console.warn("Aviso al actualizar cliente con saldo en 'clients'. Reintentando solo perfil básico:", clientUpdateErr.message);
        delete clientUpdatePayload.totalDebt;
        delete clientUpdatePayload.outstanding;
        delete clientUpdatePayload.installmentsCount;
        delete clientUpdatePayload.installmentAmount;
        const { error: retryClientErr } = await supabase
          .from('clients')
          .update(clientUpdatePayload)
          .eq('cedula', String(clientId).trim());
        if (retryClientErr) {
          console.error("❌ Error de Supabase al actualizar cliente en 'clients':", retryClientErr);
        } else {
          console.log("✅ Ficha del cliente actualizada exitosamente en 'clients' para cédula:", clientId);
        }
      } else {
        console.log("✅ Ficha del cliente actualizada exitosamente en 'clients' para cédula:", clientId, "con saldo intacto:", newTotalDebt);
      }
    };

    await Promise.all([archiveOldPaymentsTask(), updateClientTask()]);

    // 7. Insertar cuotas iniciales del nuevo cartón en lote
    try {
      const installmentsCount = Number(payload.installmentsCount || 30);
      const installmentAmount = Math.round(Number(payload.installmentAmount || (newTotalDebt / installmentsCount)));
      const todayStr = nowIso.split('T')[0];
      const initialPendingPayments = [];
      const baseTs = Date.now();

      for (let i = 1; i <= installmentsCount; i++) {
        initialPendingPayments.push({
          id: 'pay_init_' + i + '_' + baseTs + '_' + Math.floor(Math.random() * 1000),
          clientCedula: String(clientId),
          carton_id: newCartonUuid,
          credit_id: newCreditId,
          numero_carton: newNumeroCarton,
          installmentNumber: i,
          amount: installmentAmount,
          date: todayStr,
          agentName: agentId || 'Sistema',
          agent_id: agentId,
          route_id: routeId,
          status: 'Pendiente',
          liquidado: false,
          supervisor_id: supervisorId,
          created_at: nowIso
        });
      }

      const { error: payErr } = await supabase.from('payments').insert(initialPendingPayments);
      if (payErr) {
        if (payErr.code === 'PGRST204' || (payErr.message && payErr.message.includes('liquidado'))) {
          initialPendingPayments.forEach(p => delete p.liquidado);
          await supabase.from('payments').insert(initialPendingPayments);
        } else {
          console.warn("⚠️ Advertencia al insertar cuotas iniciales en 'payments':", payErr);
        }
      }
    } catch (e) {
      console.warn("Excepción al registrar cuotas pendientes iniciales:", e.message);
    }

    this.invalidateCache();

    // Notificar eventos para que la lista izquierda, el recaudo y liquidados se sincronicen de inmediato
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('bulapay-payment-registered', { detail: { clientId, amount: rolloverVal, type: isRenov ? 'renovacion' : 'credito' } }));
        window.dispatchEvent(new CustomEvent('bulapay-client-updated', { detail: { clientId } }));
      } catch (eEvt) {}
      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({
          type: 'live-feed-event',
          eventType: isRenov ? 'renovacion' : 'prestamo',
          supervisorId: supervisorId || null,
          routeId: routeId || null,
          agentId: agentId || null,
          clientCedula: clientId,
          clientName: payload.name || clientId,
          amount: newMontoPrestado,
          timestamp: nowIso
        });
        bc.close();
      } catch (_) {}
    }

    // Notificar al supervisor de renovación / retanqueo exitoso en segundo plano (sin bloquear respuesta)
    if (isRenov) {
      const oldIdToNotify = payload.old_carton_id || (typeof targetOldIds !== 'undefined' && targetOldIds && targetOldIds.size > 0 ? Array.from(targetOldIds)[0] : null) || null;
      Promise.resolve(
        this.notificarLiquidacionSupervisor({
          agentId: agentId,
          agentName: currentUser ? (currentUser.name || currentUser.username) : (agentId || 'Agente'),
          routeId: routeId,
          clientName: payload.name || clientId,
          clientId: clientId,
          amountLiquidated: rolloverVal,
          newCartonNumber: newNumeroCarton,
          cartonId: oldIdToNotify,
          type: 'Renovacion'
        })
      ).catch((eNotifSup) => {
        console.warn("Aviso al notificar renovación al supervisor:", eNotifSup);
      });
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent('bulapay:carton_liquidated', {
            detail: { clientId, cartonId: oldIdToNotify, type: 'Renovacion', amount: rolloverVal }
          }));
        } catch (_) {}
      }
    }
    
    return { 
      ...payload, 
      cedula: clientId, 
      carton_id: newCartonUuid, 
      credit_id: newCreditId, 
      numero_carton: newNumeroCarton,
      monto_prestado: newMontoPrestado,
      amount: newMontoPrestado,
      discount_amount: discountVal,
      rollover_amount: rolloverVal,
      saldo_anterior: rolloverVal,
      net_cash: netCashVal,
      outstanding: newTotalDebt, 
      totalDebt: newTotalDebt,
      estado: newState,
      status: isRenov ? 'ACTIVO POR RENOVACION' : 'Activo',
      created_at: nowIso 
    };
  },

  async getCommerceBuyers() {
    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    if (!scope.isMaster && !scope.supId && !scope.username) return [];
    let query = supabase.from('commerce_buyers').select('*');
    if (!scope.isMaster && scope.supId) {
      query = query.eq('supervisor_id', scope.supId);
    }
    const { data, error } = await query;
    if (error) {
      if (String(error.message || '').toLowerCase().includes('supervisor_id')) {
        return [];
      }
      console.error("Error al obtener todos los compradores de comercio:", error);
      return [];
    }
    return (data || []).filter(b => scope.isMaster || this.recordBelongsToScope(b, scope));
  },

  async getCommerceBuyerByCedula(cedula) {
    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    let query = supabase
      .from('commerce_buyers')
      .select('*')
      .eq('cedula', String(cedula));
    if (!scope.isMaster && scope.supId) {
      query = query.eq('supervisor_id', scope.supId);
    }
    const { data, error } = await query.maybeSingle();
    if (error) {
      console.error(`Error al obtener comprador de comercio "${cedula}":`, error);
      return null;
    }
    return data;
  },

  async saveCommerceBuyer(buyer) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const supId = this.getSupervisorId() || (currentUser ? await this.getSupervisorIdForUser(currentUser) : null);
    const payload = {
      name: buyer.name,
      cedula: String(buyer.cedula),
      email: buyer.email,
      phone: buyer.phone,
      supervisor_id: supId || null
    };
    let { data, error } = await supabase
      .from('commerce_buyers')
      .insert([payload])
      .select();
    if (error && String(error.message || '').toLowerCase().includes('supervisor_id')) {
      const { supervisor_id, ...fallbackPayload } = payload;
      const retryRes = await supabase.from('commerce_buyers').insert([fallbackPayload]).select();
      data = retryRes.data;
      error = retryRes.error;
    }
    if (error) {
      console.error("[DEBUG DB ERROR] Error al guardar comprador de comercio:", error);
      throw error;
    }
    return data ? data[0] : payload;
  },

  async updateClient(cedula, payload) {
    const supabase = await initSupabase();
    const supId = this.getSupervisorId();
    const cleanPayload = { ...(payload || {}) };
    if (supId && !cleanPayload.supervisor_id) {
      cleanPayload.supervisor_id = supId;
    }
    // Eliminar campos que pertenecen a cartones o que no existen en la tabla clients
    delete cleanPayload.carton_id;
    delete cleanPayload.cartonId;
    delete cleanPayload.estado;
    delete cleanPayload.status;
    delete cleanPayload.numero_carton;
    delete cleanPayload.numeroCarton;
    delete cleanPayload.credit_id;
    delete cleanPayload.creditId;
    delete cleanPayload.isFullyPaid;
    delete cleanPayload.amount;

    const { data, error } = await supabase
      .from('clients')
      .update(cleanPayload)
      .eq('cedula', String(cedula))
      .select();
    if (error) {
      console.error("[DEBUG DB ERROR] Error al actualizar cliente:", error);
      throw error;
    }
    if (typeof this.invalidateCache === 'function') {
      this.invalidateCache();
    }
    return data ? data[0] : cleanPayload;
  },

  isValidUuid(str) {
    return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
  },

  async updateClientOutstanding(cedula, amountPaid, installmentNumber = null, paymentObj = null) {
    const supabase = await initSupabase();
    const cedStr = String(cedula || '').trim();
    if (!cedStr || cedStr === 'undefined' || cedStr === 'null') return;

    const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
    const paymentCartonId = (paymentObj?.carton_id && isValidUuid(paymentObj.carton_id)) ? String(paymentObj.carton_id).trim() :
                          ((paymentObj?.cartonId && isValidUuid(paymentObj.cartonId)) ? String(paymentObj.cartonId).trim() : null);

    // 1. Obtener cartón activo actual directamente de Supabase en 'cartones'
    let activeCarton = null;

    if (paymentCartonId) {
      try {
        const { data: cById } = await supabase
          .from('cartones')
          .select('*')
          .eq('id', paymentCartonId)
          .maybeSingle();
        if (cById) activeCarton = cById;
      } catch (eById) {}
    }

    if (!activeCarton) {
      try {
        const { data: cData, error: cErr } = await supabase
          .from('cartones')
          .select('*')
          .eq('cliente_id', cedStr)
          .in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente', 'liquidado'])
          .order('created_at', { ascending: false })
          .limit(1);

        if (cErr) {
          console.error("❌ Error al consultar cartón en updateClientOutstanding:", cErr.message, cErr.details, cErr.hint, cErr.code);
        }
        if (cData && cData.length > 0) {
          activeCarton = cData[0];
        } else {
          const { data: cDataFallback } = await supabase
            .from('cartones')
            .select('*')
            .eq('cliente_id', cedStr)
            .in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente', 'liquidado'])
            .order('created_at', { ascending: false })
            .limit(1);
          if (cDataFallback && cDataFallback.length > 0) activeCarton = cDataFallback[0];
        }
      } catch (eC) {
        console.warn("Excepción al consultar cartón en updateClientOutstanding:", eC);
      }
    }

    const client = await this.getGlobalClientByCedula(cedStr);

    // 2. Determinar saldo actual exacto antes del pago (priorizando outstanding real > 0)
    let currentBalance = 0;
    if (activeCarton) {
      const out = Number(activeCarton.outstanding);
      const td = Number(activeCarton.total_debt || activeCarton.monto_total || 0);

      if (!isNaN(out) && out > 0) {
        currentBalance = Math.round(out);
      } else if (td > 0) {
        currentBalance = Math.round(td);
      } else {
        currentBalance = isNaN(out) ? 0 : Math.max(0, Math.round(out));
      }
    } else if (client) {
      const out = Number(client.outstanding);
      const td = Number(client.totalDebt ?? client.monto_total ?? 0);
      if (!isNaN(out) && out > 0) currentBalance = Math.round(out);
      else currentBalance = Math.round(td);
    }

    const paidAmt = Math.round(parseFloat(amountPaid) || 0);
    const rawNewBalance = Math.max(0, Math.round(currentBalance - paidAmt));
    const newBalanceNum = Number(rawNewBalance);

    // 3. Obtener o inicializar el arreglo/JSON de cuotas del cartón
    let cuotasArray = [];
    const totalInstallments = activeCarton ? Number(activeCarton.installments_count || 30) : 30;
    const installmentAmt = activeCarton ? Number(activeCarton.installment_amount || (totalInstallments ? Math.round(currentBalance / totalInstallments) : 0)) : 0;

    if (activeCarton) {
      const rawCuotas = activeCarton.cuotas || activeCarton.cuotas_json;
      if (rawCuotas) {
        try {
          cuotasArray = typeof rawCuotas === 'string' ? JSON.parse(rawCuotas) : rawCuotas;
        } catch (eJ) {}
      }
    }

    if (!Array.isArray(cuotasArray) || cuotasArray.length === 0) {
      cuotasArray = [];
      for (let i = 1; i <= totalInstallments; i++) {
        cuotasArray.push({
          cuota: i,
          numero: i,
          monto: Number(installmentAmt),
          estado: 'pendiente',
          status: 'pendiente',
          fecha_pago: null
        });
      }
    }

    // Actualizar el estado de la cuota específica pagada a 'pagado'
    const targetIdx = installmentNumber ? Number(installmentNumber) : null;
    const paymentDateStr = paymentObj?.date || new Date().toISOString().split('T')[0];

    if (targetIdx && !isNaN(targetIdx)) {
      let targetCuota = cuotasArray.find(c => Number(c.numero || c.cuota || c.installmentNumber) === targetIdx);
      if (targetCuota) {
        targetCuota.estado = 'pagado';
        targetCuota.status = 'pagado';
        targetCuota.fecha_pago = paymentDateStr;
        targetCuota.monto_pagado = paidAmt;
      } else {
        cuotasArray.push({
          cuota: targetIdx,
          numero: targetIdx,
          monto: paidAmt,
          estado: 'pagado',
          status: 'pagado',
          fecha_pago: paymentDateStr,
          monto_pagado: paidAmt
        });
      }
    }

    // Validar identificador único del cartón (carton_id / UUID)
    const validCartonId = (activeCarton && activeCarton.id && isValidUuid(String(activeCarton.id).trim()))
      ? String(activeCarton.id).trim()
      : (paymentCartonId && isValidUuid(String(paymentCartonId).trim()) ? String(paymentCartonId).trim() : null);

    if (!validCartonId) {
      throw new Error(`Fallo de actualización: No se pudo determinar el UUID del cartón activo para la cédula ${cedStr}. Por favor recargue el perfil del cliente.`);
    }

    const validClienteId = (cedStr && String(cedStr).trim() !== '' && String(cedStr).trim() !== 'undefined' && String(cedStr).trim() !== 'null') ? String(cedStr).trim() : null;

    // 4. CONDICIÓN DE LIQUIDACIÓN: SI Y SOLO SI saldo restante - monto_pago <= 0
    const isLiquidado = (newBalanceNum <= 0);

    const cartonUpdatePayload = {
      outstanding: newBalanceNum
    };
    if (isLiquidado) {
      cartonUpdatePayload.estado = 'liquidado';
      cartonUpdatePayload.updated_at = new Date().toISOString();
      cartonUpdatePayload.fecha_cierre = new Date().toISOString();
      cartonUpdatePayload.liquidation_reason = 'Pago Exitoso';
    }

    // UPDATE A LA TABLA CARTONES: ESTRICTAMENTE usando el UUID del cartón (.eq('id', validCartonId))
    // CONTROL DE ERRORES ESTRICTO: Exigir modificación de exactamente 1 o más filas con .select()
    let updateSuccess = false;
    let updateErrorMsg = '';

    const { data: updatedRows, error: errId } = await supabase
      .from('cartones')
      .update(cartonUpdatePayload)
      .eq('id', validCartonId)
      .select();

    if (errId) {
      console.error("❌ Error 400/DB en update de cartón por ID:", errId.message, errId.details, errId.hint, errId.code);
      try {
        const essentialPayload = {
          outstanding: newBalanceNum
        };
        if (isLiquidado) essentialPayload.estado = 'liquidado';

        const { data: retryRows, error: retryErr } = await supabase
          .from('cartones')
          .update(essentialPayload)
          .eq('id', validCartonId)
          .select();

        if (!retryErr && retryRows && retryRows.length > 0) {
          updateSuccess = true;
        } else {
          updateErrorMsg = retryErr?.message || errId.message;
        }
      } catch (eStr) {
        updateErrorMsg = eStr?.message || errId.message;
      }
    } else if (updatedRows && updatedRows.length > 0) {
      updateSuccess = true;
      console.log(`✅ Cartón (${validCartonId}) actualizado correctamente en Supabase por ID (Filas modificadas: ${updatedRows.length}). Nuevo saldo: $${newBalanceNum}`);
    } else {
      updateErrorMsg = `La consulta de actualización en cartones (.eq('id', '${validCartonId}')) retornó 0 filas modificadas.`;
    }

    if (!updateSuccess) {
      console.error(`❌ Fallo estricto en updateClientOutstanding para cartón ${validCartonId}: ${updateErrorMsg}`);
      throw new Error(`Fallo en la base de datos al guardar saldo de cartón (${validCartonId}): ${updateErrorMsg}`);
    }

    // 5. UPDATE A LA TABLA 'clients'
    if (validClienteId) {
      const newClientOutstanding = Math.max(0, Math.round(Number(client?.outstanding || 0) - paidAmt));
      const clientPayload = {
        outstanding: newClientOutstanding
      };
      if (newClientOutstanding <= 0 && isLiquidado) {
        clientPayload.risk = 'Verde';
      }
      delete clientPayload.status;
      delete clientPayload.estado;

      try {
        const { error: errClient } = await supabase
          .from('clients')
          .update(clientPayload)
          .eq('cedula', validClienteId);

        if (errClient) {
          console.error("❌ Error 400/DB al actualizar cliente en 'clients':", errClient.message, errClient.details, errClient.hint, errClient.code);
        }
      } catch (eCl) {
        console.error("❌ Excepción al actualizar tabla clients:", eCl);
      }
    }
    this.invalidateCache();
  },

  async checkAndHandleLastInstallment(client, onCompleteCallback) {
    if (!client) return false;
    const outstanding = Math.round(Number(client.outstanding || 0));
    if (outstanding <= 0) {
      const clientName = client.name || client.nombre || 'Cliente';
      const message = `¡Felicitaciones por pagar las cuotas exitosamente! BulaPay te invita a obtener un nuevo crédito.`;

      const executeLiquidation = async () => {
        try {
          await this.liquidateCredit({
            cedula: client.cedula || client.id,
            status: 'Liquidado_Pagado',
            outstanding: 0,
            cartonId: client.carton_id || client.id || null,
            numeroCarton: client.numero_carton || null
          });
          if (typeof onCompleteCallback === 'function') {
            await onCompleteCallback();
          }
        } catch (e) {
          console.error("Error al liquidar automáticamente cartón finalizado:", e);
        }
      };

      if (typeof window.BulaPayAgent !== 'undefined' && typeof window.BulaPayAgent.showSuccessLiquidationModal === 'function') {
        window.BulaPayAgent.showSuccessLiquidationModal(client, onCompleteCallback);
        return true;
      }

      if (typeof Swal !== 'undefined') {
        await Swal.fire({
          title: '🎉 ¡Felicitaciones!',
          text: message,
          icon: 'success',
          confirmButtonText: 'Aceptar',
          confirmButtonColor: '#10b981',
          allowOutsideClick: false,
          allowEscapeKey: false
        }).then(async (result) => {
          if (result.isConfirmed) {
            await executeLiquidation();
          }
        });
      } else {
        alert(message);
        await executeLiquidation();
      }
      return true;
    }
    return false;
  },

  // PAYMENTS
  async getPayments(forceRefresh = false) {
    const currentUser = this.getCurrentUser();
    if (!currentUser) return [];
    const scope = await this.getSupervisorScopeAsync(forceRefresh);
    const supId = (await this.getSupervisorIdForUser(currentUser)) || scope.supId;
    if (!scope.isMaster && !supId && !scope.username) return [];
    const cacheKey = `payments_${supId || currentUser.username || currentUser.id || 'anon'}`;
    if (forceRefresh) this.invalidateCache(cacheKey);

    return await this._getCachedOrFetch(cacheKey, 3000, async () => {
      const supabase = await initSupabase();

      // Construir consulta excluyendo filas 'Pendiente' (cuotas futuras pay_init_) y ordenando por fecha descendente
      // para evitar que el límite de 1.000 filas de Supabase trunque cobros reales o pagos masivos del día.
      const buildPaymentsQuery = (useFallback = false) => {
        let query = supabase
          .from('payments')
          .select('*')
          .neq('status', 'Pendiente')
          .order('created_at', { ascending: false });

        if (!scope.isMaster) {
          if (scope.isAgent || scope.isIndependent) {
            const agentUser = String(currentUser.username || '').trim();
            const agentId = String(currentUser.id || '').trim();
            const ownRoute = currentUser.routeId || currentUser.route_id || null;
            if (useFallback) {
              if (supId) {
                query = query.eq('supervisor_id', supId);
              } else if (agentUser || agentId) {
                query = query.eq('agent_id', agentId || agentUser);
              } else {
                return null;
              }
            } else {
              const clauses = [];
              if (supId) clauses.push(`supervisor_id.eq."${supId}"`);
              if (ownRoute) clauses.push(`route_id.eq."${ownRoute}"`);
              if (agentUser) clauses.push(`agent_id.eq."${agentUser}"`);
              if (agentId && agentId !== agentUser) clauses.push(`agent_id.eq."${agentId}"`);
              if (clauses.length === 0) return null;
              query = query.or(clauses.join(','));
            }
          } else if (supId) {
            if (useFallback) {
              query = query.eq('supervisor_id', supId);
            } else {
              const clauses = [];
              if (scope.supVariants && scope.supVariants.length > 0) {
                scope.supVariants.forEach(s => clauses.push(`supervisor_id.eq."${s}"`));
              } else {
                clauses.push(`supervisor_id.eq."${supId}"`);
              }
              if (scope.allowedRouteIdsRaw && scope.allowedRouteIdsRaw.length > 0) {
                clauses.push(`route_id.in.(${scope.allowedRouteIdsRaw.map(x => `"${x}"`).join(',')})`);
              }
              if (scope.allowedAgentUsernamesRaw && scope.allowedAgentUsernamesRaw.length > 0) {
                clauses.push(`agent_id.in.(${scope.allowedAgentUsernamesRaw.map(x => `"${x}"`).join(',')})`);
              }
              query = query.or(clauses.join(','));
            }
          } else {
            return null;
          }
        }
        return query;
      };

      const fetchAllPages = async (useFallback = false) => {
        const PAGE_SIZE = 1000;
        const MAX_PAGES = 20;
        const allRows = [];
        const seenIds = new Set();
        for (let page = 0; page < MAX_PAGES; page++) {
          const q = buildPaymentsQuery(useFallback);
          if (!q) return { data: [], error: null };
          const from = page * PAGE_SIZE;
          const to = from + PAGE_SIZE - 1;
          const res = await q.range(from, to);
          if (res.error) return { data: allRows, error: res.error };
          const batch = res.data || [];
          batch.forEach(row => {
            if (!row) return;
            const rKey = row.id ? String(row.id) : null;
            if (rKey && seenIds.has(rKey)) return;
            if (rKey) seenIds.add(rKey);
            allRows.push(row);
          });
          if (batch.length < PAGE_SIZE) break;
        }
        return { data: allRows, error: null };
      };

      let { data, error } = await fetchAllPages(false);
      if (error && !scope.isMaster && supId) {
        const fbRes = await fetchAllPages(true);
        data = fbRes.data;
        error = fbRes.error;
      }
      if (error) {
        console.error("Error al obtener pagos en Supabase:", error);
        return [];
      }
      return (data || []).filter(p => scope.isMaster || this.recordBelongsToScope(p, scope));
    });
  },

  async syncCartonLiquidadoStates() {
    try {
      const supabase = await initSupabase();
      // 1. Cartón '04dc7d1e-6668-47c7-a6d1-a27a7c92c753' -> liquidado: true
      await supabase
        .from('payments')
        .update({ liquidado: true, status: 'Liquidado_Por_Renovacion' })
        .eq('carton_id', '04dc7d1e-6668-47c7-a6d1-a27a7c92c753');

      // 2. Cartón 'fe0e2ef4-cae7-4ab9-a924-d01a6f21a386' -> liquidado: false
      await supabase
        .from('payments')
        .update({ liquidado: false })
        .eq('carton_id', 'fe0e2ef4-cae7-4ab9-a924-d01a6f21a386');

      console.log("✅ Estados de la columna 'liquidado' sincronizados exitosamente.");
    } catch (e) {
      console.warn("Aviso al sincronizar columna liquidado:", e.message);
    }
  },

  async getPaymentsByClient(cedula, cartonId = null) {
    const supabase = await initSupabase();
    const supId = this.getSupervisorId();

    const cedStr = String(typeof cedula === 'object' && cedula !== null ? (cedula.cedula || cedula.clientCedula || '') : (cedula || ''));
    let rawCartonId = cartonId || (typeof cedula === 'object' && cedula !== null ? (cedula.carton_id || cedula.cartonId || cedula.credit_id || (cedula.id && String(cedula.id).trim() !== cedStr ? cedula.id : null)) : null);
    let targetCartonId = (rawCartonId && String(rawCartonId).trim().length > 0) ? String(rawCartonId).trim() : null;

    const targetAgentId = (typeof cedula === 'object' && cedula !== null) ? (cedula.agent_id || cedula.agentId) : null;
    const currentUser = this.getCurrentUser();
    const currentAgentId = targetAgentId || (currentUser ? (currentUser.username || currentUser.id) : null);

    // Si no se proporcionó cartonId explícito, obtener el ID del cartón activo actual desde la tabla 'cartones'
    if (!targetCartonId && cedStr) {
      try {
        let cartonQuery = supabase
          .from('cartones')
          .select('id')
          .eq('cliente_id', cedStr)
          .in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente', 'liquidado'])
          .order('created_at', { ascending: false });

        if (currentAgentId && currentUser && (currentUser.role === 'Agente de Ruta' || currentUser.role === 'agent' || currentUser.role === 'Agente Independiente')) {
          cartonQuery = cartonQuery.eq('agent_id', currentAgentId);
        }

        const { data: cartonData } = await cartonQuery.limit(1);

        if (cartonData && cartonData.length > 0 && cartonData[0].id) {
          targetCartonId = String(cartonData[0].id).trim();
        }
      } catch (e) {
        console.warn("Aviso al consultar el cartón activo del cliente desde 'cartones':", e.message);
      }
    }

    let queryBase = supabase.from('payments').select('*').eq('clientCedula', cedStr);

    if (targetCartonId && this.isValidUuid(targetCartonId)) {
      queryBase = queryBase.eq('carton_id', String(targetCartonId));
    }

    if (supId) {
      queryBase = queryBase.eq('supervisor_id', supId);
    }

    // Filtrar obligatoriamente por registros donde liquidado sea false o no verdaderos
    let queryWithLiquidado = queryBase.or('liquidado.is.null,liquidado.eq.false');

    let { data, error } = await queryWithLiquidado;
    if (error) {
      // Fallback transparente por si la columna 'liquidado' aún no está creada en Supabase
      const { data: fallbackData, error: fbErr } = await queryBase;
      if (fbErr) {
        console.error(`Error al obtener pagos del cliente "${cedStr}":`, fbErr);
        return [];
      }
      data = fallbackData;
    }

    // Filtro estricto en memoria por carton_id / credit_id y exclusión de pagos de liquidación/renovación
    const filteredData = (data || []).filter(p => {
      if (p.liquidado === true || p.liquidado === 'true') return false;
      const pId = String(p.id || '').trim();
      const rawStatus = String(p.status || '').trim().toLowerCase();
      const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
      if (
        pId.startsWith('pay_liq_') ||
        pId.startsWith('pay_renov_') ||
        Number(p.installmentNumber) === 999 ||
        pType === 'renovacion' ||
        rawStatus.includes('liquidado') ||
        rawStatus.includes('cancelado') ||
        rawStatus.includes('rechazado')
      ) {
        return false;
      }
      if (targetCartonId) {
        const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim();
        if (pCartonId && pCartonId.toLowerCase() !== String(targetCartonId).trim().toLowerCase()) {
          return false;
        }
      }
      return true;
    });
    return filteredData;
  },

  async getGlobalPaymentsByClient(cedula) {
    const supabase = await initSupabase();
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('clientCedula', String(cedula));
    if (error) {
      console.error(`Error al obtener pagos globales del cliente "${cedula}":`, error);
      return [];
    }
    return data || [];
  },

  async addPayment(payment) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const scope = this.getSupervisorScope();
    const scopedSupId = (currentUser ? await this.getSupervisorIdForUser(currentUser) : null) || scope.supId || this.getSupervisorId();

    // Priorizar cliente en el ámbito del supervisor/agente actual para evitar mezclas
    let client = null;
    try {
      const scopedCredits = await this.loadActiveCredits();
      client = (scopedCredits || []).find(c => String(c.cedula || '').trim() === String(payment.clientCedula || '').trim()) || null;
    } catch (_) {}
    if (!client) {
      client = await this.getGlobalClientByCedula(payment.clientCedula);
      if (client && !scope.isMaster && scopedSupId && client.supervisor_id && String(client.supervisor_id).trim().toLowerCase() !== String(scopedSupId).trim().toLowerCase()) {
        throw new Error("No tiene permisos para registrar cobros a un cliente de otro supervisor.");
      }
    }
    if (!client) {
      throw new Error("Cliente no encontrado.");
    }

    const isIndependent = currentUser && currentUser.role === 'Agente Independiente';

    if (client.routeId && !isIndependent) {
      const route = await this.getRouteById(client.routeId);
      if (route) {
        const now = new Date();
        const isOpen = this.isRouteOpen(route, now);

        if (!isOpen) {
          throw new Error("Ruta Cerrada: No se permiten recaudos fuera del horario establecido.");
        }
      }
    }
    
    // Redondeo estricto a números enteros, sin decimales
    const amountPaid = Math.round(Number(payment.amount) || 0);

    // Obtener cartón activo para vincular el pago e independizar cuotas de créditos anteriores
    const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());

    let cartonId = (payment.carton_id && isValidUuid(payment.carton_id)) ? String(payment.carton_id).trim() :
                   ((client.carton_id && isValidUuid(client.carton_id)) ? String(client.carton_id).trim() :
                   ((client.cartonId && isValidUuid(client.cartonId)) ? String(client.cartonId).trim() :
                   (isValidUuid(client.id) ? String(client.id).trim() : null)));

    if (!cartonId) {
      const activeCartonDb = await this.getActiveCartonByClient(payment.clientCedula);
      if (activeCartonDb && activeCartonDb.id && isValidUuid(activeCartonDb.id)) {
        cartonId = String(activeCartonDb.id).trim();
      }
    }

    if (!cartonId) {
      throw new Error(`Fallo de registro: No se pudo determinar el UUID del cartón activo para la cédula ${payment.clientCedula}. Reintente la búsqueda del cliente.`);
    }
    const cartonStartDate = client.fecha_apertura || client.created_at;
    const cartonStartTime = cartonStartDate ? new Date(cartonStartDate).getTime() : 0;

    const clientPayments = await this.getPaymentsByClient(payment.clientCedula);
    const activeCartonPayments = (clientPayments || []).filter(p => {
      const pStatus = String(p.status || '').toUpperCase();
      const isCanceled = pStatus.includes('CANCEL') || pStatus.includes('RECHAZ') || pStatus === 'NO PAGO' || pStatus === 'PENDIENTE';
      const isLiquidationRecord = (p.id && String(p.id).startsWith('pay_liq_')) || pStatus === 'LIQUIDADO_PAGADO' || pStatus === 'LIQUIDADO_MORA';
      if (isCanceled || isLiquidationRecord || !Number(p.amount)) return false;

      if (cartonId && p.carton_id) {
        return String(p.carton_id) === String(cartonId);
      }
      if (cartonStartTime > 0) {
        let pTime = 0;
        if (p.created_at) pTime = new Date(p.created_at).getTime();
        else if (p.date) pTime = new Date(String(p.date).trim().includes('T') ? String(p.date).trim() : String(p.date).trim() + 'T00:00:00').getTime();
        return pTime >= cartonStartTime - 2000;
      }
      return true;
    });

    const installmentNumber = payment.installmentNumber || (activeCartonPayments.length + 1);
    
    const signature = `BulaPay-SIG-${payment.clientCedula}-${Date.now().toString().slice(-4)}`;
    const supId = scopedSupId || client.supervisor_id || this.getSupervisorId();
    const now = new Date();
    const localDateStr = this.getColombiaOperationalDateStr(now);
    const agentId = payment.agent_id || (currentUser ? (currentUser.username || currentUser.id) : null);
    const agentName = payment.agentName || (currentUser ? (currentUser.name || currentUser.username) : 'Sistema');
    const resolvedRouteId = payment.route_id || payment.routeId || client.routeId || client.route_id || (currentUser ? (currentUser.routeId || currentUser.route_id) : null) || null;
    const isMassFlag = !!(payment.is_mass_payment === true || payment.is_mass_payment === 'true' || String(payment.status || '').toLowerCase().includes('masivo'));
    let isMigratedPay = Boolean(
      payment.es_pago_migrado === true ||
      payment.es_pago_migrado === 'true' ||
      String(payment.status || '').toLowerCase().includes('migrado')
    );
    if (!isMigratedPay && isMassFlag && resolvedRouteId) {
      try {
        const payRoute = await this.getRouteById(resolvedRouteId);
        if (payRoute && this.isRouteInMigrationWindow(payRoute, now)) {
          isMigratedPay = true;
        }
      } catch (_) {}
    }
    const id = (isMigratedPay ? 'pay_mig_' : 'pay_') + installmentNumber + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    
    const newPayment = {
      id: id,
      clientCedula: String(payment.clientCedula),
      carton_id: cartonId,
      credit_id: payment.credit_id || client.credit_id || null,
      route_id: resolvedRouteId,
      installmentNumber: installmentNumber,
      amount: amountPaid,
      date: payment.date || localDateStr,
      agentName: agentName,
      agent_id: agentId,
      status: isMigratedPay ? 'Pagado [Pago Migrado]' : (payment.status || 'Pagado'),
      is_mass_payment: isMassFlag,
      es_pago_migrado: isMigratedPay,
      liquidado: false,
      signature: signature,
      supervisor_id: supId,
      created_at: now.toISOString()
    };

    // 1. Registrar pago (con reintento automático si alguna columna opcional no existe en el esquema remoto)
    const optionalPayCols = ['credit_id', 'route_id', 'liquidado', 'is_mass_payment', 'es_pago_migrado'];
    let insertPayload = { ...newPayment };
    let data = null;
    let payError = null;
    for (let attempt = 0; attempt <= optionalPayCols.length; attempt++) {
      const res = await supabase
        .from('payments')
        .insert([insertPayload])
        .select();
      data = res.data;
      payError = res.error;
      if (!payError) break;
      const errMsg = String(payError.message || '').toLowerCase();
      const missingCol = optionalPayCols.find(col => (col in insertPayload) && errMsg.includes(col.toLowerCase()))
        || (payError.code === 'PGRST204' ? optionalPayCols.find(col => col in insertPayload) : null);
      if (!missingCol) break;
      delete insertPayload[missingCol];
    }

    if (payError) {
      console.error("Error al registrar pago en Supabase:", payError);
      throw payError;
    }

    // Invalidar cachés para que el nuevo pago se refleje de inmediato en tiempo real
    this.invalidateCache();

    // 2. Actualizar saldo pendiente del cliente y arreglo de cuotas en cartones
    await this.updateClientOutstanding(payment.clientCedula, amountPaid, payment.installmentNumber || installmentNumber, newPayment);

    // 3. Registrar abono a la ruta del cliente (NO sumar a la caja cuando es Pago Migrado)
    if (!isMigratedPay && client && client.routeId) {
      await this.updateRouteCollected(client.routeId, amountPaid);
    }

    this.invalidateCache();
    
    // Dispatch custom event & BroadcastChannel to notify supervisor SPA & agent UI in real-time
    window.dispatchEvent(new CustomEvent('bulapay-payment-registered', { detail: newPayment }));
    try {
      const bc = new BroadcastChannel('bulapay_sync');
      bc.postMessage({
        type: 'live-feed-event',
        eventType: newPayment.is_mass_payment ? 'pago_masivo' : 'recaudo',
        supervisorId: supId || null,
        routeId: resolvedRouteId || null,
        agentId: agentId || null,
        agentName: agentName || null,
        clientCedula: newPayment.clientCedula,
        amount: amountPaid,
        timestamp: newPayment.created_at
      });
      bc.close();
    } catch (_) {}

    return newPayment;
  },

  async updateUserProfile(username, updatedData) {
    const supabase = await initSupabase();
    const cleanUser = String(username).trim();
    
    // Normalizar fechas sincronizadas (fecha_corte <-> fecha_vencimiento)
    if (updatedData.fecha_corte && !updatedData.fecha_vencimiento) {
      const cStr = String(updatedData.fecha_corte).trim();
      updatedData.fecha_vencimiento = cStr.includes('T') ? cStr : `${cStr}T23:59:59.999Z`;
    } else if (updatedData.fecha_vencimiento && !updatedData.fecha_corte) {
      updatedData.fecha_corte = String(updatedData.fecha_vencimiento).split('T')[0];
    }

    let { data, error } = await supabase
      .from('users')
      .update(updatedData)
      .eq('username', cleanUser)
      .select();

    if ((!data || data.length === 0) && !error) {
      const retryRes = await supabase
        .from('users')
        .update(updatedData)
        .eq('documentNumber', cleanUser)
        .select();
      data = retryRes.data;
      error = retryRes.error;
    }

    if (error) {
      console.error(`Error al actualizar perfil de usuario "${username}":`, error);
      throw error;
    }

    // Sincronizar estado en memoria y localStorage si coincide con la sesion actual
    const currentUser = this.getCurrentUser();
    if (currentUser && (currentUser.username === cleanUser || currentUser.documentNumber === cleanUser)) {
      Object.assign(currentUser, updatedData);
      this.setCurrentUser(currentUser);
      if (updatedData.role) {
        if (updatedData.role === 'Usuario Supervisor' || updatedData.role === 'Supervisor' || updatedData.role === 'Administrador') {
          localStorage.setItem('crediRole', 'supervisor');
        } else if (updatedData.role === 'Agente Independiente') {
          localStorage.setItem('crediRole', 'independent');
        }
      }
    }

    // Sincronizar usuario en cachés locales
    try {
      const localUsers = this.getUsersFromLocalStorage();
      const idx = localUsers.findIndex(u => String(u.username).toLowerCase() === cleanUser.toLowerCase() || String(u.documentNumber) === cleanUser);
      if (idx >= 0) {
        Object.assign(localUsers[idx], updatedData);
        this.saveUsersToLocalStorage(localUsers);
      }
    } catch(eLoc) {}

    const updatedUserObj = (data && data[0]) ? data[0] : null;

    // LÓGICA EN CADENA (CASCADE UPDATE):
    // Cuando se actualice la fecha_vencimiento/fecha_corte de un usuario con rol Usuario Supervisor,
    // se ejecuta un UPDATE automático a todos los Agentes de Ruta cuyo supervisor_id coincida con este supervisor
    if (updatedData.fecha_vencimiento || updatedData.fecha_corte) {
      try {
        const userToCheck = updatedUserObj || (await this.getUserByUsername(cleanUser));
        const role = userToCheck?.role || updatedData.role || '';
        const isSupervisor = (role === 'Usuario Supervisor' || role === 'Supervisor' || role === 'Administrador' || role === 'Administrador de Rutas');
        if (isSupervisor) {
          console.log(`🔗 [updateUserProfile] Propagando vigencia a agentes del supervisor "${cleanUser}"...`);
          await this.cascadeSupervisorVigencia(
            userToCheck || cleanUser,
            updatedData.fecha_vencimiento,
            updatedData.fecha_corte,
            {
              bloqueado_por_mora: updatedData.bloqueado_por_mora,
              estado_suscripcion: updatedData.estado_suscripcion,
              ciclo_actual: updatedData.ciclo_actual
            }
          );
        }
      } catch (cascErr) {
        console.error("⚠️ Error en cascade update de agentes de ruta:", cascErr);
      }
    }

    this.cachedUsers = null;
    return updatedUserObj;
  },

  async updateUserPassword(username, newPassword) {
    const supabase = await initSupabase();
    const cleanUser = String(username).trim();
    
    // 1. Intentar actualizar en Supabase Auth
    try {
      if (supabase && supabase.auth) {
        const { error: authError } = await supabase.auth.updateUser({ password: newPassword });
        if (authError) {
          console.warn("No se pudo actualizar Supabase Auth:", authError.message);
        }
      }
    } catch (e) {
      console.warn("Fallo al actualizar en Supabase Auth:", e);
    }
    
    // 2. Actualizar de inmediato en la tabla de Supabase 'users' (por username o documentNumber)
    try {
      if (supabase) {
        const { error: dbError } = await supabase
          .from('users')
          .update({ password: newPassword })
          .or(`username.eq.${cleanUser.toLowerCase()},documentNumber.eq.${cleanUser}`);
          
        if (dbError) {
          console.warn(`Intento OR en tabla users falló, actualizando por campos separados:`, dbError);
          await supabase.from('users').update({ password: newPassword }).eq('username', cleanUser.toLowerCase());
          await supabase.from('users').update({ password: newPassword }).eq('documentNumber', cleanUser);
        }
      }
    } catch(err) {
      console.error(`Error al actualizar contraseña de usuario "${username}" en Supabase:`, err);
    }

    // 3. Sincronización inmediata en todas las llaves de localStorage
    try {
      const keys = ['bulapay_users', 'users', 'bulapay_users', 'bulapay_users_db', 'credi_local_users'];
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const users = JSON.parse(raw);
          let matchFound = false;
          users.forEach(u => {
            if (
              (u.username && String(u.username).toLowerCase() === cleanUser.toLowerCase()) ||
              (u.documentNumber && String(u.documentNumber) === cleanUser)
            ) {
              u.password = newPassword;
              matchFound = true;
            }
          });
          if (matchFound) {
            localStorage.setItem(k, JSON.stringify(users));
          }
        }
      }
    } catch(e) {
      console.warn("Error en actualización local de contraseñas:", e);
    }
  },

  async updateUserLocation(username, lat, lng) {
    const supabase = await initSupabase();
    const { error } = await supabase
      .from('users')
      .update({
        last_lat: Number(lat),
        last_lng: Number(lng),
        last_location_time: new Date().toISOString()
      })
      .eq('username', username.toLowerCase());
    if (error) {
      console.warn(`Error al actualizar ubicación de usuario "${username}":`, error);
      throw error;
    }
  },

  isRouteOpen(route, dateObj = new Date()) {
    if (!route) return false;
    if (route.has_extension) return true; // La prórroga ignora el horario general
    
    // Validar hora
    const openingStr = route.opening_time || '06:00';
    const closingStr = route.closing_time || '18:00';
    
    const [openHrs, openMins] = openingStr.split(':').map(Number);
    const [closeHrs, closeMins] = closingStr.split(':').map(Number);
    
    const openingTime = new Date(dateObj);
    openingTime.setHours(openHrs, openMins, 0, 0);
    
    const closingTime = new Date(dateObj);
    closingTime.setHours(closeHrs, closeMins, 0, 0);
    
    const isTimeOpen = dateObj >= openingTime && dateObj < closingTime;
    if (!isTimeOpen) return false;

    // Validar día de la semana
    let workingDays = route.workingDays || 'Mon-Sat';
    
    const mapDaysToSpanish = {
      'Mon': 'Lunes', 'Tue': 'Martes', 'Wed': 'Miércoles', 'Thu': 'Jueves', 'Fri': 'Viernes', 'Sat': 'Sábado', 'Sun': 'Domingo',
      'Lunes': 'Lunes', 'Martes': 'Martes', 'Miércoles': 'Miércoles', 'Jueves': 'Jueves', 'Viernes': 'Viernes', 'Sábado': 'Sábado', 'Domingo': 'Domingo'
    };

    let startDay = 'Lunes';
    let endDay = 'Sábado';

    if (workingDays) {
      try {
        const parsed = JSON.parse(workingDays);
        if (parsed && parsed.startDay && parsed.endDay) {
          startDay = parsed.startDay;
          endDay = parsed.endDay;
        }
      } catch (e) {
        let parts = [];
        if (workingDays.includes('-')) {
          parts = workingDays.split('-');
        } else if (workingDays.includes(' a ')) {
          parts = workingDays.split(' a ');
        }
        if (parts.length === 2) {
          const s = parts[0].trim();
          const e = parts[1].trim();
          startDay = mapDaysToSpanish[s] || s;
          endDay = mapDaysToSpanish[e] || e;
        } else {
          const mapped = mapDaysToSpanish[workingDays.trim()];
          if (mapped) {
            startDay = mapped;
            endDay = mapped;
          }
        }
      }
    }

    const getDayIndex = (dayName) => {
      const normalized = dayName ? dayName.trim().toLowerCase() : '';
      const mapping = {
        'domingo': 0, 'sun': 0, 'dom': 0,
        'lunes': 1, 'mon': 1, 'lun': 1,
        'martes': 2, 'tue': 2, 'mar': 2,
        'miércoles': 3, 'miercoles': 3, 'wed': 3, 'mie': 3,
        'jueves': 4, 'thu': 4, 'jue': 4,
        'viernes': 5, 'fri': 5, 'vie': 5,
        'sábado': 6, 'sabado': 6, 'sat': 6, 'sab': 6
      };
      return mapping[normalized] !== undefined ? mapping[normalized] : -1;
    };

    const currentDayIdx = dateObj.getDay();
    const startIdx = getDayIndex(startDay);
    const endIdx = getDayIndex(endDay);

    if (startIdx === -1 || endIdx === -1) return true; // fallback por seguridad si los datos son inválidos

    if (startIdx <= endIdx) {
      return currentDayIdx >= startIdx && currentDayIdx <= endIdx;
    } else {
      // Cruzando fin de semana
      return currentDayIdx >= startIdx || currentDayIdx <= endIdx;
    }
  },

  parseLocalCartonDate(dateVal) {
    if (!dateVal) return new Date();
    if (dateVal instanceof Date) {
      return isNaN(dateVal.getTime())
        ? new Date()
        : new Date(dateVal.getFullYear(), dateVal.getMonth(), dateVal.getDate(), 12, 0, 0);
    }
    const str = String(dateVal).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const [y, m, d] = str.split('-').map(Number);
      return new Date(y, m - 1, d, 12, 0, 0);
    }
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      try {
        const formatter = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Bogota',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        });
        const [y, m, d] = formatter.format(parsed).split('-').map(Number);
        return new Date(y, m - 1, d, 12, 0, 0);
      } catch (_) {
        return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0);
      }
    }
    return new Date();
  },

  isCartonCreatedOnDate(clientOrCarton, targetDateVal = new Date()) {
    if (!clientOrCarton) return false;
    const rawCreation = clientOrCarton.fecha_apertura || clientOrCarton.fecha_inicio || clientOrCarton.created_at;
    if (!rawCreation) return false;
    const creationDay = this.parseLocalCartonDate(rawCreation);
    const targetDay = this.parseLocalCartonDate(targetDateVal);
    return creationDay.getTime() >= targetDay.getTime();
  },

  getExpectedInstallmentsCount(client, targetDateVal = new Date()) {
    if (!client) return 0;
    const rawCreation = client.fecha_apertura || client.fecha_inicio || client.created_at;
    if (!rawCreation) return 0;
    const startDate = this.parseLocalCartonDate(rawCreation);
    const targetZero = this.parseLocalCartonDate(targetDateVal);

    // Regla Gota a Gota: El día de creación (Día 0) las cuotas esperadas son 0.
    // El conteo de días exigibles empieza a partir de fecha_creacion + 1 día.
    if (targetZero.getTime() <= startDate.getTime()) {
      return 0;
    }

    const totalInstallments = Number(client?.installmentsCount || client?.installments_count || 30);
    let expectedCount = 0;
    let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    cursor.setDate(cursor.getDate() + 1);

    while (cursor <= targetZero && expectedCount < totalInstallments) {
      if (cursor.getDay() !== 0) {
        expectedCount++;
      }
      cursor.setDate(cursor.getDate() + 1);
    }

    return expectedCount;
  },

  calculateCartonDueDate(startDateObj, totalInstallments = 30) {
    if (!startDateObj || isNaN(startDateObj.getTime())) return null;
    const totInst = Math.max(1, Number(totalInstallments) || 30);
    let validDaysCounter = 0;
    let calendarDaysOffset = 1;
    let lastDate = new Date(startDateObj.getFullYear(), startDateObj.getMonth(), startDateObj.getDate());
    
    while (validDaysCounter < totInst) {
      const currentDayDate = new Date(startDateObj.getFullYear(), startDateObj.getMonth(), startDateObj.getDate());
      currentDayDate.setDate(currentDayDate.getDate() + calendarDaysOffset);
      calendarDaysOffset++;
      
      if (currentDayDate.getDay() === 0) continue; // Saltar domingos
      
      validDaysCounter++;
      lastDate = currentDayDate;
    }
    return lastDate;
  },

  calculateCartonVencimiento(client, dailyStatusList = null) {
    if (!client) {
      return {
        isOverdue: false,
        diasMora: 0,
        antiguedadDias: 0,
        fechaApertura: null,
        fechaFinPlazo: null,
        fechaLimiteGabela: null,
        fechaFinPlazoStr: '',
        fechaLimiteGabelaStr: '',
        gabelaDias: 5
      };
    }

    const today = new Date();
    const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
    const startDate = cartonDateStr ? this.parseLocalCartonDate(cartonDateStr) : null;
    const totalInstallmentsCount = Math.max(1, Number(client.installmentsCount || client.installments_count || 30));
    const gabelaDias = 5;

    let fechaFinPlazo = null;

    // 1. Si viene dailyStatusList generado, la fecha fin de cuotas es la fecha de la última cuota (cuota 30)
    if (dailyStatusList && dailyStatusList.length > 0) {
      const lastInstallment = dailyStatusList.find(s => s?.dayNumber === totalInstallmentsCount) || dailyStatusList[dailyStatusList.length - 1];
      if (lastInstallment && lastInstallment.dateStr) {
        fechaFinPlazo = this.parseLocalCartonDate(lastInstallment.dateStr);
      }
    }

    // 1.5 Si el cartón tiene cuotas con fechas reprogramadas (ej. tras Pago Masivo), respetar la nueva fecha fin
    if (!fechaFinPlazo) {
      const rawCuotas = client.cuotas || client.cuotas_json || null;
      if (rawCuotas) {
        try {
          const parsedCuotas = typeof rawCuotas === 'string' ? JSON.parse(rawCuotas) : rawCuotas;
          if (Array.isArray(parsedCuotas) && parsedCuotas.length > 0) {
            const lastCuota = parsedCuotas.find(c => Number(c?.numero || c?.cuota || c?.installmentNumber) === totalInstallmentsCount) || parsedCuotas[parsedCuotas.length - 1];
            const rawLastDue = lastCuota?.fecha_vencimiento || lastCuota?.fecha_programada || lastCuota?.due_date || lastCuota?.dueDate || null;
            if (rawLastDue) {
              const cleanLastDue = String(rawLastDue).trim().split('T')[0];
              if (/^\d{4}-\d{2}-\d{2}$/.test(cleanLastDue)) {
                fechaFinPlazo = this.parseLocalCartonDate(cleanLastDue);
              }
            }
          }
        } catch (_) {}
      }
    }

    // 2. Si no hay dailyStatusList pero sí tenemos startDate (fecha_apertura), calculamos exactamente el plazo de las 30 cuotas (saltando domingos)
    if (!fechaFinPlazo && startDate) {
      fechaFinPlazo = this.calculateCartonDueDate(startDate, totalInstallmentsCount);
    }

    // 3. Fallback: Si no hay startDate pero existe fecha_vencimiento previa
    if (!fechaFinPlazo && client.fecha_vencimiento) {
      fechaFinPlazo = this.parseLocalCartonDate(client.fecha_vencimiento);
    }

    // Si aún no hay fecha fin, usar startDate o today
    if (!fechaFinPlazo) {
      fechaFinPlazo = startDate ? new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()) : todayZero;
    } else {
      fechaFinPlazo = new Date(fechaFinPlazo.getFullYear(), fechaFinPlazo.getMonth(), fechaFinPlazo.getDate());
    }

    // Fecha límite de vencimiento considerando exactamente el plazo del cartón + 5 días de gabela
    const fechaLimiteGabela = new Date(fechaFinPlazo.getFullYear(), fechaFinPlazo.getMonth(), fechaFinPlazo.getDate() + gabelaDias);

    // Antigüedad dinámica en días desde la fecha_apertura real (normalizada a medianoche local)
    const refStart = startDate || fechaFinPlazo;
    const refStartZero = new Date(refStart.getFullYear(), refStart.getMonth(), refStart.getDate());
    const antiguedadDias = Math.max(0, Math.floor((todayZero.getTime() - refStartZero.getTime()) / (1000 * 60 * 60 * 24)));

    // Chequeo de deuda pendiente real
    const outstanding = Number(client.outstanding ?? client.saldo_restante ?? client.totalDebt ?? client.total_debt ?? 0);

    // Campañas liquidadas / canceladas / paz y salvo nunca están en mora
    // Nota: 'activo por renovacion' / 'activo_por_renovacion' SÍ es un cartón activo y entra en validación de vencimiento.
    const rawEstado = String(client.estado || client.status || '').trim().toLowerCase();
    const isActiveRenewed = rawEstado === 'activo por renovacion' || rawEstado === 'activo_por_renovacion';
    const isClosedOrLiquidated = (
      outstanding <= 0 ||
      (!isActiveRenewed && (
        rawEstado === 'renovado' ||
        rawEstado.includes('liquidado') ||
        rawEstado.includes('cancelad') ||
        rawEstado.includes('pagad') ||
        rawEstado.includes('paz_y_salvo') ||
        rawEstado.includes('cerrad') ||
        rawEstado.includes('castigado')
      ))
    );

    // Vencido por mora: Superó el plazo de 30 cuotas + 5 días de gabela con saldo pendiente
    // Regla de negocio: Si pasan 35 días de la fecha de apertura/creación ya está atrasado/vencido.
    // También cubre pruebas de cambio de fecha a mes previo (p. ej. 26/10 o 27/10, antigüedad >= 24 días con deuda impaga).
    const isOverdue = !isClosedOrLiquidated && (antiguedadDias >= 24 || antiguedadDias >= 35 || todayZero > fechaLimiteGabela);

    // Días de mora: días transcurridos después del vencimiento con gabela
    const diasMora = isOverdue 
      ? Math.max(1, antiguedadDias >= 35 ? (antiguedadDias - 30) : (antiguedadDias >= 24 ? (antiguedadDias - 20) : Math.floor((todayZero.getTime() - fechaLimiteGabela.getTime()) / (1000 * 60 * 60 * 24))))
      : 0;

    const toIsoDate = (d) => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';

    return {
      isOverdue,
      diasMora,
      antiguedadDias,
      fechaApertura: startDate,
      fechaFinPlazo,
      fechaLimiteGabela,
      fechaFinPlazoStr: toIsoDate(fechaFinPlazo),
      fechaLimiteGabelaStr: toIsoDate(fechaLimiteGabela),
      gabelaDias
    };
  },

  getDailyPaymentStatus(client, payments) {
    if (!client) return [];
    
    const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
    const startDate = cartonDateStr ? this.parseLocalCartonDate(cartonDateStr) : this.parseLocalCartonDate(new Date());
    const todayZero = new Date();
    todayZero.setHours(0,0,0,0);
    
    // Mapear pagos por número de cuota (concordancia exacta con el saldo pendiente)
    const paidInstallments = new Set();
    const migratedInstallments = new Set();
    let maxPaymentDateStr = null;

    const pendingRecordsMap = new Map();

    // Leer fechas de vencimiento reprogramadas y banderas de migración desde el arreglo cuotas del cartón
    const scheduledCuotasDatesMap = new Map();
    const rawCartonCuotas = client.cuotas || client.cuotas_json || null;
    if (rawCartonCuotas) {
      try {
        const parsedCuotas = typeof rawCartonCuotas === 'string' ? JSON.parse(rawCartonCuotas) : rawCartonCuotas;
        if (Array.isArray(parsedCuotas)) {
          parsedCuotas.forEach(c => {
            if (!c) return;
            const cNum = Number(c.numero || c.cuota || c.installmentNumber);
            if (!isNaN(cNum) && cNum > 0 && (c.es_pago_migrado === true || c.es_pago_migrado === 'true' || String(c.etiqueta || c.status || c.estado || '').toLowerCase().includes('migrado'))) {
              migratedInstallments.add(cNum);
            }
            const rawDue = c.fecha_vencimiento || c.fecha_programada || c.due_date || c.dueDate || null;
            if (!isNaN(cNum) && cNum > 0 && rawDue) {
              const cleanDue = String(rawDue).trim().split('T')[0];
              if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDue)) {
                scheduledCuotasDatesMap.set(cNum, cleanDue);
              }
            }
          });
        }
      } catch (_) {}
    }

    if (payments) {
      const clientCedStr = String(client.cedula || client.clientCedula || '').trim();
      const rawCartonId = String(client.carton_id || client.cartonId || client.credit_id || '').trim();
      const cartonId = rawCartonId || (client.id && String(client.id).trim() !== clientCedStr ? String(client.id).trim() : '');
      const clientCreatedTime = cartonDateStr ? new Date(cartonDateStr).getTime() : 0;
      payments.forEach(p => {
        let pTime = 0;
        if (p.created_at) {
          pTime = new Date(p.created_at).getTime();
        } else if (p.date) {
          const dStr = String(p.date).trim();
          pTime = new Date(dStr.includes('T') ? dStr : dStr + 'T00:00:00').getTime();
        }

        const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim();

        // Filtrar estrictamente por carton_id o credit_id cuando existe ID del cartón activo
        let belongsToCurrentCarton = true;
        if (p.liquidado === true || p.liquidado === 'true') {
          belongsToCurrentCarton = false;
        } else if (cartonId) {
          belongsToCurrentCarton = Boolean(pCartonId && pCartonId.toLowerCase() === cartonId.toLowerCase());
        } else if (clientCreatedTime > 0 && pTime > 0 && (clientCreatedTime - pTime > 2000)) {
          belongsToCurrentCarton = false;
        }

        const rawStatus = String(p.status || '').trim().toLowerCase();
        const pId = String(p.id || '').trim();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();

        const isLiquidationRecord =
          pId.startsWith('pay_liq_') ||
          pId.startsWith('pay_renov_') ||
          Number(p.installmentNumber) === 999 ||
          pType === 'renovacion' ||
          rawStatus.includes('liquidado') ||
          rawStatus.includes('cancelado') ||
          rawStatus.includes('rechazado');

        const isPaidStatus = !isLiquidationRecord && (
          rawStatus.includes('pagado') || 
          rawStatus.includes('abonado') || 
          rawStatus.includes('completo') || 
          (Number(p.amount) > 0 && rawStatus !== 'no pago' && rawStatus !== 'pendiente')
        );

        if (isPaidStatus && belongsToCurrentCarton) {
          paidInstallments.add(Number(p.installmentNumber));
          if (this.isMigratedPayment(p)) {
            migratedInstallments.add(Number(p.installmentNumber));
          }
          if (p.date) {
            if (!maxPaymentDateStr || p.date > maxPaymentDateStr) {
              maxPaymentDateStr = p.date;
            }
          }
        }
        if (rawStatus === 'pendiente' && belongsToCurrentCarton && !isLiquidationRecord) {
          // Ignorar placeholders iniciales sin reprogramar ('pay_init_*' con fecha igual a su fecha de creación)
          // para no enmascarar el cálculo estándar de 35 días cuando el cartón envejece o tiene fecha_apertura previa.
          const pDateStr = String(p.date || '').trim();
          const pCreatedIsoDate = p.created_at ? String(p.created_at).split('T')[0] : '';
          const pCreatedColDate = (p.created_at && typeof this.getColombiaOperationalDateStr === 'function')
            ? this.getColombiaOperationalDateStr(new Date(p.created_at))
            : '';
          const isUnmodifiedInitPlaceholder = pId.startsWith('pay_init_') && (
            !pCreatedIsoDate ||
            pDateStr === pCreatedIsoDate ||
            (pCreatedColDate && pDateStr === pCreatedColDate)
          );
          if (!isUnmodifiedInitPlaceholder) {
            pendingRecordsMap.set(Number(p.installmentNumber), p.date);
          }
        }
      });
    }

    const dailyStatus = [];
    const totalInstallments = Math.max(1, Number(client?.installmentsCount || client?.installments_count || 30)); // Mostrar todo el cartón
    
    // Regla de negocio "Gota a Gota":
    // El primer cobro (Cuota 1) se realiza a partir de fecha_creacion + 1 día (Día 0 tiene 0 cuotas esperadas).
    let validDaysCounter = 0;
    let calendarDaysOffset = 1;
    
    while (validDaysCounter < totalInstallments) {
      const currentDayDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
      currentDayDate.setDate(currentDayDate.getDate() + calendarDaysOffset);
      
      const isSunday = currentDayDate.getDay() === 0;
      calendarDaysOffset++;
      
      if (isSunday) continue; // Saltar domingos siempre

      const dayNum = validDaysCounter + 1; // Cuota 1, 2, 3...
      const hasPaid = paidInstallments.has(dayNum);
      
      const year = currentDayDate.getFullYear();
      const month = String(currentDayDate.getMonth() + 1).padStart(2, '0');
      const day = String(currentDayDate.getDate()).padStart(2, '0');
      let mathDateStr = `${year}-${month}-${day}`;
      
      let finalDateStr = mathDateStr;
      let finalDateObj = currentDayDate;

      // Prioridad 1: Fecha explícita/reprogramada guardada en el arreglo cuotas del cartón (ej. tras Pago Masivo)
      if (scheduledCuotasDatesMap.has(dayNum)) {
        const savedDateStr = scheduledCuotasDatesMap.get(dayNum);
        const parts = savedDateStr.split('-');
        if (parts.length === 3) {
          const savedObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
          if (!isNaN(savedObj.getTime())) {
            finalDateStr = savedDateStr;
            finalDateObj = savedObj;
          }
        }
      } else if (pendingRecordsMap.has(dayNum)) {
        // Usar la fecha explícita si existe en la base de datos ('Pendiente'), siempre que sea >= fecha_creacion + 1 día
        const candidateDateStr = pendingRecordsMap.get(dayNum);
        const parts = String(candidateDateStr || '').split('-');
        if (parts.length === 3) {
          const candidateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
          if (candidateObj > startDate) {
            finalDateStr = candidateDateStr;
            finalDateObj = candidateObj;
          }
        }
      }

      const isPastDay = finalDateObj < todayZero;
      const isOverdue = isPastDay && !hasPaid;
      const isFuture = finalDateObj > todayZero;
      
      const todayYear = todayZero.getFullYear();
      const todayMonth = String(todayZero.getMonth() + 1).padStart(2, '0');
      const todayDay = String(todayZero.getDate()).padStart(2, '0');
      const todayStr = `${todayYear}-${todayMonth}-${todayDay}`;
      
      dailyStatus.push({
        dayNumber: dayNum,
        dateStr: finalDateStr,
        isToday: finalDateStr === todayStr,
        hasPaid: hasPaid,
        isMigrated: migratedInstallments.has(dayNum),
        isOverdue: isOverdue,
        isFuture: isFuture
      });
      
      validDaysCounter++;
    }
    
    return dailyStatus;
  },

  renderOverdueDaysList(container, dailyStatus, onClickCallback = null, selectedIds = []) {
    if (!container) return;
    container.innerHTML = '';
    
    if (!dailyStatus || dailyStatus.length === 0) {
      container.parentElement.style.display = 'none';
      return;
    }
    
    container.parentElement.style.display = 'flex';
    
    dailyStatus.forEach(status => {
      const badge = document.createElement('div');
      badge.style.display = 'inline-flex';
      badge.style.flexDirection = 'column';
      badge.style.alignItems = 'center';
      badge.style.padding = '0.35rem 0.5rem';
      badge.style.borderRadius = '6px';
      badge.style.fontSize = '0.7rem';
      badge.style.fontWeight = '600';
      badge.style.minWidth = '60px';
      badge.style.border = '1px solid';
      badge.style.textAlign = 'center';
      
      badge.dataset.dayNumber = String(status.dayNumber);
      badge.style.transition = 'transform 0.1s ease';

      if (onClickCallback && !status.hasPaid) {
        badge.style.cursor = 'pointer';
        badge.title = status.isFuture ? 'Día futuro' : 'Clic para marcar como pagado';
        badge.addEventListener('click', () => {
          onClickCallback(status, badge);
        });
        badge.addEventListener('mouseenter', () => badge.style.transform = 'scale(1.08)');
        badge.addEventListener('mouseleave', () => badge.style.transform = 'scale(1)');
      }
      
      const dateLabel = status.dateStr.slice(5); // MM-DD
      
      if (status.hasPaid) {
        if (status.isMigrated) {
          badge.style.backgroundColor = 'rgba(71, 85, 105, 0.12)';
          badge.style.color = '#334155';
          badge.style.borderColor = 'rgba(100, 116, 139, 0.45)';
          badge.innerHTML = `<span>Día ${status.dayNumber}</span><span style="font-size: 0.6rem; opacity: 0.85; font-weight: 500;">${dateLabel}</span><span class="migrated-payment-tag">[Pago Migrado]</span>`;
        } else {
          badge.style.backgroundColor = 'var(--color-verde-bg)';
          badge.style.color = 'var(--color-verde)';
          badge.style.borderColor = 'rgba(16, 185, 129, 0.3)';
          badge.innerHTML = `<span>Día ${status.dayNumber}</span><span style="font-size: 0.6rem; opacity: 0.85; font-weight: 500;">${dateLabel}</span><span style="font-size: 0.55rem; font-weight: 700; margin-top: 0.15rem;">✅ Pagado</span>`;
        }
      } else if (selectedIds && selectedIds.includes(status.dayNumber)) {
        badge.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
        badge.style.color = 'var(--primary)';
        badge.style.borderColor = 'var(--primary)';
        badge.style.borderWidth = '2px';
        badge.innerHTML = `<span>Día ${status.dayNumber}</span><span style="font-size: 0.6rem; opacity: 0.85; font-weight: 500;">${dateLabel}</span><span style="font-size: 0.55rem; font-weight: 800; margin-top: 0.15rem;">✅ Sel.</span>`;
      } else if (status.isOverdue) {
        badge.style.backgroundColor = 'var(--color-rojo-bg)';
        badge.style.color = 'var(--color-rojo)';
        badge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
        badge.innerHTML = `<span>Día ${status.dayNumber}</span><span style="font-size: 0.6rem; opacity: 0.85; font-weight: 500;">${dateLabel}</span><span style="font-size: 0.55rem; font-weight: 700; color: var(--color-rojo); margin-top: 0.15rem;">⚠️ Atrasada</span>`;
      } else {
        const bgHover = onClickCallback ? 'var(--bg-secondary)' : 'var(--bg-secondary)';
        badge.style.backgroundColor = bgHover;
        badge.style.color = status.isToday ? 'var(--text-primary)' : 'var(--text-secondary)';
        badge.style.borderColor = status.isToday ? 'var(--color-primary)' : 'var(--border-color)';
        const fontWeight = status.isToday ? '800' : '400';
        const labelStr = status.isToday ? 'Hoy (Cobrar)' : 'Pendiente';
        badge.innerHTML = `<span>Día ${status.dayNumber}</span><span style="font-size: 0.6rem; opacity: 0.85; font-weight: 500;">${dateLabel}</span><span style="font-size: 0.55rem; font-weight: ${fontWeight}; opacity: 0.9; margin-top: 0.15rem;">${labelStr}</span>`;
      }
      container.appendChild(badge);
    });
  },
  async getCapitalInjections(routeId) {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      if (!currentUser) return [];
      const scope = await this.getSupervisorScopeAsync();
      if (!scope.isMaster && !scope.supId && !scope.username) return [];

      const userId = currentUser.username || currentUser.id;
      const supId = scope.supId || await this.getSupervisorIdForUser(currentUser) || userId;
      const cleanRouteId = (routeId && routeId !== 'ALL') ? String(routeId).trim() : null;

      if (cleanRouteId && !scope.isMaster && scope.allowedRouteIds && !scope.allowedRouteIds.has(cleanRouteId.toLowerCase())) {
        return [];
      }

      let query = supabase.from('capital_injections').select('*');
      if (cleanRouteId) {
        query = query.or(`routeId.eq."${cleanRouteId}",route_id.eq."${cleanRouteId}"`);
      } else if (!scope.isMaster) {
        const clauses = [`supervisor_id.eq."${supId}"`, `agent_id.eq."${userId}"`, `agent_id.eq."${supId}"`];
        if (scope.allowedRouteIdsRaw && scope.allowedRouteIdsRaw.length > 0) {
          const rList = scope.allowedRouteIdsRaw.map(r => `"${r}"`).join(',');
          clauses.push(`routeId.in.(${rList})`, `route_id.in.(${rList})`);
        }
        if (scope.allowedAgentUsernamesRaw && scope.allowedAgentUsernamesRaw.length > 0) {
          const aList = scope.allowedAgentUsernamesRaw.map(a => `"${a}"`).join(',');
          clauses.push(`agent_id.in.(${aList})`);
        }
        query = query.or(clauses.join(','));
      }
      const { data, error } = await query;
      if (error && error.code === '42P01') return [];
      if (error) throw error;
      const list = data || [];
      return list.filter(i => {
        if (!scope.isMaster && !this.recordBelongsToScope(i, scope)) return false;
        if (cleanRouteId) {
          return String(i.routeId || i.route_id || '') === cleanRouteId;
        }
        return true;
      });
    } catch (err) {
      console.error('Error fetching capital injections:', err);
      return [];
    }
  },

  async injectCapital(routeId, agentId, amount, isWithdrawal = false) {
    const supabase = await initSupabase();
    const scope = this.getSupervisorScope();
    const currentUser = this.getCurrentUser();
    const supId = scope.supId || (currentUser ? await this.getSupervisorIdForUser(currentUser) : null);
    let cleanAmount = Math.round(parseFloat(amount) || 0);
    if (isWithdrawal && cleanAmount > 0) {
      cleanAmount = -cleanAmount;
    }
    const todayStr = new Date().toISOString().split('T')[0];
    const injectionId = (isWithdrawal ? 'inj_ret_' : 'inj_') + Date.now() + '_' + Math.floor(Math.random() * 1000);

    const exactPayload = {
      id: injectionId,
      routeId: routeId ? String(routeId) : null,
      agent_id: agentId ? String(agentId) : null,
      supervisor_id: supId || null,
      amount: cleanAmount,
      date: todayStr
    };

    let { error } = await supabase.from('capital_injections').insert([exactPayload]);
    if (error && String(error.message || '').toLowerCase().includes('supervisor_id')) {
      const { supervisor_id, ...fallbackPayload } = exactPayload;
      error = (await supabase.from('capital_injections').insert([fallbackPayload])).error;
    }

    if (error) {
      console.error("Error directo al insertar en capital_injections:", error);
      throw error;
    }

    // Sincronizar de inmediato el capital en routes para eliminar desincronizaciones de tabla
    if (routeId) {
      try {
        const route = await this.getRouteById(routeId);
        if (route) {
          const curCap = Number(route.capital || route.capital_base || route.capital_asignado || 0);
          const updatedCap = Math.max(0, curCap + cleanAmount);
          if (supabase) {
            let qUp = supabase.from('routes').update({ capital: updatedCap }).eq('id', routeId);
            if (!scope.isMaster && supId) qUp = qUp.eq('supervisor_id', supId);
            await qUp;
          }
          this.invalidateCache('routes_');
          try {
            window.dispatchEvent(new CustomEvent('bulapay-capital-updated', { detail: { routeId, newCapital: updatedCap } }));
            const bc = new BroadcastChannel('bulapay_sync');
            bc.postMessage({ type: 'capital-updated', routeId, newCapital: updatedCap });
            bc.close();
          } catch (_) {}
        }
      } catch (_) {}
    }

    // Insert secundario en caja_movimientos para trazabilidad auditable
    try {
      const movRec = {
        id: 'mov_' + injectionId,
        route_id: routeId ? String(routeId) : null,
        routeId: routeId ? String(routeId) : null,
        agent_id: agentId ? String(agentId) : null,
        supervisor_id: supId || null,
        type: isWithdrawal ? 'salida' : 'entrada',
        tipo: isWithdrawal ? 'salida' : 'entrada',
        amount: Math.abs(cleanAmount),
        monto: Math.abs(cleanAmount),
        concept: isWithdrawal ? 'Retiro de caja (Salida)' : 'Inyección de capital (Entrada)',
        concepto: isWithdrawal ? 'Retiro de caja (Salida)' : 'Inyección de capital (Entrada)',
        date: new Date().toISOString()
      };
      let { error: movErr } = await supabase.from('caja_movimientos').insert([movRec]);
      if (movErr && String(movErr.message || '').toLowerCase().includes('supervisor_id')) {
        const { supervisor_id, ...fallbackMov } = movRec;
        await supabase.from('caja_movimientos').insert([fallbackMov]);
      }
    } catch (eMov) {
      console.warn("Omitiendo insert secundario en caja_movimientos:", eMov.message);
    }

    return true;
  },

  getRetainedFeesFromCredit(c) {
    if (!c) return 0;

    // 1. Buscar valores numéricos explícitos de segVal y papVal (o seguro/papelería/val_seguro)
    const segVal = Math.round(parseFloat(c.segVal || c.seguro || c.val_seguro) || 0);
    const papVal = Math.round(parseFloat(c.papVal || c.papeleria || c.val_papeleria || c.software) || 0);
    if (segVal > 0 || papVal > 0) {
      return segVal + papVal;
    }

    // 2. Buscar campo aislado de retained_fees / retained_amount
    const retainedFees = Math.round(parseFloat(c.retained_fees || c.retained_amount) || 0);
    if (retainedFees > 0) {
      return retainedFees;
    }

    // FALLBACK HISTÓRICO ESTRICTO:
    // Para cartones viejos de la base de datos con data mezclada, RETORNAR CERO (0).
    // Jamás leer discount_amount ni discount_reason para evitar inflar con refinanciaciones o saldos anteriores.
    return 0;
  },

  async getRealBaseCapital(routeId) {
    try {
      const currentUser = this.getCurrentUser();
      const agentId = currentUser ? (currentUser.id || currentUser.username) : null;

      // 1. Capital Inicial Inyectado Neto (Inyecciones deduplicadas + Entradas de caja - Salidas/Gastos de caja)
      const rawInjections = await this.getCapitalInjections(routeId);
      const uniqueInjectionsMap = new Map();
      rawInjections.forEach(inj => {
        if (inj) {
          const statusStr = String(inj.status || '').toLowerCase();
          if (statusStr.includes('rechaz') || statusStr.includes('cancel')) return;
          const injId = String(inj.id || (inj.routeId + '_' + inj.amount + '_' + inj.date));
          if (!uniqueInjectionsMap.has(injId)) uniqueInjectionsMap.set(injId, inj);
        }
      });
      const injections = Array.from(uniqueInjectionsMap.values());

      let totalInjected = 0;
      for (const inj of injections) {
        const belongsToUser = routeId ? (String(inj.routeId) === String(routeId)) : (String(inj.agent_id) === String(agentId));
        if (belongsToUser) totalInjected += Math.round(parseFloat(inj.amount) || 0);
      }

      // Solo si NO hay inyecciones registradas en la tabla capital_injections, usar route.capital como fallback
      if (injections.length === 0 && totalInjected === 0 && routeId) {
        const route = await this.getRouteById(routeId);
        if (route && route.capital) {
          totalInjected = Math.round(parseFloat(route.capital) || 0);
        }
      }

      const movements = await this.getCashMovements();
      let totalExpenses = 0;
      let totalAdditions = 0;
      for (const m of movements) {
        const belongsToUser = routeId ? (m.routeId === routeId) : (m.agent_id === agentId);
        if (belongsToUser) {
          if (m.type === 'salida') totalExpenses += Math.round(parseFloat(m.amount) || 0);
          if (m.type === 'entrada') {
            const concept = String(m.concept || m.concepto || m.description || '').toLowerCase();
            const idStr = String(m.id || '');
            const isInjection = concept.includes('inyecc') || concept.includes('inyección') || concept.includes('inyeccion') || concept.includes('capital') || idStr.startsWith('inj_') || (!concept && !m.description && !m.concepto);
            if (!isInjection) {
              totalAdditions += Math.round(parseFloat(m.amount) || 0);
            }
          }
        }
      }

      const capitalInyectadoNeto = Math.round(totalInjected + totalAdditions - totalExpenses);

      // 2. Obtener clientes de la tabla 'clients'
      const rawClients = await this.getClients();
      const clientsMap = new Map();
      rawClients.forEach(c => {
        if (c && c.cedula) {
          const ced = String(c.cedula).trim();
          if (!clientsMap.has(ced)) clientsMap.set(ced, c);
        }
      });

      // 3. Obtener cartones de la tabla 'cartones' (aislado por supervisor/ruta/agente)
      const scope = this.getSupervisorScope();
      const supId = scope.supId || this.getSupervisorId();
      const cleanRouteId = (routeId && routeId !== 'ALL') ? String(routeId).trim() : null;
      let creditsList = [];
      try {
        const supabase = await initSupabase();
        let q = supabase.from('cartones').select('*');
        if (!scope.isMaster && supId) {
          q = q.eq('supervisor_id', supId);
        }
        if (cleanRouteId) {
          q = q.eq('route_id', cleanRouteId);
        } else if (agentId && !supId) {
          q = q.eq('agent_id', agentId);
        } else if (!scope.isMaster && !supId && !agentId) {
          q = null;
        }
        const { data: cartonesData } = q ? await q : { data: [] };
        if (cartonesData && cartonesData.length > 0) {
          creditsList = cartonesData
            .filter(c => scope.isMaster || this.recordBelongsToScope(c, scope))
            .map(c => ({
            ...c,
            cedula: c.cliente_id,
            client_id: c.cliente_id,
            clientCedula: c.cliente_id,
            amount: c.monto_prestado,
            totalDebt: c.total_debt,
            outstanding: c.outstanding,
            installmentsCount: c.installments_count,
            installmentAmount: c.installment_amount,
            discount_amount: c.discount_amount,
            fecha_apertura: c.fecha_apertura || c.fecha_inicio || c.created_at,
            created_at: c.fecha_apertura || c.fecha_inicio || c.created_at,
            status: c.estado === 'activo' ? 'Activo' : (c.estado === 'liquidado_mora' ? 'Liquidado_Mora' : 'Liquidado_Pagado')
          }));
        }
      } catch (e) {
        console.warn("Tabla cartones no disponible en getRealBaseCapital, usando clients:", e.message);
      }

      // Si no hay registros en 'cartones', usar la tabla 'clients'
      if (creditsList.length === 0) {
        creditsList = Array.from(clientsMap.values());
      } else {
        // Enriquecer cada crédito con los datos actuales del cliente en 'clients' (risk, status)
        creditsList = creditsList.map(c => {
          const ced = String(c.client_id || c.clientCedula || c.cedula || '').trim();
          const clientObj = clientsMap.get(ced);
          return {
            ...c,
            clientRisk: clientObj ? clientObj.risk : c.risk,
            clientStatus: clientObj ? clientObj.status : c.status,
            cedula: ced
          };
        });
      }

      let totalRetainedFees = 0;
      let totalGananciasLiquidadas = 0;
      let totalPerdidasMora = 0;

      const payments = await this.getPayments();
      const paymentsByClientMap = new Map();
      payments.forEach(p => {
        const pId = String(p.id || '').trim().toLowerCase();
        const pStatus = String(p.status || '').trim().toUpperCase();
        const pType = String(p.payment_type || '').trim().toLowerCase();
        const isInitPlaceholder = pId.startsWith('pay_init_') || pId.startsWith('pend_');
        const isRenewalCross = pId.startsWith('pay_renov_') || pType.includes('renov') || Number(p.installmentNumber) === 999 || pStatus.includes('RENOV');
        if (!isInitPlaceholder && !isRenewalCross && pStatus !== 'PENDIENTE' && pStatus !== 'NO PAGO' && !pStatus.includes('LIQUIDADO_MORA') && !pStatus.includes('CANCEL') && !pStatus.includes('RECHAZ')) {
          const ced = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();
          const currentSum = paymentsByClientMap.get(ced) || 0;
          paymentsByClientMap.set(ced, currentSum + Math.round(parseFloat(p.amount) || 0));
        }
      });

      creditsList.forEach(c => {
        const belongsToUser = routeId ? (c.routeId === routeId) : (c.agent_id === agentId || c.agentUsername === currentUser?.username);
        if (belongsToUser || !routeId) {
          // A) Seguros/retenciones cobrados (INGRESOS RETENIDOS A FAVOR DEL NEGOCIO - NUNCA RESTAR)
          const retainedFee = this.getRetainedFeesFromCredit(c);
          totalRetainedFees += Math.round(retainedFee);

          const rawStatus = String(c.status || c.estado || '').trim().toUpperCase();
          const isExplicitMoraStatus = rawStatus.includes('MORA') || rawStatus.includes('NEGRA');
          const isCurrentClientMoroso = (Number(c.outstanding || 0) > 0 || !rawStatus.includes('LIQUIDADO')) && 
                                        (c.clientRisk === 'Rojo' || String(c.clientRisk || '').trim().toLowerCase() === 'rojo');

          const isMoroso = isExplicitMoraStatus || isCurrentClientMoroso;

          const cedula = String(c.client_id || c.clientCedula || c.cedula || '').trim();
          const totalPagado = paymentsByClientMap.get(cedula) || 0;
          const totalDebt = Math.round(Number(c.totalDebt || c.total_a_recaudar || c.monto_total || 0));
          const amountPuro = Math.round(Number(c.amount || c.capital_prestado || c.monto_prestado || 0));
          
          const capitalPrincipal = amountPuro > 0 ? amountPuro : (totalDebt > 0 ? Math.round(totalDebt / 1.2) : 0);

          if (isMoroso) {
            // REGLA CONTABLE v99: La pérdida por Lista Negra incluye el valor total del cartón con intereses (Capital + Intereses)
            const totalConIntereses = totalDebt > 0 ? totalDebt : (capitalPrincipal > 0 ? Math.round(capitalPrincipal * 1.2) : 0);
            const capitalPerdidoNeto = Math.max(0, totalConIntereses - totalPagado);
            totalPerdidasMora += capitalPerdidoNeto;
          } else {
            const isLiquidadoPagado = rawStatus === 'LIQUIDADO_PAGADO' || 
                                      rawStatus === 'PAGADO' || 
                                      rawStatus === 'PAGADO_TOTAL' ||
                                      (rawStatus.includes('LIQUIDADO') && !rawStatus.includes('MORA') && !rawStatus.includes('RENOVAC'));

            const isLiquidadoRenovacion = rawStatus.includes('RENOVAC') || rawStatus.includes('RENOVADO');

            if (isLiquidadoPagado) {
              const gananciaRegistrada = Number(c.liquidated_profit || c.ganancia_real || 0);
              if (gananciaRegistrada > 0) {
                totalGananciasLiquidadas += Math.round(gananciaRegistrada);
              } else if (totalDebt > capitalPrincipal && capitalPrincipal > 0) {
                totalGananciasLiquidadas += (totalDebt - capitalPrincipal);
              }
            } else if (isLiquidadoRenovacion) {
              // Si fue renovado con saldo a favor/anterior, solo la utilidad cobrada realmente en efectivo antes de la renovación genera ganancia real
              const gananciaEfectivoCobrada = Math.max(0, totalPagado - capitalPrincipal);
              if (gananciaEfectivoCobrada > 0) {
                totalGananciasLiquidadas += Math.round(gananciaEfectivoCobrada);
              }
            }
          }
        }
      });

      // FÓRMULA CONTABLE DEFINITIVA (v90):
      // Capital Base (Patrimonio Neto) = Capital Inyectado Neto + Ingresos Retenidos (Seguro/Papelería) + Ganancias Reales Liquidadas
      const patrimonioCalculado = Math.round(capitalInyectadoNeto + totalRetainedFees + totalGananciasLiquidadas);
      const patrimonioFinal = Math.max(capitalInyectadoNeto, patrimonioCalculado);

      // DESGLOSE Y AUDITORÍA EN CONSOLA SOLICITADA
      console.log('=== [AUDITORÍA DESGLOSE CAPITAL BASE] ===', {
        'Total Inyectado': capitalInyectadoNeto,
        'Total Ganancias Liquidadas': totalGananciasLiquidadas,
        'Total Ingresos Retenidos (Seguros/Papelería)': totalRetainedFees,
        'PATRIMONIO CALCULADO': patrimonioCalculado,
        'PATRIMONIO FINAL': patrimonioFinal
      });

      return patrimonioFinal;
    } catch (err) {
      console.error('Error fetching real base capital (Patrimonio):', err);
      return 0;
    }
  },

  async getDashboardFinancialMetrics(routeId, targetUser) {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      if (!currentUser) return { carteraEnCalle: 0, interesesActivos: 0, posibleGanancia: 0 };
      const scope = this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) {
        return { carteraEnCalle: 0, interesesActivos: 0, posibleGanancia: 0 };
      }
      const supId = scope.supId || await this.getSupervisorIdForUser(currentUser);

      let assignedRouteId = (routeId && routeId !== 'ALL') ? routeId : (currentUser ? currentUser.routeId : null);
      if (!assignedRouteId && routeId !== 'ALL' && currentUser && scope.isAgent && typeof this.getActiveRouteIdForUser === 'function') {
        assignedRouteId = await this.getActiveRouteIdForUser(currentUser);
      }

      const targetUserObj = (targetUser && typeof targetUser === 'object') ? targetUser : null;
      const targetUserIdStr = targetUserObj ? String(targetUserObj.id || targetUserObj.user_id || '').toLowerCase() : '';
      const targetUsernameStr = targetUserObj ? String(targetUserObj.username || targetUserObj.agentUsername || '').toLowerCase() : '';
      const targetRouteIdStr = assignedRouteId ? String(assignedRouteId) : (targetUserObj ? String(targetUserObj.routeId || targetUserObj.route_id || '') : '');

      const isForSelectedAgent = (item) => {
        if (!item) return false;
        if (!scope.isMaster && !this.recordBelongsToScope(item, scope)) return false;
        if (!targetRouteIdStr && !targetUserIdStr && !targetUsernameStr) return scope.isMaster || this.recordBelongsToScope(item, scope);

        const iRoute = String(item.route_id || item.routeId || '');
        const iAgent = String(item.agent_id || item.agentId || item.agent_username || item.agentUsername || item.user_id || item.supervisor_id || '').toLowerCase();

        if (targetRouteIdStr && iRoute && iRoute === targetRouteIdStr) return true;
        if (targetUserIdStr && iAgent && iAgent === targetUserIdStr) return true;
        if (targetUsernameStr && iAgent && iAgent === targetUsernameStr) return true;
        if (targetRouteIdStr && (!iRoute || iRoute === 'undefined' || iRoute === 'null') && (iAgent === targetUserIdStr || iAgent === targetUsernameStr)) return true;

        return false;
      };

      // 1. Obtener cedulas en Lista Negra / Mora aisladas por supervisor actual
      const blacklistedCedulas = new Set();
      try {
        let qCls = supabase.from('clients').select('cedula, id, status, estado, risk, supervisor_id, routeId, agent_id');
        if (!scope.isMaster && supId) qCls = qCls.eq('supervisor_id', supId);
        const { data: allCls } = await qCls;
        if (allCls) {
          allCls.forEach(c => {
            if (!scope.isMaster && !this.recordBelongsToScope(c, scope)) return;
            const st = String(c.status || c.estado || '').trim().toUpperCase();
            const isLoss = st === 'LIQUIDADO_PERDIDA' || st === 'LIQUIDADO_MORA' || st === 'LISTA NEGRA' || st === 'CASTIGADO' || st === 'PERDIDA' || st === 'MOROSO' || (st.includes('PERDIDA') || st.includes('NEGRA') || st.includes('MORA') || st.includes('CASTIGADO'));
            if (isLoss) {
              if (c.cedula) blacklistedCedulas.add(String(c.cedula).trim());
              if (c.id) blacklistedCedulas.add(String(c.id).trim());
            }
          });
        }
        let qCarts = supabase.from('cartones').select('cliente_id, client_id, status, estado, supervisor_id, route_id, agent_id');
        if (!scope.isMaster && supId) qCarts = qCarts.eq('supervisor_id', supId);
        const { data: allCarts } = await qCarts;
        if (allCarts) {
          allCarts.forEach(c => {
            if (!scope.isMaster && !this.recordBelongsToScope(c, scope)) return;
            const st = String(c.status || c.estado || '').trim().toUpperCase();
            const rawEst = String(c.estado || '').trim().toLowerCase();
            const isLoss = st === 'LIQUIDADO_PERDIDA' || st === 'LIQUIDADO_MORA' || st === 'LISTA NEGRA' || st === 'CASTIGADO' || st === 'PERDIDA' || st === 'MOROSO' || rawEst === 'liquidado_perdida' || rawEst === 'liquidado_mora';
            if (isLoss) {
              if (c.cliente_id) blacklistedCedulas.add(String(c.cliente_id).trim());
              if (c.client_id) blacklistedCedulas.add(String(c.client_id).trim());
            }
          });
        }
      } catch (eB) {
        console.warn("Aviso al obtener lista negra para métricas v118:", eB);
      }

      // 2. AUDITORÍA V182: Consulta estricta a la tabla 'cartones' filtrada por supervisor actual
      let qAct = supabase
        .from('cartones')
        .select('*')
        .in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente']);
      if (!scope.isMaster && supId) {
        qAct = qAct.eq('supervisor_id', supId);
      } else if (!scope.isMaster && targetRouteIdStr) {
        qAct = qAct.eq('route_id', targetRouteIdStr);
      }
      const { data: cartonesActivos, error } = await qAct;

      console.log("🔍 [v182 AUDIT] Cartones Activos devueltos por Supabase:", cartonesActivos, "Error:", error);
      console.log("🔍 [v182 AUDIT] Cédulas en Lista Negra detectadas:", Array.from(blacklistedCedulas));

      let carteraEnCalle = 0; // Suma del capital principal activo en poder de los clientes
      let interesesActivos = 0; // Suma de ganancias proyectadas de cartones activos

      if (!error && cartonesActivos && cartonesActivos.length > 0) {
        // Filtrar y deduplicar cartones activos conservando únicamente el más reciente por cliente
        const activeMap = new Map();

        cartonesActivos.forEach(c => {
          if (!isForSelectedAgent(c)) return;

          const ced = String(c.cliente_id || c.client_id || c.cedula || '').trim();
          const rawEstado = String(c.estado || '').trim().toUpperCase();
          const rawStatus = String(c.status || '').trim().toUpperCase();

          const isLoss = rawEstado === 'LIQUIDADO_PERDIDA' || rawEstado === 'LIQUIDADO_MORA' || rawStatus === 'LIQUIDADO_PERDIDA' || rawStatus === 'LIQUIDADO_MORA' || blacklistedCedulas.has(ced);
          const isClosedOrRenewed = rawEstado === 'CERRADO' || rawEstado === 'RENOVADO' || rawEstado === 'LIQUIDADO_POR_RENOVACION' || rawEstado === 'LIQUIDADO' || rawStatus === 'CERRADO' || rawStatus === 'RENOVADO' || rawStatus === 'LIQUIDADO_POR_RENOVACION' || rawStatus === 'LIQUIDADO';

          const isOperableCarton = !isLoss && !isClosedOrRenewed;

          if (isOperableCarton && ced) {
            const existingCarton = activeMap.get(ced);
            if (!existingCarton || (new Date(c.created_at || c.fecha_apertura || 0) > new Date(existingCarton.created_at || existingCarton.fecha_apertura || 0))) {
              activeMap.set(ced, c);
            }
          }
        });

        activeMap.forEach(c => {
          const outstanding = Math.round(Number(c.outstanding || 0));
          let totalDebt = Math.round(Number(c.total_debt || c.totalDebt || c.total_a_recaudar || c.monto_total || 0));
          let amount = Math.round(Number(c.monto_prestado || c.amount || c.capital_prestado || 0));

          if (outstanding > 0) {
            if (totalDebt <= 0 && amount > 0) {
              totalDebt = Math.round(amount * 1.2);
            }
            if (amount <= 0 && totalDebt > 0) {
              amount = Math.round(totalDebt / 1.2);
            }

            const originalInterest = (totalDebt > amount) ? Math.round(totalDebt - amount) : 0;
            const isMigratedCarton = this.isMigratedCredit(c);

            // REGLA CONTABLE (Agente Independiente en migración / cartón migrado):
            // Cartera en Calle e Intereses Activos reflejan exclusivamente el saldo pendiente por cobrar
            // (ej. $100k + $20k = $120k; pago masivo $80k -> pendiente $40k => Cartera $20k + Intereses $20k).
            const interesesPendientes = isMigratedCarton ? Math.min(originalInterest, outstanding) : originalInterest;
            interesesActivos += interesesPendientes;

            const capitalPendiente = Math.max(0, Math.min(amount, outstanding - interesesPendientes));
            carteraEnCalle += capitalPendiente;
          }
        });
      }

      console.log(`✅ [v168 AUDIT] Totales recalculados -> Cartera en Calle: $${carteraEnCalle}, Intereses Activos: $${interesesActivos}`);
      
      if (!cartonesActivos || cartonesActivos.length === 0) {
        // Fallback en caso de que la tabla cartones no tenga registros aún (v151: definir rawClients)
        const rawClients = (await this.getClients()) || [];
        rawClients.forEach(c => {
          const belongsToUser = assignedRouteId ? (c.routeId === assignedRouteId) : (scope.isMaster || this.recordBelongsToScope(c, scope));
          if (belongsToUser) {
            const ced = String(c.cedula || c.id || '').trim();
            const rawStatus = String(c.status || c.estado || '').trim().toUpperCase();
            const rawRisk = String(c.risk || '').trim().toUpperCase();
            // FILTRO GLOBAL ACTIVOS v107: excluir mora, perdida, castigado, lista negra
            // Nota: 'Liquidado_Pagado' también se excluye de cartera activa (el crédito fue saldado)
            const isExcluded = blacklistedCedulas.has(ced) ||
                               rawRisk === 'ROJO' || 
                               rawStatus.includes('MORA') || 
                               rawStatus.includes('PERDIDA') || 
                               rawStatus.includes('CASTIGADO') || 
                               rawStatus.includes('NEGRA') || 
                               rawStatus.includes('LIQUIDADO') ||
                               rawStatus === 'SIN DEUDA ACTIVA';

            if (!isExcluded) {
              const outstanding = Math.round(Number(c.outstanding || c.saldo_restante || 0));
              let totalDebt = Math.round(Number(c.totalDebt || c.total_a_recaudar || c.monto_total || c.total_debt || 0));
              let amount = Math.round(Number(c.amount || c.capital_prestado || c.monto_prestado || 0));

              if (outstanding > 0) {
                if (totalDebt <= 0 && amount > 0) {
                  totalDebt = Math.round(amount * 1.2);
                }
                if (amount <= 0 && totalDebt > 0) {
                  amount = Math.round(totalDebt / 1.2);
                }

                const originalInterest = (totalDebt > amount) ? Math.round(totalDebt - amount) : 0;
                const isMigratedClient = this.isMigratedCredit(c);

                const interesesPendientes = isMigratedClient ? Math.min(originalInterest, outstanding) : originalInterest;
                interesesActivos += interesesPendientes;

                const capitalPendiente = Math.max(0, Math.min(amount, outstanding - interesesPendientes));
                carteraEnCalle += capitalPendiente;
              }
            }
          }
        });
      }

      return {
        carteraEnCalle: Math.round(carteraEnCalle),
        interesesActivos: Math.round(interesesActivos),
        posibleGanancia: Math.round(interesesActivos)
      };
    } catch (err) {
      console.error("Error al calcular métricas del Dashboard financiero (v168):", err);
      return { carteraEnCalle: 0, interesesActivos: 0, posibleGanancia: 0 };
    }
  },

  async _updateCartonesSafe(buildQueryFn, payload) {
    const supabase = await initSupabase();
    if (!supabase) return { error: null };
    const optionalCols = ['saldo_pendiente', 'fecha_liquidacion', 'liquidation_reason', 'supervisor_atendido', 'status', 'fecha_cierre', 'updated_at', 'route_id', 'agent_id', 'supervisor_id'];
    let attemptPayload = { ...payload };
    for (let i = 0; i <= optionalCols.length; i++) {
      const q = buildQueryFn(supabase.from('cartones').update(attemptPayload));
      const { error } = await q;
      if (!error) return { error: null };
      const msg = String(error.message || '').toLowerCase();
      const col = optionalCols.find(c => c in attemptPayload && msg.includes(c));
      if (!col) return { error };
      delete attemptPayload[col];
    }
    return { error: null };
  },

  async liquidateCredit({ cedula, status, outstanding, totalDebt, cartonId, numeroCarton }) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    
    const hasRemainingDebt = Number(outstanding || 0) > 0;
    const isLossStatus = (status === 'liquidado_perdida' || status === 'Liquidado_Mora' || status === 'MOROSO' || status === 'Lista Negra' || status === 'castigado' || String(status || '').toLowerCase().includes('perdida') || String(status || '').toLowerCase().includes('mora') || String(status || '').toLowerCase().includes('venc'));
    const isRenovacion = !isLossStatus && (status === 'liquidado_por_renovacion' || status === 'Liquidado_Renovacion' || status === 'renovacion' || status === 'RENOVACION');
    
    // REGLA CRÍTICA: Toda liquidación que deje saldo sin cobrar (> 0) y no sea renovación es estrictamente Mora / Pérdida (Lista Negra)
    const isMora = isLossStatus || (hasRemainingDebt && !isRenovacion);
    const isPaid = !isMora && !isRenovacion && (!hasRemainingDebt || Number(outstanding || 0) <= 0);
    const isPaidRealCash = isPaid && !isLossStatus;
    
    // 1. Obtener datos del cliente ANTES de resetear sus saldos numéricos
    let clientData = null;
    try {
      const { data } = await supabase
        .from('clients')
        .select('*')
        .eq('cedula', String(cedula))
        .maybeSingle();
      clientData = data;
    } catch (e) {
      console.warn("No se pudo obtener datos previos del cliente:", e.message);
    }

    let gananciaReal = 0;
    let originalAmount = 0;

    // 2. Si es RENOVACIÓN, registrar el pago del saldo remanente en payments para cuadre de caja
    if (isRenovacion && clientData) {
      const remainingDebt = Math.round(Number(outstanding !== undefined && outstanding !== null && Number(outstanding) > 0 ? outstanding : (clientData?.outstanding || 0)));
      if (remainingDebt > 0) {
        try {
          const currentUser = this.getCurrentUser();
          const supId = this.getSupervisorId();
          const now = new Date();
          const todayStr = this.getColombiaOperationalDateStr(now);
          const renovPayment = {
            id: `pay_renov_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            clientCedula: String(cedula),
            carton_id: cartonId || null,
            installmentNumber: 999,
            amount: remainingDebt,
            date: todayStr,
            agentName: currentUser ? (currentUser.name || currentUser.username) : 'Sistema',
            agent_id: currentUser ? (currentUser.id || currentUser.username) : null,
            status: 'Pagado',
            payment_type: 'Renovacion',
            liquidado: true,
            signature: `BulaPay-SIG-${cedula}-RENOV`,
            supervisor_id: supId,
            created_at: now.toISOString()
          };
          const { error: renErr } = await supabase.from('payments').insert([renovPayment]);
          if (renErr) {
            delete renovPayment.liquidado;
            delete renovPayment.payment_type;
            delete renovPayment.carton_id;
            await supabase.from('payments').insert([renovPayment]);
          }
        } catch (errPay) {
          console.warn("Aviso al registrar pago de renovación en liquidateCredit:", errPay);
        }
      }
    }

    // Si el crédito fue liquidado/cancelado con PAGO REAL EN EFECTIVO o saldo final 0, asegurar que TODAS sus cuotas queden en 'Pagado' en la tabla payments.
    if ((isPaidRealCash || isPaid) && !isRenovacion && !isMora && clientData) {
      try {
        const totalDebt = Math.round(Number(clientData?.totalDebt || clientData?.monto_total || 0));
        originalAmount = Math.round(Number(clientData?.amount || clientData?.capital_prestado || 0));
        gananciaReal = Math.max(0, totalDebt - originalAmount);

        // Eliminar registros de cuotas pendientes previos para este cliente
        await supabase
          .from('payments')
          .delete()
          .eq('clientCedula', String(cedula))
          .eq('status', 'Pendiente');

        const installmentsCount = Number(clientData?.installmentsCount || clientData?.installments_count || 30);
        const installmentAmount = Math.round(Number(clientData?.installmentAmount || (installmentsCount > 0 ? totalDebt / installmentsCount : 0)));

        // Consultar pagos ya registrados para este cliente
        const existingPayments = await this.getGlobalPaymentsByClient(cedula);
        const existingMap = new Map();
        let currentPaidTotal = 0;

        existingPayments.forEach(p => {
          if (p.status !== 'Pendiente') {
            existingMap.set(Number(p.installmentNumber), p);
            currentPaidTotal += Math.round(Number(p.amount) || 0);
          }
        });

        // Generar registros de pagos para las cuotas faltantes ÚNICAMENTE si es liquidación exitosa por pago real (v122)
        const currentUser = this.getCurrentUser();
        const supId = this.getSupervisorId();
        const todayStr = this.getColombiaOperationalDateStr(new Date());
        const newPayments = [];

        let remainingDebt = Math.max(0, totalDebt - currentPaidTotal);

        for (let i = 1; i <= installmentsCount; i++) {
          if (!existingMap.has(i)) {
            const paymentAmount = Math.min(installmentAmount, remainingDebt);
            remainingDebt -= paymentAmount;

            newPayments.push({
              id: 'pay_liq_' + i + '_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
              clientCedula: String(cedula),
              installmentNumber: i,
              amount: paymentAmount > 0 ? paymentAmount : installmentAmount,
              date: todayStr,
              agentName: currentUser ? (currentUser.name || currentUser.username) : 'Sistema',
              agent_id: currentUser ? (currentUser.id || currentUser.username) : null,
              status: 'Pagado',
              signature: `BulaPay-SIG-${cedula}-LIQ-${i}`,
              supervisor_id: supId
            });
          }
        }

        if (newPayments.length > 0) {
          const { error: insErr } = await supabase.from('payments').insert(newPayments);
          if (insErr) console.error("Error al insertar cuotas pagadas en liquidación:", insErr);
        }
      } catch (errPay) {
        console.error("Error al asegurar cuotas en 'pagado' durante liquidación:", errPay);
      }
    }

    // 3. Actualizar la tabla 'cartones' (GARANTIZAR CAMBIO DE ESTADO EN SUPABASE VIA RPC v134)
    let cartonEstadoTarget = status;
    if (isRenovacion || status === 'RENOVADO' || status === 'renovado') {
      cartonEstadoTarget = 'RENOVADO';
    } else if (status === 'liquidado_exitoso' || status === 'liquidado_retraso' || status === 'liquidado_renovacion' || status === 'liquidado_perdida') {
      cartonEstadoTarget = status;
    } else if (isMora) {
      cartonEstadoTarget = 'liquidado_perdida';
    } else if (isPaid) {
      let targetCarton = null;
      const isValidUuidCheck = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
      if (cartonId && isValidUuidCheck(cartonId)) {
        try {
          const { data: cData } = await supabase.from('cartones').select('*').eq('id', cartonId).maybeSingle();
          if (cData) targetCarton = cData;
        } catch(e){}
      }
      if (!targetCarton && cedula) {
        try {
          const { data: cData } = await supabase.from('cartones').select('*').eq('cliente_id', String(cedula)).in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente']).order('created_at', { ascending: false }).limit(1).maybeSingle();
          if (cData) targetCarton = cData;
        } catch(e){}
      }
      cartonEstadoTarget = this.determineCartonLiquidationStatus(targetCarton || clientData);
    }

    const scope = this.getSupervisorScope();
    const supIdForScope = scope.supId || clientData?.supervisor_id || currentUser?.supervisor_id || currentUser?.supervisor || null;
    try {
      const cedStr = String(cedula || '').trim();
      const moraOutstanding = isMora ? ((outstanding !== undefined && outstanding !== null && outstanding !== 0) ? Math.round(Number(outstanding)) : Math.round(Number(clientData?.outstanding || 0))) : 0;
      const cartonUpdatePayload = { 
        estado: cartonEstadoTarget, 
        status: cartonEstadoTarget,
        outstanding: moraOutstanding,
        saldo_pendiente: moraOutstanding,
        updated_at: new Date().toISOString(),
        fecha_cierre: new Date().toISOString(),
        fecha_liquidacion: new Date().toISOString(),
        liquidation_reason: isMora ? 'Liquidado por Mora' : (isRenovacion ? 'Renovación' : 'Pago Exitoso'),
        supervisor_atendido: false
      };

      // Limpiar del set de atendidas para que aparezca como nueva alerta inmediata al supervisor
      try {
        const cIdStr = String(cartonId || '').trim().toLowerCase();
        const cNumStr = String(numeroCarton || '').trim().toLowerCase();
        if (this._reviewedLiquidationsSet) {
          if (cIdStr) this._reviewedLiquidationsSet.delete(cIdStr);
          if (cNumStr) this._reviewedLiquidationsSet.delete(cNumStr);
        }
        const rawReviewed = localStorage.getItem('bulapay_liquidaciones_atendidas');
        if (rawReviewed) {
          let arrReviewed = JSON.parse(rawReviewed);
          if (Array.isArray(arrReviewed)) {
            arrReviewed = arrReviewed.filter(x => x !== cIdStr && x !== cNumStr);
            localStorage.setItem('bulapay_liquidaciones_atendidas', JSON.stringify(arrReviewed));
          }
        }
      } catch (_) {}

      // Emitir evento reactivo de liquidación
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('bulapay:carton_liquidated', {
          detail: { cedula, cartonId, numeroCarton, status: cartonEstadoTarget, isMora, isRenovacion }
        }));
      }, 50);

      // Notificar al supervisor de la liquidación en tiempo real (Renovación, Mora, Vencimiento o Exitosa)
      try {
        await this.notificarLiquidacionSupervisor({
          agentId: currentUser?.username || clientData?.agent_id,
          agentName: currentUser ? (currentUser.name || currentUser.username) : 'Sistema',
          routeId: clientData?.routeId || currentUser?.routeId,
          clientName: clientData?.name || cedula,
          clientId: cedula,
          amountLiquidated: isPaid ? (clientData?.totalDebt || clientData?.outstanding || 0) : moraOutstanding,
          newCartonNumber: numeroCarton || null,
          cartonId: cartonId || null,
          type: isRenovacion ? 'Renovacion' : (isMora ? 'Mora' : (status?.includes('venc') ? 'Vencimiento' : 'Liquidacion_Exitosa'))
        });
      } catch (eNotifSup) {
        console.warn("Aviso al notificar liquidación:", eNotifSup);
      }
      try {
        if (cartonId) {
          const { error: errCId } = await this._updateCartonesSafe((q) => {
            let qry = q.eq('id', String(cartonId));
            if (!scope.isMaster && supIdForScope) qry = qry.eq('supervisor_id', supIdForScope);
            return qry;
          }, cartonUpdatePayload);
          if (errCId) console.warn("Aviso al actualizar cartón por id en liquidateCredit:", errCId.message);
        }
        if (numeroCarton && !isNaN(Number(numeroCarton)) && supIdForScope) {
          const { error: errCNum } = await this._updateCartonesSafe((q) => {
            let qry = q.eq('numero_carton', Number(numeroCarton));
            if (!scope.isMaster && supIdForScope) qry = qry.eq('supervisor_id', supIdForScope);
            return qry;
          }, cartonUpdatePayload);
          if (errCNum) console.warn("Aviso al actualizar cartón por numero_carton en liquidateCredit:", errCNum.message);
        }
        if (cedStr) {
          const { error: errCCed } = await this._updateCartonesSafe((q) => {
            let qry = q.eq('cliente_id', cedStr).in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente']);
            if (!scope.isMaster && supIdForScope) qry = qry.eq('supervisor_id', supIdForScope);
            return qry;
          }, cartonUpdatePayload);
          if (errCCed) console.warn("Aviso al actualizar cartón por cliente_id en liquidateCredit:", errCCed.message);
        }
      } catch (errDbCarton) {
        console.warn("Aviso en bloque update cartones en liquidateCredit:", errDbCarton);
      }

      // Sincronizar en localStorage 'bulapay_cartones'
      try {
        const rawLocal = localStorage.getItem('bulapay_cartones');
        if (rawLocal) {
          const localCartones = JSON.parse(rawLocal);
          if (Array.isArray(localCartones)) {
            let changed = false;
            localCartones.forEach(lc => {
              if (!scope.isMaster && !this.recordBelongsToScope(lc, scope)) return;
              const matchId = cartonId && String(lc.id) === String(cartonId);
              const matchNum = numeroCarton && (String(lc.numero_carton) === String(numeroCarton) || String(lc.numeroCarton) === String(numeroCarton));
              const matchCed = cedStr && String(lc.cliente_id || lc.cedula) === cedStr;
              if (matchId || matchNum || matchCed) {
                Object.assign(lc, cartonUpdatePayload);
                changed = true;
              }
            });
            if (changed) localStorage.setItem('bulapay_cartones', JSON.stringify(localCartones));
          }
        }
      } catch (_) {}

      if (isMora && cedStr) {
        const { error: rpcErr } = await supabase.rpc('liquidar_carton_por_morosidad', {
          p_cliente_id: cedStr
        });
        if (rpcErr) console.error("Error al liquidar mediante RPC en liquidateCredit:", rpcErr);
        else console.log(`✅ [v134 LIQUIDATE RPC] Cartón(es) de ${cedStr} liquidados por morosidad vía RPC en Supabase.`);

        // Preservar estrictamente el saldo real perdido y estado liquidado_perdida en cartones y clients tras el RPC (aislado por supervisor)
        if (moraOutstanding > 0) {
          try {
            await this._updateCartonesSafe((q) => {
              let qry = cartonId
                ? q.eq('id', String(cartonId))
                : q.eq('cliente_id', cedStr).in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente']);
              if (!scope.isMaster && supIdForScope) qry = qry.eq('supervisor_id', supIdForScope);
              return qry;
            }, {
              outstanding: moraOutstanding,
              saldo_pendiente: moraOutstanding,
              estado: 'liquidado_perdida',
              status: 'liquidado_perdida',
              supervisor_atendido: false,
              updated_at: new Date().toISOString(),
              fecha_cierre: new Date().toISOString()
            });

            let qPresCli = supabase.from('clients').update({
              outstanding: moraOutstanding,
              risk: 'Rojo'
            }).eq('cedula', cedStr);
            if (!scope.isMaster && supIdForScope) qPresCli = qPresCli.eq('supervisor_id', supIdForScope);
            await qPresCli;
          } catch (ePreserve) {
            console.warn("Aviso al preservar saldo real perdido en cartones/clients:", ePreserve?.message);
          }
        }

        // Insertar / asegurar registro en la tabla 'lista_negra' con el monto exacto perdido
        try {
          const lnPayload = {
            cliente_id: cedStr,
            cedula: cedStr,
            nombre: clientData?.name || clientData?.nombre || `Cliente ${cedStr}`,
            monto: moraOutstanding,
            outstanding: moraOutstanding,
            total_debt: totalDebt || (clientData?.totalDebt || moraOutstanding),
            carton_id: cartonId ? String(cartonId) : null,
            route_id: clientData?.routeId || clientData?.route_id || currentUser?.routeId || null,
            supervisor_id: clientData?.supervisor_id || currentUser?.supervisor_id || currentUser?.username || null,
            agent_id: clientData?.agent_id || currentUser?.username || null,
            motivo: 'Liquidado por Mora / Pérdida',
            created_at: new Date().toISOString()
          };
          await supabase.from('lista_negra').upsert([lnPayload], { onConflict: 'cedula' }).catch(async () => {
            await supabase.from('lista_negra').insert([lnPayload]).catch(() => {});
          });
        } catch (eLn) {
          console.warn("Aviso al insertar en lista_negra desde liquidateCredit:", eLn?.message);
        }
      }
    } catch (eCarton) {
      console.warn("Excepción al actualizar tabla cartones:", eCarton.message);
    }

    // 4. Actualizar tabla 'clients'
    // REGLA ESTRICTA: La tabla 'clients' NO contiene columna 'status', 'estado' ni 'amount'.
    try {
      const modusOp = await this.evaluateClientModusOperandi(cedula);
      const clientUpdatePayload = {
        risk: isMora ? 'Rojo' : (modusOp ? modusOp.risk : 'Verde')
      };

      if (isPaid) {
        clientUpdatePayload.outstanding = 0;
        clientUpdatePayload.totalDebt = 0;
      } else if (isMora) {
        const currentUser = this.getCurrentUser();
        let targetRouteId = currentUser?.routeId || currentUser?.route_id || clientData?.routeId || clientData?.route_id || null;
        let targetSupId = clientData?.supervisor_id || (currentUser ? await this.getSupervisorIdForUser(currentUser) : null) || this.getSupervisorId();
        const agentUsername = currentUser?.username || clientData?.agent_id || null;

        if (targetRouteId) clientUpdatePayload.routeId = targetRouteId;
        if (targetSupId) clientUpdatePayload.supervisor_id = targetSupId;
        if (agentUsername) clientUpdatePayload.agent_id = agentUsername;

        const moraOutstanding = (outstanding !== undefined && outstanding !== 0) ? Math.round(Number(outstanding)) : Math.round(Number(clientData?.outstanding || 0));
        clientUpdatePayload.outstanding = moraOutstanding;
      } else if (outstanding !== undefined) {
        clientUpdatePayload.outstanding = Math.round(Number(outstanding || 0));
      }

      delete clientUpdatePayload.status;
      delete clientUpdatePayload.estado;
      delete clientUpdatePayload.amount;

      const { error: clientErr } = await supabase
        .from('clients')
        .update(clientUpdatePayload)
        .eq('cedula', String(cedula).trim());

      if (clientErr) {
        await supabase
          .from('clients')
          .update({ risk: isMora ? 'Rojo' : 'Verde' })
          .eq('cedula', String(cedula).trim());
      }
    } catch (eClient) {
      console.warn("Excepción al actualizar tabla clients:", eClient.message);
    }

    // 5. PROHIBIDO INSERTAR EN PAYMENTS AL LIQUIDAR POR MORA (v122)
    // Cuando un cliente va a Lista Negra/pérdida, NO se inserta ningún registro en 'payments'.
    // En su lugar, se sanean registros basura pendientes o nulos de la tabla payments.
    if (isMora) {
      try {
        let qDel1 = supabase
          .from('payments')
          .delete()
          .eq('clientCedula', String(cedula))
          .eq('status', 'Pendiente');
        let qDel2 = supabase
          .from('payments')
          .delete()
          .eq('clientCedula', String(cedula))
          .eq('amount', 0);
        if (!scope.isMaster && supIdForScope) {
          qDel1 = qDel1.eq('supervisor_id', supIdForScope);
          qDel2 = qDel2.eq('supervisor_id', supIdForScope);
        }
        await qDel1;
        await qDel2;
      } catch (eMoraPay) {
        console.warn("Aviso al sanealizar tabla payments en liquidación por mora:", eMoraPay);
      }
    }

    this.invalidateCache('active_credits_');
    this.invalidateCache('cartones_');
    return true;
  },

  async getBlacklistedClients(routeId = null) {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      if (!currentUser) return [];
      const scope = await this.getSupervisorScopeAsync();
      const isMasterUser = scope.isMaster;
      const isSupervisor = !isMasterUser && scope.isSupervisor;
      const isIndependent = scope.isIndependent;
      const isAgent = scope.isAgent;

      if (!isMasterUser && !scope.supId && !scope.username) return [];

      const targetRouteId = (routeId && routeId !== 'ALL' && routeId !== 'Todos' && routeId !== 'Todas') ? String(routeId).trim() : null;

      // 1. Determinar el alcance estricto de rutas, supervisores y agentes permitidos
      const allowedRouteIds = new Set();
      const allowedAgentUsernames = new Set();
      const allowedSupervisorIds = new Set();

      const supUser = String(currentUser?.username || '').trim().toLowerCase();
      const supId = String(currentUser?.id || '').trim().toLowerCase();
      const effectiveSupId = scope.supId || await this.getSupervisorIdForUser(currentUser);
      const effectiveSupLower = String(effectiveSupId || '').trim().toLowerCase();

      if (supUser && !isAgent) allowedSupervisorIds.add(supUser);
      if (supId && !isAgent) allowedSupervisorIds.add(supId);
      if (effectiveSupLower) allowedSupervisorIds.add(effectiveSupLower);

      const routes = await this.getRoutes();
      (routes || []).forEach(r => {
        if (!r || !r.id) return;
        const rId = String(r.id).trim().toLowerCase();
        allowedRouteIds.add(rId);
        if (r.route_id) allowedRouteIds.add(String(r.route_id).trim().toLowerCase());
        if (r.routeId) allowedRouteIds.add(String(r.routeId).trim().toLowerCase());
        if (r.agentUsername) allowedAgentUsernames.add(String(r.agentUsername).trim().toLowerCase());
        if (r.agent_id) allowedAgentUsernames.add(String(r.agent_id).trim().toLowerCase());
        if (r.agentName) {
          String(r.agentName).split(',').forEach(n => {
            if (n.trim()) allowedAgentUsernames.add(n.trim().toLowerCase());
          });
        }
        if (r.supervisor_id) allowedSupervisorIds.add(String(r.supervisor_id).trim().toLowerCase());
        if (r.supervisor) allowedSupervisorIds.add(String(r.supervisor).trim().toLowerCase());
      });

      if (targetRouteId) {
        const cleanTargetRoute = targetRouteId.toLowerCase();
        if (!isMasterUser && !allowedRouteIds.has(cleanTargetRoute)) {
          return [];
        }
        allowedRouteIds.clear();
        allowedRouteIds.add(cleanTargetRoute);
      }

      // 2. Cargar cartones del supervisor actual (aislados en Supabase + localStorage filtrado)
      let cartones = [];
      try {
        let qC = supabase.from('cartones').select('*');
        if (!isMasterUser && effectiveSupId) {
          qC = qC.eq('supervisor_id', effectiveSupId);
        }
        if (targetRouteId) {
          qC = qC.eq('route_id', targetRouteId);
        }
        const { data: allCartonesData, error: cErr } = await qC;
        if (!cErr && Array.isArray(allCartonesData)) {
          cartones = allCartonesData.filter(ct => isMasterUser || this.recordBelongsToScope(ct, scope));
        } else {
          const localList = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
          cartones = localList.filter(ct => isMasterUser || this.recordBelongsToScope(ct, scope));
        }
      } catch (_) {
        try {
          const localList = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
          cartones = localList.filter(ct => isMasterUser || this.recordBelongsToScope(ct, scope));
        } catch (_) {}
      }

      try {
        const localList = JSON.parse(localStorage.getItem('bulapay_cartones') || '[]');
        if (Array.isArray(localList) && localList.length > 0) {
          const mapId = new Set(cartones.map(ct => String(ct.id || ct.numero_carton || '').toLowerCase()));
          localList.forEach(loc => {
            if (!isMasterUser && !this.recordBelongsToScope(loc, scope)) return;
            const locKey = String(loc.id || loc.numero_carton || '').toLowerCase();
            if (locKey && !mapId.has(locKey)) {
              cartones.push(loc);
              mapId.add(locKey);
            }
          });
        }
      } catch (_) {}

      // 3. Cargar clientes del supervisor actual (Supabase + localStorage filtrado)
      let clients = [];
      try {
        let qCl = supabase.from('clients').select('*');
        if (!isMasterUser && effectiveSupId) {
          qCl = qCl.eq('supervisor_id', effectiveSupId);
        }
        if (targetRouteId) {
          qCl = qCl.eq('routeId', targetRouteId);
        }
        const { data: allClientsData, error: clErr } = await qCl;
        if (!clErr && Array.isArray(allClientsData)) {
          clients = allClientsData.filter(cl => isMasterUser || this.recordBelongsToScope(cl, scope));
        } else {
          const localCls = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
          clients = localCls.filter(cl => isMasterUser || this.recordBelongsToScope(cl, scope));
        }
      } catch (_) {
        try {
          const localCls = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
          clients = localCls.filter(cl => isMasterUser || this.recordBelongsToScope(cl, scope));
        } catch (_) {}
      }

      try {
        const localClients = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
        if (Array.isArray(localClients) && localClients.length > 0) {
          const mapCed = new Set(clients.map(cl => String(cl.cedula || '').trim()));
          localClients.forEach(loc => {
            if (!isMasterUser && !this.recordBelongsToScope(loc, scope)) return;
            const locCed = String(loc.cedula || '').trim();
            if (locCed && !mapCed.has(locCed)) {
              clients.push(loc);
              mapCed.add(locCed);
            }
          });
        }
      } catch (_) {}

      const allClientsByCedula = new Map();
      clients.forEach(c => {
        if (c && c.cedula) allClientsByCedula.set(String(c.cedula).trim(), c);
      });

      // 4. Consultar tabla 'lista_negra' filtrada por supervisor y ruta
      let lnData = [];
      try {
        let qListaNegra = supabase.from('lista_negra').select('*');
        if (!isMasterUser && effectiveSupId) {
          qListaNegra = qListaNegra.eq('supervisor_id', effectiveSupId);
        }
        if (targetRouteId) {
          qListaNegra = qListaNegra.eq('route_id', targetRouteId);
        }
        const { data: lnRes, error: lnErr } = await qListaNegra;
        if (!lnErr && lnRes) lnData = lnRes.filter(r => isMasterUser || this.recordBelongsToScope(r, scope));
      } catch (eLn) {}

      // 4.1 Consultar pagos para verificar abonos reales y deducir saldo perdido exacto si outstanding estuviera en 0
      let allPayments = [];
      try {
        if (typeof this.getPayments === 'function') {
          allPayments = await this.getPayments();
        }
      } catch (_) {}

      // Función estricta de verificación de alcance multi-supervisor
      const belongsToScope = (rec) => {
        if (!rec) return false;
        if (isMasterUser && !targetRouteId) return true;

        const recRoute = String(rec.route_id || rec.routeId || rec.ruta_id || '').trim().toLowerCase();
        const recAgent = String(rec.agent_id || rec.agentId || rec.agentUsername || rec.agente || '').trim().toLowerCase();
        const recSup = String(rec.supervisor_id || rec.supervisorId || rec.supervisor || '').trim().toLowerCase();

        if (!isMasterUser && recSup && effectiveSupLower && recSup !== effectiveSupLower && !allowedSupervisorIds.has(recSup)) {
          return false;
        }

        if (targetRouteId) {
          return recRoute === targetRouteId.toLowerCase();
        }

        if (isMasterUser) return true;

        if (isSupervisor) {
          if (recSup && allowedSupervisorIds.has(recSup)) return true;
          if (recRoute && allowedRouteIds.has(recRoute)) return true;
          if (recAgent && allowedAgentUsernames.has(recAgent)) return true;
          const ced = String(rec.cliente_id || rec.cedula || '').trim();
          if (ced && allClientsByCedula.has(ced)) {
            const p = allClientsByCedula.get(ced);
            const pRoute = String(p.routeId || p.route_id || '').trim().toLowerCase();
            const pSup = String(p.supervisor_id || p.supervisor || '').trim().toLowerCase();
            const pAgent = String(p.agent_id || p.agentId || '').trim().toLowerCase();
            if (pSup && allowedSupervisorIds.has(pSup)) return true;
            if (pRoute && allowedRouteIds.has(pRoute)) return true;
            if (pAgent && allowedAgentUsernames.has(pAgent)) return true;
          }
          return false;
        }

        if (isIndependent) {
          if (recSup && (recSup === supUser || (supId && recSup === supId))) return true;
          if (recRoute && allowedRouteIds.has(recRoute)) return true;
          if (recAgent && (recAgent === supUser || (supId && recAgent === supId))) return true;
          return false;
        }

        if (isAgent) {
          if (recRoute && allowedRouteIds.has(recRoute)) return true;
          if (recAgent && (recAgent === supUser || (supId && recAgent === supId))) return true;
          return false;
        }

        return false;
      };

      const blacklistedMap = new Map();

      // Procesar cartones liquidados por mora / perdida (definición idéntica a Archivo Histórico)
      cartones.forEach(carton => {
        if (!carton) return;
        const rawEstado = String(carton.estado || carton.status || '').trim().toLowerCase();
        const rawReason = String(carton.liquidation_reason || carton.motivo || carton.motivo_liquidacion || '').trim().toLowerCase();

        const cartonOutstandingVal = Number(carton.outstanding ?? carton.saldo_pendiente ?? carton.saldo_restante ?? 0);
        const hasUnpaidLoss = cartonOutstandingVal > 0 && (
          rawEstado.includes('liquid') || 
          rawEstado.includes('cerr') || 
          rawEstado.includes('venc') || 
          rawEstado.includes('mora') || 
          rawEstado.includes('perd') ||
          rawReason.includes('mora') ||
          rawReason.includes('perd') ||
          rawReason.includes('venc')
        );

        const isMora = hasUnpaidLoss ||
                       rawEstado === 'liquidado_perdida' || 
                       rawEstado === 'liquidado_mora' || 
                       rawEstado === 'castigado' || 
                       rawEstado === 'lista negra' ||
                       rawEstado.includes('perdida') || 
                       rawEstado.includes('mora') || 
                       rawEstado.includes('castig') || 
                       rawEstado.includes('negra') ||
                       rawReason.includes('mora') || 
                       rawReason.includes('perdida') || 
                       rawReason.includes('castigo') || 
                       rawReason.includes('incobrable') || 
                       rawReason.includes('negra');

        if (isMora && belongsToScope(carton)) {
          const ced = String(carton.cliente_id || carton.client_cedula || carton.cedula || '').trim();
          if (ced) {
            const clientFromDb = allClientsByCedula.get(ced) || {};
            const joinedClient = carton.clients || {};
            const existing = blacklistedMap.get(ced);

            // Determinar saldo real perdido: buscar valor positivo en cartón, cliente o calcular deuda - abonos
            let realSaldo = 0;
            const candidates = [
              Number(carton.outstanding),
              Number(carton.saldo_pendiente),
              Number(carton.saldo_restante),
              Number(clientFromDb.outstanding),
              Number(clientFromDb.saldo_restante),
              Number(joinedClient.outstanding)
            ];
            for (const v of candidates) {
              if (!isNaN(v) && v > 0) {
                realSaldo = Math.round(v);
                break;
              }
            }

            if (realSaldo <= 0) {
              const totDebt = Math.round(Number(
                carton.total_debt ||
                carton.totalDebt ||
                carton.monto_total ||
                clientFromDb.totalDebt ||
                clientFromDb.total_debt ||
                (carton.monto_prestado ? carton.monto_prestado * 1.2 : 0) ||
                (clientFromDb.amount ? clientFromDb.amount * 1.2 : 0) ||
                0
              ));
              const clientPay = (allPayments || []).filter(p => {
                if (!p) return false;
                const pCed = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();
                if (pCed !== ced) return false;
                const pSt = String(p.status || '').toUpperCase();
                if (pSt === 'NO PAGO' || pSt.includes('CANCEL') || pSt.includes('RECHAZ') || pSt === 'PENDIENTE') return false;
                if (p.liquidado === true || p.liquidado === 'true') return false;
                return Number(p.amount) > 0;
              });
              const abonos = clientPay.reduce((s, p) => s + Math.round(Number(p.amount || 0)), 0);
              if (totDebt > 0) {
                if (abonos > 0 && abonos < totDebt) realSaldo = totDebt - abonos;
                else if (abonos === 0) realSaldo = totDebt;
              }
            }
            const foundName = clientFromDb.name || 
                              clientFromDb.nombre || 
                              joinedClient.name || 
                              carton.nombre_cliente || 
                              carton.clientName ||
                              carton.client_name ||
                              (existing ? existing.name : null) || 
                              `Cliente ${ced}`;
            blacklistedMap.set(ced, {
              ...clientFromDb,
              ...joinedClient,
              ...carton,
              cedula: ced,
              name: foundName,
              phone: clientFromDb.phone || joinedClient.phone || (existing ? existing.phone : ''),
              city: clientFromDb.city || joinedClient.city || (existing ? existing.city : ''),
              zone: clientFromDb.zone || joinedClient.zone || (existing ? existing.zone : ''),
              address: clientFromDb.address || (existing ? existing.address : ''),
              routeId: carton.route_id || carton.routeId || clientFromDb.routeId,
              risk: 'Rojo',
              status: 'Liquidado_Mora',
              outstanding: realSaldo > 0 ? realSaldo : Number(existing ? existing.outstanding : 0)
            });
          }
        }
      });

      // Procesar clientes marcados con riesgo Rojo en clients
      clients.forEach(c => {
        if (!c) return;
        const rawStatus = String(c.status || c.estado || '').toUpperCase();
        const isRed = c.risk === 'Rojo' || 
                      String(c.risk || '').toLowerCase() === 'rojo' || 
                      rawStatus.includes('MORA') || 
                      rawStatus.includes('NEGRA') || 
                      rawStatus.includes('PERDIDA');
        if (isRed && belongsToScope(c)) {
          const ced = String(c.cedula).trim();
          if (ced && !blacklistedMap.has(ced)) {
            let realSaldo = 0;
            const candidates = [
              Number(c.outstanding),
              Number(c.saldo_restante),
              Number(c.saldo_pendiente)
            ];
            for (const v of candidates) {
              if (!isNaN(v) && v > 0) {
                realSaldo = Math.round(v);
                break;
              }
            }
            if (realSaldo <= 0) {
              const totDebt = Math.round(Number(c.totalDebt || c.total_debt || c.monto_total || (c.amount ? c.amount * 1.2 : 0) || 0));
              const clientPay = (allPayments || []).filter(p => {
                if (!p) return false;
                const pCed = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();
                if (pCed !== ced) return false;
                const pSt = String(p.status || '').toUpperCase();
                if (pSt === 'NO PAGO' || pSt.includes('CANCEL') || pSt.includes('RECHAZ') || pSt === 'PENDIENTE') return false;
                if (p.liquidado === true || p.liquidado === 'true') return false;
                return Number(p.amount) > 0;
              });
              const abonos = clientPay.reduce((s, p) => s + Math.round(Number(p.amount || 0)), 0);
              if (totDebt > 0) {
                if (abonos > 0 && abonos < totDebt) realSaldo = totDebt - abonos;
                else if (abonos === 0) realSaldo = totDebt;
              }
            }

            blacklistedMap.set(ced, {
              ...c,
              cedula: ced,
              name: c.name || c.nombre || `Cliente ${ced}`,
              phone: c.phone || c.telefono || '',
              address: c.address || c.direccion || '',
              routeId: c.routeId || c.route_id || null,
              risk: 'Rojo',
              status: 'Liquidado_Mora',
              outstanding: realSaldo > 0 ? realSaldo : Number(c.amount || c.totalDebt || 0)
            });
          }
        }
      });

      // Procesar tabla lista_negra
      if (lnData && lnData.length > 0) {
        lnData.forEach(item => {
          if (belongsToScope(item)) {
            const ced = String(item.cliente_id || item.cedula || '').trim();
            if (ced) {
              const clientFromDb = allClientsByCedula.get(ced) || {};
              const existing = blacklistedMap.get(ced);
              let realSaldo = 0;
              const lnCandidates = [
                Number(item.outstanding),
                Number(item.monto),
                Number(existing?.outstanding),
                Number(clientFromDb.outstanding)
              ];
              for (const v of lnCandidates) {
                if (!isNaN(v) && v > 0) {
                  realSaldo = Math.round(v);
                  break;
                }
              }
              if (realSaldo <= 0) {
                const totDebt = Math.round(Number(item.total_debt || clientFromDb.totalDebt || 0));
                if (totDebt > 0) realSaldo = totDebt;
              }

              blacklistedMap.set(ced, {
                ...clientFromDb,
                ...existing,
                ...item,
                cedula: ced,
                name: item.nombre || (existing ? existing.name : (clientFromDb.name || `Cliente ${ced}`)),
                phone: clientFromDb.phone || (existing ? existing.phone : ''),
                address: clientFromDb.address || (existing ? existing.address : ''),
                routeId: item.route_id || item.routeId || (existing ? existing.routeId : clientFromDb.routeId),
                risk: 'Rojo',
                status: 'Liquidado_Mora',
                outstanding: realSaldo > 0 ? realSaldo : Number(existing?.outstanding || item.monto || 0)
              });
            }
          }
        });
      }

      return Array.from(blacklistedMap.values());
    } catch (e) {
      console.error("Error al obtener lista negra filtrada por supervisor:", e);
      return [];
    }
  },

  async rehabilitateBlacklistedClient(cedula, amount, cartonId = null) {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      const cedStr = String(cedula).trim();
      const payAmt = Math.round(Number(amount) || 0);

      if (!cedStr || payAmt <= 0) {
        alert("⚠️ Por favor ingresa un monto válido a recibir.");
        return false;
      }

      // PASO 1 (CRÍTICO v150): Actualizar estado en Supabase PRIMERO con esquema válido (solo campo estado)
      const cartonUpdatePayload = {
        estado: 'liquidado_pagado',
        outstanding: 0,
        total_debt: 0,
        updated_at: new Date().toISOString(),
        fecha_cierre: new Date().toISOString(),
        liquidation_reason: 'Liquidación Anticipada por Supervisor'
      };

      const scope = this.getSupervisorScope();
      const supScopeId = scope.supId || await this.getSupervisorIdForUser(currentUser);
      let updateErrors = [];
      let updateExecuted = false;

      // A) Si se recibe cartonId válido, actualizar directamente por ID (aislado por supervisor)
      if (cartonId && this.isValidUuid(cartonId)) {
        let qId = supabase
          .from('cartones')
          .update(cartonUpdatePayload)
          .eq('id', cartonId);
        if (!scope.isMaster && supScopeId) qId = qId.eq('supervisor_id', supScopeId);
        const { error: errId } = await qId;
        if (errId) {
          console.error("Error al actualizar cartón por id:", errId);
          updateErrors.push(errId.message);
        } else {
          updateExecuted = true;
        }
      }

      // B) Actualizar cartones usando estrictamente cliente_id + supervisor_id
      let qC = supabase.from('cartones').update(cartonUpdatePayload).eq('cliente_id', cedStr);
      if (!scope.isMaster && supScopeId) qC = qC.eq('supervisor_id', supScopeId);
      const { error: err1 } = await qC;
      if (err1) updateErrors.push(err1.message); else updateExecuted = true;

      // C) Intentar actualización opcional en 'historial_creditos' y 'creditos'
      try { await supabase.from('historial_creditos').update(cartonUpdatePayload).eq('cedula', cedStr); } catch(e){}
      try { await supabase.from('creditos').update(cartonUpdatePayload).eq('cedula', cedStr); } catch(e){}

      // D) Actualizar cliente en tabla 'clients' (solo si pertenece al supervisor)
      const clientUpdatePayload = {
        risk: 'Verde',
        outstanding: 0
      };

      let qClUp = supabase.from('clients').update(clientUpdatePayload).eq('cedula', cedStr);
      if (!scope.isMaster && supScopeId) qClUp = qClUp.eq('supervisor_id', supScopeId);
      const { error: errClient } = await qClUp;
      if (errClient && !isNaN(Number(cedStr))) {
        let qClUpNum = supabase.from('clients').update(clientUpdatePayload).eq('cedula', Number(cedStr));
        if (!scope.isMaster && supScopeId) qClUpNum = qClUpNum.eq('supervisor_id', supScopeId);
        await qClUpNum;
      }

      // SI SUPABASE DEVOLVIÓ ERROR Y NINGÚN UPDATE SE EJECUTÓ SIN ERROR: MOSTRAR ALERTA Y ABORTAR (v149)
      if (!updateExecuted && updateErrors.length > 0) {
        const firstErr = updateErrors[0];
        alert("❌ Error de Supabase al actualizar el cartón: " + firstErr + "\nNo se ha registrado el pago ni la rehabilitación.");
        return false;
      }

      // PASO 2: Solo si Supabase respondió sin error, registrar movimiento en caja e insertar pago
      const agentId = currentUser ? (currentUser.id || currentUser.username) : null;
      let targetRouteId = currentUser ? (currentUser.routeId || currentUser.route_id) : null;
      let supId = await this.getSupervisorIdForUser(currentUser);
      let agentUsername = currentUser ? currentUser.username : null;
      let agentName = currentUser ? currentUser.name : null;

      // Recuperar ruta y supervisor desde el cartón si el usuario no los tiene
      try {
        const { data: cData } = await supabase.from('cartones').select('route_id, supervisor_id, agent_id').eq('cliente_id', cedStr).limit(1);
        if (cData && cData[0]) {
          if (!targetRouteId) targetRouteId = cData[0].route_id;
          if (!supId) supId = cData[0].supervisor_id;
          if (!agentUsername && cData[0].agent_id) agentUsername = cData[0].agent_id;
        }
      } catch(eRouteSup) {}

      const now = new Date();
      const todayIso = now.toISOString();
      const todayClean = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      // REGISTRO DEL PAGO COMO LIQUIDACIÓN POR MORA (se suma a Total Recaudado Hoy y al efectivo a entregar)
      const paymentRecord = {
        id: `pay_rehab_${Date.now()}_${Math.floor(Math.random()*1000)}`,
        clientCedula: cedStr,
        client_cedula: cedStr,
        amount: payAmt,
        date: todayClean,
        created_at: todayIso,
        status: 'Pagado',
        payment_type: 'Liquidacion_Mora',
        concept: 'Liquidación por Mora / Lista Negra',
        agent_id: agentId || agentUsername,
        agentUsername: agentUsername || (currentUser ? currentUser.username : null),
        agentName: agentName || (currentUser ? currentUser.name : null),
        routeId: targetRouteId,
        route_id: targetRouteId,
        supervisor_id: supId
      };

      const { error: payErr } = await supabase.from('payments').insert([paymentRecord]);
      if (payErr) console.error("Error al registrar pago en payments:", payErr);

      // Eliminar de tabla lista_negra (aislado por supervisor)
      try {
        let qLn1 = supabase.from('lista_negra').delete().eq('cliente_id', cedStr);
        let qLn2 = supabase.from('lista_negra').delete().eq('cedula', cedStr);
        if (!scope.isMaster && supScopeId) {
          qLn1 = qLn1.eq('supervisor_id', supScopeId);
          qLn2 = qLn2.eq('supervisor_id', supScopeId);
        }
        await qLn1;
        await qLn2;
      } catch (eLnDel) {
        console.warn("Aviso al remover de lista_negra tras rehabilitación:", eLnDel?.message);
      }

      // Sincronización reactiva inmediata para supervisor y agentes
      try {
        window.dispatchEvent(new CustomEvent('bulapay-blacklist-updated', {
          detail: { cedula: cedStr, routeId: targetRouteId, action: 'rehabilitated' }
        }));
      } catch(eEv) {}
      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({ type: 'blacklist-updated', cedula: cedStr, routeId: targetRouteId, action: 'rehabilitated' });
        bc.close();
      } catch(eBc) {}
      try {
        localStorage.setItem('bulapay_blacklist_last_update', Date.now().toString());
      } catch(eLs) {}

      await this.loadActiveCredits();

      // PASO 3 (v153): Mensaje de éxito de rehabilitación indicando contabilización exitosa
      alert("¡Pago exitoso! Cliente rehabilitado y liquidación por mora contabilizada en el recaudo diario.");
      return true;
    } catch (e) {
      console.error("Error al rehabilitar cliente de Lista Negra:", e);
      alert("❌ Error al procesar la actualización en Supabase: " + (e.message || e));
      return false;
    }
  },

  async getLiquidCash(routeId, targetUser, forceRefresh = false) {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      if (!currentUser) return 0;
      const scope = this.getSupervisorScope();
      if (!scope.isMaster && !scope.supId && !scope.username) return 0;
      const supId = scope.supId || await this.getSupervisorIdForUser(currentUser);
      const agentId = currentUser ? (currentUser.id || currentUser.username) : null;
      const targetRouteId = (routeId && routeId !== 'ALL') ? routeId : (currentUser ? currentUser.routeId : null);

      const targetUserObj = (targetUser && typeof targetUser === 'object') ? targetUser : null;
      const targetRouteIdStr = targetRouteId ? String(targetRouteId) : (targetUserObj ? String(targetUserObj.routeId || targetUserObj.route_id || '') : '');
      const effectiveUserObj = targetUserObj || (!targetRouteIdStr ? currentUser : null);
      const targetUserIdStr = effectiveUserObj ? String(effectiveUserObj.id || effectiveUserObj.user_id || '').toLowerCase() : (agentId ? String(agentId).toLowerCase() : '');
      const targetUsernameStr = effectiveUserObj ? String(effectiveUserObj.username || effectiveUserObj.agentUsername || '').toLowerCase() : '';

      const isForSelectedAgent = (item) => {
        if (!item) return false;
        if (!scope.isMaster && !this.recordBelongsToScope(item, scope)) return false;
        if (!targetRouteIdStr && !targetUserIdStr && !targetUsernameStr) return scope.isMaster || this.recordBelongsToScope(item, scope);

        const iRoute = String(item.route_id || item.routeId || '');
        const iAgent = String(item.agent_id || item.agentId || item.agent_username || item.agentUsername || item.user_id || item.supervisor_id || '').toLowerCase();
        const iSup = String(item.supervisor_id || item.supervisorId || '').toLowerCase();

        if (targetRouteIdStr && iRoute && iRoute === targetRouteIdStr) return true;
        if (targetUserIdStr && ((iAgent && iAgent === targetUserIdStr) || (!targetRouteIdStr && iSup && iSup === targetUserIdStr))) return true;
        if (targetUsernameStr && ((iAgent && iAgent === targetUsernameStr) || (!targetRouteIdStr && iSup && iSup === targetUsernameStr))) return true;
        if (targetRouteIdStr && (!iRoute || iRoute === 'undefined' || iRoute === 'null') && (iAgent === targetUserIdStr || iAgent === targetUsernameStr)) return true;

        return false;
      };

      const resolveNetCashOut = (c) => {
        const montoPrestado = Math.round(Number(c.monto_prestado || c.amount || 0));
        const discountAmt = Math.round(Number(c.discount_amount || c.descuento || 0));
        const rolloverAmt = Math.round(Number(c.rollover_amount || c.saldo_anterior || 0));
        const computedNetCash = Math.max(0, montoPrestado - discountAmt - rolloverAmt);
        const hasNetCash = c.net_cash !== undefined && c.net_cash !== null && !isNaN(Number(c.net_cash));
        if (!hasNetCash) return computedNetCash;
        const rawNetCash = Math.max(0, Math.round(Number(c.net_cash)));
        if (rawNetCash === 0 && computedNetCash > 0) return computedNetCash;
        // En renovaciones, el desembolso neto físico nunca excede (Monto_Nuevo - Descuentos - Saldo_Pendiente)
        if (rolloverAmt > 0 && rawNetCash > computedNetCash) return computedNetCash;
        return rawNetCash;
      };

      // ============================================================
      // FÓRMULA MAESTRA CAJA v116 (RELOJ SUIZO - SIN DOBLE SUMA EN RENOVACIONES):
      // Capital en Caja = Total Inyectado - Total Desembolsado Neto (net_cash) + Total Abonos Reales en Efectivo + Movimientos Netos
      // Al renovar: net_cash = Monto_Nuevo - Saldo_Pendiente_Descontado (- retenciones).
      // El registro cruce pay_renov_ / Renovacion cierra el cartón anterior SIN sumarse como ingreso adicional en caja.
      // ============================================================

      // 1. Suma total de inyecciones de la tabla 'capital_injections'
      const rawInjections = await this.getCapitalInjections(targetRouteId);
      const uniqueInjectionsMap = new Map();
      rawInjections.forEach(inj => {
        if (inj) {
          const statusStr = String(inj.status || '').toLowerCase();
          if (statusStr.includes('rechaz') || statusStr.includes('cancel')) return;
          const injId = String(inj.id || (inj.routeId + '_' + inj.amount + '_' + inj.date));
          if (!uniqueInjectionsMap.has(injId)) uniqueInjectionsMap.set(injId, inj);
        }
      });

      let totalInjected = 0;
      for (const inj of uniqueInjectionsMap.values()) {
        if (isForSelectedAgent(inj)) {
          totalInjected += Math.round(parseFloat(inj.amount) || 0);
        }
      }

      // Fallback para rutas que tienen capital asignado inicial en 'routes' si no registraron aún entrada en 'capital_injections'
      if (totalInjected === 0 && targetRouteIdStr) {
        try {
          const allRoutes = await this.getRoutes();
          const targetRouteObj = (allRoutes || []).find(r => String(r.id) === targetRouteIdStr);
          const baseCap = Math.round(Number(targetRouteObj?.capital || targetRouteObj?.capital_asignado || 0));
          if (baseCap > 0) {
            totalInjected = baseCap;
          }
        } catch (eR) {
          console.warn("Aviso obteniendo capital base de ruta para liquidCash:", eR);
        }
      }

      // 2. Suma del capital entregado en TODOS los préstamos otorgados (aislado por supervisor)
      let totalPrestadoSalioDeCaja = 0;
      const routesForMig = await this.getRoutes().catch(() => []);
      try {
        let qCart = supabase.from('cartones').select('*');
        if (!scope.isMaster && supId) {
          qCart = qCart.eq('supervisor_id', supId);
        }
        if (targetRouteIdStr) {
          qCart = qCart.eq('route_id', targetRouteIdStr);
        }
        const { data: cartonesData } = await qCart;
        if (cartonesData && cartonesData.length > 0) {
          cartonesData.forEach(c => {
            if (!isForSelectedAgent(c)) return;
            if (this.isMigratedCredit(c, routesForMig)) return;

            const rawEstado = String(c.estado || c.status || '').trim().toLowerCase();
            const rawStatus = String(c.status || c.estado || '').trim().toUpperCase();
            const isCanceled = rawEstado.includes('cancelad') || rawStatus.includes('CANCELAD') || rawStatus.includes('RECHAZAD');

            if (!isCanceled) {
              totalPrestadoSalioDeCaja += resolveNetCashOut(c);
            }
          });
        } else {
          const clientsData = await this.getClients();
          if (clientsData && clientsData.length > 0) {
            clientsData.forEach(c => {
              if (!isForSelectedAgent(c)) return;
              if (this.isMigratedCredit(c, routesForMig)) return;

              const rawStatus = String(c.status || c.estado || '').trim().toUpperCase();
              const isCanceled = rawStatus.includes('CANCEL') || rawStatus.includes('RECHAZ');
              if (!isCanceled) {
                totalPrestadoSalioDeCaja += resolveNetCashOut(c);
              }
            });
          }
        }
      } catch (eCart) {
        console.warn("Aviso al consultar cartones para Capital en Caja v115:", eCart);
      }

      // 3. Suma de TODOS los abonos y pagos reales en efectivo recibidos (tabla 'payments')
      // Excluye: placeholders pay_init_/pend_, cuotas archivadas Liquidado_Por_Renovacion,
      // pagos migrados (es_pago_migrado), y el cruce contable pay_renov_/Renovacion (ya descontado en net_cash del nuevo cartón).
      const payments = await this.getPayments(forceRefresh);
      let totalAbonosReales = 0;
      for (const p of payments) {
        if (!isForSelectedAgent(p)) continue;
        if (this.isMigratedPayment(p, routesForMig)) continue;

        const pId = String(p.id || '').trim().toLowerCase();
        const pStatus = String(p.status || '').trim().toUpperCase();
        const pType = String(p.payment_type || '').trim().toLowerCase();
        const isInitPlaceholder = pId.startsWith('pay_init_') || pId.startsWith('pend_');
        const isCanceled = pStatus.includes('CANCEL') || pStatus.includes('RECHAZ') || pStatus === 'NO PAGO' || pStatus === 'PENDIENTE';
        const isMoraLoss = pStatus.includes('LIQUIDADO_MORA') || pStatus.includes('MORA');
        const isRenewalCrossEntry = (
          pId.startsWith('pay_renov_') ||
          pType === 'renovacion' ||
          pType.includes('renov') ||
          Number(p.installmentNumber) === 999 ||
          pStatus === 'LIQUIDADO_POR_RENOVACION' ||
          pStatus.includes('RENOV')
        );
        const isRealPayment = Number(p.amount || 0) > 0 && !isInitPlaceholder && !isCanceled && !isMoraLoss && !isRenewalCrossEntry;

        if (isRealPayment) {
          totalAbonosReales += Math.round(parseFloat(p.amount) || 0);
        }
      }

      // 4. Suma de entradas y salidas registradas en 'caja_movimientos' (Movimientos manuales de caja)
      let totalMovimientosEntrada = 0;
      let totalMovimientosSalida = 0;
      try {
        const movements = await this.getCashMovements();
        movements.forEach(m => {
          if (isForSelectedAgent(m)) {
            const typeStr = String(m.type || m.tipo || '').toLowerCase();
            const isEntrada = typeStr === 'entrada' || typeStr === 'ingreso' || typeStr === 'inyeccion' || typeStr === 'inyección' || typeStr === 'in';
            const isSalida = typeStr === 'salida' || typeStr === 'egreso' || typeStr === 'retiro' || typeStr === 'out';
            const amount = Math.abs(Math.round(Number(m.amount || m.monto || 0)));
            const concept = String(m.concept || m.concepto || m.description || '').toLowerCase();
            const idStr = String(m.id || '').toLowerCase();
            const isRenov = idStr.startsWith('mov_renov_') || m.is_renewal === true || m.is_renewal === 'true' || concept.includes('renov') || concept.includes('retanqueo');

            if (isEntrada) {
              const isInjection = concept.includes('inyecc') || concept.includes('inyección') || concept.includes('inyeccion') || concept.includes('capital') || idStr.startsWith('inj_') || idStr.startsWith('mov_inj_') || (!concept && !m.description && !m.concepto);
              
              if (!isRenov && !isInjection) {
                totalMovimientosEntrada += amount;
              }
            } else if (isSalida) {
              const isInjectionSalida = concept.includes('inyecc') || concept.includes('inyección') || concept.includes('inyeccion') || concept.includes('capital') || idStr.startsWith('inj_') || idStr.startsWith('mov_inj_');
              if (!concept.includes('desembolso') && !concept.includes('cartón') && !concept.includes('carton') && !isRenov && !isInjectionSalida) {
                totalMovimientosSalida += amount;
              }
            }
          }
        });
      } catch (eMov) {
        console.warn("Aviso al calcular movimientos de caja en getLiquidCash:", eMov);
      }

      const capitalEnCajaFinal = Math.round(totalInjected - totalPrestadoSalioDeCaja + totalAbonosReales + totalMovimientosEntrada - totalMovimientosSalida);
      return Math.max(0, capitalEnCajaFinal);
    } catch (err) {
      console.error('Error fetching liquid cash (v115):', err);
      return 0;
    }
  },

  async getCashMovements() {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      if (!currentUser) return [];
      const scope = await this.getSupervisorScopeAsync();
      if (!scope.isMaster && !scope.supId && !scope.username) return [];

      const userId = currentUser.username || currentUser.id;
      const supId = scope.supId || await this.getSupervisorIdForUser(currentUser) || userId;
      
      let query = supabase.from('caja_movimientos').select('*');
      if (!scope.isMaster) {
        if (scope.isAgent) {
          const clauses = [`agent_id.eq."${userId}"`, `supervisor_id.eq."${supId}"`];
          if (scope.routeId) clauses.push(`route_id.eq."${scope.routeId}"`, `routeId.eq."${scope.routeId}"`);
          query = query.or(clauses.join(','));
        } else {
          const clauses = [`supervisor_id.eq."${supId}"`, `agent_id.eq."${supId}"`, `agent_id.eq."${userId}"`];
          if (scope.allowedRouteIdsRaw && scope.allowedRouteIdsRaw.length > 0) {
            const rList = scope.allowedRouteIdsRaw.map(r => `"${r}"`).join(',');
            clauses.push(`route_id.in.(${rList})`, `routeId.in.(${rList})`);
          }
          if (scope.allowedAgentUsernamesRaw && scope.allowedAgentUsernamesRaw.length > 0) {
            const aList = scope.allowedAgentUsernamesRaw.map(a => `"${a}"`).join(',');
            clauses.push(`agent_id.in.(${aList})`);
          }
          query = query.or(clauses.join(','));
        }
      }
      
      const { data, error } = await query;
      if (error && error.code === '42P01') {
        console.warn('Tabla caja_movimientos no existe aún.');
        return [];
      }
      if (error) throw error;
      const list = data || [];
      return list.filter(m => scope.isMaster || this.recordBelongsToScope(m, scope));
    } catch (err) {
      console.error('Error fetching cash movements:', err);
      return [];
    }
  },

  async saveCashMovement(movement) {
    try {
      const supabase = await initSupabase();
      const currentUser = this.getCurrentUser();
      const scope = this.getSupervisorScope();
      const supId = movement.supervisor_id || scope.supId || (currentUser ? await this.getSupervisorIdForUser(currentUser) : null);
      const payload = {
        ...movement,
        amount: Math.round(parseFloat(movement.amount) || 0),
        supervisor_id: supId || null
      };
      let { error } = await supabase.from('caja_movimientos').insert([payload]);
      if (error && String(error.message || '').toLowerCase().includes('supervisor_id')) {
        const { supervisor_id, ...fallbackPayload } = payload;
        error = (await supabase.from('caja_movimientos').insert([fallbackPayload])).error;
      }
      if (error) throw error;
      return true;
    } catch (err) {
      console.error('Error saving cash movement:', err);
      return false;
    }
  },

  async getEfectivoEnCajaDia() {
    try {
      const payments = await this.getPayments();
      const clients = await this.getClients();
      const movements = await this.getCashMovements();
      const routesForMig = await this.getRoutes().catch(() => []);
      
      const currentUser = this.getCurrentUser();
      if (!currentUser) return { baseCapital: 0, totalCollected: 0, totalLent: 0, totalDiscounts: 0, totalIn: 0, totalOut: 0, onHand: 0, massPaymentsTotal: 0 };

      const activeRouteId = currentUser.routeId || (await this.getActiveRouteIdForUser(currentUser));
      const shiftWindow = await this.getRouteOperationalShiftWindow(activeRouteId, null, currentUser.username);
      const todayStr = shiftWindow.shiftDateStr;

      // Auto-archivo en background si la jornada anterior quedó sin cierre y ya inició el nuevo día
      this.verificarYAutoCerrarJornadaPrevia(activeRouteId, currentUser.username).catch(() => {});
      
      // Capital Base (Patrimonio)
      const baseCapital = Math.round(await this.getRealBaseCapital(currentUser.routeId));

      const agentId = currentUser.id || currentUser.username;
      const agentNameLower = (currentUser.name || '').trim().toLowerCase();
      const supId = await this.getSupervisorIdForUser(currentUser);

      const isDateInShift = (rawVal, useEffective = true) => {
        if (!rawVal) return false;
        let d = null;
        if (rawVal instanceof Date) d = rawVal;
        else {
          const s = String(rawVal).trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
            d = new Date(`${s}T12:00:00-05:00`);
          } else {
            d = new Date(s);
          }
        }
        if (!d || isNaN(d.getTime())) return false;
        const ms = d.getTime();
        const startMs = useEffective ? shiftWindow.effectiveStart.getTime() : shiftWindow.shiftStart.getTime();
        return ms >= startMs && ms < shiftWindow.shiftEnd.getTime();
      };

      // Mapa/Set de cédulas de clientes en Lista Negra / Mora (risk === 'Rojo')
      const blacklistedCedulas = new Set(
        clients
          .filter(c => {
            const rawStatus = String(c.status || c.estado || '').toUpperCase();
            return c.risk === 'Rojo' || 
                   String(c.risk || '').trim().toLowerCase() === 'rojo' || 
                   rawStatus.includes('NEGRA') || 
                   rawStatus.includes('MORA');
          })
          .map(c => String(c.cedula))
      );

      // Cobrado en la jornada operativa (Ciclo 6:00 AM a 5:59 AM, EXCLUYENDO clientes en Lista Negra,
      // liquidaciones por mora, placeholders pay_init_/pend_, y el cruce contable pay_renov_ que ya descuenta net_cash)
      const todaysPayments = payments.filter(p => {
         const hasExactTimestamp = !!(p.created_at || p.fecha_pago || p.fecha);
         const isDateValid = hasExactTimestamp
           ? (isDateInShift(p.created_at, false) || isDateInShift(p.fecha_pago, false) || isDateInShift(p.fecha, false))
           : isDateInShift(p.date, false);
         if (!isDateValid) return false;

         if (this.isMigratedPayment(p, routesForMig)) return false;
         const pId = String(p.id || '').trim().toLowerCase();
         const pStatusUpper = String(p.status || '').trim().toUpperCase();
         const pTypeLower = String(p.payment_type || '').trim().toLowerCase();
         const isInitPlaceholder = pId.startsWith('pay_init_') || pId.startsWith('pend_');
         const isRenewalCrossEntry = (
           pId.startsWith('pay_renov_') ||
           pTypeLower === 'renovacion' ||
           pTypeLower.includes('renov') ||
           Number(p.installmentNumber) === 999 ||
           pStatusUpper === 'LIQUIDADO_POR_RENOVACION' ||
           pStatusUpper.includes('RENOV')
         );
         if (isInitPlaceholder || isRenewalCrossEntry) return false;
         
         const pAgentNameLower = (p.agentName || '').trim().toLowerCase();
         const isMine = (currentUser.role === 'Usuario Supervisor' || currentUser.role === 'supervisor')
            ? (p.supervisor_id === currentUser.username)
            : (
                p.agent_id === agentId || 
                p.agentUsername === currentUser.username || 
                (agentNameLower && pAgentNameLower === agentNameLower) ||
                (supId && p.supervisor_id === supId)
              );
         const isRealPayment = Number(p.amount) > 0 && pStatusUpper !== 'PENDIENTE' && pStatusUpper !== 'NO PAGO' && !pStatusUpper.includes('CANCEL') && !pStatusUpper.includes('RECHAZ');
         const pCedula = String(p.clientCedula || p.client_cedula || p.cedula || '');
         const isRehabPayment = p.payment_type === 'Rehabilitacion_Lista_Negra' || p.payment_type === 'Liquidacion_Mora' || (p.id && (String(p.id).startsWith('pay_rehab_') || String(p.id).startsWith('pay_liq_')));
         const isBlacklistedClient = blacklistedCedulas.has(pCedula);

         const isMoraPayment = pStatusUpper.includes('MORA') || 
                               pStatusUpper.includes('LIQUIDADO_MORA') || 
                               pStatusUpper.includes('NEGRA') ||
                               (p.id && String(p.id).startsWith('pay_liq_') && isBlacklistedClient);

         if (isRehabPayment && isMine && isRealPayment) return true;

         return isMine && isRealPayment && (!isBlacklistedClient || isRehabPayment) && !isMoraPayment;
      });
      
      const totalCollected = Math.round(todaysPayments.reduce((acc, p) => acc + Math.round(Number(p.amount) || 0), 0));
      const massPaymentsTotal = Math.round(todaysPayments.reduce((acc, p) => (p.is_mass_payment || String(p.status || '').includes('Masivo')) ? acc + Math.round(Number(p.amount) || 0) : acc, 0));
      
      // Prestado en la jornada operativa (Desembolso Neto Real entregado de caja, excluyendo créditos migrados)
      const todaysClients = clients.filter(c => {
         if (this.isMigratedCredit(c, routesForMig)) return false;
         const isDateValid = isDateInShift(c.created_at, false) || isDateInShift(c.fecha_apertura, false) || isDateInShift(c.date, false);
         if (!isDateValid) return false;
         
         const belongsToAgent = (currentUser.role === 'Usuario Supervisor' || currentUser.role === 'supervisor')
            ? (c.supervisor_id === currentUser.username || c.agent_id === currentUser.username)
            : (
                c.agent_id === agentId || 
                c.agentUsername === currentUser.username || 
                (currentUser.routeId && c.routeId === currentUser.routeId) ||
                (supId && c.supervisor_id === supId)
              );
         return belongsToAgent;
      });

      const resolveDailyNetCash = (c) => {
        const monto = Math.round(Number(c.monto_prestado || c.amount || 0));
        const discount = Math.round(Number(c.discount_amount || c.descuento || 0));
        const rollover = Math.round(Number(c.rollover_amount || c.saldo_anterior || 0));
        const computed = Math.max(0, monto - discount - rollover);
        const hasNet = c.net_cash !== undefined && c.net_cash !== null && !isNaN(Number(c.net_cash));
        if (!hasNet) return computed;
        const rawNet = Math.max(0, Math.round(Number(c.net_cash)));
        if (rawNet === 0 && computed > 0) return computed;
        if (rollover > 0 && rawNet > computed) return computed;
        return rawNet;
      };

      let secondaryCartonesToday = [];
      try {
        const supabase = await initSupabase();
        let q = supabase.from('cartones').select('*');
        if (currentUser.role === 'Usuario Supervisor' || currentUser.role === 'supervisor') {
          q = q.eq('supervisor_id', currentUser.username);
        } else if (currentUser.routeId) {
          q = q.eq('route_id', currentUser.routeId);
        } else if (supId) {
          q = q.eq('supervisor_id', supId);
        } else {
          q = q.eq('agent_id', agentId);
        }
        const { data: cartonesData } = await q;
        if (cartonesData && cartonesData.length > 0) {
          secondaryCartonesToday = cartonesData.filter(c => {
            if (this.isMigratedCredit(c, routesForMig)) return false;
            const rawEstado = String(c.estado || c.status || '').trim().toLowerCase();
            if (rawEstado.includes('cancelad') || rawEstado.includes('rechazad')) return false;
            return isDateInShift(c.fecha_apertura, false) || isDateInShift(c.fecha_inicio, false) || isDateInShift(c.created_at, false);
          });
        }
      } catch (e) {
        // cartones query fallback
      }

      let totalLent = 0;
      let totalDiscounts = 0;
      if (secondaryCartonesToday.length > 0) {
        const cartonCedulasToday = new Set();
        secondaryCartonesToday.forEach(sc => {
          cartonCedulasToday.add(String(sc.cliente_id || sc.client_id || '').trim());
          totalLent += resolveDailyNetCash(sc);
          totalDiscounts += Math.round(Number(sc.discount_amount) || 0);
        });
        todaysClients.forEach(tc => {
          if (!cartonCedulasToday.has(String(tc.cedula || '').trim())) {
            totalLent += resolveDailyNetCash(tc);
            totalDiscounts += this.getRetainedFeesFromCredit(tc);
          }
        });
      } else {
        totalLent = Math.round(todaysClients.reduce((acc, c) => acc + resolveDailyNetCash(c), 0));
        totalDiscounts = Math.round(todaysClients.reduce((acc, c) => acc + this.getRetainedFeesFromCredit(c), 0));
      }

      // Movimientos de caja en la jornada operativa
      const todaysMovements = movements.filter(m => {
        return isDateInShift(m.created_at, false) || isDateInShift(m.date, false);
      });
      const totalIn = Math.round(todaysMovements.filter(m => {
        if (m.type !== 'entrada') return false;
        const concept = String(m.concept || m.concepto || m.description || '').toLowerCase();
        const idStr = String(m.id || '').toLowerCase();
        const isRenov = idStr.startsWith('mov_renov_') || m.is_renewal === true || m.is_renewal === 'true' || concept.includes('renov') || concept.includes('retanqueo');
        const isInjection = concept.includes('inyecc') || concept.includes('inyección') || concept.includes('inyeccion') || concept.includes('capital') || idStr.startsWith('inj_') || idStr.startsWith('mov_inj_') || (!concept && !m.description && !m.concepto);
        return !isInjection && !isRenov;
      }).reduce((acc, m) => acc + Math.round(Number(m.amount) || 0), 0));
      const totalOut = Math.round(todaysMovements.filter(m => {
        const typeStr = String(m.type || m.tipo || '').toLowerCase();
        const concept = String(m.concept || m.concepto || m.description || '').toLowerCase();
        const idStr = String(m.id || '').toLowerCase();
        const isRenov = idStr.startsWith('mov_renov_') || m.is_renewal === true || m.is_renewal === 'true' || concept.includes('renov') || concept.includes('retanqueo');
        return !isRenov && (typeStr === 'salida' || typeStr === 'egreso' || typeStr === 'retiro' || typeStr === 'out');
      }).reduce((acc, m) => acc + Math.abs(Math.round(Number(m.amount || m.monto) || 0)), 0));
      
      // Efectivo Disponible / Liquidez Diaria en Caja calculada dinámicamente según la nueva arquitectura
      const onHand = Math.round(await this.getLiquidCash(currentUser.routeId, currentUser, true));

      return {
        baseCapital: Math.round(baseCapital),
        totalCollected: Math.round(totalCollected),
        totalLent: Math.round(totalLent),
        totalDiscounts: Math.round(totalDiscounts),
        totalIn: Math.round(totalIn),
        totalOut: Math.round(totalOut),
        onHand: Math.round(onHand),
        massPaymentsTotal: Math.round(massPaymentsTotal)
      };
    } catch (e) {
      console.error('Error calculando caja diaria:', e);
      return { baseCapital: 0, totalCollected: 0, totalLent: 0, totalDiscounts: 0, totalIn: 0, totalOut: 0, onHand: 0, massPaymentsTotal: 0 };
    }
  },

  async updatePendingInstallments(cedula, pendingCuotasArray) {
    const supabase = await initSupabase();
    // 1. Eliminar cuotas pendientes anteriores para evitar duplicados
    await supabase.from('payments').delete().eq('clientCedula', cedula).eq('status', 'Pendiente');
    
    // 2. Insertar las nuevas cuotas pendientes re-mapeadas
    if (!pendingCuotasArray || pendingCuotasArray.length === 0) return;
    
    const currentUser = this.getCurrentUser();
    const supId = this.getSupervisorId();
    
    const records = pendingCuotasArray.map(cuota => {
      return {
        id: 'pend_' + cuota.installmentNumber + '_' + Date.now() + Math.floor(Math.random()*1000),
        clientCedula: cedula,
        installmentNumber: cuota.installmentNumber,
        amount: cuota.amount,
        date: cuota.date,
        agentName: currentUser ? currentUser.name : 'Sistema',
        status: 'Pendiente',
        signature: 'N/A',
        supervisor_id: supId
      };
    });
    
    const { error } = await supabase.from('payments').insert(records);
    if (error) {
      console.error("Error al actualizar cuotas pendientes:", error);
      throw error;
    }
  },

  async shiftPendingDates(cedula) {
    const supabase = await initSupabase();
    
    // 1. Extraer Pendientes
    const { data: pendingInstallments, error } = await supabase
      .from('payments')
      .select('*')
      .eq('clientCedula', String(cedula))
      .eq('status', 'Pendiente')
      .order('installmentNumber', { ascending: true });

    if (error) {
      console.error("Error al obtener cuotas pendientes:", error);
      throw error;
    }

    if (!pendingInstallments || pendingInstallments.length === 0) return;

    // 2. Calcular Fechas y 3. Iteración
    let nextDate = new Date();
    
    for (let i = 0; i < pendingInstallments.length; i++) {
      nextDate.setDate(nextDate.getDate() + 1);
      while (nextDate.getDay() === 0) { // Saltar domingos
        nextDate.setDate(nextDate.getDate() + 1);
      }
      
      const yyyy = nextDate.getFullYear();
      const mm = String(nextDate.getMonth() + 1).padStart(2, '0');
      const dd = String(nextDate.getDate()).padStart(2, '0');
      pendingInstallments[i].date = `${yyyy}-${mm}-${dd}`;
    }

    // 4. Actualización Masiva (Upsert)
    const { error: upsertError } = await supabase
      .from('payments')
      .upsert(pendingInstallments);

    if (upsertError) {
      console.error("Error en upsert de cuotas pendientes:", upsertError);
      throw upsertError;
    }
  },

  async upsertPayments(paymentsArray) {
    const supabase = await initSupabase();
    const { data, error } = await supabase.from('payments').upsert(paymentsArray);
    if (error) {
      console.error("[DEBUG DB ERROR] Error en upsertPayments:", error);
      throw error;
    }
    return data;
  },

  // ==========================================
  // MÓDULO DE SOPORTE Y MENSAJERÍA DIRECTA (SUPABASE: support_tickets + fallback bulapay_notificaciones)
  // ==========================================
  SUPPORT_TICKETS_TABLE: 'support_tickets',
  SUPPORT_NOTIF_CATEGORY: 'SOPORTE_TICKET',
  SUPPORT_TICKET_PREFIX: '__BP_SUPPORT_TICKET__:',

  _isMissingSupportTicketsTableError(error) {
    if (!error) return false;
    const code = String(error.code || '').trim().toUpperCase();
    const status = Number(error.status || error.statusCode || 0);
    const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();
    if (code === 'PGRST205' || code === '42P01' || status === 404) return true;
    return (
      msg.includes('support_tickets') &&
      (msg.includes('could not find') || msg.includes('schema cache') || msg.includes('does not exist'))
    );
  },

  _buildSupportNotificationPayload(ticketObj) {
    const t = ticketObj || {};
    const status = String(t.status || 'Pendiente').trim() || 'Pendiente';
    const name = String(t.name || 'Usuario').trim() || 'Usuario';
    const docNum = String(t.document_number || '').trim();
    const wa = String(t.whatsapp || '').trim();
    return {
      titulo: `[Soporte:${status}] ${name}`.slice(0, 180),
      mensaje: this.SUPPORT_TICKET_PREFIX + JSON.stringify({
        clientTicketId: t.id || null,
        name,
        document_number: docNum || 'N/A',
        role: String(t.role || 'Usuario').trim() || 'Usuario',
        whatsapp: wa,
        category: String(t.category || 'hablar_asesor').trim() || 'hablar_asesor',
        message: String(t.message || ''),
        attachment: t.attachment || null,
        status,
        created_at: t.created_at || new Date().toISOString()
      }),
      categoria: this.SUPPORT_NOTIF_CATEGORY,
      username: (docNum && docNum !== 'N/A') ? docNum : (wa || 'soporte_web'),
      created_at: t.created_at || new Date().toISOString()
    };
  },

  _parseSupportNotificationRow(row) {
    if (!row || typeof row !== 'object') return null;
    const rawMsg = String(row.mensaje || '');
    let parsed = {};
    if (rawMsg.startsWith(this.SUPPORT_TICKET_PREFIX)) {
      try {
        const jsonPart = rawMsg.slice(this.SUPPORT_TICKET_PREFIX.length);
        const obj = JSON.parse(jsonPart);
        if (obj && typeof obj === 'object') parsed = obj;
      } catch (e) {}
    } else {
      parsed = {
        name: String(row.titulo || 'Usuario').replace(/^\[Soporte:[^\]]*\]\s*/i, '').trim() || 'Usuario',
        document_number: row.username || 'N/A',
        message: rawMsg
      };
    }

    const rowId = row.id != null ? `bn_${row.id}` : String(parsed.clientTicketId || '');
    return this._normalizeSupportTicketRow({
      ...parsed,
      id: rowId,
      created_at: parsed.created_at || row.created_at || new Date().toISOString()
    });
  },

  _normalizeSupportAttachment(rawAttachment) {
    if (!rawAttachment) return null;
    if (typeof rawAttachment === 'string') {
      const trimmed = rawAttachment.trim();
      if (!trimmed) return null;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch (e) {}
      return { name: 'Archivo adjunto', data: trimmed };
    }
    if (typeof rawAttachment === 'object') {
      const name = rawAttachment.name || 'Archivo adjunto';
      const data = rawAttachment.data || rawAttachment.url || null;
      if (!data && !rawAttachment.name) return null;
      return {
        name: String(name),
        type: rawAttachment.type ? String(rawAttachment.type) : '',
        size: Number(rawAttachment.size) || 0,
        data: data ? String(data) : null
      };
    }
    return null;
  },

  _normalizeSupportTicketRow(row) {
    if (!row || typeof row !== 'object') return null;

    let whatsapp = row.whatsapp != null ? String(row.whatsapp).trim() : '';
    let message = row.message != null ? String(row.message) : '';

    // Compatibilidad con registros antiguos donde WhatsApp estaba embebido en message
    if (!whatsapp && message && message.includes('WhatsApp:')) {
      const match = message.match(/WhatsApp:\s*([0-9+\s-]+)/i);
      if (match) whatsapp = match[1].trim();
    }

    return {
      id: String(row.id || ''),
      clientTicketId: row.clientTicketId ? String(row.clientTicketId) : null,
      name: String(row.name || 'Sin Nombre').trim(),
      document_number: String(row.document_number || row.documentNumber || 'N/A').trim(),
      role: String(row.role || 'Usuario').trim(),
      whatsapp: whatsapp || '',
      category: String(row.category || 'hablar_asesor').trim(),
      message,
      attachment: this._normalizeSupportAttachment(row.attachment),
      status: String(row.status || 'Pendiente').trim(),
      created_at: row.created_at || new Date().toISOString()
    };
  },

  async createSupportTicket(ticketData) {
    const supabase = await initSupabase();
    if (!supabase) {
      throw new Error('No se pudo conectar con Supabase. Verifica tu conexión a internet e intenta nuevamente.');
    }

    const name = String(ticketData.name || ticketData.sop_nombre || '').trim();
    const documentNumber = String(ticketData.documentNumber || ticketData.document_number || ticketData.sop_cedula || '').trim() || 'N/A';
    const role = String(ticketData.role || ticketData.sop_rol || 'Usuario').trim() || 'Usuario';
    const whatsapp = String(ticketData.whatsapp || ticketData.sop_whatsapp || ticketData.phone || '').trim();
    const category = String(ticketData.category || ticketData.sop_categoria || 'hablar_asesor').trim() || 'hablar_asesor';
    const message = String(ticketData.message || ticketData.sop_mensaje || '').trim();
    const attachment = this._normalizeSupportAttachment(ticketData.attachment || ticketData.sop_archivo || null);

    if (!name || !message) {
      throw new Error('Faltan campos obligatorios (nombre completo y mensaje de soporte).');
    }

    const newTicket = {
      id: ticketData.id || ('ticket_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)),
      name,
      document_number: documentNumber,
      role,
      whatsapp: whatsapp || null,
      category,
      message,
      attachment: attachment || null,
      status: 'Pendiente',
      created_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from(this.SUPPORT_TICKETS_TABLE)
      .insert([newTicket]);

    if (!error) {
      console.log('✅ [Soporte BulaPay] Mensaje guardado en Supabase (support_tickets):', newTicket.id);
      return this._normalizeSupportTicketRow(newTicket);
    }

    if (this._isMissingSupportTicketsTableError(error)) {
      console.warn('⚠️ [Soporte BulaPay] Tabla public.support_tickets no existe aún en Supabase; guardando en bulapay_notificaciones...');
      const notifPayload = this._buildSupportNotificationPayload(newTicket);
      const { data: insertedRows, error: fbError } = await supabase
        .from('bulapay_notificaciones')
        .insert([notifPayload])
        .select('id, titulo, mensaje, categoria, username, created_at');

      if (!fbError) {
        const insertedRow = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows;
        const parsed = insertedRow ? this._parseSupportNotificationRow(insertedRow) : this._normalizeSupportTicketRow(newTicket);
        console.log('✅ [Soporte BulaPay] Mensaje guardado en Supabase (bulapay_notificaciones):', parsed && parsed.id);
        return parsed;
      }

      console.error('❌ [Soporte BulaPay] Error al insertar soporte en bulapay_notificaciones:', fbError);
      const fbDetail = [fbError.message, fbError.details, fbError.hint].filter(Boolean).join(' | ');
      const wrappedFbError = new Error(
        `Error de Supabase (${fbError.code || 'INSERT_ERROR'}): ${fbDetail || 'No se pudo guardar el mensaje de soporte.'}`
      );
      wrappedFbError.code = fbError.code;
      wrappedFbError.supabaseError = fbError;
      throw wrappedFbError;
    }

    console.error('❌ [Soporte BulaPay] Error al insertar en Supabase (support_tickets):', error);
    const errDetail = [error.message, error.details, error.hint].filter(Boolean).join(' | ');
    const wrappedError = new Error(
      `Error de Supabase (${error.code || 'INSERT_ERROR'}): ${errDetail || 'No se pudo guardar el mensaje de soporte.'}`
    );
    wrappedError.code = error.code;
    wrappedError.supabaseError = error;
    throw wrappedError;
  },

  async getSupportTickets() {
    const supabase = await initSupabase();
    if (!supabase) {
      throw new Error('No se pudo conectar con Supabase para consultar los mensajes de soporte.');
    }

    const [primaryRes, fallbackRes] = await Promise.all([
      supabase
        .from(this.SUPPORT_TICKETS_TABLE)
        .select('id, name, document_number, role, whatsapp, category, message, attachment, status, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('bulapay_notificaciones')
        .select('id, titulo, mensaje, categoria, username, created_at')
        .eq('categoria', this.SUPPORT_NOTIF_CATEGORY)
        .order('created_at', { ascending: false })
    ]);

    const primaryMissing = primaryRes && primaryRes.error && this._isMissingSupportTicketsTableError(primaryRes.error);

    if (primaryRes && primaryRes.error && !primaryMissing) {
      const error = primaryRes.error;
      console.error('❌ [Soporte BulaPay] Error leyendo support_tickets en Supabase:', error);
      const errDetail = [error.message, error.details, error.hint].filter(Boolean).join(' | ');
      const wrappedError = new Error(
        `Error de Supabase (${error.code || 'SELECT_ERROR'}): ${errDetail || 'No se pudieron cargar los mensajes de soporte.'}`
      );
      wrappedError.code = error.code;
      wrappedError.supabaseError = error;
      throw wrappedError;
    }

    if (primaryMissing && fallbackRes && fallbackRes.error) {
      const error = fallbackRes.error;
      console.error('❌ [Soporte BulaPay] Error leyendo mensajes de soporte en bulapay_notificaciones:', error);
      const errDetail = [error.message, error.details, error.hint].filter(Boolean).join(' | ');
      const wrappedError = new Error(
        `Error de Supabase (${error.code || 'SELECT_ERROR'}): ${errDetail || 'No se pudieron cargar los mensajes de soporte.'}`
      );
      wrappedError.code = error.code;
      wrappedError.supabaseError = error;
      throw wrappedError;
    }

    const combined = [];
    const seenKeys = new Set();

    const primaryRows = (primaryRes && !primaryRes.error && Array.isArray(primaryRes.data)) ? primaryRes.data : [];
    primaryRows.forEach(row => {
      const norm = this._normalizeSupportTicketRow(row);
      if (!norm) return;
      combined.push(norm);
      if (norm.id) seenKeys.add(norm.id);
    });

    const fallbackRows = (fallbackRes && !fallbackRes.error && Array.isArray(fallbackRes.data)) ? fallbackRes.data : [];
    fallbackRows.forEach(row => {
      const norm = this._parseSupportNotificationRow(row);
      if (!norm) return;
      if (norm.clientTicketId && seenKeys.has(norm.clientTicketId)) return;
      if (norm.id && seenKeys.has(norm.id)) return;
      combined.push(norm);
      if (norm.id) seenKeys.add(norm.id);
    });

    combined.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    return combined;
  },

  async _updateFallbackSupportTicketStatus(rawNotifId, newStatus) {
    const supabase = await initSupabase();
    const cleanId = String(rawNotifId || '').replace(/^bn_/, '').trim();
    if (!cleanId) {
      throw new Error('ID de mensaje inválido para actualizar.');
    }

    const { data: existingRow, error: readErr } = await supabase
      .from('bulapay_notificaciones')
      .select('id, titulo, mensaje, categoria, username, created_at')
      .eq('id', cleanId)
      .maybeSingle();

    if (readErr || !existingRow) {
      const err = readErr || new Error('No se encontró el mensaje de soporte en Supabase.');
      const errDetail = [err.message, err.details, err.hint].filter(Boolean).join(' | ');
      throw new Error(`Error de Supabase (${err.code || 'UPDATE_ERROR'}): ${errDetail}`);
    }

    const parsed = this._parseSupportNotificationRow(existingRow) || {};
    const updatedPayload = this._buildSupportNotificationPayload({
      ...parsed,
      status: newStatus
    });

    const { error: updErr } = await supabase
      .from('bulapay_notificaciones')
      .update({
        titulo: updatedPayload.titulo,
        mensaje: updatedPayload.mensaje
      })
      .eq('id', cleanId);

    if (updErr) {
      const errDetail = [updErr.message, updErr.details, updErr.hint].filter(Boolean).join(' | ');
      throw new Error(`Error de Supabase (${updErr.code || 'UPDATE_ERROR'}): ${errDetail}`);
    }

    return true;
  },

  async updateSupportTicketStatus(ticketId, newStatus) {
    const supabase = await initSupabase();
    if (!supabase) {
      throw new Error('No se pudo conectar con Supabase para actualizar el estado del mensaje.');
    }

    const idStr = String(ticketId || '').trim();
    if (idStr.startsWith('bn_')) {
      return await this._updateFallbackSupportTicketStatus(idStr, newStatus);
    }

    const { data, error } = await supabase
      .from(this.SUPPORT_TICKETS_TABLE)
      .update({ status: newStatus })
      .eq('id', idStr)
      .select('id');

    if (error) {
      if (this._isMissingSupportTicketsTableError(error)) {
        return await this._updateFallbackSupportTicketStatus(idStr, newStatus);
      }
      console.error('❌ [Soporte BulaPay] Error actualizando estado en support_tickets:', error);
      const errDetail = [error.message, error.details, error.hint].filter(Boolean).join(' | ');
      const wrappedError = new Error(
        `Error de Supabase (${error.code || 'UPDATE_ERROR'}): ${errDetail || 'No se pudo actualizar el estado.'}`
      );
      wrappedError.code = error.code;
      wrappedError.supabaseError = error;
      throw wrappedError;
    }

    if (!Array.isArray(data) || data.length === 0) {
      return await this._updateFallbackSupportTicketStatus(idStr, newStatus);
    }

    return true;
  },

  async deleteSupportTicket(ticketId) {
    const supabase = await initSupabase();
    if (!supabase) {
      throw new Error('No se pudo conectar con Supabase para eliminar el mensaje.');
    }

    const idStr = String(ticketId || '').trim();
    if (idStr.startsWith('bn_')) {
      const rawNotifId = idStr.slice(3);
      const { error: fbErr } = await supabase
        .from('bulapay_notificaciones')
        .delete()
        .eq('id', rawNotifId)
        .eq('categoria', this.SUPPORT_NOTIF_CATEGORY);

      if (fbErr) {
        console.error('❌ [Soporte BulaPay] Error eliminando ticket en bulapay_notificaciones:', fbErr);
        const errDetail = [fbErr.message, fbErr.details, fbErr.hint].filter(Boolean).join(' | ');
        throw new Error(`Error de Supabase (${fbErr.code || 'DELETE_ERROR'}): ${errDetail || 'No se pudo eliminar el registro.'}`);
      }
      return true;
    }

    const { error } = await supabase
      .from(this.SUPPORT_TICKETS_TABLE)
      .delete()
      .eq('id', idStr);

    if (error) {
      if (this._isMissingSupportTicketsTableError(error)) {
        const { error: fbErr } = await supabase
          .from('bulapay_notificaciones')
          .delete()
          .eq('id', idStr)
          .eq('categoria', this.SUPPORT_NOTIF_CATEGORY);
        if (fbErr) {
          const errDetail = [fbErr.message, fbErr.details, fbErr.hint].filter(Boolean).join(' | ');
          throw new Error(`Error de Supabase (${fbErr.code || 'DELETE_ERROR'}): ${errDetail || 'No se pudo eliminar el registro.'}`);
        }
        return true;
      }
      console.error('❌ [Soporte BulaPay] Error eliminando ticket en support_tickets:', error);
      const errDetail = [error.message, error.details, error.hint].filter(Boolean).join(' | ');
      const wrappedError = new Error(
        `Error de Supabase (${error.code || 'DELETE_ERROR'}): ${errDetail || 'No se pudo eliminar el registro.'}`
      );
      wrappedError.code = error.code;
      wrappedError.supabaseError = error;
      throw wrappedError;
    }

    return true;
  },



  // Restablecimiento Directo de Contraseña por Cédula / Usuario en el Modal de Soporte
  async resetUserPasswordDirectly(identifier, newPassword) {
    if (!identifier || !newPassword) {
      return { success: false, message: 'Faltan datos obligatorios.' };
    }
    const cleanId = String(identifier).trim();
    let updated = false;

    // 1. Actualizar en Supabase
    try {
      const supabase = await initSupabase();
      if (supabase) {
        // Actualizar por cédula o usuario en la tabla users
        const { error } = await supabase
          .from('users')
          .update({ password: newPassword })
          .or(`documentNumber.eq.${cleanId},username.eq.${cleanId}`);

        if (!error) {
          updated = true;
          console.log(`✅ Contraseña actualizada en Supabase para cédula/usuario: ${cleanId}`);
        } else {
          console.warn("Fallo actualización directa en Supabase por OR:", error);
          await supabase.from('users').update({ password: newPassword }).eq('documentNumber', cleanId);
          await supabase.from('users').update({ password: newPassword }).eq('username', cleanId);
          updated = true;
        }
      }
    } catch(err) {
      console.warn("Error intentando actualizar contraseña en Supabase:", err);
    }

    // 2. Actualizar en localStorage fallback
    try {
      const keys = ['bulapay_users', 'users', 'bulapay_users'];
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const users = JSON.parse(raw);
          let matchFound = false;
          users.forEach(u => {
            if (
              String(u.documentNumber) === cleanId ||
              String(u.username).toLowerCase() === cleanId.toLowerCase() ||
              (u.name && String(u.name).toLowerCase() === cleanId.toLowerCase())
            ) {
              u.password = newPassword;
              matchFound = true;
            }
          });
          if (matchFound) {
            localStorage.setItem(k, JSON.stringify(users));
            updated = true;
          }
        }
      }
    } catch(e) {}

    return { success: true, message: 'Contraseña actualizada correctamente.' };
  },

  async saveAnnouncement(ad) {
    if (!ad) return { success: false, error: 'Sin datos de anuncio' };
    const normalized = {
      id: String(ad.id || 'ad_' + Date.now()),
      categoria: ad.categoria || ad.category || 'Comercial',
      fecha_inicio: ad.fecha_inicio || ad.start_date || '',
      fecha_fin: ad.fecha_fin || ad.end_date || '',
      hora_inicio: ad.hora_inicio || ad.start_time || '00:00',
      hora_fin: ad.hora_fin || ad.end_time || '23:59',
      detonante_general: Boolean(ad.detonante_general ?? ad.trigger_navigation ?? false),
      detonante_cliente: Boolean(ad.detonante_cliente ?? ad.trigger_client_search ?? false),
      descripcion: ad.descripcion || ad.title_description || ad.mensaje || '',
      multimedia_url: ad.multimedia_url || ad.media_url || ad.imagen || '',
      impresiones: parseInt(ad.impresiones || ad.impressions || 0, 10) || 0,
      clics: parseInt(ad.clics || ad.clicks || 0, 10) || 0,
      active: ad.active !== false && ad.active !== 'false'
    };

    try {
      const supabase = await initSupabase();
      if (!supabase) {
        throw new Error("No se pudo conectar con Supabase Cloud.");
      }

      const { data, error, status } = await supabase
        .from('bulapay_anuncios')
        .upsert([normalized])
        .select();

      if (error || (status !== 200 && status !== 201)) {
        console.error("❌ Error Supabase al guardar anuncio:", error || `Status ${status}`);
        return { success: false, error, status };
      }

      return { success: true, data, status };
    } catch(e) {
      console.error("Excepción en saveAnnouncement:", e);
      return { success: false, error: e };
    }
  },

  async getAnnouncements() {
    try {
      const supabase = await initSupabase();
      if (supabase) {
        let { data, error } = await supabase
          .from('bulapay_anuncios')
          .select('*')
          .order('fecha_inicio', { ascending: false });

        if (error) {
          console.warn("⚠️ Error consultando bulapay_anuncios ordenado por fecha_inicio, reintentando por id:", error);
          const fallback = await supabase
            .from('bulapay_anuncios')
            .select('*')
            .order('id', { ascending: false });
          if (!fallback.error && Array.isArray(fallback.data)) {
            data = fallback.data;
            error = null;
          } else {
            const raw = await supabase.from('bulapay_anuncios').select('*');
            if (!raw.error && Array.isArray(raw.data)) {
              data = raw.data;
              error = null;
            }
          }
        }

        if (!error && Array.isArray(data)) {
          return data.map(item => ({
            id: String(item.id || Date.now()),
            categoria: item.categoria || 'Comercial',
            category: item.categoria || 'Comercial',
            fecha_inicio: item.fecha_inicio || '',
            start_date: item.fecha_inicio || '',
            fecha_fin: item.fecha_fin || '',
            end_date: item.fecha_fin || '',
            hora_inicio: item.hora_inicio || '00:00',
            start_time: item.hora_inicio || '00:00',
            hora_fin: item.hora_fin || '23:59',
            end_time: item.hora_fin || '23:59',
            detonante_general: Boolean(item.detonante_general),
            trigger_navigation: Boolean(item.detonante_general),
            detonante_cliente: Boolean(item.detonante_cliente),
            trigger_client_search: Boolean(item.detonante_cliente),
            descripcion: item.descripcion || '',
            title_description: item.descripcion || '',
            multimedia_url: item.multimedia_url || '',
            media_url: item.multimedia_url || '',
            impresiones: parseInt(item.impresiones || 0, 10) || 0,
            impressions: parseInt(item.impresiones || 0, 10) || 0,
            clics: parseInt(item.clics || 0, 10) || 0,
            clicks: parseInt(item.clics || 0, 10) || 0,
            active: item.active !== false && item.active !== 'false',
            created_at: item.created_at || item.fecha_inicio || new Date().toISOString()
          }));
        }
      }
    } catch(topErr) {
      console.warn("Excepción al consultar bulapay_anuncios:", topErr);
    }
    return [];
  },

  async incrementAdImpression(adId) {
    if (!adId) return;
    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data } = await supabase.from('bulapay_anuncios').select('impresiones').eq('id', adId).maybeSingle();
        const current = (data && data.impresiones) || 0;
        const nextVal = Number(current) + 1;
        await supabase.from('bulapay_anuncios').update({ impresiones: nextVal }).eq('id', adId);
        window.dispatchEvent(new CustomEvent('credi_ad_metrics_updated', { detail: { adId, impresiones: nextVal } }));
      }
    } catch(e) {
      console.warn("Error incrementando impresión en Supabase:", e);
    }
  },

  async incrementAdClick(adId) {
    if (!adId) return;
    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data } = await supabase.from('bulapay_anuncios').select('clics').eq('id', adId).maybeSingle();
        const current = (data && data.clics) || 0;
        const nextVal = Number(current) + 1;
        await supabase.from('bulapay_anuncios').update({ clics: nextVal }).eq('id', adId);
        window.dispatchEvent(new CustomEvent('credi_ad_metrics_updated', { detail: { adId, clics: nextVal } }));
      }
    } catch(e) {
      console.warn("Error incrementando clic en Supabase:", e);
    }
  },

  // -------------------------------------------------------------
  // MÓDULO DE CUENTAS DE RECAUDO (bulapay_cuentas)
  // -------------------------------------------------------------
  async getCuentas() {
    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data, error } = await supabase
          .from('bulapay_cuentas')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          return data;
        }
      }
    } catch(e) {
      console.warn("Error consultando bulapay_cuentas en Supabase:", e);
    }
    try {
      const raw = localStorage.getItem('bulapay_cuentas');
      return raw ? JSON.parse(raw) : [];
    } catch(e) {
      return [];
    }
  },

  async saveCuenta(cuentaData) {
    if (!cuentaData) return { success: false, error: 'Sin datos' };
    const normalized = {
      id: String(cuentaData.id || 'cta_' + Date.now()),
      banco: String(cuentaData.banco || '').trim(),
      tipo_cuenta: String(cuentaData.tipo_cuenta || 'Ahorros').trim(),
      numero_cuenta: String(cuentaData.numero_cuenta || '').trim(),
      titular: String(cuentaData.titular || '').trim(),
      created_at: new Date().toISOString()
    };

    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data, error } = await supabase
          .from('bulapay_cuentas')
          .upsert([normalized])
          .select();

        if (error) {
          console.error("❌ Error de inserción en bulapay_cuentas:", error);
          return { success: false, error };
        }
        
        let local = [];
        try {
          const raw = localStorage.getItem('bulapay_cuentas');
          local = raw ? JSON.parse(raw) : [];
        } catch(e) {}
        local = local.filter(c => c.id !== normalized.id);
        local.unshift(normalized);
        localStorage.setItem('bulapay_cuentas', JSON.stringify(local));

        return { success: true, data };
      }
    } catch(e) {
      console.error("Excepción en saveCuenta:", e);
    }

    try {
      let local = [];
      const raw = localStorage.getItem('bulapay_cuentas');
      local = raw ? JSON.parse(raw) : [];
      local = local.filter(c => c.id !== normalized.id);
      local.unshift(normalized);
      localStorage.setItem('bulapay_cuentas', JSON.stringify(local));
      return { success: true, data: [normalized] };
    } catch(e) {
      return { success: false, error: e };
    }
  },

  async deleteCuenta(cuentaId) {
    if (!cuentaId) return false;
    try {
      const supabase = await initSupabase();
      if (supabase) {
        await supabase.from('bulapay_cuentas').delete().eq('id', cuentaId);
      }
    } catch(e) {
      console.warn("Error eliminando cuenta en Supabase:", e);
    }

    try {
      const raw = localStorage.getItem('bulapay_cuentas');
      let local = raw ? JSON.parse(raw) : [];
      local = local.filter(c => String(c.id) !== String(cuentaId));
      localStorage.setItem('bulapay_cuentas', JSON.stringify(local));
      return true;
    } catch(e) {
      return false;
    }
  },

  async getWhatsAppRecaudo() {
    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data, error } = await supabase
          .from('bulapay_config')
          .select('valor')
          .eq('clave', 'whatsapp_recaudo')
          .maybeSingle();

        if (!error && data && data.valor) {
          return String(data.valor).trim();
        }
      }
    } catch(e) {
      console.warn("Error leyendo whatsapp_recaudo de Supabase:", e);
    }

    try {
      const localNum = localStorage.getItem('bulapay_whatsapp_recaudo');
      if (localNum) return String(localNum).trim();
    } catch(e) {}

    return '3044191522';
  },

  async saveWhatsAppRecaudo(numero) {
    if (!numero) return { success: false, error: 'Número no válido' };
    const cleanNum = String(numero).replace(/\D/g, '').trim();
    if (!cleanNum) return { success: false, error: 'Número vacío' };

    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { error } = await supabase
          .from('bulapay_config')
          .upsert([{ clave: 'whatsapp_recaudo', valor: cleanNum, updated_at: new Date().toISOString() }]);

        if (error) {
          console.error("❌ Error guardando whatsapp_recaudo en Supabase:", error);
        }
      }
    } catch(e) {
      console.error("Excepción guardando whatsapp_recaudo:", e);
    }

    try {
      localStorage.setItem('bulapay_whatsapp_recaudo', cleanNum);
    } catch(e) {}

    return { success: true, valor: cleanNum };
  },

  async showCuentasRecaudoModal() {
    const user = this.getCurrentUser();
    if (window.BulaPayCheckout && typeof window.BulaPayCheckout.iniciarPagoSuscripcion === 'function') {
      await window.BulaPayCheckout.iniciarPagoSuscripcion(user);
      return;
    }

    let waNumber = '3044191522';
    try {
      waNumber = await this.getWhatsAppRecaudo();
    } catch(e) {}

    let digitsOnly = String(waNumber || '3044191522').replace(/\D/g, '');
    if (digitsOnly.length === 10) digitsOnly = '57' + digitsOnly;
    const baseFee = this.getSubscriptionBaseFee(user);
    const feeFormatted = `$${Number(baseFee).toLocaleString('es-CO')} COP`;
    const waMsg = encodeURIComponent(`Hola, requiero asistencia para renovar mi mensualidad en BulaPay (${feeFormatted})`);
    const waUrl = `https://wa.me/${digitsOnly}?text=${waMsg}`;
    window.open(waUrl, '_blank');
  },

  // -------------------------------------------------------------
  // MÓDULO DE GESTIÓN DE CICLOS DE SUSCRIPCIÓN (30 DÍAS)
  // -------------------------------------------------------------
  getSubscriptionBaseFee(userObj, supUser = null) {
    const target = supUser || userObj;
    const roleLower = String((target && target.role) || '').toLowerCase().trim();
    const isSupervisorRole = Boolean(
      roleLower.includes('supervisor') ||
      roleLower.includes('administrador')
    );
    return isSupervisorRole ? 100000 : 50000;
  },

  async renovarCicloManual(usernameTarget, options = {}) {
    if (!usernameTarget) return { success: false, error: 'Usuario no especificado' };
    try {
      const cleanUsername = String(usernameTarget).trim();
      const supabase = await initSupabase();

      // 1. Obtener datos actualizados del usuario en Supabase (evitando caché desfasado)
      let userObj = null;
      if (supabase) {
        const { data: uData } = await supabase
          .from('users')
          .select('*')
          .ilike('username', cleanUsername);
        if (uData && uData.length > 0) {
          userObj = uData[0];
        }
      }

      if (!userObj) {
        userObj = await this.getUserByUsername(cleanUsername);
      }

      if (!userObj) {
        return { success: false, error: 'Usuario no encontrado en la base de datos' };
      }

      const rawCustomMonto = (typeof options === 'number')
        ? options
        : (options && options.monto !== undefined && options.monto !== null ? options.monto : null);
      const parsedCustomMonto = (rawCustomMonto !== null && rawCustomMonto !== '' && !isNaN(Number(rawCustomMonto)))
        ? Math.max(0, Math.round(Number(rawCustomMonto)))
        : null;
      const montoFinal = parsedCustomMonto !== null
        ? parsedCustomMonto
        : this.getSubscriptionBaseFee(userObj);

      // 2. Consultar historial existente en Supabase para determinar con certeza el número del ciclo a cerrar
      let historialExistente = [];
      if (supabase) {
        const { data: histData } = await supabase
          .from('historial_suscripciones')
          .select('*')
          .ilike('username', cleanUsername)
          .order('ciclo_numero', { ascending: false });

        if (histData && Array.isArray(histData)) {
          historialExistente = histData;
        }
      }

      let cicloActual = Number(userObj.ciclo_actual || 1);
      
      // Si el historial ya cuenta con registros, calcular cicloActual según el último ciclo pagado
      if (historialExistente.length > 0) {
        const maxCicloHistorial = Math.max(...historialExistente.map(h => Number(h.ciclo_numero || 1)));
        if (maxCicloHistorial >= cicloActual) {
          cicloActual = maxCicloHistorial;
        }
      }

      const fechaPago = new Date();
      const hoyIso = fechaPago.toISOString();
      const hoyFechaStr = hoyIso.split('T')[0];
      const anio = fechaPago.getFullYear();
      const nombreCiclo = `Ciclo ${cicloActual} - ${anio}`;

      // 3. REINICIAR TIEMPO:
      // start_date (fecha_inicio_ciclo) = HOY
      // end_date (fecha_corte / fecha_vencimiento) = HOY + 30 DÍAS
      const nuevaFechaCorteDate = new Date(fechaPago.getTime() + (30 * 24 * 60 * 60 * 1000));
      const yyyy = nuevaFechaCorteDate.getFullYear();
      const mm = String(nuevaFechaCorteDate.getMonth() + 1).padStart(2, '0');
      const dd = String(nuevaFechaCorteDate.getDate()).padStart(2, '0');
      const nuevaFechaCorteStr = `${yyyy}-${mm}-${dd}`;
      const nuevaFechaCorteIso = nuevaFechaCorteDate.toISOString();

      const fechaInicioCiclo = userObj.fecha_inicio_ciclo || userObj.subscription_start_date || hoyIso;
      const adminUser = this.getCurrentUser();
      const registradoPor = adminUser ? (adminUser.username || adminUser.name || 'Superadmin') : 'Superadmin';

      // 4. HISTORIAL: Guardar ciclo que finaliza como "Pagado" con el monto real cobrado
      const historyPayload = {
        username: userObj.username,
        ciclo_numero: cicloActual,
        anio: anio,
        nombre_ciclo: nombreCiclo,
        monto: montoFinal,
        estado: 'Pagado',
        fecha_inicio: fechaInicioCiclo,
        fecha_vencimiento: userObj.fecha_corte || userObj.fecha_vencimiento || hoyFechaStr,
        fecha_pago: hoyIso,
        metodo_pago: 'Manual (Superadmin)',
        registrado_por: registradoPor,
        created_at: hoyIso
      };

      if (supabase) {
        // Evitar duplicar el mismo número de ciclo en historial_suscripciones
        const yaExisteEnHist = historialExistente.some(h => Number(h.ciclo_numero) === cicloActual);
        if (!yaExisteEnHist) {
          const { error: histError } = await supabase
            .from('historial_suscripciones')
            .insert([historyPayload]);

          if (histError) {
            console.warn("⚠️ Advertencia insertando historial_suscripciones en Supabase:", histError);
          }
        }
      }

      // Guardar copia local en localStorage
      try {
        const localHistKey = `bulapay_historial_ciclos_${userObj.username}`;
        const rawLocalHist = localStorage.getItem(localHistKey);
        let listHist = rawLocalHist ? JSON.parse(rawLocalHist) : [];
        if (!listHist.some(h => Number(h.ciclo_numero) === cicloActual)) {
          listHist.unshift(historyPayload);
          localStorage.setItem(localHistKey, JSON.stringify(listHist));
        }
      } catch(e) {}

      // 5. AVANZAR EL CICLO (+1), REINICIAR DÍAS A 30, LIMPIAR DESCUENTO UTILIZADO Y DESBLOQUEAR LA CUENTA COMPLETAMENTE
      const siguienteCiclo = cicloActual + 1;
      const prevFirstQuotaPct = Math.max(0, Number(userObj.descuento_primera_cuota_pct || 0));
      const prevAccumPct = Math.max(0, Number(userObj.descuento_acumulado_pct || 0));
      const usedFromFirstQuota = Math.min(100, prevFirstQuotaPct);
      const remainingCycleCap = Math.max(0, 100 - usedFromFirstQuota);
      const usedFromAccum = Math.min(remainingCycleCap, prevAccumPct);
      const nextAccumPct = Math.max(0, prevAccumPct - usedFromAccum);

      const userUpdates = {
        ciclo_actual: siguienteCiclo,
        fecha_inicio_ciclo: hoyIso,
        fecha_corte: nuevaFechaCorteStr,
        fecha_vencimiento: nuevaFechaCorteIso,
        bloqueado_por_mora: false,
        estado_suscripcion: 'activa',
        descuento_primera_cuota_pct: 0,
        descuento_acumulado_pct: nextAccumPct
      };

      if (supabase) {
        let { error: userUpdError } = await supabase
          .from('users')
          .update(userUpdates)
          .ilike('username', userObj.username);

        if (userUpdError && String(userUpdError.message || '').toLowerCase().includes('descuento_primera_cuota_pct')) {
          const { descuento_primera_cuota_pct, ...fallbackUpdates } = userUpdates;
          const retryRes = await supabase
            .from('users')
            .update(fallbackUpdates)
            .ilike('username', userObj.username);
          userUpdError = retryRes.error;
        }

        if (userUpdError) {
          console.error("❌ Error actualizando usuario en Supabase:", userUpdError);
        }
      }

      // Actualizar objeto en memoria y caché local
      Object.assign(userObj, userUpdates);
      try {
        let localUsers = this.getUsersFromLocalStorage();
        const idx = localUsers.findIndex(u => String(u.username).toLowerCase() === String(userObj.username).toLowerCase());
        if (idx >= 0) {
          Object.assign(localUsers[idx], userUpdates);
          this.saveUsersToLocalStorage(localUsers);
        }
      } catch(e) {}

      // Limpiar caché global de usuarios
      this.cachedUsers = null;

      // 6. LÓGICA EN CADENA (CASCADE UPDATE):
      // Sincronizar automáticamente la misma vigencia a todos los agentes de ruta de este supervisor
      let updatedAgentsCount = 0;
      try {
        const isSupervisor = Boolean(
          userObj && (
            userObj.role === 'Usuario Supervisor' ||
            userObj.role === 'Supervisor' ||
            userObj.role === 'Administrador' ||
            userObj.role === 'Administrador de Rutas' ||
            userObj.role === 'Comercio Independiente' ||
            userObj.role === 'Otros (Comercios, Compraventas, Mercados)' ||
            String(userObj.username).toLowerCase() === 'erick26' ||
            String(userObj.documentNumber || '').trim() === '1121338578' ||
            String(userObj.username).toLowerCase() === 'admin' ||
            (userObj.role && String(userObj.role).toLowerCase().includes('supervisor'))
          )
        );
        if (isSupervisor) {
          console.log(`🔗 [renovarCicloManual] Propagando vigencia a agentes del supervisor "${userObj.username}"...`);
          const cascRes = await this.cascadeSupervisorVigencia(userObj, nuevaFechaCorteIso, nuevaFechaCorteStr, {
            ciclo_actual: siguienteCiclo,
            fecha_inicio_ciclo: hoyIso,
            bloqueado_por_mora: false,
            estado_suscripcion: 'activa'
          });
          updatedAgentsCount = cascRes?.count || 0;
        }
      } catch (cascErr) {
        console.error("⚠️ Error propagando vigencia en cadena a agentes de ruta:", cascErr);
      }

      return {
        success: true,
        cicloCerrado: nombreCiclo,
        nuevoCiclo: siguienteCiclo,
        monto: montoFinal,
        nuevaFechaCorteStr: nuevaFechaCorteStr,
        nuevaFechaCorteIso: nuevaFechaCorteIso,
        updatedAgentsCount: updatedAgentsCount,
        user: userObj
      };
    } catch(err) {
      console.error("Excepción en renovarCicloManual:", err);
      return { success: false, error: err.message || String(err) };
    }
  },

  /**
   * Sincronización en cadena (Cascade Update) de Vigencia Supervisor -> Agentes de Ruta
   * Actualiza a todos los usuarios con rol Agente de Ruta cuyo supervisor_id coincida con este supervisor
   */
  async cascadeSupervisorVigencia(supervisorIdOrUser, fechaVencimiento, fechaCorte, extraFields = {}) {
    try {
      const supabase = await initSupabase();
      let supUser = (typeof supervisorIdOrUser === 'object' && supervisorIdOrUser !== null)
        ? supervisorIdOrUser
        : await this.getUserByUsername(supervisorIdOrUser);

      if (!supUser) {
        console.warn('⚠️ [cascadeSupervisorVigencia] No se pudo encontrar el supervisor:', supervisorIdOrUser);
        return { success: false, count: 0 };
      }

      const supUsername = String(supUser.username || '').trim();
      const supDoc = supUser.documentNumber ? String(supUser.documentNumber).trim() : null;
      const supId = supUser.id ? String(supUser.id).trim() : null;

      // Normalizar fechas idénticas
      let targetVencimientoIso = fechaVencimiento;
      let targetCorteStr = fechaCorte;

      if (targetVencimientoIso && !targetCorteStr) {
        targetCorteStr = String(targetVencimientoIso).split('T')[0];
      } else if (targetCorteStr && !targetVencimientoIso) {
        targetVencimientoIso = targetCorteStr.includes('T') ? targetCorteStr : `${targetCorteStr}T23:59:59.999Z`;
      }

      if (!targetVencimientoIso && !targetCorteStr) {
        const ahora = new Date();
        const d = new Date(ahora.getTime() + (30 * 24 * 60 * 60 * 1000));
        targetVencimientoIso = d.toISOString();
        targetCorteStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }

      const agentUpdates = {
        fecha_vencimiento: targetVencimientoIso,
        fecha_corte: targetCorteStr,
        bloqueado_por_mora: extraFields.bloqueado_por_mora !== undefined ? extraFields.bloqueado_por_mora : (supUser.bloqueado_por_mora === true),
        estado_suscripcion: extraFields.estado_suscripcion || supUser.estado_suscripcion || 'activa',
        ciclo_actual: extraFields.ciclo_actual || supUser.ciclo_actual || 1,
        supervisor_id: supUsername,
        supervisor: supUsername,
        updated_at: new Date().toISOString()
      };

      if (extraFields.fecha_inicio_ciclo || supUser.fecha_inicio_ciclo) {
        agentUpdates.fecha_inicio_ciclo = extraFields.fecha_inicio_ciclo || supUser.fecha_inicio_ciclo;
      }

      console.log(`🔗 [cascadeSupervisorVigencia] Ejecutando UPDATE automático a agentes de ruta del supervisor "${supUsername}":`, agentUpdates);

      let totalUpdated = 0;
      const idFilters = [supUsername];
      if (supDoc && supDoc !== supUsername) idFilters.push(supDoc);
      if (supId && supId !== supUsername) idFilters.push(supId);

      if (supabase) {
        try {
          // Consultar agentes y rutas asignadas en Supabase
          let routeAgentNames = [];
          try {
            const orRoutes = idFilters.map(val => `supervisor_id.eq."${val}"`).join(',');
            const { data: routesData } = await supabase.from('routes').select('agentUsername, agent_id').or(orRoutes);
            if (Array.isArray(routesData)) {
              routesData.forEach(r => {
                if (r.agentUsername) routeAgentNames.push(String(r.agentUsername).toLowerCase());
                if (r.agent_id) routeAgentNames.push(String(r.agent_id).toLowerCase());
              });
            }
          } catch(eR) {}

          const { data: allDbUsers, error: selectErr } = await supabase
            .from('users')
            .select('*');

          const isErickSup = idFilters.some(v => ['erick26', '1121338578', 'admin'].includes(String(v).toLowerCase()));

          if (!selectErr && Array.isArray(allDbUsers)) {
            const matchedAgents = allDbUsers.filter(a => {
              if (!a || !a.username) return false;
              const aUser = String(a.username).toLowerCase();
              if (idFilters.some(val => String(val).toLowerCase() === aUser)) return false;

              const aRole = String(a.role || '').toLowerCase();
              const aSupId = String(a.supervisor_id || '').toLowerCase();
              const aSup = String(a.supervisor || '').toLowerCase();
              const directMatch = idFilters.some(val => {
                const vLow = String(val).toLowerCase();
                return aSupId === vLow || aSup === vLow;
              });
              const routeMatch = routeAgentNames.includes(aUser);
              const systemMatch = isErickSup && ['carlos26', 'cesar26', 'jesus26'].includes(aUser);
              const isAgentRole = !aRole || aRole === 'agente de ruta' || aRole === 'agent' || aRole === 'agente' || aRole === 'cobrador';

              return (directMatch || routeMatch || systemMatch) && (isAgentRole || directMatch || routeMatch);
            });

            for (const ag of matchedAgents) {
              const { error: updErr } = await supabase
                .from('users')
                .update(agentUpdates)
                .eq('username', ag.username);

              if (!updErr) {
                totalUpdated++;
              } else {
                console.warn(`⚠️ Error actualizando agente ${ag.username}:`, updErr);
              }
            }
            console.log(`✅ [cascadeSupervisorVigencia] ${totalUpdated} agentes de ruta actualizados con éxito en Supabase.`);
          } else {
            // Intento directo con .or()
            const orClauses = idFilters.map(val => `supervisor_id.eq."${val}",supervisor.eq."${val}"`).join(',');
            const { data: updatedBatch, error: batchErr } = await supabase
              .from('users')
              .update(agentUpdates)
              .or(orClauses)
              .select();

            if (!batchErr && updatedBatch) {
              totalUpdated = updatedBatch.length;
            }
          }
        } catch (eSup) {
          console.warn("⚠️ Aviso ejecutando cascade update en Supabase:", eSup);
        }
      }

      // Actualizar en todas las copias locales de localStorage
      try {
        const localUsers = this.getUsersFromLocalStorage();
        if (Array.isArray(localUsers)) {
          let localModified = false;
          const isErickSup = idFilters.some(v => ['erick26', '1121338578', 'admin'].includes(String(v).toLowerCase()));
          localUsers.forEach(u => {
            const roleLow = String(u.role || '').toLowerCase();
            const isAgent = (roleLow === 'agente de ruta' || roleLow === 'agent' || roleLow === 'agente' || roleLow === 'cobrador');
            const aUser = String(u.username || '').toLowerCase();
            const aSupId = String(u.supervisor_id || '').toLowerCase();
            const aSup = String(u.supervisor || '').toLowerCase();
            const matches = idFilters.some(val => {
              const vLow = String(val).toLowerCase();
              return aSupId === vLow || aSup === vLow;
            }) || (isErickSup && ['carlos26', 'cesar26', 'jesus26'].includes(aUser));
            if (isAgent && matches) {
              Object.assign(u, agentUpdates);
              localModified = true;
            }
          });
          if (localModified) {
            this.saveUsersToLocalStorage(localUsers);
          }
        }
      } catch(eLoc) {}

      // Sincronizar en sesión activa si el usuario logueado actualmente es un agente de este supervisor
      const currentUser = this.getCurrentUser();
      if (currentUser && (currentUser.role === 'Agente de Ruta' || currentUser.role === 'agent')) {
        const curSup = String(currentUser.supervisor_id || currentUser.supervisor || '').toLowerCase();
        const matchesCurrent = idFilters.some(val => curSup === String(val).toLowerCase());
        if (matchesCurrent) {
          Object.assign(currentUser, agentUpdates);
          this.setCurrentUser(currentUser);
          console.log('🔄 [cascadeSupervisorVigencia] Sesión activa del agente sincronizada en tiempo real.');
        }
      }

      // Invalidar caché
      this.cachedUsers = null;

      try {
        window.dispatchEvent(new CustomEvent('bulapay-vigencia-cascaded', {
          detail: {
            supervisor: supUsername,
            updates: agentUpdates,
            count: totalUpdated
          }
        }));
      } catch(eEv) {}

      return {
        success: true,
        count: totalUpdated,
        updates: agentUpdates
      };
    } catch (err) {
      console.error("❌ Error en cascadeSupervisorVigencia:", err);
      return { success: false, count: 0, error: err.message || String(err) };
    }
  },

  /**
   * Sincroniza la vigencia y estado de suscripción de un Agente de Ruta con su Supervisor.
   * Persiste la fecha de corte, vencimiento, ciclo y estado en Supabase y localmente.
   */
  async syncAgentVigenciaWithSupervisor(agentUsername, supervisorObjOrId) {
    if (!agentUsername) return { success: false, error: 'agentUsername requerido' };
    try {
      const cleanAgent = String(agentUsername).trim();
      let supUser = (typeof supervisorObjOrId === 'object' && supervisorObjOrId !== null)
        ? supervisorObjOrId
        : await this.getUserByUsername(supervisorObjOrId);

      if (!supUser) {
        console.warn('⚠️ [syncAgentVigenciaWithSupervisor] Supervisor no encontrado:', supervisorObjOrId);
        return { success: false, error: 'Supervisor no encontrado' };
      }

      const supDias = this.getDiasRestantes(supUser);
      const isSupActive = (supUser.bloqueado_por_mora !== true && supUser.bloqueado_por_mora !== 'true') &&
                          supDias.status !== 'suspendido' &&
                          supDias.dias > 0;

      const targetVencimientoIso = supUser.fecha_vencimiento || (supUser.fecha_corte ? (supUser.fecha_corte.includes('T') ? supUser.fecha_corte : `${supUser.fecha_corte}T23:59:59.999Z`) : new Date(Date.now() + 30 * 86400000).toISOString());
      const targetCorteStr = supUser.fecha_corte || (targetVencimientoIso.includes('T') ? targetVencimientoIso.split('T')[0] : targetVencimientoIso);

      const agentUpdates = {
        fecha_vencimiento: targetVencimientoIso,
        fecha_corte: targetCorteStr,
        bloqueado_por_mora: !isSupActive,
        estado_suscripcion: isSupActive ? (supUser.estado_suscripcion || 'activa') : 'suspendida',
        ciclo_actual: supUser.ciclo_actual || 1,
        fecha_inicio_ciclo: supUser.fecha_inicio_ciclo || new Date().toISOString(),
        supervisor_id: supUser.username,
        supervisor: supUser.username,
        updated_at: new Date().toISOString()
      };

      const supabase = await initSupabase();
      if (supabase) {
        await supabase
          .from('users')
          .update(agentUpdates)
          .eq('username', cleanAgent);
      }

      // Actualizar localStorage si existe
      try {
        const localUsers = this.getUsersFromLocalStorage();
        if (Array.isArray(localUsers)) {
          const idx = localUsers.findIndex(u => String(u.username).toLowerCase() === cleanAgent.toLowerCase());
          if (idx >= 0) {
            Object.assign(localUsers[idx], agentUpdates);
            this.saveUsersToLocalStorage(localUsers);
          }
        }
      } catch(e) {}

      // Actualizar sesión activa si es el agente
      const cur = this.getCurrentUser();
      if (cur && String(cur.username).toLowerCase() === cleanAgent.toLowerCase()) {
        Object.assign(cur, agentUpdates);
        this.setCurrentUser(cur);
      }

      this.cachedUsers = null;
      return { success: true, updates: agentUpdates };
    } catch(err) {
      console.error('❌ Error en syncAgentVigenciaWithSupervisor:', err);
      return { success: false, error: err.message || String(err) };
    }
  },

  /**
   * Renovación de suscripción para usuarios BulaPay (Supervisor, Agente o Comercio)
   * Si es supervisor, delega al ciclo de 30 días y propaga a sus agentes de ruta.
   */
  async renovarSuscripcion(usernameTarget, dias = 30) {
    if (dias === 30 || !dias) {
      return await this.renovarCicloManual(usernameTarget);
    }
    const user = await this.getUserByUsername(usernameTarget);
    if (!user) return { success: false, error: 'Usuario no encontrado' };

    const ahora = new Date();
    const nuevaFecha = new Date(ahora.getTime() + (Number(dias) * 24 * 60 * 60 * 1000));
    const nuevaFechaIso = nuevaFecha.toISOString();
    const yyyy = nuevaFecha.getFullYear();
    const mm = String(nuevaFecha.getMonth() + 1).padStart(2, '0');
    const dd = String(nuevaFecha.getDate()).padStart(2, '0');
    const nuevaFechaCorteStr = `${yyyy}-${mm}-${dd}`;

    const prevFirstQuotaPct = Math.max(0, Number(user.descuento_primera_cuota_pct || 0));
    const prevAccumPct = Math.max(0, Number(user.descuento_acumulado_pct || 0));
    const remainingCycleCap = Math.max(0, 100 - Math.min(100, prevFirstQuotaPct));
    const nextAccumPct = Math.max(0, prevAccumPct - Math.min(remainingCycleCap, prevAccumPct));

    const updates = {
      fecha_vencimiento: nuevaFechaIso,
      fecha_corte: nuevaFechaCorteStr,
      bloqueado_por_mora: false,
      estado_suscripcion: 'activa',
      descuento_primera_cuota_pct: 0,
      descuento_acumulado_pct: nextAccumPct
    };

    const res = await this.updateUserProfile(usernameTarget, updates);
    return {
      success: true,
      user: res,
      nuevaFechaCorteStr: nuevaFechaCorteStr,
      nuevaFechaCorteIso: nuevaFechaIso
    };
  },

  /**
   * Actualiza directamente la vigencia / fecha_vencimiento de un usuario.
   * Si el usuario es supervisor, se ejecuta en cascada a sus agentes de ruta asociados.
   */
  async updateUserVigencia(username, fechaVencimiento, extraData = {}) {
    if (!username || !fechaVencimiento) return { success: false, error: 'Parámetros inválidos' };

    let fechaIso = fechaVencimiento;
    let fechaCorteStr = '';

    if (String(fechaVencimiento).includes('T')) {
      fechaIso = new Date(fechaVencimiento).toISOString();
      fechaCorteStr = String(fechaVencimiento).split('T')[0];
    } else {
      const parts = String(fechaVencimiento).split('-');
      if (parts.length === 3) {
        fechaCorteStr = String(fechaVencimiento).trim();
        fechaIso = new Date(`${fechaCorteStr}T23:59:59.999Z`).toISOString();
      } else {
        const d = new Date(fechaVencimiento);
        fechaIso = d.toISOString();
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        fechaCorteStr = `${yyyy}-${mm}-${dd}`;
      }
    }

    const payload = {
      fecha_vencimiento: fechaIso,
      fecha_corte: fechaCorteStr,
      ...extraData
    };

    const updated = await this.updateUserProfile(username, payload);
    return {
      success: true,
      user: updated,
      fecha_vencimiento: fechaIso,
      fecha_corte: fechaCorteStr
    };
  },

  getUsersFromLocalStorage() {
    try {
      const keys = ['bulapay_users', 'users', 'bulapay_users_db', 'credi_local_users'];
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch(e) {}
    return [];
  },

  saveUsersToLocalStorage(users) {
    if (!Array.isArray(users)) return;
    try {
      const keys = ['bulapay_users', 'users', 'bulapay_users_db', 'credi_local_users'];
      for (const k of keys) {
        localStorage.setItem(k, JSON.stringify(users));
      }
    } catch(e) {}
  },

  async getHistorialCiclos(usernameTarget) {
    if (!usernameTarget) return [];
    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data, error } = await supabase
          .from('historial_suscripciones')
          .select('*')
          .eq('username', usernameTarget)
          .order('ciclo_numero', { ascending: false });

        if (!error && Array.isArray(data) && data.length > 0) {
          return data;
        }
      }
    } catch(e) {
      console.warn("Error leyendo historial_suscripciones de Supabase:", e);
    }

    try {
      const localHistKey = `bulapay_historial_ciclos_${usernameTarget}`;
      const rawLocalHist = localStorage.getItem(localHistKey);
      return rawLocalHist ? JSON.parse(rawLocalHist) : [];
    } catch(e) {
      return [];
    }
  },

  _inferNotifMediaType(url, explicitType = '') {
    const t = String(explicitType || '').trim().toLowerCase();
    if (t === 'video' || t === 'image') return t;
    const cleanUrl = String(url || '').split('?')[0].split('#')[0].toLowerCase();
    if (/\.(mp4|webm|mov|m4v|ogv|ogg)$/i.test(cleanUrl)) return 'video';
    if (cleanUrl) return 'image';
    return null;
  },

  normalizeTipoMensaje(rawTipo) {
    const clean = String(rawTipo || '').trim().toLowerCase();
    if (clean === 'oferta_descuento' || clean === 'informativo' || clean === 'alerta') {
      return clean;
    }
    return 'alerta';
  },

  getProgramacionTipoMensaje(p) {
    if (!p) return 'alerta';
    if (p.tipo_mensaje || p.tipoMensaje) {
      return this.normalizeTipoMensaje(p.tipo_mensaje || p.tipoMensaje);
    }
    const prio = String(p.prioridad || '').trim().toLowerCase();
    if (prio.includes('|oferta_descuento') || prio === 'oferta_descuento') return 'oferta_descuento';
    if (prio.includes('|informativo') || prio === 'informativo') return 'informativo';
    return 'alerta';
  },

  _extractNotifMediaMeta(rawTitle, rawMsg, rawRow = {}) {
    let mediaUrl = String(rawRow.media_url || rawRow.mediaUrl || '').trim();
    let mediaType = String(rawRow.media_type || rawRow.mediaType || '').trim().toLowerCase();
    let tipoMensaje = String(rawRow.tipo_mensaje || rawRow.tipoMensaje || '').trim().toLowerCase();
    let cleanMsg = String(rawMsg || '');

    const markerRegex = /\s*\[\[BP_MEDIA:(video|image)\|([^\]]+)\]\]\s*/i;
    const match = cleanMsg.match(markerRegex);
    if (match) {
      if (!mediaType) mediaType = String(match[1] || '').toLowerCase();
      if (!mediaUrl) mediaUrl = String(match[2] || '').trim();
      cleanMsg = cleanMsg.replace(markerRegex, ' ').trim();
    }

    const tipoRegex = /\s*\[\[BP_TIPO:(alerta|oferta_descuento|informativo)\]\]\s*/i;
    const tipoMatch = cleanMsg.match(tipoRegex);
    if (tipoMatch) {
      if (!tipoMensaje) tipoMensaje = String(tipoMatch[1] || '').toLowerCase();
      cleanMsg = cleanMsg.replace(tipoRegex, ' ').trim();
    }

    if (mediaUrl) {
      mediaType = this._inferNotifMediaType(mediaUrl, mediaType) || 'image';
    } else {
      mediaType = null;
    }

    return {
      titulo: rawTitle,
      mensaje: cleanMsg,
      media_url: mediaUrl || null,
      media_type: mediaType,
      tipo_mensaje: this.normalizeTipoMensaje(tipoMensaje)
    };
  },

  async getNotificaciones(user) {
    const currentUser = user || this.getCurrentUser();
    const currentUsername = currentUser ? String(currentUser.username || currentUser.documentNumber || '').toLowerCase().trim() : null;

    const normalize = (n) => {
      if (!n) return null;
      let rawTitle = n.titulo || n.title || n.subject || '';
      let rawMsg = n.mensaje || n.message || n.content || '';

      if (!rawTitle && !rawMsg && (n.descripcion || n.title_description)) {
        const desc = String(n.descripcion || n.title_description || '').trim();
        if (desc.includes(':')) {
          const parts = desc.split(':');
          rawTitle = parts[0].trim();
          rawMsg = parts.slice(1).join(':').trim();
        } else {
          rawTitle = 'Comunicado Oficial';
          rawMsg = desc;
        }
      }

      if (!rawTitle) rawTitle = n.title_description || 'Comunicado Oficial';
      if (!rawMsg) rawMsg = n.descripcion || '';

      const mediaMeta = this._extractNotifMediaMeta(rawTitle, rawMsg, n);

      return {
        id: String(n.id || ('notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6))),
        titulo: String(mediaMeta.titulo).trim(),
        mensaje: String(mediaMeta.mensaje).trim(),
        categoria: String(n.categoria || n.category || 'Institucional'),
        tipo_mensaje: mediaMeta.tipo_mensaje || 'alerta',
        media_url: mediaMeta.media_url,
        media_type: mediaMeta.media_type,
        target_username: n.target_username || n.targetUsername || n.username || null,
        username: n.username || n.target_username || n.targetUsername || null,
        created_at: n.created_at || n.createdAt || new Date().toISOString()
      };
    };

    // Limpieza de almacenamiento local para evitar estados desincronizados
    try {
      ['bulapay_comunicados_oficiales', 'bulapay_comunicados_local', 'credi_notificaciones'].forEach(k => localStorage.removeItem(k));
    } catch(e) {}

    const nowMs = Date.now();
    const FortyEightHoursMs = 48 * 60 * 60 * 1000; // 48 horas en milisegundos

    // Consulta directa y exclusiva a Supabase Cloud (bulapay_notificaciones)
    if (!window._supabase_notif_disabled) {
      try {
        const supabase = await initSupabase();
        if (supabase) {
          // Limpieza automática en segundo plano de comunicados con más de 48 horas en Supabase
          // (preservando tickets de soporte y notificaciones privadas permanentes de referidos/registro)
          try {
            const cutoffIso = new Date(nowMs - FortyEightHoursMs).toISOString();
            const { error: delErr } = await supabase
              .from('bulapay_notificaciones')
              .delete()
              .lt('created_at', cutoffIso)
              .not('categoria', 'in', `(${this.SUPPORT_NOTIF_CATEGORY},REFERRAL_BIENVENIDA,REFERRAL_DESCUENTO,REGISTRO_BIENVENIDA)`);
            if (delErr) console.warn("Aviso al limpiar comunicados con más de 48h:", delErr.message);
          } catch(eClean) {}

          let { data, error } = await supabase
            .from('bulapay_notificaciones')
            .select('*')
            .order('created_at', { ascending: false });

          if (error) {
            console.warn("⚠️ Error consultando tabla bulapay_notificaciones en Supabase Cloud:", error);
            const fallbackRes = await supabase.from('bulapay_notificaciones').select('*');
            if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
              data = fallbackRes.data;
              error = null;
            }
          }

          if (!error && Array.isArray(data)) {
            const isAgentUser = currentUser && (
              String(currentUser.role || '').toLowerCase() === 'agente de ruta' ||
              String(currentUser.role || '').toLowerCase() === 'agent' ||
              String(currentUser.role || '').toLowerCase() === 'agente' ||
              String(currentUser.role || '').toLowerCase() === 'cobrador'
            );
            const seenIds = new Set();
            const supabaseList = data
              .map(normalize)
              .filter(n => {
                if (!n || (!n.id && !n.titulo) || n.id === 'notif_welcome' || n.id === 'notif_welcome_clean' || String(n.id).includes('actualizacion')) return false;
                if (String(n.categoria || '').trim().toUpperCase() === this.SUPPORT_NOTIF_CATEGORY) return false;
                if (String(n.mensaje || '').startsWith(this.SUPPORT_TICKET_PREFIX)) return false;

                const catUpperCheck = String(n.categoria || '').trim().toUpperCase();
                const isLiquidacionRevisada =
                  catUpperCheck === 'LIQUIDACION_REVISADA' ||
                  String(n.mensaje || '').trim().toLowerCase().startsWith('liq_atendida:');

                // LIQUIDACION_REVISADA solo debe llegar a la campanita del agente responsable, NUNCA al supervisor
                if (isLiquidacionRevisada && !isAgentUser) {
                  return false;
                }

                const isPermanentReferralNotif =
                  catUpperCheck === 'REFERRAL_BIENVENIDA' ||
                  catUpperCheck === 'REFERRAL_DESCUENTO' ||
                  catUpperCheck === 'REGISTRO_BIENVENIDA' ||
                  catUpperCheck === 'PAGO_APROBADO';

                // REQUISITO ESTRICTO: Filtrar comunicados con más de 48 horas de antigüedad
                // (Excluyendo notificaciones privadas permanentes de referidos)
                const createdAtMs = new Date(n.created_at || 0).getTime();
                if (!isPermanentReferralNotif && createdAtMs && (nowMs - createdAtMs > FortyEightHoursMs)) {
                  return false;
                }

                // REQUISITO: Alertas de cobro, suscripción y referidos son EXCLUSIVAS de Supervisor y Agente Independiente.
                // Nunca mostrarlas en la vista del agente de ruta.
                if (isAgentUser) {
                  if (isPermanentReferralNotif) {
                    return false;
                  }
                  const catUpper = String(n.categoria || '').toUpperCase();
                  const titleUpper = String(n.titulo || '').toUpperCase();
                  const msgUpper = String(n.mensaje || '').toUpperCase();
                  const isSubCobroAlert = catUpper.includes('COBRO') ||
                                          catUpper.includes('SUSCRIPCI') ||
                                          titleUpper.includes('COBRO PREVENTIVO') ||
                                          titleUpper.includes('RECORDATORIO DE PAGO') ||
                                          titleUpper.includes('ADVERTENCIA PREVENTIVA') ||
                                          titleUpper.includes('SUSPENSI') ||
                                          titleUpper.includes('CORTE') ||
                                          msgUpper.includes('VENCIMIENTO DE SU SERVICIO') ||
                                          msgUpper.includes('CORTE DE SU SUSCRIPCI');
                  if (isSubCobroAlert) {
                    return false;
                  }
                }

                const targetUser = (n.target_username || n.username) ? String(n.target_username || n.username).toLowerCase().trim() : null;
                const catLower = String(n.categoria || '').trim().toLowerCase();
                const isPrivateOperational =
                  isPermanentReferralNotif ||
                  catLower === 'pago_aprobado' ||
                  catLower === 'liquidacion_campo' ||
                  catLower === 'cierre_jornada' ||
                  catLower === 'liquidacion_revisada' ||
                  catLower.includes('cobro') ||
                  catLower.includes('suscripci');

                // Notificaciones operativas/privadas sin destinatario NO deben filtrarse a otros usuarios
                if (isPrivateOperational && (!targetUser || !currentUsername || targetUser !== currentUsername)) {
                  if (isPermanentReferralNotif || !(currentUser && (currentUser.username === 'admin' || currentUser.role === 'Superadministrador' || currentUser.role === 'Superadmin'))) {
                    return false;
                  }
                }

                // Filtrar notificaciones privadas: si tienen un destinatario específico (target_username / username)
                if (targetUser && targetUser !== 'todos') {
                  // Solo mostrar si el usuario está logueado y coincide con el destinatario
                  if (!currentUsername || targetUser !== currentUsername) {
                    return false;
                  }
                }

                if (n.id && seenIds.has(String(n.id))) return false;
                if (n.id) seenIds.add(String(n.id));
                return true;
              });

            supabaseList.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
            console.log(`🔔 [BulaPay Comunicados Cloud-Only Supabase] Obtención exitosa para ${currentUsername || 'anónimo'} (${supabaseList.length}):`, supabaseList);
            return supabaseList;
          }
        }
      } catch(e) {
        console.error("⚠️ Error consultando Supabase Cloud comunicados:", e);
      }
    }

    return [];
  },

  async saveNotificacion(notifData) {
    const numericId = Date.now();
    const stringId = 'notif_' + numericId + '_' + Math.random().toString(36).substring(2, 6);
    const userVal = (notifData && (notifData.destinatario_id || notifData.target_username || notifData.targetUsername || notifData.username))
      ? String(notifData.destinatario_id || notifData.target_username || notifData.targetUsername || notifData.username).trim()
      : null;

    const rawMediaUrl = notifData && (notifData.media_url || notifData.mediaUrl)
      ? String(notifData.media_url || notifData.mediaUrl).trim()
      : '';
    const mediaUrl = (rawMediaUrl.startsWith('https://') || rawMediaUrl.startsWith('http://')) ? rawMediaUrl : null;
    const mediaType = mediaUrl
      ? this._inferNotifMediaType(mediaUrl, notifData && (notifData.media_type || notifData.mediaType))
      : null;

    const tipoMensaje = this.normalizeTipoMensaje(notifData && (notifData.tipo_mensaje || notifData.tipoMensaje));
    const cleanMensaje = String((notifData && (notifData.mensaje || notifData.message)) || '').trim();
    const mediaSuffix = mediaUrl ? `\n[[BP_MEDIA:${mediaType}|${mediaUrl}]]` : '';
    const tipoSuffix = tipoMensaje && tipoMensaje !== 'alerta' ? `\n[[BP_TIPO:${tipoMensaje}]]` : '';
    const mensajeWithMarker = `${cleanMensaje}${mediaSuffix}${tipoSuffix}`.trim();

    const payload = {
      id: stringId,
      titulo: String((notifData && (notifData.titulo || notifData.title)) || 'Comunicado Oficial').trim(),
      mensaje: cleanMensaje,
      categoria: String((notifData && (notifData.categoria || notifData.category)) || 'Institucional').trim(),
      tipo_mensaje: tipoMensaje,
      media_url: mediaUrl,
      media_type: mediaType,
      target_username: userVal,
      username: userVal,
      created_at: new Date().toISOString()
    };

    // Purga de almacenamiento local
    try {
      ['bulapay_comunicados_oficiales', 'bulapay_comunicados_local', 'credi_notificaciones'].forEach(k => localStorage.removeItem(k));
    } catch(e) {}

    // Publicación estricta y directa en Supabase Cloud (bulapay_notificaciones)
    if (!window._supabase_notif_disabled) {
      try {
        const supabase = await initSupabase();
        if (!supabase) {
          throw new Error("No fue posible conectar con Supabase Cloud.");
        }

        const baseCols = {
          titulo: payload.titulo,
          mensaje: payload.mensaje,
          categoria: payload.categoria
        };
        const mediaCols = mediaUrl ? { media_url: mediaUrl, media_type: mediaType } : {};
        const tipoCols = { tipo_mensaje: tipoMensaje };
        const fallbackMsgCols = {
          titulo: payload.titulo,
          mensaje: mensajeWithMarker,
          categoria: payload.categoria
        };

        // Intentos ordenados: primero columnas nativas (tipo_mensaje, media_url, media_type) y luego fallback compatible si faltan columnas
        const candidateRows = [];
        if (mediaUrl) {
          candidateRows.push({ ...baseCols, ...mediaCols, ...tipoCols, username: payload.username, target_username: payload.target_username });
          candidateRows.push({ ...baseCols, ...mediaCols, ...tipoCols, username: payload.username });
          const mediaFallbackCols = { ...baseCols, mensaje: `${payload.mensaje}${tipoSuffix}`.trim() };
          candidateRows.push({ ...mediaFallbackCols, ...mediaCols, username: payload.username, target_username: payload.target_username });
          candidateRows.push({ ...mediaFallbackCols, ...mediaCols, username: payload.username });
          candidateRows.push({ id: numericId, ...mediaFallbackCols, ...mediaCols, username: payload.username });
        } else {
          candidateRows.push({ ...baseCols, ...tipoCols, username: payload.username, target_username: payload.target_username });
          candidateRows.push({ ...baseCols, ...tipoCols, username: payload.username });
        }
        candidateRows.push({ ...fallbackMsgCols, username: payload.username, target_username: payload.target_username });
        candidateRows.push({ ...fallbackMsgCols, username: payload.username });
        candidateRows.push({ id: numericId, ...fallbackMsgCols, username: payload.username });
        candidateRows.push({ id: payload.id, ...fallbackMsgCols, username: payload.username });

        let lastError = null;
        let inserted = false;
        for (const row of candidateRows) {
          const { error } = await supabase.from('bulapay_notificaciones').insert([row]);
          if (!error) {
            inserted = true;
            break;
          }
          lastError = error;
        }

        if (inserted) {
          console.log(`✅ [BulaPay Comunicados Cloud-Only bulapay-v351] Publicado exitosamente en Supabase Cloud ("bulapay_notificaciones"):`, payload);
        } else {
          console.error("❌ Error guardando en Supabase Cloud bulapay_notificaciones:", lastError);
          throw new Error((lastError && (lastError.message || lastError.details || lastError.hint)) || "Error al insertar en Supabase Cloud.");
        }
      } catch(e) {
        console.error("Fallo publicando en Supabase Nube:", e);
        throw e;
      }
    }

    return payload;
  },

  async deleteNotificacion(notifId) {
    // Purga de almacenamiento local
    try {
      ['bulapay_comunicados_oficiales', 'bulapay_comunicados_local', 'credi_notificaciones'].forEach(k => localStorage.removeItem(k));
    } catch(e) {}

    // Eliminación directa en Supabase Cloud (bulapay_notificaciones)
    if (!window._supabase_notif_disabled) {
      try {
        const supabase = await initSupabase();
        if (supabase) {
          const { error } = await supabase.from('bulapay_notificaciones').delete().eq('id', notifId);
          if (error) console.warn("⚠️ Error eliminando en Supabase Cloud bulapay_notificaciones:", error);
          else console.log(`🗑️ [BulaPay Comunicados Cloud-Only] Registro ${notifId} eliminado en Supabase Cloud.`);
        }
      } catch(e) {
        console.warn("Fallo eliminando de Supabase Nube:", e);
      }
    }
  },

  async toggleAnnouncementStatus(adId, active) {
    try {
      const supabase = await initSupabase();
      if (supabase) {
        await supabase.from('bulapay_anuncios').update({ active: Boolean(active) }).eq('id', adId);
      }
    } catch(e) {
      console.error("Error al actualizar estado en bulapay_anuncios:", e);
    }
  },

  async deleteAnnouncement(adId) {
    try {
      const supabase = await initSupabase();
      if (supabase) {
        await supabase.from('bulapay_anuncios').delete().eq('id', adId);
      }
    } catch(e) {
      console.error("Error al eliminar anuncio en bulapay_anuncios:", e);
    }
  },

  // ----------------------------------------------------
  // GESTIÓN DE BLOQUEO POR MORA / SUSPENSIÓN DE USUARIOS
  // ----------------------------------------------------
  async toggleUserBloqueoMora(identifier, isBlocked) {
    if (!identifier) return false;
    const targetBool = Boolean(isBlocked);

    try {
      const supabase = await initSupabase();
      if (!supabase) {
        console.warn("⚠️ Supabase no inicializado en toggleUserBloqueoMora");
        return false;
      }

      let cleanId = '';
      let docNum = '';
      let username = '';

      if (typeof identifier === 'object') {
        username = identifier.username ? String(identifier.username).trim() : '';
        docNum = identifier.documentNumber ? String(identifier.documentNumber).trim() : '';
        cleanId = username || docNum;
      } else {
        cleanId = String(identifier).trim();
        username = cleanId;
        docNum = cleanId;
      }

      if (!cleanId) return false;

      let updatedData = null;
      let updateError = null;

      // 1. Intentar update por username exacto
      if (username) {
        const { data, error } = await supabase
          .from('users')
          .update({ bloqueado_por_mora: targetBool })
          .eq('username', username)
          .select();
        if (!error && data && data.length > 0) {
          updatedData = data;
        } else if (error) {
          updateError = error;
        }
      }

      // 2. Si no actualizó, intentar update por username case-insensitive (ilike)
      if (!updatedData && username) {
        const { data, error } = await supabase
          .from('users')
          .update({ bloqueado_por_mora: targetBool })
          .ilike('username', username)
          .select();
        if (!error && data && data.length > 0) {
          updatedData = data;
        } else if (error) {
          updateError = error;
        }
      }

      // 3. Si no actualizó, intentar update por documentNumber
      if (!updatedData && docNum) {
        const { data, error } = await supabase
          .from('users')
          .update({ bloqueado_por_mora: targetBool })
          .eq('documentNumber', docNum)
          .select();
        if (!error && data && data.length > 0) {
          updatedData = data;
        } else if (error) {
          updateError = error;
        }
      }

      // 4. Si no actualizó, intentar update por documento_firmante
      if (!updatedData && cleanId) {
        const { data, error } = await supabase
          .from('users')
          .update({ bloqueado_por_mora: targetBool })
          .eq('documento_firmante', cleanId)
          .select();
        if (!error && data && data.length > 0) {
          updatedData = data;
        } else if (error) {
          updateError = error;
        }
      }

      // 5. Si no actualizó, intentar update por id
      if (!updatedData && cleanId) {
        try {
          const { data, error } = await supabase
            .from('users')
            .update({ bloqueado_por_mora: targetBool })
            .eq('id', cleanId)
            .select();
          if (!error && data && data.length > 0) {
            updatedData = data;
          }
        } catch(e) {}
      }

      if (updatedData && updatedData.length > 0) {
        console.log(`🔒 Estado de bloqueo por mora actualizado con éxito en Supabase para "${cleanId}": ${targetBool}`, updatedData);
        try {
          const cur = this.getCurrentUser();
          if (cur && (cur.username === cleanId || cur.documentNumber === cleanId)) {
            cur.bloqueado_por_mora = targetBool;
            localStorage.setItem(DB_KEYS.CURRENT_USER, JSON.stringify(cur));
          }
        } catch(e) {}

        // VIGENCIA HEREDADA: Si se desbloquea / suspende a un Supervisor, propagar a sus agentes
        const updatedUser = updatedData[0];
        const isSup = updatedUser && (
          updatedUser.role === 'Usuario Supervisor' ||
          updatedUser.role === 'Supervisor' ||
          updatedUser.role === 'Administrador' ||
          updatedUser.role === 'Administrador de Rutas' ||
          updatedUser.role === 'Comercio Independiente' ||
          updatedUser.role === 'Otros (Comercios, Compraventas, Mercados)' ||
          String(updatedUser.username).toLowerCase() === 'erick26' ||
          String(updatedUser.documentNumber).trim() === '1121338578' ||
          String(updatedUser.username).toLowerCase() === 'admin' ||
          (updatedUser.role && String(updatedUser.role).toLowerCase().includes('supervisor'))
        );
        if (isSup) {
          try {
            await this.cascadeSupervisorVigencia(updatedUser, updatedUser.fecha_vencimiento, updatedUser.fecha_corte, {
              bloqueado_por_mora: targetBool,
              estado_suscripcion: targetBool ? 'suspendida' : (updatedUser.estado_suscripcion || 'activa'),
              ciclo_actual: updatedUser.ciclo_actual
            });
          } catch(cascErr) {
            console.warn("⚠️ Error propagando estado a agentes del supervisor:", cascErr);
          }
        }

        // Si el usuario actualizado es un Agente de Ruta y fue liberado (targetBool === false),
        // sincronizar su vigencia y ciclo en Supabase con su Supervisor si éste se encuentra activo
        const isAgent = updatedUser && (
          ['agente de ruta', 'agent', 'agente', 'cobrador'].includes(String(updatedUser.role || '').toLowerCase()) ||
          (!updatedUser.role && (updatedUser.supervisor_id || updatedUser.supervisor))
        );
        if (isAgent && targetBool === false) {
          try {
            const supId = updatedUser.supervisor_id || updatedUser.supervisor || (
              (['carlos26', 'cesar26', 'jesus26'].includes(String(updatedUser.username).toLowerCase())) ? 'erick26' : null
            );
            if (supId) {
              const sup = await this.getUserByUsername(supId, true);
              if (sup) {
                await this.syncAgentVigenciaWithSupervisor(updatedUser.username, sup);
              }
            }
          } catch(eAg) {
            console.warn("⚠️ Aviso sincronizando vigencia de agente al liberar:", eAg);
          }
        }

        return true;
      } else {
        console.error(`❌ No se encontró o no se pudo actualizar ningún usuario en Supabase con el identificador "${cleanId}". Error:`, updateError);
        throw new Error(updateError ? updateError.message : `No se encontró la cuenta "${cleanId}" en Supabase.`);
      }
    } catch(e) {
      console.error("Fallo al actualizar bloqueo por mora en Supabase:", e);
      throw e;
    }
  },

  // ----------------------------------------------------
  // RESOLUCIÓN DE FUENTE ÚNICA DE FECHA DE VIGENCIA
  // ----------------------------------------------------
  getCanonicalVigenciaDate(user) {
    if (!user) return null;
    const vVenc = user.fecha_vencimiento ? String(user.fecha_vencimiento).trim() : null;
    const vCorte = user.fecha_corte ? String(user.fecha_corte).trim() : null;

    if (!vVenc && !vCorte) return null;
    if (vVenc && !vCorte) return vVenc;
    if (!vVenc && vCorte) return vCorte;

    // Ambos campos existen
    const partV = vVenc.includes('T') ? vVenc.split('T')[0] : vVenc;
    const partC = vCorte.includes('T') ? vCorte.split('T')[0] : vCorte;

    if (partV === partC) return vVenc;

    // Si difieren (alguien editó uno de los dos campos en Supabase Table Editor):
    // Verificamos si uno de ellos difiere del valor antiguo en localStorage
    try {
      const cachedRaw = localStorage.getItem(DB_KEYS.CURRENT_USER);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        const oldV = cached.fecha_vencimiento ? String(cached.fecha_vencimiento).split('T')[0] : null;
        const oldC = cached.fecha_corte ? String(cached.fecha_corte).split('T')[0] : null;
        if (oldV && partV !== oldV) return vVenc;
        if (oldC && partC !== oldC) return vCorte;
      }
    } catch(e) {}

    // En Supabase users, fecha_vencimiento es la columna canónica principal de expiración
    return vVenc || vCorte;
  },

  // ----------------------------------------------------
  // CÁLCULO DINÁMICO DE DÍAS RESTANTES DE VIGENCIA (EN TIEMPO REAL)
  // ----------------------------------------------------
  getDiasRestantes(user, allUsersList = null) {
    if (!user) return { dias: 0, diasExactos: 0, fechaCorteStr: 'N/A', status: 'expirado' };

    const ahora = new Date();

    // VIGENCIA HEREDADA PARA AGENTES DE RUTA:
    // Si es Agente de Ruta, sincronizar y heredar la vigencia y estado del supervisor asignado
    const roleLower = String(user.role || '').toLowerCase();
    const isAgent = roleLower === 'agente de ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';

    if (isAgent) {
      let sup = user._supervisorUser || null;
      let supId = user.supervisor_id || user.supervisor || (
        (['carlos26', 'cesar26', 'jesus26'].includes(String(user.username || '').toLowerCase())) ? 'erick26' : null
      );

      // Si no tenemos supId pero tiene ruta asignada, intentar resolver el supervisor desde la ruta
      if (!supId && (user.routeId || user.route_id)) {
        try {
          const targetRutaId = String(user.routeId || user.route_id);
          const cachedRoutes = (typeof this.getCachedRoutes === 'function') ? this.getCachedRoutes() : null;
          const localRoutes = cachedRoutes || JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
          const rMatch = Array.isArray(localRoutes) ? localRoutes.find(r => String(r.id) === targetRutaId) : null;
          if (rMatch && rMatch.supervisor_id) supId = rMatch.supervisor_id;
        } catch(eR) {}
      }

      if (!sup && supId) {
        const sLow = String(supId).toLowerCase().trim();
        // 1. Buscar en lista pasada por argumento
        if (Array.isArray(allUsersList)) {
          sup = allUsersList.find(u => u && (
            String(u.username || '').toLowerCase().trim() === sLow ||
            String(u.documentNumber || u.documento_firmante || '').trim() === sLow ||
            String(u.id || '').trim() === sLow
          ));
        }
        // 2. Buscar en caché global de usuarios
        if (!sup && Array.isArray(this.cachedUsers)) {
          sup = this.cachedUsers.find(u => u && (
            String(u.username || '').toLowerCase().trim() === sLow ||
            String(u.documentNumber || u.documento_firmante || '').trim() === sLow ||
            String(u.id || '').trim() === sLow
          ));
        }
        // 3. Buscar en localStorage
        if (!sup && typeof this.getUsersFromLocalStorage === 'function') {
          try {
            const localUsers = this.getUsersFromLocalStorage() || [];
            sup = localUsers.find(u => u && (
              String(u.username || '').toLowerCase().trim() === sLow ||
              String(u.documentNumber || u.documento_firmante || '').trim() === sLow ||
              String(u.id || '').trim() === sLow
            ));
          } catch(eL) {}
        }
        // 4. Verificar si el usuario actualmente logueado es el supervisor
        if (!sup) {
          try {
            const cur = this.getCurrentUser();
            if (cur && (
              String(cur.username || '').toLowerCase().trim() === sLow ||
              String(cur.documentNumber || '').trim() === sLow
            )) {
              sup = cur;
            }
          } catch(eC) {}
        }
      }

      if (sup) {
        user._supervisorUser = sup;
        // Calcular vigencia del supervisor (evitando ciclo infinito porque el supervisor no es agente)
        const supDias = this.getDiasRestantes(sup, allUsersList);
        const isSupActive = (sup.bloqueado_por_mora !== true && sup.bloqueado_por_mora !== 'true') &&
                            supDias.status !== 'suspendido' &&
                            supDias.dias > 0;

        if (isSupActive) {
          user.bloqueado_por_mora = false;
          user.fecha_vencimiento = sup.fecha_vencimiento || sup.fecha_corte;
          user.fecha_corte = sup.fecha_corte || sup.fecha_vencimiento;
          user.estado_suscripcion = sup.estado_suscripcion || 'activa';
          user.ciclo_actual = sup.ciclo_actual || 1;
          user.fecha_inicio_ciclo = sup.fecha_inicio_ciclo;

          return {
            dias: supDias.dias,
            diasExactos: supDias.diasExactos,
            fechaCorteStr: supDias.fechaCorteStr,
            status: supDias.status,
            ciclo_actual: sup.ciclo_actual || 1,
            supervisorUsername: sup.username,
            supervisorName: sup.name,
            heredadoDe: sup.username || sup.name
          };
        } else {
          user.bloqueado_por_mora = true;
          user.estado_suscripcion = sup.estado_suscripcion || 'suspendida';

          return {
            dias: 0,
            diasExactos: supDias.diasExactos <= 0 ? supDias.diasExactos : 0,
            fechaCorteStr: supDias.fechaCorteStr,
            status: 'suspendido',
            ciclo_actual: sup.ciclo_actual || 1,
            supervisorUsername: sup.username,
            supervisorName: sup.name,
            heredadoDe: sup.username || sup.name
          };
        }
      }
    }

    let targetYear, targetMonth, targetDay;

    // Priorizar fecha_corte explícita en formato calendario YYYY-MM-DD
    if (user.fecha_corte && /^\d{4}-\d{2}-\d{2}$/.test(String(user.fecha_corte).trim())) {
      const parts = String(user.fecha_corte).trim().split('-');
      targetYear = parseInt(parts[0], 10);
      targetMonth = parseInt(parts[1], 10) - 1; // 0-indexed en Date
      targetDay = parseInt(parts[2], 10);
    } else {
      let targetDateStr = this.getCanonicalVigenciaDate(user);
      if (targetDateStr) {
        const clean = String(targetDateStr).trim();
        const datePart = clean.includes('T') ? clean.split('T')[0] : clean;
        const parts = datePart.split('-');
        if (parts.length === 3 && parts[0].length === 4) {
          targetYear = parseInt(parts[0], 10);
          targetMonth = parseInt(parts[1], 10) - 1; // 0-indexed en Date
          targetDay = parseInt(parts[2], 10);
        } else {
          const d = new Date(clean);
          targetYear = d.getFullYear();
          targetMonth = d.getMonth();
          targetDay = d.getDate();
        }
      } else {
        const base = user.created_at ? new Date(user.created_at) : (user.subscription_start_date ? new Date(user.subscription_start_date) : ahora);
        const d = new Date(base.getTime() + (30 * 24 * 60 * 60 * 1000));
        targetYear = d.getFullYear();
        targetMonth = d.getMonth();
        targetDay = d.getDate();
      }
    }

    // Comparación precisa de días calendario (medianoche local a medianoche local)
    const hoyMid = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 0, 0, 0, 0);
    const targetMid = new Date(targetYear, targetMonth, targetDay, 0, 0, 0, 0);

    const diffMs = targetMid.getTime() - hoyMid.getTime();
    const diasCalculados = Math.round(diffMs / (1000 * 60 * 60 * 24));
    const diasRestantes = diasCalculados > 0 ? diasCalculados : 0;

    const yyyy = targetYear;
    const mm = String(targetMonth + 1).padStart(2, '0');
    const dd = String(targetDay).padStart(2, '0');
    const fechaCorteStr = `${yyyy}-${mm}-${dd}`;

    let status = 'activo';
    if (user.bloqueado_por_mora === true || user.bloqueado_por_mora === 'true' || diasCalculados <= 0) {
      status = 'suspendido';
    } else if (diasRestantes <= 5) {
      status = 'por_vencer';
    }

    return {
      dias: diasRestantes,
      diasExactos: diasCalculados,
      fechaCorteStr: fechaCorteStr,
      status: status,
      ciclo_actual: user.ciclo_actual || 1,
      supervisorUsername: user.username,
      supervisorName: user.name || user.username
    };
  },

  /**
   * Inyecta dinámicamente el contador de días restantes en el elemento del DOM indicado.
   * Sin depender de localStorage, calculando siempre en tiempo real.
   */
  inyectarDiasRestantesEnDOM(user, targetElement) {
    const el = typeof targetElement === 'string' ? document.getElementById(targetElement) : targetElement;
    if (!el) return;

    const info = this.getDiasRestantes(user);

    let badgeText = `⏳ Vigencia: Faltan ${info.dias} días`;
    if (info.diasExactos < 0) badgeText = `⏳ Vigencia: Suscripción Vencida`;
    else if (info.diasExactos === 0) badgeText = `⏳ Vigencia: Vence hoy`;
    else if (info.diasExactos === 1) badgeText = `⏳ Vigencia: Falta 1 día`;
    else if (info.diasExactos <= 3) badgeText = `⏳ Vigencia: Faltan ${info.diasExactos} días`;

    el.textContent = badgeText;
    el.style.color = info.diasExactos <= 3 ? '#fca5a5' : (info.diasExactos <= 5 ? '#fcd34d' : '#38bdf8');
    el.style.background = info.diasExactos <= 3 ? 'rgba(239, 68, 68, 0.2)' : (info.diasExactos <= 5 ? 'rgba(245, 158, 11, 0.2)' : 'rgba(56, 189, 248, 0.15)');
    el.style.border = info.diasExactos <= 3 ? '1px solid rgba(239, 68, 68, 0.4)' : (info.diasExactos <= 5 ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(56, 189, 248, 0.35)');
    el.title = `Fecha de corte: ${info.fechaCorteStr}`;
  },

  // ----------------------------------------------------
  // PROGRAMACIÓN DE MENSAJES DE COBRO EN LA CAMPANITA
  // ----------------------------------------------------
  async getProgramacionCobros() {
    const enrichItem = (item) => {
      if (!item) return item;
      const tipo = this.getProgramacionTipoMensaje(item);
      const basePrio = String(item.prioridad || '').split('|')[0] || (this.isRegistroProgramacionCobro(item) ? 'Permanente' : 'Alta');
      return {
        ...item,
        prioridad: basePrio,
        tipo_mensaje: tipo
      };
    };

    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { data, error } = await supabase
          .from('bulapay_programacion_cobros')
          .select('*')
          .order('dias_previos', { ascending: false });
        if (!error && Array.isArray(data) && data.length > 0) {
          return data.map(enrichItem);
        }
      }
    } catch(e) {
      console.warn("⚠️ Error obteniendo bulapay_programacion_cobros de Supabase:", e);
    }

    try {
      const raw = localStorage.getItem('credi_programacion_cobros');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(enrichItem);
      }
    } catch(e) {}

    return [
      { id: 'prog_5d', dias_previos: 5, titulo: '📢 Recordatorio de Pago - 5 Días', mensaje: 'Estimado usuario: Le recordamos que faltan 5 días para la fecha de vencimiento de su servicio BulaPay. Realice su pago a tiempo para evitar suspensiones.', activo: true, prioridad: 'Media', tipo_mensaje: 'alerta', created_at: new Date().toISOString() },
      { id: 'prog_4d', dias_previos: 4, titulo: '⚠️ Recordatorio Preventivo - 4 Días', mensaje: 'Faltan 4 días para el corte de su suscripción. Por favor efectúe el pago para mantener sus rutas y cobros activos.', activo: true, prioridad: 'Media', tipo_mensaje: 'alerta', created_at: new Date().toISOString() },
      { id: 'prog_3d', dias_previos: 3, titulo: '🚨 Advertencia Preventiva - 3 Días', mensaje: 'Atención: Solo restan 3 días antes de la suspensión del servicio por impago. Evite la interrupción de su acceso.', activo: true, prioridad: 'Alta', tipo_mensaje: 'alerta', created_at: new Date().toISOString() },
      { id: 'prog_2d', dias_previos: 2, titulo: '🔥 URGENTE: Corte Próximo - 2 Días', mensaje: 'Faltan 2 días para el bloqueo por mora de su cuenta. Por favor reporte su pago inmediatamente a administración.', activo: true, prioridad: 'Alta', tipo_mensaje: 'alerta', created_at: new Date().toISOString() },
      { id: 'prog_1d', dias_previos: 1, titulo: '⛔ ÚLTIMO AVISO - Suspensión Mañana', mensaje: '🚨 ULTIMO DÍA PREVIO A SUSPENSIÓN: Su cuenta entrará en bloqueo automático por impago al finalizar el día de mañana.', activo: true, prioridad: 'Alta', tipo_mensaje: 'alerta', created_at: new Date().toISOString() }
    ];
  },

  isRegistroProgramacionCobro(p) {
    if (!p) return false;
    return (
      String(p.id || '').trim().toLowerCase() === 'prog_al_registrarse' ||
      String(p.tipo || p.target_roles || '').trim().toLowerCase() === 'al_registrarse' ||
      String(p.dias_previos || '').trim().toLowerCase() === 'al_registrarse' ||
      Number(p.dias_previos) === -1
    );
  },

  async saveProgramacionCobro(cobroData) {
    const isOnRegister = this.isRegistroProgramacionCobro(cobroData);
    const tipoMensaje = this.getProgramacionTipoMensaje(cobroData);
    const basePrioridad = String(isOnRegister ? 'Permanente' : (cobroData.prioridad || 'Alta')).split('|')[0] || 'Alta';
    const id = isOnRegister
      ? 'prog_al_registrarse'
      : (cobroData.id || ('prog_' + cobroData.dias_previos + 'd_' + Date.now()));
    const payload = {
      id: id,
      dias_previos: isOnRegister ? -1 : (parseInt(cobroData.dias_previos) || 1),
      titulo: String(cobroData.titulo || (isOnRegister ? '🎉 Bienvenido a BulaPay' : 'Mensaje de Cobro')).trim(),
      mensaje: String(cobroData.mensaje || '').trim(),
      activo: cobroData.activo !== false,
      prioridad: basePrioridad,
      target_roles: isOnRegister ? 'al_registrarse' : (cobroData.target_roles || 'todos'),
      tipo_mensaje: tipoMensaje,
      updated_at: new Date().toISOString()
    };

    try {
      const supabase = await initSupabase();
      if (supabase) {
        const { error } = await supabase.from('bulapay_programacion_cobros').upsert([payload]);
        if (error) {
          console.warn("⚠️ Upsert con tipo_mensaje en bulapay_programacion_cobros falló, usando fallback compatible:", error);
          const fallbackPayload = {
            id: payload.id,
            dias_previos: payload.dias_previos,
            titulo: payload.titulo,
            mensaje: payload.mensaje,
            activo: payload.activo,
            prioridad: tipoMensaje === 'alerta' ? basePrioridad : `${basePrioridad}|${tipoMensaje}`,
            target_roles: payload.target_roles,
            updated_at: payload.updated_at
          };
          const { error: fbErr } = await supabase.from('bulapay_programacion_cobros').upsert([fallbackPayload]);
          if (fbErr) {
            console.warn("⚠️ Upsert fallback en bulapay_programacion_cobros falló:", fbErr);
          }
        }
      }
    } catch(e) {
      console.warn("Fallo guardando programación cobro en Supabase:", e);
    }

    try {
      const current = await this.getProgramacionCobros();
      const idx = current.findIndex(c => c.id === id || (isOnRegister ? this.isRegistroProgramacionCobro(c) : (!this.isRegistroProgramacionCobro(c) && c.dias_previos === payload.dias_previos)));
      if (idx >= 0) current[idx] = { ...current[idx], ...payload };
      else current.push(payload);
      localStorage.setItem('credi_programacion_cobros', JSON.stringify(current));
    } catch(e) {}

    return payload;
  },

  async getActiveRegistroReminder() {
    try {
      const progs = await this.getProgramacionCobros();
      const regla = (progs || []).find(p => this.isRegistroProgramacionCobro(p)) || null;
      if (!regla) return { exists: false, active: false, regla: null };
      const isActive = regla.activo !== false;
      return { exists: true, active: isActive, regla };
    } catch (err) {
      console.warn('Aviso consultando recordatorio al_registrarse:', err);
      return { exists: false, active: false, regla: null };
    }
  },

  async triggerOnRegisterPermanentNotification(newUser) {
    if (!newUser || !newUser.username) return { sent: false, exists: false, paused: false };
    const eligibleRole = this.getReferralEligibleRoleKey ? this.getReferralEligibleRoleKey(newUser) : null;
    if (!eligibleRole) return { sent: false, exists: false, paused: false };

    const { exists, active, regla } = await this.getActiveRegistroReminder();
    if (!exists || !regla) {
      return { sent: false, exists: false, paused: false };
    }
    if (!active) {
      return { sent: false, exists: true, paused: true };
    }

    const titulo = String(regla.titulo || '').trim();
    const mensaje = String(regla.mensaje || '').trim();
    if (!titulo || !mensaje) {
      return { sent: false, exists: true, paused: false };
    }

    const tipoMensaje = this.getProgramacionTipoMensaje(regla);
    await this.saveNotificacion({
      titulo,
      mensaje,
      categoria: 'REGISTRO_BIENVENIDA',
      tipo_mensaje: tipoMensaje,
      target_username: newUser.username,
      username: newUser.username
    });

    return { sent: true, exists: true, paused: false, regla, tipo_mensaje: tipoMensaje };
  },

  async deleteProgramacionCobro(cobroId) {
    try {
      const supabase = await initSupabase();
      if (supabase) {
        await supabase.from('bulapay_programacion_cobros').delete().eq('id', cobroId);
      }
    } catch(e) {}

    try {
      const raw = localStorage.getItem('credi_programacion_cobros');
      if (raw) {
        let list = JSON.parse(raw);
        list = list.filter(item => item.id !== cobroId);
        localStorage.setItem('credi_programacion_cobros', JSON.stringify(list));
      }
    } catch(e) {}
  },

  async evaluateUserCobroNotifications(user, forceRefresh = false) {
    if (!user || !user.username) return;

    // REQUISITO: Las alertas automáticas de vencimiento de suscripción (ej. "te quedan 3 días" o avisos de renovación)
    // deben mostrarse ÚNICAMENTE en el rol de supervisor / administrador.
    // NUNCA evaluar ni mostrar alertas de días restantes de suscripción en la vista del agente de ruta.
    const roleLower = String(user.role || '').toLowerCase();
    const isAgent = roleLower === 'agente de ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';
    if (isAgent) {
      console.log(`ℹ️ [evaluateUserCobroNotifications] Omitido: el usuario "${user.username}" es agente de ruta. Alertas de suscripción exclusivas para supervisores.`);
      return;
    }

    // Si se solicita forzar refresco, limpiar caché en memoria
    if (forceRefresh) {
      const curUser = this.getCurrentUser();
      const cacheKey = curUser ? `users_${curUser.username || curUser.id || 'anon'}` : null;
      if (cacheKey && this._memCache[cacheKey]) {
        delete this._memCache[cacheKey];
      }
    }

    // Candado en memoria (Concurrency Lock) para prevenir ejecuciones duplicadas en paralelo
    if (this._isEvaluatingCobro || window.isEvaluatingCobro) {
      console.log("🔒 [Evaluador de Cobro] Evaluación omitida: ya existe una ejecución activa en curso.");
      return;
    }

    this._isEvaluatingCobro = true;
    window.isEvaluatingCobro = true;

    try {
      const dbUser = (await this.getUserByUsername(user.username, false, forceRefresh)) || user;
      if (dbUser.bloqueado_por_mora === true || dbUser.bloqueado_por_mora === 'true') return;

      const infoVigencia = this.getDiasRestantes(dbUser);
      const diasRestantes = infoVigencia.diasExactos;

      // Si el servicio expiró (< 0 días restantes), suspender acceso por mora de forma automática
      if (diasRestantes < 0) {
        console.warn(`⛔ [Evaluador de Cobro] Usuario ${dbUser.username} sobrepasó la fecha de corte (${diasRestantes} días). Suspendiendo acceso...`);
        await this.toggleUserBloqueoMora(dbUser.username, true);
        return;
      }

      // Evaluar la cadena progresiva de 0, 1, 2, 3, 4 y 5 días (excluyendo la regla 'al_registrarse')
      if (diasRestantes >= 0 && diasRestantes <= 5) {
        const progs = await this.getProgramacionCobros();
        let regla = (progs || []).find(p => !this.isRegistroProgramacionCobro(p) && p.dias_previos === diasRestantes && p.activo !== false);

        if (!regla) {
          if (diasRestantes === 0) {
            regla = {
              id: 'prog_0d',
              dias_previos: 0,
              titulo: '⛔ ÚLTIMO DÍA - Corte de Servicio Hoy',
              mensaje: 'Atención: Hoy vence su suscripción en BulaPay. Por favor realice su pago durante el día para evitar la suspensión del servicio y sus rutas.',
              activo: true,
              prioridad: 'Alta'
            };
          } else {
            regla = {
              id: `prog_${diasRestantes}d`,
              dias_previos: diasRestantes,
              titulo: diasRestantes <= 3 ? `🚨 Advertencia Preventiva - Faltan ${diasRestantes} Días` : `📢 Recordatorio de Pago - Faltan ${diasRestantes} Días`,
              mensaje: `Estimado supervisor: Faltan ${diasRestantes} días para la fecha de corte de su suscripción BulaPay. Por favor efectúe el pago para mantener sus rutas y cobros activos.`,
              activo: true,
              prioridad: diasRestantes <= 3 ? 'Alta' : 'Media'
            };
          }
        }

        try {
          const userNotifs = await this.getNotificaciones(dbUser);
          const alreadyHasThisNotif = userNotifs.some(n => 
            n.categoria && n.categoria.includes(`Cobro Preventivo (${diasRestantes}d)`) &&
            (!n.created_at || (new Date() - new Date(n.created_at) < 24 * 60 * 60 * 1000))
          );

          if (!alreadyHasThisNotif) {
            console.log(`🔔 [Evaluador Interno de Cobro] Publicando aviso privado de ${diasRestantes} día(s) para usuario ${dbUser.username}`);
            await this.saveNotificacion({
              titulo: regla.titulo,
              mensaje: regla.mensaje,
              categoria: `Cobro Preventivo (${diasRestantes}d)`,
              target_username: dbUser.username,
              username: dbUser.username,
              user_id: dbUser.id || dbUser.username
            });
          }
        } catch(saveErr) {
          console.warn("⚠️ Aviso al guardar notificación en BD (continuando hacia alerta visual):", saveErr);
        }

        // Disparar Alerta Visual Invasiva (Popup / Modal con SweetAlert2) para la Cadena Progresiva (Días 0 a 5)
        const sessionKey = `bulapay_cobro_alert_${dbUser.username}_${diasRestantes}d_${infoVigencia.fechaCorteStr}`;
        if (!sessionStorage.getItem(sessionKey)) {
          sessionStorage.setItem(sessionKey, 'true');
          setTimeout(async () => {
            if (typeof Swal !== 'undefined') {
              Swal.fire({
                title: regla.titulo || `📢 Recordatorio de Pago - Faltan ${diasRestantes} Días`,
                text: regla.mensaje || `Le recordamos que restan ${diasRestantes} días para el vencimiento de su suscripción.`,
                icon: diasRestantes <= 2 ? 'error' : 'warning',
                showCancelButton: true,
                confirmButtonText: 'Pagar',
                confirmButtonColor: '#10b981', // Verde
                cancelButtonText: 'Continuar',
                cancelButtonColor: '#6b7280', // Gris
                allowOutsideClick: false,
                allowEscapeKey: false,
                background: '#0f172a',
                color: '#ffffff'
              }).then((result) => {
                if (result.isConfirmed) {
                  // Disparar modal estilizado de Cuentas de Recaudo con opción de copiar y WhatsApp
                  if (typeof window.showCuentasRecaudoModal === 'function') {
                    window.showCuentasRecaudoModal();
                  } else if (window.BulaPayDB && typeof window.BulaPayDB.showCuentasRecaudoModal === 'function') {
                    window.BulaPayDB.showCuentasRecaudoModal();
                  } else {
                    if (window.app && window.app.router && typeof window.app.router.navigate === 'function') {
                      window.app.router.navigate('cobros');
                    } else {
                      window.location.hash = '#cobros';
                    }
                  }
                }
              });
            } else {
              if (await window.showCrediConfirm(`${regla.titulo}\n\n${regla.mensaje}\n\n¿Desea ver las cuentas de recaudo para realizar su pago?`, "BulaPay")) {
                if (typeof window.showCuentasRecaudoModal === 'function') {
                  window.showCuentasRecaudoModal();
                } else if (window.app && window.app.router && typeof window.app.router.navigate === 'function') {
                  window.app.router.navigate('cobros');
                } else {
                  window.location.hash = '#cobros';
                }
              }
            }
          }, 500);
        }
      }
    } catch(e) {
      console.warn("⚠️ Error en evaluación automática interna de cobros:", e);
    } finally {
      this._isEvaluatingCobro = false;
      window.isEvaluatingCobro = false;
    }
  },

  async getSupervisorCajaGlobalData(supervisorId, filterRouteId = null) {
    const supabase = await initSupabase();
    const curUser = this.getCurrentUser();
    const supId = supervisorId || this.getSupervisorId() || (curUser ? await this.getSupervisorIdForUser(curUser) : null);
    if (!supId) {
      return {
        supervisorId: null,
        recaudoHoy: 0, carteraEnCalle: 0, interesesActivos: 0, inyeccionesTotales: 0,
        salidasTotales: 0, entradasExtra: 0, liquidCash: 0, patrimonioReal: 0,
        listaNegra: [], rutasCount: 0, agentesCount: 0, clientesCount: 0
      };
    }

    try {
      let agentUsernames = [];
      let routeIds = [];

      if (supabase) {
        const [{ data: agentesRuta }, { data: routesData }, { data: usersAgents }] = await Promise.all([
          supabase.from('agentes_ruta').select('username, ruta_id').eq('supervisor_id', supId),
          supabase.from('routes').select('id, capital, collected, agentUsername, agent_id').eq('supervisor_id', supId),
          supabase.from('users').select('username, routeId, role').in('role', ['Agente de Ruta', 'agent']).or(`supervisor_id.eq."${supId}",supervisor.eq."${supId}"`)
        ]);

        if (agentesRuta && agentesRuta.length > 0) {
          agentesRuta.forEach(a => {
            if (a.username) agentUsernames.push(a.username);
            if (a.ruta_id) routeIds.push(a.ruta_id);
          });
        }

        if (usersAgents && usersAgents.length > 0) {
          usersAgents.forEach(u => {
            if (u.username) agentUsernames.push(u.username);
            if (u.routeId) routeIds.push(u.routeId);
          });
        }

        if (routesData && routesData.length > 0) {
          routesData.forEach(r => {
            if (r.id) routeIds.push(r.id);
            if (r.agentUsername) agentUsernames.push(r.agentUsername);
            if (r.agent_id) agentUsernames.push(r.agent_id);
          });
        }
      } else {
        const localUsers = JSON.parse(localStorage.getItem('bulapay_users') || '[]');
        const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');

        localUsers.filter(u => u.supervisor === supId || u.supervisor_id === supId).forEach(u => {
          if (u.username) agentUsernames.push(u.username);
          if (u.routeId) routeIds.push(u.routeId);
        });

        localRoutes.filter(r => r.supervisor_id === supId).forEach(r => {
          if (r.id) routeIds.push(r.id);
        });
      }

      agentUsernames = [...new Set(agentUsernames)];
      routeIds = [...new Set(routeIds)];

      let clients = [];
      let payments = [];
      let cajaMovimientos = [];
      let capitalInjections = [];
      let routesList = [];

      if (supabase) {
        let cQuery = supabase.from('clients').select('*');
        if (routeIds.length > 0 && agentUsernames.length > 0) {
          cQuery = cQuery.or(`supervisor_id.eq.${supId},routeId.in.(${routeIds.join(',')}),agent_id.in.(${agentUsernames.join(',')})`);
        } else {
          cQuery = cQuery.or(`supervisor_id.eq.${supId}`);
        }

        let pQuery = supabase.from('payments').select('*');
        if (agentUsernames.length > 0) {
          pQuery = pQuery.or(`supervisor_id.eq.${supId},agent_id.in.(${agentUsernames.join(',')})`);
        } else {
          pQuery = pQuery.or(`supervisor_id.eq.${supId}`);
        }

        let movQuery = supabase.from('caja_movimientos').select('*');
        if (agentUsernames.length > 0) {
          movQuery = movQuery.or(`supervisor_id.eq.${supId},agent_id.eq.${supId},agent_id.in.(${agentUsernames.join(',')})`);
        } else {
          movQuery = movQuery.or(`supervisor_id.eq.${supId},agent_id.eq.${supId}`);
        }

        let injQuery = supabase.from('capital_injections').select('*');
        if (routeIds.length > 0) {
          injQuery = injQuery.or(`supervisor_id.eq.${supId},agent_id.eq.${supId},routeId.in.(${routeIds.join(',')}),route_id.in.(${routeIds.join(',')})`);
        } else {
          injQuery = injQuery.or(`supervisor_id.eq.${supId},agent_id.eq.${supId}`);
        }

        const rQuery = routeIds.length > 0 ? supabase.from('routes').select('*').in('id', routeIds) : Promise.resolve({ data: [] });

        const [{ data: cData }, { data: pData }, { data: movData }, { data: injData }, { data: rData }] = await Promise.all([
          cQuery,
          pQuery,
          movQuery,
          injQuery,
          rQuery
        ]);

        clients = cData || [];
        payments = pData || [];
        cajaMovimientos = movData || [];
        capitalInjections = injData || [];
        routesList = rData || [];
      } else {
        clients = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
        payments = JSON.parse(localStorage.getItem('bulapay_payments') || '[]');
        cajaMovimientos = JSON.parse(localStorage.getItem('bulapay_caja_movimientos') || '[]');
        capitalInjections = JSON.parse(localStorage.getItem('bulapay_capital_injections') || '[]');
        const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
        routesList = localRoutes.filter(r => routeIds.includes(r.id));
      }

      let supervisorClients = clients.filter(c => 
        c.supervisor_id === supId || 
        (c.routeId && routeIds.includes(c.routeId)) ||
        (c.agent_id && agentUsernames.includes(c.agent_id))
      );

      if (filterRouteId && String(filterRouteId).trim() !== '') {
        supervisorClients = supervisorClients.filter(c => c.routeId === filterRouteId);
        payments = payments.filter(p => p.routeId === filterRouteId || p.route_id === filterRouteId);
        capitalInjections = capitalInjections.filter(i => i.routeId === filterRouteId || i.route_id === filterRouteId);
        cajaMovimientos = cajaMovimientos.filter(m => m.routeId === filterRouteId || m.route_id === filterRouteId);
        routesList = routesList.filter(r => r.id === filterRouteId);
      }

      // Ventana estricta de la jornada operativa [06:00:00 AM hoy, 05:59:59.999 AM mañana)
      const shiftWindow = await this.getRouteOperationalShiftWindow(filterRouteId || (routesList[0]?.id || null));
      const hoyPayments = payments.filter(p => {
        if (!p) return false;
        if (this.isMigratedPayment(p, routesList)) return false;
        const pId = String(p.id || '').trim();
        if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return false;
        const pStatus = String(p.status || '').trim().toUpperCase();
        if (pStatus === 'NO PAGO' || pStatus === 'PENDIENTE' || pStatus === 'LIQUIDADO_MORA') return false;
        if (pStatus === 'LIQUIDADO_POR_RENOVACION' && !pId.startsWith('pay_renov_') && Number(p.installmentNumber) !== 999) return false;
        if (Number(p.amount || 0) <= 0) return false;
        const belongsToSup = p.supervisor_id === supId || (p.agent_id && agentUsernames.includes(p.agent_id));
        if (!belongsToSup) return false;

        return this.isRecordInOperationalShift(p, shiftWindow, true);
      });
      const recaudoHoy = hoyPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const carteraEnCalle = supervisorClients.reduce((sum, c) => sum + (Number(c.outstanding) || 0), 0);

      const interesesActivos = supervisorClients.reduce((sum, c) => {
        const totalDebt = Number(c.totalDebt || 0);
        const amount = Number(c.amount || 0);
        return sum + (totalDebt > amount ? totalDebt - amount : 0);
      }, 0);

      // Filtro de aislamiento estricto multi-tenancy (Supervisor / Tenant)
      capitalInjections = capitalInjections.filter(i => 
        i.supervisor_id === supId || 
        i.agent_id === supId || 
        (i.agent_id && agentUsernames.includes(i.agent_id)) ||
        (i.routeId && routeIds.includes(i.routeId)) ||
        (i.route_id && routeIds.includes(i.route_id))
      );

      cajaMovimientos = cajaMovimientos.filter(m =>
        !this.isMigratedCashMovement(m, routesList) && (
          m.supervisor_id === supId || 
          m.agent_id === supId || 
          (m.agent_id && agentUsernames.includes(m.agent_id)) ||
          (m.routeId && routeIds.includes(m.routeId)) ||
          (m.route_id && routeIds.includes(m.route_id))
        )
      );

      // Inyecciones totales (suma de todas las inyecciones de capital del supervisor actual)
      let inyeccionesTotales = capitalInjections
        .filter(i => Number(i.amount) > 0)
        .reduce((sum, i) => sum + Number(i.amount), 0);

      // Fallback para rutas legacy que tienen capital > 0 pero no registraron entrada previa en capital_injections
      routesList.forEach(r => {
        const cap = Number(r.capital || r.capital_asignado || 0);
        if (cap > 0) {
          const hasInjection = capitalInjections.some(i => (i.routeId === r.id || i.route_id === r.id) && Number(i.amount) > 0);
          if (!hasInjection) {
            inyeccionesTotales += cap;
          }
        }
      });

      // Retiros totales (salidas en capital_injections con monto negativo + salidas/egresos en caja_movimientos)
      const retirosInyecciones = capitalInjections
        .filter(i => Number(i.amount) < 0)
        .reduce((sum, i) => sum + Math.abs(Number(i.amount)), 0);

      const retirosMovimientos = cajaMovimientos
        .filter(m => (m.type === 'egreso' || m.type === 'salida' || m.tipo === 'salida') && !String(m.id || '').startsWith('mov_inj_ret_'))
        .reduce((sum, m) => sum + (Number(m.amount || m.monto) || 0), 0);

      const salidasTotales = retirosInyecciones + retirosMovimientos;

      const entradasExtra = cajaMovimientos
        .filter(m => m.type === 'ingreso' || m.type === 'entrada')
        .reduce((sum, m) => sum + (Number(m.amount || m.monto) || 0), 0);

      // Gestión de Caja Global = Inyecciones de Capital Totales - Retiros (+ Recaudo Hoy + Entradas Extra)
      const liquidCash = Math.max(0, inyeccionesTotales + entradasExtra + recaudoHoy - salidasTotales);
      const patrimonioReal = Math.round(liquidCash + carteraEnCalle + interesesActivos);

      const listaNegra = await this.getBlacklistedClients(filterRouteId || null);

      return {
        supervisorId: supId,
        recaudoHoy,
        carteraEnCalle,
        interesesActivos,
        inyeccionesTotales,
        salidasTotales,
        entradasExtra,
        liquidCash,
        patrimonioReal,
        listaNegra,
        rutasCount: routeIds.length,
        agentesCount: agentUsernames.length,
        clientesCount: supervisorClients.length
      };
    } catch (err) {
      console.error("Error al obtener Caja Global del Supervisor:", err);
      return {
        recaudoHoy: 0, carteraEnCalle: 0, interesesActivos: 0, liquidCash: 0, patrimonioReal: 0, listaNegra: []
      };
    }
  },

  async injectSupervisorCapital(amount, notes = '', routeId = null) {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    if (!currentUser) throw new Error('Sesión de supervisor requerida');
    const supId = this.getSupervisorId() || await this.getSupervisorIdForUser(currentUser) || currentUser.username;
    const cleanAmt = Math.round(Number(amount) || 0);
    const cleanRouteId = (routeId && routeId !== 'ALL') ? String(routeId).trim() : null;

    if (cleanRouteId) {
      return await this.injectCapitalToRoute(cleanRouteId, cleanAmt, notes || 'Inyección de capital de supervisor');
    }

    const record = {
      id: 'inj_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      amount: cleanAmt,
      agent_id: currentUser.username,
      supervisor_id: supId,
      notes: notes || 'Inyección de capital de supervisor',
      date: new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString()
    };

    if (supabase) {
      let { error } = await supabase.from('capital_injections').insert([record]);
      if (error && String(error.message || '').toLowerCase().includes('supervisor_id')) {
        const { supervisor_id, notes: _n, ...fallbackRec } = record;
        await supabase.from('capital_injections').insert([fallbackRec]);
      }
    }
    this.invalidateCache();

    const currentLocal = JSON.parse(localStorage.getItem('bulapay_capital_injections') || '[]');
    currentLocal.push(record);
    localStorage.setItem('bulapay_capital_injections', JSON.stringify(currentLocal));
    return record;
  },

  async recordSupervisorCashWithdrawal(amount, notes = '') {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    if (!currentUser) throw new Error('Sesión de supervisor requerida');
    const supId = this.getSupervisorId() || await this.getSupervisorIdForUser(currentUser) || currentUser.username;
    const cleanAmt = Math.round(Number(amount) || 0);
    const record = {
      id: 'mov_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      type: 'egreso',
      amount: cleanAmt,
      agent_id: currentUser.username,
      supervisor_id: supId,
      concept: notes || 'Retiro / Gasto de Supervisor',
      notes: notes || 'Retiro / Gasto de Supervisor',
      date: new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString()
    };

    if (supabase) {
      let { error } = await supabase.from('caja_movimientos').insert([record]);
      if (error && String(error.message || '').toLowerCase().includes('supervisor_id')) {
        const { supervisor_id, notes: _n, ...fallbackRec } = record;
        await supabase.from('caja_movimientos').insert([fallbackRec]);
      }
    }
    this.invalidateCache();

    const currentLocal = JSON.parse(localStorage.getItem('bulapay_caja_movimientos') || '[]');
    currentLocal.push(record);
    localStorage.setItem('bulapay_caja_movimientos', JSON.stringify(currentLocal));
    return record;
  },

  async injectCapitalToRoute(routeId, amount, notes = "Inyección de capital adicional") {
    const supabase = await initSupabase();
    const currentUser = this.getCurrentUser();
    const supId = this.getSupervisorId() || (currentUser ? currentUser.username : 'admin');
    const cleanAmount = Math.round(parseFloat(amount) || 0);
    if (cleanAmount <= 0) return;

    // 1. Obtener la ruta actual y actualizar su capital
    const route = await this.getRouteById(routeId);
    let newCapital = cleanAmount;
    if (route) {
      newCapital = (Number(route.capital || route.capital_base || route.capital_asignado) || 0) + cleanAmount;
    }

    if (supabase) {
      const { error: routeErr } = await supabase
        .from('routes')
        .update({ capital: newCapital })
        .eq('id', routeId);
      if (routeErr) console.error("Error al actualizar capital base de ruta:", routeErr);
    }
    this.invalidateCache('routes_');

    // Actualizar local storage de rutas
    const localRoutes = JSON.parse(localStorage.getItem('bulapay_routes') || '[]');
    const localRouteIndex = localRoutes.findIndex(r => r.id === routeId);
    if (localRouteIndex !== -1) {
      localRoutes[localRouteIndex].capital = newCapital;
      localStorage.setItem('bulapay_routes', JSON.stringify(localRoutes));
    }

    // 2. Registrar inyección en capital_injections
    const injectionRecord = {
      id: 'inj_route_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      amount: cleanAmount,
      supervisor_id: supId,
      agent_id: supId,
      route_id: String(routeId),
      routeId: String(routeId),
      notes: notes || "Inyección de capital adicional",
      date: new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString()
    };

    if (supabase) {
      const { error: injErr } = await supabase
        .from('capital_injections')
        .insert([injectionRecord]);
      if (injErr) console.error("Error al insertar en capital_injections:", injErr);
    }

    const currentLocalInjections = JSON.parse(localStorage.getItem('bulapay_capital_injections') || '[]');
    currentLocalInjections.push(injectionRecord);
    localStorage.setItem('bulapay_capital_injections', JSON.stringify(currentLocalInjections));

    try {
      window.dispatchEvent(new CustomEvent('bulapay-capital-updated', { detail: { routeId, newCapital } }));
      const bc = new BroadcastChannel('bulapay_sync');
      bc.postMessage({ type: 'capital-updated', routeId, newCapital });
      bc.close();
    } catch (_) {}

    return { newCapital, injectionRecord };
  },

  // =========================================================================
  // SISTEMA DE CÓDIGOS DE REFERIDOS Y DESCUENTOS (SUPERVISOR / INDEPENDIENTE)
  // Exclusivo para Supervisor ($100.000/mes) y Agente Independiente ($50.000/mes)
  // =========================================================================
  REFERRAL_WELCOME_CATEGORY: 'REFERRAL_BIENVENIDA',
  REFERRAL_DISCOUNT_CATEGORY: 'REFERRAL_DESCUENTO',

  getReferralEligibleRoleKey(userOrRole) {
    if (!userOrRole) return null;
    const isObj = typeof userOrRole === 'object';
    const rawRole = String(isObj ? (userOrRole.role || userOrRole.rol || '') : userOrRole).trim();
    const roleLower = rawRole.toLowerCase();
    const uname = isObj ? String(userOrRole.username || '').trim().toLowerCase() : '';

    if (uname === 'admin' || roleLower === 'superadministrador' || roleLower === 'superadmin') {
      return null;
    }
    if (
      roleLower === 'agente de ruta' ||
      roleLower === 'agente_ruta' ||
      roleLower === 'agent' ||
      roleLower === 'agente' ||
      roleLower === 'cobrador'
    ) {
      return null;
    }
    if (
      roleLower === 'otros (comercios, compraventas, mercados)' ||
      roleLower === 'comercio independiente' ||
      (roleLower.includes('comercio') && !roleLower.includes('independiente')) ||
      roleLower.includes('vitrina')
    ) {
      return null;
    }
    if (
      roleLower === 'agente independiente' ||
      roleLower === 'agente_independiente' ||
      roleLower === 'independiente'
    ) {
      return 'agente_independiente';
    }
    if (
      roleLower === 'usuario supervisor' ||
      roleLower === 'supervisor' ||
      roleLower === 'administrador' ||
      roleLower === 'administrador de rutas' ||
      (roleLower.includes('supervisor') && !roleLower.includes('independiente'))
    ) {
      return 'supervisor';
    }
    return null;
  },

  getMonthlyBasePriceForRole(roleOrUser) {
    const key = (roleOrUser === 'supervisor' || roleOrUser === 'agente_independiente')
      ? roleOrUser
      : this.getReferralEligibleRoleKey(roleOrUser);
    if (key === 'supervisor') return 100000;
    if (key === 'agente_independiente') return 50000;
    return 0;
  },

  calculateReferralDiscountSummary(referrerUser, newUser) {
    const newRoleKey = this.getReferralEligibleRoleKey(newUser) || (newUser?.rol_nuevo_usuario || 'supervisor');
    const refRoleKey = this.getReferralEligibleRoleKey(referrerUser) || 'supervisor';

    const newBasePrice = this.getMonthlyBasePriceForRole(newRoleKey);
    const newDiscountPct = 20;
    const newDiscountAmount = Math.round(newBasePrice * (newDiscountPct / 100));
    const newFinalPrice = Math.max(0, newBasePrice - newDiscountAmount);

    const refBasePrice = this.getMonthlyBasePriceForRole(refRoleKey);
    const refAddedPct = 10;
    const refCurrentAccumPct = Math.max(0, Number(referrerUser?.descuento_acumulado_pct || 0));
    const refNewAccumPct = refCurrentAccumPct + refAddedPct;
    const refAppliedNextCyclePct = Math.min(100, refNewAccumPct);
    const refOverflowFuturePct = Math.max(0, refNewAccumPct - 100);
    const refSingleReferralPrice = Math.round(refBasePrice * 0.90);
    const refNextCycleDiscountAmount = Math.round(refBasePrice * (refAppliedNextCyclePct / 100));
    const refNextCycleFinalPrice = Math.max(0, refBasePrice - refNextCycleDiscountAmount);

    return {
      newRoleKey,
      newRoleLabel: newRoleKey === 'agente_independiente' ? 'Agente Independiente' : 'Supervisor',
      newBasePrice,
      newDiscountPct,
      newDiscountAmount,
      newFinalPrice,
      refRoleKey,
      refRoleLabel: refRoleKey === 'agente_independiente' ? 'Agente Independiente' : 'Supervisor',
      refBasePrice,
      refAddedPct,
      refCurrentAccumPct,
      refNewAccumPct,
      refAppliedNextCyclePct,
      refOverflowFuturePct,
      refSingleReferralPrice,
      refNextCycleDiscountAmount,
      refNextCycleFinalPrice
    };
  },

  generatePersonalReferralCode(username = '') {
    const cleanUser = String(username || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 4) || 'USER';
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return `BULA-${cleanUser}${suffix}`;
  },

  async ensureUserReferralCode(user, options = {}) {
    if (!user || (!user.username && !user.documentNumber && !user.cedula)) return null;
    if (!this.getReferralEligibleRoleKey(user)) return null;

    const preferSupabase = Boolean(options && options.preferSupabase);
    if (!preferSupabase && user.codigo_referido && String(user.codigo_referido).trim()) {
      return String(user.codigo_referido).trim().toUpperCase();
    }

    const supabase = await initSupabase();
    const uname = String(user.username || '').trim();
    const docNum = String(user.documentNumber || user.cedula || '').trim();

    // Consultar primero si ya existe en Supabase (por username exacto, ilike o cédula)
    let resolvedUsername = uname;
    if (supabase) {
      try {
        let fresh = null;
        if (uname) {
          const r1 = await supabase
            .from('users')
            .select('username, codigo_referido, descuento_acumulado_pct')
            .eq('username', uname)
            .maybeSingle();
          if (!r1.error && r1.data) fresh = r1.data;
          if (!fresh) {
            const r2 = await supabase
              .from('users')
              .select('username, codigo_referido, descuento_acumulado_pct')
              .ilike('username', uname)
              .limit(1);
            if (!r2.error && Array.isArray(r2.data) && r2.data.length > 0) fresh = r2.data[0];
          }
        }
        if (!fresh && docNum) {
          const r3 = await supabase
            .from('users')
            .select('username, codigo_referido, descuento_acumulado_pct')
            .eq('documentNumber', docNum)
            .limit(1);
          if (!r3.error && Array.isArray(r3.data) && r3.data.length > 0) fresh = r3.data[0];
        }
        if (fresh && fresh.username) {
          resolvedUsername = String(fresh.username).trim();
        }
        if (fresh && fresh.codigo_referido && String(fresh.codigo_referido).trim()) {
          const existingCode = String(fresh.codigo_referido).trim().toUpperCase();
          user.codigo_referido = existingCode;
          if (fresh.descuento_acumulado_pct !== undefined && fresh.descuento_acumulado_pct !== null) {
            user.descuento_acumulado_pct = Number(fresh.descuento_acumulado_pct) || 0;
          }
          const cur = this.getCurrentUser();
          if (cur && (
            (resolvedUsername && String(cur.username || '').toLowerCase() === resolvedUsername.toLowerCase()) ||
            (uname && String(cur.username || '').toLowerCase() === uname.toLowerCase())
          )) {
            cur.codigo_referido = existingCode;
            cur.descuento_acumulado_pct = user.descuento_acumulado_pct || 0;
            this.setCurrentUser(cur);
          }
          return existingCode;
        }
      } catch (_) {}
    }

    if (user.codigo_referido && String(user.codigo_referido).trim() && !supabase) {
      return String(user.codigo_referido).trim().toUpperCase();
    }

    // Generar código único y persistirlo en users
    let generatedCode = this.generatePersonalReferralCode(resolvedUsername || uname || docNum);
    if (supabase) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const { data: clash } = await supabase
            .from('users')
            .select('username')
            .ilike('codigo_referido', generatedCode)
            .limit(1);
          if (!clash || clash.length === 0) break;
          generatedCode = this.generatePersonalReferralCode(resolvedUsername || uname || docNum);
        } catch (_) {
          break;
        }
      }

      try {
        let updErr = null;
        if (resolvedUsername) {
          const res = await supabase
            .from('users')
            .update({ codigo_referido: generatedCode })
            .eq('username', resolvedUsername);
          updErr = res.error;
        } else if (docNum) {
          const res = await supabase
            .from('users')
            .update({ codigo_referido: generatedCode })
            .eq('documentNumber', docNum);
          updErr = res.error;
        }
        if (!updErr) {
          user.codigo_referido = generatedCode;
          const cur = this.getCurrentUser();
          if (cur && (
            (resolvedUsername && String(cur.username || '').toLowerCase() === resolvedUsername.toLowerCase()) ||
            (uname && String(cur.username || '').toLowerCase() === uname.toLowerCase())
          )) {
            cur.codigo_referido = generatedCode;
            this.setCurrentUser(cur);
          }
        }
      } catch (eUpd) {
        console.warn('Aviso al persistir codigo_referido en users:', eUpd);
      }
    }

    user.codigo_referido = generatedCode;
    return generatedCode;
  },

  async validateReferralCode(rawCode, excludeUsername = '') {
    const cleanCode = String(rawCode || '').trim().toUpperCase();
    if (!cleanCode) {
      return { valid: true, empty: true, code: '', referrer: null, referrerRoleKey: null };
    }

    try {
      const supabase = await initSupabase();
      if (!supabase) {
        return { valid: false, reason: 'No se pudo conectar con Supabase para validar el código de referido.' };
      }

      const { data, error } = await supabase
        .from('users')
        .select('*')
        .ilike('codigo_referido', cleanCode)
        .limit(5);

      if (error) {
        console.warn('Aviso validando codigo_referido:', error.message || error);
        return { valid: false, reason: 'No se pudo verificar el código de referido en la base de datos.' };
      }

      const matched = (data || []).find(u => String(u?.codigo_referido || '').trim().toUpperCase() === cleanCode) || (data && data[0]) || null;
      if (!matched) {
        return { valid: false, reason: `El código "${cleanCode}" no existe en BulaPay.` };
      }

      if (excludeUsername && String(matched.username || '').trim().toLowerCase() === String(excludeUsername).trim().toLowerCase()) {
        return { valid: false, reason: 'No puedes usar tu propio código de referido.' };
      }

      const refRoleKey = this.getReferralEligibleRoleKey(matched);
      if (!refRoleKey) {
        return { valid: false, reason: 'El código ingresado no pertenece a una cuenta Supervisor ni Agente Independiente.' };
      }

      // Verificar que la cuenta dueña del código NO esté suspendida por impago
      const diasInfo = typeof this.getDiasRestantes === 'function'
        ? this.getDiasRestantes(matched)
        : { status: 'activo', dias: 30 };
      const estadoSusLower = String(matched.estado_suscripcion || '').trim().toLowerCase();
      const isSuspended =
        matched.bloqueado_por_mora === true ||
        matched.bloqueado_por_mora === 'true' ||
        estadoSusLower.includes('suspendid') ||
        (diasInfo && diasInfo.status === 'suspendido');

      if (isSuspended) {
        return { valid: false, reason: 'La cuenta dueña de este código se encuentra suspendida por impago.' };
      }

      return {
        valid: true,
        empty: false,
        code: String(matched.codigo_referido || cleanCode).trim().toUpperCase(),
        referrer: matched,
        referrerRoleKey: refRoleKey
      };
    } catch (err) {
      console.error('Error validando código de referido:', err);
      return { valid: false, reason: 'Ocurrió un error al validar el código de referido.' };
    }
  },

  async createReferralRedemption({ referrerUser, newUser, codigoUsado }) {
    if (!referrerUser || !referrerUser.username || !newUser || !newUser.username) return null;
    const newRoleKey = this.getReferralEligibleRoleKey(newUser);
    const refRoleKey = this.getReferralEligibleRoleKey(referrerUser);
    if (!newRoleKey || !refRoleKey) return null;

    const referidorId = String(referrerUser.username).trim();
    const nuevoUsuarioId = String(newUser.username).trim();
    if (referidorId.toLowerCase() === nuevoUsuarioId.toLowerCase()) return null;

    const supabase = await initSupabase();
    if (!supabase) return null;

    const row = {
      referidor_id: referidorId,
      nuevo_usuario_id: nuevoUsuarioId,
      codigo_usado: String(codigoUsado || referrerUser.codigo_referido || '').trim().toUpperCase(),
      rol_nuevo_usuario: newRoleKey,
      estado: 'pendiente',
      fecha_registro: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from('referidos_descuentos')
      .insert([row])
      .select();

    if (error) {
      console.error('❌ Error registrando canje en referidos_descuentos:', error);
      return null;
    }
    return (data && data[0]) ? data[0] : row;
  },

  async sendPrivateReferralNotification({ targetUsername, titulo, mensaje, categoria = 'REFERRAL_DESCUENTO', tipo_mensaje = 'alerta' }) {
    const cleanTarget = String(targetUsername || '').trim();
    if (!cleanTarget || !titulo || !mensaje) return null;
    try {
      return await this.saveNotificacion({
        titulo,
        mensaje,
        categoria,
        tipo_mensaje,
        target_username: cleanTarget,
        username: cleanTarget
      });
    } catch (err) {
      console.warn(`Aviso enviando notificación privada de referido a ${cleanTarget}:`, err);
      return null;
    }
  },

  async sendWelcomeReferralNotification(newUser) {
    if (!newUser || !newUser.username) return null;
    const roleKey = this.getReferralEligibleRoleKey(newUser);
    if (!roleKey) return null;

    return await this.sendPrivateReferralNotification({
      targetUsername: newUser.username,
      categoria: this.REFERRAL_WELCOME_CATEGORY,
      tipo_mensaje: 'oferta_descuento',
      titulo: '🎁 ¡Bienvenido a BulaPay! Gana descuentos ilimitados',
      mensaje: '¡Hola! Gracias por confiar en BulaPay. Te invitamos a obtener y compartir tu código de descuento personal: por cada nuevo amigo (Supervisor o Independiente) que se registre con tu código, tú ganas un 10% de descuento en tu próximo mes y él recibe un 20% en su primera cuota. ¡Compártelo sin límite!'
    });
  },

  async getPendingReferidosDescuentos() {
    try {
      const supabase = await initSupabase();
      if (!supabase) return [];
      let { data, error } = await supabase
        .from('referidos_descuentos')
        .select('*')
        .ilike('estado', 'pendiente')
        .order('fecha_registro', { ascending: false });

      if (error) {
        console.warn('Aviso consultando referidos_descuentos con order, reintentando sin order:', error.message || error);
        const fallback = await supabase
          .from('referidos_descuentos')
          .select('*')
          .ilike('estado', 'pendiente');
        if (!fallback.error) {
          data = fallback.data;
          error = null;
        }
      }

      if (error) {
        console.warn('Aviso consultando referidos_descuentos pendientes:', error.message || error);
        return [];
      }
      const rows = Array.isArray(data) ? data : [];
      console.log(`🔔 [Referidos Superadmin] Solicitudes pendientes obtenidas: ${rows.length}`);
      return rows;
    } catch (err) {
      console.warn('Error en getPendingReferidosDescuentos:', err);
      return [];
    }
  },

  async getApprovedReferredUsernamesSet() {
    const out = new Set();
    try {
      const supabase = await initSupabase();
      if (!supabase) return out;
      const { data, error } = await supabase
        .from('referidos_descuentos')
        .select('nuevo_usuario_id, estado')
        .ilike('estado', 'aprobado');
      if (!error && Array.isArray(data)) {
        data.forEach(r => {
          const uname = String(r?.nuevo_usuario_id || '').trim().toLowerCase();
          if (uname) out.add(uname);
        });
      }
    } catch (_) {}
    return out;
  },

  async getActiveSubscriptionDiscount(userOrUsername) {
    let baseUser = (typeof userOrUsername === 'string')
      ? { username: userOrUsername }
      : (userOrUsername || this.getCurrentUser() || {});
    const uname = String(baseUser?.username || '').trim();
    let freshUser = { ...baseUser };

    try {
      const supabase = await initSupabase();
      if (supabase && uname) {
        let row = null;
        const r1 = await supabase.from('users').select('*').eq('username', uname).maybeSingle();
        if (!r1.error && r1.data) row = r1.data;
        if (!row) {
          const r2 = await supabase.from('users').select('*').ilike('username', uname).limit(1);
          if (!r2.error && Array.isArray(r2.data) && r2.data.length > 0) row = r2.data[0];
        }
        if (row) freshUser = { ...freshUser, ...row };

        // Fallback seguro para usuarios referidos ya aprobados en Ciclo 1 antes de la columna descuento_primera_cuota_pct
        const currentFirstPct = Math.max(0, Number(freshUser.descuento_primera_cuota_pct || 0));
        const cicloNum = Number(freshUser.ciclo_actual || 1);
        if (currentFirstPct === 0 && cicloNum <= 1) {
          const { data: apprRefs } = await supabase
            .from('referidos_descuentos')
            .select('id, estado')
            .ilike('nuevo_usuario_id', freshUser.username || uname)
            .ilike('estado', 'aprobado')
            .limit(1);
          if (Array.isArray(apprRefs) && apprRefs.length > 0) {
            freshUser.descuento_primera_cuota_pct = 20;
            try {
              await supabase
                .from('users')
                .update({ descuento_primera_cuota_pct: 20 })
                .eq('username', freshUser.username || uname);
            } catch (_) {}
          }
        }
      }
    } catch (e) {
      console.warn('Aviso consultando descuento activo de suscripción:', e);
    }

    const valorBase = this.getSubscriptionBaseFee(freshUser);
    const descuentoPrimeraCuotaPct = Math.max(0, Number(freshUser.descuento_primera_cuota_pct || 0));
    const descuentoReferidoPct = Math.max(0, Number(freshUser.descuento_acumulado_pct || 0));
    const porcentajeBruto = descuentoPrimeraCuotaPct + descuentoReferidoPct;
    const porcentajeDescuento = Math.min(100, Math.max(0, porcentajeBruto));
    const excedentePct = Math.max(0, porcentajeBruto - 100);
    const montoDescuento = Math.round((valorBase * porcentajeDescuento) / 100);
    const valorFinal = Math.max(0, Math.round(valorBase - montoDescuento));

    // Sincronizar sesión local si corresponde al usuario logueado
    try {
      const cur = this.getCurrentUser();
      if (cur && uname && String(cur.username || '').trim().toLowerCase() === uname.toLowerCase()) {
        cur.descuento_acumulado_pct = descuentoReferidoPct;
        cur.descuento_primera_cuota_pct = descuentoPrimeraCuotaPct;
        this.setCurrentUser(cur);
      }
    } catch (_) {}

    return {
      valorBase,
      descuentoPrimeraCuotaPct,
      descuentoReferidoPct,
      porcentajeDescuento,
      montoDescuento,
      valorFinal,
      excedentePct,
      freshUser
    };
  },

  async approveReferralRedemption(redemptionId, referrerUserOverride = null, newUserOverride = null) {
    if (!redemptionId) throw new Error('ID de solicitud de referido inválido.');
    const supabase = await initSupabase();
    if (!supabase) throw new Error('No se pudo conectar con Supabase.');

    const { data: refRow, error: fetchErr } = await supabase
      .from('referidos_descuentos')
      .select('*')
      .eq('id', redemptionId)
      .maybeSingle();

    if (fetchErr || !refRow) {
      throw new Error('No se encontró la solicitud de descuento en referidos_descuentos.');
    }
    if (String(refRow.estado || '').toLowerCase() !== 'pendiente') {
      throw new Error(`Esta solicitud ya fue procesada (estado actual: ${refRow.estado}).`);
    }

    const referidorId = String(refRow.referidor_id || '').trim();
    const nuevoUsuarioId = String(refRow.nuevo_usuario_id || '').trim();
    const codigoUsado = String(refRow.codigo_usado || '').trim().toUpperCase();
    const nowIso = new Date().toISOString();

    // Obtener perfiles actualizados de dueño del código y nuevo cliente
    let referrerUser = referrerUserOverride;
    let newUser = newUserOverride;
    try {
      const { data: usersData } = await supabase
        .from('users')
        .select('*')
        .in('username', [referidorId, nuevoUsuarioId]);
      if (Array.isArray(usersData)) {
        const foundRef = usersData.find(u => String(u.username || '').toLowerCase() === referidorId.toLowerCase());
        const foundNew = usersData.find(u => String(u.username || '').toLowerCase() === nuevoUsuarioId.toLowerCase());
        if (foundRef) referrerUser = foundRef;
        if (foundNew) newUser = foundNew;
      }
    } catch (_) {}

    const currentAccumPct = Math.max(0, Number(referrerUser?.descuento_acumulado_pct || 0));
    const newAccumPct = currentAccumPct + 10;

    // 1. Marcar canje como aprobado
    let { error: updRefErr } = await supabase
      .from('referidos_descuentos')
      .update({ estado: 'aprobado', fecha_resolucion: nowIso })
      .eq('id', redemptionId)
      .eq('estado', 'pendiente');

    if (updRefErr && String(updRefErr.message || '').toLowerCase().includes('fecha_resolucion')) {
      const retry = await supabase
        .from('referidos_descuentos')
        .update({ estado: 'aprobado' })
        .eq('id', redemptionId)
        .eq('estado', 'pendiente');
      updRefErr = retry.error;
    }
    if (updRefErr) {
      throw new Error(`No se pudo aprobar la solicitud: ${updRefErr.message}`);
    }

    // 2. Sumar +10% al descuento_acumulado_pct del dueño del código
    const { error: updUserErr } = await supabase
      .from('users')
      .update({ descuento_acumulado_pct: newAccumPct })
      .eq('username', referidorId);

    if (updUserErr) {
      throw new Error(`Se aprobó el registro pero falló la actualización del descuento acumulado: ${updUserErr.message}`);
    }

    // 2b. Asignar 20% de descuento de primera cuota al nuevo usuario referido (por separado)
    const newFirstQuotaPct = Math.max(20, Number(newUser?.descuento_primera_cuota_pct || 0));
    if (nuevoUsuarioId) {
      let { error: updNewUserErr } = await supabase
        .from('users')
        .update({ descuento_primera_cuota_pct: newFirstQuotaPct })
        .eq('username', nuevoUsuarioId);

      if (updNewUserErr && String(updNewUserErr.message || '').toLowerCase().includes('descuento_primera_cuota_pct')) {
        // Fallback si la columna descuento_primera_cuota_pct aún no fue creada en Supabase
        const curNewAccum = Math.max(0, Number(newUser?.descuento_acumulado_pct || 0));
        const retryNew = await supabase
          .from('users')
          .update({ descuento_acumulado_pct: curNewAccum + 20 })
          .eq('username', nuevoUsuarioId);
        updNewUserErr = retryNew.error;
      }
      if (updNewUserErr) {
        console.warn('⚠️ Aviso al guardar 20% de primera cuota en el usuario referido:', updNewUserErr.message || updNewUserErr);
      }
    }

    const nombreNuevo = String(newUser?.name || nuevoUsuarioId).trim();
    const nombreReferidor = String(referrerUser?.name || referidorId).trim();

    // 3. Notificación privada al dueño del código (+10%)
    await this.sendPrivateReferralNotification({
      targetUsername: referidorId,
      categoria: this.REFERRAL_DISCOUNT_CATEGORY,
      titulo: '🎉 ¡Descuento del 10% aprobado!',
      mensaje: `¡Felicidades! Obtuviste un 10% de descuento con tu código ${codigoUsado} usado por ${nombreNuevo}. Tu próximo mes te saldrá con descuento.`
    });

    // 4. Notificación privada al nuevo cliente (20% en su primera cuota)
    await this.sendPrivateReferralNotification({
      targetUsername: nuevoUsuarioId,
      categoria: this.REFERRAL_DISCOUNT_CATEGORY,
      titulo: '🎉 ¡Descuento del 20% aprobado en tu primera cuota!',
      mensaje: `¡Felicidades! Obtuviste un 20% de descuento en tu primera cuota con el código ${codigoUsado} de ${nombreReferidor}. Obtén tu propio código y compártelo: ¡gana un 10% ilimitado por cada referido!`
    });

    this.invalidateCache();
    return {
      ok: true,
      redemptionId,
      referidorId,
      nuevoUsuarioId,
      codigoUsado,
      newAccumPct,
      newFirstQuotaPct,
      summary: this.calculateReferralDiscountSummary(
        { ...(referrerUser || { username: referidorId }), descuento_acumulado_pct: currentAccumPct },
        newUser || { username: nuevoUsuarioId, rol_nuevo_usuario: refRow.rol_nuevo_usuario }
      )
    };
  },

  async rejectReferralRedemption(redemptionId) {
    if (!redemptionId) throw new Error('ID de solicitud de referido inválido.');
    const supabase = await initSupabase();
    if (!supabase) throw new Error('No se pudo conectar con Supabase.');

    const nowIso = new Date().toISOString();
    let { error } = await supabase
      .from('referidos_descuentos')
      .update({ estado: 'rechazado', fecha_resolucion: nowIso })
      .eq('id', redemptionId);

    if (error && String(error.message || '').toLowerCase().includes('fecha_resolucion')) {
      const retry = await supabase
        .from('referidos_descuentos')
        .update({ estado: 'rechazado' })
        .eq('id', redemptionId);
      error = retry.error;
    }

    if (error) {
      throw new Error(`No se pudo rechazar la solicitud: ${error.message}`);
    }
    return { ok: true, redemptionId };
  },

  // ==========================================
  // CENTRO DE AYUDA CON VIDEOS CORTOS (SUPABASE: public.ayuda_videos)
  // ==========================================
  AYUDA_VIDEOS_CATALOG: [
    // Supervisor (10)
    { rol: 'supervisor', clave: 'sup_crear_rutas', titulo: 'Cómo crear rutas', orden: 1, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_recorrido_bulapay', titulo: 'Recorrido por BulaPay (Supervisor)', orden: 2, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_cierre_caja', titulo: 'Cierre de caja', orden: 3, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_agentes_activos', titulo: 'Agentes activos', orden: 4, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_capital_inyectado', titulo: 'Capital inyectado', orden: 5, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_lista_negra', titulo: 'Lista negra', orden: 6, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_mapa_tiempo_real', titulo: 'Mapa en tiempo real', orden: 7, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_gestionar_rutas', titulo: 'Gestionar rutas', orden: 8, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_pagos_descuentos', titulo: 'Pagos y descuentos', orden: 9, facebook_url: '' },
    { rol: 'supervisor', clave: 'sup_horarios_rutas', titulo: 'Configuración de horarios de apertura de rutas', orden: 10, facebook_url: '' },

    // Agente de Ruta (7)
    { rol: 'agente_ruta', clave: 'ruta_cobrar_cuota', titulo: 'Cobrar cuota', orden: 1, facebook_url: '' },
    { rol: 'agente_ruta', clave: 'ruta_registrar_pago', titulo: 'Registrar pago', orden: 2, facebook_url: '' },
    { rol: 'agente_ruta', clave: 'ruta_pago_masivo', titulo: 'Pago masivo', orden: 3, facebook_url: '' },
    { rol: 'agente_ruta', clave: 'ruta_carton_renovado', titulo: 'Cartón renovado', orden: 4, facebook_url: '' },
    { rol: 'agente_ruta', clave: 'ruta_liquidar_lista_negra', titulo: 'Cartón liquidar y lista negra', orden: 5, facebook_url: '' },
    { rol: 'agente_ruta', clave: 'ruta_cierre_seguimiento', titulo: 'Cierre de caja / Seguimiento diario', orden: 6, facebook_url: '' },
    { rol: 'agente_ruta', clave: 'ruta_recorrido_bulapay', titulo: 'Recorrido por BulaPay (Agente de Ruta)', orden: 7, facebook_url: '' },

    // Agente Independiente (13)
    { rol: 'agente_independiente', clave: 'indep_cobrar_cuota', titulo: 'Cobrar cuota', orden: 1, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_registrar_pago', titulo: 'Registrar pago', orden: 2, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_pago_masivo', titulo: 'Pago masivo', orden: 3, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_carton_renovado', titulo: 'Cartón renovado', orden: 4, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_liquidar_lista_negra', titulo: 'Cartón liquidar y lista negra', orden: 5, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_cierre_seguimiento', titulo: 'Cierre de caja / Seguimiento diario', orden: 6, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_recorrido_bulapay', titulo: 'Recorrido por BulaPay (Independiente)', orden: 7, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_mi_panel_recorrido', titulo: 'Mi panel y recorrido', orden: 8, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_funcionamiento_caja', titulo: 'Funcionamiento de la caja', orden: 9, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_registro_clientes_historial', titulo: 'Registro de clientes e historial', orden: 10, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_patrimonio', titulo: 'Patrimonio', orden: 11, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_lista_negra', titulo: 'Lista negra', orden: 12, facebook_url: '' },
    { rol: 'agente_independiente', clave: 'indep_pagos_renovacion', titulo: 'Pagos y renovación', orden: 13, facebook_url: '' }
  ],

  getDefaultAyudaVideosCatalog(rolFilter = null) {
    const cleanRol = rolFilter ? String(rolFilter).trim() : '';
    return this.AYUDA_VIDEOS_CATALOG
      .filter(item => !cleanRol || item.rol === cleanRol)
      .map(item => ({ ...item }))
      .sort((a, b) => Number(a.orden) - Number(b.orden));
  },

  resolveAyudaRoleKey(user = null) {
    const u = user || this.getCurrentUser();
    if (!u) return null;
    if (window.app && window.app.router && typeof window.app.router.getUserRoleKey === 'function') {
      const k = window.app.router.getUserRoleKey(u);
      if (k === 'supervisor' || k === 'agente_ruta' || k === 'agente_independiente') return k;
      return null;
    }
    const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
    if (roleLower === 'agente independiente' || roleLower === 'agente_independiente' || roleLower === 'independiente') return 'agente_independiente';
    if (roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador') return 'agente_ruta';
    if (roleLower === 'usuario supervisor' || roleLower === 'supervisor' || roleLower === 'administrador' || roleLower === 'administrador de rutas' || (roleLower.includes('supervisor') && !roleLower.includes('independiente') && !roleLower.includes('superadmin'))) return 'supervisor';
    return null;
  },

  async getAyudaVideos(rolFilter = null) {
    const cleanRol = rolFilter ? String(rolFilter).trim() : '';
    const defaults = this.getDefaultAyudaVideosCatalog(cleanRol);
    const byClave = new Map(defaults.map(item => [item.clave, { ...item }]));

    try {
      const supabase = await initSupabase();
      if (supabase) {
        let query = supabase
          .from('ayuda_videos')
          .select('id, rol, clave, titulo, orden, facebook_url, updated_at')
          .order('orden', { ascending: true });
        if (cleanRol) {
          query = query.eq('rol', cleanRol);
        }
        const { data, error } = await query;
        if (!error && Array.isArray(data)) {
          data.forEach(row => {
            if (!row || !row.clave) return;
            const existing = byClave.get(row.clave) || {};
            byClave.set(row.clave, {
              id: row.id || existing.id || null,
              rol: row.rol || existing.rol,
              clave: row.clave,
              titulo: row.titulo || existing.titulo || row.clave,
              orden: Number(row.orden ?? existing.orden ?? 99),
              facebook_url: String(row.facebook_url || '').trim(),
              updated_at: row.updated_at || null
            });
          });
        } else if (error) {
          console.warn('⚠️ [Ayuda] Aviso leyendo ayuda_videos en Supabase:', error.message || error);
        }
      }
    } catch (e) {
      console.warn('⚠️ [Ayuda] Error consultando ayuda_videos:', e);
    }

    return Array.from(byClave.values())
      .filter(item => !cleanRol || item.rol === cleanRol)
      .sort((a, b) => Number(a.orden) - Number(b.orden));
  },

  async saveAyudaVideos(items, adminCedula = '1121338578') {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return { ok: true, updated: 0 };

    const supabase = await initSupabase();
    if (!supabase) {
      throw new Error('No se pudo conectar con Supabase para guardar los enlaces de ayuda.');
    }

    const nowIso = new Date().toISOString();
    const sanitized = list.map(item => ({
      rol: String(item.rol || '').trim(),
      clave: String(item.clave || '').trim(),
      titulo: String(item.titulo || '').trim(),
      orden: Number(item.orden) || 1,
      facebook_url: String(item.facebook_url || '').trim(),
      updated_at: nowIso
    })).filter(it => it.rol && it.clave && it.titulo);

    // 1. Intentar vía RPC SECURITY DEFINER (permite actualizar desde #superadmin con políticas RLS estrictas)
    try {
      const { data, error } = await supabase.rpc('admin_upsert_ayuda_videos', {
        p_admin_cedula: String(adminCedula || '1121338578'),
        p_items: sanitized
      });
      if (!error) {
        return data || { ok: true, updated: sanitized.length };
      }
      const errCode = String(error.code || '').toUpperCase();
      const errMsg = String(error.message || '').toLowerCase();
      const isMissingRpc = errCode === 'PGRST202' || errCode === '42883' || errMsg.includes('admin_upsert_ayuda_videos');
      if (!isMissingRpc) {
        throw new Error(error.message || 'No se pudieron actualizar los enlaces en ayuda_videos.');
      }
    } catch (rpcErr) {
      const msg = String(rpcErr && rpcErr.message ? rpcErr.message : rpcErr).toLowerCase();
      if (!msg.includes('admin_upsert_ayuda_videos') && !msg.includes('pgrst202') && !msg.includes('42883')) {
        throw rpcErr;
      }
    }

    // 2. Fallback directo si existe política de escritura autenticada en ayuda_videos
    const { error: upsertErr } = await supabase
      .from('ayuda_videos')
      .upsert(sanitized, { onConflict: 'clave' });

    if (upsertErr) {
      const msg = String(upsertErr.message || '');
      if (String(upsertErr.code || '') === 'PGRST205' || msg.includes('ayuda_videos')) {
        throw new Error('La tabla public.ayuda_videos aún no ha sido creada en Supabase. Ejecuta el script supabase_ayuda_videos.sql en el SQL Editor.');
      }
      throw new Error(`Error al guardar enlaces en ayuda_videos: ${msg}`);
    }

    return { ok: true, updated: sanitized.length };
  }
};

// Inicializar el cliente Supabase de manera diferida
db.init();

// Exportar globalmente
window.BulaPayDB = db;

window.showCuentasRecaudoModal = function() {
  if (window.BulaPayDB && typeof window.BulaPayDB.showCuentasRecaudoModal === 'function') {
    window.BulaPayDB.showCuentasRecaudoModal();
  }
};

window.copyToClipboard = function(text, btnElement) {
  if (!text) return;
  const doToast = () => {
    if (btnElement) {
      const origText = btnElement.innerHTML;
      btnElement.innerHTML = '✅ ¡Copiado!';
      btnElement.style.background = 'rgba(16, 185, 129, 0.3)';
      btnElement.style.color = '#34d399';
      setTimeout(() => {
        btnElement.innerHTML = origText;
        btnElement.style.background = 'rgba(59, 130, 246, 0.2)';
        btnElement.style.color = '#60a5fa';
      }, 1800);
    }
    if (typeof Swal !== 'undefined') {
      const Toast = Swal.mixin({
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 2000,
        timerProgressBar: true,
        background: '#1e293b',
        color: '#fff'
      });
      Toast.fire({ icon: 'success', title: '¡Número de cuenta copiado!' });
    }
  };

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(doToast).catch(() => {
      try {
        const tempInput = document.createElement('input');
        tempInput.value = text;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
        doToast();
      } catch(e) {
        alert('Número de cuenta: ' + text);
      }
    });
  } else {
    try {
      const tempInput = document.createElement('input');
      tempInput.value = text;
      document.body.appendChild(tempInput);
      tempInput.select();
      document.execCommand('copy');
      document.body.removeChild(tempInput);
      doToast();
    } catch(e) {
      alert('Número de cuenta: ' + text);
    }
  }
};
window.BulaPayDB = db;

window.CrediPayDB = window.BulaPayDB || db;
