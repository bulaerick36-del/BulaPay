// Módulo del Supervisor (Dashboard y Gestión de Rutas Interactivo)

const supervisorModule = {
  MAX_ROUTES_PER_SUPERVISOR: 3,
  mapAnimationInterval: null,
  liveFeedInterval: null,
  activeKpiModal: null,
  handlePaymentRegistered: null,
  mapInstance: null,
  mapMarkers: {},
  mapUpdateInterval: null,
  cachedUsers: null,
  startDay: 'Lunes',
  endDay: 'Sábado',
  _initSeq: 0,
  _routesTableRenderSeq: 0,
  _manageRoutesRenderSeq: 0,
  _mapRouteFilterSeq: 0,
  _domEventsBound: false,
  _recentSupervisorAlerts: new Map(),
  _supervisorOwnedRouteCount: 0,

  dedupeRoutesById(routes) {
    const uniqueRoutes = [];
    const seenIds = new Set();
    (Array.isArray(routes) ? routes : []).forEach(route => {
      if (!route) return;
      const key = route.id != null && String(route.id).trim() !== ''
        ? String(route.id).trim().toLowerCase()
        : `name::${String(route.name || '').trim().toLowerCase()}`;
      if (seenIds.has(key)) return;
      seenIds.add(key);
      uniqueRoutes.push(route);
    });
    return uniqueRoutes;
  },

  async getSupervisorOwnedRoutes(routesOverride = null, forceRefresh = false) {
    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.username) return [];

    const rawRoutes = Array.isArray(routesOverride)
      ? routesOverride
      : (window.BulaPayDB && typeof window.BulaPayDB.getRoutes === 'function'
          ? await window.BulaPayDB.getRoutes(forceRefresh)
          : []);

    const uniqueRoutes = this.dedupeRoutesById(rawRoutes);
    const mySupLower = String(
      (window.BulaPayDB && typeof window.BulaPayDB.getSupervisorId === 'function' && window.BulaPayDB.getSupervisorId()) ||
      currentUser.username ||
      ''
    ).trim().toLowerCase();

    if (!mySupLower) return uniqueRoutes;
    return uniqueRoutes.filter(r => {
      const rSup = String(r.supervisor_id || r.supervisor || '').trim().toLowerCase();
      return !rSup || rSup === mySupLower;
    });
  },

  showRouteLimitReachedMessage(currentCount = this.MAX_ROUTES_PER_SUPERVISOR) {
    const maxLimit = this.MAX_ROUTES_PER_SUPERVISOR;
    const plainMsg =
      `Límite de rutas alcanzado (${currentCount}/${maxLimit}).\n\n` +
      `El plan incluido permite hasta ${maxLimit} rutas por supervisor. ` +
      `Para habilitar más rutas, debes solicitar o pagar una ampliación de plan o cupo adicional.`;

    if (typeof Swal !== 'undefined') {
      Swal.fire({
        icon: 'warning',
        title: `Límite de ${maxLimit} Rutas Alcanzado`,
        html: `
          <div style="text-align: left; font-size: 0.92rem; line-height: 1.5; color: #e2e8f0;">
            <p style="margin: 0 0 0.75rem 0;">
              Actualmente tienes <strong>${currentCount} de ${maxLimit}</strong> rutas creadas/asignadas.
            </p>
            <p style="margin: 0;">
              El límite incluido es de <strong>${maxLimit} rutas por supervisor</strong>. Para habilitar una cuarta ruta o más, debes <strong>solicitar o pagar una ampliación de plan o cupo adicional</strong>.
            </p>
          </div>
        `,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#f59e0b',
        background: '#0f172a',
        color: '#ffffff'
      });
    } else {
      alert(`⚠️ ${plainMsg}`);
    }
  },

  async updateRouteCreationLimitUI(routesOverride = null) {
    const contentCreate = document.getElementById('route-tab-content-create');
    const form = this.formCreateRoute || document.getElementById('form-create-route');
    if (!contentCreate || !form) return;

    const ownedRoutes = await this.getSupervisorOwnedRoutes(routesOverride, false);
    const count = ownedRoutes.length;
    const maxLimit = this.MAX_ROUTES_PER_SUPERVISOR;
    this._supervisorOwnedRouteCount = count;

    let banner = document.getElementById('supervisor-route-limit-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'supervisor-route-limit-banner';
      form.parentNode.insertBefore(banner, form);
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    const isLimitReached = count >= maxLimit;

    if (isLimitReached) {
      banner.style.cssText = 'margin: 0.75rem 0 1rem 0; padding: 0.85rem 1rem; border-radius: 10px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.45); color: #92400e; font-size: 0.82rem; line-height: 1.45;';
      banner.innerHTML = `
        <div style="font-weight: 800; color: #b45309; margin-bottom: 0.25rem;">
          ⚠️ Límite alcanzado: ${count} de ${maxLimit} rutas incluidas
        </div>
        <div>
          El límite incluido es de <strong>${maxLimit} rutas por supervisor</strong>. Para habilitar más rutas debes solicitar o pagar una <strong>ampliación de plan o cupo adicional</strong>.
        </div>
      `;
      if (submitBtn) {
        submitBtn.dataset.limitReached = 'true';
        submitBtn.style.opacity = '0.75';
        submitBtn.title = `Límite de ${maxLimit} rutas alcanzado. Solicite una ampliación de plan o cupo adicional.`;
      }
    } else {
      banner.style.cssText = 'margin: 0.5rem 0 0.9rem 0; padding: 0.55rem 0.85rem; border-radius: 8px; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); color: #065f46; font-size: 0.78rem; font-weight: 600;';
      banner.innerHTML = `📍 Cupo de rutas: <strong>${count} de ${maxLimit}</strong> utilizadas en tu plan incluido.`;
      if (submitBtn) {
        delete submitBtn.dataset.limitReached;
        submitBtn.style.opacity = '';
        submitBtn.title = '';
      }
    }
  },

  _normalizeAlertText(text) {
    return String(text || '')
      .replace(/<[^>]*>/g, ' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  },

  _isDuplicateSupervisorAlert(kind, data) {
    if (!this._recentSupervisorAlerts) {
      this._recentSupervisorAlerts = new Map();
    }
    const now = Date.now();
    const ttlMs = 25000;

    for (const [k, ts] of this._recentSupervisorAlerts.entries()) {
      if (now - ts > ttlMs) {
        this._recentSupervisorAlerts.delete(k);
      }
    }

    const keys = [];
    const notifId = data && (data.notifId || data.id);
    if (notifId) {
      keys.push(`${kind}:id:${String(notifId).trim().toLowerCase()}`);
    }

    const msgNorm = this._normalizeAlertText(data && data.mensaje);
    if (msgNorm) {
      keys.push(`${kind}:msg:${msgNorm}`);
    }

    if (kind === 'cierre') {
      let agentNorm = this._normalizeAlertText((data && (data.agentName || data.agentId)) || '');
      let routeNorm = this._normalizeAlertText((data && (data.routeName || data.routeId)) || '');
      let recaudoVal = data && data.totalRecaudado != null ? String(Math.round(Number(data.totalRecaudado || 0))) : '';
      if ((!agentNorm || !routeNorm) && msgNorm) {
        const m = msgNorm.match(/^agente\s+(.+?)\s+realizo el cierre de jornada en la ruta\s+(.+?)\s+total recaudado\s+([\d\s]+)$/);
        if (m) {
          agentNorm = agentNorm || m[1].trim();
          routeNorm = routeNorm || m[2].trim();
          recaudoVal = recaudoVal || m[3].replace(/\D/g, '');
        }
      }
      if (agentNorm || routeNorm) {
        keys.push(`cierre:fp:${agentNorm}|${routeNorm}|${recaudoVal}`);
      }
    } else {
      const titleNorm = this._normalizeAlertText(data && data.titulo);
      const cartonNorm = this._normalizeAlertText(data && data.cartonId);
      const agentNorm = this._normalizeAlertText((data && (data.agentId || data.agentName)) || '');
      const amountVal = data && data.amountLiquidated != null ? Math.round(Number(data.amountLiquidated || 0)) : '';
      if (cartonNorm) {
        keys.push(`${kind}:carton:${cartonNorm}|${agentNorm}|${amountVal}`);
      } else if (titleNorm && msgNorm) {
        keys.push(`${kind}:tm:${titleNorm}|${msgNorm}`);
      }
    }

    for (const key of keys) {
      if (this._recentSupervisorAlerts.has(key)) {
        return true;
      }
    }

    keys.forEach(key => this._recentSupervisorAlerts.set(key, now));
    return false;
  },

  cleanupRealtimeAndWindowListeners() {
    if (this._handleBlacklistUpdated) {
      window.removeEventListener('bulapay-blacklist-updated', this._handleBlacklistUpdated);
      this._handleBlacklistUpdated = null;
    }
    if (this._handleStorageEvent) {
      window.removeEventListener('storage', this._handleStorageEvent);
      this._handleStorageEvent = null;
    }
    if (this._handleAlertaSupervisor) {
      window.removeEventListener('bulapay:alerta_supervisor', this._handleAlertaSupervisor);
      this._handleAlertaSupervisor = null;
    }
    if (this._handleLiquidacionesAtendidas) {
      window.removeEventListener('bulapay:liquidaciones_atendidas', this._handleLiquidacionesAtendidas);
      this._handleLiquidacionesAtendidas = null;
    }
    if (this._handleCartonLiquidated) {
      window.removeEventListener('bulapay:carton_liquidated', this._handleCartonLiquidated);
      this._handleCartonLiquidated = null;
    }
    if (this._handleGlobalBellClick) {
      document.removeEventListener('click', this._handleGlobalBellClick, true);
      this._handleGlobalBellClick = null;
    }
    if (this.handlePaymentRegistered) {
      window.removeEventListener('bulapay-payment-registered', this.handlePaymentRegistered);
      window.removeEventListener('bulapay-client-updated', this.handlePaymentRegistered);
      window.removeEventListener('bulapay-credit-created', this.handlePaymentRegistered);
      this.handlePaymentRegistered = null;
    }
    if (this._syncBroadcastChannel) {
      try { this._syncBroadcastChannel.close(); } catch (_) {}
      this._syncBroadcastChannel = null;
    }
    this._bulaTourActive = false;
    this._bulaTourStep = 0;
    if (typeof this.hideBulaTourUI === 'function') {
      this.hideBulaTourUI();
    }
  },

  async removeSupervisorRealtimeChannels(supabaseClient = null) {
    try {
      const supabase = supabaseClient || (window.BulaPayDB && typeof window.BulaPayDB.getSupabaseClient === 'function'
        ? await window.BulaPayDB.getSupabaseClient()
        : null);
      if (!supabase || typeof supabase.removeChannel !== 'function') return;

      const toRemove = new Set();
      if (this._notifRealtimeChannel) toRemove.add(this._notifRealtimeChannel);
      if (this._liveFeedRealtimeChannel) toRemove.add(this._liveFeedRealtimeChannel);
      this._notifRealtimeChannel = null;
      this._liveFeedRealtimeChannel = null;

      if (typeof supabase.getChannels === 'function') {
        const activeChannels = supabase.getChannels() || [];
        activeChannels.forEach(ch => {
          const topic = String((ch && (ch.topic || ch.subTopic)) || '');
          if (topic.includes('supervisor_field_alerts_live') || topic.includes('supervisor_live_feed_realtime')) {
            toRemove.add(ch);
          }
        });
      }

      for (const ch of toRemove) {
        try {
          await supabase.removeChannel(ch);
        } catch (_) {}
      }
    } catch (_) {}
  },

  async getCachedUsers(forceRefresh = false) {
    if (!this.cachedUsers || forceRefresh) {
      this.cachedUsers = await window.BulaPayDB.getUsers();
    }
    return this.cachedUsers;
  },

  async init() {
    // Validación estricta de rol antes de cargar datos o exponer el panel de Supervisor
    const currentUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
      ? window.BulaPayDB.getCurrentUser()
      : null;
    const roleKey = (window.authModule && typeof window.authModule.resolveUserRoleKey === 'function')
      ? window.authModule.resolveUserRoleKey(currentUser)
      : null;
    const isAllowedSupervisor = Boolean(currentUser && (roleKey === 'supervisor' || roleKey === 'comercio'));

    if (!isAllowedSupervisor) {
      console.warn('⛔ [SupervisorModule] Acceso denegado: rol no autorizado para el panel de Supervisor.');
      const supSection = document.getElementById('view-supervisor');
      if (supSection) {
        supSection.classList.remove('active');
        supSection.style.display = 'none';
      }
      if (window.app && window.app.router && typeof window.app.router.redirectToOwnPanelOrLogin === 'function') {
        window.app.router.redirectToOwnPanelOrLogin(currentUser, 'auth', 'supervisor');
      } else {
        window.location.hash = '#auth';
      }
      return;
    }

    const initSeq = ++this._initSeq;
    this.cleanupRealtimeAndWindowListeners();
    this.cachedUsers = null; // Limpiar caché al inicializar
    this.formCreateRoute = document.getElementById('form-create-route');
    this.routesTbody = document.getElementById('routes-tbody');
    this.welcomeMsg = document.getElementById('supervisor-welcome-msg');
    
    // KPIs
    this.kpiActiveAgents = document.getElementById('kpi-active-agents');
    this.kpiTotalCapital = document.getElementById('kpi-total-capital');
    this.kpiTotalCollected = document.getElementById('kpi-total-collected');
    this.kpiRouteProgress = document.getElementById('kpi-route-progress');

    const isCommerce = currentUser && (currentUser.role === 'Otros (Comercios, Compraventas, Mercados)' || currentUser.role === 'Comercio Independiente');

    this.bindEvents();

    // Sincronización reactiva inmediata de Lista Negra (eventos y cross-tab sin duplicar listeners)
    this._handleBlacklistUpdated = async () => {
      await this.updateBlacklistKpi();
    };
    window.addEventListener('bulapay-blacklist-updated', this._handleBlacklistUpdated);

    this._handleStorageEvent = async (e) => {
      if (e.key === 'bulapay_blacklist_last_update') {
        await this.updateBlacklistKpi();
      }
    };
    window.addEventListener('storage', this._handleStorageEvent);

    const isAlertForCurrentSupervisor = async (alertData) => {
      if (!alertData || !window.BulaPayDB) return false;
      const curUser = window.BulaPayDB.getCurrentUser();
      if (!curUser || !curUser.username) return false;
      if (window.BulaPayDB.isMasterUser && window.BulaPayDB.isMasterUser(curUser)) return true;

      const mySupLower = String(window.BulaPayDB.getSupervisorId() || curUser.username || '').trim().toLowerCase();
      if (!mySupLower) return false;

      const targetSup = String(alertData.supervisorId || alertData.supervisor_id || alertData.target_username || '').trim().toLowerCase();
      if (targetSup) {
        return targetSup === mySupLower;
      }

      const alertRoute = String(alertData.routeId || alertData.route_id || '').trim().toLowerCase();
      const alertAgent = String(alertData.agentId || alertData.agent_id || '').trim().toLowerCase();
      if (!alertRoute && !alertAgent) return false;

      try {
        const myRoutes = await window.BulaPayDB.getRoutes();
        const ownsRoute = (myRoutes || []).some(r => String(r.id || '').trim().toLowerCase() === alertRoute);
        if (alertRoute && ownsRoute) return true;
        if (alertAgent) {
          const myUsers = await window.BulaPayDB.getUsers();
          const ownsAgent = (myUsers || []).some(u =>
            String(u.username || '').trim().toLowerCase() === alertAgent ||
            String(u.id || '').trim().toLowerCase() === alertAgent
          );
          if (ownsAgent) return true;
        }
      } catch (_) {}
      return false;
    };

    try {
      const bc = new BroadcastChannel('bulapay_sync');
      this._syncBroadcastChannel = bc;
      bc.onmessage = async (ev) => {
        if (initSeq !== this._initSeq || !ev.data) return;
        if (ev.data.type === 'blacklist-updated') {
          await this.updateBlacklistKpi();
        } else if (ev.data.type === 'carton-liquidado-renovado') {
          if (await isAlertForCurrentSupervisor(ev.data)) {
            this.showSupervisorFieldAlert(ev.data);
          }
        } else if (ev.data.type === 'cierre-jornada-campo') {
          if (await isAlertForCurrentSupervisor(ev.data)) {
            this.showSupervisorCierreAlert(ev.data);
          }
        } else if (ev.data.type === 'capital-updated') {
          if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
            window.BulaPayDB.invalidateCache('routes_');
          }
          const cierreModal = document.getElementById('modal-kpi-cierre-caja');
          if (cierreModal && cierreModal.classList.contains('active')) {
            await this.calculateCierreCaja();
          }
          const agentsModal = document.getElementById('modal-kpi-agents');
          if (agentsModal && agentsModal.classList.contains('active') && this.selectedAuditAgentUsername) {
            await this.showModalAgentDetail(this.selectedAuditAgentUsername);
          }
        } else if (ev.data.type === 'live-feed-event' || ev.data.type === 'payment-registered' || ev.data.type === 'credit-created' || ev.data.type === 'client-updated') {
          if (!ev.data.supervisorId || await isAlertForCurrentSupervisor(ev.data)) {
            this.scheduleLiveFeedRefresh(true);
          }
        }
      };
    } catch (eBc) {}

    // Sincronización en tiempo real de liquidaciones y renovaciones de campo (aislada por supervisor, sin listeners duplicados)
    this._handleAlertaSupervisor = async (e) => {
      if (initSeq !== this._initSeq) return;
      if (e && e.detail && await isAlertForCurrentSupervisor(e.detail)) {
        if (e.detail.isCierre) {
          this.showSupervisorCierreAlert(e.detail);
        } else {
          this.showSupervisorFieldAlert(e.detail);
        }
      }
    };
    window.addEventListener('bulapay:alerta_supervisor', this._handleAlertaSupervisor);

    // Supabase Realtime para notificaciones y Progreso en Vivo en tiempo real (aislado por supervisor y sin canales duplicados)
    (async () => {
      try {
        if (!window.BulaPayDB || typeof window.BulaPayDB.getSupabaseClient !== 'function') return;
        const supabase = await window.BulaPayDB.getSupabaseClient();
        if (initSeq !== this._initSeq || !supabase || typeof supabase.channel !== 'function') return;

        await this.removeSupervisorRealtimeChannels(supabase);
        if (initSeq !== this._initSeq) return;

        this._notifRealtimeChannel = supabase.channel('supervisor_field_alerts_live')
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bulapay_notificaciones' }, async (payload) => {
            if (initSeq !== this._initSeq) return;
            const row = payload.new;
            if (row && (row.categoria === 'Liquidacion_Campo' || row.categoria === 'Cierre_Jornada')) {
              if (!(await isAlertForCurrentSupervisor(row))) return;
              if (row.categoria === 'Cierre_Jornada') {
                supervisorModule.showSupervisorCierreAlert({
                  notifId: row.id,
                  titulo: row.titulo,
                  mensaje: row.mensaje
                });
              } else {
                supervisorModule.showSupervisorFieldAlert({
                  notifId: row.id,
                  titulo: row.titulo,
                  mensaje: row.mensaje
                });
              }
            }
          })
          .subscribe();

        const handleLiveRowChange = async (row) => {
          if (initSeq !== this._initSeq || !row) return;
          const pId = String(row.id || '');
          const pStatus = String(row.status || '').trim().toLowerCase();
          if (pId.startsWith('pay_init_') || pId.startsWith('pend_') || pStatus === 'pendiente') return;
          const curUser = window.BulaPayDB.getCurrentUser();
          const isMaster = curUser && window.BulaPayDB.isMasterUser && window.BulaPayDB.isMasterUser(curUser);
          if (!isMaster) {
            const mySupLower = String(window.BulaPayDB.getSupervisorId() || curUser?.username || '').trim().toLowerCase();
            const rowSupLower = String(row.supervisor_id || row.supervisorId || '').trim().toLowerCase();
            if (rowSupLower && mySupLower && rowSupLower !== mySupLower) return;
          }
          this.scheduleLiveFeedRefresh(true);
        };

        this._liveFeedRealtimeChannel = supabase.channel('supervisor_live_feed_realtime')
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'payments' }, (payload) => {
            handleLiveRowChange(payload.new).catch(() => {});
          })
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cartones' }, (payload) => {
            handleLiveRowChange(payload.new).catch(() => {});
          })
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cartones' }, (payload) => {
            handleLiveRowChange(payload.new).catch(() => {});
          })
          .subscribe();
      } catch (_) {}
    })();

    // Purgar notificaciones historicas para que el supervisor arranque limpio
    if (window.BulaPayDB && typeof window.BulaPayDB.purgeLegacyBellNotifications === 'function') {
      await window.BulaPayDB.purgeLegacyBellNotifications().catch(() => {});
    }

    await this.renderDashboard();
    this.initOrientationDetector();
    
    if (isCommerce) {
      if (this.mapUpdateInterval) clearInterval(this.mapUpdateInterval);
      if (this.operatingTimeInterval) clearInterval(this.operatingTimeInterval);
      if (this.liveFeedInterval) clearInterval(this.liveFeedInterval);
      return;
    }
    
    // Iniciar con paneles de Crear/Gestionar Ruta y Mapa colapsados por defecto (ahorra espacio en móvil)
    this.setRouteActionPanel(null);
    this.setSupervisorMapVisible(false);

    // Inicializar el mapa GPS Leaflet
    this.initGpsMap();

    await this.initMapRouteFilter();
    await this.renderLiveFeed();
    this.calculateRouteSuggestedQuota(); // Calcular inicial

    // Actualizar marcadores periódicamente (cada 30 segundos)
    if (this.mapUpdateInterval) clearInterval(this.mapUpdateInterval);
    this.mapUpdateInterval = setInterval(() => this.updateMapMarkers(), 30 * 1000);

    // Actualizar tiempos de operación periódicamente (cada 30 segundos)
    if (this.operatingTimeInterval) clearInterval(this.operatingTimeInterval);
    this.operatingTimeInterval = setInterval(() => this.updateOperatingTimes(), 30 * 1000);

    // Respaldo de actualización en vivo cada 6 segundos para reflejar de inmediato movimientos de cualquier agente entre dispositivos
    if (this.liveFeedInterval) clearInterval(this.liveFeedInterval);
    this.liveFeedInterval = setInterval(() => {
      const feedEl = document.getElementById('live-feed-content');
      if (feedEl && !document.hidden) {
        this.renderLiveFeed(true, true).catch(() => {});
      }
    }, 6 * 1000);

    // Tutorial Maestro Interactivo de "Bula" (solo rutas nuevas pendientes; rutas migradas se ofrecen inmediatamente al registrar)
    if (window.bulaMasterTour && typeof window.bulaMasterTour.maybeStart === 'function') {
      window.bulaMasterTour.maybeStart().catch(() => {});
    }
  },

  showSupervisorFieldAlert(data) {
    try {
      if (!data || this._isDuplicateSupervisorAlert('field', data)) return;
      let alertContainer = document.getElementById('supervisor-realtime-alerts-container');
      if (!alertContainer) {
        alertContainer = document.createElement('div');
        alertContainer.id = 'supervisor-realtime-alerts-container';
        alertContainer.style.cssText = 'position: fixed; top: 1.5rem; right: 1.5rem; z-index: 9999999; display: flex; flex-direction: column; gap: 0.75rem; max-width: 420px; width: calc(100% - 3rem); pointer-events: none;';
        document.body.appendChild(alertContainer);
      }

      const card = document.createElement('div');
      card.style.cssText = 'pointer-events: auto; background: linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(30, 41, 59, 0.98)); border: 1.5px solid #3b82f6; border-left: 6px solid #60a5fa; border-radius: 12px; padding: 1rem 1.15rem; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.6), 0 0 15px rgba(59, 130, 246, 0.4); color: #ffffff;';

      const isRenov = data.isRenov || data.subType === 'Renovacion' || String(data.titulo || '').includes('Retanqueo') || String(data.titulo || '').includes('Renovación');
      const icon = isRenov ? '🔄' : '✅';
      const title = data.titulo || (isRenov ? 'Nuevo Retanqueo / Renovación' : 'Liquidación Exitosa de Cartón');
      const agentName = data.agentName || 'Agente de Ruta';
      const clientName = data.clientName || 'Cliente';
      const amountStr = data.amountLiquidated ? ('$' + Number(data.amountLiquidated).toLocaleString('es-CO')) : '';
      const newCartonBadge = data.newCartonNumber ? ('<span style="background: rgba(192, 132, 252, 0.2); color: #c084fc; border: 1px solid rgba(192, 132, 252, 0.4); padding: 2px 7px; border-radius: 6px; font-weight: 800; font-size: 0.78rem;">Nuevo Cartón #' + data.newCartonNumber + '</span>') : '';

      card.style.cursor = 'pointer';
      card.title = 'Clic para auditar este cartón liquidado y descartar alerta';
      card.onclick = (e) => {
        if (e.target && e.target.tagName === 'BUTTON') return;
        const targetAgent = data.agentId || data.agentUsername || data.username;
        if (targetAgent) {
          supervisorModule.openLiquidatedCardsModal(targetAgent, data.routeId);
          card.remove();
        }
      };

      card.innerHTML = '<div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.45rem;">' +
        '<div style="display: flex; align-items: center; gap: 0.5rem;">' +
          '<span style="font-size: 1.3rem;">' + icon + '</span>' +
          '<strong style="color: #60a5fa; font-size: 0.92rem; text-transform: uppercase; letter-spacing: 0.03em;">' + title + '</strong>' +
        '</div>' +
        '<button type="button" style="background: transparent; border: none; color: #94a3b8; font-size: 1.1rem; cursor: pointer; padding: 0 4px; line-height: 1;">&times;</button>' +
      '</div>' +
      '<div style="font-size: 0.85rem; color: #e2e8f0; line-height: 1.4; margin-bottom: 0.5rem;">' +
        (data.mensaje || ('Agente <strong>' + agentName + '</strong> liquidó <strong style="color: #34d399;">' + amountStr + '</strong> del cliente <strong>' + clientName + '</strong>.')) +
      '</div>' +
      '<div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; font-size: 0.75rem; color: #94a3b8; border-top: 1px dashed rgba(255, 255, 255, 0.12); padding-top: 0.45rem;">' +
        '<span>👤 ' + agentName + '</span>' +
        newCartonBadge +
      '</div>' +
      '<div style="margin-top: 0.35rem; font-size: 0.72rem; color: #38bdf8; font-weight: 600;">🔍 Clic aquí para revisar cartón y descartar alerta ➔</div>';

      const btnClose = card.querySelector('button');
      if (btnClose) btnClose.onclick = () => card.remove();
      alertContainer.prepend(card);

      setTimeout(() => {
        if (card.parentNode) {
          card.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
          card.style.opacity = '0';
          card.style.transform = 'translateY(-10px)';
          setTimeout(() => card.remove(), 500);
        }
      }, 9000);

      if (typeof window.showCrediToast === 'function') {
        window.showCrediToast('🔔 ' + title + ': ' + agentName + ' liquidó ' + amountStr, 'success');
      }

      // Activar campana del agente en tiempo real
      const alertAgentTarget = data.agentId || data.agentUsername || data.username;
      if (alertAgentTarget) {
        this.refreshLiquidatedModalAndBadges(alertAgentTarget, data.routeId).catch(() => {});
      } else {
        this.filterModalAgents().catch(() => {});
      }

      this.renderLiveFeed();
      if (window.BulaPayDB && typeof window.BulaPayDB.getRoutes === 'function') {
        window.BulaPayDB.getRoutes().then(routes => this.renderRoutesTable(routes)).catch(() => {});
      }
    } catch (err) {
      console.warn('Aviso en showSupervisorFieldAlert:', err);
    }
  },

  showSupervisorCierreAlert(data) {
    try {
      if (!data || this._isDuplicateSupervisorAlert('cierre', data)) return;
      let alertContainer = document.getElementById('supervisor-realtime-alerts-container');
      if (!alertContainer) {
        alertContainer = document.createElement('div');
        alertContainer.id = 'supervisor-realtime-alerts-container';
        alertContainer.style.cssText = 'position: fixed; top: 1.5rem; right: 1.5rem; z-index: 9999999; display: flex; flex-direction: column; gap: 0.75rem; max-width: 420px; width: calc(100% - 3rem); pointer-events: none;';
        document.body.appendChild(alertContainer);
      }

      const card = document.createElement('div');
      card.style.cssText = 'pointer-events: auto; background: linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(30, 41, 59, 0.98)); border: 1.5px solid #10b981; border-left: 6px solid #34d399; border-radius: 12px; padding: 1rem 1.15rem; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.6), 0 0 15px rgba(16, 185, 129, 0.4); color: #ffffff;';

      const agentName = data.agentName || 'Agente';
      const routeName = data.routeName || data.routeId || 'Ruta';
      const recaudoStr = data.totalRecaudado ? ('$' + Number(data.totalRecaudado).toLocaleString('es-CO')) : '';

      card.innerHTML = '<div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.45rem;">' +
        '<div style="display: flex; align-items: center; gap: 0.5rem;">' +
          '<span style="font-size: 1.3rem;">🏁</span>' +
          '<strong style="color: #34d399; font-size: 0.92rem; text-transform: uppercase;">Cierre de Jornada de Ruta</strong>' +
        '</div>' +
        '<button type="button" style="background: transparent; border: none; color: #94a3b8; font-size: 1.1rem; cursor: pointer; padding: 0 4px; line-height: 1;">&times;</button>' +
      '</div>' +
      '<div style="font-size: 0.85rem; color: #e2e8f0; line-height: 1.4; margin-bottom: 0.5rem;">' +
        (data.mensaje || ('Agente <strong>' + agentName + '</strong> cerró jornada en <strong>' + routeName + '</strong>. Recaudo: <strong style="color: #34d399;">' + recaudoStr + '</strong>.')) +
      '</div>';

      const btnClose = card.querySelector('button');
      if (btnClose) btnClose.onclick = () => card.remove();
      alertContainer.prepend(card);

      setTimeout(() => {
        if (card.parentNode) {
          card.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
          card.style.opacity = '0';
          setTimeout(() => card.remove(), 500);
        }
      }, 9000);

      this.renderLiveFeed();
      if (window.BulaPayDB && typeof window.BulaPayDB.getRoutes === 'function') {
        window.BulaPayDB.getRoutes().then(routes => this.renderRoutesTable(routes)).catch(() => {});
      }
    } catch (err) {
      console.warn('Aviso en showSupervisorCierreAlert:', err);
    }
  },

  // =========================================================================
  // TOUR GUIADO INTERACTIVO (SPOTLIGHT ONBOARDING) - MASCOTA OFICIAL "BULA"
  // =========================================================================
  getBulaMascotSvg() {
    this._bulaSvgSeq = (this._bulaSvgSeq || 0) + 1;
    const uid = `bula_${this._bulaSvgSeq}`;
    return `
      <svg viewBox="0 0 120 136" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Bula, mascota oficial de BulaPay">
        <defs>
          <linearGradient id="${uid}_helmet" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#1e293b"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
          <linearGradient id="${uid}_buzo" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981"/>
            <stop offset="100%" stop-color="#047857"/>
          </linearGradient>
          <linearGradient id="${uid}_visor" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.92"/>
            <stop offset="100%" stop-color="#0284c7" stop-opacity="0.82"/>
          </linearGradient>
        </defs>

        <!-- Sombra base suave -->
        <ellipse cx="60" cy="130" rx="34" ry="5" fill="#0f172a" opacity="0.18"/>

        <!-- Buzo manga larga verde BulaPay (torso + mangas) -->
        <path d="M27 88 C27 76 40 72 60 72 C80 72 93 76 93 88 L96 122 C96 126 91 128 85 128 L35 128 C29 128 24 126 24 122 Z" fill="url(#${uid}_buzo)" stroke="#064e3b" stroke-width="2"/>
        <!-- Manga izquierda (caída relajada) -->
        <path d="M29 82 C19 88 15 101 18 112 C20 116 26 116 29 112 L34 95 Z" fill="#059669" stroke="#064e3b" stroke-width="2"/>
        <rect x="16" y="109" width="13" height="5" rx="2.5" fill="#064e3b"/>
        <!-- Mano izquierda -->
        <circle cx="22" cy="117" r="5.5" fill="#f3bc90" stroke="#b47a4f" stroke-width="1.4"/>

        <!-- Manga derecha (brazo levantado saludando/señalando) -->
        <path d="M90 83 C101 80 109 70 110 59 C110 54 103 52 100 57 L88 73 Z" fill="#10b981" stroke="#064e3b" stroke-width="2"/>
        <rect x="100" y="55" width="11" height="5" rx="2.5" transform="rotate(14 105 57)" fill="#064e3b"/>
        <!-- Mano derecha amigable levantada -->
        <circle cx="107" cy="50" r="6" fill="#f3bc90" stroke="#b47a4f" stroke-width="1.4"/>
        <path d="M107 44 L108 38" stroke="#f3bc90" stroke-width="3.2" stroke-linecap="round"/>

        <!-- Canguro / Riñonera cruzado en el pecho y cintura -->
        <path d="M40 74 L86 113" stroke="#1e293b" stroke-width="7.5" stroke-linecap="round"/>
        <path d="M40 74 L86 113" stroke="#334155" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round"/>
        <!-- Cuerpo del canguro -->
        <rect x="48" y="96" width="38" height="19" rx="8" fill="#0f172a" stroke="#334155" stroke-width="1.8" transform="rotate(-7 67 105)"/>
        <!-- Cremallera del canguro -->
        <line x1="53" y1="103" x2="81" y2="100" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
        <circle cx="81" cy="100" r="2.2" fill="#fbbf24"/>
        <!-- Detalle verde BulaPay en el canguro -->
        <rect x="56" y="107" width="11" height="4" rx="2" fill="#10b981" transform="rotate(-7 61 109)"/>

        <!-- Bufanda clásica de ruta alrededor del cuello -->
        <path d="M36 69 C45 77 75 77 84 69 C87 74 84 82 77 83 C66 85 54 85 43 83 C36 82 33 74 36 69 Z" fill="#f59e0b" stroke="#b45309" stroke-width="1.8"/>
        <!-- Pliegues de la bufanda -->
        <path d="M44 76 C54 79 66 79 76 76" fill="none" stroke="#fde68a" stroke-width="1.8" stroke-linecap="round"/>
        <!-- Punta colgante de la bufanda -->
        <path d="M41 79 L35 103 L47 105 L51 81 Z" fill="#fbbf24" stroke="#b45309" stroke-width="1.7" stroke-linejoin="round"/>
        <line x1="37" y1="98" x2="47" y2="100" stroke="#047857" stroke-width="2.2"/>
        <line x1="36" y1="103" x2="36" y2="107" stroke="#b45309" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="41" y1="104" x2="41" y2="108" stroke="#b45309" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="46" y1="105" x2="46" y2="109" stroke="#b45309" stroke-width="1.5" stroke-linecap="round"/>

        <!-- Cuello y cabeza / cara sonriente -->
        <rect x="52" y="61" width="16" height="12" rx="6" fill="#e5a678"/>
        <circle cx="60" cy="48" r="22" fill="#f3bc90" stroke="#b47a4f" stroke-width="1.6"/>
        <!-- Orejas -->
        <circle cx="38" cy="50" r="4.5" fill="#f3bc90" stroke="#b47a4f" stroke-width="1.4"/>
        <circle cx="82" cy="50" r="4.5" fill="#f3bc90" stroke="#b47a4f" stroke-width="1.4"/>

        <!-- Casco de motocicleta (cubre parte superior y laterales, dejando rostro despejado) -->
        <path d="M33 49 C32 25 44 12 60 12 C76 12 88 25 87 49 C85 41 79 34 60 34 C41 34 35 41 33 49 Z" fill="url(#${uid}_helmet)" stroke="#020617" stroke-width="2"/>
        <!-- Franja verde corporativa en el casco -->
        <path d="M55 13 C58 12 62 12 65 13 L64 33 L56 33 Z" fill="#10b981"/>
        <!-- Laterales protectores del casco -->
        <path d="M33 47 C32 56 36 62 41 63 L43 55 C40 53 39 49 39 45 Z" fill="#1e293b" stroke="#020617" stroke-width="1.5"/>
        <path d="M87 47 C88 56 84 62 79 63 L77 55 C80 53 81 49 81 45 Z" fill="#1e293b" stroke="#020617" stroke-width="1.5"/>

        <!-- Visera levantada arriba del casco -->
        <path d="M36 33 C39 17 49 10 60 10 C71 10 81 17 84 33 C76 28 68 26 60 26 C52 26 44 28 36 33 Z" fill="url(#${uid}_visor)" stroke="#0369a1" stroke-width="1.8"/>
        <!-- Reflejo de luz en la visera -->
        <path d="M44 23 C49 17 55 15 62 15" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" opacity="0.8"/>
        <!-- Pivotes laterales de la visera -->
        <circle cx="37" cy="36" r="3" fill="#94a3b8" stroke="#0f172a" stroke-width="1.2"/>
        <circle cx="83" cy="36" r="3" fill="#94a3b8" stroke="#0f172a" stroke-width="1.2"/>

        <!-- Expresión facial amigable y sonriente -->
        <!-- Cejas -->
        <path d="M47 43 Q51 40 55 42.5" fill="none" stroke="#3b2314" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M65 42.5 Q69 40 73 43" fill="none" stroke="#3b2314" stroke-width="2.1" stroke-linecap="round"/>
        <!-- Ojos brillantes -->
        <circle cx="51.5" cy="49" r="3.4" fill="#0f172a"/>
        <circle cx="68.5" cy="49" r="3.4" fill="#0f172a"/>
        <circle cx="52.6" cy="47.8" r="1.2" fill="#ffffff"/>
        <circle cx="69.6" cy="47.8" r="1.2" fill="#ffffff"/>
        <!-- Mejillas rosadas -->
        <ellipse cx="45" cy="54.5" rx="3.8" ry="2.2" fill="#f87171" opacity="0.45"/>
        <ellipse cx="75" cy="54.5" rx="3.8" ry="2.2" fill="#f87171" opacity="0.45"/>
        <!-- Nariz pequeña -->
        <path d="M59.5 52 Q61 54.5 59.5 55.5" fill="none" stroke="#b47a4f" stroke-width="1.6" stroke-linecap="round"/>
        <!-- Gran sonrisa amigable -->
        <path d="M51 58.5 Q60 66.5 69 58.5 Z" fill="#ffffff" stroke="#7c2d12" stroke-width="1.6" stroke-linejoin="round"/>
      </svg>
    `;
  },

  _getBulaTourStorageKey(user = null) {
    const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null);
    const uid = String(u?.id ?? u?.username ?? '').trim();
    return uid ? `bula_tour_completado_${uid}` : 'bula_tour_completado_anon';
  },

  isBulaTourCompleted(user = null) {
    try {
      const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null);
      if (u && (u.bula_tour_completado === true || u.bula_tour_completado === 'true')) {
        return true;
      }
      const userKey = this._getBulaTourStorageKey(u);
      return localStorage.getItem(userKey) === 'true';
    } catch (_) {}
    return false;
  },

  completeBulaTour() {
    const u = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null;
    try {
      const userKey = this._getBulaTourStorageKey(u);
      localStorage.setItem(userKey, 'true');
      if (u && typeof u === 'object') {
        u.bula_tour_completado = true;
        if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
          window.BulaPayDB.setCurrentUser(u);
        }
      }
    } catch (_) {}

    this._bulaTourActive = false;
    this._bulaTourStep = 0;
    this.hideBulaTourUI();

    // Intento no bloqueante de sincronizar bula_tour_completado = true en Supabase (si existe la columna)
    if (u && u.username && window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
      window.BulaPayDB.initSupabase().then(async (supabase) => {
        if (!supabase) return;
        await supabase.from('users').update({ bula_tour_completado: true }).eq('username', u.username);
      }).catch(() => {});
    }
  },

  skipBulaTour() {
    this.completeBulaTour();
  },

  hideBulaTourUI() {
    const backdrop = document.getElementById('bula-tour-backdrop');
    const widget = document.getElementById('bula-tour-widget');
    const step2Slot = document.getElementById('bula-tour-step2-slot');
    const step3Slot = document.getElementById('bula-tour-step3-slot');
    const btnCreate = document.getElementById('btn-route-tab-create');
    const btnSchedule = document.getElementById('btn-schedule-config');
    const btnGoSchedule = document.getElementById('btn-bula-tour-go-schedule');
    const btnFinish = document.getElementById('btn-bula-tour-finish');
    const btnSkip = document.getElementById('btn-bula-tour-skip');
    const selectorModal = document.getElementById('modal-route-mode-selector');
    const viewSup = document.getElementById('view-supervisor');

    if (backdrop) backdrop.style.display = 'none';
    if (widget) {
      widget.style.display = 'none';
      widget.classList.remove('bula-tour-mode-bottom', 'bula-tour-step5-mode', 'bula-tour-pos-top', 'bula-tour-user-moved', 'bula-tour-dragging');
      if (widget.dataset) widget.dataset.userMoved = '';
    }
    if (step2Slot) {
      step2Slot.style.display = 'none';
      step2Slot.innerHTML = '';
    }
    if (step3Slot) {
      step3Slot.style.display = 'none';
      step3Slot.innerHTML = '';
    }
    if (btnCreate) btnCreate.classList.remove('bula-spotlight-target');
    if (btnSchedule) btnSchedule.classList.remove('bula-spotlight-target');
    if (btnGoSchedule) btnGoSchedule.style.display = 'none';
    if (btnFinish) btnFinish.style.display = 'none';
    if (btnSkip) btnSkip.style.display = '';
    if (selectorModal) selectorModal.classList.remove('bula-tour-step2-active');
    if (viewSup) viewSup.classList.remove('bula-tour-spotlight-on');

    if (this._bulaTourRepositionHandler) {
      window.removeEventListener('resize', this._bulaTourRepositionHandler);
      window.removeEventListener('scroll', this._bulaTourRepositionHandler, true);
      this._bulaTourRepositionHandler = null;
    }
  },

  goToScheduleFromBulaTour() {
    if (this._bulaNewRouteMasterCtx) {
      this._pendingMasterTourAfterScheduleModal = this._bulaNewRouteMasterCtx;
      this._bulaNewRouteMasterCtx = null;
    }
    this.completeBulaTour();
    const btnSchedule = document.getElementById('btn-schedule-config');
    if (btnSchedule && typeof btnSchedule.click === 'function') {
      btnSchedule.click();
    } else if (typeof this.openScheduleModal === 'function') {
      this.openScheduleModal();
    }
  },

  finishBulaTourStep5() {
    const newRouteCtx = this._bulaNewRouteMasterCtx || null;
    this._bulaNewRouteMasterCtx = null;
    this.completeBulaTour();
    if (newRouteCtx && window.bulaMasterTour && typeof window.bulaMasterTour.startForNewRoute === 'function') {
      window.bulaMasterTour.startForNewRoute(newRouteCtx);
    }
  },

  dismissBulaStep3Bubble() {
    const step3Slot = document.getElementById('bula-tour-step3-slot');
    if (step3Slot) {
      step3Slot.style.display = 'none';
    }
  },

  async maybeStartBulaOnboardingTour(preloadedRoutes = null, userParam = null) {
    const currentUser = userParam || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null);
    if (!currentUser || (!currentUser.id && !currentUser.username)) return;

    const routes = Array.isArray(preloadedRoutes)
      ? preloadedRoutes
      : await this.getSupervisorOwnedRoutes(currentUser, false).catch(() => []);
    const userKey = this._getBulaTourStorageKey(currentUser);
    const completadoFlag = localStorage.getItem('bula_tour_completado_' + currentUser?.id) ?? localStorage.getItem(userKey);

    console.log('[BulaSupervisorTour]', {
      userId: currentUser?.id,
      rutas: routes.length,
      completado: completadoFlag
    });

    if (this._bulaTourActive) return;
    if (this.isBulaTourCompleted(currentUser)) return;
    if (routes.length !== 0) return;

    const btnCreate = document.getElementById('btn-route-tab-create');
    if (!btnCreate) return;

    this._bulaTourActive = true;
    setTimeout(() => {
      if (this._bulaTourActive && !this.isBulaTourCompleted(currentUser)) {
        this.showBulaTourStep(1);
      }
    }, 450);
  },

  _syncBulaToggleIcon(widget) {
    const toggleBtn = document.getElementById('btn-bula-tour-pos-toggle');
    if (!toggleBtn || !widget) return;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect ? widget.getBoundingClientRect() : { top: parseFloat(widget.style.top) || 0, height: widget.offsetHeight || 200 };
    const topVal = rect.height ? rect.top : (parseFloat(widget.style.top) || 0);
    const heightVal = rect.height || widget.offsetHeight || 200;
    const inUpperHalf = (topVal + (heightVal / 2)) < (vh / 2);
    toggleBtn.textContent = inUpperHalf ? '⬇️' : '⬆️';
    toggleBtn.title = inUpperHalf ? 'Mover guía abajo' : 'Mover guía arriba';
  },

  _clampBulaWidgetCoords(widget, leftPos, topPos) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const w = widget.offsetWidth || Math.min(390, vw - 24);
    const h = widget.offsetHeight || 210;
    const minPad = 8;
    const maxLeft = Math.max(minPad, vw - w - minPad);
    const maxTop = Math.max(minPad, vh - h - minPad);
    return {
      left: Math.round(Math.max(minPad, Math.min(leftPos, maxLeft))),
      top: Math.round(Math.max(minPad, Math.min(topPos, maxTop)))
    };
  },

  _initBulaSupervisorDrag(widget) {
    if (!widget || widget._bulaDragInitialized) return;
    widget._bulaDragInitialized = true;

    const getPoint = (ev) => {
      if (ev.touches && ev.touches[0]) return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
      if (ev.changedTouches && ev.changedTouches[0]) return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
      return { x: ev.clientX, y: ev.clientY };
    };

    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    const onStart = (ev) => {
      const target = ev.target;
      if (target && target.closest && target.closest('button, a, input, select, textarea')) return;
      const inHandle = target && target.closest && (target.closest('.bula-tour-drag-handle') || target.closest('.bula-tour-avatar'));
      if (!inHandle) return;
      if (ev.type === 'mousedown' && ev.button !== 0) return;

      const pt = getPoint(ev);
      const rect = widget.getBoundingClientRect();
      dragging = true;
      offsetX = pt.x - rect.left;
      offsetY = pt.y - rect.top;

      widget.classList.remove('bula-tour-mode-bottom');
      widget.classList.add('bula-tour-dragging', 'bula-tour-user-moved');
      if (widget.dataset) widget.dataset.userMoved = 'true';
      widget.style.left = `${Math.round(rect.left)}px`;
      widget.style.top = `${Math.round(rect.top)}px`;
      widget.style.right = 'auto';
      widget.style.bottom = 'auto';
      widget.style.margin = '0';
      widget.style.transform = 'none';

      if (ev.cancelable) ev.preventDefault();
    };

    const onMove = (ev) => {
      if (!dragging) return;
      const pt = getPoint(ev);
      const clamped = this._clampBulaWidgetCoords(widget, pt.x - offsetX, pt.y - offsetY);
      widget.style.left = `${clamped.left}px`;
      widget.style.top = `${clamped.top}px`;
      this._syncBulaToggleIcon(widget);
      if (ev.cancelable) ev.preventDefault();
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      widget.classList.remove('bula-tour-dragging');
      this._syncBulaToggleIcon(widget);
    };

    widget.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    widget.addEventListener('touchstart', onStart, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
  },

  toggleBulaWidgetPosition() {
    const widget = document.getElementById('bula-tour-widget');
    const pointer = document.getElementById('bula-tour-pointer');
    if (!widget) return;

    this._initBulaSupervisorDrag(widget);
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect();
    const w = widget.offsetWidth || Math.min(390, vw - 24);
    const h = widget.offsetHeight || 210;
    const safeBottom = vw < 640 ? 84 : 16;
    const currentlyInUpperHalf = (rect.top + (h / 2)) < (vh / 2);

    const targetLeft = rect.width ? rect.left : Math.max(8, Math.round((vw - w) / 2));
    const targetTop = currentlyInUpperHalf ? (vh - h - safeBottom) : 12;
    const clamped = this._clampBulaWidgetCoords(widget, targetLeft, targetTop);

    widget.classList.remove('bula-tour-mode-bottom');
    widget.classList.add('bula-tour-user-moved');
    widget.classList.toggle('bula-tour-pos-top', !currentlyInUpperHalf);
    if (widget.dataset) widget.dataset.userMoved = 'true';
    widget.style.left = `${clamped.left}px`;
    widget.style.top = `${clamped.top}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
    widget.style.margin = '0';
    widget.style.transform = 'none';

    if (pointer) {
      pointer.textContent = !currentlyInUpperHalf ? '👇' : '👆';
    }
    this._syncBulaToggleIcon(widget);
  },

  _positionBulaWidgetNearTarget(targetEl) {
    const widget = document.getElementById('bula-tour-widget');
    const pointer = document.getElementById('bula-tour-pointer');
    if (!widget || !targetEl) return;

    this._initBulaSupervisorDrag(widget);

    if (widget.dataset && widget.dataset.userMoved === 'true') {
      const curLeft = parseFloat(widget.style.left);
      const curTop = parseFloat(widget.style.top);
      if (!isNaN(curLeft) && !isNaN(curTop)) {
        const clamped = this._clampBulaWidgetCoords(widget, curLeft, curTop);
        widget.style.left = `${clamped.left}px`;
        widget.style.top = `${clamped.top}px`;
        this._syncBulaToggleIcon(widget);
      }
      return;
    }

    const rect = targetEl.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const widgetWidth = widget.offsetWidth || Math.min(390, vw - 24);
    const widgetHeight = widget.offsetHeight || 205;
    const safeBottom = vw < 640 ? 84 : 18;

    let leftPos = rect.left;
    if (leftPos + widgetWidth > vw - 8) leftPos = vw - widgetWidth - 8;
    if (leftPos < 8) leftPos = 8;

    const targetCenterY = rect.top + (rect.height / 2);
    const placeAbove = targetCenterY > (vh * 0.52) || (rect.bottom + 10 + widgetHeight > vh - safeBottom);

    let topPos;
    if (placeAbove) {
      widget.classList.add('bula-tour-pos-top');
      const idealAbove = rect.top - widgetHeight - 12;
      if (idealAbove >= 8) {
        topPos = Math.min(idealAbove, Math.max(8, Math.round(vh * 0.14)));
        if (topPos + widgetHeight > rect.top - 8) {
          topPos = Math.max(8, rect.top - widgetHeight - 10);
        }
      } else {
        topPos = 8;
      }
    } else {
      widget.classList.remove('bula-tour-pos-top');
      const preferredTop = rect.bottom + 10;
      const maxTop = Math.max(8, vh - widgetHeight - safeBottom);
      topPos = Math.max(8, Math.min(preferredTop, maxTop));
    }

    const clamped = this._clampBulaWidgetCoords(widget, leftPos, topPos);
    widget.style.left = `${clamped.left}px`;
    widget.style.top = `${clamped.top}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
    widget.style.margin = '0';
    widget.style.transform = 'none';

    if (pointer) {
      const targetCenterX = rect.left + (rect.width / 2);
      const pointerLeft = Math.max(22, Math.min(widgetWidth - 46, Math.round(targetCenterX - clamped.left - 12)));
      pointer.textContent = placeAbove ? '👇' : '👆';
      pointer.style.marginLeft = `${pointerLeft}px`;
      pointer.style.display = 'inline-flex';
    }
    this._syncBulaToggleIcon(widget);
  },

  showBulaTourStep(stepNumber) {
    if (!this._bulaTourActive) return;
    this._bulaTourStep = stepNumber;
    this.hideBulaTourUI();

    const backdrop = document.getElementById('bula-tour-backdrop');
    const widget = document.getElementById('bula-tour-widget');
    const avatarEl = document.getElementById('bula-tour-avatar');
    const stepPill = document.getElementById('bula-tour-step-pill');
    const msgEl = document.getElementById('bula-tour-message');
    const btnUnderstood = document.getElementById('btn-bula-tour-understood');
    const pointer = document.getElementById('bula-tour-pointer');
    const viewSup = document.getElementById('view-supervisor');

    if (avatarEl && !avatarEl.innerHTML.trim()) {
      avatarEl.innerHTML = this.getBulaMascotSvg();
    }

    // PASO 1: Spotlight en el botón "+ Crear Ruta"
    if (stepNumber === 1) {
      const btnCreate = document.getElementById('btn-route-tab-create');
      if (!btnCreate || !widget) return;

      if (viewSup) viewSup.classList.add('bula-tour-spotlight-on');
      if (backdrop) backdrop.style.display = 'block';
      btnCreate.classList.add('bula-spotlight-target');

      try {
        btnCreate.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {}

      if (stepPill) stepPill.textContent = 'Paso 1 de 4';
      if (msgEl) {
        msgEl.innerHTML = '¡Hola! Te enseño cómo funciona BulaPay. Pincha en <strong>+ Crear Ruta</strong> para empezar.';
      }
      if (btnUnderstood) btnUnderstood.style.display = 'none';
      if (pointer) pointer.textContent = '👆';

      widget.classList.remove('bula-tour-mode-bottom');
      widget.style.display = 'block';
      this._positionBulaWidgetNearTarget(btnCreate);

      this._bulaTourRepositionHandler = () => {
        if (this._bulaTourActive && this._bulaTourStep === 1) {
          this._positionBulaWidgetNearTarget(btnCreate);
        }
      };
      window.addEventListener('resize', this._bulaTourRepositionHandler);
      window.addEventListener('scroll', this._bulaTourRepositionHandler, true);
      setTimeout(() => this._bulaTourRepositionHandler && this._bulaTourRepositionHandler(), 260);
      return;
    }

    // PASO 2: Spotlight en el selector "Nueva Ruta" vs "Migrar Ruta" con Bula 100% visible justo debajo del modal
    if (stepNumber === 2) {
      const selectorModal = document.getElementById('modal-route-mode-selector');
      const step2Slot = document.getElementById('bula-tour-step2-slot');
      if (!selectorModal) return;

      if (viewSup) viewSup.classList.add('bula-tour-spotlight-on');
      selectorModal.classList.add('bula-tour-step2-active');

      if (step2Slot) {
        step2Slot.innerHTML = `
          <div class="bula-tour-pointer" aria-hidden="true">👆</div>
          <div class="bula-tour-card">
            <div class="bula-tour-avatar" aria-hidden="true">${this.getBulaMascotSvg()}</div>
            <div class="bula-tour-bubble">
              <div class="bula-tour-bubble-top">
                <span class="bula-tour-name-badge">🛵 Bula · Guía BulaPay</span>
                <span class="bula-tour-step-pill">Paso 2 de 4</span>
              </div>
              <p class="bula-tour-message">
                Elige según tu caso: pulsa <strong>Migrar Ruta</strong> si ya tienes datos y clientes en la calle, o <strong>Nueva Ruta</strong> si vas a empezar una ruta desde cero.
              </p>
              <div class="bula-tour-actions">
                <button type="button" class="bula-tour-btn-skip" onclick="if(window.supervisorModule) supervisorModule.skipBulaTour();">Omitir guía</button>
              </div>
            </div>
          </div>
        `;
        step2Slot.style.display = 'block';
        selectorModal.scrollTop = 0;
      }
      return;
    }

    // PASO 3: Tarjeta compacta flotante arriba del formulario (sin bloquear los inputs)
    if (stepNumber === 3) {
      const step3Slot = document.getElementById('bula-tour-step3-slot');
      if (!step3Slot) return;

      step3Slot.innerHTML = `
        <div class="bula-tour-card">
          <div class="bula-tour-avatar" aria-hidden="true">${this.getBulaMascotSvg()}</div>
          <div class="bula-tour-bubble">
            <div class="bula-tour-bubble-top">
              <span class="bula-tour-name-badge">🛵 Bula · Guía BulaPay</span>
              <span class="bula-tour-step-pill">Paso 3 de 4</span>
            </div>
            <p class="bula-tour-message">
              Crea tu ruta llenando los datos del agente. Si elegiste <strong>Migrar Ruta</strong>, el capital que ingreses es solo de referencia y no afecta la caja del día.
            </p>
            <div class="bula-tour-actions">
              <button type="button" class="bula-tour-btn-understood" onclick="if(window.supervisorModule) supervisorModule.dismissBulaStep3Bubble();">Entendido</button>
              <button type="button" class="bula-tour-btn-skip" onclick="if(window.supervisorModule) supervisorModule.skipBulaTour();">Omitir guía</button>
            </div>
          </div>
        </div>
      `;
      step3Slot.style.display = 'block';
      return;
    }

    // PASO 5: Spotlight en el botón superior "⚙️ Configurar Horario de Rutas"
    if (stepNumber === 5) {
      const btnSchedule = document.getElementById('btn-schedule-config');
      const btnGoSchedule = document.getElementById('btn-bula-tour-go-schedule');
      const btnFinish = document.getElementById('btn-bula-tour-finish');
      const btnSkip = document.getElementById('btn-bula-tour-skip');
      if (!btnSchedule || !widget) return;

      if (viewSup) viewSup.classList.add('bula-tour-spotlight-on');
      if (backdrop) backdrop.style.display = 'block';
      btnSchedule.classList.add('bula-spotlight-target');

      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        btnSchedule.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (_) {}

      if (stepPill) stepPill.textContent = 'Paso 5 de 5';
      if (msgEl) {
        msgEl.innerHTML = '¡Listo, ya registraste tu primera ruta! Ahora, para finalizar, ve a la parte de arriba en <strong>Configurar Horario de Rutas</strong> y ajústalo si lo deseas. Ya viene predeterminado de <strong>6:00 a. m. a 6:00 p. m. de lunes a sábado</strong>, pero puedes cambiarlo a tu gusto.';
      }
      if (btnUnderstood) btnUnderstood.style.display = 'none';
      if (btnSkip) btnSkip.style.display = 'none';
      if (btnGoSchedule) btnGoSchedule.style.display = 'inline-flex';
      if (btnFinish) btnFinish.style.display = 'inline-flex';
      if (pointer) pointer.textContent = '👆';

      widget.classList.remove('bula-tour-mode-bottom');
      widget.classList.add('bula-tour-step5-mode');
      widget.style.display = 'block';

      const positionStep5 = () => {
        this._initBulaSupervisorDrag(widget);
        if (widget.dataset && widget.dataset.userMoved === 'true') {
          const curLeft = parseFloat(widget.style.left);
          const curTop = parseFloat(widget.style.top);
          if (!isNaN(curLeft) && !isNaN(curTop)) {
            const clamped = this._clampBulaWidgetCoords(widget, curLeft, curTop);
            widget.style.left = `${clamped.left}px`;
            widget.style.top = `${clamped.top}px`;
            this._syncBulaToggleIcon(widget);
          }
          return;
        }

        const rect = btnSchedule.getBoundingClientRect();
        const vw = window.innerWidth || document.documentElement.clientWidth || 375;
        const vh = window.innerHeight || document.documentElement.clientHeight || 667;
        const isMobile = vw < 640;
        const widgetWidth = isMobile ? Math.min(420, vw - 24) : Math.min(390, vw - 24);
        const widgetHeight = widget.offsetHeight || 245;
        const safeBottom = isMobile ? 96 : 24;

        let leftPos = isMobile ? Math.max(12, Math.round((vw - widgetWidth) / 2)) : rect.left;
        if (!isMobile) {
          if (leftPos + widgetWidth > vw - 12) leftPos = vw - widgetWidth - 12;
          if (leftPos < 12) leftPos = 12;
        }

        const preferredTop = rect.bottom > 0 && rect.bottom < vh - 120
          ? rect.bottom + 10
          : Math.round(vh * 0.22);
        const maxTop = Math.max(16, vh - widgetHeight - safeBottom);
        const topPos = Math.max(16, Math.min(preferredTop, maxTop));

        widget.classList.remove('bula-tour-pos-top');
        widget.style.left = `${Math.round(leftPos)}px`;
        widget.style.top = `${Math.round(topPos)}px`;
        widget.style.right = 'auto';
        widget.style.bottom = 'auto';
        widget.style.transform = 'none';

        if (pointer) {
          const targetCenterX = rect.left + (rect.width / 2);
          const pointerLeft = Math.max(22, Math.min(widgetWidth - 46, Math.round(targetCenterX - leftPos - 12)));
          pointer.textContent = '👆';
          pointer.style.marginLeft = `${pointerLeft}px`;
          pointer.style.display = rect.bottom > 0 && rect.bottom < vh - 120 ? 'inline-flex' : 'none';
        }
        this._syncBulaToggleIcon(widget);
      };

      positionStep5();
      this._bulaTourRepositionHandler = () => {
        if (this._bulaTourActive && this._bulaTourStep === 5) {
          positionStep5();
        }
      };
      window.addEventListener('resize', this._bulaTourRepositionHandler);
      window.addEventListener('scroll', this._bulaTourRepositionHandler, true);
      setTimeout(() => this._bulaTourRepositionHandler && this._bulaTourRepositionHandler(), 260);
    }
  },

  openRouteModeSelectorModal() {
    const modal = document.getElementById('modal-route-mode-selector');
    if (modal) modal.style.display = 'flex';
    if (this._bulaTourActive && this._bulaTourStep === 1) {
      this.showBulaTourStep(2);
    }
  },

  closeRouteModeSelectorModal() {
    const modal = document.getElementById('modal-route-mode-selector');
    if (modal) modal.style.display = 'none';
    if (this._bulaTourActive && this._bulaTourStep === 2) {
      this.showBulaTourStep(1);
    }
  },

  setCreateRouteMode(isMigrate = false) {
    this.isMigratingRouteMode = Boolean(isMigrate);
    const titleEl = document.getElementById('create-route-panel-title');
    const bannerEl = document.getElementById('create-route-migrate-badge');
    const capGroupEl = document.getElementById('route-capital-group');
    const marginGroupEl = document.getElementById('route-margin-group');
    const capLabelEl = document.getElementById('route-capital-label');
    const capInputEl = document.getElementById('route-capital');
    const submitBtnEl = document.getElementById('btn-submit-create-route');

    if (this.isMigratingRouteMode) {
      if (titleEl) titleEl.textContent = '📦 Migrar Ruta Existente';
      if (bannerEl) bannerEl.style.display = 'block';
      if (capGroupEl) capGroupEl.style.display = 'none';
      if (marginGroupEl) marginGroupEl.style.gridColumn = '1 / -1';
      if (capInputEl) {
        capInputEl.removeAttribute('required');
        capInputEl.disabled = true;
        capInputEl.value = '0';
      }
      if (submitBtnEl) submitBtnEl.textContent = '📦 Migrar Ruta y Agentes';
    } else {
      if (titleEl) titleEl.textContent = 'Crear Nueva Ruta Logística';
      if (bannerEl) bannerEl.style.display = 'none';
      if (capGroupEl) capGroupEl.style.display = '';
      if (marginGroupEl) marginGroupEl.style.gridColumn = '';
      if (capLabelEl) capLabelEl.textContent = 'Capital Asignado';
      if (capInputEl) {
        capInputEl.disabled = false;
        capInputEl.setAttribute('required', 'required');
        if (capInputEl.value === '0') capInputEl.value = '';
        capInputEl.placeholder = 'Ej. 1.000.000';
      }
      if (submitBtnEl) submitBtnEl.textContent = 'Crear Ruta y Agentes';
    }
    this.updateRouteDiscountsToggleUI();
  },

  updateRouteDiscountsToggleUI() {
    const toggleEl = document.getElementById('route-incluir-descuentos');
    const helpEl = document.getElementById('route-incluir-descuentos-help');
    const cardEl = document.getElementById('route-discounts-toggle-card');
    if (!toggleEl) return;
    const isChecked = Boolean(toggleEl.checked);
    if (helpEl) {
      helpEl.textContent = isChecked
        ? 'Ejemplo: en un crédito de $100.000, si se descuentan 2 cuotas ($8.000) y se entregan $92.000, esos $8.000 se suman a tu Cierre de Caja y el cobrador debe entregártelos.'
        : 'Descuento opcional: si el agente lo aplica (ej. $8.000 en un crédito de $100.000), NO se suma a tu caja; ese dinero queda como bono para el cobrador.';
    }
    if (cardEl) {
      cardEl.classList.toggle('is-off', !isChecked);
    }
  },

  async openCreateRouteWithMode(mode = 'new') {
    const modal = document.getElementById('modal-route-mode-selector');
    if (modal) modal.style.display = 'none';
    this.setCreateRouteMode(mode === 'migrate');
    await this.setRouteActionPanel('create');
    if (this._bulaTourActive && (this._bulaTourStep === 2 || this._bulaTourStep === 1)) {
      this.showBulaTourStep(3);
    }
  },

  async setRouteActionPanel(panelName = null) {
    const btnTabCreate = document.getElementById('btn-route-tab-create');
    const btnTabManage = document.getElementById('btn-route-tab-manage');
    const contentCreate = document.getElementById('route-tab-content-create');
    const contentManage = document.getElementById('route-tab-content-manage');

    const showCreate = panelName === 'create';
    const showManage = panelName === 'manage';

    if (btnTabCreate) {
      btnTabCreate.classList.toggle('active', showCreate);
      btnTabCreate.setAttribute('aria-expanded', showCreate ? 'true' : 'false');
    }
    if (btnTabManage) {
      btnTabManage.classList.toggle('active', showManage);
      btnTabManage.setAttribute('aria-expanded', showManage ? 'true' : 'false');
    }
    if (contentCreate) {
      contentCreate.style.display = showCreate ? 'block' : 'none';
    }
    if (contentManage) {
      contentManage.style.display = showManage ? 'block' : 'none';
    }

    if (showCreate) {
      this.updateRouteCreationLimitUI().catch(() => {});
    } else if (showManage) {
      await this.renderManageRoutesList();
    }
  },

  setSupervisorMapVisible(isVisible) {
    const collapsible = document.getElementById('supervisor-map-collapsible');
    const toggleBtn = document.getElementById('btn-toggle-supervisor-map');
    const show = !!isVisible;

    if (collapsible) {
      collapsible.style.display = show ? 'block' : 'none';
    }
    if (toggleBtn) {
      toggleBtn.classList.toggle('active', show);
      toggleBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
      const labelSpan = toggleBtn.querySelector('span');
      if (labelSpan) {
        labelSpan.textContent = show ? 'Ocultar mapa' : 'Ver agente en mapa';
      } else {
        toggleBtn.textContent = show ? '🗺️ Ocultar mapa' : '🗺️ Ver agente en mapa';
      }
    }

    if (show) {
      if (!this.mapInstance) {
        this.initGpsMap();
      }
      const refreshMapLayout = () => {
        if (this.mapInstance && typeof this.mapInstance.invalidateSize === 'function') {
          this.mapInstance.invalidateSize(true);
        }
      };
      refreshMapLayout();
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => refreshMapLayout());
      }
      setTimeout(() => {
        refreshMapLayout();
        if (typeof this.updateMapMarkers === 'function') {
          this.updateMapMarkers().catch(() => {});
        }
      }, 180);
    }
  },

  toggleSupervisorMap() {
    const collapsible = document.getElementById('supervisor-map-collapsible');
    const isCurrentlyVisible = collapsible && collapsible.style.display !== 'none';
    this.setSupervisorMapVisible(!isCurrentlyVisible);
  },

  toggleRoutesTableMode() {
    const tableWrap = document.getElementById('routes-table-wrapper');
    const cardsWrap = document.getElementById('routes-cards-container');
    const btn = document.getElementById('btn-toggle-routes-view');
    if (!tableWrap) return;

    const showTable = tableWrap.style.display === 'none';
    tableWrap.style.display = showTable ? 'block' : 'none';
    if (cardsWrap) cardsWrap.style.display = showTable ? 'none' : 'grid';
    if (btn) btn.textContent = showTable ? 'Ver tarjetas' : 'Ver tabla';
  },

  toggleLiveFeedBody() {
    const body = document.getElementById('live-feed-content');
    const chevron = document.getElementById('live-feed-chevron');
    const headerBtn = body ? body.previousElementSibling : null;
    if (!body) return;

    const isHidden = body.style.display === 'none';
    body.style.display = isHidden ? 'flex' : 'none';
    if (chevron) {
      chevron.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(-90deg)';
      chevron.style.transition = 'transform 0.2s ease';
    }
    if (headerBtn) {
      headerBtn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
    }
  },

  async openRouteCardDetails(routeId, agentUsername = '') {
    await this.openKpiModal('agents');
    if (agentUsername) {
      await this.showModalAgentDetail(agentUsername);
    }
  },

  focusRouteOnMap(routeId) {
    const filter = document.getElementById('map-route-filter');
    if (filter && routeId) {
      const hasOption = Array.from(filter.options || []).some(o => String(o.value) === String(routeId));
      if (hasOption) filter.value = String(routeId);
    }
    this.setSupervisorMapVisible(true);
    setTimeout(() => {
      if (typeof this.centerMapOnRoute === 'function') {
        this.centerMapOnRoute();
      }
      const mapPanel = document.getElementById('supervisor-map-collapsible');
      if (mapPanel && typeof mapPanel.scrollIntoView === 'function') {
        mapPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 200);
  },

  async handleMobileNav(tab) {
    const navItems = document.querySelectorAll('#supervisor-mobile-bottom-nav .sup-nav-item');
    navItems.forEach(item => {
      item.classList.toggle('active', item.getAttribute('data-sup-nav') === tab);
    });

    if (tab === 'inicio') {
      await this.setRouteActionPanel(null);
      this.setSupervisorMapVisible(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (tab === 'rutas') {
      await this.setRouteActionPanel('manage');
      const manageEl = document.getElementById('route-tab-content-manage');
      if (manageEl && typeof manageEl.scrollIntoView === 'function') {
        manageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else if (tab === 'caja') {
      if (typeof this.openCierreCajaModal === 'function') {
        this.openCierreCajaModal();
      }
    } else if (tab === 'clientes') {
      if (typeof this.openKpiModal === 'function') {
        this.openKpiModal('agents');
      }
    } else if (tab === 'ajustes') {
      if (typeof this.openScheduleModal === 'function') {
        this.openScheduleModal();
      }
    }
  },

  bindEvents() {
    if (!this._domEventsBound) {
      this._domEventsBound = true;

      // Botones desplegables independientes para Crear Ruta / Gestionar Rutas (ocultos por defecto)
      const btnTabCreate = document.getElementById('btn-route-tab-create');
      const btnTabManage = document.getElementById('btn-route-tab-manage');
      const contentCreate = document.getElementById('route-tab-content-create');
      const contentManage = document.getElementById('route-tab-content-manage');

      if (btnTabCreate && btnTabManage) {
        btnTabCreate.addEventListener('click', () => {
          const isOpen = contentCreate && contentCreate.style.display !== 'none';
          if (isOpen) {
            this.setRouteActionPanel(null);
          } else {
            this.openRouteModeSelectorModal();
          }
        });

        btnTabManage.addEventListener('click', async () => {
          const isOpen = contentManage && contentManage.style.display !== 'none';
          await this.setRouteActionPanel(isOpen ? null : 'manage');
        });
      }

      // Submit del formulario para agregar agente en el modal
      const formModalAddAgent = document.getElementById('form-modal-add-agent');
      if (formModalAddAgent) {
        formModalAddAgent.addEventListener('submit', async (e) => {
          e.preventDefault();
          await this.handleAddAgentFromModal();
        });
      }

      // Crear Nueva Ruta y Credenciales de Agente (Múltiples)
      const routeCapitalInput = document.getElementById('route-capital');
      if (routeCapitalInput) {
        routeCapitalInput.addEventListener('input', (e) => {
          const raw = e.target.value.replace(/\D/g, '');
          e.target.value = raw ? parseInt(raw, 10).toLocaleString('es-CO') : '';
          this.calculateRouteSuggestedQuota();
        });
      }

      if (this.formCreateRoute) {
        const scrollFocusedRouteField = (field) => {
          if (!field || typeof field.scrollIntoView !== 'function') return;
          const isMobileOrLandscape = window.innerWidth <= 1024 || window.innerHeight <= 600 || ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
          if (!isMobileOrLandscape) return;
          try {
            field.scrollIntoView({ block: 'center', behavior: 'smooth', inline: 'nearest' });
          } catch (_) {
            try { field.scrollIntoView({ block: 'center' }); } catch (__) {}
          }
        };

        this._routeFieldScrollTimer = null;
        this._routeFieldBlurTimer = null;
        this._activeCreateRouteField = null;

        if (window.visualViewport && !this._routeVisualViewportHandler) {
          this._routeVisualViewportHandler = () => {
            if (this._activeCreateRouteField && document.body.classList.contains('supervisor-route-input-focused')) {
              scrollFocusedRouteField(this._activeCreateRouteField);
            }
          };
          window.visualViewport.addEventListener('resize', this._routeVisualViewportHandler);
        }

        this.formCreateRoute.addEventListener('focusin', (e) => {
          const target = e.target;
          if (!target || !target.matches || !target.matches('input, select, textarea')) return;
          const isMobileOrLandscape = window.innerWidth <= 1024 || window.innerHeight <= 600 || ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
          if (!isMobileOrLandscape) return;

          if (this._routeFieldBlurTimer) {
            clearTimeout(this._routeFieldBlurTimer);
            this._routeFieldBlurTimer = null;
          }
          this._activeCreateRouteField = target;
          document.body.classList.add('supervisor-route-input-focused');
          this.hideOrientationWarning();

          scrollFocusedRouteField(target);
          if (this._routeFieldScrollTimer) clearTimeout(this._routeFieldScrollTimer);
          this._routeFieldScrollTimer = setTimeout(() => {
            if (document.activeElement === target) {
              scrollFocusedRouteField(target);
            }
          }, 300);
        });

        this.formCreateRoute.addEventListener('focusout', () => {
          if (this._routeFieldBlurTimer) clearTimeout(this._routeFieldBlurTimer);
          this._routeFieldBlurTimer = setTimeout(() => {
            const active = document.activeElement;
            const stillInside = !!(active && this.formCreateRoute && this.formCreateRoute.contains(active) && active.matches && active.matches('input, select, textarea'));
            if (!stillInside) {
              this._activeCreateRouteField = null;
              document.body.classList.remove('supervisor-route-input-focused');
            }
          }, 120);
        });

        const createRouteSubmitBtn = this.formCreateRoute.querySelector('button[type="submit"]');
        if (createRouteSubmitBtn) {
          createRouteSubmitBtn.addEventListener('click', async (e) => {
            if (this._supervisorOwnedRouteCount >= this.MAX_ROUTES_PER_SUPERVISOR) {
              e.preventDefault();
              const ownedRoutes = await this.getSupervisorOwnedRoutes(null, true);
              await this.updateRouteCreationLimitUI(ownedRoutes);
              if (ownedRoutes.length >= this.MAX_ROUTES_PER_SUPERVISOR) {
                this.showRouteLimitReachedMessage(ownedRoutes.length);
              }
            }
          });
        }

        this.formCreateRoute.addEventListener('submit', async (e) => {
          e.preventDefault();

          const supervisorUser = window.BulaPayDB.getCurrentUser();
          if (!supervisorUser || !supervisorUser.username) {
            alert('❌ Sesión de supervisor no válida. Inicie sesión nuevamente.');
            return;
          }

          // Validar límite máximo de 3 rutas por supervisor antes de crear
          const ownedRoutes = await this.getSupervisorOwnedRoutes(null, true);
          await this.updateRouteCreationLimitUI(ownedRoutes);
          if (ownedRoutes.length >= this.MAX_ROUTES_PER_SUPERVISOR) {
            this.showRouteLimitReachedMessage(ownedRoutes.length);
            return;
          }
          
          const isMigratedRoute = this.isMigratingRouteMode === true;
          const routeName = document.getElementById('route-name').value.trim();
          const capitalRaw = isMigratedRoute ? '0' : document.getElementById('route-capital').value.replace(/\D/g, '');
          const capitalBase = isMigratedRoute ? 0 : (parseFloat(capitalRaw) || 0);
          const incluirDescuentosEl = document.getElementById('route-incluir-descuentos');
          const incluirDescuentosEnCaja = incluirDescuentosEl ? Boolean(incluirDescuentosEl.checked) : true;
          
          // Obtener todos los agentes definidos en el formulario
          const agentGroups = document.querySelectorAll('#route-agents-list .agent-fields-group');
          const agentsData = [];
          let validationFailed = false;

          for (const group of agentGroups) {
            const nameInput = group.querySelector('.route-agent-name').value.trim();
            const cedulaInput = group.querySelector('.route-agent-cedula').value.trim();
            const usernameInput = group.querySelector('.route-agent-username').value.trim().toLowerCase();
            const passwordInput = group.querySelector('.route-agent-password').value;

            // Validar si el usuario ya existe
            const existingUser = await window.BulaPayDB.getUserByUsername(usernameInput);
            if (existingUser) {
              alert(`❌ El nombre de usuario "${usernameInput}" ya está registrado.`);
              validationFailed = true;
              return;
            }

            agentsData.push({
              name: nameInput,
              cedula: cedulaInput,
              username: usernameInput,
              password: passwordInput
            });
          }

          if (validationFailed || agentsData.length === 0) return;

          const routeId = 'route_' + Date.now();

          // 1. Crear la Ruta Logística PRIMERO (para que la FK en users sea válida)
          const combinedNames = agentsData.map(a => a.name).join(', ');
          const combinedUsernames = agentsData.map(a => a.username).join(', ');

          const migracionExpiraEn = isMigratedRoute
            ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
            : null;

          const newRoute = {
            id: routeId,
            name: routeName,
            agentUsername: combinedUsernames,
            agentName: combinedNames,
            capital: isMigratedRoute ? 0 : capitalBase,
            es_ruta_migrada: isMigratedRoute,
            capital_migrado_referencia: isMigratedRoute ? capitalBase : 0,
            migracion_expira_en: migracionExpiraEn,
            incluir_descuentos_en_caja: incluirDescuentosEnCaja,
            collected: 0,
            status: 'En Ruta',
            date: new Date().toISOString().split('T')[0]
          };

          let pendingMigratedMasterCtx = null;

          try {
            await window.BulaPayDB.saveRoute(newRoute);

            // 2. Registrar cada agente en la base de datos SEGUNDO
            for (const agent of agentsData) {
              const newAgent = {
                username: agent.username,
                password: agent.password,
                name: agent.name,
                role: 'Agente de Ruta',
                supervisor: supervisorUser.username,
                supervisor_id: supervisorUser.username,
                routeId: routeId,
                documentType: 'CC',
                documentNumber: agent.cedula,
                fecha_vencimiento: supervisorUser.fecha_vencimiento || (supervisorUser.fecha_corte ? (String(supervisorUser.fecha_corte).includes('T') ? supervisorUser.fecha_corte : `${supervisorUser.fecha_corte}T23:59:59.999Z`) : null),
                fecha_corte: supervisorUser.fecha_corte || (supervisorUser.fecha_vencimiento ? String(supervisorUser.fecha_vencimiento).split('T')[0] : null)
              };
              await window.BulaPayDB.saveUser(newAgent);
            }

            if (isMigratedRoute) {
              const migrationGuideLink = '[LINK_A_LA_GUIA]';
              const migrationTitle = '🚀 ¡Ruta en modo migración por 24 horas!';
              const migrationText = `A partir de ahora, los agentes asignados tienen 24 horas para registrar los cartones existentes y ponerlos al día con Pago Masivo (esos pagos masivos NO se reflejarán en la caja del día durante este periodo).\n\nAquí puedes ver la guía paso a paso de cómo hacerlo: ${migrationGuideLink}\n\nGracias por confiar en BulaPay.`;

              // Enviar notificación automática a la campanita de cada agente asignado
              if (window.BulaPayDB && typeof window.BulaPayDB.saveNotificacion === 'function') {
                await Promise.allSettled(
                  agentsData.map(agent =>
                    window.BulaPayDB.saveNotificacion({
                      titulo: migrationTitle,
                      mensaje: migrationText,
                      categoria: 'MIGRACION_RUTA',
                      tipo_mensaje: 'alerta',
                      target_username: agent.username,
                      username: agent.username
                    })
                  )
                );
              }

              // Mostrar modal de confirmación claro al supervisor (Paso 4 del tour de Bula si aplica)
              const showBulaStep4 = Boolean(this._bulaTourActive || !this.isBulaTourCompleted(supervisorUser));
              if (showBulaStep4) {
                this.hideBulaTourUI();
              }

              if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
                const guideHtml = /^https?:\/\//i.test(migrationGuideLink)
                  ? `<a href="${migrationGuideLink}" target="_blank" rel="noopener noreferrer" style="color: #34d399; font-weight: 700; text-decoration: underline;">${migrationGuideLink}</a>`
                  : `<strong style="color: #34d399;">${migrationGuideLink}</strong>`;
                const bulaStep4Html = `
                  <div class="bula-step4-mascot-row">
                    <div class="bula-step4-mascot-avatar" aria-hidden="true">${this.getBulaMascotSvg()}</div>
                    <p class="bula-step4-mascot-quote">
                      ¡Excelente! Tus agentes tienen <strong>24 horas</strong> para registrar los cartones existentes y ponerlos al día con <strong>Pago Masivo</strong> (no afectará la caja hoy). ¡Muchos éxitos con <strong>BulaPay</strong>!
                    </p>
                  </div>
                `;
                await Swal.fire({
                  title: migrationTitle,
                  html: `
                    <div class="bula-step4-modal-wrap">
                      ${bulaStep4Html}
                      <div style="text-align: left; font-size: 0.88rem; line-height: 1.5; color: #cbd5e1;">
                        <p style="margin: 0 0 0.55rem 0;">
                          Ruta migrada: <strong style="color: #ffffff;">${routeName}</strong> (${agentsData.length} ${agentsData.length === 1 ? 'agente asignado' : 'agentes asignados'}).
                        </p>
                        <p style="margin: 0;">
                          Aquí puedes ver la guía paso a paso de cómo hacerlo: ${guideHtml}
                        </p>
                      </div>
                    </div>
                  `,
                  confirmButtonText: '¡Entendido, empecemos!',
                  background: '#0b132b',
                  color: '#ffffff',
                  confirmButtonColor: '#10b981'
                });
              } else {
                alert(`${migrationTitle}\n\n${migrationText}`);
              }

              if (showBulaStep4) {
                this._bulaNewRouteMasterCtx = null;
                this._pendingBulaStep5 = false;
                this.completeBulaTour();
              }
              pendingMigratedMasterCtx = {
                mode: 'migrated',
                route: newRoute,
                routeName: routeName,
                agentName: (agentsData[0] && (agentsData[0].name || agentsData[0].username)) || combinedNames || 'tu agente'
              };
            } else {
              const wasInTour = Boolean(this._bulaTourActive);
              if (wasInTour) {
                this.hideBulaTourUI();
                if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
                  await Swal.fire({
                    title: '🚀 ¡Primera ruta creada!',
                    html: `
                      <div class="bula-step4-modal-wrap">
                        <div class="bula-step4-mascot-row">
                          <div class="bula-step4-mascot-avatar" aria-hidden="true">${this.getBulaMascotSvg()}</div>
                          <p class="bula-step4-mascot-quote">
                            ¡Excelente! Tu ruta <strong>${routeName}</strong> ya está lista con ${agentsData.length} ${agentsData.length === 1 ? 'agente asignado' : 'agentes asignados'}. ¡Muchos éxitos con <strong>BulaPay</strong>!
                          </p>
                        </div>
                      </div>
                    `,
                    confirmButtonText: '¡Entendido, empecemos!',
                    background: '#0b132b',
                    color: '#ffffff',
                    confirmButtonColor: '#10b981'
                  });
                } else {
                  alert(`✅ Ruta "${routeName}" creada con éxito.\n👤 Se registraron ${agentsData.length} agentes asignados.`);
                }
                this._bulaNewRouteMasterCtx = {
                  mode: 'new',
                  routeName: routeName,
                  agentName: (agentsData[0] && (agentsData[0].name || agentsData[0].username)) || 'tu agente'
                };
                this._pendingBulaStep5 = true;
              } else {
                await alert(`✅ Ruta "${routeName}" creada con éxito.\n👤 Se registraron ${agentsData.length} agentes asignados.`);
              }
            }
            
            // Resetear formulario, modo migración, cerrar panel/modal y volver a la vista principal de #supervisor
            this.formCreateRoute.reset();
            const resetToggleEl = document.getElementById('route-incluir-descuentos');
            if (resetToggleEl) resetToggleEl.checked = true;
            this.setCreateRouteMode(false);
            const selectorModalEl = document.getElementById('modal-route-mode-selector');
            if (selectorModalEl) selectorModalEl.style.display = 'none';
            document.body.classList.remove('supervisor-route-input-focused');
            this._activeCreateRouteField = null;
            document.getElementById('route-agents-list').innerHTML = `
              <div class="agent-fields-group" style="background: rgba(255,255,255,0.01); border: 1px solid var(--border-color); border-radius: 8px; padding: 0.75rem; margin-bottom: 0.75rem;">
                <h5 style="color: var(--text-secondary); font-size: 0.75rem; margin-bottom: 0.5rem;">Agente Principal</h5>
                <div class="form-group" style="margin-bottom: 0.75rem;">
                  <label style="font-size: 0.7rem;">Nombre Completo del Agente</label>
                  <input type="text" class="route-agent-name" placeholder="Ej. Juan Pérez" required style="padding: 0.5rem; font-size: 0.85rem;">
                </div>
                <div class="form-group" style="margin-bottom: 0.75rem;">
                  <label style="font-size: 0.7rem;">Número de Cédula</label>
                  <input type="text" class="route-agent-cedula" placeholder="Ej. 12345678" required style="padding: 0.5rem; font-size: 0.85rem;">
                </div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;">
                  <div class="form-group" style="margin-bottom: 0;">
                    <label style="font-size: 0.7rem;">Usuario (Login)</label>
                    <input type="text" class="route-agent-username" placeholder="Usuario" required autocomplete="username" style="padding: 0.5rem; font-size: 0.85rem;">
                  </div>
                  <div class="form-group" style="margin-bottom: 0;">
                    <label style="font-size: 0.7rem;">Contraseña</label>
                    <input type="password" class="route-agent-password" placeholder="Contraseña" required autocomplete="new-password" style="padding: 0.5rem; font-size: 0.85rem;">
                  </div>
                </div>
              </div>
            `;

            await this.setRouteActionPanel(null);
            await this.renderDashboard();
            await this.initMapRouteFilter();
            try {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch (_) {}

            if (pendingMigratedMasterCtx && window.bulaMasterTour && typeof window.bulaMasterTour.startForMigratedRoute === 'function') {
              window.bulaMasterTour.startForMigratedRoute(pendingMigratedMasterCtx);
            } else if (this._pendingBulaStep5) {
              this._pendingBulaStep5 = false;
              if (!this.isBulaTourCompleted(supervisorUser)) {
                this._bulaTourActive = true;
                setTimeout(() => {
                  if (this._bulaTourActive && !this.isBulaTourCompleted(supervisorUser)) {
                    this.showBulaTourStep(5);
                  }
                }, 320);
              }
            }
          } catch (err) {
            console.error(err);
            const errorMsg = err.message || err.details || JSON.stringify(err);
            if (String(errorMsg).toLowerCase().includes('límite incluido de')) {
              this.showRouteLimitReachedMessage(this.MAX_ROUTES_PER_SUPERVISOR);
            } else {
              alert(`❌ Error al crear la ruta o guardar los agentes:\n${errorMsg}`);
            }
          }
        });
      }

      // Conectar el botón de ver cartera de clientes del agente
      const btnViewAgentClients = document.getElementById('btn-view-agent-clients');
      if (btnViewAgentClients) {
        btnViewAgentClients.addEventListener('click', () => this.openAgentAuditView());
      }

      // Calculadora en tiempo real para el valor de cuota en el registro de venta del comercio
      const salePriceInput = document.getElementById('sale-product-price');
      const saleInstallmentsInput = document.getElementById('sale-installments');
      if (salePriceInput && saleInstallmentsInput) {
        const calcFn = () => this.calculateCommerceInstallmentValue();
        salePriceInput.addEventListener('input', calcFn);
        saleInstallmentsInput.addEventListener('input', calcFn);
      }
    }

    // Escuchar el evento de pago, crédito o renovación registrado en tiempo real (sin duplicar)
    if (this.handlePaymentRegistered) {
      window.removeEventListener('bulapay-payment-registered', this.handlePaymentRegistered);
      window.removeEventListener('bulapay-client-updated', this.handlePaymentRegistered);
      window.removeEventListener('bulapay-credit-created', this.handlePaymentRegistered);
    }
    this.handlePaymentRegistered = async () => {
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }
      await this.renderDashboard();
      await this.renderLiveFeed(true);
      await this.updateMapMarkers();

      const overlay = document.getElementById('modal-agent-audit-portfolio');
      if (overlay && overlay.classList.contains('active')) {
        await this.openAgentAuditView(true);
        if (this.currentAuditCedula) {
          await this.showAgentClientAuditLedger(this.currentAuditCedula, null, this.currentAuditCartonId);
        }
      }
      if (this.selectedAuditAgentUsername) {
        await this.showModalAgentDetail(this.selectedAuditAgentUsername);
        const liqOverlay = document.getElementById('modal-liquidated-cards');
        if (liqOverlay && liqOverlay.classList.contains('active')) {
          await this.openLiquidatedCardsModal(this.selectedAuditAgentUsername);
        }
      }
    };
    window.addEventListener('bulapay-payment-registered', this.handlePaymentRegistered);
    window.addEventListener('bulapay-client-updated', this.handlePaymentRegistered);
    window.addEventListener('bulapay-credit-created', this.handlePaymentRegistered);

    if (this._handleLiquidacionesAtendidas) {
      window.removeEventListener('bulapay:liquidaciones_atendidas', this._handleLiquidacionesAtendidas);
    }
    this._handleLiquidacionesAtendidas = async () => {
      await this.refreshLiquidatedModalAndBadges(this.selectedAuditAgentUsername || this.currentLiqAgentUsername, this.currentLiqRouteId);
    };
    window.addEventListener('bulapay:liquidaciones_atendidas', this._handleLiquidacionesAtendidas);

    if (this._handleCartonLiquidated) {
      window.removeEventListener('bulapay:carton_liquidated', this._handleCartonLiquidated);
    }
    this._handleCartonLiquidated = async () => {
      await this.refreshLiquidatedModalAndBadges(this.selectedAuditAgentUsername || this.currentLiqAgentUsername, this.currentLiqRouteId);
    };
    window.addEventListener('bulapay:carton_liquidated', this._handleCartonLiquidated);

    // --- LISTENER GLOBAL (capture phase) para campanas de alerta (sin duplicar) ---
    if (this._handleGlobalBellClick) {
      document.removeEventListener('click', this._handleGlobalBellClick, true);
    }
    this._handleGlobalBellClick = (capEvt) => {
      const rawTarget = capEvt.target;
      if (!rawTarget) return;
      const t = rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
      if (!t || typeof t.closest !== 'function') return;

      // 1. Campana en la lista de agentes del modal KPI, tabla de rutas o badge de liquidados
      const bellBadge = t.closest('.agent-bell-badge, .table-agent-bell-btn');
      if (bellBadge) {
        capEvt.stopPropagation();
        capEvt.preventDefault();
        const rawAgent = bellBadge.getAttribute('data-agent');
        const rawRoute = bellBadge.getAttribute('data-route');
        const agentUsername = (rawAgent && rawAgent !== 'undefined' && rawAgent !== 'null') 
          ? rawAgent 
          : (window.supervisorModule.selectedAuditAgentUsername || window.supervisorModule.currentLiqAgentUsername || 'carlos26');
        const agentRoute = (rawRoute && rawRoute !== 'undefined' && rawRoute !== 'null') 
          ? rawRoute 
          : (window.supervisorModule.currentLiqRouteId || null);
        window.supervisorModule.openLiquidatedCardsModal(agentUsername, agentRoute || null);
        return;
      }

      // 2. Badge/container [data-open-liquidations] del detalle del agente (Liquidados Hoy)
      const liqEl = t.closest('[data-open-liquidations="true"], #modal-agent-route-liquidated, #modal-agent-liquidated-badge');
      if (liqEl) {
        capEvt.stopPropagation();
        capEvt.preventDefault();
        const rawAgent = liqEl.getAttribute('data-agent');
        const rawRoute = liqEl.getAttribute('data-route');
        const u = (rawAgent && rawAgent !== 'undefined' && rawAgent !== 'null') 
          ? rawAgent 
          : (window.supervisorModule.selectedAuditAgentUsername || window.supervisorModule.currentLiqAgentUsername || 'carlos26');
        const r = (rawRoute && rawRoute !== 'undefined' && rawRoute !== 'null') 
          ? rawRoute 
          : (window.supervisorModule.currentLiqRouteId || null);
        window.supervisorModule.openLiquidatedCardsModal(u, r || null);
        return;
      }
    };
    document.addEventListener('click', this._handleGlobalBellClick, true); // capture:true intercepta antes que cualquier otro handler
  },

  calculateCommerceInstallmentValue() {
    const priceInput = document.getElementById('sale-product-price');
    const installmentsInput = document.getElementById('sale-installments');
    const resultInput = document.getElementById('sale-installment-value');

    if (!priceInput || !installmentsInput || !resultInput) return;

    const priceRaw = priceInput.value.replace(/\./g, '');
    const price = parseFloat(priceRaw) || 0;
    const installments = parseInt(installmentsInput.value) || 0;

    if (price > 0 && installments > 0) {
      const installmentVal = Math.round(price / installments);
      resultInput.value = installmentVal.toLocaleString('es-CO');
    } else {
      resultInput.value = '';
    }
  },

  // CALCULADORA AUTOMÁTICA
  calculateRouteSuggestedQuota() {
    const capitalInput = document.getElementById('route-capital');
    const marginInput = document.getElementById('route-margin');
    const totalRecollectInput = document.getElementById('route-total-recollect');
    const suggestedQuotaInput = document.getElementById('route-suggested-quota');

    if (!capitalInput || !marginInput) return;

    const baseRaw = capitalInput.value.replace(/\D/g, '');
    const base = parseFloat(baseRaw) || 0;
    const marginPercent = parseFloat(marginInput.value) || 0;

    const total = Math.round(base * (1 + (marginPercent / 100)));
    const dailySuggested = Math.round(total / 30);

    if (totalRecollectInput) totalRecollectInput.value = `$${total.toLocaleString('es-CO')}`;
    if (suggestedQuotaInput) suggestedQuotaInput.value = `$${dailySuggested.toLocaleString('es-CO')}`;
  },

  // CREACIÓN MÚLTIPLE DE AGENTES (AGREGAR CAMPOS)
  addAgentFieldGroup() {
    const container = document.getElementById('route-agents-list');
    if (!container) return;

    const groupCount = container.querySelectorAll('.agent-fields-group').length + 1;
    const newGroup = document.createElement('div');
    newGroup.className = 'agent-fields-group';
    newGroup.style.background = 'rgba(255,255,255,0.01)';
    newGroup.style.border = '1px solid var(--border-color)';
    newGroup.style.borderRadius = '8px';
    newGroup.style.padding = '0.75rem';
    newGroup.style.marginBottom = '0.75rem';
    newGroup.style.marginTop = '0.5rem';

    newGroup.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
        <h5 style="color: var(--accent); font-size: 0.75rem; margin: 0;">Agente Adicional #${groupCount}</h5>
        <button type="button" onclick="supervisorModule.removeAgentFieldGroup(this)" style="background: transparent; border: none; color: var(--color-rojo); cursor: pointer; font-size: 0.7rem; font-weight: 600; text-transform: uppercase;">Eliminar</button>
      </div>
      <div class="form-group" style="margin-bottom: 0.75rem;">
        <label style="font-size: 0.7rem;">Nombre Completo del Agente</label>
        <input type="text" class="route-agent-name" placeholder="Ej. Pedro Gómez" required style="padding: 0.5rem; font-size: 0.85rem;">
      </div>
      <div class="form-group" style="margin-bottom: 0.75rem;">
        <label style="font-size: 0.7rem;">Número de Cédula</label>
        <input type="text" class="route-agent-cedula" placeholder="Ej. 98765432" required style="padding: 0.5rem; font-size: 0.85rem;">
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;">
        <div class="form-group" style="margin-bottom: 0;">
          <label style="font-size: 0.7rem;">Usuario (Login)</label>
          <input type="text" class="route-agent-username" placeholder="Usuario" required autocomplete="username" style="padding: 0.5rem; font-size: 0.85rem;">
        </div>
        <div class="form-group" style="margin-bottom: 0;">
          <label style="font-size: 0.7rem;">Contraseña</label>
          <input type="password" class="route-agent-password" placeholder="Contraseña" required autocomplete="new-password" style="padding: 0.5rem; font-size: 0.85rem;">
        </div>
      </div>
    `;
    container.appendChild(newGroup);
  },

  removeAgentFieldGroup(button) {
    const group = button.closest('.agent-fields-group');
    if (group) {
      group.remove();
    }
  },

  // KPIs INTERACTIVOS (DRILL-DOWN MODALS)
  async openKpiModal(kpi) {
    this.activeKpiModal = kpi;
    const overlay = document.getElementById(`modal-kpi-${kpi}`);
    if (!overlay) return;

    if (window.bulaMasterTour && typeof window.bulaMasterTour.onKpiModalOpening === 'function') {
      window.bulaMasterTour.onKpiModalOpening(kpi);
    }

    overlay.classList.add('active');
    overlay.style.display = 'flex';

    // Para modales cuya tarjeta ya está en el DOM (capital / blacklist), avanzar tutorial sin esperar recargas de Supabase
    if ((kpi === 'capital' || kpi === 'blacklist') && window.bulaMasterTour && typeof window.bulaMasterTour.onKpiModalOpened === 'function') {
      window.bulaMasterTour.onKpiModalOpened(kpi);
    }

    // Poblar datos correspondientes
    try {
      if (kpi === 'agents') {
        await this.populateKpiAgentsModal();
      } else if (kpi === 'capital') {
        await this.populateKpiCapitalModal();
      } else if (kpi === 'collected') {
        await this.populateKpiCollectedModal();
      } else if (kpi === 'progress') {
        await this.populateKpiProgressModal();
      } else if (kpi === 'blacklist') {
        await this.populateKpiBlacklistModal();
      }
    } catch (ePop) {
      console.warn(`Aviso al poblar modal KPI (${kpi}):`, ePop);
    } finally {
      if (window.bulaMasterTour && typeof window.bulaMasterTour.onKpiModalOpened === 'function') {
        window.bulaMasterTour.onKpiModalOpened(kpi);
      }
    }
  },

  closeKpiModal(kpi) {
    const overlay = document.getElementById(`modal-kpi-${kpi}`);
    if (overlay) {
      overlay.classList.remove('active');
      overlay.style.display = 'none';
    }
    this.activeKpiModal = null;
  },

  // 1. POPULATE MODAL: AGENTES ACTIVOS
  async populateKpiAgentsModal() {
    const routeFilterInput = document.getElementById('modal-agents-route-filter');
    const listContainer = document.getElementById('modal-agents-list-container');
    const detailSection = document.getElementById('modal-agent-detail-section');
    const datalist = document.getElementById('route-datalist');
    
    if (!routeFilterInput || !listContainer) return;
    
    if (detailSection) detailSection.style.display = 'none';

    // Limpiar filtro al abrir para cargar y mostrar todos los agentes activos
    routeFilterInput.value = '';

    // Llenar datalist dinámicamente con opción 'Todas las rutas' y los nombres de todas las rutas activas
    if (datalist) {
      datalist.innerHTML = '';
      const optAll = document.createElement('option');
      optAll.value = 'Todas las rutas';
      datalist.appendChild(optAll);
      const routes = await window.BulaPayDB.getRoutes();
      (routes || []).forEach(r => {
        if (r && (r.name || r.nombre)) {
          const option = document.createElement('option');
          option.value = r.name || r.nombre;
          datalist.appendChild(option);
        }
      });
    }

    await this.filterModalAgents();
  },

  async filterModalAgents() {
    const routeFilterInput = document.getElementById('modal-agents-route-filter');
    const listContainer = document.getElementById('modal-agents-list-container');
    if (!routeFilterInput || !listContainer) return;

    const renderSeq = (this._filterModalAgentsSeq = (this._filterModalAgentsSeq || 0) + 1);

    const filterText = routeFilterInput.value.trim().toLowerCase();
    const isFilterAll = !filterText || 
                        filterText === 'todas' || 
                        filterText === 'todos' || 
                        filterText === 'todas las rutas' || 
                        filterText === 'todas las rutas asignadas' || 
                        filterText === 'all';

    const routes = (await window.BulaPayDB.getRoutes()) || [];
    let allUsers = (await this.getCachedUsers()) || [];
    if (!allUsers || allUsers.length === 0) {
      try {
        allUsers = (await window.BulaPayDB.getUsers()) || [];
      } catch (_) {}
    }

    const routeById = new Map();
    (routes || []).forEach(r => {
      if (r && r.id) routeById.set(String(r.id).trim().toLowerCase(), r);
    });

    // Mapeo consolidado de agentes ACTIVOS vinculados a una ruta vigente (sin duplicados ni concatenados)
    const agentMap = new Map();
    const routesWithActiveUsers = new Set();

    // 1. Fuente principal: usuarios activos con rol de campo vinculados actualmente a una ruta
    (allUsers || []).forEach(u => {
      if (!u) return;
      const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
      const isAgentRole = roleLower === 'agente de ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';
      if (!isAgentRole) return;

      const rawStatus = String(u.estado || u.status || '').trim().toLowerCase();
      if (rawStatus === 'inactivo' || rawStatus === 'suspendido' || rawStatus === 'eliminado') return;

      const uRouteId = u.routeId || u.route_id || u.ruta_id || null;
      const uRouteKey = uRouteId ? String(uRouteId).trim().toLowerCase() : null;
      if (!uRouteKey || !routeById.has(uRouteKey)) return;

      const matchedRoute = routeById.get(uRouteKey);
      const userKey = String(u.username || u.id || u.name).trim().toLowerCase();
      if (!userKey) return;

      routesWithActiveUsers.add(uRouteKey);
      agentMap.set(userKey, {
        ...u,
        username: u.username || u.id || u.name,
        name: u.name || u.nombre || u.username,
        role: 'Agente de Ruta',
        routeId: matchedRoute.id,
        route_id: matchedRoute.id,
        routeName: matchedRoute.name || matchedRoute.nombre || 'Ruta sin nombre'
      });
    });

    // 2. Fallback únicamente para rutas que no tengan usuarios vinculados en la tabla users (evita tarjetas concatenadas o duplicadas)
    (routes || []).forEach(r => {
      if (!r) return;
      const rRouteId = r.id || r.routeId || r.route_id;
      const rRouteKey = rRouteId ? String(rRouteId).trim().toLowerCase() : null;
      if (!rRouteKey || routesWithActiveUsers.has(rRouteKey)) return;

      const rRouteName = r.name || r.nombre || 'Ruta sin nombre';
      const rawUsernames = r.agentUsername ? String(r.agentUsername).split(',').map(s => s.trim()).filter(Boolean) : [];
      const rawNames = r.agentName ? String(r.agentName).split(',').map(s => s.trim()).filter(Boolean) : [];
      const uName = rawUsernames.length > 0 ? rawUsernames[0] : (r.agent_id ? String(r.agent_id).trim() : null);
      const aName = rawNames.length > 0 ? rawNames[0] : uName;

      const key = (uName || aName || '').toLowerCase();
      if (!key || agentMap.has(key)) return;

      const matchedUser = (allUsers || []).find(u =>
        (uName && String(u.username || '').trim().toLowerCase() === uName.toLowerCase()) ||
        (aName && String(u.name || '').trim().toLowerCase() === aName.toLowerCase())
      );

      // Si el usuario existe en BD pero fue desvinculado explícitamente (routeId null), no mostrarlo activo
      if (matchedUser && !matchedUser.routeId && !matchedUser.route_id && !matchedUser.ruta_id) {
        return;
      }

      agentMap.set(key, {
        ...(matchedUser || {}),
        username: (matchedUser && matchedUser.username) || uName || aName,
        name: (matchedUser && matchedUser.name) || aName || uName || 'Agente de Ruta',
        role: 'Agente de Ruta',
        routeId: rRouteId,
        route_id: rRouteId,
        routeName: rRouteName
      });
    });

    let agents = Array.from(agentMap.values());

    // Garantizar que cada agente tenga el nombre de su ruta resuelto
    agents.forEach(agent => {
      if (!agent.routeName) {
        const r = routes.find(rt => 
          (agent.routeId && String(rt.id).toLowerCase() === String(agent.routeId).toLowerCase()) ||
          (agent.route_id && String(rt.id).toLowerCase() === String(agent.route_id).toLowerCase()) ||
          (agent.username && rt.agentUsername && String(rt.agentUsername).toLowerCase() === String(agent.username).toLowerCase()) ||
          (agent.name && rt.agentName && String(rt.agentName).toLowerCase() === String(agent.name).toLowerCase())
        );
        if (r) {
          agent.routeId = agent.routeId || r.id;
          agent.routeName = r.name || r.nombre || 'Ruta sin nombre';
        } else {
          agent.routeName = 'Sin ruta asignada';
        }
      }
    });

    // Filtrar si el usuario ingresó un criterio de búsqueda de ruta o agente
    if (!isFilterAll) {
      agents = agents.filter(a => {
        const rName = String(a.routeName || '').toLowerCase();
        const rId = String(a.routeId || a.route_id || '').toLowerCase();
        const aName = String(a.name || '').toLowerCase();
        const aUser = String(a.username || '').toLowerCase();

        return rName.includes(filterText) || rId.includes(filterText) || aName.includes(filterText) || aUser.includes(filterText);
      });
    }

    // Deduplicación estricta por ID único de agente/ruta antes de renderizar
    const dedupedAgents = [];
    const seenAgentRenderKeys = new Set();
    for (const a of agents) {
      if (!a) continue;
      const aIdKey = String(a.username || a.agent_id || a.id || a.name || '').trim().toLowerCase();
      const rIdKey = String(a.routeId || a.route_id || a.ruta_id || '').trim().toLowerCase();
      const uniqueKey = `${aIdKey}::${rIdKey}`;
      if (!aIdKey || seenAgentRenderKeys.has(uniqueKey)) continue;
      seenAgentRenderKeys.add(uniqueKey);
      dedupedAgents.push(a);
    }
    agents = dedupedAgents;

    if (renderSeq !== this._filterModalAgentsSeq) return;

    if (agents.length === 0) {
      listContainer.innerHTML = `<div style="color: var(--text-secondary); text-align: center; font-size: 0.85rem; padding: 1rem;">No hay agentes asociados a este filtro.</div>`;
      return;
    }

    // Preparar tarjetas de agentes/rutas de INMEDIATO sin bloquear el render por consultas de campanitas en Supabase
    const agentsWithMeta = agents.map((agent) => {
      const r = routes.find(rt => 
        (agent.routeId && rt.id === agent.routeId) || 
        (agent.username && rt.agentUsername && String(rt.agentUsername).toLowerCase() === String(agent.username).toLowerCase()) ||
        (agent.name && rt.agentName && String(rt.agentName).toLowerCase() === String(agent.name).toLowerCase())
      ) || { name: agent.routeName || 'Sin ruta asignada' };
      const effectiveRouteId = agent.routeId || r.id || null;
      return { agent, r, effectiveRouteId };
    });

    if (renderSeq !== this._filterModalAgentsSeq) return;

    // Limpiar el contenedor inmediatamente antes de pintar las tarjetas deduplicadas
    listContainer.innerHTML = '';
    const fragment = document.createDocumentFragment();
    const bellSlotRefs = [];

    for (const { agent, r, effectiveRouteId } of agentsWithMeta) {
      const item = document.createElement('div');
      item.style.padding = '0.75rem 1rem';
      item.style.background = 'rgba(255,255,255,0.02)';
      item.style.border = '1px solid var(--border-color)';
      item.style.borderRadius = '8px';
      item.style.cursor = 'pointer';
      item.style.display = 'flex';
      item.style.justifyContent = 'space-between';
      item.style.alignItems = 'center';
      item.style.transition = 'var(--transition-smooth)';
      
      item.setAttribute('data-agent-username', agent.username);
      const isSelected = this.selectedAuditAgentUsername && String(agent.username).toLowerCase() === String(this.selectedAuditAgentUsername).toLowerCase();
      if (isSelected) {
        item.style.borderColor = 'var(--accent)';
        item.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
      }

      item.innerHTML = '<div style="display: flex; align-items: center; gap: 0.5rem;">' +
        '<div>' +
          '<div style="display: flex; align-items: center;">' +
            '<strong style="color: var(--text-primary); font-size: 0.9rem;">' + agent.name + '</strong>' +
            '<span class="agent-bell-slot"></span>' +
          '</div>' +
          '<div style="font-size: 0.75rem; color: var(--text-secondary);">Ruta: ' + (agent.routeName || r.name) + '</div>' +
        '</div>' +
      '</div>' +
      '<span style="font-size: 0.75rem; color: var(--accent); font-weight: bold;">Ver detalles ➔</span>';
      
      item.addEventListener('mouseenter', () => {
        if (!this.selectedAuditAgentUsername || String(agent.username).toLowerCase() !== String(this.selectedAuditAgentUsername).toLowerCase()) {
          item.style.borderColor = 'var(--accent)';
          item.style.backgroundColor = 'rgba(16, 185, 129, 0.03)';
        }
      });
      item.addEventListener('mouseleave', () => {
        if (!this.selectedAuditAgentUsername || String(agent.username).toLowerCase() !== String(this.selectedAuditAgentUsername).toLowerCase()) {
          item.style.borderColor = 'var(--border-color)';
          item.style.backgroundColor = 'rgba(255,255,255,0.02)';
        }
      });

      item.addEventListener('click', () => this.showModalAgentDetail(agent.username));
      const slotEl = item.querySelector('.agent-bell-slot');
      if (slotEl) bellSlotRefs.push({ slotEl, agent, effectiveRouteId });
      fragment.appendChild(item);
    }

    listContainer.appendChild(fragment);

    // Avanzar el Tutorial Maestro de inmediato apenas las tarjetas de ruta existan en el DOM
    if (window.bulaMasterTour && typeof window.bulaMasterTour.onKpiModalOpened === 'function') {
      window.bulaMasterTour.onKpiModalOpened('agents');
    }

    // Cargar conteos de campanitas en SEGUNDO PLANO sin bloquear el render ni el tutorial
    if (window.BulaPayDB && typeof window.BulaPayDB.getAgentUnreadLiquidationsCount === 'function' && bellSlotRefs.length > 0) {
      Promise.allSettled(bellSlotRefs.map(async ({ slotEl, agent, effectiveRouteId }) => {
        const unreadCount = await window.BulaPayDB.getAgentUnreadLiquidationsCount(agent.username, effectiveRouteId).catch(() => 0);
        if (renderSeq !== this._filterModalAgentsSeq || !unreadCount || unreadCount <= 0) return;
        slotEl.innerHTML = '<span class="agent-bell-badge" data-agent="' + agent.username + '" data-route="' + (effectiveRouteId || '') + '" style="cursor: pointer; background: linear-gradient(135deg, #ef4444, #dc2626); color: #ffffff; border: 1px solid #f87171; border-radius: 9999px; padding: 2px 8px; font-size: 0.75rem; font-weight: 700; box-shadow: 0 0 10px rgba(239, 68, 68, 0.6); margin-left: 0.5rem; display: inline-flex; align-items: center; gap: 4px;" title="' + unreadCount + ' cartón(es) liquidado(s) pendiente(s) de revisión. Clic para auditar">🔔 ' + unreadCount + '</span>';
        const bellEl = slotEl.querySelector('.agent-bell-badge');
        if (bellEl) {
          bellEl.onclick = (e) => {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            this.selectedAuditAgentUsername = agent.username;
            window.supervisorModule.openLiquidatedCardsModal(agent.username, effectiveRouteId);
          };
        }
      })).catch(() => {});
    }

    if (this.selectedAuditAgentUsername) {
      const exists = agents.some(a => String(a.username).toLowerCase() === String(this.selectedAuditAgentUsername).toLowerCase());
      if (exists) {
        this.showModalAgentDetail(this.selectedAuditAgentUsername).catch(() => {});
      }
    }
  },

  selectedAuditAgentUsername: null,

  async getAgentRecaudoHoyReal(agentUsername, routeId = null) {
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getAgentRecaudoHoyDirect === 'function') {
        return Number(await window.BulaPayDB.getAgentRecaudoHoyDirect(agentUsername, null, routeId)) || 0;
      }
      return 0;
    } catch (e) {
      console.error("Error al calcular recaudo real del agente:", e);
      return 0;
    }
  },

  async showModalAgentDetail(username) {
    if (!username) return;
    const cleanUser = String(username).trim();
    this.selectedAuditAgentUsername = cleanUser;

    const detailSection = document.getElementById('modal-agent-detail-section');
    const title = document.getElementById('modal-agent-detail-title');
    const clientsCountEl = document.getElementById('modal-agent-clients-count');
    const routeCapitalEl = document.getElementById('modal-agent-route-capital');
    const routeCollectedEl = document.getElementById('modal-agent-route-collected');
    
    if (!detailSection) return;

    // Resaltar visualmente el agente seleccionado en la lista
    const listItems = document.querySelectorAll('#modal-agents-list-container > div');
    listItems.forEach(el => {
      if (el.getAttribute('data-agent-username')?.toLowerCase() === cleanUser.toLowerCase()) {
        el.style.borderColor = 'var(--accent)';
        el.style.backgroundColor = 'rgba(16, 185, 129, 0.08)';
      } else {
        el.style.borderColor = 'var(--border-color)';
        el.style.backgroundColor = 'rgba(255,255,255,0.02)';
      }
    });

    const allUsers = await this.getCachedUsers();
    let agent = (allUsers || []).find(u => 
      String(u.username || '').toLowerCase() === cleanUser.toLowerCase() ||
      String(u.id || '').toLowerCase() === cleanUser.toLowerCase() ||
      (u.name && String(u.name).toLowerCase() === cleanUser.toLowerCase())
    );

    // Fallback garantizado por BulaPayDB
    if (!agent && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
      agent = await window.BulaPayDB.getUserByUsername(cleanUser);
    }

    const routes = await window.BulaPayDB.getRoutes();
    // Resolver la ruta asociada al agente por routeId, agentUsername o agentName
    let r = null;
    const agentRouteId = agent?.routeId || agent?.route_id || agent?.ruta_id;
    if (agentRouteId) {
      r = routes.find(rt => rt.id === agentRouteId);
    }
    if (!r) {
      r = routes.find(rt => 
        (rt.agentUsername && String(rt.agentUsername).toLowerCase() === cleanUser.toLowerCase()) ||
        (agent?.name && rt.agentName && String(rt.agentName).toLowerCase() === String(agent.name).toLowerCase()) ||
        (cleanUser.includes('carlos') && String(rt.name || '').toLowerCase().includes('sandiego'))
      );
    }

    const effectiveRouteId = r ? r.id : (agentRouteId || null);

    if (!agent) {
      agent = {
        username: cleanUser,
        name: r?.agentName || cleanUser,
        role: 'Agente de Ruta',
        routeId: effectiveRouteId,
        route_id: effectiveRouteId
      };
    } else {
      agent.routeId = agent.routeId || effectiveRouteId;
      agent.route_id = agent.route_id || effectiveRouteId;
    }

    this.currentLiqAgentUsername = agent.username;
    this.currentLiqRouteId = effectiveRouteId;

    if (title) title.textContent = `Detalles de Operación: ${agent.name || cleanUser}`;

    // Obtener clientes asignados a la ruta del agente
    let clients = [];
    try {
      const allClients = await window.BulaPayDB.getClients();
      clients = (allClients || []).filter(c => {
        const cRoute = c.routeId || c.route_id || c.ruta_id;
        const cAgent = c.agent_id || c.agentId || c.agentUsername;
        return (effectiveRouteId && cRoute === effectiveRouteId) ||
               (cAgent && String(cAgent).toLowerCase() === cleanUser.toLowerCase());
      });
    } catch (_) {
      clients = [];
    }
    if (clientsCountEl) clientsCountEl.textContent = `${clients.length} cliente(s)`;

    // Obtener capital remanente real (asignado por supervisor - prestado hoy) y recaudo unificado (incluyendo pagos masivos)
    let capitalRemanente = r ? (Number(r.capital) || 0) : 0;
    let collectedReal = 0;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache('routes_');
        window.BulaPayDB.invalidateCache('payments_');
        window.BulaPayDB.invalidateCache('cartones_');
        window.BulaPayDB.invalidateCache('scope_');
      }
      if (effectiveRouteId && window.BulaPayDB && typeof window.BulaPayDB.getCierreCajaDataForRoute === 'function') {
        const cierreData = await window.BulaPayDB.getCierreCajaDataForRoute(effectiveRouteId, agent);
        if (cierreData) {
          if (cierreData.capitalAsignadoRemanente !== undefined && cierreData.capitalAsignadoRemanente !== null) {
            capitalRemanente = Number(cierreData.capitalAsignadoRemanente);
          }
          if (cierreData.totalRecaudado !== undefined && cierreData.totalRecaudado !== null) {
            collectedReal = Math.max(0, Math.round(Number(cierreData.totalRecaudado) || 0));
          }
        }
      } else {
        collectedReal = await this.getAgentRecaudoHoyReal(agent.username, effectiveRouteId);
      }
    } catch (eCap) {
      console.warn('[BulaPay] Aviso al obtener capital/recaudo real en modal agente:', eCap);
      collectedReal = await this.getAgentRecaudoHoyReal(agent.username, effectiveRouteId);
    }

    if (routeCapitalEl) routeCapitalEl.textContent = `$${capitalRemanente.toLocaleString('es-CO')}`;
    if (routeCollectedEl) routeCollectedEl.textContent = `$${Number(collectedReal || 0).toLocaleString('es-CO')}`;

    // Conteo en tiempo real de liquidaciones pendientes de revisión
    const liquidatedContainer = document.getElementById('modal-agent-route-liquidated');
    const liquidatedBadge = document.getElementById('modal-agent-liquidated-badge');
    let liqCount = 0;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getAgentUnreadLiquidationsCount === 'function') {
        liqCount = await window.BulaPayDB.getAgentUnreadLiquidationsCount(agent.username, effectiveRouteId);
      }
    } catch (eLiq) {
      console.warn('Aviso al obtener liquidaciones pendientes:', eLiq);
    }

    if (liquidatedBadge) {
      liquidatedBadge.setAttribute('data-agent', agent.username);
      liquidatedBadge.setAttribute('data-route', effectiveRouteId || '');
      if (liqCount > 0) {
        liquidatedBadge.innerHTML = '🔔 ' + liqCount;
        liquidatedBadge.title = liqCount + ' cartón(es) liquidado(s) pendiente(s) de revisión. Clic para auditar.';
        liquidatedBadge.style.background = 'linear-gradient(135deg, #ef4444, #dc2626)';
        liquidatedBadge.style.color = '#ffffff';
        liquidatedBadge.style.border = '1px solid #f87171';
        liquidatedBadge.style.boxShadow = '0 0 10px rgba(239, 68, 68, 0.6)';
        liquidatedBadge.style.padding = '2px 8px';
        liquidatedBadge.style.cursor = 'pointer';
        liquidatedBadge.style.display = 'inline-flex';
      } else {
        liquidatedBadge.innerHTML = '0';
        liquidatedBadge.title = 'No hay liquidaciones pendientes de revisión. Clic para ver historial.';
        liquidatedBadge.style.background = 'rgba(148, 163, 184, 0.15)';
        liquidatedBadge.style.color = '#94a3b8';
        liquidatedBadge.style.border = '1px solid rgba(148, 163, 184, 0.25)';
        liquidatedBadge.style.boxShadow = 'none';
        liquidatedBadge.style.padding = '0 6px';
        liquidatedBadge.style.cursor = 'pointer';
        liquidatedBadge.style.display = 'inline-flex';
      }
      liquidatedBadge.onclick = (e) => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        this.selectedAuditAgentUsername = agent.username;
        window.supervisorModule.openLiquidatedCardsModal(agent.username, effectiveRouteId);
      };
    }

    if (liquidatedContainer) {
      liquidatedContainer.setAttribute('data-agent', agent.username);
      liquidatedContainer.setAttribute('data-route', effectiveRouteId || '');
      liquidatedContainer.style.cursor = 'pointer';
      liquidatedContainer.onclick = (e) => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        this.selectedAuditAgentUsername = agent.username;
        window.supervisorModule.openLiquidatedCardsModal(agent.username, effectiveRouteId);
      };
    }

    // Calcular proporciones de la cartera (Riesgo)
    let totalRisk = clients.length || 1;
    let greenCount = clients.filter(c => c.risk === 'Verde').length;
    let yellowCount = clients.filter(c => c.risk === 'Amarillo').length;
    let redCount = clients.filter(c => c.risk === 'Rojo').length;

    // Si no hay clientes, simular datos coherentes
    if (clients.length === 0) {
      greenCount = 1;
      yellowCount = 0;
      redCount = 0;
      totalRisk = 1;
    }

    const pGreen = (greenCount / totalRisk) * 100;
    const pYellow = (yellowCount / totalRisk) * 100;
    const pRed = (redCount / totalRisk) * 100;

    // Configurar segmentos SVG
    const greenEl = document.getElementById('chart-segment-green');
    const yellowEl = document.getElementById('chart-segment-yellow');
    const redEl = document.getElementById('chart-segment-red');

    if (greenEl && yellowEl && redEl) {
      greenEl.setAttribute('stroke-dasharray', `${pGreen} 100`);
      greenEl.setAttribute('stroke-dashoffset', '0');

      yellowEl.setAttribute('stroke-dasharray', `${pYellow} 100`);
      yellowEl.setAttribute('stroke-dashoffset', `-${pGreen}`);

      redEl.setAttribute('stroke-dasharray', `${pRed} 100`);
      redEl.setAttribute('stroke-dashoffset', `-${pGreen + pYellow}`);
    }

    detailSection.style.display = 'block';

    // Vincular explícitamente el botón "Ver Cartera de Clientes" para el agente seleccionado
    const btnViewClients = document.getElementById('btn-view-agent-clients');
    if (btnViewClients) {
      btnViewClients.onclick = (e) => {
        if (e) e.preventDefault();
        this.openAgentAuditView();
      };
    }

    if (window.bulaMasterTour && typeof window.bulaMasterTour.onAgentDetailsOpened === 'function') {
      window.bulaMasterTour.onAgentDetailsOpened(agent.name || cleanUser);
    }
  },

  async openAgentAuditView(preserveLedger = false) {
    const targetKey = this.selectedAuditAgentUsername || this.currentAuditAgentId || this.currentLiqAgentUsername;
    if (!targetKey) {
      console.warn("⚠️ No se ha seleccionado ningún agente para auditar cartera.");
      alert('ℹ️ Por favor selecciona un agente de la lista primero.');
      return;
    }

    const overlay = document.getElementById('modal-agent-audit-portfolio');
    const subtitle = document.getElementById('agent-audit-modal-subtitle');
    const listContainer = document.getElementById('agent-audit-clients-list');
    const ledgerContainer = document.getElementById('agent-audit-ledger-container');

    if (!overlay || !listContainer) return;

    // Asegurar que el overlay esté al final del body para máxima prioridad en la pila de renderizado
    if (overlay.parentElement !== document.body) {
      document.body.appendChild(overlay);
    }

    if (!preserveLedger) {
      overlay.classList.remove('mobile-showing-ledger');
      if (ledgerContainer) ledgerContainer.style.display = 'none';
      listContainer.innerHTML = '<div style="color: var(--text-secondary); text-align: center; font-size: 0.85rem; padding: 1rem;">Cargando cartera...</div>';
    }

    // Forzar visibilidad con estilos inline para superar cualquier conflicto de z-index
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    overlay.style.pointerEvents = 'auto';
    overlay.style.zIndex = '99999';
    overlay.classList.add('active');

    if (window.bulaMasterTour && typeof window.bulaMasterTour.onAgentPortfolioOpened === 'function') {
      window.bulaMasterTour.onAgentPortfolioOpened();
    }

    try {
      const cleanKey = String(targetKey).trim().toLowerCase();
      let allUsers = (await this.getCachedUsers()) || [];
      let agent = allUsers.find(u => 
        String(u.username || '').toLowerCase() === cleanKey ||
        String(u.id || '').toLowerCase() === cleanKey ||
        (u.name && String(u.name).toLowerCase() === cleanKey)
      );

      if (!agent && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        agent = await window.BulaPayDB.getUserByUsername(targetKey);
      }

      const routes = await window.BulaPayDB.getRoutes();
      let route = null;
      const agentRouteId = agent?.routeId || agent?.route_id || agent?.ruta_id;
      if (agentRouteId) {
        route = routes.find(r => r.id === agentRouteId);
      }
      if (!route) {
        route = routes.find(r => 
          (r.agentUsername && String(r.agentUsername).toLowerCase().includes(cleanKey)) ||
          (r.agentName && String(r.agentName).toLowerCase().includes(cleanKey)) ||
          (agent && agent.name && r.agentName && String(r.agentName).toLowerCase().includes(String(agent.name).toLowerCase()))
        );
      }

      const effectiveRouteId = route ? route.id : (agentRouteId || null);

      if (!agent) {
        agent = {
          username: route?.agentUsername || targetKey,
          name: route?.agentName || targetKey,
          role: 'Agente de Ruta',
          routeId: effectiveRouteId,
          route_id: effectiveRouteId
        };
      } else {
        agent.routeId = agent.routeId || effectiveRouteId;
        agent.route_id = agent.route_id || effectiveRouteId;
      }

      this.currentAuditAgentId = agent.username || targetKey;
      const routeName = route ? route.name : (agent.routeName || 'Sin ruta asignada');

      if (subtitle) {
        subtitle.textContent = `Auditoría de Cartera: ${agent.name} | Ruta: ${routeName}`;
      }

      // Obtener todos los clientes asignados al agente o a la ruta
      const allClients = await window.BulaPayDB.getClients();
      const clients = (allClients || []).filter(c => {
        const cRoute = c.routeId || c.route_id || c.ruta_id;
        const cAgent = c.agent_id || c.agentId || c.agentUsername;
        return (effectiveRouteId && cRoute === effectiveRouteId) ||
               (cAgent && String(cAgent).toLowerCase() === cleanKey) ||
               (cAgent && agent.username && String(cAgent).toLowerCase() === String(agent.username).toLowerCase());
      });

      // Obtener todos los pagos frescos
      const allPayments = await window.BulaPayDB.getPayments();
      const shiftWindow = window.BulaPayDB.getRouteOperationalShiftWindowSync(route);

      // Función helper para determinar si una fecha corresponde al día operativo actual (6:00 AM a 5:59 AM)
      const isDateToday = (dateVal) => {
        if (!dateVal) return false;
        const todayOpStr = shiftWindow.shiftDateStr;
        if (typeof dateVal === 'string') {
          const trimmed = dateVal.trim();
          if (trimmed.length === 10 && trimmed === todayOpStr) return true;
        }
        try {
          const d = new Date(dateVal);
          if (isNaN(d.getTime())) return false;
          const ms = d.getTime();
          return ms >= shiftWindow.shiftStart.getTime() && ms < shiftWindow.shiftEnd.getTime();
        } catch (e) {
          return false;
        }
      };

      listContainer.innerHTML = '';
      if (clients.length === 0) {
        listContainer.innerHTML = '<div style="color: var(--text-secondary); text-align: center; font-size: 0.85rem; padding: 1rem; border: 1px dashed var(--border-color); border-radius: 8px;">Este agente no tiene clientes asignados en su ruta.</div>';
        return;
      }

      clients.forEach(client => {
        client.totalPagado = Number(client.totalPagadoReal ?? client.totalPagado ?? 0);
        client.totalPagadoReal = Number(client.totalPagadoReal ?? client.totalPagado ?? 0);
        const clientCedStr = String(client.cedula || '').trim();
        const rawCartonId = String(client.carton_id || client.cartonId || client.credit_id || '').trim();
        const clientCartonIdStr = rawCartonId || (client.id && String(client.id).trim() !== clientCedStr ? String(client.id).trim() : '');

        // 1. Filtrar los pagos que correspondan estrictamente al cartón/crédito activo del cliente en el día de hoy
        const clientTodayPayments = (allPayments || []).filter(p => {
          if (p.liquidado === true || p.liquidado === 'true') return false;

          const pId = String(p.id || '').trim();
          const pStatus = String(p.status || '').trim().toUpperCase();
          const pType = String(p.payment_type || p.tipo_pago || '').trim().toUpperCase();
          if (
            pId.startsWith('pay_liq_') ||
            pId.startsWith('pay_renov_') ||
            Number(p.installmentNumber) === 999 ||
            pType === 'RENOVACION' ||
            pStatus.includes('LIQUIDADO') ||
            pStatus.includes('CANCELADO') ||
            pStatus.includes('RECHAZADO')
          ) {
            return false;
          }

          const pCedula = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();
          const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim();

          // Obligar coincidencia estricta por carton_id o credit_id cuando el cartón activo tiene ID
          if (clientCartonIdStr) {
            if (!pCartonId || pCartonId.toLowerCase() !== clientCartonIdStr.toLowerCase()) return false;
          } else {
            if (!clientCedStr || !pCedula || clientCedStr !== pCedula) return false;
          }

          // Excluir registros con monto 0 o con estado 'No Pago'
          const amount = Number(p.amount || 0);
          if (amount <= 0 || pStatus === 'NO PAGO') return false;

          // Verificar si la fecha de pago o created_at o fecha_pago corresponde al día de hoy (local)
          return isDateToday(p.date) || isDateToday(p.created_at) || isDateToday(p.fecha_pago);
        });

        let madePaymentToday = clientTodayPayments.length > 0;

        // 2. Si no se encontró en la tabla de pagos, revisar en el arreglo cuotas del cartón activo (solo si el saldo ya disminuyó)
        const hasFullUntouchedDebt = Number(client.totalDebt) > 0 && Number(client.outstanding) >= Number(client.totalDebt);
        if (!madePaymentToday && !hasFullUntouchedDebt && (client.cuotas || client.cuotas_json)) {
          try {
            const rawCuotas = client.cuotas || client.cuotas_json;
            const cuotasArr = typeof rawCuotas === 'string' ? JSON.parse(rawCuotas) : rawCuotas;
            if (Array.isArray(cuotasArr)) {
              madePaymentToday = cuotasArr.some(c => {
                if (!c) return false;
                const cCartonId = String(c.carton_id || c.cartonId || c.credit_id || '').trim();
                if (clientCartonIdStr && cCartonId && cCartonId.toLowerCase() !== clientCartonIdStr.toLowerCase()) return false;
                const isPaid = c.paid || c.pagado || String(c.status || '').toLowerCase() === 'pagado' || String(c.status || '').toLowerCase() === 'abonado';
                if (!isPaid) return false;
                const cDate = c.fecha_pago || c.created_at || c.date || c.paid_at;
                return isDateToday(cDate);
              });
            }
          } catch(eJson) {}
        }

        // Regla Gota a Gota: En el Día 0 (creación/renovación hoy), las cuotas esperadas son 0 y se oculta la alerta roja "SIN COBRO HOY"
        const isDayZeroCarton =
          isDateToday(client.fecha_apertura) ||
          isDateToday(client.fecha_inicio) ||
          isDateToday(client.created_at) ||
          (window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function' && window.BulaPayDB.isCartonCreatedOnDate(client));

        let statusIcon = '❌';
        let statusColor = 'var(--color-rojo)';
        let statusLabel = 'Sin Cobro Hoy';
        let bgLight = 'rgba(239, 68, 68, 0.04)';
        let borderLight = 'rgba(239, 68, 68, 0.2)';
        let badgeBg = 'rgba(239, 68, 68, 0.12)';
        let hoverBg = 'rgba(239, 68, 68, 0.08)';

        if (madePaymentToday) {
          statusIcon = '✅';
          statusColor = 'var(--color-verde)';
          statusLabel = 'Recaudado Hoy';
          bgLight = 'rgba(16, 185, 129, 0.04)';
          borderLight = 'rgba(16, 185, 129, 0.2)';
          badgeBg = 'rgba(16, 185, 129, 0.12)';
          hoverBg = 'rgba(16, 185, 129, 0.08)';
        } else if (isDayZeroCarton) {
          statusIcon = '🟢';
          statusColor = 'var(--text-secondary)';
          statusLabel = 'Al Día';
          bgLight = 'rgba(148, 163, 184, 0.05)';
          borderLight = 'var(--border-color)';
          badgeBg = 'rgba(148, 163, 184, 0.15)';
          hoverBg = 'rgba(148, 163, 184, 0.1)';
        }

        // Buscar nombre del agente por agent_id
        const associatedAgent = allUsers.find(u => u.username === client.agent_id);
        const agentNameLabel = associatedAgent ? associatedAgent.name : (agent.name || 'No asignado');

        const item = document.createElement('div');
        item.className = 'agent-audit-item';
        item.style.padding = '0.75rem 1rem';
        item.style.background = bgLight;
        item.style.border = `1px solid ${borderLight}`;
        item.style.borderRadius = '8px';
        item.style.cursor = 'pointer';
        item.style.display = 'flex';
        item.style.justifyContent = 'space-between';
        item.style.alignItems = 'center';
        item.style.transition = 'var(--transition-smooth)';

        item.innerHTML = `
          <div>
            <span style="font-size: 1.1rem; margin-right: 0.5rem; vertical-align: middle;">${statusIcon}</span>
            <strong style="color: ${madePaymentToday ? statusColor : (isDayZeroCarton ? 'var(--text-primary)' : statusColor)}; font-size: 0.9rem; font-weight: 700; transition: color 0.3s ease; vertical-align: middle;">${client.name}</strong>
            <div style="font-size: 0.72rem; color: var(--text-secondary); margin-top: 0.15rem; padding-left: 1.7rem;">Deuda: $${Number(client.outstanding).toLocaleString('es-CO')} | Agente: ${agentNameLabel}</div>
          </div>
          <span style="font-size: 0.65rem; background-color: ${badgeBg}; color: ${statusColor}; padding: 0.25rem 0.6rem; border-radius: 6px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">${statusLabel}</span>
        `;

        item.addEventListener('mouseenter', () => {
          item.style.borderColor = statusColor;
          item.style.backgroundColor = hoverBg;
        });
        item.addEventListener('mouseleave', () => {
          item.style.borderColor = borderLight;
          item.style.backgroundColor = bgLight;
        });

        item.addEventListener('click', () => this.showAgentClientAuditLedger(client.cedula, client.agent_id || agent.username || username, client.carton_id || client.credit_id || client.id));
        listContainer.appendChild(item);
      });

      // Accesos rápidos de navegación y filtro en auditoría de cartera
      const filterInput = document.getElementById('input-filter-audit-clients');
      if (filterInput) {
        filterInput.value = '';
        filterInput.oninput = (e) => {
          const term = e.target.value.trim().toLowerCase();
          const items = listContainer.querySelectorAll('.agent-audit-item');
          items.forEach(it => {
            const text = it.textContent.toLowerCase();
            it.style.display = text.includes(term) ? 'flex' : 'none';
          });
        };
      }

      const btnBackAudit = document.getElementById('btn-back-to-audit-clients');
      if (btnBackAudit) {
        btnBackAudit.onclick = () => {
          overlay.classList.remove('mobile-showing-ledger');
          if (ledgerContainer) ledgerContainer.style.display = 'none';
          const modalCard = overlay.querySelector('.audit-portfolio-modal-card, .supervisor-modal-card');
          if (modalCard) modalCard.scrollTop = 0;
          if (listContainer && window.innerWidth > 768) {
            listContainer.scrollIntoView({ behavior: 'smooth' });
          }
        };
      }

    } catch (err) {
      console.error(err);
      alert('❌ Error al cargar la cartera para auditar.');
    }
  },

  async showAgentClientAuditLedger(cedula, agentId = null, cartonId = null) {
    const ledgerContainer = document.getElementById('agent-audit-ledger-container');
    const nameEl = document.getElementById('agent-audit-client-name');
    const metaEl = document.getElementById('agent-audit-client-meta');
    const gridEl = document.getElementById('agent-audit-ledger-grid');

    if (!ledgerContainer || !gridEl) return;

    const cedStr = String(cedula || '').trim();
    if (!cedStr) return;

    const targetAgentId = agentId || this.currentAuditAgentId;
    const targetCartonId = cartonId && String(cartonId).trim() !== cedStr ? String(cartonId).trim() : null;

    this.currentAuditCedula = cedStr;
    this.currentAuditCartonId = targetCartonId;

    // Mostrar contenedor e indicador de carga fresca (en móvil activa vista detalle a ancho completo)
    const auditOverlay = document.getElementById('modal-agent-audit-portfolio');
    if (auditOverlay) {
      auditOverlay.classList.add('mobile-showing-ledger');
      const modalCard = auditOverlay.querySelector('.audit-portfolio-modal-card, .supervisor-modal-card');
      if (modalCard) modalCard.scrollTop = 0;
    }
    ledgerContainer.style.display = 'block';
    gridEl.innerHTML = '<div style="color: var(--text-secondary); text-align: center; font-size: 0.85rem; padding: 1.5rem; grid-column: 1 / -1;">⏳ Cargando datos del cartón en tiempo real...</div>';

    try {
      const supabase = await window.BulaPayDB.initSupabase();

      // 1. FORZAR REFRESCO DE DATOS (FETCH FRESCO DIRECTO A SUPABASE DE CLIENTE Y CARTÓN)
      const auditScope = window.BulaPayDB.getSupervisorScope ? window.BulaPayDB.getSupervisorScope() : { isMaster: false, supId: null };
      let freshClientData = null;
      try {
        let clientQuery = supabase
          .from('clients')
          .select('*')
          .eq('cedula', cedStr);
        if (!auditScope.isMaster && auditScope.supId) {
          clientQuery = clientQuery.eq('supervisor_id', auditScope.supId);
        }
        if (targetAgentId) {
          clientQuery = clientQuery.eq('agent_id', targetAgentId);
        }
        const { data: clData } = await clientQuery.maybeSingle();
        if (clData) freshClientData = clData;
      } catch (eCl) {}

      let client = freshClientData || (await window.BulaPayDB.getClientByCedula(cedStr));
      if (!client) {
        gridEl.innerHTML = '<div style="color: var(--color-rojo); text-align: center; font-size: 0.85rem; padding: 1rem; grid-column: 1 / -1;">❌ Cliente no encontrado.</div>';
        return;
      }

      let activeCarton = null;
      try {
        // Priorizar siempre el cartón activo más reciente (especialmente tras una renovación)
        let activeCartonQuery = supabase
          .from('cartones')
          .select('*')
          .eq('cliente_id', cedStr)
          .in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion'])
          .order('created_at', { ascending: false });

        if (!auditScope.isMaster && auditScope.supId) {
          activeCartonQuery = activeCartonQuery.eq('supervisor_id', auditScope.supId);
        }
        if (targetAgentId) {
          activeCartonQuery = activeCartonQuery.eq('agent_id', targetAgentId);
        }
        const { data: activeData } = await activeCartonQuery.limit(1);
        if (activeData && activeData.length > 0) {
          activeCarton = activeData[0];
        }

        if (!activeCarton && targetCartonId) {
          let qCartonById = supabase
            .from('cartones')
            .select('*')
            .eq('id', targetCartonId);
          if (!auditScope.isMaster && auditScope.supId) {
            qCartonById = qCartonById.eq('supervisor_id', auditScope.supId);
          }
          const { data: cDataId } = await qCartonById.limit(1);
          if (cDataId && cDataId.length > 0) {
            activeCarton = cDataId[0];
          }
        }
      } catch (eC) {
        console.warn("Aviso al obtener cartón en vivo para auditoría:", eC);
      }

      if (activeCarton) {
        client.carton_id = activeCarton.id;
        client.id = activeCarton.id;
        client.installmentsCount = Number(activeCarton.installments_count || activeCarton.installmentsCount || client.installmentsCount || client.installments_count || 30);
        client.installmentAmount = Number(activeCarton.installment_amount || activeCarton.installmentAmount || client.installmentAmount || client.installment_amount || 0);
        client.monto_prestado = Number(activeCarton.monto_prestado || activeCarton.amount || client.monto_prestado || client.amount || 0);
        client.totalDebt = Number(activeCarton.total_debt || activeCarton.totalDebt || client.totalDebt || client.total_debt || 0);
        client.outstanding = Number(
          (activeCarton.outstanding !== undefined && activeCarton.outstanding !== null && !isNaN(Number(activeCarton.outstanding))) ? activeCarton.outstanding :
          (client.outstanding ?? 0)
        );
        if (activeCarton.fecha_apertura) client.fecha_apertura = activeCarton.fecha_apertura;
        if (activeCarton.fecha_inicio) client.fecha_inicio = activeCarton.fecha_inicio;
        if (activeCarton.created_at) client.created_at = activeCarton.created_at;
      }

      const activeCartonIdStr = String(
        activeCarton?.id ||
        client.carton_id ||
        client.credit_id ||
        targetCartonId ||
        (client.id && String(client.id).trim() !== cedStr ? client.id : '') ||
        ''
      ).trim();
      this.currentAuditCartonId = activeCartonIdStr || targetCartonId;

      const totalSlots = Number(client.installmentsCount || client.installments_count || 30);
      const valorCuota = Number(client.installmentAmount || client.installment_amount || 0);

      // LÓGICA DE EQUIVALENCIA REAL DE CUOTAS PAGADAS CON PAGO MASIVO
      // Fórmula: Math.floor((monto_prestado - saldo_pendiente) / valor_cuota)
      const montoTotalBase = (client.totalDebt && Number(client.totalDebt) > 0)
        ? Number(client.totalDebt)
        : (client.monto_prestado && Number(client.monto_prestado) > 0
            ? Number(client.monto_prestado)
            : (totalSlots * valorCuota));
      const saldoPendiente = Math.max(0, Number(client.outstanding ?? 0));
      const montoRecaudadoCalculado = Math.max(0, montoTotalBase - saldoPendiente);
      const paidCuotasByBalance = (valorCuota > 0) ? Math.floor(montoRecaudadoCalculado / valorCuota) : 0;

      // Garantizar variables contables seguras para consultas del cartón
      client.totalPagado = Number(montoRecaudadoCalculado || client.totalPagado || 0);
      client.totalPagadoReal = Number(montoRecaudadoCalculado || client.totalPagadoReal || 0);

      // Parsear arreglo/JSON de cuotas fresco guardado en el cartón activo (solo si hay saldo recaudado en el cartón actual)
      let cartonCuotasArray = [];
      if (activeCarton && montoRecaudadoCalculado > 0) {
        const rawCuotas = activeCarton.cuotas || activeCarton.cuotas_json;
        if (rawCuotas) {
          try {
            cartonCuotasArray = typeof rawCuotas === 'string' ? JSON.parse(rawCuotas) : rawCuotas;
          } catch (eJson) {}
        }
      }

      const jsonPaidCuotasMap = new Map();
      if (Array.isArray(cartonCuotasArray)) {
        cartonCuotasArray.forEach(cq => {
          const cqCartonId = String(cq.carton_id || cq.cartonId || cq.credit_id || '').trim();
          if (activeCartonIdStr && cqCartonId && cqCartonId.toLowerCase() !== activeCartonIdStr.toLowerCase()) return;
          const num = Number(cq.numero || cq.cuota || cq.installmentNumber);
          const st = String(cq.estado || cq.status || '').toLowerCase();
          if (num > 0 && (st === 'pagado' || cq.pagado === true)) {
            jsonPaidCuotasMap.set(num, cq);
          }
        });
      }

      // 2. FETCH FRESCO DE PAGOS DESDE SUPABASE FILTRANDO ESTRICTAMENTE POR CARTON_ID / CREDIT_ID
      let freshPayments = [];
      try {
        if (activeCartonIdStr) {
          let payQuery = supabase
            .from('payments')
            .select('*')
            .eq('carton_id', activeCartonIdStr);

          if (targetAgentId) {
            payQuery = payQuery.eq('agent_id', targetAgentId);
          }

          const { data: pData } = await payQuery;
          if (pData && pData.length > 0) {
            freshPayments = pData;
          }
        } else {
          let queryOrPayments = `clientCedula.eq.${cedStr},client_cedula.eq.${cedStr},cedula.eq.${cedStr}`;
          if (!isNaN(Number(cedStr))) {
            const numVal = Number(cedStr);
            queryOrPayments += `,clientCedula.eq.${numVal},client_cedula.eq.${numVal},cedula.eq.${numVal}`;
          }
          let payQuery = supabase
            .from('payments')
            .select('*')
            .or(queryOrPayments);

          if (targetAgentId) {
            payQuery = payQuery.eq('agent_id', targetAgentId);
          }

          const { data: pData } = await payQuery;
          if (pData && pData.length > 0) {
            freshPayments = pData;
          }
        }
      } catch (eP) {
        console.warn("Aviso al obtener pagos en vivo para auditoría:", eP);
      }

      if (freshPayments.length === 0) {
        freshPayments = await window.BulaPayDB.getPaymentsByClient(cedStr, activeCartonIdStr || null);
      }

      // Filtrar pagos estrictamente por carton_id o credit_id y excluir liquidaciones/renovaciones del cartón anterior
      const validPaymentsMap = new Map();
      const strictlyFilteredPayments = (freshPayments || []).filter(p => {
        if (p.liquidado === true || p.liquidado === 'true') return false;

        const pId = String(p.id || '').trim();
        const rawStatus = String(p.status || '').trim().toLowerCase();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const isLiquidationOrRenewal =
          pId.startsWith('pay_liq_') ||
          pId.startsWith('pay_renov_') ||
          Number(p.installmentNumber) === 999 ||
          pType === 'renovacion' ||
          rawStatus.includes('liquidado') ||
          rawStatus.includes('cancelado') ||
          rawStatus.includes('rechazado');

        if (isLiquidationOrRenewal) return false;

        const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim();
        if (activeCartonIdStr) {
          if (!pCartonId || pCartonId.toLowerCase() !== activeCartonIdStr.toLowerCase()) {
            return false;
          }
        }

        if (p.installmentNumber && !isNaN(Number(p.installmentNumber))) {
          validPaymentsMap.set(Number(p.installmentNumber), p);
        }
        return true;
      });

      // 3. ACTUALIZAR ENCABEZADO Y METADATOS DEL CLIENTE
      const allUsers = await this.getCachedUsers();
      const associatedAgent = allUsers.find(u => u.username === client.agent_id || u.username === activeCarton?.agent_id);
      const agentNameLabel = associatedAgent ? associatedAgent.name : (client.agent_id || 'No asignado');

      nameEl.textContent = client.name || client.nombre || `Cliente ${cedStr}`;
      metaEl.textContent = `Cédula: ${client.cedula || cedStr} | Agente: ${agentNameLabel} | Saldo Pendiente: $${Number(client.outstanding).toLocaleString('es-CO')} / $${Number(client.totalDebt).toLocaleString('es-CO')}`;

      // 4. ESTRUCTURAR EL ESTADO DIARIO CON PAGOS ESTRICTAMENTE FILTRADOS POR CARTON_ID / CREDIT_ID
      const dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(client, strictlyFilteredPayments);
      const dailyStatusMap = new Map();
      if (dailyStatusList && Array.isArray(dailyStatusList)) {
        dailyStatusList.forEach(ds => {
          dailyStatusMap.set(ds.dayNumber, ds);
        });
      }

      gridEl.innerHTML = '';

      // 5. RENDEREAR CUADRÍCULA CON EVALUACIÓN PRECISA (Pagado 🟢, Abonado 🟡, Atrasado 🔴, Pendiente ⚪)
      for (let i = 1; i <= totalSlots; i++) {
        const payment = validPaymentsMap.get(i);
        const dayStatus = dailyStatusMap.get(i);
        const jsonCuotaPaid = jsonPaidCuotasMap.has(i);

        const hasPaid = (i <= paidCuotasByBalance) || jsonCuotaPaid || (dayStatus ? dayStatus.hasPaid : false) || (payment && Number(payment.amount) > 0 && payment.status !== 'No Pago');
        const isOverdue = (i <= paidCuotasByBalance) ? false : (jsonCuotaPaid ? false : (dayStatus ? dayStatus.isOverdue : false));

        const slotCard = document.createElement('div');
        slotCard.className = 'ledger-slot-card';
        slotCard.style.padding = '0.5rem';
        slotCard.style.fontSize = '0.7rem';
        slotCard.style.minHeight = '70px';
        slotCard.style.borderRadius = '8px';
        slotCard.style.position = 'relative';
        slotCard.style.border = '1px solid var(--border-color)';
        slotCard.style.transition = 'all 0.2s ease';

        if (hasPaid || (payment && Number(payment.amount) > 0 && payment.status !== 'No Pago')) {
          const rawSt = String(payment ? payment.status : '').trim().toLowerCase();
          const isAbonado = rawSt === 'abonado' || (payment && Number(payment.amount) < client.installmentAmount && Number(payment.amount) > 0);
          const isNoPago = rawSt === 'no pago';

          if (isNoPago) {
            slotCard.classList.add('nopago');
            slotCard.style.borderColor = 'rgba(239, 68, 68, 0.4)';
            slotCard.style.backgroundColor = 'rgba(239, 68, 68, 0.08)';
            slotCard.innerHTML = `
              <span class="slot-num" style="font-size: 0.55rem; font-weight: 700;">CUOTA ${i}</span>
              <span class="slot-amount" style="font-size: 0.75rem; color: #ef4444; font-weight: 800;">$0</span>
              <span class="slot-date" style="font-size: 0.5rem; display:block; color: var(--text-secondary);">${payment?.date || dayStatus?.dateStr || ''}</span>
              <div class="slot-stamp" style="font-size: 0.75rem; position: absolute; bottom: 2px; right: 4px;">🔴</div>
            `;
          } else if (isAbonado) {
            slotCard.classList.add('abonado');
            slotCard.style.borderColor = 'rgba(245, 158, 11, 0.4)';
            slotCard.style.backgroundColor = 'rgba(245, 158, 11, 0.12)';
            slotCard.innerHTML = `
              <span class="slot-num" style="font-size: 0.55rem; font-weight: 700; color: #b45309;">CUOTA ${i}</span>
              <span class="slot-amount" style="font-size: 0.75rem; color: #b45309; font-weight: 800;">$${Number(payment?.amount || 0).toLocaleString('es-CO')}</span>
              <span class="slot-date" style="font-size: 0.5rem; display:block; color: #b45309;">${payment?.date || dayStatus?.dateStr || ''}</span>
              <div class="slot-stamp" style="font-size: 0.75rem; position: absolute; bottom: 2px; right: 4px;">🟡</div>
            `;
          } else {
            // PAGADO COMPLETO (Real o Migrado)
            const isMigratedSlot = Boolean((payment && window.BulaPayDB?.isMigratedPayment?.(payment)) || dayStatus?.isMigrated);
            slotCard.classList.add('paid');
            slotCard.style.borderColor = isMigratedSlot ? 'rgba(100, 116, 139, 0.5)' : 'rgba(16, 185, 129, 0.4)';
            slotCard.style.backgroundColor = isMigratedSlot ? 'rgba(71, 85, 105, 0.1)' : 'rgba(16, 185, 129, 0.12)';
            const displayAmt = (payment && Number(payment.amount) > 0) ? Number(payment.amount) : (client.installmentAmount || valorCuota);
            const displayDateStr = payment?.date || dayStatus?.dateStr || 'Pagado';
            const textColor = isMigratedSlot ? '#334155' : '#059669';
            slotCard.innerHTML = `
              <span class="slot-num" style="font-size: 0.55rem; font-weight: 700; color: ${textColor};">CUOTA ${i}</span>
              <span class="slot-amount" style="font-size: 0.75rem; color: ${textColor}; font-weight: 800;">$${Number(displayAmt).toLocaleString('es-CO')}</span>
              <span class="slot-date" style="font-size: 0.5rem; display:block; color: ${textColor};">${displayDateStr}</span>
              ${isMigratedSlot ? '<span class="migrated-payment-tag">[Pago Migrado]</span>' : ''}
              <div class="slot-stamp" style="font-size: 0.75rem; position: absolute; bottom: 2px; right: 4px;">${isMigratedSlot ? '📦' : '🟢'}</div>
            `;
          }

          if (payment) {
            slotCard.style.cursor = 'pointer';
            slotCard.addEventListener('click', () => {
              window.showBulaPayReceipt(payment, client);
            });
          }
        } else if (isOverdue) {
          // ATRASADO (Fecha pasada sin pago registrado)
          slotCard.style.borderColor = 'rgba(239, 68, 68, 0.3)';
          slotCard.style.backgroundColor = 'rgba(239, 68, 68, 0.04)';
          slotCard.innerHTML = `
            <span class="slot-num" style="font-size: 0.55rem; font-weight: 700; color: #ef4444;">CUOTA ${i}</span>
            <span class="slot-amount" style="color: #ef4444; font-size: 0.7rem; font-weight: 700;">$${Number(client.installmentAmount).toLocaleString('es-CO')}</span>
            <span class="slot-empty-text" style="font-size: 0.55rem; color: #ef4444; font-weight: 700; display:block;">Atrasado</span>
            <div class="slot-stamp" style="font-size: 0.75rem; position: absolute; bottom: 2px; right: 4px;">🔴</div>
          `;
        } else {
          // PENDIENTE (Sin cobro registrado en el carton_id / credit_id activo)
          slotCard.style.borderColor = 'var(--border-color)';
          slotCard.style.backgroundColor = 'rgba(255, 255, 255, 0.02)';
          slotCard.innerHTML = `
            <span class="slot-num" style="font-size: 0.55rem; font-weight: 700; color: var(--text-muted);">CUOTA ${i}</span>
            <span class="slot-amount" style="color: var(--text-secondary); font-size: 0.7rem;">$${Number(client.installmentAmount).toLocaleString('es-CO')}</span>
            <span class="slot-empty-text" style="font-size: 0.55rem; color: var(--text-muted); display:block;">Pendiente</span>
          `;
        }

        gridEl.appendChild(slotCard);
      }

      // Restricción crítica: Ocultar o eliminar del DOM cualquier botón de 'Registrar Pago', 'Editar Cliente' o 'Eliminar'
      const forbiddenButtons = ledgerContainer.querySelectorAll('button');
      forbiddenButtons.forEach(btn => {
        const text = btn.textContent.toLowerCase();
        if (text.includes('registrar') || text.includes('pago') || text.includes('editar') || text.includes('eliminar') || text.includes('borrar')) {
          btn.remove();
        }
      });

    } catch (err) {
      console.error("Error en showAgentClientAuditLedger:", err);
      gridEl.innerHTML = '<div style="color: var(--color-rojo); text-align: center; font-size: 0.85rem; padding: 1rem; grid-column: 1 / -1;">❌ Error al cargar el cartón solo lectura.</div>';
    }
  },

  closeAgentAuditModal() {
    const overlay = document.getElementById('modal-agent-audit-portfolio');
    if (overlay) {
      overlay.classList.remove('active');
      overlay.classList.remove('mobile-showing-ledger');
      overlay.style.display = 'none';
    }
  },

  // 2. POPULATE MODAL: CAPITAL ASIGNADO (AUDITORÍA DE RUTA)
  async populateKpiCapitalModal() {
    const routeSelect = document.getElementById('modal-capital-route-select');
    const baseEl = document.getElementById('modal-audit-capital-base');
    const calleEl = document.getElementById('modal-audit-en-calle');
    const bolsilloEl = document.getElementById('modal-audit-en-bolsillo');
    const gananciasEl = document.getElementById('modal-audit-ganancias-proyectadas');
    const perdidasEl = document.getElementById('modal-audit-perdidas');

    if (!routeSelect) return;

    const routes = await window.BulaPayDB.getRoutes();
    const currentVal = routeSelect.value;

    // Poblar selector de rutas si aún no está lleno
    if (routeSelect.options.length <= 1) {
      routeSelect.innerHTML = '<option value="ALL">Consolidado General (Todas las rutas)</option>';
      routes.forEach(r => {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `Ruta: ${r.name} (${r.agentName || 'Sin agente'})`;
        routeSelect.appendChild(opt);
      });
      if (currentVal) routeSelect.value = currentVal;
    }

    const selectedId = routeSelect.value || 'ALL';
    let filteredRoutes = routes;
    if (selectedId !== 'ALL') {
      filteredRoutes = routes.filter(r => r.id === selectedId);
    }

    const allClients = await window.BulaPayDB.getClients();
    const allPayments = await window.BulaPayDB.getPayments();
    const routeIds = filteredRoutes.map(r => r.id);
    const routeAgentUsernames = new Set(
      filteredRoutes.map(r => String(r.agentUsername || r.agent_id || '').trim().toLowerCase()).filter(Boolean)
    );
    const routeAgentNames = new Set();
    filteredRoutes.forEach(r => {
      if (r.agentName) {
        String(r.agentName).split(',').forEach(n => {
          if (n.trim()) routeAgentNames.add(n.trim().toLowerCase());
        });
      }
    });

    // Clientes de las rutas seleccionadas
    const selectedClients = allClients.filter(c => {
      if (!c) return false;
      const cRoute = c.routeId || c.route_id;
      const cAgent = String(c.agent_id || c.agentId || '').trim().toLowerCase();
      return (cRoute && routeIds.includes(cRoute)) || (cAgent && (routeAgentUsernames.has(cAgent) || routeAgentNames.has(cAgent)));
    });

    // 1. Capital Base (Inversión Inicial)
    const capitalBase = filteredRoutes.reduce((sum, r) => sum + (Number(r.capital) || 0), 0);

    // 2. En Calle (Saldos Pendientes de clientes activos)
    const enCalle = selectedClients
      .filter(c => !window.BulaPayDB.isBlacklistedClient(c) && !String(c.status || '').toUpperCase().includes('LIQUIDADO'))
      .reduce((sum, c) => sum + (Number(c.outstanding) || 0), 0);

    // 3. En Bolsillo (Efectivo) = Capital Base + Total Recaudado - Total Préstamos Realizados
    const paymentsRoute = allPayments.filter(p => {
      if (!p) return false;
      if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p, filteredRoutes)) return false;
      const pId = String(p.id || '');
      if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return false;
      const pStatus = String(p.status || '').toUpperCase();
      if (pStatus === 'NO PAGO' || pStatus === 'PENDIENTE' || pStatus === 'LIQUIDADO_MORA') return false;
      const pRoute = p.routeId || p.route_id;
      const pAgent = String(p.agent_id || p.agentId || '').trim().toLowerCase();
      const pAgentName = String(p.agentName || '').trim().toLowerCase();
      return (pRoute && routeIds.includes(pRoute)) ||
             (pAgent && (routeAgentUsernames.has(pAgent) || routeAgentNames.has(pAgent))) ||
             (pAgentName && (routeAgentNames.has(pAgentName) || routeAgentUsernames.has(pAgentName)));
    });
    const totalRecaudos = paymentsRoute.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const totalPrestados = selectedClients
      .filter(c => !(window.BulaPayDB && typeof window.BulaPayDB.isMigratedCredit === 'function' && window.BulaPayDB.isMigratedCredit(c, filteredRoutes)))
      .reduce((sum, c) => sum + (Number(c.amount || c.monto_prestado) || 0), 0);
    const enBolsillo = Math.max(0, capitalBase + totalRecaudos - totalPrestados);

    // 4. Ganancias Proyectadas (Intereses esperados de cartera activa)
    const gananciasProyectadas = selectedClients
      .filter(c => !window.BulaPayDB.isBlacklistedClient(c) && !String(c.status || '').toUpperCase().includes('LIQUIDADO'))
      .reduce((sum, c) => {
        const totalDebt = Number(c.totalDebt || 0);
        const amount = Number(c.amount || 0);
        return sum + (totalDebt > amount ? totalDebt - amount : 0);
      }, 0);

    // 5. Pérdidas (Saldos de incobrables en Lista Negra / Mora grave)
    const blacklistedForCaja = await window.BulaPayDB.getBlacklistedClients(selectedId === 'ALL' ? null : selectedId);
    const perdidas = (blacklistedForCaja || []).reduce((sum, c) => sum + (Number(c.outstanding) || 0), 0);

    if (baseEl) baseEl.textContent = `$${capitalBase.toLocaleString('es-CO')}`;
    if (calleEl) calleEl.textContent = `$${enCalle.toLocaleString('es-CO')}`;
    if (bolsilloEl) bolsilloEl.textContent = `$${enBolsillo.toLocaleString('es-CO')}`;
    if (gananciasEl) gananciasEl.textContent = `$${gananciasProyectadas.toLocaleString('es-CO')}`;
    if (perdidasEl) perdidasEl.textContent = `$${perdidas.toLocaleString('es-CO')}`;
  },

  // 3. CIERRE DE CAJA (ARQUEO FISICO)
  async openCierreCajaModal() {
    const modal = document.getElementById('modal-kpi-cierre-caja');
    const routeSelect = document.getElementById('modal-cierre-route-select');
    if (!modal || !routeSelect) return;

    // Resetear acordeones para que de entrada solo muestre las tres opciones principales
    const desgloseRecaudo = document.getElementById('cierre-desglose-recaudo');
    const arrowRecaudo = document.getElementById('cierre-arrow-recaudo');
    if (desgloseRecaudo) desgloseRecaudo.style.display = 'none';
    if (arrowRecaudo) arrowRecaudo.textContent = '▼';

    const desglosePrestado = document.getElementById('cierre-desglose-prestado');
    const arrowPrestado = document.getElementById('cierre-arrow-prestado');
    if (desglosePrestado) desglosePrestado.style.display = 'none';
    if (arrowPrestado) arrowPrestado.textContent = '▼';

    const routes = await window.BulaPayDB.getRoutes();
    routeSelect.innerHTML = '<option value="ALL">Consolidado General (Todas las rutas)</option>';
    routes.forEach(r => {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = `Ruta: ${r.name} (${r.agentName || 'Sin agente'})`;
      routeSelect.appendChild(opt);
    });

    // Detectar si el supervisor ya tiene una ruta seleccionada en auditoría de capital, filtro de caja o auditoría general
    const selCapitalRoute = document.getElementById('modal-capital-route-select')?.value;
    const supCajaRoute = document.getElementById('sup-caja-route-filter')?.value;
    const auditRoute = document.getElementById('modal-audit-route-filter')?.value;
    const activeRouteId = (selCapitalRoute && selCapitalRoute !== 'ALL') ? selCapitalRoute :
                          ((supCajaRoute && supCajaRoute !== 'ALL' && supCajaRoute !== '') ? supCajaRoute : 
                          ((auditRoute && auditRoute !== 'ALL' && auditRoute !== 'Todos') ? auditRoute :
                          (this.selectedCajaRouteId && this.selectedCajaRouteId !== 'ALL' ? this.selectedCajaRouteId : null)));

    if (activeRouteId && routes.some(r => r.id === activeRouteId)) {
      routeSelect.value = activeRouteId;
    } else {
      routeSelect.value = 'ALL';
    }

    if (window.bulaMasterTour && typeof window.bulaMasterTour.onKpiModalOpening === 'function') {
      window.bulaMasterTour.onKpiModalOpening('cierre');
    }
    modal.classList.add('active');
    if (window.bulaMasterTour && typeof window.bulaMasterTour.onCierreCajaOpened === 'function') {
      window.bulaMasterTour.onCierreCajaOpened();
    }
    this.checkAndAutoArchiveExpiredJornadas().catch(() => {});
    await this.calculateCierreCaja();
    await this.renderHistorialCierresSupervisor();
  },

  closeCierreCajaModal() {
    const modal = document.getElementById('modal-kpi-cierre-caja');
    if (modal) modal.classList.remove('active');
  },

  toggleCierreAccordion(section) {
    const desglose = document.getElementById(`cierre-desglose-${section}`);
    const arrow = document.getElementById(`cierre-arrow-${section}`);
    if (!desglose) return;
    const isHidden = desglose.style.display === 'none' || getComputedStyle(desglose).display === 'none';
    if (isHidden) {
      desglose.style.display = 'flex';
      if (arrow) arrow.textContent = '▲';
    } else {
      desglose.style.display = 'none';
      if (arrow) arrow.textContent = '▼';
    }
  },

  async calculateCierreCaja() {
    const routeSelect = document.getElementById('modal-cierre-route-select');
    const inicialEl = document.getElementById('cierre-efectivo-inicial');
    
    // Total Recaudado y su desglose detallado
    const totalRecaudadoEl = document.getElementById('cierre-total-recaudado');
    const cuotasNormalesEl = document.getElementById('cierre-cuotas-normales');
    const cobradoHoyEl = document.getElementById('cierre-cobrado-hoy');
    const pagosMasivosEl = document.getElementById('cierre-pagos-masivos');
    const renovInEl = document.getElementById('cierre-renov-in');
    const liquidacionesMoraEl = document.getElementById('cierre-liquidaciones-mora');
    const retenidosEl = document.getElementById('cierre-descuentos-retenidos');

    // Total Prestado y su desglose detallado por Fuente de Fondos
    const totalPrestadoEl = document.getElementById('cierre-total-prestado');
    const prestadoCapitalEl = document.getElementById('cierre-prestado-capital');
    const salidaCapitalRenovEl = document.getElementById('cierre-salida-capital-renovacion');
    const prestadoRecaudoEl = document.getElementById('cierre-prestado-recaudo') || document.getElementById('cierre-prestamos-hoy');
    const renovOutEl = document.getElementById('cierre-renov-out');

    // Total a Entregar y desglose contable
    const entregarEl = document.getElementById('cierre-efectivo-entregar');
    if (!routeSelect) return;
    const reqSeq = (this._cierreCalcSeq = (this._cierreCalcSeq || 0) + 1);
    const routeId = routeSelect.value || 'ALL';
    if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
      window.BulaPayDB.invalidateCache('routes_');
      window.BulaPayDB.invalidateCache('payments_');
      window.BulaPayDB.invalidateCache('cartones_');
      window.BulaPayDB.invalidateCache('scope_');
    }
    const data = await window.BulaPayDB.getCierreCajaDataForRoute(routeId);
    if (reqSeq !== this._cierreCalcSeq) return;

    const efectivoInicial = Number(data.capitalAsignadoRemanente !== undefined && data.capitalAsignadoRemanente !== null ? data.capitalAsignadoRemanente : (data.efectivoInicial || 0));
    const incluirDescuentosEnCaja = data.incluirDescuentosEnCaja !== false;
    const descuentosRetenidos = Number(data.descuentosRetenidos || 0);
    const descuentosParaCaja = data.descuentosRetenidosEnCaja !== undefined
      ? Number(data.descuentosRetenidosEnCaja)
      : (incluirDescuentosEnCaja ? descuentosRetenidos : 0);
    const recaudoTotal = Number(data.totalRecaudado !== undefined ? data.totalRecaudado : ((data.totalCobrado || 0) + (data.entradasRenovacion || 0) + descuentosParaCaja + (data.liquidacionesMora || 0)));
    const prestadoTotal = Number(data.totalDesembolsado !== undefined ? data.totalDesembolsado : ((data.totalPrestado || 0) + (data.desembolsosRenovacion || 0)));
    
    // Inclusión obligatoria de los rubros de cobro (cuotas individuales + pagos masivos + renovaciones + mora) y descuentos retenidos (si aplica a caja)
    const recaudoCobranza = Number(
      data.recaudoCobranza !== undefined
        ? data.recaudoCobranza
        : (Number(data.totalCobrado !== undefined ? data.totalCobrado : ((data.cuotasNormales || 0) + (data.pagosMasivos || 0))) + Number(data.entradasRenovacion || 0) + Number(data.liquidacionesMora || 0))
    );
    const capitalUtilizado = Number(data.capitalAsignadoUtilizado !== undefined && data.capitalAsignadoUtilizado !== null ? data.capitalAsignadoUtilizado : (recaudoCobranza <= 0 ? prestadoTotal : Math.max(0, prestadoTotal - recaudoCobranza)));
    const prestadoConRecaudo = Math.max(0, prestadoTotal - capitalUtilizado);
    const recaudoNetoOperativo = Math.max(0, recaudoCobranza - prestadoConRecaudo);
    const totalEntregar = data.totalEntregar !== undefined ? Number(data.totalEntregar) : Math.round(recaudoNetoOperativo + descuentosParaCaja);
    const flujoNetoDia = recaudoTotal - prestadoTotal;

    if (inicialEl) inicialEl.textContent = `$${efectivoInicial.toLocaleString('es-CO')}`;

    // Total Recaudado y desglose
    if (totalRecaudadoEl) totalRecaudadoEl.textContent = `+$${recaudoTotal.toLocaleString('es-CO')}`;
    if (cuotasNormalesEl) cuotasNormalesEl.textContent = `$${(data.cuotasNormales || 0).toLocaleString('es-CO')}`;
    if (cobradoHoyEl) cobradoHoyEl.textContent = `+$${(data.totalCobrado || 0).toLocaleString('es-CO')}`;
    if (pagosMasivosEl) pagosMasivosEl.textContent = `$${(data.pagosMasivos || 0).toLocaleString('es-CO')}`;
    if (renovInEl) renovInEl.textContent = `$${(data.entradasRenovacion || 0).toLocaleString('es-CO')}`;
    if (liquidacionesMoraEl) liquidacionesMoraEl.textContent = `$${(data.liquidacionesMora || 0).toLocaleString('es-CO')}`;

    const descuentosBadgeEl = document.getElementById('cierre-descuentos-badge');
    const formulaEntregarEl = document.getElementById('cierre-formula-entregar');
    const esBonoCobradorTotal = !incluirDescuentosEnCaja && descuentosParaCaja === 0;
    const esBonoCobradorParcial = !esBonoCobradorTotal && data.tieneDescuentosBonoCobrador === true;

    if (retenidosEl) {
      if (esBonoCobradorTotal) {
        retenidosEl.textContent = `$${descuentosRetenidos.toLocaleString('es-CO')}`;
        retenidosEl.style.color = '#94a3b8';
      } else if (esBonoCobradorParcial) {
        retenidosEl.textContent = `$${descuentosParaCaja.toLocaleString('es-CO')} (total $${descuentosRetenidos.toLocaleString('es-CO')})`;
        retenidosEl.style.color = 'var(--text-primary)';
      } else {
        retenidosEl.textContent = `$${descuentosRetenidos.toLocaleString('es-CO')}`;
        retenidosEl.style.color = 'var(--text-primary)';
      }
    }
    if (descuentosBadgeEl) {
      if (esBonoCobradorTotal) {
        descuentosBadgeEl.textContent = '[Bono del cobrador]';
        descuentosBadgeEl.style.display = 'inline-block';
      } else if (esBonoCobradorParcial) {
        descuentosBadgeEl.textContent = '[Parcial: Bono del cobrador]';
        descuentosBadgeEl.style.display = 'inline-block';
      } else {
        descuentosBadgeEl.style.display = 'none';
      }
    }
    if (formulaEntregarEl) {
      formulaEntregarEl.textContent = esBonoCobradorTotal
        ? 'Fórmula: Recaudo Neto del Día − Préstamos con Recaudo (Descuentos: Bono del cobrador)'
        : 'Fórmula: Recaudo Neto del Día + Descuentos Retenidos − Préstamos con Recaudo';
    }

    // Total Prestado y desglose por Fuente de Fondos:
    // 1. Capital Asignado por el Supervisor: Valor nominal total / bruto cubierto con Capital Asignado
    // 2. Préstamos Nuevos / Recaudo Diario: Créditos colocados con recaudo fresco (CERO mezcla con descuentos de papelería)
    // 3. Desembolsos Netos por Renovación
    const prestadoCapitalVal = Number(data.prestadoCapitalAsignado || 0);
    const salidaCapitalRenovVal = Number(data.salidaCapitalAsignadoRenovacion || 0);
    const prestadoRecaudoVal = Number(data.prestamosNuevosRecaudo || 0);
    const renovOutVal = Number(data.desembolsosNetosRenovacion || 0);

    if (totalPrestadoEl) totalPrestadoEl.textContent = '-$' + prestadoTotal.toLocaleString('es-CO');
    if (prestadoCapitalEl) prestadoCapitalEl.textContent = '$' + prestadoCapitalVal.toLocaleString('es-CO');
    if (salidaCapitalRenovEl) salidaCapitalRenovEl.textContent = '$' + salidaCapitalRenovVal.toLocaleString('es-CO');
    if (prestadoRecaudoEl) prestadoRecaudoEl.textContent = '$' + prestadoRecaudoVal.toLocaleString('es-CO');
    if (renovOutEl) renovOutEl.textContent = '$' + renovOutVal.toLocaleString('es-CO');

    // Total a Entregar y Desglose Visual Contable
    if (entregarEl) entregarEl.textContent = `$${totalEntregar.toLocaleString('es-CO')}`;
    

    // Bloque inferior de auditoría eliminado según requerimiento

    await this.renderHistorialCierresSupervisor();
  },

  mostrarAlertaAuditoriaCaja(data) {
    const capitalUtilizado = Number(data?.capitalAsignadoUtilizado || 0);
    const mensajeTexto = `🔍 Auditoría de Caja: El agente utilizó $${capitalUtilizado.toLocaleString('es-CO')} de su fondo de Capital Asignado Remanente y aceptó la responsabilidad del efectivo. Esta operación combinó recaudo diario con capital base, justificando la diferencia actual en el arqueo.`;

    if (typeof Swal !== 'undefined') {
      Swal.fire({
        title: '🔔 Alerta de Auditoría de Caja',
        html: `
          <div style="text-align: left; font-size: 0.95rem; line-height: 1.5; color: #f1f5f9;">
            <p style="margin-bottom: 0.85rem; color: #e2e8f0;">
              🔍 <strong>Auditoría de Caja:</strong> El agente utilizó <strong style="color: #f87171;">$${capitalUtilizado.toLocaleString('es-CO')}</strong> de su fondo de <strong>Capital Asignado Remanente</strong> y aceptó la responsabilidad del efectivo.
            </p>
            <p style="margin-bottom: 0.75rem; color: #94a3b8; font-size: 0.85rem;">
              Esta operación combinó recaudo diario con capital base, justificando la diferencia actual en el arqueo.
            </p>
            <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 8px; padding: 0.75rem; font-size: 0.82rem;">
              <div style="display:flex; justify-content:space-between; margin-bottom: 0.35rem;">
                <span style="color: #94a3b8;">📥 Recaudo del Día:</span>
                <strong style="color: #10b981;">+$${Number(data?.totalRecaudado || 0).toLocaleString('es-CO')}</strong>
              </div>
              <div style="display:flex; justify-content:space-between; margin-bottom: 0.35rem;">
                <span style="color: #94a3b8;">📤 Total Prestado / Desembolsado:</span>
                <strong style="color: #f87171;">-$${Number(data?.totalDesembolsado || 0).toLocaleString('es-CO')}</strong>
              </div>
              <div style="display:flex; justify-content:space-between; margin-bottom: 0.35rem;">
                <span style="color: #94a3b8;">💼 Capital Asignado Utilizado:</span>
                <strong style="color: #f87171;">$${capitalUtilizado.toLocaleString('es-CO')}</strong>
              </div>
              <div style="display:flex; justify-content:space-between; border-top: 1px dashed rgba(255,255,255,0.1); padding-top: 0.35rem;">
                <span style="color: #94a3b8;">💼 Capital Asignado Remanente:</span>
                <strong style="color: #38bdf8;">$${Number(data?.capitalAsignadoRemanente || 0).toLocaleString('es-CO')}</strong>
              </div>
            </div>
          </div>
        `,
        icon: 'warning',
        confirmButtonColor: '#ef4444',
        confirmButtonText: 'Entendido',
        background: '#0f172a',
        color: '#fff'
      });
    } else {
      alert(mensajeTexto);
    }
  },

  toggleHistorialCierres() {
    this.openJornadasArchivadasModal();
  },

  toggleCierreCardDetail(cierreId) {
    const detailEl = document.getElementById('cierre-card-detail-' + cierreId);
    const arrowEl = document.getElementById('cierre-card-arrow-' + cierreId);
    if (!detailEl) return;
    const isHidden = detailEl.style.display === 'none' || getComputedStyle(detailEl).display === 'none';
    if (isHidden) {
      detailEl.style.display = 'flex';
      if (arrowEl) arrowEl.textContent = '▲';
    } else {
      detailEl.style.display = 'none';
      if (arrowEl) arrowEl.textContent = '▼';
    }
  },

  _extractArchivedJornadaMetrics(c) {
    const pickNum = (...vals) => {
      for (const v of vals) {
        if (v !== undefined && v !== null && v !== '' && !isNaN(Number(v))) {
          return Math.round(Number(v));
        }
      }
      return 0;
    };
    let det = c?.detalles;
    if (typeof det === 'string') {
      try { det = JSON.parse(det); } catch (_) { det = {}; }
    }
    if (!det || typeof det !== 'object') det = {};

    const efectivoInicial = pickNum(c?.efectivo_inicial, det.efectivo_inicial, det.efectivoInicial, det.capital_asignado_remanente, det.capitalAsignadoRemanente);
    const recaudoTotal = pickNum(c?.total_recaudado, c?.recaudo_total, det.recaudo_total, det.total_recaudado, det.totalRecaudado);
    const totalPrestado = pickNum(c?.total_prestado, det.total_prestado, det.totalDesembolsado, det.totalPrestado);
    const prestadoCapital = pickNum(det.prestado_capital_asignado, det.prestadoCapitalAsignado, c?.prestado_capital_asignado, det.capital_asignado, c?.capital_asignado);
    const salidaCapitalRenov = pickNum(det.salida_capital_asignado_renovacion, det.salida_capital_renovacion, det.salidaCapitalAsignadoRenovacion, c?.salida_capital_renovacion);
    const prestamosNuevosRec = pickNum(det.prestamos_nuevos_recaudo, det.prestamosNuevosRecaudo, c?.prestamos_nuevos_recaudo);
    const desembolsosNetosRenov = pickNum(det.desembolsos_netos_renovacion, det.desembolsosNetosRenovacion, c?.desembolsos_netos_renovacion);
    const descuentosRetenidos = pickNum(det.descuentos_retenidos, det.descuentosRetenidos, c?.descuentos_retenidos);
    const efectivoEntregar = pickNum(c?.efectivo_entregar, c?.efectivo_neto_a_entregar, det.efectivo_neto_a_entregar, det.efectivo_neto_entregar, det.efectivo_entregar, det.totalEntregar);
    const capitalUtilizado = pickNum(det.capital_asignado_utilizado, det.capitalAsignadoUtilizado, prestadoCapital + salidaCapitalRenov);

    return {
      det,
      efectivoInicial,
      recaudoTotal,
      totalPrestado,
      prestadoCapital,
      salidaCapitalRenov,
      prestamosNuevosRec,
      desembolsosNetosRenov,
      descuentosRetenidos,
      efectivoEntregar,
      capitalUtilizado
    };
  },

  async mostrarDetalleAuditoriaCierre(cierreId) {
    let c = (this._allArchivedJornadas || []).find(x => String(x.id) === String(cierreId));
    if (!c) {
      const cierres = await window.BulaPayDB.getHistorialCierres();
      c = (cierres || []).find(x => String(x.id) === String(cierreId));
    }
    if (!c) {
      alert("No se encontró el detalle del cierre seleccionado.");
      return;
    }

    // Si es una jornada archivada antigua sin desglose completo, reconstruir el arqueo exacto antes de mostrar el modal
    if (window.BulaPayDB && typeof window.BulaPayDB.hydrateArchivedJornadaSnapshot === 'function') {
      const hydrated = await window.BulaPayDB.hydrateArchivedJornadaSnapshot(c);
      if (hydrated) {
        c = hydrated;
        if (Array.isArray(this._allArchivedJornadas)) {
          const idx = this._allArchivedJornadas.findIndex(x => String(x.id) === String(cierreId));
          if (idx >= 0) this._allArchivedJornadas[idx] = hydrated;
        }
      }
    }

    const {
      det,
      efectivoInicial,
      recaudoTotal,
      totalPrestado,
      prestadoCapital,
      salidaCapitalRenov,
      prestamosNuevosRec,
      desembolsosNetosRenov,
      descuentosRetenidos,
      efectivoEntregar,
      capitalUtilizado
    } = this._extractArchivedJornadaMetrics(c);

    const fCierre = c.fecha_cierre ? new Date(c.fecha_cierre).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : (c.fecha_jornada || 'N/A');
    const rawRouteId = String(c.route_id || det.routeId || det.route_id || '').trim();
    const mappedRouteName = rawRouteId && this._jornadasRouteNameMap ? this._jornadasRouteNameMap[rawRouteId.toLowerCase()] : null;
    const candidateRouteName = String(det.routeName || c.routeName || '').trim();
    const isRawRouteId = !candidateRouteName || /^route_\d+$/i.test(candidateRouteName);
    const rName = (!isRawRouteId ? candidateRouteName : null) || mappedRouteName || candidateRouteName || rawRouteId || 'Ruta';

    const rawAgentId = String(c.agent_id || det.agentUsername || '').trim();
    const mappedAgentName = rawAgentId && this._jornadasAgentNameMap ? this._jornadasAgentNameMap[rawAgentId.toLowerCase()] : null;
    const candidateAgentName = String(c.agent_name || det.agentName || '').trim();
    const aName = (candidateAgentName && candidateAgentName.toLowerCase() !== rawAgentId.toLowerCase() ? candidateAgentName : null) || mappedAgentName || candidateAgentName || rawAgentId || 'Agente de Ruta';
    const fechaJornada = c.fecha_jornada || det.fecha_jornada || det.fecha_operativa || 'Sin fecha';

    const modalHtml = `
      <div style="text-align: left; font-size: 0.85rem; line-height: 1.5; color: #f1f5f9;">
        <div style="background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 8px; padding: 0.75rem; margin-bottom: 0.75rem;">
          <div>📅 <strong>Jornada Operativa:</strong> ${fechaJornada}</div>
          <div>🔒 <strong>Fecha y Hora de Cierre:</strong> ${fCierre}</div>
          <div>📍 <strong>Ruta:</strong> ${rName}</div>
          <div>👤 <strong>Agente de Ruta:</strong> ${aName}</div>
          <div>🏛️ <strong>Tipo de Cierre:</strong> ${c.tipo_cierre === 'automatico_reinicio' ? '⚡ Auto-reinicio (6:00 AM)' : '🔒 Cierre manual supervisado'}</div>
        </div>

        <div style="background: ${capitalUtilizado > 0 ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)'}; border: 1px solid ${capitalUtilizado > 0 ? 'rgba(239, 68, 68, 0.35)' : 'rgba(16, 185, 129, 0.35)'}; border-radius: 8px; padding: 0.75rem; margin-bottom: 0.75rem;">
          <div style="font-weight: 800; color: ${capitalUtilizado > 0 ? '#f87171' : '#34d399'}; margin-bottom: 0.3rem;">
            ${capitalUtilizado > 0 ? '🔔 ALERTA DE AUDITORÍA REGISTRADA' : '✅ ARQUEO DE CAJA CONFORME'}
          </div>
          <div style="font-size: 0.78rem; color: #cbd5e1;">
            ${capitalUtilizado > 0 
              ? `El cobrador utilizó <strong>$${capitalUtilizado.toLocaleString('es-CO')}</strong> de su fondo de Capital Asignado Remanente para completar préstamos de la jornada, comprometiendo parte de su base física.`
              : 'La jornada se financió y liquidó íntegramente con el recaudo diario sin comprometer capital asignado.'}
          </div>
        </div>

        <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 0.75rem; display: flex; flex-direction: column; gap: 0.4rem; font-size: 0.8rem;">
          <div style="display: flex; justify-content: space-between;">
            <span style="color:#94a3b8;">💼 Efectivo Inicial / Bolsillo:</span>
            <strong>$${efectivoInicial.toLocaleString('es-CO')}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span style="color:#94a3b8;">💰 Recaudo Total:</span>
            <strong style="color:#10b981;">+$${recaudoTotal.toLocaleString('es-CO')}</strong>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span style="color:#94a3b8;">📤 Total Prestado:</span>
            <strong style="color:#f87171;">-$${totalPrestado.toLocaleString('es-CO')}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; padding-left: 0.8rem; font-size: 0.75rem;">
            <span style="color:#64748b;">↳ Capital Asignado por el Supervisor:</span>
            <span>$${prestadoCapital.toLocaleString('es-CO')}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding-left: 0.8rem; font-size: 0.75rem;">
            <span style="color:#64748b;">↳ Salida de Capital Asignado por Renovación:</span>
            <span>$${salidaCapitalRenov.toLocaleString('es-CO')}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding-left: 0.8rem; font-size: 0.75rem;">
            <span style="color:#64748b;">↳ Préstamos Nuevos / Recaudo Diario:</span>
            <span>$${prestamosNuevosRec.toLocaleString('es-CO')}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding-left: 0.8rem; font-size: 0.75rem;">
            <span style="color:#64748b;">↳ Desembolsos Netos por Renovación:</span>
            <span>$${desembolsosNetosRenov.toLocaleString('es-CO')}</span>
          </div>
          <div style="display: flex; justify-content: space-between;">
            <span style="color:#94a3b8;">➕ Descuentos Retenidos:</span>
            <strong style="color:#38bdf8;">+$${descuentosRetenidos.toLocaleString('es-CO')}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; border-top: 1px dashed rgba(255,255,255,0.1); padding-top: 0.4rem; font-size: 0.95rem; font-weight: 800;">
            <span style="color:#34d399;">🏛️ Efectivo Neto a Entregar:</span>
            <strong style="color:#34d399;">$${efectivoEntregar.toLocaleString('es-CO')}</strong>
          </div>
        </div>
      </div>
    `;

    if (typeof Swal !== 'undefined') {
      Swal.fire({
        title: '📜 Detalle de Cierre Archivado',
        html: modalHtml,
        icon: capitalUtilizado > 0 ? 'warning' : 'info',
        confirmButtonColor: '#10b981',
        confirmButtonText: 'Cerrar',
        background: '#0f172a',
        color: '#fff'
      });
    } else {
      alert(`Cierre Jornada ${fechaJornada}\nRecaudo: $${recaudoTotal.toLocaleString('es-CO')}\nEntrega: $${efectivoEntregar.toLocaleString('es-CO')}`);
    }
  },

  async renderHistorialCierresSupervisor(forceRefresh = false) {
    const badgeCount = document.getElementById('cierre-historial-count-badge');
    const container = document.getElementById('cierre-historial-container');

    try {
      const routeSelect = document.getElementById('modal-cierre-route-select');
      const routeId = routeSelect ? routeSelect.value : null;
      const cierres = await window.BulaPayDB.getHistorialCierres(routeId);

      if (badgeCount) {
        badgeCount.textContent = cierres ? cierres.length : 0;
        badgeCount.style.display = (cierres && cierres.length > 0) ? 'inline-block' : 'none';
      }

      if (!container) return;

      container.innerHTML = '<div style="text-align:center; color:#94a3b8; font-size:0.8rem; padding:0.6rem;">Cargando jornadas archivadas...</div>';

      if (!cierres || cierres.length === 0) {
        container.innerHTML = '<div style="text-align:center; color:#94a3b8; font-size:0.8rem; padding:0.75rem; background: rgba(255,255,255,0.02); border-radius:8px; border:1px dashed rgba(255,255,255,0.08);">No hay cierres previos registrados para esta ruta.</div>';
        return;
      }

      container.innerHTML = cierres.map(c => {
        const fCierre = c.fecha_cierre ? new Date(c.fecha_cierre).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : c.fecha_jornada;
        const m = this._extractArchivedJornadaMetrics(c);
        const recaudo = m.recaudoTotal;
        const prestado = m.totalPrestado;
        const inicial = m.efectivoInicial;
        const entrega = m.efectivoEntregar;
        const descuentos = m.descuentosRetenidos;
        const tipo = c.tipo_cierre === 'automatico_reinicio' ? '⚡ Auto-reinicio' : '🔒 Manual';
        const det = m.det;
        const capitalUtilizado = m.capitalUtilizado;
        const prestadoCap = m.prestadoCapital;
        const salidaCapRenov = m.salidaCapitalRenov;
        const prestadoRec = m.prestamosNuevosRec;
        const desembolsosNetosRenov = m.desembolsosNetosRenov;
        const hasAlert = det.auditoria_alerta || capitalUtilizado > 0;

        return `
          <div style="background: rgba(255,255,255,0.03); border: 1px solid ${hasAlert ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255,255,255,0.08)'}; border-radius: 8px; padding: 0.65rem 0.85rem; display: flex; flex-direction: column; gap: 0.45rem; font-size: 0.8rem;">
            
            <!-- Fila Superior: Fecha, Tipo y Botón Detalle -->
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed rgba(255,255,255,0.08); padding-bottom: 0.35rem;">
              <div>
                <strong style="color: #fff; font-size: 0.85rem;">📅 Jornada ${c.fecha_jornada}</strong>
                <span style="font-size: 0.7rem; color: #94a3b8; margin-left: 0.35rem;">(${tipo})</span>
              </div>
              <div style="font-size: 0.72rem; color: #94a3b8;">
                ${fCierre}
              </div>
            </div>

            <!-- Estatus de Auditoría / Campana Roja -->
            ${hasAlert ? `
              <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 6px; padding: 0.3rem 0.5rem; display: flex; justify-content: space-between; align-items: center;">
                <span style="color: #fca5a5; font-size: 0.72rem; font-weight: 700; display: flex; align-items: center; gap: 0.3rem;">
                  <span>🔔</span> <span>Alerta: Usó $${capitalUtilizado.toLocaleString('es-CO')} de Capital Asignado</span>
                </span>
                <button type="button" onclick="supervisorModule.mostrarDetalleAuditoriaCierre('${c.id}')" style="background: #ef4444; color: #fff; border: none; border-radius: 4px; padding: 0.15rem 0.45rem; font-size: 0.68rem; font-weight: bold; cursor: pointer;">
                  Auditoría
                </button>
              </div>
            ` : `
              <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.2); border-radius: 6px; padding: 0.2rem 0.45rem; display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.7rem; color: #6ee7b7; font-weight: 600;">
                <span>✅</span> Caja Conforme / Sin Alertas
              </div>
            `}

            <!-- Montos Principales Contables -->
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.4rem; background: rgba(0,0,0,0.2); border-radius: 6px; padding: 0.45rem 0.6rem; margin-top: 0.15rem;">
              <div>
                <span style="font-size: 0.7rem; color: #94a3b8; display: block;">💰 Recaudo Total:</span>
                <strong style="color: #10b981; font-size: 0.88rem;">+$${recaudo.toLocaleString('es-CO')}</strong>
              </div>
              <div style="text-align: right;">
                <span style="font-size: 0.7rem; color: #94a3b8; display: block;">📤 Total Prestado:</span>
                <strong style="color: #f87171; font-size: 0.88rem;">-$${prestado.toLocaleString('es-CO')}</strong>
              </div>
              <div>
                <span style="font-size: 0.7rem; color: #94a3b8; display: block;">💼 Efectivo Inicial:</span>
                <strong style="color: #38bdf8; font-size: 0.8rem;">$${inicial.toLocaleString('es-CO')}</strong>
              </div>
              <div style="text-align: right;">
                <span style="font-size: 0.7rem; color: #94a3b8; display: block;">🏛️ Efectivo a Entregar:</span>
                <strong style="color: #34d399; font-size: 0.92rem; font-weight: 900;">$${entrega.toLocaleString('es-CO')}</strong>
              </div>
            </div>

            <!-- Desglose Toggleable -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.2rem;">
              <span style="font-size: 0.7rem; color: #94a3b8;">Agente: ${c.agent_name || c.agent_id || 'Ruta'}</span>
              <button type="button" onclick="supervisorModule.toggleCierreCardDetail('${c.id}')" style="background: transparent; border: none; color: #38bdf8; font-size: 0.72rem; cursor: pointer; display: flex; align-items: center; gap: 0.25rem;">
                <span>Desglose contable</span> <span id="cierre-card-arrow-${c.id}">▼</span>
              </button>
            </div>

            <!-- Contenedor Desplegable de Desglose de Préstamos y Descuentos -->
            <div id="cierre-card-detail-${c.id}" style="display: none; flex-direction: column; gap: 0.35rem; background: rgba(15,23,42,0.6); border: 1px solid rgba(148,163,184,0.15); border-radius: 6px; padding: 0.45rem 0.65rem; font-size: 0.73rem; margin-top: 0.25rem;">
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">↳ Capital Asignado por el Supervisor:</span>
                <strong style="color: #fca5a5;">$${prestadoCap.toLocaleString('es-CO')}</strong>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">↳ Salida de Capital Asignado por Renovación:</span>
                <strong style="color: #fca5a5;">$${salidaCapRenov.toLocaleString('es-CO')}</strong>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">↳ Préstamos Nuevos / Recaudo Diario:</span>
                <strong style="color: #93c5fd;">$${prestadoRec.toLocaleString('es-CO')}</strong>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">↳ Desembolsos Netos por Renovación:</span>
                <strong style="color: #cbd5e1;">$${desembolsosNetosRenov.toLocaleString('es-CO')}</strong>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #94a3b8;">↳ Descuentos Retenidos (Software/Papelería):</span>
                <strong style="color: #34d399;">+$${descuentos.toLocaleString('es-CO')}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; border-top: 1px dashed rgba(255,255,255,0.08); padding-top: 0.25rem;">
                <span style="color: #94a3b8;">↳ Flujo Operativo del Día:</span>
                <strong style="color: ${(recaudo - prestado) >= 0 ? '#10b981' : '#f87171'};">
                  ${(recaudo - prestado) >= 0 ? '+' : ''}$${(recaudo - prestado).toLocaleString('es-CO')}
                </strong>
              </div>
            </div>

          </div>
        `;
      }).join('');
    } catch (err) {
      console.error("Error al renderizar historial de cierres del supervisor:", err);
      container.innerHTML = '<div style="text-align:center; color:#ef4444; font-size:0.8rem; padding:0.5rem;">Error al consultar el historial de cierres.</div>';
    }
  },

  async confirmarCierreJornadaSupervisor() {
    const routeSelect = document.getElementById('modal-cierre-route-select');
    if (!routeSelect) return;
    const routeId = routeSelect.value;

    // Caso A: Cierre Consolidado Masivo de Todas las Rutas Asignadas
    if (routeId === 'ALL') {
      const routes = await window.BulaPayDB.getRoutes();
      const validRoutes = (routes || []).filter(r => r && r.id);
      if (validRoutes.length === 0) {
        alert("No hay rutas registradas para cerrar.");
        return;
      }

      let confirmRes = false;
      if (typeof Swal !== 'undefined') {
        const res = await Swal.fire({
          title: '¿Confirmar Cierre General Consolidado?',
          html: `Has seleccionado <strong>Consolidado General (Todas las rutas)</strong>.<br><br>
                 Se cerrará y archivará individualmente la jornada de <strong>todas las rutas asignadas (${validRoutes.length})</strong> y todos los contadores de recaudo reiniciarán inmediatamente a $0.<br><br>
                 <span style="color:#f59e0b; font-size:0.8rem;">⚠️ Cada jornada quedará resguardada en el archivo de jornadas para su posterior consulta y auditoría.</span>`,
          icon: 'warning',
          showCancelButton: true,
          confirmButtonText: 'Sí, Cerrar Todas las Rutas',
          cancelButtonText: 'Cancelar / Elegir Ruta',
          confirmButtonColor: '#10b981',
          cancelButtonColor: '#64748b',
          background: '#0f172a',
          color: '#fff'
        });
        confirmRes = res.isConfirmed;
      } else {
        confirmRes = confirm(`¿Confirmar cierre consolidado de todas las rutas (${validRoutes.length}) y reiniciar recaudos a $0?`);
      }

      if (!confirmRes) return;

      try {
        let totalCerradas = 0;
        for (const r of validRoutes) {
          await window.BulaPayDB.realizarCierreJornada({
            routeId: r.id,
            agentId: r.agentUsername || r.agent_id || null,
            tipoCierre: 'manual',
            detalles: { cerrado_por: 'Supervisor (Cierre Consolidado)' }
          });
          totalCerradas++;
        }

        if (typeof Swal !== 'undefined') {
          Swal.fire({
            title: '¡Cierre Consolidado Exitoso!',
            text: `Se cerraron y archivaron correctamente las jornadas de ${totalCerradas} rutas. Todos los recaudos se reiniciaron a $0.`,
            icon: 'success',
            confirmButtonColor: '#10b981',
            background: '#0f172a',
            color: '#fff'
          });
        } else {
          alert(`✅ Cierre consolidado realizado con éxito para ${totalCerradas} rutas.`);
        }

        await this.calculateCierreCaja();
        await this.renderHistorialCierresSupervisor(true);
        await this.renderDashboard();
        if (this._isJornadasModalOpen) {
          await this.renderJornadasArchivadasSupervisor(true);
        }
      } catch (err) {
        console.error("Error en cierre consolidado:", err);
        alert('❌ Error al realizar el cierre consolidado: ' + err.message);
      }
      return;
    }

    // Caso B: Cierre de Ruta Individual Específica
    const data = await window.BulaPayDB.getCierreCajaDataForRoute(routeId);
    const descuentosParaCaja = data.descuentosRetenidosEnCaja !== undefined
      ? Number(data.descuentosRetenidosEnCaja)
      : (data.incluirDescuentosEnCaja === false ? 0 : Number(data.descuentosRetenidos || 0));
    const recaudo = Number(data.totalRecaudado !== undefined ? data.totalRecaudado : ((data.totalCobrado || 0) + (data.entradasRenovacion || 0) + descuentosParaCaja + (data.liquidacionesMora || 0)));
    const prestado = Number(data.totalDesembolsado !== undefined ? data.totalDesembolsado : (data.totalPrestado + (data.desembolsosRenovacion || 0)));

    let confirmRes = false;
    if (typeof Swal !== 'undefined') {
      const res = await Swal.fire({
        title: '¿Confirmar Cierre de Jornada?',
        html: `Se cerrará la jornada operativa actual de la ruta <strong>${data.routeName}</strong>.<br><br>
               <div style="text-align: left; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 0.75rem 1rem; font-size: 0.85rem; line-height: 1.6;">
                 <div>💼 <strong>Efectivo en Bolsillo Inicial:</strong> $${Number(data.capitalAsignadoRemanente !== undefined && data.capitalAsignadoRemanente !== null ? data.capitalAsignadoRemanente : (data.efectivoInicial || 0)).toLocaleString('es-CO')}</div>
                 <div>💰 <strong>Total Recaudado Hoy:</strong> <span style="color:#10b981; font-weight:bold;">+$${recaudo.toLocaleString('es-CO')}</span></div>
                 <div>📤 <strong>Total Prestado (Queda en la calle):</strong> <span style="color:#f87171; font-weight:bold;">-$${prestado.toLocaleString('es-CO')}</span></div>
                 <div style="border-top: 1px dashed rgba(255,255,255,0.2); margin-top: 0.4rem; padding-top: 0.4rem;">
                   🏛️ <strong>Total Efectivo Físico a Entregar:</strong> <span style="color:#38bdf8; font-weight:bold; font-size: 1.05rem;">$${data.totalEntregar.toLocaleString('es-CO')}</span>
                 </div>
               </div><br>
               <span style="color:#f59e0b; font-size:0.8rem;">⚠️ Al confirmar, el estado contable se archivará en el historial y el contador de recaudo reiniciará inmediatamente a $0.</span>`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, Realizar Cierre',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#10b981',
        cancelButtonColor: '#64748b',
        background: '#0f172a',
        color: '#fff'
      });
      confirmRes = res.isConfirmed;
    } else {
      confirmRes = confirm(`¿Confirmar cierre de jornada para ${data.routeName}?\nRecaudo a archivar: $${recaudo.toLocaleString('es-CO')}\nEl contador reiniciará a $0.`);
    }

    if (!confirmRes) return;

    try {
      await window.BulaPayDB.realizarCierreJornada({
        routeId: data.routeId,
        agentId: data.agentUsername || null,
        tipoCierre: 'manual',
        detalles: { cerrado_por: 'Supervisor', fecha_operativa: data.dateStr }
      });

      if (typeof Swal !== 'undefined') {
        Swal.fire({
          title: '¡Cierre Exitoso!',
          text: `La jornada fue archivada exitosamente en el historial y el recaudo individual de la ruta se reinició a $0.`,
          icon: 'success',
          confirmButtonColor: '#10b981',
          background: '#0f172a',
          color: '#fff'
        });
      } else {
        alert('✅ Cierre de jornada realizado con éxito. Contador reiniciado a $0 y archivado en historial.');
      }

      await this.calculateCierreCaja();
      await this.renderHistorialCierresSupervisor(true);
      await this.renderDashboard();
      if (this._isJornadasModalOpen) {
        await this.renderJornadasArchivadasSupervisor(true);
      }
    } catch (e) {
      console.error("Error al confirmar cierre de jornada:", e);
      alert('❌ Error al realizar el cierre de jornada: ' + e.message);
    }
  },

  // =========================================================================
  // GESTIÓN Y VISOR DE JORNADAS ARCHIVADAS (BUSCADOR POR RUTA, FECHA O AGENTE)
  // =========================================================================
  _allArchivedJornadas: [],
  _isJornadasModalOpen: false,

  async openJornadasArchivadasModal(event) {
    if (event) {
      try {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
      } catch (eEvt) {}
    }
    const modal = document.getElementById('modal-jornadas-archivadas');
    if (!modal) return;

    modal.classList.add('active');
    this._isJornadasModalOpen = true;

    // Ejecutar verificación de auto-cierre de jornadas pendientes
    this.checkAndAutoArchiveExpiredJornadas().catch(() => {});

    await this.populateJornadasArchivadasFilters();
    await this.renderJornadasArchivadasSupervisor();
  },

  closeJornadasArchivadasModal() {
    const modal = document.getElementById('modal-jornadas-archivadas');
    if (modal) modal.classList.remove('active');
    this._isJornadasModalOpen = false;
  },

  async populateJornadasArchivadasFilters() {
    const routeSelect = document.getElementById('filter-jornadas-ruta');
    const agentSelect = document.getElementById('filter-jornadas-agente');

    // 1. Selector de Rutas
    this._jornadasRouteNameMap = this._jornadasRouteNameMap || {};
    if (routeSelect) {
      const routes = await window.BulaPayDB.getRoutes();
      const currentVal = routeSelect.value || 'ALL';
      routeSelect.innerHTML = '<option value="ALL">📍 Todas las rutas</option>';
      (routes || []).forEach(r => {
        if (!r || !r.id) return;
        this._jornadasRouteNameMap[String(r.id).trim().toLowerCase()] = r.name || r.id;
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `📍 Ruta: ${r.name || r.id} (${r.agentName || r.agentUsername || 'Sin cobrador'})`;
        routeSelect.appendChild(opt);
      });
      if ((routes || []).some(r => String(r.id) === String(currentVal))) {
        routeSelect.value = currentVal;
      }
    }

    // 2. Selector de Agentes
    this._jornadasAgentNameMap = this._jornadasAgentNameMap || {};
    if (agentSelect) {
      const agents = await window.BulaPayDB.getAgents();
      const currentVal = agentSelect.value || 'ALL';
      agentSelect.innerHTML = '<option value="ALL">👤 Todos los agentes</option>';
      const seen = new Set();
      (agents || []).forEach(a => {
        if (!a) return;
        const uName = a.username || a.id;
        if (!uName || seen.has(uName)) return;
        seen.add(uName);
        if (a.name) {
          this._jornadasAgentNameMap[String(uName).trim().toLowerCase()] = a.name;
        }
        const opt = document.createElement('option');
        opt.value = uName;
        opt.textContent = `👤 ${a.name || uName} (${uName})`;
        agentSelect.appendChild(opt);
      });
      if (seen.has(currentVal)) {
        agentSelect.value = currentVal;
      }
    }
  },

  scrollJornadasList(direction) {
    const container = document.getElementById('modal-jornadas-list-container');
    if (!container) return;
    const scrollAmount = direction === 'up' ? -380 : 380;
    container.scrollBy({ top: scrollAmount, behavior: 'smooth' });
  },

  resetJornadasFilters() {
    const routeSelect = document.getElementById('filter-jornadas-ruta');
    const agentSelect = document.getElementById('filter-jornadas-agente');
    const dateInput = document.getElementById('filter-jornadas-fecha');

    if (routeSelect) routeSelect.value = 'ALL';
    if (agentSelect) agentSelect.value = 'ALL';
    if (dateInput) dateInput.value = '';

    this.applyJornadasFilters();
  },

  formatFechaJornadaEspanol(dateStr) {
    if (!dateStr) return 'Sin fecha';
    const parts = String(dateStr).split('-');
    if (parts.length === 3) {
      const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
      const dia = parseInt(parts[2], 10);
      const mesIdx = parseInt(parts[1], 10) - 1;
      const anio = parts[0];
      if (mesIdx >= 0 && mesIdx < 12) {
        return `${dia} de ${meses[mesIdx]} de ${anio}`;
      }
    }
    return dateStr;
  },

  async renderJornadasArchivadasSupervisor(forceRefresh = false) {
    const container = document.getElementById('modal-jornadas-list-container');
    if (!container) return;

    container.innerHTML = '<div style="text-align:center; color:#0f172a; font-weight:700; font-size:0.9rem; padding:2rem;">Cargando cierres de caja archivados...</div>';

    try {
      this._allArchivedJornadas = await window.BulaPayDB.getHistorialCierres();
      await this.populateJornadasArchivadasFilters();
      this.applyJornadasFilters();
    } catch (e) {
      console.error("Error al consultar jornadas archivadas:", e);
      container.innerHTML = '<div style="text-align:center; color:#dc2626; font-weight:700; font-size:0.9rem; padding:2rem;">Error al cargar las jornadas archivadas.</div>';
    }
  },

  applyJornadasFilters() {
    const container = document.getElementById('modal-jornadas-list-container');
    if (!container) return;

    const routeVal = document.getElementById('filter-jornadas-ruta')?.value || 'ALL';
    const agentVal = document.getElementById('filter-jornadas-agente')?.value || 'ALL';
    const dateVal = document.getElementById('filter-jornadas-fecha')?.value || '';

    let list = this._allArchivedJornadas || [];

    // 1. Filtro por Ruta
    if (routeVal !== 'ALL') {
      list = list.filter(c => String(c.route_id) === String(routeVal));
    }

    // 2. Filtro por Fecha (Día, Mes y Año incluido)
    if (dateVal) {
      list = list.filter(c => {
        return c.fecha_jornada === dateVal ||
               (c.fecha_cierre && String(c.fecha_cierre).startsWith(dateVal)) ||
               (c.created_at && String(c.created_at).startsWith(dateVal));
      });
    }

    // 3. Filtro por Agente
    if (agentVal !== 'ALL') {
      list = list.filter(c => {
        const uAgent = String(c.agent_id || c.detalles?.agentUsername || '').toLowerCase();
        return uAgent === agentVal.toLowerCase();
      });
    }

    if (list.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; color: #0f172a; padding: 3rem 1.5rem; background: #f8fafc; border-radius: 12px; border: 2px dashed #cbd5e1; box-shadow: 0 1px 4px rgba(0,0,0,0.04);">
          <span style="font-size: 2.2rem; display: block; margin-bottom: 0.5rem;">📂</span>
          <p style="font-weight: 800; font-size: 1.05rem; margin-bottom: 0.35rem; color: #0f172a;">No se encontraron cierres de caja archivados</p>
          <span style="font-size: 0.85rem; color: #475569; font-weight: 600;">Selecciona una ruta o fecha para consultar el arqueo correspondiente.</span>
        </div>
      `;
      return;
    }

    container.innerHTML = list.map(c => {
      const fechaEspanol = this.formatFechaJornadaEspanol(c.fecha_jornada);
      const fCierre = c.fecha_cierre ? new Date(c.fecha_cierre).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : c.fecha_jornada;
      const m = this._extractArchivedJornadaMetrics(c);
      const recaudo = m.recaudoTotal;
      const prestado = m.totalPrestado;
      const inicial = m.efectivoInicial;
      const entrega = m.efectivoEntregar;
      const descuentos = m.descuentosRetenidos;
      const isAuto = c.tipo_cierre === 'automatico_reinicio';
      const tipo = isAuto ? '⚡ Auto-reinicio' : '🔒 Manual';
      const det = m.det;
      const capitalUtilizado = m.capitalUtilizado;
      const prestadoCap = m.prestadoCapital;
      const prestadoRec = m.prestamosNuevosRec;
      const hasAlert = det.auditoria_alerta || capitalUtilizado > 0;
      const rawRouteId = String(c.route_id || det.routeId || '').trim();
      const mappedRouteName = rawRouteId && this._jornadasRouteNameMap
        ? this._jornadasRouteNameMap[rawRouteId.toLowerCase()]
        : null;
      const candidateRouteName = String(det.routeName || c.routeName || '').trim();
      const isRawRouteId = !candidateRouteName || /^route_\d+$/i.test(candidateRouteName);
      const rName = (!isRawRouteId ? candidateRouteName : null) || mappedRouteName || candidateRouteName || rawRouteId || 'Ruta';

      const rawAgentId = String(c.agent_id || det.agentUsername || '').trim();
      const mappedAgentName = rawAgentId && this._jornadasAgentNameMap
        ? this._jornadasAgentNameMap[rawAgentId.toLowerCase()]
        : null;
      const aName = c.agent_name || det.agentName || mappedAgentName || rawAgentId || 'Agente de Ruta';

      return `
        <div class="jornada-archived-card" style="background: #ffffff; border: 1.5px solid ${hasAlert ? '#fca5a5' : '#cbd5e1'}; border-radius: 12px; padding: 0.95rem 1.15rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; box-shadow: 0 1px 4px rgba(0,0,0,0.05); transition: all 0.2s ease; flex-wrap: wrap;">
          
          <div class="jornada-card-main" style="display: flex; flex-direction: column; gap: 0.4rem; flex: 1 1 280px;">
            <!-- Fila 1: Fecha, Badges de Tipo y Alerta si aplica -->
            <div class="jornada-card-header-row" style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <div class="jornada-card-date-group" style="display: inline-flex; align-items: center; gap: 0.45rem;">
                <span style="font-size: 1.25rem;">📅</span>
                <strong style="color: #0f172a; font-size: 1.05rem; font-weight: 900; letter-spacing: -0.3px;">
                  ${fechaEspanol}
                </strong>
              </div>
              <span class="jornada-card-type-badge" style="font-size: 0.72rem; padding: 0.15rem 0.5rem; border-radius: 6px; font-weight: 800; ${isAuto ? 'background: #fef3c7; color: #92400e; border: 1px solid #fcd34d;' : 'background: #e0f2fe; color: #0369a1; border: 1px solid #7dd3fc;'}">
                ${tipo}
              </span>
              ${hasAlert ? `
                <span class="jornada-card-alert-badge" style="font-size: 0.72rem; padding: 0.15rem 0.55rem; border-radius: 6px; font-weight: 800; background: #fee2e2; color: #dc2626; border: 1px solid #fca5a5; display: inline-flex; align-items: center; gap: 0.25rem;">
                  🔔 Alerta: Usó $${capitalUtilizado.toLocaleString('es-CO')}
                </span>
              ` : ''}
            </div>

            <!-- Fila 2: Ruta y Agente -->
            <div class="jornada-card-meta-row" style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; font-size: 0.82rem;">
              <span class="jornada-meta-route" style="background: #f1f5f9; color: #0f172a; padding: 0.2rem 0.6rem; border-radius: 6px; border: 1px solid #cbd5e1; font-weight: 800;">
                📍 Ruta: <strong>${rName}</strong>
              </span>
              <div class="jornada-meta-subrow" style="display: contents;">
                <span class="jornada-meta-agent" style="background: #ede9fe; color: #5b21b6; padding: 0.2rem 0.6rem; border-radius: 6px; border: 1px solid #c4b5fd; font-weight: 800;">
                  👤 Agente: <strong>${aName}</strong>
                </span>
                <span class="jornada-meta-time" style="color: #64748b; font-size: 0.78rem; font-weight: 600;">
                  🕒 Cierre: <strong>${fCierre}</strong>
                </span>
              </div>
            </div>

            <!-- Fila 3: Cifras contables de la jornada -->
            <div class="jornada-card-metrics-row" style="display: flex; align-items: center; gap: 0.85rem; font-size: 0.82rem; margin-top: 0.15rem; flex-wrap: wrap;">
              <span class="jornada-metric-box jornada-metric-recaudo" style="color: #166534; font-weight: 800;">
                <span class="jornada-metric-label">💰 Recaudo<span class="jornada-metric-colon">:</span></span>
                <strong class="jornada-metric-value" style="font-size: 0.95rem; color: #15803d;">+$${recaudo.toLocaleString('es-CO')}</strong>
              </span>
              <span class="jornada-metric-box jornada-metric-prestado" style="color: #991b1b; font-weight: 800;">
                <span class="jornada-metric-label">📤 Prestado<span class="jornada-metric-colon">:</span></span>
                <strong class="jornada-metric-value" style="font-size: 0.95rem; color: #b91c1c;">-$${prestado.toLocaleString('es-CO')}</strong>
              </span>
              <span class="jornada-metric-box jornada-metric-entregar" style="color: #065f46; font-weight: 900; background: #ecfdf5; padding: 0.15rem 0.55rem; border-radius: 6px; border: 1px solid #a7f3d0;">
                <span class="jornada-metric-label">🏛️ A Entregar<span class="jornada-metric-colon">:</span></span>
                <strong class="jornada-metric-value" style="font-size: 0.98rem; color: #047857;">$${entrega.toLocaleString('es-CO')}</strong>
              </span>
            </div>
          </div>

          <!-- Botón Rojo de Ver que al usuario le encanta -->
          <div class="jornada-card-cta-wrap" style="display: flex; align-items: center; gap: 0.5rem;">
            <button type="button" class="jornada-btn-ver" onclick="supervisorModule.mostrarDetalleAuditoriaCierre('${c.id}')" style="background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); color: #ffffff; border: none; border-radius: 8px; padding: 0.65rem 1.4rem; font-weight: 900; font-size: 0.92rem; cursor: pointer; display: flex; align-items: center; gap: 0.45rem; box-shadow: 0 3px 10px rgba(220, 38, 38, 0.4); transition: all 0.2s ease;" onmouseover="this.style.filter='brightness(1.12)'; this.style.transform='scale(1.04)';" onmouseout="this.style.filter='none'; this.style.transform='scale(1)';" title="Ver tarjeta completa del cierre de caja">
              <span style="font-size: 1.05rem;">👁️</span> Ver
            </button>
          </div>

        </div>
      `;
    }).join('');
  },

  toggleArchivedCierreSection(cierreId, section) {
    const desgloseEl = document.getElementById(`cierre-arch-desglose-${section}-${cierreId}`);
    const arrowEl = document.getElementById(`cierre-arch-arrow-${section}-${cierreId}`);
    if (!desgloseEl) return;
    const isHidden = desgloseEl.style.display === 'none' || getComputedStyle(desgloseEl).display === 'none';
    if (isHidden) {
      desgloseEl.style.display = 'flex';
      if (arrowEl) arrowEl.textContent = '▲';
    } else {
      desgloseEl.style.display = 'none';
      if (arrowEl) arrowEl.textContent = '▼';
    }
  },

  toggleModalJornadaCardDetail(cierreId) {
    const detailEl = document.getElementById('modal-jornadas-card-detail-' + cierreId);
    const arrowEl = document.getElementById('modal-jornadas-card-arrow-' + cierreId);
    if (!detailEl) return;
    const isHidden = detailEl.style.display === 'none' || getComputedStyle(detailEl).display === 'none';
    if (isHidden) {
      detailEl.style.display = 'flex';
      if (arrowEl) arrowEl.textContent = '▲';
    } else {
      detailEl.style.display = 'none';
      if (arrowEl) arrowEl.textContent = '▼';
    }
  },

  async checkAndAutoArchiveExpiredJornadas() {
    try {
      const routes = await window.BulaPayDB.getRoutes();
      if (!routes || routes.length === 0) return;

      let anyClosed = false;
      for (const r of routes) {
        if (!r || !r.id) continue;
        const res = await window.BulaPayDB.verificarYAutoCerrarJornadaPrevia(r.id, r.agentUsername || r.agent_id);
        if (res) anyClosed = true;
      }
      if (anyClosed) {
        this.renderHistorialCierresSupervisor(true).catch(() => {});
        if (this._isJornadasModalOpen) {
          this.renderJornadasArchivadasSupervisor(true).catch(() => {});
        }
      }
    } catch (e) {
      console.warn("Aviso en checkAndAutoArchiveExpiredJornadas:", e);
    }
  },

  // 4. POPULATE MODAL: LISTA NEGRA (FILTRADO INDEPENDIENTE POR RUTA/SUPERVISOR)
  async updateBlacklistKpi(routeId = null) {
    try {
      const kpiBlacklistEl = document.getElementById('kpi-blacklist-count');
      const targetRoute = (routeId && routeId !== 'ALL' && routeId !== 'Todas') ? routeId : null;
      const morosos = await window.BulaPayDB.getBlacklistedClients(targetRoute);
      if (kpiBlacklistEl) {
        kpiBlacklistEl.textContent = (morosos || []).length;
      }
      const modal = document.getElementById('modal-kpi-blacklist');
      if (modal && modal.classList.contains('active')) {
        await this.populateKpiBlacklistModal(this.activeBlacklistRouteFilter || null);
      }
    } catch (e) {
      console.warn("Aviso al actualizar KPI de Lista Negra:", e);
    }
  },

  async populateKpiBlacklistModal(routeId = null) {
    const container = document.getElementById('modal-blacklist-container');
    if (!container) return;

    container.innerHTML = '';
    const targetRoute = (routeId && routeId !== 'ALL' && routeId !== 'Todas') ? routeId : (this.activeBlacklistRouteFilter || null);
    const morosos = await window.BulaPayDB.getBlacklistedClients(targetRoute);
    const routes = await window.BulaPayDB.getRoutes();

    const kpiBlacklistEl = document.getElementById('kpi-blacklist-count');
    if (kpiBlacklistEl && !targetRoute) {
      kpiBlacklistEl.textContent = (morosos || []).length;
    }

    // Configurar y poblar el selector de ruta dentro del modal de Lista Negra (reconstruir siempre para el supervisor activo)
    const routeSelect = document.getElementById('modal-blacklist-route-select');
    if (routeSelect) {
      routeSelect.innerHTML = '<option value="ALL">Todas las rutas asignadas</option>';
      (routes || []).forEach(r => {
        if (!r || !r.id) return;
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = r.name ? r.name : `Ruta ${r.id}`;
        routeSelect.appendChild(opt);
      });
      routeSelect.onchange = async () => {
        this.activeBlacklistRouteFilter = (routeSelect.value === 'ALL' || routeSelect.value === 'Todas') ? null : routeSelect.value;
        await this.populateKpiBlacklistModal(this.activeBlacklistRouteFilter);
      };
      if (targetRoute && (routes || []).some(r => String(r.id) === String(targetRoute))) {
        routeSelect.value = targetRoute;
      } else {
        this.activeBlacklistRouteFilter = null;
        routeSelect.value = 'ALL';
      }
    }

    if (morosos.length === 0) {
      container.innerHTML = `<div style="text-align: center; color: var(--text-secondary); font-size: 0.85rem; padding: 2rem;">✅ No hay clientes registrados en Lista Negra en sus rutas activas asignadas.</div>`;
      return;
    }

    morosos.forEach(client => {
      const cRouteId = String(client.routeId || client.route_id || '').toLowerCase();
      const route = routes.find(r => String(r.id).toLowerCase() === cRouteId) || { name: 'Ruta Asignada' };
      const item = document.createElement('div');
      item.className = 'blacklist-client-card';
      item.style.padding = '0.85rem 1rem';
      item.style.background = 'rgba(239, 68, 68, 0.06)';
      item.style.border = '1px solid rgba(239, 68, 68, 0.3)';
      item.style.borderRadius = '10px';
      item.style.display = 'flex';
      item.style.justifyContent = 'space-between';
      item.style.alignItems = 'center';
      item.style.gap = '0.75rem';

      const displaySaldoDeuda = Math.round(Number(client.outstanding || client.monto || client.saldo_pendiente || 0));
      item.innerHTML = `
        <div class="blacklist-client-info" style="flex: 1; min-width: 0;">
          <strong style="color: #b91c1c; font-size: 0.98rem; font-weight: 800; display: block; word-break: break-word;">${client.name || 'Cliente'}</strong>
          <div style="font-size: 0.75rem; color: #374151; font-weight: 600; word-break: break-word;">C.C. ${client.cedula || 'N/A'} | Ruta: <strong style="color: #0369a1;">${route.name}</strong></div>
        </div>
        <div class="blacklist-client-actions" style="display: flex; align-items: center; gap: 0.85rem; flex-shrink: 0;">
          <div class="blacklist-client-debt" style="text-align: right;">
            <span style="font-size: 0.72rem; color: #b91c1c; font-weight: 800; display: block; text-transform: uppercase;">Saldo Deuda</span>
            <strong style="color: #111827; font-size: 1.05rem; font-weight: 900; letter-spacing: -0.3px;">$${displaySaldoDeuda.toLocaleString('es-CO')}</strong>
          </div>
          <button class="btn-indultar-action" data-cedula="${client.cedula}" style="padding: 0.45rem 0.85rem; background-color: #10b981; color: white; border: none; border-radius: 8px; font-size: 0.8rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.35rem; transition: background 0.2s;">
            <span>🕊️</span> Indultar
          </button>
        </div>
      `;

      const btnIndultar = item.querySelector('.btn-indultar-action');
      if (btnIndultar) {
        btnIndultar.addEventListener('click', () => this.indultarClient(client.cedula, client.name));
      }

      container.appendChild(item);
    });
  },

  async indultarClient(cedula, name = '') {
    if (!cedula) return;
    const clientLabel = name ? `${name} (C.C. ${cedula})` : `C.C. ${cedula}`;
    const confirmed = await window.showCrediConfirm(
      `¿Deseas indultar a ${clientLabel} y retirarlo de la Lista Negra?\n\nSu estado se restaurará a Verde (Activo) y su crédito vigente podrá seguir cobrándose normalmente sin bloqueos.`,
      "Indultar Cliente"
    );
    if (!confirmed) return;

    try {
      const res = await window.BulaPayDB.indultarClientFromBlacklist(cedula);
      if (res && res.success) {
        if (window.Swal) {
          Swal.fire({
            icon: 'success',
            title: '✅ Cliente Indultado',
            text: `${clientLabel} ha sido retirado de la Lista Negra y restaurado a estado Activo.`
          });
        } else {
          alert(`✅ ${clientLabel} ha sido retirado de la Lista Negra exitosamente.`);
        }
        await this.renderDashboard();
        await this.populateKpiBlacklistModal();
        if (typeof this.renderCajaGlobalData === 'function') {
          await this.renderCajaGlobalData().catch(() => {});
        }
      } else {
        alert('❌ Error al indultar cliente: ' + (res?.message || 'Intente nuevamente'));
      }
    } catch (e) {
      console.error("Error al indultar cliente:", e);
      alert('❌ Error al procesar indulto: ' + (e.message || e));
    }
  },

    currentLiqAgentUsername: null,
  currentLiqRouteId: null,
  currentLiqTab: 'active',
  currentActiveCards: [],
  currentHistoricalCards: [],

  openArchivoLiquidacionModal(username = null, routeId = null) {
    const targetUser = (username && username !== 'undefined' && username !== 'null') ? username : null;
    const targetRoute = (routeId && routeId !== 'undefined' && routeId !== 'null') ? routeId : null;
    this.openLiquidatedCardsModal(targetUser, targetRoute, 'archive');
  },

  async openLiquidatedCardsModal(username, routeId = null, initialTab = 'active') {
    const overlay = document.getElementById('modal-liquidated-cards');
    const subtitle = document.getElementById('liquidated-cards-modal-subtitle');
    const summaryPills = document.getElementById('liquidated-cards-summary-pills');
    const container = document.getElementById('liquidated-cards-container');

    if (!overlay || !container) {
      console.error('[BulaPay] modal-liquidated-cards NO encontrado en el DOM');
      return;
    }

    // Normalizar targetUsername y targetRouteId (evitar string "undefined" o "null")
    let targetUsername = (username && username !== 'undefined' && username !== 'null') ? username : null;
    if (!targetUsername && initialTab !== 'archive') {
      targetUsername = this.selectedAuditAgentUsername || this.currentLiqAgentUsername || null;
    }
    let targetRouteId = (routeId && routeId !== 'undefined' && routeId !== 'null') ? routeId : null;
    if (!targetRouteId && initialTab !== 'archive') {
      targetRouteId = this.currentLiqRouteId || null;
    }

    this.currentLiqAgentUsername = targetUsername;
    this.currentLiqRouteId = targetRouteId;
    this.currentLiqTab = initialTab || 'active';

    // Asegurar que el overlay esté al final del body para máxima prioridad en la pila de renderizado
    if (overlay.parentElement !== document.body) {
      document.body.appendChild(overlay);
    }

    // Forzar visibilidad con estilos inline para superar cualquier conflicto de z-index
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
    overlay.style.pointerEvents = 'auto';
    overlay.style.zIndex = '9999999';
    overlay.classList.add('active');

    container.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 2rem; font-size: 0.85rem;">⏳ Cargando liquidaciones...</div>';
    if (summaryPills) summaryPills.innerHTML = '';

    await this.switchLiquidatedTab(this.currentLiqTab);
  },

  async switchLiquidatedTab(tabName) {
    this.currentLiqTab = tabName || 'active';
    const tabActiveBtn = document.getElementById('tab-btn-active-liq');
    const tabArchiveBtn = document.getElementById('tab-btn-archive-liq');
    const filtersBar = document.getElementById('liquidated-archive-filters-bar');
    const btnMarkAll = document.getElementById('btn-mark-all-attended');

    if (tabName === 'active') {
      if (tabActiveBtn) {
        tabActiveBtn.style.background = 'var(--accent)';
        tabActiveBtn.style.color = '#ffffff';
        tabActiveBtn.style.border = 'none';
      }
      if (tabArchiveBtn) {
        tabArchiveBtn.style.background = 'rgba(255,255,255,0.04)';
        tabArchiveBtn.style.color = 'var(--text-secondary)';
        tabArchiveBtn.style.border = '1px solid rgba(255,255,255,0.15)';
      }
      if (filtersBar) filtersBar.style.display = 'none';
      if (btnMarkAll) btnMarkAll.style.display = 'inline-flex';
      await this.loadLiquidatedActiveView();
    } else {
      if (tabArchiveBtn) {
        tabArchiveBtn.style.background = 'var(--accent)';
        tabArchiveBtn.style.color = '#ffffff';
        tabArchiveBtn.style.border = 'none';
      }
      if (tabActiveBtn) {
        tabActiveBtn.style.background = 'rgba(255,255,255,0.04)';
        tabActiveBtn.style.color = 'var(--text-secondary)';
        tabActiveBtn.style.border = '1px solid rgba(255,255,255,0.15)';
      }
      if (filtersBar) filtersBar.style.display = 'flex';
      if (btnMarkAll) btnMarkAll.style.display = 'none';
      await this.loadLiquidatedArchiveView();
    }
  },

  async loadLiquidatedActiveView() {
    const username = this.currentLiqAgentUsername;
    const routeId = this.currentLiqRouteId;
    const subtitle = document.getElementById('liquidated-cards-modal-subtitle');
    const summaryPills = document.getElementById('liquidated-cards-summary-pills');
    const container = document.getElementById('liquidated-cards-container');
    const tabBadge = document.getElementById('tab-unread-badge');

    if (!container) return;
    container.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 2rem; font-size: 0.85rem;">⏳ Consultando cartones liquidados de hoy...</div>';

    try {
      const allUsers = await this.getCachedUsers();
      const agent = (allUsers || []).find(u => u.username === username || u.id === username);
      const agentName = agent ? agent.name : (username || 'Agente');
      let effectiveRouteId = routeId || agent?.routeId || agent?.route_id || null;
      if (!effectiveRouteId) {
        try {
          const routes = await window.BulaPayDB.getRoutes();
          const r = routes.find(rt => 
            (username && rt.agentUsername && String(rt.agentUsername).toLowerCase() === String(username).toLowerCase()) ||
            (agent?.name && rt.agentName && String(rt.agentName).toLowerCase() === String(agent.name).toLowerCase()) ||
            (String(username).toLowerCase().includes('carlos') && String(rt.name || '').toLowerCase().includes('sandiego'))
          );
          if (r) effectiveRouteId = r.id;
        } catch (_) {}
      }

      let shiftDateLabel = this.getLocalDateString();
      if (window.BulaPayDB && typeof window.BulaPayDB.getRouteOperationalShiftWindow === 'function') {
        try {
          const shiftWindow = await window.BulaPayDB.getRouteOperationalShiftWindow(effectiveRouteId, null, username);
          if (shiftWindow && shiftWindow.shiftDateStr) {
            shiftDateLabel = shiftWindow.shiftDateStr;
          }
        } catch (_) {}
      }

      if (subtitle) {
        subtitle.textContent = `Cartones liquidados hoy por ${agentName} (${shiftDateLabel})`;
      }

      // Usar getAgentPendingLiquidations para incluir alertas
      let cards = [];
      if (window.BulaPayDB && typeof window.BulaPayDB.getAgentPendingLiquidations === 'function') {
        cards = await window.BulaPayDB.getAgentPendingLiquidations(username, effectiveRouteId) || [];
      } else if (window.BulaPayDB && typeof window.BulaPayDB.getAgentLiquidatedCartonesToday === 'function') {
        cards = await window.BulaPayDB.getAgentLiquidatedCartonesToday(username, effectiveRouteId) || [];
      }

      // SIEMPRE asegurar incluir cualquier liquidación pendiente no atendida del histórico
      if (window.BulaPayDB && typeof window.BulaPayDB.getAgentLiquidatedCartonesHistorical === 'function') {
        try {
          const hist = await window.BulaPayDB.getAgentLiquidatedCartonesHistorical(username, effectiveRouteId);
          const unreadHist = (hist || []).filter(c => !c.isAtendido);
          const existingIds = new Set(cards.map(c => String(c.id || c.numeroCarton || '').toLowerCase()));
          for (const uh of unreadHist) {
            const uId = String(uh.id || uh.numeroCarton || '').toLowerCase();
            if (uId && !existingIds.has(uId)) {
              cards.push(uh);
              existingIds.add(uId);
            }
          }
        } catch (_) {}
      }
      this.currentActiveCards = cards;

      // REGLA CLAVE: Al abrir la vista de alertas, NO se eliminan ni se marcan automáticamente como atendidas
      // antes de que el supervisor las visualice. Las alertas permanecen visibles para su revisión clara.
      const totalCount = cards.length;
      const blueCount = cards.filter(c => c.category === 'blue').length;
      const greenCount = cards.filter(c => c.category === 'green').length;
      const redCount = cards.filter(c => c.category === 'red').length;
      const unreadCount = cards.filter(c => !c.isAtendido).length;

      if (tabBadge) {
        tabBadge.textContent = unreadCount;
        tabBadge.style.display = unreadCount > 0 ? 'inline-flex' : 'none';
      }

      if (summaryPills) {
        summaryPills.innerHTML = `
          <div class="liq-pill-total liq-pill-active-meta" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(255,255,255,0.06); font-size: 0.75rem; font-weight: 700; color: #f8fafc; border: 1px solid rgba(255,255,255,0.1);">
            Total: ${totalCount}
          </div>
          <div class="liq-pill-status liq-pill-renovaciones" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(59, 130, 246, 0.15); font-size: 0.75rem; font-weight: 700; color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3);">
            🔵 Renovaciones: ${blueCount}
          </div>
          <div class="liq-pill-status liq-pill-exitosos" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(16, 185, 129, 0.15); font-size: 0.75rem; font-weight: 700; color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3);">
            🟢 Exitosos: ${greenCount}
          </div>
          <div class="liq-pill-status liq-pill-mora" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(239, 68, 68, 0.15); font-size: 0.75rem; font-weight: 700; color: #f87171; border: 1px solid rgba(239, 68, 68, 0.3);">
            🔴 En Mora: ${redCount}
          </div>
          ${unreadCount > 0 
            ? `<div class="liq-pill-alert-state" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(239, 68, 68, 0.25); font-size: 0.75rem; font-weight: 800; color: #fca5a5; border: 1px solid #ef4444; animation: pulse 2s infinite;">
                 ⚠️ Pendientes: ${unreadCount}
               </div>` 
            : `<div class="liq-pill-alert-state" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(16, 185, 129, 0.2); font-size: 0.75rem; font-weight: 700; color: #34d399; border: 1px solid #10b981;">
                 ✅ Todas Atendidas
               </div>`}
        `;
      }

      if (cards.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; color: var(--text-secondary); padding: 2.5rem 1rem; background: rgba(255,255,255,0.02); border-radius: 12px; border: 1px dashed var(--border-color);">
            <div style="font-size: 2rem; margin-bottom: 0.5rem;">✅</div>
            <strong style="color: var(--text-primary); display: block; margin-bottom: 0.25rem;">Sin cartones liquidados hoy</strong>
            <span style="font-size: 0.8rem; display: block; margin-bottom: 1rem;">No hay registros de liquidación pendientes hoy para este agente. Puedes consultar el <strong>Archivo Histórico</strong>.</span>
            <button type="button" onclick="supervisorModule.switchLiquidatedTab('archive')" style="background: rgba(59, 130, 246, 0.2); border: 1px solid #3b82f6; color: #60a5fa; border-radius: 8px; padding: 0.5rem 1rem; font-size: 0.8rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.4rem;">
              📁 Ver Archivo Histórico de Liquidaciones
            </button>
          </div>
        `;
        return;
      }

      let allCartones = [];
      let allPayments = [];
      try {
        const pCartones = (window.BulaPayDB && typeof window.BulaPayDB.getCartones === 'function')
          ? window.BulaPayDB.getCartones()
          : [];
        const pPayments = (window.BulaPayDB && typeof window.BulaPayDB.getPayments === 'function')
          ? window.BulaPayDB.getPayments()
          : [];
        [allCartones, allPayments] = await Promise.all([pCartones, pPayments]);
      } catch (eComplement) {
        console.warn("Aviso al consultar datos complementarios para liquidaciones:", eComplement);
      }

      container.innerHTML = cards.map((c, index) => this.renderLiquidatedCardHtml(c, index, allCartones, allPayments, username)).join('');
    } catch(err) {
      console.error("Error al renderizar alertas activas:", err);
      container.innerHTML = `<div style="text-align: center; color: #ef4444; padding: 2rem;">❌ Error: ${err.message}</div>`;
    }
  },

  async loadLiquidatedArchiveView() {
    const username = this.currentLiqAgentUsername;
    const routeId = this.currentLiqRouteId;
    const subtitle = document.getElementById('liquidated-cards-modal-subtitle');
    const container = document.getElementById('liquidated-cards-container');

    if (!container) return;
    container.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 2rem; font-size: 0.85rem;">⏳ Cargando archivo histórico de liquidaciones...</div>';

    try {
      const allUsers = await this.getCachedUsers();
      const agent = username ? (allUsers || []).find(u => 
        (u.username && String(u.username).trim().toLowerCase() === String(username).trim().toLowerCase()) ||
        (u.id && String(u.id).trim().toLowerCase() === String(username).trim().toLowerCase()) ||
        (u.name && String(u.name).trim().toLowerCase() === String(username).trim().toLowerCase())
      ) : null;
      const agentName = agent ? agent.name : (username || 'Todas las Rutas');
      let effectiveRouteId = routeId || agent?.routeId || agent?.route_id || null;
      if (!effectiveRouteId && username) {
        try {
          const routes = await window.BulaPayDB.getRoutes();
          const r = routes.find(rt => 
            (rt.agentUsername && String(rt.agentUsername).toLowerCase() === String(username).toLowerCase()) ||
            (agent?.name && rt.agentName && String(rt.agentName).toLowerCase() === String(agent.name).toLowerCase()) ||
            (String(username).toLowerCase().includes('carlos') && String(rt.name || '').toLowerCase().includes('sandiego'))
          );
          if (r) effectiveRouteId = r.id;
        } catch (_) {}
      }

      if (subtitle) {
        if (username) {
          subtitle.innerHTML = `Archivo Histórico de Liquidaciones: <strong>${agentName}</strong> &nbsp;•&nbsp; <a href="javascript:void(0)" onclick="supervisorModule.currentLiqAgentUsername=null; supervisorModule.currentLiqRouteId=null; supervisorModule.loadLiquidatedArchiveView();" style="color: #60a5fa; text-decoration: underline; font-weight: 600; cursor: pointer;">🌐 Ver todas las rutas y agentes</a>`;
        } else {
          subtitle.textContent = 'Archivo Histórico de Liquidaciones (Todas las Rutas y Agentes)';
        }
      }

      const historicalCards = await window.BulaPayDB.getAgentLiquidatedCartonesHistorical(username, effectiveRouteId);
      this.currentHistoricalCards = historicalCards || [];
      await this.applyLiquidatedArchiveFilters();
    } catch(err) {
      console.error("Error al cargar archivo histórico:", err);
      container.innerHTML = `<div style="text-align: center; color: #ef4444; padding: 2rem;">❌ Error al cargar archivo histórico: ${err.message}</div>`;
    }
  },

  async applyLiquidatedArchiveFilters() {
    if (this.currentLiqTab !== 'archive') return;
    const dateVal = String(document.getElementById('liq-filter-date')?.value || '').trim();
    const cedulaVal = String(document.getElementById('liq-filter-cedula')?.value || '').trim().toLowerCase();
    const cartonVal = String(document.getElementById('liq-filter-carton')?.value || '').trim().toLowerCase();
    const searchVal = String(document.getElementById('liq-filter-search')?.value || '').trim().toLowerCase();
    const typeVal = String(document.getElementById('liq-filter-type')?.value || 'all');
    const sortVal = String(document.getElementById('liq-filter-sort')?.value || 'date-desc');

    const summaryPills = document.getElementById('liquidated-cards-summary-pills');
    const container = document.getElementById('liquidated-cards-container');
    if (!container) return;

    let filtered = [...(this.currentHistoricalCards || [])];

    // 1. Filtro estricto por Fecha de Liquidación (YYYY-MM-DD)
    if (dateVal) {
      filtered = filtered.filter(c => {
        const rawDate = String(c.fechaLiquidacion || c.fecha_cierre || c.updated_at || '');
        let localDateStr = '';
        try {
          const dObj = new Date(rawDate);
          if (!isNaN(dObj.getTime())) {
            localDateStr = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
          }
        } catch (_) {}
        return rawDate.startsWith(dateVal) || localDateStr === dateVal;
      });
    }

    // 2. Filtro estricto por Cédula del Cliente
    if (cedulaVal) {
      const cleanInputDigits = cedulaVal.replace(/\D/g, '');
      let matches = filtered.filter(c => {
        const cCed = String(c.cedula || c.cliente_id || c.client_id || '').toLowerCase().trim();
        const cleanCedDigits = cCed.replace(/\D/g, '');
        const name = String(c.clientName || c.nombre || c.name || '').toLowerCase();
        return cCed.includes(cedulaVal) || 
               name.includes(cedulaVal) ||
               (cleanInputDigits && cleanCedDigits.includes(cleanInputDigits));
      });

      // Si no se encontró en la lista filtrada por el agente actual, buscar en todo el historial global
      if (matches.length === 0 && (window.BulaPayDB && typeof window.BulaPayDB.getAgentLiquidatedCartonesHistorical === 'function')) {
        try {
          const globalCards = await window.BulaPayDB.getAgentLiquidatedCartonesHistorical(null, null);
          matches = (globalCards || []).filter(c => {
            const cCed = String(c.cedula || c.cliente_id || c.client_id || '').toLowerCase().trim();
            const cleanCedDigits = cCed.replace(/\D/g, '');
            const name = String(c.clientName || c.nombre || c.name || '').toLowerCase();
            return cCed.includes(cedulaVal) || 
                   name.includes(cedulaVal) ||
                   (cleanInputDigits && cleanCedDigits.includes(cleanInputDigits));
          });
        } catch (_) {}
      }
      filtered = matches;
    }

    // 3. Filtro estricto por Número de Cartón o ID de Cartón
    if (cartonVal) {
      const cleanCartonDigits = cartonVal.replace(/\D/g, '');
      filtered = filtered.filter(c => {
        const num = String(c.numeroCarton || c.numero_carton || '').toLowerCase();
        const id = String(c.id || '').toLowerCase();
        const cleanNumDigits = num.replace(/\D/g, '');
        return num.includes(cartonVal) || id.includes(cartonVal) || (cleanCartonDigits && cleanNumDigits.includes(cleanCartonDigits));
      });
    }

    // Fallback: Filtro de búsqueda general
    if (searchVal) {
      filtered = filtered.filter(c => {
        const name = String(c.clientName || '').toLowerCase();
        const ced = String(c.cedula || '').toLowerCase();
        const num = String(c.numeroCarton || '').toLowerCase();
        return name.includes(searchVal) || ced.includes(searchVal) || num.includes(searchVal);
      });
    }

    // 4. Filtro por tipo de liquidación
    if (typeVal !== 'all') {
      filtered = filtered.filter(c => c.category === typeVal);
    }

    // 5. Ordenamiento avanzado (Fecha, Cédula, Cartón)
    filtered.sort((a, b) => {
      if (sortVal === 'date-desc') {
        return new Date(b.fechaLiquidacion || 0).getTime() - new Date(a.fechaLiquidacion || 0).getTime();
      } else if (sortVal === 'date-asc') {
        return new Date(a.fechaLiquidacion || 0).getTime() - new Date(b.fechaLiquidacion || 0).getTime();
      } else if (sortVal === 'cedula-asc') {
        return String(a.cedula || '').localeCompare(String(b.cedula || ''));
      } else if (sortVal === 'cedula-desc') {
        return String(b.cedula || '').localeCompare(String(a.cedula || ''));
      } else if (sortVal === 'carton-asc') {
        return (Number(a.numeroCarton) || 0) - (Number(b.numeroCarton) || 0);
      } else if (sortVal === 'carton-desc') {
        return (Number(b.numeroCarton) || 0) - (Number(a.numeroCarton) || 0);
      }
      return 0;
    });

    // Píldoras de resumen del archivo filtrado
    if (summaryPills) {
      const totalCount = filtered.length;
      const blueCount = filtered.filter(c => c.category === 'blue').length;
      const greenCount = filtered.filter(c => c.category === 'green').length;
      const redCount = filtered.filter(c => c.category === 'red').length;

      summaryPills.innerHTML = `
        <div class="liq-pill-total liq-pill-archive-total" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(255,255,255,0.06); font-size: 0.75rem; font-weight: 700; color: #f8fafc; border: 1px solid rgba(255,255,255,0.1);">
          Archivo: ${totalCount} registros
        </div>
        <div class="liq-pill-status liq-pill-renovaciones" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(59, 130, 246, 0.15); font-size: 0.75rem; font-weight: 700; color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3);">
          🔵 Renovaciones: ${blueCount}
        </div>
        <div class="liq-pill-status liq-pill-exitosos" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(16, 185, 129, 0.15); font-size: 0.75rem; font-weight: 700; color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3);">
          🟢 Exitosos: ${greenCount}
        </div>
        <div class="liq-pill-status liq-pill-mora" style="padding: 0.35rem 0.75rem; border-radius: 9999px; background: rgba(239, 68, 68, 0.15); font-size: 0.75rem; font-weight: 700; color: #f87171; border: 1px solid rgba(239, 68, 68, 0.3);">
          🔴 En Mora: ${redCount}
        </div>
      `;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; color: var(--text-secondary); padding: 2.5rem 1rem; background: rgba(255,255,255,0.02); border-radius: 12px; border: 1px dashed var(--border-color);">
          <div style="font-size: 2rem; margin-bottom: 0.5rem;">📁</div>
          <strong style="color: var(--text-primary); display: block; margin-bottom: 0.25rem;">Sin registros en el archivo</strong>
          <span style="font-size: 0.8rem; display: block; margin-bottom: 0.75rem;">No se encontraron liquidaciones históricas con los filtros seleccionados.</span>
          <button type="button" onclick="supervisorModule.clearLiquidatedArchiveFilters()" style="background: rgba(59, 130, 246, 0.2); border: 1px solid #3b82f6; color: #60a5fa; border-radius: 6px; padding: 0.4rem 0.9rem; font-size: 0.78rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem;">
            🔄 Restablecer Filtros
          </button>
        </div>
      `;
      return;
    }

    let allCartones = [];
    let allPayments = [];
    try {
      const pCartones = (window.BulaPayDB && typeof window.BulaPayDB.getCartones === 'function')
        ? window.BulaPayDB.getCartones()
        : [];
      const pPayments = (window.BulaPayDB && typeof window.BulaPayDB.getPayments === 'function')
        ? window.BulaPayDB.getPayments()
        : [];
      [allCartones, allPayments] = await Promise.all([pCartones, pPayments]);
    } catch (_) {}

    container.innerHTML = filtered.map((c, index) => this.renderLiquidatedCardHtml(c, index, allCartones, allPayments, this.currentLiqAgentUsername)).join('');
  },

  clearLiquidatedArchiveFilters() {
    const dInput = document.getElementById('liq-filter-date');
    const cInput = document.getElementById('liq-filter-cedula');
    const cartonInput = document.getElementById('liq-filter-carton');
    const sInput = document.getElementById('liq-filter-search');
    const tSelect = document.getElementById('liq-filter-type');
    const sortSelect = document.getElementById('liq-filter-sort');

    if (dInput) dInput.value = '';
    if (cInput) cInput.value = '';
    if (cartonInput) cartonInput.value = '';
    if (sInput) sInput.value = '';
    if (tSelect) tSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'date-desc';

    this.applyLiquidatedArchiveFilters();
  },

  scrollLiquidatedCards(delta) {
    const container = document.getElementById('liquidated-cards-container');
    if (container) {
      container.scrollBy({ top: delta, behavior: 'smooth' });
    }
  },

  async archivarLiquidacionIndividual(cartonId, username = null) {
    if (!cartonId) return;
    const targetUser = username || this.currentLiqAgentUsername || this.selectedAuditAgentUsername;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.marcarLiquidacionesAtendidas === 'function') {
        await window.BulaPayDB.marcarLiquidacionesAtendidas([cartonId], targetUser);
      }
      if (this.currentActiveCards) {
        const found = this.currentActiveCards.find(c => String(c.id || c.numeroCarton).toLowerCase() === String(cartonId).toLowerCase());
        if (found) found.isAtendido = true;
      }
      if (typeof window.showCrediToast === 'function') {
        window.showCrediToast("✅ Liquidación archivada en el Historial.", "success");
      }
      await this.refreshLiquidatedModalAndBadges(targetUser, this.currentLiqRouteId);
    } catch(err) {
      console.error("Error al archivar liquidación individual:", err);
    }
  },

  async confirmarYArchivarLiquidaciones(username = null, routeId = null) {
    const targetUser = username || this.currentLiqAgentUsername || this.selectedAuditAgentUsername;
    const targetRoute = routeId || this.currentLiqRouteId;
    if (!targetUser) {
      this.closeLiquidatedCardsModal();
      return;
    }

    try {
      let unreadCards = (this.currentActiveCards || []).filter(c => !c.isAtendido);
      if (unreadCards.length === 0 && window.BulaPayDB && typeof window.BulaPayDB.getAgentPendingLiquidations === 'function') {
        const pending = await window.BulaPayDB.getAgentPendingLiquidations(targetUser, targetRoute);
        unreadCards = (pending || []).filter(c => !c.isAtendido);
      }

      const unreadIds = unreadCards.map(c => c.id || c.numeroCarton).filter(Boolean);
      if (unreadIds.length > 0 && window.BulaPayDB && typeof window.BulaPayDB.marcarLiquidacionesAtendidas === 'function') {
        await window.BulaPayDB.marcarLiquidacionesAtendidas(unreadIds, targetUser);
        unreadCards.forEach(c => { c.isAtendido = true; });
      }

      if (typeof window.showCrediToast === 'function') {
        window.showCrediToast("✅ Liquidaciones archivadas exitosamente en el Historial.", "success");
      }

      await this.refreshLiquidatedModalAndBadges(targetUser, targetRoute);
      this.closeLiquidatedCardsModal();
    } catch(err) {
      console.error("Error al confirmar y archivar liquidaciones:", err);
      this.closeLiquidatedCardsModal();
    }
  },

  async marcarLiquidacionAtendida(cartonId, username = null) {
    await this.archivarLiquidacionIndividual(cartonId, username);
  },

  async marcarTodasComoAtendidas(username = null, routeId = null) {
    await this.confirmarYArchivarLiquidaciones(username, routeId);
  },

  async refreshLiquidatedModalAndBadges(username, routeId = null) {
    // 1. Refrescar vista del modal si está abierto
    const overlay = document.getElementById('modal-liquidated-cards');
    if (overlay && overlay.classList.contains('active')) {
      if (this.currentLiqTab === 'active') {
        await this.loadLiquidatedActiveView();
      } else {
        await this.loadLiquidatedArchiveView();
      }
    }

    // 2. Actualizar badge en modal-agent-detail-section
    if (username) {
      let unreadCount = 0;
      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.getAgentUnreadLiquidationsCount === 'function') {
          unreadCount = await window.BulaPayDB.getAgentUnreadLiquidationsCount(username, routeId);
        }
      } catch (_) {}

      const liquidatedBadge = document.getElementById('modal-agent-liquidated-badge');
      if (liquidatedBadge) {
        if (unreadCount > 0) {
          liquidatedBadge.innerHTML = `🔔 ${unreadCount}`;
          liquidatedBadge.title = `${unreadCount} cartón(es) pendiente(s) de revisión. Clic para ver detalles.`;
          liquidatedBadge.style.background = 'linear-gradient(135deg, #ef4444, #dc2626)';
          liquidatedBadge.style.color = '#ffffff';
          liquidatedBadge.style.border = '1px solid #f87171';
          liquidatedBadge.style.boxShadow = '0 0 10px rgba(239, 68, 68, 0.6)';
          liquidatedBadge.style.padding = '2px 8px';
          liquidatedBadge.style.cursor = 'pointer';
          liquidatedBadge.style.display = 'inline-flex';
        } else {
          liquidatedBadge.innerHTML = '0';
          liquidatedBadge.title = 'Todas las liquidaciones están atendidas. Clic para ver historial.';
          liquidatedBadge.style.background = 'rgba(148, 163, 184, 0.15)';
          liquidatedBadge.style.color = '#94a3b8';
          liquidatedBadge.style.border = '1px solid rgba(148, 163, 184, 0.25)';
          liquidatedBadge.style.boxShadow = 'none';
          liquidatedBadge.style.padding = '0 6px';
          liquidatedBadge.style.cursor = 'pointer';
          liquidatedBadge.style.display = 'inline-flex';
        }
      }
    }

    // 3. Actualizar badges en la lista de agentes y tabla de rutas sin perder el detalle del agente seleccionado
    const activeKpiAgentsModal = document.getElementById('modal-kpi-agents');
    if (activeKpiAgentsModal && activeKpiAgentsModal.classList.contains('active')) {
      await this.filterModalAgents();
      if (this.selectedAuditAgentUsername) {
        await this.showModalAgentDetail(this.selectedAuditAgentUsername);
      }
    }
    const routes = await window.BulaPayDB.getRoutes();
    await this.renderRoutesTable(routes);
  },

  renderLiquidatedCardHtml(c, index, allCartones, allPayments, username) {
    // 1. Hora y Fecha Real de Liquidación (Zona horaria local de Colombia: America/Bogota)
    const rawLiqTimestamp = c.fecha_cierre || c.fecha_liquidacion || c.fechaLiquidacion || c.closed_at || c.updated_at || null;
    let fechaLiqObj = null;
    if (rawLiqTimestamp) {
      if (rawLiqTimestamp instanceof Date) {
        fechaLiqObj = rawLiqTimestamp;
      } else {
        const sLiq = String(rawLiqTimestamp).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(sLiq)) {
          const [y, m, d] = sLiq.split('-').map(Number);
          fechaLiqObj = new Date(y, m - 1, d, 12, 0, 0);
        } else {
          fechaLiqObj = new Date(sLiq);
        }
      }
    }
    if (!fechaLiqObj || isNaN(fechaLiqObj.getTime())) {
      fechaLiqObj = new Date();
    }

    const horaLiqStr = fechaLiqObj.toLocaleTimeString('es-CO', {
      timeZone: 'America/Bogota',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
    const fechaLiqStr = fechaLiqObj.toLocaleDateString('es-CO', {
      timeZone: 'America/Bogota',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
    const timeExactStr = `${horaLiqStr} (${fechaLiqStr})`;

    const isRenewal = c.category === 'blue';
    const isMora = c.category === 'red';
    const isExitoso = c.category === 'green';

    // 2. Determinar Fecha Real de Vencimiento del Cartón (anti-desfase UTC)
    const formatSafeCartonDate = (dateVal) => {
      if (!dateVal) return null;
      if (dateVal instanceof Date) {
        if (isNaN(dateVal.getTime())) return null;
        return dateVal.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' });
      }
      const s = String(dateVal).trim();
      const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (isoMatch && !s.includes('T')) {
        const year = isoMatch[1];
        const month = String(isoMatch[2]).padStart(2, '0');
        const day = String(isoMatch[3]).padStart(2, '0');
        return `${day}/${month}/${year}`;
      }
      const d = new Date(s);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric' });
      }
      return s;
    };

    let fechaVencStr = 'No registrada';
    let fechaLimiteSubtext = 'Fecha límite / plazo';

    let vInfo = null;
    if (window.BulaPayDB && typeof window.BulaPayDB.calculateCartonVencimiento === 'function') {
      try {
        vInfo = window.BulaPayDB.calculateCartonVencimiento(c);
      } catch (_) {}
    }

    // Prioridad 1: Fecha de vencimiento explícita y guardada en el cartón
    if (c.fecha_vencimiento || c.fechaVencimiento) {
      fechaVencStr = formatSafeCartonDate(c.fecha_vencimiento || c.fechaVencimiento) || 'No registrada';
      if (vInfo && (vInfo.fechaLimiteGabelaStr || vInfo.fechaLimiteGabela)) {
        fechaLimiteSubtext = `Límite con gabela: ${formatSafeCartonDate(vInfo.fechaLimiteGabelaStr || vInfo.fechaLimiteGabela)}`;
      }
    } else if (vInfo) {
      // Regla de duración (30 cuotas) y días de gracia (gabela de 5 días)
      if (vInfo.fechaLimiteGabelaStr || vInfo.fechaLimiteGabela) {
        fechaVencStr = formatSafeCartonDate(vInfo.fechaLimiteGabelaStr || vInfo.fechaLimiteGabela);
        if (vInfo.fechaFinPlazoStr || vInfo.fechaFinPlazo) {
          fechaLimiteSubtext = `Plazo 30 cuotas: ${formatSafeCartonDate(vInfo.fechaFinPlazoStr || vInfo.fechaFinPlazo)} (+5d gracia)`;
        }
      } else if (vInfo.fechaFinPlazoStr || vInfo.fechaFinPlazo) {
        fechaVencStr = formatSafeCartonDate(vInfo.fechaFinPlazoStr || vInfo.fechaFinPlazo);
      }
    } else if (c.fecha_apertura || c.fecha_inicio || c.created_at) {
      try {
        const rawStart = c.fecha_apertura || c.fecha_inicio || c.created_at;
        let sDate = null;
        if (window.BulaPayDB && typeof window.BulaPayDB.parseLocalCartonDate === 'function') {
          sDate = window.BulaPayDB.parseLocalCartonDate(rawStart);
        } else {
          const s = String(rawStart).trim();
          const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          if (m) {
            sDate = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 12, 0, 0);
          } else {
            sDate = new Date(s);
          }
        }
        if (sDate && !isNaN(sDate.getTime())) {
          let dCount = 0;
          let cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate(), 12, 0, 0);
          const totInst = Number(c.installments_count || c.installmentsCount || c.cuotas || c.total_cuotas || 30);
          while (dCount < totInst) {
            cur.setDate(cur.getDate() + 1);
            if (cur.getDay() !== 0) dCount++;
          }
          const plazoCuotasDate = new Date(cur.getTime());
          cur.setDate(cur.getDate() + 5); // +5 días de gracia / gabela
          fechaVencStr = formatSafeCartonDate(cur);
          fechaLimiteSubtext = `Plazo: ${formatSafeCartonDate(plazoCuotasDate)} (+5d gracia)`;
        }
      } catch (_) {}
    }

    let financialDetailsHtml = '';
    let newCartonNumberBadge = '';
    const cIdLower = String(c.id || '').trim().toLowerCase();
    const cedStr = String(c.cedula || c.cliente_id || '').trim();
    const clientName = c.clientName || c.nombre_cliente || c.nombre || c.name || (cedStr ? `Cliente C.C. ${cedStr}` : 'Cliente Sin Nombre');
    const numeroCarton = c.numeroCarton || c.numero_carton || 'S/N';

    if (isRenewal) {
      // 1. Identificar pagos ordinarios vs pago de renovación para este cartón viejo
      const isGenuineRenovPay = (p) => {
        if (!p) return false;
        const pId = String(p.id || '').trim();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const pStatus = String(p.status || '').trim().toLowerCase();
        const instNum = Number(p.installmentNumber || 0);
        return pId.startsWith('pay_renov_') || instNum === 999 || pType === 'renovacion' || pStatus.includes('renovac');
      };

      const renovPay = (allPayments || []).find(p => {
        const pCartonId = String(p.carton_id || '').trim().toLowerCase();
        return pCartonId && pCartonId === cIdLower && isGenuineRenovPay(p);
      }) || (allPayments || []).find(p => {
        const pCed = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();
        return pCed === cedStr && isGenuineRenovPay(p);
      }) || null;

      let normalPaymentsTotal = 0;
      (allPayments || []).forEach(p => {
        if (!p) return;
        const pCartonId = String(p.carton_id || '').trim().toLowerCase();
        if (pCartonId !== cIdLower) return;
        if (isGenuineRenovPay(p)) return;
        const pStatus = String(p.status || '').trim().toUpperCase();
        if (pStatus === 'NO PAGO' || pStatus === 'PENDIENTE' || pStatus.includes('CANCEL') || pStatus.includes('RECHAZ')) return;
        normalPaymentsTotal += Math.round(Number(p.amount || 0));
      });

      const clientCartons = (allCartones || []).filter(nc => {
        if (!nc) return false;
        const nCed = String(nc.cliente_id || nc.client_id || nc.cedula || '').trim();
        return nCed === cedStr;
      });

      const candidateNewCartons = clientCartons.filter(nc => {
        const nId = String(nc.id || '').trim().toLowerCase();
        return !nId || nId !== cIdLower;
      });

      const renovPayAmount = Math.round(Number(renovPay?.amount || 0));

      let newCarton = candidateNewCartons.find(nc => {
        const nOldId = String(nc.old_carton_id || nc.old_carton || '').trim().toLowerCase();
        return nOldId && nOldId === cIdLower;
      }) || candidateNewCartons.find(nc => {
        const nOldNum = String(nc.old_numero_carton || '').trim();
        return nOldNum && nOldNum === String(c.numeroCarton).trim();
      });

      if (!newCarton && candidateNewCartons.length > 0) {
        const cTime = new Date(c.fechaLiquidacion || c.fecha_cierre || c.created_at || c.fecha_apertura || c.updated_at || 0).getTime();
        const futureCartons = candidateNewCartons
          .filter(nc => {
            const ncTime = new Date(nc.fecha_apertura || nc.created_at || nc.updated_at || 0).getTime();
            return ncTime >= (cTime - 60000);
          })
          .sort((a, b) => {
            const tA = new Date(a.fecha_apertura || a.created_at || a.updated_at || 0).getTime();
            const tB = new Date(b.fecha_apertura || b.created_at || b.updated_at || 0).getTime();
            return tA - tB;
          });

        if (futureCartons.length > 0) {
          newCarton = futureCartons[0];
        }
      }

      if (!newCarton) {
        newCarton = candidateNewCartons.find(nc => {
          const nRollover = Math.round(Number(nc.saldo_anterior || nc.rollover_amount || 0));
          return nRollover > 0 && renovPayAmount > 0 && nRollover === renovPayAmount;
        }) || candidateNewCartons.find(nc => {
          const nEst = String(nc.estado || nc.status || '').trim().toLowerCase();
          return nEst === 'activo_por_renovacion' || nEst === 'activo por renovacion' || nEst.includes('renov');
        }) || candidateNewCartons[0] || null;
      }

      const nuevoNumeroCartonStr = newCarton?.numero_carton || newCarton?.numeroCarton || 'S/N';
      if (newCarton) {
        newCartonNumberBadge = ` <span style="color: #60a5fa; font-weight: 700;">➔</span> <span style="color: #93c5fd; font-weight: 700;">Nuevo Cartón #${nuevoNumeroCartonStr}</span>`;
      }

      const newCartonRollover = Math.round(Number(newCarton?.saldo_anterior || newCarton?.rollover_amount || newCarton?.old_outstanding || 0));
      const cardRollover = Math.round(Number(c.old_outstanding || c.saldo_anterior || c.rollover_amount || 0));
      const totDeuda = Math.round(Number(c.totalDeuda || c.total_debt || (Number(c.montoPrestado || c.amount || 0) * 1.2)));
      const saldoCalculadoPorPagos = totDeuda > 0 ? Math.max(0, totDeuda - normalPaymentsTotal) : 0;

      let saldoRealRefinanciado = 0;
      if (newCartonRollover > 0) {
        saldoRealRefinanciado = newCartonRollover;
      } else if (renovPayAmount > 0) {
        saldoRealRefinanciado = renovPayAmount;
      } else if (saldoCalculadoPorPagos > 0) {
        saldoRealRefinanciado = saldoCalculadoPorPagos;
      } else if (cardRollover > 0) {
        saldoRealRefinanciado = cardRollover;
      } else {
        saldoRealRefinanciado = totDeuda;
      }

      const cartonAntes = saldoRealRefinanciado;
      const pagoRenovacion = renovPayAmount > 0 ? renovPayAmount : saldoRealRefinanciado;

      let totalEntregado = 0;
      if (newCarton) {
        const nMonto = Number(newCarton.monto_prestado || newCarton.amount || 0);
        let nDesc = Number(newCarton.discount_amount || newCarton.descuento || newCarton.retained_fees || newCarton.retained_amount || 0);
        // Evitar dobles restas si el cartón traía $16.000 por la duplicación previa de $8.000 + $8.000
        if (nDesc === 16000 && (Number(newCarton.segVal) === 8000 || Number(newCarton.papVal) === 8000 || String(newCarton.discount_reason || '').includes('Seguro') || String(newCarton.discount_reason || '').includes('Papelería'))) {
          nDesc = 8000;
        }
        if (newCarton.net_cash != null && !isNaN(Number(newCarton.net_cash)) && Number(newCarton.net_cash) >= 0) {
          totalEntregado = Math.round(Number(newCarton.net_cash));
          // Corregir si el net_cash guardado en DB traía la doble resta histórica ($36.000 en vez de $44.000 para 100k - 48k - 8k)
          if (nMonto > 0 && pagoRenovacion > 0 && totalEntregado === (nMonto - pagoRenovacion - 16000)) {
            totalEntregado = Math.max(0, Math.round(nMonto - pagoRenovacion - 8000));
          }
        } else {
          totalEntregado = Math.max(0, Math.round(nMonto - nDesc - pagoRenovacion));
        }
      } else if (c.net_cash != null && !isNaN(Number(c.net_cash)) && Number(c.net_cash) >= 0) {
        totalEntregado = Math.round(Number(c.net_cash));
      } else {
        totalEntregado = Math.max(0, Math.round(Number(c.montoPrestado || c.amount || 0) - pagoRenovacion));
      }

      let nuevoCartonGenerado = 0;
      const nuevoMontoPrestado = Math.round(Number(newCarton?.monto_prestado || newCarton?.amount || 0));
      if (newCarton) {
        nuevoCartonGenerado = Math.round(Number(newCarton.total_debt || newCarton.totalDebt || 0));
        if (nuevoCartonGenerado <= 0 && newCarton.monto_prestado) {
          nuevoCartonGenerado = Math.round(Number(newCarton.monto_prestado) * 1.2);
        }
      }
      if (nuevoCartonGenerado <= 0) {
        nuevoCartonGenerado = Math.round(Number(c.totalDeuda || c.total_debt || 0));
      }

      financialDetailsHtml = `
        <div style="background: rgba(15, 23, 42, 0.95); border: 1.5px solid rgba(59, 130, 246, 0.45); border-radius: 10px; padding: 0.85rem 1rem; display: flex; flex-direction: column; gap: 0.6rem; width: 100%; box-sizing: border-box; flex-shrink: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 0.35rem; border-bottom: 1px dashed rgba(59, 130, 246, 0.3); font-size: 0.8rem;">
            <span style="color: #60a5fa; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">🔵 Tipo: Renovación</span>
            <span style="color: #cbd5e1; font-size: 0.75rem;">Cliente: <strong>${clientName}</strong></span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.55rem; font-size: 0.8rem;">
            <div style="background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #94a3b8; display: block; font-size: 0.68rem; font-weight: 600;">⏰ Hora de Liquidación</span>
              <strong style="color: #ffffff; font-size: 0.9rem; display: block;">${horaLiqStr}</strong>
              <span style="color: #cbd5e1; font-size: 0.72rem;">Fecha: ${fechaLiqStr}</span>
            </div>
            <div style="background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #d8b4fe; display: block; font-size: 0.68rem; font-weight: 600;">💰 Valor Nuevo Cartón</span>
              <strong style="color: #c084fc; font-size: 0.92rem; display: block;">$${nuevoCartonGenerado.toLocaleString('es-CO')}</strong>
              <span style="color: #cbd5e1; font-size: 0.72rem;">Cartón #${nuevoNumeroCartonStr}${nuevoMontoPrestado > 0 ? ` &bull; Capital: $${nuevoMontoPrestado.toLocaleString('es-CO')}` : ''}</span>
            </div>
            <div style="background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.25); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #93c5fd; display: block; font-size: 0.68rem; font-weight: 600;">💵 Cartón antes de renovación</span>
              <strong style="color: #ffffff; font-size: 0.92rem; display: block;">$${cartonAntes.toLocaleString('es-CO')}</strong>
              <span style="color: #60a5fa; font-size: 0.72rem;">Abono aplicado: $${pagoRenovacion.toLocaleString('es-CO')}</span>
            </div>
            <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #6ee7b7; display: block; font-size: 0.68rem; font-weight: 600;">🤝 Total entregado al cliente</span>
              <strong style="color: #34d399; font-size: 0.92rem; display: block;">$${totalEntregado.toLocaleString('es-CO')}</strong>
              <span style="color: #a7f3d0; font-size: 0.72rem;">Efectivo neto entregado</span>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.8rem; background: rgba(0,0,0,0.3); padding: 0.45rem 0.75rem; border-radius: 6px; border-left: 3px solid #60a5fa;">
            <span style="color: #cbd5e1;">📋 <strong>Nuevo cartón generado:</strong></span>
            <strong style="color: #c084fc; font-weight: 800;">#${nuevoNumeroCartonStr} &bull; $${nuevoCartonGenerado.toLocaleString('es-CO')} (Saldo anterior: $0)</strong>
          </div>
        </div>
      `;
    } else if (isMora) {
      // Requisito 2: Detalle Exacto de Pérdida por Mora / Lista Negra al hacer clic en la campana
      const cFechaInicio = c.fecha_apertura || c.fecha_inicio || c.created_at;
      const cNumeroStr = String(numeroCarton || '').trim();

      const clientPayments = (allPayments || []).filter(p => {
        if (!p) return false;
        const pStatus = String(p.status || '').trim().toUpperCase();
        if (pStatus === 'NO PAGO' || pStatus.includes('CANCEL') || pStatus.includes('RECHAZ') || pStatus === 'PENDIENTE') return false;
        const pId = String(p.id || '');
        if (pId.startsWith('pay_renov_') || pId.startsWith('pay_liq_') || Number(p.installmentNumber) === 999) return false;
        if (Number(p.amount) <= 0) return false;

        const pCartonId = String(p.carton_id || p.cartonId || '').trim().toLowerCase();
        const pNum = String(p.numero_carton || p.numeroCarton || '').trim();
        const pCed = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();

        // 1. Si el pago tiene carton_id coincidente con este cartón
        if (pCartonId && cIdLower && pCartonId === cIdLower) return true;
        // 2. Si el pago tiene numero_carton coincidente con este cartón
        if (pNum && cNumeroStr && cNumeroStr !== 'S/N' && pNum === cNumeroStr) return true;
        // 3. Si coincide por cédula y no está asignado a otro cartón diferente
        if (pCed && cedStr && pCed === cedStr) {
          if (pCartonId && cIdLower && pCartonId !== cIdLower) return false;
          return true;
        }
        return false;
      });

      let totalAbonado = clientPayments.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);
      let cuotasAbonadasCount = clientPayments.length;

      const totalDeuda = Math.round(Number(c.totalDeuda || c.total_debt || (Number(c.montoPrestado || c.amount || c.monto_prestado || 0) * 1.2)));
      const capitalPrestado = Math.round(Number(c.montoPrestado || c.amount || c.monto_prestado || 0));
      const totalCuotasEsperadas = Number(c.installmentsCount || c.cuotas || c.total_cuotas || c.installments_count || 0) || 30;
      const valorCuota = Number(c.installmentAmount || c.installment_amount || c.cuota || 0) || (totalCuotasEsperadas > 0 ? Math.round(totalDeuda / totalCuotasEsperadas) : 0);

      // Fallback 1: Si no se encontraron pagos en la lista de payments, revisar array de cuotas del cartón
      if (totalAbonado <= 0) {
        let cuotasArr = c.cuotas || c.cuotas_json || c.installments;
        if (typeof cuotasArr === 'string') {
          try { cuotasArr = JSON.parse(cuotasArr); } catch (_) { cuotasArr = null; }
        }
        if (Array.isArray(cuotasArr) && cuotasArr.length > 0) {
          const paidCuotas = cuotasArr.filter(q => {
            if (!q) return false;
            const qSt = String(q.estado || q.status || '').toLowerCase();
            return q.pagado === true || qSt === 'pagado' || qSt.includes('pagad') || Number(q.monto_pagado || q.valor_pagado || 0) > 0;
          });
          if (paidCuotas.length > 0) {
            cuotasAbonadasCount = paidCuotas.length;
            totalAbonado = paidCuotas.reduce((sum, q) => sum + Math.round(Number(q.monto_pagado || q.valor_pagado || q.valor || q.amount || valorCuota || 0)), 0);
          }
        }
      }

      // Fallback 2: Si no hay pagos en lista pero el cartón o el cliente registran un saldo pendiente parcial real
      const recordedOutstanding = Math.round(Number(
        c.saldoPendiente ?? c.outstanding ?? c.saldo_pendiente ?? c.saldo_restante ?? c.moraLossAmount ?? 0
      ));

      if (totalAbonado <= 0 && recordedOutstanding > 0 && recordedOutstanding < totalDeuda) {
        totalAbonado = totalDeuda - recordedOutstanding;
        if (valorCuota > 0) {
          cuotasAbonadasCount = Math.round(totalAbonado / valorCuota);
        }
      }

      // En liquidación por pérdida/mora:
      // Si el cliente pagó cuotas parciales (ej. 15 cuotas = $60.000 o 10 cuotas = $40.000):
      // - Cuotas alcanzadas a pagar: cuotasAbonadasCount
      // - Monto / Valor perdido: saldo restante que quedó sin cobrar (saldoRestante)
      // Si no pagó cuotas (0 abonadas), el monto perdido es el 100% de la deuda y todas las cuotas están en mora
      const saldoRestante = (totalAbonado > 0) ? Math.max(0, totalDeuda - totalAbonado) : (recordedOutstanding > 0 ? recordedOutstanding : totalDeuda);
      if (cuotasAbonadasCount <= 0 && totalAbonado > 0 && valorCuota > 0) {
        cuotasAbonadasCount = Math.round(totalAbonado / valorCuota);
      }
      const cuotasColgadas = Math.max(0, totalCuotasEsperadas - cuotasAbonadasCount);
      const perdidaCapital = Math.max(0, capitalPrestado - totalAbonado);

      financialDetailsHtml = `
        <div style="background: rgba(15, 23, 42, 0.95); border: 1.5px solid rgba(239, 68, 68, 0.45); border-radius: 10px; padding: 0.85rem 1rem; display: flex; flex-direction: column; gap: 0.6rem; width: 100%; box-sizing: border-box; flex-shrink: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 0.35rem; border-bottom: 1px dashed rgba(239, 68, 68, 0.3); font-size: 0.8rem;">
            <span style="color: #f87171; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">🔴 Tipo: Liquidado por pérdida (Lista Negra)</span>
            <span style="color: #cbd5e1; font-size: 0.75rem;">Capital Inicial: <strong>$${capitalPrestado.toLocaleString('es-CO')}</strong></span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.55rem; font-size: 0.8rem;">
            <div style="background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #94a3b8; display: block; font-size: 0.68rem; font-weight: 600;">⏰ Hora de Liquidación</span>
              <strong style="color: #ffffff; font-size: 0.9rem; display: block;">${horaLiqStr}</strong>
              <span style="color: #cbd5e1; font-size: 0.72rem;">Fecha: ${fechaLiqStr}</span>
            </div>
            <div style="background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #fcd34d; display: block; font-size: 0.68rem; font-weight: 600;">⏳ Vencimiento del Cartón</span>
              <strong style="color: #fbbf24; font-size: 0.9rem; display: block;">${fechaVencStr}</strong>
              <span style="color: #94a3b8; font-size: 0.72rem;">${fechaLimiteSubtext}</span>
            </div>
            <div style="background: ${cuotasAbonadasCount > 0 ? 'rgba(16, 185, 129, 0.08)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${cuotasAbonadasCount > 0 ? 'rgba(16, 185, 129, 0.25)' : 'rgba(255, 255, 255, 0.1)'}; border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #94a3b8; display: block; font-size: 0.68rem; font-weight: 600;">💳 Cuotas Alcanzadas a Pagar</span>
              <strong style="${cuotasAbonadasCount > 0 ? 'color: #34d399;' : 'color: #cbd5e1;'} font-size: 0.95rem; display: block; font-weight: 800;">${cuotasAbonadasCount} cuotas pagadas</strong>
              <span style="${cuotasAbonadasCount > 0 ? 'color: #6ee7b7;' : 'color: #94a3b8;'} font-size: 0.72rem;">$${totalAbonado.toLocaleString('es-CO')} abonados de $${totalDeuda.toLocaleString('es-CO')}</span>
            </div>
            <div style="background: rgba(220, 38, 38, 0.15); border: 1.5px solid rgba(239, 68, 68, 0.5); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #fca5a5; display: block; font-size: 0.68rem; font-weight: 700;">💸 Monto / Valor Perdido</span>
              <strong style="color: #ffffff; font-size: 1rem; display: block; font-weight: 800;">$${saldoRestante.toLocaleString('es-CO')}</strong>
              <span style="color: #cbd5e1; font-size: 0.68rem;">Saldo restante castigado (${cuotasColgadas} cuotas en mora)</span>
            </div>
          </div>
          <div style="font-size: 0.72rem; color: #94a3b8; background: rgba(0,0,0,0.3); padding: 0.4rem 0.6rem; border-radius: 6px; border-left: 3px solid #f87171; display: flex; align-items: center; gap: 0.4rem;">
            <span>🛡️</span>
            <span><strong>Registro en Lista Negra:</strong> Cartón liquidado por pérdida/mora. El cliente queda bloqueado para nuevos créditos.</span>
          </div>
        </div>
      `;
    } else {
      // Liquidado Exitoso (Campana Verde)
      const capitalPrestado = Math.round(Number(c.montoPrestado || c.amount || 0));
      const totalDeuda = Math.round(Number(c.totalDeuda || c.total_debt || (capitalPrestado * 1.2)));
      const ganancia = Math.max(0, totalDeuda - capitalPrestado);
      const totalCuotasEsperadas = Number(c.installmentsCount || c.cuotas || c.total_cuotas || 0) || 30;

      financialDetailsHtml = `
        <div style="background: rgba(15, 23, 42, 0.95); border: 1.5px solid rgba(16, 185, 129, 0.45); border-radius: 10px; padding: 0.85rem 1rem; display: flex; flex-direction: column; gap: 0.6rem; width: 100%; box-sizing: border-box; flex-shrink: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 0.35rem; border-bottom: 1px dashed rgba(16, 185, 129, 0.3); font-size: 0.8rem;">
            <span style="color: #34d399; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">🟢 Tipo: Liquidado exitoso</span>
            <span style="color: #cbd5e1; font-size: 0.75rem;">Cliente: <strong>${clientName}</strong></span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.55rem; font-size: 0.8rem;">
            <div style="background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #94a3b8; display: block; font-size: 0.68rem; font-weight: 600;">⏰ Hora de Liquidación</span>
              <strong style="color: #ffffff; font-size: 0.9rem; display: block;">${horaLiqStr}</strong>
              <span style="color: #cbd5e1; font-size: 0.72rem;">Fecha: ${fechaLiqStr}</span>
            </div>
            <div style="background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #fcd34d; display: block; font-size: 0.68rem; font-weight: 600;">⏳ Vencimiento del Cartón</span>
              <strong style="color: #fbbf24; font-size: 0.9rem; display: block;">${fechaVencStr}</strong>
              <span style="color: #94a3b8; font-size: 0.72rem;">Cartón #${numeroCarton}</span>
            </div>
            <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #94a3b8; display: block; font-size: 0.68rem; font-weight: 600;">💰 Capital Prestado</span>
              <strong style="color: #ffffff; font-size: 0.92rem; display: block;">$${capitalPrestado.toLocaleString('es-CO')}</strong>
              <span style="color: #34d399; font-size: 0.72rem;">Recaudado 100%: $${totalDeuda.toLocaleString('es-CO')}</span>
            </div>
            <div style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 8px; padding: 0.5rem 0.65rem;">
              <span style="color: #6ee7b7; display: block; font-size: 0.68rem; font-weight: 600;">📈 Ganancia Neta</span>
              <strong style="color: #34d399; font-size: 0.95rem; display: block; font-weight: 800;">+$${ganancia.toLocaleString('es-CO')}</strong>
              <span style="color: #a7f3d0; font-size: 0.72rem;">Crédito 100% cobrado</span>
            </div>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.8rem; background: rgba(0,0,0,0.3); padding: 0.45rem 0.75rem; border-radius: 6px; border-left: 3px solid #10b981;">
            <span style="color: #cbd5e1;">✅ <strong>Estado al cierre:</strong></span>
            <strong style="color: #34d399; font-weight: 800;">$0 Saldo Restante &bull; 100% Cuotas Pagadas (Paz y Salvo)</strong>
          </div>
        </div>
      `;
    }

    const catBorder = isMora ? '#ef4444' : (isRenewal ? '#3b82f6' : '#10b981');
    const catColor = catBorder;
    const catIcon = isMora ? '🔴' : (isRenewal ? '🔵' : '🟢');
    const catLabel = isMora ? 'Liquidado por pérdida' : (isRenewal ? 'Renovación' : 'Liquidado exitoso');
    const catExpl = isMora
      ? 'Liquidado por pérdida/mora y registrado en Lista Negra'
      : (isRenewal ? 'Cancelado mediante retanqueo/renovación' : 'Cancelado al 100% (Paz y Salvo)');

    const attendedStatusPill = c.isAtendido
      ? `<span style="background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 9999px; padding: 0.25rem 0.75rem; font-size: 0.75rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.3rem;">✅ Archivado en Historial</span>`
      : `<span style="background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 9999px; padding: 0.25rem 0.75rem; font-size: 0.75rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.3rem;">⚠️ Alerta Activa</span>
         <button type="button" onclick="event.stopPropagation(); supervisorModule.archivarLiquidacionIndividual('${c.id || c.numeroCarton}', '${username}')" style="background: linear-gradient(135deg, #10b981, #059669); border: none; color: #ffffff; padding: 0.3rem 0.85rem; border-radius: 6px; font-size: 0.75rem; font-weight: 700; cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 6px rgba(16, 185, 129, 0.3); display: inline-flex; align-items: center; gap: 0.3rem;" title="Cerrar y archivar esta liquidación">
           📁 Cerrar y archivar
         </button>`;

    const transIdClean = String(c.id || `trans_${c.numeroCarton}_${index}`).replace(/[^a-zA-Z0-9_-]/g, '_');

    return `
      <div id="card-liq-${transIdClean}" style="padding: 1.15rem; background: #0f172a; border: 1.5px solid ${catBorder}; border-radius: 14px; display: flex; flex-direction: column; gap: 0.85rem; width: 100%; box-sizing: border-box; flex-shrink: 0 !important; min-height: fit-content !important; overflow: visible !important; position: relative; box-shadow: 0 6px 12px -2px rgba(0, 0, 0, 0.4);">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap;">
          <div>
            <strong style="color: #ffffff; font-size: 1.05rem; font-weight: 800; display: block; word-break: break-word;">${clientName}</strong>
            <div style="font-size: 0.82rem; color: #94a3b8; margin-top: 0.25rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
              <span>🆔 C.C. ${cedStr || 'N/A'}</span>
              <span>•</span>
              <span style="color: #cbd5e1; font-weight: 700;">Cartón #${numeroCarton}</span>${newCartonNumberBadge}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            ${attendedStatusPill}
            <span style="padding: 0.35rem 0.85rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 800; background: ${catBorder}; color: #ffffff; display: inline-flex; align-items: center; gap: 0.35rem; box-shadow: 0 2px 4px rgba(0,0,0,0.3); white-space: nowrap;">
              ${catIcon} ${catLabel}
            </span>
          </div>
        </div>

        ${financialDetailsHtml}

        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.76rem; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.55rem; gap: 0.5rem; flex-wrap: wrap;">
          <span style="color: ${catColor}; font-weight: 600; display: flex; align-items: center; gap: 0.35rem;">ℹ️ ${catExpl}</span>
          <span style="white-space: nowrap; color: #e2e8f0; font-weight: 600;">⏰ Liquidado: ${timeExactStr} &bull; ⏳ Vence: ${fechaVencStr}</span>
        </div>
      </div>
    `;
  },

  closeLiquidatedCardsModal() {
    const overlay = document.getElementById('modal-liquidated-cards');
    if (overlay) {
      overlay.classList.remove('active');
      overlay.style.display = 'none';
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
    }
  },


  // 3. POPULATE MODAL: RECAUDO HOY (RANKING)
  async populateKpiCollectedModal() {
    const container = document.getElementById('modal-collected-ranking-container');
    if (!container) return;

    container.innerHTML = '';
    const routes = await window.BulaPayDB.getRoutes();

    // Calcular el recaudo real de hoy agregando transacciones
    const routesWithCollected = await Promise.all(routes.map(async (route) => {
      const collectedToday = await this.getAgentRecaudoHoyReal(route.agentUsername, route.id);
      return { ...route, collectedToday };
    }));

    // Ordenar de mayor a menor recaudo real de hoy
    const sortedRoutes = routesWithCollected.sort((a, b) => Number(b.collectedToday) - Number(a.collectedToday));

    // Encontrar recaudo máximo para normalizar barra al 100%
    const maxCollected = sortedRoutes[0] ? Number(sortedRoutes[0].collectedToday) : 1;

    sortedRoutes.forEach((route, index) => {
      const percentage = maxCollected > 0 ? Math.round((Number(route.collectedToday) / maxCollected) * 100) : 0;
      const rank = index + 1;
      const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '🏃';

      const wrapper = document.createElement('div');
      wrapper.className = 'ranking-bar-wrapper';

      wrapper.innerHTML = `
        <div class="ranking-bar-info">
          <span>${medal} <strong>#${rank} ${route.name}</strong> (${route.agentName})</span>
          <span style="color: var(--color-verde); font-weight: 700;">$${Number(route.collectedToday).toLocaleString('es-CO')}</span>
        </div>
        <div class="ranking-bar-container">
          <div class="ranking-bar-fill" id="rank-bar-${route.id}"></div>
        </div>
      `;

      container.appendChild(wrapper);

      // Animar barra
      setTimeout(() => {
        const bar = document.getElementById(`rank-bar-${route.id}`);
        if (bar) bar.style.width = `${percentage}%`;
      }, 100);
    });
  },

  // 4. POPULATE MODAL: PROGRESO DE COBROS (AUDITORÍA CLIENTES MOROSOS)
  async populateKpiProgressModal() {
    const routeSelect = document.getElementById('modal-audit-route-filter');
    const dateInput = document.getElementById('modal-audit-date-filter');
    const clientsList = document.getElementById('modal-audit-clients-list');
    const ledgerContainer = document.getElementById('modal-audit-ledger-container');

    if (!routeSelect || !clientsList) return;

    if (ledgerContainer) ledgerContainer.style.display = 'none';

    // Establecer fecha por defecto (hoy)
    if (dateInput) {
      dateInput.value = new Date().toISOString().split('T')[0];
    }

    routeSelect.innerHTML = `<option value="Todos">Todas las Rutas</option>`;
    const routes = await window.BulaPayDB.getRoutes();
    routes.forEach(r => {
      routeSelect.innerHTML += `<option value="${r.id}">${r.name}</option>`;
    });

    await this.filterAuditClients();
  },

  // METRICAS DE AUDITORIA FINANCIERA (HISTORICO Y DIARIO)
  async calculateAuditMetrics(selectedRouteId, selectedDate) {
    const routes = await window.BulaPayDB.getRoutes();
    const payments = await window.BulaPayDB.getPayments();
    const clients = await window.BulaPayDB.getClients();

    const routeIds = selectedRouteId === 'Todos' 
      ? routes.map(r => r.id) 
      : [selectedRouteId];

    // Clientes que pertenecen a las rutas seleccionadas
    const routeClients = clients.filter(c => c.routeId && routeIds.includes(c.routeId));

    let capitalEsperado = 0;
    let totalRecaudado = 0;
    const unpaidClients = [];

    // Calcular ventana de 24 horas: de 6 AM del día seleccionado a 6 AM del día siguiente
    const startRange = new Date(selectedDate + 'T06:00:00');
    const endRange = new Date(startRange);
    endRange.setDate(endRange.getDate() + 1);

    for (const client of routeClients) {
      // Calcular abonos del cliente condicionados estrictamente al cartón o ruta de este cliente
      const clientCartonId = String(client.carton_id || client.id || '').trim().toLowerCase();
      const clientPayments = payments.filter(p => {
        const pCed = String(p.clientCedula || p.client_cedula || p.cedula || '').trim();
        if (pCed !== String(client.cedula).trim()) return false;
        const pCartonId = p.carton_id ? String(p.carton_id).trim().toLowerCase() : '';
        if (pCartonId && clientCartonId) {
          return pCartonId === clientCartonId;
        }
        const pRoute = String(p.routeId || p.route_id || '').trim().toLowerCase();
        if (pRoute) {
          return routeIds.map(x => String(x).toLowerCase()).includes(pRoute);
        }
        return true;
      });

      // Pagos realizados dentro del rango de 6 AM a 6 AM o en la fecha local seleccionada (excluyendo Pagos Migrados)
      const paymentsOnDate = clientPayments.filter(p => {
        if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p, routes)) return false;
        const pId = String(p.id || '');
        if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return false;
        const pStatus = String(p.status || '').trim();
        if (pStatus === 'Pendiente' || pStatus === 'Liquidado_Mora') return false;

        const pDate = p.created_at ? new Date(p.created_at) : new Date(p.date + 'T12:00:00');
        const inWindow = pDate >= startRange && pDate < endRange;
        const pLocalDate = p.created_at
          ? this.getLocalDateString(new Date(p.created_at))
          : String(p.date || '').split('T')[0];
        return inWindow || pLocalDate === selectedDate || String(p.date || '').split('T')[0] === selectedDate;
      });

      const validPaymentsOnDate = paymentsOnDate.filter(p => {
        const pType = String(p.payment_type || p.type || '').trim();
        const isRenovOrLiq = pType === 'Renovacion' || pType.toLowerCase() === 'renovacion' || Number(p.installmentNumber) === 999 || p.liquidado === true || String(p.id || '').startsWith('pay_renov_');
        if (isRenovOrLiq) return Number(p.amount || 0) > 0;
        return p.status !== 'No Pago' && Number(p.amount || 0) > 0;
      });
      const amountPaidOnDate = validPaymentsOnDate.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      totalRecaudado += amountPaidOnDate;

      // Pagos creados antes del inicio de la ventana
      const paymentsBefore = clientPayments.filter(p => {
        const pDate = p.created_at ? new Date(p.created_at) : new Date(p.date + 'T12:00:00');
        return pDate < startRange;
      });
      const totalPaidBefore = paymentsBefore.reduce((sum, p) => sum + Number(p.amount || 0), 0);

      // Si ya estaba saldado antes de la fecha seleccionada, no se esperaba cuota
      if (totalPaidBefore >= Number(client.totalDebt)) {
        continue;
      }

      // Regla Gota a Gota: En el día de creación del cartón (Día 0), las cuotas esperadas son 0
      const isDayZeroOnSelectedDate = window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function'
        ? window.BulaPayDB.isCartonCreatedOnDate(client, selectedDate)
        : false;
      if (isDayZeroOnSelectedDate) {
        continue;
      }

      const expectedAmount = Number(client.installmentAmount);
      capitalEsperado += expectedAmount;

      // Si no pagó ese día o registró "No Pago"
      const hasNoPagoStatus = paymentsOnDate.some(p => p.status === 'No Pago');
      if (amountPaidOnDate === 0 || hasNoPagoStatus) {
        unpaidClients.push({
          ...client,
          dueToday: expectedAmount
        });
      }
    }

    const deficit = Math.max(0, capitalEsperado - totalRecaudado);

    return {
      capitalEsperado,
      totalRecaudado,
      deficit,
      unpaidClients
    };
  },

  async filterAuditClients() {
    const routeSelect = document.getElementById('modal-audit-route-filter');
    const dateInput = document.getElementById('modal-audit-date-filter');
    const clientsList = document.getElementById('modal-audit-clients-list');
    const ledgerContainer = document.getElementById('modal-audit-ledger-container');
    
    if (!routeSelect || !dateInput || !clientsList) return;

    const selectedRouteId = routeSelect.value;
    const selectedDate = dateInput.value || this.getLocalDateString();

    if (ledgerContainer) ledgerContainer.style.display = 'none';
    const paymentsContainer = document.getElementById('modal-audit-payments-container');
    if (paymentsContainer) paymentsContainer.style.display = 'block';

    // Calcular métricas
    const metrics = await this.calculateAuditMetrics(selectedRouteId, selectedDate);
    const allUsers = await this.getCachedUsers();
    const clients = await window.BulaPayDB.getClients();

    // Actualizar KPIs del modal
    const expectedEl = document.getElementById('modal-audit-kpi-expected');
    const collectedEl = document.getElementById('modal-audit-kpi-collected');
    const deficitEl = document.getElementById('modal-audit-kpi-deficit');

    if (expectedEl) expectedEl.textContent = `$${metrics.capitalEsperado.toLocaleString('es-CO')}`;
    if (collectedEl) collectedEl.textContent = `$${metrics.totalRecaudado.toLocaleString('es-CO')}`;
    if (deficitEl) deficitEl.textContent = `$${metrics.deficit.toLocaleString('es-CO')}`;

    // Renderizar clientes que NO pagaron
    clientsList.innerHTML = '';
    if (metrics.unpaidClients.length === 0) {
      clientsList.innerHTML = `<div style="color: var(--text-secondary); font-size: 0.8rem; text-align: center; padding: 1rem;">No hay registros de déficit para esta fecha.</div>`;
    } else {
      metrics.unpaidClients.forEach(client => {
        const associatedAgent = allUsers.find(u => u.username === client.agent_id);
        const agentNameLabel = associatedAgent ? associatedAgent.name : 'No asignado';

        const item = document.createElement('div');
        item.style.padding = '0.5rem 0.75rem';
        item.style.background = 'rgba(239, 68, 68, 0.02)';
        item.style.border = '1px solid rgba(239, 68, 68, 0.15)';
        item.style.borderRadius = '6px';
        item.style.cursor = 'pointer';
        item.style.display = 'flex';
        item.style.justifyContent = 'space-between';
        item.style.alignItems = 'center';
        item.style.fontSize = '0.8rem';
        item.style.transition = 'var(--transition-smooth)';

        item.innerHTML = `
          <div>
            <strong style="color: var(--color-rojo);">${client.name}</strong>
            <div style="font-size: 0.7rem; color: var(--text-secondary);">Deuda Pendiente: $${Number(client.outstanding).toLocaleString('es-CO')} | Agente: ${agentNameLabel}</div>
          </div>
          <span style="font-size: 0.75rem; color: var(--color-rojo); font-weight: 600;">Cuota: $${Number(client.dueToday).toLocaleString('es-CO')}</span>
        `;

        item.addEventListener('mouseenter', () => {
          item.style.borderColor = 'var(--color-rojo)';
          item.style.backgroundColor = 'rgba(239, 68, 68, 0.05)';
        });
        item.addEventListener('mouseleave', () => {
          item.style.borderColor = 'rgba(239, 68, 68, 0.15)';
          item.style.backgroundColor = 'rgba(239, 68, 68, 0.02)';
        });

        item.addEventListener('click', () => this.showAuditClientLedger(client.cedula));
        clientsList.appendChild(item);
      });
    }

    // Renderizar movimientos del día seleccionado (ventana de 6 AM a 6 AM)
    const paymentsList = document.getElementById('modal-audit-payments-list');
    if (paymentsList) {
      paymentsList.innerHTML = '';
      
      const startRange = new Date(selectedDate + 'T06:00:00');
      const endRange = new Date(startRange);
      endRange.setDate(endRange.getDate() + 1);

      const allPayments = await window.BulaPayDB.getPayments();
      const routePayments = allPayments.filter(p => {
        if (selectedRouteId !== 'Todos') {
          const client = clients.find(c => c.cedula === p.clientCedula);
          if (!client || client.routeId !== selectedRouteId) return false;
        }
        const pDate = p.created_at ? new Date(p.created_at) : new Date(p.date + 'T12:00:00');
        return pDate >= startRange && pDate < endRange;
      });

      if (routePayments.length === 0) {
        paymentsList.innerHTML = `<div style="color: var(--text-secondary); font-size: 0.8rem; text-align: center; padding: 2rem;">No se registraron cobros en esta fecha.</div>`;
      } else {
        routePayments.forEach(pay => {
          const client = clients.find(c => c.cedula === pay.clientCedula);
          const clientName = client ? client.name : `Cédula: ${pay.clientCedula}`;
          
          const payItem = document.createElement('div');
          payItem.style.padding = '0.5rem 0.75rem';
          payItem.style.background = 'rgba(16, 185, 129, 0.02)';
          payItem.style.border = '1px solid rgba(16, 185, 129, 0.15)';
          payItem.style.borderRadius = '6px';
          payItem.style.display = 'flex';
          payItem.style.justifyContent = 'space-between';
          payItem.style.alignItems = 'center';
          payItem.style.fontSize = '0.8rem';

          let timeLabel = '';
          if (pay.created_at) {
            const timeObj = new Date(pay.created_at);
            timeLabel = timeObj.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
          } else {
            timeLabel = 'Pago registrado';
          }

          payItem.innerHTML = `
            <div>
              <strong style="color: var(--color-verde);">${clientName}</strong>
              <div style="font-size: 0.7rem; color: var(--text-secondary);">Agente: ${pay.agentName || 'N/A'} | Hora: ${timeLabel}</div>
            </div>
            <span style="font-size: 0.75rem; color: var(--color-verde); font-weight: 600;">$${Number(pay.amount).toLocaleString('es-CO')}</span>
          `;
          paymentsList.appendChild(payItem);
        });
      }
    }
  },

  async showAuditClientLedger(cedula) {
    const ledgerContainer = document.getElementById('modal-audit-ledger-container');
    const nameEl = document.getElementById('modal-audit-client-name');
    const metaEl = document.getElementById('modal-audit-client-meta');
    const gridEl = document.getElementById('modal-audit-ledger-grid');

    if (!ledgerContainer || !gridEl) return;

    const client = await window.BulaPayDB.getClientByCedula(cedula);
    if (!client) return;

    const allUsers = await this.getCachedUsers();
    const associatedAgent = allUsers.find(u => u.username === client.agent_id);
    const agentNameLabel = associatedAgent ? associatedAgent.name : 'No asignado';

    nameEl.textContent = client.name;
    metaEl.textContent = `Cédula: ${client.cedula} | Agente: ${agentNameLabel} | Saldo Pendiente: $${Number(client.outstanding).toLocaleString('es-CO')} / $${Number(client.totalDebt).toLocaleString('es-CO')}`;

    const activeCartonIdStr = String(
      client.carton_id ||
      client.cartonId ||
      client.credit_id ||
      (client.id && String(client.id).trim() !== String(client.cedula || cedula).trim() ? client.id : '') ||
      ''
    ).trim();

    const rawPayments = await window.BulaPayDB.getPaymentsByClient(cedula, activeCartonIdStr || null);
    const payments = (rawPayments || []).filter(p => {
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
      const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim();
      if (activeCartonIdStr) {
        return pCartonId && pCartonId.toLowerCase() === activeCartonIdStr.toLowerCase();
      }
      return true;
    });

    gridEl.innerHTML = '';
    const totalSlots = Number(client.installmentsCount || client.installments_count || 30);
    const valorCuota = Number(client.installmentAmount || client.installment_amount || 0);

    const baseMonto = (client.totalDebt && Number(client.totalDebt) > 0)
      ? Number(client.totalDebt)
      : (client.monto_prestado && Number(client.monto_prestado) > 0
          ? Number(client.monto_prestado)
          : (totalSlots * valorCuota));
    const saldoPendiente = Math.max(0, Number(client.outstanding ?? 0));
    const montoRecaudadoCalculado = Math.max(0, baseMonto - saldoPendiente);
    const paidCuotasByBalance = (valorCuota > 0) ? Math.floor(montoRecaudadoCalculado / valorCuota) : 0;

    for (let i = 1; i <= totalSlots; i++) {
      const payment = payments.find(p => Number(p.installmentNumber) === i);
      const hasPaid = (i <= paidCuotasByBalance) || !!payment;

      const slotCard = document.createElement('div');
      slotCard.className = 'ledger-slot-card'; // Reusar clases
      slotCard.style.padding = '0.5rem';
      slotCard.style.fontSize = '0.7rem';
      slotCard.style.minHeight = '70px';

      if (hasPaid) {
        const isAbonado = payment && payment.status === 'Abonado';
        const isNoPago = payment && payment.status === 'No Pago';
        
        if (isNoPago) {
          slotCard.classList.add('nopago');
          slotCard.style.borderColor = 'rgba(239, 68, 68, 0.3)';
          slotCard.style.backgroundColor = 'rgba(239, 68, 68, 0.08)';
        } else {
          slotCard.classList.add(isAbonado ? 'abonado' : 'paid');
        }
        
        const isMigratedSlot = Boolean(payment && window.BulaPayDB?.isMigratedPayment?.(payment));
        const displayAmt = (payment && Number(payment.amount) > 0) ? Number(payment.amount) : (client.installmentAmount || valorCuota);
        const displayDateStr = payment?.date || 'Pagado';

        slotCard.innerHTML = `
          <span class="slot-num" style="font-size: 0.55rem;">CUOTA ${i}</span>
          <span class="slot-amount" style="font-size: 0.75rem;">$${Number(displayAmt).toLocaleString('es-CO')}</span>
          <span class="slot-date" style="font-size: 0.5rem; display:block;">${displayDateStr}</span>
          ${isMigratedSlot ? '<span class="migrated-payment-tag">[Pago Migrado]</span>' : ''}
          <div class="slot-stamp" style="font-size: 0.75rem; bottom:2px; right:4px;">${isNoPago ? '🔴' : (isMigratedSlot ? '📦' : (isAbonado ? '🟡' : '🟢'))}</div>
        `;
        if (payment) {
          slotCard.addEventListener('click', () => {
            window.showBulaPayReceipt(payment, client);
          });
        }
      } else {
        slotCard.innerHTML = `
          <span class="slot-num" style="font-size: 0.55rem;">CUOTA ${i}</span>
          <span class="slot-amount" style="color: var(--text-muted); font-size: 0.7rem;">$${Number(client.installmentAmount || valorCuota).toLocaleString('es-CO')}</span>
          <span class="slot-empty-text" style="font-size: 0.55rem;">Pendiente</span>
        `;
        slotCard.style.borderColor = 'rgba(239, 68, 68, 0.2)';
        slotCard.style.backgroundColor = 'rgba(239, 68, 68, 0.02)';
      }

      gridEl.appendChild(slotCard);
    }

    const paymentsContainer = document.getElementById('modal-audit-payments-container');
    if (paymentsContainer) paymentsContainer.style.display = 'none';

    ledgerContainer.style.display = 'block';
  },

  // 5. INICIALIZAR FILTRO DE MAPA
  async initMapRouteFilter() {
    const filter = document.getElementById('map-route-filter');
    if (!filter) return;

    const filterSeq = ++this._mapRouteFilterSeq;
    const rawRoutes = await window.BulaPayDB.getRoutes();
    if (filterSeq !== this._mapRouteFilterSeq) return;

    const routes = this.dedupeRoutesById(rawRoutes);
    const optionsHtml = [`<option value="Todos">Todas las Rutas</option>`];
    routes.forEach(r => {
      optionsHtml.push(`<option value="${r.id}">${r.name}</option>`);
    });
    filter.innerHTML = optionsHtml.join('');
  },

  initGpsMap() {
    const mapContainer = document.getElementById('live-gps-map');
    if (!mapContainer || typeof L === 'undefined') return;

    if (this.mapInstance) {
      try {
        this.mapInstance.remove();
      } catch (e) {
        console.warn("Error al remover instancia previa del mapa:", e);
      }
      this.mapInstance = null;
    }

    this.mapMarkers = {};

    // Centrado por defecto en La Guajira, Colombia
    this.mapInstance = L.map('live-gps-map').setView([11.5444, -72.9069], 9);

    // Tile server público y gratuito OpenStreetMap
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(this.mapInstance);

    setTimeout(() => {
      if (this.mapInstance) {
        this.mapInstance.invalidateSize();
      }
    }, 400);

    this.updateMapMarkers();
  },

  async updateMapMarkers() {
    if (!this.mapInstance) return;

    const filter = document.getElementById('map-route-filter');
    const selectedRouteId = filter ? filter.value : 'Todos';

    const routes = await window.BulaPayDB.getRoutes();
    const allUsers = await window.BulaPayDB.getUsers();

    let activeRoutes = routes;
    if (selectedRouteId !== 'Todos') {
      activeRoutes = routes.filter(r => r.id === selectedRouteId);
    }

    const activeRouteIds = new Set(activeRoutes.map(r => r.id));
    const seenMapAgents = new Set();
    const agents = (allUsers || []).filter(u => {
      if (!u) return false;
      const isAgent = u.role === 'Agente de Ruta' || u.role === 'agent';
      const uRoute = u.routeId || u.route_id || null;
      const uKey = String(u.username || '').trim().toLowerCase();
      if (!isAgent || !uRoute || !activeRouteIds.has(uRoute) || !uKey || seenMapAgents.has(uKey)) return false;
      seenMapAgents.add(uKey);
      return true;
    });

    const markerGroup = [];

    // Limpiar marcadores antiguos que no correspondan
    const currentAgentUsernames = new Set(agents.map(a => a.username));
    for (const username in this.mapMarkers) {
      if (!currentAgentUsernames.has(username)) {
        this.mapInstance.removeLayer(this.mapMarkers[username]);
        delete this.mapMarkers[username];
      }
    }

    agents.forEach(agent => {
      if (!agent.last_lat || !agent.last_lng) return;

      const lat = Number(agent.last_lat);
      const lng = Number(agent.last_lng);
      
      const routeName = routes.find(r => r.id === agent.routeId)?.name || 'Ruta';
      const timeStr = agent.last_location_time 
        ? new Date(agent.last_location_time).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
        : 'N/A';

      const markerColor = this.getAgentColor(agent.username);
      const popupContent = `
        <div style="font-family: var(--font-sans); font-size: 0.8rem; color: #000; min-width: 150px;">
          <strong style="color: ${markerColor}; font-size: 0.85rem;">👤 ${agent.name}</strong><br>
          <span style="color: #4b5563; font-weight: 600;">Ruta: ${routeName}</span><br>
          <span style="color: #6b7280; font-size: 0.75rem;">Último reporte: ${timeStr}</span>
        </div>
      `;

      // Crear divIcon personalizado para soportar múltiples agentes visualmente con colores y nombres
      const customIcon = L.divIcon({
        className: 'custom-agent-marker',
        html: `
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center;">
            <div style="background-color: ${markerColor}; color: white; padding: 4px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: bold; white-space: nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.3); border: 2px solid white; display: flex; align-items: center; gap: 4px;">
              👤 ${agent.name}
            </div>
            <div style="width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 6px solid ${markerColor}; margin-top: -1px;"></div>
          </div>
        `,
        iconSize: [120, 40],
        iconAnchor: [60, 40]
      });

      if (this.mapMarkers[agent.username]) {
        this.mapMarkers[agent.username].setLatLng([lat, lng]);
        this.mapMarkers[agent.username].setIcon(customIcon);
        this.mapMarkers[agent.username].getPopup().setContent(popupContent);
      } else {
        const marker = L.marker([lat, lng], { icon: customIcon }).addTo(this.mapInstance);
        marker.bindPopup(popupContent);
        this.mapMarkers[agent.username] = marker;
      }

      markerGroup.push([lat, lng]);
    });

    if (markerGroup.length > 0) {
      const mapEl = document.getElementById('live-gps-map');
      if (mapEl && mapEl.offsetWidth > 0 && mapEl.offsetHeight > 0) {
        this.mapInstance.fitBounds(markerGroup, { padding: [50, 50], maxZoom: 14 });
      }
    }

    // Actualizar dinámicamente el Panel Inferior de Agentes
    const panel = document.getElementById('supervisor-agents-panel');
    const list = document.getElementById('supervisor-agents-list');
    
    if (panel && list) {
      if (agents.length === 0) {
        panel.style.display = 'none';
        list.innerHTML = '';
      } else {
        panel.style.display = 'block';
        list.innerHTML = '';
        agents.forEach(agent => {
          const isOnline = agent.last_location_time && (new Date() - new Date(agent.last_location_time) < 3 * 60 * 1000);
          const statusText = isOnline ? '🟢 En línea' : '🔴 Desconectado';
          const statusColor = isOnline ? 'var(--color-verde)' : 'var(--color-rojo)';
          const statusBg = isOnline ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)';
          const agentColor = this.getAgentColor(agent.username);
          
          const cardHtml = `
            <div class="card" style="padding: 1rem; border: 1px solid var(--border-color); background-color: var(--bg-primary); border-radius: 10px; display: flex; flex-direction: column; gap: 0.5rem; border-left: 4px solid ${agentColor}; transition: transform 0.2s, box-shadow 0.2s;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <h5 style="margin: 0; font-size: 0.9rem; color: var(--text-primary); font-weight: 600;">${agent.name}</h5>
                <span style="font-size: 0.7rem; font-weight: 700; padding: 0.2rem 0.5rem; border-radius: 12px; background-color: ${statusBg}; color: ${statusColor}; border: 1px solid ${isOnline ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'};">
                  ${statusText}
                </span>
              </div>
              <p style="margin: 0; font-size: 0.75rem; color: var(--text-secondary);">
                Ruta: ${routes.find(r => r.id === agent.routeId)?.name || 'Sin Ruta'}
              </p>
              <p style="margin: 0; font-size: 0.7rem; color: var(--text-muted);">
                Último reporte: ${agent.last_location_time ? new Date(agent.last_location_time).toLocaleTimeString('es-CO') : 'Nunca'}
              </p>
              <button type="button" class="btn btn-secondary" onclick="supervisorModule.centerMapOnAgent('${agent.username}', ${agent.last_lat}, ${agent.last_lng})" 
                      style="padding: 0.4rem; font-size: 0.75rem; margin-top: 0.5rem; width: 100%; border-color: rgba(255,255,255,0.1); cursor: pointer;" 
                      ${(!agent.last_lat || !agent.last_lng) ? 'disabled' : ''}>
                📍 Centrar Mapa
              </button>
            </div>
          `;
          list.innerHTML += cardHtml;
        });
      }
    }
  },

  centerMapOnRoute() {
    if (this.mapInstance) {
      this.mapInstance.invalidateSize();
    }
    this.updateMapMarkers();
  },

  getAgentColor(username) {
    let hash = 0;
    for (let i = 0; i < username.length; i++) {
      hash = username.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#14b8a6', '#f43f5e'];
    const index = Math.abs(hash) % colors.length;
    return colors[index];
  },

  centerMapOnAgent(username, lat, lng) {
    if (!lat || !lng) return;
    const collapsible = document.getElementById('supervisor-map-collapsible');
    const wasHidden = collapsible && collapsible.style.display === 'none';
    if (wasHidden) {
      this.setSupervisorMapVisible(true);
    }
    if (!this.mapInstance) return;

    const focusView = () => {
      if (!this.mapInstance) return;
      this.mapInstance.invalidateSize(true);
      this.mapInstance.setView([lat, lng], 15);
      if (this.mapMarkers[username]) {
        this.mapMarkers[username].openPopup();
      }
    };

    if (wasHidden) {
      setTimeout(focusView, 220);
    } else {
      focusView();
    }
  },

  // 6. FEED EN VIVO REAL DE MOVIMIENTOS (Préstamos, Renovaciones, Recaudos y Pagos Masivos)
  scheduleLiveFeedRefresh(forceRefresh = true) {
    if (this._liveFeedDebounceTimer) {
      clearTimeout(this._liveFeedDebounceTimer);
    }
    this._liveFeedDebounceTimer = setTimeout(async () => {
      this._liveFeedDebounceTimer = null;
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache('payments_');
        window.BulaPayDB.invalidateCache('cartones_');
        window.BulaPayDB.invalidateCache('clients_');
      }
      await this.renderLiveFeed(forceRefresh).catch(() => {});
      await this.renderDashboard().catch(() => {});
    }, 280);
  },

  async renderLiveFeed(forceRefresh = false, syncDashboardOnChange = false) {
    const feedContent = document.getElementById('live-feed-content');
    const feedTime = document.getElementById('live-feed-time');
    if (!feedContent) return;

    if (this._isRenderingLiveFeed) return;
    this._isRenderingLiveFeed = true;

    try {
      const shiftWindowFeed = window.BulaPayDB.getRouteOperationalShiftWindowSync();
      this._lastOperationalShiftDate = shiftWindowFeed.shiftDateStr;

      if (forceRefresh && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache('payments_');
        window.BulaPayDB.invalidateCache('cartones_');
      }

      const [payments, cartones, clients, routes, allUsers] = await Promise.all([
        window.BulaPayDB.getPayments(forceRefresh),
        typeof window.BulaPayDB.getCartones === 'function' ? window.BulaPayDB.getCartones(forceRefresh) : Promise.resolve([]),
        window.BulaPayDB.getClients(),
        window.BulaPayDB.getRoutes(forceRefresh),
        this.getCachedUsers(forceRefresh)
      ]);

      // Mapas auxiliares sin filtros rígidos para resolver siempre agente, cliente y ruta reales
      const userByKey = new Map();
      (allUsers || []).forEach(u => {
        if (!u) return;
        [u.username, u.id, u.name].forEach(k => {
          const clean = k ? String(k).trim().toLowerCase() : '';
          if (clean && !userByKey.has(clean)) userByKey.set(clean, u);
        });
      });

      const routeById = new Map();
      (routes || []).forEach(r => {
        if (r && r.id) routeById.set(String(r.id).trim().toLowerCase(), r);
      });

      const clientByCedula = new Map();
      (clients || []).forEach(c => {
        if (c && c.cedula) clientByCedula.set(String(c.cedula).trim(), c);
      });

      const getTimestampMs = (rec, fallbackFields = ['created_at', 'fecha_apertura', 'fecha_pago', 'fecha']) => {
        if (!rec) return 0;
        for (const f of fallbackFields) {
          const val = rec[f];
          if (!val) continue;
          const d = new Date(val);
          if (!isNaN(d.getTime())) return d.getTime();
        }
        return 0;
      };

      // Filtra los pagos del ciclo operativo actual (6:00 AM a 5:59 AM)
      const paymentsToday = (payments || [])
        .filter(p => {
          if (!p) return false;
          const pId = String(p.id || '');
          const pStatusLow = String(p.status || '').trim().toLowerCase();
          if (pId.startsWith('pay_init_') || pId.startsWith('pend_') || pStatusLow === 'pendiente') return false;
          if (window.BulaPayDB && typeof window.BulaPayDB.isRecordInOperationalShift === 'function') {
            return window.BulaPayDB.isRecordInOperationalShift(p, shiftWindowFeed, false);
          }
          const ms = getTimestampMs(p, ['created_at', 'fecha_pago', 'fecha']);
          if (ms > 0) {
            return ms >= shiftWindowFeed.shiftStart.getTime() && ms < shiftWindowFeed.shiftEnd.getTime();
          }
          return String(p.date || '').split('T')[0] === shiftWindowFeed.shiftDateStr;
        })
        .sort((a, b) => getTimestampMs(a) - getTimestampMs(b));

      // Filtra préstamos y renovaciones creados en el ciclo operativo actual
      const cartonesToday = (cartones || [])
        .filter(c => {
          if (!c) return false;
          if (window.BulaPayDB && typeof window.BulaPayDB.isRecordInOperationalShift === 'function') {
            return window.BulaPayDB.isRecordInOperationalShift(c, shiftWindowFeed, false);
          }
          const ms = getTimestampMs(c, ['created_at', 'fecha_apertura']);
          return ms >= shiftWindowFeed.shiftStart.getTime() && ms < shiftWindowFeed.shiftEnd.getTime();
        })
        .sort((a, b) => getTimestampMs(a, ['created_at', 'fecha_apertura']) - getTimestampMs(b, ['created_at', 'fecha_apertura']));

      // Complementar nombres de clientes liquidados/no activos desde Supabase para evitar "Cliente (cédula)"
      const missingCedulas = new Set();
      paymentsToday.forEach(p => {
        const ced = String(p.clientCedula || '').trim();
        if (ced && !clientByCedula.has(ced)) missingCedulas.add(ced);
      });
      cartonesToday.forEach(c => {
        const ced = String(c.cliente_id || '').trim();
        if (ced && !clientByCedula.has(ced)) missingCedulas.add(ced);
      });
      if (missingCedulas.size > 0 && typeof window.BulaPayDB.initSupabase === 'function') {
        try {
          const supabase = await window.BulaPayDB.initSupabase();
          if (supabase) {
            const { data: extraClients } = await supabase
              .from('clients')
              .select('cedula, name, routeId, agent_id')
              .in('cedula', Array.from(missingCedulas));
            (extraClients || []).forEach(ec => {
              if (ec && ec.cedula) clientByCedula.set(String(ec.cedula).trim(), ec);
            });
          }
        } catch (_) {}
      }

      const resolveAgentName = (rawAgentId, rawAgentName, resolvedRouteId) => {
        const candidates = [rawAgentId, rawAgentName].filter(Boolean).map(v => String(v).trim());
        for (const cand of candidates) {
          const found = userByKey.get(cand.toLowerCase());
          if (found && found.name) return found.name;
        }
        if (rawAgentName && String(rawAgentName).trim().toLowerCase() !== 'sistema') {
          return String(rawAgentName).trim();
        }
        if (resolvedRouteId) {
          const rt = routeById.get(String(resolvedRouteId).trim().toLowerCase());
          if (rt && rt.agentName) return String(rt.agentName).split(',')[0].trim();
        }
        return candidates[0] || 'Agente';
      };

      const resolveRouteName = (rawRouteId, cedula, rawAgentId, rawAgentName) => {
        const client = cedula ? clientByCedula.get(String(cedula).trim()) : null;
        const agentObj = [rawAgentId, rawAgentName]
          .filter(Boolean)
          .map(v => userByKey.get(String(v).trim().toLowerCase()))
          .find(Boolean);

        const candidateRouteIds = [
          rawRouteId,
          client && (client.routeId || client.route_id),
          agentObj && (agentObj.routeId || agentObj.route_id)
        ].filter(Boolean);

        for (const rId of candidateRouteIds) {
          const rt = routeById.get(String(rId).trim().toLowerCase());
          if (rt && rt.name) return rt.name;
        }
        return 'Ruta Desconocida';
      };

      const resolveClientName = (cedula, cartonObj = null) => {
        const cedStr = String(cedula || '').trim();
        const client = cedStr ? clientByCedula.get(cedStr) : null;
        if (client && (client.name || client.nombre)) return client.name || client.nombre;
        if (cartonObj && (cartonObj.nombre_cliente || cartonObj.name)) return cartonObj.nombre_cliente || cartonObj.name;
        return cedStr ? `Cliente (${cedStr})` : 'Cliente';
      };

      const isRenovPayment = (p) => p.payment_type === 'Renovacion' || String(p.status || '').toLowerCase().includes('renov');
      const isMassPayment = (p) => {
        if (!p || isRenovPayment(p) || p.status === 'No Pago' || Number(p.amount || 0) <= 0) return false;
        const pStatus = String(p.status || '').toLowerCase();
        const pType = String(p.payment_type || p.type || '').toLowerCase();
        const pNotes = String(p.notes || p.nota || '').toLowerCase();
        return p.is_mass_payment === true || p.is_mass_payment === 'true' ||
               pStatus.includes('masivo') || pType.includes('masivo') || pNotes.includes('masivo');
      };

      // 1. Agrupar cuotas de un mismo PAGO MASIVO en un solo evento consolidado y construir eventos de pagos
      const MASS_BATCH_GAP_MS = 90 * 1000;
      const feedItems = [];
      const activeMassBatchByKey = new Map();
      const matchedRenewalCartonIds = new Set();

      const renovCartonesToday = cartonesToday.filter(c => {
        const cEstado = String(c.estado || c.status || '').trim().toLowerCase();
        const rollover = Number(c.saldo_anterior || c.rollover_amount || 0);
        return cEstado === 'activo_por_renovacion' || cEstado === 'activo por renovacion' || rollover > 0;
      });

      paymentsToday.forEach(p => {
        const pTime = getTimestampMs(p, ['created_at', 'fecha_pago', 'fecha']);
        if (isMassPayment(p)) {
          const batchKey = [
            String(p.clientCedula || '').trim(),
            String(p.carton_id || '').trim(),
            String(p.agent_id || p.agentName || '').trim().toLowerCase()
          ].join('|');
          const existing = activeMassBatchByKey.get(batchKey);
          const sameBatch = existing && (
            (pTime > 0 && existing.lastTime > 0 && Math.abs(pTime - existing.lastTime) <= MASS_BATCH_GAP_MS) ||
            (pTime === 0 && existing.lastTime === 0 && String(p.date || '') === String(existing.payment.date || ''))
          );

          if (sameBatch) {
            const pKey = p.id ? String(p.id) : `${p.installmentNumber}_${p.amount}_${pTime}`;
            if (!existing.seenIds.has(pKey)) {
              existing.seenIds.add(pKey);
              existing.count += 1;
              existing.totalAmount += Math.round(Number(p.amount || 0));
              if (pTime > existing.lastTime) {
                existing.lastTime = pTime;
                existing.timeMs = pTime;
              }
            }
          } else {
            const pKey = p.id ? String(p.id) : `${p.installmentNumber}_${p.amount}_${pTime}`;
            const batch = {
              kind: 'mass',
              isMassGroup: true,
              payment: p,
              count: 1,
              totalAmount: Math.round(Number(p.amount || 0)),
              lastTime: pTime,
              timeMs: pTime,
              seenIds: new Set([pKey])
            };
            feedItems.push(batch);
            activeMassBatchByKey.set(batchKey, batch);
          }
        } else if (isRenovPayment(p)) {
          const ced = String(p.clientCedula || '').trim();
          const matchedCarton = renovCartonesToday.find(rc => {
            if (!rc || matchedRenewalCartonIds.has(String(rc.id || ''))) return false;
            if (String(rc.cliente_id || '').trim() !== ced) return false;
            const cTime = getTimestampMs(rc, ['created_at', 'fecha_apertura']);
            return pTime === 0 || cTime === 0 || Math.abs(cTime - pTime) <= 3 * 60 * 1000;
          });
          if (matchedCarton && matchedCarton.id) {
            matchedRenewalCartonIds.add(String(matchedCarton.id));
          }
          feedItems.push({
            kind: 'renovacion',
            payment: p,
            carton: matchedCarton || null,
            timeMs: Math.max(pTime, matchedCarton ? getTimestampMs(matchedCarton, ['created_at', 'fecha_apertura']) : 0)
          });
        } else {
          feedItems.push({ kind: 'payment', isMassGroup: false, payment: p, timeMs: pTime });
        }
      });

      // 2. Incorporar PRÉSTAMOS / CRÉDITOS NUEVOS y RENOVACIONES registradas en cartones hoy
      cartonesToday.forEach(c => {
        const cId = String(c.id || '');
        if (cId && matchedRenewalCartonIds.has(cId)) return;
        const cEstado = String(c.estado || c.status || '').trim().toLowerCase();
        const rollover = Number(c.saldo_anterior || c.rollover_amount || 0);
        const isRenovCarton = cEstado === 'activo_por_renovacion' || cEstado === 'activo por renovacion' || rollover > 0;
        const cTime = getTimestampMs(c, ['created_at', 'fecha_apertura']);

        feedItems.push({
          kind: isRenovCarton ? 'renovacion' : 'prestamo',
          carton: c,
          payment: null,
          timeMs: cTime
        });
      });

      if (feedItems.length === 0) {
        const emptyHtml = `<div class="live-feed-log" style="color: #475569; font-style: italic; text-align: center; border-left-color: #94a3b8;">Sin actividad de cobros registrada hoy.</div>`;
        if (this._lastLiveFeedSignature !== 'EMPTY') {
          this._lastLiveFeedSignature = 'EMPTY';
          feedContent.innerHTML = emptyHtml;
        }
        if (feedTime) feedTime.textContent = 'Actualizado hace un momento';
        return;
      }

      // Ordenar cronológicamente del más antiguo al más reciente
      feedItems.sort((a, b) => (a.timeMs || 0) - (b.timeMs || 0));

      const renderedLines = [];
      feedItems.forEach(item => {
        const p = item.payment;
        const c = item.carton;

        let cedula = '';
        let rawRouteId = null;
        let rawAgentId = null;
        let rawAgentName = null;

        if (p) {
          cedula = p.clientCedula || '';
          rawRouteId = p.routeId || p.route_id || (c && (c.route_id || c.routeId)) || null;
          rawAgentId = p.agent_id || p.agentId || (c && c.agent_id) || null;
          rawAgentName = p.agentName || null;
        } else if (c) {
          cedula = c.cliente_id || '';
          rawRouteId = c.route_id || c.routeId || null;
          rawAgentId = c.agent_id || c.agentId || null;
        }

        const clientName = resolveClientName(cedula, c);
        const routeName = resolveRouteName(rawRouteId, cedula, rawAgentId, rawAgentName);
        const agentName = resolveAgentName(rawAgentId, rawAgentName, rawRouteId);

        let text = '';
        let color = '#0f172a';
        let borderLeftColor = '#059669';
        let fontWeight = '600';

        if (item.kind === 'prestamo') {
          const monto = Math.round(Number(c.monto_prestado || c.amount || 0));
          text = '📍 💳 Agente ' + agentName + ' registró un PRÉSTAMO NUEVO de $' + monto.toLocaleString('es-CO') + ' para el Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          color = '#0369a1';
          borderLeftColor = '#0284c7';
          fontWeight = '700';
        } else if (item.kind === 'renovacion') {
          const nuevoMonto = c ? Math.round(Number(c.monto_prestado || c.amount || 0)) : 0;
          const liqMonto = p ? Math.round(Number(p.amount || 0)) : Math.round(Number((c && (c.saldo_anterior || c.rollover_amount)) || 0));
          if (nuevoMonto > 0 && liqMonto > 0) {
            text = '📍 🔄 Agente ' + agentName + ' completó RENOVACIÓN / RETANQUEO por $' + nuevoMonto.toLocaleString('es-CO') + ' (liquidó $' + liqMonto.toLocaleString('es-CO') + ') para el Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          } else if (nuevoMonto > 0) {
            text = '📍 🔄 Agente ' + agentName + ' registró una RENOVACIÓN de crédito por $' + nuevoMonto.toLocaleString('es-CO') + ' para el Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          } else {
            text = '📍 🔄 Agente ' + agentName + ' completó RENOVACIÓN / RETANQUEO: Liquidó $' + liqMonto.toLocaleString('es-CO') + ' del Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          }
          color = '#1d4ed8';
          borderLeftColor = '#2563eb';
          fontWeight = '700';
        } else if (item.isMassGroup) {
          const cuotasLabel = item.count === 1 ? '1 cuota' : `${item.count} cuotas`;
          const isMigratedBatch = Boolean(p && window.BulaPayDB?.isMigratedPayment?.(p));
          if (isMigratedBatch) {
            text = '📦 [Pago Migrado] Agente ' + agentName + ' actualizó ' + cuotasLabel + ' ($' + Number(item.totalAmount).toLocaleString('es-CO') + ', sin sumar a caja) para el Cliente ' + clientName + ' en la ruta ' + routeName + '.';
            color = '#334155';
            borderLeftColor = '#64748b';
            fontWeight = '700';
          } else {
            text = '📍 Agente ' + agentName + ' realizó un pago masivo de ' + cuotasLabel + ' ($' + Number(item.totalAmount).toLocaleString('es-CO') + ') para el Cliente ' + clientName + ' en la ruta ' + routeName + '.';
            color = '#6d28d9';
            borderLeftColor = '#7c3aed';
            fontWeight = '700';
          }
        } else if (p.payment_type === 'Liquidacion' || p.liquidado) {
          text = '📍 ✅ Agente ' + agentName + ' completó LIQUIDACIÓN de crédito ($' + Number(p.amount).toLocaleString('es-CO') + ') para Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          color = '#047857';
          borderLeftColor = '#059669';
          fontWeight = '700';
        } else if (p.status === 'No Pago') {
          text = '📍 Agente ' + agentName + ' reportó NO PAGO del Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          color = '#b91c1c';
          borderLeftColor = '#dc2626';
          fontWeight = '600';
        } else {
          text = '📍 Agente ' + agentName + ' registró un recaudo de $' + Number(p.amount).toLocaleString('es-CO') + ' para el Cliente ' + clientName + ' en la ruta ' + routeName + '.';
          color = p.status === 'Abonado' ? '#b45309' : '#0f172a';
          borderLeftColor = p.status === 'Abonado' ? '#d97706' : '#059669';
          fontWeight = '600';
        }

        renderedLines.push({ text, color, borderLeftColor, fontWeight, timeMs: item.timeMs || 0 });
      });

      const lastLine = renderedLines[renderedLines.length - 1];
      const newSignature = `${renderedLines.length}|${lastLine?.timeMs || 0}|${lastLine?.text || ''}`;
      const changed = newSignature !== this._lastLiveFeedSignature;

      if (changed || feedContent.children.length === 0) {
        this._lastLiveFeedSignature = newSignature;
        feedContent.innerHTML = '';
        renderedLines.forEach(entry => {
          const logEl = document.createElement('div');
          logEl.className = 'live-feed-log';
          logEl.textContent = entry.text;
          logEl.style.color = entry.color;
          logEl.style.borderLeftColor = entry.borderLeftColor;
          logEl.style.fontWeight = entry.fontWeight;
          feedContent.appendChild(logEl);
        });
        feedContent.scrollTop = feedContent.scrollHeight;
      }

      if (feedTime) {
        const lastEventMs = lastLine && lastLine.timeMs > 0 ? lastLine.timeMs : Date.now();
        const eventDate = new Date(lastEventMs);
        let formattedTime = '';
        try {
          formattedTime = eventDate.toLocaleTimeString('es-CO', {
            timeZone: 'America/Bogota',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
          });
        } catch (_) {
          formattedTime = `${eventDate.getHours().toString().padStart(2, '0')}:${eventDate.getMinutes().toString().padStart(2, '0')}:${eventDate.getSeconds().toString().padStart(2, '0')}`;
        }
        feedTime.textContent = `Último evento: ${formattedTime}`;
      }

      if (syncDashboardOnChange && changed) {
        this.renderDashboard().catch(() => {});
      }
    } finally {
      this._isRenderingLiveFeed = false;
    }
  },

  startLiveFeedSimulation() {
    // Deprecated - reemplazado por renderLiveFeed()
  },

  // RENDERIZAR DASHBOARD KPIs Y TABLA
  async renderDashboard() {
    this.checkAndAutoArchiveExpiredJornadas().catch(() => {});
    let currentUser = window.BulaPayDB.getCurrentUser();
    if (!currentUser || !currentUser.username) return;
    
    // Obtener los datos frescos directamente de Supabase para reflejar cambios inmediatos de vigencia / suscripción
    try {
      if (currentUser && currentUser.username && typeof window.BulaPayDB.getUserByUsername === 'function') {
        const freshUser = await window.BulaPayDB.getUserByUsername(currentUser.username, false, true);
        if (freshUser) {
          currentUser = { ...currentUser, ...freshUser };
          if (typeof window.BulaPayDB.setCurrentUser === 'function') {
            window.BulaPayDB.setCurrentUser(currentUser);
          }
        }
      }
    } catch(e) {
      console.warn("Aviso al refrescar datos frescos de vigencia del supervisor:", e);
    }

    const infoVigencia = window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function' 
      ? window.BulaPayDB.getDiasRestantes(currentUser) 
      : null;

    let badgeVigencia = '';
    if (infoVigencia) {
      let badgeBg = 'rgba(56, 189, 248, 0.15)';
      let badgeColor = '#38bdf8';
      let badgeBorder = 'rgba(56, 189, 248, 0.35)';
      let badgeText = `⏳ Vigencia: Faltan ${infoVigencia.dias} días`;

      if (infoVigencia.diasExactos < 0) {
        badgeBg = 'rgba(239, 68, 68, 0.25)';
        badgeColor = '#ef4444';
        badgeBorder = 'rgba(239, 68, 68, 0.5)';
        badgeText = `⏳ Vigencia: Suscripción Vencida`;
      } else if (infoVigencia.diasExactos === 0) {
        badgeBg = 'rgba(239, 68, 68, 0.25)';
        badgeColor = '#ef4444';
        badgeBorder = 'rgba(239, 68, 68, 0.5)';
        badgeText = `⏳ Vigencia: Vence hoy`;
      } else if (infoVigencia.diasExactos === 1) {
        badgeBg = 'rgba(239, 68, 68, 0.2)';
        badgeColor = '#f87171';
        badgeBorder = 'rgba(239, 68, 68, 0.4)';
        badgeText = `⏳ Vigencia: Falta 1 día`;
      } else if (infoVigencia.diasExactos <= 3) {
        badgeBg = 'rgba(239, 68, 68, 0.2)';
        badgeColor = '#fca5a5';
        badgeBorder = 'rgba(239, 68, 68, 0.4)';
        badgeText = `⏳ Vigencia: Faltan ${infoVigencia.diasExactos} días`;
      } else if (infoVigencia.diasExactos <= 5) {
        badgeBg = 'rgba(245, 158, 11, 0.2)';
        badgeColor = '#fcd34d';
        badgeBorder = 'rgba(245, 158, 11, 0.4)';
        badgeText = `⏳ Vigencia: Faltan ${infoVigencia.diasExactos} días`;
      }

      const btnPagarSup = `<button type="button" id="btn-supervisor-pagar-suscripcion" class="supervisor-pagar-inline-btn" onclick="event.stopPropagation(); if(window.showCuentasRecaudoModal){ window.showCuentasRecaudoModal(); } else if(window.BulaPayDB && typeof window.BulaPayDB.showCuentasRecaudoModal === 'function'){ window.BulaPayDB.showCuentasRecaudoModal(); }" style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; border: none; padding: 0.22rem 0.65rem; border-radius: 9999px; font-weight: 800; font-size: 0.74rem; display: inline-flex; align-items: center; gap: 0.25rem; cursor: pointer; box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3); vertical-align: middle; white-space: nowrap;" title="Pagar Suscripción BulaPay">💵 Pagar</button>`;
      badgeVigencia = `<span id="supervisor-vigencia-pill" class="supervisor-vigencia-pill" style="background: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeBorder}; padding: 0.2rem 0.65rem; border-radius: 9999px; font-weight: 800; font-size: 0.75rem; display: inline-flex; align-items: center; gap: 0.3rem; white-space: nowrap;" title="Fecha de corte: ${infoVigencia.fechaCorteStr}"><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${badgeText}</span></span>${btnPagarSup}`;
    }

    const vigenciaSlot = document.getElementById('supervisor-vigencia-slot');
    if (vigenciaSlot) {
      vigenciaSlot.innerHTML = badgeVigencia;
      vigenciaSlot.style.display = badgeVigencia ? '' : 'none';
    }

    const headerPagarBtn = document.getElementById('btn-header-supervisor-pagar');
    if (headerPagarBtn) {
      headerPagarBtn.classList.toggle('is-visible', Boolean(infoVigencia));
    }
    document.body.classList.toggle('supervisor-header-active', Boolean(infoVigencia));

    const supDisplayName = String(currentUser.name || 'Usuario Supervisor').trim();
    const supRawCompany = String(currentUser.company || '').trim();
    const isDuplicateCompany = !supRawCompany || supRawCompany.toLowerCase() === supDisplayName.toLowerCase();
    const supCompanyHtml = isDuplicateCompany
      ? ''
      : ` <span class="sup-welcome-company" style="color: var(--text-muted); font-size: 0.8rem;">| ${supRawCompany}</span>`;
    const supAvatarBtnHtml = `<button type="button" class="sup-profile-avatar-btn" title="Ver y editar mi perfil" aria-label="Ver y editar mi perfil"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="4"></circle><path d="M4.5 20a7.5 7.5 0 0 1 15 0"></path></svg></button>`;
    const supWelcomeHtml = `<span class="sup-welcome-prefix">Bienvenido,</span> ${supAvatarBtnHtml} <span class="sup-welcome-name">${supDisplayName}</span>${supCompanyHtml}`;

    // Evaluar y disparar alertas preventivas de cobro / vencimiento en tiempo real para el supervisor
    if (window.BulaPayDB && typeof window.BulaPayDB.evaluateUserCobroNotifications === 'function') {
      window.BulaPayDB.evaluateUserCobroNotifications(currentUser, true).catch(err => console.warn("Aviso evaluando cobros:", err));
    }

    // Check if the user is a commerce role
    if (currentUser.role === 'Otros (Comercios, Compraventas, Mercados)' || currentUser.role === 'Comercio Independiente') {
      if (this.welcomeMsg) {
        this.welcomeMsg.innerHTML = supWelcomeHtml;
      }
      
      const btnSchedule = document.getElementById('btn-schedule-config');
      if (btnSchedule) btnSchedule.style.display = 'none';
      const scheduleWrap = document.getElementById('supervisor-schedule-wrap');
      if (scheduleWrap) scheduleWrap.style.display = 'none';
      
      const stdDashboard = document.getElementById('supervisor-dashboard-standard');
      if (stdDashboard) stdDashboard.style.display = 'none';
      
      const commerceKpis = document.getElementById('commerce-kpis');
      if (commerceKpis) commerceKpis.style.display = 'grid';
      
      const commerceMainSection = document.getElementById('commerce-main-section');
      if (commerceMainSection) commerceMainSection.style.display = 'block';
      
      // Load commerce KPIs
      const buyers = await window.BulaPayDB.getCommerceBuyers();
      
      const kpiCommerceClients = document.getElementById('kpi-commerce-clients');
      if (kpiCommerceClients) kpiCommerceClients.textContent = buyers.length;
      
      const kpiCommerceProducts = document.getElementById('kpi-commerce-products');
      if (kpiCommerceProducts) kpiCommerceProducts.textContent = buyers.length;
      
      return;
    } else {
      const btnSchedule = document.getElementById('btn-schedule-config');
      if (btnSchedule) btnSchedule.style.display = 'inline-flex';
      const scheduleWrap = document.getElementById('supervisor-schedule-wrap');
      if (scheduleWrap) scheduleWrap.style.display = '';
      
      const stdDashboard = document.getElementById('supervisor-dashboard-standard');
      if (stdDashboard) stdDashboard.style.display = 'block';
      
      const commerceKpis = document.getElementById('commerce-kpis');
      if (commerceKpis) commerceKpis.style.display = 'none';
      
      const commerceMainSection = document.getElementById('commerce-main-section');
      if (commerceMainSection) commerceMainSection.style.display = 'none';
    }

    if (this.welcomeMsg) {
      this.welcomeMsg.innerHTML = supWelcomeHtml;
    }

    // Actualizar Tarjeta Superior de GESTIÓN DE CAJA GLOBAL con totales consolidados de Supabase
    this.renderCajaGlobalData().catch(e => console.warn("Aviso en renderCajaGlobalData:", e));

    const routes = this.dedupeRoutesById(await window.BulaPayDB.getRoutes());
    this.updateRouteCreationLimitUI(routes).catch(() => {});
    this.maybeStartBulaOnboardingTour(routes, currentUser).catch(() => {});
    const allUsers = await window.BulaPayDB.getUsers();
    const activeRouteIdSet = new Set((routes || []).map(r => String(r.id || '').trim()).filter(Boolean));
    const seenActiveAgents = new Set();
    const routesWithUserAgents = new Set();
    const agents = (allUsers || []).filter(u => {
      if (!u) return false;
      const isAgent = u.role === 'Agente de Ruta' || u.role === 'agent';
      const uRoute = String(u.routeId || u.route_id || u.ruta_id || '').trim();
      const uKey = String(u.username || '').trim().toLowerCase();
      if (!isAgent || !uRoute || !activeRouteIdSet.has(uRoute) || !uKey || seenActiveAgents.has(uKey)) return false;
      seenActiveAgents.add(uKey);
      routesWithUserAgents.add(uRoute);
      return true;
    });

    const routeAgentKeys = new Set(seenActiveAgents);
    (routes || []).forEach(r => {
      if (!r || routesWithUserAgents.has(String(r.id || '').trim())) return;
      const firstUser = r.agentUsername ? String(r.agentUsername).split(',')[0].trim().toLowerCase() : '';
      const firstName = r.agentName ? String(r.agentName).split(',')[0].trim().toLowerCase() : '';
      const fallbackKey = firstUser || firstName;
      if (!fallbackKey) return;
      const matchedUnlinked = (allUsers || []).find(u =>
        u && String(u.username || '').trim().toLowerCase() === fallbackKey && !u.routeId && !u.route_id
      );
      if (!matchedUnlinked) routeAgentKeys.add(fallbackKey);
    });

    // Calcular KPIs consolidados permanentes de todas las rutas activas
    const totalAgentsCount = routeAgentKeys.size;
    const totalCapital = (routes || []).reduce((acc, curr) => acc + Number(curr.capital || curr.capital_asignado || 0), 0);

    if (this.kpiActiveAgents) this.kpiActiveAgents.textContent = totalAgentsCount;
    // Montos grandes removidos: tarjeta limpia como acceso directo estético

    const payments = await window.BulaPayDB.getPayments();
    const clients = await window.BulaPayDB.getClients();
    const routeIds = new Set((routes || []).map(r => r.id));
    const routeIdsLower = new Set((routes || []).map(r => String(r.id || '').trim().toLowerCase()).filter(Boolean));
    const activeAgentUsernames = new Set();
    const activeAgentNames = new Set();
    (routes || []).forEach(r => {
      if (!r) return;
      if (r.agentUsername) activeAgentUsernames.add(String(r.agentUsername).trim().toLowerCase());
      if (r.agent_id) activeAgentUsernames.add(String(r.agent_id).trim().toLowerCase());
      if (r.agentName) {
        String(r.agentName).split(',').forEach(n => {
          if (n.trim()) activeAgentNames.add(n.trim().toLowerCase());
        });
      }
    });
    agents.forEach(a => {
      if (a.username) activeAgentUsernames.add(String(a.username).trim().toLowerCase());
      if (a.name) activeAgentNames.add(String(a.name).trim().toLowerCase());
    });

    const now = new Date();
    const shiftWindowGlobal = window.BulaPayDB.getRouteOperationalShiftWindowSync();
    this._lastOperationalShiftDate = shiftWindowGlobal.shiftDateStr;
    const start6AM = shiftWindowGlobal.shiftStart;
    const end6AM = shiftWindowGlobal.shiftEnd;
    const todayOpStr = shiftWindowGlobal.shiftDateStr;

    const seenMainPaymentIds = new Set();
    const paymentsToday = [];

    (payments || []).forEach(p => {
      if (!p) return;
      if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p, routes)) return;
      const pId = String(p.id || `${p.clientCedula || p.client_cedula}_${p.amount}_${p.date || p.created_at}`);
      if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return;

      const amount = Number(p.amount || 0);
      const status = String(p.status || '').toUpperCase();
      if (amount <= 0 || status === 'NO PAGO' || status === 'PENDIENTE' || status === 'LIQUIDADO_MORA') return;
      if (status === 'LIQUIDADO_POR_RENOVACION' && !pId.startsWith('pay_renov_') && Number(p.installmentNumber) !== 999) return;
      const pType = String(p.payment_type || p.type || '').trim().toLowerCase();
      const isRenovOrLiq = pType === 'renovacion' || Number(p.installmentNumber) === 999 || p.liquidado === true || pId.startsWith('pay_renov_');
      if (!isRenovOrLiq && (status.includes('CANCEL') || status.includes('RECHAZ'))) return;

      const pRoute = String(p.routeId || p.route_id || '').trim().toLowerCase();
      const pAgent = String(p.agent_id || p.agentId || '').trim().toLowerCase();
      const pAgentName = String(p.agentName || '').trim().toLowerCase();

      const belongsToActiveRoutes =
        (pRoute && routeIdsLower.has(pRoute)) ||
        (pAgent && (activeAgentUsernames.has(pAgent) || activeAgentNames.has(pAgent))) ||
        (pAgentName && (activeAgentNames.has(pAgentName) || activeAgentUsernames.has(pAgentName)));

      if (!belongsToActiveRoutes) return;

      let isWindow = false;
      if (window.BulaPayDB && typeof window.BulaPayDB.isRecordInOperationalShift === 'function') {
        isWindow = window.BulaPayDB.isRecordInOperationalShift(p, shiftWindowGlobal, false);
      } else if (p.created_at) {
        const pDate = new Date(p.created_at);
        isWindow = !isNaN(pDate.getTime()) && pDate >= start6AM && pDate < end6AM;
      } else {
        const pDateOnly = String(p.date || '').split('T')[0];
        isWindow = pDateOnly === todayOpStr;
      }

      if (isWindow && !seenMainPaymentIds.has(pId)) {
        seenMainPaymentIds.add(pId);
        paymentsToday.push(p);
      }
    });

    const totalCollectedToday = paymentsToday.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

    const expectedClients = (clients || []).filter(c => {
      if (!c) return false;
      const cRoute = c.routeId || c.route_id;
      const cAgent = String(c.agent_id || c.agentId || '').trim().toLowerCase();
      if ((!cRoute || !routeIds.has(cRoute)) && (!cAgent || !activeAgentUsernames.has(cAgent))) return false;
      const hasPaymentToday = paymentsToday.some(p => p.clientCedula === c.cedula);
      if (hasPaymentToday) return true;
      if (window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function' && window.BulaPayDB.isCartonCreatedOnDate(c, now)) {
        return false;
      }
      return Number(c.outstanding) > 0;
    });
    const totalExpectedToday = expectedClients.reduce((sum, c) => sum + Number(c.installmentAmount), 0);

    let progressPercent = 0;
    if (totalExpectedToday > 0 && totalCollectedToday > 0) {
      progressPercent = Math.round((totalCollectedToday / totalExpectedToday) * 100);
    } else if (totalCapital > 0 && totalCollectedToday > 0) {
      progressPercent = Math.round((totalCollectedToday / totalCapital) * 100);
    }

    // Inyectar KPIs globales consolidados permanentemente
    if (this.kpiActiveAgents) this.kpiActiveAgents.textContent = totalAgentsCount;
    // Montos numéricos removidos del panel principal para tarjetas limpias como accesos directos estéticos
    
    await this.updateBlacklistKpi();
    
    if (this.kpiRouteProgress) this.kpiRouteProgress.textContent = `${progressPercent}%`;
    const mainProgressBar = document.getElementById('kpi-route-progress-bar');
    if (mainProgressBar) {
      mainProgressBar.style.width = `${Math.min(progressPercent, 100)}%`;
    }

    // Renderizar la tabla de progreso en vivo con el flujo consolidado de todas las rutas activas
    await this.renderRoutesTable(routes);
  },

  async renderRoutesTable(routes) {
    const tbody = this.routesTbody || document.getElementById('routes-tbody');
    const cardsContainer = document.getElementById('routes-cards-container');
    const routesCountEl = document.getElementById('supervisor-active-routes-count');
    if (!tbody && !cardsContainer) return;
    this.routesTbody = tbody;

    const renderSeq = ++this._routesTableRenderSeq;
    const uniqueRoutes = this.dedupeRoutesById(routes);

    if (routesCountEl) {
      routesCountEl.textContent = String(uniqueRoutes.length);
    }

    if (uniqueRoutes.length === 0) {
      if (this.routesTbody) {
        this.routesTbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 1.5rem;">No hay rutas creadas en el sistema.</td></tr>`;
      }
      if (cardsContainer) {
        cardsContainer.innerHTML = `<div class="sup-route-card" style="text-align: center; color: #64748b; padding: 1.5rem;">No hay rutas activas registradas. Pulsa <strong>+ Crear Ruta</strong> para comenzar.</div>`;
      }
      return;
    }

    const payments = await window.BulaPayDB.getPayments();
    const clients = await window.BulaPayDB.getClients();
    const allCartones = (window.BulaPayDB && typeof window.BulaPayDB.getCartones === 'function')
      ? await window.BulaPayDB.getCartones()
      : [];
    if (renderSeq !== this._routesTableRenderSeq) return;

    const cartonMap = new Map();
    (allCartones || []).forEach(c => {
      if (c && c.id) cartonMap.set(String(c.id).toLowerCase(), c);
    });

    // Group deduplicated routes by normalized name (preserving unique route IDs)
    const groupedRoutes = {};

    uniqueRoutes.forEach(route => {
      const displayName = String(route.name || '').trim() || 'Ruta sin nombre';
      const groupKey = displayName.toLowerCase();
      if (!groupedRoutes[groupKey]) {
        groupedRoutes[groupKey] = {
          name: displayName,
          routeIds: [],
          agentNames: new Set(),
          capital: 0,
          collected: 0,
          status: route.status,
          openingTime: route.opening_time || '06:00',
          closingTime: route.closing_time || '18:00',
          workingDays: route.workingDays || 'Mon-Sat',
          hasExtension: !!route.has_extension
        };
      }
      if (!groupedRoutes[groupKey].routeIds.includes(route.id)) {
        groupedRoutes[groupKey].routeIds.push(route.id);
        groupedRoutes[groupKey].capital += Number(route.capital || 0);
      }
      if (route.agentName) {
        route.agentName.split(',').forEach(a => {
          const trimmed = a.trim();
          if (trimmed) groupedRoutes[groupKey].agentNames.add(trimmed);
        });
      }
      if (route.status === 'En Ruta') {
        groupedRoutes[groupKey].status = 'En Ruta';
      } else if (route.status === 'Incidencia' && groupedRoutes[groupKey].status !== 'En Ruta') {
        groupedRoutes[groupKey].status = 'Incidencia';
      }
    });

    // Helper para verificar si un pago o cartón pertenece a la jornada operativa [6:00 AM, 5:59 AM)
    const isTimestampInShiftWindow = (rawVal, sWindow) => {
      if (!rawVal) return false;
      let d = null;
      if (rawVal instanceof Date) d = rawVal;
      else {
        const s = String(rawVal).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(`${s}T12:00:00-05:00`);
        else d = new Date(s);
      }
      if (!d || isNaN(d.getTime())) return false;
      const ms = d.getTime();
      return ms >= sWindow.shiftStart.getTime() && ms < sWindow.shiftEnd.getTime();
    };

    const now = new Date();
    const globalShiftRef = window.BulaPayDB.getRouteOperationalShiftWindowSync();
    this._lastOperationalShiftDate = globalShiftRef.shiftDateStr;

    const allRouteUsers = await this.getCachedUsers();
    if (renderSeq !== this._routesTableRenderSeq) return;

    const fragment = document.createDocumentFragment();
    const cardsFragment = document.createDocumentFragment();
    let renderedGroupsCount = 0;

    for (const groupKey in groupedRoutes) {
      const gRoute = groupedRoutes[groupKey];
      const rIds = gRoute.routeIds;
      const rIdsLower = rIds.map(x => String(x).toLowerCase());

      // Determinar la jornada operativa específica de esta ruta (6:00 AM a 5:59 AM)
      const sampleRoute = uniqueRoutes.find(r => r && rIds.includes(r.id)) || gRoute;
      const shiftWindow = window.BulaPayDB.getRouteOperationalShiftWindowSync(sampleRoute);

      const routeAgentUsernames = new Set();
      uniqueRoutes.forEach(r => {
        if (r && rIds.includes(r.id) && r.agentUsername) {
          routeAgentUsernames.add(String(r.agentUsername).trim().toLowerCase());
        }
      });
      const routeAgentNames = new Set(Array.from(gRoute.agentNames).map(n => String(n).trim().toLowerCase()));

      const routeClients = clients.filter(c => {
        if (!c) return false;
        const cRoute = c.routeId || c.route_id;
        const cAgent = String(c.agent_id || c.agentId || '').trim().toLowerCase();
        return (cRoute && rIds.includes(cRoute)) || (cAgent && (routeAgentUsernames.has(cAgent) || routeAgentNames.has(cAgent)));
      });
      
      const seenRouteTodayIds = new Set();
      const routePaymentsToday = [];

      (payments || []).forEach(p => {
        if (!p) return;
        if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p, uniqueRoutes)) return;
        const pId = p.id || `${p.clientCedula || p.client_cedula}_${p.amount}_${p.date || p.created_at}`;
        if (String(pId).startsWith('pay_init_') || String(pId).startsWith('pend_')) return;

        const amount = Number(p.amount || 0);
        const status = String(p.status || '').toUpperCase();
        if (amount <= 0 || status === 'NO PAGO' || status === 'PENDIENTE' || status === 'LIQUIDADO_MORA') return;
        if (status === 'LIQUIDADO_POR_RENOVACION' && !String(pId).startsWith('pay_renov_') && Number(p.installmentNumber) !== 999) return;

        const pType = String(p.payment_type || p.type || '').trim().toLowerCase();
        const isRenovOrLiq = pType === 'renovacion' || Number(p.installmentNumber) === 999 || p.liquidado === true || String(pId).startsWith('pay_renov_');
        if (!isRenovOrLiq && (status.includes('CANCEL') || status.includes('RECHAZ'))) return;

        const pCartonId = p.carton_id ? String(p.carton_id).trim().toLowerCase() : null;
        const pRouteId = (p.routeId || p.route_id) ? String(p.routeId || p.route_id).trim().toLowerCase() : null;
        const pAgentId = (p.agent_id || p.agentId) ? String(p.agent_id || p.agentId).trim().toLowerCase() : null;
        const pAgentName = p.agentName ? String(p.agentName).trim().toLowerCase() : null;

        let belongsToThisRoute = false;
        if (pCartonId && cartonMap.has(pCartonId)) {
          const c = cartonMap.get(pCartonId);
          const cRoute = String(c.route_id || '').trim().toLowerCase();
          const cAgent = String(c.agent_id || '').trim().toLowerCase();
          if (rIdsLower.includes(cRoute) || routeAgentUsernames.has(cAgent) || routeAgentNames.has(cAgent)) {
            belongsToThisRoute = true;
          }
        } else {
          if (pRouteId && rIdsLower.includes(pRouteId)) {
            belongsToThisRoute = true;
          } else if (pAgentId && routeAgentUsernames.has(pAgentId)) {
            belongsToThisRoute = true;
          } else if (pAgentName && routeAgentNames.has(pAgentName)) {
            belongsToThisRoute = true;
          }
        }
        if (!belongsToThisRoute) return;

        // Validar estrictamente si el pago pertenece al día operativo actual [6:00 AM, 5:59 AM)
        let inWindow = false;
        if (window.BulaPayDB && typeof window.BulaPayDB.isRecordInOperationalShift === 'function') {
          inWindow = window.BulaPayDB.isRecordInOperationalShift(p, shiftWindow, false);
        } else {
          const hasExactTimestamp = !!(p.created_at || p.fecha_pago || p.fecha);
          inWindow = hasExactTimestamp
            ? (isTimestampInShiftWindow(p.created_at, shiftWindow) || isTimestampInShiftWindow(p.fecha_pago, shiftWindow) || isTimestampInShiftWindow(p.fecha, shiftWindow))
            : isTimestampInShiftWindow(p.date, shiftWindow);
        }
        if (inWindow && !seenRouteTodayIds.has(pId)) {
          seenRouteTodayIds.add(pId);
          routePaymentsToday.push(p);
        }
      });

      // Contabilizar renovaciones virtuales (rollover de cartones) que pertenezcan a esta ruta en la jornada operativa actual
      let routeRenewalRollovers = 0;
      const routeHandledRenewalCartons = new Set();
      routePaymentsToday.forEach(p => {
        const pType = String(p.payment_type || p.type || '').trim().toLowerCase();
        const isRenov = pType === 'renovacion' || Number(p.installmentNumber) === 999 || String(p.id || '').startsWith('pay_renov_');
        if (isRenov && p.carton_id) {
          routeHandledRenewalCartons.add(String(p.carton_id).trim().toLowerCase());
        }
      });

      (allCartones || []).forEach(c => {
        if (!c) return;
        const cId = String(c.id || '').trim().toLowerCase();
        const cRoute = String(c.route_id || '').trim().toLowerCase();
        const cAgent = String(c.agent_id || '').trim().toLowerCase();
        const matchesRoute = rIdsLower.includes(cRoute) || routeAgentUsernames.has(cAgent) || routeAgentNames.has(cAgent);
        if (!matchesRoute) return;
        if (cId && routeHandledRenewalCartons.has(cId)) return;

        const cEstado = String(c.estado || c.status || '').trim().toLowerCase();
        const rollover = Math.round(Number(c.rollover_amount || c.saldo_anterior || 0));
        if (rollover <= 0 && cEstado !== 'activo_por_renovacion' && cEstado !== 'activo por renovacion') return;
        if (rollover <= 0) return;

        const inWindow = (window.BulaPayDB && typeof window.BulaPayDB.isRecordInOperationalShift === 'function')
          ? window.BulaPayDB.isRecordInOperationalShift(c, shiftWindow, false)
          : (isTimestampInShiftWindow(c.created_at, shiftWindow) || isTimestampInShiftWindow(c.fecha_apertura, shiftWindow));
        if (!inWindow) return;

        if (cId) routeHandledRenewalCartons.add(cId);
        routeRenewalRollovers += rollover;
      });

      // RECAUDO RECIBIDO: estrictamente el recaudo del día operativo actual (inicia en $0 cada nueva jornada)
      const totalCollectedToday = routePaymentsToday.reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0) + routeRenewalRollovers;
      const totalRouteDisplayCollected = totalCollectedToday;

      const expectedClients = routeClients.filter(c => {
        const hasPaymentToday = routePaymentsToday.some(p => p.clientCedula === c.cedula);
        if (hasPaymentToday) return true;
        // Regla Gota a Gota: En el día de creación del cartón (Día 0), las cuotas esperadas son 0
        if (window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function' && window.BulaPayDB.isCartonCreatedOnDate(c, now)) {
          return false;
        }
        return Number(c.outstanding) > 0;
      });
      const totalExpectedToday = expectedClients.reduce((sum, c) => sum + Number(c.installmentAmount), 0);

      let progress = 0;
      if (totalExpectedToday > 0 && totalCollectedToday > 0) {
        progress = Math.round((totalCollectedToday / totalExpectedToday) * 100);
      } else if (gRoute.capital > 0 && totalCollectedToday > 0) {
        progress = Math.round((totalCollectedToday / gRoute.capital) * 100);
      }

      let statusClass = 'en-ruta';
      let displayStatus = gRoute.status;

      // Validar si la ruta está abierta actualmente
      const isOpen = window.BulaPayDB.isRouteOpen({
        opening_time: gRoute.openingTime,
        closing_time: gRoute.closingTime,
        workingDays: gRoute.workingDays,
        has_extension: gRoute.hasExtension
      }, now);

      if (!isOpen && displayStatus === 'En Ruta') {
        displayStatus = 'Fuera de Horario';
        statusClass = 'incidencia'; // color rojo
      } else {
        if (gRoute.status === 'Completado') statusClass = 'completado';
        if (gRoute.status === 'Incidencia') statusClass = 'incidencia';
      }

      const seenTableAgents = new Set();
      const routeAgents = (allRouteUsers || []).filter(u => {
        if (!u) return false;
        const isAgent = u.role === 'Agente de Ruta' || u.role === 'agent';
        const uRoute = u.routeId || u.route_id || u.ruta_id;
        const uKey = String(u.username || '').trim().toLowerCase();
        if (!isAgent || !uRoute || !gRoute.routeIds.includes(uRoute) || !uKey || seenTableAgents.has(uKey)) return false;
        seenTableAgents.add(uKey);
        return true;
      });

      let agentsHtmlParts = [];
      if (routeAgents.length > 0) {
        for (const ag of routeAgents) {
          agentsHtmlParts.push('<span>' + ag.name + '</span>');
        }
      } else {
        const fallbackNames = Array.from(gRoute.agentNames).filter(n => {
          const nLow = String(n || '').trim().toLowerCase();
          return nLow && !(allRouteUsers || []).some(u => u && String(u.name || '').trim().toLowerCase() === nLow && !u.routeId && !u.route_id);
        });
        agentsHtmlParts = fallbackNames.slice(0, 1).map(n => '<span>' + n + '</span>');
      }
      const agentsDisplayHtml = agentsHtmlParts.join(', ') || 'Sin Agente';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="font-weight: 700; color: #0f172a;">${gRoute.name}</td>
        <td>👤 ${agentsDisplayHtml}</td>
        <td>$${Number(gRoute.capital).toLocaleString('es-CO')}</td>
        <td style="color: var(--accent); font-weight: 600;">$${totalRouteDisplayCollected.toLocaleString('es-CO')}</td>
        <td>
          <span class="status-badge ${statusClass}">${displayStatus}</span>
        </td>
        <td class="operating-time-cell" 
            data-opening-time="${gRoute.openingTime}" 
            data-closing-time="${gRoute.closingTime}"
            data-working-days='${typeof gRoute.workingDays === 'string' ? gRoute.workingDays : JSON.stringify(gRoute.workingDays)}'
            data-has-extension="${gRoute.hasExtension}"
            data-status="${gRoute.status}">
          <!-- Calculado dinámicamente -->
        </td>
        <td>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <span style="font-size: 0.8rem; font-weight: 600; min-width: 30px;">${progress}%</span>
            <div class="progress-bar-container">
              <div class="progress-bar" style="width: ${Math.min(progress, 100)}%"></div>
            </div>
          </div>
        </td>
      `;
      fragment.appendChild(tr);

      // Tarjeta moderna de Ruta Activa (misma data deduplicada)
      renderedGroupsCount++;
      const primaryRouteId = (gRoute.routeIds && gRoute.routeIds[0]) ? String(gRoute.routeIds[0]) : '';
      const primaryAgentUsername = routeAgents.length > 0
        ? String(routeAgents[0].username || routeAgents[0].id || '')
        : '';
      const safeRouteIdAttr = primaryRouteId.replace(/'/g, "\\'");
      const safeAgentAttr = primaryAgentUsername.replace(/'/g, "\\'");
      const cardEl = document.createElement('div');
      cardEl.className = 'sup-route-card';
      cardEl.innerHTML = `
        <div class="sup-route-card-top">
          <div>
            <h4 class="sup-route-card-title">${gRoute.name}</h4>
            <p class="sup-route-card-agent">${agentsDisplayHtml}</p>
          </div>
          <span class="sup-route-status-pill ${statusClass}">
            <span class="sup-route-status-dot"></span>
            ${displayStatus}
          </span>
        </div>
        <div class="sup-route-metrics-row">
          <div class="sup-route-metric">
            <span class="sup-route-metric-label">Capital:</span>
            <span class="sup-route-metric-value">$${Number(gRoute.capital).toLocaleString('es-CO')}</span>
          </div>
          <div class="sup-route-metric">
            <span class="sup-route-metric-label">Recaudo:</span>
            <span class="sup-route-metric-value">$${totalRouteDisplayCollected.toLocaleString('es-CO')}</span>
          </div>
          <div class="sup-route-metric">
            <span class="sup-route-metric-label">Eficiencia:</span>
            <span class="sup-route-metric-value">${progress}%</span>
          </div>
        </div>
        <div class="sup-route-card-footer">
          <button type="button" class="sup-route-card-action" onclick="supervisorModule.openRouteCardDetails('${safeRouteIdAttr}', '${safeAgentAttr}')">Ver detalles</button>
          <button type="button" class="sup-route-card-action" onclick="supervisorModule.focusRouteOnMap('${safeRouteIdAttr}')">Centrar Mapa</button>
        </div>
      `;
      cardsFragment.appendChild(cardEl);
    }

    if (renderSeq !== this._routesTableRenderSeq) return;
    if (routesCountEl) {
      routesCountEl.textContent = String(renderedGroupsCount);
    }
    if (this.routesTbody) {
      this.routesTbody.innerHTML = '';
      this.routesTbody.appendChild(fragment);
    }
    if (cardsContainer) {
      cardsContainer.innerHTML = '';
      cardsContainer.appendChild(cardsFragment);
    }

    this.updateOperatingTimes();
  },

  updateOperatingTimes() {
    // Reinicio automático diario al cambiar de jornada operativa (ej. 6:00 a. m.)
    if (window.BulaPayDB && typeof window.BulaPayDB.getRouteOperationalShiftWindowSync === 'function') {
      const currentShiftDate = window.BulaPayDB.getRouteOperationalShiftWindowSync().shiftDateStr;
      if (this._lastOperationalShiftDate && currentShiftDate && currentShiftDate !== this._lastOperationalShiftDate) {
        this._lastOperationalShiftDate = currentShiftDate;
        if (typeof window.BulaPayDB.invalidateCache === 'function') {
          window.BulaPayDB.invalidateCache();
        }
        this.renderDashboard().catch(() => {});
        this.renderLiveFeed().catch(() => {});
        return;
      }
    }

    const cells = document.querySelectorAll('.operating-time-cell');
    if (cells.length === 0) return;

    const now = new Date();

    cells.forEach(cell => {
      const openingTimeStr = cell.getAttribute('data-opening-time') || '06:00';
      const closingTimeStr = cell.getAttribute('data-closing-time') || '18:00';
      let workingDays = cell.getAttribute('data-working-days') || 'Mon-Sat';
      
      // Intentar decodificar si es que viene serializado
      try {
        if (workingDays.startsWith('"') && workingDays.endsWith('"')) {
          workingDays = JSON.parse(workingDays);
        }
      } catch(e) {}

      const hasExtension = cell.getAttribute('data-has-extension') === 'true';
      const status = cell.getAttribute('data-status');

      const routeMock = {
        opening_time: openingTimeStr,
        closing_time: closingTimeStr,
        workingDays: workingDays,
        has_extension: hasExtension
      };

      const isOpen = window.BulaPayDB.isRouteOpen(routeMock, now);

      let formattedTime = '00:00 horas';
      let bgColor = 'rgba(239, 68, 68, 0.1)';
      let textColor = 'var(--color-rojo)';
      let borderColor = 'rgba(239, 68, 68, 0.2)';

      if (isOpen) {
        const [openHrs, openMins] = openingTimeStr.split(':').map(Number);
        const openingTime = new Date(now);
        openingTime.setHours(openHrs, openMins, 0, 0);

        let diffMs = now - openingTime;
        if (diffMs < 0) diffMs = 0;

        const diffMinutesTotal = Math.floor(diffMs / 60000);
        const hours = Math.floor(diffMinutesTotal / 60);
        const minutes = diffMinutesTotal % 60;
        formattedTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} horas`;

        bgColor = 'rgba(59, 130, 246, 0.15)';
        textColor = '#60a5fa';
        borderColor = 'rgba(59, 130, 246, 0.3)';

        if (hours >= 12) {
          bgColor = 'rgba(245, 158, 11, 0.15)';
          textColor = 'var(--color-amarillo)';
          borderColor = 'rgba(245, 158, 11, 0.3)';
        } else if (hours >= 2) {
          bgColor = 'rgba(16, 185, 129, 0.15)';
          textColor = 'var(--color-verde)';
          borderColor = 'rgba(16, 185, 129, 0.3)';
        }
      } else {
        formattedTime = 'Fuera de Horario';
      }

      cell.innerHTML = `
        <span style="padding: 0.25rem 0.6rem; border-radius: 6px; font-size: 0.8rem; font-weight: 600; background-color: ${bgColor}; color: ${textColor}; border: 1px solid ${borderColor}; display: inline-flex; align-items: center; gap: 0.25rem;">
          🕒 ${formattedTime}
        </span>
      `;

      // Actualizar dinámicamente el badge de estado en la fila correspondiente
      const row = cell.closest('tr');
      if (row) {
        const badge = row.querySelector('.status-badge');
        if (badge) {
          if (!isOpen && status === 'En Ruta') {
            badge.textContent = 'Fuera de Horario';
            badge.className = 'status-badge'; 
            badge.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
            badge.style.color = 'var(--color-rojo)';
          } else if (isOpen && status === 'En Ruta') {
            badge.textContent = 'En Ruta';
            badge.className = 'status-badge en-ruta';
            badge.style.backgroundColor = '';
            badge.style.color = '';
          }
        }
      }
    });
  },

  async startMapSimulation() {
    if (this.mapAnimationInterval) {
      clearInterval(this.mapAnimationInterval);
    }

    const agent1 = document.getElementById('map-agent-1');
    const agent1Pulse = document.getElementById('map-agent-1-pulse');
    const agent2 = document.getElementById('map-agent-2');
    const agent2Pulse = document.getElementById('map-agent-2-pulse');
    const lbl1 = document.getElementById('map-lbl-agent-1');
    const lbl2 = document.getElementById('map-lbl-agent-2');

    // Obtener rutas activas
    const routes = await window.BulaPayDB.getRoutes();

    if (routes.length === 0) {
      if (agent1) agent1.style.display = 'none';
      if (agent1Pulse) agent1Pulse.style.display = 'none';
      if (lbl1) lbl1.style.display = 'none';
      if (agent2) agent2.style.display = 'none';
      if (agent2Pulse) agent2Pulse.style.display = 'none';
      if (lbl2) lbl2.style.display = 'none';
      return;
    }

    // Configurar agentes según las rutas reales
    if (agent1) agent1.style.display = 'block';
    if (agent1Pulse) agent1Pulse.style.display = 'block';
    if (lbl1) {
      lbl1.style.display = 'block';
      lbl1.textContent = `${routes[0].agentName.split(',')[0]} (En Ruta)`;
    }

    if (routes.length > 1) {
      if (agent2) agent2.style.display = 'block';
      if (agent2Pulse) agent2Pulse.style.display = 'block';
      if (lbl2) {
        lbl2.style.display = 'block';
        lbl2.textContent = `${routes[1].agentName.split(',')[0]} (En Ruta)`;
      }
    } else {
      if (agent2) agent2.style.display = 'none';
      if (agent2Pulse) agent2Pulse.style.display = 'none';
      if (lbl2) lbl2.style.display = 'none';
    }

    const path1 = [
      {cx: 150, cy: 70},
      {cx: 200, cy: 110},
      {cx: 250, cy: 180},
      {cx: 300, cy: 150},
      {cx: 350, cy: 110},
      {cx: 400, cy: 220}
    ];

    const path2 = [
      {cx: 200, cy: 240},
      {cx: 260, cy: 210},
      {cx: 320, cy: 190},
      {cx: 280, cy: 160},
      {cx: 180, cy: 200}
    ];

    let index1 = 0;
    let index2 = 0;
    let dir1 = 1;
    let dir2 = 1;

    this.mapAnimationInterval = setInterval(() => {
      // Agente 1
      if (agent1 && agent1Pulse && agent1.style.display !== 'none') {
        index1 += dir1;
        if (index1 >= path1.length || index1 < 0) {
          dir1 *= -1;
          index1 += dir1 * 2;
        }
        const pos1 = path1[index1];
        agent1.setAttribute('cx', pos1.cx);
        agent1.setAttribute('cy', pos1.cy);
        agent1Pulse.setAttribute('cx', pos1.cx);
        agent1Pulse.setAttribute('cy', pos1.cy);
        
        if (lbl1) {
          lbl1.setAttribute('x', pos1.cx + 15);
          lbl1.setAttribute('y', pos1.cy - 5);
        }
      }

      // Agente 2
      if (agent2 && agent2Pulse && agent2.style.display !== 'none') {
        index2 += dir2;
        if (index2 >= path2.length || index2 < 0) {
          dir2 *= -1;
          index2 += dir2 * 2;
        }
        const pos2 = path2[index2];
        agent2.setAttribute('cx', pos2.cx);
        agent2.setAttribute('cy', pos2.cy);
        agent2Pulse.setAttribute('cx', pos2.cx);
        agent2Pulse.setAttribute('cy', pos2.cy);

        if (lbl2) {
          lbl2.setAttribute('x', pos2.cx + 15);
          lbl2.setAttribute('y', pos2.cy - 5);
        }
      }
    }, 3000);
  },

  async renderManagedRoutesList() {
    return this.renderManageRoutesList();
  },

  async renderManageRoutesList() {
    const listContainer = document.getElementById('manage-routes-list');
    if (!listContainer) return;

    const manageSeq = ++this._manageRoutesRenderSeq;

    listContainer.innerHTML = `
      <div style="color: var(--text-secondary); text-align: center; font-size: 0.85rem; padding: 2rem;">
        Cargando rutas...
      </div>
    `;

    try {
      const routes = this.dedupeRoutesById(await window.BulaPayDB.getRoutes());
      const allUsers = await window.BulaPayDB.getUsers();
      if (manageSeq !== this._manageRoutesRenderSeq) return;
      
      listContainer.innerHTML = '';
      if (routes.length === 0) {
        listContainer.innerHTML = `
          <div style="color: var(--text-secondary); text-align: center; font-size: 0.85rem; padding: 2rem; border: 1px dashed var(--border-color); border-radius: 8px;">
            No hay rutas registradas.
          </div>
        `;
        return;
      }

      routes.forEach(route => {
        // Encontrar agentes activos asociados sin duplicados
        const seenCardAgents = new Set();
        const routeAgents = (allUsers || []).filter(u => {
          if (!u) return false;
          const uRoute = u.routeId || u.route_id || u.ruta_id;
          const isAgent = u.role === 'Agente de Ruta' || u.role === 'agent';
          const uKey = String(u.username || '').trim().toLowerCase();
          if (!isAgent || String(uRoute || '') !== String(route.id) || !uKey || seenCardAgents.has(uKey)) return false;
          seenCardAgents.add(uKey);
          return true;
        });

        let agentsText = '';
        if (routeAgents.length > 0) {
          agentsText = routeAgents.map(a => `${a.name || a.username || 'Agente'} (${a.documentNumber || a.document_number || a.cedula || 'Sin Cédula'})`).join(', ');
        } else if (route.agentName || route.agent_name) {
          const firstFallbackName = String(route.agentName || route.agent_name).split(',')[0].trim();
          const isUnlinkedUser = (allUsers || []).some(u => u && String(u.name || '').trim().toLowerCase() === firstFallbackName.toLowerCase() && !u.routeId && !u.route_id);
          agentsText = (!isUnlinkedUser && firstFallbackName) ? firstFallbackName : 'Sin agentes asignados';
        } else {
          agentsText = 'Sin agentes asignados';
        }

        const capBaseVal = Number(route.capital || route.capital_base || route.capital_asignado || 0);

        const card = document.createElement('div');
        card.style.background = 'rgba(255, 255, 255, 0.02)';
        card.style.border = '1px solid var(--border-color)';
        card.style.borderRadius = '10px';
        card.style.padding = '1rem';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.gap = '0.75rem';
        card.style.transition = 'var(--transition-smooth)';

        card.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: start;">
            <div>
              <h4 style="color: #0f172a; font-weight: 700; margin: 0; font-size: 1rem;">${route.name}</h4>
              <p style="font-size: 0.75rem; color: #334155; margin: 0.25rem 0 0 0;">ID: ${route.id}</p>
            </div>
            <span style="font-size: 0.75rem; font-weight: 600; padding: 0.2rem 0.5rem; border-radius: 4px; background: rgba(0, 245, 212, 0.1); color: var(--accent); border: 1px solid rgba(0, 245, 212, 0.2);">${route.status || 'En Ruta'}</span>
          </div>
          
          <div style="font-size: 0.8rem; display: flex; flex-direction: column; gap: 0.25rem;">
            <div>
              <span style="color: #334155; font-weight: 600;">Capital Base:</span>
              <strong style="color: #334155; font-weight: 700;">$${capBaseVal.toLocaleString('es-CO')}</strong>
            </div>
            <div>
              <span style="color: #334155; font-weight: 600;">Agentes:</span>
              <span style="color: #1e293b; font-weight: 700;">${agentsText}</span>
            </div>
          </div>

          <div style="display: flex; gap: 0.5rem; margin-top: 0.5rem; flex-wrap: wrap;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="supervisorModule.openEditAgentCredentialsModal('${route.id}')" style="flex: 1; min-width: 110px; padding: 0.4rem; font-size: 0.75rem; border-color: rgba(16, 185, 129, 0.4); color: #10b981; background: rgba(16, 185, 129, 0.1);">🔐 Usuario y Contraseña</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="supervisorModule.openEditRouteModal('${route.id}')" style="flex: 1; min-width: 110px; padding: 0.4rem; font-size: 0.75rem; border-color: rgba(0, 245, 212, 0.2); color: var(--accent);">👤 Editar Personal</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="supervisorModule.handleDeleteRoute('${route.id}', '${route.name}')" style="flex: 1; min-width: 90px; padding: 0.4rem; font-size: 0.75rem; background-color: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: var(--color-rojo);">🗑️ Eliminar</button>
          </div>
        `;
        
        card.addEventListener('mouseenter', () => {
          card.style.borderColor = 'rgba(0, 245, 212, 0.3)';
          card.style.background = 'rgba(255, 255, 255, 0.03)';
        });
        card.addEventListener('mouseleave', () => {
          card.style.borderColor = 'var(--border-color)';
          card.style.background = 'rgba(255, 255, 255, 0.02)';
        });

        listContainer.appendChild(card);
      });
    } catch (err) {
      console.error(err);
      listContainer.innerHTML = `
        <div style="color: var(--color-rojo); text-align: center; font-size: 0.85rem; padding: 2rem;">
          ❌ Error al cargar las rutas.
        </div>
      `;
    }
  },

  // -------------------------------------------------------------------------
  // MODAL: EDITAR USUARIO Y CONTRASEÑA DEL AGENTE DE RUTA
  // -------------------------------------------------------------------------
  _escapeCredHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  async openEditAgentCredentialsModal(routeId) {
    if (!routeId) return;
    try {
      const [routes, allUsers] = await Promise.all([
        window.BulaPayDB.getRoutes(),
        window.BulaPayDB.getUsers(true)
      ]);
      const route = (routes || []).find(r => String(r.id) === String(routeId));
      if (!route) {
        alert('❌ No se encontró la ruta seleccionada.');
        return;
      }

      const seen = new Set();
      let routeAgents = (allUsers || []).filter(u => {
        if (!u) return false;
        const uRoute = u.routeId || u.route_id || u.ruta_id;
        const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
        const isAgent = roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';
        const uKey = String(u.username || '').trim().toLowerCase();
        if (!isAgent || String(uRoute || '') !== String(route.id) || !uKey || seen.has(uKey)) return false;
        seen.add(uKey);
        return true;
      });

      // Fallback por agentUsername / agentName si no estaba vinculado por routeId
      if (routeAgents.length === 0 && (route.agentUsername || route.agentName)) {
        const refUserLower = String(route.agentUsername || '').trim().toLowerCase();
        const refNameLower = String(route.agentName || '').split(',')[0].trim().toLowerCase();
        const fallbackAgent = (allUsers || []).find(u => {
          if (!u) return false;
          const uName = String(u.username || '').trim().toLowerCase();
          const fullName = String(u.name || '').trim().toLowerCase();
          return (refUserLower && uName === refUserLower) || (refNameLower && fullName === refNameLower);
        });
        if (fallbackAgent) routeAgents = [fallbackAgent];
      }

      if (routeAgents.length === 0) {
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            icon: 'info',
            title: 'Sin agente asignado',
            text: `La ruta "${route.name}" no tiene un agente asignado actualmente. Agrega uno desde "Editar Personal".`,
            confirmButtonColor: '#10b981'
          });
        } else {
          alert(`⚠️ La ruta "${route.name}" no tiene un agente asignado actualmente.`);
        }
        return;
      }

      this._editCredContext = {
        route,
        agents: routeAgents
      };

      let modal = document.getElementById('modal-edit-agent-credentials');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-edit-agent-credentials';
        modal.style.cssText = 'display: none; position: fixed; inset: 0; background: rgba(15, 23, 42, 0.72); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); z-index: 100500; align-items: center; justify-content: center; padding: 1rem; box-sizing: border-box;';
        modal.onclick = (ev) => {
          if (ev.target === modal) this.closeEditAgentCredentialsModal();
        };
        document.body.appendChild(modal);
      }

      const selectedAgent = routeAgents[0];
      const safeRouteName = this._escapeCredHtml(route.name || 'Ruta');
      const agentSelectorHtml = routeAgents.length > 1
        ? `
          <div style="margin-bottom: 0.9rem;">
            <label for="edit-cred-agent-select" style="display: block; font-size: 0.78rem; font-weight: 700; color: #334155; margin-bottom: 0.3rem;">Seleccionar Agente:</label>
            <select id="edit-cred-agent-select" onchange="supervisorModule.onEditCredAgentChange()" style="width: 100%; padding: 0.6rem 0.75rem; border: 1px solid #cbd5e1; border-radius: 10px; background: #f8fafc; color: #0f172a; font-size: 0.88rem; font-weight: 600; box-sizing: border-box;">
              ${routeAgents.map((a, i) => `<option value="${i}">${this._escapeCredHtml(a.name || a.username)} (${this._escapeCredHtml(a.username)})</option>`).join('')}
            </select>
          </div>
        `
        : `
          <div style="margin-bottom: 0.95rem; padding: 0.65rem 0.85rem; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 10px; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
            <div>
              <div style="font-size: 0.72rem; color: #047857; font-weight: 700; text-transform: uppercase;">Agente asignado</div>
              <div id="edit-cred-agent-display-name" style="font-size: 0.94rem; font-weight: 800; color: #0f172a;">${this._escapeCredHtml(selectedAgent.name || selectedAgent.username)}</div>
            </div>
            <span style="font-size: 0.72rem; font-weight: 700; color: #065f46; background: #d1fae5; padding: 0.2rem 0.55rem; border-radius: 999px;">${safeRouteName}</span>
          </div>
        `;

      modal.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="edit-cred-modal-title" style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; width: 100%; max-width: 430px; max-height: 90vh; overflow-y: auto; padding: 1.4rem; box-shadow: 0 24px 48px rgba(15, 23, 42, 0.28); color: #0f172a; box-sizing: border-box;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.75rem; margin-bottom: 1rem;">
            <h3 id="edit-cred-modal-title" style="margin: 0; font-size: 1.05rem; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 0.45rem;">
              <span>🔐</span> Editar Usuario y Contraseña
            </h3>
            <button type="button" onclick="supervisorModule.closeEditAgentCredentialsModal()" aria-label="Cerrar modal" style="background: #f1f5f9; border: none; color: #475569; width: 30px; height: 30px; border-radius: 50%; font-size: 1rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;">✕</button>
          </div>

          <form id="form-edit-agent-credentials" onsubmit="supervisorModule.saveAgentCredentialsForm(event)">
            ${agentSelectorHtml}

            <input type="hidden" id="edit-cred-old-username" value="${this._escapeCredHtml(selectedAgent.username || '')}">
            <input type="hidden" id="edit-cred-agent-name" value="${this._escapeCredHtml(selectedAgent.name || selectedAgent.username || '')}">

            <div style="margin-bottom: 0.9rem;">
              <label for="edit-cred-username" style="display: block; font-size: 0.8rem; font-weight: 700; color: #334155; margin-bottom: 0.3rem;">Usuario (Login):</label>
              <input type="text" id="edit-cred-username" value="${this._escapeCredHtml(selectedAgent.username || '')}" required autocomplete="off" placeholder="Usuario de acceso del agente" style="width: 100%; padding: 0.62rem 0.8rem; border: 1.5px solid #cbd5e1; border-radius: 10px; background: #ffffff; color: #0f172a; font-size: 0.9rem; font-weight: 600; outline: none; box-sizing: border-box;">
            </div>

            <div style="margin-bottom: 0.9rem;">
              <label for="edit-cred-password" style="display: block; font-size: 0.8rem; font-weight: 700; color: #334155; margin-bottom: 0.3rem;">Nueva Contraseña <span style="font-weight: 500; color: #64748b;">(opcional)</span>:</label>
              <div style="position: relative; display: flex; align-items: center;">
                <input type="password" id="edit-cred-password" autocomplete="new-password" placeholder="Déjalo en blanco si solo cambias el usuario" style="width: 100%; padding: 0.62rem 2.5rem 0.62rem 0.8rem; border: 1.5px solid #cbd5e1; border-radius: 10px; background: #ffffff; color: #0f172a; font-size: 0.88rem; outline: none; box-sizing: border-box;">
                <button type="button" onclick="supervisorModule.toggleEditCredPwdVisibility('edit-cred-password', this)" aria-label="Mostrar u ocultar contraseña" style="position: absolute; right: 8px; background: none; border: none; cursor: pointer; font-size: 1rem; padding: 0.2rem; color: #64748b;">👁️</button>
              </div>
            </div>

            <div style="margin-bottom: 1rem;">
              <label for="edit-cred-password-confirm" style="display: block; font-size: 0.8rem; font-weight: 700; color: #334155; margin-bottom: 0.3rem;">Confirmar Nueva Contraseña:</label>
              <div style="position: relative; display: flex; align-items: center;">
                <input type="password" id="edit-cred-password-confirm" autocomplete="new-password" placeholder="Repite la nueva contraseña" style="width: 100%; padding: 0.62rem 2.5rem 0.62rem 0.8rem; border: 1.5px solid #cbd5e1; border-radius: 10px; background: #ffffff; color: #0f172a; font-size: 0.88rem; outline: none; box-sizing: border-box;">
                <button type="button" onclick="supervisorModule.toggleEditCredPwdVisibility('edit-cred-password-confirm', this)" aria-label="Mostrar u ocultar confirmación" style="position: absolute; right: 8px; background: none; border: none; cursor: pointer; font-size: 1rem; padding: 0.2rem; color: #64748b;">👁️</button>
              </div>
            </div>

            <div id="edit-cred-error" style="display: none; margin-bottom: 0.9rem; padding: 0.6rem 0.8rem; border-radius: 8px; background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; font-size: 0.8rem; font-weight: 600;"></div>

            <div style="display: flex; justify-content: flex-end; gap: 0.6rem; border-top: 1px solid #e2e8f0; padding-top: 0.9rem;">
              <button type="button" onclick="supervisorModule.closeEditAgentCredentialsModal()" style="padding: 0.6rem 1.05rem; border-radius: 10px; border: 1px solid #cbd5e1; background: #f8fafc; color: #475569; font-weight: 700; font-size: 0.85rem; cursor: pointer;">Cancelar</button>
              <button type="submit" id="btn-save-agent-credentials" style="padding: 0.6rem 1.25rem; border-radius: 10px; border: none; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; font-weight: 800; font-size: 0.86rem; cursor: pointer; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);">Guardar Cambios</button>
            </div>
          </form>
        </div>
      `;

      modal.style.display = 'flex';
    } catch (err) {
      console.error('Error abriendo modal de credenciales:', err);
      alert('❌ No se pudo cargar la información del agente.');
    }
  },

  onEditCredAgentChange() {
    const sel = document.getElementById('edit-cred-agent-select');
    const ctx = this._editCredContext;
    if (!sel || !ctx || !Array.isArray(ctx.agents)) return;
    const idx = parseInt(sel.value, 10) || 0;
    const agent = ctx.agents[idx];
    if (!agent) return;
    const oldEl = document.getElementById('edit-cred-old-username');
    const nameEl = document.getElementById('edit-cred-agent-name');
    const userEl = document.getElementById('edit-cred-username');
    const pwdEl = document.getElementById('edit-cred-password');
    const confirmEl = document.getElementById('edit-cred-password-confirm');
    const errEl = document.getElementById('edit-cred-error');
    if (oldEl) oldEl.value = agent.username || '';
    if (nameEl) nameEl.value = agent.name || agent.username || '';
    if (userEl) userEl.value = agent.username || '';
    if (pwdEl) pwdEl.value = '';
    if (confirmEl) confirmEl.value = '';
    if (errEl) errEl.style.display = 'none';
  },

  toggleEditCredPwdVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    if (btnEl) btnEl.textContent = showing ? '👁️' : '🙈';
  },

  closeEditAgentCredentialsModal() {
    const modal = document.getElementById('modal-edit-agent-credentials');
    if (modal) modal.style.display = 'none';
  },

  async _cascadeAgentUsernameRefs(supabase, oldUsername, newUsername) {
    if (!supabase || !oldUsername || !newUsername || oldUsername === newUsername) return;
    const updates = [
      () => supabase.from('agentes_ruta').update({ username: newUsername }).eq('username', oldUsername),
      () => supabase.from('routes').update({ agentUsername: newUsername }).eq('agentUsername', oldUsername),
      () => supabase.from('clients').update({ agent_id: newUsername }).eq('agent_id', oldUsername),
      () => supabase.from('cartones').update({ agente_id: newUsername }).eq('agente_id', oldUsername),
      () => supabase.from('payments').update({ agent_id: newUsername }).eq('agent_id', oldUsername),
      () => supabase.from('cierres_jornada').update({ agent_id: newUsername }).eq('agent_id', oldUsername),
      () => supabase.from('jornadas_archivadas').update({ agent_id: newUsername }).eq('agent_id', oldUsername),
      () => supabase.from('bulapay_notificaciones').update({ target_username: newUsername }).eq('target_username', oldUsername),
      () => supabase.from('bulapay_notificaciones').update({ username: newUsername }).eq('username', oldUsername)
    ];
    for (const run of updates) {
      try { await run(); } catch (_) {}
    }
  },

  async saveAgentCredentialsForm(e) {
    if (e) e.preventDefault();
    const oldUsername = String(document.getElementById('edit-cred-old-username')?.value || '').trim();
    const agentName = String(document.getElementById('edit-cred-agent-name')?.value || oldUsername).trim();
    const newUsername = String(document.getElementById('edit-cred-username')?.value || '').trim();
    const newPassword = String(document.getElementById('edit-cred-password')?.value || '');
    const confirmPassword = String(document.getElementById('edit-cred-password-confirm')?.value || '');
    const errEl = document.getElementById('edit-cred-error');
    const saveBtn = document.getElementById('btn-save-agent-credentials');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.style.display = 'block';
      } else {
        alert(msg);
      }
    };

    if (errEl) errEl.style.display = 'none';

    if (!newUsername) {
      showErr('⚠️ El campo Usuario (Login) no puede estar vacío.');
      return;
    }
    if (/\s/.test(newUsername)) {
      showErr('⚠️ El usuario no puede contener espacios en blanco.');
      return;
    }
    if ((newPassword || confirmPassword) && newPassword !== confirmPassword) {
      showErr('⚠️ Las contraseñas no coinciden. Verifica ambos campos.');
      return;
    }
    if (newPassword && newPassword.length < 4) {
      showErr('⚠️ La nueva contraseña debe tener al menos 4 caracteres.');
      return;
    }

    const isUsernameChanged = newUsername !== oldUsername;
    const isDifferentCaseOrName = newUsername.toLowerCase() !== oldUsername.toLowerCase();
    if (!isUsernameChanged && !newPassword) {
      showErr('ℹ️ No realizaste cambios en el usuario ni en la contraseña.');
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = '⏳ Guardando...';
    }

    try {
      const supabase = await window.BulaPayDB.initSupabase();
      if (!supabase) {
        throw new Error('No se pudo conectar con Supabase en este momento.');
      }

      // 1. Validar que el nuevo usuario no esté repetido en otra cuenta (users / agentes_ruta)
      if (isDifferentCaseOrName) {
        const { data: existingUsers, error: checkErr } = await supabase
          .from('users')
          .select('username')
          .ilike('username', newUsername);
        if (checkErr) throw checkErr;

        const conflict = (existingUsers || []).find(
          u => u &&
               String(u.username || '').trim().toLowerCase() === newUsername.toLowerCase() &&
               String(u.username || '').trim().toLowerCase() !== oldUsername.toLowerCase()
        );
        if (conflict) {
          showErr(`⚠️ El usuario "${newUsername}" ya está registrado en otra cuenta. Elige uno diferente.`);
          return;
        }
      }

      // 2. Actualizar en Supabase (users + cascada a agentes_ruta y tablas relacionadas)
      const updatePayload = {};
      if (isUsernameChanged) updatePayload.username = newUsername;
      if (newPassword) updatePayload.password = newPassword;

      const { error: updError } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('username', oldUsername);

      if (updError) {
        if (isUsernameChanged && String(updError.code || '') === '23503') {
          const { data: fullRow, error: readErr } = await supabase
            .from('users')
            .select('*')
            .eq('username', oldUsername)
            .maybeSingle();
          if (readErr || !fullRow) throw updError;

          const clonedRow = { ...fullRow, ...updatePayload, username: newUsername };
          const { error: insErr } = await supabase.from('users').insert([clonedRow]);
          if (insErr) throw insErr;

          await this._cascadeAgentUsernameRefs(supabase, oldUsername, newUsername);
          await supabase.from('users').delete().eq('username', oldUsername);
        } else {
          throw updError;
        }
      } else if (isUsernameChanged) {
        await this._cascadeAgentUsernameRefs(supabase, oldUsername, newUsername);
      }

      // 3. Invalidar cachés locales y refrescar Gestión de Rutas
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache('users_');
        window.BulaPayDB.invalidateCache('routes_');
        window.BulaPayDB.invalidateCache('scope_');
      }
      this._cachedUsers = null;

      this.closeEditAgentCredentialsModal();

      const okMsg = `✅ Credenciales actualizadas correctamente para ${agentName}`;
      if (typeof Swal !== 'undefined') {
        await Swal.fire({
          icon: 'success',
          title: 'Credenciales Actualizadas',
          text: okMsg,
          confirmButtonColor: '#10b981'
        });
      } else {
        alert(okMsg);
      }

      await this.renderManageRoutesList();
    } catch (err) {
      console.error('Error actualizando credenciales del agente:', err);
      showErr(`❌ No se pudieron actualizar las credenciales: ${err && err.message ? err.message : err}`);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar Cambios';
      }
    }
  },

  async openInjectRouteCapitalModal(routeId, routeName) {
    await this.promptRecargaRutaConAviso(routeId, routeName, 'dashboard');
  },

  async openInjectFromModal(modalType) {
    const selectId = modalType === 'capital' ? 'modal-capital-route-select' : 'modal-cierre-route-select';
    const routeSelect = document.getElementById(selectId);
    let routeId = routeSelect ? routeSelect.value : null;

    const routes = (await window.BulaPayDB.getRoutes()) || [];

    if (!routeId || routeId === 'ALL') {
      if (routes.length === 1) {
        routeId = routes[0].id;
      } else if (routes.length > 1) {
        const inputOptions = {};
        routes.forEach(r => {
          inputOptions[r.id] = `Ruta: ${r.name} (${r.agentName || 'Sin agente'})`;
        });

        if (typeof Swal !== 'undefined') {
          const { value: chosenRoute } = await Swal.fire({
            title: '🟢 Seleccionar Ruta para Inyectar Capital',
            text: 'Elija la ruta a la cual desea agregar fondos:',
            input: 'select',
            inputOptions: inputOptions,
            inputPlaceholder: 'Seleccione una ruta...',
            showCancelButton: true,
            confirmButtonText: 'Continuar',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#10b981',
            background: '#0f172a',
            color: '#fff'
          });
          if (!chosenRoute) return;
          routeId = chosenRoute;
        } else {
          const chosen = prompt('Ingrese el nombre o ID de la ruta a recargar:');
          const found = routes.find(r => r.id === chosen || r.name.toLowerCase() === (chosen || '').toLowerCase());
          if (!found) return;
          routeId = found.id;
        }
      } else {
        alert('No hay rutas registradas para recargar fondos.');
        return;
      }
    }

    const targetRoute = routes.find(r => String(r.id) === String(routeId));
    const routeName = targetRoute ? targetRoute.name : 'Ruta';
    await this.promptRecargaRutaConAviso(routeId, routeName, modalType);
  },

  async promptRecargaRutaConAviso(routeId, routeName, modalType) {
    if (typeof Swal === 'undefined') {
      const amountStr = prompt(`💵 AGREGAR FONDO A LA RUTA "${routeName}"\n\n⚠️ AVISO DE RESPONSABILIDAD:\nComo supervisor, usted es el único responsable de auditar y custodiar los ingresos físicos reales y de garantizar la entrega real del dinero en efectivo en el bolsillo del agente.\n\nIngrese el monto a inyectar ($):`);
      if (!amountStr) return;
      const amount = parseFloat(amountStr.replace(/\D/g, '')) || 0;
      if (amount <= 0) return alert('Monto inválido.');

      const confirmDelivery = confirm(`⚠️ CONFIRMACIÓN DE ENTREGA FÍSICA:\n\n¿Confirma que entrega físicamente $${amount.toLocaleString('es-CO')} en efectivo real a la ruta "${routeName}"?\n\nUsted es el único responsable del efectivo físico.`);
      if (!confirmDelivery) return;

      try {
        await window.BulaPayDB.injectCapitalToRoute(routeId, amount, "Inyección de fondos de ruta por supervisor");
        alert(`✅ Capital de $${amount.toLocaleString('es-CO')} agregado con éxito a la ruta "${routeName}".`);
        if (modalType === 'capital') {
          await this.populateKpiCapitalModal();
        } else if (modalType === 'cierre') {
          await this.calculateCierreCaja();
        }
        await this.renderDashboard();
        await this.renderManageRoutesList();
      } catch (e) {
        alert('Error al inyectar capital: ' + (e.message || e));
      }
      return;
    }

    const { value: formValues } = await Swal.fire({
      title: `➕ Agregar Fondo a la Ruta`,
      html: `
        <div style="text-align: left; margin-bottom: 0.75rem;">
          <label style="font-size: 0.8rem; font-weight: 600; color: #94a3b8; display: block; margin-bottom: 0.2rem;">Ruta Seleccionada</label>
          <div style="padding: 0.6rem; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 6px; font-weight: 700; color: #38bdf8;">
            🛣️ ${routeName}
          </div>
        </div>

        <div style="text-align: left; margin-bottom: 0.75rem;">
          <label for="swal-inject-route-amount" style="font-size: 0.8rem; font-weight: 600; color: #94a3b8; display: block; margin-bottom: 0.2rem;">Monto a Recargar ($)</label>
          <input id="swal-inject-route-amount" type="text" inputmode="numeric" class="swal2-input" placeholder="Ej. 500.000" style="width: 100%; margin: 0; font-size: 1.15rem; font-weight: 800; color: #10b981;">
        </div>

        <!-- AVISO DE RESPONSABILIDAD DEL EFECTIVO FÍSICO -->
        <div style="background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.4); border-left: 4px solid #f59e0b; border-radius: 8px; padding: 0.75rem 0.85rem; font-size: 0.8rem; color: #fbbf24; text-align: left; line-height: 1.45; margin-top: 0.85rem;">
          <strong>⚠️ Aviso de Responsabilidad del Efectivo Físico:</strong><br>
          Esta recarga aumentará el saldo disponible en caja de la ruta. Como supervisor, usted es el <u>único responsable</u> de auditar, custodiar y verificar la entrega real de los billetes físicos en el bolsillo del agente de la ruta.
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Confirmar y Recargar Fondos',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#10b981',
      cancelButtonColor: '#64748b',
      background: '#0f172a',
      color: '#fff',
      didOpen: () => {
        const input = document.getElementById('swal-inject-route-amount');
        if (input) {
          input.focus();
          input.addEventListener('input', (e) => {
            const raw = e.target.value.replace(/\D/g, '');
            e.target.value = raw ? parseInt(raw, 10).toLocaleString('es-CO') : '';
          });
        }
      },
      preConfirm: () => {
        const raw = document.getElementById('swal-inject-route-amount')?.value.replace(/\D/g, '');
        const amount = parseInt(raw, 10) || 0;
        if (amount <= 0) {
          Swal.showValidationMessage('Por favor ingrese un monto válido mayor a 0');
          return false;
        }
        return { amount };
      }
    });

    if (formValues && formValues.amount > 0) {
      try {
        await window.BulaPayDB.injectCapitalToRoute(routeId, formValues.amount, "Recarga de fondos por supervisor");
        await Swal.fire({
          icon: 'success',
          title: '✅ Fondo Agregado con Éxito',
          html: `Se recargaron <b style="color:#10b981;">$${formValues.amount.toLocaleString('es-CO')}</b> a la ruta <b>${routeName}</b>.<br><br>
                 <span style="font-size:0.8rem; color:#94a3b8;">El agente ya cuenta con este saldo disponible en caja para colocar préstamos y renovaciones.</span>`,
          confirmButtonColor: '#10b981',
          background: '#0f172a',
          color: '#fff'
        });

        if (modalType === 'capital') {
          await this.populateKpiCapitalModal();
        } else if (modalType === 'cierre') {
          await this.calculateCierreCaja();
        }
        await this.renderDashboard();
        await this.renderManageRoutesList();
      } catch (err) {
        Swal.fire({
          icon: 'error',
          title: '❌ Error al Recargar',
          text: err.message || JSON.stringify(err),
          confirmButtonColor: '#ef4444',
          background: '#0f172a',
          color: '#fff'
        });
      }
    }
  },

  async handleDeleteRoute(routeId, routeName) {
    if (!(await window.showCrediConfirm(`¿Está seguro de que desea eliminar la ruta "${routeName}"?\nEsta acción también eliminará permanentemente todos los agentes de ruta asociados y desvinculará a los clientes de esta ruta.`, "BulaPay"))) {
      return;
    }

    try {
      await window.BulaPayDB.deleteRoute(routeId);
      alert(`✅ Ruta "${routeName}" eliminada con éxito.`);
      await this.renderDashboard();
      await this.renderManageRoutesList();
      await this.initMapRouteFilter();
    } catch (err) {
      console.error(err);
      const errorMsg = err.message || err.details || JSON.stringify(err);
      alert(`❌ Error al eliminar la ruta de Supabase:\n${errorMsg}`);
    }
  },

  editingRouteId: null,

  async openEditRouteModal(routeId) {
    this.editingRouteId = routeId;
    const subtitle = document.getElementById('edit-route-modal-subtitle');
    const container = document.getElementById('edit-route-current-agents');
    
    if (!container) return;

    container.innerHTML = `
      <div style="color: var(--text-secondary); font-size: 0.8rem; text-align: center; padding: 1rem;">
        Cargando agentes...
      </div>
    `;

    try {
      const routes = await window.BulaPayDB.getRoutes(true);
      const route = (routes || []).find(r => String(r.id) === String(routeId)) || await window.BulaPayDB.getRouteById(routeId);
      if (!route) {
        alert('❌ No se encontró la ruta especificada.');
        this.closeEditRouteModal();
        return;
      }

      if (subtitle) {
        subtitle.textContent = `Gestión de agentes para la ruta: ${route.name}`;
      }

      const allUsers = await this.getCachedUsers(true);
      const seenEditAgents = new Set();
      const routeAgents = (allUsers || []).filter(u => {
        if (!u) return false;
        const isAgent = u.role === 'Agente de Ruta' || u.role === 'agent';
        const uRoute = String(u.routeId || u.route_id || u.ruta_id || '').trim();
        const uKey = String(u.username || '').trim().toLowerCase();
        if (!isAgent || uRoute !== String(routeId) || !uKey || seenEditAgents.has(uKey)) return false;
        seenEditAgents.add(uKey);
        return true;
      });

      // Si no hay filas activas en users pero routes aún conserva un username legado, mostrarlo individualmente para permitir desvincularlo
      if (routeAgents.length === 0 && route.agentUsername) {
        const rawUsers = String(route.agentUsername).split(',').map(s => s.trim()).filter(Boolean);
        const rawNames = route.agentName ? String(route.agentName).split(',').map(s => s.trim()) : [];
        rawUsers.forEach((uName, idx) => {
          const uKey = uName.toLowerCase();
          if (!uKey || seenEditAgents.has(uKey)) return;
          const matchedInDb = (allUsers || []).find(u => u && String(u.username || '').trim().toLowerCase() === uKey);
          if (matchedInDb && !matchedInDb.routeId && !matchedInDb.route_id) return;
          seenEditAgents.add(uKey);
          routeAgents.push({
            username: uName,
            name: rawNames[idx] || uName,
            documentNumber: (matchedInDb && matchedInDb.documentNumber) || 'Sin Cédula'
          });
        });
      }

      container.innerHTML = '';
      if (routeAgents.length === 0) {
        container.innerHTML = `
          <div style="color: var(--text-secondary); font-size: 0.8rem; text-align: center; padding: 1rem; border: 1px dashed var(--border-color); border-radius: 6px;">
            No hay agentes asignados a esta ruta.
          </div>
        `;
      } else {
        routeAgents.forEach(agent => {
          const item = document.createElement('div');
          item.style.display = 'flex';
          item.style.justifyContent = 'space-between';
          item.style.alignItems = 'center';
          item.style.background = 'rgba(255, 255, 255, 0.02)';
          item.style.border = '1px solid var(--border-color)';
          item.style.borderRadius = '8px';
          item.style.padding = '0.5rem 0.75rem';

          item.innerHTML = `
            <div>
              <strong style="color: white; font-size: 0.85rem;">${agent.name}</strong>
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Cédula: ${agent.documentNumber || 'Sin Cédula'} | Usuario: ${agent.username}</div>
            </div>
            <button type="button" onclick="supervisorModule.removeAgentFromRoute('${agent.username}', '${routeId}')" style="background: transparent; border: none; color: var(--color-rojo); cursor: pointer; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; padding: 0.25rem;">Desvincular</button>
          `;
          container.appendChild(item);
        });
      }

      document.getElementById('modal-edit-route-agents').classList.add('active');
    } catch (err) {
      console.error(err);
      alert('❌ Error al cargar el personal de la ruta.');
    }
  },

  closeEditRouteModal() {
    const modal = document.getElementById('modal-edit-route-agents');
    if (modal) {
      modal.classList.remove('active');
    }
    const form = document.getElementById('form-modal-add-agent');
    if (form) form.reset();
    this.editingRouteId = null;
  },

  async removeAgentFromRoute(username, routeId) {
    if (!(await window.showCrediConfirm(`¿Está seguro de que desea desvincular al agente "${username}" de esta ruta?\nSu historial de cobros y cartones anteriores se conservará intacto.`, "BulaPay"))) {
      return;
    }

    try {
      await window.BulaPayDB.unlinkAgentFromRoute(username, routeId);

      // Limpiar cachés en memoria y selección si apuntaba al agente desvinculado
      this.cachedUsers = null;
      if (this.selectedAuditAgentUsername && String(this.selectedAuditAgentUsername).trim().toLowerCase() === String(username || '').trim().toLowerCase()) {
        this.selectedAuditAgentUsername = null;
        const detailSection = document.getElementById('modal-agent-detail-section');
        if (detailSection) detailSection.style.display = 'none';
      }

      await this.getCachedUsers(true);
      await window.BulaPayDB.getRoutes(true);

      // Refrescar de inmediato modal de personal, tarjetas, progreso en vivo, mapa y modal de agentes activos
      await this.openEditRouteModal(routeId);
      await this.renderManageRoutesList();
      await this.renderDashboard();
      await this.initMapRouteFilter();
      await this.updateMapMarkers();
      await this.filterModalAgents();
    } catch (err) {
      console.error(err);
      const errorMsg = err.message || err.details || JSON.stringify(err);
      alert(`❌ Error al desvincular el agente:\n${errorMsg}`);
    }
  },

  async handleAddAgentFromModal() {
    const routeId = this.editingRouteId;
    if (!routeId) return;

    const nameInput = document.getElementById('modal-new-agent-name');
    const cedulaInput = document.getElementById('modal-new-agent-cedula');
    const usernameInput = document.getElementById('modal-new-agent-username');
    const passwordInput = document.getElementById('modal-new-agent-password');

    if (!nameInput || !cedulaInput || !usernameInput || !passwordInput) return;

    const name = nameInput.value.trim();
    const cedula = cedulaInput.value.trim();
    const username = usernameInput.value.trim().toLowerCase();
    const password = passwordInput.value;

    try {
      // Validar si el usuario ya existe en Supabase
      const existingUser = await window.BulaPayDB.getUserByUsername(username, true);
      if (existingUser) {
        alert(`❌ El nombre de usuario "${username}" ya está registrado.`);
        return;
      }

      const supervisorUser = window.BulaPayDB.getCurrentUser();
      if (!supervisorUser || !supervisorUser.username) {
        alert('❌ Sesión de supervisor no válida. Inicie sesión nuevamente.');
        return;
      }

      // Desvincular al responsable anterior de la ruta (conservando su historial) para evitar duplicados y nombres concatenados
      await window.BulaPayDB.clearRouteCurrentAgents(routeId, username);

      // Guardar nuevo agente responsable de la ruta
      const newAgent = {
        username: username,
        password: password,
        name: name,
        role: 'Agente de Ruta',
        supervisor: supervisorUser.username,
        supervisor_id: supervisorUser.username,
        routeId: routeId,
        documentType: 'CC',
        documentNumber: cedula,
        fecha_vencimiento: supervisorUser.fecha_vencimiento || (supervisorUser.fecha_corte ? (String(supervisorUser.fecha_corte).includes('T') ? supervisorUser.fecha_corte : `${supervisorUser.fecha_corte}T23:59:59.999Z`) : null),
        fecha_corte: supervisorUser.fecha_corte || (supervisorUser.fecha_vencimiento ? String(supervisorUser.fecha_vencimiento).split('T')[0] : null)
      };

      await window.BulaPayDB.saveUser(newAgent);

      // Registrar únicamente al nuevo agente como responsable activo en la tabla routes (sin concatenar anteriores)
      await window.BulaPayDB.updateRouteAgents(routeId, username, name);

      this.cachedUsers = null;
      await this.getCachedUsers(true);
      await window.BulaPayDB.getRoutes(true);

      alert(`✅ Agente "${name}" registrado y asignado como responsable activo de la ruta.`);
      
      // Limpiar formulario del modal
      document.getElementById('form-modal-add-agent').reset();

      // Refrescar todas las vistas: modal de personal, tarjetas, progreso en vivo, mapa y modal de agentes activos
      await this.openEditRouteModal(routeId);
      await this.renderManageRoutesList();
      await this.renderDashboard();
      await this.initMapRouteFilter();
      await this.updateMapMarkers();
      await this.filterModalAgents();
    } catch (err) {
      console.error(err);
      const errorMsg = err.message || err.details || JSON.stringify(err);
      alert(`❌ Error al agregar y asignar el agente:\n${errorMsg}`);
    }
  },

  async openScheduleModal() {
    if (this._bulaTourActive && this._bulaTourStep === 5) {
      if (this._bulaNewRouteMasterCtx) {
        this._pendingMasterTourAfterScheduleModal = this._bulaNewRouteMasterCtx;
        this._bulaNewRouteMasterCtx = null;
      }
      this.completeBulaTour();
    }
    const modal = document.getElementById('modal-route-schedule');
    if (!modal) return;
    
    modal.classList.add('active');
    
    try {
      const routes = await window.BulaPayDB.getRoutes();
      
      let openingTime = '06:00';
      let closingTime = '18:00';
      let workingDays = 'Mon-Sat';
      if (routes && routes.length > 0) {
        if (routes[0].opening_time) openingTime = routes[0].opening_time;
        if (routes[0].closing_time) closingTime = routes[0].closing_time;
        if (routes[0].workingDays) {
          workingDays = routes[0].workingDays;
        } else {
          const supId = window.BulaPayDB.getSupervisorId();
          const localVal = localStorage.getItem(`workingDays_${supId}`);
          if (localVal) workingDays = localVal;
        }
      }
      
      document.getElementById('schedule-opening-time').value = openingTime;
      document.getElementById('schedule-closing-time').value = closingTime;
      
      // Mapear días a español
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
          // Si no es JSON (ej. "Mon-Sat" o "Lunes-Sábado"), procesarlo como rango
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

      this.startDay = startDay;
      this.endDay = endDay;

      const startSelect = document.getElementById('schedule-start-day');
      const endSelect = document.getElementById('schedule-end-day');

      if (startSelect) {
        startSelect.value = this.startDay;
        startSelect.onchange = (e) => {
          this.startDay = e.target.value;
        };
      }
      if (endSelect) {
        endSelect.value = this.endDay;
        endSelect.onchange = (e) => {
          this.endDay = e.target.value;
        };
      }
      
      this.renderScheduleExtensions(routes);
    } catch (err) {
      console.error("Error al abrir modal de horario:", err);
    }
  },
  
  closeScheduleModal() {
    const modal = document.getElementById('modal-route-schedule');
    if (modal) modal.classList.remove('active');

    if (this._pendingMasterTourAfterScheduleModal) {
      const routeCtx = this._pendingMasterTourAfterScheduleModal;
      this._pendingMasterTourAfterScheduleModal = null;
      if (window.bulaMasterTour && typeof window.bulaMasterTour.startForNewRoute === 'function') {
        window.bulaMasterTour.startForNewRoute(routeCtx);
      }
    }
  },
  
  renderScheduleExtensions(routes) {
    const listContainer = document.getElementById('schedule-extensions-list');
    if (!listContainer) return;
    
    listContainer.innerHTML = '';
    if (!routes || routes.length === 0) {
      listContainer.innerHTML = `
        <div style="color: var(--text-secondary); text-align: center; font-size: 0.8rem; padding: 1rem;">
          No hay rutas activas para habilitar prórrogas.
        </div>
      `;
      return;
    }
    
    routes.forEach(route => {
      const item = document.createElement('div');
      item.style.display = 'flex';
      item.style.justifyContent = 'space-between';
      item.style.alignItems = 'center';
      item.style.background = 'rgba(255, 255, 255, 0.02)';
      item.style.border = '1px solid var(--border-color)';
      item.style.borderRadius = '8px';
      item.style.padding = '0.75rem';
      
      const hasExtension = !!route.has_extension;
      
      item.innerHTML = `
        <div>
          <h5 style="margin: 0; color: white; font-size: 0.85rem;">Ruta: ${route.name}</h5>
          <span style="font-size: 0.75rem; color: var(--text-secondary);">Agente: ${route.agentName || 'Sin asignar'}</span>
        </div>
        <button class="btn ${hasExtension ? 'btn-accent' : 'btn-secondary'}" 
                onclick="supervisorModule.toggleExtension('${route.id}', ${hasExtension})" 
                style="width: auto; padding: 0.35rem 0.75rem; font-size: 0.75rem; border-color: ${hasExtension ? 'rgba(0, 245, 212, 0.3)' : 'rgba(255,255,255,0.1)'}; color: ${hasExtension ? 'var(--accent)' : 'var(--text-secondary)'};">
          ${hasExtension ? '🔴 Deshabilitar' : '🟢 Prórroga'}
        </button>
      `;
      listContainer.appendChild(item);
    });
  },
  
  async saveRouteSchedule(event) {
    event.preventDefault();
    const openingTime = document.getElementById('schedule-opening-time').value;
    const closingTime = document.getElementById('schedule-closing-time').value;
    
    const startSelect = document.getElementById('schedule-start-day');
    const endSelect = document.getElementById('schedule-end-day');
    
    const startDay = startSelect ? startSelect.value : (this.startDay || 'Lunes');
    const endDay = endSelect ? endSelect.value : (this.endDay || 'Sábado');
    
    // Guardar en el estado local
    this.startDay = startDay;
    this.endDay = endDay;
    
    try {
      await window.BulaPayDB.updateRoutesSchedule(openingTime, closingTime, startDay, endDay);
      alert("Horario guardado correctamente");
      
      // Forzar actualización inmediata del reloj si el agente comparte sesión
      if (window.app && typeof window.app.updateClockAndTime === 'function') {
        await window.app.updateClockAndTime();
      }
      
      this.closeScheduleModal();
    } catch (err) {
      console.error("Error al guardar horario en base de datos:", err);
      alert("❌ Error al guardar el horario.");
    }
  },
  
  async toggleExtension(routeId, currentStatus) {
    try {
      await window.BulaPayDB.toggleRouteExtension(routeId, !currentStatus);
      
      // Recargar lista del modal
      const routes = await window.BulaPayDB.getRoutes();
      this.renderScheduleExtensions(routes);
      
      // Forzar actualización inmediata del reloj si el agente comparte sesión
      if (window.app && typeof window.app.updateClockAndTime === 'function') {
        await window.app.updateClockAndTime();
      }
    } catch (err) {
      console.error("Error al cambiar prórroga:", err);
      alert("❌ Error al actualizar la prórroga.");
    }
  },

  switchCommerceTab(tab) {
    const btnSale = document.getElementById('btn-commerce-tab-sale');
    const btnPayment = document.getElementById('btn-commerce-tab-payment');
    const panelSale = document.getElementById('commerce-tab-sale');
    const panelPayment = document.getElementById('commerce-tab-payment');
    
    if (tab === 'sale') {
      btnSale.classList.add('active');
      btnSale.style.backgroundColor = 'var(--bg-primary)';
      btnSale.style.color = 'var(--accent)';
      
      btnPayment.classList.remove('active');
      btnPayment.style.backgroundColor = 'transparent';
      btnPayment.style.color = 'var(--text-secondary)';
      
      panelSale.style.display = 'block';
      panelPayment.style.display = 'none';
    } else {
      btnPayment.classList.add('active');
      btnPayment.style.backgroundColor = 'var(--bg-primary)';
      btnPayment.style.color = 'var(--accent)';
      
      btnSale.classList.remove('active');
      btnSale.style.backgroundColor = 'transparent';
      btnSale.style.color = 'var(--text-secondary)';
      
      panelSale.style.display = 'none';
      panelPayment.style.display = 'block';
    }
  },

  handleCategoryChange() {
    const category = document.getElementById('sale-product-category').value;
    const otherWrapper = document.getElementById('sale-product-category-other-wrapper');
    const otherInput = document.getElementById('sale-product-category-other');
    if (category === 'Otros') {
      otherWrapper.style.display = 'block';
      otherInput.setAttribute('required', '');
    } else {
      otherWrapper.style.display = 'none';
      otherInput.removeAttribute('required');
    }
  },

  formatPriceInput(input) {
    let value = input.value.replace(/\D/g, '');
    if (value) {
      value = Number(value).toLocaleString('es-CO');
    }
    input.value = value;
  },

  async registerCommerceSale(event) {
    event.preventDefault();
    
    const productName = document.getElementById('sale-product-name').value.trim();
    const categorySelect = document.getElementById('sale-product-category').value;
    const categoryOther = document.getElementById('sale-product-category-other').value.trim();
    const category = categorySelect === 'Otros' ? categoryOther : categorySelect;
    
    const priceRaw = document.getElementById('sale-product-price').value.replace(/\./g, '');
    const price = parseFloat(priceRaw) || 0;
    
    const installments = parseInt(document.getElementById('sale-installments').value);
    const periodicity = document.getElementById('sale-periodicity').value;
    
    const name = document.getElementById('sale-client-name').value.trim();
    const cedula = document.getElementById('sale-client-cedula').value.trim();
    const email = document.getElementById('sale-client-email').value.trim();
    const phone = document.getElementById('sale-client-phone').value.trim();
    
    const currentUser = window.BulaPayDB.getCurrentUser();
    const supervisor_id = currentUser ? currentUser.username : 'admin';
    
    const newClient = {
      cedula: String(cedula),
      name,
      phone,
      email,
      city: 'Comercio',
      zone: periodicity,
      risk: 'Verde',
      totalDebt: price,
      outstanding: price,
      installmentsCount: installments,
      installmentAmount: Math.round(price / installments),
      routeId: null,
      agent_id: null,
      supervisor_id: supervisor_id,
      product_name: productName,
      product_category: category
    };
    
    try {
      const existing = await window.BulaPayDB.getCommerceBuyerByCedula(cedula);
      if (existing) {
        alert('Error: Esta cédula ya está registrada como comprador en el comercio.');
        return;
      }
      
      await window.BulaPayDB.saveCommerceBuyer(newClient);
      
      const cardLink = `${window.location.origin}${window.location.pathname}?view=customer&id=${cedula}`;
      
      // Llamada comentada/vacía para futura integración
      this.sendDigitalCardEmail(email, cardLink);
      
      alert('🎉 Venta registrada con éxito y Cartón Digital generado!');
      document.getElementById('form-commerce-sale').reset();
      const otherWrapper = document.getElementById('sale-product-category-other-wrapper');
      if (otherWrapper) otherWrapper.style.display = 'none';
      
      await this.renderDashboard();
    } catch (err) {
      console.error(err);
      const isUniqueViolation = err && (
        err.code === '23505' || 
        (err.message && err.message.includes('23505')) ||
        (err.details && err.details.includes('already exists'))
      );
      
      if (isUniqueViolation) {
        alert('Error: Esta cédula ya está registrada como comprador en el comercio.');
      } else {
        alert('❌ Error al registrar la venta.');
      }
    }
  },
  
  sendDigitalCardEmail(clientEmail, cardLink) {
    // Función vacía para futura integración de correos de cartón digital
    // console.log(`[Email Integration] Enviando cartón digital a ${clientEmail}: ${cardLink}`);
  },

  async searchCommerceClientPayment() {
    const cedula = document.getElementById('commerce-search-cedula').value.trim();
    if (!cedula) {
      alert('⚠️ Ingrese una cédula.');
      return;
    }
    
    try {
      const client = await window.BulaPayDB.getClientByCedula(cedula);
      const resultsDiv = document.getElementById('commerce-payment-results');
      const placeholderDiv = document.getElementById('commerce-payment-placeholder');
      
      if (!client) {
        alert('❌ Comprador no encontrado.');
        if (resultsDiv) resultsDiv.style.display = 'none';
        if (placeholderDiv) placeholderDiv.style.display = 'block';
        return;
      }
      
      if (placeholderDiv) placeholderDiv.style.display = 'none';
      if (resultsDiv) {
        resultsDiv.style.display = 'block';
        await this.renderCommerceLedgerGrid(client, resultsDiv);
      }
    } catch (err) {
      console.error(err);
      alert('❌ Error al buscar comprador.');
    }
  },

  async renderCommerceLedgerGrid(client, container) {
    container.innerHTML = `
      <div style="background-color: var(--bg-secondary); border-radius: 8px; padding: 0.75rem; margin-bottom: 1rem; font-size: 0.8rem; border: 1px solid var(--border-color);">
        <div><strong>Comprador:</strong> ${client.name}</div>
        <div><strong>Producto:</strong> ${client.product_name || 'N/A'}</div>
        <div><strong>Saldo Pendiente:</strong> $${Number(client.outstanding).toLocaleString('es-CO')}</div>
        <div><strong>Cuota Regular:</strong> $${Number(client.installmentAmount).toLocaleString('es-CO')}</div>
      </div>
      <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem;" id="commerce-ledger-cells">
      </div>
    `;
    
    const cellsGrid = document.getElementById('commerce-ledger-cells');
    const totalInstallments = client.installmentsCount || 5;
    const installmentAmount = client.installmentAmount || 100000;
    
    const payments = await window.BulaPayDB.getPaymentsByClient(client.cedula);
    const paidInstallments = payments
      .filter(p => p.status === 'Pagado' || p.status === 'Abonado' || Number(p.amount) > 0)
      .map(p => p.installmentNumber);
      
    for (let i = 1; i <= totalInstallments; i++) {
      const cell = document.createElement('div');
      cell.classList.add('payment-card-cell');
      
      const isPaid = paidInstallments.includes(i);
      
      if (isPaid) {
        cell.classList.add('pagado');
        cell.style.backgroundColor = 'var(--color-verde)';
        cell.style.color = 'var(--bg-primary)';
        cell.style.padding = '0.5rem';
        cell.style.borderRadius = '6px';
        cell.style.fontSize = '0.75rem';
        cell.style.textAlign = 'center';
        cell.innerHTML = `Cuota ${i}<br>✔`;
      } else {
        cell.classList.add('pendiente');
        cell.style.backgroundColor = 'var(--bg-secondary)';
        cell.style.border = '1px solid var(--border-color)';
        cell.style.padding = '0.5rem';
        cell.style.borderRadius = '6px';
        cell.style.fontSize = '0.75rem';
        cell.style.textAlign = 'center';
        cell.style.cursor = 'pointer';
        cell.innerHTML = `Cuota ${i}<br>$${Number(installmentAmount).toLocaleString('es-CO')}`;
        
        cell.addEventListener('click', async () => {
          if (await window.showCrediConfirm(`¿Marcar cuota ${i} como PAGADA por $${Number(installmentAmount).toLocaleString('es-CO')}?`, "BulaPay")) {
            await this.payCommerceInstallment(client, i, installmentAmount);
            await this.renderCommerceLedgerGrid(client, container);
          }
        });
      }
      cellsGrid.appendChild(cell);
    }
  },
  
  async payCommerceInstallment(client, installmentNumber, amount) {
    const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Comercio' };
    
    try {
      const newPayment = {
        clientCedula: client.cedula,
        installmentNumber: installmentNumber,
        amount: amount,
        date: new Date().toISOString().split('T')[0],
        agentName: currentUser.name,
        status: 'Pagado'
      };
      
      await window.BulaPayDB.addPayment(newPayment);
      
      this.sendPaymentReceiptEmail(client.email, {
        clientName: client.name,
        productName: client.product_name,
        installmentNumber: installmentNumber,
        amount: amount
      });
      
      const updatedClient = await window.BulaPayDB.getClientByCedula(client.cedula);
      if (updatedClient && Number(updatedClient.outstanding) <= 0) {
        await window.BulaPayDB.checkAndHandleLastInstallment(updatedClient, async () => {
          await this.renderDashboard();
        });
      } else {
        alert(`✅ Pago de la cuota ${installmentNumber} registrado con éxito.`);
        await this.renderDashboard();
      }
    } catch (err) {
      console.error(err);
      alert('❌ Error al registrar el pago.');
    }
  },
  
  sendPaymentReceiptEmail(clientEmail, paymentDetails) {
    // Función vacía para futura integración de correos de recibo de pago
    // console.log(`[Email Integration] Enviando recibo a ${clientEmail}:`, paymentDetails);
  },

  async openCommerceModal(type) {
    try {
      const modal = document.getElementById('modal-commerce-details');
      const title = document.getElementById('commerce-modal-title');
      const content = document.getElementById('commerce-modal-content');
      
      if (!modal || !title || !content) return;
      
      // Abrir modal e inyectar spinner de carga inmediatamente para evitar lag visual
      modal.style.display = 'flex';
      modal.classList.add('active');
      
      content.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 3rem; gap: 1rem;">
          <div style="border: 4px solid rgba(16, 185, 129, 0.1); border-left-color: var(--primary); border-radius: 50%; width: 36px; height: 36px; animation: spin 1s linear infinite;"></div>
          <p style="color: var(--text-secondary); font-size: 0.9rem; font-weight: 500;">Cargando información...</p>
        </div>
      `;

      let clients = [];
      try {
        clients = await window.BulaPayDB.getCommerceBuyers();
      } catch (dbErr) {
        console.error("Error al obtener clientes de comercio:", dbErr);
        clients = [];
      }
      
      if (type === 'clients') {
        title.textContent = '👥 Clientes Registrados';
        
        if (!clients || clients.length === 0) {
          content.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 2rem;">No hay clientes registrados.</p>';
        } else {
          let html = `<div class="commerce-list">`;
          clients.forEach(c => {
            const outstandingValue = Number(c.outstanding || 0);
            const isSaldado = outstandingValue <= 0;
            const badgeClass = isSaldado ? 'commerce-badge-pagado' : 'commerce-badge-proceso';
            const badgeText = isSaldado ? '✔ Pagado' : '⏳ En Proceso';
            html += `
              <div class="commerce-card-item" onclick="supervisorModule.showCommerceClientDetails('${c.cedula}')">
                <div class="commerce-card-left">
                  <div class="commerce-card-name">${c.name}</div>
                  <div class="commerce-card-sub">Cédula: ${c.cedula}</div>
                </div>
                <div class="commerce-card-right">
                  <div class="commerce-card-value">$${Number(c.totalDebt || 0).toLocaleString('es-CO')}</div>
                  <span class="commerce-badge ${badgeClass}">${badgeText}</span>
                </div>
              </div>
            `;
          });
          html += `</div>`;
          content.innerHTML = html;
        }
      } else if (type === 'products') {
        title.textContent = '📦 Productos Vendidos';
        const products = clients || [];
        
        if (products.length === 0) {
          content.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 2rem;">No hay productos registrados.</p>';
        } else {
          let html = `<div class="commerce-list">`;
          products.forEach(p => {
            const productName = p.product_name || 'Producto General';
            html += `
              <div class="commerce-card-item" onclick="supervisorModule.showCommerceProductDetails('${p.cedula}')">
                <div class="commerce-card-left">
                  <div class="commerce-card-name">${productName}</div>
                  <div class="commerce-card-sub">Comprador: ${p.name} | Cat: ${p.product_category || 'Otros'}</div>
                </div>
                <div class="commerce-card-right">
                  <div class="commerce-card-value">$${Number(p.totalDebt || 0).toLocaleString('es-CO')}</div>
                  <div class="commerce-card-sub">${p.installmentsCount || 1} cuotas</div>
                </div>
              </div>
            `;
          });
          html += `</div>`;
          content.innerHTML = html;
        }
      }
    } catch (e) {
      console.error("Error en openCommerceModal:", e);
      const content = document.getElementById('commerce-modal-content');
      if (content) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ Ocurrió un error al cargar las métricas.</p>';
      }
    }
  },
  
  closeCommerceModal() {
    try {
      const modal = document.getElementById('modal-commerce-details');
      if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
      }
    } catch (e) {
      console.error("Error en closeCommerceModal:", e);
    }
  },
  
  async showCommerceClientDetails(cedula) {
    try {
      const title = document.getElementById('commerce-modal-title');
      const content = document.getElementById('commerce-modal-content');
      if (!title || !content) return;
      
      title.textContent = '👥 Detalle de Cliente';
      
      content.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 3rem; gap: 1rem;">
          <div style="border: 4px solid rgba(16, 185, 129, 0.1); border-left-color: var(--primary); border-radius: 50%; width: 36px; height: 36px; animation: spin 1s linear infinite;"></div>
          <p style="color: var(--text-secondary); font-size: 0.9rem; font-weight: 500;">Cargando detalles...</p>
        </div>
      `;
      
      let client = null;
      let payments = [];
      try {
        client = await window.BulaPayDB.getCommerceBuyerByCedula(cedula);
        if (client) {
          payments = await window.BulaPayDB.getPaymentsByClient(cedula);
        }
      } catch (dbErr) {
        console.error("Error al obtener datos del cliente:", dbErr);
      }
      
      if (!client) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ No se pudieron cargar los detalles del cliente.</p>';
        return;
      }
      
      const totalAbonado = payments ? payments.reduce((acc, pay) => acc + Number(pay.amount), 0) : 0;
      const outstandingVal = Number(client.outstanding || 0);
      const totalDebtVal = Number(client.totalDebt || 0);
      const installmentsCountVal = Number(client.installmentsCount || 1);
      const installmentAmountVal = Number(client.installmentAmount || 0);
      
      const isSaldado = outstandingVal <= 0;
      const badgeClass = isSaldado ? 'commerce-badge-pagado' : 'commerce-badge-proceso';
      const badgeText = isSaldado ? '✔ Pagado' : '⏳ En Proceso';
      
      let html = `
        <button class="commerce-btn-back" onclick="supervisorModule.openCommerceModal('clients')">
          ← Volver al Listado de Clientes
        </button>
        
        <div class="commerce-detail-box">
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Nombre del Cliente</span>
            <span class="commerce-detail-value">${client.name}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Cédula</span>
            <span class="commerce-detail-value">${client.cedula}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Teléfono</span>
            <span class="commerce-detail-value">${client.phone || 'N/A'}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Estado de la Cuenta</span>
            <div><span class="commerce-badge ${badgeClass}" style="font-size: 0.85rem; padding: 0.35rem 0.75rem;">${badgeText}</span></div>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Total Financiado</span>
            <span class="commerce-detail-value" style="color: var(--text-primary);">$${totalDebtVal.toLocaleString('es-CO')}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Total Abonado</span>
            <span class="commerce-detail-value" style="color: var(--color-verde);">$${totalAbonado.toLocaleString('es-CO')}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Saldo Pendiente</span>
            <span class="commerce-detail-value" style="color: var(--color-rojo);">$${outstandingVal.toLocaleString('es-CO')}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Plan de Cuotas</span>
            <span class="commerce-detail-value">${installmentsCountVal} cuotas de $${installmentAmountVal.toLocaleString('es-CO')}</span>
          </div>
        </div>

        <button class="btn btn-primary" onclick="supervisorModule.showCommerceClientCarton('${client.cedula}')" style="width: 100%; font-size: 0.9rem; padding: 0.75rem; display: flex; align-items: center; justify-content: center; gap: 0.5rem; font-weight: 600;">
          🎴 Ver Cartón Digital
        </button>
      `;
      
      content.innerHTML = html;
    } catch (e) {
      console.error("Error en showCommerceClientDetails:", e);
      const content = document.getElementById('commerce-modal-content');
      if (content) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ Ocurrió un error al cargar el detalle del cliente.</p>';
      }
    }
  },

  async showCommerceClientCarton(cedula) {
    try {
      const title = document.getElementById('commerce-modal-title');
      const content = document.getElementById('commerce-modal-content');
      if (!title || !content) return;
      
      title.textContent = '🎴 Cartón Digital';
      
      content.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 3rem; gap: 1rem;">
          <div style="border: 4px solid rgba(16, 185, 129, 0.1); border-left-color: var(--primary); border-radius: 50%; width: 36px; height: 36px; animation: spin 1s linear infinite;"></div>
          <p style="color: var(--text-secondary); font-size: 0.9rem; font-weight: 500;">Cargando cartón digital...</p>
        </div>
      `;
      
      let client = null;
      let payments = [];
      try {
        client = await window.BulaPayDB.getClientByCedula(cedula);
        if (client) {
          payments = await window.BulaPayDB.getPaymentsByClient(client.cedula);
        }
      } catch (dbErr) {
        console.error("Error al obtener datos para el cartón digital:", dbErr);
      }
      
      if (!client) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ No se pudo cargar el cartón digital del cliente.</p>';
        return;
      }
      
      const productName = client.product_name || 'Producto General';
      
      let html = `
        <button class="commerce-btn-back" onclick="supervisorModule.showCommerceClientDetails('${client.cedula}')">
          ← Volver al Detalle del Cliente
        </button>
        
        <div style="background-color: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 12px; padding: 1rem; margin-bottom: 1.5rem;">
          <div style="font-weight: 700; font-size: 1.05rem; color: var(--text-primary); margin-bottom: 0.25rem;">${client.name}</div>
          <div style="font-size: 0.8rem; color: var(--text-secondary);">
            Producto: <span style="font-weight: 600; color: var(--accent);">${productName}</span> | 
            Saldo Pendiente: <span style="font-weight: 600; color: var(--color-rojo);">$${Number(client.outstanding).toLocaleString('es-CO')}</span>
          </div>
        </div>
        
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 0.75rem; margin-bottom: 1rem;" id="modal-commerce-ledger-grid">
        </div>
      `;
      
      content.innerHTML = html;
      
      const grid = document.getElementById('modal-commerce-ledger-grid');
      if (!grid) return;
      
      const totalInstallments = client.installmentsCount || 5;
      const installmentAmount = client.installmentAmount || 100000;
      
      const paidInstallments = payments
        ? payments
            .filter(p => p.status === 'Pagado' || p.status === 'Abonado' || Number(p.amount) > 0)
            .map(p => p.installmentNumber)
        : [];
        
      for (let i = 1; i <= totalInstallments; i++) {
        const cell = document.createElement('div');
        cell.classList.add('payment-card-cell');
        
        const isPaid = paidInstallments.includes(i);
        
        if (isPaid) {
          cell.classList.add('pagado');
          cell.style.backgroundColor = 'var(--color-verde)';
          cell.style.color = 'var(--bg-primary)';
          cell.style.padding = '0.75rem 0.5rem';
          cell.style.borderRadius = '8px';
          cell.style.fontSize = '0.75rem';
          cell.style.textAlign = 'center';
          cell.style.fontWeight = '600';
          cell.innerHTML = `Cuota ${i}<br>✔ Pagada`;
        } else {
          cell.classList.add('pendiente');
          cell.style.backgroundColor = 'var(--bg-secondary)';
          cell.style.border = '1px solid var(--border-color)';
          cell.style.padding = '0.75rem 0.5rem';
          cell.style.borderRadius = '8px';
          cell.style.fontSize = '0.75rem';
          cell.style.textAlign = 'center';
          cell.style.cursor = 'pointer';
          cell.innerHTML = `Cuota ${i}<br>$${Number(installmentAmount).toLocaleString('es-CO')}`;
          
          cell.addEventListener('click', async () => {
            try {
              if (await window.showCrediConfirm(`¿Marcar cuota ${i} como PAGADA por $${Number(installmentAmount).toLocaleString('es-CO')}?`, "BulaPay")) {
                await this.payCommerceInstallment(client, i, installmentAmount);
                // Recargar el cartón
                await this.showCommerceClientCarton(client.cedula);
              }
            } catch (clickErr) {
              console.error("Error al registrar pago de cuota:", clickErr);
              alert("❌ Error al procesar el pago.");
            }
          });
        }
        grid.appendChild(cell);
      }
    } catch (e) {
      console.error("Error en showCommerceClientCarton:", e);
      const content = document.getElementById('commerce-modal-content');
      if (content) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ Ocurrió un error al cargar el cartón digital.</p>';
      }
    }
  },

  async showCommerceProductDetails(cedula) {
    try {
      const title = document.getElementById('commerce-modal-title');
      const content = document.getElementById('commerce-modal-content');
      if (!title || !content) return;
      
      title.textContent = '📦 Detalle de Producto';
      
      content.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 3rem; gap: 1rem;">
          <div style="border: 4px solid rgba(16, 185, 129, 0.1); border-left-color: var(--primary); border-radius: 50%; width: 36px; height: 36px; animation: spin 1s linear infinite;"></div>
          <p style="color: var(--text-secondary); font-size: 0.9rem; font-weight: 500;">Cargando detalles...</p>
        </div>
      `;
      
      let client = null;
      let payments = [];
      try {
        client = await window.BulaPayDB.getCommerceBuyerByCedula(cedula);
        if (client) {
          payments = await window.BulaPayDB.getPaymentsByClient(cedula);
        }
      } catch (dbErr) {
        console.error("Error al obtener detalles del producto:", dbErr);
      }
      
      if (!client) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ No se pudo cargar el detalle del producto.</p>';
        return;
      }
      
      const totalDebtVal = Number(client.totalDebt || 0);
      const installmentsCountVal = Number(client.installmentsCount || 1);
      const outstandingVal = Number(client.outstanding || 0);
      const installmentAmountVal = Number(client.installmentAmount || 0);
      
      const paidCountFromPayments = payments ? payments.filter(p => p.status === 'Pagado' || p.status === 'Abonado' || Number(p.amount) > 0).length : 0;
      const paidCountByBalance = (installmentAmountVal > 0) ? Math.floor(Math.max(0, totalDebtVal - outstandingVal) / installmentAmountVal) : 0;
      const paidCount = Math.max(paidCountFromPayments, paidCountByBalance);
      const remaining = Math.max(0, installmentsCountVal - paidCount);
      const progressPercent = Math.min(100, Math.round((paidCount / installmentsCountVal) * 100));
      
      // Determine Product Status
      let productStatus = 'En proceso';
      let statusBadgeClass = 'commerce-badge-proceso'; // orange
      if (outstandingVal <= 0) {
        productStatus = 'Pagado';
        statusBadgeClass = 'commerce-badge-pagado'; // green
      } else if (remaining <= 2) {
        productStatus = 'Casi pagado';
        statusBadgeClass = 'commerce-badge-casi-pagado'; // blue
      }
      
      const productName = client.product_name || 'Producto General';
      
      let html = `
        <button class="commerce-btn-back" onclick="supervisorModule.openCommerceModal('products')">
          ← Volver al Listado de Productos
        </button>
        
        <div class="commerce-detail-box">
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Nombre del Producto</span>
            <span class="commerce-detail-value" style="color: var(--accent);">${productName}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Categoría</span>
            <span class="commerce-detail-value">${client.product_category || 'Otros'}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Comprador</span>
            <span class="commerce-detail-value">${client.name}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Cédula Comprador</span>
            <span class="commerce-detail-value">${client.cedula}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Precio Financiado</span>
            <span class="commerce-detail-value">$${totalDebtVal.toLocaleString('es-CO')}</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Estado del Producto</span>
            <div><span class="commerce-badge ${statusBadgeClass}" style="font-size: 0.85rem; padding: 0.35rem 0.75rem;">${productStatus}</span></div>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Cuotas Pagadas</span>
            <span class="commerce-detail-value" style="color: var(--color-verde);">${paidCount} de ${installmentsCountVal} ✔</span>
          </div>
          <div class="commerce-detail-group">
            <span class="commerce-detail-label">Cuotas Faltantes</span>
            <span class="commerce-detail-value" style="color: ${remaining > 0 ? 'var(--color-amarillo)' : 'var(--color-verde)'};">${remaining}</span>
          </div>
        </div>

        <div class="commerce-progress-container" style="margin-bottom: 1.5rem;">
          <span class="commerce-detail-label">Progreso de Pago (${progressPercent}%)</span>
          <div class="commerce-progress-track">
            <div class="commerce-progress-fill" style="width: ${progressPercent}%;"></div>
          </div>
        </div>
      `;
      
      if (payments && payments.length > 0) {
        html += `
          <div class="commerce-history-title">Historial de Cuotas Pagadas</div>
          <div class="table-wrapper" style="margin-bottom: 1rem;">
            <table class="route-table" style="width: 100%;">
              <thead>
                <tr>
                  <th style="text-align: center;">Cuota N°</th>
                  <th>Fecha</th>
                  <th>Valor</th>
                  <th>Registrado Por</th>
                </tr>
              </thead>
              <tbody>
        `;
        payments.forEach(pay => {
          html += `
            <tr>
              <td style="font-weight: bold; text-align: center;">${pay.installmentNumber}</td>
              <td>${pay.date}</td>
              <td style="color: var(--color-verde); font-weight: bold;">$${Number(pay.amount).toLocaleString('es-CO')}</td>
              <td>${pay.agentName}</td>
            </tr>
          `;
        });
        html += `
              </tbody>
            </table>
          </div>
        `;
      } else {
        html += `
          <div class="commerce-history-title">Historial de Cuotas Pagadas</div>
          <p style="color: var(--text-muted); font-size: 0.8rem; text-align: center; padding: 1rem; border: 1px dashed var(--border-color); border-radius: 8px;">
            No se han registrado pagos para este producto aún.
          </p>
        `;
      }
      
      content.innerHTML = html;
    } catch (e) {
      console.error("Error en showCommerceProductDetails:", e);
      const content = document.getElementById('commerce-modal-content');
      if (content) {
        content.innerHTML = '<p style="color: var(--color-rojo); text-align: center; padding: 2rem;">❌ Ocurrió un error al cargar el detalle del producto.</p>';
      }
    }
  },

  getLocalDateString(dateObj = new Date()) {
    if (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function') {
      return window.BulaPayDB.getColombiaOperationalDateStr(dateObj);
    }
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  },

  async openGlobalReportModal() {
    console.log('Clic detectado en Consultar Reporte de Pago');
    const overlay = document.getElementById('modal-sup-cascade-report');
    if (overlay) {
      overlay.classList.add('active');
      overlay.style.display = 'flex';
    }
    try {
      const shiftWindow = window.BulaPayDB.getRouteOperationalShiftWindowSync();
      const todayStr = shiftWindow.shiftDateStr;
      const [allPayments, allClients, blacklistedMorosos] = await Promise.all([
        window.BulaPayDB.getPayments(),
        window.BulaPayDB.getClients(),
        window.BulaPayDB.getBlacklistedClients()
      ]);
      const blacklistedCedulas = new Set(
        (blacklistedMorosos || []).map(c => String(c.cedula || c.cliente_id || '').trim()).filter(Boolean)
      );

      // Filtrar cobros globales del día operativo actual (6:00 AM a 5:59 AM)
      const todayPayments = allPayments.filter(p => {
        const pId = String(p.id || '');
        if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return false;

        const pCedula = String(p.clientCedula || p.client_cedula || p.cedula || '');
        const pStatusUpper = String(p.status || '').toUpperCase();
        if (pStatusUpper === 'LIQUIDADO_POR_RENOVACION' && !pId.startsWith('pay_renov_') && Number(p.installmentNumber) !== 999) return false;
        const isMoraPayment = pStatusUpper.includes('MORA') || pStatusUpper.includes('NEGRA') || (p.id && String(p.id).startsWith('pay_liq_') && blacklistedCedulas.has(pCedula));

        let isToday = false;
        if (p.created_at) {
          const ms = new Date(p.created_at).getTime();
          isToday = ms >= shiftWindow.shiftStart.getTime() && ms < shiftWindow.shiftEnd.getTime();
        } else {
          const pDateOnly = String(p.date || '').split('T')[0];
          isToday = pDateOnly === todayStr;
        }

        const pType = String(p.payment_type || p.type || '').trim();
        const isRenovOrLiq = pType === 'Renovacion' || pType.toLowerCase() === 'renovacion' || Number(p.installmentNumber) === 999 || p.liquidado === true || pId.startsWith('pay_renov_');

        if (!isToday || Number(p.amount) <= 0 || isMoraPayment || blacklistedCedulas.has(pCedula)) return false;
        if (isRenovOrLiq) return true;

        return p.status !== 'No Pago' &&
               p.status !== 'Pendiente';
      });
      const totalCollected = todayPayments.reduce((sum, p) => sum + Number(p.amount), 0);

      // Obtener clientes creados en el día operativo actual (6:00 AM a 5:59 AM)
      const todayClients = allClients.filter(c => {
        if (!c.created_at) return false;
        const ms = new Date(c.created_at).getTime();
        return ms >= shiftWindow.shiftStart.getTime() && ms < shiftWindow.shiftEnd.getTime();
      });

      const totalLent = todayClients.reduce((sum, c) => sum + Math.round(Number(c.amount || c.monto_prestado || (Number(c.totalDebt || 0) / 1.2))), 0);
      const netGlobal = totalCollected - totalLent;

      // Poblar elementos del Nivel 1
      document.getElementById('cascade-global-date').textContent = `Fecha: ${todayStr}`;
      document.getElementById('cascade-global-income').textContent = `+$${totalCollected.toLocaleString('es-CO')}`;
      document.getElementById('cascade-global-expenses').textContent = `-$${totalLent.toLocaleString('es-CO')}`;
      
      const netEl = document.getElementById('cascade-global-net');
      netEl.textContent = `$${netGlobal.toLocaleString('es-CO')}`;
      if (netGlobal < 0) {
        netEl.style.color = '#dc2626';
      } else {
        netEl.style.color = 'var(--text-primary)';
      }

      this.showCascadeStep1();
    } catch (e) {
      console.error("Error al abrir reporte global:", e);
      alert("❌ Error al generar el reporte de pago global.");
    }
  },

  closeCascadeModal() {
    const overlay = document.getElementById('modal-sup-cascade-report');
    if (overlay) {
      overlay.classList.remove('active');
      overlay.style.display = 'none';
    }
  },

  showCascadeStep1() {
    document.getElementById('cascade-step-1').style.display = 'block';
    document.getElementById('cascade-step-2').style.display = 'none';
    document.getElementById('cascade-step-3').style.display = 'none';
  },

  async showCascadeStep2() {
    document.getElementById('cascade-step-1').style.display = 'none';
    document.getElementById('cascade-step-2').style.display = 'block';
    document.getElementById('cascade-step-3').style.display = 'none';

    const listContainer = document.getElementById('cascade-routes-list');
    if (!listContainer) return;

    listContainer.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 0.8rem; padding: 1rem;">Cargando rutas y agentes...</p>';

    try {
      const routes = await window.BulaPayDB.getRoutes();
      const agents = await window.BulaPayDB.getCachedUsers();
      
      listContainer.innerHTML = '';
      
      if (routes.length === 0) {
        listContainer.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 0.8rem; padding: 1rem;">No hay rutas activas registradas.</p>';
        return;
      }

      routes.forEach(r => {
        const routeAgents = agents.filter(a => a.routeId === r.id && (a.role === 'Agente de Ruta' || a.role === 'agent'));
        
        let agentsHtml = '';
        if (routeAgents.length === 0) {
          agentsHtml = '<p style="color: var(--text-muted); font-size: 0.7rem; padding: 0.5rem; text-align: center; margin: 0;">No hay agentes asignados a esta ruta.</p>';
        } else {
          routeAgents.forEach(a => {
            agentsHtml += `
              <div class="cascade-agent-item" onclick="supervisorModule.showAgentCascadeInvoice('${a.username}', '${a.name}')" style="padding: 0.55rem 0.75rem; background-color: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; font-size: 0.75rem; transition: var(--transition-smooth);" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border-color)'">
                <span style="font-weight: 500; color: var(--text-primary);">${a.name}</span>
                <span style="font-size: 0.65rem; color: var(--accent); font-weight: bold;">Ver Factura 📄</span>
              </div>
            `;
          });
        }

        const routeDiv = document.createElement('div');
        routeDiv.className = 'cascade-route-item';
        routeDiv.style.border = '1px solid var(--border-color)';
        routeDiv.style.borderRadius = '8px';
        routeDiv.style.overflow = 'hidden';
        routeDiv.style.backgroundColor = 'rgba(255,255,255,0.01)';

        routeDiv.innerHTML = `
          <div class="cascade-route-header" onclick="supervisorModule.toggleCascadeRoute('${r.id}')" style="padding: 0.6rem 0.85rem; display: flex; justify-content: space-between; align-items: center; cursor: pointer; background-color: var(--bg-secondary); user-select: none;">
            <span style="font-weight: bold; font-size: 0.8rem; color: var(--text-primary);">${r.name}</span>
            <span class="route-arrow-${r.id}" style="font-size: 0.75rem; color: var(--text-secondary); transition: transform 0.2s;">▼</span>
          </div>
          <div id="cascade-agents-for-${r.id}" style="display: none; padding: 0.5rem; flex-direction: column; gap: 0.35rem; border-top: 1px dashed var(--border-color); background-color: var(--bg-primary);">
            ${agentsHtml}
          </div>
        `;
        listContainer.appendChild(routeDiv);
      });
    } catch (e) {
      console.error("Error al cargar rutas/agentes en cascada:", e);
      listContainer.innerHTML = '<p style="text-align: center; color: var(--color-rojo); font-size: 0.8rem; padding: 1rem;">Error al cargar datos.</p>';
    }
  },

  toggleCascadeRoute(routeId) {
    const target = document.getElementById(`cascade-agents-for-${routeId}`);
    const arrow = document.querySelector(`.route-arrow-${routeId}`);
    if (!target || !arrow) return;

    const isOpen = target.style.display === 'flex';

    // Cerrar todos los demás contenedores de agentes
    const listContainer = document.getElementById('cascade-routes-list');
    listContainer.querySelectorAll('[id^="cascade-agents-for-"]').forEach(d => {
      d.style.display = 'none';
    });
    listContainer.querySelectorAll('[class^="route-arrow-"]').forEach(a => {
      a.textContent = '▼';
      a.style.transform = 'rotate(0deg)';
    });

    if (!isOpen) {
      target.style.display = 'flex';
      arrow.textContent = '▲';
      arrow.style.transform = 'rotate(180deg)';
    }
  },

  async showAgentCascadeInvoice(agentUsername, agentName) {
    document.getElementById('cascade-step-1').style.display = 'none';
    document.getElementById('cascade-step-2').style.display = 'none';
    document.getElementById('cascade-step-3').style.display = 'block';

    const incomeEl = document.getElementById('cascade-agent-income');
    const expensesEl = document.getElementById('cascade-agent-expenses');
    const netEl = document.getElementById('cascade-agent-net');
    
    incomeEl.textContent = 'Cargando...';
    expensesEl.textContent = 'Cargando...';
    netEl.textContent = 'Cargando...';

    try {
      const shiftWindow = await window.BulaPayDB.getRouteOperationalShiftWindow(null, null, agentUsername);
      const todayStr = shiftWindow.shiftDateStr;
      const [allPayments, allClients, blacklistedMorosos] = await Promise.all([
        window.BulaPayDB.getPayments(),
        window.BulaPayDB.getClients(),
        window.BulaPayDB.getBlacklistedClients()
      ]);
      const blacklistedCedulas = new Set(
        (blacklistedMorosos || []).map(c => String(c.cedula || c.cliente_id || '').trim()).filter(Boolean)
      );

      // Pre-cargar cartones para verificar asignación estricta por cartón y agente
      const allCartones = (window.BulaPayDB && typeof window.BulaPayDB.getCartones === 'function')
        ? await window.BulaPayDB.getCartones()
        : [];
      const cartonMap = new Map();
      (allCartones || []).forEach(c => {
        if (c && c.id) cartonMap.set(String(c.id).toLowerCase(), c);
      });

      // Filtrar cobros del agente específico en el ciclo operativo actual (6:00 AM a 5:59 AM)
      const normUser = String(agentUsername || '').toLowerCase().trim();
      const normName = String(agentName || '').toLowerCase().trim();
      const todayPayments = allPayments.filter(p => {
        const pId = String(p.id || '');
        if (pId.startsWith('pay_init_') || pId.startsWith('pend_')) return false;

        const pCedula = String(p.clientCedula || p.client_cedula || p.cedula || '');
        const pStatusUpper = String(p.status || '').toUpperCase();
        if (pStatusUpper === 'LIQUIDADO_POR_RENOVACION' && !pId.startsWith('pay_renov_') && Number(p.installmentNumber) !== 999) return false;
        const isMoraPayment = pStatusUpper.includes('MORA') || pStatusUpper.includes('NEGRA') || (p.id && String(p.id).startsWith('pay_liq_') && blacklistedCedulas.has(pCedula));

        let isToday = false;
        if (p.created_at) {
          const ms = new Date(p.created_at).getTime();
          isToday = ms >= shiftWindow.shiftStart.getTime() && ms < shiftWindow.shiftEnd.getTime();
        } else {
          const pDateOnly = String(p.date || '').split('T')[0];
          isToday = pDateOnly === todayStr;
        }

        const pCartonId = p.carton_id ? String(p.carton_id).trim().toLowerCase() : null;
        const pAgentId = String(p.agent_id || p.agentId || '').toLowerCase().trim();
        const pAgentName = String(p.agentName || '').toLowerCase().trim();

        let matchesAgent = false;
        if (pCartonId && cartonMap.has(pCartonId)) {
          const c = cartonMap.get(pCartonId);
          const cAgent = String(c.agent_id || '').trim().toLowerCase();
          if (cAgent === normUser || (normName && cAgent === normName)) {
            matchesAgent = true;
          }
        } else {
          if (normUser && (pAgentId === normUser || pAgentName === normUser)) matchesAgent = true;
          if (normName && (pAgentName === normName || pAgentId === normName)) matchesAgent = true;
        }

        const pType = String(p.payment_type || p.type || '').trim();
        const isRenovOrLiq = pType === 'Renovacion' || pType.toLowerCase() === 'renovacion' || Number(p.installmentNumber) === 999 || p.liquidado === true || pId.startsWith('pay_renov_');

        if (!isToday || !matchesAgent || Number(p.amount) <= 0 || isMoraPayment || blacklistedCedulas.has(pCedula)) return false;
        if (isRenovOrLiq) return true;

        return p.status !== 'No Pago' &&
               p.status !== 'Pendiente';
      });
      const localCollected = todayPayments.reduce((sum, p) => sum + Number(p.amount), 0);
      const realCollected = await this.getAgentRecaudoHoyReal(agentUsername);
      const totalCollected = Math.max(Number(realCollected || 0), localCollected);

      // Obtener clientes creados en el ciclo operativo actual (6:00 AM a 5:59 AM) asociados al agente
      const todayClients = allClients.filter(c => {
        if (!c.created_at) return false;
        const ms = new Date(c.created_at).getTime();
        return ms >= shiftWindow.shiftStart.getTime() && ms < shiftWindow.shiftEnd.getTime() && c.agent_id === agentUsername;
      });

      const totalLent = todayClients.reduce((sum, c) => sum + Math.round(Number(c.amount || c.monto_prestado || (Number(c.totalDebt || 0) / 1.2))), 0);
      const netAgent = totalCollected - totalLent;

      // Rellenar factura del agente (solo lectura)
      document.getElementById('cascade-agent-date').textContent = `Fecha: ${todayStr}`;
      document.getElementById('cascade-agent-name').textContent = `Cobrador: ${agentName}`;
      incomeEl.textContent = `+$${totalCollected.toLocaleString('es-CO')}`;
      expensesEl.textContent = `-$${totalLent.toLocaleString('es-CO')}`;
      
      netEl.textContent = `$${netAgent.toLocaleString('es-CO')}`;
      if (netAgent < 0) {
        netEl.style.color = '#dc2626';
      } else {
        netEl.style.color = '#111111';
      }
    } catch (e) {
      console.error("Error al cargar factura de agente en cascada:", e);
      incomeEl.textContent = 'Error';
      expensesEl.textContent = 'Error';
      netEl.textContent = 'Error';
    }
  },

  // Detector de Orientación para Dispositivos Móviles en Supervisión
  isOrientationDismissed: false,
  _orientationHandler: null,

  initOrientationDetector() {
    if (this._orientationHandler) {
      window.removeEventListener('resize', this._orientationHandler);
      window.removeEventListener('orientationchange', this._orientationHandler);
    }

    this._orientationHandler = () => this.checkOrientationAndAdjust();
    window.addEventListener('resize', this._orientationHandler);
    window.addEventListener('orientationchange', this._orientationHandler);

    // Verificación inicial inmediata
    this.checkOrientationAndAdjust();
  },

  checkOrientationAndAdjust() {
    const supervisorView = document.getElementById('view-supervisor');
    // Si la vista de supervisor no existe o no está activa, ocultar el aviso
    if (!supervisorView || (!supervisorView.classList.contains('active') && supervisorView.style.display === 'none')) {
      this.hideOrientationWarning();
      return;
    }

    // No mostrar modal de orientación mientras un campo de "Crear Nueva Ruta Logística" tiene el foco en móvil
    const activeEl = document.activeElement;
    const isTypingInCreateRoute = !!(
      document.body.classList.contains('supervisor-route-input-focused') ||
      (activeEl && this.formCreateRoute && this.formCreateRoute.contains(activeEl) && activeEl.matches && activeEl.matches('input, select, textarea'))
    );
    if (isTypingInCreateRoute) {
      this.hideOrientationWarning();
      return;
    }

    // La interfaz del supervisor es mobile-first (funciona en vertical y horizontal), sin bloquear con aviso de giro
    this.hideOrientationWarning();
    this.adjustContainersForLandscape();
  },

  showOrientationWarning() {
    const modal = document.getElementById('modal-orientation-warning');
    if (modal) {
      modal.style.display = 'flex';
      modal.classList.add('active');
    }
  },

  hideOrientationWarning() {
    const modal = document.getElementById('modal-orientation-warning');
    if (modal) {
      modal.classList.remove('active');
      modal.style.display = 'none';
    }
  },

  dismissOrientationWarning() {
    this.isOrientationDismissed = true;
    this.hideOrientationWarning();
  },

  adjustContainersForLandscape() {
    // Re-ajustar mapa GPS Leaflet cuando se gire a posición horizontal
    if (this.mapInstance && typeof this.mapInstance.invalidateSize === 'function') {
      setTimeout(() => {
        try {
          this.mapInstance.invalidateSize();
        } catch (e) {
          console.warn("Aviso invalidando tamaño del mapa:", e);
        }
      }, 150);
    }

    const mapContainer = document.getElementById('live-gps-map');
    if (mapContainer) {
      mapContainer.style.width = '100%';
    }
  },

  async openCajaGlobalModal() {
    const modal = document.getElementById('modal-supervisor-caja-global');
    if (!modal) return;
    modal.style.display = 'flex';
    await this.renderCajaGlobalData();
  },

  closeCajaGlobalModal() {
    const modal = document.getElementById('modal-supervisor-caja-global');
    if (modal) modal.style.display = 'none';
  },

  selectedCajaRouteId: '',

  async populateCajaRouteFilter() {
    const filterSelect = document.getElementById('sup-caja-route-filter');
    if (!filterSelect) return;

    try {
      const routes = await window.BulaPayDB.getRoutes();
      let optionsHtml = '<option value="" style="background: #0f172a; color: white;">Todas las Rutas (Global)</option>';
      if (routes && routes.length > 0) {
        routes.forEach(r => {
          const agentStr = r.agentName ? ` - ${r.agentName}` : '';
          optionsHtml += `<option value="${r.id}" style="background: #0f172a; color: white;">Ruta: ${r.name}${agentStr}</option>`;
        });
      }
      filterSelect.innerHTML = optionsHtml;
      filterSelect.value = this.selectedCajaRouteId || '';
    } catch (e) {
      console.warn("Error al poblar filtro de rutas en caja global:", e);
    }
  },

  async handleCajaRouteFilterChange(routeId) {
    this.selectedCajaRouteId = routeId || '';
    await this.renderCajaGlobalData();
  },

  async renderCajaGlobalData() {
    const currentUser = window.BulaPayDB.getCurrentUser();
    if (!currentUser || !currentUser.username) return;
    await this.populateCajaRouteFilter();
    const data = await window.BulaPayDB.getSupervisorCajaGlobalData(currentUser.username, this.selectedCajaRouteId);

    // Guardar datos en la instancia para modales interactivos
    this.cajaGlobalCacheData = data;

    // Actualizar valores en UI de la tarjeta y el modal
    const kpiCajaVal = document.getElementById('kpi-caja-global-val');
    const modalLiquid = document.getElementById('sup-modal-liquid-cash');
    const modalCartera = document.getElementById('sup-modal-cartera');
    const modalIntereses = document.getElementById('sup-modal-intereses');

    if (!this.selectedCajaRouteId && kpiCajaVal) {
      kpiCajaVal.textContent = `$${data.liquidCash.toLocaleString('es-CO')}`;
    }
    if (modalLiquid) modalLiquid.textContent = `$${data.liquidCash.toLocaleString('es-CO')}`;
    if (modalCartera) modalCartera.textContent = `$${data.carteraEnCalle.toLocaleString('es-CO')}`;
    if (modalIntereses) modalIntereses.textContent = `$${data.interesesActivos.toLocaleString('es-CO')}`;
  },

  async openSupervisorInjectModal() {
    let routeOptionsHtml = '<option value="">Caja Global General (Sin asignar a ruta)</option>';
    try {
      const routes = await window.BulaPayDB.getRoutes();
      if (routes && routes.length > 0) {
        routes.forEach(r => {
          const agentStr = r.agentName ? ` (Agente: ${r.agentName})` : '';
          routeOptionsHtml += `<option value="${r.id}">Ruta: ${r.name}${agentStr}</option>`;
        });
      }
    } catch (e) {
      console.warn("Error al cargar rutas para inyección:", e);
    }

    if (window.Swal) {
      const { value: formValues } = await Swal.fire({
        title: '🟢 Agregar a Caja Global',
        html: `
          <div style="text-align: left; margin-bottom: 0.5rem;">
            <label style="font-size: 0.8rem; font-weight: 600; color: #94a3b8; display: block; margin-bottom: 0.2rem;">Monto a Inyectar ($)</label>
            <input id="swal-sup-inject-amount" type="text" inputmode="numeric" class="swal2-input" placeholder="Ej. 1.000.000" style="width: 100%; margin: 0; font-size: 1.1rem; font-weight: bold;">
          </div>
          <div style="text-align: left; margin-bottom: 0.5rem; margin-top: 1rem;">
            <label style="font-size: 0.8rem; font-weight: 600; color: #94a3b8; display: block; margin-bottom: 0.2rem;">Asignar a Ruta (Opcional)</label>
            <select id="swal-sup-inject-route" class="swal2-input" style="width: 100%; margin: 0; font-size: 0.9rem;">
              ${routeOptionsHtml}
            </select>
          </div>
          <div style="text-align: left; margin-top: 1rem;">
            <label style="font-size: 0.8rem; font-weight: 600; color: #94a3b8; display: block; margin-bottom: 0.2rem;">Nota u Origen de Fondos</label>
            <input id="swal-sup-inject-notes" type="text" class="swal2-input" placeholder="Nota u origen de fondos (Opcional)" style="width: 100%; margin: 0;">
          </div>
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Registrar Inyección',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#10b981',
        didOpen: () => {
          const amountInput = document.getElementById('swal-sup-inject-amount');
          if (amountInput) {
            amountInput.addEventListener('input', (e) => {
              const raw = e.target.value.replace(/\D/g, '');
              e.target.value = raw ? parseInt(raw, 10).toLocaleString('es-CO') : '';
            });
          }
        },
        preConfirm: () => {
          const rawAmount = document.getElementById('swal-sup-inject-amount').value.replace(/\D/g, '');
          const amount = parseFloat(rawAmount) || 0;
          const notes = document.getElementById('swal-sup-inject-notes').value;
          const routeId = document.getElementById('swal-sup-inject-route').value;
          if (!amount || amount <= 0) {
            Swal.showValidationMessage('Por favor ingresa un monto válido');
            return false;
          }
          return { amount, notes, routeId };
        }
      });

      if (formValues) {
        await window.BulaPayDB.injectSupervisorCapital(formValues.amount, formValues.notes, formValues.routeId);
        await this.renderCajaGlobalData();
        Swal.fire('✅ ¡Éxito!', `Se agregaron ${formValues.amount.toLocaleString('es-CO')} a la Caja Global.`, 'success');
      }
    } else {
      const amountStr = prompt("Ingresa el monto a agregar a la Caja Global ($):");
      if (amountStr && Number(amountStr) > 0) {
        await window.BulaPayDB.injectSupervisorCapital(Number(amountStr), 'Inyección manual supervisor');
        await this.renderCajaGlobalData();
        alert("🟢 Inyección registrada con éxito.");
      }
    }
  },

  async openSupervisorWithdrawModal() {
    if (window.Swal) {
      const { value: formValues } = await Swal.fire({
        title: '🔴 Sacar de Caja',
        text: 'Ingresa el monto que retirarás o gastarás de la Caja Global:',
        html: `
          <input id="swal-sup-withdraw-amount" type="text" inputmode="numeric" class="swal2-input" placeholder="Ej. 200.000" style="font-size: 1.1rem; font-weight: bold;">
          <input id="swal-sup-withdraw-notes" type="text" class="swal2-input" placeholder="Concepto o justificación de salida">
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Registrar Salida',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#ef4444',
        didOpen: () => {
          const withdrawInput = document.getElementById('swal-sup-withdraw-amount');
          if (withdrawInput) {
            withdrawInput.addEventListener('input', (e) => {
              const raw = e.target.value.replace(/\D/g, '');
              e.target.value = raw ? parseInt(raw, 10).toLocaleString('es-CO') : '';
            });
          }
        },
        preConfirm: () => {
          const rawAmount = document.getElementById('swal-sup-withdraw-amount').value.replace(/\D/g, '');
          const amount = parseFloat(rawAmount) || 0;
          const notes = document.getElementById('swal-sup-withdraw-notes').value;
          if (!amount || amount <= 0) {
            Swal.showValidationMessage('Por favor ingresa un monto válido');
            return false;
          }
          return { amount, notes };
        }
      });

      if (formValues) {
        await window.BulaPayDB.recordSupervisorCashWithdrawal(formValues.amount, formValues.notes);
        await this.renderCajaGlobalData();
        Swal.fire('🔴 Salida Registrada', `Se dedujeron $${formValues.amount.toLocaleString('es-CO')} de la Caja Global en Supabase.`, 'info');
      }
    } else {
      const amountStr = prompt("Ingresa el monto a sacar de la Caja Global ($):");
      if (amountStr && Number(amountStr) > 0) {
        await window.BulaPayDB.recordSupervisorCashWithdrawal(Number(amountStr), 'Salida manual supervisor');
        await this.renderCajaGlobalData();
        alert("🔴 Salida registrada con éxito.");
      }
    }
  },

  async openSupervisorCashSummaryModal() {
    const data = this.cajaGlobalCacheData || await window.BulaPayDB.getSupervisorCajaGlobalData();
    if (window.Swal) {
      Swal.fire({
        title: '📊 Cierre y Cuadre de Caja Global',
        html: `
          <div style="text-align: left; font-size: 0.9rem; display: flex; flex-direction: column; gap: 0.75rem; padding: 0.5rem;">
            <div style="display:flex; justify-content:space-between;"><span>Total Recaudado Hoy:</span> <strong style="color:#10b981;">$${data.recaudoHoy.toLocaleString('es-CO')}</strong></div>
            <div style="display:flex; justify-content:space-between;"><span>(+) Inyecciones de Capital:</span> <strong style="color:#10b981;">+$${data.inyeccionesTotales.toLocaleString('es-CO')}</strong></div>
            <div style="display:flex; justify-content:space-between;"><span>(-) Salidas / Egresos:</span> <strong style="color:#ef4444;">-$${data.salidasTotales.toLocaleString('es-CO')}</strong></div>
            <hr style="border: 0.5px solid #334155; margin: 0.5rem 0;">
            <div style="display:flex; justify-content:space-between; font-size: 1.1rem;"><span>Efectivo Líquido Disponible:</span> <strong style="color:#10b981;">$${data.liquidCash.toLocaleString('es-CO')}</strong></div>
          </div>
        `,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#10b981'
      });
    } else {
      alert(`📊 Cierre de Caja Global:\n\nRecaudado Hoy: $${data.recaudoHoy.toLocaleString('es-CO')}\nInyecciones: +$${data.inyeccionesTotales.toLocaleString('es-CO')}\nSalidas: -$${data.salidasTotales.toLocaleString('es-CO')}\n\nEfectivo Líquido: $${data.liquidCash.toLocaleString('es-CO')}`);
    }
  },

  async openSupervisorPatrimonioModal() {
    const data = this.cajaGlobalCacheData || await window.BulaPayDB.getSupervisorCajaGlobalData();
    if (window.Swal) {
      Swal.fire({
        title: '🏛️ Patrimonio Real del Negocio',
        html: `
          <div style="text-align: left; font-size: 0.9rem; display: flex; flex-direction: column; gap: 0.75rem; padding: 0.5rem;">
            <div style="display:flex; justify-content:space-between;"><span>💵 Efectivo Líquido en Caja:</span> <strong style="color:#10b981;">$${data.liquidCash.toLocaleString('es-CO')}</strong></div>
            <div style="display:flex; justify-content:space-between;"><span>🛣️ Cartera en Calle (Deuda Activa):</span> <strong style="color:#3b82f6;">$${data.carteraEnCalle.toLocaleString('es-CO')}</strong></div>
            <div style="display:flex; justify-content:space-between;"><span>📈 Intereses Activos (Utilidades):</span> <strong style="color:#f59e0b;">$${data.interesesActivos.toLocaleString('es-CO')}</strong></div>
            <hr style="border: 0.5px solid #334155; margin: 0.5rem 0;">
            <div style="display:flex; justify-content:space-between; font-size: 1.15rem; background: rgba(16,185,129,0.15); padding: 0.75rem; border-radius: 10px; border: 1px solid #10b981;">
              <span>Patrimonio Real Activo:</span>
              <strong style="color:#10b981; font-size: 1.3rem;">$${data.patrimonioReal.toLocaleString('es-CO')}</strong>
            </div>
          </div>
        `,
        confirmButtonText: 'Cerrar Reporte',
        confirmButtonColor: '#10b981'
      });
    } else {
      alert(`🏛️ Patrimonio Real:\n\nLíquido: $${data.liquidCash.toLocaleString('es-CO')}\nCartera: $${data.carteraEnCalle.toLocaleString('es-CO')}\nIntereses: $${data.interesesActivos.toLocaleString('es-CO')}\n\nTOTAL PATRIMONIO: $${data.patrimonioReal.toLocaleString('es-CO')}`);
    }
  },

  async openSupervisorBlacklistModal() {
    const data = this.cajaGlobalCacheData || await window.BulaPayDB.getSupervisorCajaGlobalData();
    const lista = data.listaNegra || [];

    if (window.Swal) {
      const htmlList = lista.length === 0
        ? `<div style="padding: 1rem; color: #10b981;">🟢 No hay clientes en mora o lista negra en tus rutas.</div>`
        : lista.map(c => `
            <div style="padding: 0.75rem; background: #1e293b; border: 1px solid rgba(239,68,68,0.3); border-radius: 10px; margin-bottom: 0.5rem; display: flex; justify-content: space-between; align-items: center; gap: 0.75rem;">
              <div style="flex: 1; min-width: 0; text-align: left;">
                <strong style="color: #f8fafc; display: block; word-break: break-word;">${c.name}</strong>
                <div style="font-size: 0.75rem; color: #94a3b8;">Cédula: ${c.cedula}</div>
              </div>
              <div style="display: flex; align-items: center; gap: 0.75rem; flex-shrink: 0;">
                <div style="text-align: right;">
                  <span style="font-size: 0.7rem; color: #f87171; font-weight: bold; display: block;">Saldo Deuda</span>
                  <span style="font-weight: 800; color: #ef4444; font-size: 0.95rem;">$${(Number(c.outstanding) || 0).toLocaleString('es-CO')}</span>
                </div>
                <button onclick="window.supervisorModule.indultarClient('${c.cedula}', '${(c.name || '').replace(/'/g, "\\'")}')" style="padding: 0.45rem 0.75rem; background-color: #10b981; color: white; border: none; border-radius: 8px; font-size: 0.75rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.35rem;">
                  🕊️ Indultar
                </button>
              </div>
            </div>
          `).join('');

      Swal.fire({
        title: '🚨 Lista Negra (Morosos)',
        html: `<div style="max-height: 60vh; overflow-y: auto;">${htmlList}</div>`,
        confirmButtonText: 'Cerrar Lista Negra',
        confirmButtonColor: '#ef4444'
      });
    } else {
      alert(`🚨 Lista Negra: ${lista.length} clientes en riesgo crítico.`);
    }
  },

  async submitCapitalInjection() {
    const amountInput = document.getElementById('input-sup-inject-amount');
    const notesInput = document.getElementById('input-sup-inject-notes');
    const val = parseFloat(amountInput ? amountInput.value : 0);

    if (!val || val <= 0) {
      alert("Por favor ingresa un monto válido a inyectar.");
      return;
    }

    await window.BulaPayDB.injectSupervisorCapital(val, notesInput ? notesInput.value : '');
    if (amountInput) amountInput.value = '';
    if (notesInput) notesInput.value = '';
    alert(`✅ Inyección de $${val.toLocaleString('es-CO')} registrada con éxito en Supabase.`);
    await this.renderCajaGlobalData();
    this.switchCajaTab('estado');
  },

  async submitCashWithdrawal() {
    const amountInput = document.getElementById('input-sup-withdraw-amount');
    const notesInput = document.getElementById('input-sup-withdraw-notes');
    const val = parseFloat(amountInput ? amountInput.value : 0);

    if (!val || val <= 0) {
      alert("Por favor ingresa un monto válido de salida.");
      return;
    }

    await window.BulaPayDB.recordSupervisorCashWithdrawal(val, notesInput ? notesInput.value : '');
    if (amountInput) amountInput.value = '';
    if (notesInput) notesInput.value = '';
    alert(`🔴 Salida de $${val.toLocaleString('es-CO')} registrada con éxito en Supabase.`);
    await this.renderCajaGlobalData();
    this.switchCajaTab('estado');
  },

  // =========================================================================
  // MODAL: MI PERFIL DE SUPERVISOR (CONSULTA Y ACTUALIZACIÓN EN SUPABASE)
  // =========================================================================
  _supervisorProfileSnapshot: null,

  async _getSupervisorProfileSupabase() {
    try {
      if (typeof initSupabase === 'function') {
        const client = await initSupabase();
        if (client) return client;
      }
    } catch (e) {}
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getSupabaseClient === 'function') {
        const client = await window.BulaPayDB.getSupabaseClient();
        if (client) return client;
      }
    } catch (e) {}
    return null;
  },

  _showSupervisorProfileError(msg) {
    const box = document.getElementById('sup-profile-error-box');
    if (!box) return;
    if (!msg) {
      box.textContent = '';
      box.style.display = 'none';
      return;
    }
    box.textContent = msg;
    box.style.display = 'block';
  },

  populateSupervisorProfileForm(user) {
    if (!user) return;
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val || '';
    };
    setVal('sup-profile-name', user.name || '');
    setVal('sup-profile-doc', user.documentNumber || user.cedula || user.documento_firmante || '');
    setVal('sup-profile-username', user.username || '');
    setVal('sup-profile-email', user.email || user.correo || '');
    setVal('sup-profile-phone', user.phone || user.telefono || '');
    const passEl = document.getElementById('sup-profile-password');
    if (passEl) {
      passEl.value = '';
      passEl.type = 'password';
    }
    const eyeBtn = document.getElementById('btn-toggle-sup-profile-pass');
    if (eyeBtn) eyeBtn.textContent = '👁️';

    // Código personal de referido y descuento acumulado (exclusivo para Supervisor)
    const refBox = document.getElementById('sup-profile-referral-box');
    const refCodeInput = document.getElementById('sup-profile-referral-code');
    const refDiscountEl = document.getElementById('sup-profile-referral-discount');
    const isRefEligible = Boolean(
      window.BulaPayDB &&
      typeof window.BulaPayDB.getReferralEligibleRoleKey === 'function' &&
      window.BulaPayDB.getReferralEligibleRoleKey(user)
    );
    if (refBox) {
      refBox.style.display = isRefEligible ? 'block' : 'none';
      if (isRefEligible) {
        if (refCodeInput) refCodeInput.value = user.codigo_referido || 'Generando...';
        if (refDiscountEl) {
          const pct = Math.max(0, Number(user.descuento_acumulado_pct || 0));
          refDiscountEl.textContent = `${pct}% acumulado`;
        }
      }
    }
  },

  async openSupervisorProfileModal() {
    const modal = document.getElementById('modal-supervisor-profile');
    if (!modal) return;
    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.username) return;

    this._showSupervisorProfileError('');
    this._supervisorProfileSnapshot = { ...currentUser };
    this.populateSupervisorProfileForm(currentUser);
    modal.classList.add('active');

    if (!modal.dataset.backdropBound) {
      modal.dataset.backdropBound = 'true';
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeSupervisorProfileModal();
      });
    }

    try {
      const supabase = await this._getSupervisorProfileSupabase();
      let freshUser = null;
      if (supabase) {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('username', currentUser.username)
          .maybeSingle();
        if (!error && data) {
          freshUser = data;
        }
      }
      if (!freshUser && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        freshUser = await window.BulaPayDB.getUserByUsername(currentUser.username, false, true);
      }
      if (freshUser) {
        this._supervisorProfileSnapshot = { ...currentUser, ...freshUser };
        if (window.BulaPayDB && typeof window.BulaPayDB.ensureUserReferralCode === 'function' && window.BulaPayDB.getReferralEligibleRoleKey(this._supervisorProfileSnapshot)) {
          await window.BulaPayDB.ensureUserReferralCode(this._supervisorProfileSnapshot);
        }
        this.populateSupervisorProfileForm(this._supervisorProfileSnapshot);
      }
    } catch (err) {
      console.warn('Aviso al consultar perfil de supervisor en Supabase:', err);
    }
  },

  closeSupervisorProfileModal() {
    const modal = document.getElementById('modal-supervisor-profile');
    if (modal) modal.classList.remove('active');
    this._showSupervisorProfileError('');
    const passEl = document.getElementById('sup-profile-password');
    if (passEl) {
      passEl.value = '';
      passEl.type = 'password';
    }
    const eyeBtn = document.getElementById('btn-toggle-sup-profile-pass');
    if (eyeBtn) eyeBtn.textContent = '👁️';
  },

  toggleSupervisorProfilePassword() {
    const passEl = document.getElementById('sup-profile-password');
    const eyeBtn = document.getElementById('btn-toggle-sup-profile-pass');
    if (!passEl) return;
    const isHidden = passEl.type === 'password';
    passEl.type = isHidden ? 'text' : 'password';
    if (eyeBtn) eyeBtn.textContent = isHidden ? '🙈' : '👁️';
  },

  async _cascadeSupervisorUsernameRefs(supabase, oldUsername, newUsername) {
    if (!supabase || !oldUsername || !newUsername || oldUsername === newUsername) return;
    const tasks = [
      () => supabase.from('users').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('users').update({ supervisor: newUsername }).eq('supervisor', oldUsername),
      () => supabase.from('routes').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('clients').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('cartones').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('payments').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('cierres_jornada').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('capital_injections').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('caja_movimientos').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('bulapay_notificaciones').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('agentes_ruta').update({ supervisor_id: newUsername }).eq('supervisor_id', oldUsername),
      () => supabase.from('historial_suscripciones').update({ username: newUsername }).eq('username', oldUsername)
    ];
    for (const run of tasks) {
      try {
        await run();
      } catch (e) {
        console.warn('Aviso no crítico al migrar referencia de supervisor_id:', e);
      }
    }
  },

  async saveSupervisorProfile(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    this._showSupervisorProfileError('');

    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.username) return;

    const snapshot = this._supervisorProfileSnapshot || currentUser;
    const oldUsername = String(snapshot.username || currentUser.username).trim();

    const newName = (document.getElementById('sup-profile-name')?.value || '').trim();
    const newUsername = (document.getElementById('sup-profile-username')?.value || '').trim();
    const newEmail = (document.getElementById('sup-profile-email')?.value || '').trim();
    const newPhone = (document.getElementById('sup-profile-phone')?.value || '').trim();
    const rawPassword = document.getElementById('sup-profile-password')?.value || '';
    const newPassword = rawPassword.trim() ? rawPassword : '';

    if (!newName || !newUsername || !newEmail || !newPhone) {
      this._showSupervisorProfileError('⚠️ Completa Nombre Completo, Usuario, Correo Electrónico y Teléfono.');
      return;
    }
    if (/\s/.test(newUsername)) {
      this._showSupervisorProfileError('⚠️ El nombre de usuario no puede contener espacios.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      this._showSupervisorProfileError('⚠️ Ingresa un correo electrónico válido.');
      return;
    }

    const saveBtn = document.getElementById('btn-save-sup-profile');
    const originalBtnText = saveBtn ? saveBtn.innerHTML : '💾 Guardar Cambios';
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '⏳ Guardando...';
    }

    try {
      const supabase = await this._getSupervisorProfileSupabase();
      if (!supabase) {
        throw new Error('No se pudo conectar con Supabase en este momento.');
      }

      const isUsernameChanged = newUsername !== oldUsername;
      const isDifferentCaseOrName = newUsername.toLowerCase() !== oldUsername.toLowerCase();

      // 1. Validar que el nuevo Usuario no exista ya en otro registro de la tabla users
      if (isDifferentCaseOrName) {
        const { data: existingUsers, error: checkErr } = await supabase
          .from('users')
          .select('username')
          .ilike('username', newUsername);

        if (checkErr) throw checkErr;

        const conflict = (existingUsers || []).find(
          u => u && String(u.username || '').trim().toLowerCase() === newUsername.toLowerCase() &&
               String(u.username || '').trim().toLowerCase() !== oldUsername.toLowerCase()
        );
        if (conflict) {
          const dupMsg = `⚠️ El usuario "${newUsername}" ya está registrado en otra cuenta. Elige un usuario diferente.`;
          this._showSupervisorProfileError(dupMsg);
          if (window.Swal) {
            Swal.fire({ icon: 'warning', title: 'Usuario no disponible', text: dupMsg });
          }
          return;
        }
      }

      // 2. Construir payload de actualización para Supabase (tabla users)
      const updatePayload = {
        name: newName,
        email: newEmail,
        phone: newPhone
      };
      if (newPassword) {
        updatePayload.password = newPassword;
      }
      if (isUsernameChanged) {
        updatePayload.username = newUsername;
        if (snapshot && Object.prototype.hasOwnProperty.call(snapshot, 'supervisor_id')) {
          updatePayload.supervisor_id = newUsername;
        }
      }

      let updatedRow = null;
      const { data: updData, error: updError } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('username', oldUsername)
        .select();

      if (updError) {
        // Si PostgreSQL bloquea el cambio de PK por FK (23503), migrar de forma segura sin perder referencias
        if (isUsernameChanged && String(updError.code || '') === '23503') {
          const { data: fullRow, error: readErr } = await supabase
            .from('users')
            .select('*')
            .eq('username', oldUsername)
            .maybeSingle();
          if (readErr || !fullRow) throw updError;

          const clonedRow = {
            ...fullRow,
            ...updatePayload,
            username: newUsername
          };
          if (Object.prototype.hasOwnProperty.call(fullRow, 'supervisor_id')) {
            clonedRow.supervisor_id = newUsername;
          }
          const { data: insData, error: insErr } = await supabase
            .from('users')
            .insert([clonedRow])
            .select();
          if (insErr) throw insErr;

          await this._cascadeSupervisorUsernameRefs(supabase, oldUsername, newUsername);
          await supabase.from('users').delete().eq('username', oldUsername);
          updatedRow = (insData && insData[0]) ? insData[0] : clonedRow;
        } else {
          throw updError;
        }
      } else {
        updatedRow = (updData && updData[0]) ? updData[0] : null;
        if (isUsernameChanged) {
          await this._cascadeSupervisorUsernameRefs(supabase, oldUsername, newUsername);
        }
      }

      // 3. Actualizar sesión activa en localStorage / sessionStorage y cachés locales
      const updatedUser = {
        ...snapshot,
        ...currentUser,
        ...(updatedRow || {}),
        name: newName,
        username: newUsername,
        email: newEmail,
        phone: newPhone,
        supervisor_id: isUsernameChanged ? newUsername : (currentUser.supervisor_id || newUsername),
        supervisor: isUsernameChanged ? newUsername : (currentUser.supervisor || currentUser.supervisor_id || newUsername)
      };
      if (newPassword) {
        updatedUser.password = newPassword;
      }

      if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
        window.BulaPayDB.setCurrentUser(updatedUser);
      }
      try {
        const userJson = JSON.stringify(updatedUser);
        ['credi_current_user', 'bulapay_user', 'currentUser'].forEach(k => {
          if (sessionStorage.getItem(k) !== null) {
            sessionStorage.setItem(k, userJson);
          }
        });
      } catch (eSess) {}

      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.getUsersFromLocalStorage === 'function' && typeof window.BulaPayDB.saveUsersToLocalStorage === 'function') {
          const localUsers = window.BulaPayDB.getUsersFromLocalStorage();
          const idx = localUsers.findIndex(u => u && String(u.username || '').toLowerCase() === oldUsername.toLowerCase());
          if (idx >= 0) {
            localUsers[idx] = { ...localUsers[idx], ...updatedUser };
            window.BulaPayDB.saveUsersToLocalStorage(localUsers);
          }
        }
      } catch (eLoc) {}

      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      this._supervisorProfileSnapshot = { ...updatedUser };

      if (window.authModule && typeof window.authModule.updateNavBar === 'function') {
        window.authModule.updateNavBar(updatedUser);
      }

      this.closeSupervisorProfileModal();
      await this.renderDashboard();

      if (window.Swal) {
        Swal.fire({
          icon: 'success',
          title: 'Perfil actualizado',
          text: isUsernameChanged
            ? `Tus datos fueron guardados y tu nuevo usuario de acceso es "${newUsername}".`
            : 'Los datos de tu perfil de supervisor fueron actualizados correctamente.',
          timer: 2600,
          showConfirmButton: false
        });
      } else {
        alert('✅ Datos de perfil actualizados correctamente.');
      }
    } catch (err) {
      console.error('Error al actualizar perfil de supervisor:', err);
      const errMsg = err && err.message ? err.message : 'No se pudieron guardar los cambios en el servidor.';
      this._showSupervisorProfileError(`❌ Error al guardar cambios: ${errMsg}`);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = originalBtnText;
      }
    }
  },

  destroy() {
    this._initSeq++;
    this._routesTableRenderSeq++;
    this._manageRoutesRenderSeq++;
    this._mapRouteFilterSeq++;

    if (this._routeFieldScrollTimer) {
      clearTimeout(this._routeFieldScrollTimer);
      this._routeFieldScrollTimer = null;
    }
    if (this._routeFieldBlurTimer) {
      clearTimeout(this._routeFieldBlurTimer);
      this._routeFieldBlurTimer = null;
    }
    this._activeCreateRouteField = null;
    this._bulaTourActive = false;
    this._bulaTourStep = 0;
    this.hideBulaTourUI();
    document.body.classList.remove('supervisor-route-input-focused');
    document.body.classList.remove('supervisor-header-active');
    const headerPagarBtn = document.getElementById('btn-header-supervisor-pagar');
    if (headerPagarBtn) {
      headerPagarBtn.classList.remove('is-visible');
    }

    if (this._orientationHandler) {
      window.removeEventListener('resize', this._orientationHandler);
      window.removeEventListener('orientationchange', this._orientationHandler);
      this._orientationHandler = null;
    }
    this.hideOrientationWarning();

    if (this.mapAnimationInterval) {
      clearInterval(this.mapAnimationInterval);
    }
    if (this.liveFeedInterval) {
      clearInterval(this.liveFeedInterval);
      this.liveFeedInterval = null;
    }
    if (this._liveFeedDebounceTimer) {
      clearTimeout(this._liveFeedDebounceTimer);
      this._liveFeedDebounceTimer = null;
    }
    this.cleanupRealtimeAndWindowListeners();
    this.removeSupervisorRealtimeChannels().catch(() => {});
    if (this.mapUpdateInterval) {
      clearInterval(this.mapUpdateInterval);
      this.mapUpdateInterval = null;
    }
    if (this.operatingTimeInterval) {
      clearInterval(this.operatingTimeInterval);
      this.operatingTimeInterval = null;
    }
    if (this.mapInstance) {
      try {
        this.mapInstance.remove();
      } catch (e) {
        console.warn("Error removing map instance on destroy:", e);
      }
      this.mapInstance = null;
    }
  }
};

window.supervisorModule = supervisorModule;
window.getBulaMascotSvg = () => supervisorModule.getBulaMascotSvg();
window.LiquidatedCardsModal = {
  open: (username, routeId) => supervisorModule.openLiquidatedCardsModal(username, routeId),
  openArchivo: (username, routeId) => supervisorModule.openArchivoLiquidacionModal(username, routeId),
  close: () => supervisorModule.closeLiquidatedCardsModal(),
  confirmarYArchivar: (u, r) => supervisorModule.confirmarYArchivarLiquidaciones(u, r),
  archivarLiquidacionIndividual: (id, u) => supervisorModule.archivarLiquidacionIndividual(id, u),
  marcarTodasComoAtendidas: (u, r) => supervisorModule.marcarTodasComoAtendidas(u, r),
  marcarLiquidacionAtendida: (id, u) => supervisorModule.marcarLiquidacionAtendida(id, u)
};
