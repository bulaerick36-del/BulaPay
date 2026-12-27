// ==========================================================================
// TOUR GUIADO INTERACTIVO DE "BULA" EN MODO PRÁCTICA (SANDBOX) - NUEVA RUTA
// ==========================================================================
// - Exclusivo para Agentes de Ruta en "Nueva Ruta" (es_ruta_migrada === false).
// - Cliente ficticio exclusivo: cédula "1234567890" SOLO en memoria/localStorage
//   (NUNCA se escribe en Supabase ni descuenta capital ni suma a caja real).
// - Auto-eliminación automática a los 5 minutos (setTimeout + validación al leer).

const bulaAgentSandboxTour = {
  SANDBOX_CEDULA: '1234567890',
  SANDBOX_TTL_MS: 5 * 60 * 1000, // 5 minutos exactos

  active: false,
  scheduled: false,
  currentStep: null,
  _memoryClient: null,
  _expiryTimer: null,
  _repositionHandler: null,
  _highlightedEls: [],
  _pausedForModal: false,
  _modalObserver: null,
  _resumeTimer: null,

  isSandboxCedula(rawCedula) {
    const clean = String(rawCedula == null ? '' : rawCedula).replace(/[\s-]/g, '').trim();
    return clean === this.SANDBOX_CEDULA;
  },

  _getCurrentUser() {
    return (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
      ? window.BulaPayDB.getCurrentUser()
      : null;
  },

  _getTourStorageKey(user = null) {
    const u = user || this._getCurrentUser();
    const uname = String(u && u.username ? u.username : '').trim().toLowerCase();
    return uname ? `bula_tour_nueva_ruta_completado_${uname}` : 'bula_tour_nueva_ruta_completado';
  },

  _getSandboxStorageKey(user = null) {
    const u = user || this._getCurrentUser();
    const uname = String(u && u.username ? u.username : '').trim().toLowerCase();
    return uname ? `bula_sandbox_client_${uname}` : 'bula_sandbox_client_default';
  },

  isCompleted(user = null) {
    try {
      const u = user || this._getCurrentUser();
      if (u && (u.bula_tour_nueva_ruta_completado === true || u.bula_tour_nueva_ruta_completado === 'true')) {
        return true;
      }
      if (localStorage.getItem(this._getTourStorageKey(u)) === 'true') return true;
      if (localStorage.getItem('bula_tour_nueva_ruta_completado') === 'true') return true;
    } catch (_) {}
    return false;
  },

  markCompleted() {
    const u = this._getCurrentUser();
    try {
      localStorage.setItem('bula_tour_nueva_ruta_completado', 'true');
      localStorage.setItem(this._getTourStorageKey(u), 'true');
      if (u && typeof u === 'object') {
        u.bula_tour_nueva_ruta_completado = true;
        if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
          window.BulaPayDB.setCurrentUser(u);
        }
      }
    } catch (_) {}

    this.clearSandboxClient();
    this.active = false;
    this.scheduled = false;
    this.currentStep = null;
    this._pausedForModal = false;
    this._disconnectModalObserver();
    this.hideUI();
    this._resetSandboxViewsInAgentPanel();

    if (typeof this._onIndepFinishOrSkip === 'function') {
      const cb = this._onIndepFinishOrSkip;
      this._onIndepFinishOrSkip = null;
      try { cb(); } catch (_) {}
    }

    // Sincronización no bloqueante con Supabase (si existe la columna bula_tour_nueva_ruta_completado)
    if (u && u.username && window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
      window.BulaPayDB.initSupabase().then(async (supabase) => {
        if (!supabase) return;
        await supabase.from('users').update({ bula_tour_nueva_ruta_completado: true }).eq('username', u.username);
      }).catch(() => {});
    }
  },

  skip() {
    this.markCompleted();
  },

  // -------------------------------------------------------------------------
  // MEMORIA TEMPORAL DEL CLIENTE DE PRÁCTICA (1234567890) - TTL 5 MINUTOS
  // -------------------------------------------------------------------------
  _scheduleExpiryTimer(expiresAtMs) {
    if (this._expiryTimer) {
      clearTimeout(this._expiryTimer);
      this._expiryTimer = null;
    }
    const remaining = Math.max(0, Number(expiresAtMs || 0) - Date.now());
    if (remaining <= 0) {
      this.clearSandboxClient();
      return;
    }
    this._expiryTimer = setTimeout(() => {
      this.clearSandboxClientIfExpired();
    }, remaining + 50);
  },

  clearSandboxClient() {
    this._memoryClient = null;
    if (this._expiryTimer) {
      clearTimeout(this._expiryTimer);
      this._expiryTimer = null;
    }
    try {
      localStorage.removeItem(this._getSandboxStorageKey());
      localStorage.removeItem('bula_sandbox_client_1234567890');
      localStorage.removeItem('bula_sandbox_client_default');
    } catch (_) {}
  },

  clearSandboxClientIfExpired() {
    const rec = this._readRawSandboxClient();
    if (!rec) return false;
    const expMs = Number(rec.expiresAt || 0);
    if (!expMs || Date.now() >= expMs) {
      this.clearSandboxClient();
      return true;
    }
    return false;
  },

  _readRawSandboxClient() {
    if (this._memoryClient && typeof this._memoryClient === 'object') {
      return this._memoryClient;
    }
    try {
      const keysToCheck = [
        this._getSandboxStorageKey(),
        'bula_sandbox_client_1234567890',
        'bula_sandbox_client_default'
      ];
      for (const k of keysToCheck) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && String(parsed.cedula || '').trim() === this.SANDBOX_CEDULA) {
          this._memoryClient = parsed;
          return parsed;
        }
      }
    } catch (_) {}
    return null;
  },

  _persistSandboxClient(record) {
    this._memoryClient = record;
    try {
      const serialized = JSON.stringify(record);
      localStorage.setItem(this._getSandboxStorageKey(), serialized);
      localStorage.setItem('bula_sandbox_client_1234567890', serialized);
    } catch (_) {}
    if (record && record.expiresAt) {
      this._scheduleExpiryTimer(record.expiresAt);
    }
  },

  getSandboxClient() {
    const rec = this._readRawSandboxClient();
    if (!rec) return null;
    const expMs = Number(rec.expiresAt || 0);
    if (!expMs || Date.now() >= expMs) {
      this.clearSandboxClient();
      return null;
    }
    this._scheduleExpiryTimer(expMs);
    return rec;
  },

  _getTodayIsoDate() {
    if (window.agentModule && typeof window.agentModule.getLocalDateString === 'function') {
      return window.agentModule.getLocalDateString();
    }
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  createSandboxClient({ name, phone, city, zone, capital, interestPercent, totalDebt, installmentsCount }) {
    const cleanCap = Math.max(1000, Number(capital) || 100000);
    const cleanInt = isNaN(Number(interestPercent)) ? 20 : Number(interestPercent);
    const cleanDebt = Math.max(cleanCap, Number(totalDebt) || Math.round(cleanCap * (1 + cleanInt / 100)));
    const cleanCount = Math.max(1, parseInt(installmentsCount, 10) || 20);
    const instVal = Math.max(1, Math.round(cleanDebt / cleanCount));
    const nowIso = new Date().toISOString();
    const todayStr = this._getTodayIsoDate();
    const expiresAt = Date.now() + this.SANDBOX_TTL_MS;
    const curUser = this._getCurrentUser();

    const record = {
      id: 'sandbox_carton_1234567890',
      carton_id: 'sandbox_carton_1234567890',
      cedula: this.SANDBOX_CEDULA,
      name: String(name || 'Cliente de Práctica').trim(),
      phone: String(phone || '3000000000').trim(),
      city: String(city || 'Práctica').trim(),
      zone: String(zone || 'Demo').trim(),
      amount: cleanCap,
      monto_prestado: cleanCap,
      interestPercent: cleanInt,
      totalDebt: cleanDebt,
      totalToPay: cleanDebt,
      monto_total: cleanDebt,
      outstanding: cleanDebt,
      saldo_restante: cleanDebt,
      installmentsCount: cleanCount,
      installments_count: cleanCount,
      installmentAmount: instVal,
      installment_amount: instVal,
      startDate: todayStr,
      fecha_inicio: todayStr,
      created_at: nowIso,
      status: 'Activo',
      estado: 'activo',
      risk: 'Verde',
      agent_id: curUser ? (curUser.username || curUser.id) : 'sandbox_agent',
      routeId: curUser ? (curUser.routeId || curUser.route_id || 'sandbox_route') : 'sandbox_route',
      isSandbox: true,
      expiresAt,
      payments: []
    };

    this._persistSandboxClient(record);
    return record;
  },

  recordSandboxPayment(amount, explicitInstallmentNumbers = null) {
    const rec = this.getSandboxClient();
    if (!rec) return null;

    const todayStr = this._getTodayIsoDate();
    const existingNums = new Set((rec.payments || []).map(p => Number(p.installmentNumber || p.installment_number || 0)));
    const instVal = Number(rec.installmentAmount || 1);
    const totalCount = Number(rec.installmentsCount || 20);

    let numsToPay = [];
    if (Array.isArray(explicitInstallmentNumbers) && explicitInstallmentNumbers.length > 0) {
      numsToPay = explicitInstallmentNumbers.map(n => Number(n)).filter(n => n >= 1 && n <= totalCount && !existingNums.has(n));
    } else {
      for (let i = 1; i <= totalCount; i++) {
        if (!existingNums.has(i)) {
          numsToPay.push(i);
          break;
        }
      }
    }

    if (numsToPay.length === 0) return rec;

    const perInstAmount = numsToPay.length === 1 && Number(amount) > 0
      ? Number(amount)
      : instVal;

    let totalPaidNow = 0;
    numsToPay.forEach((num, idx) => {
      const payAmt = Math.min(perInstAmount, Math.max(0, Number(rec.outstanding) - totalPaidNow));
      if (payAmt <= 0) return;
      totalPaidNow += payAmt;
      rec.payments.push({
        id: `sandbox_pay_${num}_${Date.now()}_${idx}`,
        clientCedula: this.SANDBOX_CEDULA,
        client_cedula: this.SANDBOX_CEDULA,
        carton_id: rec.carton_id,
        installmentNumber: num,
        installment_number: num,
        amount: payAmt,
        date: todayStr,
        created_at: new Date().toISOString(),
        status: 'Pagado',
        isSandbox: true
      });
    });

    rec.outstanding = Math.max(0, Number(rec.outstanding) - totalPaidNow);
    rec.saldo_restante = rec.outstanding;
    this._persistSandboxClient(rec);
    return rec;
  },

  buildSandboxDailyStatusList(rec) {
    if (!rec) return [];
    const total = Number(rec.installmentsCount || 20);
    const instAmount = Number(rec.installmentAmount || 5000);
    const paidMap = new Map();
    (rec.payments || []).forEach(p => {
      const num = Number(p.installmentNumber || p.installment_number || 0);
      if (num > 0) paidMap.set(num, p);
    });

    const list = [];
    const baseDate = new Date();
    const cursor = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());

    for (let i = 1; i <= total; i++) {
      if (i > 1) {
        cursor.setDate(cursor.getDate() + 1);
        if (cursor.getDay() === 0) cursor.setDate(cursor.getDate() + 1); // Saltar domingos
      }
      const dateStr = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
      const paidRec = paidMap.get(i);
      const isPaid = Boolean(paidRec);
      list.push({
        dayNumber: i,
        number: i,
        day: i,
        dateStr: dateStr,
        date: dateStr,
        expectedAmount: instAmount,
        amount: paidRec ? Number(paidRec.amount || instAmount) : instAmount,
        hasPaid: isPaid,
        paid: isPaid,
        isMigrated: false,
        isOverdue: false,
        isFuture: i > 1,
        status: isPaid ? 'Pagado' : 'Pendiente',
        isToday: i === 1,
        isSandbox: true
      });
    }
    return list;
  },

  // -------------------------------------------------------------------------
  // INTERCEPTORES SEGUROS PARA agent_v6.js (CERO ESCRITURAS EN SUPABASE)
  // -------------------------------------------------------------------------
  renderSandboxInCobrar(agentMod) {
    const rec = this.getSandboxClient();
    if (!rec) {
      alert('⏱️ El cliente de práctica (1234567890) expiró tras 5 minutos o aún no ha sido registrado.\n\nVe a "Registrar Cliente" para crearlo de nuevo y practicar desde cero.');
      if (agentMod.cobroActionContainer) agentMod.cobroActionContainer.style.setProperty('display', 'none', 'important');
      if (agentMod.searchPlaceholder) agentMod.searchPlaceholder.style.display = 'block';
      if (agentMod.searchError) agentMod.searchError.style.display = 'none';
      agentMod.currentClient = null;
      return false;
    }

    const sandboxClient = { ...rec, isSandbox: true };
    agentMod.currentClient = sandboxClient;
    const dailyStatusList = this.buildSandboxDailyStatusList(rec);
    agentMod._lastCobroPayments = (rec.payments || []).slice();
    agentMod._lastCobroDailyStatus = dailyStatusList;
    agentMod.hasPaidRecordToday = false;
    agentMod.hasPendingArrearsOrToday = Number(rec.outstanding) > 0;

    if (agentMod.searchPlaceholder) agentMod.searchPlaceholder.style.display = 'none';
    if (agentMod.searchError) agentMod.searchError.style.display = 'none';
    if (agentMod.cobroActionContainer) agentMod.cobroActionContainer.style.setProperty('display', 'block', 'important');
    if (agentMod.cobroInputState && agentMod.cobroCartonState) {
      agentMod.cobroInputState.style.setProperty('display', 'block', 'important');
      agentMod.cobroCartonState.style.setProperty('display', 'none', 'important');
    }

    if (agentMod.cobroClientName) {
      agentMod.cobroClientName.textContent = `${rec.name} (PRÁCTICA)`;
    }
    if (agentMod.cobroClientOutstanding) {
      agentMod.cobroClientOutstanding.textContent = `$${Number(rec.outstanding).toLocaleString('es-CO')}`;
    }
    if (agentMod.inputCobroAmount) {
      agentMod.inputCobroAmount.value = Math.min(Number(rec.installmentAmount), Math.max(0, Number(rec.outstanding)));
    }

    // Reutilizar el mismo renderizador de estado de tarjeta que los clientes reales
    if (typeof agentMod.updateCobroViewState === 'function') {
      try {
        agentMod.updateCobroViewState(sandboxClient, dailyStatusList);
      } catch (_) {}
    }

    const hideIds = ['cobro-liquidated-banner', 'cobro-blacklist-banner', 'cobro-overdue-banner'];
    hideIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const formFields = document.getElementById('cobro-form-fields');
    if (formFields) formFields.style.display = 'block';

    if (agentMod.btnCobroInvoice) {
      agentMod.btnCobroInvoice.disabled = Number(rec.outstanding) <= 0;
      agentMod.btnCobroInvoice.style.opacity = Number(rec.outstanding) <= 0 ? '0.5' : '1';
      agentMod.btnCobroInvoice.style.cursor = Number(rec.outstanding) <= 0 ? 'not-allowed' : 'pointer';
    }

    if (agentMod.cobroOverdueDaysList && window.BulaPayDB && typeof window.BulaPayDB.renderOverdueDaysList === 'function') {
      try {
        window.BulaPayDB.renderOverdueDaysList(
          agentMod.cobroOverdueDaysList,
          dailyStatusList,
          (status, badgeEl) => agentMod.handleCartonPayment(status, badgeEl)
        );
      } catch (e) {
        console.warn('Aviso renderizando cartón sandbox:', e);
      }
    }

    if (this.active && (this.currentStep === '2.1' || this.currentStep === '2.2')) {
      setTimeout(() => this.active && this.goToStep('2.3'), 180);
    }
    return true;
  },

  refreshSandboxCartonView(agentMod, updatedRec) {
    if (!updatedRec) return;
    const sandboxClient = { ...updatedRec, isSandbox: true };
    agentMod.currentClient = sandboxClient;
    const dailyStatusList = this.buildSandboxDailyStatusList(updatedRec);
    agentMod._lastCobroPayments = (updatedRec.payments || []).slice();
    agentMod._lastCobroDailyStatus = dailyStatusList;
    agentMod.hasPaidRecordToday = false;
    agentMod.hasPendingArrearsOrToday = Number(updatedRec.outstanding) > 0;

    if (agentMod.cobroClientOutstanding) {
      agentMod.cobroClientOutstanding.textContent = `$${Number(updatedRec.outstanding).toLocaleString('es-CO')}`;
    }
    if (agentMod.inputCobroAmount) {
      agentMod.inputCobroAmount.value = Math.min(Number(updatedRec.installmentAmount), Math.max(0, Number(updatedRec.outstanding)));
    }
    if (typeof agentMod.updateCobroViewState === 'function') {
      try {
        agentMod.updateCobroViewState(sandboxClient, dailyStatusList);
      } catch (_) {}
    }
    if (agentMod.cobroOverdueDaysList && window.BulaPayDB && typeof window.BulaPayDB.renderOverdueDaysList === 'function') {
      try {
        window.BulaPayDB.renderOverdueDaysList(
          agentMod.cobroOverdueDaysList,
          dailyStatusList,
          (status, badgeEl) => agentMod.handleCartonPayment(status, badgeEl),
          (agentMod.selectedInstallments || []).map(x => Number(x.number))
        );
      } catch (_) {}
    }
  },

  renderSandboxHistory(agentMod) {
    const rec = this.getSandboxClient();
    if (!rec) {
      if (agentMod.historyResults) agentMod.historyResults.style.display = 'none';
      if (agentMod.historyError) {
        agentMod.historyError.style.display = 'block';
        agentMod.historyError.textContent = '⏱️ El cliente de práctica (1234567890) expiró o no ha sido registrado. Créalo en Registrar Cliente para practicar.';
      }
      return false;
    }

    if (agentMod.historyPlaceholder) agentMod.historyPlaceholder.style.display = 'none';
    if (agentMod.historyError) agentMod.historyError.style.display = 'none';
    if (agentMod.historyResults) agentMod.historyResults.style.display = 'block';
    if (agentMod.historyClientName) agentMod.historyClientName.textContent = `${rec.name} (PRÁCTICA)`;
    if (agentMod.historyTrafficLight) agentMod.historyTrafficLight.className = 'traffic-light-header verde';
    if (agentMod.historyRiskStatus) agentMod.historyRiskStatus.textContent = '🟢 VERDE (Riesgo Bajo — Buen Pagador)';
    if (agentMod.historyActiveCreditsAlert) {
      agentMod.historyActiveCreditsAlert.style.display = 'block';
      agentMod.historyActiveCreditsAlert.className = 'risk-alert-box';
      agentMod.historyActiveCreditsAlert.style.borderColor = 'var(--color-verde, #10b981)';
      agentMod.historyActiveCreditsAlert.style.backgroundColor = 'rgba(16, 185, 129, 0.12)';
      agentMod.historyActiveCreditsAlert.style.color = '#047857';
      agentMod.historyActiveCreditsAlert.innerHTML = `
        <div style="font-weight: 800; font-size: 0.92rem; line-height: 1.4;">
          ✅ Cliente al día en Modo Práctica (${rec.payments.length} cuota(s) registrada(s) solo en memoria temporal).
        </div>
      `;
    }

    if (this.active && (this.currentStep === '4.1' || this.currentStep === '4.2')) {
      setTimeout(() => this.active && this.goToStep('4.3'), 180);
    }
    return true;
  },

  _resetSandboxViewsInAgentPanel() {
    const mod = window.agentModule;
    if (!mod) return;
    if (mod.currentClient && (mod.currentClient.isSandbox || this.isSandboxCedula(mod.currentClient.cedula))) {
      mod.currentClient = null;
      if (mod.cobroActionContainer) mod.cobroActionContainer.style.setProperty('display', 'none', 'important');
      if (mod.searchPlaceholder) mod.searchPlaceholder.style.display = 'flex';
      if (mod.inputSearchCedula) mod.inputSearchCedula.value = '';
    }
    if (mod.inputHistoryCedula && this.isSandboxCedula(mod.inputHistoryCedula.value)) {
      mod.inputHistoryCedula.value = '';
      if (mod.historyResults) mod.historyResults.style.display = 'none';
      if (mod.historyPlaceholder) mod.historyPlaceholder.style.display = 'block';
    }
    const trackingModal = document.getElementById('agent-route-tracking-modal');
    if (trackingModal) trackingModal.style.display = 'none';
    const cashModal = document.getElementById('agent-cash-report-modal');
    if (cashModal) cashModal.style.display = 'none';
  },

  // -------------------------------------------------------------------------
  // UI DEL GLOBITO DE "BULA" (DRAG & DROP + TOGGLE ⬆️/⬇️ + SPOTLIGHT)
  // -------------------------------------------------------------------------
  _getMascotSvg() {
    if (window.agentModule && typeof window.agentModule.getBulaAgentMascotSvg === 'function') {
      return window.agentModule.getBulaAgentMascotSvg();
    }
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
    let backdrop = document.getElementById('bula-sandbox-tour-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'bula-sandbox-tour-backdrop';
      backdrop.className = 'bula-tour-backdrop bula-master-tour-backdrop';
      backdrop.style.display = 'none';
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
    }

    let widget = document.getElementById('bula-sandbox-tour-widget');
    if (!widget) {
      widget = document.createElement('div');
      widget.id = 'bula-sandbox-tour-widget';
      widget.className = 'bula-tour-widget bula-master-tour-widget';
      widget.style.display = 'none';
      widget.setAttribute('role', 'dialog');
      widget.setAttribute('aria-live', 'polite');
      widget.setAttribute('aria-label', 'Modo Práctica Guiado de BulaPay');
      widget.innerHTML = `
        <div id="bula-sandbox-tour-pointer" class="bula-tour-pointer" aria-hidden="true">👆</div>
        <div class="bula-tour-card">
          <div id="bula-sandbox-tour-avatar" class="bula-tour-avatar" aria-hidden="true"></div>
          <div class="bula-tour-bubble">
            <div class="bula-tour-bubble-top bula-tour-drag-handle" title="Arrastra para mover el tutorial">
              <span class="bula-tour-name-badge">⋮⋮ 🛵 Bula · Modo Práctica</span>
              <div class="bula-tour-top-controls">
                <span id="bula-sandbox-tour-pill" class="bula-tour-step-pill">Paso 1 de 7</span>
                <button type="button" id="btn-bula-sandbox-pos-toggle" class="bula-tour-pos-toggle" onclick="event.stopPropagation(); if(window.bulaAgentSandboxTour) bulaAgentSandboxTour.toggleWidgetPosition();" title="Mover arriba / abajo" aria-label="Mover guía arriba o abajo">⬆️</button>
              </div>
            </div>
            <div id="bula-sandbox-tour-message" class="bula-tour-message bula-master-message"></div>
            <div id="bula-sandbox-tour-actions" class="bula-tour-actions bula-master-actions"></div>
          </div>
        </div>
      `;
      document.body.appendChild(widget);
    }

    const avatarEl = document.getElementById('bula-sandbox-tour-avatar');
    if (avatarEl && !avatarEl.innerHTML.trim()) {
      avatarEl.innerHTML = this._getMascotSvg();
    }

    this._initDrag(widget);
    return { backdrop, widget };
  },

  _syncToggleIcon(widget) {
    const toggleBtn = document.getElementById('btn-bula-sandbox-pos-toggle');
    if (!toggleBtn || !widget) return;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect ? widget.getBoundingClientRect() : { top: parseFloat(widget.style.top) || 0, height: widget.offsetHeight || 200 };
    const topVal = rect.height ? rect.top : (parseFloat(widget.style.top) || 0);
    const heightVal = rect.height || widget.offsetHeight || 200;
    const inUpperHalf = (topVal + (heightVal / 2)) < (vh / 2);
    toggleBtn.textContent = inUpperHalf ? '⬇️' : '⬆️';
    toggleBtn.title = inUpperHalf ? 'Mover guía abajo' : 'Mover guía arriba';
  },

  _clampCoords(widget, leftPos, topPos) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const w = widget.offsetWidth || Math.min(400, vw - 20);
    const h = widget.offsetHeight || 210;
    const pad = 8;
    return {
      left: Math.round(Math.max(pad, Math.min(leftPos, Math.max(pad, vw - w - pad)))),
      top: Math.round(Math.max(pad, Math.min(topPos, Math.max(pad, vh - h - pad))))
    };
  },

  _initDrag(widget) {
    if (!widget || widget._bulaSandboxDragInit) return;
    widget._bulaSandboxDragInit = true;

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
    const widget = document.getElementById('bula-sandbox-tour-widget');
    const pointer = document.getElementById('bula-sandbox-tour-pointer');
    if (!widget) return;

    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect();
    const w = widget.offsetWidth || Math.min(400, vw - 20);
    const h = widget.offsetHeight || 210;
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

    if (pointer) pointer.textContent = !inUpperHalf ? '👇' : '👆';
    this._syncToggleIcon(widget);
  },

  _clearHighlights() {
    (this._highlightedEls || []).forEach(el => {
      if (el && el.classList) {
        el.classList.remove('bula-spotlight-target', 'bula-spotlight-target--soft', 'bula-master-modal-highlight');
      }
    });
    this._highlightedEls = [];
    const viewAgent = document.getElementById('view-agent');
    if (viewAgent) viewAgent.classList.remove('bula-agent-spotlight-on');
    const invoiceModal = document.getElementById('cobro-invoice-modal');
    if (invoiceModal) invoiceModal.classList.remove('bula-sandbox-invoice-above');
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

  _getBlockingModalIdsForStep(stepId) {
    const s = String(stepId || '');
    const ids = [
      'agent-cash-report-modal',
      'private-agent-panel-modal',
      'agent-cash-management-modal',
      'private-panel-cash-modal',
      'private-panel-blacklist-modal',
      'modal-inject-capital',
      'gps-instructions-modal',
      'cobro-success-liquidation-modal'
    ];
    if (s !== '5.2') {
      ids.unshift('agent-route-tracking-modal');
    }
    if (s !== '2.4') {
      ids.push('cobro-invoice-modal');
    }
    return ids;
  },

  _hasBlockingModalOpen(stepId = this.currentStep) {
    return this._getBlockingModalIdsForStep(stepId).some(id => this._isModalVisible(id));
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
    this.hideUI();
  },

  _syncModalPause() {
    if (!this.active || !this.currentStep) return;
    if (this._hasBlockingModalOpen(this.currentStep)) {
      if (!this._pausedForModal || (this._highlightedEls && this._highlightedEls.length > 0)) {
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

  hideUI() {
    const backdrop = document.getElementById('bula-sandbox-tour-backdrop');
    const widget = document.getElementById('bula-sandbox-tour-widget');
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
  },

  _positionWidget(targetEl, options = {}) {
    const widget = document.getElementById('bula-sandbox-tour-widget');
    const pointer = document.getElementById('bula-sandbox-tour-pointer');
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
    const w = widget.offsetWidth || Math.min(400, vw - 20);
    const h = widget.offsetHeight || 215;
    const safeBottom = vw < 640 ? 78 : 16;

    if (!targetEl || options.centered) {
      widget.classList.remove('bula-tour-pos-top');
      const targetTop = options.preferTop ? 12 : (options.preferBottom ? (vh - h - safeBottom) : Math.round((vh - h) / 2));
      const clamped = this._clampCoords(widget, Math.round((vw - w) / 2), targetTop);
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
    const placeAbove = Boolean(options.preferTop) || targetCenterY > (vh * 0.48) || (rect.bottom + 10 + h > vh - safeBottom);

    let topPos;
    if (placeAbove) {
      widget.classList.add('bula-tour-pos-top');
      const idealAbove = rect.top - h - 10;
      if (idealAbove >= 8) {
        topPos = Math.min(idealAbove, Math.max(8, Math.round(vh * 0.12)));
        if (topPos + h > rect.top - 8) topPos = Math.max(8, rect.top - h - 8);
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

  _renderStep({ stepId, pill, htmlMessage, targets = [], primaryTarget = null, useBackdrop = false, softHighlight = false, inModal = false, preferTop = false, preferBottom = false, centered = false, hidePointer = false, primaryBtn = null }) {
    this.currentStep = stepId;
    this._bindModalObserver();
    if (this._hasBlockingModalOpen(stepId)) {
      this._pauseUIForModal();
      return;
    }
    this._pausedForModal = false;
    this.hideUI();

    const { backdrop, widget } = this._ensureDom();
    const pillEl = document.getElementById('bula-sandbox-tour-pill');
    const msgEl = document.getElementById('bula-sandbox-tour-message');
    const actionsEl = document.getElementById('bula-sandbox-tour-actions');
    const viewAgent = document.getElementById('view-agent');

    if (useBackdrop && !inModal) {
      if (viewAgent) viewAgent.classList.add('bula-agent-spotlight-on');
      if (backdrop) backdrop.style.display = 'block';
    }

    const highlightClass = inModal
      ? 'bula-master-modal-highlight'
      : (softHighlight ? 'bula-spotlight-target--soft' : 'bula-spotlight-target');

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
        ? `<button type="button" id="btn-bula-sandbox-primary" class="bula-tour-btn-understood" onclick="if(window.bulaAgentSandboxTour) bulaAgentSandboxTour.${primaryBtn.action};">${this._escapeHtml(primaryBtn.label)}</button>`
        : '';
      actionsEl.innerHTML = `
        ${primaryHtml}
        <button type="button" id="btn-bula-sandbox-skip" class="bula-tour-btn-skip" onclick="if(window.bulaAgentSandboxTour) bulaAgentSandboxTour.skip();">Omitir tutorial</button>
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

  // -------------------------------------------------------------------------
  // ACTIVACIÓN AUTOMÁTICA PARA AGENTE DE RUTA EN "NUEVA RUTA"
  // -------------------------------------------------------------------------
  maybeStart(routeObj = null) {
    this.clearSandboxClientIfExpired();

    if (this.active || this.scheduled) return;
    if (window.agentModule && window.agentModule._bulaAgentTourActive) return;

    const currentUser = this._getCurrentUser();
    if (!currentUser || !currentUser.username) return;

    const roleLower = String(currentUser.role || currentUser.rol || '').trim().toLowerCase();
    const isRouteAgent = roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';
    if (!isRouteAgent) return;
    if (this.isCompleted(currentUser)) return;

    // Solo activar en "Nueva Ruta" (es_ruta_migrada === false)
    if (!routeObj) return;
    const isMigrated = routeObj.es_ruta_migrada === true || routeObj.es_ruta_migrada === 'true' || Boolean(routeObj.migracion_expira_en);
    if (isMigrated) return;

    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      const viewAgent = document.getElementById('view-agent');
      if (viewAgent && !viewAgent.classList.contains('active')) return;
      if (window.agentModule && window.agentModule._bulaAgentTourActive) return;
      if (this.isCompleted(currentUser)) return;
      this.active = true;
      this.goToStep('1.1');
    }, 450);
  },

  startForIndependent({ onFinishOrSkip = null } = {}) {
    const currentUser = this._getCurrentUser();
    if (!currentUser) return;
    this._onIndepFinishOrSkip = typeof onFinishOrSkip === 'function' ? onFinishOrSkip : null;
    this.clearSandboxClient();
    this.scheduled = false;
    this.active = true;
    this.goToStep('1.1');
  },

  // -------------------------------------------------------------------------
  // LOS 8 PASOS DEL TUTORIAL EN MODO PRÁCTICA
  // -------------------------------------------------------------------------
  goToStep(stepId) {
    if (!this.active) return;

    // PASO 1.1: Resaltar pestaña "Registrar Cliente"
    if (stepId === '1.1') {
      const tabReg = document.getElementById('tab-agent-register');
      this._renderStep({
        stepId: '1.1',
        pill: 'Paso 1 de 8',
        htmlMessage: '¡Bienvenido a BulaPay! Antes de salir a la calle vamos a practicar con un cliente de prueba. Pincha en <strong>Registrar Cliente</strong> y llena el formulario usando la cédula <strong>1234567890</strong> (los demás datos invéntalos; esto es solo práctica, se borrará solo en <strong>5 minutos</strong> y NO descontará dinero de tu capital real).',
        targets: [tabReg],
        primaryTarget: tabReg,
        useBackdrop: true,
        softHighlight: true
      });
      return;
    }

    // PASO 1.2: Dentro del formulario Registrar Cliente (sin bloquear inputs)
    if (stepId === '1.2') {
      const cedulaInput = document.getElementById('new-client-cedula');
      this._renderStep({
        stepId: '1.2',
        pill: 'Paso 1 de 8',
        htmlMessage: 'Llena el formulario usando la cédula <strong>1234567890</strong> (inventa nombre, teléfono y monto) y presiona <strong>Guardar Cliente</strong>. Se guardará solo en memoria por <strong>5 minutos</strong> y NO tocará tu capital real.',
        targets: [cedulaInput],
        primaryTarget: cedulaInput,
        useBackdrop: false,
        inModal: true,
        preferTop: true
      });
      return;
    }

    // PASO 2.1: Ir a pestaña "Cobrar Cuota"
    if (stepId === '2.1') {
      const tabCollect = document.getElementById('tab-agent-collect');
      this._renderStep({
        stepId: '2.1',
        pill: 'Paso 2 de 8',
        htmlMessage: '¡Listo! Ahora pincha <strong>Cobrar Cuota</strong>, escribe la cédula <strong>1234567890</strong> y dale a <strong>Buscar</strong>.',
        targets: [tabCollect],
        primaryTarget: tabCollect,
        useBackdrop: true,
        softHighlight: true
      });
      return;
    }

    // PASO 2.2: Buscar la cédula 1234567890 en Cobrar Cuota
    if (stepId === '2.2') {
      const searchBox = document.querySelector('#panel-agent-collect .search-box');
      this._renderStep({
        stepId: '2.2',
        pill: 'Paso 2 de 8',
        htmlMessage: 'Escribe la cédula <strong>1234567890</strong> en el buscador y dale a <strong>Buscar 🔍</strong>.',
        targets: [searchBox],
        primaryTarget: searchBox,
        useBackdrop: true,
        softHighlight: true
      });
      return;
    }

    // PASO 2.3: Resaltar botón "Cobrar Cuota" / "Confirmar Pago" (cobro rápido)
    if (stepId === '2.3') {
      const btnQuick = document.getElementById('btn-cobro-invoice');
      this._renderStep({
        stepId: '2.3',
        pill: 'Paso 2 de 8',
        htmlMessage: 'Este botón <strong>Cobrar Cuota</strong> sirve para cobrar directamente y andar rápido en la ruta. Pínchalo para probar el proceso (no se guardará en tu caja real).',
        targets: [btnQuick],
        primaryTarget: btnQuick,
        useBackdrop: true,
        preferTop: true
      });
      return;
    }

    // PASO 2.4: Modal "TICKET DE COBRO" abierto -> elevar ticket sobre Spotlight, resaltar "Pagar" y mover Bula sin tapar datos
    if (stepId === '2.4') {
      const invoiceModal = document.getElementById('cobro-invoice-modal');
      const btnPay = document.getElementById('btn-invoice-confirm');
      this._renderStep({
        stepId: '2.4',
        pill: 'Paso 2 de 8',
        htmlMessage: '¡Ahora pulsa <strong>Pagar</strong> para completar el cobro de prueba!',
        targets: [btnPay],
        primaryTarget: btnPay,
        useBackdrop: false,
        inModal: true,
        preferTop: true,
        hidePointer: true
      });

      if (invoiceModal) {
        invoiceModal.classList.add('bula-sandbox-invoice-above');
      }

      // Posicionar Bula a un lado del ticket en escritorio o arriba sin tapar Monto, Nuevo Saldo ni Pagar en móvil
      const positionNearTicket = () => {
        const widget = document.getElementById('bula-sandbox-tour-widget');
        if (!widget || (widget.dataset && widget.dataset.userMoved === 'true')) return;
        const vw = window.innerWidth || document.documentElement.clientWidth || 375;
        const vh = window.innerHeight || document.documentElement.clientHeight || 667;
        const w = widget.offsetWidth || Math.min(360, vw - 20);
        const h = widget.offsetHeight || 145;
        const ticketCard = invoiceModal ? invoiceModal.firstElementChild : null;

        if (vw >= 820 && ticketCard && typeof ticketCard.getBoundingClientRect === 'function') {
          const cardRect = ticketCard.getBoundingClientRect();
          const rightSpace = vw - cardRect.right - 20;
          let leftPos = rightSpace >= w
            ? cardRect.right + 16
            : Math.max(8, cardRect.left - w - 16);
          const topPos = Math.max(16, Math.round(cardRect.top + (cardRect.height / 2) - (h / 2)));
          const clamped = this._clampCoords(widget, leftPos, topPos);
          widget.style.left = `${clamped.left}px`;
          widget.style.top = `${clamped.top}px`;
        } else {
          const clamped = this._clampCoords(widget, Math.round((vw - w) / 2), 10);
          widget.style.left = `${clamped.left}px`;
          widget.style.top = `${clamped.top}px`;
        }
        widget.style.right = 'auto';
        widget.style.bottom = 'auto';
        widget.style.margin = '0';
        widget.style.transform = 'none';
        this._syncToggleIcon(widget);
      };

      positionNearTicket();
      if (this._repositionHandler) {
        window.removeEventListener('resize', this._repositionHandler);
        window.removeEventListener('scroll', this._repositionHandler, true);
      }
      this._repositionHandler = () => {
        if (this.active && this.currentStep === '2.4') positionNearTicket();
      };
      window.addEventListener('resize', this._repositionHandler);
      window.addEventListener('scroll', this._repositionHandler, true);
      setTimeout(() => this._repositionHandler && this._repositionHandler(), 120);
      return;
    }

    // PASO 2.5 (Paso 3 de 8): Explicar botones "Renovar" y "Liquidar" en la tarjeta del cliente
    if (stepId === '2.5') {
      const actionButtonsArea = document.getElementById('cobro-action-buttons-wrapper') || document.getElementById('cobro-input-state');
      this._renderStep({
        stepId: '2.5',
        pill: 'Paso 3 de 8',
        htmlMessage: 'Aquí también encontrarás dos botones muy importantes: <strong>🔄 Renovar</strong> se activa automáticamente cuando el cliente supere las <strong>15 cuotas pagadas</strong> (para entregarle un crédito nuevo descontando el saldo anterior), y <strong>⚠️ Liquidar</strong> se activa cuando el cartón está vencido (supera los <strong>30 días</strong> + los <strong>5 días de gabela</strong>). Al usarlos, le llegará una alerta automática a tu supervisor.',
        targets: [actionButtonsArea],
        primaryTarget: actionButtonsArea,
        useBackdrop: true,
        softHighlight: true,
        preferTop: true,
        primaryBtn: { label: 'Entendido, continuar', action: "goToStep('3.1')" }
      });
      return;
    }

    // PASO 3.1 (Paso 4 de 8): Abrir cartón completo (botón azul Registrar Pago)
    if (stepId === '3.1') {
      const btnCarton = document.getElementById('btn-cobro-carton');
      this._renderStep({
        stepId: '3.1',
        pill: 'Paso 4 de 8',
        htmlMessage: '¡Felicidades, cobraste una cuota! Ahora pincha el botón azul <strong>Registrar Pago</strong> / <strong>Registrar Cuotas</strong> para ver el cartón completo.',
        targets: [btnCarton],
        primaryTarget: btnCarton,
        useBackdrop: true,
        preferTop: true
      });
      return;
    }

    // PASO 3.2 (Paso 4 de 8): Dentro del cartón completo, resaltar "Pago Masivo"
    if (stepId === '3.2') {
      const massToggle = document.getElementById('agent-mass-payment-toggle') || document.querySelector('#cobro-carton-state .mass-payment-toggle');
      this._renderStep({
        stepId: '3.2',
        pill: 'Paso 4 de 8',
        htmlMessage: '¡Mira, ya aparece tu 1.ª cuota pagada! Desde <strong>Pago Masivo</strong> puedes seleccionar varias cuotas atrasadas o adelantadas y pagarlas juntas de una sola vez.',
        targets: [massToggle],
        primaryTarget: massToggle,
        useBackdrop: true,
        preferTop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('4.1')" }
      });
      return;
    }

    // PASO 4.1 (Paso 5 de 8): Resaltar pestaña "Verificar Historial"
    if (stepId === '4.1') {
      const tabHistory = document.getElementById('tab-agent-history');
      this._renderStep({
        stepId: '4.1',
        pill: 'Paso 5 de 8',
        htmlMessage: '¡Felicidades, ya aprobaste <strong>Cobrar Cuota</strong>! Ahora vamos a <strong>Verificar Historial</strong>: pega la cédula <strong>1234567890</strong> y dale a buscar.',
        targets: [tabHistory],
        primaryTarget: tabHistory,
        useBackdrop: true,
        softHighlight: true
      });
      return;
    }

    // PASO 4.2 (Paso 5 de 8): Buscador dentro de Verificar Historial
    if (stepId === '4.2') {
      const histSearchBox = document.querySelector('#panel-agent-history .search-box');
      this._renderStep({
        stepId: '4.2',
        pill: 'Paso 5 de 8',
        htmlMessage: 'Pega la cédula <strong>1234567890</strong> aquí y dale a buscar 🔍.',
        targets: [histSearchBox],
        primaryTarget: histSearchBox,
        useBackdrop: true,
        softHighlight: true
      });
      return;
    }

    // PASO 4.3 (Paso 5 de 8): Explicar estado en verde (buen cliente)
    if (stepId === '4.3') {
      const trafficLight = document.getElementById('history-traffic-light');
      this._renderStep({
        stepId: '4.3',
        pill: 'Paso 5 de 8',
        htmlMessage: '¡Wuao! Mira, sale en <strong>verde</strong>: significa que es un <strong>buen cliente</strong> y cumple con sus pagos.',
        targets: [trafficLight],
        primaryTarget: trafficLight,
        useBackdrop: true,
        softHighlight: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('5.1')" }
      });
      return;
    }

    // PASO 5.1 (Paso 6 de 8): Resaltar botón superior "Cierre de Caja Diario"
    if (stepId === '5.1') {
      const btnTracking = document.getElementById('btn-agent-route-tracking');
      this._renderStep({
        stepId: '5.1',
        pill: 'Paso 6 de 8',
        htmlMessage: 'Ahora pincha arriba en <strong>Cierre de Caja Diario</strong>. Aquí puedes ver la lista de clientes que tienes registrados y buscarlos rápido. Y abajo, en el botón <strong>Arqueo de Caja</strong>, puedes ver exactamente cuánto efectivo tienes que entregarle hoy al supervisor.',
        targets: [btnTracking],
        primaryTarget: btnTracking,
        useBackdrop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('6.1')" }
      });
      return;
    }

    // PASO 5.2 (Paso 6 de 8): Si el agente abre el modal de Cierre de Caja Diario, resaltar "Arqueo de Caja"
    if (stepId === '5.2') {
      const btnCashReport = document.getElementById('btn-generate-cash-report');
      this._renderStep({
        stepId: '5.2',
        pill: 'Paso 6 de 8',
        htmlMessage: 'Aquí ves tus clientes registrados para buscarlos rápido. Y aquí abajo, en <strong>Arqueo de Caja</strong>, ves exactamente cuánto efectivo debes entregar hoy al supervisor.',
        targets: [btnCashReport],
        primaryTarget: btnCashReport,
        inModal: true,
        preferTop: true,
        primaryBtn: { label: 'Siguiente ➔', action: "goToStep('6.1')" }
      });
      return;
    }

    // PASO 6.1 (Paso 7 de 8): Recordatorio final — Notificar al cliente (WhatsApp + Portal Cliente)
    if (stepId === '6.1') {
      const trackingModal = document.getElementById('agent-route-tracking-modal');
      if (trackingModal) trackingModal.style.display = 'none';
      const cashModal = document.getElementById('agent-cash-report-modal');
      if (cashModal) cashModal.style.display = 'none';

      this._renderStep({
        stepId: '6.1',
        pill: 'Paso 7 de 8',
        htmlMessage: `
          ¡Se me olvidaba algo muy importante! Volvamos al paso de <strong>Registro Exitoso</strong>: cuando registres un cliente real, es necesario que lo notifiques.
          <ul class="bula-master-list">
            <li><strong>Opción 1 (Botón verde de WhatsApp):</strong> Al pinchar el botón verde se envía un mensaje desde WhatsApp al número del cliente con un enlace. Cuando el cliente lo pinche, irá directo a su panel y con su cédula podrá ver su <strong>cartón digital en tiempo real</strong>.</li>
            <li><strong>Opción 2 (Si el cliente no tiene WhatsApp):</strong> Explícale que entre a <strong>bulapay.online</strong> en su navegador, toque el botón de inicio (las <strong>3 rayitas</strong>), elija <strong>Portal del Cliente</strong>, escriba su número de cédula y verá su cartón al día.</li>
          </ul>
        `,
        useBackdrop: true,
        centered: true,
        hidePointer: true,
        primaryBtn: { label: 'Finalizar tutorial 🎉', action: 'finishStep7()' }
      });
    }
  },

  // PASO 7: Limpieza inmediata del cliente ficticio + celebración + marcar completado
  async finishStep7() {
    this.clearSandboxClient();
    this._resetSandboxViewsInAgentPanel();
    this.hideUI();

    const finalHtml = '🎉 ¡Felicidades! Ya dominas BulaPay. Ahora sí estás listo para registrar tus clientes reales y empezar tu ruta con éxito.';
    if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
      await Swal.fire({
        title: '🏆 ¡Listo para salir a la calle!',
        html: `
          <div class="bula-step4-modal-wrap">
            <div class="bula-step4-mascot-row">
              <div class="bula-step4-mascot-avatar" aria-hidden="true">${this._getMascotSvg()}</div>
              <p class="bula-step4-mascot-quote">${finalHtml}</p>
            </div>
          </div>
        `,
        confirmButtonText: '¡Empezar mi ruta!',
        background: '#0b132b',
        color: '#ffffff',
        confirmButtonColor: '#10b981'
      });
    } else {
      alert(finalHtml);
    }

    this.markCompleted();
  },

  // -------------------------------------------------------------------------
  // HOOKS DESDE agent_v6.js
  // -------------------------------------------------------------------------
  onTabSwitched(tab) {
    if (!this.active) return;
    if (tab === 'register' && this.currentStep === '1.1') {
      setTimeout(() => this.active && this.currentStep === '1.1' && this.goToStep('1.2'), 150);
    } else if (tab === 'collect' && this.currentStep === '2.1') {
      setTimeout(() => this.active && this.currentStep === '2.1' && this.goToStep('2.2'), 150);
    } else if (tab === 'history' && this.currentStep === '4.1') {
      setTimeout(() => this.active && this.currentStep === '4.1' && this.goToStep('4.2'), 150);
    }
  },

  onSandboxClientRegistered() {
    if (!this.active) return;
    if (this.currentStep === '1.1' || this.currentStep === '1.2') {
      setTimeout(() => this.active && this.goToStep('2.1'), 200);
    }
  },

  onInvoiceModalOpened() {
    if (!this.active) return;
    if (this.currentStep === '2.3') {
      setTimeout(() => this.active && this.currentStep === '2.3' && this.goToStep('2.4'), 40);
    }
  },

  onInvoiceModalClosed() {
    if (!this.active) return;
    if (this.currentStep === '2.4') {
      setTimeout(() => this.active && this.currentStep === '2.4' && this.goToStep('2.3'), 40);
    }
  },

  onSandboxQuickPaymentDone() {
    if (!this.active) return;
    if (this.currentStep === '2.3' || this.currentStep === '2.4') {
      setTimeout(() => this.active && this.goToStep('2.5'), 220);
    }
  },

  onCartonOpened() {
    if (!this.active) return;
    if (this.currentStep === '2.5' || this.currentStep === '3.1') {
      setTimeout(() => this.active && (this.currentStep === '2.5' || this.currentStep === '3.1') && this.goToStep('3.2'), 160);
    }
  },

  onRouteTrackingOpened() {
    if (!this.active) return;
    if (this.currentStep === '5.1') {
      setTimeout(() => this.active && this.currentStep === '5.1' && this.goToStep('5.2'), 200);
      return;
    }
    this._syncModalPause();
  },

  onRouteTrackingClosed() {
    if (!this.active) return;
    if (this.currentStep === '5.2') {
      setTimeout(() => this.active && this.currentStep === '5.2' && this.goToStep('5.1'), 120);
      return;
    }
    this._syncModalPause();
  },

  onBlockingModalOpened() {
    if (!this.active) return;
    this._syncModalPause();
  },

  onBlockingModalClosed() {
    if (!this.active) return;
    this._syncModalPause();
  }
};

window.bulaAgentSandboxTour = bulaAgentSandboxTour;
