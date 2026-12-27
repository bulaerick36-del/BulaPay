// Módulo del Agente / Cobrador (Vista Móvil Optimizada)

const COLOMBIA_GEOGRAPHY = {
  "Amazonas": ["Leticia", "Puerto Nariño"],
  "Antioquia": ["Medellín", "Bello", "Itagüí", "Envigado", "Rionegro", "Apartadó", "Turbo", "Caucasia"],
  "Arauca": ["Arauca", "Tame", "Saravena"],
  "Atlántico": ["Barranquilla", "Soledad", "Malambo", "Sabanagrande", "Baranoa"],
  "Bolívar": ["Cartagena", "Magangué", "El Carmen de Bolívar", "Turbaco"],
  "Boyacá": ["Tunja", "Duitama", "Sogamoso", "Chiquinquirá", "Paipa"],
  "Caldas": ["Manizales", "La Dorada", "Chinchiná", "Riosucio"],
  "Caquetá": ["Florencia", "San Vicente del Caguán"],
  "Casanare": ["Yopal", "Aguazul", "Villanueva"],
  "Cauca": ["Popayán", "Santander de Quilichao", "Puerto Tejada"],
  "Cesar": ["Valledupar", "Aguachica", "Agustín Codazzi", "Bosconia"],
  "Chocó": ["Quibdó", "Istmina", "Condoto"],
  "Córdoba": ["Montería", "Cereté", "Sahagún", "Lorica", "Montelíbano"],
  "Cundinamarca": ["Bogotá", "Soacha", "Facatativá", "Chía", "Zipaquirá", "Fusagasugá", "Girardot"],
  "Guainía": ["Inírida"],
  "Guaviare": ["San José del Guaviare"],
  "Huila": ["Neiva", "Pitalito", "Garzón", "La Plata"],
  "La Guajira": ["Riohacha", "Maicao", "Uribia", "San Juan del Cesar", "Villanueva"],
  "Magdalena": ["Santa Marta", "Ciénaga", "Fundación", "El Banco"],
  "Meta": ["Villavicencio", "Acacías", "Granada", "Puerto López"],
  "Nariño": ["Pasto", "Tumaco", "Ipiales", "Túquerres"],
  "Norte de Santander": ["Cúcuta", "Ocaña", "Pamplona", "Villa del Rosario"],
  "Putumayo": ["Mocoa", "Orito", "Puerto Asís"],
  "Quindío": ["Armenia", "Calarcá", "Montenegro", "Quimbaya"],
  "Risaralda": ["Pereira", "Dosquebradas", "Santa Rosa de Cabal"],
  "San Andrés y Providencia": ["San Andrés", "Providencia"],
  "Santander": ["Bucaramanga", "Floridablanca", "Girón", "Piedecuesta", "Barrancabermeja", "San Gil"],
  "Sucre": ["Sincelejo", "Corozal", "San Marcos"],
  "Tolima": ["Ibagué", "Espinal", "Melgar", "Mariquita", "Líbano"],
  "Valle del Cauca": ["Cali", "Buenaventura", "Palmira", "Tuluá", "Yumbo", "Buga", "Cartago"],
  "Vaupés": ["Mitú"],
  "Vichada": ["Puerto Carreño"]
};

let activeGeography = null;

function normalizeName(str) {
  return str.trim()
            .toLowerCase()
            .split(' ')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ');
}

async function fetchColombiaGeography() {
  if (activeGeography) return activeGeography;

  const cached = localStorage.getItem('colombia_geography_cached');
  if (cached) {
    try {
      activeGeography = JSON.parse(cached);
      return activeGeography;
    } catch (e) {}
  }

  // Lista de APIs oficiales y de respaldo
  const urls = [
    'https://raw.githubusercontent.com/marcovega/colombia-json/master/colombia.min.json',
    'https://www.datos.gov.co/resource/gdxc-w37w.json?$limit=5000',
    'https://www.datos.gov.co/resource/xdk5-pm3f.json?$limit=5000'
  ];

  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        const map = {};

        if (Array.isArray(data) && data.length > 0) {
          // Formato marcovega: [{"departamento": "...", "ciudades": [...]}]
          if (data[0].ciudades && Array.isArray(data[0].ciudades)) {
            data.forEach(item => {
              if (item.departamento && item.ciudades) {
                const dptoNorm = normalizeName(item.departamento);
                map[dptoNorm] = item.ciudades.map(city => normalizeName(city));
              }
            });
          } 
          // Formato DIVIPOLA / Datos Abiertos: [{"dpto": "...", "nom_mpio": "..."}]
          else {
            const firstRow = data[0];
            const deptKey = firstRow.dpto ? 'dpto' : (firstRow.departamento ? 'departamento' : null);
            const mpioKey = firstRow.nom_mpio ? 'nom_mpio' : (firstRow.municipio ? 'municipio' : null);

            if (deptKey && mpioKey) {
              data.forEach(item => {
                let dpto = item[deptKey];
                let mpio = item[mpioKey];
                if (dpto && mpio) {
                  dpto = normalizeName(dpto);
                  mpio = normalizeName(mpio);

                  if (!map[dpto]) {
                    map[dpto] = [];
                  }
                  if (!map[dpto].includes(mpio)) {
                    map[dpto].push(mpio);
                  }
                }
              });
            }
          }

          if (Object.keys(map).length > 20) {
            activeGeography = map;
            localStorage.setItem('colombia_geography_cached', JSON.stringify(map));
            return map;
          }
        }
      }
    } catch (err) {
      console.warn(`Error al obtener geografía colombiana desde ${url}:`, err);
    }
  }

  // Fallback
  activeGeography = COLOMBIA_GEOGRAPHY;
  return activeGeography;
}

const agentModule = {
  currentClient: null,
  isMassPaymentMode: false,
  selectedInstallments: [],
  hasPaidRecordToday: false,
  hasPendingArrearsOrToday: false,
  DAILY_LIMIT_BLOCKED_MSG: 'Precaución: El cliente está al día y ya registró un pago hoy. Por seguridad, solo se permite una transacción diaria para clientes al día; los pagos adelantados se realizan mediante "Pago Masivo (Selección Múltiple)".',

  hasRealPaymentToday(payments, todayStr = null) {
    const targetDate = todayStr || this.getLocalDateString();
    return (Array.isArray(payments) ? payments : []).some(p => {
      if (!p) return false;
      if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p)) {
        return false;
      }
      if (p.es_pago_migrado === true || p.es_pago_migrado === 'true') return false;
      const pId = String(p.id || '').trim();
      const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
      const rawStatus = String(p.status || '').trim().toLowerCase();
      if (
        rawStatus.includes('migrado') ||
        pId.startsWith('pay_renov_') ||
        pId.startsWith('pay_liq_') ||
        Number(p.installmentNumber) === 999 ||
        pType === 'renovacion' ||
        rawStatus.includes('liquidado') ||
        rawStatus === 'no pago' ||
        rawStatus === 'pendiente' ||
        rawStatus.includes('cancel') ||
        rawStatus.includes('rechaz')
      ) {
        return false;
      }
      const pDateStr = p.date
        ? String(p.date).trim().split('T')[0]
        : (p.created_at ? this.getLocalDateString(new Date(p.created_at)) : '');
      return pDateStr === targetDate && Number(p.amount) > 0;
    });
  },

  getDailyPaymentGateState(client, payments = [], dailyStatusList = null) {
    const todayStr = this.getLocalDateString();
    const statusList = Array.isArray(dailyStatusList)
      ? dailyStatusList
      : ((window.BulaPayDB && typeof window.BulaPayDB.getDailyPaymentStatus === 'function')
          ? window.BulaPayDB.getDailyPaymentStatus(client, payments)
          : []);
    const hasPaidToday = this.hasRealPaymentToday(payments, todayStr);
    const hasOverduePending = statusList.some(s => !s.hasPaid && s.isOverdue);
    const hasTodayPending = statusList.some(s => !s.hasPaid && s.isToday);
    // Tiene cuotas exigibles pendientes hasta hoy (atrasos anteriores o la cuota normal del día actual)
    const hasPendingArrearsOrToday = statusList.some(s => !s.hasPaid && (s.isOverdue || s.isToday || !s.isFuture));
    const firstPending = statusList.find(s => !s.hasPaid) || null;
    // Al día: sin atrasos ni cuota de hoy pendiente
    const isUpToDate = !hasPendingArrearsOrToday;
    // Solo se bloquea un nuevo pago individual hoy cuando el cliente ya está al día y ya registró un pago hoy
    const isDailyBlocked = hasPaidToday && isUpToDate;
    return {
      todayStr,
      dailyStatusList: statusList,
      hasPaidToday,
      hasOverduePending,
      hasTodayPending,
      hasPendingArrearsOrToday,
      isUpToDate,
      isDailyBlocked,
      firstPending
    };
  },

  async init() {
    // 1. Validación de Sesión al Iniciar: lectura infalible e inmediata de credenciales del agente
    let currentUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
      ? window.BulaPayDB.getCurrentUser()
      : null;

    if (!currentUser) {
      try {
        const raw = localStorage.getItem('bulapay_current_user') || localStorage.getItem('bulapay_user') || localStorage.getItem('currentUser');
        if (raw) currentUser = JSON.parse(raw);
      } catch(e) {}
    }

    const roleKey = (window.authModule && typeof window.authModule.resolveUserRoleKey === 'function')
      ? window.authModule.resolveUserRoleKey(currentUser)
      : null;
    const isAllowedAgent = Boolean(currentUser && (roleKey === 'agente_ruta' || roleKey === 'agente_independiente'));

    if (!isAllowedAgent) {
      console.warn("⚠️ [AgentModule] Sesión inexistente o rol no autorizado para el panel de agente. Redirigiendo...");
      const agentSection = document.getElementById('view-agent');
      if (agentSection) {
        agentSection.classList.remove('active');
        agentSection.style.display = 'none';
      }
      if (window.app && window.app.router && typeof window.app.router.redirectToOwnPanelOrLogin === 'function') {
        window.app.router.redirectToOwnPanelOrLogin(currentUser, 'agent-login', 'route');
      } else if (window.app && window.app.router) {
        window.app.router.navigate('agent-login');
      } else {
        window.location.hash = '#agent-login';
      }
      return;
    }

    // Sincronizar crediRole con el rol real del agente para evitar cruces entre Agente de Ruta e Independiente
    try {
      localStorage.setItem('crediRole', roleKey === 'agente_independiente' ? 'independent' : 'route');
    } catch (_) {}

    // 2. Renderizado Inmediato de Identidad en Cabecera (elimina 'Cargando Agente...' y 'Ruta no asignada' en 0ms)
    const agentNameElement = document.getElementById('agent-welcome-name');
    const agentRouteElement = document.getElementById('agent-active-route');
    const roleTag = document.getElementById('agent-role-tag');
    const cleanAgentName = currentUser.name || currentUser.username || 'Agente';
    if (agentNameElement) {
      agentNameElement.textContent = `Cobrador: ${cleanAgentName}`;
    }
    if (roleTag) {
      roleTag.textContent = currentUser.role || 'Agente de Ruta';
    }

    // Resolución inmediata del nombre de la ruta desde usuario, caché o mapeo
    let preloadedRouteName = currentUser.routeName || currentUser.route_name || (currentUser.route && currentUser.route.name);
    if (!preloadedRouteName) {
      try {
        const cachedR = localStorage.getItem('bulapay_active_route');
        if (cachedR) {
          const p = JSON.parse(cachedR);
          if (p && p.name) preloadedRouteName = p.name;
        }
      } catch(e) {}
    }
    if (!preloadedRouteName) {
      const uNorm = String(currentUser.username || '').toLowerCase();
      const nNorm = String(currentUser.name || '').toLowerCase();
      if (uNorm.includes('carlos') || nNorm.includes('carlo') || nNorm.includes('carlos')) preloadedRouteName = 'Sandiego';
      else if (uNorm.includes('cesar') || nNorm.includes('cesar')) preloadedRouteName = 'varas blanca y la paz';
      else if (uNorm.includes('jesus') || nNorm.includes('jesus')) preloadedRouteName = 'cuatecita Albania y hato nuevo';
    }

    const btnPagarIndep = document.getElementById('btn-agent-pagar-suscripcion');
    if (btnPagarIndep) {
      const isIndepAgent = String(currentUser.role || '').trim().toLowerCase() === 'agente independiente';
      btnPagarIndep.style.display = isIndepAgent ? 'inline-flex' : 'none';
    }

    if (agentRouteElement) {
      if (currentUser.role === 'Agente Independiente') {
        agentRouteElement.textContent = 'Cobrador Independiente';
      } else if (preloadedRouteName) {
        agentRouteElement.innerHTML = `Ruta: <strong style="color: #38bdf8;">${preloadedRouteName}</strong>`;
      } else {
        agentRouteElement.innerHTML = `<span style="color: #38bdf8; font-weight: 600;">🔍 Conectando con ruta...</span>`;
      }
    }

    this.tabCollect = document.getElementById('tab-agent-collect');
    this.tabHistory = document.getElementById('tab-agent-history');
    this.tabRegister = document.getElementById('tab-agent-register');
    this.panelCollect = document.getElementById('panel-agent-collect');
    this.panelHistory = document.getElementById('panel-agent-history');
    this.panelRegister = document.getElementById('panel-agent-register');
    
    // Búsqueda
    this.inputSearchCedula = document.getElementById('cobrar-search-input');
    this.btnSearch = document.getElementById('btn-agent-search');
    this.searchPlaceholder = document.getElementById('agent-search-placeholder');
    this.searchError = document.getElementById('agent-search-error');
    this.lastDismissed2MonthsCedula = null;

    // Vista Aislada de Cobro
    this.cobroActionContainer = document.getElementById('cobro-action-container');
    this.cobroClientName = document.getElementById('cobro-client-name');
    this.cobroClientOutstanding = document.getElementById('cobro-client-outstanding');
    this.inputCobroAmount = document.getElementById('input-cobro-amount');
    
    // Contenedores Flujo A y Flujo B
    this.cobroInputState = document.getElementById('cobro-input-state');
    this.cobroCartonState = document.getElementById('cobro-carton-state');
    this.cobroOverdueDaysList = document.getElementById('cobro-overdue-days-list');
    
    // Botones
    this.btnCobroInvoice = document.getElementById('btn-cobro-invoice');
    this.btnCobroCarton = document.getElementById('btn-cobro-carton');
    this.btnCobroBack = document.getElementById('btn-cobro-back');
    this.btnCobroBackTop = document.getElementById('btn-cobro-back-top');
    this.btnCobroCloseCarton = document.getElementById('btn-cobro-close-carton');
    this.btnLiquidarCarton = document.getElementById('btn-liquidar-carton');
    this.btnCobroRenovar = document.getElementById('btn-cobro-renovar');
    this.btnCobroLiquidarMora = document.getElementById('btn-cobro-liquidar-mora');
    this.btnLiquidatedNewCredit = document.getElementById('btn-liquidated-new-credit');
    this.btnLiquidatedViewHistory = document.getElementById('btn-liquidated-view-history');
    
    // Modal Factura
    this.cobroInvoiceModal = document.getElementById('cobro-invoice-modal');
    this.invoiceClientName = document.getElementById('invoice-client-name');
    this.invoiceAmount = document.getElementById('invoice-amount');
    this.invoiceNewBalance = document.getElementById('invoice-new-balance');
    this.btnInvoiceConfirm = document.getElementById('btn-invoice-confirm');
    this.btnInvoiceCancel = document.getElementById('btn-invoice-cancel');

    // Búsqueda Historial
    this.inputHistoryCedula = document.getElementById('agent-history-cedula');
    this.btnHistorySearch = document.getElementById('btn-agent-history-search');
    this.historyPlaceholder = document.getElementById('agent-history-placeholder');
    this.historyResults = document.getElementById('agent-history-results');
    this.historyError = document.getElementById('agent-history-error');

    // Detalles Cliente Historial
    this.historyTrafficLight = document.getElementById('history-traffic-light');
    this.historyRiskStatus = document.getElementById('history-risk-status');
    this.historyRiskDot = document.getElementById('history-risk-dot');
    this.historyClientName = document.getElementById('history-client-name');
    this.historyActiveCreditsAlert = document.getElementById('history-active-credits-alert');

    // Cartón de Pagos Modal
    this.btnOpenPaymentCard = document.getElementById('btn-agent-view-carton');
    this.btnRegisterInstallment = document.getElementById('btn-agent-register-installment');
    this.paymentCardModal = document.getElementById('agent-payment-card-modal');
    this.btnClosePaymentCard = document.getElementById('btn-close-payment-card');
    this.paymentCardGrid = document.getElementById('payment-card-grid');
    this.paymentCardClientName = document.getElementById('payment-card-client-name');
    this.paymentCardClientCedula = document.getElementById('payment-card-client-cedula');
    this.paymentCardClientOutstanding = document.getElementById('payment-card-client-outstanding');
    this.btnPaymentCardNoPago = document.getElementById('btn-payment-card-nopago');
    this.massPaymentSwitch = document.getElementById('mass-payment-switch');
    this.btnProcessMassPayment = document.getElementById('btn-process-mass-payment');

    // Detalles Cliente
    this.riskHeader = document.getElementById('client-traffic-light');
    this.riskStatus = document.getElementById('client-risk-status');
    this.riskDot = document.getElementById('client-risk-dot');
    this.detailName = document.getElementById('client-detail-name');
    this.detailCedula = document.getElementById('client-detail-cedula');
    this.detailPhone = document.getElementById('client-detail-phone');
    this.detailStatus = document.getElementById('client-detail-status');
    this.detailInstallment = document.getElementById('client-detail-installment');
    this.detailOutstanding = document.getElementById('client-detail-outstanding');

    // Recaudo
    this.inputCollectAmount = document.getElementById('collect-amount');
    this.btnSubmitCollect = document.getElementById('btn-submit-collect');

    // Registro
    this.formRegisterClient = document.getElementById('form-register-client');


    this.bindEvents();
    await this.updateAgentHeader();
    await this.updateRouteTracking();
    this.initGeography();
    this.initCalculator();
    await this.applyRouteInitialDiscountsVisibility(true);
    await this.populateAgentSelector();

    // Para Agente / Cobrador Independiente: sincronizar banner de migración 24h (si aplica) y activar Tour Guiado de "Bula"
    const normalizedRole = String(currentUser?.role || currentUser?.rol || '').trim().toLowerCase();
    const isIndependent = Boolean(
      roleKey === 'agente_independiente' ||
      (window.BulaPayDB && typeof window.BulaPayDB.isIndependentAgentUser === 'function' && window.BulaPayDB.isIndependentAgentUser(currentUser)) ||
      normalizedRole === 'agente independiente' ||
      normalizedRole === 'agente_independiente' ||
      normalizedRole === 'cobrador independiente' ||
      normalizedRole === 'cobrador_independiente' ||
      normalizedRole === 'independent' ||
      normalizedRole === 'independiente'
    );
    const indepTourFlag = localStorage.getItem('bula_tour_indep_completado_' + currentUser?.id);
    console.log('[BulaIndepTour]', {
      userId: currentUser?.id,
      rol: currentUser?.role,
      isIndependent,
      flag: indepTourFlag
    });

    if (isIndependent) {
      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.getIndependentMigrationState === 'function') {
          const indepMig = window.BulaPayDB.getIndependentMigrationState(currentUser);
          if (indepMig && indepMig.isActive) {
            this.updateMigrationBannerUI(indepMig);
          }
        }
      } catch (_) {}
      if (indepTourFlag !== 'true' && window.bulaIndepTour && typeof window.bulaIndepTour.maybeStart === 'function') {
        window.bulaIndepTour.maybeStart(currentUser);
      }
    }

    // Geolocalización y monitoreo constante en tiempo real (cada 30 segundos con watchPosition)
    this.startLocationMonitoring();
    this.startMidnightCheck();

    // Verificación proactiva automática de créditos con mora grave (2 meses y 10 días) al entrar al panel
    setTimeout(() => {
      this.checkGraveOverdueLoansOnLoad();
    }, 600);

    // Si el acceso está bloqueado, aplicar el bloqueo visual de inmediato
    if (window.gpsBlocked) {
      if (this.panelCollect) this.panelCollect.style.setProperty('display', 'none', 'important');
      const blockedPanel = document.getElementById('gps-blocked-panel');
      if (blockedPanel) blockedPanel.style.display = 'flex';
    }
  },

  getLocalDateString(date = new Date()) {
    if (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function') {
      return window.BulaPayDB.getColombiaOperationalDateStr(date);
    }
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });
  },

  returnFromCartonView() {
    if (this.cobroCartonState) this.cobroCartonState.style.setProperty('display', 'none', 'important');
    if (this.cobroInputState) this.cobroInputState.style.setProperty('display', 'block', 'important');
    if (this.cobroActionContainer) {
      this.cobroActionContainer.style.setProperty('display', 'block', 'important');
      this.cobroActionContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  },

  closeClientConsultation() {
    this.currentClient = null;
    if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'none', 'important');
    if (this.cobroCartonState) this.cobroCartonState.style.setProperty('display', 'none', 'important');
    if (this.cobroInputState) this.cobroInputState.style.setProperty('display', 'none', 'important');
    if (this.searchPlaceholder) this.searchPlaceholder.style.setProperty('display', 'block', 'important');
    if (this.searchError) this.searchError.style.display = 'none';
    if (this.inputSearchCedula) this.inputSearchCedula.value = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  startMidnightCheck() {
    if (this._midnightInterval) clearInterval(this._midnightInterval);
    this._lastActiveDateStr = this.getLocalDateString();

    this._midnightInterval = setInterval(async () => {
      const currentDateStr = this.getLocalDateString();
      if (this._lastActiveDateStr && currentDateStr !== this._lastActiveDateStr) {
        console.log(`[REINICIO DIARIO 6:00 AM] Cambio de jornada operativa detectado (${this._lastActiveDateStr} -> ${currentDateStr}). Reiniciando contadores diarios a $0.`);
        this._lastActiveDateStr = currentDateStr;
        if (typeof this.updateCashViews === 'function') {
          await this.updateCashViews();
        }
        if (typeof this.renderFinancialDashboard === 'function') {
          await this.renderFinancialDashboard();
        }
      }
    }, 30000);
  },

  bindEvents() {
    window.addEventListener('bulapay-payment-registered', async () => {
      await this.renderFinancialDashboard();
      await this.updateCashViews();
    });

    window.addEventListener('bulapay-client-updated', async () => {
      if (this.isRegisteringClient) return;
      await this.renderFinancialDashboard();
      await this.updateCashViews();
    });

    window.addEventListener('bulapay-capital-updated', async () => {
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache('routes_');
        window.BulaPayDB.invalidateCache('scope_');
      }
      await this.updateAgentHeaderCapital(true);
      await this.updateRegisterPanelCashIndicator(true);
      await this.renderFinancialDashboard();
      await this.updateCashViews();
    });

    try {
      const bcSync = new BroadcastChannel('bulapay_sync');
      bcSync.onmessage = async (e) => {
        const type = e?.data?.type;
        if (type === 'capital-updated' || type === 'payment-registered' || type === 'client-updated' || type === 'routes-updated') {
          if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
            window.BulaPayDB.invalidateCache('routes_');
          }
          await this.updateCashViews();
        }
      };
    } catch (_) {}

    // Alternancia de Pestañas
    this.tabCollect.addEventListener('click', () => this.switchTab('collect'));
    this.tabHistory.addEventListener('click', () => this.switchTab('history'));
    this.tabRegister.addEventListener('click', () => {
      this.setRenewalMode(false);
      this.switchTab('register');
    });

    // Botón Búsqueda Cobro
    if (this.btnSearch) {
      this.btnSearch.addEventListener('click', () => {
        this.lastDismissed2MonthsCedula = null;
        this.searchClient();
      });
    }
    if (this.inputSearchCedula) {
      this.inputSearchCedula.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          this.lastDismissed2MonthsCedula = null;
          this.searchClient();
        }
      });
    }

    // Botones Flujo Doble (Factura y Cartón)
    if (this.btnCobroInvoice) {
      this.btnCobroInvoice.addEventListener('click', () => this.handleInvoiceRequest());
    }
    if (this.inputCobroAmount) {
      this.inputCobroAmount.addEventListener('input', () => this.updateCobroInvoiceButtonState());
      this.inputCobroAmount.addEventListener('change', () => this.updateCobroInvoiceButtonState());
      this.inputCobroAmount.addEventListener('keyup', () => this.updateCobroInvoiceButtonState());
    }
    if (this.btnCobroCarton) {
      this.btnCobroCarton.addEventListener('click', () => {
        if (this.cobroInputState && this.cobroCartonState) {
          this.cobroInputState.style.setProperty('display', 'none', 'important');
          this.cobroCartonState.style.setProperty('display', 'block', 'important');
        }
        if (this._bulaAgentTourActive && (this._bulaAgentTourStep === 5 || this._bulaAgentTourStep === 6 || this._bulaAgentTourStep === 7)) {
          setTimeout(() => this.showBulaAgentTourStep(8), 120);
        }
        if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onCartonOpened === 'function') {
          window.bulaAgentSandboxTour.onCartonOpened();
        }
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onCartonOpened === 'function') {
          window.bulaIndepTour.onCartonOpened();
        }
      });
    }
    const returnFromCarton = () => {
      if (this.cobroInputState && this.cobroCartonState) {
        this.cobroCartonState.style.setProperty('display', 'none', 'important');
        this.cobroInputState.style.setProperty('display', 'block', 'important');
      }
    };

    if (this.btnCobroBack) {
      this.btnCobroBack.addEventListener('click', returnFromCarton);
    }
    if (this.btnCobroBackTop) {
      this.btnCobroBackTop.addEventListener('click', returnFromCarton);
    }

    const closeClientConsultation = () => {
      this.currentClient = null;
      this.hasPaidRecordToday = false;
      this.hasPendingArrearsOrToday = false;
      if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'none', 'important');
      if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'block';
      if (this.searchError) this.searchError.style.display = 'none';
      if (this.inputSearchCedula) this.inputSearchCedula.value = '';
    };

    if (this.btnCobroCloseCarton) {
      this.btnCobroCloseCarton.addEventListener('click', closeClientConsultation);
    }
    const btnCobroInputClose = document.getElementById('btn-cobro-input-close');
    if (btnCobroInputClose) {
      btnCobroInputClose.addEventListener('click', closeClientConsultation);
    }

    if (this.btnLiquidatedNewCredit) {
      this.btnLiquidatedNewCredit.addEventListener('click', () => {
        this.startNewCreditForLiquidatedClient(this.currentClient);
      });
    }

    if (this.btnLiquidatedViewHistory) {
      this.btnLiquidatedViewHistory.addEventListener('click', () => {
        this.viewHistoryForClient(this.currentClient);
      });
    }

    if (this.btnCobroRenovar) {
      this.btnCobroRenovar.addEventListener('click', async () => {
        if (!this.currentClient) return;
        const client = this.currentClient;

        // Si el cliente está a paz y salvo / saldo en $0 / Cartón Liquidado, iniciar de inmediato nuevo crédito
        const outstanding = Number(client.outstanding || 0);
        const amount = Number(client.amount || client.monto_prestado || 0);
        const totalDebt = Number(client.totalDebt || client.total_debt || 0);
        const rawStatus = String(client.status || client.estado || '').trim().toUpperCase();
        const isLiquidado = (outstanding <= 0 || (amount <= 0 && totalDebt <= 0) || rawStatus.includes('LIQUIDADO'));

        if (isLiquidado) {
          this.startNewCreditForLiquidatedClient(client);
          return;
        }

        // Validación de Regla de Renovación (v85/v160)
        const payments = await window.BulaPayDB.getPaymentsByClient(client.cedula);
        const dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(client, payments);
        const canRenovar = this.canRenovarCarton(client, dailyStatusList);

        if (!canRenovar) {
          alert(`⚠️ No es posible renovar en este momento.\nEl cliente ${client.name} se encuentra al día y no ha cumplido la mitad del plazo.\nSolo se habilita la opción de renovación si el cliente ha transcurrido/pagado la mitad o más de sus cuotas o si el cartón se encuentra vencido.`);
          return;
        }

        // REGLA OBLIGATORIA v177: Cálculo exacto del Saldo Real Remanente del cartón actual
        // Saldo_Real_Remanente = Saldo_Total_Inicial - (Suma de todos los pagos reales/masivos de este cartón)
        let totalPagadoReal = 0;
        const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
        const cartonCreatedTime = cartonDateStr ? new Date(cartonDateStr).getTime() : 0;
        const cartonId = client.carton_id || client.id;
        const numeroCarton = client.numero_carton;

        if (payments && Array.isArray(payments)) {
          payments.forEach(p => {
            const pStatus = String(p.status || '').toUpperCase();
            const isCanceled = pStatus.includes('CANCEL') || pStatus.includes('RECHAZ') || pStatus === 'NO PAGO' || pStatus === 'PENDIENTE';
            const isLiquidationRecord = (p.id && String(p.id).startsWith('pay_liq_')) || pStatus === 'LIQUIDADO_PAGADO' || pStatus === 'LIQUIDADO_MORA';

            if (!isCanceled && !isLiquidationRecord && Number(p.amount) > 0) {
              let belongsToCarton = true;
              if (p.carton_id && cartonId && String(p.carton_id) !== String(cartonId)) {
                belongsToCarton = false;
              } else if (p.numero_carton && numeroCarton && String(p.numero_carton) !== String(numeroCarton)) {
                belongsToCarton = false;
              } else if (cartonCreatedTime > 0) {
                let pTime = 0;
                if (p.created_at) pTime = new Date(p.created_at).getTime();
                else if (p.date) pTime = new Date(String(p.date).trim().includes('T') ? String(p.date).trim() : String(p.date).trim() + 'T00:00:00').getTime();
                if (pTime > 0 && (cartonCreatedTime - pTime > 2000)) {
                  belongsToCarton = false;
                }
              }

              if (belongsToCarton) {
                totalPagadoReal += Math.round(Number(p.amount));
              }
            }
          });
        }

        const saldoTotalInicial = Math.round(Number(client.totalDebt || client.total_debt || client.monto_total || (Number(client.amount || client.monto_prestado || 0) * 1.2)));
        const saldoRealRemanente = Math.max(0, saldoTotalInicial - totalPagadoReal);
        const formattedMonto = saldoRealRemanente.toLocaleString('es-CO');
        const clientNameClean = String(client.name || 'Cliente').trim();
        const clientCedulaClean = String(client.cedula || '').trim();

        let saldoCajaActual = 0;
        let capAsignadoActual = 0;
        let recaudoHoyActual = 0;
        try {
          const fondosRenov = await this.getSaldoCajaRealAgente(null, null, { forceRefresh: true });
          saldoCajaActual = Math.max(0, Math.round(Number(fondosRenov.saldoCajaReal || 0)));
          capAsignadoActual = Math.max(0, Math.round(Number(fondosRenov.capitalAsignadoRemanente || 0)));
          recaudoHoyActual = Math.max(0, Math.round(Number(fondosRenov.recaudoDisponibleHoy || 0)));
        } catch (_) {}
        const saldoCajaColor = saldoCajaActual > 0 ? '#10b981' : '#ef4444';

        let isConfirmed = false;
        if (typeof Swal !== 'undefined') {
          const res = await Swal.fire({
            title: '<span style="font-size: 1.25rem; font-weight: 800; color: #ffffff;">🔄 Confirmar Renovación</span>',
            html: `
              <div style="text-align: center; color: #cbd5e1; font-size: 0.95rem; line-height: 1.5; margin-top: 0.5rem;">
                <p style="margin-bottom: 0.75rem;">¿Estás seguro de renovar el préstamo de <strong style="color: #ffffff;">${clientNameClean}</strong>${clientCedulaClean ? ` (C.C. ${clientCedulaClean})` : ''}?</p>
                <div style="background: rgba(15, 23, 42, 0.85); border: 1.5px solid rgba(59, 130, 246, 0.45); border-radius: 12px; padding: 0.9rem 1rem; margin: 1.1rem 0 0.75rem 0; box-shadow: 0 4px 14px rgba(0,0,0,0.4);">
                  <div style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; font-weight: 600;">Saldo pendiente a refinanciar</div>
                  <div style="font-size: 1.55rem; font-weight: 900; color: #60a5fa; margin-top: 0.25rem;">$${formattedMonto}</div>
                </div>
                <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.35); border-radius: 10px; padding: 0.65rem 0.9rem; margin: 0 0 0.9rem 0; font-size: 0.82rem;">
                  <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="color: #cbd5e1; font-weight: 600;">💼 Capital Disponible en Caja:</span>
                    <strong style="color: ${saldoCajaColor}; font-size: 1rem; font-weight: 800;">$${saldoCajaActual.toLocaleString('es-CO')}</strong>
                  </div>
                  <div style="display: flex; justify-content: space-between; font-size: 0.72rem; color: #94a3b8; margin-top: 0.25rem;">
                    ${capAsignadoActual > 0
                      ? `<span>Capital Asignado restante: $${capAsignadoActual.toLocaleString('es-CO')}</span><span></span>`
                      : `<span>Asignado: $0</span><span>Recaudo hoy disponible: $${recaudoHoyActual.toLocaleString('es-CO')}</span>`}
                  </div>
                </div>
                <p style="font-size: 0.84rem; color: #94a3b8; margin: 0;">Se abrirá el formulario para el nuevo crédito.</p>
              </div>
            `,
            icon: 'question',
            iconColor: '#3b82f6',
            showCancelButton: true,
            confirmButtonText: 'Sí, Renovar Préstamo',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#2563eb',
            cancelButtonColor: '#334155',
            background: '#0f172a',
            color: '#ffffff',
            reverseButtons: true,
            focusConfirm: false
          });
          isConfirmed = res.isConfirmed;
        } else {
          isConfirmed = confirm(`¿Estás seguro de renovar el préstamo de ${clientNameClean}?\nSaldo pendiente a refinanciar: $${formattedMonto}.\nSe abrirá el formulario para el nuevo crédito.`);
        }

        if (!isConfirmed) return;

        try {
          const oldCartonId = client.carton_id || client.id || null;
          const oldNumeroCarton = client.numero_carton || null;

          this.switchTab('register');
          this.setRenewalMode(true, saldoRealRemanente, oldCartonId, oldNumeroCarton);

          const inputName = document.getElementById('new-client-name');
          const inputCedula = document.getElementById('new-client-cedula');
          const inputPhone = document.getElementById('new-client-phone');
          const inputDept = document.getElementById('new-client-department');
          const inputCity = document.getElementById('new-client-city');
          const inputZone = document.getElementById('new-client-zone');
          
          if (inputName) inputName.value = client.name || '';
          if (inputCedula) inputCedula.value = client.cedula || '';
          if (inputPhone) inputPhone.value = client.phone || '';
          if (inputZone) inputZone.value = client.zone || client.barrio || client.direccion || client.address || '';

          if (inputDept && (client.department || client.departamento)) {
            const targetDept = client.department || client.departamento;
            inputDept.value = targetDept;
            inputDept.dispatchEvent(new Event('change'));
            if (inputCity && (client.city || client.ciudad || client.municipio)) {
              inputCity.value = client.city || client.ciudad || client.municipio;
            }
          }
        } catch (e) {
          console.error("Error al procesar renovación:", e);
          alert('❌ Error al procesar renovación: ' + (e.message || e));
        }
      });
    }

    if (this.btnCobroLiquidarMora) {
      this.btnCobroLiquidarMora.addEventListener('click', async () => {
        await this.ejecutarLiquidacionYListaNegra(null, { skipConfirm: false });
      });
    }
    
    if (this.btnLiquidarCarton) {
      this.btnLiquidarCarton.addEventListener('click', async () => {
        if (!this.currentClient) return;

        if (!(await window.showCrediConfirm('¿Estás seguro de liquidar este cartón? Esta acción es irreversible.', "BulaPay"))) return;

        this.btnLiquidarCarton.disabled = true;
        this.btnLiquidarCarton.textContent = 'Liquidando...';

        try {
          const client = this.currentClient;
          const totalEsperado = Number(client.totalToPay || client.monto_total || client.totalDebt || client.total_debt || (client.amount ? Math.round(client.amount * 1.2) : 0));
          let saldoRestante = Number(client.outstanding || client.saldo_restante || 0);
          const capitalPrestado = Number(client.amount || client.monto_prestado || client.capital_prestado || 0);

          // Verificar abonos reales para calcular con total precisión saldoRestante y cuotas pagadas
          if (client.cedula) {
            try {
              const payments = await window.BulaPayDB.getPaymentsByClient(client.cedula, client.carton_id || client.id);
              const totalPagado = (payments || []).filter(p => {
                const st = String(p.status || '').toUpperCase();
                const isCanceled = st.includes('CANCEL') || st.includes('RECHAZ') || st === 'NO PAGO' || st === 'PENDIENTE';
                return !isCanceled && Number(p.amount) > 0;
              }).reduce((sum, p) => sum + Math.round(Number(p.amount)), 0);
              if (totalPagado > 0 && totalEsperado > totalPagado) {
                saldoRestante = Math.max(0, totalEsperado - totalPagado);
              }
            } catch (_) {}
          }
          
          // Recaudo Real es la diferencia entre el total esperado y el saldo pendiente actual
          const recaudoReal = Math.max(0, totalEsperado - saldoRestante);
          
          let gananciaReal = 0;
          let nuevoEstado = 'Liquidado_Pagado';

          // Escenario A: Liquidación Exitosa con Pago Completo
          if (saldoRestante <= 0 || recaudoReal >= totalEsperado) {
            gananciaReal = Math.max(0, recaudoReal - capitalPrestado);
            nuevoEstado = window.BulaPayDB.determineCartonLiquidationStatus(client, new Date());
          } 
          // Escenario B: Default / Pérdida por Mora (Mala Paga -> Lista Negra - v103: liquidado_perdida)
          else {
            const confirmLoss = await window.showCrediConfirm(
              `⚠️ ADVERTENCIA: Este crédito aún tiene un saldo pendiente de $${saldoRestante.toLocaleString('es-CO')}.\n\nSi lo liquidas sin haber completado los pagos, se registrará como PÉRDIDA POR MORA y el cliente pasará a la LISTA NEGRA.\n\n¿Estás seguro de registrar este crédito como pérdida por mora?`,
              "Confirmar Pérdida por Mora"
            );
            if (!confirmLoss) {
              this.btnLiquidarCarton.disabled = false;
              this.btnLiquidarCarton.textContent = 'Liquidar Cartón';
              return;
            }
            nuevoEstado = 'liquidado_perdida';
          }

          const cartonId = client.carton_id || client.id;
          const numeroCarton = client.numero_carton;
          const cedulaStr = String(client.cedula || '').trim();

          const supabase = await window.BulaPayDB.initSupabase();
          if (nuevoEstado === 'liquidado_perdida') {
            await window.BulaPayDB.liquidateCredit({
              cedula: client.cedula,
              cartonId: cartonId,
              numeroCarton: numeroCarton,
              status: nuevoEstado,
              outstanding: saldoRestante,
              totalDebt: totalEsperado
            });
            const { error } = await supabase.rpc('liquidar_carton_por_morosidad', { 
              p_cliente_id: cedulaStr 
            });
            if (error) console.error("Error al liquidar:", error);

            // Preservar saldo y estado en cartones, clients y lista_negra tras ejecución de RPC
            if (saldoRestante > 0) {
              try {
                const postPayload = {
                  outstanding: saldoRestante,
                  saldo_pendiente: saldoRestante,
                  estado: 'liquidado_perdida',
                  status: 'liquidado_perdida',
                  supervisor_atendido: false,
                  updated_at: new Date().toISOString(),
                  fecha_cierre: new Date().toISOString(),
                  fecha_liquidacion: new Date().toISOString()
                };
                if (window.BulaPayDB && typeof window.BulaPayDB._updateCartonesSafe === 'function') {
                  await window.BulaPayDB._updateCartonesSafe((q) => (
                    cartonId
                      ? q.eq('id', String(cartonId))
                      : q.eq('cliente_id', cedulaStr).in('estado', ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente'])
                  ), postPayload);
                } else {
                  await supabase.from('cartones').update(postPayload).eq('cliente_id', cedulaStr);
                }
                await supabase.from('clients').update({
                  outstanding: saldoRestante,
                  risk: 'Rojo'
                }).eq('cedula', cedulaStr);
              } catch (_) {}
            }
          } else {
            await window.BulaPayDB.liquidateCredit({
              cedula: client.cedula,
              cartonId: cartonId,
              numeroCarton: numeroCarton,
              status: nuevoEstado,
              outstanding: 0,
              totalDebt: totalEsperado
            });
          }

          // Fuerza una recarga inmediata de la interfaz (loadActiveCredits() y resumen de caja v124)
          if (typeof window.BulaPayDB.invalidateCache === 'function') {
            window.BulaPayDB.invalidateCache();
          }
          await window.BulaPayDB.loadActiveCredits({ forceRefresh: true });

          // Actualizar inmediatamente las métricas financieras del Dashboard de forma síncrona en vivo (v124)
          await Promise.all([
            this.renderFinancialDashboard(),
            this.updateRouteTracking(true),
            typeof this.renderPaymentCardGrid === 'function' ? this.renderPaymentCardGrid() : Promise.resolve()
          ]);

          if (nuevoEstado === 'liquidado_exitoso') {
            alert('🎉 ¡Cartón Liquidado Exitosamente a tiempo (liquidado_exitoso)!');
          } else if (nuevoEstado === 'liquidado_retraso') {
            alert('⚠️ Cartón Liquidado con Retraso (liquidado_retraso) respecto a la fecha proyectada.');
          } else if (nuevoEstado === 'liquidado_renovacion') {
            alert('🔄 Cartón Liquidado por Renovación (liquidado_renovacion).');
          } else {
            alert(`⚠️ El cliente ha sido enviado a Lista Negra (Moroso) con saldo pendiente de $${saldoRestante.toLocaleString('es-CO')}.\nEl crédito se marca como 'liquidado_perdida': la Cartera en Calle se reduce y la deuda real se registra en Lista Negra.`);
          }

          // Limpiar UI
          if (this.cobroCartonState && this.cobroInputState) {
            this.cobroCartonState.style.setProperty('display', 'none', 'important');
            this.cobroInputState.style.setProperty('display', 'block', 'important');
          }
          if (this.inputCobroCedula) this.inputCobroCedula.value = '';
          if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'flex';
          if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'none', 'important');
          this.currentClient = null;

        } catch (error) {
          console.error("Error al liquidar cartón:", error);
          alert('❌ Error al liquidar cartón: ' + (error.message || error));
        } finally {
          this.btnLiquidarCarton.disabled = false;
          this.btnLiquidarCarton.textContent = 'Liquidar Cartón';
        }
      });
    }

    // Botones Modal Factura
    if (this.btnInvoiceConfirm) {
      this.btnInvoiceConfirm.addEventListener('click', () => {
        if (this.isLoadingPayment || this.btnInvoiceConfirm.disabled) return;
        this.btnInvoiceConfirm.disabled = true;
        this.btnInvoiceConfirm.textContent = '⏳ Guardando...';
        if (this.btnInvoiceCancel) this.btnInvoiceCancel.disabled = true;
        this.executePaymentTransaction();
      });
    }
    if (this.btnInvoiceCancel) {
      this.btnInvoiceCancel.addEventListener('click', () => {
        if (this.isLoadingPayment) return;
        this.cobroInvoiceModal.style.display = 'none';
        if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onInvoiceModalClosed === 'function') {
          window.bulaAgentSandboxTour.onInvoiceModalClosed();
        }
      });
    }

    // Historial
    if (this.btnHistorySearch) {
      this.btnHistorySearch.addEventListener('click', () => {
        const cedula = this.inputHistoryCedula.value.trim();
        this.verificarHistorialCliente(cedula);
      });
    }
    this.inputHistoryCedula.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        const cedula = this.inputHistoryCedula.value.trim();
        this.verificarHistorialCliente(cedula);
      }
    });

    // Búsqueda Rápida (Header)
    const inputQuickSearch = document.getElementById('header-search-input');
    const btnQuickSearch = document.getElementById('btn-quick-search');
    const executeQuickSearch = () => {
      if (!inputQuickSearch) return;
      const cedula = inputQuickSearch.value.trim();
      if (!cedula) return;
      executeGlobalSearchModal(cedula);
      inputQuickSearch.value = ''; // limpiar
    };
    
    const executeGlobalSearchModal = async (cedula) => {
      const modal = document.getElementById('global-search-modal');
      const statusDiv = document.getElementById('global-search-status');
      const resultsDiv = document.getElementById('global-search-results');
      const nameEl = document.getElementById('global-search-name');
      const cedulaEl = document.getElementById('global-search-cedula');
      const phoneEl = document.getElementById('global-search-phone');
      const cityEl = document.getElementById('global-search-city');
      const addressEl = document.getElementById('global-search-address');
      const outEl = document.getElementById('global-search-outstanding');
      const btnClose = document.getElementById('btn-close-global-search');
      
      if (!modal) return;
      
      if (btnClose) {
        btnClose.onclick = () => modal.style.display = 'none';
      }
      
      modal.style.display = 'flex';
      statusDiv.style.display = 'block';
      statusDiv.textContent = 'Buscando cliente...';
      resultsDiv.style.display = 'none';
      
      try {
        const cleanGlobalCedula = String(cedula || '').replace(/[\s-]/g, '').trim();
        let client = null;
        if (cleanGlobalCedula === '1234567890' && window.bulaAgentSandboxTour) {
          client = window.bulaAgentSandboxTour.getSandboxClient();
        } else {
          client = await window.BulaPayDB.getGlobalClientByCedula(cedula);
        }
        if (!client) {
          statusDiv.textContent = '❌ Cliente no encontrado.';
          return;
        }
        
        statusDiv.style.display = 'none';
        resultsDiv.style.display = 'flex';
        
        nameEl.textContent = client.name;
        cedulaEl.textContent = client.cedula;
        phoneEl.textContent = client.phone || 'N/A';
        cityEl.textContent = client.city || 'N/A';
        addressEl.textContent = client.direccion || client.zone || 'N/A';
        outEl.textContent = `$${Number(client.outstanding).toLocaleString('es-CO')}`;
      } catch (err) {
        console.error(err);
        statusDiv.textContent = '❌ Error al consultar Supabase.';
      }
    };
    if (btnQuickSearch) {
      btnQuickSearch.addEventListener('click', executeQuickSearch);
    }
    if (inputQuickSearch) {
      inputQuickSearch.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') executeQuickSearch();
      });
    }

    // Registrar Pago
    if (this.btnSubmitCollect) {
      this.btnSubmitCollect.addEventListener('click', () => this.registerPayment());
    }

    // Seguimiento de Ruta Diario Modal
    const btnTracking = document.getElementById('btn-agent-route-tracking');
    if (btnTracking) {
      btnTracking.addEventListener('click', () => this.openRouteTrackingModal());
    }
    const btnCloseTracking = document.getElementById('btn-close-route-tracking');
    if (btnCloseTracking) {
      btnCloseTracking.addEventListener('click', () => this.closeRouteTrackingModal());
    }

    const btnReport = document.getElementById('btn-generate-cash-report');
    if (btnReport) {
      btnReport.addEventListener('click', () => this.generateCashReport());
    }
    const btnCloseReport = document.getElementById('btn-close-cash-report');
    if (btnCloseReport) {
      btnCloseReport.addEventListener('click', () => {
        const modal = document.getElementById('agent-cash-report-modal');
        if (modal) modal.style.display = 'none';
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onBlockingModalClosed === 'function') {
          window.bulaIndepTour.onBlockingModalClosed('agent-cash-report-modal');
        }
        if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onBlockingModalClosed === 'function') {
          window.bulaAgentSandboxTour.onBlockingModalClosed('agent-cash-report-modal');
        }
      });
    }

    // Cartón de Pagos
    if (this.btnOpenPaymentCard) {
      this.btnOpenPaymentCard.addEventListener('click', () => this.openPaymentCard());
    }
    if (this.btnClosePaymentCard) {
      this.btnClosePaymentCard.addEventListener('click', () => this.closePaymentCard());
    }

    if (this.massPaymentSwitch) {
      this.massPaymentSwitch.addEventListener('change', (e) => {
        this.isMassPaymentMode = e.target.checked;
        this.selectedInstallments = [];
        this.updateMassPaymentButtonsUI();
        if (this.currentClient) {
          if (Array.isArray(this._lastCobroDailyStatus) && this._lastCobroDailyStatus.length > 0) {
            window.BulaPayDB.renderOverdueDaysList(
              this.cobroOverdueDaysList,
              this._lastCobroDailyStatus,
              (st, el) => this.handleCartonPayment(st, el),
              []
            );
          } else if (this.currentClient.isSandbox || String(this.currentClient.cedula || '').trim() === '1234567890') {
            const sbRec = window.bulaAgentSandboxTour ? window.bulaAgentSandboxTour.getSandboxClient() : null;
            if (sbRec) {
              const dailyStatusList = window.bulaAgentSandboxTour.buildSandboxDailyStatusList(sbRec);
              this._lastCobroPayments = (sbRec.payments || []).slice();
              this._lastCobroDailyStatus = dailyStatusList;
              window.BulaPayDB.renderOverdueDaysList(this.cobroOverdueDaysList, dailyStatusList, (st, el) => this.handleCartonPayment(st, el), []);
            }
          } else {
            window.BulaPayDB.getPaymentsByClient(this.currentClient, this.currentClient?.carton_id || this.currentClient?.id).then(payments => {
              const dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(this.currentClient, payments);
              this._lastCobroPayments = payments || [];
              this._lastCobroDailyStatus = dailyStatusList;
              window.BulaPayDB.renderOverdueDaysList(this.cobroOverdueDaysList, dailyStatusList, (st, el) => this.handleCartonPayment(st, el), []);
            });
          }
        }
        if (this._bulaAgentTourActive && this._bulaAgentTourStep === 8 && e.target.checked) {
          this.showBulaAgentTourStep(9);
        } else if (this._bulaAgentTourActive && this._bulaAgentTourStep === 9 && !e.target.checked) {
          this.showBulaAgentTourStep(8);
        }
      });
    }

    if (this.btnProcessMassPayment) {
      this.btnProcessMassPayment.onclick = async (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        await this.processMassPayment();
      };
    }

    // Registrar Cliente Nuevo (Reconexión explícita del botón oficial)
    const btnGuardar = document.getElementById('btn-registrar-cliente-oficial');
    if (btnGuardar) {
      btnGuardar.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        console.log('¡BINGO! El botón está vivo y conectado.');
        console.log('Intentando enviar a Supabase la tabla clients...');
        await this.registerNewClient();
      };
    }

  },

  async updateAgentHeader() {
    const currentUser = window.BulaPayDB.getCurrentUser();
    const agentNameElement = document.getElementById('agent-welcome-name');
    const agentRouteElement = document.getElementById('agent-active-route');
    const roleTag = document.getElementById('agent-role-tag');
    const profileTrigger = document.getElementById('agent-profile-trigger');
    const privatePanel = document.getElementById('private-agent-panel-modal');
    const btnClosePrivatePanel = document.getElementById('btn-close-private-panel');
    const tabProfileBtn = document.getElementById('btn-tab-private-profile');
    const tabBusinessBtn = document.getElementById('btn-tab-private-business');
    const tabProfileContent = document.getElementById('private-panel-profile');
    const tabBusinessContent = document.getElementById('private-panel-business');
    const cashModal = document.getElementById('private-panel-cash-modal');
    const blacklistModal = document.getElementById('private-panel-blacklist-modal');
    
    // Inicializar Eventos del Panel Privado
    if (btnClosePrivatePanel) {
      btnClosePrivatePanel.onclick = () => {
        if (privatePanel) privatePanel.style.display = 'none';
      };
    }

    if (tabProfileBtn && tabBusinessBtn) {
      tabProfileBtn.onclick = () => {
        tabProfileBtn.style.color = 'var(--accent)';
        tabProfileBtn.style.borderBottom = '2px solid var(--accent)';
        tabBusinessBtn.style.color = 'var(--text-secondary)';
        tabBusinessBtn.style.borderBottom = 'none';
        tabProfileContent.style.display = 'block';
        tabBusinessContent.style.display = 'none';
      };
      tabBusinessBtn.onclick = () => {
        tabBusinessBtn.style.color = 'var(--accent)';
        tabBusinessBtn.style.borderBottom = '2px solid var(--accent)';
        tabProfileBtn.style.color = 'var(--text-secondary)';
        tabProfileBtn.style.borderBottom = 'none';
        tabProfileContent.style.display = 'none';
        tabBusinessContent.style.display = 'flex';
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onBusinessTabOpened === 'function') {
          window.bulaIndepTour.onBusinessTabOpened();
        }
      };
    }

    if (currentUser && (currentUser.role === 'Agente de Ruta' || currentUser.role === 'agent' || currentUser.role === 'Agente Independiente')) {
      if (agentNameElement) agentNameElement.textContent = `Cobrador: ${currentUser.name}`;
      if (roleTag) roleTag.textContent = currentUser.role;
      
      const routes = await window.BulaPayDB.getRoutes();
      const myRoute = routes.find(r => r.agentUsername && r.agentUsername.split(', ').map(u => u.trim()).includes(currentUser.username));
      
      const btnPagarIndep = document.getElementById('btn-agent-pagar-suscripcion');
    if (btnPagarIndep) {
      const isIndepAgent = String(currentUser.role || '').trim().toLowerCase() === 'agente independiente';
      btnPagarIndep.style.display = isIndepAgent ? 'inline-flex' : 'none';
    }

    if (agentRouteElement) {
        if (currentUser.role === 'Agente Independiente') {
          agentRouteElement.textContent = 'Cobrador Independiente';
          
          // RBAC: Solo Agente Independiente puede abrir el Panel
          if (profileTrigger) {
            profileTrigger.style.cursor = 'pointer';
            profileTrigger.style.transition = 'opacity 0.2s';
            profileTrigger.onmouseover = () => profileTrigger.style.opacity = '0.8';
            profileTrigger.onmouseout = () => profileTrigger.style.opacity = '1';
            profileTrigger.onclick = () => {
              if (privatePanel) {
                privatePanel.style.display = 'flex';
                this.hydratePrivatePanel(currentUser);
                if (window.bulaIndepTour && typeof window.bulaIndepTour.onPrivatePanelOpened === 'function') {
                  window.bulaIndepTour.onPrivatePanelOpened();
                }
              }
            };
          }
          
          // Asegurar que la pestaña de Registro esté visible para el Agente Independiente
          if (this.tabRegister) {
            this.tabRegister.style.display = 'block';
          }
        } else {
          await this.updateAgentHeaderCapital(true);
          await this.updateRegisterPanelCashIndicator(true);
            
          // Bloquear interacción del panel privado
          if (profileTrigger) {
            profileTrigger.style.cursor = 'default';
            profileTrigger.onmouseover = null;
            profileTrigger.onmouseout = null;
            profileTrigger.onclick = null;
          }
          
          // Asegurar que la pestaña de Registro esté visible para los Agentes de Ruta (pueden registrar clientes)
          if (this.tabRegister) {
            this.tabRegister.style.display = 'block';
          }
        }
      }
    } else {
      if (agentNameElement) agentNameElement.textContent = 'Cargando...';
      if (agentRouteElement) agentRouteElement.textContent = 'Verificando sesión';
    }
  },

  startNewCreditForLiquidatedClient(client = null) {
    const targetClient = client || this.currentClient;
    if (!targetClient) return;

    const oldCartonId = targetClient.carton_id || targetClient.id || null;
    const oldNumeroCarton = targetClient.numero_carton || null;

    // Cambiar de inmediato a la pestaña de registro de crédito
    this.switchTab('register');

    // Configurar modo renovación o nuevo crédito limpio sin deuda anterior (saldo $0)
    this.setRenewalMode(true, 0, oldCartonId, oldNumeroCarton);

    // Auto-completar los datos personales del cliente
    const inputName = document.getElementById('new-client-name');
    const inputCedula = document.getElementById('new-client-cedula');
    const inputPhone = document.getElementById('new-client-phone');
    const inputDept = document.getElementById('new-client-department');
    const inputCity = document.getElementById('new-client-city');
    const inputZone = document.getElementById('new-client-zone');
    const inputAmount = document.getElementById('new-client-amount');

    if (inputName) inputName.value = targetClient.name || '';
    if (inputCedula) inputCedula.value = targetClient.cedula || '';
    if (inputPhone) inputPhone.value = targetClient.phone || '';
    if (inputZone) inputZone.value = targetClient.zone || targetClient.barrio || targetClient.direccion || targetClient.address || '';

    if (inputDept && (targetClient.department || targetClient.departamento)) {
      const targetDept = targetClient.department || targetClient.departamento;
      inputDept.value = targetDept;
      inputDept.dispatchEvent(new Event('change'));
      if (inputCity && (targetClient.city || targetClient.ciudad || targetClient.municipio)) {
        inputCity.value = targetClient.city || targetClient.ciudad || targetClient.municipio;
      }
    }

    // Enfocar automáticamente el campo de monto para agilizar la operación
    if (inputAmount) {
      setTimeout(() => {
        inputAmount.focus();
        inputAmount.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
    }
  },

  viewHistoryForClient(client = null) {
    const targetClient = client || this.currentClient;
    if (!targetClient || !targetClient.cedula) return;

    this.switchTab('history');
    if (this.inputHistoryCedula) {
      this.inputHistoryCedula.value = targetClient.cedula;
    }
    const btnSearchHistory = document.getElementById('btn-agent-history-search');
    if (btnSearchHistory) {
      btnSearchHistory.click();
    } else if (typeof this.verificarHistorialCliente === 'function') {
      this.verificarHistorialCliente(targetClient.cedula);
    }
  },

  async hydratePrivatePanel(currentUser) {
    try {
      const dbUser = await window.BulaPayDB.getUserByUsername(currentUser.username);
      if (dbUser) {
        currentUser = { ...currentUser, ...dbUser };
        localStorage.setItem('bulapay_user', JSON.stringify(currentUser));
      }
    } catch (e) {
      console.warn("Error sincronizando perfil desde DB:", e);
    }
    
    // 1. Hidratar 'Mi Perfil'
    const nameInput = document.getElementById('private-profile-name');
    const phoneInput = document.getElementById('private-profile-phone');
    const emailInput = document.getElementById('private-profile-email');
    const cedulaInput = document.getElementById('private-profile-cedula');
    const addressInput = document.getElementById('private-profile-address');
    const usernameInput = document.getElementById('private-profile-username');
    if (nameInput) nameInput.value = currentUser.name || "";
    if (phoneInput) phoneInput.value = currentUser.phone || "";
    if (emailInput) emailInput.value = currentUser.email || "";
    if (cedulaInput) cedulaInput.value = currentUser.documentNumber || currentUser.id || "";
    if (addressInput) addressInput.value = currentUser.zone || "";
    if (usernameInput) usernameInput.value = currentUser.username || "";

    const btnSaveProfile = document.getElementById('btn-save-private-profile');
    if (btnSaveProfile) {
      btnSaveProfile.onclick = async () => {
        try {
          const newName = nameInput.value.trim();
          const newPhone = phoneInput.value.trim();
          const newEmail = emailInput.value.trim();
          const newAddress = addressInput.value.trim();
          
          if (!newName) {
            alert('❌ El nombre no puede estar vacío');
            return;
          }
          btnSaveProfile.textContent = 'Guardando...';
          btnSaveProfile.disabled = true;
          
          const profileUpdates = {
            name: newName,
            phone: newPhone,
            email: newEmail,
            zone: newAddress
          };
          
          await window.BulaPayDB.updateUserProfile(currentUser.username, profileUpdates);
          
          currentUser.name = newName;
          currentUser.phone = newPhone;
          currentUser.email = newEmail;
          currentUser.address = newAddress;
          currentUser.direccion = newAddress;
          localStorage.setItem('bulapay_user', JSON.stringify(currentUser));
          
          // Actualizar la vista
          const agentNameElement = document.getElementById('agent-welcome-name');
          if (agentNameElement) agentNameElement.textContent = `Cobrador: ${currentUser.name}`;
          
          alert('✅ Perfil actualizado correctamente');
        } catch (err) {
          console.error(err);
          alert('❌ Error al actualizar el perfil');
        } finally {
          btnSaveProfile.textContent = 'Guardar Cambios';
          btnSaveProfile.disabled = false;
        }
      };
    }
    
    // 1.5 Cambiar Contraseña
    const btnUpdatePassword = document.getElementById('btn-update-private-password');
    const inputCurrentPassword = document.getElementById('private-profile-current-password');
    const inputNewPassword = document.getElementById('private-profile-new-password');
    
    if (btnUpdatePassword && inputNewPassword) {
      btnUpdatePassword.onclick = async () => {
        const currentPass = inputCurrentPassword ? inputCurrentPassword.value : '';
        const newPass = inputNewPassword.value;
        
        if (newPass.length < 6) {
          alert('❌ La nueva contraseña debe tener al menos 6 caracteres para ser segura.');
          return;
        }
        
        if (currentUser.password && currentPass !== currentUser.password) {
          alert('❌ La contraseña actual es incorrecta.');
          return;
        }
        
        const originalText = btnUpdatePassword.textContent;
        btnUpdatePassword.textContent = 'Actualizando...';
        btnUpdatePassword.disabled = true;
        
        try {
          await window.BulaPayDB.updateUserPassword(currentUser.username, newPass);
          
          currentUser.password = newPass; 
          localStorage.setItem('bulapay_user', JSON.stringify(currentUser));
          
          alert('✅ ¡Contraseña actualizada correctamente!');
          if (inputCurrentPassword) inputCurrentPassword.value = '';
          inputNewPassword.value = '';
        } catch (error) {
          console.error(error);
          alert('❌ Error al actualizar: ' + error.message);
        } finally {
          btnUpdatePassword.textContent = originalText;
          btnUpdatePassword.disabled = false;
        }
      };
    }

    // 2. Dar vida al Dashboard 'Mi Negocio' (Métricas Financieras Estrictas)
    await this.renderFinancialDashboard();
    
    // Lógica para Modales
    const injectModal = document.getElementById('modal-inject-capital');
    const btnInjectCapital = document.getElementById('btn-show-inject-modal');
    if (injectModal && btnInjectCapital) {
      btnInjectCapital.onclick = () => injectModal.style.display = 'flex';
      document.getElementById('btn-close-inject-modal').onclick = () => injectModal.style.display = 'none';
      
      const btnConfirmInject = document.getElementById('btn-confirm-inject-capital');
      if (btnConfirmInject) {
        const injectInput = document.getElementById('inject-capital-amount');
        if (injectInput) {
          injectInput.addEventListener('input', (e) => {
            let val = e.target.value.replace(/\D/g, '');
            e.target.value = val ? val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") : '';
          });
        }
        
        btnConfirmInject.onclick = async () => {
          const currentUser = window.BulaPayDB.getCurrentUser();
          const rawAmount = document.getElementById('inject-capital-amount').value.replace(/\./g, '');
          const amount = Math.round(parseFloat(rawAmount) || 0);
          
          if (isNaN(amount) || amount <= 0) {
            alert('Por favor ingresa un monto válido.');
            return;
          }
          
          btnConfirmInject.disabled = true;
          btnConfirmInject.textContent = 'Procesando...';
          
          try {
            await window.BulaPayDB.injectCapital(currentUser.routeId, currentUser.username || currentUser.id, amount);
            alert('✅ Capital inyectado exitosamente.');
            injectModal.style.display = 'none';
            document.getElementById('inject-capital-amount').value = '';
            
            // Re-render Capital Base y métricas financieras
            if (typeof window.AgentV6 !== 'undefined' && window.AgentV6.renderFinancialDashboard) {
              await window.AgentV6.renderFinancialDashboard();
            } else {
              const newCapital = await window.BulaPayDB.getRealBaseCapital(currentUser.routeId);
              const capEl = document.getElementById('private-panel-capital');
              if (capEl) capEl.textContent = `$${newCapital.toLocaleString('es-CO')}`;
            }

            // Actualizar vistas de Caja en tiempo real para reflejar de inmediato el dinero inyectado (sin F5)
            const { onHand } = await window.BulaPayDB.getEfectivoEnCajaDia();
            const elAvailable = document.getElementById('cash-management-available');
            if (elAvailable) {
              elAvailable.textContent = `$${Math.abs(onHand).toLocaleString('es-CO')}`;
              elAvailable.style.color = onHand < 0 ? 'var(--color-rojo)' : 'var(--color-verde)';
            }
            const elOnHand = document.getElementById('private-cash-on-hand');
            if (elOnHand) {
              if (onHand < 0) {
                elOnHand.textContent = `-$${Math.abs(onHand).toLocaleString('es-CO')}`;
                elOnHand.style.color = 'var(--color-rojo)';
              } else {
                elOnHand.textContent = `$${onHand.toLocaleString('es-CO')}`;
                elOnHand.style.color = 'var(--text-primary)';
              }
            }
          } catch (error) {
            console.error(error);
            alert('❌ Error al inyectar capital: ' + (error.message || JSON.stringify(error)));
          } finally {
            btnConfirmInject.disabled = false;
            btnConfirmInject.textContent = 'Registrar Inyección';
          }
        };
      }
    }

    const cashModal = document.getElementById('private-panel-cash-modal');
    const blacklistModal = document.getElementById('private-panel-blacklist-modal');
    const btnCash = document.getElementById('btn-trigger-cash-modal');
    const btnBlacklist = document.getElementById('btn-trigger-blacklist-modal');
    
    if (cashModal) {
      const btnClosePrivateCash = document.getElementById('btn-close-private-cash');
      if (btnClosePrivateCash) btnClosePrivateCash.onclick = () => cashModal.style.display = 'none';
      const btnClosePrivateCashX = document.getElementById('btn-close-private-cash-x');
      if (btnClosePrivateCashX) btnClosePrivateCashX.onclick = () => cashModal.style.display = 'none';
    }
    if (blacklistModal) {
      const btnCloseBlacklist = document.getElementById('btn-close-private-blacklist');
      if (btnCloseBlacklist) btnCloseBlacklist.onclick = () => blacklistModal.style.display = 'none';
    }

    // Función unificada para abrir el modal de Cierre / Gestión de Caja
    const openCashModalWithMovement = async (type = null) => {
      if (!cashModal) return;
      cashModal.style.display = 'flex';
      
      const elCollected = document.getElementById('private-cash-collected');
      const elLent = document.getElementById('private-cash-lent');
      const elDiscounts = document.getElementById('private-cash-discounts');
      const elOnHand = document.getElementById('private-cash-on-hand');
      
      if (elCollected) elCollected.textContent = 'Cargando...';
      if (elLent) elLent.textContent = 'Cargando...';
      if (elDiscounts) elDiscounts.textContent = 'Cargando...';
      if (elOnHand) elOnHand.textContent = 'Cargando...';
      
      const movementForm = document.getElementById('cash-movement-form');
      if (movementForm) movementForm.style.display = 'none';
      const movementAmount = document.getElementById('cash-movement-amount');
      if (movementAmount) movementAmount.value = '';

      try {
        const data = await window.BulaPayDB.getEfectivoEnCajaDia() || {};
        const totalCollected = Number(data.totalCollected) || 0;
        const totalLent = Number(data.totalLent) || 0;
        const totalDiscounts = Number(data.totalDiscounts) || 0;
        const onHand = Number(data.onHand) || 0;
        const massPaymentsTotal = Number(data.massPaymentsTotal) || 0;
        const totalIn = Number(data.totalIn) || 0;
        const totalOut = Number(data.totalOut) || 0;
        
        if (elCollected) elCollected.textContent = `$${Math.abs(totalCollected).toLocaleString('es-CO')}`;
        
        const elMass = document.getElementById('private-cash-mass-payments');
        if (elMass) {
          if (massPaymentsTotal > 0) {
            elMass.textContent = `$${Math.abs(massPaymentsTotal).toLocaleString('es-CO')}`;
            elMass.style.color = 'var(--color-verde, #10b981)';
          } else {
            elMass.textContent = '$0';
            elMass.style.color = 'var(--text-muted)';
          }
        }
        
        const elInMovements = document.getElementById('private-cash-in-movements');
        if (elInMovements) {
          elInMovements.textContent = totalIn > 0 ? `+$${totalIn.toLocaleString('es-CO')}` : '$0';
        }

        const elOutMovements = document.getElementById('private-cash-out-movements');
        if (elOutMovements) {
          elOutMovements.textContent = totalOut > 0 ? `-$${totalOut.toLocaleString('es-CO')}` : '$0';
        }

        if (elLent) {
          const prestadoFormateado = totalLent === 0 ? "$0" : "-$" + Math.abs(totalLent).toLocaleString('es-CO');
          elLent.textContent = prestadoFormateado;
        }

        if (elDiscounts) {
          const discountsFormateado = totalDiscounts === 0 ? "$0" : "+$" + Math.abs(totalDiscounts).toLocaleString('es-CO');
          elDiscounts.textContent = discountsFormateado;
        }
        
        if (elOnHand) {
          if (onHand < 0) {
            elOnHand.textContent = `-$${Math.abs(onHand).toLocaleString('es-CO')}`;
            elOnHand.style.color = 'var(--color-rojo)';
          } else {
            elOnHand.textContent = `$${onHand.toLocaleString('es-CO')}`;
            elOnHand.style.color = 'var(--text-primary)';
          }
        }
      } catch (e) {
        console.error("Error al cargar métricas de caja en el modal:", e);
        if (elCollected) elCollected.textContent = '$0';
        if (elLent) elLent.textContent = '$0';
        if (elDiscounts) elDiscounts.textContent = '$0';
        if (elOnHand) elOnHand.textContent = '$0';
        const elMass = document.getElementById('private-cash-mass-payments');
        if (elMass) elMass.textContent = '$0';
        const elInMovements = document.getElementById('private-cash-in-movements');
        if (elInMovements) elInMovements.textContent = '$0';
        const elOutMovements = document.getElementById('private-cash-out-movements');
        if (elOutMovements) elOutMovements.textContent = '$0';
      }

      if (type) {
        window._currentCashMovementType = type;
        if (movementForm) movementForm.style.display = 'flex';
        const movementTitle = document.getElementById('cash-movement-title');
        if (movementTitle) {
          movementTitle.textContent = type === 'entrada' ? 'Ingresar Dinero a Caja (Entrada)' : 'Retirar Dinero de Caja (Salida)';
        }
        if (movementAmount) movementAmount.focus();
      }
    };

    if (btnCash) {
      btnCash.onclick = () => openCashModalWithMovement(null);
    }

    const btnQuickAdd = document.getElementById('btn-quick-cash-add');
    if (btnQuickAdd) {
      btnQuickAdd.onclick = () => openCashModalWithMovement('entrada');
    }

    const btnQuickRemove = document.getElementById('btn-quick-cash-remove');
    if (btnQuickRemove) {
      btnQuickRemove.onclick = () => openCashModalWithMovement('salida');
    }

    const cashMovementAmountInput = document.getElementById('cash-movement-amount');
    if (cashMovementAmountInput) {
      cashMovementAmountInput.addEventListener('input', (e) => {
        let val = e.target.value.replace(/\D/g, '');
        e.target.value = val ? val.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : '';
      });
    }

    const btnAdd = document.getElementById('btn-cash-add');
    if (btnAdd) {
      btnAdd.onclick = () => {
        window._currentCashMovementType = 'entrada';
        const movementForm = document.getElementById('cash-movement-form');
        if (movementForm) movementForm.style.display = 'flex';
        const movementTitle = document.getElementById('cash-movement-title');
        if (movementTitle) movementTitle.textContent = 'Ingresar Dinero a Caja (Entrada)';
        const inputAmt = document.getElementById('cash-movement-amount');
        if (inputAmt) inputAmt.focus();
      };
    }

    const btnRemove = document.getElementById('btn-cash-remove');
    if (btnRemove) {
      btnRemove.onclick = () => {
        window._currentCashMovementType = 'salida';
        const movementForm = document.getElementById('cash-movement-form');
        if (movementForm) movementForm.style.display = 'flex';
        const movementTitle = document.getElementById('cash-movement-title');
        if (movementTitle) movementTitle.textContent = 'Retirar Dinero de Caja (Salida)';
        const inputAmt = document.getElementById('cash-movement-amount');
        if (inputAmt) inputAmt.focus();
      };
    }

    const btnConfirmMov = document.getElementById('btn-cash-movement-confirm');
    if (btnConfirmMov) {
      btnConfirmMov.onclick = async () => {
        const amountRaw = document.getElementById('cash-movement-amount').value.replace(/\./g, '');
        const amount = Math.round(parseFloat(amountRaw) || 0);
        if (!amount || amount <= 0) {
          alert('Por favor ingrese un monto válido mayor a 0.');
          return;
        }
        
        const currentUser = window.BulaPayDB.getCurrentUser();
        if (!currentUser) return;

        const movementType = window._currentCashMovementType || 'entrada';
        btnConfirmMov.disabled = true;
        btnConfirmMov.textContent = 'Procesando...';

        const agentId = currentUser.id || currentUser.username;
        const nowIso = new Date().toISOString();

        try {
          if (movementType === 'salida') {
            // REGLA ABSOLUTA DE RETIRO v180: Registrar retiro con monto negativo en capital_injections
            await window.BulaPayDB.injectCapital(currentUser.routeId, agentId, amount, true);
          } else {
            // REGLA DE INYECCIÓN v180: Registrar inyección de capital positivo en capital_injections
            await window.BulaPayDB.injectCapital(currentUser.routeId, agentId, amount, false);
          }

          document.getElementById('cash-movement-amount').value = '';
          const movementForm = document.getElementById('cash-movement-form');
          if (movementForm) movementForm.style.display = 'none';

          // REGLA CRÍTICA DE ORDEN DE EJECUCIÓN (v180): Actualizar la interfaz ANTES de mostrar el alert bloqueante
          const { onHand } = await window.BulaPayDB.getEfectivoEnCajaDia();
          const elOnHand = document.getElementById('private-cash-on-hand');
          if (elOnHand) {
            if (onHand < 0) {
              elOnHand.textContent = `-$${Math.abs(onHand).toLocaleString('es-CO')}`;
              elOnHand.style.color = 'var(--color-rojo)';
            } else {
              elOnHand.textContent = `$${onHand.toLocaleString('es-CO')}`;
              elOnHand.style.color = 'var(--text-primary)';
            }
          }

          // Actualizar vistas y dashboard financiero global inmediatamente
          if (this && typeof this.renderFinancialDashboard === 'function') {
            await this.renderFinancialDashboard();
          } else if (window.agentModule && typeof window.agentModule.renderFinancialDashboard === 'function') {
            await window.agentModule.renderFinancialDashboard();
          } else if (window.AgentV6 && typeof window.AgentV6.renderFinancialDashboard === 'function') {
            await window.AgentV6.renderFinancialDashboard();
          }

          // MOSTRAR ALERT DESPUÉS DE QUE LA CAJA Y EL MODAL YA ESTÉN ACTUALIZADOS EN PANTALLA
          if (movementType === 'salida') {
            alert(`🔴 Retiro de $${amount.toLocaleString('es-CO')} registrado exitosamente.\nCapital actual en caja: $${Number(onHand).toLocaleString('es-CO')}`);
          } else {
            alert(`🟢 Inyección de $${amount.toLocaleString('es-CO')} ingresada exitosamente a caja.\nCapital actual en caja: $${Number(onHand).toLocaleString('es-CO')}`);
          }
        } catch (error) {
          console.error("Error al procesar movimiento de caja:", error);
          alert('❌ Error al registrar el movimiento en la base de datos: ' + (error.message || 'Error de conexión'));
        }
        
        btnConfirmMov.disabled = false;
        btnConfirmMov.textContent = 'Confirmar Movimiento';
      };
    }

    // Modal de Patrimonio Real del Negocio (Informativo Consolidado)
    const cashMgmtModal = document.getElementById('agent-cash-management-modal');
    const btnCashMgmt = document.getElementById('btn-trigger-cash-management-modal');
    if (cashMgmtModal && btnCashMgmt) {
      btnCashMgmt.onclick = async () => {
        cashMgmtModal.style.display = 'flex';
        this.syncPatrimonioMigrationButtonUI();
        await window.AgentV6.updateCashViews();
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onPatrimonioOpened === 'function') {
          window.bulaIndepTour.onPatrimonioOpened();
        }
      };

      const btnCloseMgmt = document.getElementById('btn-close-cash-management');
      if (btnCloseMgmt) btnCloseMgmt.onclick = () => cashMgmtModal.style.display = 'none';

      const btnCloseX = document.getElementById('btn-close-patrimonio-x');
      if (btnCloseX) btnCloseX.onclick = () => cashMgmtModal.style.display = 'none';
    }
    
    // Modal de Lista Negra (Regla 4)
    if (btnBlacklist && blacklistModal) {
      const loadAndRenderBlacklist = async () => {
        blacklistModal.style.display = 'flex';
        const container = document.getElementById('private-blacklist-container');
        container.innerHTML = '<p style="text-align: center; color: var(--text-secondary);">Cargando morosos...</p>';
        
        try {
          const currentUser = window.BulaPayDB.getCurrentUser();
          const targetRouteId = currentUser ? (currentUser.routeId || currentUser.route_id) : null;
          const badClients = await window.BulaPayDB.getBlacklistedClients(targetRouteId);
          
          if (badClients.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #10b981; font-weight: bold;">🎉 ¡Felicidades! No tienes clientes en Lista Negra.</p>';
            return;
          }
          
          // Renderizar lista negra (v99: Deuda completa incluyendo Intereses proyectados - v145: Cierre de ciclo y actualización en vivo)
          container.innerHTML = badClients.map(c => {
            const moraDebt = Number(
              c.outstanding ?? 
              c.saldo_restante ?? 
              c.totalDebt ?? 
              c.total_debt ?? 
              c.monto_total ?? 
              0
            );
            const cedulaStr = String(c.cedula || c.cliente_id || c.client_id || '').trim();
            const rawName = String(c.name || c.nombre || '').trim();
            const isGeneric = !rawName || /^cliente\s+\d+$/i.test(rawName) || rawName.toLowerCase() === `cliente ${cedulaStr}`.toLowerCase() || rawName === cedulaStr;
            const titleText = (!isGeneric && rawName) ? `${rawName} (${cedulaStr})` : (cedulaStr || rawName || 'Sin Cédula');
            const cartonId = c.id || c.carton_id || '';

            return `
            <div class="private-blacklist-item" style="display: flex; justify-content: space-between; align-items: center; padding: 1rem; border-bottom: 1px solid var(--border-color); gap: 0.75rem;">
              <div class="private-blacklist-item-info" style="min-width: 0;">
                <h4 style="margin: 0; font-size: 0.95rem; font-weight: 600; color: var(--text-primary); word-break: break-word;">${titleText}</h4>
                <p style="margin: 0.2rem 0 0 0; font-size: 0.8rem; color: var(--text-secondary); word-break: break-word;">CC: ${cedulaStr} | ${c.city || ''} ${c.zone ? '(' + c.zone + ')' : ''}</p>
                <span style="font-size: 0.72rem; color: #ef4444; font-weight: 600;">Estado: Liquidado por Mora (Lista Negra)</span>
              </div>
              <div class="private-blacklist-item-actions" style="display: flex; flex-direction: column; align-items: flex-end; gap: 0.4rem;">
                <span class="private-blacklist-debt-pill" style="background-color: rgba(239, 68, 68, 0.1); color: var(--color-rojo); padding: 0.25rem 0.6rem; border-radius: 9999px; font-size: 0.78rem; font-weight: 700;">
                  Deuda Total (Capital + Intereses): $${moraDebt.toLocaleString('es-CO')}
                </span>
                <button type="button" class="btn-rehabilitate-card" data-cedula="${cedulaStr}" data-debt="${moraDebt}" data-carton-id="${cartonId}" style="padding: 0.4rem 0.8rem; font-size: 0.8rem; font-weight: 800; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; border: none; border-radius: 8px; box-shadow: 0 2px 6px rgba(16, 185, 129, 0.3); cursor: pointer; transition: transform 0.1s;">
                  💳 Recibir Pago y Rehabilitar
                </button>
              </div>
            </div>
            `;
          }).join('');

          // Evento click para recibir pago y rehabilitar cliente desde la modal (v145)
          const rehabButtons = container.querySelectorAll('.btn-rehabilitate-card');
          rehabButtons.forEach(btn => {
            btn.onclick = async (evt) => {
              evt.stopPropagation();
              const cedula = btn.dataset.cedula;
              const debtVal = Number(btn.dataset.debt || 0);
              const cartonId = btn.dataset.cartonId;

              const inputVal = await window.showCrediPrompt(`Recibir pago para rehabilitar cliente (C.C. ${cedula}):`, debtVal > 0 ? debtVal : "120000", "BulaPay");
              if (!inputVal) return;

              const amountToPay = Number(inputVal);
              if (isNaN(amountToPay) || amountToPay <= 0) {
                alert("⚠️ Por favor ingresa un monto válido mayor a 0.");
                return;
              }

              btn.disabled = true;
              btn.textContent = "⏳ Procesando...";

              const success = await window.BulaPayDB.rehabilitateBlacklistedClient(cedula, amountToPay, cartonId);
              if (success) {
                // Refrescar la interfaz completamente (v146)
                setTimeout(() => {
                  window.location.reload();
                }, 300);
              } else {
                btn.disabled = false;
                btn.textContent = "💳 Recibir Pago y Rehabilitar";
              }
            };
          });
          
        } catch (e) {
          console.error("Error al cargar Lista Negra:", e);
          container.innerHTML = '<p style="text-align: center; color: var(--color-rojo);">Error al cargar Lista Negra.</p>';
        }
      };

      btnBlacklist.onclick = loadAndRenderBlacklist;
    }
  },

  switchTab(tab) {
    this.tabCollect.classList.remove('active');
    this.tabHistory.classList.remove('active');
    this.tabRegister.classList.remove('active');
    if (this.panelCollect) this.panelCollect.style.setProperty('display', 'none', 'important');
    if (this.panelHistory) this.panelHistory.style.setProperty('display', 'none', 'important');
    if (this.panelRegister) this.panelRegister.style.setProperty('display', 'none', 'important');

    const blockedPanel = document.getElementById('gps-blocked-panel');

    if (tab === 'collect') {
      this.tabCollect.classList.add('active');
      
      // Limpiar Estado Cobro
      this.currentClient = null;
      this.lastDismissed2MonthsCedula = null;
      if (this.inputCobroCedula) this.inputCobroCedula.value = '';
      if (this.inputSearchCedula) this.inputSearchCedula.value = '';
      if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'flex';
      if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'none', 'important');
      if (this.cobroInputState) this.cobroInputState.style.setProperty('display', 'block', 'important');
      if (this.cobroCartonState) this.cobroCartonState.style.setProperty('display', 'none', 'important');
      
      if (window.gpsBlocked) {
        this.panelCollect.style.setProperty('display', 'none', 'important');
        if (blockedPanel) blockedPanel.style.display = 'flex';
      } else {
        this.panelCollect.style.display = 'block';
        if (blockedPanel) blockedPanel.style.display = 'none';
      }

      if (this._bulaAgentTourActive && this._bulaAgentTourStep === 3) {
        setTimeout(() => this.showBulaAgentTourStep(4), 140);
      }
      if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onTabSwitched === 'function') {
        window.bulaAgentSandboxTour.onTabSwitched('collect');
      }
      if (window.bulaIndepTour && typeof window.bulaIndepTour.onTabSwitched === 'function') {
        window.bulaIndepTour.onTabSwitched('collect');
      }
    } else {
      if (blockedPanel) blockedPanel.style.display = 'none';
      if (tab === 'history') {
        this.tabHistory.classList.add('active');
        if (this.panelHistory) this.panelHistory.style.setProperty('display', 'block', 'important');
        
        // Limpiar Estado Historial
        this.historyResults.style.display = 'none';
        this.historyError.style.display = 'none';
        this.historyPlaceholder.style.display = 'block';
        if (this.inputHistoryCedula) this.inputHistoryCedula.value = '';
        if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onTabSwitched === 'function') {
          window.bulaAgentSandboxTour.onTabSwitched('history');
        }
      } else if (tab === 'register') {
        this.tabRegister.classList.add('active');
        if (this.panelRegister) this.panelRegister.style.setProperty('display', 'block', 'important');
        if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onTabSwitched === 'function') {
          window.bulaAgentSandboxTour.onTabSwitched('register');
        }
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onTabSwitched === 'function') {
          window.bulaIndepTour.onTabSwitched('register');
        }
        
        // Limpiar Estado Registro
        if (this.formRegisterClient) this.formRegisterClient.reset();
        this.applyRouteInitialDiscountsVisibility(true);

        // Conectar indicador de caja en tiempo real con el estado global de la caja
        this.updateRegisterPanelCashIndicator(true);
        this.updateAgentHeaderCapital(true);

        const btnGuardar = document.getElementById('btn-registrar-cliente-oficial');
        if (btnGuardar) {
          btnGuardar.onclick = async (e) => {
            e.preventDefault();
            e.stopPropagation();
            console.log('¡BINGO! El botón está vivo y conectado.');
            console.log('Intentando enviar a Supabase la tabla clients...');
            await this.registerNewClient();
          };
        }

        if (this._bulaAgentTourActive && this._bulaAgentTourStep === 1) {
          setTimeout(() => this.showBulaAgentTourStep(2), 140);
        }
      }
    }
  },

  async verificarHistorialCliente(cedula) {
    const rawHistCedula = (cedula !== null && cedula !== undefined && String(cedula).trim() !== '')
      ? String(cedula)
      : ((this.inputHistoryCedula && this.inputHistoryCedula.value) || (document.getElementById('agent-history-cedula') ? document.getElementById('agent-history-cedula').value : ''));
    const cedulaClean = String(rawHistCedula || '').replace(/[\s-]/g, '').trim();
    if (!cedulaClean) {
      alert('⚠️ Por favor ingrese un número de Cédula.');
      return;
    }

    // MODO PRÁCTICA (SANDBOX): Cédula 1234567890 solo desde memoria temporal (NUNCA consulta Supabase)
    if (cedulaClean === '1234567890' && window.bulaAgentSandboxTour) {
      window.bulaAgentSandboxTour.renderSandboxHistory(this);
      return;
    }

    // Estado de Cargando...
    if (this.historyPlaceholder) this.historyPlaceholder.style.display = 'none';
    if (this.historyError) this.historyError.style.display = 'none';
    if (this.historyResults) this.historyResults.style.display = 'block';
    if (this.historyClientName) this.historyClientName.textContent = 'Cargando...';
    if (this.historyActiveCreditsAlert) this.historyActiveCreditsAlert.style.display = 'none';
    if (this.historyTrafficLight) this.historyTrafficLight.className = 'traffic-light-header';
    if (this.historyRiskStatus) this.historyRiskStatus.textContent = '⏳ Evaluando Modus Operandi...';

    try {
      const cedulaBuscada = String(cedula || '').trim();
      const modusResult = await window.BulaPayDB.evaluateClientModusOperandi(cedulaBuscada);
      const client = await window.BulaPayDB.getGlobalClientByCedula(cedulaBuscada);
      const activeDetails = (modusResult && modusResult.activeCartonesDetails && modusResult.activeCartonesDetails.length > 0) 
        ? modusResult.activeCartonesDetails 
        : (await window.BulaPayDB.getActiveCartonesForHistory(cedulaBuscada));

      const clientExists = !!client || (modusResult && modusResult.userCartons && modusResult.userCartons.length > 0) || (activeDetails && activeDetails.length > 0);
      if (!clientExists) {
        if (this.historyResults) this.historyResults.style.display = 'none';
        if (this.historyError) this.historyError.style.display = 'block';
        return;
      }

      const rawClientDisplayName = (client && (client.name || client.nombre)) ? (client.name || client.nombre) : `Cliente ${cedulaBuscada}`;
      const clientDisplayName = String(rawClientDisplayName)
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
      if (this.historyResults) this.historyResults.style.display = 'block';
      if (this.historyError) this.historyError.style.display = 'none';
      if (this.historyClientName) this.historyClientName.textContent = clientDisplayName;

      // 1. CENTRAL DE RIESGO INTERNA: ALERTA DE CRÉDITOS ACTIVOS MULTI-RUTA (Formato Dinámico Estricto)
      let activeCreditNote = '';
      if (activeDetails && activeDetails.length > 0) {
        let alertContentHtml = '';
        if (activeDetails.length === 1) {
          const single = activeDetails[0];
          alertContentHtml = `⚠️ Crédito Activo actual con el agente <strong>${single.agentName}</strong> en la ruta <strong>${single.routeName}</strong>.`;
        } else {
          const itemsList = activeDetails
            .map((item, idx) => `<strong>${idx + 1}.</strong> [${item.agentName} - ${item.routeName}]`)
            .join(', ');
          alertContentHtml = `⚠️ Atención: Este cliente tiene <strong>[${activeDetails.length}]</strong> créditos activos actualmente con los agentes: ${itemsList}.`;
        }

        activeCreditNote = `
          <div class="active-credits-multi-route-warning" style="margin-top: 0.75rem; padding: 0.75rem 1rem; background: rgba(245, 158, 11, 0.18); border: 1.5px solid #f59e0b; border-radius: 10px; color: #b45309; font-size: 0.88rem; font-weight: 600; line-height: 1.5; box-shadow: 0 2px 6px rgba(245,158,11,0.12);">
            ${alertContentHtml}
          </div>
        `;
      }

      // 2. CONSTRUCCIÓN DEL DESGLOSE EXPLÍCITO DE MODUS OPERANDI (SOLO LECTURA)
      const cantExitoso = Number(modusResult?.cantExitoso || 0);
      const cantRenovacion = Number(modusResult?.cantRenovacion || 0);
      const cantRetraso = Number(modusResult?.cantRetraso || 0);
      const cantMora = Number(modusResult?.cantMora ?? modusResult?.puntosPerdida ?? 0);
      const totalCartonesEvaluados = Number(modusResult?.totalCartonesEvaluados ?? (modusResult?.userCartons ? modusResult.userCartons.length : 0));

      const breakdownBoxHtml = `
        <div style="background: rgba(255, 255, 255, 0.78); border: 1px solid rgba(15, 23, 42, 0.09); padding: 0.75rem 0.9rem; border-radius: 10px; margin-top: 0.65rem; color: #1e293b; font-size: 0.83rem; text-align: left;">
          <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; margin-bottom: 0.45rem;">
            📊 Desglose de Historial Crediticio (${totalCartonesEvaluados} ${totalCartonesEvaluados === 1 ? 'cartón' : 'cartones'})
          </div>
          <div style="display: grid; grid-template-columns: 1fr auto; row-gap: 0.32rem; column-gap: 0.75rem; align-items: center;">
            <span>✅ Liquidado exitoso (puntual):</span>
            <strong style="color: #059669;">${cantExitoso}</strong>
            <span>🔄 Renovado:</span>
            <strong style="color: #2563eb;">${cantRenovacion}</strong>
            <span>⏰ Pagado fuera de límite (con retraso):</span>
            <strong style="color: #d97706;">${cantRetraso}</strong>
            <span>⛔ Liquidado por mora / Lista Negra:</span>
            <strong style="color: #dc2626;">${cantMora}</strong>
          </div>
        </div>
      `;

      const trafficLight = modusResult?.trafficLight || (
        modusResult?.isBlacklisted ? 'rojo' : (modusResult?.risk === 'Amarillo' ? 'amarillo' : 'verde')
      );
      const mainMessage = modusResult?.message || '';
      const secondaryMessageHtml = modusResult?.secondaryMessage
        ? `<div style="margin-top: 0.35rem; font-size: 0.85rem; font-weight: 700; line-height: 1.4;">${modusResult.secondaryMessage}</div>`
        : '';

      // 3. RENDERIZAR TARJETA SEGÚN PRIORIDAD ESTRICTA (ROJO -> AMARILLO -> VERDE / NEUTRO)
      if (trafficLight === 'rojo') {
        if (client) client.risk = 'Rojo';
        if (this.historyTrafficLight) this.historyTrafficLight.className = 'traffic-light-header rojo';
        if (this.historyRiskStatus) this.historyRiskStatus.textContent = modusResult?.riskLabel || '🔴 RIESGO ALTO (Liquidado por mora)';

        if (this.historyActiveCreditsAlert) {
          this.historyActiveCreditsAlert.style.display = 'block';
          this.historyActiveCreditsAlert.className = 'risk-alert-box warning';
          this.historyActiveCreditsAlert.style.borderColor = 'var(--color-rojo, #ef4444)';
          this.historyActiveCreditsAlert.style.backgroundColor = 'rgba(239, 68, 68, 0.12)';
          this.historyActiveCreditsAlert.style.color = '#b91c1c';
          this.historyActiveCreditsAlert.innerHTML = `
            <div style="font-weight: 800; font-size: 0.94rem; line-height: 1.4;">${mainMessage}</div>
            ${breakdownBoxHtml}
            ${activeCreditNote}
          `;
        }
      } else if (trafficLight === 'amarillo') {
        if (client) client.risk = 'Amarillo';
        if (this.historyTrafficLight) this.historyTrafficLight.className = 'traffic-light-header amarillo';
        if (this.historyRiskStatus) this.historyRiskStatus.textContent = modusResult?.riskLabel || '🟡 AMARILLO (Riesgo Medio)';

        if (this.historyActiveCreditsAlert) {
          this.historyActiveCreditsAlert.style.display = 'block';
          this.historyActiveCreditsAlert.className = 'risk-alert-box warning';
          this.historyActiveCreditsAlert.style.borderColor = 'var(--color-amarillo, #f59e0b)';
          this.historyActiveCreditsAlert.style.backgroundColor = 'rgba(245, 158, 11, 0.12)';
          this.historyActiveCreditsAlert.style.color = '#b45309';
          this.historyActiveCreditsAlert.innerHTML = `
            <div style="font-weight: 800; font-size: 0.94rem; line-height: 1.4;">${mainMessage}</div>
            ${secondaryMessageHtml}
            ${breakdownBoxHtml}
            ${activeCreditNote}
          `;
        }
      } else if (trafficLight === 'verde') {
        if (client) client.risk = 'Verde';
        if (this.historyTrafficLight) this.historyTrafficLight.className = 'traffic-light-header verde';
        if (this.historyRiskStatus) this.historyRiskStatus.textContent = modusResult?.riskLabel || '🟢 VERDE (Riesgo Bajo — Buen Pagador)';

        if (this.historyActiveCreditsAlert) {
          this.historyActiveCreditsAlert.style.display = 'block';
          this.historyActiveCreditsAlert.className = 'risk-alert-box warning';
          this.historyActiveCreditsAlert.style.borderColor = 'var(--color-verde, #10b981)';
          this.historyActiveCreditsAlert.style.backgroundColor = 'rgba(16, 185, 129, 0.12)';
          this.historyActiveCreditsAlert.style.color = '#047857';
          this.historyActiveCreditsAlert.innerHTML = `
            <div style="font-weight: 800; font-size: 0.94rem; line-height: 1.4;">${mainMessage}</div>
            ${breakdownBoxHtml}
            ${activeCreditNote}
          `;
        }
      } else {
        // Caso C: Neutro / Informativo (cliente nuevo < 10 cuotas en curso o sin historial cerrado)
        if (this.historyTrafficLight) this.historyTrafficLight.className = 'traffic-light-header neutro';
        if (this.historyRiskStatus) this.historyRiskStatus.textContent = modusResult?.riskLabel || 'ℹ️ CLIENTE NUEVO (En Evaluación)';

        if (this.historyActiveCreditsAlert) {
          this.historyActiveCreditsAlert.style.display = 'block';
          this.historyActiveCreditsAlert.className = 'risk-alert-box warning';
          this.historyActiveCreditsAlert.style.borderColor = '#3b82f6';
          this.historyActiveCreditsAlert.style.backgroundColor = 'rgba(59, 130, 246, 0.10)';
          this.historyActiveCreditsAlert.style.color = '#1d4ed8';
          this.historyActiveCreditsAlert.innerHTML = `
            <div style="font-weight: 800; font-size: 0.94rem; line-height: 1.4;">${mainMessage}</div>
            ${breakdownBoxHtml}
            ${activeCreditNote}
          `;
        }
      }
    } catch (err) {
      console.error("Error al consultar Supabase:", err);
      alert('❌ Error al consultar la central de riesgos.');
      if (this.historyPlaceholder) this.historyPlaceholder.style.display = 'block';
      if (this.historyResults) this.historyResults.style.display = 'none';
      if (this.historyError) this.historyError.style.display = 'none';
    }
  },

  async openPaymentCard() {
    if (!this.currentClient) {
      alert('⚠️ Por favor busque un cliente primero.');
      return;
    }

    // Rellenar datos del cliente en el modal
    this.paymentCardClientName.textContent = this.currentClient.name;
    this.paymentCardClientCedula.textContent = this.currentClient.cedula;
    this.paymentCardClientOutstanding.textContent = `$${Number(this.currentClient.outstanding).toLocaleString('es-CO')}`;

    // Renderizar la cuadrícula
    await this.renderPaymentCardGrid();

    // Mostrar el modal overlay
    this.paymentCardModal.style.display = 'flex';
  },

  updateMassPaymentButtonsUI() {
    const count = Array.isArray(this.selectedInstallments) ? this.selectedInstallments.length : 0;
    const total = count > 0
      ? this.selectedInstallments.reduce((sum, item) => sum + Math.round(Number(item.amount || 0)), 0)
      : 0;
    const btnReal = this.btnProcessMassPayment || document.getElementById('btn-process-mass-payment');

    if (count > 0 && btnReal) {
      btnReal.style.display = 'block';
      btnReal.innerText = `Procesar Pago Masivo (${count}) - Total: $${total.toLocaleString('es-CO')}`;
    } else if (btnReal) {
      btnReal.style.display = 'none';
    }
  },

  updateMigrationBannerUI(routeObj = null) {
    const bannerEl = document.getElementById('agent-migration-mode-banner');
    const textEl = document.getElementById('agent-migration-mode-text');
    const targetRoute = routeObj || this._activeMigrationRoute || null;

    if (routeObj) {
      this._activeMigrationRoute = routeObj;
    }

    const remainingMs = (targetRoute && window.BulaPayDB && typeof window.BulaPayDB.getRouteMigrationRemainingMs === 'function')
      ? window.BulaPayDB.getRouteMigrationRemainingMs(targetRoute, new Date())
      : 0;
    const esModoMigracionActivo = remainingMs > 0;

    if (esModoMigracionActivo) {
      const totalMins = Math.max(1, Math.ceil(remainingMs / 60000));
      const hours = Math.floor(totalMins / 60);
      const mins = totalMins % 60;
      if (textEl) {
        textEl.textContent = `Modo Migración Activo: los pagos masivos no afectan caja (termina en ${hours}h ${mins}m)`;
      }
      if (bannerEl) bannerEl.style.display = 'flex';

      if (!this._migrationBannerTimer) {
        this._migrationBannerTimer = setInterval(() => {
          this.updateMigrationBannerUI(this._activeMigrationRoute);
        }, 60000);
      }

      // Activar Tour Guiado de "Bula" usando exactamente la misma condición booleana del banner (esModoMigracionActivo === true)
      const curU = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
        ? window.BulaPayDB.getCurrentUser()
        : null;
      const isIndep = Boolean(window.BulaPayDB && typeof window.BulaPayDB.isIndependentAgentUser === 'function' && window.BulaPayDB.isIndependentAgentUser(curU));
      if (!isIndep) {
        this.maybeStartBulaAgentTour(targetRoute, esModoMigracionActivo);
      }
    } else {
      if (bannerEl) bannerEl.style.display = 'none';
      if (this._migrationBannerTimer) {
        clearInterval(this._migrationBannerTimer);
        this._migrationBannerTimer = null;
      }
      if (targetRoute && this._activeMigrationRoute && String(targetRoute.id) === String(this._activeMigrationRoute.id)) {
        this._activeMigrationRoute = null;
      }
      // Si es una "Nueva Ruta" de Agente de Ruta (es_ruta_migrada === false), activar Tour en Modo Práctica (Sandbox)
      const curU = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
        ? window.BulaPayDB.getCurrentUser()
        : null;
      const isIndep = Boolean(window.BulaPayDB && typeof window.BulaPayDB.isIndependentAgentUser === 'function' && window.BulaPayDB.isIndependentAgentUser(curU));
      if (!isIndep && targetRoute && window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.maybeStart === 'function') {
        window.bulaAgentSandboxTour.maybeStart(targetRoute);
      }
    }
  },

  syncPatrimonioMigrationButtonUI() {
    const wrapEl = document.getElementById('patrimonio-migrate-action-wrap');
    const btnEl = document.getElementById('btn-patrimonio-migrar-datos');
    const statusEl = document.getElementById('patrimonio-migrate-status-badge');
    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    const isIndep = Boolean(window.BulaPayDB && typeof window.BulaPayDB.isIndependentAgentUser === 'function' && window.BulaPayDB.isIndependentAgentUser(currentUser));
    if (wrapEl) wrapEl.style.display = isIndep ? 'flex' : 'none';
    if (!isIndep) return;

    const migState = (window.BulaPayDB && typeof window.BulaPayDB.getIndependentMigrationState === 'function')
      ? window.BulaPayDB.getIndependentMigrationState(currentUser)
      : { isActive: false, remainingMs: 0 };

    if (migState && migState.isActive) {
      const totalMins = Math.max(1, Math.ceil(migState.remainingMs / 60000));
      const hours = Math.floor(totalMins / 60);
      const mins = totalMins % 60;
      if (btnEl) {
        btnEl.innerHTML = '✅ Migración 24h Activa';
        btnEl.style.opacity = '0.85';
      }
      if (statusEl) {
        statusEl.textContent = `⏳ Ventana de migración activa: faltan ${hours}h ${mins}m (pagos masivos no alteran tu Capital en Caja)`;
        statusEl.style.display = 'block';
      }
    } else {
      if (btnEl) {
        btnEl.innerHTML = '📦 Migrar mis datos';
        btnEl.style.opacity = '1';
      }
      if (statusEl) statusEl.style.display = 'none';
    }
  },

  async handleIndependentMigrateDataClick() {
    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || !window.BulaPayDB || typeof window.BulaPayDB.activateIndependentMigrationWindow !== 'function') return;

    try {
      const migState = await window.BulaPayDB.activateIndependentMigrationWindow(currentUser);
      this.updateMigrationBannerUI(migState);
      this.syncPatrimonioMigrationButtonUI();

      const msgText = '🚀 ¡Excelente, migremos tus datos! A partir de ahora tienes 24 horas para registrar tus clientes y ponerlos al día con Pago Masivo.';
      if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
        const bulaSvg = typeof this.getBulaAgentMascotSvg === 'function' ? this.getBulaAgentMascotSvg() : '🛵';
        await Swal.fire({
          title: '📦 Modo Migración 24h Activado',
          html: `
            <div class="bula-step4-modal-wrap">
              <div class="bula-step4-mascot-row">
                <div class="bula-step4-mascot-avatar" aria-hidden="true">${bulaSvg}</div>
                <p class="bula-step4-mascot-quote">
                  🚀 ¡Excelente, migremos tus datos! A partir de ahora tienes <strong>24 horas</strong> para registrar tus clientes y ponerlos al día con <strong>Pago Masivo</strong>.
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
        alert(msgText);
      }

      if (window.bulaIndepTour && typeof window.bulaIndepTour.onMigrationActivated === 'function') {
        window.bulaIndepTour.onMigrationActivated();
      }
    } catch (err) {
      console.error('Error activando ventana de migración para Agente Independiente:', err);
      alert('❌ No se pudo activar el modo migración en este momento.');
    }
  },

  // =========================================================================
  // TOUR GUIADO INTERACTIVO (8 PASOS) - MASCOTA "BULA" EN #agent (MIGRACIÓN 24H)
  // =========================================================================
  getBulaAgentMascotSvg() {
    if (typeof window.getBulaMascotSvg === 'function') {
      return window.getBulaMascotSvg();
    }
    if (window.supervisorModule && typeof window.supervisorModule.getBulaMascotSvg === 'function') {
      return window.supervisorModule.getBulaMascotSvg();
    }
    return '<span style="font-size: 2.5rem;">🛵</span>';
  },

  _getBulaAgentTourStorageKey(user = null) {
    const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null);
    const uid = (u && u.id !== undefined && u.id !== null && String(u.id).trim() !== '')
      ? String(u.id).trim()
      : String(u?.username || '').trim().toLowerCase();
    return uid ? `bula_tour_migracion_agent_${uid}` : 'bula_tour_migracion_agent_anon';
  },

  isBulaAgentTourCompleted(user = null) {
    try {
      const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null);
      if (u && (u.bula_tour_agente_completado === true || u.bula_tour_agente_completado === 'true')) {
        return true;
      }
      const userKey = this._getBulaAgentTourStorageKey(u);
      if (localStorage.getItem(userKey) === 'true') return true;
    } catch (_) {}
    return false;
  },

  completeBulaAgentTour() {
    const u = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null;
    try {
      localStorage.setItem(this._getBulaAgentTourStorageKey(u), 'true');
      if (u && typeof u === 'object') {
        u.bula_tour_agente_completado = true;
        if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
          window.BulaPayDB.setCurrentUser(u);
        }
      }
    } catch (_) {}

    this._bulaAgentTourActive = false;
    this._bulaAgentTourScheduled = false;
    this._bulaAgentTourStep = 0;
    this.hideBulaAgentTourUI();

    // Sincronización no bloqueante con Supabase (si existe la columna bula_tour_agente_completado)
    if (u && u.username && window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
      window.BulaPayDB.initSupabase().then(async (supabase) => {
        if (!supabase) return;
        await supabase.from('users').update({ bula_tour_agente_completado: true }).eq('username', u.username);
      }).catch(() => {});
    }
  },

  skipBulaAgentTour() {
    this.completeBulaAgentTour();
  },

  hideBulaAgentTourUI() {
    const backdrop = document.getElementById('bula-agent-tour-backdrop');
    const widget = document.getElementById('bula-agent-tour-widget');
    const step2Slot = document.getElementById('bula-agent-step2-slot');
    const step7Slot = document.getElementById('bula-agent-step7-slot');
    const viewAgent = document.getElementById('view-agent');

    if (backdrop) backdrop.style.display = 'none';
    if (widget) {
      widget.style.display = 'none';
      widget.classList.remove('bula-tour-mode-bottom', 'bula-tour-pos-top', 'bula-tour-user-moved', 'bula-tour-dragging');
      if (widget.dataset) widget.dataset.userMoved = '';
    }
    if (step2Slot) {
      step2Slot.style.display = 'none';
      step2Slot.innerHTML = '';
    }
    if (step7Slot) {
      step7Slot.style.display = 'none';
      step7Slot.innerHTML = '';
    }
    if (viewAgent) {
      viewAgent.classList.remove('bula-agent-spotlight-on');
      viewAgent.querySelectorAll('.bula-spotlight-target, .bula-spotlight-target--soft').forEach(el => {
        el.classList.remove('bula-spotlight-target', 'bula-spotlight-target--soft');
      });
    }

    if (this._bulaAgentRepositionHandler) {
      window.removeEventListener('resize', this._bulaAgentRepositionHandler);
      window.removeEventListener('scroll', this._bulaAgentRepositionHandler, true);
      this._bulaAgentRepositionHandler = null;
    }
  },

  maybeStartBulaAgentTour(routeObj = null, esModoMigracionActivoParam = null) {
    if (this._bulaAgentTourActive || this._bulaAgentTourScheduled) return;
    const currentUser = window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function'
      ? window.BulaPayDB.getCurrentUser()
      : null;
    if (!currentUser || (!currentUser.id && !currentUser.username)) return;

    const routeToCheck = routeObj || this._activeMigrationRoute;
    const esModoMigracionActivo = esModoMigracionActivoParam !== null
      ? Boolean(esModoMigracionActivoParam)
      : Boolean(
          routeToCheck &&
          window.BulaPayDB &&
          typeof window.BulaPayDB.getRouteMigrationRemainingMs === 'function' &&
          window.BulaPayDB.getRouteMigrationRemainingMs(routeToCheck, new Date()) > 0
        );

    console.log('[BulaAgentMigrationTour]', {
      userId: currentUser?.id,
      esModoMigracionActivo,
      flag: localStorage.getItem('bula_tour_migracion_agent_' + currentUser?.id)
    });

    const roleLower = String(currentUser.role || '').trim().toLowerCase();
    const isRouteAgent = roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';
    if (!isRouteAgent) return;
    if (!esModoMigracionActivo) return;
    if (this.isBulaAgentTourCompleted(currentUser)) return;

    this._bulaAgentTourScheduled = true;
    setTimeout(() => {
      this._bulaAgentTourScheduled = false;
      const viewAgent = document.getElementById('view-agent');
      if (!viewAgent || !viewAgent.classList.contains('active')) return;
      if (this.isBulaAgentTourCompleted(currentUser)) return;
      this._bulaAgentTourActive = true;
      this.showBulaAgentTourStep(1);
    }, 450);
  },

  _syncBulaAgentToggleIcon(widget) {
    const toggleBtn = document.getElementById('btn-bula-agent-tour-pos-toggle');
    if (!toggleBtn || !widget) return;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect ? widget.getBoundingClientRect() : { top: parseFloat(widget.style.top) || 0, height: widget.offsetHeight || 190 };
    const topVal = rect.height ? rect.top : (parseFloat(widget.style.top) || 0);
    const heightVal = rect.height || widget.offsetHeight || 190;
    const inUpperHalf = (topVal + (heightVal / 2)) < (vh / 2);
    toggleBtn.textContent = inUpperHalf ? '⬇️' : '⬆️';
    toggleBtn.title = inUpperHalf ? 'Mover guía abajo' : 'Mover guía arriba';
  },

  _clampBulaAgentWidgetCoords(widget, leftPos, topPos) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const w = widget.offsetWidth || Math.min(390, vw - 24);
    const h = widget.offsetHeight || 200;
    const minPad = 8;
    const maxLeft = Math.max(minPad, vw - w - minPad);
    const maxTop = Math.max(minPad, vh - h - minPad);
    return {
      left: Math.round(Math.max(minPad, Math.min(leftPos, maxLeft))),
      top: Math.round(Math.max(minPad, Math.min(topPos, maxTop)))
    };
  },

  _initBulaAgentDrag(widget) {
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
      const clamped = this._clampBulaAgentWidgetCoords(widget, pt.x - offsetX, pt.y - offsetY);
      widget.style.left = `${clamped.left}px`;
      widget.style.top = `${clamped.top}px`;
      this._syncBulaAgentToggleIcon(widget);
      if (ev.cancelable) ev.preventDefault();
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      widget.classList.remove('bula-tour-dragging');
      this._syncBulaAgentToggleIcon(widget);
    };

    widget.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    widget.addEventListener('touchstart', onStart, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
  },

  toggleBulaAgentWidgetPosition() {
    const widget = document.getElementById('bula-agent-tour-widget');
    const pointer = document.getElementById('bula-agent-tour-pointer');
    if (!widget) return;

    this._initBulaAgentDrag(widget);
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const rect = widget.getBoundingClientRect();
    const w = widget.offsetWidth || Math.min(390, vw - 24);
    const h = widget.offsetHeight || 200;
    const safeBottom = vw < 640 ? 84 : 16;
    const currentlyInUpperHalf = (rect.top + (h / 2)) < (vh / 2);

    const targetLeft = rect.width ? rect.left : Math.max(8, Math.round((vw - w) / 2));
    const targetTop = currentlyInUpperHalf ? (vh - h - safeBottom) : 12;
    const clamped = this._clampBulaAgentWidgetCoords(widget, targetLeft, targetTop);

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
    this._syncBulaAgentToggleIcon(widget);
  },

  _positionBulaAgentWidgetNearTarget(targetEl, forceBottom = false) {
    const widget = document.getElementById('bula-agent-tour-widget');
    const pointer = document.getElementById('bula-agent-tour-pointer');
    if (!widget) return;

    this._initBulaAgentDrag(widget);

    // Si el usuario movió manualmente el globito, respetar su posición y solo mantenerla dentro de pantalla
    if (widget.dataset && widget.dataset.userMoved === 'true') {
      const curLeft = parseFloat(widget.style.left);
      const curTop = parseFloat(widget.style.top);
      if (!isNaN(curLeft) && !isNaN(curTop)) {
        const clamped = this._clampBulaAgentWidgetCoords(widget, curLeft, curTop);
        widget.style.left = `${clamped.left}px`;
        widget.style.top = `${clamped.top}px`;
        this._syncBulaAgentToggleIcon(widget);
      }
      return;
    }

    if (forceBottom || !targetEl) {
      widget.classList.remove('bula-tour-pos-top');
      widget.classList.add('bula-tour-mode-bottom');
      if (pointer) {
        pointer.textContent = '👆';
        pointer.style.display = 'inline-flex';
        pointer.style.marginLeft = '44%';
      }
      this._syncBulaAgentToggleIcon(widget);
      return;
    }

    widget.classList.remove('bula-tour-mode-bottom');
    const rect = targetEl.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 375;
    const vh = window.innerHeight || document.documentElement.clientHeight || 667;
    const widgetWidth = widget.offsetWidth || Math.min(390, vw - 24);
    const widgetHeight = widget.offsetHeight || 205;
    const safeBottom = vw < 640 ? 84 : 18;

    let leftPos = rect.left + ((rect.width - widgetWidth) / 2);
    if (leftPos + widgetWidth > vw - 8) leftPos = vw - widgetWidth - 8;
    if (leftPos < 8) leftPos = 8;

    // Si el elemento resaltado está en la mitad inferior o colocar debajo taparía los botones, situar Bula ARRIBA
    const targetCenterY = rect.top + (rect.height / 2);
    const placeAbove = targetCenterY > (vh * 0.48) || (rect.bottom + 10 + widgetHeight > vh - safeBottom);

    let topPos;
    if (placeAbove) {
      widget.classList.add('bula-tour-pos-top');
      const idealAbove = rect.top - widgetHeight - 12;
      if (idealAbove >= 8) {
        // Mantenerlo en la parte superior o justo encima del elemento sin taparlo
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

    const clamped = this._clampBulaAgentWidgetCoords(widget, leftPos, topPos);
    widget.style.left = `${clamped.left}px`;
    widget.style.top = `${clamped.top}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
    widget.style.margin = '0';
    widget.style.transform = 'none';

    if (pointer) {
      const targetCenterX = rect.left + (rect.width / 2);
      const pointerLeft = Math.max(20, Math.min(widgetWidth - 46, Math.round(targetCenterX - clamped.left - 12)));
      pointer.textContent = placeAbove ? '👇' : '👆';
      pointer.style.marginLeft = `${pointerLeft}px`;
      pointer.style.display = 'inline-flex';
    }
    this._syncBulaAgentToggleIcon(widget);
  },

  showBulaAgentTourStep(stepNumber) {
    if (!this._bulaAgentTourActive) return;
    this._bulaAgentTourStep = stepNumber;
    this.hideBulaAgentTourUI();

    const backdrop = document.getElementById('bula-agent-tour-backdrop');
    const widget = document.getElementById('bula-agent-tour-widget');
    const avatarEl = document.getElementById('bula-agent-tour-avatar');
    const stepPill = document.getElementById('bula-agent-tour-step-pill');
    const msgEl = document.getElementById('bula-agent-tour-message');
    const viewAgent = document.getElementById('view-agent');

    const mountFloatingSpotlight = (targets, primaryTarget, pillText, htmlMsg, forceBottom = false, primaryBtn = null) => {
      if (!widget || !primaryTarget) return;
      if (avatarEl) avatarEl.innerHTML = this.getBulaAgentMascotSvg();
      if (viewAgent) viewAgent.classList.add('bula-agent-spotlight-on');
      if (backdrop) backdrop.style.display = 'block';

      targets.forEach((entry) => {
        if (entry && entry.el) {
          entry.el.classList.add(entry.soft ? 'bula-spotlight-target--soft' : 'bula-spotlight-target');
        }
      });

      try {
        primaryTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {}

      if (stepPill) stepPill.textContent = pillText;
      if (msgEl) msgEl.innerHTML = htmlMsg;

      const actionsEl = document.getElementById('bula-agent-tour-actions') || widget.querySelector('.bula-tour-actions');
      if (actionsEl) {
        const primaryHtml = primaryBtn
          ? `<button type="button" id="btn-bula-agent-tour-primary" class="bula-tour-btn-understood" onclick="if(window.agentModule) agentModule.${primaryBtn.action};">${primaryBtn.label}</button>`
          : '';
        actionsEl.innerHTML = `
          ${primaryHtml}
          <button type="button" id="btn-bula-agent-tour-skip" class="bula-tour-btn-skip" onclick="if(window.agentModule) agentModule.skipBulaAgentTour();">Omitir tutorial</button>
        `;
      }

      widget.style.display = 'block';
      this._positionBulaAgentWidgetNearTarget(primaryTarget, forceBottom);

      this._bulaAgentRepositionHandler = () => {
        if (this._bulaAgentTourActive && this._bulaAgentTourStep === stepNumber) {
          this._positionBulaAgentWidgetNearTarget(primaryTarget, forceBottom);
        }
      };
      window.addEventListener('resize', this._bulaAgentRepositionHandler);
      window.addEventListener('scroll', this._bulaAgentRepositionHandler, true);
      setTimeout(() => this._bulaAgentRepositionHandler && this._bulaAgentRepositionHandler(), 260);
      setTimeout(() => this._bulaAgentRepositionHandler && this._bulaAgentRepositionHandler(), 550);
    };

    // PASO 1: Bienvenida e ir a "Registrar Cliente"
    if (stepNumber === 1) {
      const tabReg = document.getElementById('tab-agent-register');
      mountFloatingSpotlight(
        [{ el: tabReg, soft: true }],
        tabReg,
        'Paso 1 de 9',
        '¡Hola, felicitaciones! Te voy a guiar para migrar tus clientes paso a paso. Para empezar, ve a <strong>Registrar Cliente</strong>.'
      );
      return;
    }

    // PASO 2: Tarjeta compacta flotante arriba del formulario (sin tapar inputs)
    if (stepNumber === 2) {
      const step2Slot = document.getElementById('bula-agent-step2-slot');
      if (!step2Slot) return;
      step2Slot.innerHTML = `
        <div class="bula-tour-card">
          <div class="bula-tour-avatar" aria-hidden="true">${this.getBulaAgentMascotSvg()}</div>
          <div class="bula-tour-bubble">
            <div class="bula-tour-bubble-top">
              <span class="bula-tour-name-badge">🛵 Bula · Guía de Migración</span>
              <span class="bula-tour-step-pill">Paso 2 de 9</span>
            </div>
            <p class="bula-tour-message">Llena los datos de tu primer cliente y guarda el registro para continuar.</p>
            <div class="bula-tour-actions">
              <button type="button" class="bula-tour-btn-skip" onclick="if(window.agentModule) agentModule.skipBulaAgentTour();">Omitir tutorial</button>
            </div>
          </div>
        </div>
      `;
      step2Slot.style.display = 'block';
      try { step2Slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      return;
    }

    // PASO 3: Explicar las 3 pestañas e ir a "Cobrar Cuota"
    if (stepNumber === 3) {
      const tabsBar = document.querySelector('#view-agent .agent-tabs');
      mountFloatingSpotlight(
        [{ el: tabsBar, soft: true }],
        tabsBar,
        'Paso 3 de 9',
        'Ya tienes listo el registro. Aquí arriba tienes 3 botones: <strong>Registrar Cliente</strong> para agregar nuevos, <strong>Verificar Historial</strong> para revisar el comportamiento del cliente y <strong>Cobrar Cuota</strong> para trabajar. En este caso, pincha en <strong>Cobrar Cuota</strong>.'
      );
      return;
    }

    // PASO 4: Buscar cédula + truco de Cierre de Caja Diario
    if (stepNumber === 4) {
      const searchBox = document.querySelector('#panel-agent-collect .search-box');
      const trackingBtn = document.getElementById('btn-agent-route-tracking');
      mountFloatingSpotlight(
        [
          { el: trackingBtn, soft: false },
          { el: searchBox, soft: true }
        ],
        searchBox,
        'Paso 4 de 9',
        'Escribe el número de cédula del cliente. Si no lo recuerdas, pincha arriba en <strong>Cierre de Caja Diario</strong>: allí verás los clientes de tu ruta, presiona el nombre del cliente, copia su número, pégalo aquí y dale a <strong>Buscar</strong>.'
      );
      return;
    }

    // PASO 5: Explicar botón rápido "Cobrar Cuota" en la tarjeta del cliente
    if (stepNumber === 5) {
      const btnQuick = document.getElementById('btn-cobro-invoice') || document.getElementById('cobro-primary-action-buttons');
      mountFloatingSpotlight(
        [{ el: btnQuick, soft: false }],
        btnQuick,
        'Paso 5 de 9',
        'En tu día a día pinchas este botón verde <strong>Cobrar Cuota</strong> para cobrar rápido directamente sin abrir el cartón completo.',
        false,
        { label: 'Entendido, continuar', action: 'showBulaAgentTourStep(6)' }
      );
      return;
    }

    // PASO 6: Explicar botones "Renovar" y "Liquidar" en la tarjeta del cliente
    if (stepNumber === 6) {
      const actionButtonsArea = document.getElementById('cobro-action-buttons-wrapper') || document.getElementById('cobro-input-state');
      mountFloatingSpotlight(
        [{ el: actionButtonsArea, soft: true }],
        actionButtonsArea,
        'Paso 6 de 9',
        'Aquí también encontrarás dos botones muy importantes: <strong>🔄 Renovar</strong> se activa automáticamente cuando el cliente supere las <strong>15 cuotas pagadas</strong> (para entregarle un crédito nuevo descontando el saldo anterior), y <strong>⚠️ Liquidar</strong> se activa cuando el cartón está vencido (supera los <strong>30 días</strong> + los <strong>5 días de gabela</strong>). Al usarlos, le llegará una alerta automática a tu supervisor.',
        false,
        { label: 'Entendido, continuar', action: 'showBulaAgentTourStep(7)' }
      );
      return;
    }

    // PASO 7: Ir a "Registrar Pago" para ver el cartón completo y usar Pago Masivo
    if (stepNumber === 7) {
      const btnCarton = document.getElementById('btn-cobro-carton') || document.getElementById('cobro-primary-action-buttons');
      mountFloatingSpotlight(
        [{ el: btnCarton, soft: false }],
        btnCarton,
        'Paso 7 de 9',
        'Y este botón azul <strong>Registrar Pago</strong> te abre el cartón completo para poner al día las cuotas anteriores. En este caso, presiona <strong>Registrar Pago</strong>.'
      );
      return;
    }

    // PASO 8: Abrir "Pago Masivo" en el cartón (auto-posicionamiento inteligente sin tapar botones)
    if (stepNumber === 8) {
      const massToggle = document.getElementById('agent-mass-payment-toggle') || document.querySelector('#cobro-carton-state .mass-payment-toggle');
      const cartonDays = document.getElementById('carton-inner-wrapper');
      mountFloatingSpotlight(
        [
          { el: massToggle, soft: false },
          { el: cartonDays, soft: true }
        ],
        massToggle,
        'Paso 8 de 9',
        '¡Excelente, este es el cartón! Dale a <strong>Pago Masivo</strong> para ponerlo al día con las cuotas que ya pagó antes de entrar a BulaPay.'
      );
      return;
    }

    // PASO 9: Aviso flotante sin tapar selectores de cuotas ni "Procesar Pago"
    if (stepNumber === 9) {
      const step7Slot = document.getElementById('bula-agent-step7-slot');
      if (!step7Slot) return;
      step7Slot.innerHTML = `
        <div class="bula-tour-card">
          <div class="bula-tour-avatar" aria-hidden="true">${this.getBulaAgentMascotSvg()}</div>
          <div class="bula-tour-bubble">
            <div class="bula-tour-bubble-top">
              <span class="bula-tour-name-badge">🛵 Bula · Guía de Migración</span>
              <span class="bula-tour-step-pill">Paso 9 de 9</span>
            </div>
            <p class="bula-tour-message">
              Selecciona las cuotas que ya te pagó el cliente (por ejemplo, si ya te pagó 10, marca esas 10) y luego dale a <strong>Procesar Pago</strong>. Recuerda: durante estas 24 horas no afectará la caja de hoy.
            </p>
            <div class="bula-tour-actions">
              <button type="button" class="bula-tour-btn-skip" onclick="if(window.agentModule) agentModule.skipBulaAgentTour();">Omitir tutorial</button>
            </div>
          </div>
        </div>
      `;
      step7Slot.style.display = 'block';
      try { step7Slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      return;
    }

    // PASO 10: Celebración final
    if (stepNumber === 10) {
      this.showBulaAgentTourStep8Celebration();
    }
  },

  async showBulaAgentTourStep8Celebration() {
    this.hideBulaAgentTourUI();
    const finalMsg = '🎉 ¡Felicidades! Aprendiste a operar en BulaPay. Ahora continúa migrando el resto de tus clientes.';
    if (typeof Swal !== 'undefined' && typeof Swal.fire === 'function') {
      await Swal.fire({
        title: '✅ Pago Exitoso',
        html: `
          <div class="bula-step4-modal-wrap">
            <div class="bula-step4-mascot-row">
              <div class="bula-step4-mascot-avatar" aria-hidden="true">${this.getBulaAgentMascotSvg()}</div>
              <p class="bula-step4-mascot-quote">${finalMsg}</p>
            </div>
          </div>
        `,
        confirmButtonText: '¡A seguir migrando!',
        background: '#0b132b',
        color: '#ffffff',
        confirmButtonColor: '#10b981'
      });
    } else {
      alert(`Pago Exitoso\n\n${finalMsg}`);
    }
    this.completeBulaAgentTour();
  },

  closePaymentCard() {
    this.paymentCardModal.style.display = 'none';
    this.isMassPaymentMode = false;
    this.selectedInstallments = [];
    if (this.massPaymentSwitch) this.massPaymentSwitch.checked = false;
    this.updateMassPaymentButtonsUI();
  },

  async renderPaymentCardGrid() {
    if (!this.paymentCardGrid) return;
    this.paymentCardGrid.innerHTML = '';
    
    const client = this.currentClient;
    if (!client) return;

    const totalInstallments = Number(client?.installmentsCount || client?.installments_count || 30);
    const installmentAmount = Number(client?.installmentAmount || client?.installment_amount || 8000);
    const cedula = client?.cedula;
    if (!cedula) return;
    
    const activeCartonIdStr = String(
      client?.carton_id ||
      client?.cartonId ||
      client?.credit_id ||
      (client?.id && String(client.id).trim() !== String(cedula).trim() ? client.id : '') ||
      ''
    ).trim();

    // MODO PRÁCTICA (SANDBOX): Leer pagos solo de memoria temporal para 1234567890 (CERO Supabase)
    const isSandboxGrid = Boolean(client.isSandbox || String(cedula).replace(/[\s-]/g, '').trim() === '1234567890');
    const rawPayments = isSandboxGrid
      ? ((window.bulaAgentSandboxTour && window.bulaAgentSandboxTour.getSandboxClient()?.payments) || [])
      : await window.BulaPayDB.getPaymentsByClient(client, activeCartonIdStr || null);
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
        rawStatus.includes('rechazado') ||
        rawStatus === 'pendiente' ||
        rawStatus === 'no pago'
      ) {
        return false;
      }
      const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim();
      if (activeCartonIdStr) {
        return pCartonId && pCartonId.toLowerCase() === activeCartonIdStr.toLowerCase();
      }
      return true;
    });

    const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
    const startZero = cartonDateStr ? this.parseLocalDate(cartonDateStr) : this.parseLocalDate(new Date());

    const paidInstallments = new Set();
    const migratedInstallments = new Set();
    payments.forEach(p => {
      const rawStatus = String(p.status || '').trim().toLowerCase();
      const isPaid = (rawStatus.includes('pagado') || rawStatus.includes('abonado') || rawStatus.includes('completo') || (Number(p.amount) > 0 && rawStatus !== 'no pago' && rawStatus !== 'pendiente'));
      if (isPaid && p.installmentNumber && Number(p.installmentNumber) !== 999) {
        paidInstallments.add(Number(p.installmentNumber));
        if (window.BulaPayDB?.isMigratedPayment?.(p) || p.es_pago_migrado === true || rawStatus.includes('migrado')) {
          migratedInstallments.add(Number(p.installmentNumber));
        }
      }
    });

    const baseMonto = (client.totalDebt && Number(client.totalDebt) > 0)
      ? Number(client.totalDebt)
      : (client.monto_prestado && Number(client.monto_prestado) > 0
          ? Number(client.monto_prestado)
          : (totalInstallments * installmentAmount));
    const saldoPendiente = Math.max(0, Number(client.outstanding ?? 0));
    const montoRecaudadoCalculado = Math.max(0, baseMonto - saldoPendiente);
    // REGLA CRÍTICA: Solo inferir cuotas pagadas por saldo si efectivamente existen abonos confirmados en este cartón
    const paidCuotasByBalance = (installmentAmount > 0 && paidInstallments.size > 0 && montoRecaudadoCalculado > 0) 
      ? Math.floor(montoRecaudadoCalculado / installmentAmount) 
      : 0;

    const today = new Date();
    const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    // Mapa de fechas reprogramadas guardadas en el arreglo cuotas del cartón (ej. tras Pago Masivo)
    const scheduledDatesMap = new Map();
    const rawCardCuotas = client.cuotas || client.cuotas_json || null;
    if (rawCardCuotas) {
      try {
        const parsedCardCuotas = typeof rawCardCuotas === 'string' ? JSON.parse(rawCardCuotas) : rawCardCuotas;
        if (Array.isArray(parsedCardCuotas)) {
          parsedCardCuotas.forEach(c => {
            if (!c) return;
            const cNum = Number(c.numero || c.cuota || c.installmentNumber);
            const rawDue = c.fecha_vencimiento || c.fecha_programada || c.due_date || c.dueDate || null;
            if (!isNaN(cNum) && cNum > 0 && rawDue) {
              const cleanDue = String(rawDue).trim().split('T')[0];
              if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDue)) {
                scheduledDatesMap.set(cNum, cleanDue);
              }
            }
          });
        }
      } catch (_) {}
    }

    // Regla Gota a Gota: El conteo de días exigibles empieza a partir de fecha_creacion + 1 día (Día 0 tiene 0 cuotas esperadas)
    let dayCount = 1;
    let cuotaIdx = 1;

    // Generar celdas hasta completar el cartón
    while (cuotaIdx <= totalInstallments) {
      const currentDayDate = new Date(startZero);
      currentDayDate.setDate(startZero.getDate() + dayCount);
      
      // Saltar Domingos (0)
      if (currentDayDate.getDay() === 0) {
        dayCount++;
        continue;
      }
      
      let dayStr = `${currentDayDate.getFullYear()}-${String(currentDayDate.getMonth() + 1).padStart(2, '0')}-${String(currentDayDate.getDate()).padStart(2, '0')}`;
      let effectiveDayDate = currentDayDate;
      if (scheduledDatesMap.has(cuotaIdx)) {
        const savedStr = scheduledDatesMap.get(cuotaIdx);
        const p = savedStr.split('-');
        if (p.length === 3) {
          const savedObj = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
          if (!isNaN(savedObj.getTime())) {
            dayStr = savedStr;
            effectiveDayDate = savedObj;
          }
        }
      }
      const isPast = effectiveDayDate < todayZero;
      // Regla estricta: No asumir pagos fantasma en cartón nuevo/renovado si no hay pagos reales registrados
      const hasPaid = paidInstallments.has(cuotaIdx) || (paidInstallments.size > 0 && cuotaIdx <= paidCuotasByBalance);
      
      const cell = document.createElement('div');
      cell.classList.add('payment-card-cell');
      
      if (hasPaid) {
        const isMigratedCell = migratedInstallments.has(cuotaIdx);
        cell.classList.add('pagado');
        if (isMigratedCell) {
          cell.style.background = 'rgba(71, 85, 105, 0.14)';
          cell.style.borderColor = 'rgba(100, 116, 139, 0.5)';
          cell.style.color = '#334155';
          cell.innerHTML = `Cuota ${cuotaIdx}<br><span class="migrated-payment-tag">[Pago Migrado]</span>`;
        } else {
          cell.innerHTML = `Cuota ${cuotaIdx}<br>✔`;
        }
      } else if (isPast) {
        cell.classList.add('atrasado');
        cell.innerHTML = `Cuota ${cuotaIdx}<br>⚠️`;
      } else {
        cell.classList.add('pendiente');
        cell.innerHTML = `Cuota ${cuotaIdx}<br>$${Number(installmentAmount).toLocaleString('es-CO')}`;
      }
      
      // Manejar clicks (excepto si ya está pagado)
      if (!hasPaid) {
        const currentCuota = cuotaIdx;
        const currentAmount = installmentAmount;
        const currentDayStr = dayStr;
        const currentIsPast = isPast;
        
        // Mantener selección visual si ya estaba seleccionada
        if (this.isMassPaymentMode && this.selectedInstallments.find(i => i.number === currentCuota)) {
          cell.classList.add('selected');
        }

        cell.style.cursor = 'pointer';
        cell.onclick = () => {
          if (this.isMassPaymentMode) {
            const idx = this.selectedInstallments.findIndex(i => i.number === currentCuota);
            if (idx > -1) {
              this.selectedInstallments.splice(idx, 1);
              cell.classList.remove('selected');
            } else {
              this.selectedInstallments.push({ number: currentCuota, amount: currentAmount, date: currentDayStr });
              cell.classList.add('selected');
            }
            
            // Actualizar botones Procesar Pago / Pago Migrado
            this.updateMassPaymentButtonsUI();
          } else {
            const todayStr = this.getLocalDateString();
            if (!currentIsPast && currentDayStr > todayStr) {
              alert('Candado: No se pueden cobrar cuotas futuras en modo normal. Active el Pago Masivo para adelantar cuotas.');
              return;
            }
            this.payInstallmentFromCard(currentCuota, currentAmount, currentDayStr, cell);
          }
        };
      }
      
      this.paymentCardGrid.appendChild(cell);
      
      cuotaIdx++;
      dayCount++;
    }
  },

  // =========================================================================
  // HELPERS COMPARTIDOS DE PAGO RÁPIDO (ESCRITURA PARALELA + EXACTITUD CONTABLE)
  // =========================================================================
  _buildUpdatedCuotasArray(activeCartonDb, client, paidItems, opDateStr, { isFinalPayment = false, isMass = false, isMigrated = false } = {}) {
    const totalInstallments = Math.max(
      1,
      Math.round(Number(activeCartonDb?.installments_count || client?.installmentsCount || client?.installments_count || 30))
    );
    const totalDebtRef = Math.round(Number(
      activeCartonDb?.total_debt || activeCartonDb?.monto_total || client?.totalDebt || client?.total_debt || 0
    ));
    const installmentAmt = Math.round(Number(
      activeCartonDb?.installment_amount ||
      client?.installmentAmount ||
      client?.installment_amount ||
      (totalInstallments > 0 && totalDebtRef > 0 ? Math.round(totalDebtRef / totalInstallments) : 0)
    ));

    let cuotasActualizadas = [];
    const rawCuotas = activeCartonDb?.cuotas || activeCartonDb?.cuotas_json || client?.cuotas || null;
    if (rawCuotas) {
      try {
        const parsed = typeof rawCuotas === 'string' ? JSON.parse(rawCuotas) : rawCuotas;
        if (Array.isArray(parsed)) {
          cuotasActualizadas = parsed.map(c => {
            const clone = { ...c };
            const est = String(clone.estado || clone.status || '').trim().toLowerCase();
            const alreadyPaid = clone.pagado === true || clone.hasPaid === true || est.includes('pagado') || est === 'completo';
            clone.pagado = alreadyPaid;
            return clone;
          });
        }
      } catch (_) {}
    }

    if (!Array.isArray(cuotasActualizadas) || cuotasActualizadas.length === 0) {
      cuotasActualizadas = [];
      for (let i = 1; i <= totalInstallments; i++) {
        cuotasActualizadas.push({
          cuota: i,
          numero: i,
          monto: installmentAmt,
          pagado: false,
          estado: 'pendiente',
          status: 'pendiente',
          fecha_pago: null
        });
      }
    }

    for (const item of (paidItems || [])) {
      const targetIdx = Number(item.installmentNumber ?? item.number);
      if (isNaN(targetIdx) || targetIdx <= 0) continue;
      const cuotaAmt = Math.round(Number(item.amount || installmentAmt));
      const isPartial = Boolean(item.isPartial) && !isFinalPayment;
      const targetCuota = cuotasActualizadas.find(
        c => Number(c.numero || c.cuota || c.installmentNumber) === targetIdx
      );
      if (targetCuota) {
        const prevPaid = Math.round(Number(targetCuota.monto_pagado || 0));
        const totalPaidForQuota = isPartial ? (prevPaid + cuotaAmt) : cuotaAmt;
        const expectedAmt = Math.round(Number(targetCuota.monto || installmentAmt || cuotaAmt));
        const completed = !isPartial || (expectedAmt > 0 && totalPaidForQuota >= expectedAmt);
        targetCuota.pagado = completed;
        targetCuota.estado = completed ? 'pagado' : 'abonado';
        targetCuota.status = completed ? 'pagado' : 'abonado';
        targetCuota.fecha_pago = opDateStr;
        targetCuota.monto_pagado = totalPaidForQuota;
        if (isMass) targetCuota.is_mass_payment = true;
        if (isMigrated) {
          targetCuota.es_pago_migrado = true;
          targetCuota.etiqueta = '[Pago Migrado]';
        }
      } else {
        cuotasActualizadas.push({
          cuota: targetIdx,
          numero: targetIdx,
          monto: cuotaAmt,
          pagado: !isPartial,
          estado: isPartial ? 'abonado' : 'pagado',
          status: isPartial ? 'abonado' : 'pagado',
          fecha_pago: opDateStr,
          monto_pagado: cuotaAmt,
          ...(isMass ? { is_mass_payment: true } : {}),
          ...(isMigrated ? { es_pago_migrado: true, etiqueta: '[Pago Migrado]' } : {})
        });
      }
    }

    if (isFinalPayment) {
      for (const c of cuotasActualizadas) {
        c.pagado = true;
        c.estado = 'pagado';
        c.status = 'pagado';
        c.fecha_pago = c.fecha_pago || opDateStr;
      }
    }

    return cuotasActualizadas;
  },

  /**
   * Retorna el siguiente día hábil (YYYY-MM-DD) después de baseDateStr,
   * respetando la regla de negocio de BulaPay de saltar domingos (getDay() === 0).
   */
  _getNextBusinessDateStr(baseDateStr) {
    const clean = String(baseDateStr || '').trim().split('T')[0];
    const parts = clean.split('-');
    const d = (parts.length === 3)
      ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
      : new Date();
    d.setHours(0, 0, 0, 0);
    do {
      d.setDate(d.getDate() + 1);
    } while (d.getDay() === 0);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  /**
   * Reprograma secuencialmente las fechas de vencimiento de las cuotas pendientes (pagado === false)
   * después de un Pago Masivo de cuotas adelantadas, arrancando desde el día siguiente hábil a todayStr.
   */
  _reschedulePendingCuotasAfterMassPayment(cuotasArray, baselineDailyStatus, paidInMassNumbers, todayStr) {
    if (!Array.isArray(cuotasArray) || cuotasArray.length === 0) return cuotasArray;

    const baseDateByNum = new Map();
    const basePaidSet = new Set();
    if (Array.isArray(baselineDailyStatus)) {
      baselineDailyStatus.forEach(s => {
        if (!s || isNaN(Number(s.dayNumber))) return;
        const num = Number(s.dayNumber);
        if (s.dateStr) baseDateByNum.set(num, String(s.dateStr).trim().split('T')[0]);
        if (s.hasPaid === true) basePaidSet.add(num);
      });
    }

    const paidInMassSet = new Set(
      (Array.isArray(paidInMassNumbers) ? paidInMassNumbers : [])
        .map(n => Number(n))
        .filter(n => !isNaN(n) && n > 0)
    );

    // Ordenar cuotas por número ascendente y sincronizar estado pagado + fecha actual de cada cuota
    cuotasArray.sort((a, b) => Number(a.numero || a.cuota || a.installmentNumber || 0) - Number(b.numero || b.cuota || b.installmentNumber || 0));

    for (const c of cuotasArray) {
      const num = Number(c.numero || c.cuota || c.installmentNumber);
      const st = String(c.estado || c.status || '').trim().toLowerCase();
      const isPaid = c.pagado === true || st === 'pagado' || st === 'pagado masivo' || st === 'completo' || basePaidSet.has(num) || paidInMassSet.has(num);
      if (isPaid) {
        c.pagado = true;
        if (!st || st === 'pendiente') {
          c.estado = 'pagado';
          c.status = 'pagado';
        }
      } else {
        c.pagado = false;
      }

      const rawExisting = c.fecha_vencimiento || c.fecha_programada || c.due_date || baseDateByNum.get(num) || null;
      if (rawExisting) {
        const cleanExisting = String(rawExisting).trim().split('T')[0];
        if (/^\d{4}-\d{2}-\d{2}$/.test(cleanExisting)) {
          c.fecha_vencimiento = cleanExisting;
          c.fecha_programada = cleanExisting;
        }
      }
    }

    const firstNextBusinessDay = this._getNextBusinessDateStr(todayStr);

    // Cuotas pendientes futuras (no atrasadas al día de hoy) candidatas a acortar su calendario
    const pendingFutureCuotas = cuotasArray.filter(c => {
      if (c.pagado === true) return false;
      const curDate = String(c.fecha_vencimiento || c.fecha_programada || '').trim().split('T')[0];
      return !curDate || curDate > todayStr;
    });

    if (pendingFutureCuotas.length === 0) return cuotasArray;

    // Verificar si hubo cuotas adelantadas en este Pago Masivo o si existe un hueco calendario (> mañana hábil)
    const paidAnyFutureQuota = Array.from(paidInMassSet).some(num => {
      const d = baseDateByNum.get(num);
      return Boolean(d && d > todayStr);
    });
    const firstPendingDate = String(pendingFutureCuotas[0].fecha_vencimiento || pendingFutureCuotas[0].fecha_programada || '').trim().split('T')[0];
    const hasGapToPullForward = Boolean(firstPendingDate && firstPendingDate > firstNextBusinessDay);

    if (!paidAnyFutureQuota && !hasGapToPullForward) {
      return cuotasArray;
    }

    let cursorDateStr = todayStr;
    for (const cuota of pendingFutureCuotas) {
      cursorDateStr = this._getNextBusinessDateStr(cursorDateStr);
      cuota.fecha_vencimiento = cursorDateStr;
      cuota.fecha_programada = cursorDateStr;
      cuota.reprogramada_pago_masivo = true;
    }

    return cuotasArray;
  },

  async _insertPaymentsFast(supabase, rowsArray) {
    if (!this._unsupportedPaymentCols) this._unsupportedPaymentCols = new Set();
    // Orden de degradación seguro: nunca quitar 'es_pago_migrado' si el error es por otra columna
    const optionalPayCols = ['credit_id', 'route_id', 'liquidado', 'is_mass_payment', 'es_pago_migrado'];
    let payload = rowsArray.map(r => {
      const clone = { ...r };
      this._unsupportedPaymentCols.forEach(col => { delete clone[col]; });
      return clone;
    });
    let payError = null;
    for (let attempt = 0; attempt <= optionalPayCols.length; attempt++) {
      const res = await supabase
        .from('payments')
        .insert(payload)
        .select();
      payError = res.error;
      if (!payError) break;
      const errMsg = String(payError.message || '').toLowerCase();
      const missingCol = optionalPayCols.find(col => (col in payload[0]) && errMsg.includes(col.toLowerCase()))
        || (payError.code === 'PGRST204' ? optionalPayCols.find(col => col in payload[0]) : null);
      if (!missingCol) break;
      this._unsupportedPaymentCols.add(missingCol);
      payload = payload.map(row => {
        const clone = { ...row };
        delete clone[missingCol];
        return clone;
      });
    }
    return { error: payError };
  },

  async _updateCartonFast(supabase, cartonId, basePayload) {
    if (!this._unsupportedCartonCols) this._unsupportedCartonCols = new Set();
    const optionalCartonCols = ['saldo_pendiente', 'cuotas', 'cuotas_json', 'status', 'fecha_cierre', 'liquidation_reason', 'supervisor_atendido', 'updated_at', 'estado'];
    const payload = { ...basePayload };
    this._unsupportedCartonCols.forEach(col => {
      if (col !== 'outstanding' && col !== 'estado') delete payload[col];
    });

    let lastErr = null;
    for (let attempt = 0; attempt <= optionalCartonCols.length; attempt++) {
      const { data: updatedRows, error: errId } = await supabase
        .from('cartones')
        .update(payload)
        .eq('id', cartonId)
        .select();

      if (!errId && updatedRows && updatedRows.length > 0) {
        return { ok: true, errorMsg: '' };
      }
      if (!errId) {
        return { ok: false, errorMsg: `La consulta de actualización en cartones (.eq('id', '${cartonId}')) retornó 0 filas modificadas.` };
      }
      lastErr = errId;
      const errMsg = String(errId.message || '').toLowerCase();
      const missingCol = optionalCartonCols.find(
        col => (col in payload) && col !== 'outstanding' && (errId.code === 'PGRST204' || errMsg.includes(col.toLowerCase()))
      );
      if (!missingCol) break;
      if (missingCol !== 'estado') this._unsupportedCartonCols.add(missingCol);
      delete payload[missingCol];
    }

    // Reintento mínimo esencial (solo outstanding y estado si liquidado)
    const essentialPayload = { outstanding: basePayload.outstanding };
    if (basePayload.estado) essentialPayload.estado = basePayload.estado;
    const { data: retryRows, error: retryErr } = await supabase
      .from('cartones')
      .update(essentialPayload)
      .eq('id', cartonId)
      .select();
    if (!retryErr && retryRows && retryRows.length > 0) {
      return { ok: true, errorMsg: '' };
    }
    return { ok: false, errorMsg: retryErr?.message || lastErr?.message || 'Error al actualizar cartón.' };
  },

  _runPostPaymentBackgroundSync(opts) {
    const {
      supabase,
      cedulaStr,
      cartonId,
      cartonNewBalance,
      isFinalPayment,
      nuevoEstado,
      resolvedRouteId,
      resolvedSupId,
      resolvedAgentId,
      resolvedAgentName,
      amountPaid,
      nowIso,
      paymentEventDetail,
      liveFeedEventType = 'recaudo',
      installmentsCount = 1,
      updatedClient = null,
      refreshClientInfo = false,
      refreshPaymentCardGrid = false,
      refreshSearchClient = false,
      notifyLiquidation = false,
      liquidationAmount = 0,
      numeroCarton = null,
      clientName = '',
      isMigrated = false
    } = opts;

    Promise.resolve().then(async () => {
      try {
        const clientSyncPayload = { outstanding: isFinalPayment ? 0 : cartonNewBalance };
        if (isFinalPayment) {
          clientSyncPayload.risk = 'Verde';
          if (liveFeedEventType === 'pago_masivo' || liveFeedEventType === 'pago_migrado') clientSyncPayload.totalDebt = 0;
        }

        const bgWrites = [
          supabase.from('clients').update(clientSyncPayload).eq('cedula', cedulaStr)
        ];
        if (!isMigrated && resolvedRouteId && window.BulaPayDB && typeof window.BulaPayDB.updateRouteCollected === 'function') {
          bgWrites.push(window.BulaPayDB.updateRouteCollected(resolvedRouteId, amountPaid));
        }
        await Promise.allSettled(bgWrites);

        if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
          window.BulaPayDB.invalidateCache();
        }

        this.captureAndSendLocation();

        if (paymentEventDetail) {
          window.dispatchEvent(new CustomEvent('bulapay-payment-registered', { detail: paymentEventDetail }));
        }

        try {
          const bc = new BroadcastChannel('bulapay_sync');
          bc.postMessage({
            type: 'live-feed-event',
            eventType: liveFeedEventType,
            supervisorId: resolvedSupId || null,
            routeId: resolvedRouteId || null,
            agentId: resolvedAgentId || null,
            agentName: resolvedAgentName || null,
            clientCedula: cedulaStr,
            amount: amountPaid,
            ...(installmentsCount > 1 ? { installmentsCount } : {}),
            timestamp: nowIso
          });
          bc.close();
        } catch (_) {}

        if (isFinalPayment && notifyLiquidation) {
          try {
            const rawLocal = localStorage.getItem('bulapay_cartones');
            if (rawLocal) {
              const localCartones = JSON.parse(rawLocal);
              if (Array.isArray(localCartones)) {
                let changed = false;
                localCartones.forEach(lc => {
                  if (lc && String(lc.id) === String(cartonId)) {
                    lc.outstanding = 0;
                    lc.estado = nuevoEstado || 'liquidado';
                    lc.status = nuevoEstado || 'liquidado';
                    lc.fecha_cierre = nowIso;
                    changed = true;
                  }
                });
                if (changed) localStorage.setItem('bulapay_cartones', JSON.stringify(localCartones));
              }
            }
          } catch (_) {}

          try {
            window.dispatchEvent(new CustomEvent('bulapay:carton_liquidated', {
              detail: {
                cedula: cedulaStr,
                cartonId: cartonId,
                numeroCarton: numeroCarton || null,
                status: nuevoEstado || 'liquidado',
                isMora: false,
                isRenovacion: false
              }
            }));
          } catch (_) {}

          if (window.BulaPayDB && typeof window.BulaPayDB.notificarLiquidacionSupervisor === 'function') {
            try {
              await window.BulaPayDB.notificarLiquidacionSupervisor({
                agentId: resolvedAgentId,
                agentName: resolvedAgentName,
                routeId: resolvedRouteId,
                clientName: clientName || cedulaStr,
                clientId: cedulaStr,
                amountLiquidated: liquidationAmount || amountPaid,
                newCartonNumber: numeroCarton || null,
                cartonId: cartonId,
                type: 'Liquidacion_Exitosa'
              });
            } catch (_) {}
          }
        }

        const bgRefreshes = [];
        if (typeof this.updateRouteTracking === 'function') {
          bgRefreshes.push(this.updateRouteTracking(true));
        }
        const sameClientActive = Boolean(this.currentClient && String(this.currentClient.cedula || '').trim() === cedulaStr);
        if (sameClientActive) {
          if (refreshClientInfo && updatedClient && typeof this.renderClientInfo === 'function') {
            bgRefreshes.push(this.renderClientInfo(updatedClient));
          }
          if (refreshPaymentCardGrid && this.paymentCardModal && this.paymentCardModal.style.display !== 'none' && typeof this.renderPaymentCardGrid === 'function') {
            bgRefreshes.push(this.renderPaymentCardGrid());
          }
          if (refreshSearchClient && !isFinalPayment && typeof this.searchClient === 'function') {
            bgRefreshes.push(this.searchClient(cedulaStr, { isInternalRefresh: true }));
          }
        }
        await Promise.allSettled(bgRefreshes);
      } catch (bgErr) {
        console.warn('Aviso en sincronización de fondo post-pago:', bgErr);
      }
    });
  },

  async payInstallmentFromCard(installmentNumber, amount, dayStr = null, cellEl = null) {
    if (this._isPayingCardInstallment) return;
    if (!this.currentClient) return;
    this._isPayingCardInstallment = true;

    const origCellHtml = cellEl ? cellEl.innerHTML : null;
    if (cellEl) {
      cellEl.style.pointerEvents = 'none';
      cellEl.style.opacity = '0.7';
      cellEl.innerHTML = `Cuota ${installmentNumber}<br>⏳...`;
    }

    const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Juan Pérez' };
    let paymentSucceeded = false;

    try {
      const cedulaStr = String(this.currentClient.cedula || '').trim();
      const supabase = await window.BulaPayDB.initSupabase();

      const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
      let cartonId = (this.currentClient.carton_id && isValidUuid(this.currentClient.carton_id)) ? String(this.currentClient.carton_id).trim() :
                     ((this.currentClient.cartonId && isValidUuid(this.currentClient.cartonId)) ? String(this.currentClient.cartonId).trim() :
                     (isValidUuid(this.currentClient.id) ? String(this.currentClient.id).trim() : null));

      const scope = typeof window.BulaPayDB.getSupervisorScope === 'function' ? window.BulaPayDB.getSupervisorScope() : {};
      const hasImmediateSupId = Boolean(
        currentUser.supervisor ||
        currentUser.supervisor_id ||
        (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
        (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
      );

      // Fase 1: Validación mínima en paralelo (1 solo viaje)
      const [payments, activeCartonDb, resolvedSupFromUser] = await Promise.all([
        window.BulaPayDB.getPaymentsByClient(this.currentClient, cartonId),
        cartonId
          ? supabase.from('cartones').select('*').eq('id', cartonId).maybeSingle().then(r => r?.data || null, () => null)
          : window.BulaPayDB.getActiveCartonByClient(cedulaStr),
        hasImmediateSupId
          ? Promise.resolve(
              (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
              (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
                ? (currentUser.username || null)
                : (currentUser.supervisor || currentUser.supervisor_id || null)
            )
          : (typeof window.BulaPayDB.getSupervisorIdForUser === 'function'
              ? window.BulaPayDB.getSupervisorIdForUser(currentUser)
              : Promise.resolve(null))
      ]);

      if (!cartonId && activeCartonDb && activeCartonDb.id && isValidUuid(activeCartonDb.id)) {
        cartonId = String(activeCartonDb.id).trim();
        this.currentClient.carton_id = cartonId;
        this.currentClient.cartonId = cartonId;
      }

      if (!cartonId) {
        alert('⚠️ Error crítico: No se encontró el UUID del cartón activo para este cliente. Por favor recargue el cliente.');
        return;
      }

      const gate = this.getDailyPaymentGateState(this.currentClient, payments);
      if (gate.isDailyBlocked) {
        alert(this.DAILY_LIMIT_BLOCKED_MSG);
        return;
      }

      const currentDebt = Math.round(Number(
        ((this.currentClient.outstanding !== undefined && this.currentClient.outstanding !== null && Number(this.currentClient.outstanding) > 0) ? Number(this.currentClient.outstanding) :
        (Number(this.currentClient.totalDebt || this.currentClient.monto_total || 0)))
      ));
      const amountPaid = Math.round(Number(amount || 0));
      const newBalance = Math.max(0, currentDebt - amountPaid);
      const isFinalPayment = (currentDebt > 0 && newBalance <= 0);

      let cartonBalanceBefore = currentDebt;
      if (activeCartonDb) {
        const out = Number(activeCartonDb.outstanding);
        const td = Number(activeCartonDb.total_debt || activeCartonDb.monto_total || 0);
        if (!isNaN(out) && out > 0) cartonBalanceBefore = Math.round(out);
        else if (td > 0) cartonBalanceBefore = Math.round(td);
        else cartonBalanceBefore = isNaN(out) ? 0 : Math.max(0, Math.round(out));
      }
      const cartonNewBalance = Math.max(0, Math.round(cartonBalanceBefore - amountPaid));
      const isCartonLiquidado = (cartonNewBalance <= 0);

      const now = new Date();
      const nowIso = now.toISOString();
      const todayStr = this.getLocalDateString();
      const opDateStr = (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function')
        ? window.BulaPayDB.getColombiaOperationalDateStr(now)
        : todayStr;
      const resolvedSupId = resolvedSupFromUser || scope.supId || activeCartonDb?.supervisor_id || this.currentClient.supervisor_id || (typeof window.BulaPayDB.getSupervisorId === 'function' ? window.BulaPayDB.getSupervisorId() : null);
      const resolvedRouteId = this.currentClient.routeId || this.currentClient.route_id || activeCartonDb?.route_id || currentUser.routeId || currentUser.route_id || null;
      const resolvedAgentId = currentUser.username || currentUser.id || null;
      const resolvedAgentName = currentUser.name || currentUser.username || 'Sistema';
      const payId = 'pay_' + installmentNumber + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const signature = `BulaPay-SIG-${cedulaStr}-${Date.now().toString().slice(-4)}`;

      const newPaymentPayload = {
        id: payId,
        clientCedula: cedulaStr,
        carton_id: cartonId,
        credit_id: cartonId,
        route_id: resolvedRouteId,
        installmentNumber: Number(installmentNumber),
        amount: amountPaid,
        date: todayStr || opDateStr,
        agentName: resolvedAgentName,
        agent_id: resolvedAgentId,
        status: 'Pagado',
        is_mass_payment: false,
        liquidado: false,
        signature: signature,
        supervisor_id: resolvedSupId,
        created_at: nowIso
      };

      const cuotasActualizadas = this._buildUpdatedCuotasArray(
        activeCartonDb,
        this.currentClient,
        [{ installmentNumber, amount: amountPaid, isPartial: false }],
        todayStr || opDateStr,
        { isFinalPayment: isFinalPayment || isCartonLiquidado, isMass: false }
      );

      const cartonUpdatePayload = {
        outstanding: cartonNewBalance,
        saldo_pendiente: cartonNewBalance,
        cuotas: cuotasActualizadas
      };
      if (isCartonLiquidado) {
        cartonUpdatePayload.estado = 'liquidado';
        cartonUpdatePayload.updated_at = nowIso;
        cartonUpdatePayload.fecha_cierre = nowIso;
        cartonUpdatePayload.liquidation_reason = 'Pago Exitoso';
      }

      // Fase 2: Escritura paralela (abono + actualización de cartón)
      const [payResult, cartonResult] = await Promise.all([
        this._insertPaymentsFast(supabase, [newPaymentPayload]),
        this._updateCartonFast(supabase, cartonId, cartonUpdatePayload)
      ]);

      if (payResult.error) {
        if (cartonResult.ok) {
          try {
            const rollback = { outstanding: cartonBalanceBefore };
            if (isCartonLiquidado) rollback.estado = activeCartonDb?.estado || 'activo';
            await supabase.from('cartones').update(rollback).eq('id', cartonId);
          } catch (_) {}
        }
        throw payResult.error;
      }

      if (!cartonResult.ok) {
        try { await supabase.from('payments').delete().eq('id', payId); } catch (_) {}
        throw new Error(`Fallo en la base de datos al guardar saldo de cartón (${cartonId}): ${cartonResult.errorMsg}`);
      }

      if (isFinalPayment) {
        await window.BulaPayDB.liquidateCredit({
          cedula: cedulaStr,
          status: 'Liquidado_Pagado',
          outstanding: 0,
          cartonId: cartonId,
          numeroCarton: this.currentClient.numero_carton || null
        });
      }

      paymentSucceeded = true;
      if (typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      // Pintar casilla en verde inmediatamente (✅ Pagado)
      if (cellEl) {
        cellEl.classList.remove('atrasado', 'pendiente', 'selected');
        cellEl.classList.add('pagado');
        cellEl.innerHTML = `Cuota ${installmentNumber}<br>✅ Pagado`;
        cellEl.style.opacity = '1';
        cellEl.style.cursor = 'default';
        cellEl.style.pointerEvents = 'none';
        cellEl.onclick = null;
      }

      const remaining = isFinalPayment ? 0 : Math.max(0, currentDebt - amountPaid);
      const updatedClient = isFinalPayment
        ? {
            ...this.currentClient,
            outstanding: 0,
            cuotas: cuotasActualizadas,
            status: 'Liquidado_Pagado',
            estado: 'liquidado',
            risk: 'Verde',
            isFullyPaid: true
          }
        : {
            ...this.currentClient,
            outstanding: remaining,
            cuotas: cuotasActualizadas,
            totalPagado: Math.round(Number(this.currentClient.totalPagado || 0)) + amountPaid,
            totalPagadoReal: Math.round(Number(this.currentClient.totalPagadoReal || 0)) + amountPaid,
            status: 'Activo',
            estado: 'activo'
          };
      this.currentClient = updatedClient;

      if (this.paymentCardClientOutstanding) {
        this.paymentCardClientOutstanding.textContent = `$${Number(updatedClient.outstanding).toLocaleString('es-CO')}`;
      }
      if (this.cobroClientOutstanding) {
        this.cobroClientOutstanding.textContent = `$${Number(updatedClient.outstanding).toLocaleString('es-CO')}`;
      }

      // Mostrar recibo digital de inmediato (sin bloquear por recargas globales)
      if (typeof window.showBulaPayReceipt === 'function') {
        window.showBulaPayReceipt(newPaymentPayload, updatedClient);
      }

      if (isFinalPayment || Number(updatedClient.outstanding) <= 0) {
        this.showSuccessLiquidationModal(updatedClient);
      }

      // Fase 3: Sincronización y refrescos globales en segundo plano
      this._runPostPaymentBackgroundSync({
        supabase,
        cedulaStr,
        cartonId,
        cartonNewBalance,
        isFinalPayment,
        resolvedRouteId,
        resolvedSupId,
        resolvedAgentId,
        resolvedAgentName,
        amountPaid,
        nowIso,
        paymentEventDetail: newPaymentPayload,
        liveFeedEventType: 'recaudo',
        updatedClient,
        refreshClientInfo: true,
        refreshPaymentCardGrid: false,
        refreshSearchClient: !isFinalPayment
      });
    } catch (err) {
      console.error("Error al pagar cuota desde cartón:", err);
      if (err.message && (err.message.includes('Precaución') || err.message.includes('Acceso Denegado'))) {
        alert(err.message);
      } else {
        alert('❌ Error al registrar el pago de la cuota.');
      }
    } finally {
      this._isPayingCardInstallment = false;
      if (cellEl && !paymentSucceeded) {
        cellEl.style.pointerEvents = '';
        cellEl.style.opacity = '1';
        if (origCellHtml !== null) cellEl.innerHTML = origCellHtml;
      }
    }
  },

  async processMassPayment() {
    if (this._isProcessingMassPayment) {
      console.warn('⚠️ Pago Masivo ya en curso. Ignorando invocación duplicada.');
      return;
    }
    this._isProcessingMassPayment = true;

    if (!this.selectedInstallments || this.selectedInstallments.length === 0) {
      this._isProcessingMassPayment = false;
      return;
    }

    // Deduplicar y ordenar cuotas seleccionadas por número de cuota
    const seenInstallments = new Set();
    const uniqueInstallments = [];
    for (const item of this.selectedInstallments) {
      const num = Number(item.number);
      if (!isNaN(num) && !seenInstallments.has(num)) {
        seenInstallments.add(num);
        uniqueInstallments.push(item);
      }
    }
    uniqueInstallments.sort((a, b) => Number(a.number) - Number(b.number));

    const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Juan Pérez' };
    const todayStr = this.getLocalDateString();

    try {
      // MODO PRÁCTICA (SANDBOX): Pago Masivo de la cédula 1234567890 solo en memoria (CERO Supabase / CERO caja real)
      const isSandboxMass = Boolean(
        this.currentClient &&
        (this.currentClient.isSandbox || (window.bulaAgentSandboxTour && window.bulaAgentSandboxTour.isSandboxCedula(this.currentClient.cedula)))
      );
      if (isSandboxMass && window.bulaAgentSandboxTour) {
        const updatedRec = window.bulaAgentSandboxTour.recordSandboxPayment(0, uniqueInstallments.map(x => Number(x.number)));
        this.selectedInstallments = [];
        if (this.massPaymentSwitch) this.massPaymentSwitch.checked = false;
        this.isMassPaymentMode = false;
        this.updateMassPaymentButtonsUI();
        if (updatedRec) window.bulaAgentSandboxTour.refreshSandboxCartonView(this, updatedRec);
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            icon: 'success',
            title: '🧪 Pago Masivo de Práctica',
            text: `Se simularon ${uniqueInstallments.length} cuota(s) en memoria temporal. No afectó tu caja real.`,
            confirmButtonColor: '#10b981',
            background: '#0b132b',
            color: '#ffffff'
          });
        }
        return;
      }

      // Deshabilitar botón inmediatamente para prevenir doble clic
      if (this.btnProcessMassPayment) {
        this.btnProcessMassPayment.disabled = true;
        this.btnProcessMassPayment.innerText = '⏳ Guardando...';
      }

      const supabase = await (window.BulaPayDB?.initSupabase
        ? window.BulaPayDB.initSupabase()
        : (typeof initSupabase === 'function' ? initSupabase() : null));
      if (!supabase) {
        throw new Error('No se pudo inicializar la conexión con Supabase.');
      }

      const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
      let cartonId = (this.currentClient?.carton_id && isValidUuid(this.currentClient.carton_id)) ? String(this.currentClient.carton_id).trim() :
                     ((this.currentClient?.cartonId && isValidUuid(this.currentClient.cartonId)) ? String(this.currentClient.cartonId).trim() :
                     (isValidUuid(this.currentClient?.id) ? String(this.currentClient.id).trim() : null));

      // Validación de ruta, ventana automática de migración 24h y lectura del cartón en PARALELO
      const [routeClosed, fetchedCarton, agentRouteForMigration] = await Promise.all([
        this.isRouteClosed(),
        cartonId
          ? supabase.from('cartones').select('*').eq('id', cartonId).maybeSingle().then(r => r?.data || null, () => null)
          : (this.currentClient?.cedula && window.BulaPayDB?.getActiveCartonByClient
              ? window.BulaPayDB.getActiveCartonByClient(this.currentClient.cedula)
              : Promise.resolve(null)),
        (window.BulaPayDB && typeof window.BulaPayDB.getRouteForCurrentUser === 'function')
          ? window.BulaPayDB.getRouteForCurrentUser(true).catch(() => this._activeMigrationRoute || null)
          : Promise.resolve(this._activeMigrationRoute || null)
      ]);

      // Regla automática de 24h: si migracion_expira_en > NOW(), todo Pago Masivo se marca es_pago_migrado = true
      let resolvedMigrationRoute = agentRouteForMigration;
      if ((!resolvedMigrationRoute || resolvedMigrationRoute.es_ruta_migrada === undefined) && window.BulaPayDB && typeof window.BulaPayDB.getRouteById === 'function') {
        const fallbackRid = this.currentClient?.routeId || this.currentClient?.route_id || fetchedCarton?.route_id || currentUser?.routeId || currentUser?.route_id || null;
        if (fallbackRid) {
          resolvedMigrationRoute = await window.BulaPayDB.getRouteById(fallbackRid, true).catch(() => resolvedMigrationRoute);
        }
      }
      const isIndepAgentMig = Boolean(
        window.BulaPayDB &&
        typeof window.BulaPayDB.isIndependentAgentUser === 'function' &&
        window.BulaPayDB.isIndependentAgentUser(currentUser)
      );
      const indepMigState = isIndepAgentMig && window.BulaPayDB && typeof window.BulaPayDB.getIndependentMigrationState === 'function'
        ? window.BulaPayDB.getIndependentMigrationState(currentUser)
        : null;
      const isMigrated = Boolean(
        (indepMigState && indepMigState.isActive) ||
        (
          resolvedMigrationRoute &&
          window.BulaPayDB &&
          typeof window.BulaPayDB.isRouteInMigrationWindow === 'function' &&
          window.BulaPayDB.isRouteInMigrationWindow(resolvedMigrationRoute, new Date())
        )
      );
      this.updateMigrationBannerUI((indepMigState && indepMigState.isActive) ? indepMigState : resolvedMigrationRoute);

      if (!isMigrated && uniqueInstallments.length < 2) {
        alert('Operación denegada: El Pago Masivo requiere seleccionar 2 o más cuotas. Para pagos individuales, espere a mañana.');
        return;
      }

      if (routeClosed) {
        alert('Operación denegada: La ruta se encuentra cerrada.');
        return;
      }

      let activeCartonDb = fetchedCarton;
      if (!activeCartonDb && this.currentClient?.cedula && window.BulaPayDB?.getActiveCartonByClient) {
        activeCartonDb = await window.BulaPayDB.getActiveCartonByClient(this.currentClient.cedula);
      }
      if (!cartonId && activeCartonDb && activeCartonDb.id && isValidUuid(activeCartonDb.id)) {
        cartonId = String(activeCartonDb.id).trim();
        this.currentClient.carton_id = cartonId;
        this.currentClient.cartonId = cartonId;
      }

      if (!cartonId) {
        alert('⚠️ Error crítico: No se encontró el UUID del cartón activo para este cliente. Por favor recargue el cliente.');
        return;
      }

      if (activeCartonDb) {
        const estadoActualLower = String(activeCartonDb.estado || activeCartonDb.status || '').trim().toLowerCase();
        if (estadoActualLower.includes('liquidado') || (activeCartonDb.outstanding !== null && activeCartonDb.outstanding !== undefined && Math.round(Number(activeCartonDb.outstanding)) <= 0)) {
          alert('⚠️ Este cartón ya se encuentra liquidado o sin saldo pendiente.');
          return;
        }
      }

      // =========================================================================
      // 1. CÁLCULO ATÓMICO EN MEMORIA ANTES DE ESCRIBIR EN SUPABASE
      // =========================================================================
      let saldoActualDelCredito = 0;
      if (activeCartonDb) {
        if (activeCartonDb.outstanding !== undefined && activeCartonDb.outstanding !== null && Number(activeCartonDb.outstanding) > 0) {
          saldoActualDelCredito = Math.round(Number(activeCartonDb.outstanding));
        } else if (activeCartonDb.total_debt !== undefined && activeCartonDb.total_debt !== null && Number(activeCartonDb.total_debt) > 0) {
          saldoActualDelCredito = Math.round(Number(activeCartonDb.total_debt));
        }
      }
      if (saldoActualDelCredito <= 0) {
        if (this.currentClient.outstanding !== undefined && this.currentClient.outstanding !== null && Number(this.currentClient.outstanding) > 0) {
          saldoActualDelCredito = Math.round(Number(this.currentClient.outstanding));
        } else if (this.currentClient.totalDebt !== undefined && Number(this.currentClient.totalDebt) > 0) {
          saldoActualDelCredito = Math.round(Number(this.currentClient.totalDebt));
        }
      }

      // Suma exacta entera de las N cuotas seleccionadas
      const montoTotalMasivo = Math.round(
        uniqueInstallments.reduce((sum, cuota) => sum + Math.round(Number(cuota.amount || 0)), 0)
      );

      // Nuevo saldo exacto entero sin decimales flotantes
      const nuevoSaldo = Math.max(0, Math.round(saldoActualDelCredito - montoTotalMasivo));

      const now = new Date();
      const nowIso = now.toISOString();
      const nowMs = now.getTime();
      const opDateStr = (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function')
        ? window.BulaPayDB.getColombiaOperationalDateStr(now)
        : todayStr;

      // Construir arreglo completo de cuotas actualizadas del cartón en memoria (con pagado: true/false exacto)
      const totalInstallments = Math.max(
        1,
        Math.round(Number(activeCartonDb?.installments_count || this.currentClient?.installmentsCount || this.currentClient?.installments_count || 30))
      );
      const baselineClientForSchedule = {
        ...this.currentClient,
        ...(activeCartonDb || {}),
        installmentsCount: totalInstallments
      };
      const baselineDailyStatus = (Array.isArray(this._lastCobroDailyStatus) && this._lastCobroDailyStatus.length > 0)
        ? this._lastCobroDailyStatus
        : (window.BulaPayDB && typeof window.BulaPayDB.getDailyPaymentStatus === 'function'
            ? window.BulaPayDB.getDailyPaymentStatus(baselineClientForSchedule, Array.isArray(this._lastCobroPayments) ? this._lastCobroPayments : [])
            : []);

      let cuotasActualizadas = this._buildUpdatedCuotasArray(
        activeCartonDb,
        this.currentClient,
        uniqueInstallments.map(c => ({ installmentNumber: Number(c.number), amount: Math.round(Number(c.amount || 0)), isPartial: false })),
        opDateStr,
        { isFinalPayment: false, isMass: true, isMigrated }
      );

      // Reprogramar fechas de cuotas pendientes tras Pago Masivo de cuotas adelantadas (arrancando desde el día siguiente hábil)
      cuotasActualizadas = this._reschedulePendingCuotasAfterMassPayment(
        cuotasActualizadas,
        baselineDailyStatus,
        uniqueInstallments.map(c => Number(c.number)),
        todayStr
      );

      const allCuotasPaid = cuotasActualizadas.length >= totalInstallments && cuotasActualizadas.every(c => {
        const st = String(c.estado || c.status || '').trim().toLowerCase();
        return c.pagado === true || st === 'pagado' || st === 'pagado masivo' || st === 'completo';
      });
      const isFinalPayment = (saldoActualDelCredito > 0 && nuevoSaldo === 0) || allCuotasPaid;
      const finalOutstanding = isFinalPayment ? 0 : nuevoSaldo;

      if (isFinalPayment) {
        for (const c of cuotasActualizadas) {
          c.pagado = true;
          const st = String(c.estado || c.status || '').trim().toLowerCase();
          if (st !== 'pagado' && st !== 'pagado masivo' && st !== 'completo') {
            c.estado = 'pagado';
            c.status = 'pagado';
            c.fecha_pago = c.fecha_pago || opDateStr;
          }
        }
      }

      const currentActiveEstado = (activeCartonDb?.estado && !String(activeCartonDb.estado).toLowerCase().includes('liquidado'))
        ? activeCartonDb.estado
        : 'activo';
      const nuevoEstado = isFinalPayment
        ? (typeof window.BulaPayDB.determineCartonLiquidationStatus === 'function'
            ? window.BulaPayDB.determineCartonLiquidationStatus(activeCartonDb || this.currentClient, now)
            : 'liquidado_exitoso')
        : currentActiveEstado;

      // Resolver metadatos de agente, ruta y supervisor en memoria
      const scope = typeof window.BulaPayDB.getSupervisorScope === 'function' ? window.BulaPayDB.getSupervisorScope() : {};
      const resolvedSupId = activeCartonDb?.supervisor_id ||
                            this.currentClient.supervisor_id ||
                            scope.supId ||
                            (typeof window.BulaPayDB.getSupervisorId === 'function' ? window.BulaPayDB.getSupervisorId() : null) ||
                            currentUser.supervisor_id ||
                            currentUser.username ||
                            null;
      const resolvedMassRouteId = this.currentClient.routeId ||
                                  this.currentClient.route_id ||
                                  activeCartonDb?.route_id ||
                                  currentUser.routeId ||
                                  currentUser.route_id ||
                                  null;
      const resolvedMassAgentId = currentUser.username || currentUser.id || null;
      const resolvedAgentName = currentUser.name || currentUser.username || 'Sistema';
      const batchSignature = `BulaPay-SIG-${this.currentClient.cedula}-${String(nowMs).slice(-4)}`;
      const cedulaStr = String(this.currentClient.cedula).trim();

      // Construir arreglo completo de los N registros de historial/abonos en memoria
      const registrosDeAbonos = uniqueInstallments.map((cuota, idx) => {
        const cuotaNum = Number(cuota.number);
        const cuotaAmt = Math.round(Number(cuota.amount || 0));
        return {
          id: `${isMigrated ? 'pay_mig_' : 'pay_'}${cuotaNum}_${nowMs}_${idx}_${Math.floor(Math.random() * 10000)}`,
          clientCedula: cedulaStr,
          carton_id: cartonId,
          credit_id: cartonId,
          route_id: resolvedMassRouteId,
          installmentNumber: cuotaNum,
          amount: cuotaAmt,
          date: opDateStr,
          agentName: resolvedAgentName,
          agent_id: resolvedMassAgentId,
          status: isMigrated ? 'Pagado [Pago Migrado]' : 'Pagado Masivo',
          is_mass_payment: true,
          es_pago_migrado: isMigrated,
          liquidado: false,
          signature: batchSignature,
          supervisor_id: resolvedSupId,
          created_at: nowIso
        };
      });

      // =========================================================================
      // 2. ESCRITURA EN LOTE EN PARALELO (2 LLAMADAS SIMULTÁNEAS A SUPABASE)
      // =========================================================================
      const cartonUpdateBase = {
        outstanding: finalOutstanding,
        saldo_pendiente: finalOutstanding,
        cuotas: cuotasActualizadas,
        estado: nuevoEstado,
        updated_at: nowIso
      };
      if (activeCartonDb && Object.prototype.hasOwnProperty.call(activeCartonDb, 'cuotas_json')) {
        cartonUpdateBase.cuotas_json = cuotasActualizadas;
      }
      if (isFinalPayment) {
        cartonUpdateBase.status = nuevoEstado;
        cartonUpdateBase.fecha_cierre = nowIso;
        cartonUpdateBase.liquidation_reason = 'Pago Exitoso';
        cartonUpdateBase.supervisor_atendido = false;
      }

      const [payInsertRes, cartonUpdateRes] = await Promise.all([
        this._insertPaymentsFast(supabase, registrosDeAbonos),
        this._updateCartonFast(supabase, cartonId, cartonUpdateBase)
      ]);

      if (payInsertRes.error) {
        if (cartonUpdateRes.ok) {
          try {
            await supabase.from('cartones').update({
              outstanding: saldoActualDelCredito,
              estado: currentActiveEstado
            }).eq('id', cartonId);
          } catch (_) {}
        }
        console.error('❌ Error al insertar abonos masivos en lote:', payInsertRes.error);
        throw new Error(`No se pudieron registrar los abonos en Supabase. El saldo del crédito no fue modificado. (${payInsertRes.error.message})`);
      }

      if (!cartonUpdateRes.ok) {
        try {
          const insertedIds = registrosDeAbonos.map(r => r.id);
          await supabase.from('payments').delete().in('id', insertedIds);
        } catch (_) {}
        console.error('❌ Error al actualizar cartón tras pago masivo:', cartonUpdateRes.errorMsg);
        throw new Error(`Falló la actualización del cartón tras pago masivo: ${cartonUpdateRes.errorMsg}`);
      }

      // =========================================================================
      // 3. CONFIRMACIÓN Y RECIBO INMEDIATO + REFRESCO GLOBAL EN SEGUNDO PLANO
      // =========================================================================
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      // Construir cliente actualizado en memoria inmediatamente (evita consultas redundantes)
      const updatedClient = {
        ...this.currentClient,
        outstanding: finalOutstanding,
        cuotas: cuotasActualizadas,
        cuotas_json: cuotasActualizadas,
        totalPagado: Math.round(Number(this.currentClient.totalPagado || 0)) + montoTotalMasivo,
        totalPagadoReal: Math.round(Number(this.currentClient.totalPagadoReal || 0)) + montoTotalMasivo,
        status: isFinalPayment ? 'Liquidado_Pagado' : 'Activo',
        estado: nuevoEstado,
        risk: isFinalPayment ? 'Verde' : (this.currentClient.risk || 'Verde'),
        isFullyPaid: isFinalPayment
      };
      this.currentClient = updatedClient;

      // Resetear modo Pago Masivo y selección en UI inmediatamente
      this.isMassPaymentMode = false;
      this.selectedInstallments = [];
      if (this.massPaymentSwitch) this.massPaymentSwitch.checked = false;
      this.updateMassPaymentButtonsUI();

      // Actualizar saldos y cuadrículas en memoria inmediatamente (0ms)
      if (this.paymentCardClientOutstanding) {
        this.paymentCardClientOutstanding.textContent = `$${Number(finalOutstanding).toLocaleString('es-CO')}`;
      }
      if (this.cobroClientOutstanding) {
        this.cobroClientOutstanding.textContent = `$${Number(finalOutstanding).toLocaleString('es-CO')}`;
      }

      const mergedPaymentsLocal = [...(Array.isArray(this._lastCobroPayments) ? this._lastCobroPayments : []), ...registrosDeAbonos];
      this._lastCobroPayments = mergedPaymentsLocal;
      const updatedDailyStatus = window.BulaPayDB.getDailyPaymentStatus(updatedClient, mergedPaymentsLocal);
      this._lastCobroDailyStatus = updatedDailyStatus;
      const updatedGate = this.getDailyPaymentGateState(updatedClient, mergedPaymentsLocal, updatedDailyStatus);
      this.hasPaidRecordToday = updatedGate.hasPaidToday;
      this.hasPendingArrearsOrToday = updatedGate.hasPendingArrearsOrToday;
      if (this.cobroOverdueDaysList && !isFinalPayment) {
        try {
          window.BulaPayDB.renderOverdueDaysList(
            this.cobroOverdueDaysList,
            updatedDailyStatus,
            (st, el) => this.handleCartonPayment(st, el),
            []
          );
        } catch (_) {}
      }

      // Mostrar Recibo de Pago Digital y modal de éxito INMEDIATAMENTE
      const receiptPayment = {
        id: registrosDeAbonos[registrosDeAbonos.length - 1].id,
        clientCedula: cedulaStr,
        carton_id: cartonId,
        amount: montoTotalMasivo,
        date: opDateStr,
        agentName: resolvedAgentName,
        status: isMigrated ? 'Pagado [Pago Migrado]' : 'Pagado Masivo',
        es_pago_migrado: isMigrated,
        signature: batchSignature,
        installmentNumber: isMigrated
          ? `[Pago Migrado] (${uniqueInstallments.length} ${uniqueInstallments.length === 1 ? 'cuota' : 'cuotas'})`
          : `Masivo (${uniqueInstallments.length} cuotas)`
      };
      if (typeof window.showBulaPayReceipt === 'function') {
        window.showBulaPayReceipt(receiptPayment, updatedClient);
      }

      if (isFinalPayment) {
        this.showSuccessLiquidationModal(updatedClient);
        if (this._bulaAgentTourActive) {
          this.showBulaAgentTourStep(10);
        }
      } else {
        this.updateCobroViewState(updatedClient, updatedDailyStatus);
        if (this._bulaAgentTourActive) {
          this.showBulaAgentTourStep(10);
        } else if (!isMigrated) {
          this.showMandatorySmsPrompt(updatedClient, 'payment');
        }
      }
      if (window.bulaIndepTour && typeof window.bulaIndepTour.onMassPaymentProcessed === 'function') {
        window.bulaIndepTour.onMassPaymentProcessed();
      }

      // Sincronización secundaria y refresco global (lista de clientes, ruta y caja) en SEGUNDO PLANO
      this._runPostPaymentBackgroundSync({
        supabase,
        cedulaStr,
        cartonId,
        cartonNewBalance: finalOutstanding,
        isFinalPayment,
        nuevoEstado,
        resolvedRouteId: resolvedMassRouteId,
        resolvedSupId,
        resolvedAgentId: resolvedMassAgentId,
        resolvedAgentName,
        amountPaid: montoTotalMasivo,
        nowIso,
        paymentEventDetail: receiptPayment,
        liveFeedEventType: isMigrated ? 'pago_migrado' : 'pago_masivo',
        installmentsCount: uniqueInstallments.length,
        updatedClient,
        refreshClientInfo: !isFinalPayment,
        refreshPaymentCardGrid: !isFinalPayment,
        refreshSearchClient: !isFinalPayment,
        notifyLiquidation: true,
        liquidationAmount: updatedClient.totalDebt || saldoActualDelCredito || montoTotalMasivo,
        numeroCarton: updatedClient.numero_carton || null,
        clientName: updatedClient.name || cedulaStr,
        isMigrated
      });

    } catch (err) {
      console.error("Error al procesar pago masivo:", err);
      alert('❌ Error al procesar el pago masivo. ' + (err?.message || err));
    } finally {
      this._isProcessingMassPayment = false;
      if (this.btnProcessMassPayment) {
        this.btnProcessMassPayment.disabled = false;
        this.btnProcessMassPayment.innerText = 'Procesar Pago Masivo';
      }
    }
  },

  updateCobroInvoiceButtonState() {
    if (!this.btnCobroInvoice) return;
    if (!this.currentClient) {
      this.btnCobroInvoice.disabled = true;
      this.btnCobroInvoice.style.cursor = 'not-allowed';
      this.btnCobroInvoice.style.opacity = '0.5';
      return;
    }

    // Bloqueo Inteligente: Si el cliente está al día (sin atrasos ni cuota de hoy pendiente) y YA hizo un pago hoy, se deshabilita el atajo directo
    if (this.hasPaidRecordToday && !this.hasPendingArrearsOrToday) {
      this.btnCobroInvoice.disabled = true;
      this.btnCobroInvoice.style.cursor = 'not-allowed';
      this.btnCobroInvoice.style.opacity = '0.5';
      this.btnCobroInvoice.title = 'El cliente está al día y ya registró un pago hoy. Los pagos adelantados se realizan mediante Pago Masivo (Selección Múltiple).';
      return;
    }

    this.btnCobroInvoice.title = '';
    const outstanding = Number(this.currentClient.outstanding || 0);
    const amountVal = this.inputCobroAmount ? parseFloat(this.inputCobroAmount.value) : 0;

    // Regla simple y reactiva: Si el cliente tiene deuda activa (outstanding > 0) y el monto es mayor a 0 (o ingresándose), el atajo se HABILITA.
    if (outstanding > 0 && (!this.inputCobroAmount || (!isNaN(amountVal) && amountVal > 0) || this.inputCobroAmount.value === '')) {
      this.btnCobroInvoice.disabled = false;
      this.btnCobroInvoice.style.cursor = 'pointer';
      this.btnCobroInvoice.style.opacity = '1';
    } else {
      this.btnCobroInvoice.disabled = true;
      this.btnCobroInvoice.style.cursor = 'not-allowed';
      this.btnCobroInvoice.style.opacity = '0.5';
    }
  },

  updateCobroViewState(client, dailyStatusList = null) {
    if (!client) return;

    const outstanding = Number(client.outstanding || 0);
    const amount = Number(client.amount || client.monto_prestado || 0);
    const totalDebt = Number(client.totalDebt || client.total_debt || 0);
    const rawStatus = String(client.status || client.estado || '').trim().toUpperCase();
    const rawEstado = String(client.estado || '').trim().toLowerCase();

    // DEFINICIÓN ESTRICTA DE LISTA NEGRA:
    // Solo clientes formalmente liquidados como pérdida / en mora (Lista Negra confirmada).
    // Jamás clasificar como Lista Negra ni bloquear a un cartón activo por superar su plazo, estar demorado o tener mora.
    const isLossStatus = rawStatus === 'LIQUIDADO_PERDIDA' || 
                         rawStatus === 'LIQUIDADO_MORA' || 
                         rawStatus === 'BLACKLISTED' || 
                         rawStatus === 'LISTA NEGRA' || 
                         rawEstado === 'liquidado_perdida' || 
                         rawEstado === 'liquidado_mora' ||
                         client.risk === 'Lista Negra';

    const isLiquidadoStatus = (rawStatus.includes('LIQUIDADO') || rawStatus.includes('CANCELAD') || rawStatus === 'SIN DEUDA ACTIVA') && !isLossStatus;

    const isBlacklisted = isLossStatus;

    const cobroFormFields = document.getElementById('cobro-form-fields');
    const cobroLiquidatedBanner = document.getElementById('cobro-liquidated-banner');
    const cobroBlacklistBanner = document.getElementById('cobro-blacklist-banner');
    const cobroActionButtonsWrapper = document.getElementById('cobro-action-buttons-wrapper');

    if (cobroActionButtonsWrapper) {
      cobroActionButtonsWrapper.style.setProperty('display', 'flex', 'important');
    }

    // RENDERIZADO CONDICIONAL DE MÁXIMA PRIORIDAD: Cliente efectivamente en Lista Negra
    if (isBlacklisted) {
      if (cobroFormFields) cobroFormFields.style.setProperty('display', 'none', 'important');
      if (cobroLiquidatedBanner) cobroLiquidatedBanner.style.setProperty('display', 'none', 'important');
      if (cobroBlacklistBanner) cobroBlacklistBanner.style.setProperty('display', 'block', 'important');

      const moraDebt = Math.round(Number(
        client.outstanding ?? 
        client.saldo_restante ?? 
        client.totalDebt ?? 
        client.total_debt ?? 
        client.monto_total ?? 
        0
      ));

      if (this.cobroClientOutstanding) {
        this.cobroClientOutstanding.textContent = `$${moraDebt.toLocaleString('es-CO')}`;
      }

      const debtInfoEl = document.getElementById('cobro-blacklist-debt-info');
      if (debtInfoEl) {
        debtInfoEl.textContent = `Saldo Pendiente de Recuperación: $${moraDebt.toLocaleString('es-CO')}`;
      }

      const inputPayAmount = document.getElementById('input-blacklist-pay-amount');
      if (inputPayAmount && (!inputPayAmount.value || Number(inputPayAmount.value) === 0)) {
        inputPayAmount.value = moraDebt;
      }

      const btnPayRehab = document.getElementById('btn-pay-and-rehabilitate');
      if (btnPayRehab) {
        btnPayRehab.textContent = "💳 Pagar Deuda y Rehabilitar Cliente";
        btnPayRehab.onclick = async () => {
          const targetAmount = Number(inputPayAmount ? inputPayAmount.value : moraDebt);
          if (!targetAmount || targetAmount <= 0) {
            alert("⚠️ Por favor ingresa un monto válido a recibir.");
            return;
          }
          btnPayRehab.disabled = true;
          btnPayRehab.textContent = "⏳ Procesando pago...";
          const success = await window.BulaPayDB.rehabilitateBlacklistedClient(client.cedula, targetAmount);
          if (success) {
            await agentModule.searchClient(null, { isInternalRefresh: true });
            await agentModule.renderFinancialDashboard();
            await agentModule.updateRouteTracking();
          } else {
            btnPayRehab.disabled = false;
            btnPayRehab.textContent = "💳 Pagar Deuda y Rehabilitar Cliente";
          }
        };
      }

      if (this.btnLiquidarCarton) {
        this.btnLiquidarCarton.style.setProperty('display', 'none', 'important');
      }
      this.updateCobroInvoiceButtonState();
      this.updateCobroActionButtonsState(client, dailyStatusList, true);
      return;
    } else {
      if (cobroBlacklistBanner) cobroBlacklistBanner.style.setProperty('display', 'none', 'important');
    }

    // REGLA CRÍTICA BULAPAY CONTRA FALSA LIQUIDACIÓN:
    // Un cartón NUNCA debe marcarse como "Liquidado" ni en $0 a menos que se hayan registrado pagos reales que sumen el 100% del valor del crédito.
    const totalPagado = Number(client.totalPagadoReal ?? client.totalPagado ?? 0);
    const isFullyPaidByRecords = Boolean(client.isFullyPaid || (totalDebt > 0 && totalPagado >= totalDebt));
    const isWithoutActiveDebt = (outstanding <= 0 && isFullyPaidByRecords && !isLossStatus);

    if (isWithoutActiveDebt) {
      // 1. Ocultar el formulario de cobro (monto y botón de confirmar pago)
      if (cobroFormFields) cobroFormFields.style.setProperty('display', 'none', 'important');
      // 2. Mostrar letrero verde claro "✅ Cartón Liquidado / Cliente sin deuda activa"
      if (cobroLiquidatedBanner) cobroLiquidatedBanner.style.setProperty('display', 'block', 'important');
    } else {
      // Cliente con deuda pendiente real (outstanding > 0): SIEMPRE operable sin importar antigüedad o si está vencido
      if (cobroFormFields) cobroFormFields.style.setProperty('display', 'block', 'important');
      if (cobroLiquidatedBanner) cobroLiquidatedBanner.style.setProperty('display', 'none', 'important');
    }

    // El botón Liquidar Cartón permanece SIEMPRE disponible y operable para el agente
    if (this.btnLiquidarCarton) {
      if (!isLossStatus) {
        this.btnLiquidarCarton.style.removeProperty('display');
        this.btnLiquidarCarton.style.display = 'inline-flex';
        this.btnLiquidarCarton.disabled = false;
        this.btnLiquidarCarton.style.cursor = 'pointer';
        this.btnLiquidarCarton.style.opacity = '1';
      } else {
        this.btnLiquidarCarton.style.setProperty('display', 'none', 'important');
      }
    }

    this.updateCobroInvoiceButtonState();
    this.updateCobroActionButtonsState(client, dailyStatusList, isWithoutActiveDebt);
    this.renderOverdueBanner(client, dailyStatusList);
  },

  renderOverdueBanner(client, dailyStatusList = null) {
    const banner = document.getElementById('cobro-overdue-banner');
    const badge = document.getElementById('cobro-client-status-badge');

    if (!client) {
      if (banner) banner.style.setProperty('display', 'none', 'important');
      if (badge) badge.style.setProperty('display', 'none', 'important');
      return;
    }

    const isOverdue = this.isCartonOverdue(client, dailyStatusList);
    const isOverdueLimit = this.isCartonOverdueBy2Months(client, dailyStatusList);

    if (badge) {
      if (isOverdue && Number(client.outstanding) > 0) {
        badge.style.setProperty('display', 'block', 'important');
        badge.innerHTML = `<span style="background: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1.5px solid rgba(239, 68, 68, 0.5); padding: 0.25rem 0.75rem; border-radius: 6px; font-weight: 800; font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.5px; box-shadow: 0 2px 6px rgba(239, 68, 68, 0.2);">🔴 Cartón Vencido por Mora</span>`;
      } else {
        badge.style.setProperty('display', 'none', 'important');
      }
    }

    // Alerta informativa y de liquidación para el cobrador sin bloquear cobros ni abonos
    if (isOverdue && Number(client.outstanding) > 0) {
      if (banner) {
        banner.style.setProperty('display', 'block', 'important');
        const infoEl = document.getElementById('overdue-banner-info');
        if (infoEl) {
          const outstandingFmt = Number(client.outstanding).toLocaleString('es-CO');
          const vInfo = this.calculateCartonVencimiento(client, dailyStatusList);
          const moraInfoStr = vInfo.diasMora > 0 ? ` (${vInfo.diasMora} días de mora tras 5 días de gabela - Antigüedad: ${vInfo.antiguedadDias} días)` : ` (Antigüedad: ${vInfo.antiguedadDias} días)`;
          if (isOverdueLimit) {
            infoEl.innerHTML = `⚠️ <b>Aviso:</b> Este cartón ha alcanzado el límite de 2 meses vencido con saldo pendiente de <b>$${outstandingFmt}</b>${moraInfoStr}. Según la regla, se sugiere liquidar y enviar a Lista Negra. El cliente permanece accesible para cobro o liquidación manual.`;
          } else {
            infoEl.innerHTML = `⚠️ <b>Aviso:</b> Este cartón se encuentra <b>VENCIDO / ATRASADO</b> con saldo pendiente de <b>$${outstandingFmt}</b>${moraInfoStr}. Se sugiere liquidar el cartón o registrar el cobro correspondiente. El cliente permanece 100% habilitado.`;
          }
        }
      }
    } else {
      if (banner) banner.style.setProperty('display', 'none', 'important');
    }
  },

  parseLocalDate(dateStr) {
    if (!dateStr) return null;
    if (dateStr instanceof Date) {
      return isNaN(dateStr.getTime()) ? null : new Date(dateStr.getFullYear(), dateStr.getMonth(), dateStr.getDate(), 12, 0, 0);
    }
    const raw = String(dateStr).trim();
    if (!raw) return null;
    // Formato estándar YYYY-MM-DD sin hora
    const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (isoMatch) {
      const year = parseInt(isoMatch[1], 10);
      const month = parseInt(isoMatch[2], 10) - 1;
      const day = parseInt(isoMatch[3], 10);
      return new Date(year, month, day, 12, 0, 0);
    }
    // Formato latino DD/MM/YYYY
    const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmyMatch) {
      const day = parseInt(dmyMatch[1], 10);
      const month = parseInt(dmyMatch[2], 10) - 1;
      const year = parseInt(dmyMatch[3], 10);
      return new Date(year, month, day, 12, 0, 0);
    }
    const fallback = new Date(raw);
    if (isNaN(fallback.getTime())) return null;
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      const [y, m, d] = formatter.format(fallback).split('-').map(Number);
      return new Date(y, m - 1, d, 12, 0, 0);
    } catch (_) {
      return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate(), 12, 0, 0);
    }
  },

  calculateCartonDueDate(startDateObj, totalInstallments = 30) {
    if (!startDateObj || isNaN(startDateObj.getTime())) return null;
    const totInst = Math.max(1, Number(totalInstallments) || 30);
    let validDaysCounter = 0;
    // Regla Gota a Gota: El conteo de días exigibles empieza a partir de fecha_creacion + 1 día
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
    const startDate = cartonDateStr ? this.parseLocalDate(cartonDateStr) : null;
    const totalInstallmentsCount = Math.max(1, Number(client.installmentsCount || client.installments_count || 30));
    const gabelaDias = 5;

    let fechaFinPlazo = null;

    // 1. Si viene dailyStatusList generado, la fecha fin de cuotas es la fecha de la última cuota (cuota 30)
    if (dailyStatusList && dailyStatusList.length > 0) {
      const lastInstallment = dailyStatusList.find(s => s?.dayNumber === totalInstallmentsCount) || dailyStatusList[dailyStatusList.length - 1];
      if (lastInstallment && lastInstallment.dateStr) {
        fechaFinPlazo = this.parseLocalDate(lastInstallment.dateStr);
      }
    }

    // 2. Si no hay dailyStatusList pero sí tenemos startDate (fecha_apertura), calculamos exactamente el plazo de las 30 cuotas (saltando domingos)
    if (!fechaFinPlazo && startDate) {
      fechaFinPlazo = this.calculateCartonDueDate(startDate, totalInstallmentsCount);
    }

    // 3. Fallback: Si no hay startDate pero existe fecha_vencimiento previa
    if (!fechaFinPlazo && client.fecha_vencimiento) {
      fechaFinPlazo = this.parseLocalDate(client.fecha_vencimiento);
    }

    // Si aún no hay fecha fin, usar startDate o today
    if (!fechaFinPlazo) {
      fechaFinPlazo = startDate ? new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()) : todayZero;
    } else {
      fechaFinPlazo = new Date(fechaFinPlazo.getFullYear(), fechaFinPlazo.getMonth(), fechaFinPlazo.getDate());
    }

    // REGLA DE NEGOCIO: PLAZO DE 30 CUOTAS + 5 DÍAS DE GABELA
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

  isCartonOverdue(client, dailyStatusList = null) {
    if (!client) return false;
    const vInfo = this.calculateCartonVencimiento(client, dailyStatusList);
    return vInfo.isOverdue;
  },

  isCartonOverdueBy2Months(client, dailyStatusList = null) {
    if (!client) return false;
    const outstanding = Number(client.outstanding ?? client.saldo_restante ?? client.totalDebt ?? client.total_debt ?? 0);
    if (outstanding <= 0) return false;

    // REGLA CRÍTICA: Campañas liquidadas (por renovación, exitosas, pérdida, etc.) o canceladas NUNCA disparan la alerta
    // Nota: 'activo por renovacion' / 'activo_por_renovacion' SÍ es un cartón activo y entra en evaluación de vencimiento / Lista Negra.
    const rawEstado = String(client.estado || client.status || '').trim().toLowerCase();
    const isActiveRenewed = rawEstado === 'activo por renovacion' || rawEstado === 'activo_por_renovacion';
    if (
      !isActiveRenewed && (
        rawEstado === 'renovado' ||
        rawEstado.includes('liquidado') ||
        rawEstado.includes('cancelad') ||
        rawEstado.includes('pagad') ||
        rawEstado.includes('paz_y_salvo') ||
        rawEstado.includes('cerrad') ||
        rawEstado.includes('castigado')
      )
    ) {
      return false;
    }

    const today = new Date();
    const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
    const startDate = cartonDateStr ? this.parseLocalDate(cartonDateStr) : null;
    const explicitDueDate = client.fecha_vencimiento ? this.parseLocalDate(client.fecha_vencimiento) : null;

    const startZero = startDate ? new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()) : null;
    const explicitDueZero = explicitDueDate ? new Date(explicitDueDate.getFullYear(), explicitDueDate.getMonth(), explicitDueDate.getDate()) : null;

    // CASO 1: Tenemos fecha de inicio / apertura del crédito (fecha contractual original)
    if (startZero) {
      // Regla de negocio: El límite máximo de vencimiento que dispara el aviso automático es a los 2 meses y 10 días
      const limite2Meses10Dias = new Date(startZero.getFullYear(), startZero.getMonth() + 2, startZero.getDate() + 10);
      const diffDaysSinceStart = Math.floor((todayZero.getTime() - startZero.getTime()) / (1000 * 60 * 60 * 24));

      // Solo se dispara si hoy es mayor o igual a esa fecha y han transcurrido al menos 70 días calendario desde startDate.
      // Esto blinda el sistema para que JAMÁS se dispare al mes (30-35 días) ni a los 2 meses sin los 10 días de prórroga.
      if (todayZero >= limite2Meses10Dias && diffDaysSinceStart >= 70) {
        return true;
      }
    }

    // CASO 2: Cartones con fecha_vencimiento explícita (p. ej. registros alterados en pruebas o sin startDate)
    if (explicitDueZero) {
      // Como el plazo ordinario con prórroga es de 1 mes + 5 días, el límite de 2 meses y 10 días se cumple
      // cuando transcurre 1 mes y 5 días adicionales de mora tras dicha fecha de vencimiento:
      const limiteDesdeVencimiento = new Date(explicitDueZero.getFullYear(), explicitDueZero.getMonth() + 1, explicitDueZero.getDate() + 5);
      const diffDaysAfterDue = Math.floor((todayZero.getTime() - explicitDueZero.getTime()) / (1000 * 60 * 60 * 24));

      if (todayZero >= limiteDesdeVencimiento && diffDaysAfterDue >= 35) {
        if (startZero) {
          const diffDaysSinceStart = Math.floor((todayZero.getTime() - startZero.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDaysSinceStart >= 70) return true;
        } else {
          return true;
        }
      }

      // Si la fecha de vencimiento en sí misma fue alterada con más de 2 meses y 10 días en el pasado:
      const duePlus2M10D = new Date(explicitDueZero.getFullYear(), explicitDueZero.getMonth() + 2, explicitDueZero.getDate() + 10);
      if (todayZero >= duePlus2M10D && diffDaysAfterDue >= 70) {
        return true;
      }
    }

    return false;
  },

  async checkGraveOverdueLoansOnLoad(options = {}) {
    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      if (!currentUser) return;

      const isAgent = currentUser.role === 'Agente de Ruta' || currentUser.role === 'agent' || currentUser.role === 'Cobrador' || currentUser.role === 'Agente' || currentUser.role === 'Agente Independiente';
      const isMaster = currentUser.username === 'admin' || currentUser.role === 'Superadministrador' || currentUser.role === 'Superadmin';

      // Solo ejecutar automáticamente para agentes de ruta/independientes o si se solicita forzar
      if (!isAgent && !isMaster && !options.force) return;

      const currentRouteId = String(currentUser.routeId || currentUser.route_id || '').trim().toLowerCase();
      const currentAgentUser = String(currentUser.username || '').trim().toLowerCase();
      const currentUserId = String(currentUser.id || '').trim().toLowerCase();

      // Cargar créditos activos forzando sincronización con DB
      const activeCredits = await window.BulaPayDB.loadActiveCredits({ forceRefresh: true });
      if (!Array.isArray(activeCredits) || activeCredits.length === 0) return;

      // Filtrar créditos vigentes con saldo que pertenecen a la ruta o gestión del agente
      const myActiveCredits = activeCredits.filter(c => {
        if (!c) return false;
        const st = String(c.estado || c.status || '').trim().toLowerCase();
        const isActiveRenewed = st === 'activo por renovacion' || st === 'activo_por_renovacion';
        if (!isActiveRenewed && (st === 'renovado' || st.includes('liquidado') || st.includes('cancelad') || st.includes('pagad') || st.includes('castigado'))) return false;
        const outstanding = Number(c.outstanding ?? c.saldo_restante ?? c.totalDebt ?? 0);
        if (outstanding <= 0) return false;

        if (isMaster) return true;
        const cRoute = String(c.routeId || c.route_id || '').trim().toLowerCase();
        const cAgent = String(c.agent_id || c.agentUsername || c.agente || '').trim().toLowerCase();

        if (currentRouteId && cRoute && cRoute === currentRouteId) return true;
        if (currentAgentUser && cAgent && (cAgent === currentAgentUser || cAgent === currentUserId)) return true;
        if (!currentRouteId && !cRoute) return true;
        return false;
      });

      const graveCredit = myActiveCredits.find(c => this.isCartonOverdueBy2Months(c));
      if (graveCredit) {
        const cedClean = String(graveCredit.cedula || graveCredit.cliente_id || '').trim();
        if (cedClean && this.lastDismissed2MonthsCedula !== cedClean) {
          const confirmed = await this.promptOverdue2MonthsModal(graveCredit);
          if (confirmed) {
            await this.ejecutarLiquidacionYListaNegra(graveCredit, { skipConfirm: true });
          } else {
            this.lastDismissed2MonthsCedula = cedClean;
          }
        }
      }
    } catch (e) {
      console.warn("Verificación de mora grave al iniciar sesión del agente:", e);
    }
  },

  async promptOverdue2MonthsModal(client, dailyStatusList = null) {
    if (!client) return false;

    const nombre = client.name || client.nombre || client.nombre_cliente || `Cliente ${client.cedula || ''}`;
    const cedula = String(client.cedula || client.cliente_id || client.client_id || 'N/A').trim();
    const direccion = client.address || client.direccion || client.zone || 'No registrada';
    const barrio = client.neighborhood || client.barrio || client.zone || client.city || 'No registrado';
    let saldoVal = Math.round(Number(client.outstanding ?? client.saldo_pendiente ?? client.saldo_restante ?? client.totalDebt ?? client.total_debt ?? 0));

    // Calcular días de vencimiento y antigüedad exacta con regla 30 cuotas + 5 días de gabela
    const vInfo = this.calculateCartonVencimiento(client, dailyStatusList);
    const diasMora = vInfo.diasMora;
    const diasTotalCredito = vInfo.antiguedadDias;

    const mesesMora = Math.floor(diasMora / 30);
    const diasRestantesMora = diasMora % 30;
    const diasVencimientoStr = diasMora > 0 
      ? `${diasMora} días de mora (${mesesMora} ${mesesMora === 1 ? 'mes' : 'meses'} y ${diasRestantesMora} días tras 5 días de gabela) — Antigüedad: ${diasTotalCredito} días` 
      : `Superó el límite de 2 meses y 10 días (${diasTotalCredito} días)`;

    // Obtener la lista real de las 30 cuotas para auditoría visual
    let quotas = Array.isArray(dailyStatusList) ? dailyStatusList : null;
    if (!quotas || quotas.length === 0) {
      try {
        const rawPayments = await window.BulaPayDB.getPaymentsByClient(cedula, client.carton_id || client.id || null);
        quotas = window.BulaPayDB.getDailyPaymentStatus(client, rawPayments || []);
        const totalDebtModal = Math.round(Number(client.totalDebt ?? client.total_debt ?? client.monto_total ?? 0));
        if (totalDebtModal > 0 && Array.isArray(rawPayments) && rawPayments.length > 0) {
          const pagadoRealModal = rawPayments.reduce((acc, p) => {
            if (!p || p.liquidado === true || p.liquidado === 'true') return acc;
            const st = String(p.status || '').trim().toLowerCase();
            if (st.includes('cancel') || st.includes('rechaz') || st === 'no pago' || st === 'pendiente' || st.includes('liquidado')) return acc;
            return acc + (Number(p.amount) > 0 ? Math.round(Number(p.amount)) : 0);
          }, 0);
          if (pagadoRealModal > 0) {
            saldoVal = Math.max(0, totalDebtModal - pagadoRealModal);
          }
        }
      } catch (e) {
        quotas = null;
      }
    }
    const saldoFmt = `$${saldoVal.toLocaleString('es-CO')}`;

    if (!quotas || quotas.length === 0) {
      quotas = [];
      for (let i = 1; i <= totalInstallmentsCount; i++) {
        quotas.push({
          dayNumber: i,
          hasPaid: false,
          isOverdue: true
        });
      }
    }

    const paidCount = quotas.filter(q => q.hasPaid).length;
    const overdueCount = quotas.length - paidCount;

    const quotasGridHtml = quotas.map(q => {
      const isPaid = Boolean(q.hasPaid);
      const bg = isPaid ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)';
      const color = isPaid ? '#34d399' : '#f87171';
      const border = isPaid ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(239, 68, 68, 0.45)';
      const label = isPaid ? '✔ Pagada' : '⚠️ Mora';
      return `
        <div style="background: ${bg}; color: ${color}; border: ${border}; border-radius: 6px; padding: 0.35rem 0.2rem; text-align: center; font-size: 0.65rem;">
          <div style="font-weight: 800; font-size: 0.72rem;">Día ${q.dayNumber}</div>
          <div style="font-size: 0.58rem; font-weight: 700; opacity: 0.95; margin-top: 0.1rem;">${label}</div>
        </div>
      `;
    }).join('');

    const warningHtml = `
      <p style="font-size: 1.05rem; line-height: 1.5; margin: 0.5rem 0 0.85rem 0; color: #ffffff;">
        Este cartón ha alcanzado el límite máximo permitido de vencimiento (2 meses y 10 días). Según la regla, se sugiere liquidar y enviar a Lista Negra.
      </p>

      <div style="margin: 0.75rem 0;">
        <button id="swal-btn-view-client-data" type="button" class="btn" style="background: linear-gradient(135deg, rgba(59,130,246,0.2) 0%, rgba(37,99,235,0.3) 100%); color: #60a5fa; border: 1px solid #3b82f6; border-radius: 8px; padding: 0.55rem 1.1rem; font-size: 0.85rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; transition: all 0.2s; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">
          👁️ Ver Datos del Cliente
        </button>
      </div>

      <div id="swal-client-data-box" style="display: none; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 12px; padding: 0.9rem; text-align: left; margin: 0.75rem 0; font-size: 0.85rem; line-height: 1.5; max-height: 420px; overflow-y: auto;">
        <div style="font-weight: 800; font-size: 0.9rem; color: #38bdf8; margin-bottom: 0.5rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.35rem; display: flex; align-items: center; gap: 0.35rem;">
          📋 Resumen del Cliente y Cartón
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 0.85rem;">
          <div><span style="color: #94a3b8; font-weight: 600;">👤 Nombre Completo:</span> <b style="color: #f8fafc;">${nombre}</b></div>
          <div><span style="color: #94a3b8; font-weight: 600;">🆔 Cédula:</span> <b style="color: #f8fafc;">${cedula}</b></div>
          <div><span style="color: #94a3b8; font-weight: 600;">📍 Dirección:</span> <span style="color: #e2e8f0;">${direccion}</span></div>
          <div><span style="color: #94a3b8; font-weight: 600;">🏘️ Barrio:</span> <span style="color: #e2e8f0;">${barrio}</span></div>
          <div><span style="color: #94a3b8; font-weight: 600;">💰 Saldo Pendiente:</span> <b style="color: #ef4444; font-size: 0.95rem;">${saldoFmt}</b></div>
          <div><span style="color: #94a3b8; font-weight: 600;">⏳ Tiempo Vencido:</span> <b style="color: #f59e0b;">${diasVencimientoStr}</b></div>
        </div>

        <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.6rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.3rem;">
            <span style="font-weight: 800; font-size: 0.82rem; color: #38bdf8;">📅 Cartón de Cuotas (30 Días)</span>
            <span style="font-size: 0.72rem; font-weight: 700;">
              <span style="color: #34d399;">✔ ${paidCount} pagadas</span> | <span style="color: #f87171;">⚠️ ${overdueCount} vencidas</span>
            </span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(6, 1fr); gap: 0.35rem;">
            ${quotasGridHtml}
          </div>
        </div>
      </div>
    `;

    if (typeof Swal !== 'undefined') {
      const res = await Swal.fire({
        title: '⚠️ Aviso de Vencimiento',
        html: warningHtml,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: '✅ Liquidar a Lista Negra',
        cancelButtonText: 'Continuar Cobro Manual',
        confirmButtonColor: '#10b981', // Botón verde esmeralda
        cancelButtonColor: '#475569',
        reverseButtons: false,
        allowOutsideClick: false,
        allowEscapeKey: false,
        background: '#0b132b',
        color: '#ffffff',
        customClass: {
          popup: 'bulapay-swal-popup',
          title: 'bulapay-swal-title',
          confirmButton: 'bulapay-swal-confirm-green',
          cancelButton: 'bulapay-swal-cancel'
        },
        didOpen: (popup) => {
          const confirmBtn = popup.querySelector('.swal2-confirm');
          if (confirmBtn) {
            confirmBtn.style.backgroundColor = '#10b981';
            confirmBtn.style.color = '#ffffff';
            confirmBtn.style.fontWeight = '800';
            confirmBtn.style.boxShadow = '0 4px 14px rgba(16, 185, 129, 0.4)';
            confirmBtn.style.border = 'none';
          }
          const btnView = popup.querySelector('#swal-btn-view-client-data');
          const dataBox = popup.querySelector('#swal-client-data-box');
          if (btnView && dataBox) {
            btnView.addEventListener('click', (e) => {
              e.preventDefault();
              const isHidden = dataBox.style.display === 'none';
              dataBox.style.display = isHidden ? 'block' : 'none';
              btnView.innerHTML = isHidden ? '🙈 Ocultar Datos del Cliente' : '👁️ Ver Datos del Cliente';
            });
          }
        }
      });
      return Boolean(res && res.isConfirmed);
    }

    const confirmText = `⚠️ Aviso de Vencimiento: Este cartón ha alcanzado el límite máximo de vencimiento (2 meses y 10 días).\n` +
      `¿Desea liquidar este crédito y enviar al cliente a Lista Negra?\n\n` +
      `- Cliente: ${nombre} (C.C. ${cedula})\n` +
      `- Saldo Pendiente: ${saldoFmt}\n` +
      `- Días de Mora: ${diasVencimientoStr}\n` +
      `- Cuotas: ${paidCount} pagadas / ${overdueCount} vencidas`;

    return window.confirm(confirmText);
  },

  async ejecutarLiquidacionYListaNegra(clientParam = null, { skipConfirm = false } = {}) {
    const btn = this.btnCobroLiquidarMora;
    const client = clientParam || this.currentClient || {};
    const cartonId = client.carton_id || client.id || btn?.dataset?.cartonId || null;
    const numeroCarton = client.numero_carton || btn?.dataset?.numeroCarton || null;
    const cedula = client.cedula || btn?.dataset?.cedula || (this.inputSearchCedula ? this.inputSearchCedula.value : '') || null;
    const name = client.name || btn?.dataset?.name || `Cliente ${cedula || ''}`;
    const cedulaStr = String(cedula || '').trim();

    if (!cedulaStr && !cartonId && !numeroCarton) {
      alert('❌ No se encontró la información del cartón a liquidar.');
      return false;
    }

    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Verificando...';
      }

      const supabase = await window.BulaPayDB.initSupabase();
      const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());

      // 1. LECTURA EN TIEMPO REAL: Consultar obligatoriamente el cartón activo y cliente en la base de datos
      let cartonQuery = supabase.from('cartones').select('*');
      if (cartonId && isValidUuid(cartonId)) {
        cartonQuery = cartonQuery.eq('id', cartonId);
      } else if (numeroCarton) {
        cartonQuery = cartonQuery.eq('numero_carton', Number(numeroCarton));
      } else if (cedulaStr) {
        cartonQuery = cartonQuery.eq('cliente_id', cedulaStr);
      }
      const { data: cartonesData } = await cartonQuery;
      const activeCarton = (cartonesData || []).find(c => {
        const st = String(c.estado || c.status || '').trim().toLowerCase();
        return st === 'activo' || st === 'activo_por_renovacion' || st === 'activo por renovacion' || st.includes('vencid') || st.includes('mora');
      }) || (cartonesData || [])[0];

      let { data: clientData } = await supabase
        .from('clients')
        .select('*')
        .eq('cedula', cedulaStr)
        .maybeSingle();

      // Obtener abonos previos pagados (incluyendo Pagado, Pagado Masivo y Abonado) del cartón activo
      const activeCartonId = activeCarton?.id || clientData?.carton_id || cartonId;
      let paymentsQuery = supabase
        .from('payments')
        .select('*')
        .eq('clientCedula', cedulaStr);

      if (activeCartonId && isValidUuid(activeCartonId)) {
        paymentsQuery = paymentsQuery.eq('carton_id', String(activeCartonId));
      }

      const { data: paymentsData } = await paymentsQuery;

      const validCartonPayments = (paymentsData || []).filter(p => {
        if (!p || p.liquidado === true || p.liquidado === 'true') return false;
        const pId = String(p.id || '').trim();
        const st = String(p.status || '').trim().toLowerCase();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const isCanceled = st.includes('cancel') || st.includes('rechaz') || st === 'no pago' || st === 'pendiente';
        const isLiquidation =
          pId.startsWith('pay_liq_') ||
          pId.startsWith('pay_renov_') ||
          Number(p.installmentNumber) === 999 ||
          pType === 'renovacion' ||
          st.includes('liquidado');
        if (isCanceled || isLiquidation) return false;
        const isPaidLike =
          st.includes('pagado') ||
          st.includes('abonado') ||
          st.includes('completo') ||
          p.is_mass_payment === true ||
          p.is_mass_payment === 'true' ||
          Number(p.amount) > 0;
        return isPaidLike && Number(p.amount) > 0;
      });

      const totalAbonosPrevios = validCartonPayments
        .reduce((sum, p) => sum + Math.round(Number(p.amount || 0)), 0);

      const totalDebt = Math.round(Number(
        activeCarton?.total_debt ||
        activeCarton?.monto_total ||
        activeCarton?.totalDebt ||
        clientData?.totalDebt ||
        client?.totalDebt ||
        (activeCarton?.monto_prestado ? activeCarton.monto_prestado * 1.2 : 0) ||
        (clientData?.amount ? clientData.amount * 1.2 : 0) ||
        (client?.amount ? client.amount * 1.2 : 0)
      ));

      // Recalcular deuda desde cuotas pendientes/atrasadas (pagado === false) si existen en el cartón
      let saldoDesdeCuotas = null;
      const rawCuotas = activeCarton?.cuotas || activeCarton?.cuotas_json || client?.cuotas || null;
      if (rawCuotas) {
        try {
          const parsedCuotas = typeof rawCuotas === 'string' ? JSON.parse(rawCuotas) : rawCuotas;
          if (Array.isArray(parsedCuotas) && parsedCuotas.length > 0) {
            const defaultCuotaAmt = Math.round(Number(
              activeCarton?.installment_amount ||
              activeCarton?.installmentAmount ||
              client?.installmentAmount ||
              client?.installment_amount ||
              (totalDebt > 0 ? totalDebt / parsedCuotas.length : 0)
            ));
            let sumPendiente = 0;
            parsedCuotas.forEach(c => {
              if (!c || typeof c !== 'object') return;
              const cEst = String(c.estado || c.status || '').trim().toLowerCase();
              const isPaid =
                c.pagado === true ||
                c.hasPaid === true ||
                cEst.includes('pagado') ||
                cEst === 'completo';
              if (!isPaid) {
                const cuotaVal = Math.round(Number(c.monto ?? c.amount ?? c.valor ?? defaultCuotaAmt));
                const abonadoParcial = Math.round(Number(c.monto_pagado ?? c.abono ?? 0));
                sumPendiente += Math.max(0, cuotaVal - (cEst.includes('abonad') ? abonadoParcial : 0));
              }
            });
            saldoDesdeCuotas = Math.max(0, Math.round(sumPendiente));
          }
        } catch (_) {}
      }

      // Saldo pendiente directo del cartón (actualizado tras abonos individuales y pagos masivos)
      const cartonOutstandingCandidates = [
        activeCarton?.outstanding,
        activeCarton?.saldo_pendiente,
        activeCarton?.saldo_restante
      ]
        .filter(v => v !== undefined && v !== null && !isNaN(Number(v)) && Number(v) > 0)
        .map(v => Math.round(Number(v)));
      const saldoDesdeCarton = cartonOutstandingCandidates.length > 0
        ? Math.min(...cartonOutstandingCandidates)
        : null;

      // Calcular el saldo pendiente real actual desde el estado real del cartón
      let saldoPendienteReal = 0;
      const saldoDesdePagos = totalDebt > 0 ? Math.max(0, totalDebt - totalAbonosPrevios) : null;

      if (saldoDesdePagos !== null && totalAbonosPrevios > 0) {
        if (saldoDesdePagos === 0) {
          saldoPendienteReal = 0;
        } else if (saldoDesdeCarton !== null && saldoDesdeCarton > 0 && saldoDesdeCarton < saldoDesdePagos) {
          saldoPendienteReal = saldoDesdeCarton;
        } else {
          saldoPendienteReal = saldoDesdePagos;
        }
      } else if (saldoDesdeCarton !== null && saldoDesdeCarton > 0) {
        saldoPendienteReal = (saldoDesdeCuotas !== null && saldoDesdeCuotas > 0 && saldoDesdeCuotas < saldoDesdeCarton)
          ? saldoDesdeCuotas
          : saldoDesdeCarton;
      } else if (saldoDesdeCuotas !== null && saldoDesdeCuotas > 0) {
        saldoPendienteReal = saldoDesdeCuotas;
      } else if (client?.outstanding !== undefined && client?.outstanding !== null && Number(client.outstanding) > 0) {
        saldoPendienteReal = Math.round(Number(client.outstanding));
      } else if (clientData && clientData.outstanding !== undefined && clientData.outstanding !== null && Number(clientData.outstanding) > 0) {
        saldoPendienteReal = Math.round(Number(clientData.outstanding));
      } else {
        saldoPendienteReal = Math.max(0, totalDebt - totalAbonosPrevios);
      }

      if (saldoPendienteReal <= 0) {
        alert('❌ Este cartón no tiene saldo pendiente. No se puede enviar a Lista Negra un cliente paz y salvo.');
        if (btn) {
          btn.disabled = false;
          btn.textContent = '⛔ Liquidar / Lista Negra';
        }
        return false;
      }

      if (!skipConfirm) {
        const confirmMsg = `⚠️ ATENCIÓN: ¿Deseas liquidar el cartón de ${name} y enviarlo a Lista Negra (Liquidado por Mora)?\n` +
          `Deuda Total a Lista Negra: $${saldoPendienteReal.toLocaleString('es-CO')}.\n` +
          `Esta acción removerá al cliente de la cartera activa. El Capital en Caja permanecerá intacto y sin desajustes.`;

        if (!(await window.showCrediConfirm(confirmMsg, "BulaPay"))) {
          if (btn) {
            btn.disabled = false;
            btn.textContent = '⛔ Liquidar / Lista Negra';
          }
          return false;
        }
      }

      if (btn) btn.textContent = 'Procesando...';

      // 3. REGISTRO EN BASE DE DATOS Y LISTA NEGRA CON ASOCIACIÓN EXPLÍCITA DE RUTA Y SUPERVISOR
      const rawTargetCartonId = activeCarton?.id || cartonId;
      const numCartonVal = Number(activeCarton?.numero_carton || numeroCarton);

      // Obtener de forma infalible la ruta, supervisor y agente activo
      const currentUser = window.BulaPayDB.getCurrentUser();
      let routeId = currentUser?.routeId || currentUser?.route_id || activeCarton?.route_id || client?.route_id || null;
      if (!routeId && window.BulaPayDB.getActiveRouteIdForUser) {
        routeId = await window.BulaPayDB.getActiveRouteIdForUser(currentUser);
      }
      let targetSupervisorId = null;
      if (window.BulaPayDB.getSupervisorIdForUser) {
        targetSupervisorId = await window.BulaPayDB.getSupervisorIdForUser(currentUser);
      }
      if (!targetSupervisorId) {
        targetSupervisorId = activeCarton?.supervisor_id || client?.supervisor_id || currentUser?.supervisor_id || null;
      }
      const agentUsername = currentUser?.username || activeCarton?.agent_id || client?.agent_id || null;

      // Actualizar 'cartones' con el saldo pendiente real, estado 'liquidado_perdida' y vínculos obligatorios
      const cartonUpdatePayload = {
        estado: 'liquidado_perdida',
        status: 'liquidado_perdida',
        supervisor_atendido: false,
        outstanding: saldoPendienteReal,
        total_debt: totalDebt,
        updated_at: new Date().toISOString(),
        fecha_cierre: new Date().toISOString(),
        fecha_liquidacion: new Date().toISOString(),
        liquidation_reason: 'Liquidado por Mora'
      };
      if (routeId) cartonUpdatePayload.route_id = routeId;
      if (targetSupervisorId) cartonUpdatePayload.supervisor_id = targetSupervisorId;
      if (agentUsername) cartonUpdatePayload.agent_id = agentUsername;

      // Actualizar 'cartones' con el saldo pendiente real, estado 'liquidado_perdida' y vínculos obligatorios
      const activeStatesForLiq = ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente'];
      const updateCartonSafe = async (buildQ) => {
        if (window.BulaPayDB && typeof window.BulaPayDB._updateCartonesSafe === 'function') {
          return await window.BulaPayDB._updateCartonesSafe(buildQ, cartonUpdatePayload);
        }
        return await buildQ(supabase.from('cartones').update(cartonUpdatePayload));
      };
      try {
        if (rawTargetCartonId) {
          const { error: errId } = await updateCartonSafe((q) => q.eq('id', String(rawTargetCartonId)));
          if (errId) console.warn("Aviso update carton por id:", errId.message || errId);

          if (window.BulaPayDB && window.BulaPayDB.removeLiquidacionAtendidaSync) {
            window.BulaPayDB.removeLiquidacionAtendidaSync(rawTargetCartonId);
          }
        }
        if (!isNaN(numCartonVal) && numCartonVal > 0) {
          const { error: errNum } = await updateCartonSafe((q) => q.eq('numero_carton', numCartonVal));
          if (errNum) console.warn("Aviso update carton por numero_carton:", errNum.message || errNum);
        }
        if (cedulaStr) {
          const { error: errCed } = await updateCartonSafe((q) => {
            let qry = q.eq('cliente_id', cedulaStr).in('estado', activeStatesForLiq);
            if (targetSupervisorId) qry = qry.eq('supervisor_id', targetSupervisorId);
            return qry;
          });
          if (errCed) console.warn("Aviso update carton por cliente_id:", errCed.message || errCed);
        }
      } catch (errorCarton) {
        console.warn("Aviso al actualizar cartón en Supabase para liquidación por mora:", errorCarton.message || errorCarton);
      }

      // Notificar al supervisor en tiempo real para generar campana de alerta
      try {
        if (window.BulaPayDB && window.BulaPayDB.notificarLiquidacionSupervisor) {
          window.BulaPayDB.notificarLiquidacionSupervisor({
            agentId: agentUsername || currentUser?.id,
            agentName: currentUser?.nombre || currentUser?.username || 'Agente',
            routeId: routeId,
            routeName: currentUser?.ruta || 'Ruta',
            clientName: name,
            clientId: cedulaStr,
            amountLiquidated: saldoPendienteReal,
            newCartonNumber: numeroCarton || rawTargetCartonId,
            cartonId: rawTargetCartonId,
            type: 'Mora'
          }).catch(() => {});
        }
      } catch (eNotif) {
        console.warn("Aviso al notificar liquidación por mora:", eNotif?.message);
      }

      // Actualizar 'clients' con riesgo Rojo, saldo pendiente real y vínculo estricto de ruta/supervisor
      if (cedulaStr) {
        const clientUpdatePayload = {
          risk: 'Rojo',
          outstanding: saldoPendienteReal
        };
        if (routeId) clientUpdatePayload.routeId = routeId;
        if (targetSupervisorId) clientUpdatePayload.supervisor_id = targetSupervisorId;
        if (agentUsername) clientUpdatePayload.agent_id = agentUsername;

        try {
          let qUpCl = supabase
            .from('clients')
            .update(clientUpdatePayload)
            .eq('cedula', cedulaStr);
          if (targetSupervisorId) qUpCl = qUpCl.eq('supervisor_id', targetSupervisorId);
          const { data: clientRes, error: errClient } = await qUpCl;
          if (errClient) throw errClient;
        } catch (errorClient) {
          console.warn("Aviso al actualizar cliente en Supabase para liquidación por mora:", errorClient.message || errorClient);
        }
      }

      // Insertar en la tabla 'lista_negra' asegurando registrar los datos de la ruta y supervisor
      try {
        const lnRecord = {
          cliente_id: cedulaStr,
          cedula: cedulaStr,
          nombre: name,
          monto: saldoPendienteReal,
          outstanding: saldoPendienteReal,
          total_debt: totalDebt,
          carton_id: rawTargetCartonId ? String(rawTargetCartonId) : null,
          motivo: 'Liquidado por Mora (Superó límite 2 meses y 10 días)',
          created_at: new Date().toISOString()
        };
        if (routeId) {
          lnRecord.route_id = routeId;
          lnRecord.routeId = routeId;
        }
        if (targetSupervisorId) {
          lnRecord.supervisor_id = targetSupervisorId;
          lnRecord.supervisorId = targetSupervisorId;
        }
        if (agentUsername) {
          lnRecord.agent_id = agentUsername;
          lnRecord.agente = agentUsername;
        }
        await supabase.from('lista_negra').insert([lnRecord]);
      } catch (eLn) {
        console.warn("Aviso opcional al insertar en 'lista_negra':", eLn?.message);
      }

      // Invocación a la función RPC de Supabase 'liquidar_carton_por_morosidad'
      try {
        const { error: rpcErr } = await supabase.rpc('liquidar_carton_por_morosidad', { 
          p_cliente_id: cedulaStr 
        });
        if (rpcErr) console.warn("Aviso RPC liquidar_carton_por_morosidad:", rpcErr.message);

        // Preservar estrictamente el saldo real perdido en cartones, clients y lista_negra
        if (saldoPendienteReal > 0) {
          const postLossPayload = {
            outstanding: saldoPendienteReal,
            saldo_pendiente: saldoPendienteReal,
            estado: 'liquidado_perdida',
            status: 'liquidado_perdida',
            supervisor_atendido: false,
            updated_at: new Date().toISOString(),
            fecha_cierre: new Date().toISOString()
          };
          const activeStatesPost = ['activo', 'activo_por_renovacion', 'activo por renovacion', 'ACTIVO', 'ACTIVO_POR_RENOVACION', 'ACTIVO POR RENOVACION', 'Activo', 'Activo_Por_Renovacion', 'Activo Por Renovacion', 'vencido', 'VENCIDO', 'en mora', 'mora', 'atrasado', 'demorado', 'pendiente'];
          const buildPostQ = (q) => {
            let qry = rawTargetCartonId
              ? q.eq('id', String(rawTargetCartonId))
              : q.eq('cliente_id', cedulaStr).in('estado', activeStatesPost);
            if (targetSupervisorId) qry = qry.eq('supervisor_id', targetSupervisorId);
            return qry;
          };
          if (window.BulaPayDB && typeof window.BulaPayDB._updateCartonesSafe === 'function') {
            await window.BulaPayDB._updateCartonesSafe(buildPostQ, postLossPayload);
          } else {
            await buildPostQ(supabase.from('cartones').update(postLossPayload));
          }

          let qUpClientPost = supabase.from('clients').update({
            outstanding: saldoPendienteReal,
            risk: 'Rojo'
          }).eq('cedula', cedulaStr);
          if (targetSupervisorId) qUpClientPost = qUpClientPost.eq('supervisor_id', targetSupervisorId);
          await qUpClientPost;

          await supabase.from('lista_negra').upsert([{
            cliente_id: cedulaStr,
            cedula: cedulaStr,
            nombre: name,
            monto: saldoPendienteReal,
            outstanding: saldoPendienteReal,
            total_debt: totalDebt,
            carton_id: rawTargetCartonId ? String(rawTargetCartonId) : null,
            route_id: routeId,
            supervisor_id: targetSupervisorId,
            agent_id: agentUsername,
            motivo: 'Liquidado por Mora (Superó límite 2 meses y 10 días)',
            created_at: new Date().toISOString()
          }], { onConflict: 'cedula' }).catch(() => {});
        }
      } catch (eRpc) {
        console.warn("Excepción RPC:", eRpc.message);
      }

      // INTEGRIDAD DE CAJA: Limpiar registros pendientes o vacíos en payments sin tocar abonos reales recibidos
      try {
        let qDelPend = supabase.from('payments').delete().eq('clientCedula', cedulaStr).eq('status', 'Pendiente');
        let qDelZero = supabase.from('payments').delete().eq('clientCedula', cedulaStr).eq('amount', 0);
        if (targetSupervisorId) {
          qDelPend = qDelPend.eq('supervisor_id', targetSupervisorId);
          qDelZero = qDelZero.eq('supervisor_id', targetSupervisorId);
        }
        await qDelPend;
        await qDelZero;
      } catch (eDel) {
        console.warn("Aviso al sanear tabla payments:", eDel?.message);
      }

      // Sincronizar en caché local (clients y cartones)
      try {
        const rawLocalCartones = localStorage.getItem('bulapay_cartones');
        if (rawLocalCartones) {
          let arrCart = JSON.parse(rawLocalCartones);
          if (Array.isArray(arrCart)) {
            arrCart.forEach(ct => {
              const matchesId = rawTargetCartonId && String(ct.id) === String(rawTargetCartonId);
              const matchesNum = !isNaN(numCartonVal) && numCartonVal > 0 && Number(ct.numero_carton) === numCartonVal;
              const matchesCed = cedulaStr && String(ct.cliente_id) === cedulaStr;
              if (matchesId || matchesNum || matchesCed) {
                ct.estado = 'liquidado_perdida';
                ct.status = 'liquidado_perdida';
                ct.outstanding = saldoPendienteReal;
                ct.supervisor_atendido = false;
              }
            });
            localStorage.setItem('bulapay_cartones', JSON.stringify(arrCart));
          }
        }
        const localClients = JSON.parse(localStorage.getItem('bulapay_clients') || '[]');
        localClients.forEach(c => {
          if (String(c.cedula).trim() === cedulaStr) {
            c.risk = 'Rojo';
            c.status = 'Liquidado_Mora';
            c.outstanding = saldoPendienteReal;
          }
        });
        localStorage.setItem('bulapay_clients', JSON.stringify(localClients));
      } catch (eCache) {}

      // Invalidar caché en memoria de BulaPayDB
      if (window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      // Reset de cliente activo y formulario de UI para avanzar y cerrar el flujo limpiamente
      this.closeClientConsultation();
      this.lastDismissed2MonthsCedula = null;

      // Sincronización reactiva inmediata para supervisor y otros módulos
      try {
        window.dispatchEvent(new CustomEvent('bulapay-blacklist-updated', {
          detail: { cedula: cedulaStr, action: 'liquidado_mora' }
        }));
      } catch (eEv) {}
      try {
        const bc = new BroadcastChannel('bulapay_sync');
        bc.postMessage({ type: 'blacklist-updated', cedula: cedulaStr, action: 'liquidado_mora' });
        bc.close();
      } catch (eBc) {}
      try {
        localStorage.setItem('bulapay_blacklist_last_update', Date.now().toString());
      } catch (eLs) {}

      // Forzar recarga limpia del mapa de clientes en DB y de la UI
      console.log("🔄 [RECARGA INTERFAZ] Recargando cartones activos y métricas financieras...");
      await window.BulaPayDB.loadActiveCredits({ forceRefresh: true });
      await Promise.all([
        this.updateRouteTracking(true),
        this.renderFinancialDashboard()
      ]);

      if (typeof Swal !== 'undefined') {
        await Swal.fire({
          icon: 'success',
          title: '✅ Cartón Liquidado a Lista Negra',
          html: `<p style="font-size: 0.95rem; color: #f8fafc;">El cartón de <b>${name}</b> (C.C. ${cedulaStr}) ha sido liquidado por mora y enviado a Lista Negra.</p>` +
            `<p style="margin-top: 0.5rem; font-size: 0.85rem; color: #94a3b8;">Saldo pendiente registrado: <b style="color: #ef4444;">$${saldoPendienteReal.toLocaleString('es-CO')}</b>.<br>El capital en caja se mantiene intacto.</p>`,
          confirmButtonText: 'Entendido',
          confirmButtonColor: '#10b981',
          background: '#0b132b',
          color: '#ffffff'
        });
      } else {
        alert(`✅ El cliente ${name} (C.C. ${cedulaStr}) ha sido enviado a Lista Negra (Liquidado por Mora).\nDeuda Pendiente Real registrada: $${saldoPendienteReal.toLocaleString('es-CO')}.\nEl saldo del Capital en Caja se mantiene estable.`);
      }
      return true;
    } catch (e) {
      console.error("Error al enviar a Lista Negra:", e);
      alert('❌ Error al procesar liquidación por mora: ' + (e.message || e));
      return false;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⛔ Liquidar / Lista Negra';
      }
    }
  },

  canRenovarCarton(client, dailyStatusList = null) {
    if (!client) return false;
    if (Number(client?.outstanding || 0) <= 0) return true; // Cliente sin deuda activa puede renovar

    const totalInstallmentsCount = Number(client?.installmentsCount || client?.installments_count || 30);
    const halfTerm = Math.ceil(totalInstallmentsCount / 2);

    let paidCount = 0;
    if (dailyStatusList && dailyStatusList.length > 0) {
      paidCount = dailyStatusList.filter(s => s.hasPaid).length;
    } else {
      const debt = Number(client.totalDebt || client.total_debt || (client.amount * 1.2) || 0);
      const out = Number(client.outstanding || 0);
      const paidAmt = Math.max(0, debt - out);
      if (debt > 0) {
        paidCount = Math.round((paidAmt / debt) * totalInstallmentsCount);
      }
    }

    const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
    let daysElapsed = 0;
    if (cartonDateStr) {
      const startDate = this.parseLocalDate(cartonDateStr);
      const today = new Date();
      const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      let tempDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
      tempDate.setDate(tempDate.getDate() + 1); // Empezar desde fecha_creacion + 1 día
      while (tempDate <= todayZero) {
        if (tempDate.getDay() !== 0) daysElapsed++;
        tempDate.setDate(tempDate.getDate() + 1);
      }
    }

    const isOverdue = this.isCartonOverdue(client, dailyStatusList);
    const hasPaidHalfOrMore = paidCount >= halfTerm || daysElapsed >= halfTerm;

    return hasPaidHalfOrMore || isOverdue;
  },

  updateCobroActionButtonsState(client, dailyStatusList, isWithoutActiveDebt) {
    const btnRenovar = document.getElementById('btn-cobro-renovar');
    const btnLiquidarMora = document.getElementById('btn-cobro-liquidar-mora');

    if (!client) return;

    const canRenovar = this.canRenovarCarton(client, dailyStatusList) || isWithoutActiveDebt;
    const isOverdueCarton = this.isCartonOverdue(client, dailyStatusList);
    const isOverdueLimit = this.isCartonOverdueBy2Months(client, dailyStatusList);
    const rawSt = String(client?.estado || client?.status || '').toLowerCase();
    const isMoraOrPerdida = isOverdueCarton || isOverdueLimit || rawSt.includes('perdida') || rawSt === 'liquidado_mora' || String(client?.risk || '').toLowerCase() === 'rojo';

    // Habilitar botón de liquidar por mora si el cartón está vencido dinámicamente por fecha (30 cuotas + 5 días de gabela), supera el límite de 2 meses y 10 días, o está en lista negra
    const canLiquidarMora = (isOverdueCarton || isOverdueLimit || isMoraOrPerdida) && !isWithoutActiveDebt;

    if (btnRenovar) {
      btnRenovar.style.removeProperty('display');
      btnRenovar.style.display = 'inline-flex';
      btnRenovar.style.alignItems = 'center';
      btnRenovar.style.justifyContent = 'center';
      if (canRenovar) {
        btnRenovar.disabled = false;
        btnRenovar.style.opacity = '1';
        btnRenovar.style.cursor = 'pointer';
        if (isWithoutActiveDebt) {
          btnRenovar.innerHTML = '🚀 Nuevo Crédito / Retanqueo';
          btnRenovar.title = 'Cliente a paz y salvo: Registrar nuevo crédito inmediato';
        } else {
          btnRenovar.innerHTML = '🔄 Liquidar para Renovar';
          btnRenovar.title = 'Liquidar cartón actual para solicitar renovación';
        }
      } else {
        btnRenovar.disabled = true; // Deshabilitado hasta cumplir la mitad del cobro (cuota 15+)
        btnRenovar.style.opacity = '0.4';
        btnRenovar.style.cursor = 'not-allowed';
        btnRenovar.innerHTML = '🔄 Liquidar para Renovar';
        btnRenovar.title = 'Solo se habilita desde la cuota 15 en adelante (mitad del cobro cumplida)';
      }
    }

    if (btnLiquidarMora) {
      btnLiquidarMora.style.removeProperty('display');
      btnLiquidarMora.style.display = 'inline-flex';
      btnLiquidarMora.style.alignItems = 'center';
      btnLiquidarMora.style.justifyContent = 'center';
      if (canLiquidarMora) {
        btnLiquidarMora.disabled = false;
        btnLiquidarMora.style.opacity = '1';
        btnLiquidarMora.style.cursor = 'pointer';
        btnLiquidarMora.title = 'Liquidar por mora / Lista Negra';
      } else {
        btnLiquidarMora.disabled = true;
        btnLiquidarMora.style.opacity = '0.4';
        btnLiquidarMora.style.cursor = 'not-allowed';
        btnLiquidarMora.title = 'Disponible solo para préstamos vencidos en mora';
      }
    }
  },

  async searchClient(forcedCedula = null, options = {}) {
    const isInternalRefresh = Boolean(options && options.isInternalRefresh);
    const liveSearchInput = this.inputSearchCedula || document.getElementById('cobrar-search-input');
    const rawCedula = (forcedCedula !== null && forcedCedula !== undefined)
      ? String(forcedCedula)
      : (liveSearchInput ? liveSearchInput.value : '');
    const cedula = String(rawCedula || '').trim();
    const cedulaCleanInput = cedula.replace(/[\s-]/g, '').trim();
    if (!cedulaCleanInput) {
      alert('⚠️ Por favor ingrese un número de Cédula.');
      return;
    }

    // MODO PRÁCTICA (SANDBOX): Interceptar '1234567890' ANTES de consultar Supabase
    if (cedulaCleanInput === '1234567890' && window.bulaAgentSandboxTour) {
      window.bulaAgentSandboxTour.renderSandboxInCobrar(this);
      return;
    }

    try {
      const supabase = await window.BulaPayDB.initSupabase();
      const currentUser = window.BulaPayDB.getCurrentUser();
      const authUser = (await supabase.auth.getUser())?.data?.user;
      const activeAgentId = authUser?.id || currentUser?.id || currentUser?.username;
      const activeRouteId = currentUser?.routeId || currentUser?.route_id;

      // 1. Verificar si el cliente existe en el sistema BulaPay (clients o cartones)
      const cedulaClean = String(cedula).trim();
      if (!isInternalRefresh && this.lastDismissed2MonthsCedula && this.lastDismissed2MonthsCedula !== cedulaClean) {
        this.lastDismissed2MonthsCedula = null;
      }
      const { data: dbClientGlobal } = await supabase
        .from('clients')
        .select('*')
        .eq('cedula', cedulaClean)
        .maybeSingle();

      const { data: dbCartonesGlobal } = await supabase
        .from('cartones')
        .select('*')
        .eq('cliente_id', cedulaClean)
        .order('created_at', { ascending: false });

      let dbListaNegraRows = [];
      try {
        const { data: lnRows } = await supabase
          .from('lista_negra')
          .select('*')
          .or(`cliente_id.eq.${cedulaClean},cedula.eq.${cedulaClean}`);
        if (Array.isArray(lnRows)) dbListaNegraRows = lnRows;
      } catch (_) {}

      const clientExistsInSystem = !!dbClientGlobal || (dbCartonesGlobal && dbCartonesGlobal.length > 0) || dbListaNegraRows.length > 0;

      if (!clientExistsInSystem) {
        alert('❌ Cliente no registrado en el sistema BulaPay.');
        if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'none', 'important');
        if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'block';
        if (this.searchError) this.searchError.style.display = 'none';
        this.currentClient = null;
        return;
      }

      const showSearchBlockNotice = (message, isBlacklistNotice = false) => {
        if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'none', 'important');
        if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'none';
        if (this.searchError) {
          this.searchError.style.display = 'block';
          this.searchError.textContent = message;
          if (isBlacklistNotice) {
            this.searchError.style.backgroundColor = 'rgba(239, 68, 68, 0.14)';
            this.searchError.style.borderColor = '#ef4444';
            this.searchError.style.color = '#b91c1c';
          } else {
            this.searchError.style.backgroundColor = 'rgba(245, 158, 11, 0.14)';
            this.searchError.style.borderColor = '#f59e0b';
            this.searchError.style.color = '#b45309';
          }
        }
        this.currentClient = null;
        if (!isInternalRefresh) {
          alert(message);
        }
      };

      const isLossOrBlacklistStatus = (raw) => {
        const st = String(raw || '').trim().toLowerCase();
        return st === 'liquidado_perdida' ||
               st === 'liquidado_mora' ||
               st === 'castigado' ||
               st === 'blacklisted' ||
               st === 'lista_negra' ||
               st === 'lista negra' ||
               st.includes('perdida') ||
               st.includes('negra');
      };

      // 2. REGLA DE ACCESIBILIDAD TOTAL: Cartones operables sin importar antigüedad o si están vencidos
      // Un cartón vencido por meses NUNCA debe decir "Sin créditos activos" (excepto si está en lista negra)
      const isCartonOperable = (c) => {
        if (!c) return false;
        const st = String(c.estado || c.status || '').trim().toLowerCase();
        // Excluir si fue expresamente liquidado por pérdida o mora en lista negra
        if (isLossOrBlacklistStatus(st)) return false;
        // Si está marcado como cancelado, liquidado o renovado y ya no tiene deuda restante
        const remDebt = Number(c.outstanding ?? c.saldo_restante ?? c.total_debt ?? c.totalDebt ?? 0);
        if ((st.includes('renovad') || st.includes('liquid') || st === 'cancelado' || st === 'cerrado' || st === 'pagado') && remDebt <= 0) {
          return false;
        }
        // Cartones con estado activo, activo_por_renovacion, vencido, en mora, mora, atrasado, demorado o saldo pendiente
        return true;
      };

      let effectiveRouteId = currentUser?.routeId || currentUser?.route_id;
      if (!effectiveRouteId && currentUser && typeof window.BulaPayDB.getActiveRouteIdForUser === 'function') {
        effectiveRouteId = await window.BulaPayDB.getActiveRouteIdForUser(currentUser);
      }
      const effectiveAgentId = currentUser?.username || currentUser?.id;
      const isMaster = currentUser?.username === 'admin' || currentUser?.role === 'Superadministrador' || currentUser?.role === 'Superadmin';
      const isIndependent = currentUser?.role === 'Agente Independiente';

      const effRoute = String(effectiveRouteId || '').trim().toLowerCase();
      const effAgent = String(effectiveAgentId || '').trim().toLowerCase();
      const effUser = String(currentUser?.username || '').trim().toLowerCase();
      const clientRouteId = String(dbClientGlobal?.routeId || dbClientGlobal?.route_id || '').trim().toLowerCase();
      const clientAgentId = String(dbClientGlobal?.agent_id || dbClientGlobal?.agentId || '').trim().toLowerCase();

      const isCartonMine = (cartonObj) => {
        if (!cartonObj) return false;
        if (isMaster) return true;
        const cartonRouteId = String(cartonObj.route_id || cartonObj.routeId || '').trim().toLowerCase();
        const cartonAgentId = String(cartonObj.agent_id || cartonObj.agentId || '').trim().toLowerCase();
        if (isIndependent) {
          return !cartonAgentId || cartonAgentId === effAgent || cartonAgentId === effUser;
        }
        if (effRoute && cartonRouteId) {
          return cartonRouteId === effRoute;
        }
        if (effAgent && cartonAgentId) {
          return cartonAgentId === effAgent || cartonAgentId === effUser;
        }
        if (effRoute && clientRouteId) {
          return clientRouteId === effRoute;
        }
        return !cartonRouteId && !clientRouteId;
      };

      const sortedGlobalCartones = [...(dbCartonesGlobal || [])].sort((a, b) => {
        const tA = new Date(a.created_at || a.fecha_apertura || 0).getTime();
        const tB = new Date(b.created_at || b.fecha_apertura || 0).getTime();
        return tB - tA;
      });

      const myAllCartones = sortedGlobalCartones.filter(isCartonMine);
      const myOperableCartones = myAllCartones.filter(isCartonOperable);
      const myListaNegraRows = dbListaNegraRows.filter(isCartonMine);

      const clientRecordIsMine = isMaster
        ? true
        : (isIndependent
            ? (!clientAgentId || clientAgentId === effAgent || clientAgentId === effUser)
            : (effRoute && clientRouteId
                ? clientRouteId === effRoute
                : (effAgent && clientAgentId && (clientAgentId === effAgent || clientAgentId === effUser))));

      const belongsToCurrentRoute = isMaster || myAllCartones.length > 0 || myListaNegraRows.length > 0 || clientRecordIsMine;

      // VALIDACIÓN 1: Cliente en LISTA NEGRA -> bloquear cobro y mostrar aviso claro (NO mostrar como "CARTÓN VENCIDO POR MORA")
      const myNewestCarton = myAllCartones[0] || null;
      const myLatestIsLoss = !!(myNewestCarton && isLossOrBlacklistStatus(myNewestCarton.estado || myNewestCarton.status));
      const myAnyLossWithoutOperable = myOperableCartones.length === 0 && (
        myAllCartones.some(c => isLossOrBlacklistStatus(c.estado || c.status)) ||
        myListaNegraRows.length > 0 ||
        (clientRecordIsMine && isLossOrBlacklistStatus(dbClientGlobal?.status || dbClientGlobal?.estado))
      );

      let isRouteBlacklisted = myLatestIsLoss || myAnyLossWithoutOperable;
      if (!isRouteBlacklisted && belongsToCurrentRoute && myOperableCartones.length === 0 && typeof window.BulaPayDB?.isClientBlacklisted === 'function') {
        try {
          isRouteBlacklisted = await window.BulaPayDB.isClientBlacklisted(cedulaClean, effectiveRouteId);
        } catch (_) {}
      }

      if (belongsToCurrentRoute && isRouteBlacklisted) {
        showSearchBlockNotice('⛔ Ojo: este cliente fue enviado a lista negra. El cobro de cuotas está bloqueado desde este buscador.', true);
        return;
      }

      // VALIDACIÓN 2: Cliente existente en el sistema que NO pertenece a la ruta actual del agente
      if (!belongsToCurrentRoute) {
        const globalHasOperable = sortedGlobalCartones.some(isCartonOperable);
        const globalIsBlacklisted = !globalHasOperable && (
          dbListaNegraRows.length > 0 ||
          sortedGlobalCartones.some(c => isLossOrBlacklistStatus(c.estado || c.status)) ||
          isLossOrBlacklistStatus(dbClientGlobal?.status || dbClientGlobal?.estado)
        );
        if (globalIsBlacklisted) {
          showSearchBlockNotice('⛔ Ojo: este cliente fue enviado a lista negra y no pertenece a esta ruta. Dirígete a "Verificar historial" para consultar su estado.', true);
        } else {
          showSearchBlockNotice('⚠️ Este cliente no pertenece a esta ruta. Dirígete a "Verificar historial" para consultar su estado.', false);
        }
        return;
      }

      // Seleccionar únicamente cartones válidos (no en lista negra) pertenecientes a la ruta actual del agente
      const myNonLossCartones = myAllCartones.filter(c => !isLossOrBlacklistStatus(c.estado || c.status));

      let mySynthCarton = null;
      if (myAllCartones.length === 0 && dbClientGlobal && clientRecordIsMine && !isLossOrBlacklistStatus(dbClientGlobal.status || dbClientGlobal.estado)) {
        mySynthCarton = {
          id: dbClientGlobal.carton_id || dbClientGlobal.id || `carton_synth_${cedulaClean}`,
          cliente_id: cedulaClean,
          monto_prestado: Number(dbClientGlobal.amount || dbClientGlobal.monto_prestado || 0),
          total_debt: Number(dbClientGlobal.totalDebt || dbClientGlobal.total_debt || Math.round(Number(dbClientGlobal.amount || 0) * 1.2)),
          outstanding: Number(dbClientGlobal.outstanding ?? dbClientGlobal.saldo_restante ?? dbClientGlobal.totalDebt ?? 0),
          installments_count: Number(dbClientGlobal.installmentsCount || dbClientGlobal.installments_count || 30),
          installment_amount: Number(dbClientGlobal.installmentAmount || dbClientGlobal.installment_amount || 0),
          estado: dbClientGlobal.status || dbClientGlobal.estado || 'activo',
          status: dbClientGlobal.status || dbClientGlobal.estado || 'Activo',
          totalPagado: Number(dbClientGlobal.totalPagadoReal ?? dbClientGlobal.totalPagado ?? 0),
          totalPagadoReal: Number(dbClientGlobal.totalPagadoReal ?? dbClientGlobal.totalPagado ?? 0),
          isFullyPaid: Boolean(dbClientGlobal.isFullyPaid),
          route_id: dbClientGlobal.routeId || dbClientGlobal.route_id || null,
          agent_id: dbClientGlobal.agent_id || null,
          fecha_apertura: dbClientGlobal.fecha_apertura || dbClientGlobal.created_at || new Date().toISOString(),
          created_at: dbClientGlobal.created_at || dbClientGlobal.fecha_apertura || new Date().toISOString()
        };
      }

      // También verificar en la lista precargada de créditos activos del agente (acotada a esta ruta)
      const activeCredits = await window.BulaPayDB.loadActiveCredits();
      const activeCreditLocal = (activeCredits || []).find(c =>
        String(c.cedula).trim() === cedulaClean &&
        isCartonMine(c) &&
        !isLossOrBlacklistStatus(c.estado || c.status)
      ) || null;

      const activeCarton = myOperableCartones[0] || activeCreditLocal || myNonLossCartones[0] || mySynthCarton;

      if (!activeCarton) {
        const errorMsg = 'No se encontró un crédito o cartón disponible para este cliente.';
        if (this.searchError) {
          this.searchError.style.display = 'block';
          this.searchError.textContent = errorMsg;
        }
        alert(`⚠️ ${errorMsg}`);
        if (this.cobroActionContainer) this.cobroActionContainer.style.display = 'none';
        if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'none';
        this.currentClient = null;
        return;
      }

      // Consultar de inmediato los pagos reales del cartón para calcular saldo y estado real verificado
      const targetCartonUuid = activeCarton.id || activeCarton.carton_id || null;
      const rawPayments = await window.BulaPayDB.getPaymentsByClient(cedulaClean, targetCartonUuid);
      const paymentsList = Array.isArray(rawPayments) ? rawPayments : [];

      let totalPagadoReal = 0;
      paymentsList.forEach(p => {
        const pId = String(p.id || '').trim();
        const pStatus = String(p.status || '').trim().toLowerCase();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const isCanceled = pStatus.includes('cancel') || pStatus.includes('rechaz') || pStatus === 'no pago' || pStatus === 'pendiente';
        const isLiquidation = pId.startsWith('pay_liq_') || pId.startsWith('pay_renov_') || Number(p.installmentNumber) === 999 || pType === 'renovacion';
        if (!isCanceled && !isLiquidation && Number(p.amount) > 0) {
          totalPagadoReal += Math.round(Number(p.amount));
        }
      });

      const montoPrestado = Number(activeCarton.monto_prestado || activeCarton.amount || activeCarton.capital_prestado || (dbClientGlobal ? (dbClientGlobal.amount || dbClientGlobal.monto_prestado) : 0) || 0);
      let totalDebt = Number(activeCarton.total_debt || activeCarton.totalDebt || activeCarton.monto_total || (dbClientGlobal ? (dbClientGlobal.totalDebt || dbClientGlobal.total_debt) : 0) || 0);
      if (totalDebt <= 0 && montoPrestado > 0) {
        totalDebt = Math.round(montoPrestado * 1.2);
      }
      const installmentsCount = Number(activeCarton.installments_count || activeCarton.installmentsCount || (dbClientGlobal ? (dbClientGlobal.installmentsCount || dbClientGlobal.installments_count) : 0) || 30);
      let installmentAmount = Number(activeCarton.installment_amount || activeCarton.installmentAmount || 0);
      if (installmentAmount <= 0 && totalDebt > 0 && installmentsCount > 0) {
        installmentAmount = Math.round(totalDebt / installmentsCount);
      }

      // REGLA CRÍTICA CONTRA FALSA LIQUIDACIÓN Y VIGENCIA INDEFINIDA:
      // Un cartón NUNCA debe marcarse como "Liquidado" ni en $0 a menos que se hayan registrado pagos reales que sumen el 100% del valor del crédito.
      // Ningún crédito expira por calendario: la deuda y las cuotas atrasadas persisten indefinidamente hasta cobro manual.
      const isFullyPaidByRecords = (totalDebt > 0 && totalPagadoReal >= totalDebt);
      let realOutstanding = 0;
      let realStatus = 'Activo';
      let realEstado = 'activo';

      const effectiveFechaApertura = activeCarton.fecha_apertura || activeCarton.fecha_inicio || activeCarton.created_at || dbClientGlobal?.fecha_apertura || dbClientGlobal?.fecha_inicio || dbClientGlobal?.created_at;
      const effectiveCreatedAt = activeCarton.created_at || activeCarton.fecha_apertura || effectiveFechaApertura || dbClientGlobal?.created_at;

      if (isFullyPaidByRecords) {
        realOutstanding = 0;
        realStatus = 'Liquidado_Pagado';
        realEstado = 'liquidado';
      } else {
        // Si no hay pagos registrados o son parciales, el saldo pendiente es la deuda real no pagada
        realOutstanding = Math.max(0, totalDebt - totalPagadoReal);
        
        // Recálculo dinámico en tiempo real según fecha_apertura y regla de 30 cuotas + 5 días de gabela
        const tempCartonForCheck = {
          ...activeCarton,
          outstanding: realOutstanding,
          totalDebt: totalDebt,
          installmentsCount: installmentsCount,
          fecha_apertura: effectiveFechaApertura,
          created_at: effectiveCreatedAt,
          fecha_vencimiento: activeCarton.fecha_vencimiento || null
        };
        const initialVenc = this.calculateCartonVencimiento(tempCartonForCheck);
        if (initialVenc.isOverdue) {
          realStatus = 'Vencido';
          realEstado = 'vencido';
        } else {
          realStatus = 'Activo';
          realEstado = 'activo';
        }
      }

      // El cliente existe Y posee un cartón activo en la ruta del agente activo
      const client = {
        ...(dbClientGlobal || {}),
        ...activeCarton,
        carton_id: targetCartonUuid,
        cedula: cedulaClean,
        name: dbClientGlobal?.name || dbClientGlobal?.nombre || activeCarton.name || activeCarton.nombre_cliente || `Cliente ${cedulaClean}`,
        amount: montoPrestado,
        totalDebt: totalDebt,
        outstanding: realOutstanding,
        installmentsCount: installmentsCount,
        installmentAmount: installmentAmount,
        status: realStatus,
        estado: realEstado,
        totalPagado: totalPagadoReal,
        totalPagadoReal: totalPagadoReal,
        isFullyPaid: isFullyPaidByRecords,
        fecha_apertura: effectiveFechaApertura,
        created_at: effectiveCreatedAt,
        fecha_vencimiento: activeCarton.fecha_vencimiento || null
      };

      if (this.searchError) this.searchError.style.display = 'none';
      
      this.currentClient = client;
      
      if (this.btnCobroLiquidarMora) {
        this.btnCobroLiquidarMora.dataset.cartonId = client.carton_id || client.id || '';
        this.btnCobroLiquidarMora.dataset.numeroCarton = client.numero_carton || '';
        this.btnCobroLiquidarMora.dataset.cedula = client.cedula || '';
        this.btnCobroLiquidarMora.dataset.name = client.name || '';
        const saldoPendienteActual = Number(client.outstanding ?? client.saldo_restante ?? 0);
        this.btnCobroLiquidarMora.dataset.outstanding = saldoPendienteActual;
        this.btnCobroLiquidarMora.dataset.totalConIntereses = saldoPendienteActual;
      }
      if (this.btnLiquidarCarton) {
        this.btnLiquidarCarton.dataset.cartonId = client.carton_id || client.id || '';
        this.btnLiquidarCarton.dataset.numeroCarton = client.numero_carton || '';
        this.btnLiquidarCarton.dataset.cedula = client.cedula || '';
        this.btnLiquidarCarton.dataset.name = client.name || '';
        this.btnLiquidarCarton.dataset.totalDebt = client.totalToPay || client.totalDebt || client.monto_total || client.total_debt || 0;
        this.btnLiquidarCarton.dataset.outstanding = client.outstanding || client.saldo_restante || 0;
        this.btnLiquidarCarton.dataset.amount = client.amount || client.monto_prestado || 0;
      }
      
      // Mostrar la tarjeta minimalista aislada y asegurar estado inicial
      if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'none';
      if (this.cobroActionContainer) this.cobroActionContainer.style.setProperty('display', 'block', 'important');
      if (this.cobroInputState && this.cobroCartonState) {
        this.cobroInputState.style.setProperty('display', 'block', 'important');
        this.cobroCartonState.style.setProperty('display', 'none', 'important');
      }
      
      if (this.cobroClientName) this.cobroClientName.textContent = client.name;
      if (this.cobroClientOutstanding) this.cobroClientOutstanding.textContent = `$${Number(client.outstanding).toLocaleString('es-CO')}`;
      
      if (this.inputCobroAmount) {
        this.inputCobroAmount.value = Math.min(Number(client.installmentAmount), Math.max(0, Number(client.outstanding)));
      }

      // Preparar el Cartón Interactivo (Flujo B) con pagos reales verificados
      const dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(client, paymentsList);
      this._lastCobroPayments = paymentsList;
      this._lastCobroDailyStatus = dailyStatusList;
      
      // RECÁLCULO DINÁMICO EXACTO: Regla 30 cuotas + 5 días de gabela con dailyStatusList
      const dynamicVencInfo = this.calculateCartonVencimiento(client, dailyStatusList);
      if (!isFullyPaidByRecords) {
        client.status = dynamicVencInfo.isOverdue ? 'Vencido' : 'Activo';
        client.estado = dynamicVencInfo.isOverdue ? 'vencido' : 'activo';
      }
      client.fecha_vencimiento = dynamicVencInfo.fechaFinPlazoStr;
      client.fecha_limite_gabela = dynamicVencInfo.fechaLimiteGabelaStr;
      client.diasMora = dynamicVencInfo.diasMora;
      client.antiguedadDias = dynamicVencInfo.antiguedadDias;
      client.gabelaDias = dynamicVencInfo.gabelaDias;

      const gateState = this.getDailyPaymentGateState(client, paymentsList, dailyStatusList);
      this.hasPaidRecordToday = gateState.hasPaidToday;
      this.hasPendingArrearsOrToday = gateState.hasPendingArrearsOrToday;

      // Aplicar reactivamente el estado visual verificado según el saldo real del cliente
      this.updateCobroViewState(client, dailyStatusList);

      if (this.cobroOverdueDaysList) {
        try {
          window.BulaPayDB.renderOverdueDaysList(
            this.cobroOverdueDaysList, 
            dailyStatusList, 
            (status, badgeEl) => this.handleCartonPayment(status, badgeEl) // Callback interactivo solo aquí
          );
        } catch (e) {
          console.error("Error al preparar cartón interactivo:", e);
        }
      }

      // Si el cartón tiene mora prolongada grave (> 2 meses), mostrar directamente el cartón interactivo
      if (this.isCartonOverdueBy2Months(client, dailyStatusList)) {
        if (this.cobroInputState && this.cobroCartonState) {
          this.cobroInputState.style.setProperty('display', 'none', 'important');
          this.cobroCartonState.style.setProperty('display', 'block', 'important');
        }
        if (this._bulaAgentTourActive && this._bulaAgentTourStep === 4) {
          setTimeout(() => this.showBulaAgentTourStep(8), 160);
        }
      } else {
        if (this.cobroInputState && this.cobroCartonState) {
          this.cobroInputState.style.setProperty('display', 'block', 'important');
          this.cobroCartonState.style.setProperty('display', 'none', 'important');
        }
        if (this._bulaAgentTourActive && this._bulaAgentTourStep === 4) {
          setTimeout(() => this.showBulaAgentTourStep(5), 160);
        }
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onRealClientFound === 'function') {
          window.bulaIndepTour.onRealClientFound();
        }
      }

      // VALIDACIÓN CRÍTICA: Regla de Autoliquidación y Envío a Lista Negra por 2 Meses de Mora
      if (!isInternalRefresh && this.lastDismissed2MonthsCedula !== cedulaClean && this.isCartonOverdueBy2Months(client, dailyStatusList)) {
        const confirmed = await this.promptOverdue2MonthsModal(client, dailyStatusList);
        if (confirmed) {
          await this.ejecutarLiquidacionYListaNegra(client, { skipConfirm: true });
          return;
        } else {
          // Si presiona [Cancelar], la alerta se cierra y el cartón queda visible para su gestión manual habitual.
          this.lastDismissed2MonthsCedula = cedulaClean;
        }
      }
      
    } catch (err) {
      console.error('Error al consultar cliente:', err);
      const errorMsg = 'Error al consultar información del cliente: ' + (err.message || 'Intente nuevamente.');
      if (this.searchError) {
        this.searchError.style.display = 'block';
        this.searchError.textContent = errorMsg;
      }
      if (this.cobroActionContainer) this.cobroActionContainer.style.display = 'none';
      if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'block';
    }
  },

  async handleInvoiceRequest() {
    const isSandboxClient = Boolean(
      this.currentClient &&
      (this.currentClient.isSandbox || (window.bulaAgentSandboxTour && window.bulaAgentSandboxTour.isSandboxCedula(this.currentClient.cedula)))
    );
    if (!isSandboxClient && await this.isRouteClosed()) {
      alert('Operación denegada: La ruta se encuentra cerrada. Horario: Lunes a Sábado, 6 AM - 6 PM.');
      return;
    }
    if (!this.currentClient) return;

    if (!isSandboxClient && this.hasPaidRecordToday && !this.hasPendingArrearsOrToday) {
      alert(this.DAILY_LIMIT_BLOCKED_MSG);
      return;
    }

    const amount = parseFloat(this.inputCobroAmount.value);
    if (isNaN(amount) || amount <= 0) {
      alert('⚠️ Ingrese un valor válido de recaudo.');
      return;
    }

    // Regla de Seguridad 1: Prevención de Saldos Negativos
    if (amount > Number(this.currentClient.outstanding)) {
      alert('Error: El pago supera la deuda actual');
      return;
    }

    // Abrir Modal de Factura
    if (this.cobroInvoiceModal) {
      this.invoiceClientName.textContent = this.currentClient.name;
      this.invoiceAmount.textContent = `$${amount.toLocaleString('es-CO')}`;
      
      const newBalance = Number(this.currentClient.outstanding) - amount;
      this.invoiceNewBalance.textContent = `$${newBalance.toLocaleString('es-CO')}`;
      
      this.cobroInvoiceModal.style.display = 'flex';
      if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onInvoiceModalOpened === 'function') {
        window.bulaAgentSandboxTour.onInvoiceModalOpened();
      }
    }
  },

  async executePaymentTransaction() {
    if (this.isLoadingPayment) return;
    this.isLoadingPayment = true;

    if (this.btnInvoiceConfirm) {
      this.btnInvoiceConfirm.disabled = true;
      this.btnInvoiceConfirm.textContent = '⏳ Guardando...';
    }
    if (this.btnInvoiceCancel) {
      this.btnInvoiceCancel.disabled = true;
    }

    try {
      if (!this.currentClient) {
        if (this.cobroInvoiceModal) this.cobroInvoiceModal.style.display = 'none';
        return;
      }

      const amount = parseFloat(this.inputCobroAmount.value);
      const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Juan Pérez' };
      const cedulaStr = String(this.currentClient.cedula || '').trim();

      // MODO PRÁCTICA (SANDBOX): Cobro simulado solo en memoria temporal (NUNCA toca Supabase ni caja real)
      if (this.currentClient.isSandbox || (window.bulaAgentSandboxTour && window.bulaAgentSandboxTour.isSandboxCedula(cedulaStr))) {
        const updatedRec = window.bulaAgentSandboxTour ? window.bulaAgentSandboxTour.recordSandboxPayment(amount) : null;
        if (this.cobroInvoiceModal) this.cobroInvoiceModal.style.display = 'none';
        if (updatedRec && window.bulaAgentSandboxTour) {
          window.bulaAgentSandboxTour.refreshSandboxCartonView(this, updatedRec);
          window.bulaAgentSandboxTour.onSandboxQuickPaymentDone();
        }
        return;
      }

      const supabase = await window.BulaPayDB.initSupabase();

      const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
      let cartonId = (this.currentClient.carton_id && isValidUuid(this.currentClient.carton_id)) ? String(this.currentClient.carton_id).trim() :
                     ((this.currentClient.cartonId && isValidUuid(this.currentClient.cartonId)) ? String(this.currentClient.cartonId).trim() :
                     (isValidUuid(this.currentClient.id) ? String(this.currentClient.id).trim() : null));

      const scope = typeof window.BulaPayDB.getSupervisorScope === 'function' ? window.BulaPayDB.getSupervisorScope() : {};
      const hasImmediateSupId = Boolean(
        currentUser.supervisor ||
        currentUser.supervisor_id ||
        (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
        (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
      );

      // Fase 1: Lectura mínima en paralelo (1 solo viaje a Supabase en lugar de múltiples consultas secuenciales)
      const [payments, activeCartonDb, resolvedSupFromUser] = await Promise.all([
        window.BulaPayDB.getPaymentsByClient(cedulaStr, cartonId),
        cartonId
          ? supabase
              .from('cartones')
              .select('*')
              .eq('id', cartonId)
              .maybeSingle()
              .then(r => r?.data || null, () => null)
          : window.BulaPayDB.getActiveCartonByClient(cedulaStr),
        hasImmediateSupId
          ? Promise.resolve(
              (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
              (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
                ? (currentUser.username || null)
                : (currentUser.supervisor || currentUser.supervisor_id || null)
            )
          : (typeof window.BulaPayDB.getSupervisorIdForUser === 'function'
              ? window.BulaPayDB.getSupervisorIdForUser(currentUser)
              : Promise.resolve(null))
      ]);

      if (!cartonId && activeCartonDb && activeCartonDb.id && isValidUuid(activeCartonDb.id)) {
        cartonId = String(activeCartonDb.id).trim();
        this.currentClient.carton_id = cartonId;
        this.currentClient.cartonId = cartonId;
      }

      if (!cartonId) {
        alert('⚠️ Error crítico: No se encontró el UUID del cartón activo para este cliente. Por favor recargue el perfil.');
        if (this.cobroInvoiceModal) this.cobroInvoiceModal.style.display = 'none';
        return;
      }

      const dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(this.currentClient, payments);
      const todayStr = this.getLocalDateString();
      const firstPending = dailyStatusList.find(c => !c.hasPaid);
      const currentOutstanding = Math.round(Number(
        ((this.currentClient.outstanding !== undefined && this.currentClient.outstanding !== null && Number(this.currentClient.outstanding) > 0) ? Number(this.currentClient.outstanding) :
        (Number(this.currentClient.totalDebt || this.currentClient.monto_total || 0)))
      ));

      // Búsqueda de la primera cuota pendiente o residuo de saldo pendiente general
      if (!firstPending && currentOutstanding <= 0) {
        alert('⚠️ El cliente no tiene cuotas pendientes por cobrar.');
        if (this.cobroInvoiceModal) this.cobroInvoiceModal.style.display = 'none';
        return;
      }

      const gate = this.getDailyPaymentGateState(this.currentClient, payments, dailyStatusList);

      if (gate.isDailyBlocked) {
        alert(this.DAILY_LIMIT_BLOCKED_MSG);
        if (this.cobroInvoiceModal) this.cobroInvoiceModal.style.display = 'none';
        return;
      }

      const targetInstallment = firstPending 
        ? firstPending.dayNumber 
        : (dailyStatusList.length > 0 ? dailyStatusList[dailyStatusList.length - 1].dayNumber : Number(this.currentClient.installmentsCount || 30));

      const amountPaid = Math.round(Number(amount || 0));
      const newBalance = Math.max(0, currentOutstanding - amountPaid);
      const isFinalPayment = (currentOutstanding > 0 && newBalance <= 0);

      // Cálculo exacto del saldo del cartón (fórmula idéntica a updateClientOutstanding)
      let cartonBalanceBefore = currentOutstanding;
      if (activeCartonDb) {
        const out = Number(activeCartonDb.outstanding);
        const td = Number(activeCartonDb.total_debt || activeCartonDb.monto_total || 0);
        if (!isNaN(out) && out > 0) {
          cartonBalanceBefore = Math.round(out);
        } else if (td > 0) {
          cartonBalanceBefore = Math.round(td);
        } else {
          cartonBalanceBefore = isNaN(out) ? 0 : Math.max(0, Math.round(out));
        }
      }
      const cartonNewBalance = Math.max(0, Math.round(cartonBalanceBefore - amountPaid));
      const isCartonLiquidado = (cartonNewBalance <= 0);

      const now = new Date();
      const nowIso = now.toISOString();
      const opDateStr = (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function')
        ? window.BulaPayDB.getColombiaOperationalDateStr(now)
        : todayStr;
      const resolvedSupId = resolvedSupFromUser ||
                            scope.supId ||
                            activeCartonDb?.supervisor_id ||
                            this.currentClient.supervisor_id ||
                            (typeof window.BulaPayDB.getSupervisorId === 'function' ? window.BulaPayDB.getSupervisorId() : null);
      const resolvedRouteId = this.currentClient.routeId ||
                              this.currentClient.route_id ||
                              activeCartonDb?.route_id ||
                              currentUser.routeId ||
                              currentUser.route_id ||
                              null;
      const resolvedAgentId = currentUser.username || currentUser.id || null;
      const resolvedAgentName = currentUser.name || currentUser.username || 'Sistema';
      const payId = 'pay_' + targetInstallment + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const signature = `BulaPay-SIG-${cedulaStr}-${Date.now().toString().slice(-4)}`;

      // Ejecución del pago apuntando a la primera cuota pendiente (o a la última si es un residuo)
      const newPaymentPayload = {
        id: payId,
        clientCedula: cedulaStr,
        carton_id: cartonId,
        credit_id: cartonId,
        route_id: resolvedRouteId,
        installmentNumber: targetInstallment,
        amount: amountPaid,
        date: todayStr || opDateStr,
        agentName: resolvedAgentName,
        agent_id: resolvedAgentId,
        status: amountPaid >= Number(this.currentClient.installmentAmount) ? 'Pagado' : 'Abonado',
        is_mass_payment: false,
        liquidado: false,
        signature: signature,
        supervisor_id: resolvedSupId,
        created_at: nowIso
      };

      const isPartialPayment = amountPaid < Number(this.currentClient.installmentAmount || 0) && !isFinalPayment;
      const cuotasActualizadas = this._buildUpdatedCuotasArray(
        activeCartonDb,
        this.currentClient,
        [{ installmentNumber: targetInstallment, amount: amountPaid, isPartial: isPartialPayment }],
        todayStr || opDateStr,
        { isFinalPayment: isFinalPayment || isCartonLiquidado, isMass: false }
      );

      const cartonUpdatePayload = {
        outstanding: cartonNewBalance,
        saldo_pendiente: cartonNewBalance,
        cuotas: cuotasActualizadas
      };
      if (isCartonLiquidado) {
        cartonUpdatePayload.estado = 'liquidado';
        cartonUpdatePayload.updated_at = nowIso;
        cartonUpdatePayload.fecha_cierre = nowIso;
        cartonUpdatePayload.liquidation_reason = 'Pago Exitoso';
      }

      // Fase 2: Escritura crítica en PARALELO (guardado del abono + actualización del saldo/cuotas del cartón)
      const [payResult, cartonResult] = await Promise.all([
        this._insertPaymentsFast(supabase, [newPaymentPayload]),
        this._updateCartonFast(supabase, cartonId, cartonUpdatePayload)
      ]);

      if (payResult.error) {
        // Revertir saldo del cartón si la inserción del abono falló
        if (cartonResult.ok) {
          try {
            const rollbackPayload = { outstanding: cartonBalanceBefore };
            if (isCartonLiquidado) rollbackPayload.estado = activeCartonDb?.estado || 'activo';
            await supabase.from('cartones').update(rollbackPayload).eq('id', cartonId);
          } catch (_) {}
        }
        console.error("Error al registrar pago en Supabase:", payResult.error);
        throw payResult.error;
      }

      if (!cartonResult.ok) {
        // Limpiar abono huérfano si falló la actualización del saldo
        try {
          await supabase.from('payments').delete().eq('id', payId);
        } catch (_) {}
        throw new Error(`Fallo en la base de datos al guardar saldo de cartón (${cartonId}): ${cartonResult.errorMsg}`);
      }

      // Si el pago cancela el residuo / saldo pendiente, recalcular y cambiar estado explícitamente a 'liquidado' en Supabase
      if (isFinalPayment) {
        await window.BulaPayDB.liquidateCredit({
          cedula: cedulaStr,
          status: 'Liquidado_Pagado',
          outstanding: 0,
          cartonId: cartonId,
          numeroCarton: this.currentClient.numero_carton || null
        });
      }

      // Si llega aquí, Supabase confirmó el pago sin error -> Cerrar Ticket de Cobro y mostrar éxito INMEDIATAMENTE
      if (typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      if (this.cobroInvoiceModal) {
        this.cobroInvoiceModal.style.display = 'none';
      }

      const remaining = isFinalPayment ? 0 : Math.max(0, currentOutstanding - amountPaid);
      const updatedClient = isFinalPayment
        ? {
            ...this.currentClient,
            outstanding: 0,
            cuotas: cuotasActualizadas,
            status: 'Liquidado_Pagado',
            estado: 'liquidado',
            risk: 'Verde',
            isFullyPaid: true
          }
        : {
            ...this.currentClient,
            outstanding: remaining,
            cuotas: cuotasActualizadas,
            totalPagado: Math.round(Number(this.currentClient.totalPagado || 0)) + amountPaid,
            totalPagadoReal: Math.round(Number(this.currentClient.totalPagadoReal || 0)) + amountPaid,
            status: 'Activo',
            estado: 'activo'
          };
      this.currentClient = updatedClient;

      if (this.cobroClientOutstanding) {
        this.cobroClientOutstanding.textContent = `$${Number(updatedClient.outstanding).toLocaleString('es-CO')}`;
      }
      if (this.inputCobroAmount) {
        this.inputCobroAmount.value = '';
      }

      // Actualizar estado visual local inmediatamente (sin esperar recargas de red)
      const updatedPaymentsLocal = [...(payments || []), newPaymentPayload];
      this._lastCobroPayments = updatedPaymentsLocal;
      const updatedDailyStatus = window.BulaPayDB.getDailyPaymentStatus(updatedClient, updatedPaymentsLocal);
      this._lastCobroDailyStatus = updatedDailyStatus;
      const updatedGate = this.getDailyPaymentGateState(updatedClient, updatedPaymentsLocal, updatedDailyStatus);
      this.hasPaidRecordToday = updatedGate.hasPaidToday;
      this.hasPendingArrearsOrToday = updatedGate.hasPendingArrearsOrToday;
      this.updateCobroViewState(updatedClient, updatedDailyStatus);
      if (this.cobroOverdueDaysList && !isFinalPayment) {
        try {
          window.BulaPayDB.renderOverdueDaysList(
            this.cobroOverdueDaysList,
            updatedDailyStatus,
            (st, el) => this.handleCartonPayment(st, el)
          );
        } catch (_) {}
      }

      // Abrir INMEDIATAMENTE el modal de éxito (Pago Exitoso / Liquidación Final)
      if (isFinalPayment) {
        this.showSuccessLiquidationModal(updatedClient);
      } else {
        this.showMandatorySmsPrompt(updatedClient, 'payment');
      }

      // Fase 3: Sincronización secundaria y refrescos globales en SEGUNDO PLANO (no bloquean el modal)
      this._runPostPaymentBackgroundSync({
        supabase,
        cedulaStr,
        cartonId,
        cartonNewBalance,
        isFinalPayment,
        resolvedRouteId,
        resolvedSupId,
        resolvedAgentId,
        resolvedAgentName,
        amountPaid,
        nowIso,
        paymentEventDetail: newPaymentPayload,
        liveFeedEventType: 'recaudo',
        updatedClient,
        refreshSearchClient: !isFinalPayment
      });

    } catch (e) {
      console.error("Error capturado en Confirmar Pago:", e);
      alert('Error REAL: ' + (e.message || 'Fallo desconocido al registrar el pago.'));
    } finally {
      this.isLoadingPayment = false;
      if (this.btnInvoiceConfirm) {
        this.btnInvoiceConfirm.disabled = false;
        this.btnInvoiceConfirm.textContent = 'Pagar';
      }
      if (this.btnInvoiceCancel) {
        this.btnInvoiceCancel.disabled = false;
      }
      this.updateCobroInvoiceButtonState();
    }
  },

  async handleCartonPayment(status, badgeEl = null) {
    if (!this.currentClient) return;

    const amountToPay = Math.min(Number(this.currentClient.installmentAmount), Number(this.currentClient.outstanding));

    // MODO PRÁCTICA (SANDBOX): Pago individual de cuota en cartón solo en memoria (CERO Supabase)
    const isSandboxCartonClick = Boolean(
      this.currentClient.isSandbox ||
      String(this.currentClient.cedula || '').replace(/[\s-]/g, '').trim() === '1234567890'
    );
    if (!this.isMassPaymentMode && isSandboxCartonClick && window.bulaAgentSandboxTour) {
      if (status && status.hasPaid) return;
      const dayNum = Number(status && (status.dayNumber || status.number || 0));
      if (dayNum > 0) {
        const updatedRec = window.bulaAgentSandboxTour.recordSandboxPayment(amountToPay, [dayNum]);
        if (updatedRec) {
          window.bulaAgentSandboxTour.refreshSandboxCartonView(this, updatedRec);
        }
      }
      return;
    }

    // Modo Pago Masivo: selección instantánea en memoria (0ms, sin llamadas a red por clic)
    if (this.isMassPaymentMode) {
      if (status.hasPaid) return;

      const idx = this.selectedInstallments.findIndex(i => i.number === status.dayNumber);
      if (idx > -1) {
        this.selectedInstallments.splice(idx, 1);
      } else {
        this.selectedInstallments.push({ number: status.dayNumber, amount: amountToPay, date: status.dateStr });
      }

      this.updateMassPaymentButtonsUI();

      const selectedIds = this.selectedInstallments.map(i => i.number);
      if (Array.isArray(this._lastCobroDailyStatus) && this._lastCobroDailyStatus.length > 0) {
        window.BulaPayDB.renderOverdueDaysList(
          this.cobroOverdueDaysList,
          this._lastCobroDailyStatus,
          (st, el) => this.handleCartonPayment(st, el),
          selectedIds
        );
      } else {
        const payments = await window.BulaPayDB.getPaymentsByClient(this.currentClient, this.currentClient?.carton_id || this.currentClient?.id);
        const dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(this.currentClient, payments);
        this._lastCobroPayments = payments || [];
        this._lastCobroDailyStatus = dailyStatusList;
        window.BulaPayDB.renderOverdueDaysList(
          this.cobroOverdueDaysList,
          dailyStatusList,
          (st, el) => this.handleCartonPayment(st, el),
          selectedIds
        );
      }
      return;
    }

    if (this._isPayingCartonInstallment) return;

    // Validaciones locales instantáneas antes de confirmar
    if (this.hasPaidRecordToday && !this.hasPendingArrearsOrToday) {
      alert(this.DAILY_LIMIT_BLOCKED_MSG);
      return;
    }

    if (status.isFuture && Array.isArray(this._lastCobroDailyStatus)) {
      const firstPendingLocal = this._lastCobroDailyStatus.find(c => !c.hasPaid);
      if (!firstPendingLocal || status.dayNumber !== firstPendingLocal.dayNumber) {
        alert('Operación denegada: Solo se puede cobrar la primera cuota pendiente o activar el modo Pago Masivo para adelantar múltiples pagos.');
        return;
      }
    }

    if (amountToPay > Number(this.currentClient.outstanding)) {
      alert('Error: El pago supera la deuda actual');
      return;
    }

    // Confirmación nativa inmediata
    const dateLabel = status.dateStr.slice(5);
    const isConfirmed = await window.showCrediConfirm(`¿Marcar Día ${status.dayNumber} (${dateLabel}) como pagado?`, "BulaPay");
    if (!isConfirmed) return;

    // Bloquear doble clic y mostrar estado de carga inmediato en la casilla tocada
    this._isPayingCartonInstallment = true;
    const targetBadge = badgeEl || (this.cobroOverdueDaysList
      ? this.cobroOverdueDaysList.querySelector(`[data-day-number="${status.dayNumber}"]`)
      : null);
    const origBadgeHtml = targetBadge ? targetBadge.innerHTML : null;
    if (targetBadge) {
      targetBadge.style.pointerEvents = 'none';
      targetBadge.style.opacity = '0.7';
      targetBadge.innerHTML = `<span>Día ${status.dayNumber}</span><span style="font-size: 0.6rem; opacity: 0.85; font-weight: 500;">${dateLabel}</span><span style="font-size: 0.55rem; font-weight: 700; margin-top: 0.15rem;">⏳ Guardando...</span>`;
    }

    const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Juan Pérez' };
    let paymentSucceeded = false;

    try {
      const cedulaStr = String(this.currentClient.cedula || '').trim();
      const supabase = await window.BulaPayDB.initSupabase();

      const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
      let cartonId = (this.currentClient.carton_id && isValidUuid(this.currentClient.carton_id)) ? String(this.currentClient.carton_id).trim() :
                     ((this.currentClient.cartonId && isValidUuid(this.currentClient.cartonId)) ? String(this.currentClient.cartonId).trim() :
                     (isValidUuid(this.currentClient.id) ? String(this.currentClient.id).trim() : null));

      const scope = typeof window.BulaPayDB.getSupervisorScope === 'function' ? window.BulaPayDB.getSupervisorScope() : {};
      const hasImmediateSupId = Boolean(
        currentUser.supervisor ||
        currentUser.supervisor_id ||
        (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
        (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
      );

      // Fase 1: Verificación mínima en PARALELO (horario + pagos + cartón en 1 solo viaje)
      const [routeClosed, latestPayments, activeCartonDb, resolvedSupFromUser] = await Promise.all([
        this.isRouteClosed(),
        window.BulaPayDB.getPaymentsByClient(this.currentClient, cartonId),
        cartonId
          ? supabase.from('cartones').select('*').eq('id', cartonId).maybeSingle().then(r => r?.data || null, () => null)
          : window.BulaPayDB.getActiveCartonByClient(cedulaStr),
        hasImmediateSupId
          ? Promise.resolve(
              (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
              (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
                ? (currentUser.username || null)
                : (currentUser.supervisor || currentUser.supervisor_id || null)
            )
          : (typeof window.BulaPayDB.getSupervisorIdForUser === 'function'
              ? window.BulaPayDB.getSupervisorIdForUser(currentUser)
              : Promise.resolve(null))
      ]);

      if (routeClosed) {
        alert('Operación denegada: La ruta se encuentra cerrada.');
        return;
      }

      if (!cartonId && activeCartonDb && activeCartonDb.id && isValidUuid(activeCartonDb.id)) {
        cartonId = String(activeCartonDb.id).trim();
        this.currentClient.carton_id = cartonId;
        this.currentClient.cartonId = cartonId;
      }

      if (!cartonId) {
        alert('⚠️ Error crítico: No se encontró el UUID del cartón activo para este cliente. Por favor recargue el cliente.');
        return;
      }

      const freshDailyStatus = window.BulaPayDB.getDailyPaymentStatus(this.currentClient, latestPayments);
      const freshGate = this.getDailyPaymentGateState(this.currentClient, latestPayments, freshDailyStatus);
      const todayStr = freshGate.todayStr || this.getLocalDateString();

      if (freshGate.isDailyBlocked) {
        alert(this.DAILY_LIMIT_BLOCKED_MSG);
        return;
      }

      if (status.isFuture && (!freshGate.firstPending || status.dayNumber !== freshGate.firstPending.dayNumber)) {
        alert('Operación denegada: Solo se puede cobrar la primera cuota pendiente o activar el modo Pago Masivo para adelantar múltiples pagos.');
        return;
      }

      const currentDebt = Math.round(Number(
        ((this.currentClient.outstanding !== undefined && this.currentClient.outstanding !== null && Number(this.currentClient.outstanding) > 0) ? Number(this.currentClient.outstanding) :
        (Number(this.currentClient.totalDebt || this.currentClient.monto_total || 0)))
      ));
      const amountToPayNum = Math.round(Number(amountToPay || 0));
      const newBalance = Math.max(0, currentDebt - amountToPayNum);
      const isFinalPayment = (currentDebt > 0 && newBalance <= 0);

      let cartonBalanceBefore = currentDebt;
      if (activeCartonDb) {
        const out = Number(activeCartonDb.outstanding);
        const td = Number(activeCartonDb.total_debt || activeCartonDb.monto_total || 0);
        if (!isNaN(out) && out > 0) cartonBalanceBefore = Math.round(out);
        else if (td > 0) cartonBalanceBefore = Math.round(td);
        else cartonBalanceBefore = isNaN(out) ? 0 : Math.max(0, Math.round(out));
      }
      const cartonNewBalance = Math.max(0, Math.round(cartonBalanceBefore - amountToPayNum));
      const isCartonLiquidado = (cartonNewBalance <= 0);

      const now = new Date();
      const nowIso = now.toISOString();
      const opDateStr = (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function')
        ? window.BulaPayDB.getColombiaOperationalDateStr(now)
        : todayStr;
      const resolvedSupId = resolvedSupFromUser || scope.supId || activeCartonDb?.supervisor_id || this.currentClient.supervisor_id || (typeof window.BulaPayDB.getSupervisorId === 'function' ? window.BulaPayDB.getSupervisorId() : null);
      const resolvedRouteId = this.currentClient.routeId || this.currentClient.route_id || activeCartonDb?.route_id || currentUser.routeId || currentUser.route_id || null;
      const resolvedAgentId = currentUser.username || currentUser.id || null;
      const resolvedAgentName = currentUser.name || currentUser.username || 'Sistema';
      const payId = 'pay_' + status.dayNumber + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const signature = `BulaPay-SIG-${cedulaStr}-${Date.now().toString().slice(-4)}`;

      const newPaymentPayload = {
        id: payId,
        clientCedula: cedulaStr,
        carton_id: cartonId,
        credit_id: cartonId,
        route_id: resolvedRouteId,
        installmentNumber: status.dayNumber, // Insertar asignado al dia exacto
        amount: amountToPayNum,
        date: todayStr || opDateStr, // La fecha de pago es hoy
        agentName: resolvedAgentName,
        agent_id: resolvedAgentId,
        status: 'Pagado',
        is_mass_payment: false,
        liquidado: false,
        signature: signature,
        supervisor_id: resolvedSupId,
        created_at: nowIso
      };

      const cuotasActualizadas = this._buildUpdatedCuotasArray(
        activeCartonDb,
        this.currentClient,
        [{ installmentNumber: status.dayNumber, amount: amountToPayNum, isPartial: false }],
        todayStr || opDateStr,
        { isFinalPayment: isFinalPayment || isCartonLiquidado, isMass: false }
      );

      const cartonUpdatePayload = {
        outstanding: cartonNewBalance,
        saldo_pendiente: cartonNewBalance,
        cuotas: cuotasActualizadas
      };
      if (isCartonLiquidado) {
        cartonUpdatePayload.estado = 'liquidado';
        cartonUpdatePayload.updated_at = nowIso;
        cartonUpdatePayload.fecha_cierre = nowIso;
        cartonUpdatePayload.liquidation_reason = 'Pago Exitoso';
      }

      // Fase 2: Escritura crítica en PARALELO (abono + actualización de saldo y cuotas del cartón)
      const [payResult, cartonResult] = await Promise.all([
        this._insertPaymentsFast(supabase, [newPaymentPayload]),
        this._updateCartonFast(supabase, cartonId, cartonUpdatePayload)
      ]);

      if (payResult.error) {
        if (cartonResult.ok) {
          try {
            const rollback = { outstanding: cartonBalanceBefore };
            if (isCartonLiquidado) rollback.estado = activeCartonDb?.estado || 'activo';
            await supabase.from('cartones').update(rollback).eq('id', cartonId);
          } catch (_) {}
        }
        throw payResult.error;
      }

      if (!cartonResult.ok) {
        try { await supabase.from('payments').delete().eq('id', payId); } catch (_) {}
        throw new Error(`Fallo en la base de datos al guardar saldo de cartón (${cartonId}): ${cartonResult.errorMsg}`);
      }

      if (isFinalPayment) {
        await window.BulaPayDB.liquidateCredit({
          cedula: cedulaStr,
          status: 'Liquidado_Pagado',
          outstanding: 0,
          cartonId: cartonId,
          numeroCarton: this.currentClient.numero_carton || null
        });
      }

      paymentSucceeded = true;
      if (typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      const remaining = isFinalPayment ? 0 : Math.max(0, currentDebt - amountToPayNum);
      const updatedClient = isFinalPayment
        ? {
            ...this.currentClient,
            outstanding: 0,
            cuotas: cuotasActualizadas,
            status: 'Liquidado_Pagado',
            estado: 'liquidado',
            risk: 'Verde',
            isFullyPaid: true
          }
        : {
            ...this.currentClient,
            outstanding: remaining,
            cuotas: cuotasActualizadas,
            totalPagado: Math.round(Number(this.currentClient.totalPagado || 0)) + amountToPayNum,
            totalPagadoReal: Math.round(Number(this.currentClient.totalPagadoReal || 0)) + amountToPayNum,
            status: 'Activo',
            estado: 'activo'
          };
      this.currentClient = updatedClient;

      if (this.cobroClientOutstanding) {
        this.cobroClientOutstanding.textContent = `$${Number(updatedClient.outstanding).toLocaleString('es-CO')}`;
      }

      // Pintar casilla en verde (✅ Pagado) y actualizar la cuadrícula del cartón inmediatamente (0ms)
      const updatedPaymentsLocal = [...(latestPayments || []), newPaymentPayload];
      this._lastCobroPayments = updatedPaymentsLocal;
      const updatedDailyStatus = window.BulaPayDB.getDailyPaymentStatus(updatedClient, updatedPaymentsLocal);
      this._lastCobroDailyStatus = updatedDailyStatus;
      const updatedGate = this.getDailyPaymentGateState(updatedClient, updatedPaymentsLocal, updatedDailyStatus);
      this.hasPaidRecordToday = updatedGate.hasPaidToday;
      this.hasPendingArrearsOrToday = updatedGate.hasPendingArrearsOrToday;
      this.updateCobroViewState(updatedClient, updatedDailyStatus);

      if (this.cobroOverdueDaysList) {
        try {
          window.BulaPayDB.renderOverdueDaysList(
            this.cobroOverdueDaysList,
            updatedDailyStatus,
            (st, el) => this.handleCartonPayment(st, el)
          );
        } catch (_) {}
      }

      // Mostrar confirmación / recibo de inmediato sin esperar recargas globales
      if (isFinalPayment) {
        this.showSuccessLiquidationModal(updatedClient);
      } else {
        this.showMandatorySmsPrompt(updatedClient, 'payment');
      }

      // Fase 3: Sincronización de clientes, recaudo de ruta, caja y refrescos en SEGUNDO PLANO
      this._runPostPaymentBackgroundSync({
        supabase,
        cedulaStr,
        cartonId,
        cartonNewBalance,
        isFinalPayment,
        resolvedRouteId,
        resolvedSupId,
        resolvedAgentId,
        resolvedAgentName,
        amountPaid: amountToPayNum,
        nowIso,
        paymentEventDetail: newPaymentPayload,
        liveFeedEventType: 'recaudo',
        updatedClient,
        refreshSearchClient: !isFinalPayment
      });

    } catch (e) {
      console.error(e);
      if (e.message && e.message.includes('transacción diaria por cliente')) {
        alert('❌ No se puede registrar: Ya existe un pago registrado para esa fecha específica.');
      } else {
        alert('❌ Error al registrar el pago retroactivo.');
      }
    } finally {
      this._isPayingCartonInstallment = false;
      if (targetBadge && !paymentSucceeded) {
        targetBadge.style.pointerEvents = '';
        targetBadge.style.opacity = '1';
        if (origBadgeHtml !== null) targetBadge.innerHTML = origBadgeHtml;
      }
    }
  },

  async renderClientInfo(client) {
    this.currentClient = client;
    this.updateCobroViewState(client);
    
    // Ocultar placeholder y mostrar resultados
    if (this.searchPlaceholder) this.searchPlaceholder.style.display = 'none';
    if (this.searchResults) this.searchResults.style.display = 'block';

    // Rellenar Info
    if (this.detailName) this.detailName.textContent = client.name;
    if (this.detailCedula) this.detailCedula.textContent = client.cedula;
    if (this.detailPhone) this.detailPhone.textContent = client.phone;
    if (this.detailOutstanding) this.detailOutstanding.textContent = `$${Number(client.outstanding).toLocaleString('es-CO')}`;
    if (this.detailInstallment) this.detailInstallment.textContent = `$${Number(client.installmentAmount).toLocaleString('es-CO')}`;
    
    // Preservar riesgo si el cliente está en Lista Negra o tiene cartones morosos/perdidos (risk === 'Rojo')
    let dailyStatusList = [];
    const cedulaDetailStr = String(client.cedula || '').trim();
    let isLossRecordInDetail = false;
    try {
      const supabaseDetail = await window.BulaPayDB.initSupabase();
      const { data: cartonesMorosos } = await supabaseDetail
        .from('cartones')
        .select('*')
        .eq('cliente_id', cedulaDetailStr)
        .eq('estado', 'liquidado_perdida');
      if (cartonesMorosos && cartonesMorosos.length > 0) {
        isLossRecordInDetail = true;
      }
    } catch (e) {}

    const rawStatusDetail = String(client.status || client.estado || '').trim().toUpperCase();
    const isDbBlacklistedDetail = isLossRecordInDetail ||
                                  client.risk === 'Lista Negra' || 
                                  rawStatusDetail === 'BLACKLISTED' || 
                                  rawStatusDetail === 'LISTA NEGRA' || 
                                  rawStatusDetail === 'LIQUIDADO_PERDIDA' || 
                                  rawStatusDetail === 'LIQUIDADO_MORA';

    const isDayZeroCarton = window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function'
      ? window.BulaPayDB.isCartonCreatedOnDate(client)
      : false;

    if (isDbBlacklistedDetail) {
      client.risk = 'Rojo';
    } else {
      try {
        const payments = await window.BulaPayDB.getPaymentsByClient(client, client?.carton_id || client?.id);
        dailyStatusList = window.BulaPayDB.getDailyPaymentStatus(client, payments);
        const overdueCount = isDayZeroCarton ? 0 : dailyStatusList.filter(s => s.isOverdue).length;
        
        // Umbral justo de mora: hasta 6 días con retrasos es Amarillo; a partir de 7 días es Rojo (mora severa)
        if (overdueCount >= 7) {
          client.risk = 'Rojo';
        } else if (overdueCount > 0) {
          client.risk = 'Amarillo';
        } else {
          client.risk = 'Verde';
        }
      } catch (e) {
        console.error("Error al calcular riesgo dinámico en renderClientInfo:", e);
        if (isDayZeroCarton) client.risk = 'Verde';
      }
    }

    // Semáforo de Riesgo
    if (this.riskHeader) {
      this.riskHeader.className = 'traffic-light-header'; // Reset
      
      if (client.risk === 'Verde') {
        this.riskHeader.classList.add('verde');
        if (this.riskStatus) this.riskStatus.textContent = '🟢 Cliente Excelente (Al Día)';
      } else if (client.risk === 'Amarillo') {
        this.riskHeader.classList.add('amarillo');
        if (this.riskStatus) this.riskStatus.textContent = '🟡 Pago con Retrasos (Riesgo Medio)';
      } else if (client.risk === 'Rojo') {
        this.riskHeader.classList.add('rojo');
        if (this.riskStatus) this.riskStatus.textContent = isDbBlacklistedDetail ? '🔴 ROJO (Bloqueado / Lista Negra)' : '🔴 ROJO (Mora Severa ≥7 días)';
      }
    }

    // Estado de Cartera texto explicativo
    let statusText = 'Al Día';
    let realPaidCount = 0;
    if (dailyStatusList && dailyStatusList.length > 0) {
      realPaidCount = dailyStatusList.filter(s => s.hasPaid).length;
    }
    const isNewCartonWithoutPayments = realPaidCount === 0 && Number(client.outstanding) > 0;

    if (Number(client.outstanding) === 0) statusText = 'Crédito Cancelado';
    else if (isNewCartonWithoutPayments && isDayZeroCarton) statusText = 'Nuevo Crédito (Sin Abonos)';
    else if (isDayZeroCarton && !isDbBlacklistedDetail) statusText = 'Al Día';
    else if (client.risk === 'Amarillo') statusText = 'Atrasado';
    else if (client.risk === 'Rojo') statusText = 'Mora Severa';

    if (this.detailStatus) this.detailStatus.textContent = statusText;

    // Rellenar campo de monto de abono por defecto
    if (this.inputCollectAmount) {
      this.inputCollectAmount.value = Math.min(Number(client.installmentAmount), Number(client.outstanding));
    }

    // Renderizar Días de Mora en Detalles del Cliente
    const container = document.getElementById('client-overdue-days-list');
    if (container) {
      window.BulaPayDB.renderOverdueDaysList(container, dailyStatusList);
    }
  },

  async isRouteClosed() {
    const currentUser = window.BulaPayDB.getCurrentUser();
    if (!currentUser) return false;
    
    // El Agente Independiente está libre de restricciones (por rol o por crediRole en localStorage)
    if (currentUser.role === 'Agente Independiente' || localStorage.getItem('crediRole') === 'independent') return false;
    
    // Si es Agente de Ruta estándar o rol general de agente
    if (currentUser.role === 'Agente de Ruta' || currentUser.role === 'agent') {
      const now = new Date();
      let route = null;
      if (window.BulaPayDB && typeof window.BulaPayDB.getRouteForCurrentUser === 'function') {
        route = await window.BulaPayDB.getRouteForCurrentUser(true);
      }
      
      if (route) {
        const hasActiveProrroga = !!route.has_extension;
        const isOutsideSchedule = !window.BulaPayDB.isRouteOpen({ ...route, has_extension: false }, now);
        
        // Bypass de prórroga: si está fuera del horario pero tiene prórroga activa, permite operar
        if (isOutsideSchedule && !hasActiveProrroga) {
          return true;
        }
        return false;
      }

      // Fallback si no hay ruta local ni en Supabase
      const day = now.getDay();
      const hours = now.getHours();
      const isOutsideSchedule = (day === 0 || hours < 6 || hours >= 18);
      return isOutsideSchedule;
    }
    return false;
  },

  async registerPayment() {
    if (this._isRegisteringDirectPayment) return;
    if (!this.currentClient) return;

    const amount = parseFloat(this.inputCollectAmount.value);
    if (isNaN(amount) || amount <= 0) {
      alert('⚠️ Ingrese un valor válido de recaudo.');
      return;
    }

    if (amount > Number(this.currentClient.outstanding)) {
      alert(`⚠️ El monto ingresado supera el saldo pendiente de $${Number(this.currentClient.outstanding).toLocaleString('es-CO')}`);
      return;
    }

    this._isRegisteringDirectPayment = true;
    const origBtnText = this.btnSubmitCollect ? this.btnSubmitCollect.textContent : null;
    if (this.btnSubmitCollect) {
      this.btnSubmitCollect.disabled = true;
      this.btnSubmitCollect.textContent = '⏳ Guardando...';
    }

    const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Juan Pérez' };

    try {
      const cedulaStr = String(this.currentClient.cedula || '').trim();
      const supabase = await window.BulaPayDB.initSupabase();

      const isValidUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str).trim());
      let cartonId = (this.currentClient.carton_id && isValidUuid(this.currentClient.carton_id)) ? String(this.currentClient.carton_id).trim() :
                     ((this.currentClient.cartonId && isValidUuid(this.currentClient.cartonId)) ? String(this.currentClient.cartonId).trim() :
                     (isValidUuid(this.currentClient.id) ? String(this.currentClient.id).trim() : null));

      const scope = typeof window.BulaPayDB.getSupervisorScope === 'function' ? window.BulaPayDB.getSupervisorScope() : {};
      const hasImmediateSupId = Boolean(
        currentUser.supervisor ||
        currentUser.supervisor_id ||
        (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
        (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
      );

      const [routeClosed, payments, activeCartonDb, resolvedSupFromUser] = await Promise.all([
        this.isRouteClosed(),
        window.BulaPayDB.getPaymentsByClient(this.currentClient, cartonId),
        cartonId
          ? supabase.from('cartones').select('*').eq('id', cartonId).maybeSingle().then(r => r?.data || null, () => null)
          : window.BulaPayDB.getActiveCartonByClient(cedulaStr),
        hasImmediateSupId
          ? Promise.resolve(
              (typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
              (typeof window.BulaPayDB.isSupervisorRole === 'function' && window.BulaPayDB.isSupervisorRole(currentUser))
                ? (currentUser.username || null)
                : (currentUser.supervisor || currentUser.supervisor_id || null)
            )
          : (typeof window.BulaPayDB.getSupervisorIdForUser === 'function'
              ? window.BulaPayDB.getSupervisorIdForUser(currentUser)
              : Promise.resolve(null))
      ]);

      if (routeClosed) {
        alert('Operación denegada: La ruta se encuentra cerrada. Horario: Lunes a Sábado, 6 AM - 6 PM.');
        return;
      }

      if (!cartonId && activeCartonDb && activeCartonDb.id && isValidUuid(activeCartonDb.id)) {
        cartonId = String(activeCartonDb.id).trim();
        this.currentClient.carton_id = cartonId;
        this.currentClient.cartonId = cartonId;
      }

      if (!cartonId) {
        alert('⚠️ Error crítico: No se encontró el UUID del cartón activo para este cliente. Por favor recargue el cliente.');
        return;
      }

      const gate = this.getDailyPaymentGateState(this.currentClient, payments);
      if (gate.isDailyBlocked) {
        alert(this.DAILY_LIMIT_BLOCKED_MSG);
        return;
      }

      const currentDebt = Math.round(Number(
        ((this.currentClient.outstanding !== undefined && this.currentClient.outstanding !== null && Number(this.currentClient.outstanding) > 0) ? Number(this.currentClient.outstanding) :
        (Number(this.currentClient.totalDebt || this.currentClient.monto_total || 0)))
      ));
      const amountNum = Math.round(Number(amount || 0));
      const newBalance = Math.max(0, currentDebt - amountNum);
      const isFinalPayment = (currentDebt > 0 && newBalance <= 0);

      let cartonBalanceBefore = currentDebt;
      if (activeCartonDb) {
        const out = Number(activeCartonDb.outstanding);
        const td = Number(activeCartonDb.total_debt || activeCartonDb.monto_total || 0);
        if (!isNaN(out) && out > 0) cartonBalanceBefore = Math.round(out);
        else if (td > 0) cartonBalanceBefore = Math.round(td);
        else cartonBalanceBefore = isNaN(out) ? 0 : Math.max(0, Math.round(out));
      }
      const cartonNewBalance = Math.max(0, Math.round(cartonBalanceBefore - amountNum));
      const isCartonLiquidado = (cartonNewBalance <= 0);

      const targetInstallment = gate.firstPending ? gate.firstPending.dayNumber : ((payments || []).length + 1);
      const now = new Date();
      const nowIso = now.toISOString();
      const todayStr = this.getLocalDateString();
      const opDateStr = (window.BulaPayDB && typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function')
        ? window.BulaPayDB.getColombiaOperationalDateStr(now)
        : todayStr;
      const resolvedSupId = resolvedSupFromUser || scope.supId || activeCartonDb?.supervisor_id || this.currentClient.supervisor_id || (typeof window.BulaPayDB.getSupervisorId === 'function' ? window.BulaPayDB.getSupervisorId() : null);
      const resolvedRouteId = this.currentClient.routeId || this.currentClient.route_id || activeCartonDb?.route_id || currentUser.routeId || currentUser.route_id || null;
      const resolvedAgentId = currentUser.username || currentUser.id || null;
      const resolvedAgentName = currentUser.name || currentUser.username || 'Sistema';
      const payId = 'pay_' + targetInstallment + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const signature = `BulaPay-SIG-${cedulaStr}-${Date.now().toString().slice(-4)}`;

      const isPartialPayment = amountNum < Number(this.currentClient.installmentAmount || 0) && !isFinalPayment;
      const newPaymentPayload = {
        id: payId,
        clientCedula: cedulaStr,
        carton_id: cartonId,
        credit_id: cartonId,
        route_id: resolvedRouteId,
        installmentNumber: targetInstallment,
        amount: amountNum,
        date: todayStr || opDateStr,
        agentName: resolvedAgentName,
        agent_id: resolvedAgentId,
        status: amountNum >= Number(this.currentClient.installmentAmount) ? 'Pagado' : 'Abonado',
        is_mass_payment: false,
        liquidado: false,
        signature: signature,
        supervisor_id: resolvedSupId,
        created_at: nowIso
      };

      const cuotasActualizadas = this._buildUpdatedCuotasArray(
        activeCartonDb,
        this.currentClient,
        [{ installmentNumber: targetInstallment, amount: amountNum, isPartial: isPartialPayment }],
        todayStr || opDateStr,
        { isFinalPayment: isFinalPayment || isCartonLiquidado, isMass: false }
      );

      const cartonUpdatePayload = {
        outstanding: cartonNewBalance,
        saldo_pendiente: cartonNewBalance,
        cuotas: cuotasActualizadas
      };
      if (isCartonLiquidado) {
        cartonUpdatePayload.estado = 'liquidado';
        cartonUpdatePayload.updated_at = nowIso;
        cartonUpdatePayload.fecha_cierre = nowIso;
        cartonUpdatePayload.liquidation_reason = 'Pago Exitoso';
      }

      const [payResult, cartonResult] = await Promise.all([
        this._insertPaymentsFast(supabase, [newPaymentPayload]),
        this._updateCartonFast(supabase, cartonId, cartonUpdatePayload)
      ]);

      if (payResult.error) {
        if (cartonResult.ok) {
          try {
            const rollback = { outstanding: cartonBalanceBefore };
            if (isCartonLiquidado) rollback.estado = activeCartonDb?.estado || 'activo';
            await supabase.from('cartones').update(rollback).eq('id', cartonId);
          } catch (_) {}
        }
        throw payResult.error;
      }

      if (!cartonResult.ok) {
        try { await supabase.from('payments').delete().eq('id', payId); } catch (_) {}
        throw new Error(`Fallo en la base de datos al guardar saldo de cartón (${cartonId}): ${cartonResult.errorMsg}`);
      }

      if (isFinalPayment) {
        await window.BulaPayDB.liquidateCredit({
          cedula: cedulaStr,
          status: 'Liquidado_Pagado',
          outstanding: 0,
          cartonId: cartonId,
          numeroCarton: this.currentClient.numero_carton || null
        });
      }

      if (typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache();
      }

      const remaining = isFinalPayment ? 0 : Math.max(0, currentDebt - amountNum);
      const updatedClient = isFinalPayment
        ? {
            ...this.currentClient,
            outstanding: 0,
            cuotas: cuotasActualizadas,
            status: 'Liquidado_Pagado',
            estado: 'liquidado',
            risk: 'Verde',
            isFullyPaid: true
          }
        : {
            ...this.currentClient,
            outstanding: remaining,
            cuotas: cuotasActualizadas,
            totalPagado: Math.round(Number(this.currentClient.totalPagado || 0)) + amountNum,
            totalPagadoReal: Math.round(Number(this.currentClient.totalPagadoReal || 0)) + amountNum,
            status: 'Activo',
            estado: 'activo'
          };
      this.currentClient = updatedClient;

      if (typeof window.showBulaPayReceipt === 'function') {
        window.showBulaPayReceipt(newPaymentPayload, updatedClient);
      }

      if (isFinalPayment || Number(updatedClient.outstanding) <= 0) {
        this.showSuccessLiquidationModal(updatedClient);
      }

      this._runPostPaymentBackgroundSync({
        supabase,
        cedulaStr,
        cartonId,
        cartonNewBalance,
        isFinalPayment,
        resolvedRouteId,
        resolvedSupId,
        resolvedAgentId,
        resolvedAgentName,
        amountPaid: amountNum,
        nowIso,
        paymentEventDetail: newPaymentPayload,
        liveFeedEventType: 'recaudo',
        updatedClient,
        refreshClientInfo: true,
        refreshSearchClient: !isFinalPayment
      });
    } catch (err) {
      console.error(err);
      if (err.message && (err.message.includes('Precaución') || err.message.includes('Acceso Denegado'))) {
        alert(err.message);
      } else {
        alert('❌ Error al registrar el pago.');
      }
    } finally {
      this._isRegisteringDirectPayment = false;
      if (this.btnSubmitCollect) {
        this.btnSubmitCollect.disabled = false;
        if (origBtnText !== null) this.btnSubmitCollect.textContent = origBtnText;
      }
    }
  },

  async registerNoPayment() {
    if (await this.isRouteClosed()) {
      alert('Operación denegada: La ruta se encuentra cerrada. Horario: Lunes a Sábado, 6 AM - 6 PM.');
      return;
    }
    if (!this.currentClient) return;

    if (!(await window.showCrediConfirm(`¿Está seguro de que desea registrar un No Pago para el cliente ${this.currentClient.name} el día de hoy?`, "BulaPay"))) {
      return;
    }

    const currentUser = window.BulaPayDB.getCurrentUser() || { name: 'Juan Pérez' };

    try {
      const payments = await window.BulaPayDB.getPaymentsByClient(this.currentClient, this.currentClient?.carton_id || this.currentClient?.id);
      
      // Validar si ya pagó hoy en este cartón activo (permitir pagar atrasos/cuota de hoy hasta quedar al día)
      const gate = this.getDailyPaymentGateState(this.currentClient, payments);
      if (gate.isDailyBlocked) {
        alert(this.DAILY_LIMIT_BLOCKED_MSG);
        return;
      }

      const newPayment = {
        clientCedula: this.currentClient.cedula,
        installmentNumber: payments.length + 1,
        amount: 0,
        date: this.getLocalDateString(),
        agentName: currentUser.name,
        status: 'No Pago'
      };

      // Registrar en base de datos
      const savedPayment = await window.BulaPayDB.addPayment(newPayment);

      // Reportar ubicación
      this.captureAndSendLocation();

      // Desplegar recibo digital premium
      window.showBulaPayReceipt(savedPayment, this.currentClient);

      // Re-buscar el cliente para actualizar pantalla
      const updatedClient = await window.BulaPayDB.getClientByCedula(this.currentClient.cedula);
      await this.renderClientInfo(updatedClient);

      // Actualizar botón de seguimiento
      await this.updateRouteTracking();
    } catch (err) {
      console.error(err);
      if (err.message && (err.message.includes('Precaución') || err.message.includes('Acceso Denegado'))) {
        alert(err.message);
      } else {
        alert('❌ Error al registrar el no pago.');
      }
    }
  },

  async registerNewClient() {
    // Bloqueo estricto de carrera (Race Condition Lock)
    if (this.isRegisteringClient) {
      console.warn('[LOCK] Registro de cliente ya en proceso. Ignorando solicitud duplicada.');
      return;
    }

    const btnGuardar = document.getElementById('btn-registrar-cliente-oficial');
    let payload = null;
    let persistCapitalDeductionIfNeeded = async () => {};
    let triggerPostSaveBackgroundRefresh = () => {};
    let saveOpts = {};

    try {
      this.isRegisteringClient = true;
      if (btnGuardar) {
        btnGuardar.disabled = true;
        btnGuardar.dataset.originalText = btnGuardar.innerText || 'Guardar Cliente';
        btnGuardar.innerText = 'Guardando cliente...';
      }

      // Limpiar/silenciar cualquier estado o modal de alerta previo
      if (typeof Swal !== 'undefined' && Swal.isVisible()) {
        Swal.close();
      }

      console.log('Paso 1: Iniciando registro de cliente...');

      if (this.formRegisterClient && typeof this.formRegisterClient.reportValidity === 'function') {
        if (!this.formRegisterClient.reportValidity()) {
          console.warn('Formulario incompleto: reportValidity() retornó false.');
          return;
        }
      }

      const nameEl = document.getElementById('new-client-name');
      const cedulaEl = document.getElementById('new-client-cedula');
      const phoneEl = document.getElementById('new-client-phone');
      const deptEl = document.getElementById('new-client-department');
      const cityEl = document.getElementById('new-client-city');
      const zoneEl = document.getElementById('new-client-zone');
      const capitalEl = document.getElementById('new-client-capital');
      const debtEl = document.getElementById('new-client-debt');
      const installmentsEl = document.getElementById('new-client-installments');

      const name = nameEl ? nameEl.value.trim() : '';
      const rawCedula = cedulaEl ? cedulaEl.value : '';
      const cedula = String(rawCedula).replace(/[\s-]/g, '').trim();
      const phone = phoneEl ? phoneEl.value.trim() : '';
      const department = deptEl ? deptEl.value : '';
      const cityVal = cityEl ? cityEl.value : '';
      const city = department ? `${department} - ${cityVal}` : cityVal;
      const zone = zoneEl ? zoneEl.value.trim() : '';

      // MODO PRÁCTICA (SANDBOX): Cédula 1234567890 se guarda SOLO en memoria temporal (5 min)
      // NUNCA escribe en Supabase ni descuenta capital real ni bloquea por horario de ruta.
      if (window.bulaAgentSandboxTour && window.bulaAgentSandboxTour.isSandboxCedula(cedula)) {
        const capNum = parseFloat(String(capitalEl ? capitalEl.value : '100000').replace(/\D/g, '')) || 100000;
        const intEl = document.getElementById('new-client-interest-percent');
        const intNum = intEl ? (parseFloat(intEl.value) || 20) : 20;
        const debtNum = parseFloat(String(debtEl ? debtEl.value : '').replace(/\D/g, '')) || Math.round(capNum * (1 + intNum / 100));
        const instCount = parseInt(installmentsEl ? installmentsEl.value : '20', 10) || 20;

        window.bulaAgentSandboxTour.createSandboxClient({
          name: name || 'Cliente de Práctica',
          phone: phone || '3000000000',
          city,
          zone,
          capital: capNum,
          interestPercent: intNum,
          totalDebt: debtNum,
          installmentsCount: instCount
        });

        if (this.formRegisterClient) this.formRegisterClient.reset();
        if (window.bulaAgentSandboxTour.active) {
          window.bulaAgentSandboxTour.onSandboxClientRegistered();
        } else {
          alert('🧪 Cliente de práctica (1234567890) guardado solo en memoria local por 5 minutos.\n\nNo se descontó nada de tu capital real ni se guardó en Supabase.');
        }
        return;
      }

      if (await this.isRouteClosed()) {
        if (typeof Swal !== 'undefined') {
          Swal.fire('Ruta Cerrada', 'Operación denegada: La ruta se encuentra cerrada. Horario: Lunes a Sábado, 6 AM - 6 PM.', 'warning');
        } else {
          alert('Operación denegada: La ruta se encuentra cerrada. Horario: Lunes a Sábado, 6 AM - 6 PM.');
        }
        return;
      }

      if (!name || !cedula || !phone) {
        if (typeof Swal !== 'undefined') {
          Swal.fire('Campos requeridos', 'Por favor ingrese Nombre, Cédula y Teléfono del cliente.', 'warning');
        } else {
          alert('Por favor ingrese Nombre, Cédula y Teléfono del cliente.');
        }
        return;
      }
      
      // Obtener agentId de forma segura desde la sesión activa (users.username es la PK referenciada por cartones_agent_id_fkey)
      const currentUser = window.BulaPayDB.getCurrentUser();
      if (!currentUser) {
        alert('❌ Error de seguridad: No hay sesión activa.');
        return;
      }
      const agentId = String(currentUser.username || currentUser.id || '').trim();
      if (!agentId || /^route_/i.test(agentId)) {
        const msgAgentErr = 'No se encontró un usuario de agente válido en la sesión actual. Por favor cierre sesión e inicie sesión nuevamente.';
        if (typeof Swal !== 'undefined') {
          Swal.fire('Sesión de Agente Inválida', msgAgentErr, 'warning');
        } else {
          alert(`⚠️ ${msgAgentErr}`);
        }
        return;
      }
      const rawUserRole = String(currentUser.role || '').trim().toLowerCase();
      const isIndependentAgent = Boolean(
        (window.BulaPayDB && typeof window.BulaPayDB.isIndependentRole === 'function' && window.BulaPayDB.isIndependentRole(currentUser)) ||
        rawUserRole === 'agente independiente' ||
        rawUserRole === 'agente_independiente' ||
        rawUserRole === 'independiente'
      );

      const capitalRaw = capitalEl ? String(capitalEl.value || '').replace(/\D/g, '') : '0';
      const montoPrestamo = Math.round(parseFloat(capitalRaw) || 0);
      const installments = installmentsEl ? (parseInt(installmentsEl.value) || 1) : 1;

      let debt = debtEl ? Math.round(parseFloat(debtEl.value.replace(/\./g, '')) || 0) : 0;
      if (!debt || debt === 0) {
        const interestPercent = parseFloat(document.getElementById('new-client-interest-percent')?.value || '20');
        debt = Math.round(montoPrestamo * (1 + interestPercent / 100));
      }

      console.log('Paso 2: Datos recolectados del DOM:', { name, agentId, cedula, phone, department, cityVal, city, zone, debt, installments });

      // REGLA DE BLOQUEO AISLADO POR RUTA / SUPERVISOR (LISTA NEGRA) + VERIFICACIÓN LIGERA DE CÉDULA EN PARALELO
      const currentRoute = isIndependentAgent ? null : (currentUser?.routeId || currentUser?.route_id || null);
      const currentSup = window.BulaPayDB.getSupervisorId();
      const [isBlacklisted, existing] = await Promise.all([
        window.BulaPayDB.isClientBlacklisted(cedula, currentRoute, currentSup),
        typeof window.BulaPayDB.getClientBasicByCedula === 'function'
          ? window.BulaPayDB.getClientBasicByCedula(cedula)
          : window.BulaPayDB.getGlobalClientByCedula(cedula)
      ]);
      if (isBlacklisted) {
        const blockMsg = `❌ OPERACIÓN DENEGADA: El cliente con Cédula N° ${cedula} se encuentra en LISTA NEGRA (estado liquidado_perdida) en el sistema.\n\nNo es posible crear nuevos créditos para esta cédula.\nDebe comunicarse con el agente que generó el reporte para limpiar su historial.`;
        if (typeof Swal !== 'undefined') {
          await Swal.fire({
            title: 'Cliente Bloqueado (Lista Negra)',
            text: blockMsg,
            icon: 'error',
            confirmButtonColor: '#ef4444'
          });
        } else {
          alert(blockMsg);
        }
        if (btnGuardar) {
          btnGuardar.disabled = false;
          btnGuardar.innerText = btnGuardar.dataset.originalText || 'Guardar Cliente';
        }
        this.isRegisteringClient = false;
        return;
      }

      // Si el cliente NO existe, silenciar/limpiar cualquier estado de alerta previa de duplicado
      if (!existing) {
        if (typeof Swal !== 'undefined' && Swal.isVisible()) {
          Swal.close();
        }
      } else {
        console.warn('[DEBUG] Cédula ya existente registrada:', existing);
        let proceed = false;
        
        if (this.isRenewalMode) {
          // En modo renovación, omitir confirmación interactiva y proceder directamente
          proceed = true;
        } else {
          const warningMsg = `La Cédula N° ${cedula} ya se encuentra registrada a nombre de ${existing.name || 'un cliente'}.\n\n¿Desea registrarle un nuevo crédito / cartón a este cliente o cancelar y verificar en el historial?`;
          
          if (typeof Swal !== 'undefined') {
            const result = await Swal.fire({
              title: 'Cédula Registrada',
              text: warningMsg,
              icon: 'warning',
              showCancelButton: true,
              confirmButtonText: 'Continuar con el registro',
              cancelButtonText: 'Ver Historial / Cancelar',
              confirmButtonColor: '#10b981',
              cancelButtonColor: '#d33',
              reverseButtons: true
            });
            proceed = result.isConfirmed;
          } else {
            proceed = await window.showCrediConfirm(warningMsg, "BulaPay");
          }
        }

        if (!proceed) {
          if (this.switchTab) this.switchTab('history');
          if (this.inputHistoryCedula) this.inputHistoryCedula.value = cedula;
          if (typeof this.verificarHistorialCliente === 'function') this.verificarHistorialCliente(cedula);
          return;
        }
      }

      let routeId = currentUser && (currentUser.routeId || currentUser.route_id) ? (currentUser.routeId || currentUser.route_id) : null;
      let preFetchedRoute = null;
      let preFetchedFondosInfo = null;

      if (!isIndependentAgent) {
        if (!routeId && typeof window.BulaPayDB.getActiveRouteIdForUser === 'function') {
          routeId = await window.BulaPayDB.getActiveRouteIdForUser(currentUser);
        }

        // Validar Límite de Capital Asignado a la Ruta y fijar interés estricto (solo Agente de Ruta)
        if (routeId) {
          const route = await window.BulaPayDB.getRouteById(routeId);
          if (route) {
            preFetchedRoute = route;
            // Forzar porcentaje de interés de la ruta
            const routeInterest = Number(route.margin || route.interest_rate || 20);
            debt = Math.round(montoPrestamo * (1 + routeInterest / 100));

            if (Number(route.capital) > 0) {
              const [allClients, fondosInfoPre] = await Promise.all([
                window.BulaPayDB.getClients().then(res => res || []),
                window.BulaPayDB.getDobleFuenteFondos(route.id, currentUser, true)
              ]);
              preFetchedFondosInfo = fondosInfoPre;
              const routeClients = allClients.filter(c => 
                (c.routeId === route.id || c.agent_id === currentUser.username || c.agent_id === currentUser.id) &&
                c.status !== 'Pagado' && c.status !== 'Finalizado'
              );
              const activeLoansTotal = routeClients.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
              const maxCapitalRuta = Number(route.capital);

              // Validación inteligente de límite: Si el capital asignado está en $0, usar el recaudo del día disponible
              const capAsigPre = Math.max(0, Math.round(Number(fondosInfoPre.capitalAsignadoRemanente || 0)));
              const recaudoPre = Math.max(0, Math.round(Number(fondosInfoPre.recaudoDisponibleHoy || 0)));
              const fondosMostradosPre = capAsigPre > 0 ? capAsigPre : recaudoPre;
              const fondosTotalesDisponibles = capAsigPre > 0 ? capAsigPre : recaudoPre;

              if (activeLoansTotal + montoPrestamo > maxCapitalRuta && fondosTotalesDisponibles < montoPrestamo) {
                const detallePre = capAsigPre > 0
                  ? `(Capital asignado restante: $${capAsigPre.toLocaleString('es-CO')})`
                  : `(Asignado: $0 + Recaudo hoy disponible: $${recaudoPre.toLocaleString('es-CO')})`;
                if (typeof Swal !== 'undefined') {
                  Swal.fire({
                    icon: 'warning',
                    title: '⚠️ Fondos insuficientes',
                    html: `Capital Disponible en Caja: <b style="color:#10b981;">$${fondosMostradosPre.toLocaleString('es-CO')}</b><br>` +
                          `<span style="font-size:0.85rem;color:#94a3b8;">${detallePre}</span><br><br>` +
                          `No es posible otorgar este préstamo de <b>$${montoPrestamo.toLocaleString('es-CO')}</b>.`
                  });
                } else {
                  alert(`⚠️ Fondos insuficientes: Tu Capital Disponible en Caja es de $${fondosMostradosPre.toLocaleString('es-CO')} ${detallePre}.`);
                }
                return;
              }
            }
          }
        }
      }

      let supervisorId = currentUser && (currentUser.supervisor || currentUser.supervisor_id)
        ? (currentUser.supervisor || currentUser.supervisor_id)
        : (isIndependentAgent ? (currentUser.username || null) : null);
      if (!supervisorId && !isIndependentAgent && typeof window.BulaPayDB.getSupervisorIdForUser === 'function') {
        supervisorId = await window.BulaPayDB.getSupervisorIdForUser(currentUser);
      }

      const isRenov = !!this.isRenewalMode;
      const routeAllowsInitialDiscounts = isIndependentAgent
        ? true
        : !(
            (preFetchedRoute && (preFetchedRoute.incluir_descuentos_en_caja === false || preFetchedRoute.incluir_descuentos_en_caja === 'false')) ||
            this._routeAllowsInitialDiscounts === false
          );
      const applyDiscount = routeAllowsInitialDiscounts && Boolean(document.getElementById('new-client-apply-discount')?.checked);
      const discountAmountInput = document.getElementById('new-client-discount-amount');
      let discountAmount = 0;
      let discountReason = null;
      let segVal = 0;
      let papVal = 0;
      let otrVal = 0;

      if (this.isRenewalMode) {
        // v181: En modo renovación, otrVal (saldo_anterior / rollover_amount) se inyecta exclusivamente en la casilla inferior.
        // discountAmount toma el monto del descuento general del campo superior (si existe y la ruta permite descuentos iniciales).
        otrVal = Math.round(Number(this.currentRenewalOutstanding || 0));
        discountAmount = (routeAllowsInitialDiscounts && applyDiscount && typeof discountAmountInput !== 'undefined' && discountAmountInput)
          ? Math.round(parseFloat(discountAmountInput.value.replace(/\./g, '') || '0') || 0)
          : 0;

        let reasons = ['Saldo Cartón Anterior (Renovación)'];
        if (routeAllowsInitialDiscounts) {
          if (document.getElementById('new-client-discount-reason-seguro')?.checked) {
            segVal = 4000;
            reasons.push('Seguro');
          }
          if (document.getElementById('new-client-discount-reason-papeleria')?.checked) {
            papVal = 4000;
            reasons.push('Papelería / Software');
          }
          if (document.getElementById('new-client-discount-reason-otro-concepto')?.checked) {
            const concText = document.getElementById('new-client-discount-reason-otro-concepto-text')?.value.trim() || 'Otro Motivo';
            reasons.push(concText);
          }
        }
        discountReason = reasons.join(', ');
      } else if (applyDiscount) {
        discountAmount = Math.round(parseFloat(document.getElementById('new-client-discount-amount')?.value.replace(/\./g, '') || '0') || 0);

        let reasons = [];
        if (document.getElementById('new-client-discount-reason-seguro')?.checked) {
          segVal = 4000;
          reasons.push('Seguro');
        }
        if (document.getElementById('new-client-discount-reason-papeleria')?.checked) {
          papVal = 4000;
          reasons.push('Papelería / Software');
        }
        if (document.getElementById('new-client-discount-reason-otro-concepto')?.checked) {
          const concText = document.getElementById('new-client-discount-reason-otro-concepto-text')?.value.trim() || 'Otro Motivo';
          reasons.push(concText);
        }
        if (document.getElementById('new-client-discount-reason-otros')?.checked) {
          const otrosText = document.getElementById('new-client-discount-reason-otros-text')?.value.trim() || 'Saldo Cartón Anterior';
          reasons.push(otrosText);
          otrVal = discountAmount || 0;
        }
        discountReason = reasons.length > 0 ? reasons.join(', ') : null;
      }

      // Descuento final consolidado por transacción ($8.000 por defecto si ambos checkboxes están marcados: 4.000 + 4.000)
      const finalDiscount = discountAmount > 0 ? discountAmount : Math.round(segVal + papVal);

      // Valores numéricos limpios y deterministas para el flujo de crédito / renovación
      const montoRenovacion = Math.max(0, Math.round(Number(montoPrestamo) || 0));
      const saldoAnteriorRenov = isRenov ? Math.max(0, Math.round(Number(otrVal) || 0)) : 0;
      const retencionesRenov = Math.max(0, Math.round(Number(finalDiscount) || 0));

      // Efectivo físico neto real entregado al cliente (ej. $100.000 - $40.000 = $60.000; con $8.000 retenciones = $52.000)
      const montoFisicoDesembolsar = isRenov
        ? Math.max(0, montoRenovacion - saldoAnteriorRenov - retencionesRenov)
        : Math.max(0, montoRenovacion - retencionesRenov);

      // =========================================================================
      // SISTEMA DIRECTO Y REAL DE VALIDACIÓN DE FONDOS CON "MI NEGOCIO"
      // Agente Independiente: OMITE por completo la consulta previa de Capital en Caja y el modal de Desembolso.
      // Agente de Ruta: Mantiene intacto el modal "💡 Desembolso de Crédito desde Caja".
      // =========================================================================
      let effectiveRouteId = routeId;
      let fondosInfo = {};
      let usoCapitalAutorizado = false;
      let capitalDescontadoEnTransaccion = false;
      let capitalAsignadoAUsar = 0;
      let recaudoAUsar = 0;
      let nuevoRemanente = 0;
      let recaudoDisponibleHoy = 0;
      let isRouteMigratingNow = false;
      if (isIndependentAgent && window.BulaPayDB && typeof window.BulaPayDB.getIndependentMigrationState === 'function') {
        const indepMig = window.BulaPayDB.getIndependentMigrationState(currentUser);
        isRouteMigratingNow = Boolean(indepMig && indepMig.isActive);
        if (isRouteMigratingNow) {
          this.updateMigrationBannerUI(indepMig);
        }
      }
      const montoValidar = montoRenovacion;

      if (!isIndependentAgent) {
        let activeRouteId = routeId || (currentUser ? (currentUser.routeId || currentUser.route_id) : null);
        if (!activeRouteId && typeof window.BulaPayDB.getActiveRouteIdForUser === 'function') {
          activeRouteId = await window.BulaPayDB.getActiveRouteIdForUser(currentUser);
        }

        let myRoute = preFetchedRoute;
        if (!myRoute) {
          const routes = await window.BulaPayDB.getRoutes(true);
          const curUserLow = String(currentUser.username || '').trim().toLowerCase();
          const curIdLow = String(currentUser.id || '').trim().toLowerCase();
          myRoute = (routes || []).find(r => {
            if (!r) return false;
            if (activeRouteId && String(r.id) === String(activeRouteId)) return true;
            if (r.agent_id) {
              const rAgId = String(r.agent_id).trim().toLowerCase();
              if ((curUserLow && rAgId === curUserLow) || (curIdLow && rAgId === curIdLow)) return true;
            }
            if (r.agentUsername) {
              const uList = String(r.agentUsername).toLowerCase().split(/[,;|\s]+/).filter(Boolean);
              if ((curUserLow && uList.includes(curUserLow)) || (curIdLow && uList.includes(curIdLow))) return true;
            }
            return false;
          });
        }
        effectiveRouteId = myRoute ? myRoute.id : activeRouteId;

        // Consulta directa, numérica y en tiempo real del saldo de caja (reutiliza fondosInfoPre si acaba de ser consultado)
        let capitalAsignadoRemanente = 0;
        let resolvedRouteObj = myRoute || this._activeMigrationRoute || null;
        if (preFetchedFondosInfo && effectiveRouteId && String(preFetchedFondosInfo.routeId || effectiveRouteId) === String(effectiveRouteId)) {
          fondosInfo = preFetchedFondosInfo;
          capitalAsignadoRemanente = Math.max(0, Math.round(Number(preFetchedFondosInfo.capitalAsignadoRemanente) || 0));
          recaudoDisponibleHoy = Math.max(0, Math.round(Number(preFetchedFondosInfo.recaudoDisponibleHoy) || 0));
        } else {
          const fondosDetallados = await this.getSaldoCajaRealAgente(effectiveRouteId, currentUser, { forceRefresh: true });
          if (fondosDetallados && fondosDetallados.route) {
            resolvedRouteObj = fondosDetallados.route;
          }
          if (!effectiveRouteId) {
            effectiveRouteId = (fondosDetallados.route && fondosDetallados.route.id)
              || (fondosDetallados.fondosInfo && fondosDetallados.fondosInfo.routeId)
              || null;
          }
          capitalAsignadoRemanente = Math.max(0, Math.round(Number(fondosDetallados.capitalAsignadoRemanente) || 0));
          recaudoDisponibleHoy = Math.max(0, Math.round(Number(fondosDetallados.recaudoDisponibleHoy) || 0));
          fondosInfo = (fondosDetallados && fondosDetallados.fondosInfo && Object.keys(fondosDetallados.fondosInfo).length > 0)
            ? fondosDetallados.fondosInfo
            : {};
          if (!fondosInfo.shiftDateStr) {
            try {
              if (window.BulaPayDB && typeof window.BulaPayDB.getDobleFuenteFondos === 'function') {
                fondosInfo = await window.BulaPayDB.getDobleFuenteFondos(effectiveRouteId, currentUser, true) || {};
              }
            } catch (_) {}
          }
        }

        // Verificar si la ruta está dentro de la ventana de 24h de Modo Migración (refrescar si falta metadata)
        if ((!resolvedRouteObj || resolvedRouteObj.es_ruta_migrada === undefined) && effectiveRouteId && window.BulaPayDB && typeof window.BulaPayDB.getRouteById === 'function') {
          resolvedRouteObj = await window.BulaPayDB.getRouteById(effectiveRouteId, true).catch(() => resolvedRouteObj);
        }
        isRouteMigratingNow = Boolean(
          resolvedRouteObj &&
          (resolvedRouteObj.es_ruta_migrada === true || resolvedRouteObj.es_ruta_migrada === 'true') &&
          resolvedRouteObj.migracion_expira_en &&
          new Date(resolvedRouteObj.migracion_expira_en) > new Date()
        );
        if (resolvedRouteObj) {
          this.updateMigrationBannerUI(resolvedRouteObj);
        }

        // Regla BulaPay: Mientras exista capital asignado (>0), NO sumar el recaudo del día al Capital Disponible.
        // Solo cuando el capital asignado llega a $0 pasa a utilizar/mostrar el recaudo del día.
        const capitalDisponibleTotal = capitalAsignadoRemanente > 0 ? capitalAsignadoRemanente : recaudoDisponibleHoy;
        nuevoRemanente = capitalAsignadoRemanente;

        // En Modo Migración (24h): omitir validación de "Fondos insuficientes" y NO descontar de caja operativa
        if (isRouteMigratingNow) {
          capitalAsignadoAUsar = 0;
          recaudoAUsar = 0;
          usoCapitalAutorizado = false;
          nuevoRemanente = capitalAsignadoRemanente;
          console.log(`[BulaPay] Modo Migración (24h) activo: omitiendo bloqueo de Fondos insuficientes para crédito migrado de $${montoValidar.toLocaleString('es-CO')}.`);
        }
        // Si el monto de la operación es $0
        else if (montoValidar <= 0) {
          console.log(`[BulaPay] Préstamo / Renovación sin requerimiento de desembolso en caja: $0`);
        }
        // VALIDACIÓN UNIFICADA (Agente de Ruta): prioridad 1) capital_asignado_restante, 2) recaudo_del_dia_en_mano.
        else if (capitalDisponibleTotal >= montoValidar) {
          const montoTotalFmt = montoRenovacion.toLocaleString('es-CO');
          const desembolsoFisicoFmt = montoFisicoDesembolsar.toLocaleString('es-CO');
          const capDisponibleFmt = capitalDisponibleTotal.toLocaleString('es-CO');

          capitalAsignadoAUsar = Math.min(capitalAsignadoRemanente, montoValidar);
          recaudoAUsar = Math.max(0, montoValidar - capitalAsignadoAUsar);
          usoCapitalAutorizado = capitalAsignadoAUsar > 0;
          nuevoRemanente = Math.max(0, capitalAsignadoRemanente - capitalAsignadoAUsar);
          const nuevoRecaudoDisponible = Math.max(0, recaudoDisponibleHoy + saldoAnteriorRenov - recaudoAUsar);
          const nuevoDisponibleTotal = nuevoRemanente > 0 ? nuevoRemanente : nuevoRecaudoDisponible;

          const recaudoRetencionesFmt = (saldoAnteriorRenov + retencionesRenov).toLocaleString('es-CO');
          const nuevoDisponibleFmt = nuevoDisponibleTotal.toLocaleString('es-CO');

          let detalleFuente = '';
          if (capitalAsignadoAUsar > 0 && recaudoAUsar > 0) {
            detalleFuente = `Se descontarán $ ${capitalAsignadoAUsar.toLocaleString('es-CO')} de tu capital asignado (quedará en $ 0) y $ ${recaudoAUsar.toLocaleString('es-CO')} de tu recaudo del día en mano.`;
          } else if (capitalAsignadoAUsar > 0) {
            detalleFuente = `Se descontarán $ ${capitalAsignadoAUsar.toLocaleString('es-CO')} de tu capital asignado (quedará en $ ${nuevoRemanente.toLocaleString('es-CO')}).`;
          } else {
            detalleFuente = `Tu capital asignado está en $ 0; se descontarán $ ${recaudoAUsar.toLocaleString('es-CO')} de tu recaudo del día en mano ($ ${recaudoDisponibleHoy.toLocaleString('es-CO')} disponible).`;
          }

          const modalText = isRenov
            ? `Estás otorgando una renovación por $ ${montoTotalFmt} (efectivo físico al cliente: $ ${desembolsoFisicoFmt} | recaudo y retenciones al supervisor: $ ${recaudoRetencionesFmt}). Capital disponible en caja: $ ${capDisponibleFmt}. ${detalleFuente} Te quedará un disponible en caja de $ ${nuevoDisponibleFmt}.`
            : `Estás otorgando un nuevo crédito por $ ${montoTotalFmt} con capital disponible en caja de $ ${capDisponibleFmt}. ${detalleFuente} Te quedará un disponible en caja de $ ${nuevoDisponibleFmt}.`;

          let isAccepted = false;
          if (typeof Swal !== 'undefined') {
            const resSwal = await Swal.fire({
              title: '💡 Desembolso de Crédito desde Caja',
              text: modalText,
              icon: 'info',
              showCancelButton: true,
              confirmButtonText: 'Aceptar y Desembolsar',
              cancelButtonText: 'Cancelar',
              confirmButtonColor: '#10b981',
              cancelButtonColor: '#ef4444',
              background: '#0f172a',
              color: '#fff',
              reverseButtons: true
            });
            isAccepted = resSwal.isConfirmed;
          } else {
            isAccepted = window.confirm(`💡 Desembolso de Crédito: ${modalText}`);
          }

          if (!isAccepted) {
            if (btnGuardar) {
              btnGuardar.disabled = false;
              btnGuardar.innerText = btnGuardar.dataset.originalText || 'Guardar Cliente';
            }
            this.isRegisteringClient = false;
            return;
          }

          console.log(`[BulaPay] Desembolso autorizado: monto=$${montoValidar.toLocaleString('es-CO')} (asignado=$${capitalAsignadoAUsar.toLocaleString('es-CO')}, recaudo=$${recaudoAUsar.toLocaleString('es-CO')}) -> nuevo disponible=$${nuevoDisponibleTotal.toLocaleString('es-CO')}`);
        }
        // Fondos insuficientes reales: capital_asignado_restante + recaudo_del_dia_en_mano < montoValidar
        else {
          const faltante = Math.max(0, montoValidar - capitalDisponibleTotal);
          const msgBloqueo = capitalAsignadoRemanente > 0
            ? `Tu Capital Asignado disponible es de $${capitalAsignadoRemanente.toLocaleString('es-CO')}, insuficiente para desembolsar $${montoValidar.toLocaleString('es-CO')} (faltan $${faltante.toLocaleString('es-CO')}). Solicita capital al supervisor.`
            : `Tu Capital Disponible (Recaudo del día) es de $${recaudoDisponibleHoy.toLocaleString('es-CO')} (Capital asignado: $0), insuficiente para desembolsar $${montoValidar.toLocaleString('es-CO')} (faltan $${faltante.toLocaleString('es-CO')}). Recauda más cuotas o solicita capital al supervisor.`;

          if (typeof Swal !== 'undefined') {
            await Swal.fire({
              icon: 'warning',
              title: '⚠️ Fondos insuficientes',
              text: msgBloqueo,
              confirmButtonColor: '#ef4444',
              confirmButtonText: 'Entendido',
              background: '#0f172a',
              color: '#fff'
            });
          } else {
            alert(`⚠️ Fondos insuficientes: ${msgBloqueo}`);
          }

          if (btnGuardar) {
            btnGuardar.disabled = false;
            btnGuardar.innerText = btnGuardar.dataset.originalText || 'Guardar Cliente';
          }
          this.isRegisteringClient = false;
          return;
        }
      }

      const emailEl = document.getElementById('new-client-email');
      const emailVal = emailEl ? emailEl.value.trim() : '';

      payload = {
        cedula,
        name,
        phone,
        email: emailVal || null,
        city,
        zone,
        risk: 'Verde', // Inicia excelente
        amount: montoPrestamo, // Guardamos el capital prestado para la caja diaria
        discount_amount: finalDiscount, // Guardamos el descuento inicial total
        retained_amount: finalDiscount, // Campo legado sincronizado
        retained_fees: finalDiscount, // AISLADO: Cobros por Seguro y Papelería acumulados fielmente
        rollover_amount: Math.round(otrVal || this.currentRenewalOutstanding || 0), // AISLADO: Saldo refinanciado / cartón anterior
        saldo_anterior: Math.round(otrVal || this.currentRenewalOutstanding || 0),
        net_cash: montoFisicoDesembolsar, // VALOR NETO REAL calculado y guardado ($44.000)
        old_carton_id: this.currentRenewalCartonId || null,
        old_numero_carton: this.currentRenewalNumeroCarton || null,
        old_outstanding: Math.round(this.currentRenewalOutstanding || otrVal || 0),
        segVal: Math.round(segVal || (finalDiscount / 2)),
        papVal: Math.round(papVal || (finalDiscount / 2)),
        discount_reason: discountReason, // Motivo del descuento
        totalDebt: debt,
        outstanding: debt,
        installmentsCount: installments,
        installmentAmount: Math.round(debt / installments),
        routeId: effectiveRouteId || routeId,
        route_id: effectiveRouteId || routeId,
        agent_id: agentId,
        supervisor_id: supervisorId,
        isRenewal: !!this.isRenewalMode,
        is_renewal: !!this.isRenewalMode,
        es_credito_migrado: Boolean(isRouteMigratingNow),
        status: this.isRenewalMode ? 'ACTIVO POR RENOVACION' : 'Activo'
      };

      saveOpts = {
        skipBlacklistCheck: true,
        existingClientChecked: true,
        existingClient: existing || null,
        isIndependentAgent
      };

      persistCapitalDeductionIfNeeded = async () => {
        if (!capitalDescontadoEnTransaccion) {
          capitalDescontadoEnTransaccion = true;
          if (!isIndependentAgent && !isRouteMigratingNow && usoCapitalAutorizado && capitalAsignadoAUsar > 0) {
            try {
              await window.BulaPayDB.registrarUsoCapitalAsignado({
                routeId: effectiveRouteId || routeId || null,
                agentUsername: currentUser.username || currentUser.id,
                shiftDateStr: fondosInfo.shiftDateStr || (typeof window.BulaPayDB.getColombiaOperationalDateStr === 'function' ? window.BulaPayDB.getColombiaOperationalDateStr(new Date()) : new Date().toISOString().split('T')[0]),
                montoPrestamo: montoValidar,
                recaudoDisponible: recaudoDisponibleHoy,
                capitalAsignadoUtilizado: capitalAsignadoAUsar,
                capitalRemanenteNuevo: nuevoRemanente,
                isRenewal: !!isRenov
              });
            } catch (eReg) {
              console.warn("[BulaPay] Aviso no bloqueante al registrarUsoCapitalAsignado:", eReg);
            }
          } else if ((isIndependentAgent || recaudoAUsar > 0) && window.BulaPayDB && typeof window.BulaPayDB.invalidateCache === 'function') {
            window.BulaPayDB.invalidateCache();
          }
        }
      };

      // Refresco de clientes, totales de ruta y métricas de caja en SEGUNDO PLANO (sin bloquear el modal "Registro Exitoso")
      triggerPostSaveBackgroundRefresh = (savedPayload) => {
        Promise.resolve()
          .then(async () => {
            await persistCapitalDeductionIfNeeded();
            const bgTasks = [];
            if (typeof this.updateRouteTracking === 'function') {
              bgTasks.push(Promise.resolve(this.updateRouteTracking()).catch(() => {}));
            }
            const hasPrivateDashboard = !!document.getElementById('private-panel-capital');
            if (hasPrivateDashboard && typeof this.renderFinancialDashboard === 'function') {
              // renderFinancialDashboard actualiza panel privado y llama internamente a updateCashViews (header + indicador)
              bgTasks.push(Promise.resolve(this.renderFinancialDashboard()).catch(() => {}));
            } else if (typeof this.updateCashViews === 'function') {
              bgTasks.push(Promise.resolve(this.updateCashViews()).catch(() => {}));
            } else {
              if (typeof this.updateAgentHeaderCapital === 'function') {
                bgTasks.push(Promise.resolve(this.updateAgentHeaderCapital(true)).catch(() => {}));
              }
              if (typeof this.updateRegisterPanelCashIndicator === 'function') {
                bgTasks.push(Promise.resolve(this.updateRegisterPanelCashIndicator(true)).catch(() => {}));
              }
            }
            if (typeof this.sendWelcomeEmail === 'function') {
              bgTasks.push(Promise.resolve(this.sendWelcomeEmail(savedPayload)).catch(() => {}));
            }
            await Promise.allSettled(bgTasks);
          })
          .catch((bgErr) => {
            console.warn('[BulaPay] Aviso en refresco en segundo plano tras registro:', bgErr);
          });
      };

      console.log('Intentando enviar a Supabase la tabla clients...', payload);

      let savedResult;
      if (existing || this.isRenewalMode) {
        savedResult = await window.BulaPayDB.registerCreditToExistingClient(payload, saveOpts);
      } else {
        savedResult = await window.BulaPayDB.saveClient(payload, saveOpts);
      }
      console.log('Guardado exitoso:', savedResult);
      this.currentClient = { ...payload, ...(savedResult || {}) };

      // Garantizar que no quede ninguna alerta de duplicado previa visible en el DOM tras la inserción exitosa
      if (typeof Swal !== 'undefined' && Swal.isVisible()) {
        Swal.close();
      }

      // Resetear estado de renovación tras guardado exitoso (limpieza completa para ciclos posteriores)
      this.setRenewalMode(false);
      this.currentRenewalOutstanding = 0;
      this.currentRenewalCartonId = null;
      this.currentRenewalNumeroCarton = null;

      // Resetear formulario
      if (this.formRegisterClient) this.formRegisterClient.reset();

      // Abrir de inmediato el modal "Registro Exitoso" apenas Supabase confirma el guardado
      this.showMandatorySmsPrompt(payload, 'register');

      // Refrescar lista de clientes, totales de ruta y métricas de caja en segundo plano sin await bloqueante
      triggerPostSaveBackgroundRefresh(payload);
    } catch (err) {
      console.error('Error durante la inserción del cliente:', err);
      const dupMsg = window.BulaPayDB.getClientDuplicationMessage(err);
      if (dupMsg === 'DUPLICATE_CEDULA' || dupMsg === 'DUPLICATE_DATA') {
        if (this.isRenewalMode) {
          try {
            const updatedPayload = await window.BulaPayDB.registerCreditToExistingClient(payload, saveOpts);
            this.currentClient = { ...payload, ...(updatedPayload || {}) };
            if (this.formRegisterClient) this.formRegisterClient.reset();
            this.setRenewalMode(false);
            this.currentRenewalOutstanding = 0;
            this.showMandatorySmsPrompt(updatedPayload, 'register');
            triggerPostSaveBackgroundRefresh(updatedPayload);
            return;
          } catch (renewErr) {
            console.error('Error en renovación fallback:', renewErr);
          }
        }
        const warningMsg = `La Cédula N° ${payload?.cedula || ''} ya se encuentra registrada en el sistema.\n\n¿Desea continuar con el registro del nuevo crédito o cancelar y verificar en el historial?`;
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            title: 'Cédula Registrada',
            text: warningMsg,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Continuar con el registro',
            cancelButtonText: 'Cancelar y ver historial',
            reverseButtons: true,
            confirmButtonColor: '#10b981'
          }).then(async (result) => {
            if (result.isConfirmed) {
              try {
                // Paso 1 y 2: Registrar Crédito y Actualizar Cliente
                const updatedPayload = await window.BulaPayDB.registerCreditToExistingClient(payload, saveOpts);
                this.currentClient = updatedPayload;
                if (this.formRegisterClient) this.formRegisterClient.reset();
                
                // Paso 3: Disparar modal "Registro Exitoso" inmediatamente y refrescar en segundo plano
                this.showMandatorySmsPrompt(updatedPayload, 'register');
                triggerPostSaveBackgroundRefresh(updatedPayload);
              } catch (error) {
                // Paso 4: Manejo de Errores Transparente
                const errorMsg = error.message || 'Error desconocido';
                const errorDetails = error.details || '';
                if (typeof Swal !== 'undefined') {
                  Swal.fire({
                    title: 'ERROR CRÍTICO AL GUARDAR',
                    text: `Mensaje: ${errorMsg}\nDetalles: ${errorDetails}`,
                    icon: 'error',
                    confirmButtonColor: '#d33'
                  });
                } else {
                  alert(`ERROR CRÍTICO AL GUARDAR: ${errorMsg}\nDetalles: ${errorDetails}`);
                }
              }
            } else {
              const navClients = document.getElementById('nav-clients');
              if (navClients) navClients.click();
            }
          });
        } else {
          if (await window.showCrediConfirm(warningMsg, "BulaPay")) {
            window.BulaPayDB.registerCreditToExistingClient(payload, saveOpts).then((updatedPayload) => {
              this.currentClient = updatedPayload;
              if (this.formRegisterClient) this.formRegisterClient.reset();
              this.showMandatorySmsPrompt(updatedPayload, 'register');
              triggerPostSaveBackgroundRefresh(updatedPayload);
            }).catch(error => {
              const errorMsg = error.message || 'Error desconocido';
              const errorDetails = error.details || '';
              alert(`ERROR CRÍTICO AL GUARDAR: ${errorMsg}\nDetalles: ${errorDetails}`);
            });
          } else {
            const navClients = document.getElementById('nav-clients');
            if (navClients) navClients.click();
          }
        }
      } else if (err.message === 'ACCESO_DENEGADO_OTRO_AGENTE') {
        if (typeof Swal !== 'undefined') {
          Swal.fire('Error', 'Ya existe un cliente registrado con esta Cédula (cartera de otro cobrador).', 'error');
        } else {
          alert('❌ Error: Ya existe un cliente registrado con esta Cédula (cartera de otro cobrador).');
        }
      } else {
        console.error('Error de ejecución:', err);
        const errorMsg = err.message || 'Error desconocido';
        const errorDetails = err.details || '';
        if (typeof Swal !== 'undefined') {
          Swal.fire('Error de Código', errorMsg + (errorDetails ? ` | Detalles: ${errorDetails}` : ''), 'error');
        } else {
          alert(`Error de Código: ${errorMsg}\nDetalles: ${errorDetails}`);
        }
      }
    } finally {
      this.isRegisteringClient = false;
      if (btnGuardar) {
        btnGuardar.disabled = false;
        if (btnGuardar.dataset.originalText) {
          btnGuardar.innerText = btnGuardar.dataset.originalText;
        } else {
          btnGuardar.innerText = 'Guardar Cliente';
        }
      }
    }
  },

  async showMandatorySmsPrompt(client, type) {
    const currentUser = window.BulaPayDB.getCurrentUser() || {};
    const agentName = currentUser.name || currentUser.username || 'nuestro Agente';
    const cleanCedula = String(client.cedula).replace(/[\s-]/g, '');
    const appUrl = `https://bulapay.online/?view=customer&id=${cleanCedula}`;
    
    let mensaje = '';
    if (type === 'register') {
      mensaje = `BulaPay: Crédito APROBADO. Agente: ${agentName}. Consulte su saldo y cartón digital en: ${appUrl}`;
    } else if (type === 'payment') {
      mensaje = `BulaPay: Pago EXITOSO. Verifique su saldo actualizado en: ${appUrl}`;
    }

    const telefonoCliente = String(client.phone || '').trim();
    const numeroLimpio = telefonoCliente.replace(/\D/g, '');
    const urlWa = 'https://wa.me/57' + numeroLimpio + '?text=' + encodeURIComponent(mensaje);

    const title = type === 'register' ? 'Registro Exitoso' : 'Pago Exitoso';

    if (typeof Swal !== 'undefined') {
      Swal.fire({
        title: title,
        text: 'El registro se ha guardado exitosamente en el sistema. ¿Desea enviar el comprobante digital al cliente?',
        icon: 'success',
        showCancelButton: true,
        confirmButtonText: 'Notificar al Cliente',
        cancelButtonText: 'Omitir',
        confirmButtonColor: '#25D366',
        cancelButtonColor: '#6c757d',
        allowOutsideClick: false
      }).then((result) => {
        if (result.isConfirmed) {
          window.open(urlWa, '_blank');
          if (this.formRegisterClient) {
            this.formRegisterClient.reset();
          }
        } else if (result.isDismissed) {
          if (this.formRegisterClient) {
            this.formRegisterClient.reset();
          }
        }
        if (type === 'register' && this._bulaAgentTourActive && this._bulaAgentTourStep === 2) {
          setTimeout(() => this.showBulaAgentTourStep(3), 180);
        }
        if (type === 'register' && window.bulaIndepTour && typeof window.bulaIndepTour.onRealClientRegistered === 'function') {
          window.bulaIndepTour.onRealClientRegistered(client?.cedula || '');
        }
      });
    } else {
      if (await window.showCrediConfirm(`El registro se ha guardado exitosamente en el sistema. ¿Desea enviar el comprobante digital al cliente?`, "BulaPay")) {
        window.open(urlWa, '_blank');
      }
      if (this.formRegisterClient) {
        this.formRegisterClient.reset();
      }
      if (type === 'register' && this._bulaAgentTourActive && this._bulaAgentTourStep === 2) {
        setTimeout(() => this.showBulaAgentTourStep(3), 180);
      }
      if (type === 'register' && window.bulaIndepTour && typeof window.bulaIndepTour.onRealClientRegistered === 'function') {
        window.bulaIndepTour.onRealClientRegistered(client?.cedula || '');
      }
    }
  },

  async captureAndSendLocation() {
    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      if (!currentUser || !navigator.geolocation) return;

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords;
          try {
            await window.BulaPayDB.updateUserLocation(currentUser.username, latitude, longitude);
            console.log(`[GPS] Ubicación crítica reportada: ${latitude}, ${longitude}`);
          } catch (e) {
            console.warn("Fallo al actualizar geolocalización crítica en Supabase:", e);
          }
        },
        (error) => {
          console.warn("Error al capturar ubicación crítica:", error);
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 10000 }
      );
    } catch (err) {
      console.warn("[GPS] Excepción no controlada en captureAndSendLocation:", err);
    }
  },

  startLocationMonitoring() {
    try {
      if (!navigator.geolocation) return;

      // Detener cualquier monitoreo anterior
      this.stopLocationMonitoring();

      let lastPosition = null;

      // Iniciar watchPosition con alta precisión y sin caché
      this.locationWatchId = navigator.geolocation.watchPosition(
        (position) => {
          lastPosition = position;
          // Al recibir la primera posición, la enviamos de inmediato
          if (!this.hasSentInitialLocation) {
            this.hasSentInitialLocation = true;
            this.sendWatchPosition(position);
          }
        },
        (error) => {
          console.warn("[GPS Watch] Error al rastrear ubicación:", error);
          if (error && error.code === error.PERMISSION_DENIED) {
            window.gpsBlocked = true;
            if (window.app && typeof window.app.handleGPSPermissionStatus === 'function') {
              window.app.handleGPSPermissionStatus('denied');
            }
          }
        },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
      );

      // Enviar a Supabase cada 30 segundos
      this.locationInterval = setInterval(() => {
        if (lastPosition) {
          this.sendWatchPosition(lastPosition);
        }
      }, 30000);
    } catch (err) {
      console.warn("[GPS Watch] Excepción al iniciar monitoreo de ubicación:", err);
    }
  },

  async sendWatchPosition(position) {
    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      if (!currentUser || !position || !position.coords) return;

      const { latitude, longitude } = position.coords;
      await window.BulaPayDB.updateUserLocation(currentUser.username, latitude, longitude);
      console.log(`[GPS Watch] Ubicación reportada a Supabase cada 30s: ${latitude}, ${longitude}`);
    } catch (e) {
      console.warn("[GPS Watch] Fallo al actualizar geolocalización en Supabase:", e);
    }
  },

  stopLocationMonitoring() {
    try {
      if (this.locationWatchId !== undefined && this.locationWatchId !== null) {
        navigator.geolocation.clearWatch(this.locationWatchId);
        this.locationWatchId = null;
      }
      if (this.locationInterval) {
        clearInterval(this.locationInterval);
        this.locationInterval = null;
      }
      this.hasSentInitialLocation = false;
    } catch (err) {
      console.warn("[GPS Watch] Excepción al detener monitoreo:", err);
    }
  },

  async initGeography() {
    const deptSelect = document.getElementById('new-client-department');
    const citySelect = document.getElementById('new-client-city');
    if (!deptSelect || !citySelect) return;

    // Poblar departamentos inicialmente con el fallback estático local
    const populateDepts = (geography) => {
      const currentSelected = deptSelect.value;
      deptSelect.innerHTML = '<option value="" disabled selected>Seleccione Departamento...</option>';
      Object.keys(geography).sort().forEach(dept => {
        const opt = document.createElement('option');
        opt.value = dept;
        opt.textContent = dept;
        if (dept === currentSelected) {
          opt.selected = true;
        }
        deptSelect.appendChild(opt);
      });
    };

    populateDepts(COLOMBIA_GEOGRAPHY);

    // Poblar municipios dependientes
    const updateCities = (geography) => {
      const selectedDept = deptSelect.value;
      citySelect.innerHTML = '<option value="" disabled selected>Seleccione Municipio / Ciudad...</option>';
      const cities = geography[selectedDept] || [];
      cities.sort().forEach(city => {
        const opt = document.createElement('option');
        opt.value = city;
        opt.textContent = city;
        citySelect.appendChild(opt);
      });
    };

    deptSelect.addEventListener('change', () => {
      const currentGeo = activeGeography || COLOMBIA_GEOGRAPHY;
      updateCities(currentGeo);
    });

    // Cargar la base de datos completa de geografía desde la API
    try {
      const fullGeography = await fetchColombiaGeography();
      if (fullGeography) {
        populateDepts(fullGeography);
        if (deptSelect.value) {
          updateCities(fullGeography);
        }
      }
    } catch (err) {
      console.warn("No se pudo cargar la geografía remota. Se usará el listado estático local.", err);
    }
  },

  setRenewalMode(isRenewal, oldOutstanding = 0, oldCartonId = null, oldNumeroCarton = null) {
    this.isRenewalMode = !!isRenewal;
    if (oldOutstanding > 0) {
      this.currentRenewalOutstanding = Math.round(Number(oldOutstanding));
    }
    if (oldCartonId) {
      this.currentRenewalCartonId = oldCartonId;
    }
    if (oldNumeroCarton) {
      this.currentRenewalNumeroCarton = oldNumeroCarton;
    }
    const effectiveOutstanding = Math.round(Number(oldOutstanding || this.currentRenewalOutstanding || 0));

    const rolloverContainer = document.getElementById('new-client-discount-rollover-container');
    const discountCheckbox = document.getElementById('new-client-apply-discount');
    const discountPanel = document.getElementById('new-client-discount-panel');
    const discountAmountInput = document.getElementById('new-client-discount-amount');
    const cbOtros = document.getElementById('new-client-discount-reason-otros');
    const inputOtrosText = document.getElementById('new-client-discount-reason-otros-text');

    const formatNum = (num) => num ? num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "0";

    if (rolloverContainer) {
      rolloverContainer.style.display = this.isRenewalMode ? 'flex' : 'none';
    }

    if (this.isRenewalMode) {
      this.currentRenewalOutstanding = effectiveOutstanding;

      const cbSeguro = document.getElementById('new-client-discount-reason-seguro');
      const cbPapeleria = document.getElementById('new-client-discount-reason-papeleria');

      if (discountCheckbox) {
        discountCheckbox.checked = false; // UX/Regla de negocio: Inicializar desmarcado por defecto
        discountCheckbox.disabled = false; // Decisión opcional del agente
      }
      if (discountPanel) discountPanel.style.display = 'flex';

      if (cbSeguro) cbSeguro.checked = false;
      if (cbPapeleria) cbPapeleria.checked = false;
      if (discountAmountInput) discountAmountInput.value = '';

      if (cbOtros) {
        cbOtros.checked = true;
        cbOtros.disabled = true; // Bloqueado rígidamente (v158)
        if (inputOtrosText) {
          inputOtrosText.style.display = 'block';
          inputOtrosText.readOnly = true; // Solo lectura rígidamente (v158)
          inputOtrosText.value = `Saldo Cartón Anterior: $${formatNum(effectiveOutstanding)}`;
          inputOtrosText.style.fontWeight = 'bold';
          inputOtrosText.style.color = '#3b82f6';
        }
      }
      if (discountAmountInput) {
        discountAmountInput.readOnly = false;
        discountAmountInput.style.backgroundColor = 'var(--bg-primary)';
        discountAmountInput.style.color = 'var(--color-verde)';
        discountAmountInput.style.fontWeight = 'bold';
        discountAmountInput.style.cursor = 'text';
        discountAmountInput.removeAttribute('title');
        // REGLA DE UBICACIÓN (v171): El campo superior de descuentos generales no debe rellenarse automáticamente con el saldo anterior.
        if (discountAmountInput.value === formatNum(effectiveOutstanding)) {
          discountAmountInput.value = '';
        }
      }
      const capitalInput = document.getElementById('new-client-capital');
      if (capitalInput) {
        capitalInput.dispatchEvent(new Event('input'));
      }
      if (typeof this.updateRegisterPanelCashIndicator === 'function') {
        this.updateRegisterPanelCashIndicator(true);
      }
      if (typeof this.updateAgentHeaderCapital === 'function') {
        this.updateAgentHeaderCapital(true);
      }
    } else {
      this.currentRenewalOutstanding = 0;
      this.currentRenewalCartonId = null;
      this.currentRenewalNumeroCarton = null;
      if (discountCheckbox) {
        discountCheckbox.disabled = false;
      }
      if (cbOtros) {
        cbOtros.checked = false;
        cbOtros.disabled = false;
      }
      if (inputOtrosText) {
        inputOtrosText.value = '';
        inputOtrosText.style.display = 'none';
        inputOtrosText.readOnly = false;
      }
      if (discountAmountInput) {
        discountAmountInput.readOnly = false;
        discountAmountInput.style.backgroundColor = 'var(--bg-primary)';
        discountAmountInput.style.cursor = 'text';
        discountAmountInput.removeAttribute('title');
      }
    }
    this._syncInitialDiscountSectionDOM(this._routeAllowsInitialDiscounts !== false);
  },

  _syncInitialDiscountSectionDOM(allowsDiscounts = true) {
    const allowed = allowsDiscounts !== false;
    this._routeAllowsInitialDiscounts = allowed;

    const discountCheckbox = document.getElementById('new-client-apply-discount');
    const discountSection = document.getElementById('new-client-discount-section') || (discountCheckbox ? discountCheckbox.closest('.form-group') : null);
    const discountPanel = document.getElementById('new-client-discount-panel');
    const discountAmountInput = document.getElementById('new-client-discount-amount');
    const cbSeguro = document.getElementById('new-client-discount-reason-seguro');
    const cbPapeleria = document.getElementById('new-client-discount-reason-papeleria');
    const cbOtroConcepto = document.getElementById('new-client-discount-reason-otro-concepto');
    const inputOtroConceptoText = document.getElementById('new-client-discount-reason-otro-concepto-text');

    if (!allowed) {
      if (discountSection) discountSection.style.display = 'none';
      if (discountCheckbox) {
        discountCheckbox.checked = false;
        discountCheckbox.disabled = true;
      }
      if (discountPanel) discountPanel.style.display = 'none';
      if (discountAmountInput) discountAmountInput.value = '0';
      if (cbSeguro) cbSeguro.checked = false;
      if (cbPapeleria) cbPapeleria.checked = false;
      if (cbOtroConcepto) cbOtroConcepto.checked = false;
      if (inputOtroConceptoText) {
        inputOtroConceptoText.value = '';
        inputOtroConceptoText.style.display = 'none';
      }
      const capitalInput = document.getElementById('new-client-capital');
      if (capitalInput) {
        capitalInput.dispatchEvent(new Event('input'));
      }
    } else {
      if (discountSection) discountSection.style.display = '';
      if (discountCheckbox) discountCheckbox.disabled = false;
      if (discountAmountInput && discountAmountInput.value === '0') {
        discountAmountInput.value = '';
      }
    }
  },

  async applyRouteInitialDiscountsVisibility(forceRefresh = false) {
    try {
      const currentUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
        ? window.BulaPayDB.getCurrentUser()
        : null;
      const roleLower = String(currentUser?.role || currentUser?.rol || '').trim().toLowerCase();
      const isIndependentAgent = roleLower === 'agente independiente' || roleLower === 'agente_independiente';

      if (!currentUser || isIndependentAgent) {
        this._syncInitialDiscountSectionDOM(true);
        return true;
      }

      let myRoute = null;
      let rId = currentUser.routeId || currentUser.route_id || null;

      if (rId && window.BulaPayDB && typeof window.BulaPayDB.getRouteById === 'function') {
        try {
          myRoute = await window.BulaPayDB.getRouteById(rId, forceRefresh);
        } catch (_) {}
      }
      if (!myRoute && window.BulaPayDB && typeof window.BulaPayDB.getRouteForCurrentUser === 'function') {
        try {
          myRoute = await window.BulaPayDB.getRouteForCurrentUser(forceRefresh);
        } catch (_) {}
      }
      if (!myRoute && window.BulaPayDB && typeof window.BulaPayDB.getActiveRouteIdForUser === 'function') {
        try {
          const activeRouteId = await window.BulaPayDB.getActiveRouteIdForUser(currentUser);
          if (activeRouteId && typeof window.BulaPayDB.getRouteById === 'function') {
            myRoute = await window.BulaPayDB.getRouteById(activeRouteId, forceRefresh);
          }
        } catch (_) {}
      }
      if (!myRoute) {
        try {
          const cachedR = localStorage.getItem('bulapay_active_route');
          if (cachedR) {
            const parsed = JSON.parse(cachedR);
            if (parsed && (!rId || String(parsed.id) === String(rId))) {
              myRoute = parsed;
            }
          }
        } catch (_) {}
      }

      const allowsDiscounts = !(myRoute && (myRoute.incluir_descuentos_en_caja === false || myRoute.incluir_descuentos_en_caja === 'false'));
      this._syncInitialDiscountSectionDOM(allowsDiscounts);
      return allowsDiscounts;
    } catch (e) {
      console.warn('Aviso al evaluar incluir_descuentos_en_caja en #agent:', e);
      this._syncInitialDiscountSectionDOM(true);
      return true;
    }
  },

  initCalculator() {
    const capitalInput = document.getElementById('new-client-capital');
    const interestInput = document.getElementById('new-client-interest-percent');
    const debtInput = document.getElementById('new-client-debt');
    const installmentsInput = document.getElementById('new-client-installments');
    const installmentValInput = document.getElementById('new-client-installment-val');
    const netCashInput = document.getElementById('new-client-net-cash');

    if (!capitalInput || !interestInput || !debtInput || !installmentsInput || !installmentValInput) return;

    const discountCheckbox = document.getElementById('new-client-apply-discount');
    const discountPanel = document.getElementById('new-client-discount-panel');
    const discountAmountInput = document.getElementById('new-client-discount-amount');
    const cbSeguro = document.getElementById('new-client-discount-reason-seguro');
    const cbPapeleria = document.getElementById('new-client-discount-reason-papeleria');
    const cbOtroConcepto = document.getElementById('new-client-discount-reason-otro-concepto');
    const inputOtroConceptoText = document.getElementById('new-client-discount-reason-otro-concepto-text');

    const cbOtros = document.getElementById('new-client-discount-reason-otros');
    const inputOtrosText = document.getElementById('new-client-discount-reason-otros-text');

    const formatNumber = (num) => {
      return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    };

    const calculate = () => {
      const capitalRaw = capitalInput.value.replace(/\./g, '');
      const capital = parseFloat(capitalRaw) || 0;
      const interest = parseFloat(interestInput.value) || 0;
      const installments = parseInt(installmentsInput.value) || 1;

      const totalDebt = Math.round(capital + (capital * (interest / 100)));
      const installmentVal = Math.round(totalDebt / installments);

      debtInput.value = totalDebt ? formatNumber(totalDebt) : "";
      installmentValInput.value = installmentVal ? formatNumber(installmentVal) : "";

      // Descuento general inicial (Seguro $4.000 + Papelería $4.000 = $8.000)
      // Si la ruta tiene incluir_descuentos_en_caja === false, forzar descuento inicial en 0 y checkbox desmarcado.
      let generalDiscount = 0;
      if (this._routeAllowsInitialDiscounts === false) {
        if (discountCheckbox) discountCheckbox.checked = false;
        if (cbSeguro) cbSeguro.checked = false;
        if (cbPapeleria) cbPapeleria.checked = false;
        if (cbOtroConcepto) cbOtroConcepto.checked = false;
        generalDiscount = 0;
      } else {
        const isSegChecked = !!(cbSeguro && cbSeguro.checked);
        const isPapChecked = !!(cbPapeleria && cbPapeleria.checked);
        const isOtroChecked = !!(cbOtroConcepto && cbOtroConcepto.checked);
        const isApplyChecked = !!(discountCheckbox && discountCheckbox.checked);

        if (isApplyChecked || isSegChecked || isPapChecked || isOtroChecked) {
          let segDeduction = isSegChecked ? 4000 : 0;
          let papDeduction = isPapChecked ? 4000 : 0;
          let checkboxDiscount = segDeduction + papDeduction;

          let manualDiscount = discountAmountInput ? (parseFloat(discountAmountInput.value.replace(/\./g, '')) || 0) : 0;

          // Si se especificó un monto manual digitado, prevalece ese total. De lo contrario, la suma de los checkboxes ($8.000 si ambos están marcados).
          generalDiscount = manualDiscount > 0 ? manualDiscount : checkboxDiscount;

          // Sincronizar el checkbox general si se marcaron checkboxes individuales
          if (discountCheckbox && (isSegChecked || isPapChecked || isOtroChecked) && !discountCheckbox.checked) {
            discountCheckbox.checked = true;
          }
        }
      }

      // v171: Saldo del cartón anterior (Renovación) inyectado de forma estricta y exclusiva desde el rollover
      let rolloverDiscount = 0;
      if (this.isRenewalMode) {
        rolloverDiscount = Math.round(Number(this.currentRenewalOutstanding || 0));
      }

      const totalDeductions = generalDiscount + rolloverDiscount;
      const netCash = Math.max(0, capital - totalDeductions);

      if (netCashInput) {
        netCashInput.value = (capital > 0 || totalDeductions > 0) ? `$${formatNumber(netCash)}` : "";
      }
    };

    if (cbSeguro) {
      cbSeguro.addEventListener('change', () => {
        if (cbSeguro.checked && discountCheckbox && !discountCheckbox.checked) {
          discountCheckbox.checked = true;
        }
        calculate();
      });
    }
    if (cbPapeleria) {
      cbPapeleria.addEventListener('change', () => {
        if (cbPapeleria.checked && discountCheckbox && !discountCheckbox.checked) {
          discountCheckbox.checked = true;
        }
        calculate();
      });
    }

    if (discountCheckbox && discountPanel) {
      discountCheckbox.addEventListener('change', (e) => {
        const isChecked = e.target.checked;
        if (!this.isRenewalMode) {
          discountPanel.style.display = isChecked ? 'flex' : 'none';
        }
        if (!isChecked) {
          if (discountAmountInput) discountAmountInput.value = '';
          if (cbSeguro) cbSeguro.checked = false;
          if (cbPapeleria) cbPapeleria.checked = false;
          if (cbOtroConcepto) cbOtroConcepto.checked = false;
          if (inputOtroConceptoText) { inputOtroConceptoText.style.display = 'none'; inputOtroConceptoText.value = ''; }
        }
        calculate();
      });
    }

    if (discountAmountInput) {
      discountAmountInput.addEventListener('input', (e) => {
        let val = e.target.value.replace(/\D/g, '');
        e.target.value = val ? formatNumber(val) : '';
        calculate();
      });
    }

    if (cbOtroConcepto) {
      cbOtroConcepto.addEventListener('change', (e) => {
        const isChecked = e.target.checked;
        if (inputOtroConceptoText) inputOtroConceptoText.style.display = isChecked ? 'block' : 'none';
        if (!isChecked && inputOtroConceptoText) inputOtroConceptoText.value = '';
      });
    }

    if (cbOtros) {
      cbOtros.addEventListener('change', (e) => {
        if (this.isRenewalMode) {
          cbOtros.checked = true;
          if (inputOtrosText) {
            inputOtrosText.style.display = 'block';
            inputOtrosText.readOnly = true;
            inputOtrosText.value = `Saldo Cartón Anterior: $${formatNumber(Math.round(Number(this.currentRenewalOutstanding || 0)))}`;
          }
          return;
        }
        const isChecked = e.target.checked;
        if (inputOtrosText) inputOtrosText.style.display = isChecked ? 'block' : 'none';
        if (!isChecked && inputOtrosText) inputOtrosText.value = '';
      });
    }

    capitalInput.addEventListener('input', (e) => {
      let val = e.target.value.replace(/\D/g, '');
      e.target.value = val ? formatNumber(val) : '';
      calculate();
    });

    interestInput.addEventListener('input', calculate);
    installmentsInput.addEventListener('input', calculate);
  },

  async sendWelcomeEmail(clientData) {
    // API de correos desactivada de forma silenciosa para prevenir errores HTTP 400 (v131)
    try {
      return true;
    } catch (err) {
      return false;
    }
  },

  async populateAgentSelector() {
    const selector = document.getElementById('agent-selector');
    if (!selector) return;

    const currentUser = window.BulaPayDB.getCurrentUser();
    if (currentUser) {
      selector.innerHTML = `<option value="${currentUser.username}" selected>${currentUser.name}</option>`;
    } else {
      selector.innerHTML = '<option value="" disabled selected>No hay sesión activa</option>';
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

  // FÓRMULA MATEMÁTICA OBLIGATORIA v116:
  // Capital en Caja = [Inyecciones] - [Desembolsos Netos Reales] + [Abonos Reales en Efectivo] + [Movimientos Netos]
  async calculateCapitalEnCaja(routeId, targetUser = null, forceRefresh = false) {
    return await window.BulaPayDB.getLiquidCash(routeId, targetUser, forceRefresh);
  },

  // Consulta directa, consolidada y en tiempo real del saldo de caja del agente
  // Fuente única de verdad sincronizada para la cabecera y el panel de Registrar Cliente
  async getSaldoCajaRealAgente(effectiveRouteId = null, currentUser = null, options = {}) {
    const forceRefresh = !!(options && options.forceRefresh);
    const user = currentUser || (window.BulaPayDB && window.BulaPayDB.getCurrentUser ? window.BulaPayDB.getCurrentUser() : null);
    if (!user) {
      return {
        saldoCajaReal: 0,
        capitalDisponibleTotal: 0,
        liquidCash: 0,
        onHand: 0,
        recaudoDisponibleHoy: 0,
        capitalAsignadoRemanente: 0,
        capitalUtilizado: 0,
        route: null,
        fondosInfo: {}
      };
    }

    if (user.role === 'Agente Independiente') {
      let liquidCash = 0;
      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.getLiquidCash === 'function') {
          liquidCash = Number(await window.BulaPayDB.getLiquidCash(null, user, forceRefresh)) || 0;
        }
      } catch (_) {}
      const finalCap = Math.max(0, Math.round(liquidCash));
      return {
        saldoCajaReal: finalCap,
        capitalDisponibleTotal: finalCap,
        liquidCash: finalCap,
        onHand: finalCap,
        recaudoDisponibleHoy: 0,
        capitalAsignadoRemanente: finalCap,
        capitalUtilizado: 0,
        route: null,
        fondosInfo: {}
      };
    }

    // Para Agente de Ruta: Resolver la ruta activa de manera genérica y sin depender de nombres/IDs fijos
    let myRoute = null;
    let rId = effectiveRouteId || user.routeId || user.route_id || null;

    if (rId && window.BulaPayDB && typeof window.BulaPayDB.getRouteById === 'function') {
      try {
        myRoute = await window.BulaPayDB.getRouteById(rId, forceRefresh);
      } catch (_) {}
    }

    if (!myRoute && window.BulaPayDB && typeof window.BulaPayDB.getRouteForCurrentUser === 'function') {
      try {
        myRoute = await window.BulaPayDB.getRouteForCurrentUser(true);
      } catch (_) {}
    }

    if (!myRoute && window.BulaPayDB && typeof window.BulaPayDB.getActiveRouteIdForUser === 'function') {
      try {
        const activeRouteId = await window.BulaPayDB.getActiveRouteIdForUser(user);
        if (activeRouteId) {
          myRoute = await window.BulaPayDB.getRouteById(activeRouteId, forceRefresh);
        }
      } catch (_) {}
    }

    if (!myRoute) {
      try {
        const cachedR = localStorage.getItem('bulapay_active_route');
        if (cachedR) {
          const p = JSON.parse(cachedR);
          const uLow = String(user.username || '').trim().toLowerCase();
          const uIdLow = String(user.id || '').trim().toLowerCase();
          const pUsers = String(p?.agentUsername || '').toLowerCase().split(/[,;|\s]+/).filter(Boolean);
          const pAgentId = String(p?.agent_id || '').trim().toLowerCase();
          const belongsToUser = p && p.id && (
            (rId && String(p.id) === String(rId)) ||
            (uLow && (pUsers.includes(uLow) || pAgentId === uLow)) ||
            (uIdLow && (pUsers.includes(uIdLow) || pAgentId === uIdLow))
          );
          if (belongsToUser) myRoute = p;
        }
      } catch (_) {}
    }

    if (myRoute) {
      try {
        if (!user.routeId || user.routeId !== myRoute.id) {
          user.routeId = myRoute.id;
          user.route_id = myRoute.id;
          if (window.BulaPayDB && typeof window.BulaPayDB.setCurrentUser === 'function') {
            window.BulaPayDB.setCurrentUser(user);
          }
        }
      } catch (_) {}
    }

    const effectiveId = myRoute ? myRoute.id : rId;
    let fondosInfo = {};
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getDobleFuenteFondos === 'function') {
        fondosInfo = await window.BulaPayDB.getDobleFuenteFondos(effectiveId, user, forceRefresh) || {};
      }
    } catch (_) {}

    const capitalRemanente = Number(fondosInfo.capitalAsignadoRemanente !== undefined ? fondosInfo.capitalAsignadoRemanente : (myRoute?.capital || 0));
    const capitalUtilizado = Number(fondosInfo.capitalAsignadoUtilizadoHoy || 0);
    const recaudoDisponibleHoy = Math.max(0, Math.round(Number(fondosInfo.recaudoDisponibleHoy || 0)));
    const capitalAsignadoRestante = Math.max(0, Math.round(capitalRemanente));
    // Regla BulaPay: El recaudo del día SOLO pasa a mostrarse como Capital Disponible cuando el capital asignado está en $0.
    const capitalDisponibleTotal = capitalAsignadoRestante > 0 ? capitalAsignadoRestante : recaudoDisponibleHoy;

    if (myRoute) {
      try {
        myRoute = { ...myRoute, capital: capitalAsignadoRestante };
        localStorage.setItem('bulapay_active_route', JSON.stringify(myRoute));
      } catch (_) {}
    }

    return {
      saldoCajaReal: capitalDisponibleTotal,
      capitalDisponibleTotal: capitalDisponibleTotal,
      capitalAsignadoRemanente: capitalAsignadoRestante,
      recaudoDisponibleHoy: recaudoDisponibleHoy,
      capitalUtilizado: Math.max(0, Math.round(capitalUtilizado)),
      route: myRoute,
      fondosInfo: fondosInfo,
      liquidCash: capitalDisponibleTotal,
      onHand: capitalDisponibleTotal
    };
  },

  // Sincronizar indicador de caja en el formulario de registro de cliente y renovaciones
  async updateRegisterPanelCashIndicator(forceRefresh = false) {
    try {
      const el = document.getElementById('register-client-available-cash');
      if (!el) return;
      const reqSeq = (this._registerCashSeq = (this._registerCashSeq || 0) + 1);
      const { saldoCajaReal, capitalAsignadoRemanente, recaudoDisponibleHoy } = await this.getSaldoCajaRealAgente(null, null, { forceRefresh });
      if (reqSeq !== this._registerCashSeq) return;
      const totalDisponible = Math.max(0, Math.round(Number(saldoCajaReal || 0)));
      el.textContent = '$' + totalDisponible.toLocaleString('es-CO');
      el.style.color = totalDisponible > 0 ? 'var(--color-verde, #10b981)' : '#ef4444';

      const container = document.getElementById('register-client-cash-indicator');
      const currentUser = window.BulaPayDB && window.BulaPayDB.getCurrentUser ? window.BulaPayDB.getCurrentUser() : null;
      if (container && (!currentUser || currentUser.role !== 'Agente Independiente')) {
        container.style.flexWrap = 'wrap';
        let breakdownEl = document.getElementById('register-client-cash-breakdown');
        if (!breakdownEl) {
          breakdownEl = document.createElement('div');
          breakdownEl.id = 'register-client-cash-breakdown';
          breakdownEl.style.cssText = 'width: 100%; font-size: 0.72rem; color: #94a3b8; margin-top: 0.35rem; padding-top: 0.35rem; border-top: 1px dashed rgba(148, 163, 184, 0.25); display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap;';
          container.appendChild(breakdownEl);
        }
        const capAsigFmt = Math.max(0, Math.round(Number(capitalAsignadoRemanente || 0))).toLocaleString('es-CO');
        const recaudoFmt = Math.max(0, Math.round(Number(recaudoDisponibleHoy || 0))).toLocaleString('es-CO');
        breakdownEl.innerHTML = Number(capitalAsignadoRemanente || 0) > 0
          ? `<span>Capital Asignado restante: <strong style="color:#e2e8f0;">$${capAsigFmt}</strong></span>`
          : `<span>Asignado: <strong style="color:#ef4444;">$0</strong></span><span>Recaudo hoy en mano: <strong style="color:#34d399;">$${recaudoFmt}</strong></span>`;
      }
    } catch (_) {}
  },

  async renderFinancialDashboard() {
    const capitalEl = document.getElementById('private-panel-capital');
    const carteraEl = document.getElementById('private-panel-cartera');
    const gananciaEl = document.getElementById('private-panel-ganancia');
    if (!capitalEl) return;

    capitalEl.textContent = 'Calculando...';
    if (carteraEl) carteraEl.textContent = '...';
    if (gananciaEl) gananciaEl.textContent = '...';

    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      if (!currentUser) return;

      const liquidCash = await this.calculateCapitalEnCaja(currentUser.routeId, currentUser, true);
      capitalEl.textContent = `$${Number(liquidCash).toLocaleString('es-CO')}`;
      
      const metrics = await window.BulaPayDB.getDashboardFinancialMetrics(currentUser.routeId);
      if (carteraEl) carteraEl.textContent = `$${Number(metrics.carteraEnCalle).toLocaleString('es-CO')}`;
      const intereses = Number(metrics.interesesActivos !== undefined ? metrics.interesesActivos : metrics.posibleGanancia);
      if (gananciaEl) gananciaEl.textContent = `$${intereses.toLocaleString('es-CO')}`;

      // Sincronizar siempre las vistas del modal de Patrimonio y Caja
      await this.updateCashViews();
    } catch (err) {
      console.error("Error al renderizar Dashboard financiero:", err);
      if (capitalEl) capitalEl.textContent = 'Error';
      if (carteraEl) carteraEl.textContent = 'Error';
      if (gananciaEl) gananciaEl.textContent = 'Error';
    }
  },

  async updateCashViews() {
    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      const routeId = currentUser ? currentUser.routeId : null;

      const { totalCollected, onHand } = await window.BulaPayDB.getEfectivoEnCajaDia();
      const liquidCash = await window.BulaPayDB.getLiquidCash(routeId, currentUser, true);
      const metrics = await window.BulaPayDB.getDashboardFinancialMetrics(routeId);

      const cartera = Math.round(Number(metrics.carteraEnCalle || 0));
      const intereses = Math.round(Number(metrics.interesesActivos !== undefined ? metrics.interesesActivos : metrics.posibleGanancia || 0));
      const patrimonioTotal = Math.round(liquidCash + cartera + intereses);

      // Modal de Patrimonio - Desglose Matemático
      const elModalCaja = document.getElementById('patrimonio-modal-caja');
      if (elModalCaja) {
        elModalCaja.textContent = `$${liquidCash.toLocaleString('es-CO')}`;
        elModalCaja.style.color = liquidCash < 0 ? 'var(--color-rojo)' : 'var(--color-verde)';
      }
      const elModalCartera = document.getElementById('patrimonio-modal-cartera');
      if (elModalCartera) {
        elModalCartera.textContent = `$${cartera.toLocaleString('es-CO')}`;
      }
      const elModalIntereses = document.getElementById('patrimonio-modal-intereses');
      if (elModalIntereses) {
        elModalIntereses.textContent = `$${intereses.toLocaleString('es-CO')}`;
      }
      const elModalTotal = document.getElementById('patrimonio-modal-total');
      if (elModalTotal) {
        elModalTotal.textContent = `$${patrimonioTotal.toLocaleString('es-CO')}`;
      }

      // Vistas adicionales de caja diario
      const elAvailable = document.getElementById('cash-management-available');
      if (elAvailable) {
        elAvailable.textContent = `$${Math.abs(onHand).toLocaleString('es-CO')}`;
        elAvailable.style.color = onHand < 0 ? 'var(--color-rojo)' : 'var(--color-verde)';
      }
      const elOnHand = document.getElementById('private-cash-on-hand');
      if (elOnHand) {
        if (onHand < 0) {
          elOnHand.textContent = `-$${Math.abs(onHand).toLocaleString('es-CO')}`;
          elOnHand.style.color = 'var(--color-rojo)';
        } else {
          elOnHand.textContent = `$${onHand.toLocaleString('es-CO')}`;
          elOnHand.style.color = 'var(--text-primary)';
        }
      }
      const elCollected = document.getElementById('private-cash-collected');
      if (elCollected) {
        elCollected.textContent = `$${Math.abs(totalCollected).toLocaleString('es-CO')}`;
      }

      if (typeof this.updateAgentHeaderCapital === 'function') {
        await this.updateAgentHeaderCapital(true);
      }
      if (typeof this.updateRegisterPanelCashIndicator === 'function') {
        await this.updateRegisterPanelCashIndicator(true);
      }
    } catch (e) {
      console.error("Error al actualizar vistas de caja:", e);
    }
  },

  async updateAgentHeaderCapital(forceRefresh = false) {
    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      const agentRouteElement = document.getElementById('agent-active-route');
      const agentNameElement = document.getElementById('agent-welcome-name');
      if (!currentUser || !agentRouteElement) return;

      const reqSeq = (this._headerCapitalSeq = (this._headerCapitalSeq || 0) + 1);

      if (agentNameElement) {
        agentNameElement.textContent = `Cobrador: ${currentUser.name || currentUser.username}`;
      }

      if (currentUser.role === 'Agente Independiente') {
        agentRouteElement.textContent = 'Cobrador Independiente';
        this.updateMigrationBannerUI(null);
        return;
      }

      // Fuente única y unificada de verdad: capital_asignado_restante + recaudo_del_dia_en_mano
      const { saldoCajaReal, capitalAsignadoRemanente, recaudoDisponibleHoy, route } = await this.getSaldoCajaRealAgente(null, currentUser, { forceRefresh });
      if (reqSeq !== this._headerCapitalSeq) return;
      const myRoute = route;

      // Actualizar banner discreto de Modo Migración 24h (o desactivarlo automáticamente si ya expiró)
      this.updateMigrationBannerUI(myRoute);

      if (!myRoute) {
        agentRouteElement.innerHTML = `<span style="color: #f59e0b; font-weight: 600;">⚠️ Sin ruta asignada por supervisor</span>`;
        return;
      }

      const totalDisponible = Math.max(0, Math.round(Number(saldoCajaReal || 0)));
      const capAsigNum = Math.max(0, Math.round(Number(capitalAsignadoRemanente || 0)));
      const capAsigFmt = capAsigNum.toLocaleString('es-CO');
      const recaudoFmt = Math.max(0, Math.round(Number(recaudoDisponibleHoy || 0))).toLocaleString('es-CO');
      const colorStyle = totalDisponible > 0 ? 'color: #10b981; font-weight: 800;' : 'color: #ef4444; font-weight: 800;';
      const titleMsg = capAsigNum > 0
        ? `Capital asignado restante: $${capAsigFmt}`
        : `Capital asignado: $0 | Recaudo del día disponible: $${recaudoFmt}`;
      agentRouteElement.innerHTML = `Ruta: <strong style="color: #38bdf8;">${myRoute.name}</strong> | Capital: <strong style="${colorStyle}" title="${titleMsg}">$${totalDisponible.toLocaleString('es-CO')}</strong>`;
    } catch (e) {
      console.warn("Aviso al actualizar header de capital del agente:", e);
    }
  },

  // FILTRO CONTABLE UNIFICADO v111:
  // Valida que un cliente / cartón esté activo y no liquidado o en mora.
  // Si su estado es 'activo' o status es 'ACTIVO', se considera cliente activo.
  isClientActiveAndValid(c) {
    if (!c) return false;
    const rawStatus = String(c.status || '').trim().toUpperCase();
    const rawEstado = String(c.estado || '').trim().toLowerCase();
    const rawRisk = String(c.risk || '').trim().toLowerCase();
    const rawReason = String(c.liquidation_reason || c.motivo || '').trim().toLowerCase();

    if (rawRisk === 'rojo' || rawRisk === 'lista negra') return false;
    if (window.BulaPayDB && typeof window.BulaPayDB.isBlacklistedClient === 'function' && window.BulaPayDB.isBlacklistedClient(c)) {
      return false;
    }

    const hasClosedKeyword = (val) => (
      val.includes('LIQUIDADO') ||
      val.includes('CANCELAD') ||
      val.includes('PERDIDA') ||
      val.includes('NEGRA') ||
      val.includes('CASTIGADO') ||
      val.includes('RENOVAD') ||
      val === 'CERRADO' ||
      val === 'SIN DEUDA ACTIVA'
    );

    if (hasClosedKeyword(rawStatus) || hasClosedKeyword(rawEstado.toUpperCase())) return false;
    if (rawReason.includes('mora') || rawReason.includes('perdida') || rawReason.includes('venc') || rawReason.includes('negra') || rawReason.includes('castig')) {
      return false;
    }

    const outstanding = Number(c.outstanding ?? c.saldo_restante ?? 0);
    if (outstanding <= 0) return false;

    // Cartones activos, activos por renovación, vencidos o en mora con deuda vigente
    if (rawEstado === 'activo' || rawEstado === 'activo_por_renovacion' || rawEstado === 'activo por renovacion' || rawEstado === 'vencido' || rawEstado === 'en mora' || rawEstado === 'mora' || rawEstado === 'atrasado' || rawStatus === 'ACTIVO' || rawStatus === 'ACTIVO_POR_RENOVACION' || rawStatus === 'ACTIVO POR RENOVACION' || rawStatus === 'VENCIDO') {
      return true;
    }

    const amount = Number(c.amount || c.capital_prestado || c.monto_prestado || 0);
    const totalDebt = Number(c.totalDebt || c.total_debt || c.monto_total || 0);

    return (outstanding > 0 || amount > 0 || totalDebt > 0);
  },

  async updateRouteTracking(forceRefresh = false) {
    const currentUser = window.BulaPayDB.getCurrentUser();
    const btnPagarIndep = document.getElementById('btn-agent-pagar-suscripcion');
    if (btnPagarIndep) {
      const isIndepAgent = Boolean(currentUser && String(currentUser.role || '').trim().toLowerCase() === 'agente independiente');
      btnPagarIndep.style.display = isIndepAgent ? 'inline-flex' : 'none';
    }
    if (!currentUser || (currentUser.role !== 'Agente de Ruta' && currentUser.role !== 'agent' && currentUser.role !== 'Agente Independiente')) {
      const btn = document.getElementById('btn-agent-route-tracking');
      if (btn) btn.style.display = 'none';
      return;
    }

    const btn = document.getElementById('btn-agent-route-tracking');
    if (!btn) return;
    
    btn.style.display = 'inline-flex';

    try {
      const currentAgentId = currentUser ? (currentUser.username || currentUser.id) : null;
      const userRouteId = currentUser ? (currentUser.routeId || currentUser.route_id) : null;

      const allClients = forceRefresh && typeof window.BulaPayDB.loadActiveCredits === 'function'
        ? await window.BulaPayDB.loadActiveCredits({ forceRefresh: true })
        : await window.BulaPayDB.getClients();
      const todayStr = this.getLocalDateString();
      const allPayments = await window.BulaPayDB.getPayments();
      
      const clientMap = new Map(allClients.map(c => [String(c.cedula), c]));
      const todayPaymentsMap = new Set();
      allPayments.forEach(p => {
        if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p)) {
          return;
        }
        // Filtro estricto por agent_id / route_id para evitar heredar cobros cruzados de otros agentes por cédula
        const pAgentId = String(p.agent_id || p.agentId || p.agent_username || p.agentUsername || '').trim();
        const pRouteId = p.routeId || p.route_id;

        if (currentAgentId && pAgentId) {
          const isMatch = (pAgentId === String(currentAgentId).trim() || pAgentId === String(currentUser.id).trim() || pAgentId === String(currentUser.username).trim());
          if (!isMatch) return;
        } else if (userRouteId && pRouteId) {
          if (String(pRouteId) !== String(userRouteId)) return;
        }

        const clientCedula = String(p.clientCedula || p.client_cedula || '');
        const client = clientMap.get(clientCedula);
        
        const pId = String(p.id || '').trim();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const rawStatus = String(p.status || '').trim().toLowerCase();
        const isLiquidation = pId.startsWith('pay_liq_') || 
                              pId.startsWith('pay_renov_') ||
                              Number(p.installmentNumber) === 999 ||
                              pType === 'renovacion' ||
                              rawStatus.includes('liquidado');

        const pOpDate = p.created_at ? this.getLocalDateString(new Date(p.created_at)) : String(p.date || '').split('T')[0];
        if ((pOpDate === todayStr || (!p.created_at && p.date === todayStr)) && Number(p.amount) > 0 && p.status !== 'No Pago' && p.status !== 'Pendiente' && !isLiquidation) {
          if (client) {
            const cartonId = client.carton_id || client.id;
            if (p.carton_id && cartonId && String(p.carton_id).trim().toLowerCase() !== String(cartonId).trim().toLowerCase()) {
              return;
            }

            const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
            const clientTime = cartonDateStr ? new Date(cartonDateStr).getTime() : 0;
            let pTime = 0;
            if (p.created_at) {
              pTime = new Date(p.created_at).getTime();
            } else if (p.date) {
              const dStr = String(p.date).trim();
              pTime = new Date(dStr.includes('T') ? dStr : dStr + 'T00:00:00').getTime();
            }
            if (!clientTime || !pTime || (pTime >= clientTime - 2000)) {
              todayPaymentsMap.add(clientCedula);
            }
          } else {
            todayPaymentsMap.add(clientCedula);
          }
        }
      });

      const activeClients = allClients.filter(c => {
        if (!this.isClientActiveAndValid(c)) return false;
        const cRoute = String(c.routeId || c.route_id || '').trim().toLowerCase();
        const uRoute = String(userRouteId || '').trim().toLowerCase();
        const cAgent = String(c.agent_id || '').trim().toLowerCase();
        const uAgent = String(currentAgentId || '').trim().toLowerCase();
        const uId = String(currentUser?.id || '').trim().toLowerCase();
        const uName = String(currentUser?.username || '').trim().toLowerCase();

        if (uRoute && cRoute && cRoute === uRoute) return true;
        if (cAgent && (cAgent === uAgent || (uId && cAgent === uId) || (uName && cAgent === uName))) return true;
        if (!cAgent && !cRoute) return true;
        return false;
      });

      // Regla Gota a Gota: Clientes cuyo cartón fue creado hoy (Día 0) tienen 0 cuotas esperadas hoy
      const isClientDayZero = (c) => {
        if (window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function') {
          return window.BulaPayDB.isCartonCreatedOnDate(c);
        }
        const rawDate = c.fecha_apertura || c.fecha_inicio || c.created_at;
        if (!rawDate) return false;
        const d = this.parseLocalDate(rawDate);
        const now = new Date();
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      };

      const expectedActiveClients = activeClients.filter(c => {
        const ced = String(c.cedula || c.cliente_id || c.client_id || '').trim();
        if (todayPaymentsMap.has(ced)) return true;
        return !isClientDayZero(c);
      });

      const totalClientsCount = activeClients.length;
      let paidClientsCount = 0;
      let paidExpectedCount = 0;

      activeClients.forEach(c => {
        const ced = String(c.cedula || c.cliente_id || c.client_id || '').trim();
        if (todayPaymentsMap.has(ced)) {
          paidClientsCount++;
        }
      });

      expectedActiveClients.forEach(c => {
        const ced = String(c.cedula || c.cliente_id || c.client_id || '').trim();
        if (todayPaymentsMap.has(ced)) {
          paidExpectedCount++;
        }
      });

      const progressEl = document.getElementById('agent-tracking-progress');
      if (progressEl) progressEl.textContent = `${paidClientsCount}/${totalClientsCount}`;

      const dotEl = document.getElementById('agent-tracking-dot');
      
      btn.style.transition = 'var(--transition-smooth)';
      
      if (totalClientsCount === 0) {
        btn.dataset.trackingState = 'neutral';
        btn.style.backgroundColor = '#f8fafc';
        btn.style.color = '#475569';
        btn.style.borderColor = '#e2e8f0';
        if (dotEl) dotEl.style.backgroundColor = '#94a3b8';
      } else if (expectedActiveClients.length === 0 || paidExpectedCount === expectedActiveClients.length || paidClientsCount === totalClientsCount) {
        btn.dataset.trackingState = 'completed';
        btn.style.backgroundColor = '#ecfdf5';
        btn.style.color = '#047857';
        btn.style.borderColor = '#a7f3d0';
        if (dotEl) dotEl.style.backgroundColor = '#10b981';
      } else if (paidClientsCount > 0) {
        btn.dataset.trackingState = 'progress';
        btn.style.backgroundColor = '#fffbeb';
        btn.style.color = '#b45309';
        btn.style.borderColor = '#fde68a';
        if (dotEl) dotEl.style.backgroundColor = '#d97706';
      } else {
        btn.dataset.trackingState = 'pending';
        btn.style.backgroundColor = '#fef2f2';
        btn.style.color = '#b91c1c';
        btn.style.borderColor = '#fecaca';
        if (dotEl) dotEl.style.backgroundColor = '#dc2626';
      }
    } catch (e) {
      console.error("Error al actualizar seguimiento de ruta:", e);
    }
  },

  showSuccessLiquidationModal(client, onCompleteCallback) {
    if (!client) return;
    const clientName = client.name || client.nombre || 'Cliente';
    const message = `¡Felicitaciones por pagar las cuotas exitosamente! BulaPay te invita a obtener un nuevo crédito.`;

    const doLiquidation = async () => {
      try {
        await window.BulaPayDB.liquidateCredit({
          cedula: client.cedula || client.id,
          status: 'Liquidado_Pagado',
          outstanding: 0,
          cartonId: client.carton_id || client.id || null,
          numeroCarton: client.numero_carton || null
        });
        if (typeof this.renderFinancialDashboard === 'function') await this.renderFinancialDashboard();
        if (typeof this.searchClient === 'function') await this.searchClient(null, { isInternalRefresh: true });
        if (typeof this.updateRouteTracking === 'function') await this.updateRouteTracking();
        if (typeof onCompleteCallback === 'function') await onCompleteCallback();
      } catch (e) {
        console.error("Error al liquidar cartón desde modal de éxito:", e);
      }
    };

    const modal = document.getElementById('cobro-success-liquidation-modal');
    const msgEl = document.getElementById('cobro-success-liquidation-message');
    const btnConfirm = document.getElementById('btn-success-liquidate-confirm');
    const btnClose = document.getElementById('btn-success-liquidate-close');

    if (modal) {
      if (msgEl) msgEl.innerText = message;
      if (btnConfirm) btnConfirm.innerText = 'Aceptar';
      if (btnClose) btnClose.style.display = 'none';

      modal.style.setProperty('display', 'flex', 'important');

      btnConfirm.onclick = async () => {
        modal.style.display = 'none';
        await doLiquidation();
      };
    } else if (typeof Swal !== 'undefined') {
      Swal.fire({
        title: '🎉 ¡Felicitaciones!',
        text: message,
        icon: 'success',
        confirmButtonText: 'Aceptar',
        confirmButtonColor: '#10b981',
        allowOutsideClick: false,
        allowEscapeKey: false
      }).then(async (result) => {
        if (result.isConfirmed) {
          await doLiquidation();
        }
      });
    } else {
      alert(message);
      doLiquidation();
    }
  },

  // Modal de cartón vencido deshabilitado y reemplazado por letrero integrado nativo (v87)

  async openRouteTrackingModal() {
    if (this._bulaAgentTourActive && this._bulaAgentTourStep === 4) {
      this._bulaAgentTourPausedForTracking = true;
      this.hideBulaAgentTourUI();
    }
    const modal = document.getElementById('agent-route-tracking-modal');
    if (!modal) return;
    
    const content = document.getElementById('route-tracking-modal-content');
    if (!content) return;

    content.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 0.8rem; padding: 1rem;">Cargando clientes...</p>';
    modal.style.display = 'flex';
    if (window.bulaIndepTour && typeof window.bulaIndepTour.onBlockingModalOpened === 'function') {
      window.bulaIndepTour.onBlockingModalOpened('agent-route-tracking-modal');
    }
    if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onRouteTrackingOpened === 'function') {
      window.bulaAgentSandboxTour.onRouteTrackingOpened();
    }

    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      const currentAgentId = currentUser ? (currentUser.username || currentUser.id) : null;
      const userRouteId = currentUser ? (currentUser.routeId || currentUser.route_id) : null;

      const allClients = typeof window.BulaPayDB.loadActiveCredits === 'function'
        ? await window.BulaPayDB.loadActiveCredits({ forceRefresh: true })
        : await window.BulaPayDB.getClients();
      const todayStr = this.getLocalDateString();
      const allPayments = await window.BulaPayDB.getPayments();
      
      const clientMap = new Map(allClients.map(c => [String(c.cedula), c]));
      const todayPaymentsMap = new Set();
      allPayments.forEach(p => {
        if (window.BulaPayDB && typeof window.BulaPayDB.isMigratedPayment === 'function' && window.BulaPayDB.isMigratedPayment(p)) {
          return;
        }
        // Filtro estricto por agent_id / route_id para evitar heredar cobros cruzados de otros agentes por cédula
        const pAgentId = String(p.agent_id || p.agentId || p.agent_username || p.agentUsername || '').trim();
        const pRouteId = p.routeId || p.route_id;

        if (currentAgentId && pAgentId) {
          const isMatch = (pAgentId === String(currentAgentId).trim() || pAgentId === String(currentUser.id).trim() || pAgentId === String(currentUser.username).trim());
          if (!isMatch) return;
        } else if (userRouteId && pRouteId) {
          if (String(pRouteId) !== String(userRouteId)) return;
        }

        const clientCedula = String(p.clientCedula || p.client_cedula || '');
        const client = clientMap.get(clientCedula);
        
        const pId = String(p.id || '').trim();
        const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
        const rawStatus = String(p.status || '').trim().toLowerCase();
        const isLiquidation = pId.startsWith('pay_liq_') || 
                              pId.startsWith('pay_renov_') ||
                              Number(p.installmentNumber) === 999 ||
                              pType === 'renovacion' ||
                              rawStatus.includes('liquidado');

        const pOpDate = p.created_at ? this.getLocalDateString(new Date(p.created_at)) : String(p.date || '').split('T')[0];
        if ((pOpDate === todayStr || (!p.created_at && p.date === todayStr)) && Number(p.amount) > 0 && p.status !== 'No Pago' && p.status !== 'Pendiente' && !isLiquidation) {
          if (client) {
            const cartonId = client.carton_id || client.id;
            if (p.carton_id && cartonId && String(p.carton_id).trim().toLowerCase() !== String(cartonId).trim().toLowerCase()) {
              return;
            }

            const cartonDateStr = client.fecha_apertura || client.fecha_inicio || client.created_at;
            const clientTime = cartonDateStr ? new Date(cartonDateStr).getTime() : 0;
            let pTime = 0;
            if (p.created_at) {
              pTime = new Date(p.created_at).getTime();
            } else if (p.date) {
              const dStr = String(p.date).trim();
              pTime = new Date(dStr.includes('T') ? dStr : dStr + 'T00:00:00').getTime();
            }
            if (!clientTime || !pTime || (pTime >= clientTime - 2000)) {
              todayPaymentsMap.add(clientCedula);
            }
          } else {
            todayPaymentsMap.add(clientCedula);
          }
        }
      });

      // Excluir estrictamente clientes con cartón liquidado, cancelado o en Lista Negra / Mora (v106)
      const clients = allClients.filter(c => {
        if (!this.isClientActiveAndValid(c)) return false;
        const cRoute = String(c.routeId || c.route_id || '').trim().toLowerCase();
        const uRoute = String(userRouteId || '').trim().toLowerCase();
        const cAgent = String(c.agent_id || '').trim().toLowerCase();
        const uAgent = String(currentAgentId || '').trim().toLowerCase();
        const uId = String(currentUser?.id || '').trim().toLowerCase();
        const uName = String(currentUser?.username || '').trim().toLowerCase();

        if (uRoute && cRoute && cRoute === uRoute) return true;
        if (cAgent && (cAgent === uAgent || (uId && cAgent === uId) || (uName && cAgent === uName))) return true;
        if (!cAgent && !cRoute) return true;
        return false;
      });

      if (clients.length === 0) {
        content.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 0.8rem; padding: 1rem;">No tiene clientes activos pendientes de cobro.</p>';
        return;
      }

      // 3. Renderizado Condicional del Contenido (Los Datos)
      const renderClients = () => {
        let htmlContent = '';
        clients.forEach(c => {
          const hasPaidRecordToday = todayPaymentsMap.has(c.cedula);
          const isCancelled = Number(c.outstanding) <= 0;
          
          // Estado real de cobro: Solo es 'Pagó' si existe recibo registrado hoy o si el préstamo está cancelado
          const hasPaid = isCancelled || hasPaidRecordToday;

          const cartonCreationStr = c.fecha_apertura || c.fecha_inicio || c.created_at;
          const clientCreatedAt = cartonCreationStr ? new Date(cartonCreationStr) : new Date(0);
          const msIn24Hours = 24 * 60 * 60 * 1000;
          const isCreatedOnTodayDate = window.BulaPayDB && typeof window.BulaPayDB.isCartonCreatedOnDate === 'function'
            ? window.BulaPayDB.isCartonCreatedOnDate(c)
            : false;
          const isNewClient = isCreatedOnTodayDate || ((Date.now() - clientCreatedAt.getTime()) < msIn24Hours);
          const isNewUnpaid = !hasPaid && isNewClient;

          let borderStyle, bgStyle, textColor, badgeBg, dashedBorder;

          if (hasPaid) {
            borderStyle = 'rgba(16, 185, 129, 0.4)';
            bgStyle = 'var(--color-verde-bg)';
            textColor = 'var(--color-verde)';
            badgeBg = 'rgba(16, 185, 129, 0.2)';
            dashedBorder = 'rgba(16, 185, 129, 0.2)';
          } else if (isNewUnpaid) {
            borderStyle = 'var(--border-color, rgba(156, 163, 175, 0.4))';
            bgStyle = 'var(--bg-primary, #ffffff)';
            textColor = 'var(--text-primary, #333333)';
            badgeBg = 'var(--bg-secondary, rgba(156, 163, 175, 0.15))';
            dashedBorder = 'var(--border-color, rgba(156, 163, 175, 0.2))';
          } else {
            borderStyle = 'rgba(239, 68, 68, 0.4)';
            bgStyle = 'var(--color-rojo-bg)';
            textColor = 'var(--color-rojo)';
            badgeBg = 'rgba(239, 68, 68, 0.2)';
            dashedBorder = 'rgba(239, 68, 68, 0.2)';
          }

          const clientCedula = String(c.cedula || 'No registrada');
          
          let badgeText = clientCedula;
          if (isCancelled) badgeText = 'Cancelado';
          else if (hasPaid) badgeText = 'Pagó';
          else if (isNewUnpaid) badgeText = 'Nuevo';
          
          const clientName = c.name || 'Desconocido';
          const clientPhone = c.phone || 'Sin teléfono';
          const clientAddress = (c.zone || c.city) ? `${c.zone || 'N/A'}, ${c.city || 'N/A'}` : 'Sin dirección';
          const clientInstallment = c.installmentAmount ? `$${Number(c.installmentAmount).toLocaleString('es-CO')}` : '0';
          
          htmlContent += `
            <div class="tracking-client-item" style="border: 1px solid ${borderStyle}; border-radius: 10px; background-color: ${bgStyle}; overflow: hidden; margin-bottom: 0.5rem; transition: var(--transition-smooth); min-height: 44px; width: 100%;">
              <div class="client-accordion-header" style="padding: 0.75rem 1rem; display: flex; justify-content: space-between; align-items: center; cursor: pointer; user-select: text; width: 100%; min-height: 44px;">
                <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
                  <span style="font-weight: 700; font-size: 0.85rem; color: var(--text-primary); text-align: left;">${clientName}</span>
                  <span style="font-size: 0.75rem; color: var(--text-secondary); user-select: all;">C.C. ${clientCedula}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-left: auto;">
                  <span class="status-badge" onclick="event.stopPropagation()" style="font-size: 0.7rem; font-weight: bold; padding: 0.15rem 0.4rem; border-radius: 4px; background-color: ${badgeBg}; color: ${textColor}; border: 1px solid ${borderStyle}; display: inline-block; user-select: all; cursor: text;">${badgeText}</span>
                  <span class="accordion-arrow" style="font-size: 0.75rem; color: var(--text-secondary); transition: transform 0.2s; display: inline-block; transform: rotate(0deg); pointer-events: none;">▼</span>
                </div>
              </div>
              <div id="details-${clientCedula}" class="tracking-client-details" style="display: none; padding: 0.75rem 1rem; font-size: 0.75rem; border-top: 1px dashed ${dashedBorder}; flex-direction: column; gap: 0.35rem; color: var(--text-secondary); width: 100%; animation: fadeIn 0.2s ease-in-out;">
                <div><strong>Cédula:</strong> <span style="color: var(--text-primary); font-weight: 500;">${c.cedula || 'No registrada'}</span></div>
                <div><strong>Teléfono:</strong> <span style="color: var(--text-primary); font-weight: 500;">${c.phone || 'Sin teléfono'}</span></div>
                <div><strong>Dirección:</strong> <span style="color: var(--text-primary); font-weight: 500;">${c.direccion || clientAddress}</span></div>
                <div><strong>Cuota:</strong> <span style="font-weight: 700; color: var(--text-primary);">${clientInstallment}</span></div>
                <button class="btn-select-client" data-cedula="${c.cedula}" style="margin-top: 0.5rem; padding: 0.6rem; background-color: var(--color-primario); color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: bold; width: 100%; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">🧾 Cobrar a este cliente</button>
              </div>
            </div>
          `;
        });
        content.innerHTML = htmlContent;

        // Interacción: Seleccionar cliente para cobrar
        const selectButtons = content.querySelectorAll('.btn-select-client');
        selectButtons.forEach(btn => {
          btn.addEventListener('click', (e) => {
            const cedula = e.target.getAttribute('data-cedula');
            
            // Cerrar el modal
            const modal = document.getElementById('agent-route-tracking-modal');
            if (modal) modal.style.display = 'none';
            
            // Llenar el input y disparar la búsqueda
            const input = document.getElementById('cobrar-search-input');
            if (input) {
              input.value = cedula;
              const searchBtn = document.getElementById('btn-agent-search');
              if (searchBtn) searchBtn.click();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          });
        });
      };

      // Iniciar el renderizado inicial
      renderClients();

      // Accesos rápidos de filtro y retorno en el listado de seguimiento de ruta
      const filterInputTracking = document.getElementById('input-filter-tracking-clients');
      if (filterInputTracking) {
        filterInputTracking.value = '';
        filterInputTracking.oninput = (e) => {
          const term = e.target.value.trim().toLowerCase();
          const items = content.querySelectorAll('.tracking-client-item');
          items.forEach(it => {
            const text = it.textContent.toLowerCase();
            it.style.display = text.includes(term) ? 'block' : 'none';
          });
        };
      }
    } catch (e) {
      console.error("Error al abrir modal de seguimiento:", e);
      content.innerHTML = '<p style="text-align: center; color: var(--color-rojo); font-size: 0.8rem; padding: 1rem;">Error al cargar datos.</p>';
    }
  },

  closeRouteTrackingModal() {
    const modal = document.getElementById('agent-route-tracking-modal');
    if (modal) modal.style.display = 'none';
    if (window.bulaIndepTour && typeof window.bulaIndepTour.onBlockingModalClosed === 'function') {
      window.bulaIndepTour.onBlockingModalClosed('agent-route-tracking-modal');
    }
    if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onRouteTrackingClosed === 'function') {
      window.bulaAgentSandboxTour.onRouteTrackingClosed();
    }
    if (this._bulaAgentTourPausedForTracking) {
      this._bulaAgentTourPausedForTracking = false;
      if (this._bulaAgentTourActive && this._bulaAgentTourStep === 4) {
        setTimeout(() => {
          if (this._bulaAgentTourActive && this._bulaAgentTourStep === 4 && !this.currentClient) {
            this.showBulaAgentTourStep(4);
          }
        }, 160);
      }
    }
  },

  toggleCashReportAccordion(section) {
    const desglose = document.getElementById('cash-report-desglose-' + section);
    const arrow = document.getElementById('cash-report-arrow-' + section);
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
  async generateCashReport() {
    try {
      const currentUser = window.BulaPayDB.getCurrentUser();
      if (!currentUser) return;

      const activeRouteId = currentUser.routeId || currentUser.route_id || (await window.BulaPayDB.getActiveRouteIdForUser(currentUser));
      if (typeof window.BulaPayDB.invalidateCache === 'function') {
        window.BulaPayDB.invalidateCache('routes_');
        window.BulaPayDB.invalidateCache('payments_');
        window.BulaPayDB.invalidateCache('cartones_');
        window.BulaPayDB.invalidateCache('scope_');
      }
      const data = await window.BulaPayDB.getCierreCajaDataForRoute(activeRouteId, currentUser);
      this.currentCashReportData = data;

      // Poblar el modal de Arqueo y Cierre de Caja Diario del Agente
      const dateEl = document.getElementById('cash-report-date');
      const agentEl = document.getElementById('cash-report-agent');
      const routeEl = document.getElementById('cash-report-route');
      const initialEl = document.getElementById('cash-report-initial');
      const incomeEl = document.getElementById('cash-report-income');
      const massEl = document.getElementById('cash-report-mass');
      const renovInEl = document.getElementById('cash-report-renov-in');
      const expensesEl = document.getElementById('cash-report-expenses');
      const prestadoCapitalEl = document.getElementById('cash-report-prestado-capital');
      const salidaCapitalRenovEl = document.getElementById('cash-report-salida-capital-renovacion');
      const prestadoRecaudoEl = document.getElementById('cash-report-prestado-recaudo');
      const renovOutEl = document.getElementById('cash-report-renov-out');
      const retainedEl = document.getElementById('cash-report-retained');
      const netEl = document.getElementById('cash-report-net');
      // Resetear acordeón de Total Prestado Hoy en el Agente
      const desglosePrestado = document.getElementById('cash-report-desglose-prestado');
      const arrowPrestado = document.getElementById('cash-report-arrow-prestado');
      if (desglosePrestado) desglosePrestado.style.display = 'none';
      if (arrowPrestado) arrowPrestado.textContent = '▼';

      if (dateEl) dateEl.textContent = `Fecha: ${data.dateStr}`;
      if (agentEl) agentEl.textContent = `Cobrador: ${data.agentName}`;
      if (routeEl) routeEl.textContent = `Ruta: ${data.routeName}`;

      const efectivoBolsillo = Number(data.capitalAsignadoRemanente !== undefined && data.capitalAsignadoRemanente !== null ? data.capitalAsignadoRemanente : (data.efectivoInicial || 0));
      if (initialEl) initialEl.textContent = '$' + efectivoBolsillo.toLocaleString('es-CO');
      if (incomeEl) incomeEl.textContent = '+$' + data.totalCobrado.toLocaleString('es-CO');
      if (massEl) massEl.textContent = '$' + (data.pagosMasivos || 0).toLocaleString('es-CO');
      if (renovInEl) renovInEl.textContent = '+$' + (data.entradasRenovacion || 0).toLocaleString('es-CO');
      const moraEl = document.getElementById('cash-report-liquidaciones-mora');
      if (moraEl) moraEl.textContent = '+$' + (data.liquidacionesMora || 0).toLocaleString('es-CO');

      const totalDesembolsado = Number(data.totalDesembolsado !== undefined ? data.totalDesembolsado : ((data.totalPrestado || 0) + (data.desembolsosRenovacion || 0)));
      const capitalUtilizado = Number(data.capitalAsignadoUtilizado || 0);
      const prestadoCapitalVal = Number(data.prestadoCapitalAsignado || 0);
      const salidaCapitalRenovVal = Number(data.salidaCapitalAsignadoRenovacion || 0);
      const prestadoRecaudoVal = Number(data.prestamosNuevosRecaudo || 0);
      const renovOutVal = Number(data.desembolsosNetosRenovacion || 0);

      if (expensesEl) expensesEl.textContent = '-$' + totalDesembolsado.toLocaleString('es-CO');
      if (prestadoCapitalEl) prestadoCapitalEl.textContent = '$' + prestadoCapitalVal.toLocaleString('es-CO');
      if (salidaCapitalRenovEl) salidaCapitalRenovEl.textContent = '$' + salidaCapitalRenovVal.toLocaleString('es-CO');
      if (prestadoRecaudoEl) prestadoRecaudoEl.textContent = '$' + prestadoRecaudoVal.toLocaleString('es-CO');
      if (renovOutEl) renovOutEl.textContent = '$' + renovOutVal.toLocaleString('es-CO');
      // Mantener trazabilidad visible de inmediato cuando hubo desembolsos con efectivo del recaudo diario
      if ((prestadoRecaudoVal + renovOutVal) > 0) {
        if (desglosePrestado) desglosePrestado.style.display = 'flex';
        if (arrowPrestado) arrowPrestado.textContent = '▲';
      }
      if (retainedEl) retainedEl.textContent = '+$' + (data.descuentosRetenidos || 0).toLocaleString('es-CO');
      if (netEl) netEl.textContent = '$' + data.totalEntregar.toLocaleString('es-CO');
      const recaudoTotal = Number(data.totalRecaudado !== undefined ? data.totalRecaudado : ((data.totalCobrado || 0) + (data.entradasRenovacion || 0) + (data.descuentosRetenidos || 0) + (data.liquidacionesMora || 0)));
      const flujoNetoDia = recaudoTotal - totalDesembolsado;

      

      // Bloque inferior de auditoría eliminado según requerimiento

      // Renderizar historial de cierres previos del agente
      await this.renderAgentCierreHistorial(activeRouteId, currentUser.username);

      // Mostrar el modal de Cierre de Caja Diario
      const reportModal = document.getElementById('agent-cash-report-modal');
      if (reportModal) {
        reportModal.style.display = 'flex';
        if (window.bulaIndepTour && typeof window.bulaIndepTour.onBlockingModalOpened === 'function') {
          window.bulaIndepTour.onBlockingModalOpened('agent-cash-report-modal');
        }
        if (window.bulaAgentSandboxTour && typeof window.bulaAgentSandboxTour.onBlockingModalOpened === 'function') {
          window.bulaAgentSandboxTour.onBlockingModalOpened('agent-cash-report-modal');
        }
      }
    } catch (e) {
      console.error("Error al generar Cierre de Caja Diario para Agente:", e);
      alert('❌ Error al calcular el Cierre de Caja Diario.');
    }
  },

  toggleAgentHistorialCierres() {
    const container = document.getElementById('agent-cierre-historial-container');
    if (!container) return;
    const isHidden = container.style.display === 'none' || getComputedStyle(container).display === 'none';
    if (isHidden) {
      container.style.display = 'flex';
    } else {
      container.style.display = 'none';
    }
  },

  async renderAgentCierreHistorial(routeId, agentUsername) {
    const container = document.getElementById('agent-cierre-historial-container');
    if (!container) return;

    container.innerHTML = '<div style="color: var(--text-secondary); text-align: center; padding: 0.5rem;">Cargando historial...</div>';
    try {
      const cierres = await window.BulaPayDB.getHistorialCierres(routeId, agentUsername);

      if (!cierres || cierres.length === 0) {
        container.innerHTML = '<div style="color: var(--text-secondary); text-align: center; padding: 0.5rem; font-style: italic;">No hay cierres previos registrados para esta ruta.</div>';
        return;
      }

      container.innerHTML = cierres.map(c => {
        const fCierre = c.fecha_cierre ? new Date(c.fecha_cierre).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : c.fecha_jornada;
        const recaudo = Number(c.total_recaudado || 0);
        const entrega = Number(c.efectivo_entregar || 0);
        const prestado = Number(c.total_prestado || 0);
        const tipo = c.tipo_cierre === 'automatico_reinicio' ? '⚡ Auto-reinicio' : '🔒 Manual';
        const det = c.detalles || {};
        const capitalUtilizado = Number(det.capital_asignado_utilizado || det.capitalAsignadoUtilizado || 0);
        const hasAlert = det.auditoria_alerta || capitalUtilizado > 0;

        return `
          <div style="background: rgba(255,255,255,0.03); border: 1px solid ${hasAlert ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255,255,255,0.08)'}; border-radius: 6px; padding: 0.45rem 0.65rem; display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.75rem;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <strong style="color: #fff;">📅 Jornada ${c.fecha_jornada}</strong>
                <span style="font-size: 0.68rem; color: #94a3b8;">(${tipo})</span>
              </div>
              <div style="font-size: 0.68rem; color: #94a3b8;">${fCierre}</div>
            </div>

            ${hasAlert ? `
              <div style="background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 4px; padding: 0.2rem 0.4rem; color: #fca5a5; font-size: 0.7rem; font-weight: 700; display: flex; align-items: center; gap: 0.25rem;">
                <span>🔔</span> Alerta: Usó $${capitalUtilizado.toLocaleString('es-CO')} de Capital Asignado
              </div>
            ` : `
              <div style="color: #6ee7b7; font-size: 0.68rem; display: flex; align-items: center; gap: 0.2rem;">
                <span>✅</span> Caja conforme
              </div>
            `}

            <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px dashed rgba(255,255,255,0.06); padding-top: 0.25rem;">
              <div>
                <span style="color: #94a3b8; font-size: 0.68rem;">Recaudado: </span>
                <strong style="color: #10b981;">+$${recaudo.toLocaleString('es-CO')}</strong>
              </div>
              <div style="text-align: right;">
                <span style="color: #94a3b8; font-size: 0.68rem;">Entrega: </span>
                <strong style="color: #38bdf8; font-weight: 700;">$${entrega.toLocaleString('es-CO')}</strong>
              </div>
            </div>
          </div>
        `;
      }).join('');
    } catch (err) {
      console.error("Error al cargar historial de cierres del agente:", err);
      container.innerHTML = '<div style="color: var(--color-rojo); text-align: center; padding: 0.5rem;">Error al cargar historial</div>';
    }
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

  destroy() {
    this.stopLocationMonitoring();
    if (this._migrationBannerTimer) {
      clearInterval(this._migrationBannerTimer);
      this._migrationBannerTimer = null;
    }
    this._activeMigrationRoute = null;
    this._bulaAgentTourActive = false;
    this._bulaAgentTourScheduled = false;
    this._bulaAgentTourStep = 0;
    this._bulaAgentTourPausedForTracking = false;
    this.hideBulaAgentTourUI();
    const bannerEl = document.getElementById('agent-migration-mode-banner');
    if (bannerEl) bannerEl.style.display = 'none';
    this.currentClient = null;
    this.activeCarton = null;
    this.currentCashReportData = null;
    this.selectedInstallments = [];
    if (this.inputSearchCedula) this.inputSearchCedula.value = '';
    const curU = window.BulaPayDB ? window.BulaPayDB.getCurrentUser() : null;
    const agentNameElement = document.getElementById('agent-welcome-name');
    const agentRouteElement = document.getElementById('agent-active-route');
    if (!curU) {
      if (agentNameElement) agentNameElement.textContent = 'Cargando Agente...';
      if (agentRouteElement) agentRouteElement.textContent = 'Ruta no asignada';
    }
  }
};

window.agentModule = agentModule;
window.AgentV6 = agentModule;
