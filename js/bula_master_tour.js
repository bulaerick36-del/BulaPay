// ==========================================================================
// TUTORIAL MAESTRO INTERACTIVO DE "BULA" (#supervisor)
// ==========================================================================
// En rutas migradas se dispara inmediatamente después de registrar la ruta y
// cerrar el aviso de 24 horas (sin esperar a que venzan las 24h), siempre que
// el supervisor aún no haya completado/omitido el tutorial.
// NO altera la lógica de migración 24h, caja, rutas ni clientes.

const bulaMasterTour = {
  active: false,
  scheduled: false,
  currentStep: null,
  selectedAgentName: '',
  contextRoute: null,
  _repositionHandler: null,
  _highlightedEls: [],
  _stepMutationObserver: null,
  _stepPollInterval: null,
  _stepAdvanceTimer: null,

  _getStorageKey(user = null) {
    const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null);
    const uid = String(u?.id ?? u?.username ?? '').trim();
    return uid ? `bula_master_tour_completado_${uid}` : 'bula_master_tour_completado_anon';
  },

  isCompleted(user = null) {
    try {
      const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
        ? window.BulaPayDB.getCurrentUser()
        : null);
      if (u && (u.bula_master_tour_completado === true || u.bula_master_tour_completado === 'true')) {
        return true;
      }
      return localStorage.getItem(this._getStorageKey(u)) === 'true';
    } catch (_) {}
    return false;
  },

  markCompleted() {
    const u = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    try {
      localStorage.setItem(this._getStorageKey(u), 'true');
      if (u && typeof u === 'object') {
        u.bula_master_tour_completado = true;
        if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
          window.BulaPayDB.setCurrentUser(u);
        }
      }
    } catch (_) {}

    this.active = false;
    this.scheduled = false;
    this.currentStep = null;
    this.hideUI();

    // Sincronización no bloqueante con Supabase (si existe la columna bula_master_tour_completado)
    if (u && u.username && window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
      window.BulaPayDB.initSupabase().then(async (supabase) => {
        if (!supabase) return;
        await supabase.from('users').update({ bula_master_tour_completado: true }).eq('username', u.username);
      }).catch(() => {});
    }
  },

  skip() {
    this.markCompleted();
  },

  _getMascotSvg() {
    if (window.supervisorModule && typeof window.supervisorModule.getBulaMascotSvg === 'function') {
      return window.supervisorModule.getBulaMascotSvg();
    }
    return '<span style="font-size:2.4rem;">🛵</span>';
  },

  _escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  _ensureDom() {
    let backdrop = document.getElementById('bula-master-tour-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'bula-master-tour-backdrop';
      backdrop.className = 'bula-tour-backdrop bula-master-tour-backdrop';
      backdrop.style.display = 'none';
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
    }

    let widget = document.getElementById('bula-master-tour-widget');
    if (!widget) {
      widget = document.createElement('div');
      widget.id = 'bula-master-tour-widget';
      widget.className = 'bula-tour-widget bula-master-tour-widget';
      widget.style.display = 'none';
      widget.setAttribute('role', 'dialog');
      widget.setAttribute('aria-live', 'polite');
      widget.setAttribute('aria-label', 'Tutorial Maestro de BulaPay');
      widget.innerHTML = `
        <div id="bula-master-tour-pointer" class="bula-tour-pointer" aria-hidden="true">👆</div>
        <div class="bula-tour-card">
          <div id="bula-master-tour-avatar" class="bula-tour-avatar" aria-hidden="true"></div>
          <div class="bula-tour-bubble">
            <div class="bula-tour-bubble-top bula-tour-drag-handle" title="Arrastra para mover el tutorial">
              <span class="bula-tour-name-badge">⋮⋮ 🛵 Bula · Tutorial Maestro</span>
              <div class="bula-tour-top-controls">
                <span id="bula-master-tour-pill" class="bula-tour-step-pill">Módulo 1</span>
                <button type="button" id="btn-bula-master-pos-toggle" class="bula-tour-pos-toggle" onclick="event.stopPropagation(); if(window.bulaMasterTour) bulaMasterTour.toggleWidgetPosition();" title="Mover arriba / abajo" aria-label="Mover tutorial arriba o abajo">⬆️</button>
              </div>
            </div>
            <div id="bula-master-tour-message" class="bula-tour-message bula-master-message"></div>
            <div id="bula-master-tour-actions" class="bula-tour-actions bula-master-actions"></div>
          </div>
        </div>
      `;
      document.body.appendChild(widget);
    }

    const avatarEl = document.getElementById('bula-master-tour-avatar');
    if (avatarEl && !avatarEl.innerHTML.trim()) {
      avatarEl.innerHTML = this._getMascotSvg();
    }

    this._initDrag(widget);
    return { backdrop, widget };
  },

  _syncToggleIcon(widget) {
    const toggleBtn = document.getElementById('btn-bula-master-pos-toggle');
    if (!toggleBtn || !widget) return;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect ? widget.getBoundingClientRect() : { top: parseFloat(widget.style.top) || 0, height: widget.offsetHeight || 220 };
    const topVal = rect.height ? rect.top : (parseFloat(widget.style.top) || 0);
    const heightVal = rect.height || widget.offsetHeight || 220;
    const inUpperHalf = (topVal + (heightVal / 2)) < (vh / 2);
    toggleBtn.textContent = inUpperHalf ? '⬇️' : '⬆️';
    toggleBtn.title = inUpperHalf ? 'Mover tutorial abajo' : 'Mover tutorial arriba';
  },

  _clampCoords(widget, leftPos, topPos) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const w = widget.offsetWidth || Math.min(410, vw - 20);
    const h = widget.offsetHeight || 220;
    const pad = 8;
    return {
      left: Math.round(Math.max(pad, Math.min(leftPos, Math.max(pad, vw - w - pad)))),
      top: Math.round(Math.max(pad, Math.min(topPos, Math.max(pad, vh - h - pad))))
    };
  },

  _initDrag(widget) {
    if (!widget || widget._bulaMasterDragInit) return;
    widget._bulaMasterDragInit = true;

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
      const clamped = this._clampCoords(widget, pt.x - offsetX, pt.y - offsetY);
      widget.style.left = `${clamped.left}px`;
      widget.style.top = `${clamped.top}px`;
      this._syncToggleIcon(widget);
      if (ev.cancelable) ev.preventDefault();
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      widget.classList.remove('bula-tour-dragging');
      this._syncToggleIcon(widget);
    };

    widget.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    widget.addEventListener('touchstart', onStart, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
  },

  toggleWidgetPosition() {
    const widget = document.getElementById('bula-master-tour-widget');
    const pointer = document.getElementById('bula-master-tour-pointer');
    if (!widget) return;

    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect();
    const w = widget.offsetWidth || Math.min(410, vw - 20);
    const h = widget.offsetHeight || 220;
    const safeBottom = vw < 640 ? 78 : 16;
    const inUpperHalf = (rect.top + (h / 2)) < (vh / 2);

    const targetLeft = rect.width ? rect.left : Math.max(8, Math.round((vw - w) / 2));
    const targetTop = inUpperHalf ? (vh - h - safeBottom) : 10;
    const clamped = this._clampCoords(widget, targetLeft, targetTop);

    widget.classList.add('bula-tour-user-moved');
    widget.classList.toggle('bula-tour-pos-top', !inUpperHalf);
    if (widget.dataset) widget.dataset.userMoved = 'true';
    widget.style.left = `${clamped.left}px`;
    widget.style.top = `${clamped.top}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
    widget.style.margin = '0';
    widget.style.transform = 'none';

    if (pointer) {
      pointer.textContent = !inUpperHalf ? '👇' : '👆';
    }
    this._syncToggleIcon(widget);
  },

  _clearHighlights() {
    (this._highlightedEls || []).forEach(el => {
      if (el && el.classList) {
        el.classList.remove('bula-spotlight-target', 'bula-master-modal-highlight');
      }
    });
    this._highlightedEls = [];
    const viewSup = document.getElementById('view-supervisor');
    if (viewSup) viewSup.classList.remove('bula-tour-spotlight-on');
  },

  hideUI() {
    const backdrop = document.getElementById('bula-master-tour-backdrop');
    const widget = document.getElementById('bula-master-tour-widget');
    if (backdrop) backdrop.style.display = 'none';
    if (widget) {
      widget.style.display = 'none';
      widget.classList.remove('bula-tour-pos-top', 'bula-tour-user-moved', 'bula-tour-dragging');
      if (widget.dataset) widget.dataset.userMoved = '';
    }
    this._clearHighlights();

    if (this._repositionHandler) {
      window.removeEventListener('resize', this._repositionHandler);
      window.removeEventListener('scroll', this._repositionHandler, true);
      this._repositionHandler = null;
    }
    this._stopStepWatcher();
  },

  _stopStepWatcher() {
    if (this._stepMutationObserver) {
      try { this._stepMutationObserver.disconnect(); } catch (_) {}
      this._stepMutationObserver = null;
    }
    if (this._stepPollInterval) {
      clearInterval(this._stepPollInterval);
      this._stepPollInterval = null;
    }
    if (this._stepAdvanceTimer) {
      clearTimeout(this._stepAdvanceTimer);
      this._stepAdvanceTimer = null;
    }
  },

  _watchForStepElement(expectedStep, observeRoots, checkFn, nextStep, delayMs = 150) {
    this._stopStepWatcher();
    let triggered = false;
    const tryAdvance = () => {
      if (triggered || !this.active || this.currentStep !== expectedStep) return;
      if (checkFn()) {
        triggered = true;
        this._stopStepWatcher();
        this._stepAdvanceTimer = setTimeout(() => {
          this._stepAdvanceTimer = null;
          if (this.active && this.currentStep === expectedStep) {
            this.goToStep(nextStep);
          }
        }, delayMs);
      }
    };

    tryAdvance();
    if (triggered) return;

    if (typeof MutationObserver !== 'undefined') {
      this._stepMutationObserver = new MutationObserver(() => tryAdvance());
      (observeRoots || []).filter(Boolean).forEach(root => {
        try {
          this._stepMutationObserver.observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style']
          });
        } catch (_) {}
      });
    }

    // Respaldo ligero (120ms) para cambios fuera del subárbol observado
    this._stepPollInterval = setInterval(() => {
      if (!this.active || this.currentStep !== expectedStep) {
        this._stopStepWatcher();
        return;
      }
      tryAdvance();
    }, 120);
  },

  _positionWidget(targetEl, options = {}) {
    const widget = document.getElementById('bula-master-tour-widget');
    const pointer = document.getElementById('bula-master-tour-pointer');
    if (!widget) return;

    if (widget.dataset && widget.dataset.userMoved === 'true') {
      const curLeft = parseFloat(widget.style.left);
      const curTop = parseFloat(widget.style.top);
      if (!isNaN(curLeft) && !isNaN(curTop)) {
        const clamped = this._clampCoords(widget, curLeft, curTop);
        widget.style.left = `${clamped.left}px`;
        widget.style.top = `${clamped.top}px`;
        this._syncToggleIcon(widget);
      }
      return;
    }

    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const w = widget.offsetWidth || Math.min(410, vw - 20);
    const h = widget.offsetHeight || 225;
    const safeBottom = vw < 640 ? 78 : 16;

    if (!targetEl || options.centered) {
      widget.classList.remove('bula-tour-pos-top');
      const clamped = this._clampCoords(
        widget,
        Math.round((vw - w) / 2),
        options.preferBottom ? (vh - h - safeBottom) : Math.round((vh - h) / 2)
      );
      widget.style.left = `${clamped.left}px`;
      widget.style.top = `${clamped.top}px`;
      widget.style.right = 'auto';
      widget.style.bottom = 'auto';
      widget.style.margin = '0';
      widget.style.transform = 'none';
      if (pointer) pointer.style.display = 'none';
      this._syncToggleIcon(widget);
      return;
    }

    const rect = targetEl.getBoundingClientRect();
    let leftPos = rect.left + ((rect.width - w) / 2);
    if (leftPos + w > vw - 8) leftPos = vw - w - 8;
    if (leftPos < 8) leftPos = 8;

    const targetCenterY = rect.top + (rect.height / 2);
    const forceTop = Boolean(options.preferTop);
    const placeAbove = forceTop || targetCenterY > (vh * 0.48) || (rect.bottom + 10 + h > vh - safeBottom);

    let topPos;
    if (placeAbove) {
      widget.classList.add('bula-tour-pos-top');
      const idealAbove = rect.top - h - 10;
      if (idealAbove >= 8) {
        topPos = Math.min(idealAbove, Math.max(8, Math.round(vh * 0.12)));
        if (topPos + h > rect.top - 8) {
          topPos = Math.max(8, rect.top - h - 8);
        }
      } else {
        topPos = 8;
      }
    } else {
      widget.classList.remove('bula-tour-pos-top');
      const preferredTop = rect.bottom + 10;
      const maxTop = Math.max(8, vh - h - safeBottom);
      topPos = Math.max(8, Math.min(preferredTop, maxTop));
    }

    const clamped = this._clampCoords(widget, leftPos, topPos);
    widget.style.left = `${clamped.left}px`;
    widget.style.top = `${clamped.top}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
    widget.style.margin = '0';
    widget.style.transform = 'none';

    if (pointer) {
      const targetCenterX = rect.left + (rect.width / 2);
      const pointerLeft = Math.max(20, Math.min(w - 46, Math.round(targetCenterX - clamped.left - 12)));
      pointer.textContent = placeAbove ? '👇' : '👆';
      pointer.style.marginLeft = `${pointerLeft}px`;
      pointer.style.display = options.hidePointer ? 'none' : 'inline-flex';
    }
    this._syncToggleIcon(widget);
  },

  _renderStep({ stepId, pill, htmlMessage, targets = [], primaryTarget = null, useBackdrop = false, inModal = false, preferTop = false, preferBottom = false, centered = false, hidePointer = false, primaryBtn = null, skipLabel = 'Omitir tutorial' }) {
    this.currentStep = stepId;
    this.hideUI();

    const { backdrop, widget } = this._ensureDom();
    const pillEl = document.getElementById('bula-master-tour-pill');
    const msgEl = document.getElementById('bula-master-tour-message');
    const actionsEl = document.getElementById('bula-master-tour-actions');
    const viewSup = document.getElementById('view-supervisor');

    if (useBackdrop && !inModal) {
      if (viewSup) viewSup.classList.add('bula-tour-spotlight-on');
      if (backdrop) backdrop.style.display = 'block';
    }

    const highlightClass = inModal ? 'bula-master-modal-highlight' : 'bula-spotlight-target';
    targets.filter(Boolean).forEach(el => {
      el.classList.add(highlightClass);
      this._highlightedEls.push(el);
    });

    const scrollTarget = primaryTarget || targets[0] || null;
    if (scrollTarget && typeof scrollTarget.scrollIntoView === 'function') {
      try {
        scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {}
    }

    if (pillEl) pillEl.textContent = pill;
    if (msgEl) msgEl.innerHTML = htmlMessage;
    if (actionsEl) {
      const primaryHtml = primaryBtn
        ? `<button type="button" id="btn-bula-master-primary" class="bula-tour-btn-understood" onclick="if(window.bulaMasterTour) bulaMasterTour.${primaryBtn.action};">${this._escapeHtml(primaryBtn.label)}</button>`
        : '';
      actionsEl.innerHTML = `
        ${primaryHtml}
        <button type="button" id="btn-bula-master-skip" class="bula-tour-btn-skip" onclick="if(window.bulaMasterTour) bulaMasterTour.skip();">${this._escapeHtml(skipLabel)}</button>
      `;
    }

    widget.style.display = 'block';
    const posOpts = { preferTop, preferBottom, centered, hidePointer };
    this._positionWidget(scrollTarget, posOpts);

    this._repositionHandler = () => {
      if (this.active && this.currentStep === stepId) {
        this._positionWidget(scrollTarget, posOpts);
      }
    };
    window.addEventListener('resize', this._repositionHandler);
    window.addEventListener('scroll', this._repositionHandler, true);
    setTimeout(() => this._repositionHandler && this._repositionHandler(), 260);
    setTimeout(() => this._repositionHandler && this._repositionHandler(), 550);
  },

  _closeAllSupervisorModals() {
    const sup = window.supervisorModule;
    if (!sup) return;
    try {
      if (typeof sup.closeKpiModal === 'function') {
        ['agents', 'capital', 'blacklist', 'collected', 'progress'].forEach(k => sup.closeKpiModal(k));
      }
      if (typeof sup.closeCierreCajaModal === 'function') sup.closeCierreCajaModal();
      const auditOverlay = document.getElementById('modal-agent-audit-portfolio');
      if (auditOverlay) {
        auditOverlay.classList.remove('active');
        auditOverlay.style.display = 'none';
      }
    } catch (_) {}
  },

  async findNewRouteContext(currentUser) {
    const sup = window.supervisorModule;
    if (!sup || !currentUser || !currentUser.username) return null;

    let routes = [];
    try {
      if (typeof sup.getSupervisorOwnedRoutes === 'function') {
        routes = await sup.getSupervisorOwnedRoutes(currentUser, false);
      } else if (window.BulaPayDB && typeof window.BulaPayDB.getRoutes === 'function') {
        routes = await window.BulaPayDB.getRoutes();
      }
    } catch (_) {
      routes = [];
    }

    const newRoute = (routes || []).find(r => {
      if (!r) return false;
      const isMigrated = r.es_ruta_migrada === true || r.es_ruta_migrada === 'true' || Boolean(r.migracion_expira_en);
      return !isMigrated;
    });

    if (!newRoute) return null;

    return {
      mode: 'new',
      route: newRoute,
      routeName: newRoute.name || 'tu ruta',
      agentName: newRoute.agentName || newRoute.agentUsername || 'tu agente',
      clientsCount: 0
    };
  },

  startForMigratedRoute(routeCtx = null) {
    if (this.active || this.scheduled) return;

    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.username) return;
    if (this.isCompleted(currentUser)) return;

    const roleLower = String(currentUser.role || currentUser.rol || '').trim().toLowerCase();
    if (roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador') {
      return;
    }

    const viewSup = document.getElementById('view-supervisor');
    if (viewSup && !viewSup.classList.contains('active')) return;

    const ctx = {
      mode: 'migrated',
      route: (routeCtx && routeCtx.route) || null,
      routeName: (routeCtx && routeCtx.routeName) || 'tu ruta',
      agentName: (routeCtx && routeCtx.agentName) || 'tu agente',
      clientsCount: 0
    };

    this.contextRoute = ctx.route;
    this.selectedAgentName = ctx.agentName;
    this.showWelcomeModal(ctx);
  },

  startForNewRoute(routeCtx = null) {
    if (this.active || this.scheduled) return;
    if (window.supervisorModule && window.supervisorModule._bulaTourActive) return;

    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.username) return;
    if (this.isCompleted(currentUser)) return;

    const ctx = routeCtx && routeCtx.routeName
      ? {
          mode: 'new',
          route: routeCtx.route || null,
          routeName: routeCtx.routeName,
          agentName: routeCtx.agentName || 'tu agente',
          clientsCount: 0
        }
      : null;

    this.scheduled = true;
    setTimeout(async () => {
      this.scheduled = false;
      const viewSup = document.getElementById('view-supervisor');
      if (viewSup && !viewSup.classList.contains('active')) return;
      if (window.supervisorModule && window.supervisorModule._bulaTourActive) return;
      if (this.isCompleted(currentUser)) return;

      const resolvedCtx = ctx || (await this.findNewRouteContext(currentUser));
      if (!resolvedCtx) return;

      this.contextRoute = resolvedCtx.route;
      this.selectedAgentName = resolvedCtx.agentName;
      await this.showWelcomeModal(resolvedCtx);
    }, 350);
  },

  async maybeStart() {
    if (this.active || this.scheduled) return;
    if (window.supervisorModule && window.supervisorModule._bulaTourActive) return;

    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.username) return;
    if (this.isCompleted(currentUser)) return;

    const roleLower = String(currentUser.role || currentUser.rol || '').trim().toLowerCase();
    if (roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador') {
      return;
    }

    if (!window.supervisorModule || typeof window.supervisorModule.isBulaTourCompleted !== 'function' || !window.supervisorModule.isBulaTourCompleted(currentUser)) {
      return;
    }

    const ctx = await this.findNewRouteContext(currentUser);
    if (!ctx) return;

    this.contextRoute = ctx.route;
    this.selectedAgentName = ctx.agentName;
    this.scheduled = true;

    setTimeout(async () => {
      this.scheduled = false;
      const viewSup = document.getElementById('view-supervisor');
      if (viewSup && !viewSup.classList.contains('active')) return;
      if (window.supervisorModule && window.supervisorModule._bulaTourActive) return;
      if (this.isCompleted(currentUser)) return;
      await this.showWelcomeModal(ctx);
    }, 600);
  },

  async showWelcomeModal(ctx) {
    const isNewRoute = Boolean(ctx && ctx.mode === 'new');
    const safeAgent = this._escapeHtml(ctx && ctx.agentName ? ctx.agentName : 'tu agente');
    const safeRoute = this._escapeHtml(ctx && ctx.routeName ? ctx.routeName : 'tu ruta');

    const modalTitle = isNewRoute
      ? '🚀 ¡Tu primera ruta está lista!'
      : '🎓 Tutorial Maestro de BulaPay';
    const welcomeTextHtml = isNewRoute
      ? `🎉 ¡Felicidades por crear tu primera ruta <strong>${safeRoute}</strong>! Tu agente <strong>${safeAgent}</strong> ya está listo para salir a trabajar. Te ofrecemos un tutorial breve para que seas un <strong>Master en BulaPay</strong> y domines todo tu panel desde el día uno.`
      : `🎉 ¡Genial! Ya el agente <strong>${safeAgent}</strong> puede iniciar sesión y empezar a migrar los datos. ¿Quieres seguir con el tutorial? Daremos un recorrido de <strong>5 minutos</strong> por BulaPay.`;
    const confirmBtnText = isNewRoute ? 'Aceptar tutorial' : 'Aceptar';

    if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
      const res = await Swal.fire({
        title: modalTitle,
        html: `
          <div class="bula-step4-modal-wrap">
            <div class="bula-step4-mascot-row">
              <div class="bula-step4-mascot-avatar" aria-hidden="true">${this._getMascotSvg()}</div>
              <p class="bula-step4-mascot-quote">${welcomeTextHtml}</p>
            </div>
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: confirmBtnText,
        cancelButtonText: 'Omitir',
        allowOutsideClick: false,
        background: '#0b132b',
        color: '#ffffff',
        confirmButtonColor: '#10b981',
        cancelButtonColor: '#475569'
      });

      if (res && res.isConfirmed) {
        this.active = true;
        this.goToStep('1.1');
      } else {
        this.markCompleted();
      }
      return;
    }

    // Fallback si SweetAlert2 no está disponible
    this.active = true;
    this._renderStep({
      stepId: 'welcome',
      pill: 'Bienvenida Master',
      htmlMessage: welcomeTextHtml,
      useBackdrop: true,
      centered: true,
      hidePointer: true,
      primaryBtn: { label: confirmBtnText, action: "goToStep('1.1')" },
      skipLabel: 'Omitir'
    });
  },

  goToStep(stepId) {
    if (!this.active) return;

    // --------------------------------------------------
    // MÓDULO 1: AGENTES DE RUTA ACTIVOS
    // --------------------------------------------------
    if (stepId === '1.1') {
      this._closeAllSupervisorModals();
      const cardAgents = document.getElementById('sup-kpi-card-agents');
      this._renderStep({
        stepId: '1.1',
        pill: 'Módulo 1 · Paso 1 de 4',
        htmlMessage: 'Empecemos por <strong>Agentes Activos</strong>. Pincha en la tarjeta resaltada para ver tus rutas activas y los clientes migrados.',
        targets: [cardAgents],
        primaryTarget: cardAgents,
        useBackdrop: true
      });
      const modalAgents = document.getElementById('modal-kpi-agents');
      const listAgents = document.getElementById('modal-agents-list-container');
      this._watchForStepElement(
        '1.1',
        [modalAgents, listAgents],
        () => {
          const isOpen = modalAgents && (modalAgents.classList.contains('active') || modalAgents.style.display === 'flex');
          const hasRouteCard = Boolean(listAgents && (listAgents.querySelector('[data-agent-username]') || listAgents.children.length > 0));
          return Boolean(isOpen && hasRouteCard);
        },
        '1.2',
        150
      );
      return;
    }

    if (stepId === '1.2') {
      const listEl = document.getElementById('modal-agents-list-container');
      this._renderStep({
        stepId: '1.2',
        pill: 'Módulo 1 · Paso 2 de 4',
        htmlMessage: 'Aquí puedes ver cuántas rutas tienes activas. <strong>Pincha la ruta</strong> que quieres auditar.',
        targets: [listEl],
        primaryTarget: listEl,
        inModal: true,
        preferBottom: true
      });
      const detailEl = document.getElementById('modal-agent-detail-section');
      this._watchForStepElement(
        '1.2',
        [detailEl],
        () => Boolean(detailEl && detailEl.style.display !== 'none' && getComputedStyle(detailEl).display !== 'none'),
        '1.3',
        150
      );
      return;
    }

    if (stepId === '1.3') {
      const detailEl = document.getElementById('modal-agent-detail-section');
      const safeName = this._escapeHtml(this.selectedAgentName || 'tu agente');
      this._renderStep({
        stepId: '1.3',
        pill: 'Módulo 1 · Paso 3 de 4',
        htmlMessage: `Aquí ves los <strong>Detalles de Operación</strong> de <strong>${safeName}</strong>: <strong>Clientes Asignados</strong>, <strong>Capital de Ruta</strong>, <strong>Recaudado Hoy</strong>, <strong>Liquidados Hoy</strong> y la <strong>campanita 🔔</strong> (sirve para ver alertas y notificaciones de esa ruta).`,
        targets: [detailEl],
        primaryTarget: detailEl,
        inModal: true,
        preferTop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('1.4')" }
      });
      return;
    }

    if (stepId === '1.4') {
      const btnPortfolio = document.getElementById('btn-view-agent-clients');
      this._renderStep({
        stepId: '1.4',
        pill: 'Módulo 1 · Paso 4 de 4',
        htmlMessage: 'Aquí abajo tienes el botón verde <strong>Mirar cartera de clientes</strong>. Aquí puedes ver los cartones en tiempo real: si el cliente está en <strong>rojo</strong>, aún no ha pagado la cuota de hoy; si está en <strong>verde</strong>, ya pagó. Al pinchar cualquiera podrás ver su cartón completo.',
        targets: [btnPortfolio],
        primaryTarget: btnPortfolio,
        inModal: true,
        preferTop: true,
        primaryBtn: { label: 'Continuar ➔', action: "goToStep('1.close')" }
      });
      return;
    }

    if (stepId === '1.close') {
      this._closeAllSupervisorModals();
      this._renderStep({
        stepId: '1.close',
        pill: 'Módulo 1 completado',
        htmlMessage: '¡Excelente! Con esto terminamos el primer tutorial. ¿Quieres pasar a <strong>Capital Asignado</strong>?',
        useBackdrop: true,
        centered: true,
        hidePointer: true,
        primaryBtn: { label: 'Sí, vamos', action: "goToStep('2.1')" },
        skipLabel: 'Omitir'
      });
      return;
    }

    // --------------------------------------------------
    // MÓDULO 2: CAPITAL ASIGNADO
    // --------------------------------------------------
    if (stepId === '2.1') {
      this._closeAllSupervisorModals();
      const cardCapital = document.getElementById('sup-kpi-card-capital');
      this._renderStep({
        stepId: '2.1',
        pill: 'Módulo 2 · Paso 1 de 2',
        htmlMessage: 'Ahora pincha en la tarjeta <strong>Capital Asignado</strong> para conocer el desglose financiero de tu inversión.',
        targets: [cardCapital],
        primaryTarget: cardCapital,
        useBackdrop: true
      });
      const modalCap = document.getElementById('modal-kpi-capital');
      this._watchForStepElement(
        '2.1',
        [modalCap],
        () => Boolean(modalCap && (modalCap.classList.contains('active') || modalCap.style.display === 'flex')),
        '2.2',
        150
      );
      return;
    }

    if (stepId === '2.2') {
      const capModalCard = document.querySelector('#modal-kpi-capital .supervisor-modal-card');
      this._renderStep({
        stepId: '2.2',
        pill: 'Módulo 2 · Paso 2 de 2',
        htmlMessage: 'Aquí, cuando inyectes capital a una ruta, podrás ver sus movimientos, pérdidas y ganancias. ⚠️ <strong>Ojo:</strong> recuerda que estos son solo datos de referencia; tú eres el responsable del capital en efectivo.',
        targets: [capModalCard],
        primaryTarget: capModalCard,
        inModal: true,
        preferBottom: true,
        hidePointer: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('2.close')" }
      });
      return;
    }

    if (stepId === '2.close') {
      this._closeAllSupervisorModals();
      this._renderStep({
        stepId: '2.close',
        pill: 'Módulo 2 completado',
        htmlMessage: 'Sigamos con el ítem 3: <strong>Cierre de Caja</strong>. Es muy importante este punto.',
        useBackdrop: true,
        centered: true,
        hidePointer: true,
        primaryBtn: { label: 'Aceptar', action: "goToStep('3.1')" },
        skipLabel: 'Omitir'
      });
      return;
    }

    // --------------------------------------------------
    // MÓDULO 3: CIERRE DE CAJA (El más detallado)
    // --------------------------------------------------
    if (stepId === '3.1') {
      this._closeAllSupervisorModals();
      const cardCierre = document.getElementById('sup-kpi-card-cierre');
      this._renderStep({
        stepId: '3.1',
        pill: 'Módulo 3 · Paso 1 de 5',
        htmlMessage: 'Pincha en <strong>Cierre de Caja Diario</strong> para aprender a cuadrar el efectivo al centavo.',
        targets: [cardCierre],
        primaryTarget: cardCierre,
        useBackdrop: true
      });
      const modalCierre = document.getElementById('modal-kpi-cierre-caja');
      this._watchForStepElement(
        '3.1',
        [modalCierre],
        () => Boolean(modalCierre && modalCierre.classList.contains('active')),
        '3.2',
        150
      );
      return;
    }

    if (stepId === '3.2') {
      const routeSel = document.getElementById('modal-cierre-route-select');
      const addFundBtn = document.getElementById('btn-add-fund-cierre');
      this._renderStep({
        stepId: '3.2',
        pill: 'Módulo 3 · Paso 2 de 5',
        htmlMessage: 'Arriba puedes <strong>filtrar la ruta</strong> (o ver el <strong>Consolidado General</strong>). Y con el botón <strong>+ Agregar Fondo a la Ruta</strong> inyectas efectivo inicial para el agente.',
        targets: [routeSel, addFundBtn],
        primaryTarget: addFundBtn || routeSel,
        inModal: true,
        preferBottom: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('3.3')" }
      });
      return;
    }

    if (stepId === '3.3') {
      // Desplegar el acordeón verde de Total Recaudado Hoy para que el supervisor vea cada ítem mientras lee
      const recaudoBox = document.getElementById('cierre-desglose-recaudo');
      if (recaudoBox && (recaudoBox.style.display === 'none' || !recaudoBox.style.display)) {
        if (window.supervisorModule && typeof window.supervisorModule.toggleCierreAccordion === 'function') {
          window.supervisorModule.toggleCierreAccordion('recaudo');
        }
      }
      const headerRecaudo = document.getElementById('cierre-header-recaudo') || recaudoBox;
      this._renderStep({
        stepId: '3.3',
        pill: 'Módulo 3 · Paso 3 de 5',
        htmlMessage: `
          Al presionar el botón verde <strong>Total Recaudado Hoy</strong> se despliega el desglose:
          <ul class="bula-master-list">
            <li><strong>Cuotas Normales:</strong> pagos diarios regulares cobrados hoy.</li>
            <li><strong>Pagos Masivos:</strong> cuando un cliente adelanta o paga varias cuotas juntas.</li>
            <li><strong>Entradas por Renovación:</strong> saldos/abonos recibidos al renovar un crédito.</li>
            <li><strong>Liquidaciones por Mora:</strong> cobros de cartones atrasados o vencidos que se ponen al día.</li>
            <li><strong>Descuentos Software / Papelería:</strong> retenciones o cobros por papelería/seguro aplicados al crédito.</li>
          </ul>
        `,
        targets: [headerRecaudo],
        primaryTarget: headerRecaudo,
        inModal: true,
        preferBottom: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('3.4')" }
      });
      return;
    }

    if (stepId === '3.4') {
      // Cerrar recaudo y desplegar Total Prestado Hoy para enfocar los 4 conceptos
      const recaudoBox = document.getElementById('cierre-desglose-recaudo');
      if (recaudoBox && recaudoBox.style.display !== 'none') {
        if (window.supervisorModule && typeof window.supervisorModule.toggleCierreAccordion === 'function') {
          window.supervisorModule.toggleCierreAccordion('recaudo');
        }
      }
      const prestadoBox = document.getElementById('cierre-desglose-prestado');
      if (prestadoBox && (prestadoBox.style.display === 'none' || !prestadoBox.style.display)) {
        if (window.supervisorModule && typeof window.supervisorModule.toggleCierreAccordion === 'function') {
          window.supervisorModule.toggleCierreAccordion('prestado');
        }
      }
      const headerPrestado = document.getElementById('cierre-header-prestado') || prestadoBox;
      this._renderStep({
        stepId: '3.4',
        pill: 'Módulo 3 · Paso 4 de 5',
        htmlMessage: `
          Al presionar el botón rojo <strong>Total Prestado Hoy</strong> verás su desglose (¡ojo a los dos primeros!):
          <ul class="bula-master-list">
            <li><strong>Capital Asignado por el Supervisor:</strong> dinero nuevo que <strong>tú</strong> le inyectaste desde tu bolsillo/oficina a la ruta. <strong>⚠️ Importante: esto NO saca diferencia ni se resta de la caja de cobros del día</strong> (es una inyección de capital, no un préstamo salido del recaudo).</li>
            <li><strong>Salida de Capital Asignado por Renovación:</strong> renovación cubierta con tu capital asignado (tampoco descuadra el recaudo en efectivo del día).</li>
            <li><strong>Préstamos Nuevos / Recaudo Diario:</strong> créditos nuevos que el agente sí desembolsó usando la plata que cobró en la calle (esto sí descuenta del efectivo a entregar).</li>
            <li><strong>Desembolsos Netos por Renovación:</strong> el efectivo neto que salió del recaudo al entregar una renovación.</li>
          </ul>
        `,
        targets: [headerPrestado],
        primaryTarget: headerPrestado,
        inModal: true,
        preferTop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('3.5')" }
      });
      return;
    }

    if (stepId === '3.5') {
      const btnCloseShift = document.getElementById('btn-confirm-cierre-supervisor');
      const btnArchive = document.getElementById('badge-jornadas-archivadas');
      this._renderStep({
        stepId: '3.5',
        pill: 'Módulo 3 · Paso 5 de 5',
        htmlMessage: 'Al pulsar <strong>Realizar Cierre de Jornada</strong>, la caja se reinicia a <strong>$0</strong> para el día siguiente y todo el historial queda guardado en <strong>Jornadas Archivadas</strong> para auditoría futura.',
        targets: [btnCloseShift, btnArchive],
        primaryTarget: btnCloseShift || btnArchive,
        inModal: true,
        preferTop: true,
        primaryBtn: { label: 'Continuar ➔', action: "goToStep('3.close')" }
      });
      return;
    }

    if (stepId === '3.close') {
      this._closeAllSupervisorModals();
      this._renderStep({
        stepId: '3.close',
        pill: 'Módulo 3 completado',
        htmlMessage: '¡Excelente, ya eres un Master en la caja! Cualquier duda puedes contactarnos en el botón verde de arriba (<strong>Contáctanos</strong>). ¿Quieres pasar al ítem 4: <strong>Lista Negra</strong>?',
        useBackdrop: true,
        centered: true,
        hidePointer: true,
        primaryBtn: { label: 'Sí, continuar', action: "goToStep('4.1')" },
        skipLabel: 'Omitir'
      });
      return;
    }

    // --------------------------------------------------
    // MÓDULO 4: LISTA NEGRA + CIERRE GENERAL
    // --------------------------------------------------
    if (stepId === '4.1') {
      this._closeAllSupervisorModals();
      const cardBlacklist = document.getElementById('sup-kpi-card-blacklist');
      this._renderStep({
        stepId: '4.1',
        pill: 'Módulo 4 · Paso 1 de 4',
        htmlMessage: 'Pincha en la tarjeta <strong>Lista Negra</strong> para conocer cómo alertar a tu equipo sobre morosos o fugas de capital.',
        targets: [cardBlacklist],
        primaryTarget: cardBlacklist,
        useBackdrop: true
      });
      const modalBl = document.getElementById('modal-kpi-blacklist');
      this._watchForStepElement(
        '4.1',
        [modalBl],
        () => Boolean(modalBl && (modalBl.classList.contains('active') || modalBl.style.display === 'flex')),
        '4.1b',
        150
      );
      return;
    }

    if (stepId === '4.1b') {
      const blModalCard = document.querySelector('#modal-kpi-blacklist .supervisor-modal-card');
      this._renderStep({
        stepId: '4.1b',
        pill: 'Módulo 4 · Paso 1 de 4',
        htmlMessage: 'Fíjate: aquí puedes ver los clientes en <strong>Lista Negra</strong> que no pagaron o se fugaron con el capital, junto con todos sus datos para alertar a tu equipo.',
        targets: [blModalCard],
        primaryTarget: blModalCard,
        inModal: true,
        preferBottom: true,
        hidePointer: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('4.2')" }
      });
      return;
    }

    if (stepId === '4.2') {
      this._closeAllSupervisorModals();
      const btnManage = document.getElementById('btn-route-tab-manage');
      this._renderStep({
        stepId: '4.2',
        pill: 'Módulo 4 · Paso 2 de 4',
        htmlMessage: 'Aquí en <strong>Gestionar Rutas</strong> puedes editar la ruta, cambiarle el nombre, eliminar al agente responsable, asignar otro cobrador o cambiar contraseñas.',
        targets: [btnManage],
        primaryTarget: btnManage,
        useBackdrop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('4.3')" }
      });
      return;
    }

    if (stepId === '4.3') {
      const btnMap = document.getElementById('btn-toggle-supervisor-map');
      this._renderStep({
        stepId: '4.3',
        pill: 'Módulo 4 · Paso 3 de 4',
        htmlMessage: 'Aquí en <strong>Ver agente en mapa</strong> puedes ver la ubicación de tu agente en tiempo real, en vivo.',
        targets: [btnMap],
        primaryTarget: btnMap,
        useBackdrop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('4.4')" }
      });
      return;
    }

    if (stepId === '4.4') {
      const liveFeedCard = document.getElementById('supervisor-live-feed-card');
      this._renderStep({
        stepId: '4.4',
        pill: 'Módulo 4 · Paso 4 de 4',
        htmlMessage: 'Y por último, aquí en <strong>Progreso en Vivo</strong> ves el movimiento de tus rutas en tiempo real.',
        targets: [liveFeedCard],
        primaryTarget: liveFeedCard,
        useBackdrop: true,
        preferTop: true,
        primaryBtn: { label: 'Finalizar tutorial 🎉', action: 'showFinalCelebration()' }
      });
    }
  },

  async showFinalCelebration() {
    this.hideUI();
    const finalHtml = '🎉 ¡Felicidades! Cursaste los 4 ítems más importantes. Listo, esto fue todo: puedes escribirnos por cualquier duda en <strong>Contáctanos</strong>. ¡Ya estás listo para operar BulaPay como un Master Supervisor!';

    if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
      await Swal.fire({
        title: '🏆 ¡Eres un Master en BulaPay!',
        html: `
          <div class="bula-step4-modal-wrap">
            <div class="bula-step4-mascot-row">
              <div class="bula-step4-mascot-avatar" aria-hidden="true">${this._getMascotSvg()}</div>
              <p class="bula-step4-mascot-quote">${finalHtml}</p>
            </div>
          </div>
        `,
        confirmButtonText: '¡A trabajar como Master!',
        background: '#0b132b',
        color: '#ffffff',
        confirmButtonColor: '#10b981'
      });
    } else {
      alert('🎉 ¡Felicidades! Cursaste los 4 ítems más importantes. Listo, esto fue todo: puedes escribirnos por cualquier duda en Contáctanos. ¡Ya estás listo para operar BulaPay como un Master Supervisor!');
    }

    this.markCompleted();
  },

  // --------------------------------------------------
  // HOOKS NO INTRUSIVOS DESDE supervisorModule
  // --------------------------------------------------
  onKpiModalOpening(kpi) {
    if (!this.active) return;
    if (
      (kpi === 'agents' && this.currentStep === '1.1') ||
      (kpi === 'capital' && this.currentStep === '2.1') ||
      (kpi === 'blacklist' && this.currentStep === '4.1') ||
      (kpi === 'cierre' && this.currentStep === '3.1')
    ) {
      const backdrop = document.getElementById('bula-master-tour-backdrop');
      if (backdrop) backdrop.style.display = 'none';
      const viewSup = document.getElementById('view-supervisor');
      if (viewSup) viewSup.classList.remove('bula-tour-spotlight-on');
      this._clearHighlights();
    }
  },

  onKpiModalOpened(kpi) {
    if (!this.active) return;
    if (kpi === 'agents' && this.currentStep === '1.1') {
      this._stopStepWatcher();
      this._stepAdvanceTimer = setTimeout(() => this.active && this.currentStep === '1.1' && this.goToStep('1.2'), 150);
    } else if (kpi === 'capital' && this.currentStep === '2.1') {
      this._stopStepWatcher();
      this._stepAdvanceTimer = setTimeout(() => this.active && this.currentStep === '2.1' && this.goToStep('2.2'), 150);
    } else if (kpi === 'blacklist' && this.currentStep === '4.1') {
      this._stopStepWatcher();
      this._stepAdvanceTimer = setTimeout(() => this.active && this.currentStep === '4.1' && this.goToStep('4.1b'), 150);
    }
  },

  onAgentDetailsOpened(agentName = '') {
    if (!this.active) return;
    if (agentName) this.selectedAgentName = agentName;
    if (this.currentStep === '1.2') {
      this._stopStepWatcher();
      this._stepAdvanceTimer = setTimeout(() => this.active && this.currentStep === '1.2' && this.goToStep('1.3'), 150);
    }
  },

  onAgentPortfolioOpened() {
    if (!this.active || this.currentStep !== '1.4') return;
    // Mantener el globito visible arriba de la cartera en tiempo real para que pueda continuar cuando termine de ver los cartones
    const widget = document.getElementById('bula-master-tour-widget');
    if (widget) {
      widget.style.zIndex = '110000';
      this._positionWidget(null, { centered: false, preferBottom: true });
    }
  },

  onCierreCajaOpened() {
    if (!this.active) return;
    if (this.currentStep === '3.1') {
      this._stopStepWatcher();
      this._stepAdvanceTimer = setTimeout(() => this.active && this.currentStep === '3.1' && this.goToStep('3.2'), 150);
    }
  }
};

window.bulaMasterTour = bulaMasterTour;
