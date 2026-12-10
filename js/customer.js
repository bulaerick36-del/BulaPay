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
    this.custLedgerTitle = document.getElementById('cust-ledger-title');
    this.extraCartonesContainer = document.getElementById('customer-extra-cartones-container');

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
    if (this.extraCartonesContainer) {
      this.extraCartonesContainer.innerHTML = '';
      this.extraCartonesContainer.style.display = 'none';
    }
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
    const isActiveOperable = rawEstado === 'activo' || rawEstado === 'activo_por_renovacion';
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
    btnEl.style.gap = '0.35rem';
    btnEl.style.padding = '0.3rem 0.75rem';
    btnEl.style.borderRadius = '9999px';
    btnEl.style.fontSize = '0.78rem';
    btnEl.style.fontWeight = '800';
    btnEl.style.letterSpacing = '0.02em';
    btnEl.style.backgroundColor = statusMeta.bg;
    btnEl.style.color = statusMeta.color;
    btnEl.style.border = `1.5px solid ${statusMeta.border}`;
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

    // Excluir placeholders iniciales (pay_init_/pend_), no pago, pendientes, cancelados, rechazados
    // y registros sintéticos de liquidación por mora/pérdida o renovación.
    if (
      pId.startsWith('pay_init_') ||
      pId.startsWith('pend_') ||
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

    return (
      rawStatus === 'pagado' ||
      rawStatus === 'abonado' ||
      rawStatus === 'completo' ||
      rawStatus.includes('pagado') ||
      rawStatus.includes('abonado') ||
      rawStatus.includes('masivo') ||
      rawStatus.includes('parcial')
    );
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

  computeCartonFinancials(cartonObj, clientFallback, cartonPayments, isCommerceClient, statusKey) {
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

    const realPaidPayments = (Array.isArray(cartonPayments) ? cartonPayments : []).filter(p => this.isRealPaidPayment(p));
    const paidFromPayments = realPaidPayments.reduce((sum, p) => sum + Math.round(Number(p.amount) || 0), 0);

    const hasExplicitOutstanding =
      (c.outstanding !== undefined && c.outstanding !== null && !isNaN(Number(c.outstanding))) ||
      (c.saldo_pendiente !== undefined && c.saldo_pendiente !== null && !isNaN(Number(c.saldo_pendiente)));
    const rawOutstanding = hasExplicitOutstanding
      ? Math.max(0, Math.round(Number(c.outstanding ?? c.saldo_pendiente ?? 0)))
      : (fb.outstanding !== undefined && fb.outstanding !== null && !isNaN(Number(fb.outstanding))
          ? Math.max(0, Math.round(Number(fb.outstanding)))
          : Math.max(0, totalAPagar - paidFromPayments));

    // Regla global y genérica para Total Abonado:
    // Priorizar siempre pagos/cuotas realmente pagados; jamás sumar cuotas pendientes, no pago o castigos por pérdida.
    let totalAbonado = 0;
    let saldoPendiente = rawOutstanding;

    if (statusKey === 'perdida') {
      if (realPaidPayments.length > 0) {
        totalAbonado = totalAPagar > 0 ? Math.min(totalAPagar, paidFromPayments) : paidFromPayments;
      } else if (rawOutstanding > 0 && rawOutstanding <= totalAPagar) {
        totalAbonado = Math.max(0, totalAPagar - rawOutstanding);
      } else {
        totalAbonado = 0;
      }
      saldoPendiente = rawOutstanding > 0 ? rawOutstanding : Math.max(0, totalAPagar - totalAbonado);
    } else if (statusKey === 'liquidado') {
      const diffPaid = Math.max(0, totalAPagar - rawOutstanding);
      totalAbonado = realPaidPayments.length > 0
        ? (totalAPagar > 0 ? Math.min(totalAPagar, Math.max(paidFromPayments, diffPaid)) : paidFromPayments)
        : diffPaid;
      saldoPendiente = Math.max(0, totalAPagar - totalAbonado);
    } else if (statusKey === 'renovado') {
      if (realPaidPayments.length > 0) {
        totalAbonado = totalAPagar > 0 ? Math.min(totalAPagar, paidFromPayments) : paidFromPayments;
      } else if (rawOutstanding > 0 && rawOutstanding <= totalAPagar) {
        totalAbonado = Math.max(0, totalAPagar - rawOutstanding);
      } else {
        totalAbonado = 0;
      }
      saldoPendiente = rawOutstanding;
    } else {
      if (realPaidPayments.length > 0) {
        totalAbonado = totalAPagar > 0 ? Math.min(totalAPagar, paidFromPayments) : paidFromPayments;
      } else if (totalAPagar > 0 && rawOutstanding <= totalAPagar) {
        totalAbonado = Math.max(0, totalAPagar - rawOutstanding);
      } else {
        totalAbonado = 0;
      }
      saldoPendiente = hasExplicitOutstanding ? rawOutstanding : Math.max(0, totalAPagar - totalAbonado);
    }

    const progressPercent = totalAPagar > 0
      ? Math.min(100, Math.max(0, Math.round((totalAbonado / totalAPagar) * 100)))
      : 0;

    return {
      capitalPrestado,
      totalAPagar,
      totalAbonado,
      saldoPendiente,
      progressPercent,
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
      const fin = this.computeCartonFinancials(enriched, client, cartonPayments, isCommerceClient, statusMeta.key);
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

  renderExtraCartones(extraEntries) {
    const container = this.extraCartonesContainer || document.getElementById('customer-extra-cartones-container');
    if (!container) return;
    container.innerHTML = '';

    const extraCartones = Array.isArray(extraEntries) ? extraEntries.filter(Boolean) : [];
    if (extraCartones.length === 0) {
      container.style.display = 'none';
      return;
    }

    const titleWrap = document.createElement('div');
    titleWrap.style.cssText = 'margin: 0.5rem 0 1rem 0; font-size: 0.85rem; font-weight: 800; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.05em;';
    titleWrap.textContent = `Historial de Otros Cartones (${extraCartones.length})`;
    container.appendChild(titleWrap);

    extraCartones.forEach((entry, idx) => {
      const carton = entry.raw;
      const cInstallments = Number(carton.installments_count || carton.installmentsCount || 30);
      const extraDailyStatus = entry.dailyStatus || [];
      const statusMeta = entry.statusMeta;
      const fin = entry.fin;
      const numLabel = carton.numero_carton ? `#${carton.numero_carton}` : `#${idx + 2}`;
      const openDateRaw = carton.fecha_apertura || carton.created_at;
      const openDateStr = openDateRaw ? String(openDateRaw).split('T')[0] : '';

      const card = document.createElement('div');
      card.className = 'card digital-ledger-container customer-extra-carton-card';
      card.style.marginBottom = '1.25rem';

      const headerRow = document.createElement('div');
      headerRow.style.cssText = 'display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem;';

      const leftHeader = document.createElement('div');
      const h3 = document.createElement('h3');
      h3.style.marginBottom = '0.15rem';
      h3.textContent = `🎴 Cartón ${numLabel}`;
      const sub = document.createElement('p');
      sub.style.cssText = 'color: var(--text-secondary); font-size: 0.78rem; margin: 0;';
      sub.textContent = openDateStr ? `Apertura: ${openDateStr} | ${cInstallments} cuotas` : `${cInstallments} cuotas`;
      leftHeader.appendChild(h3);
      leftHeader.appendChild(sub);

      const rightHeader = document.createElement('div');
      rightHeader.style.cssText = 'display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem;';
      const statusBtn = document.createElement('button');
      statusBtn.type = 'button';
      statusBtn.className = 'cust-carton-status-badge';
      this.applyStatusBadgeStyle(statusBtn, statusMeta);

      const roBadge = document.createElement('span');
      roBadge.className = 'read-only-badge';
      roBadge.style.cssText = 'background-color: rgba(79, 70, 229, 0.15); color: var(--accent); padding: 0.25rem 0.6rem; border-radius: 6px; font-size: 0.7rem; border: 1px solid rgba(79, 70, 229, 0.3); display: inline-flex; align-items: center; gap: 0.25rem; font-weight: 600; text-transform: uppercase;';
      roBadge.textContent = '🔒 Solo Lectura';

      rightHeader.appendChild(statusBtn);
      rightHeader.appendChild(roBadge);
      headerRow.appendChild(leftHeader);
      headerRow.appendChild(rightHeader);
      card.appendChild(headerRow);

      const summary = document.createElement('div');
      summary.className = 'customer-debt-summary';
      summary.innerHTML = `
        <div class="debt-item"><h5>Capital Prestado</h5><p>$${fin.capitalPrestado.toLocaleString('es-CO')}</p></div>
        <div class="debt-item"><h5>Total a Pagar</h5><p>$${fin.totalAPagar.toLocaleString('es-CO')}</p></div>
        <div class="debt-item"><h5>Total Abonado</h5><p style="color: var(--color-verde);">$${fin.totalAbonado.toLocaleString('es-CO')}</p></div>
        <div class="debt-item outstanding"><h5>Saldo Pendiente</h5><p>$${fin.saldoPendiente.toLocaleString('es-CO')}</p></div>
      `;
      card.appendChild(summary);

      const progressWrap = document.createElement('div');
      progressWrap.className = 'cust-progress-wrapper';
      progressWrap.innerHTML = `
        <div class="cust-progress-info">
          <span>Progreso de Amortización</span>
          <span style="font-weight: 700; color: var(--accent);">${fin.progressPercent}%</span>
        </div>
        <div class="cust-progress-bg">
          <div class="cust-progress-fill" style="width: ${fin.progressPercent}%;"></div>
        </div>
      `;
      card.appendChild(progressWrap);

      if (extraDailyStatus.length > 0 && window.BulaPayDB && typeof window.BulaPayDB.renderOverdueDaysList === 'function') {
        const daysWrap = document.createElement('div');
        daysWrap.style.cssText = 'display: flex; flex-direction: column; align-items: flex-start; gap: 0.5rem; margin-top: 1rem; border-top: 1px solid var(--border-color); padding-top: 1rem; width: 100%; pointer-events: none;';
        const lbl = document.createElement('span');
        lbl.style.cssText = 'font-size: 0.8rem; font-weight: 700; color: var(--text-primary);';
        lbl.textContent = 'Detalle de Cuotas (Solo Lectura):';
        const listBox = document.createElement('div');
        listBox.style.cssText = 'display: flex; flex-wrap: wrap; gap: 0.25rem; width: 100%;';
        daysWrap.appendChild(lbl);
        daysWrap.appendChild(listBox);
        card.appendChild(daysWrap);
        try {
          window.BulaPayDB.renderOverdueDaysList(listBox, extraDailyStatus);
        } catch (_) {}
      }

      container.appendChild(card);
    });

    container.style.display = 'block';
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

      // Ordenar todos los cartones del cliente por prioridad de estado:
      // 1. Activos / En Mora -> 2. Liquidado por pérdida -> 3. Renovado -> 4. Liquidado ($0)
      const sortedEntries = this.sortCartonesByPriority(client, cartonesRows, payments, listaNegraRows, isCommerceClient);
      const primaryEntry = sortedEntries.length > 0 ? sortedEntries[0] : null;
      const extraEntries = sortedEntries.length > 1 ? sortedEntries.slice(1) : [];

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
        const productLabel = client.product_name ? `Producto: ${client.product_name}` : 'Tipo: Préstamo Estándar';
        const entityPrefix = isCommerceClient ? 'Comercio' : 'Agente Asignado';
        this.custMeta.textContent = `Cédula: ${client.cedula} | ${productLabel} | ${entityPrefix}: ${assignedEntityLabel}`;
      }

      // Renderizar Días de Mora en Estado de Cuenta (usando los pagos del cartón principal priorizado)
      let dailyStatus = primaryEntry ? primaryEntry.dailyStatus : [];
      try {
        if (!primaryEntry) {
          dailyStatus = window.BulaPayDB.getDailyPaymentStatus(primaryCartonObj, primaryPayments);
        }
        const container = document.getElementById('customer-overdue-days-list');
        window.BulaPayDB.renderOverdueDaysList(container, dailyStatus);
      } catch (e) {
        console.error("Error al renderizar días de mora en loadClientStatement:", e);
      }

      // Estado real y cifras financieras reales del cartón principal (Solo Lectura)
      const primaryStatusMeta = primaryEntry
        ? primaryEntry.statusMeta
        : this.getCartonStatusMeta(primaryCartonObj, dailyStatus, listaNegraRows, false);
      const primaryFin = primaryEntry
        ? primaryEntry.fin
        : this.computeCartonFinancials(primaryCartonObj, client, primaryPayments, isCommerceClient, primaryStatusMeta.key);

      if (this.custCapitalPrestado) this.custCapitalPrestado.textContent = `$${primaryFin.capitalPrestado.toLocaleString('es-CO')}`;
      if (this.custTotalPagar) this.custTotalPagar.textContent = `$${primaryFin.totalAPagar.toLocaleString('es-CO')}`;
      if (this.custTotalAbonado) this.custTotalAbonado.textContent = `$${primaryFin.totalAbonado.toLocaleString('es-CO')}`;
      if (this.custSaldoPendiente) this.custSaldoPendiente.textContent = `$${primaryFin.saldoPendiente.toLocaleString('es-CO')}`;

      // Actualizar barra de progreso basada estrictamente en abonos reales del cartón
      const progressPercentEl = document.getElementById('cust-progress-percent');
      const progressFillEl = document.getElementById('cust-progress-fill');
      if (progressPercentEl) progressPercentEl.textContent = `${primaryFin.progressPercent}%`;
      if (progressFillEl) {
        setTimeout(() => {
          progressFillEl.style.width = `${Math.min(primaryFin.progressPercent, 100)}%`;
        }, 50);
      }

      // Renderizar cuadrícula de cuotas dentro de la misma tarjeta principal unificada (Solo Lectura)
      this.renderLedgerGrid(primaryCartonObj, primaryFin.realPaidPayments, primaryFin.totalAbonado);

      const hdrBadge = this.custHeaderStatusBadge || document.getElementById('cust-header-status-badge');
      const eyebrowEl = this.custPrimaryEyebrow || document.getElementById('cust-primary-carton-eyebrow');
      const ledgerTitleEl = this.custLedgerTitle || document.getElementById('cust-ledger-title');
      const numText = primaryCartonRow && primaryCartonRow.numero_carton ? ` #${primaryCartonRow.numero_carton}` : '';
      if (hdrBadge) this.applyStatusBadgeStyle(hdrBadge, primaryStatusMeta);
      if (eyebrowEl) eyebrowEl.textContent = `Cartón de Estado de Cuenta Digital${numText}`;
      if (ledgerTitleEl) ledgerTitleEl.textContent = `Control de Pagos${numText}`;

      // Renderizar cartones restantes en "Historial de Otros Cartones" (ya ordenados por prioridad)
      this.renderExtraCartones(extraEntries);

      // Mostrar la tarjeta principal unificada y publicidad
      if (this.statementHeader) this.statementHeader.style.display = 'block';
      if (this.adTop) this.adTop.style.display = 'block';
      if (this.adBottom) this.adBottom.style.display = 'block';
    } catch (err) {
      console.error(err);
      alert('❌ Error al cargar el estado de cuenta del cliente.');
      this._clearStatementViews();
    }
  },

  renderLedgerGrid(client, payments, forcedTotalPaid = null) {
    if (!this.ledgerGrid) return;
    this.ledgerGrid.innerHTML = '';

    const totalSlots = Math.max(1, Number(client.installments_count || client.installmentsCount || 30));
    const fallbackTotalDebt = Number(client.total_debt || client.totalDebt || 0);
    const installmentAmount = Math.max(
      1,
      Math.round(Number(client.installment_amount || client.installmentAmount || (fallbackTotalDebt > 0 ? fallbackTotalDebt / totalSlots : 100000)))
    );

    // Filtrar estrictamente pagos reales del cartón (nunca sumar pendientes, no pago ni liquidaciones por pérdida)
    const realPayments = (Array.isArray(payments) ? payments : []).filter(p => this.isRealPaidPayment(p));
    const totalPaid = (forcedTotalPaid !== null && forcedTotalPaid !== undefined && !isNaN(Number(forcedTotalPaid)))
      ? Math.max(0, Math.round(Number(forcedTotalPaid)))
      : realPayments.reduce((acc, curr) => acc + Math.round(Number(curr.amount) || 0), 0);

    // Ajustar fecha de creación del crédito para estimar los atrasos
    let creditDate = new Date(client.fecha_apertura || client.fecha_inicio || client.created_at || Date.now());
    if (realPayments.length > 0) {
      const validDates = realPayments
        .map(p => new Date(p.date || p.created_at).getTime())
        .filter(t => !isNaN(t) && t > 0);
      if (validDates.length > 0) {
        const earliestPayDate = new Date(Math.min(...validDates));
        if (earliestPayDate < creditDate) {
          creditDate = new Date(earliestPayDate.getTime() - (7 * 24 * 60 * 60 * 1000));
        }
      }
    }

    const today = new Date();
    const todayDateOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    for (let i = 1; i <= totalSlots; i++) {
      const slotCard = document.createElement('div');
      slotCard.className = 'ledger-slot-card';
      
      // Regla estricta: Bloquear interacción (Solo Lectura)
      slotCard.style.pointerEvents = 'none';

      // Calcular fecha de vencimiento (una cuota por semana)
      const dueDate = new Date(creditDate);
      dueDate.setDate(creditDate.getDate() + (i * 7));
      const dueDateOnly = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
      
      const isPaid = totalPaid >= i * installmentAmount;
      const isPartiallyPaid = !isPaid && totalPaid > (i - 1) * installmentAmount;
      
      if (isPaid) {
        const payment = realPayments.find(p => Number(p.installmentNumber) === i) || realPayments[0];
        slotCard.classList.add('paid');
        slotCard.style.backgroundColor = 'var(--color-verde-bg)';
        slotCard.style.borderColor = 'rgba(16, 185, 129, 0.4)';
        slotCard.innerHTML = `
          <span class="slot-num" style="color: var(--color-verde);">CUOTA ${i}</span>
          <span class="slot-amount" style="color: var(--color-verde); font-weight: bold;">$${Number(installmentAmount).toLocaleString('es-CO')}</span>
          <span class="slot-date" style="color: var(--text-secondary);">${payment ? (payment.date || '') : ''}</span>
          <span class="slot-signature" style="font-size: 0.5rem; font-family: monospace; color: var(--text-muted);">${payment ? (payment.signature || 'Firmado') : 'Firmado'}</span>
          <div class="slot-stamp">✔</div>
        `;
      } else if (isPartiallyPaid) {
        const abonoAmount = totalPaid - ((i - 1) * installmentAmount);
        const payment = realPayments.find(p => Number(p.installmentNumber) === i) || realPayments[0];
        slotCard.classList.add('partially-paid');
        slotCard.style.backgroundColor = 'var(--color-amarillo-bg)';
        slotCard.style.borderColor = 'rgba(245, 158, 11, 0.4)';
        slotCard.innerHTML = `
          <span class="slot-num" style="color: var(--color-amarillo);">CUOTA ${i} (Abonada)</span>
          <span class="slot-amount" style="color: var(--color-amarillo); font-weight: bold;">Abonado: $${Number(abonoAmount).toLocaleString('es-CO')}</span>
          <span class="slot-date" style="color: var(--text-secondary);">${payment ? (payment.date || '') : ''}</span>
          <span class="slot-signature" style="font-size: 0.5rem; font-family: monospace; color: var(--text-muted);">${payment ? (payment.signature || 'Firmado') : 'Firmado'}</span>
          <div class="slot-stamp" style="color: var(--color-amarillo); font-size: 1.25rem;">⏳</div>
        `;
      } else {
        const isOverdue = dueDateOnly < todayDateOnly;
        if (isOverdue) {
          slotCard.classList.add('nopago');
          slotCard.style.backgroundColor = 'var(--color-rojo-bg)';
          slotCard.style.borderColor = 'rgba(239, 68, 68, 0.4)';
          slotCard.innerHTML = `
            <span class="slot-num" style="color: var(--color-rojo);">CUOTA ${i}</span>
            <span class="slot-amount" style="color: var(--color-rojo); font-weight: bold;">$${Number(installmentAmount).toLocaleString('es-CO')}</span>
            <span class="slot-empty-text" style="color: var(--color-rojo);">⚠️ Atrasado</span>
            <span class="slot-signature" style="color: var(--text-muted); font-size: 0.5rem;">Venció: ${dueDate.toISOString().split('T')[0]}</span>
          `;
        } else {
          slotCard.style.backgroundColor = 'var(--bg-secondary)';
          slotCard.style.borderColor = 'var(--border-color)';
          slotCard.innerHTML = `
            <span class="slot-num" style="color: var(--text-secondary);">CUOTA ${i}</span>
            <span class="slot-amount" style="color: var(--text-primary); font-weight: bold;">$${Number(installmentAmount).toLocaleString('es-CO')}</span>
            <span class="slot-empty-text" style="color: var(--text-muted);">Pendiente</span>
            <span class="slot-signature" style="color: var(--text-muted); font-size: 0.5rem;">Por vencer</span>
          `;
        }
      }
      
      this.ledgerGrid.appendChild(slotCard);
    }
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
