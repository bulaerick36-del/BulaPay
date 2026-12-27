// ==========================================================================
// TOUR GUIADO INTERACTIVO DE "BULA" PARA AGENTE INDEPENDIENTE (#agent)
// ==========================================================================
// - Exclusivo para role === 'Agente Independiente' (NO afecta Agente de Ruta ni #supervisor).
// - Bandera de completado: bula_tour_indep_completado_${currentUser.id} (localStorage por usuario + Supabase users).
// - Globito arrastrable (mouse + touch), botón rápido ⬆️/⬇️, auto-scroll y "Omitir tutorial".
// - Camino A: Nueva Ruta / Desde Cero -> Mi Negocio + Modo Práctica Sandbox (1234567890).
// - Camino B: Migrar mi Ruta / Mis Datos (24h) -> Patrimonio ("Migrar mis datos") -> M1..M4.

const bulaIndepTour = {
  active: false,
  scheduled: false,
  currentStep: null,
  selectedPath: null, // 'A' | 'B'
  _activeUserId: null,
  _migratedSampleCedula: '',
  _highlightedEls: [],
  _repositionHandler: null,
  _dragOffset: null,
  _manualDock: null, // 'top' | 'bottom' | null
  _pausedForModal: false,
  _modalObserver: null,
  _resumeTimer: null,

  _getCurrentUser() {
    return (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
      ? window.BulaPayDB.getCurrentUser()
      : null;
  },

  _isIndependentUser(user = null) {
    const u = user || this._getCurrentUser();
    if (!u) return false;
    if (window.BulaPayDB && typeof window.BulaPayDB.isIndependentAgentUser === 'function' && window.BulaPayDB.isIndependentAgentUser(u)) {
      return true;
    }
    const r = String(u.role || u.rol || '').trim().toLowerCase();
    return (
      r === 'agente independiente' ||
      r === 'agente_independiente' ||
      r === 'cobrador independiente' ||
      r === 'cobrador_independiente' ||
      r === 'independent' ||
      r === 'independiente'
    );
  },

  _getStorageKey(user = null) {
    const u = user || this._getCurrentUser();
    const uid = (u && u.id != null && String(u.id).trim() !== '')
      ? String(u.id).trim()
      : String(u && u.username ? u.username : '').trim().toLowerCase();
    return uid ? `bula_tour_indep_completado_${uid}` : null;
  },

  isCompleted(user = null) {
    try {
      const u = user || this._getCurrentUser();
      if (!u) return false;
      if (u.bula_tour_indep_completado === true || u.bula_tour_indep_completado === 'true') {
        return true;
      }
      const key = this._getStorageKey(u);
      if (key && localStorage.getItem(key) === 'true') return true;
    } catch (_) {}
    return false;
  },

  markCompleted() {
    const u = this._getCurrentUser();
    try {
      const key = this._getStorageKey(u);
      if (key) localStorage.setItem(key, 'true');
      if (u && typeof u === 'object') {
        u.bula_tour_indep_completado = true;
        if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
          window.BulaPayDB.setCurrentUser(u);
        }
      }
    } catch (_) {}

    this.active = false;
    this.scheduled = false;
    this.currentStep = null;
    this.selectedPath = null;
    this._activeUserId = null;
    this.hideUI();

    if (u && (u.id || u.username) && window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
      window.BulaPayDB.initSupabase().then(async (supabase) => {
        if (!supabase) return;
        if (u.id) {
          await supabase.from('users').update({ bula_tour_indep_completado: true }).eq('id', u.id);
        } else if (u.username) {
          await supabase.from('users').update({ bula_tour_indep_completado: true }).eq('username', u.username);
        }
      }).catch(() => {});
    }
  },

  skip() {
    this.markCompleted();
  },

  _getMascotSvg() {
    if (window.agentModule && typeof window.agentModule.getBulaAgentMascotSvg === 'function') {
      return window.agentModule.getBulaAgentMascotSvg();
    }
    if (typeof window.getBulaMascotSvg === 'function') {
      return window.getBulaMascotSvg();
    }
    return '<span style="font-size: 2.2rem;">🛵</span>';
  },

  maybeStart(userObj = null) {
    const u = userObj || this._getCurrentUser();
    const isIndependent = this._isIndependentUser(u);
    const uid = u && u.id != null ? String(u.id).trim() : '';
    const flag = uid ? localStorage.getItem(`bula_tour_indep_completado_${uid}`) : (this._getStorageKey(u) ? localStorage.getItem(this._getStorageKey(u)) : null);

    if (!isIndependent) return;

    // Si cambió el usuario en la misma sesión SPA sin recargar, limpiar estado anterior del tour
    if (this._activeUserId && uid && this._activeUserId !== uid) {
      this.active = false;
      this.scheduled = false;
      this.currentStep = null;
      this.selectedPath = null;
      this.hideUI();
    }

    if (this.active || this.scheduled) return;
    if (flag === 'true' || this.isCompleted(u)) return;

    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      const viewAgent = document.getElementById('view-agent');
      if (viewAgent && !viewAgent.classList.contains('active')) return;
      const freshU = this._getCurrentUser() || u;
      if (!this._isIndependentUser(freshU) || this.isCompleted(freshU)) return;
      this._activeUserId = freshU && freshU.id != null ? String(freshU.id).trim() : (freshU?.username || null);
      this.active = true;
      this.goToStep('1');
    }, 520);
  },

  // -------------------------------------------------------------------------
  // UI DEL GLOBITO ARRASTRABLE (z-index: 120000, sobre modales privados 99999/100000)
  // -------------------------------------------------------------------------
  _ensureUI() {
    let backdrop = document.getElementById('bula-indep-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'bula-indep-backdrop';
      backdrop.style.cssText = 'display: none; position: fixed; inset: 0; background: rgba(11, 19, 43, 0.52); z-index: 119000; pointer-events: none; transition: opacity 0.2s ease;';
      document.body.appendChild(backdrop);
    }

    let box = document.getElementById('bula-indep-bubble');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bula-indep-bubble';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-live', 'polite');
      box.style.cssText = [
        'display: none;',
        'position: fixed;',
        'left: 50%;',
        'bottom: 18px;',
        'transform: translateX(-50%);',
        'width: min(94vw, 405px);',
        'z-index: 120000;',
        'background: #ffffff;',
        'border: 2px solid #10b981;',
        'border-radius: 16px;',
        'box-shadow: 0 20px 44px rgba(11, 19, 43, 0.42), 0 0 0 3px rgba(16, 185, 129, 0.16);',
        'color: #0f172a;',
        'overflow: hidden;',
        'touch-action: none;',
        'box-sizing: border-box;'
      ].join(' ');
      document.body.appendChild(box);
    }
    return { backdrop, box };
  },

  _clearHighlights() {
    this._highlightedEls.forEach(item => {
      if (item && item.el) {
        item.el.style.position = item.origPos;
        item.el.style.zIndex = item.origZ;
        item.el.style.boxShadow = item.origShadow;
        item.el.style.outline = item.origOutline;
        item.el.style.borderRadius = item.origRadius;
      }
    });
    this._highlightedEls = [];
  },

  _isModalVisible(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return false;
    const inlineDisp = el.style && el.style.display;
    if (inlineDisp === 'none') return false;
    try {
      return window.getComputedStyle(el).display !== 'none';
    } catch (_) {
      return Boolean(inlineDisp && inlineDisp !== 'none');
    }
  },

  _isWorkspaceStep(stepId) {
    const s = String(stepId || '');
    return s === '1' || s.startsWith('M');
  },

  _getBlockingModalIdsForStep(stepId) {
    const baseModals = [
      'agent-route-tracking-modal',
      'agent-cash-report-modal',
      'cobro-invoice-modal',
      'gps-instructions-modal',
      'cobro-success-liquidation-modal'
    ];
    if (this._isWorkspaceStep(stepId)) {
      return baseModals.concat([
        'private-agent-panel-modal',
        'agent-cash-management-modal',
        'private-panel-cash-modal',
        'private-panel-blacklist-modal',
        'modal-inject-capital'
      ]);
    }
    return baseModals;
  },

  _hasBlockingModalOpen(stepId = this.currentStep) {
    const ids = this._getBlockingModalIdsForStep(stepId);
    return ids.some(id => this._isModalVisible(id));
  },

  _disconnectModalObserver() {
    if (this._modalObserver) {
      try { this._modalObserver.disconnect(); } catch (_) {}
      this._modalObserver = null;
    }
    if (this._resumeTimer) {
      clearTimeout(this._resumeTimer);
      this._resumeTimer = null;
    }
  },

  _bindModalObserver() {
    if (this._modalObserver || typeof MutationObserver === 'undefined') return;
    const watchedIds = [
      'agent-route-tracking-modal',
      'agent-cash-report-modal',
      'private-agent-panel-modal',
      'agent-cash-management-modal',
      'private-panel-cash-modal',
      'private-panel-blacklist-modal',
      'modal-inject-capital',
      'cobro-invoice-modal',
      'gps-instructions-modal',
      'cobro-success-liquidation-modal'
    ];
    this._modalObserver = new MutationObserver(() => {
      if (!this.active) return;
      this._syncModalPause();
    });
    watchedIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        this._modalObserver.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
      }
    });
  },

  _pauseUIForModal() {
    if (this._resumeTimer) {
      clearTimeout(this._resumeTimer);
      this._resumeTimer = null;
    }
    this._pausedForModal = true;
    this._clearHighlights();
    const backdrop = document.getElementById('bula-indep-backdrop');
    const box = document.getElementById('bula-indep-bubble');
    if (backdrop) backdrop.style.display = 'none';
    if (box) box.style.display = 'none';
  },

  _syncModalPause() {
    if (!this.active || !this.currentStep) return;
    if (this._hasBlockingModalOpen(this.currentStep)) {
      if (!this._pausedForModal || this._highlightedEls.length > 0) {
        this._pauseUIForModal();
      }
      return;
    }
    if (this._pausedForModal) {
      const stepAtClose = this.currentStep;
      if (this._resumeTimer) clearTimeout(this._resumeTimer);
      this._resumeTimer = setTimeout(() => {
        this._resumeTimer = null;
        if (!this.active || !this._pausedForModal) return;
        if (this._hasBlockingModalOpen(this.currentStep)) return;
        this._pausedForModal = false;
        if (this.currentStep === stepAtClose) {
          this.goToStep(this.currentStep);
        }
      }, 120);
    }
  },

  _highlightTargets(targets = []) {
    this._clearHighlights();
    (targets || []).forEach(el => {
      if (!el || !el.style) return;
      this._highlightedEls.push({
        el,
        origPos: el.style.position || '',
        origZ: el.style.zIndex || '',
        origShadow: el.style.boxShadow || '',
        origOutline: el.style.outline || '',
        origRadius: el.style.borderRadius || ''
      });
      const insidePrivateModal = Boolean(
        el.closest && el.closest('#private-agent-panel-modal, #agent-cash-management-modal, #private-panel-cash-modal, #private-panel-blacklist-modal')
      );
      const computedPos = window.getComputedStyle ? window.getComputedStyle(el).position : 'static';
      if (!computedPos || computedPos === 'static') {
        el.style.position = 'relative';
      }
      el.style.zIndex = insidePrivateModal ? '100500' : '10450';
      el.style.boxShadow = '0 0 0 3px #ffffff, 0 0 0 6px #10b981, 0 0 24px rgba(16, 185, 129, 0.65)';
      if (!el.style.borderRadius) el.style.borderRadius = '10px';
    });
  },

  hideUI() {
    this._clearHighlights();
    this._pausedForModal = false;
    this._disconnectModalObserver();
    const backdrop = document.getElementById('bula-indep-backdrop');
    const box = document.getElementById('bula-indep-bubble');
    if (backdrop) backdrop.style.display = 'none';
    if (box) box.style.display = 'none';
    if (this._repositionHandler) {
      window.removeEventListener('resize', this._repositionHandler);
      window.removeEventListener('scroll', this._repositionHandler, true);
      this._repositionHandler = null;
    }
  },

  _positionBubble(box, primaryTarget, preferTop = false) {
    if (!box) return;
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;

    if (this._dragOffset) {
      const rect = box.getBoundingClientRect();
      const clampedLeft = Math.max(8, Math.min(vw - (rect.width || 320) - 8, this._dragOffset.left));
      const clampedTop = Math.max(8, Math.min(vh - (rect.height || 180) - 8, this._dragOffset.top));
      box.style.transform = 'none';
      box.style.bottom = 'auto';
      box.style.left = `${clampedLeft}px`;
      box.style.top = `${clampedTop}px`;
      return;
    }

    let dockTop = Boolean(preferTop);
    if (this._manualDock === 'top') {
      dockTop = true;
    } else if (this._manualDock === 'bottom') {
      dockTop = false;
    } else if (primaryTarget && typeof primaryTarget.getBoundingClientRect === 'function') {
      const tr = primaryTarget.getBoundingClientRect();
      if (tr.height > 0 && tr.top > vh * 0.45) {
        dockTop = true;
      } else if (tr.height > 0 && tr.bottom < vh * 0.48) {
        dockTop = false;
      }
    }

    box.style.left = '50%';
    box.style.transform = 'translateX(-50%)';
    if (dockTop) {
      box.style.top = '14px';
      box.style.bottom = 'auto';
    } else {
      box.style.top = 'auto';
      box.style.bottom = '18px';
    }
  },

  toggleDockPosition() {
    const box = document.getElementById('bula-indep-bubble');
    if (!box) return;
    this._dragOffset = null;
    const isCurrentlyTop = box.style.top && box.style.top !== 'auto';
    this._manualDock = isCurrentlyTop ? 'bottom' : 'top';
    this._positionBubble(box, null, this._manualDock === 'top');
    const btn = box.querySelector('#bula-indep-dock-btn');
    if (btn) btn.textContent = this._manualDock === 'top' ? '⬇️' : '⬆️';
  },

  _attachDrag(box) {
    const handle = box.querySelector('#bula-indep-drag-handle');
    if (!handle || handle._dragBound) return;
    handle._dragBound = true;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    const getPoint = (ev) => (ev.touches && ev.touches[0]) ? ev.touches[0] : ev;

    const onStart = (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('button')) return;
      const pt = getPoint(ev);
      const rect = box.getBoundingClientRect();
      dragging = true;
      startX = pt.clientX;
      startY = pt.clientY;
      startLeft = rect.left;
      startTop = rect.top;
      handle.style.cursor = 'grabbing';
      box.style.transform = 'none';
      box.style.bottom = 'auto';
      box.style.left = `${startLeft}px`;
      box.style.top = `${startTop}px`;
    };

    const onMove = (ev) => {
      if (!dragging) return;
      if (ev.cancelable) ev.preventDefault();
      const pt = getPoint(ev);
      const vw = window.innerWidth || 360;
      const vh = window.innerHeight || 640;
      const rect = box.getBoundingClientRect();
      const nextLeft = Math.max(8, Math.min(vw - rect.width - 8, startLeft + (pt.clientX - startX)));
      const nextTop = Math.max(8, Math.min(vh - rect.height - 8, startTop + (pt.clientY - startY)));
      this._dragOffset = { left: nextLeft, top: nextTop };
      box.style.left = `${nextLeft}px`;
      box.style.top = `${nextTop}px`;
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      handle.style.cursor = 'grab';
    };

    handle.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);

    handle.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
  },

  _renderStep({ stepId, pill, htmlMessage, targets = [], primaryTarget = null, useBackdrop = false, preferTop = false, buttons = [] }) {
    this.currentStep = stepId;
    const { backdrop, box } = this._ensureUI();
    this._bindModalObserver();

    if (this._hasBlockingModalOpen(stepId)) {
      this._pauseUIForModal();
      return;
    }
    this._pausedForModal = false;

    if (primaryTarget && typeof primaryTarget.scrollIntoView === 'function') {
      try {
        primaryTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {}
    }

    this._highlightTargets(targets);
    backdrop.style.display = useBackdrop ? 'block' : 'none';

    const buttonsHtml = (buttons || []).map(b => {
      const bg = b.variant === 'secondary'
        ? 'background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1;'
        : (b.variant === 'amber'
            ? 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #ffffff; border: none;'
            : 'background: linear-gradient(135deg, #10b981, #059669); color: #ffffff; border: none;');
      return `<button type="button" onclick="window.bulaIndepTour.${b.action}" style="${bg} padding: 0.5rem 0.85rem; border-radius: 10px; font-size: 0.78rem; font-weight: 800; cursor: pointer; flex: ${b.full ? '1 1 100%' : '1 1 auto'}; text-align: center; box-shadow: 0 3px 8px rgba(15, 23, 42, 0.12);">${b.label}</button>`;
    }).join('');

    box.innerHTML = `
      <div id="bula-indep-drag-handle" style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.5rem 0.75rem; background: linear-gradient(135deg, #ecfdf5, #f0fdfa); border-bottom: 1px solid #d1fae5; cursor: grab; user-select: none;">
        <div style="display: flex; align-items: center; gap: 0.45rem; font-size: 0.76rem; font-weight: 800; color: #065f46;">
          <span>🛵 Bula · Guía Independiente</span>
          <span style="background: #d1fae5; color: #047857; padding: 0.12rem 0.48rem; border-radius: 999px; font-size: 0.68rem;">${pill}</span>
        </div>
        <div style="display: flex; align-items: center; gap: 0.3rem;">
          <button type="button" id="bula-indep-dock-btn" onclick="window.bulaIndepTour.toggleDockPosition()" title="Mover arriba o abajo" style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0.12rem 0.36rem; font-size: 0.72rem; cursor: pointer; line-height: 1.2;">⬆️</button>
          <button type="button" onclick="window.bulaIndepTour.skip()" style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0.16rem 0.48rem; font-size: 0.7rem; font-weight: 700; color: #475569; cursor: pointer;">Omitir tutorial</button>
        </div>
      </div>
      <div style="padding: 0.85rem 0.9rem; display: flex; gap: 0.7rem; align-items: flex-start;">
        <div style="width: 54px; min-width: 54px; height: 54px; flex-shrink: 0;" aria-hidden="true">${this._getMascotSvg()}</div>
        <div style="flex: 1; min-width: 0;">
          <div style="font-size: 0.82rem; line-height: 1.45; color: #1e293b;">${htmlMessage}</div>
          ${buttonsHtml ? `<div style="display: flex; flex-wrap: wrap; gap: 0.45rem; margin-top: 0.72rem;">${buttonsHtml}</div>` : ''}
        </div>
      </div>
    `;

    box.style.display = 'block';
    this._attachDrag(box);
    this._positionBubble(box, primaryTarget, preferTop);

    const dockBtn = box.querySelector('#bula-indep-dock-btn');
    if (dockBtn) {
      const isTop = box.style.top && box.style.top !== 'auto';
      dockBtn.textContent = isTop ? '⬇️' : '⬆️';
    }

    if (this._repositionHandler) {
      window.removeEventListener('resize', this._repositionHandler);
      window.removeEventListener('scroll', this._repositionHandler, true);
    }
    this._repositionHandler = () => {
      if (this.active) this._positionBubble(box, primaryTarget, preferTop);
    };
    window.addEventListener('resize', this._repositionHandler);
    window.addEventListener('scroll', this._repositionHandler, true);
  },

  // -------------------------------------------------------------------------
  // PASOS DEL RECORRIDO INICIAL + CAMINO A + CAMINO B
  // -------------------------------------------------------------------------
  goToStep(stepId) {
    if (!this.active) return;

    // --- PASO 1: Cabecera / Icono o nombre del cobrador ---
    if (stepId === '1') {
      const trigger = document.getElementById('agent-profile-trigger');
      this._renderStep({
        stepId: '1',
        pill: 'Paso 1 de 3',
        htmlMessage: '¡Bienvenido a BulaPay! Para empezar, pincha en <strong>tu icono o en tu nombre</strong> arriba para entrar a tu panel privado.',
        targets: [trigger],
        primaryTarget: trigger,
        useBackdrop: true,
        preferTop: false,
        buttons: [{ label: 'Abrir mi panel →', action: 'openPrivatePanelStep()' }]
      });
      return;
    }

    // --- PASO 2: Mi Perfil ---
    if (stepId === '2') {
      const tabProfile = document.getElementById('btn-tab-private-profile');
      this._renderStep({
        stepId: '2',
        pill: 'Paso 2 de 3',
        htmlMessage: 'Este es tu <strong>Perfil</strong>. Aquí puedes actualizar tus datos personales y cambiar tu contraseña cuando lo necesites.',
        targets: [tabProfile],
        primaryTarget: tabProfile,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente: Mi Negocio →', action: "goToStep('3')" }]
      });
      return;
    }

    // --- PASO 3: Pinchar pestaña Mi Negocio ---
    if (stepId === '3') {
      const tabBusiness = document.getElementById('btn-tab-private-business');
      this._renderStep({
        stepId: '3',
        pill: 'Paso 3 de 3',
        htmlMessage: 'Ahora pincha en la pestaña <strong>📊 Mi Negocio</strong> para ver el corazón financiero de tu operación.',
        targets: [tabBusiness],
        primaryTarget: tabBusiness,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Ir a Mi Negocio →', action: 'openBusinessTabStep()' }]
      });
      return;
    }

    // --- PASO 3b: Selector de Camino (A vs B) ---
    if (stepId === '3.choice') {
      this._renderStep({
        stepId: '3.choice',
        pill: 'Elige tu camino',
        htmlMessage: '<strong>¿Cómo quieres arrancar tu negocio en BulaPay?</strong> Elige una opción y te guiaré paso a paso:',
        targets: [],
        useBackdrop: true,
        preferTop: false,
        buttons: [
          { label: '🚀 Nueva Ruta / Desde Cero', action: "choosePath('A')", full: true },
          { label: '📦 Migrar mi Ruta / Mis Datos', action: "choosePath('B')", variant: 'amber', full: true }
        ]
      });
      return;
    }

    // =========================================================================
    // CAMINO A: NUEVA RUTA / DESDE CERO
    // =========================================================================
    if (stepId === 'A1') {
      const btnAdd = document.getElementById('btn-quick-cash-add');
      this._renderStep({
        stepId: 'A1',
        pill: 'Mi Negocio · 1/6',
        htmlMessage: 'Primero inyecta tu capital con <strong>🟢 Agregar a Caja</strong> (recuerda: el efectivo físico es tu responsabilidad).',
        targets: [btnAdd],
        primaryTarget: btnAdd,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente →', action: "goToStep('A2')" }]
      });
      return;
    }

    if (stepId === 'A2') {
      const carteraEl = document.getElementById('private-panel-cartera')?.parentElement || document.getElementById('private-panel-cartera');
      this._renderStep({
        stepId: 'A2',
        pill: 'Mi Negocio · 2/6',
        htmlMessage: 'En <strong>Cartera en Calle</strong> ves el capital prestado que tienes activo en poder de tus clientes.',
        targets: [carteraEl],
        primaryTarget: carteraEl,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente →', action: "goToStep('A3')" }]
      });
      return;
    }

    if (stepId === 'A3') {
      const gananciaEl = document.getElementById('private-panel-ganancia')?.parentElement || document.getElementById('private-panel-ganancia');
      this._renderStep({
        stepId: 'A3',
        pill: 'Mi Negocio · 3/6',
        htmlMessage: 'En <strong>Intereses Activos</strong> ves tu posible ganancia proyectada de todos tus cartones vigentes.',
        targets: [gananciaEl],
        primaryTarget: gananciaEl,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente →', action: "goToStep('A4')" }]
      });
      return;
    }

    if (stepId === 'A4') {
      const cierreBtn = document.getElementById('btn-trigger-cash-modal');
      this._renderStep({
        stepId: 'A4',
        pill: 'Mi Negocio · 4/6',
        htmlMessage: 'En <strong>📊 Cierre de Caja</strong> revisas el movimiento del día: cobros, préstamos y tu efectivo en bolsillo.',
        targets: [cierreBtn],
        primaryTarget: cierreBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Siguiente →', action: "goToStep('A5')" }]
      });
      return;
    }

    if (stepId === 'A5') {
      const patBtn = document.getElementById('btn-trigger-cash-management-modal');
      this._renderStep({
        stepId: 'A5',
        pill: 'Mi Negocio · 5/6',
        htmlMessage: 'En <strong>🏛️ Patrimonio</strong> ves el consolidado real de tu negocio: <strong>Caja + Cartera + Intereses</strong>.',
        targets: [patBtn],
        primaryTarget: patBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Siguiente →', action: "goToStep('A6')" }]
      });
      return;
    }

    if (stepId === 'A6') {
      const blBtn = document.getElementById('btn-trigger-blacklist-modal');
      this._renderStep({
        stepId: 'A6',
        pill: 'Mi Negocio · 6/6',
        htmlMessage: 'Y en <strong>🚨 Lista Negra</strong> llevas el registro de clientes morosos para proteger tu capital.',
        targets: [blBtn],
        primaryTarget: blBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Continuar →', action: "goToStep('A7')" }]
      });
      return;
    }

    if (stepId === 'A7') {
      this._renderStep({
        stepId: 'A7',
        pill: '¡Master en tu negocio!',
        htmlMessage: '🎉 <strong>¡Felicidades, ya eres un Master en tu negocio!</strong> Ahora pasemos al funcionamiento de <strong>Cobrar</strong>, <strong>Registrar</strong> e <strong>Historial</strong> con un cliente de práctica (<code>1234567890</code>, se borra solo en 5 min y NO toca tu dinero real).',
        targets: [],
        useBackdrop: true,
        preferTop: false,
        buttons: [{ label: 'Empezar práctica (1234567890) 🚀', action: 'launchSandboxPracticeFromPathA()', full: true }]
      });
      return;
    }

    // =========================================================================
    // CAMINO B: MIGRAR MI RUTA / MIS DATOS (24 HORAS)
    // =========================================================================
    if (stepId === 'B1') {
      const patBtn = document.getElementById('btn-trigger-cash-management-modal');
      this._renderStep({
        stepId: 'B1',
        pill: 'Migración · Paso 1',
        htmlMessage: 'Pincha en la tarjeta <strong>🏛️ Patrimonio</strong> para activar tu ventana de migración de 24 horas.',
        targets: [patBtn],
        primaryTarget: patBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Abrir Patrimonio →', action: 'openPatrimonioStep()' }]
      });
      return;
    }

    if (stepId === 'B2') {
      const btnMig = document.getElementById('btn-patrimonio-migrar-datos');
      this._renderStep({
        stepId: 'B2',
        pill: 'Migración · Paso 2',
        htmlMessage: 'Ahora pulsa el botón <strong>📦 Migrar mis datos</strong> aquí arriba para activar tus <strong>24 horas de migración</strong>.',
        targets: [btnMig],
        primaryTarget: btnMig,
        useBackdrop: false,
        preferTop: false
      });
      return;
    }

    // --- PASO B3 (Recorrido completo paso a paso de "Mi Negocio" igual que Nueva Ruta) ---
    if (stepId === 'B3' || stepId === 'B3.1') {
      const capEl = document.getElementById('private-panel-capital');
      const btnAdd = document.getElementById('btn-quick-cash-add');
      this._renderStep({
        stepId: 'B3.1',
        pill: 'Mi Negocio · 1/6',
        htmlMessage: 'Aquí ves tu <strong>Capital en Caja</strong> y el botón <strong>🟢 Agregar a Caja</strong> para inyectar tu efectivo. Recuerda: durante las <strong>24h de migración</strong>, tu Capital en Caja <strong>NO</strong> se altera con tus créditos ni pagos masivos pasados.',
        targets: [capEl, btnAdd].filter(Boolean),
        primaryTarget: btnAdd || capEl,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente →', action: "goToStep('B3.2')" }]
      });
      return;
    }

    if (stepId === 'B3.2') {
      const carteraEl = document.getElementById('private-panel-cartera')?.parentElement || document.getElementById('private-panel-cartera');
      this._renderStep({
        stepId: 'B3.2',
        pill: 'Mi Negocio · 2/6',
        htmlMessage: 'En <strong>Cartera en Calle</strong> ves el capital prestado que tienes activo en poder de tus clientes (se actualizará automáticamente con el saldo pendiente que migres).',
        targets: [carteraEl],
        primaryTarget: carteraEl,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente →', action: "goToStep('B3.3')" }]
      });
      return;
    }

    if (stepId === 'B3.3') {
      const gananciaEl = document.getElementById('private-panel-ganancia')?.parentElement || document.getElementById('private-panel-ganancia');
      this._renderStep({
        stepId: 'B3.3',
        pill: 'Mi Negocio · 3/6',
        htmlMessage: 'En <strong>Intereses Activos</strong> ves tu posible ganancia proyectada de todos tus cartones vigentes.',
        targets: [gananciaEl],
        primaryTarget: gananciaEl,
        useBackdrop: false,
        preferTop: false,
        buttons: [{ label: 'Siguiente →', action: "goToStep('B3.4')" }]
      });
      return;
    }

    if (stepId === 'B3.4') {
      const cierreBtn = document.getElementById('btn-trigger-cash-modal');
      this._renderStep({
        stepId: 'B3.4',
        pill: 'Mi Negocio · 4/6',
        htmlMessage: 'En <strong>📊 Cierre de Caja</strong> revisas el movimiento del día: cobros, préstamos y tu efectivo en bolsillo.',
        targets: [cierreBtn],
        primaryTarget: cierreBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Siguiente →', action: "goToStep('B3.5')" }]
      });
      return;
    }

    if (stepId === 'B3.5') {
      const patBtn = document.getElementById('btn-trigger-cash-management-modal');
      this._renderStep({
        stepId: 'B3.5',
        pill: 'Mi Negocio · 5/6',
        htmlMessage: 'En <strong>🏛️ Patrimonio</strong> ves el consolidado real de tu negocio: <strong>Caja + Cartera + Intereses</strong>.',
        targets: [patBtn],
        primaryTarget: patBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Siguiente →', action: "goToStep('B3.6')" }]
      });
      return;
    }

    if (stepId === 'B3.6') {
      const blBtn = document.getElementById('btn-trigger-blacklist-modal');
      this._renderStep({
        stepId: 'B3.6',
        pill: 'Mi Negocio · 6/6',
        htmlMessage: 'Y en <strong>🚨 Lista Negra</strong> llevas el registro de clientes morosos para proteger tu capital. ¡Ahora sí, vamos a migrar tu primer cliente!',
        targets: [blBtn],
        primaryTarget: blBtn,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Migrar mi primer cliente →', action: 'startMigrationFirstClientFlow()', full: true }]
      });
      return;
    }

    if (stepId === 'M1') {
      const tabReg = document.getElementById('tab-agent-register');
      this._renderStep({
        stepId: 'M1',
        pill: 'Migración · M1 de 4',
        htmlMessage: 'Pincha en <strong>Registrar Cliente</strong> para subir tu primer cliente real (durante las 24h NO necesitas saldo previo en caja).',
        targets: [tabReg],
        primaryTarget: tabReg,
        useBackdrop: false,
        preferTop: false
      });
      return;
    }

    if (stepId === 'M1.form') {
      const cedulaInp = document.getElementById('new-client-cedula');
      this._renderStep({
        stepId: 'M1.form',
        pill: 'Migración · M1 de 4',
        htmlMessage: 'Llena los datos de tu primer cliente real (monto original, % y cuotas) y pulsa <strong>Guardar Cliente</strong>. Como estás en modo migración, NO descontará de tu Capital en Caja.',
        targets: [cedulaInp],
        primaryTarget: cedulaInp,
        useBackdrop: false,
        preferTop: true
      });
      return;
    }

    if (stepId === 'M2') {
      const tabCollect = document.getElementById('tab-agent-collect');
      this._renderStep({
        stepId: 'M2',
        pill: 'Migración · M2 de 4',
        htmlMessage: `¡Cliente registrado! Ahora pincha <strong>Cobrar Cuota</strong>${this._migratedSampleCedula ? ` y busca la cédula <strong>${this._migratedSampleCedula}</strong>` : ' y busca la cédula de tu cliente'} (si no la recuerdas, puedes verla arriba en <strong>Cierre de Caja Diario</strong>).`,
        targets: [tabCollect],
        primaryTarget: tabCollect,
        useBackdrop: false,
        preferTop: false
      });
      return;
    }

    if (stepId === 'M2.search') {
      const searchBox = document.querySelector('#panel-agent-collect .search-box');
      this._renderStep({
        stepId: 'M2.search',
        pill: 'Migración · M2 de 4',
        htmlMessage: `Escribe o pega la cédula${this._migratedSampleCedula ? ` (<strong>${this._migratedSampleCedula}</strong>)` : ''} y dale a <strong>Buscar 🔍</strong>. Si la olvidas, puedes verla en <strong>Cierre de Caja Diario</strong>.`,
        targets: [searchBox],
        primaryTarget: searchBox,
        useBackdrop: false,
        preferTop: false
      });
      return;
    }

    if (stepId === 'M3.1') {
      const btnQuick = document.getElementById('btn-cobro-invoice');
      this._renderStep({
        stepId: 'M3.1',
        pill: 'Migración · M3 de 4',
        htmlMessage: '<strong>Botón Cobrar Cuota (rápido):</strong> Sirve para cobrar una cuota directamente y andar rápido en tu día a día.',
        targets: [btnQuick],
        primaryTarget: btnQuick,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Siguiente →', action: "goToStep('M3.2')" }]
      });
      return;
    }

    if (stepId === 'M3.2') {
      const btnRenov = document.getElementById('btn-cobro-renovar');
      const btnLiq = document.getElementById('btn-cobro-liquidar-mora');
      const visibleTargets = [btnRenov, btnLiq].filter(el => el && el.offsetParent !== null);
      this._renderStep({
        stepId: 'M3.2',
        pill: 'Migración · M3 de 4',
        htmlMessage: '<strong>Botones Renovar / Liquidar:</strong> La <strong>Renovación</strong> se activa cuando el cliente supere las <strong>15 cuotas pagadas</strong>, y la <strong>Liquidación</strong> cuando el cartón esté vencido (supere los <strong>30 días</strong> + los <strong>5 días de gabela</strong>).',
        targets: visibleTargets,
        primaryTarget: visibleTargets[0] || document.getElementById('btn-cobro-carton'),
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Siguiente →', action: "goToStep('M3.3')" }]
      });
      return;
    }

    if (stepId === 'M3.3') {
      const btnCarton = document.getElementById('btn-cobro-carton');
      this._renderStep({
        stepId: 'M3.3',
        pill: 'Migración · M3 de 4',
        htmlMessage: '<strong>Botón azul Registrar Pago:</strong> Pínchalo para ver el cartón completo y usar <strong>Pago Masivo</strong>.',
        targets: [btnCarton],
        primaryTarget: btnCarton,
        useBackdrop: false,
        preferTop: true
      });
      return;
    }

    if (stepId === 'M4') {
      const massSwitch = document.getElementById('mass-payment-switch')?.closest('label') || document.getElementById('mass-payment-switch');
      const btnMass = document.getElementById('btn-process-mass-payment');
      this._renderStep({
        stepId: 'M4',
        pill: 'Migración · M4 de 4',
        htmlMessage: 'Dale a <strong>Pago Masivo</strong>, marca las cuotas que el cliente ya te pagó en el pasado (por ejemplo, <strong>15</strong> o <strong>20 cuotas</strong>) y pulsa <strong>Procesar Pago</strong>. ¡Listo, ya registraste tu primer cliente! Si tienes cualquier duda puedes contactarnos.',
        targets: [massSwitch, btnMass].filter(Boolean),
        primaryTarget: massSwitch,
        useBackdrop: false,
        preferTop: true,
        buttons: [{ label: 'Entendido, finalizar 🎉', action: 'finishMigrationTour()' }]
      });
    }
  },

  // -------------------------------------------------------------------------
  // ACCIONES DE BOTONES Y TRANSICIONES
  // -------------------------------------------------------------------------
  openPrivatePanelStep() {
    const trigger = document.getElementById('agent-profile-trigger');
    if (trigger && typeof trigger.click === 'function') {
      trigger.click();
    } else {
      this.onPrivatePanelOpened();
    }
  },

  openBusinessTabStep() {
    const tabBusiness = document.getElementById('btn-tab-private-business');
    if (tabBusiness && typeof tabBusiness.click === 'function') {
      tabBusiness.click();
    } else {
      this.onBusinessTabOpened();
    }
  },

  choosePath(pathKey) {
    this.selectedPath = pathKey;
    if (pathKey === 'A') {
      this.goToStep('A1');
    } else {
      this.goToStep('B1');
    }
  },

  openPatrimonioStep() {
    const patBtn = document.getElementById('btn-trigger-cash-management-modal');
    if (patBtn && typeof patBtn.click === 'function') {
      patBtn.click();
    }
  },

  launchSandboxPracticeFromPathA() {
    const privatePanel = document.getElementById('private-agent-panel-modal');
    if (privatePanel) privatePanel.style.display = 'none';
    this.hideUI();
    this.active = false;

    if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.startForIndependent === 'function') {
      window.bulaAgentSandboxTour.startForIndependent({
        onFinishOrSkip: () => {
          this.markCompleted();
        }
      });
    } else {
      this.markCompleted();
    }
  },

  startMigrationFirstClientFlow() {
    const patModal = document.getElementById('agent-cash-management-modal');
    if (patModal) patModal.style.display = 'none';
    const privatePanel = document.getElementById('private-agent-panel-modal');
    if (privatePanel) privatePanel.style.display = 'none';
    this.goToStep('M1');
  },

  async finishMigrationTour() {
    this.hideUI();
    const finalMsg = '🎉 ¡Listo, ya registraste tu primer cliente migrado! Recuerda que tienes 24 horas para subir el resto de tu cartera sin alterar tu Capital en Caja. Si tienes cualquier duda puedes contactarnos.';
    if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
      await Swal.fire({
        title: '🏆 ¡Primer cliente migrado!',
        html: `
          <div class="bula-step4-modal-wrap">
            <div class="bula-step4-mascot-row">
              <div class="bula-step4-mascot-avatar" aria-hidden="true">${this._getMascotSvg()}</div>
              <p class="bula-step4-mascot-quote">${finalMsg}</p>
            </div>
          </div>
        `,
        confirmButtonText: '¡A trabajar!',
        background: '#0b132b',
        color: '#ffffff',
        confirmButtonColor: '#10b981'
      });
    }
    this.markCompleted();
  },

  // -------------------------------------------------------------------------
  // HOOKS DESDE agent_v6.js
  // -------------------------------------------------------------------------
  onPrivatePanelOpened() {
    if (!this.active) return;
    if (this.currentStep === '1') {
      setTimeout(() => this.active && this.currentStep === '1' && this.goToStep('2'), 160);
    }
  },

  onBusinessTabOpened() {
    if (!this.active) return;
    if (this.currentStep === '2' || this.currentStep === '3') {
      setTimeout(() => this.active && this.goToStep('3.choice'), 180);
    }
  },

  onPatrimonioOpened() {
    if (!this.active) return;
    if (this.currentStep === 'B1') {
      setTimeout(() => this.active && this.currentStep === 'B1' && this.goToStep('B2'), 160);
    }
  },

  onMigrationActivated() {
    if (!this.active) return;
    if (this.currentStep === 'B1' || this.currentStep === 'B2') {
      const patModal = document.getElementById('agent-cash-management-modal');
      if (patModal) patModal.style.display = 'none';
      setTimeout(() => this.active && this.goToStep('B3.1'), 180);
    }
  },

  onBlockingModalOpened() {
    if (!this.active) return;
    this._syncModalPause();
  },

  onBlockingModalClosed() {
    if (!this.active) return;
    this._syncModalPause();
  },

  onTabSwitched(tab) {
    if (!this.active) return;
    if (tab === 'register' && this.currentStep === 'M1') {
      setTimeout(() => this.active && this.currentStep === 'M1' && this.goToStep('M1.form'), 150);
    } else if (tab === 'collect' && this.currentStep === 'M2') {
      setTimeout(() => this.active && this.currentStep === 'M2' && this.goToStep('M2.search'), 150);
    }
  },

  onRealClientRegistered(cedula) {
    if (!this.active) return;
    if (this.currentStep === 'M1' || this.currentStep === 'M1.form') {
      this._migratedSampleCedula = String(cedula || '').trim();
      setTimeout(() => this.active && this.goToStep('M2'), 260);
    }
  },

  onRealClientFound() {
    if (!this.active) return;
    if (this.currentStep === 'M2' || this.currentStep === 'M2.search') {
      setTimeout(() => this.active && this.goToStep('M3.1'), 220);
    }
  },

  onCartonOpened() {
    if (!this.active) return;
    if (this.currentStep === 'M3.1' || this.currentStep === 'M3.2' || this.currentStep === 'M3.3') {
      setTimeout(() => this.active && this.goToStep('M4'), 180);
    }
  },

  onMassPaymentProcessed() {
    if (!this.active) return;
    if (this.currentStep === 'M4') {
      setTimeout(() => this.active && this.finishMigrationTour(), 350);
    }
  }
};

window.bulaIndepTour = bulaIndepTour;
