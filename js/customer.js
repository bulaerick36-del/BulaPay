// Módulo del Cliente Final (Cartón Digital y Directorio de Agentes)

const customerModule = {
  activeFilter: 'Todos',

  async init(clientCedula) {
    this.ledgerGrid = document.getElementById('customer-ledger-grid');
    this.agentsDirGrid = document.getElementById('managers-dir-grid');
    this.filterZone = document.getElementById('filter-zone');
    
    // Buscador
    this.searchForm = document.getElementById('form-customer-search');
    this.inputDocType = document.getElementById('cust-doc-type');
    this.inputDocNumber = document.getElementById('cust-doc-number');
    
    // Contenedores del estado de cuenta (tarjeta principal unificada + historial)
    this.statementHeader = document.getElementById('customer-statement-header');
    this.adTop = document.getElementById('customer-ad-top');
    this.adBottom = document.getElementById('customer-ad-bottom');

    // Elementos de resumen cliente
    this.custName = document.getElementById('cust-client-name');
    this.custMeta = document.getElementById('cust-client-meta');
    this.custCapitalPrestado = document.getElementById('cust-capital-prestado');
    this.custTotalPagar = document.getElementById('cust-total-pagar');
    this.custTotalAbonado = document.getElementById('cust-total-abonado');
    this.custSaldoPendiente = document.getElementById('cust-saldo-pendiente');
    this.custHeaderStatusBadge = document.getElementById('cust-header-status-badge');
    this.custPrimaryEyebrow = document.getElementById('cust-primary-carton-eyebrow');
    this.custProgressSegments = document.getElementById('cust-progress-segments');
    this.custProgressSubtext = document.getElementById('cust-progress-subtext');
    this.custLedgerFooter = document.getElementById('cust-ledger-footer');

    this.bindEvents();
    
    // Si viene un parámetro directo en la URL (por ejemplo enlace de cobro de WhatsApp), auto-buscar
    if (clientCedula) {
      if (this.inputDocNumber) this.inputDocNumber.value = clientCedula;
      await this.loadClientStatement(clientCedula);
    } else {
      // Limpiar y ocultar estado de cuenta
      if (this.inputDocNumber) this.inputDocNumber.value = '';
      this._clearStatementViews();
    }
    
    await this.renderAgentsDirectory();
  },

  _clearStatementViews() {
    if (this.statementHeader) this.statementHeader.style.display = 'none';
    if (this.adTop) this.adTop.style.display = 'none';
    if (this.adBottom) this.adBottom.style.display = 'none';
    if (this.custHeaderStatusBadge) this.custHeaderStatusBadge.style.display = 'none';
    if (this.ledgerGrid) this.ledgerGrid.innerHTML = '';
  },

  getCartonStatusMeta(cartonObj, dailyStatus = [], listaNegraRows = [], hasCartonesTableRows = true) {
    const c = cartonObj || {};
    const rawEstado = String(c.estado || c.status || '').trim().toLowerCase();
    const rawReason = String(c.liquidation_reason || c.motivo || '').trim().toLowerCase();
    const rawRisk = String(c.risk || '').trim().toLowerCase();
    const cartonIdStr = c.id ? String(c.id).trim().toLowerCase() : (c.carton_id ? String(c.carton_id).trim().toLowerCase() : '');

    const isExplicitLoss = (
      rawEstado === 'liquidado_perdida' ||
      rawEstado === 'liquidado_mora' ||
      rawEstado === 'castigado' ||
      rawEstado === 'blacklisted' ||
      rawEstado === 'lista_negra' ||
      rawEstado === 'lista negra' ||
      rawEstado.includes('perdida') ||
      rawEstado.includes('negra') ||
      rawReason.includes('perdida') ||
      rawReason.includes('lista negra') ||
      (rawEstado.includes('liquidado') && rawReason.includes('mora'))
    );
    const matchesBlacklistByCartonId = Boolean(
      cartonIdStr &&
      Array.isArray(listaNegraRows) &&
      listaNegraRows.some(ln => ln && String(ln.carton_id || '').trim().toLowerCase() === cartonIdStr)
    );
    const isActiveOperable = rawEstado === 'activo' || rawEstado === 'activo_por_renovacion' || rawEstado === 'activo por renovacion';
    const isSyntheticBlacklist = !hasCartonesTableRows && (
      rawRisk === 'lista negra' ||
      rawRisk === 'rojo' ||
      (Array.isArray(listaNegraRows) && listaNegraRows.length > 0)
    );

    if (isExplicitLoss || (matchesBlacklistByCartonId && !isActiveOperable) || isSyntheticBlacklist) {
      return {
        key: 'perdida',
        label: 'Liquidado por pérdida',
        icon: '⛔',
        bg: '#fef2f2',
        color: '#b91c1c',
        border: '#f87171'
      };
    }

    const isRenovado = (
      rawEstado === 'renovado' ||
      rawEstado === 'liquidado_renovacion' ||
      rawEstado === 'liquidado_por_renovacion' ||
      (rawEstado.includes('renov') && !rawEstado.startsWith('activo')) ||
      (rawEstado.includes('liquid') && rawReason.includes('renov'))
    );
    if (isRenovado) {
      return {
        key: 'renovado',
        label: 'Renovado',
        icon: '🔄',
        bg: '#eff6ff',
        color: '#1d4ed8',
        border: '#60a5fa'
      };
    }

    const totalDebtNum = Number(c.total_debt ?? c.totalDebt ?? 0);
    const outstandingNum = Number(c.outstanding ?? 1);
    const isLiquidado = (
      rawEstado.includes('liquidado') ||
      rawEstado === 'pagado' ||
      rawEstado === 'cerrado' ||
      rawEstado === 'finalizado' ||
      rawEstado === 'paz_y_salvo' ||
      Boolean(c.isFullyPaid) ||
      (totalDebtNum > 0 && !isNaN(outstandingNum) && outstandingNum <= 0)
    );
    if (isLiquidado) {
      return {
        key: 'liquidado',
        label: 'Liquidado',
        icon: '✅',
        bg: '#f0fdfa',
        color: '#0f766e',
        border: '#2dd4bf'
      };
    }

    let isVencidoPorPlazo = false;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.calculateCartonVencimiento === 'function') {
        isVencidoPorPlazo = Boolean(window.BulaPayDB.calculateCartonVencimiento(c, dailyStatus).isOverdue);
      }
    } catch (_) {}

    const hasOverdueSlots = Array.isArray(dailyStatus) && dailyStatus.some(s => s && s.isOverdue);
    const isExplicitMora = (
      rawEstado === 'vencido' ||
      rawEstado === 'en mora' ||
      rawEstado === 'mora' ||
      rawEstado === 'atrasado' ||
      rawEstado === 'demorado'
    );
    if (isExplicitMora || isVencidoPorPlazo || hasOverdueSlots) {
      return {
        key: 'mora',
        label: 'En mora',
        icon: '⚠️',
        bg: '#fffbeb',
        color: '#b45309',
        border: '#fbbf24'
      };
    }

    return {
      key: 'al_dia',
      label: 'Al día',
      icon: '🟢',
      bg: '#ecfdf5',
      color: '#047857',
      border: '#34d399'
    };
  },

  applyStatusBadgeStyle(btnEl, statusMeta) {
    if (!btnEl || !statusMeta) return;
    btnEl.disabled = true;
    btnEl.setAttribute('aria-disabled', 'true');
    btnEl.setAttribute('aria-readonly', 'true');
    btnEl.textContent = `${statusMeta.icon} ${statusMeta.label}`;
    btnEl.style.display = 'inline-flex';
    btnEl.style.alignItems = 'center';
    btnEl.style.gap = '0.3rem';
    btnEl.style.padding = '0.22rem 0.65rem';
    btnEl.style.borderRadius = '9999px';
    btnEl.style.fontSize = '0.72rem';
    btnEl.style.fontWeight = '700';
    btnEl.style.letterSpacing = '0.01em';
    btnEl.style.backgroundColor = statusMeta.bg;
    btnEl.style.color = statusMeta.color;
    btnEl.style.border = `1px solid ${statusMeta.border}`;
    btnEl.style.pointerEvents = 'none';
    btnEl.style.cursor = 'default';
    btnEl.style.userSelect = 'none';
    btnEl.style.whiteSpace = 'nowrap';
    btnEl.style.opacity = '1';
  },

  async fetchCustomerCartonesAndBlacklist(cedula) {
    const cedStr = String(cedula || '').trim();
    let cartonesRows = [];
    let listaNegraRows = [];
    if (!cedStr || !window.BulaPayDB || typeof window.BulaPayDB.initSupabase !== 'function') {
      return { cartonesRows, listaNegraRows };
    }
    try {
      const supabase = await window.BulaPayDB.initSupabase();
      const [cartRes, lnRes] = await Promise.all([
        supabase.from('cartones').select('*').eq('cliente_id', cedStr).order('created_at', { ascending: false }),
        supabase.from('lista_negra').select('*').or(`cliente_id.eq.${cedStr},cedula.eq.${cedStr}`)
      ]);
      if (cartRes && !cartRes.error && Array.isArray(cartRes.data)) {
        cartonesRows = cartRes.data;
      }
      if (lnRes && !lnRes.error && Array.isArray(lnRes.data)) {
        listaNegraRows = lnRes.data;
      }
    } catch (e) {
      console.warn('Aviso al consultar cartones/lista_negra del cliente:', e);
    }
    return { cartonesRows, listaNegraRows };
  },

  isRealPaidPayment(p) {
    if (!p) return false;
    const amt = Math.round(Number(p.amount) || 0);
    if (amt <= 0) return false;

    const pId = String(p.id || '').trim().toLowerCase();
    const rawStatus = String(p.status || '').trim().toLowerCase();
    const pType = String(p.payment_type || p.tipo_pago || '').trim().toLowerCase();
    const instNum = Number(p.installmentNumber);

    // Excluir registros sintéticos de liquidación por mora/pérdida o renovación
    if (
      pId.startsWith('pay_liq_') ||
      pId.startsWith('pay_renov_') ||
      instNum === 999
    ) {
      return false;
    }
    if (
      pType.includes('renov') ||
      pType.includes('mora') ||
      pType.includes('perdida') ||
      pType.includes('lista_negra')
    ) {
      return false;
    }
    if (
      rawStatus === '' ||
      rawStatus === 'pendiente' ||
      rawStatus === 'no pago' ||
      rawStatus.includes('cancel') ||
      rawStatus.includes('rechaz') ||
      rawStatus.includes('liquidado_mora') ||
      rawStatus.includes('liquidado_perdida') ||
      rawStatus.includes('liquidado_por_renovacion') ||
      rawStatus.includes('liquidado_renovacion') ||
      rawStatus.includes('mora') ||
      rawStatus.includes('perdida') ||
      rawStatus.includes('castig')
    ) {
      return false;
    }
    if (
      (p.liquidado === true || p.liquidado === 'true') &&
      rawStatus !== 'pagado' &&
      rawStatus !== 'abonado' &&
      rawStatus !== 'completo'
    ) {
      return false;
    }

    const isExplicitlyPaid = (
      rawStatus === 'pagado' ||
      rawStatus === 'abonado' ||
      rawStatus === 'completo' ||
      rawStatus.includes('pagado') ||
      rawStatus.includes('abonado') ||
      rawStatus.includes('masivo') ||
      rawStatus.includes('parcial')
    );

    // Placeholders iniciales (pay_init_/pend_) solo cuentan si fueron explícitamente marcados como pagados/abonados
    if ((pId.startsWith('pay_init_') || pId.startsWith('pend_')) && !isExplicitlyPaid) {
      return false;
    }

    return isExplicitlyPaid;
  },

  filterPaymentsForCarton(cartonObj, allPayments) {
    const cartonIdStr = cartonObj && (cartonObj.id || cartonObj.carton_id)
      ? String(cartonObj.carton_id || cartonObj.id).trim().toLowerCase()
      : '';
    const cartonNumStr = cartonObj && (cartonObj.numero_carton || cartonObj.numeroCarton)
      ? String(cartonObj.numero_carton || cartonObj.numeroCarton).trim()
      : '';
    const cartonTime = cartonObj && (cartonObj.fecha_apertura || cartonObj.fecha_inicio || cartonObj.created_at)
      ? new Date(cartonObj.fecha_apertura || cartonObj.fecha_inicio || cartonObj.created_at).getTime()
      : 0;
    const closeTime = cartonObj && (cartonObj.fecha_cierre || cartonObj.fecha_liquidacion)
      ? new Date(cartonObj.fecha_cierre || cartonObj.fecha_liquidacion).getTime()
      : 0;

    return (Array.isArray(allPayments) ? allPayments : []).filter(p => {
      if (!p) return false;
      const pCartonId = String(p.carton_id || p.cartonId || p.credit_id || '').trim().toLowerCase();
      const pNumStr = p.numero_carton || p.numeroCarton ? String(p.numero_carton || p.numeroCarton).trim() : '';

      if (cartonIdStr && pCartonId) {
        return pCartonId === cartonIdStr;
      }
      if (cartonNumStr && pNumStr) {
        return pNumStr === cartonNumStr;
      }
      if (cartonIdStr && !pCartonId) {
        if (cartonTime > 0) {
          const pTime = p.created_at
            ? new Date(p.created_at).getTime()
            : (p.date ? new Date(`${p.date}T00:00:00`).getTime() : 0);
          if (pTime > 0 && pTime < cartonTime - 2000) return false;
          if (closeTime > 0 && pTime > closeTime + 60000) return false;
          return true;
        }
        return false;
      }
      return true;
    });
  },

  computeCartonFinancials(cartonObj, clientFallback, cartonPayments, isCommerceClient, statusKey, dailyStatus = []) {
    const c = cartonObj || {};
    const fb = clientFallback || {};
    const interestRate = isCommerceClient ? 0 : 20;

    const rawMontoPrestado = Number(c.monto_prestado ?? c.amount ?? 0);
    const rawTotalDebt = Number(
      c.total_debt ??
      c.totalDebt ??
      (rawMontoPrestado > 0 ? Math.round(rawMontoPrestado * (1 + interestRate / 100)) : 0) ??
      fb.totalDebt ??
      0
    );
    const totalAPagar = Math.max(0, Math.round(rawTotalDebt || Number(fb.totalDebt) || 0));
    const capitalPrestado = Math.max(
      0,
      Math.round(rawMontoPrestado > 0 ? rawMontoPrestado : (totalAPagar > 0 ? totalAPagar / (1 + interestRate / 100) : 0))
    );

    const installmentsCount = Math.max(1, Number(c.installments_count || c.installmentsCount || fb.installmentsCount || 30));
    const installmentAmount = Math.max(
      0,
      Math.round(Number(c.installment_amount || c.installmentAmount || fb.installmentAmount || (totalAPagar > 0 ? totalAPagar / installmentsCount : 0)))
    );

    const realPaidPayments = (Array.isArray(cartonPayments) ? cartonPayments : []).filter(p => this.isRealPaidPayment(p));
    const paidFromPayments = realPaidPayments.reduce((sum, p) => sum + Math.round(Number(p.amount) || 0), 0);
    const paidSlotsCount = Array.isArray(dailyStatus) ? dailyStatus.filter(s => s && s.hasPaid).length : 0;
    const paidFromSlots = paidSlotsCount > 0 && installmentAmount > 0 ? Math.round(paidSlotsCount * installmentAmount) : 0;

    const hasExplicitOutstanding =
      (c.outstanding !== undefined && c.outstanding !== null && !isNaN(Number(c.outstanding))) ||
      (c.saldo_pendiente !== undefined && c.saldo_pendiente !== null && !isNaN(Number(c.saldo_pendiente)));
    const rawOutstanding = hasExplicitOutstanding
      ? Math.max(0, Math.round(Number(c.outstanding ?? c.saldo_pendiente ?? 0)))
      : (fb.outstanding !== undefined && fb.outstanding !== null && !isNaN(Number(fb.outstanding))
          ? Math.max(0, Math.round(Number(fb.outstanding)))
          : Math.max(0, totalAPagar - Math.max(paidFromPayments, paidFromSlots)));

    // Cálculo real y consistente:
    // 1. TOTAL ABONADO = suma real de las cuotas/pagos pagados del cartón.
    // 2. SALDO PENDIENTE = TOTAL A PAGAR - TOTAL ABONADO (salvo cartón renovado cerrado en $0).
    // 3. Progreso de Amortización = (totalAbonado / totalAPagar) * 100.
    let totalAbonado = 0;

    if (paidFromPayments > 0) {
      totalAbonado = totalAPagar > 0 ? Math.min(totalAPagar, paidFromPayments) : paidFromPayments;
    } else if (paidFromSlots > 0) {
      totalAbonado = totalAPagar > 0 ? Math.min(totalAPagar, paidFromSlots) : paidFromSlots;
    } else if (statusKey === 'liquidado') {
      totalAbonado = Math.max(0, totalAPagar - rawOutstanding);
    } else if (rawOutstanding > 0 && rawOutstanding <= totalAPagar) {
      totalAbonado = Math.max(0, totalAPagar - rawOutstanding);
    } else {
      totalAbonado = 0;
    }

    const saldoPendiente = (statusKey === 'renovado' && rawOutstanding === 0)
      ? 0
      : Math.max(0, totalAPagar - totalAbonado);

    const progressPercent = totalAPagar > 0
      ? Math.min(100, Math.max(0, Math.round((totalAbonado / totalAPagar) * 100)))
      : 0;

    return {
      capitalPrestado,
      totalAPagar,
      totalAbonado,
      saldoPendiente,
      progressPercent,
      installmentsCount,
      installmentAmount,
      realPaidPayments
    };
  },

  getCartonPriorityRank(statusKey) {
    switch (statusKey) {
      case 'mora': return 0;      // 1. En mora (prioridad máxima entre activos)
      case 'al_dia': return 1;    // 1. Activos al día
      case 'perdida': return 2;   // 2. Liquidado por pérdida (deuda real / alerta roja)
      case 'renovado': return 3;  // 3. Renovados
      case 'liquidado': return 4; // 4. Liquidados (pagados al 100% en $0)
      default: return 5;
    }
  },

  sortCartonesByPriority(client, cartonesRows, allPayments, listaNegraRows, isCommerceClient) {
    const rows = Array.isArray(cartonesRows) ? cartonesRows.filter(Boolean) : [];
    const entries = rows.map((carton) => {
      const cInstallments = Number(carton.installments_count || carton.installmentsCount || client.installmentsCount || 30);
      const cInstallmentAmt = Number(carton.installment_amount || carton.installmentAmount || client.installmentAmount || 0);
      const enriched = {
        ...client,
        ...carton,
        carton_id: carton.id || client.carton_id,
        estado: carton.estado || carton.status,
        status: carton.status || carton.estado,
        installmentsCount: cInstallments,
        installmentAmount: cInstallmentAmt
      };
      const cartonPayments = this.filterPaymentsForCarton(enriched, allPayments);
      let dailyStatus = [];
      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.getDailyPaymentStatus === 'function') {
          dailyStatus = window.BulaPayDB.getDailyPaymentStatus(enriched, cartonPayments);
        }
      } catch (_) {}
      const statusMeta = this.getCartonStatusMeta(enriched, dailyStatus, listaNegraRows, true);
      const fin = this.computeCartonFinancials(enriched, client, cartonPayments, isCommerceClient, statusMeta.key, dailyStatus);
      const openTime = new Date(carton.fecha_apertura || carton.created_at || carton.updated_at || 0).getTime() || 0;

      return {
        raw: carton,
        enriched,
        cartonPayments,
        dailyStatus,
        statusMeta,
        fin,
        priorityRank: this.getCartonPriorityRank(statusMeta.key),
        hasBalance: fin.saldoPendiente > 0 ? 1 : 0,
        openTime
      };
    });

    entries.sort((a, b) => {
      // 1. Prioridad de estado: Activos / En Mora -> Liquidado por pérdida -> Renovado -> Liquidado ($0)
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      // 2. Desempate dentro del mismo estado: primero el que tenga saldo pendiente > 0
      if (a.hasBalance !== b.hasBalance) return b.hasBalance - a.hasBalance;
      // 3. Desempate final: más reciente primero
      return b.openTime - a.openTime;
    });

    return entries;
  },

  bindEvents() {
    if (this.filterZone) {
      this.filterZone.addEventListener('change', async (e) => {
        this.activeFilter = e.target.value;
        await this.renderAgentsDirectory();
      });
    }

    if (this.searchForm) {
      this.searchForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const docNumber = this.inputDocNumber ? this.inputDocNumber.value.trim() : '';
        if (docNumber) {
          // 1. Cargar la consulta de cuenta de forma prioritaria e inmediata
          const loadPromise = this.loadClientStatement(docNumber);

          // 2. Verificar y mostrar anuncio de forma independiente sin congelar la búsqueda
          try {
            if (window.adsModule && typeof window.adsModule.checkAndShowAd === 'function') {
              window.adsModule.checkAndShowAd('client_search');
            }
          } catch(errAds) {
            console.warn("Anuncio omitido de forma segura:", errAds);
          }

          await loadPromise;
        }
      });
    }
  },

  async loadClientStatement(cedula) {
    try {
      // Disparar la verificación de anuncio publicitario para clientes
      try {
        if (window.adsModule && typeof window.adsModule.checkAndShowAd === 'function') {
          window.adsModule.checkAndShowAd('client_search');
        }
      } catch(adErr) {
        console.warn("Fallo al verificar anuncio en loadClientStatement:", adErr);
      }

      const [client, payments, extraMeta] = await Promise.all([
        window.BulaPayDB.getGlobalClientByCedula(cedula),
        window.BulaPayDB.getGlobalPaymentsByClient(cedula),
        this.fetchCustomerCartonesAndBlacklist(cedula)
      ]);
      if (!client) {
        alert('❌ Cliente no registrado en el sistema BulaPay.');
        this._clearStatementViews();
        return;
      }

      const { cartonesRows, listaNegraRows } = extraMeta || { cartonesRows: [], listaNegraRows: [] };
      const isCommerceClient = !!client.product_name || client.city === 'Comercio';

      // Ordenar todos los cartones del cliente por prioridad de estado y seleccionar ÚNICAMENTE el principal:
      // 1. Activos / En Mora -> 2. Liquidado por pérdida -> 3. Renovado -> 4. Liquidado ($0)
      const sortedEntries = this.sortCartonesByPriority(client, cartonesRows, payments, listaNegraRows, isCommerceClient);
      const primaryEntry = sortedEntries.length > 0 ? sortedEntries[0] : null;

      const primaryCartonRow = primaryEntry ? primaryEntry.raw : null;
      const primaryCartonObj = primaryEntry ? primaryEntry.enriched : client;
      const primaryPayments = primaryEntry ? primaryEntry.cartonPayments : this.filterPaymentsForCarton(client, payments);

      // Actualizar Resumen en el DOM con capitalización en JavaScript
      if (this.custName) {
        this.custName.textContent = client.name
          .split(' ')
          .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(' ');
      }
      
      let assignedEntityLabel = 'No Asignado';

      if (isCommerceClient) {
        // Obtener el nombre del comercio (desde el supervisor_id)
        if (client.supervisor_id) {
          try {
            const commerceUser = await window.BulaPayDB.getUserByUsername(client.supervisor_id);
            if (commerceUser) {
              assignedEntityLabel = commerceUser.company || commerceUser.name;
            }
          } catch (dbErr) {
            console.warn("Fallo al obtener nombre del comercio:", dbErr);
          }
        }
      } else {
        // Obtener el nombre del agente de cobro
        const effectiveRouteId = primaryCartonObj.route_id || primaryCartonObj.routeId || client.routeId;
        if (effectiveRouteId) {
          try {
            const clientRoute = await window.BulaPayDB.getGlobalRouteById(effectiveRouteId);
            if (clientRoute && clientRoute.agentName) {
              assignedEntityLabel = clientRoute.agentName;
            }
          } catch (dbErr) {
            console.warn("Fallo al obtener ruta del agente:", dbErr);
          }
        }
        
        // Si no se encuentra por ruta pero tiene agent_id
        const effectiveAgentId = primaryCartonObj.agent_id || client.agent_id;
        if (assignedEntityLabel === 'No Asignado' && effectiveAgentId) {
          try {
            const agentUser = await window.BulaPayDB.getUserByUsername(effectiveAgentId);
            if (agentUser) {
              assignedEntityLabel = agentUser.name;
            }
          } catch (dbErr) {
            console.warn("Fallo al obtener usuario del agente:", dbErr);
          }
        }
      }
      
      if (this.custMeta) {
        const productLabel = client.product_name ? client.product_name : 'Préstamo Estándar';
        const entityPrefix = isCommerceClient ? 'Comercio' : 'Agente';
        this.custMeta.textContent = `Cédula: ${client.cedula} | ${productLabel} | ${entityPrefix}: ${assignedEntityLabel}`;
      }

      // Obtener calendario real de cuotas del cartón principal desde BD (fuente única de verdad)
      let dailyStatus = primaryEntry ? primaryEntry.dailyStatus : [];
      if (!primaryEntry) {
        try {
          if (window.BulaPayDB && typeof window.BulaPayDB.getDailyPaymentStatus === 'function') {
            dailyStatus = window.BulaPayDB.getDailyPaymentStatus(primaryCartonObj, primaryPayments);
          }
        } catch (e) {
          console.error("Error al calcular calendario de cuotas en loadClientStatement:", e);
        }
      }

      // Estado real y cifras financieras reales del cartón principal (Solo Lectura)
      const primaryStatusMeta = primaryEntry
        ? primaryEntry.statusMeta
        : this.getCartonStatusMeta(primaryCartonObj, dailyStatus, listaNegraRows, false);
      const primaryFin = primaryEntry
        ? primaryEntry.fin
        : this.computeCartonFinancials(primaryCartonObj, client, primaryPayments, isCommerceClient, primaryStatusMeta.key, dailyStatus);

      if (this.custCapitalPrestado) this.custCapitalPrestado.textContent = `$${primaryFin.capitalPrestado.toLocaleString('es-CO')}`;
      if (this.custTotalPagar) this.custTotalPagar.textContent = `$${primaryFin.totalAPagar.toLocaleString('es-CO')}`;
      if (this.custTotalAbonado) this.custTotalAbonado.textContent = `$${primaryFin.totalAbonado.toLocaleString('es-CO')}`;
      if (this.custSaldoPendiente) this.custSaldoPendiente.textContent = `$${primaryFin.saldoPendiente.toLocaleString('es-CO')}`;

      // Renderizar la ÚNICA cuadrícula compacta de 5 columnas sincronizada con la BD (Solo Lectura)
      const gridStats = this.renderLedgerGrid(
        primaryCartonObj,
        primaryFin.realPaidPayments,
        primaryFin.totalAbonado,
        dailyStatus,
        primaryStatusMeta.key
      ) || { paidSlots: 0, totalSlots: primaryFin.installmentsCount || 30 };

      // Renderizar barra segmentada de progreso + conteo exacto (ej. "33% (10 de 30 cuotas pagadas)")
      const progressPercentEl = document.getElementById('cust-progress-percent');
      const progressSubtextEl = this.custProgressSubtext || document.getElementById('cust-progress-subtext');
      const progressSegEl = this.custProgressSegments || document.getElementById('cust-progress-segments');
      if (progressPercentEl) progressPercentEl.textContent = `${primaryFin.progressPercent}%`;
      if (progressSubtextEl) {
        progressSubtextEl.textContent = `(${gridStats.paidSlots} de ${gridStats.totalSlots} cuotas pagadas)`;
      }
      if (progressSegEl) {
        const totalSegs = 20;
        const filledSegs = Math.min(totalSegs, Math.max(0, Math.round((primaryFin.progressPercent / 100) * totalSegs)));
        let segsHtml = '';
        for (let s = 0; s < totalSegs; s++) {
          segsHtml += `<span class="cust-progress-seg${s < filledSegs ? ' filled' : ''}"></span>`;
        }
        progressSegEl.innerHTML = segsHtml;
      }

      const hdrBadge = this.custHeaderStatusBadge || document.getElementById('cust-header-status-badge');
      const eyebrowEl = this.custPrimaryEyebrow || document.getElementById('cust-primary-carton-eyebrow');
      const footerEl = this.custLedgerFooter || document.getElementById('cust-ledger-footer');
      const numSuffix = primaryCartonRow && primaryCartonRow.numero_carton ? ` • #${primaryCartonRow.numero_carton}` : '';
      if (hdrBadge) this.applyStatusBadgeStyle(hdrBadge, primaryStatusMeta);
      if (eyebrowEl) eyebrowEl.textContent = `CARTÓN DIGITAL${numSuffix}`;
      if (footerEl) {
        footerEl.textContent = `Control de pagos digital de ${gridStats.totalSlots} cuotas diarias. BulaPay Gestión de Cartera.`;
      }

      // Mostrar únicamente la tarjeta principal unificada y publicidad
      if (this.statementHeader) this.statementHeader.style.display = 'block';
      if (this.adTop) this.adTop.style.display = 'block';
      if (this.adBottom) this.adBottom.style.display = 'block';
    } catch (err) {
      console.error(err);
      alert('❌ Error al cargar el estado de cuenta del cliente.');
      this._clearStatementViews();
    }
  },

  buildFallbackDailySchedule(client, totalSlots, realPayments) {
    const rawDate = client.fecha_apertura || client.fecha_inicio || client.created_at;
    const baseDate = rawDate ? new Date(rawDate) : new Date();
    const startDate = isNaN(baseDate.getTime()) ? new Date() : new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    const today = new Date();
    const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const todayStr = `${todayZero.getFullYear()}-${String(todayZero.getMonth() + 1).padStart(2, '0')}-${String(todayZero.getDate()).padStart(2, '0')}`;

    const paidSet = new Set((realPayments || []).map(p => Number(p.installmentNumber)).filter(n => n > 0));
    const schedule = [];
    let count = 0;
    let offset = 1;
    while (count < totalSlots) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + offset);
      offset++;
      if (d.getDay() === 0) continue; // Saltar domingos
      const dayNumber = count + 1;
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const hasPaid = paidSet.has(dayNumber);
      schedule.push({
        dayNumber,
        dateStr,
        isToday: dateStr === todayStr,
        hasPaid,
        isOverdue: d < todayZero && !hasPaid,
        isFuture: d > todayZero
      });
      count++;
    }
    return schedule;
  },

  formatShortMonthDay(dateStr) {
    if (!dateStr) return '';
    const clean = String(dateStr).split('T')[0].trim();
    const parts = clean.split('-');
    if (parts.length === 3) {
      return `${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    }
    return clean;
  },

  renderLedgerGrid(client, payments, forcedTotalPaid = null, dailyStatus = [], statusKey = 'al_dia') {
    if (!this.ledgerGrid) return { paidSlots: 0, totalSlots: 0 };
    this.ledgerGrid.innerHTML = '';

    const totalSlots = Math.max(1, Number(client.installments_count || client.installmentsCount || 30));
    const fallbackTotalDebt = Number(client.total_debt || client.totalDebt || 0);
    const installmentAmount = Math.max(
      1,
      Math.round(Number(client.installment_amount || client.installmentAmount || (fallbackTotalDebt > 0 ? fallbackTotalDebt / totalSlots : 100000)))
    );

    // Filtrar estrictamente pagos reales del cartón
    const realPayments = (Array.isArray(payments) ? payments : []).filter(p => this.isRealPaidPayment(p));
    const totalPaid = (forcedTotalPaid !== null && forcedTotalPaid !== undefined && !isNaN(Number(forcedTotalPaid)))
      ? Math.max(0, Math.round(Number(forcedTotalPaid)))
      : realPayments.reduce((acc, curr) => acc + Math.round(Number(curr.amount) || 0), 0);

    // Usar exactamente el calendario diario de la BD (o fallback diario sin domingos)
    const schedule = (Array.isArray(dailyStatus) && dailyStatus.length > 0)
      ? dailyStatus
      : this.buildFallbackDailySchedule(client, totalSlots, realPayments);

    // Mapear pagos reales por número de cuota para mostrar fecha real
    const paymentBySlot = new Map();
    realPayments.forEach(p => {
      const n = Number(p.installmentNumber);
      if (n > 0 && !paymentBySlot.has(n)) paymentBySlot.set(n, p);
    });

    const paidByDailyCount = schedule.filter(s => s && s.hasPaid).length;
    const coveredByAmount = Math.floor(totalPaid / installmentAmount);
    let renderedPaidSlots = 0;

    schedule.forEach((slot, idx) => {
      const i = Number(slot.dayNumber || (idx + 1));
      const numPadded = String(i).padStart(2, '0');
      const slotCard = document.createElement('div');
      slotCard.className = 'ledger-slot-card';
      // Regla estricta: Bloquear interacción (Solo Lectura)
      slotCard.style.pointerEvents = 'none';

      const isPaidBySlot = Boolean(slot.hasPaid);
      const isPaidByAmount = paidByDailyCount === 0
        ? (totalPaid >= i * installmentAmount)
        : (coveredByAmount > paidByDailyCount && i <= coveredByAmount);
      const isPaid = isPaidBySlot || isPaidByAmount;

      const isPartiallyPaid = !isPaid && (
        (paidByDailyCount === 0 && totalPaid > (i - 1) * installmentAmount) ||
        (paidByDailyCount > 0 && i === Math.max(paidByDailyCount, coveredByAmount) + 1 && (totalPaid % installmentAmount) > 0 && totalPaid > Math.max(paidByDailyCount, coveredByAmount) * installmentAmount)
      );

      if (isPaid) {
        renderedPaidSlots++;
        const payment = paymentBySlot.get(i) || realPayments[0] || null;
        const isMigratedSlot = Boolean(slot.isMigrated || (payment && window.BulaPayDB?.isMigratedPayment?.(payment)));
        const paidDateShort = this.formatShortMonthDay((payment && payment.date) || slot.dateStr || '');
        const paidAmtDisplay = payment && Number(payment.amount) > 0 && Number(payment.amount) <= installmentAmount
          ? Math.round(Number(payment.amount))
          : installmentAmount;
        slotCard.classList.add('paid');
        slotCard.innerHTML = `
          <span class="slot-top">${numPadded}<span class="slot-mark">${isMigratedSlot ? '📦' : '✓'}</span></span>
          <span class="slot-amt">$${Number(paidAmtDisplay).toLocaleString('es-CO')}</span>
          <span class="slot-dt">${isMigratedSlot ? '[Pago Migrado]' : paidDateShort}</span>
        `;
      } else if (isPartiallyPaid) {
        const abonoAmount = totalPaid - ((i - 1) * installmentAmount);
        const payment = paymentBySlot.get(i) || realPayments[0] || null;
        const paidDateShort = this.formatShortMonthDay((payment && payment.date) || slot.dateStr || '');
        slotCard.classList.add('partially-paid');
        slotCard.innerHTML = `
          <span class="slot-top">${numPadded}<span class="slot-mark">⏳</span></span>
          <span class="slot-amt">$${Number(abonoAmount).toLocaleString('es-CO')}</span>
          <span class="slot-dt">${paidDateShort}</span>
        `;
      } else if (slot.isOverdue) {
        const dueDateShort = this.formatShortMonthDay(slot.dateStr || '');
        const overdueMark = statusKey === 'perdida' ? '✕' : '!';
        slotCard.classList.add('nopago');
        slotCard.innerHTML = `
          <span class="slot-top">${numPadded}<span class="slot-mark">${overdueMark}</span></span>
          <span class="slot-amt">$${Number(installmentAmount).toLocaleString('es-CO')}</span>
          <span class="slot-dt">${dueDateShort}</span>
        `;
      } else {
        const dueDateShort = this.formatShortMonthDay(slot.dateStr || '');
        slotCard.innerHTML = `
          <span class="slot-top">${numPadded}</span>
          <span class="slot-amt">$${Number(installmentAmount).toLocaleString('es-CO')}</span>
          <span class="slot-dt">${dueDateShort}</span>
        `;
      }

      this.ledgerGrid.appendChild(slotCard);
    });

    return { paidSlots: renderedPaidSlots, totalSlots: schedule.length };
  },

  async renderAgentsDirectory() {
    if (!this.agentsDirGrid) return;
    this.agentsDirGrid.innerHTML = '';

    try {
      // Filtrar gestores de cartera y supervisores
      const allUsers = await window.BulaPayDB.getUsers();
      let managers = allUsers.filter(u => u.role === 'Usuario Supervisor' || u.role === 'Comercio Independiente' || u.role === 'supervisor' || u.role === 'Administrador de Rutas' || u.role === 'Otros (Comercios, Compraventas, Mercados)' || u.role === 'Agente Independiente');

      // Aplicar Filtro de Zona/Ciudad
      if (this.activeFilter !== 'Todos') {
        managers = managers.filter(m => m.city === this.activeFilter);
      }

      if (managers.length === 0) {
        this.agentsDirGrid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 2rem;">No hay gestores o empresas registrados en esta zona.</div>`;
        return;
      }

      managers.forEach(mgr => {
        const card = document.createElement('div');
        card.className = 'agent-dir-card';

        const displayName = mgr.company || mgr.name;
        const contactPhone = mgr.phone || '+573151234567';

        card.innerHTML = `
          <div>
            <div class="agent-dir-header">
              <div class="agent-dir-avatar" style="background-color: var(--primary); color: white; display: flex; align-items: center; justify-content: center; font-weight: bold; border-radius: 50%; width: 40px; height: 40px;">
                ${displayName.charAt(0)}
              </div>
              <div class="agent-dir-info" style="margin-left: 0.75rem;">
                <h4 style="font-size: 0.95rem; margin-bottom: 0.2rem; color: white;">${displayName}</h4>
                <p style="font-size: 0.75rem; color: var(--text-secondary);">📍 ${mgr.city} (${mgr.zone || 'General'})</p>
              </div>
            </div>
            <p style="font-size: 0.8rem; color: var(--text-secondary); margin-top: 0.75rem; line-height: 1.4;">
              Asesor: <strong>${mgr.name}</strong><br>
              Contacto oficial autorizado para gestiones de cobro, créditos y soporte.
            </p>
          </div>
          <div class="agent-contact-actions" style="margin-top: 1rem; display: flex; gap: 0.5rem;">
            <a href="tel:${contactPhone}" class="btn-contact-small btn-contact-call" style="flex: 1; text-align: center; font-size: 0.75rem; padding: 0.4rem; background-color: var(--bg-secondary); border: 1px solid var(--border-color); color: white; border-radius: 6px; text-decoration: none;">📞 Llamar</a>
            <a href="https://wa.me/${contactPhone.replace(/[\s+]/g, '')}?text=Hola%20${encodeURIComponent(mgr.name)},%20soy%20cliente%20de%20BulaPay%20y%20deseo%20comunicarme%20con%20ustedes." 
               target="_blank" class="btn-contact-small btn-contact-whatsapp" style="flex: 1; text-align: center; font-size: 0.75rem; padding: 0.4rem; background-color: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: var(--color-verde); border-radius: 6px; text-decoration: none;">💬 WhatsApp</a>
          </div>
        `;

        this.agentsDirGrid.appendChild(card);
      });
    } catch (err) {
      console.error(err);
      this.agentsDirGrid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: var(--color-rojo); padding: 2rem;">Error al cargar directorio de gestores.</div>`;
    }
  }
};

window.customerModule = customerModule;
