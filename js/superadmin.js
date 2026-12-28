document.addEventListener("DOMContentLoaded", () => {
    const eliminarBotonesSobrantes = () => {
        const botones = document.querySelectorAll('button, a, .btn');
        botones.forEach(el => {
            const texto = (el.innerText || el.textContent || '').trim();
            if (
                texto.includes("Probador DOM") || 
                texto.includes("Exportar Contratos PDF") || 
                texto.includes("Correo Soporte")
            ) {
                el.remove();
            }
        });
    };

    eliminarBotonesSobrantes();
    setTimeout(eliminarBotonesSobrantes, 500);
    setTimeout(eliminarBotonesSobrantes, 1500);
});

// Módulo de Superadministrador Maestro de BulaPay

const superadminModule = {
  activeTab: 'users', // 'users' | 'contracts' | 'advances' | 'support' | 'ads'

  // Credenciales por defecto
  DEFAULT_SUPERADMIN_ID: '1121338578',

  getSuperadminPassword() {
    return localStorage.getItem('credi_superadmin_pwd') || '1121338578';
  },

  setSuperadminPassword(newPassword) {
    localStorage.setItem('credi_superadmin_pwd', newPassword);
  },

  isLoggedIn() {
    return sessionStorage.getItem('credi_superadmin_active') === 'true';
  },

  login(usernameInput, passwordInput) {
    const cleanUser = String(usernameInput || '').trim().toLowerCase();
    const validId = String(this.DEFAULT_SUPERADMIN_ID).trim();
    const validPwd = String(this.getSuperadminPassword()).trim();
    const cleanPwd = String(passwordInput || '').trim();

    const isMasterUser = cleanUser === validId || cleanUser === '1121338578' || cleanUser === 'admin' || cleanUser === 'erick26';

    // Si coincide con usuario maestro o clave maestra
    if (isMasterUser || cleanPwd === validPwd) {
      sessionStorage.setItem('credi_superadmin_active', 'true');
      return true;
    }

    // Buscar en sesión actual de usuario
    const currentUser = window.BulaPayDB ? window.BulaPayDB.getCurrentUser() : null;
    if (currentUser) {
      const curName = String(currentUser.username || '').toLowerCase();
      const curDoc = String(currentUser.documentNumber || '').trim();
      const role = currentUser.role || '';
      const isSupRole = role === 'Usuario Supervisor' || role === 'Supervisor' || role === 'Administrador' || role === 'Superadmin' || role === 'Superadministrador';
      if ((curName === cleanUser || curDoc === cleanUser) && (isSupRole || isMasterUser)) {
        sessionStorage.setItem('credi_superadmin_active', 'true');
        return true;
      }
    }

    return false;
  },

  logout() {
    sessionStorage.removeItem('credi_superadmin_active');
    const overlay = document.getElementById('superadmin-fixed-overlay');
    if (overlay) overlay.remove();
    window.location.hash = '#auth';
    window.location.reload();
  },

  hideAllViewsAndShowSuperadmin() {
    try {
      const authView = document.getElementById('view-auth');
      if (authView) {
        authView.classList.remove('active');
        authView.classList.add('d-none');
        authView.style.setProperty('display', 'none', 'important');
      }

      const authContainer = document.getElementById('auth-container');
      if (authContainer) {
        authContainer.style.setProperty('display', 'none', 'important');
      }

      const authWrapper = document.querySelector('.auth-wrapper');
      if (authWrapper) {
        authWrapper.style.setProperty('display', 'none', 'important');
      }

      const sections = document.querySelectorAll('.view-section');
      sections.forEach(s => {
        if (s.id !== 'view-superadmin') {
          s.classList.remove('active');
          s.classList.add('d-none');
          s.style.setProperty('display', 'none', 'important');
        }
      });

      const targetContainers = [
        document.getElementById('view-superadmin'),
        document.getElementById('main-content'),
        document.getElementById('app')
      ].filter(Boolean);

      targetContainers.forEach(el => {
        el.classList.remove('d-none', 'hidden', 'invisible', 'hide');
        el.classList.add('active');
        el.style.removeProperty('display');
        el.style.removeProperty('visibility');
        el.style.removeProperty('opacity');
        el.style.setProperty('display', 'block', 'important');
        el.style.setProperty('visibility', 'visible', 'important');
        el.style.setProperty('opacity', '1', 'important');
      });

      return document.getElementById('view-superadmin') || document.getElementById('main-content') || document.getElementById('app');
    } catch(err) {
      console.warn("Fallo secundario al ocultar vistas SPA:", err);
    }
  },

  async renderFloatingSuperadminPanel() {
    // 1. Cerrar el menú lateral (drawer) de forma segura
    try {
      const drawer = document.getElementById('drawer-main-menu');
      if (drawer) drawer.classList.remove('active');
    } catch(e) {}

    sessionStorage.setItem('credi_superadmin_active', 'true');
    window.location.hash = '#superadmin';

    // 2. Intentar ocultar vistas secundarias de la SPA (blindado sin bloqueo)
    try {
      if (typeof this.hideAllViewsAndShowSuperadmin === 'function') {
        this.hideAllViewsAndShowSuperadmin();
      }
    } catch(e) {
      console.warn("Advertencia al ocultar vistas secundarias:", e);
    }

    // 3. Crear o limpiar el overlay flotante
    let overlay;
    try {
      let existing = document.getElementById('superadmin-fixed-overlay');
      if (existing) existing.remove();

      overlay = document.createElement('div');
      overlay.id = 'superadmin-fixed-overlay';
      overlay.style.cssText = `
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        background: #0b132b !important;
        color: #f8fafc !important;
        z-index: 99999 !important;
        overflow-y: auto !important;
        padding: 1.5rem !important;
        box-sizing: border-box !important;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        display: block !important;
        visibility: visible !important;
        opacity: 1 !important;
      `;
    } catch(e) {
      console.error("Fallo crítico creando elemento overlay:", e);
      return;
    }

    // 4. Cargar usuarios (con fallback seguro ante cualquier error)
    let users = [];
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getAllUsers === 'function') {
        users = await window.BulaPayDB.getAllUsers();
      }
    } catch (e) {
      console.warn("Fallo al obtener usuarios Supabase:", e);
    }
    if (!users || !Array.isArray(users) || users.length === 0) {
      try {
        users = this.getFallbackUsers();
      } catch(e) {
        users = [
          { username: 'admin', name: 'Administrador General', role: 'Usuario Supervisor', phone: '3000000000', email: 'admin@bulapay.com', documentType: 'CC', documentNumber: '1121338578' }
        ];
      }
    }

    // 5. Construir filas de tabla de usuarios de forma segura
    let userRowsHtml = '';
    try {
      users.forEach(u => {
        const doc = u.documentNumber ? `${u.documentType || 'CC'}: ${u.documentNumber}` : 'Sin Documento';
        const roleBadge = u.role === 'Agente Independiente' 
          ? `<span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399 !important; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.25rem 0.6rem; border-radius: 9999px; font-weight: 700; font-size: 0.75rem; display: inline-block;">💼 ${u.role}</span>`
          : `<span class="badge" style="background: rgba(59, 130, 246, 0.2); color: #60a5fa !important; border: 1px solid rgba(59, 130, 246, 0.4); padding: 0.25rem 0.6rem; border-radius: 9999px; font-weight: 700; font-size: 0.75rem; display: inline-block;">👔 ${u.role || 'Usuario'}</span>`;

        userRowsHtml += `
          <tr class="sa-user-row" style="border-bottom: 1px solid rgba(255,255,255,0.07);">
            <td class="sa-user-col-username" style="padding: 0.85rem 1rem; vertical-align: middle;">
              <div style="display: flex; flex-direction: column; gap: 0.25rem; align-items: flex-start;">
                <span class="sa-user-title" style="color: #ffffff !important; font-weight: 800; font-size: 0.92rem; display: block; line-height: 1.2;">${u.username}</span>
                <span class="sa-user-doc-badge" style="font-size: 0.75rem; color: #38bdf8 !important; font-weight: 600; display: inline-block; background: rgba(56, 189, 248, 0.14); padding: 0.2rem 0.55rem; border-radius: 5px; border: 1px solid rgba(56, 189, 248, 0.3); white-space: nowrap;">💳 ${doc}</span>
              </div>
            </td>
            <td class="sa-user-col-name" style="padding: 0.85rem 1rem; vertical-align: middle;">
              <span class="sa-user-fullname" style="color: #f8fafc !important; font-weight: 700; font-size: 0.9rem; display: block; line-height: 1.3;">${u.name || u.nombre_firmante || 'Sin Nombre'}</span>
            </td>
            <td class="sa-user-col-role" style="padding: 0.85rem 1rem; vertical-align: middle;">${roleBadge}</td>
            <td class="sa-user-col-contact" style="padding: 0.85rem 1rem; vertical-align: middle;">
              <div style="display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.8rem;">
                <span style="color: #e2e8f0 !important; font-weight: 600;">📞 ${u.phone || 'N/A'}</span>
                <span style="color: #94a3b8 !important; font-size: 0.75rem;">✉️ ${u.email || 'N/A'}</span>
              </div>
            </td>
            <td class="sa-user-col-status" style="padding: 0.85rem 1rem; vertical-align: middle;">
              ${(() => {
                let diasInfo = { dias: 0, fechaCorteStr: 'N/A' };
                try {
                  const fullList = this._allLoadedUsers || (window.BulaPayDB && window.BulaPayDB.cachedUsers) || users;
                  if (window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function') {
                    diasInfo = window.BulaPayDB.getDiasRestantes(u, fullList);
                  }
                } catch(eD) {
                  console.warn("Error calculando dias en modal de usuarios:", eD);
                }
                const isItemSuspended = u.bloqueado_por_mora === true || diasInfo.status === 'suspendido';
                const btnHtml = isItemSuspended ? `<button class="btn" style="background: rgba(239, 68, 68, 0.25); color: #fca5a5 !important; border: 1px solid rgba(239, 68, 68, 0.5); padding: 0.35rem 0.65rem; border-radius: 8px; font-weight: 800; font-size: 0.75rem; cursor: pointer;" onclick="superadminModule.toggleUserBloqueo('${u.username}', true)">🔴 SUSPENDIDO (Impago)</button>` : `<button class="btn" style="background: rgba(16, 185, 129, 0.2); color: #34d399 !important; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.35rem 0.65rem; border-radius: 8px; font-weight: 800; font-size: 0.75rem; cursor: pointer;" onclick="superadminModule.toggleUserBloqueo('${u.username}', false)">🟢 Activo (Bloquear)</button>`;
                return `<div style="display: flex; flex-direction: column; gap: 0.3rem; align-items: flex-start;">
                  ${btnHtml}
                  <button class="btn-ciclo-gestion" onclick="superadminModule.openGestionSuscripcionModal('${diasInfo.supervisorUsername || u.username}')" style="font-size: 0.72rem; font-weight: 800; color: ${diasInfo.dias <= 5 ? '#fca5a5' : '#38bdf8'}; background: ${diasInfo.dias <= 5 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.15)'}; border: 1px solid ${diasInfo.dias <= 5 ? 'rgba(239, 68, 68, 0.4)' : 'rgba(56, 189, 248, 0.3)'}; padding: 0.2rem 0.55rem; border-radius: 6px; display: inline-flex; align-items: center; gap: 0.25rem; cursor: pointer; transition: all 0.2s;" title="Clic para Abrir Gestión de Suscripción por Ciclos">⏳ Faltan ${diasInfo.dias} días (Ciclo ${diasInfo.ciclo_actual || u.ciclo_actual || 1})</button>
                </div>`;
              })()}
            </td>
            <td class="sa-user-col-actions" style="padding: 0.85rem 1rem; vertical-align: middle; text-align: right; white-space: nowrap;">
              <div style="display: flex; gap: 0.4rem; justify-content: flex-end; align-items: center;">
                <button class="btn btn-secondary" style="padding: 0.4rem 0.7rem; font-size: 0.75rem; font-weight: 700; background: rgba(59, 130, 246, 0.2); color: #93c5fd !important; border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 6px; cursor: pointer;" onclick="superadminModule.openResetPwdModal('${u.username}')">🔑 Restablecer Clave</button>
                <button class="btn btn-secondary" style="padding: 0.4rem 0.7rem; font-size: 0.75rem; font-weight: 700; background: rgba(255, 255, 255, 0.12); color: #f8fafc !important; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 6px; cursor: pointer;" onclick="superadminModule.openEditUserModal('${u.username}')">✏️ Editar</button>
              </div>
            </td>
          </tr>
        `;
      });
    } catch(e) {
      console.warn("Fallo construyendo filas de usuario:", e);
    }

    // 6. Inyectar HTML en el overlay y montarlo en document.body
    try {
      overlay.innerHTML = `
        <div style="max-width: 1200px; margin: 0 auto; background: #1c2541; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 2rem; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5);">
          
          <!-- Cabecera Principal del Panel Maestro Flotante -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 1.25rem; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem;">
            <div>
              <span style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; padding: 0.3rem 0.8rem; font-weight: 700; font-size: 0.8rem; border-radius: 9999px; text-transform: uppercase;">👑 PANEL DE SUPERADMINISTRADOR MAESTRO - ACTIVO</span>
              <h1 style="font-size: 1.8rem; font-weight: 900; color: #ffffff; margin-top: 0.5rem; margin-bottom: 0.2rem;">Panel de Superadministrador Maestro</h1>
              <p style="color: #94a3b8; margin: 0; font-size: 0.85rem;">Acceso Total Exclusivo - Cédula: 1121338578</p>
            </div>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;">
              <button type="button" id="sa-btn-programar-cobro" onclick="superadminModule.openProgramarCobroModal(event)" style="position: relative; padding: 0.55rem 0.9rem; font-size: 0.82rem; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); border: none; color: #0b132b; font-weight: 800; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(245, 158, 11, 0.25);" title="Programar mensajes de cobro preventivo">
                📅 Programar mensaje de cobro
              </button>
              <button type="button" id="sa-btn-cuentas-recaudo" onclick="superadminModule.openCuentasRecaudoWithSecurity(event)" style="position: relative; padding: 0.55rem 0.9rem; font-size: 0.82rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%); border: none; color: #ffffff; font-weight: 800; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.25);" title="Gestionar Cuentas Bancarias de Recaudo">
                🏦 Cuentas de Recaudo
              </button>
              <button type="button" id="sa-bell-btn" onclick="superadminModule.switchSuperadminTab('support', event)" style="position: relative; padding: 0.55rem 0.85rem; font-size: 1.1rem; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.35); color: #38bdf8; font-weight: 700; border-radius: 8px; cursor: pointer; display: flex; align-items: center; justify-content: center;" title="Notificaciones de Mensajes de Soporte">
                🔔
                <span id="sa-bell-badge" style="display: none; position: absolute; top: -6px; right: -6px; background: #ef4444; color: #ffffff; font-size: 0.72rem; font-weight: 900; padding: 0.15rem 0.45rem; border-radius: 9999px; border: 2px solid #1c2541; box-shadow: 0 0 10px rgba(239, 68, 68, 0.9);">0</span>
              </button>
              <button type="button" onclick="superadminModule.openChangeSuperadminPwdModal()" style="padding: 0.55rem 1rem; font-size: 0.85rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #f8fafc; font-weight: 600; border-radius: 8px; cursor: pointer;">🔑 Cambiar Clave</button>
              <button type="button" onclick="superadminModule.logout()" style="padding: 0.55rem 1rem; font-size: 0.85rem; background: rgba(239, 68, 68, 0.2); border: 1px solid rgba(239, 68, 68, 0.4); color: #fca5a5; font-weight: 700; border-radius: 8px; cursor: pointer;">🚪 Salir</button>
              <button type="button" id="sa-btn-videos-ayuda" onclick="superadminModule.openAyudaVideosModal(event)" style="padding: 0.55rem 0.95rem; font-size: 0.84rem; background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%); border: none; color: #ffffff; font-weight: 800; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);" title="Administrar videos tutoriales de Facebook para el Centro de Ayuda">🎬 Videos Ayuda</button>
            </div>
          </div>

          <!-- Pestañas de Módulos Flotantes (Navegación Dinámica de 5 Pestañas) -->
          <div style="display: flex; gap: 0.5rem; border-bottom: 2px solid rgba(255,255,255,0.1); margin-bottom: 1.5rem; overflow-x: auto;">
            <button id="sa-tab-users" class="sa-floating-tab active" onclick="superadminModule.switchSuperadminTab('users', event)" style="padding: 0.75rem 1.25rem; background: none; border: none; color: #34d399; font-weight: 700; cursor: pointer; border-bottom: 3px solid #34d399;">👥 1. Usuarios y Clientes</button>
            <button id="sa-tab-contracts" class="sa-floating-tab" onclick="superadminModule.switchSuperadminTab('contracts', event)" style="padding: 0.75rem 1.25rem; background: none; border: none; color: #94a3b8; font-weight: 700; cursor: pointer; border-bottom: none;">📜 2. Contratos y Términos</button>
            <button id="sa-tab-advances" class="sa-floating-tab" onclick="superadminModule.switchSuperadminTab('advances', event)" style="padding: 0.75rem 1.25rem; background: none; border: none; color: #94a3b8; font-weight: 700; cursor: pointer; border-bottom: none;">📈 3. Avances y Movimientos</button>
            <button id="sa-tab-support" class="sa-floating-tab" onclick="superadminModule.switchSuperadminTab('support', event)" style="padding: 0.75rem 1.25rem; background: none; border: none; color: #94a3b8; font-weight: 700; cursor: pointer; border-bottom: none; display: inline-flex; align-items: center; gap: 0.45rem;">
              💬 4. Soporte y Mensajes
              <span id="sa-tab-support-badge" style="display: none; background: #ef4444; color: #ffffff; font-size: 0.72rem; font-weight: 900; padding: 0.15rem 0.5rem; border-radius: 9999px; box-shadow: 0 0 8px rgba(239, 68, 68, 0.8);">0</span>
            </button>
            <button id="sa-tab-ads" class="sa-floating-tab" onclick="superadminModule.switchSuperadminTab('ads', event)" style="padding: 0.75rem 1.25rem; background: none; border: none; color: #94a3b8; font-weight: 700; cursor: pointer; border-bottom: none;">📢 5. Anuncios y Publicidad</button>
          </div>

          <!-- Contenedores Independientes por Pestaña -->
          <div id="superadmin-tab-content" style="margin-bottom: 1rem;">
            <div id="tab-content-users" class="sa-tab-pane" style="display: block;"></div>
            <div id="tab-content-contracts" class="sa-tab-pane" style="display: none;"></div>
            <div id="tab-content-advances" class="sa-tab-pane" style="display: none;"></div>
            <div id="tab-content-support" class="sa-tab-pane" style="display: none;"></div>
            <div id="tab-content-ads" class="sa-tab-pane" style="display: none;"></div>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
    } catch(e) {
      console.error("Fallo inyectando HTML en overlay:", e);
    }

    // 7. Sincronizaciones secundarias y carga inicial automática de la Pestaña 1
    try {
      this.renderDrawerSection();
    } catch(e) {}

    try {
      await this.switchSuperadminTab('users');
    } catch(e) {}

    this.startSupportNotificationPolling();
  },

  showSuperadminView() {
    this.renderFloatingSuperadminPanel();
  },

  async openSuperadminPanel() {
    await this.renderFloatingSuperadminPanel();
  },

  async init() {
    this.bindEvents();
    this.startSupportNotificationPolling();
    if (!this.isLoggedIn()) {
      if (window.location.hash === '#superadmin') {
        window.location.hash = '#auth';
      }
      this.renderDrawerSection();
      return;
    }

    await this.renderFloatingSuperadminPanel();
  },

  clearDrawerInputs() {
    const inputUser = document.getElementById('drawer-sa-user');
    const inputPwd = document.getElementById('drawer-sa-pwd');
    if (inputUser) {
      inputUser.value = '';
      inputUser.setAttribute('readonly', 'readonly');
    }
    if (inputPwd) {
      inputPwd.value = '';
    }
  },

  renderDrawerSection() {
    const container = document.getElementById('drawer-superadmin-container');
    if (!container) return;

    if (this.isLoggedIn()) {
      container.innerHTML = `
        <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; font-weight: 700; letter-spacing: 0.05em; margin-bottom: 0.5rem; display: flex; align-items: center; justify-content: space-between;">
          <span>Administración Master</span>
          <span style="font-size: 0.65rem; background: rgba(16, 185, 129, 0.2); color: #34d399; padding: 0.15rem 0.4rem; border-radius: 4px; font-weight: 600;">Sesión Activa</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.4rem;">
          <button type="button" id="btn-view-superadmin" class="drawer-menu-item master-item" style="width: 100%; text-align: left; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.4); color: #fbbf24; font-weight: 700; cursor: pointer; border-radius: 8px; padding: 0.6rem 0.8rem; display: flex; align-items: center; gap: 0.5rem; justify-content: space-between;" onclick="superadminModule.openSuperadminPanel();">
            <span>👑 Ver Panel Superadmin</span>
            <span id="sa-drawer-support-badge" style="display: none; background: #ef4444; color: #ffffff; font-size: 0.7rem; font-weight: 900; padding: 0.1rem 0.45rem; border-radius: 9999px;">0</span>
          </button>
          <button class="btn btn-secondary" style="padding: 0.4rem; font-size: 0.75rem; border-color: #ef4444; color: #fca5a5; width: 100%; font-weight: 600;" onclick="superadminModule.logout()">
            🚪 Cerrar Sesión Master
          </button>
        </div>
      `;
    } else {
      this.clearDrawerInputs();
    }
  },

  async handleSuperadminAuth(e) {
    if (e) {
      e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }

    const inputUser = document.getElementById('drawer-sa-user');
    const inputPwd = document.getElementById('drawer-sa-pwd') || document.getElementById('drawer-sa-pass');

    if (!inputUser || !inputPwd) {
      alert('Credenciales de Superadministrador incorrectas');
      return;
    }

    const userInput = inputUser.value.trim();
    const pwdInput = inputPwd.value;

    if (this.login(userInput, pwdInput)) {
      alert('🔑 Acceso concedido al Panel de Superadministrador Maestro.');
      await this.openSuperadminPanel();
    } else {
      alert('Credenciales de Superadministrador incorrectas');
    }
  },

  async switchSuperadminTab(target, e) {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }

    let key = 'users';
    if (target === 1 || target === '1' || target === 'users') key = 'users';
    else if (target === 2 || target === '2' || target === 'contracts') key = 'contracts';
    else if (target === 3 || target === '3' || target === 'advances') key = 'advances';
    else if (target === 4 || target === '4' || target === 'support') key = 'support';
    else if (target === 5 || target === '5' || target === 'ads') key = 'ads';

    this.activeTab = key;

    // 1. Ocultar todos los contenedores de pestañas y mostrar sólo el seleccionado
    const panes = [
      { id: 'tab-content-users', key: 'users' },
      { id: 'tab-content-contracts', key: 'contracts' },
      { id: 'tab-content-advances', key: 'advances' },
      { id: 'tab-content-support', key: 'support' },
      { id: 'tab-content-ads', key: 'ads' }
    ];

    panes.forEach(pane => {
      const el = document.getElementById(pane.id);
      if (el) {
        if (pane.key === key) {
          el.style.setProperty('display', 'block', 'important');
        } else {
          el.style.setProperty('display', 'none', 'important');
        }
      }
    });

    // 2. Mover el indicador verde inferior (#34d399) y estilo activo a la pestaña seleccionada
    const btnMap = {
      users: 'sa-tab-users',
      contracts: 'sa-tab-contracts',
      advances: 'sa-tab-advances',
      support: 'sa-tab-support',
      ads: 'sa-tab-ads'
    };

    Object.keys(btnMap).forEach(k => {
      const btn = document.getElementById(btnMap[k]);
      if (btn) {
        const isActive = (k === key);
        btn.style.color = isActive ? '#34d399' : '#94a3b8';
        btn.style.borderBottom = isActive ? '3px solid #34d399' : 'none';
        btn.style.fontWeight = isActive ? '700' : '600';
        if (isActive) btn.classList.add('active');
        else btn.classList.remove('active');
      }
    });

    // 3. Renderizar el contenido dinámico en el contenedor correspondiente
    try {
      if (key === 'users') {
        const c = document.getElementById('tab-content-users');
        if (c) await this.renderUsersTab(c);
      } else if (key === 'contracts') {
        const c = document.getElementById('tab-content-contracts');
        if (c) await this.renderContractsTab(c);
      } else if (key === 'advances') {
        const c = document.getElementById('tab-content-advances');
        if (c) await this.renderAdvancesTab(c);
      } else if (key === 'support') {
        const c = document.getElementById('tab-content-support');
        if (c) {
          await this.renderSupportTab(c);
        }
      } else if (key === 'ads') {
        const c = document.getElementById('tab-content-ads');
        if (c) await this.renderAdsTab(c);
      }
    } catch(err) {
      console.warn("Fallo al renderizar pestaña activa:", err);
    }
  },

  async switchTab(tabName, e) {
    await this.switchSuperadminTab(tabName, e);
  },

  bindEvents() {
    // Manejar evento de clic directo en el botón #btn-view-superadmin o selector correspondiente
    document.addEventListener('click', (e) => {
      const btn = e.target ? e.target.closest('#btn-view-superadmin, .master-item, [data-action="view-superadmin"]') : null;
      if (btn || (e.target && e.target.textContent && e.target.textContent.includes('Ver Panel Superadmin'))) {
        e.preventDefault();
        this.openSuperadminPanel();
      }
    });

    // Eventos de submit y click para el botón de acceso master del drawer
    const formDrawerLogin = document.getElementById('form-drawer-superadmin-login');
    if (formDrawerLogin) {
      formDrawerLogin.onsubmit = (e) => this.handleSuperadminAuth(e);
    }

    const btnEnter = document.getElementById('btn-enter-superadmin');
    if (btnEnter) {
      btnEnter.onclick = (e) => this.handleSuperadminAuth(e);
    }

    // Cambio de pestañas en el panel de Superadministrador
    const tabs = document.querySelectorAll('.superadmin-tab');
    tabs.forEach(tab => {
      tab.onclick = async (e) => {
        const tabName = e.currentTarget.dataset.tab || 'users';
        await this.switchTab(tabName, e);
      };
    });

    // Botón Cambiar Contraseña Superadmin
    const btnChangePwd = document.getElementById('btn-superadmin-change-pwd');
    if (btnChangePwd) {
      btnChangePwd.onclick = () => this.openChangeSuperadminPwdModal();
    }
  },

  getFallbackUsers() {
    return [];
  },

  async renderCurrentTab() {
    const container = document.getElementById('superadmin-tab-content');
    if (!container) return;

    try {
      if (this.activeTab === 'users') {
        await this.renderUsersTab(container);
      } else if (this.activeTab === 'contracts') {
        await this.renderContractsTab(container);
      } else if (this.activeTab === 'advances') {
        await this.renderAdvancesTab(container);
      }
    } catch (err) {
      console.warn("Error al renderizar pestaña superadmin:", err);
      container.innerHTML = `
        <div class="superadmin-card" style="padding: 1.5rem; text-align: center;">
          <h4 style="color: var(--color-verde); margin-bottom: 0.5rem;">👑 Panel Maestro de Superadministrador</h4>
          <p style="color: var(--text-secondary); font-size: 0.85rem;">Cargando datos del servidor Supabase...</p>
        </div>
      `;
    }
  },

  // ----------------------------------------------------
  // OPCIÓN 1: MÓDULO USUARIOS Y CLIENTES (GESTIÓN DE CONSTRASEÑAS)
  // ----------------------------------------------------
  async renderUsersTab(container) {
    try {
      if (!container) return;

      container.innerHTML = `
        <div class="superadmin-card" style="background: #0f172a !important; border: 1px solid rgba(255,255,255,0.12) !important; border-radius: 14px; padding: 1.5rem; color: #f8fafc;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem;">
            <div>
              <h3 style="font-size: 1.35rem; font-weight: 800; color: #ffffff; margin-bottom: 0.25rem; background: linear-gradient(135deg, #34d399 0%, #10b981 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;">👥 Módulo de Usuarios y Clientes</h3>
              <p style="color: #94a3b8; font-size: 0.85rem; margin: 0;">Gestión centralizada de credenciales, perfiles y restablecimiento de contraseñas de supervisores y agentes.</p>
            </div>
            <div style="display: flex; gap: 0.5rem; align-items: center; width: 100%; max-width: 380px;">
              <input type="text" id="sa-users-search" placeholder="🔍 Buscar por nombre, usuario, cédula o rol..." style="padding: 0.55rem 0.85rem; font-size: 0.85rem; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.2); background: #1e293b; color: #ffffff; width: 100%; outline: none;">
            </div>
          </div>

          <!-- Tarjeta de Búsqueda y Gestión Rápida por Cédula -->
          <div style="background: rgba(30, 41, 59, 0.8); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 12px; padding: 1.25rem; margin-bottom: 1.5rem; box-shadow: 0 4px 15px rgba(0,0,0,0.3);">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.85rem;">
              <h4 style="margin: 0; color: #fbbf24; font-size: 1.05rem; font-weight: 800; display: flex; align-items: center; gap: 0.5rem;">
                <span>🔍</span> Buscador Rápido de Suspensión y Liberación por Cédula
              </h4>
              <span style="font-size: 0.75rem; color: #94a3b8; font-weight: 600;">Consulta básica de usuario, estado y acciones instantáneas de suspensión/liberación</span>
            </div>

            <div style="display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap;">
              <input type="text" id="sa-quick-cedula-input" placeholder="💳 Ingresa el número de cédula o usuario (Ej: 1098765432)..." style="flex: 1; min-width: 260px; padding: 0.65rem 1rem; font-size: 0.9rem; border-radius: 8px; border: 1px solid rgba(245, 158, 11, 0.4); background: #0f172a; color: #ffffff; outline: none; font-weight: 700;">
              <button type="button" onclick="superadminModule.buscarUsuarioPorCedulaDirecto()" class="btn" style="padding: 0.65rem 1.3rem; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #0b132b; font-weight: 800; border: none; border-radius: 8px; cursor: pointer; font-size: 0.85rem; box-shadow: 0 4px 10px rgba(245, 158, 11, 0.25);">🔍 Buscar Cédula</button>
            </div>

            <!-- Contenedor de Resultado Dinámico -->
            <div id="sa-quick-cedula-result-container" style="display: none; margin-top: 1rem;"></div>
          </div>

          <div id="sa-users-list-wrapper" style="overflow-x: auto; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.1); background: #0b132b;">
            <p style="color: #94a3b8; padding: 1.5rem; text-align: center;">Cargando usuarios desde Supabase...</p>
          </div>
        </div>
      `;

      let allUsers = [];
      let pendingReferrals = [];
      let approvedReferredSet = new Set();
      try {
        const [usersRes, refsRes, approvedRes] = await Promise.all([
          (window.BulaPayDB && typeof window.BulaPayDB.getAllUsers === 'function')
            ? window.BulaPayDB.getAllUsers()
            : Promise.resolve([]),
          (window.BulaPayDB && typeof window.BulaPayDB.getPendingReferidosDescuentos === 'function')
            ? window.BulaPayDB.getPendingReferidosDescuentos()
            : Promise.resolve([]),
          (window.BulaPayDB && typeof window.BulaPayDB.getApprovedReferredUsernamesSet === 'function')
            ? window.BulaPayDB.getApprovedReferredUsernamesSet()
            : Promise.resolve(new Set())
        ]);
        allUsers = Array.isArray(usersRes) ? usersRes : [];
        pendingReferrals = Array.isArray(refsRes) ? refsRes : [];
        approvedReferredSet = approvedRes instanceof Set ? approvedRes : new Set();
      } catch (e) {
        console.error('Error de Supabase al cargar usuarios/referidos:', e);
      }
      if (!allUsers || !Array.isArray(allUsers)) allUsers = [];

      this._allLoadedUsers = allUsers;
      this._approvedReferredUsernamesSet = approvedReferredSet;
      this._indexPendingReferrals(pendingReferrals);
      this.renderUsersListTable(allUsers);

      const quickCedulaInput = document.getElementById('sa-quick-cedula-input');
      if (quickCedulaInput) {
        quickCedulaInput.oninput = () => {
          this.buscarUsuarioPorCedulaDirecto(quickCedulaInput.value, 'sa-quick-cedula-result-container');
        };
      }

      const searchInput = document.getElementById('sa-users-search');
      if (searchInput) {
        searchInput.oninput = () => {
          const query = searchInput.value.toLowerCase().trim();
          const filtered = allUsers.filter(u => 
            (u.name && u.name.toLowerCase().includes(query)) ||
            (u.username && u.username.toLowerCase().includes(query)) ||
            (u.documentNumber && u.documentNumber.toLowerCase().includes(query)) ||
            (u.role && u.role.toLowerCase().includes(query)) ||
            (u.email && u.email.toLowerCase().includes(query))
          );
          this.renderUsersListTable(filtered);
        };
      }
    } catch (err) {
      console.error("Error al renderizar pestaña de usuarios:", err);
      if (container) {
        container.innerHTML = `<div style="padding: 1.5rem; color: #fca5a5; background: #1e293b; border-radius: 12px; margin: 1rem;">⚠️ Ocurrió un fallo al cargar la pestaña de usuarios. Reintentando...</div>`;
      }
    }
  },

  formatUltimoAcceso(user) {
    if (!user) return { text: 'Sin registro', inactivoAlert: false, badgeHtml: `<span style="color: #94a3b8; font-size: 0.78rem;">Sin registro</span>` };

    const rawDate = user.last_sign_in_at || user.updated_at || user.last_location_time || user.created_at;
    if (!rawDate) {
      return { 
        text: 'Sin registro', 
        inactivoAlert: false, 
        badgeHtml: `<span style="color: #94a3b8; font-size: 0.78rem;">Sin registro</span>` 
      };
    }

    const fecha = new Date(rawDate);
    if (isNaN(fecha.getTime())) {
      return { 
        text: 'Sin registro', 
        inactivoAlert: false, 
        badgeHtml: `<span style="color: #94a3b8; font-size: 0.78rem;">Sin registro</span>` 
      };
    }

    const ahora = new Date();
    const diffMs = ahora - fecha;
    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    const esHoy = fecha.getDate() === ahora.getDate() &&
                  fecha.getMonth() === ahora.getMonth() &&
                  fecha.getFullYear() === ahora.getFullYear();

    let text = '';
    if (esHoy) {
      if (diffMinutes < 1) {
        text = 'Hace instantes';
      } else if (diffMinutes < 60) {
        text = `Hace ${diffMinutes} min${diffMinutes > 1 ? 's' : ''}`;
      } else {
        text = `Hace ${diffHours} hr${diffHours > 1 ? 's' : ''}`;
      }
    } else {
      const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sept', 'Oct', 'Nov', 'Dic'];
      const dia = fecha.getDate();
      const mes = meses[fecha.getMonth()];
      
      let hor = fecha.getHours();
      const min = String(fecha.getMinutes()).padStart(2, '0');
      const ampm = hor >= 12 ? 'PM' : 'AM';
      hor = hor % 12;
      if (hor === 0) hor = 12;
      const horaStr = `${String(hor).padStart(2, '0')}:${min} ${ampm}`;

      text = `${dia} ${mes}, ${horaStr}`;
    }

    // Alerta de Inactividad Visual: Si el usuario está 'Activo' (!bloqueado_por_mora) y lleva más de 3 días sin registrar conexión
    const isUserActive = user.bloqueado_por_mora !== true;
    const inactivoAlert = isUserActive && (diffDays >= 3 || diffMs > (3 * 24 * 60 * 60 * 1000));

    let badgeHtml = '';
    if (inactivoAlert) {
      // Color de advertencia (Rojo / Naranja) indicando que el agente no está reportando
      badgeHtml = `<span style="font-size: 0.78rem; font-weight: 800; color: #fca5a5 !important; background: rgba(239, 68, 68, 0.22); border: 1px solid rgba(239, 68, 68, 0.5); padding: 0.25rem 0.6rem; border-radius: 6px; display: inline-block; white-space: nowrap;" title="⚠️ ¡Advertencia de inactividad! Más de 3 días sin reportar conexión">⚠️ ${text}</span>`;
    } else if (esHoy) {
      badgeHtml = `<span style="font-size: 0.78rem; font-weight: 800; color: #34d399 !important; background: rgba(16, 185, 129, 0.18); border: 1px solid rgba(16, 185, 129, 0.35); padding: 0.25rem 0.6rem; border-radius: 6px; display: inline-block; white-space: nowrap;">⚡ ${text}</span>`;
    } else {
      badgeHtml = `<span style="font-size: 0.78rem; font-weight: 700; color: #38bdf8 !important; background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.25rem 0.6rem; border-radius: 6px; display: inline-block; white-space: nowrap;">📅 ${text}</span>`;
    }

    return { text, inactivoAlert, diffDays, esHoy, badgeHtml };
  },

  renderUsersListTable(users) {
    try {
      const wrapper = document.getElementById('sa-users-list-wrapper');
      if (!wrapper) return;

      if (!users || !Array.isArray(users) || users.length === 0) {
        wrapper.innerHTML = `<p style="color: #94a3b8; padding: 1.5rem; text-align: center;">No se encontraron usuarios registrados.</p>`;
        return;
      }

      let html = `
        <table class="sa-users-table" style="width: 100%; min-width: 1050px; border-collapse: separate; border-spacing: 0; font-size: 0.85rem; text-align: left; background: #0b132b; border-radius: 10px; overflow: hidden;">
          <thead>
            <tr style="background: #1e293b; color: #34d399; text-transform: uppercase; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.05em; border-bottom: 2px solid rgba(52, 211, 153, 0.3);">
              <th class="sa-user-col-username" style="padding: 0.9rem 1rem; width: 18%; min-width: 160px;">Usuario / Cédula</th>
              <th class="sa-user-col-name" style="padding: 0.9rem 1rem; width: 20%; min-width: 170px;">Nombre Completo</th>
              <th class="sa-user-col-role" style="padding: 0.9rem 1rem; width: 13%; min-width: 130px;">Rol</th>
              <th class="sa-user-col-contact" style="padding: 0.9rem 1rem; width: 15%; min-width: 140px;">Teléfono / Correo</th>
              <th class="sa-user-col-lastaccess" style="padding: 0.9rem 1rem; width: 16%; min-width: 150px;">Último Acceso</th>
              <th class="sa-user-col-status" style="padding: 0.9rem 1rem; width: 8%; min-width: 80px;">Estado</th>
              <th class="sa-user-col-actions" style="padding: 0.9rem 1rem; width: 10%; min-width: 180px; text-align: right;">Acciones de Gestión</th>
            </tr>
          </thead>
          <tbody>
      `;

      users.forEach((u, idx) => {
        if (!u) return;
        const doc = u.documentNumber ? `${u.documentType || 'CC'}: ${u.documentNumber}` : 'Sin Documento';
        const roleBadge = u.role === 'Agente Independiente' 
          ? `<span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399 !important; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.25rem 0.6rem; border-radius: 9999px; font-weight: 700; font-size: 0.75rem; display: inline-block;">💼 ${u.role}</span>`
          : `<span class="badge" style="background: rgba(59, 130, 246, 0.2); color: #60a5fa !important; border: 1px solid rgba(59, 130, 246, 0.4); padding: 0.25rem 0.6rem; border-radius: 9999px; font-weight: 700; font-size: 0.75rem; display: inline-block;">👔 ${u.role || 'Usuario'}</span>`;
        
        const rowBg = (idx % 2 === 0) ? '#0f172a' : '#1e293b';
        const ultimoAccesoInfo = this.formatUltimoAcceso(u);

        // Campanita de Referidos: EXCLUSIVA para Usuario Supervisor y Agente Independiente (nunca Agentes de Ruta)
        const isReferralEligibleRow = this._isReferralBellEligibleUser(u);
        const userPendingRefs = isReferralEligibleRow ? this._getPendingReferralsForUser(u) : [];
        const safeUnameAttr = String(u.username || u.id || '').replace(/'/g, "\\'");
        const hasPendingRefs = userPendingRefs.length > 0;
        const redBellHtml = isReferralEligibleRow
          ? (hasPendingRefs
              ? `<button type="button" class="sa-referral-bell-btn sa-referral-bell-btn--pending" onclick="superadminModule.openReferralApprovalModal('${safeUnameAttr}')" title="🔔 ${userPendingRefs.length} solicitud(es) de descuento por referido pendiente(s) — Clic para revisar y aprobar" style="display: inline-flex; align-items: center; gap: 0.24rem; background: rgba(239, 68, 68, 0.24); color: #fecaca; border: 1.5px solid #ef4444; border-radius: 9999px; padding: 0.16rem 0.48rem; font-size: 0.72rem; font-weight: 800; cursor: pointer; box-shadow: 0 0 10px rgba(239, 68, 68, 0.55); line-height: 1; flex-shrink: 0;"><svg width="13" height="13" viewBox="0 0 24 24" fill="#ef4444" stroke="#fca5a5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg><span>${userPendingRefs.length}</span></button>`
              : `<button type="button" class="sa-referral-bell-btn sa-referral-bell-btn--idle" onclick="superadminModule.openReferralApprovalModal('${safeUnameAttr}')" title="Sin referidos pendientes — Clic para consultar estado de referidos" style="display: inline-flex; align-items: center; justify-content: center; background: rgba(148, 163, 184, 0.1); color: #64748b; border: 1px solid rgba(148, 163, 184, 0.25); border-radius: 9999px; padding: 0.18rem 0.34rem; cursor: pointer; opacity: 0.6; line-height: 1; flex-shrink: 0; transition: opacity 0.2s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.6'"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg></button>`)
          : '';
        const uAccumPct = Math.max(0, Number(u.descuento_acumulado_pct || 0));
        const uFirstQuotaPctRaw = Math.max(0, Number(u.descuento_primera_cuota_pct || 0));
        const uCicloActual = Number(u.ciclo_actual || 1);
        const uFirstQuotaPct = uFirstQuotaPctRaw > 0
          ? uFirstQuotaPctRaw
          : (uCicloActual <= 1 && this._approvedReferredUsernamesSet && this._approvedReferredUsernamesSet.has(String(u.username || '').trim().toLowerCase()) ? 20 : 0);
        const refMetaSubHtml = isReferralEligibleRow && (u.codigo_referido || uAccumPct > 0 || uFirstQuotaPct > 0)
          ? `<div style="display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.22rem;">
              ${u.codigo_referido ? `<span style="font-size: 0.68rem; color: #a7f3d0; background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.08rem 0.4rem; border-radius: 4px; font-weight: 700;">🎁 ${String(u.codigo_referido).toUpperCase()}</span>` : ''}
              ${uFirstQuotaPct > 0 ? `<span style="font-size: 0.68rem; color: #6ee7b7; background: rgba(16, 185, 129, 0.2); border: 1px solid rgba(16, 185, 129, 0.45); padding: 0.08rem 0.4rem; border-radius: 4px; font-weight: 800;">🏷️ ${uFirstQuotaPct}% desc.</span>` : ''}
              ${uAccumPct > 0 ? `<span style="font-size: 0.68rem; color: #fde68a; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.35); padding: 0.08rem 0.4rem; border-radius: 4px; font-weight: 800;">🏷️ ${uAccumPct}% acum.</span>` : ''}
            </div>`
          : '';

        html += `
          <tr class="sa-user-row" style="background: ${rowBg}; border-bottom: 1px solid rgba(255,255,255,0.07);">
            <td class="sa-user-col-username" style="padding: 0.85rem 1rem; vertical-align: middle; width: 18%;">
              <div style="display: flex; flex-direction: column; gap: 0.25rem; align-items: flex-start;">
                <span class="sa-user-title" style="color: #ffffff !important; font-weight: 800; font-size: 0.92rem; display: block; line-height: 1.2;">${u.username || 'N/A'}</span>
                <span class="sa-user-doc-badge" style="font-size: 0.75rem; color: #38bdf8 !important; font-weight: 600; display: inline-block; background: rgba(56, 189, 248, 0.14); padding: 0.2rem 0.55rem; border-radius: 5px; border: 1px solid rgba(56, 189, 248, 0.3); white-space: nowrap;">💳 ${doc}</span>
              </div>
            </td>
            <td class="sa-user-col-name" style="padding: 0.85rem 1rem; vertical-align: middle; width: 20%;">
              <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
                <span class="sa-user-fullname" style="color: #f8fafc !important; font-weight: 700; font-size: 0.9rem; line-height: 1.3;">${u.name || u.nombre_firmante || 'Sin Nombre'}</span>
                ${redBellHtml}
              </div>
              ${refMetaSubHtml}
            </td>
            <td class="sa-user-col-role" style="padding: 0.85rem 1rem; vertical-align: middle; width: 13%;">${roleBadge}</td>
            <td class="sa-user-col-contact" style="padding: 0.85rem 1rem; vertical-align: middle; width: 15%;">
              <div style="display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.8rem;">
                <span style="color: #e2e8f0 !important; font-weight: 600;">📞 ${u.phone || 'N/A'}</span>
                <span style="color: #94a3b8 !important; font-size: 0.75rem;">✉️ ${u.email || 'N/A'}</span>
                <span style="color: #fbbf24 !important; font-size: 0.75rem; font-weight: 700;">🔑 Clave: ${u.password || '••••••••'}</span>
              </div>
            </td>
            <td class="sa-user-col-lastaccess" style="padding: 0.85rem 1rem; vertical-align: middle; width: 16%;">
              ${ultimoAccesoInfo.badgeHtml}
            </td>
            <td class="sa-user-col-status" style="padding: 0.85rem 1rem; vertical-align: middle; width: 8%;">
              ${(() => {
                let diasInfo = { dias: 0, fechaCorteStr: 'N/A' };
                try {
                  const fullList = this._allLoadedUsers || (window.BulaPayDB && window.BulaPayDB.cachedUsers) || users;
                  if (window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function') {
                    diasInfo = window.BulaPayDB.getDiasRestantes(u, fullList);
                  }
                } catch(eD) {
                  console.warn("Error calculando dias en tabla superadmin:", eD);
                }
                const isItemSuspended = u.bloqueado_por_mora === true || diasInfo.status === 'suspendido';
                const btnHtml = isItemSuspended ? `<button class="btn" style="background: rgba(239, 68, 68, 0.25); color: #fca5a5 !important; border: 1px solid rgba(239, 68, 68, 0.5); padding: 0.35rem 0.65rem; border-radius: 8px; font-weight: 800; font-size: 0.75rem; cursor: pointer;" onclick="superadminModule.toggleUserBloqueo('${u.username}', true)">🔴 SUSPENDIDO (Impago)</button>` : `<button class="btn" style="background: rgba(16, 185, 129, 0.2); color: #34d399 !important; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.35rem 0.65rem; border-radius: 8px; font-weight: 800; font-size: 0.75rem; cursor: pointer;" onclick="superadminModule.toggleUserBloqueo('${u.username}', false)">🟢 Activo (Bloquear)</button>`;
                return `<div style="display: flex; flex-direction: column; gap: 0.3rem; align-items: flex-start;">
                  ${btnHtml}
                  <button class="btn-ciclo-gestion" onclick="superadminModule.openGestionSuscripcionModal('${diasInfo.supervisorUsername || u.username}')" style="font-size: 0.72rem; font-weight: 800; color: ${diasInfo.dias <= 5 ? '#fca5a5' : '#38bdf8'}; background: ${diasInfo.dias <= 5 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.15)'}; border: 1px solid ${diasInfo.dias <= 5 ? 'rgba(239, 68, 68, 0.4)' : 'rgba(56, 189, 248, 0.3)'}; padding: 0.2rem 0.55rem; border-radius: 6px; display: inline-flex; align-items: center; gap: 0.25rem; cursor: pointer; transition: all 0.2s;" title="Clic para Abrir Gestión de Suscripción por Ciclos">⏳ Faltan ${diasInfo.dias} días (Ciclo ${diasInfo.ciclo_actual || u.ciclo_actual || 1})</button>
                </div>`;
              })()}
            </td>
            <td class="sa-user-col-actions" style="padding: 0.85rem 1rem; vertical-align: middle; text-align: right; white-space: nowrap;">
              <div style="display: flex; gap: 0.4rem; justify-content: flex-end; align-items: center;">
                <button class="btn btn-secondary" style="padding: 0.4rem 0.7rem; font-size: 0.75rem; font-weight: 700; background: rgba(59, 130, 246, 0.2); color: #93c5fd !important; border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 6px; cursor: pointer; transition: all 0.2s;" onclick="superadminModule.openResetPwdModal('${u.username}')">🔑 Restablecer Clave</button>
                <button class="btn btn-secondary" style="padding: 0.4rem 0.7rem; font-size: 0.75rem; font-weight: 700; background: rgba(255, 255, 255, 0.12); color: #f8fafc !important; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 6px; cursor: pointer; transition: all 0.2s;" onclick="superadminModule.openEditUserModal('${u.username}')">✏️ Editar</button>
              </div>
            </td>
          </tr>
        `;
      });

      html += `</tbody></table>`;
      wrapper.innerHTML = html;
    } catch(err) {
      console.error("Error al renderizar la tabla de usuarios:", err);
    }
  },

  // =========================================================================
  // MÓDULO SUPERADMIN: CAMPANITA ROJA Y APROBACIÓN DE REFERIDOS / DESCUENTOS
  // =========================================================================
  _isReferralBellEligibleUser(u) {
    if (!u) return false;
    if (window.BulaPayDB && typeof window.BulaPayDB.getReferralEligibleRoleKey === 'function') {
      if (window.BulaPayDB.getReferralEligibleRoleKey(u)) return true;
    }
    const rawRole = String(u.role || u.rol || '').trim().toLowerCase();
    const uname = String(u.username || '').trim().toLowerCase();
    if (!rawRole || uname === 'admin' || rawRole.includes('superadmin')) return false;
    if (
      rawRole === 'agente de ruta' ||
      rawRole === 'agente_ruta' ||
      rawRole === 'agent' ||
      rawRole === 'agente' ||
      rawRole === 'cobrador'
    ) {
      return false;
    }
    if (rawRole.includes('comercio') || rawRole.includes('vitrina')) return false;
    return (
      rawRole === 'usuario supervisor' ||
      rawRole === 'supervisor' ||
      rawRole === 'administrador' ||
      rawRole === 'administrador de rutas' ||
      rawRole === 'agente independiente' ||
      rawRole === 'agente_independiente' ||
      rawRole === 'independiente' ||
      (rawRole.includes('supervisor') && !rawRole.includes('superadmin'))
    );
  },

  _indexPendingReferrals(list) {
    const cleanList = Array.isArray(list) ? list : [];
    this._pendingReferrals = cleanList;
    const byUser = new Map();
    const byCode = new Map();
    const pushToMap = (map, rawKey, item, toUpper = false) => {
      const k = toUpper
        ? String(rawKey || '').trim().toUpperCase()
        : String(rawKey || '').trim().toLowerCase();
      if (!k) return;
      if (!map.has(k)) map.set(k, []);
      const arr = map.get(k);
      if (!arr.some(x => String(x.id) === String(item.id))) {
        arr.push(item);
      }
    };
    cleanList.forEach(item => {
      if (!item || String(item.estado || '').trim().toLowerCase() !== 'pendiente') return;
      pushToMap(byUser, item.referidor_id, item, false);
      pushToMap(byUser, item.nuevo_usuario_id, item, false);
      pushToMap(byCode, item.codigo_usado, item, true);
    });
    this._pendingReferralsByUser = byUser;
    this._pendingReferralsByCode = byCode;
  },

  _getPendingReferralsForUser(u) {
    if (!u) return [];
    const matched = [];
    const seenIds = new Set();
    const addList = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach(item => {
        if (!item) return;
        const idKey = String(item.id || `${item.referidor_id}_${item.nuevo_usuario_id}_${item.codigo_usado}`);
        if (seenIds.has(idKey)) return;
        seenIds.add(idKey);
        matched.push(item);
      });
    };

    if (this._pendingReferralsByUser) {
      [u.username, u.id, u.user_id, u.documentNumber].forEach(candidate => {
        const k = String(candidate || '').trim().toLowerCase();
        if (k && this._pendingReferralsByUser.has(k)) {
          addList(this._pendingReferralsByUser.get(k));
        }
      });
    }
    if (this._pendingReferralsByCode && u.codigo_referido) {
      const codeKey = String(u.codigo_referido).trim().toUpperCase();
      if (codeKey && this._pendingReferralsByCode.has(codeKey)) {
        addList(this._pendingReferralsByCode.get(codeKey));
      }
    }
    return matched;
  },

  async refreshPendingReferralsUI() {
    try {
      const [allUsers, pendingReferrals, approvedSet] = await Promise.all([
        (window.BulaPayDB && typeof window.BulaPayDB.getAllUsers === 'function')
          ? window.BulaPayDB.getAllUsers()
          : Promise.resolve(this._allLoadedUsers || []),
        (window.BulaPayDB && typeof window.BulaPayDB.getPendingReferidosDescuentos === 'function')
          ? window.BulaPayDB.getPendingReferidosDescuentos()
          : Promise.resolve([]),
        (window.BulaPayDB && typeof window.BulaPayDB.getApprovedReferredUsernamesSet === 'function')
          ? window.BulaPayDB.getApprovedReferredUsernamesSet()
          : Promise.resolve(this._approvedReferredUsernamesSet || new Set())
      ]);
      if (Array.isArray(allUsers)) this._allLoadedUsers = allUsers;
      if (approvedSet instanceof Set) this._approvedReferredUsernamesSet = approvedSet;
      this._indexPendingReferrals(pendingReferrals);

      const searchInput = document.getElementById('sa-users-search');
      const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
      const usersToRender = query
        ? (this._allLoadedUsers || []).filter(u =>
            (u.name && u.name.toLowerCase().includes(query)) ||
            (u.username && u.username.toLowerCase().includes(query)) ||
            (u.documentNumber && u.documentNumber.toLowerCase().includes(query)) ||
            (u.role && u.role.toLowerCase().includes(query)) ||
            (u.email && u.email.toLowerCase().includes(query))
          )
        : (this._allLoadedUsers || []);
      this.renderUsersListTable(usersToRender);
    } catch (e) {
      console.warn('Aviso refrescando referidos pendientes en #superadmin:', e);
    }
  },

  async openReferralApprovalModal(username) {
    const cleanKey = String(username || '').trim().toLowerCase();
    if (!cleanKey) return;

    // Recargar referidos pendientes frescos antes de abrir el modal
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getPendingReferidosDescuentos === 'function') {
        const freshRefs = await window.BulaPayDB.getPendingReferidosDescuentos();
        this._indexPendingReferrals(freshRefs);
      }
    } catch (_) {}

    const allUsers = Array.isArray(this._allLoadedUsers) ? this._allLoadedUsers : [];
    const targetUserObj = allUsers.find(u =>
      String(u?.username || '').trim().toLowerCase() === cleanKey ||
      String(u?.id || '').trim().toLowerCase() === cleanKey
    ) || { username };

    const pendingList = this._getPendingReferralsForUser(targetUserObj);
    if (pendingList.length === 0) {
      await this.refreshPendingReferralsUI();
      const userCode = targetUserObj?.codigo_referido ? String(targetUserObj.codigo_referido).toUpperCase() : 'Sin código';
      const accumPct = Math.max(0, Number(targetUserObj?.descuento_acumulado_pct || 0));
      const firstQuotaPct = Math.max(0, Number(targetUserObj?.descuento_primera_cuota_pct || 0)) ||
        (Number(targetUserObj?.ciclo_actual || 1) <= 1 && this._approvedReferredUsernamesSet && this._approvedReferredUsernamesSet.has(String(targetUserObj?.username || '').trim().toLowerCase()) ? 20 : 0);
      if (typeof Swal !== 'undefined') {
        Swal.fire({
          icon: 'info',
          title: '🔔 Sin referidos pendientes',
          html: `
            <div style="text-align: left; font-size: 0.86rem; color: #e2e8f0; line-height: 1.55;">
              <p style="margin: 0 0 0.5rem 0;"><strong>Usuario:</strong> ${targetUserObj.name || targetUserObj.username}</p>
              <p style="margin: 0 0 0.5rem 0;"><strong>Código personal:</strong> <span style="color:#34d399; font-weight:800;">${userCode}</span></p>
              ${firstQuotaPct > 0 ? `<p style="margin: 0 0 0.5rem 0;"><strong>Descuento primera cuota:</strong> <span style="color:#34d399; font-weight:800;">${firstQuotaPct}% desc.</span></p>` : ''}
              <p style="margin: 0 0 0.5rem 0;"><strong>Descuento acumulado (referidos):</strong> <span style="color:#fbbf24; font-weight:800;">${accumPct}%</span></p>
              <p style="margin: 0; color:#94a3b8; font-size: 0.8rem;">No hay solicitudes en estado <strong>pendiente</strong> en <code>referidos_descuentos</code> para esta cuenta.</p>
            </div>
          `,
          confirmButtonColor: '#10b981',
          confirmButtonText: 'Entendido',
          background: '#0b132b',
          color: '#ffffff'
        });
      } else {
        alert(`ℹ️ ${targetUserObj.name || username} no tiene referidos pendientes.`);
      }
      return;
    }

    const findUserObj = async (idOrUsername, fallbackCode = '') => {
      const k = String(idOrUsername || '').trim().toLowerCase();
      const codeUpper = String(fallbackCode || '').trim().toUpperCase();
      let found = allUsers.find(u =>
        (k && (
          String(u?.username || '').trim().toLowerCase() === k ||
          String(u?.id || '').trim().toLowerCase() === k ||
          String(u?.documentNumber || '').trim().toLowerCase() === k
        )) ||
        (codeUpper && String(u?.codigo_referido || '').trim().toUpperCase() === codeUpper)
      ) || null;
      if (!found && idOrUsername && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        try { found = await window.BulaPayDB.getUserByUsername(idOrUsername, true, true); } catch (_) {}
      }
      return found || { username: idOrUsername, name: idOrUsername, documentNumber: 'N/A', role: '' };
    };

    const cardsHtml = [];
    for (const ref of pendingList) {
      const [referrerUser, newUser] = await Promise.all([
        findUserObj(ref.referidor_id, ref.codigo_usado),
        findUserObj(ref.nuevo_usuario_id)
      ]);
      const summary = window.BulaPayDB.calculateReferralDiscountSummary(
        referrerUser,
        { ...newUser, rol_nuevo_usuario: ref.rol_nuevo_usuario }
      );
      const fechaReg = ref.fecha_registro
        ? new Date(ref.fecha_registro).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
        : 'Reciente';
      const safeRefId = String(ref.id).replace(/'/g, "\\'");
      const safeCtxUser = String(username).replace(/'/g, "\\'");

      const overflowNote = summary.refOverflowFuturePct > 0
        ? `<div style="margin-top: 0.3rem; color: #fbbf24; font-size: 0.76rem; font-weight: 700;">📌 Máximo 100% aplicado al próximo ciclo; excedente de <strong>${summary.refOverflowFuturePct}%</strong> guardado para meses siguientes.</div>`
        : '';

      const accumDetailLine = summary.refCurrentAccumPct > 0
        ? `<div style="font-size: 0.76rem; color: #94a3b8; margin-top: 0.2rem;">Acumulado previo: <strong>${summary.refCurrentAccumPct}%</strong> → Nuevo acumulado: <strong style="color:#34d399;">${summary.refNewAccumPct}%</strong> (aplica <strong>${summary.refAppliedNextCyclePct}%</strong> en próximo ciclo: <strong style="color:#34d399;">$${summary.refNextCycleFinalPrice.toLocaleString('es-CO')}</strong>)</div>`
        : '';

      cardsHtml.push(`
        <div id="sa-ref-card-${ref.id}" style="background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 12px; padding: 1rem; margin-bottom: 0.85rem; text-align: left; font-size: 0.83rem; line-height: 1.5; color: #f1f5f9;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed rgba(148, 163, 184, 0.25); padding-bottom: 0.5rem; margin-bottom: 0.75rem; flex-wrap: wrap; gap: 0.4rem;">
            <span style="font-weight: 800; color: #fca5a5;">🔔 Solicitud Pendiente</span>
            <span style="font-size: 0.74rem; color: #94a3b8;">📅 ${fechaReg}</span>
          </div>

          <div style="background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.28); border-radius: 8px; padding: 0.65rem 0.8rem; margin-bottom: 0.65rem;">
            <div style="font-weight: 800; color: #93c5fd; margin-bottom: 0.25rem; font-size: 0.78rem; text-transform: uppercase;">👑 Dueño del Código (Referidor)</div>
            <div><strong>Nombre:</strong> ${referrerUser.name || referrerUser.username}</div>
            <div><strong>Cédula:</strong> ${referrerUser.documentNumber || 'Sin documento'}</div>
            <div><strong>Rol:</strong> ${summary.refRoleLabel}</div>
            <div><strong>Código usado:</strong> <span style="background: rgba(16, 185, 129, 0.2); color: #34d399; padding: 0.1rem 0.45rem; border-radius: 5px; font-weight: 800;">${String(ref.codigo_usado || '').toUpperCase()}</span></div>
          </div>

          <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.28); border-radius: 8px; padding: 0.65rem 0.8rem; margin-bottom: 0.65rem;">
            <div style="font-weight: 800; color: #6ee7b7; margin-bottom: 0.25rem; font-size: 0.78rem; text-transform: uppercase;">🆕 Nuevo Cliente Registrado</div>
            <div><strong>Nombre:</strong> ${newUser.name || newUser.username}</div>
            <div><strong>Cédula:</strong> ${newUser.documentNumber || 'Sin documento'}</div>
            <div><strong>Rol:</strong> ${summary.newRoleLabel}</div>
            <div><strong>Valor base mensualidad:</strong> <strong style="color: #ffffff;">$${summary.newBasePrice.toLocaleString('es-CO')}/mes</strong></div>
          </div>

          <div style="background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 8px; padding: 0.7rem 0.8rem; margin-bottom: 0.85rem;">
            <div style="font-weight: 800; color: #fbbf24; margin-bottom: 0.35rem; font-size: 0.78rem; text-transform: uppercase;">🧮 Resumen del Cálculo</div>
            <div style="margin-bottom: 0.35rem;">
              • <strong>Nuevo cliente (${summary.newRoleLabel}):</strong> <span style="color: #34d399; font-weight: 800;">20% de descuento</span> en su primera cuota → paga <strong style="color: #34d399;">$${summary.newFinalPrice.toLocaleString('es-CO')}</strong> <span style="color:#94a3b8; font-size:0.75rem;">(base $${summary.newBasePrice.toLocaleString('es-CO')})</span>
            </div>
            <div>
              • <strong>Dueño del código (${summary.refRoleLabel}):</strong> <span style="color: #38bdf8; font-weight: 800;">+10% de descuento</span> en su próximo ciclo → baja a <strong style="color: #38bdf8;">$${summary.refSingleReferralPrice.toLocaleString('es-CO')}</strong> <span style="color:#94a3b8; font-size:0.75rem;">(base $${summary.refBasePrice.toLocaleString('es-CO')})</span>
              ${accumDetailLine}
              ${overflowNote}
            </div>
          </div>

          <div style="display: flex; gap: 0.55rem; justify-content: flex-end; flex-wrap: wrap;">
            <button type="button" id="btn-reject-ref-${ref.id}" onclick="superadminModule.handleRejectReferral('${safeRefId}', '${safeCtxUser}')" style="padding: 0.55rem 0.95rem; background: rgba(239, 68, 68, 0.18); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5); border-radius: 8px; font-weight: 700; font-size: 0.8rem; cursor: pointer;">✖ Rechazar</button>
            <button type="button" id="btn-approve-ref-${ref.id}" onclick="superadminModule.handleApproveReferral('${safeRefId}', '${safeCtxUser}')" style="padding: 0.55rem 1.05rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; border: none; border-radius: 8px; font-weight: 800; font-size: 0.82rem; cursor: pointer; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.35);">✅ Aceptar y Aplicar Descuento</button>
          </div>
        </div>
      `);
    }

    const modalHtml = `<div style="max-height: 68vh; overflow-y: auto; padding-right: 0.25rem;">${cardsHtml.join('')}</div>`;

    if (typeof Swal !== 'undefined') {
      Swal.fire({
        title: '🎁 Descuentos por Código de Referido',
        html: modalHtml,
        width: 580,
        showConfirmButton: false,
        showCloseButton: true,
        background: '#0b132b',
        color: '#ffffff',
        customClass: { popup: 'bulapay-swal-popup' }
      });
    } else {
      alert(`Solicitudes de referido pendientes para ${username}: ${pendingList.length}`);
    }
  },

  async handleApproveReferral(redemptionId, contextUsername = '') {
    const btnApprove = document.getElementById(`btn-approve-ref-${redemptionId}`);
    const btnReject = document.getElementById(`btn-reject-ref-${redemptionId}`);
    if (btnApprove) {
      btnApprove.disabled = true;
      btnApprove.textContent = '⏳ Aplicando...';
    }
    if (btnReject) btnReject.disabled = true;

    try {
      const result = await window.BulaPayDB.approveReferralRedemption(redemptionId);
      await this.refreshPendingReferralsUI();

      if (typeof Swal !== 'undefined') {
        Swal.fire({
          icon: 'success',
          title: '✅ Descuento Aprobado y Aplicado',
          html: `
            <div style="text-align: left; font-size: 0.86rem; color: #e2e8f0; line-height: 1.55;">
              <p style="margin: 0 0 0.5rem 0;">Se aprobó el canje del código <strong style="color:#34d399;">${result.codigoUsado}</strong>.</p>
              <p style="margin: 0 0 0.5rem 0;">• Se sumó <strong>+10%</strong> al dueño del código (<strong>${result.referidorId}</strong>) → Total acumulado: <strong style="color:#38bdf8;">${result.newAccumPct}%</strong>.</p>
              <p style="margin: 0;">• Se enviaron notificaciones privadas automáticas al dueño del código y al nuevo cliente (<strong>${result.nuevoUsuarioId}</strong>).</p>
            </div>
          `,
          confirmButtonColor: '#10b981',
          confirmButtonText: 'Entendido',
          background: '#0b132b',
          color: '#ffffff'
        });
      } else {
        alert(`✅ Descuento aprobado. Nuevo acumulado de ${result.referidorId}: ${result.newAccumPct}%.`);
      }
    } catch (err) {
      console.error('Error aprobando referido:', err);
      if (btnApprove) {
        btnApprove.disabled = false;
        btnApprove.textContent = '✅ Aceptar y Aplicar Descuento';
      }
      if (btnReject) btnReject.disabled = false;
      alert(`❌ No se pudo aprobar el descuento: ${err && err.message ? err.message : err}`);
    }
  },

  async handleRejectReferral(redemptionId, contextUsername = '') {
    const btnApprove = document.getElementById(`btn-approve-ref-${redemptionId}`);
    const btnReject = document.getElementById(`btn-reject-ref-${redemptionId}`);
    if (btnReject) {
      btnReject.disabled = true;
      btnReject.textContent = '⏳ Rechazando...';
    }
    if (btnApprove) btnApprove.disabled = true;

    try {
      await window.BulaPayDB.rejectReferralRedemption(redemptionId);
      await this.refreshPendingReferralsUI();

      if (typeof Swal !== 'undefined') {
        Swal.fire({
          icon: 'info',
          title: 'Solicitud Rechazada',
          text: 'El canje de referido fue marcado como rechazado y la campanita roja fue desactivada.',
          confirmButtonColor: '#10b981',
          background: '#0b132b',
          color: '#ffffff'
        });
      } else {
        alert('Solicitud de referido rechazada.');
      }
    } catch (err) {
      console.error('Error rechazando referido:', err);
      if (btnReject) {
        btnReject.disabled = false;
        btnReject.textContent = '✖ Rechazar';
      }
      if (btnApprove) btnApprove.disabled = false;
      alert(`❌ No se pudo rechazar la solicitud: ${err && err.message ? err.message : err}`);
    }
  },

  async openResetPwdModal(username) {
    let user = null;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        user = await window.BulaPayDB.getUserByUsername(username);
      }
    } catch(e) {}

    if (!user) {
      try {
        const all = (await window.BulaPayDB.getAllUsers()) || [];
        user = all.find(u => String(u.username).toLowerCase() === String(username).toLowerCase() || String(u.documentNumber) === String(username));
      } catch(e) {}
    }

    const displayName = user ? (user.name || user.username || username) : username;
    const docNum = user ? (user.documentNumber || user.username || username) : username;
    const defaultPwd = 'credi56';

    const newPwdInput = await window.showCrediPrompt(`🔑 Restablecer Contraseña para el usuario "${displayName}" (Cédula: ${docNum}):\n\nConfirma o ingresa la clave asignada:`, defaultPwd, "BulaPay");
    if (newPwdInput === null) return;

    const assignedPassword = newPwdInput.trim() || defaultPwd;

    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.updateUserPassword === 'function') {
        await window.BulaPayDB.updateUserPassword(username, assignedPassword);
      }
      if (window.BulaPayDB && typeof window.BulaPayDB.resetUserPasswordDirectly === 'function') {
        await window.BulaPayDB.resetUserPasswordDirectly(docNum || username, assignedPassword);
      }

      alert(`🎉 Contraseña restablecida exitosamente a: ${assignedPassword}\n\n👤 Usuario: ${displayName}\n💳 Cédula: ${docNum}`);

      if (typeof this.renderCurrentTab === 'function') {
        await this.renderCurrentTab();
      }
    } catch (err) {
      console.error("Fallo al actualizar contraseña:", err);
      alert(`❌ Error al actualizar la contraseña del usuario "${displayName}".`);
    }
  },

  async openEditUserModal(username) {
    let user = await window.BulaPayDB.getUserByUsername(username);
    if (!user) {
      const all = await window.BulaPayDB.getAllUsers();
      user = (all || []).find(u => u.username === username || u.documentNumber === username);
    }
    if (!user) {
      alert(`❌ No se encontró la información del usuario "${username}".`);
      return;
    }

    let modal = document.getElementById('modal-edit-user-sa');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-edit-user-sa';
      modal.style.cssText = 'display: none; position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.85); z-index: 2147483647; align-items: center; justify-content: center; padding: 1rem; box-sizing: border-box;';
      modal.innerHTML = `
        <div style="background: #1e293b; border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 12px; width: 100%; max-width: 480px; color: #fff; padding: 1.5rem; box-shadow: 0 20px 40px rgba(0,0,0,0.6); position: relative; max-height: 90vh; overflow-y: auto;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.25rem;">
            <h3 style="margin: 0; color: #60a5fa; font-size: 1.15rem; font-weight: 800; display: flex; align-items: center; gap: 0.5rem;">
              <span>✏️</span> Editar Perfil y Rol de Usuario
            </h3>
            <button id="btn-close-edit-user-sa" style="background: none; border: none; color: #94a3b8; font-size: 1.2rem; cursor: pointer;">✕</button>
          </div>
          <form id="form-edit-user-sa">
            <input type="hidden" id="edit-sa-target-username">
            <div style="margin-bottom: 0.85rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Usuario (ID / Cédula):</label>
              <input type="text" id="edit-sa-username" disabled style="width: 100%; padding: 0.55rem 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid #334155; border-radius: 8px; color: #94a3b8; font-size: 0.88rem; box-sizing: border-box;">
            </div>
            <div style="margin-bottom: 0.85rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Nombre Completo:</label>
              <input type="text" id="edit-sa-name" required style="width: 100%; padding: 0.6rem 0.75rem; background: #0f172a; border: 1px solid #334155; border-radius: 8px; color: #fff; font-size: 0.88rem; box-sizing: border-box;">
            </div>
            <div style="margin-bottom: 0.85rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #38bdf8; margin-bottom: 0.3rem;">Rol de Usuario (Jerarquía):</label>
              <select id="edit-sa-role" required style="width: 100%; padding: 0.65rem 0.75rem; background: #0f172a; border: 1px solid #38bdf8; border-radius: 8px; color: #fff; font-weight: 800; font-size: 0.9rem; box-sizing: border-box;">
                <option value="Usuario Supervisor">👔 Usuario Supervisor / Administrador</option>
                <option value="Agente Independiente">💼 Agente Independiente</option>
                <option value="Agente de Ruta">🛵 Agente de Ruta</option>
                <option value="Otros (Comercios, Compraventas, Mercados)">🏪 Otros (Comercios, Compraventas, Mercados)</option>
              </select>
            </div>
            <div style="margin-bottom: 0.85rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Teléfono / WhatsApp:</label>
              <input type="tel" id="edit-sa-phone" style="width: 100%; padding: 0.6rem 0.75rem; background: #0f172a; border: 1px solid #334155; border-radius: 8px; color: #fff; font-size: 0.88rem; box-sizing: border-box;">
            </div>
            <div style="margin-bottom: 1.25rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Fecha de Corte (YYYY-MM-DD):</label>
              <input type="date" id="edit-sa-corte" style="width: 100%; padding: 0.6rem 0.75rem; background: #0f172a; border: 1px solid #334155; border-radius: 8px; color: #fff; font-size: 0.88rem; box-sizing: border-box;">
            </div>
            <div style="display: flex; gap: 0.5rem; justify-content: flex-end;">
              <button type="button" id="btn-cancel-edit-user-sa" style="padding: 0.55rem 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #cbd5e1; font-weight: 700; cursor: pointer;">Cancelar</button>
              <button type="submit" style="padding: 0.55rem 1.25rem; background: linear-gradient(135deg, #3b82f6, #1d4ed8); border: none; border-radius: 8px; color: #fff; font-weight: 800; cursor: pointer; box-shadow: 0 4px 12px rgba(59, 130, 246, 0.4);">💾 Guardar Cambios</button>
            </div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);

      document.getElementById('btn-close-edit-user-sa').onclick = () => { modal.style.display = 'none'; };
      document.getElementById('btn-cancel-edit-user-sa').onclick = () => { modal.style.display = 'none'; };

      document.getElementById('form-edit-user-sa').onsubmit = async (e) => {
        e.preventDefault();
        const targetUsername = document.getElementById('edit-sa-target-username').value;
        const nameVal = document.getElementById('edit-sa-name').value.trim();
        const roleVal = document.getElementById('edit-sa-role').value;
        const phoneVal = document.getElementById('edit-sa-phone').value.trim();
        const corteVal = document.getElementById('edit-sa-corte').value;

        try {
          const updatePayload = {
            name: nameVal,
            role: roleVal,
            phone: phoneVal,
            company: nameVal,
            fecha_corte: corteVal
          };
          if (corteVal) {
            updatePayload.fecha_vencimiento = corteVal.includes('T') ? corteVal : `${corteVal}T23:59:59.999Z`;
          }

          await window.BulaPayDB.updateUserProfile(targetUsername, updatePayload);

          // Si se editó a 'erick26' o al usuario actual en sesión, actualizar de inmediato permisos y rol
          if (targetUsername === 'erick26' || targetUsername === '1121338578') {
            await window.BulaPayDB.updateUserProfile('erick26', { role: roleVal });
            await window.BulaPayDB.updateUserProfile('1121338578', { role: roleVal });
          }

          alert(`✅ Usuario "${targetUsername}" actualizado exitosamente en Supabase.\nNuevo rol: ${roleVal}`);
          modal.style.display = 'none';
          await window.superadminModule.renderCurrentTab();
        } catch (err) {
          console.error("Error al actualizar usuario:", err);
          alert('❌ Error al guardar la actualización en Supabase.');
        }
      };
    }

    document.getElementById('edit-sa-target-username').value = user.username;
    document.getElementById('edit-sa-username').value = `${user.username} (${user.documentNumber || 'Sin Documento'})`;
    document.getElementById('edit-sa-name').value = user.name || user.nombre_firmante || '';
    document.getElementById('edit-sa-role').value = user.role || 'Usuario Supervisor';
    document.getElementById('edit-sa-phone').value = user.phone || '';
    const canonVig = window.BulaPayDB && typeof window.BulaPayDB.getCanonicalVigenciaDate === 'function'
      ? window.BulaPayDB.getCanonicalVigenciaDate(user)
      : (user.fecha_vencimiento || user.fecha_corte);
    const initialCorteVal = canonVig ? (String(canonVig).includes('T') ? String(canonVig).split('T')[0] : String(canonVig)) : '';
    document.getElementById('edit-sa-corte').value = initialCorteVal;

    modal.style.display = 'flex';
  },

  // ----------------------------------------------------
  // OPCIÓN 2: MÓDULO CONTRATOS Y TÉRMINOS (AUDITORÍA & FIRMA DIGITAL)
  // ----------------------------------------------------
  async renderContractsTab(container) {
    container.innerHTML = `
      <div class="superadmin-card">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem;">
          <div>
            <h3 class="title-gradient" style="font-size: 1.3rem; margin-bottom: 0.25rem;">📜 Módulo de Contratos</h3>
            <p style="color: var(--text-secondary); font-size: 0.85rem;">Auditoría de acuerdos legales y firmas digitales.</p>
          </div>
          <input type="text" id="sa-contracts-search" placeholder="🔍 Buscar por documento..." style="padding: 0.5rem; width: 250px;">
        </div>
        <div id="sa-contracts-list-wrapper" style="overflow-x: auto;"></div>
      </div>
    `;

    const allUsers = await window.BulaPayDB.getAllUsers() || this.getFallbackUsers();
    const contractUsers = (allUsers || []).filter(u => this._isEligibleForSuperadminContracts(u));
    this.renderContractsTable(contractUsers);
    
    document.getElementById('sa-contracts-search').oninput = (e) => this.searchContractByDoc(e.target.value, contractUsers);
  },

  _isEligibleForSuperadminContracts(u) {
    if (!u) return false;
    const unameLower = String(u.username || '').trim().toLowerCase();
    const rawRole = String(u.role || u.rol || '').trim().toLowerCase();
    const normRole = rawRole.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    // Excluir superadmin maestro
    if (unameLower === 'admin' || normRole === 'superadmin' || normRole === 'superadministrador') {
      return false;
    }

    // Excluir explícitamente cualquier Agente de Ruta / Cobrador
    if (
      normRole === 'agente de ruta' ||
      normRole === 'agente_ruta' ||
      normRole === 'agente' ||
      normRole === 'agent' ||
      normRole === 'cobrador' ||
      normRole.includes('agente de ruta') ||
      normRole.includes('agente_ruta') ||
      normRole.includes('cobrador')
    ) {
      return false;
    }

    // Mostrar ÚNICAMENTE contratos de Supervisor o Agente Independiente
    const isSupervisor =
      normRole === 'usuario supervisor' ||
      normRole === 'supervisor' ||
      normRole === 'administrador' ||
      normRole === 'administrador de rutas' ||
      normRole.includes('supervisor');

    const isIndependent =
      normRole === 'agente independiente' ||
      normRole === 'agente_independiente' ||
      normRole === 'independiente' ||
      normRole.includes('independiente');

    return isSupervisor || isIndependent;
  },

  searchContractByDoc(query, users) {
    const q = String(query || '').trim().toLowerCase();
    const eligible = (users || []).filter(u => this._isEligibleForSuperadminContracts(u));
    const filtered = !q
      ? eligible
      : eligible.filter(u =>
          String(u.documentNumber || u.cedula || '').toLowerCase().includes(q) ||
          String(u.name || u.username || '').toLowerCase().includes(q)
        );
    this.renderContractsTable(filtered);
  },

  renderContractsTable(users) {
    const wrapper = document.getElementById('sa-contracts-list-wrapper');
    if (!wrapper) return;

    const eligibleUsers = (users || []).filter(u => this._isEligibleForSuperadminContracts(u));
    
    let html = `<table style="width:100%; border-collapse: collapse; font-size: 0.85rem;">
      <thead><tr style="border-bottom: 2px solid var(--border-color); color: var(--color-verde);">
        <th style="padding: 0.75rem;">Firmante</th><th style="padding: 0.75rem;">Documento</th><th style="padding: 0.75rem;">Sello</th><th style="padding: 0.75rem;">Acción</th>
      </tr></thead><tbody>`;

    if (eligibleUsers.length === 0) {
      html += `<tr><td colspan="4" style="padding: 1.5rem; text-align: center; color: #94a3b8;">No se encontraron contratos de Supervisores o Agentes Independientes.</td></tr>`;
    } else {
      eligibleUsers.forEach(u => {
        const hash = u.hash_firma_digital || `BULAPAY-SIG-${String(u.username || 'USER').toUpperCase()}-STAMP`;
        const doc = u.documentNumber || 'N/A';
        html += `
          <tr>
            <td style="padding: 0.75rem;">${u.name || u.username}</td>
            <td style="padding: 0.75rem;">${doc}</td>
            <td style="padding: 0.75rem; font-family: monospace;">${hash}</td>
            <td style="padding: 0.75rem;">
              <button class="btn btn-primary" onclick="superadminModule.openContractPDF('${encodeURIComponent(u.name || u.username)}', '${encodeURIComponent(doc)}', '${encodeURIComponent(new Date().toLocaleString())}', '${encodeURIComponent(hash)}')">🖨️ Ver / PDF</button>
            </td>
          </tr>`;
      });
    }
    html += `</tbody></table>`;
    wrapper.innerHTML = html;
  },

  openContractPDF(name, doc, date, hash) {
    const params = new URLSearchParams();
    params.set('name', decodeURIComponent(name));
    params.set('doc', decodeURIComponent(doc));
    params.set('date', decodeURIComponent(date));
    params.set('hash', decodeURIComponent(hash));

    const url = `terminos.html?${params.toString()}`;
    window.open(url, '_blank');
  },

  // ----------------------------------------------------
  // OPCIÓN 3: MÓDULO DE AVANCES Y MOVIMIENTOS (GRÁFICAS POR USUARIO)
  // ----------------------------------------------------
  advancesChartInstance: null,

  async renderAdvancesTab(container) {
    container.innerHTML = `
      <div class="superadmin-card" style="background: #0f172a !important; border: 1px solid rgba(168, 85, 247, 0.25) !important; border-radius: 14px; padding: 1.5rem; color: #f8fafc; box-shadow: 0 10px 30px -5px rgba(0, 0, 0, 0.5);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem;">
          <div>
            <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: rgba(168, 85, 247, 0.15); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.3rem 0.8rem; font-weight: 800; font-size: 0.78rem; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.06em; box-shadow: 0 0 12px rgba(168, 85, 247, 0.25);">
              ⚡ NÚCLEOS OPERATIVOS DE ALTO RANGO • MÓDULO ÉLITE FANTASMA
            </div>
            <h3 style="font-size: 1.45rem; font-weight: 900; margin-top: 0.5rem; margin-bottom: 0.25rem; background: linear-gradient(135deg, #c084fc 0%, #38bdf8 50%, #34d399 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 2px 8px rgba(168, 85, 247, 0.3));">📈 Módulo de Avances y Flujo de Núcleos Operativos</h3>
            <p style="color: #94a3b8; font-size: 0.85rem; margin: 0;">Supervisión estratégica exclusiva para <strong>Supervisores de Zona</strong>, <strong>Agentes Independientes</strong> y <strong>Comercios</strong> hasta Agosto 2026. <span style="color: #f43f5e; font-weight: 600;">(Agentes de Ruta Excluidos)</span></p>
          </div>
        </div>

        <!-- FILTROS Y CONTROLES DE AVANCES (100% DINÁMICO DESDE SUPABASE Y CREATED_AT REAL) -->
        <div style="background: linear-gradient(180deg, #0b132b 0%, #0f172a 100%); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 12px; padding: 1.25rem; margin-bottom: 1.5rem; display: flex; gap: 1rem; flex-wrap: wrap; align-items: center; justify-content: space-between; box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 8px 20px -5px rgba(0,0,0,0.5);">
          <div style="display: flex; gap: 1rem; flex-wrap: wrap; align-items: center;">
            <div>
              <label style="display: flex; align-items: center; gap: 0.35rem; font-size: 0.75rem; color: #c084fc; margin-bottom: 0.35rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em;">👑 Selector Élite de Núcleos Operativos:</label>
              <select id="sa-advances-user-select" onchange="superadminModule.handleAdvancesUserChange()" style="padding: 0.6rem 0.95rem; font-size: 0.85rem; border-radius: 8px; border: 1px solid rgba(168, 85, 247, 0.4); background: #1c2541; color: #ffffff; font-weight: 700; min-width: 280px; outline: none; box-shadow: 0 0 10px rgba(168, 85, 247, 0.15);">
                <option value="">Cargando usuarios desde Supabase...</option>
              </select>
            </div>

            <div>
              <label style="display: block; font-size: 0.75rem; color: #94a3b8; margin-bottom: 0.35rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">📅 Filtro de Rango / Meses Dinámico:</label>
              <select id="sa-advances-month-select" onchange="superadminModule.updateAdvancesChart(false)" style="padding: 0.6rem 0.95rem; font-size: 0.85rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: #1c2541; color: #ffffff; font-weight: 600; min-width: 240px; outline: none;">
                <option value="all">📅 Cargando meses dinámicos...</option>
              </select>
            </div>
          </div>

          <div style="background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 8px; padding: 0.6rem 1rem; font-size: 0.8rem; color: #c084fc; font-weight: 800; display: flex; align-items: center; gap: 0.4rem;">
            ⚡ Núcleos Auditados • Solo Lectura Real
          </div>
        </div>

        <!-- TARJETAS DE MÉTRICAS DEL USUARIO SELECCIONADO -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem;" id="sa-advances-metrics">
          <div style="background: #0b132b; border: 1px solid rgba(168, 85, 247, 0.2); border-radius: 12px; padding: 1rem;">
            <div style="font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 700;" id="adv-metric-total-title">Patrimonio Total</div>
            <div style="font-size: 1.5rem; font-weight: 800; color: #34d399;" id="adv-metric-total">$0</div>
          </div>
          <div style="background: #0b132b; border: 1px solid rgba(168, 85, 247, 0.2); border-radius: 12px; padding: 1rem;">
            <div style="font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 700;" id="adv-metric-avg-title">Intereses y Ganancias</div>
            <div style="font-size: 1.5rem; font-weight: 800; color: #60a5fa;" id="adv-metric-avg">$0</div>
          </div>
          <div style="background: #0b132b; border: 1px solid rgba(168, 85, 247, 0.2); border-radius: 12px; padding: 1rem;">
            <div style="font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 700;" id="adv-metric-peak-title">Crecimiento Promedio Mensual</div>
            <div style="font-size: 1.5rem; font-weight: 800; color: #fbbf24;" id="adv-metric-peak">$0 / mes</div>
          </div>
        </div>

        <!-- CONTENEDOR GRÁFICO CHART.JS -->
        <div style="background: #0b132b; border: 1px solid rgba(168, 85, 247, 0.2); border-radius: 12px; padding: 1.25rem;">
          <h4 style="font-size: 1rem; color: #ffffff; margin-bottom: 1rem; font-weight: 700;" id="sa-advances-chart-title">📈 Evolución Financiera Real</h4>
          <div style="position: relative; height: 350px; width: 100%;">
            <canvas id="saAdvancesCanvas"></canvas>
          </div>
        </div>
      </div>
    `;

    let allUsers = [];
    let allRoutes = [];
    let allPayments = [];
    let allCartones = [];
    let allClients = [];

    try {
      if (window.BulaPayDB) {
        if (typeof window.BulaPayDB.getAllUsers === 'function') allUsers = await window.BulaPayDB.getAllUsers();
        if (typeof window.BulaPayDB.getAllRoutes === 'function') allRoutes = await window.BulaPayDB.getAllRoutes();
        if (typeof window.BulaPayDB.getPayments === 'function') allPayments = await window.BulaPayDB.getPayments();
        if (typeof window.BulaPayDB.getAllCartones === 'function') allCartones = await window.BulaPayDB.getAllCartones();
        if (typeof window.BulaPayDB.getClients === 'function') allClients = await window.BulaPayDB.getClients();
      }
    } catch(e) {
      console.warn("Fallo al obtener datos desde Supabase para avances:", e);
    }

    if (!allUsers || !Array.isArray(allUsers) || allUsers.length === 0) {
      try {
        allUsers = this.getFallbackUsers();
      } catch(e) {
        allUsers = [];
      }
    }

    // Filtro Estricto por Rol Real desde Supabase
    const isAllowedRole = (u) => {
      if (!u || !u.role) return false;
      const role = u.role.toLowerCase().trim();

      // Exclusión estricta de Agentes de Ruta o Logísticos
      if (role.includes('ruta') || role.includes('logístico') || role.includes('logistico')) {
        return false;
      }

      // Inclusión permitida: Supervisor de Zona / Usuario Supervisor, Agente Independiente, Comercios / Otros
      const isSupervisor = role.includes('supervisor') || role.includes('master') || role.includes('admin');
      const isAgenteIndependiente = role.includes('agente independiente') || role.includes('independiente') || role === 'agente';
      const isComercioOtros = role.includes('comercio') || role.includes('compraventa') || role.includes('mercado') || role.includes('otros');

      return isSupervisor || isAgenteIndependiente || isComercioOtros;
    };

    const allowedUsers = allUsers.filter(isAllowedRole);
    this.cachedUsersForAdvances = allowedUsers;
    this.cachedRoutesForAdvances = allRoutes;
    this.cachedPaymentsForAdvances = allPayments;
    this.cachedCartonesForAdvances = allCartones;
    this.cachedClientsForAdvances = allClients;

    const userSelect = document.getElementById('sa-advances-user-select');
    if (userSelect) {
      userSelect.innerHTML = '';
      if (allowedUsers.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '⚠️ No hay usuarios con rol permitido registrados en Supabase';
        userSelect.appendChild(opt);
      } else {
        allowedUsers.forEach(u => {
          const opt = document.createElement('option');
          opt.value = u.id || u.username;
          opt.setAttribute('data-id', u.id || '');
          opt.setAttribute('data-username', u.username || '');
          
          const roleLower = (u.role || '').toLowerCase();
          let icon = '💼';
          if (roleLower.includes('supervisor') || roleLower.includes('master') || roleLower.includes('admin')) {
            icon = '👑';
          } else if (roleLower.includes('comercio') || roleLower.includes('compraventa') || roleLower.includes('mercado')) {
            icon = '🛒';
          }

          const docNum = u.documentNumber || u.document_number;
          const docType = u.documentType || u.document_type || 'CC';
          const docStr = docNum ? ` - ${docType}: ${docNum}` : '';
          const nameStr = u.name || u.nombre_completo || u.nombre_firmante || u.username;

          opt.textContent = `${icon} ${nameStr}${docStr} (${u.role})`;
          userSelect.appendChild(opt);
        });
      }
    }

    setTimeout(() => {
      this.updateAdvancesChart(true);
    }, 100);
  },

  handleAdvancesUserChange() {
    this.updateAdvancesChart(true);
  },

  async updateAdvancesChart(userChanged = false) {
    try {
      const canvas = document.getElementById('saAdvancesCanvas');
      if (!canvas || typeof Chart === 'undefined') return;

      const userSelect = document.getElementById('sa-advances-user-select');
      const monthSelect = document.getElementById('sa-advances-month-select');

      if (!userSelect) {
        console.warn("Elemento 'sa-advances-user-select' no existe en el DOM aún.");
        return;
      }

      const selectedUserVal = userSelect.value || '';
      if (!selectedUserVal) return;

      // 1. REPARAR EL FILTRO POR USUARIO (BÚSQUEDA EXACTA EN SUPABASE CACHED USERS)
      let found = null;
      if (this.cachedUsersForAdvances && Array.isArray(this.cachedUsersForAdvances) && this.cachedUsersForAdvances.length > 0) {
        found = this.cachedUsersForAdvances.find(u => 
          String(u.id || '').toLowerCase() === selectedUserVal.toLowerCase() ||
          String(u.username || '').toLowerCase() === selectedUserVal.toLowerCase() ||
          String(u.user_id || '').toLowerCase() === selectedUserVal.toLowerCase()
        );
      }

      const nameStr = found ? (found.name || found.nombre_completo || found.nombre_firmante || found.username) : selectedUserVal;
      const roleStr = found ? (found.role || 'Núcleo Operativo') : 'Usuario';
      const uName = found ? String(found.username || selectedUserVal).toLowerCase() : selectedUserVal.toLowerCase();
      const uDoc = found ? (found.documentNumber || found.document_number || '').toString().trim() : '';
      const uId = found ? String(found.id || found.user_id || '').toString().trim() : '';

      const routes = Array.isArray(this.cachedRoutesForAdvances) ? this.cachedRoutesForAdvances : [];
      const payments = Array.isArray(this.cachedPaymentsForAdvances) ? this.cachedPaymentsForAdvances : [];
      const cartones = Array.isArray(this.cachedCartonesForAdvances) ? this.cachedCartonesForAdvances : [];
      const clients = Array.isArray(this.cachedClientsForAdvances) ? this.cachedClientsForAdvances : [];

      // Resolver la ruta asignada al agente (routeId)
      let targetRouteId = found ? (found.routeId || found.route_id) : null;
      if (!targetRouteId && routes.length > 0) {
        const matchingRoute = routes.find(r => 
          (r.agentUsername && String(r.agentUsername).toLowerCase() === uName) ||
          (r.username && String(r.username).toLowerCase() === uName) ||
          (r.agent_id && (String(r.agent_id) === uId || String(r.agent_id).toLowerCase() === uName)) ||
          (r.supervisor_id && (String(r.supervisor_id).toLowerCase() === uName || String(r.supervisor_id) === uId))
        );
        if (matchingRoute) {
          targetRouteId = matchingRoute.id || matchingRoute.routeId || matchingRoute.route_id;
        }
      }

      // CONSULTAR CAJA Y CARTERA/INTERESES REALES DESDE SUPABASE VIA BulaPayDB PASANDO EL USUARIO SELECCIONADO
      let rawCaja = 0;
      let rawCartera = 0;
      let rawIntereses = 0;

      if (window.BulaPayDB) {
        if (typeof window.BulaPayDB.getLiquidCash === 'function') {
          try {
            const resCaja = await window.BulaPayDB.getLiquidCash(targetRouteId, found);
            rawCaja = Number(resCaja) || 0;
          } catch (e) {
            console.error("Error consultando getLiquidCash en updateAdvancesChart:", e);
          }
        }
        if (typeof window.BulaPayDB.getDashboardFinancialMetrics === 'function') {
          try {
            const metrics = await window.BulaPayDB.getDashboardFinancialMetrics(targetRouteId, found);
            if (metrics) {
              rawCartera = Number(metrics.carteraEnCalle) || 0;
              rawIntereses = Number(metrics.interesesActivos) || 0;
            }
          } catch (e) {
            console.error("Error consultando getDashboardFinancialMetrics en updateAdvancesChart:", e);
          }
        }
      }

      // VALIDACIÓN DE NULOS Y NÚMEROS SEGUROS
      const cajaLiquid = (isNaN(rawCaja) || !isFinite(rawCaja)) ? 0 : Math.round(rawCaja);
      const carteraEnCalle = (isNaN(rawCartera) || !isFinite(rawCartera)) ? 0 : Math.round(rawCartera);
      const interesesActivos = (isNaN(rawIntereses) || !isFinite(rawIntereses)) ? 0 : Math.round(rawIntereses);

      // Validar Actividad Real en Supabase (Rutas, Pagos, Cartones, Clientes) para el usuario seleccionado
      const userRoutes = routes.filter(r => 
        (r.agentUsername && String(r.agentUsername).toLowerCase() === uName) ||
        (r.supervisor_id && (String(r.supervisor_id).toLowerCase() === uName || String(r.supervisor_id) === uId)) ||
        (r.username && String(r.username).toLowerCase() === uName) ||
        (r.agent_id && (String(r.agent_id) === uId || String(r.agent_id).toLowerCase() === uName))
      );

      const userPayments = payments.filter(p => 
        (p.agent_id && (String(p.agent_id).toLowerCase() === uName || String(p.agent_id) === uId)) ||
        (p.supervisor_id && (String(p.supervisor_id).toLowerCase() === uName || String(p.supervisor_id) === uId)) ||
        (uDoc && p.clientCedula && String(p.clientCedula) === uDoc)
      );

      const userCartones = cartones.filter(c => 
        (c.agent_id && (String(c.agent_id).toLowerCase() === uName || String(c.agent_id) === uId)) ||
        (c.supervisor_id && (String(c.supervisor_id).toLowerCase() === uName || String(c.supervisor_id) === uId)) ||
        (uDoc && c.clientCedula && String(c.clientCedula) === uDoc)
      );

      const userClients = clients.filter(c => 
        (c.agentUsername && String(c.agentUsername).toLowerCase() === uName) ||
        (c.supervisor_id && (String(c.supervisor_id).toLowerCase() === uName || String(c.supervisor_id) === uId)) ||
        (uDoc && c.cedula && String(c.cedula) === uDoc)
      );

      const hasRealActivity = (cajaLiquid > 0 || carteraEnCalle > 0 || interesesActivos > 0 || userRoutes.length > 0 || userPayments.length > 0 || userCartones.length > 0 || userClients.length > 0);

      // 2. DETERMINAR FECHA DE CREACIÓN REAL DEL AGENTE (created_at)
      let creationDate = null;
      if (found) {
        const rawD = found.created_at || found.createdAt || found.fecha_creacion || found.fecha_registro;
        if (rawD) {
          const pDate = new Date(rawD);
          if (pDate && !isNaN(pDate.getTime())) creationDate = pDate;
        }
      }

      if (!creationDate) {
        const dates = [];
        userCartones.forEach(c => { const d = c.created_at || c.fecha_creacion || c.fecha; if (d) dates.push(new Date(d)); });
        userPayments.forEach(p => { const d = p.created_at || p.fecha_pago || p.fecha || p.date; if (d) dates.push(new Date(d)); });
        userRoutes.forEach(r => { const d = r.created_at || r.fecha; if (d) dates.push(new Date(d)); });
        const valid = dates.filter(d => d && !isNaN(d.getTime()));
        if (valid.length > 0) {
          creationDate = new Date(Math.min(...valid.map(d => d.getTime())));
        } else {
          creationDate = new Date();
        }
      }

      // 3. GENERAR MESES DINÁMICOS DESDE CREATED_AT HASTA HOY
      const now = new Date();
      const monthNamesEs = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
      ];

      let startYear = (creationDate && !isNaN(creationDate.getFullYear())) ? creationDate.getFullYear() : now.getFullYear();
      let startMonth = (creationDate && !isNaN(creationDate.getMonth())) ? creationDate.getMonth() : now.getMonth();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth();

      if (startYear > currentYear || (startYear === currentYear && startMonth > currentMonth)) {
        startYear = currentYear;
        startMonth = currentMonth;
      }

      const generatedMonths = [];
      let y = startYear;
      let m = startMonth;

      while (y < currentYear || (y === currentYear && m <= currentMonth)) {
        const key = `${y}-${String(m + 1).padStart(2, '0')}`;
        const label = `${monthNamesEs[m]} ${y}`;
        const endOfMonth = new Date(y, m + 1, 0, 23, 59, 59, 999);

        generatedMonths.push({
          key,
          label,
          year: y,
          month: m,
          monthName: monthNamesEs[m],
          endOfMonth,
          accumulated: 0,
          flow: 0
        });

        m++;
        if (m > 11) {
          m = 0;
          y++;
        }
      }

      if (generatedMonths.length === 0) {
        generatedMonths.push({
          key: `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`,
          label: `${monthNamesEs[currentMonth]} ${currentYear}`,
          year: currentYear,
          month: currentMonth,
          monthName: monthNamesEs[currentMonth],
          endOfMonth: new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999),
          accumulated: 0,
          flow: 0
        });
      }

      // 4. ACTUALIZAR SELECTOR DE MESES DINÁMICO
      if (monthSelect && (userChanged || monthSelect.options.length <= 1 || monthSelect.getAttribute('data-user') !== uName)) {
        const prevVal = monthSelect.value;
        monthSelect.setAttribute('data-user', uName);
        monthSelect.innerHTML = '';

        const firstMoLabel = generatedMonths[0].label;
        const lastMoLabel = generatedMonths[generatedMonths.length - 1].label;
        const rangeStr = generatedMonths.length > 1 ? `${firstMoLabel} - ${lastMoLabel}` : firstMoLabel;

        const optAll = document.createElement('option');
        optAll.value = 'all';
        optAll.textContent = `📅 Histórico Completo (${rangeStr})`;
        monthSelect.appendChild(optAll);

        [...generatedMonths].reverse().forEach(mo => {
          const opt = document.createElement('option');
          opt.value = mo.key;
          opt.textContent = `🗓️ ${mo.label}`;
          monthSelect.appendChild(opt);
        });

        if (!userChanged && prevVal && (prevVal === 'all' || generatedMonths.some(mo => mo.key === prevVal))) {
          monthSelect.value = prevVal;
        } else {
          monthSelect.value = 'all';
        }
      }

      const selectedMonthFilter = monthSelect ? monthSelect.value : 'all';

      // 5. MATEMÁTICA DE NEGOCIO EXACTA Y CÁLCULO DE LAS TARJETAS SOLICITADAS
      // Tarjeta 1 ('Patrimonio Total'): Caja + Cartera en Calle + Intereses Activos
      const patrimonioTotalActual = Math.max(0, cajaLiquid + carteraEnCalle + interesesActivos);

      // Tarjeta 2 ('Intereses y Ganancias'): Total de Intereses Activos
      const interesesActivosActual = Math.max(0, interesesActivos);

      // Tarjeta 3 ('Crecimiento Promedio Mensual'): DIVISIÓN SEGURA SIN NaN NI DIVISIONES POR CERO
      let monthsCount = 1;
      if (creationDate && !isNaN(creationDate.getTime())) {
        const cY = creationDate.getFullYear();
        const cM = creationDate.getMonth();
        if (!isNaN(cY) && !isNaN(cM)) {
          monthsCount = (currentYear - cY) * 12 + (currentMonth - cM) + 1;
        }
      }
      if (isNaN(monthsCount) || !isFinite(monthsCount) || monthsCount < 1) {
        monthsCount = 1;
      }

      const totalParaDividir = hasRealActivity ? patrimonioTotalActual : 0;
      let crecimientoPromedioMensual = 0;
      if (monthsCount > 0 && !isNaN(totalParaDividir)) {
        crecimientoPromedioMensual = Math.round(totalParaDividir / monthsCount);
      }
      if (isNaN(crecimientoPromedioMensual) || !isFinite(crecimientoPromedioMensual)) {
        crecimientoPromedioMensual = 0;
      }

      // Calcular montos dinámicos por mes para la gráfica
      if (hasRealActivity && generatedMonths.length > 0) {
        generatedMonths.forEach((mo, idx) => {
          if (idx === generatedMonths.length - 1) {
            mo.accumulated = patrimonioTotalActual;
          } else {
            let capitalUpToMo = 0;
            let collectedUpToMo = 0;

            userCartones.forEach(c => {
              const rawD = c.created_at || c.fecha_creacion || c.fecha;
              if (rawD) {
                const d = new Date(rawD);
                if (d && !isNaN(d.getTime()) && d <= mo.endOfMonth) {
                  capitalUpToMo += Number(c.monto_prestamo || c.amount || c.total_a_pagar || 0);
                }
              } else {
                capitalUpToMo += Number(c.monto_prestamo || c.amount || 0);
              }
            });

            userPayments.forEach(p => {
              const rawD = p.created_at || p.fecha_pago || p.fecha || p.date;
              if (rawD) {
                const d = new Date(rawD);
                if (d && !isNaN(d.getTime()) && d <= mo.endOfMonth) {
                  collectedUpToMo += Number(p.amount || p.monto || p.valor || 0);
                }
              } else {
                collectedUpToMo += Number(p.amount || p.monto || p.valor || 0);
              }
            });

            mo.accumulated = Math.max(0, capitalUpToMo - collectedUpToMo + cajaLiquid);
          }

          if (idx === 0) {
            mo.flow = mo.accumulated;
          } else {
            const prevMo = generatedMonths[idx - 1];
            mo.flow = mo.accumulated - prevMo.accumulated;
          }
        });
      }

      // 6. EVALUAR SELECCIÓN DE FILTRO Y ACTUALIZAR TARJETAS Y DOM
      let chartMonths = [];
      if (selectedMonthFilter === 'all') {
        chartMonths = [...generatedMonths];
      } else {
        const match = generatedMonths.find(m => m.key === selectedMonthFilter);
        if (match) {
          chartMonths = [match];
        } else {
          chartMonths = [...generatedMonths];
        }
      }

      // Actualizar Tarjetas UI con los nombres y valores exactos solicitados
      const metricTotalTitleEl = document.getElementById('adv-metric-total-title');
      const metricAvgTitleEl = document.getElementById('adv-metric-avg-title');
      const metricPeakTitleEl = document.getElementById('adv-metric-peak-title');

      const metricTotalEl = document.getElementById('adv-metric-total');
      const metricAvgEl = document.getElementById('adv-metric-avg');
      const metricPeakEl = document.getElementById('adv-metric-peak');
      const titleEl = document.getElementById('sa-advances-chart-title');

      if (metricTotalTitleEl) metricTotalTitleEl.textContent = 'Patrimonio Total';
      if (metricAvgTitleEl) metricAvgTitleEl.textContent = 'Intereses y Ganancias';
      if (metricPeakTitleEl) metricPeakTitleEl.textContent = 'Crecimiento Promedio Mensual';

      if (metricTotalEl) metricTotalEl.textContent = '$' + (hasRealActivity ? patrimonioTotalActual : 0).toLocaleString('es-CO');
      if (metricAvgEl) metricAvgEl.textContent = '$' + (hasRealActivity ? interesesActivosActual : 0).toLocaleString('es-CO');
      if (metricPeakEl) metricPeakEl.textContent = '$' + (hasRealActivity ? crecimientoPromedioMensual : 0).toLocaleString('es-CO') + ' / mes';

      const firstChartLabel = chartMonths[0] ? chartMonths[0].label : '';
      const lastChartLabel = chartMonths[chartMonths.length - 1] ? chartMonths[chartMonths.length - 1].label : '';
      const chartRangeLabel = chartMonths.length > 1 ? `${firstChartLabel} - ${lastChartLabel}` : firstChartLabel;

      if (titleEl) {
        if (hasRealActivity) {
          titleEl.textContent = `📈 Evolución Financiera Real: ${nameStr} (${chartRangeLabel})`;
        } else {
          titleEl.textContent = `📊 Balance de Actividad: ${nameStr} - Sin Movimientos Registrados ($0)`;
        }
      }

      // 7. RENDERIZAR GRÁFICA EN CHART.JS (SINCRONIZACIÓN CON PATRIMONIO TOTAL)
      if (this.advancesChartInstance) {
        try { this.advancesChartInstance.destroy(); } catch(e) {}
      }

      const chartLabels = chartMonths.map(m => m.label);
      const chartFlowData = chartMonths.map(m => (isNaN(m.accumulated) ? 0 : m.accumulated));
      const chartNetFlowData = chartMonths.map(m => (isNaN(m.flow) ? 0 : m.flow));

      const ctx = canvas.getContext('2d');
      this.advancesChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: chartLabels,
          datasets: [
            {
              label: 'Patrimonio Total ($ COP)',
              data: chartFlowData,
              borderColor: '#34d399',
              backgroundColor: 'rgba(52, 211, 153, 0.15)',
              fill: true,
              tension: 0.35,
              borderWidth: 3,
              pointRadius: 5,
              pointBackgroundColor: '#34d399'
            },
            {
              label: 'Crecimiento del Mes ($ COP)',
              data: chartNetFlowData,
              borderColor: '#60a5fa',
              backgroundColor: 'rgba(96, 165, 250, 0.15)',
              fill: true,
              tension: 0.35,
              borderWidth: 2,
              pointRadius: 4,
              pointBackgroundColor: '#60a5fa'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: true, labels: { color: '#f8fafc', font: { weight: 'bold' } } },
            tooltip: {
              callbacks: {
                label: function(context) {
                  return ' ' + context.dataset.label + ': $' + Number(context.raw || 0).toLocaleString('es-CO');
                }
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              ticks: {
                color: '#94a3b8',
                callback: function(v) { return '$' + Number(v || 0).toLocaleString('es-CO'); }
              },
              grid: { color: '#334155' }
            },
            x: {
              ticks: { color: '#f8fafc', font: { weight: 'bold' } },
              grid: { color: '#334155' }
            }
          }
        }
      });
    } catch (err) {
      console.error("Error al actualizar la gráfica de avances:", err);
    }
  },

  async openChangeSuperadminPwdModal() {
    const currentPwd = await window.showCrediPrompt('🔐 Ingresa la contraseña actual de Superadministrador:', '', "BulaPay");
    if (currentPwd === null) return;

    if (currentPwd !== this.getSuperadminPassword()) {
      alert('❌ Contraseña actual incorrecta.');
      return;
    }

    const newPwd = await window.showCrediPrompt('🔑 Ingresa la NUEVA contraseña para Superadministrador:', '', "BulaPay");
    if (!newPwd || newPwd.trim() === '') {
      alert('⚠️ La contraseña no puede estar vacía.');
      return;
    }

    this.setSuperadminPassword(newPwd.trim());
    alert('🎉 Contraseña de Superadministrador actualizada correctamente.');
  },

  getSupportEmail() {
    return localStorage.getItem('credi_support_email') || 'soporte.bulapay.oficial@gmail.com';
  },

  saveSupportEmail() {
    const input = document.getElementById('sa-support-email-input');
    const val = input ? input.value.trim() : '';
    if (!val || !val.includes('@')) {
      alert('⚠️ Por favor ingresa un correo electrónico válido.');
      return;
    }
    localStorage.setItem('credi_support_email', val);
    alert(`🎉 Correo oficial de soporte actualizado exitosamente a: ${val}\n\nLos reportes y enlaces "Contáctanos" ahora se dirigirán automáticamente a esta dirección.`);
  },

  // ==========================================
  // ==========================================
  // PESTAÑA 5: SOPORTE Y MENSAJES DIRECTOS (MENSAGERÍA NATIVA SUPABASE)
  // ==========================================
  _escapeSupportHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  _formatSupportCategoryLabel(category) {
    const raw = String(category || '').trim();
    const map = {
      hablar_asesor: 'Hablar con un asesor',
      perdida_contrasena: 'Pérdida de Contraseña',
      soporte_tecnico: 'Soporte técnico',
      otros: 'Otros'
    };
    return map[raw.toLowerCase()] || raw || 'General';
  },

  _updateSupportBadges(tickets) {
    const list = Array.isArray(tickets) ? tickets : [];
    const pendingCount = list.filter(t => !t.status || t.status === 'Pendiente').length;
    const bellBadge = document.getElementById('sa-bell-badge');
    const tabBadge = document.getElementById('sa-tab-support-badge');
    const drawerBadge = document.getElementById('sa-drawer-support-badge');

    [bellBadge, tabBadge, drawerBadge].forEach(badge => {
      if (badge) {
        if (pendingCount > 0) {
          badge.textContent = pendingCount;
          badge.style.display = 'inline-block';
        } else {
          badge.style.display = 'none';
        }
      }
    });

    return pendingCount;
  },

  async renderSupportTab(container) {
    container.innerHTML = `
      <div class="superadmin-card" style="background: #0f172a !important; border: 1px solid rgba(168, 85, 247, 0.25) !important; border-radius: 14px; padding: 1.5rem; color: #f8fafc; box-shadow: 0 10px 30px -5px rgba(0, 0, 0, 0.5);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem;">
          <div>
            <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.3rem 0.8rem; font-weight: 800; font-size: 0.78rem; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.06em;">
              💬 MENSAJERÍA DIRECTA SUPABASE (SIN CORREO EXTERNO)
            </div>
            <h3 style="font-size: 1.45rem; font-weight: 900; margin-top: 0.5rem; margin-bottom: 0.25rem; background: linear-gradient(135deg, #38bdf8 0%, #a855f7 50%, #34d399 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;">💬 Centro de Soporte e Inquietudes Nativas</h3>
            <p style="color: #94a3b8; font-size: 0.85rem; margin: 0;">Recepción directa de solicitudes enviadas desde la aplicación en tiempo real.</p>
          </div>
          <div>
            <button onclick="superadminModule.loadSupportTickets()" style="padding: 0.6rem 1.1rem; background: linear-gradient(135deg, #38bdf8 0%, #0284c7 100%); border: none; color: #ffffff; font-weight: 800; border-radius: 8px; cursor: pointer; font-size: 0.85rem; display: flex; align-items: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(56, 189, 248, 0.3);">
              🔄 Actualizar Mensajes
            </button>
          </div>
        </div>

        <!-- TARJETAS DE MÉTRICAS DE SOPORTE -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin-bottom: 1.5rem;">
          <div style="background: #0b132b; border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 12px; padding: 1.1rem; display: flex; align-items: center; justify-content: space-between;">
            <div>
              <div style="font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 700;">Total de Mensajes</div>
              <div style="font-size: 1.6rem; font-weight: 900; color: #ffffff;" id="sa-supp-count-total">0</div>
            </div>
            <div style="font-size: 2rem;">📬</div>
          </div>
          <div style="background: #0b132b; border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 12px; padding: 1.1rem; display: flex; align-items: center; justify-content: space-between;">
            <div>
              <div style="font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 700;">Pendientes de Atención</div>
              <div style="font-size: 1.6rem; font-weight: 900; color: #fbbf24;" id="sa-supp-count-pending">0</div>
            </div>
            <div style="font-size: 2rem;">⏳</div>
          </div>
          <div style="background: #0b132b; border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 12px; padding: 1.1rem; display: flex; align-items: center; justify-content: space-between;">
            <div>
              <div style="font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 700;">Resueltos / Atendidos</div>
              <div style="font-size: 1.6rem; font-weight: 900; color: #34d399;" id="sa-supp-count-resolved">0</div>
            </div>
            <div style="font-size: 2rem;">✅</div>
          </div>
        </div>

        <!-- TABLA DE GESTIÓN DE TICKETS -->
        <div style="background: #0b132b; border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; overflow: hidden;">
          <div class="sa-support-table-topbar" style="padding: 0.9rem 1.25rem; background: rgba(255,255,255,0.03); border-bottom: 1px solid rgba(255,255,255,0.08); font-weight: 700; color: #f8fafc; font-size: 0.95rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;">
            <span>📋 Registros de Mensajería Interna de Soporte</span>
            <button type="button" id="btn-sa-mensajes-apoyo" class="sa-btn-mensajes-apoyo" onclick="superadminModule.openMensajesApoyoModal()">
              <span>💬</span>
              <span>Mensajes de Apoyo</span>
            </button>
          </div>
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 0.85rem; min-width: 900px;">
              <thead>
                <tr style="background: #1c2541; border-bottom: 1px solid rgba(255,255,255,0.1); color: #38bdf8; text-transform: uppercase; font-size: 0.75rem; letter-spacing: 0.05em;">
                  <th style="padding: 0.9rem 1rem;">📅 Fecha / Hora</th>
                  <th style="padding: 0.9rem 1rem;">👤 Usuario / Cédula</th>
                  <th style="padding: 0.9rem 1rem;">🏷️ Rol / Cargo</th>
                  <th style="padding: 0.9rem 1rem;">📱 WhatsApp</th>
                  <th style="padding: 0.9rem 1rem;">💬 Mensaje / Inquietud</th>
                  <th style="padding: 0.9rem 1rem;">📌 Estado</th>
                  <th style="padding: 0.9rem 1rem; text-align: center;">⚡ Acciones</th>
                </tr>
              </thead>
              <tbody id="sa-support-table-body">
                <tr>
                  <td colspan="7" style="padding: 2rem; text-align: center; color: #94a3b8;">Cargando mensajes de soporte de Supabase...</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    this.subscribeSupportTicketsRealtime();
    await this.loadSupportTickets();
  },

  _getMensajesApoyoTemplates() {
    return [
      {
        id: 'cambio_temporal',
        title: '🔑 Cambio Temporal de Contraseña',
        text: 'Hola, validamos tu identidad en BulaPay. Tu contraseña temporal es: [ESCRIBIR_CLAVE]. Ingresa a bulapay.online y cámbiala por una personal desde el ícono de perfil junto a tu nombre.'
      },
      {
        id: 'bienvenida_activacion',
        title: '🎉 Bienvenida y Activación',
        text: '¡Bienvenido a BulaPay! Tu cuenta ya está activa en bulapay.online. Revisa la campanita de notificaciones dentro de la app para ver los videos cortos de capacitación.'
      },
      {
        id: 'recordatorio_vencimiento',
        title: '⏳ Recordatorio de Vencimiento',
        text: 'Hola, te recordamos que tu suscripción mensual en BulaPay vence en pocos días. Realiza tu pago a tiempo para evitar bloqueos en tus rutas.'
      },
      {
        id: 'cuenta_mora',
        title: '⚠️ Cuenta en Mora / Reactivación',
        text: 'Hola, tu cuenta en BulaPay presenta suscripción vencida. Envíanos tu comprobante de pago por aquí para reactivar tus rutas de inmediato.'
      },
      {
        id: 'confirmacion_pago',
        title: '✅ Confirmación de Pago de Ciclo',
        text: '¡Pago recibido! Hemos renovado tu suscripción en BulaPay por 30 días más. Gracias por seguir trabajando con nosotros.'
      },
      {
        id: 'descuento_referido',
        title: '🎁 Descuento Aplicado por Referido',
        text: '¡Felicidades! Aplicamos tu 10% de descuento en este ciclo de BulaPay por referir un nuevo cliente. Sigue recomendándonos y gana más beneficios.'
      },
      {
        id: 'instalar_pwa',
        title: '📱 Instalar BulaPay en el Celular',
        text: "Para abrir BulaPay como aplicación desde tu pantalla de inicio: entra a bulapay.online en Chrome o Safari, toca Compartir/Menú y elige 'Agregar a pantalla de inicio'."
      },
      {
        id: 'capacitacion_pagos_masivos',
        title: '🎓 Capacitación en Pagos Masivos',
        text: '¿Necesitas agilizar el cobro diario? Entra a la campanita de notificaciones en tu panel de BulaPay y mira el video corto de 30 segundos sobre cómo usar Pagos Masivos.'
      },
      {
        id: 'seguimiento_soporte',
        title: '🛠️ Seguimiento de Soporte Técnico',
        text: 'Recibimos tu reporte en BulaPay y ya estamos revisándolo. En breve te confirmamos la solución por este medio.'
      },
      {
        id: 'invitacion_comercial',
        title: '🚀 Invitación Comercial / Demo',
        text: 'Hola, conoce BulaPay: controla tus cobros, rutas, cierre de caja y lista negra desde el celular sin cartones de papel. Escríbenos y te activamos tu prueba gratis.'
      }
    ];
  },

  openMensajesApoyoModal(prefillPhone = '') {
    let modal = document.getElementById('modal-sa-mensajes-apoyo');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-sa-mensajes-apoyo';
      modal.className = 'sa-apoyo-modal-overlay';

      const templates = this._getMensajesApoyoTemplates();
      const cardsHtml = templates.map((tpl, idx) => `
        <div class="sa-apoyo-card">
          <div class="sa-apoyo-card-header">
            <span class="sa-apoyo-card-num">${idx + 1}</span>
            <h4 class="sa-apoyo-card-title">${this._escapeSupportHtml(tpl.title)}</h4>
          </div>
          <textarea id="sa-apoyo-text-${tpl.id}" class="sa-apoyo-textarea" rows="3" spellcheck="true">${this._escapeSupportHtml(tpl.text)}</textarea>
          <div class="sa-apoyo-card-actions">
            <button type="button" class="sa-apoyo-btn-copy" onclick="superadminModule.copyMensajeApoyo('${tpl.id}', this)">
              📋 Copiar
            </button>
            <button type="button" class="sa-apoyo-btn-wa" onclick="superadminModule.sendMensajeApoyoWhatsApp('${tpl.id}')">
              📲 Enviar por WhatsApp
            </button>
          </div>
        </div>
      `).join('');

      modal.innerHTML = `
        <div class="sa-apoyo-modal-card" role="dialog" aria-modal="true" aria-labelledby="sa-apoyo-modal-title">
          <div class="sa-apoyo-modal-header">
            <div>
              <h3 id="sa-apoyo-modal-title" class="sa-apoyo-modal-title">💬 Plantillas de Mensajes de Apoyo (WhatsApp)</h3>
              <p class="sa-apoyo-modal-subtitle">Edita, copia o envía respuestas rápidas por WhatsApp en un clic.</p>
            </div>
            <button type="button" class="sa-apoyo-modal-close" onclick="superadminModule.closeMensajesApoyoModal()" aria-label="Cerrar">&times;</button>
          </div>

          <div class="sa-apoyo-phone-bar">
            <label for="sa-apoyo-wa-number" class="sa-apoyo-phone-label">📱 Número de WhatsApp destino (opcional)</label>
            <div class="sa-apoyo-phone-input-wrap">
              <span class="sa-apoyo-phone-prefix">+57</span>
              <input type="tel" id="sa-apoyo-wa-number" class="sa-apoyo-phone-input" inputmode="numeric" placeholder="Ej. 3001234567 (vacío para elegir contacto en WhatsApp)" oninput="superadminModule.saveLastApoyoPhone(this.value)">
              <button type="button" class="sa-apoyo-phone-clear" onclick="superadminModule.clearLastApoyoPhone()" title="Limpiar número" aria-label="Limpiar número">✕</button>
            </div>
          </div>

          <div class="sa-apoyo-list">
            ${cardsHtml}
          </div>
        </div>
      `;

      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeMensajesApoyoModal();
      });
      document.body.appendChild(modal);
    }

    const phoneInput = document.getElementById('sa-apoyo-wa-number');
    if (phoneInput) {
      if (prefillPhone) {
        phoneInput.value = String(prefillPhone).trim();
        this.saveLastApoyoPhone(phoneInput.value);
      } else {
        try {
          const lastSaved = localStorage.getItem('bulapay_sa_support_last_wa') || '';
          if (lastSaved) phoneInput.value = lastSaved;
        } catch (e) {}
      }
    }

    modal.classList.add('active');
  },

  closeMensajesApoyoModal() {
    const modal = document.getElementById('modal-sa-mensajes-apoyo');
    if (modal) modal.classList.remove('active');
  },

  saveLastApoyoPhone(val) {
    try {
      const clean = String(val || '').trim();
      if (clean) {
        localStorage.setItem('bulapay_sa_support_last_wa', clean);
      } else {
        localStorage.removeItem('bulapay_sa_support_last_wa');
      }
    } catch (e) {}
  },

  clearLastApoyoPhone() {
    const phoneInput = document.getElementById('sa-apoyo-wa-number');
    if (phoneInput) {
      phoneInput.value = '';
      phoneInput.focus();
    }
    this.saveLastApoyoPhone('');
  },

  async copyMensajeApoyo(templateId, btnEl) {
    const ta = document.getElementById(`sa-apoyo-text-${templateId}`);
    const text = ta ? ta.value : '';
    if (!text) return;

    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (e) {}

    if (!copied && ta) {
      try {
        ta.focus();
        ta.select();
        document.execCommand('copy');
        copied = true;
      } catch (e) {}
    }

    if (btnEl) {
      const origHtml = btnEl.dataset.origHtml || btnEl.innerHTML;
      btnEl.dataset.origHtml = origHtml;
      btnEl.innerHTML = '✅ Copiado';
      btnEl.classList.add('is-copied');
      clearTimeout(btnEl._copyTimer);
      btnEl._copyTimer = setTimeout(() => {
        btnEl.innerHTML = origHtml;
        btnEl.classList.remove('is-copied');
      }, 1800);
    }
  },

  sendMensajeApoyoWhatsApp(templateId) {
    const ta = document.getElementById(`sa-apoyo-text-${templateId}`);
    const text = ta ? ta.value.trim() : '';
    if (!text) return;

    const rawPhone = (document.getElementById('sa-apoyo-wa-number')?.value || '').trim();
    const digits = rawPhone.replace(/\D/g, '');
    const encoded = encodeURIComponent(text);

    let url = `https://wa.me/?text=${encoded}`;
    if (digits) {
      this.saveLastApoyoPhone(rawPhone);
      const waNumber = (digits.startsWith('57') && digits.length >= 12) ? digits : `57${digits}`;
      url = `https://wa.me/${waNumber}?text=${encoded}`;
    }

    window.open(url, '_blank', 'noopener,noreferrer');
  },

  async loadSupportTickets(options = {}) {
    const tbody = document.getElementById('sa-support-table-body');
    if (!tbody) return;

    if (!options.silent) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="padding: 2rem; text-align: center; color: #94a3b8;">⏳ Consultando mensajes de soporte en Supabase...</td>
        </tr>
      `;
    }

    let tickets = [];
    try {
      if (!window.BulaPayDB || typeof window.BulaPayDB.getSupportTickets !== 'function') {
        throw new Error('Módulo de base de datos BulaPayDB no disponible.');
      }
      tickets = await window.BulaPayDB.getSupportTickets();
    } catch (err) {
      console.error('❌ Error cargando mensajes de soporte desde Supabase:', err);
      const errMsg = this._escapeSupportHtml((err && err.message) ? err.message : String(err || 'Error de conexión con Supabase.'));
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="padding: 2rem; text-align: center; color: #fca5a5;">
            <div style="font-size: 1.6rem; margin-bottom: 0.4rem;">⚠️</div>
            <div style="font-weight: 800; color: #f87171;">No se pudieron cargar los mensajes desde Supabase</div>
            <div style="font-size: 0.8rem; margin-top: 0.35rem; color: #fecaca;">${errMsg}</div>
          </td>
        </tr>
      `;
      return;
    }

    tickets = Array.isArray(tickets) ? tickets : [];
    tickets.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    this._lastSupportTicketsSignature = tickets.map(t => `${t.id}:${t.status}`).join('|');

    const countTotalEl = document.getElementById('sa-supp-count-total');
    const countPendingEl = document.getElementById('sa-supp-count-pending');
    const countResolvedEl = document.getElementById('sa-supp-count-resolved');

    const pendingCount = tickets.filter(t => !t.status || t.status === 'Pendiente').length;
    const resolvedCount = tickets.filter(t => t.status === 'Resuelto' || t.status === 'Resuelto / Atendido').length;

    if (countTotalEl) countTotalEl.textContent = tickets.length;
    if (countPendingEl) countPendingEl.textContent = pendingCount;
    if (countResolvedEl) countResolvedEl.textContent = resolvedCount;

    this._updateSupportBadges(tickets);

    if (tickets.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="padding: 2.5rem; text-align: center; color: #94a3b8;">
            <div style="font-size: 2rem; margin-bottom: 0.5rem;">📭</div>
            <div style="font-weight: 700; color: #ffffff;">No hay mensajes de soporte recibidos.</div>
            <div style="font-size: 0.8rem; margin-top: 0.25rem;">Los mensajes enviados desde la interfaz de soporte aparecerán aquí al instante.</div>
          </td>
        </tr>
      `;
      return;
    }

    this._supportTicketsById = {};
    let rowsHtml = '';
    tickets.forEach(t => {
      this._supportTicketsById[String(t.id)] = t;
      const safeIdAttr = this._escapeSupportHtml(t.id || '').replace(/'/g, "\\'");
      const dateStr = t.created_at ? new Date(t.created_at).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : 'Reciente';
      const isPending = !t.status || t.status === 'Pendiente';

      const statusBadge = isPending
        ? `<span style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4); padding: 0.25rem 0.65rem; border-radius: 9999px; font-weight: 800; font-size: 0.72rem; display: inline-block;">⏳ Pendiente</span>`
        : `<span style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.25rem 0.65rem; border-radius: 9999px; font-weight: 800; font-size: 0.72rem; display: inline-block;">✅ Resuelto / Atendido</span>`;

      const safeName = this._escapeSupportHtml(t.name || 'Sin Nombre');
      const safeDoc = this._escapeSupportHtml(t.document_number || 'N/A');
      const safeRole = this._escapeSupportHtml(t.role || 'Usuario');
      const categoryLabel = this._escapeSupportHtml(this._formatSupportCategoryLabel(t.category));

      const roleBadge = `<span style="background: rgba(168, 85, 247, 0.18); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.35); padding: 0.2rem 0.55rem; border-radius: 6px; font-weight: 700; font-size: 0.75rem;">${safeRole}</span>`;
      const categoryBadge = `<span style="display: inline-block; margin-bottom: 0.4rem; background: rgba(56, 189, 248, 0.14); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.15rem 0.5rem; border-radius: 9999px; font-weight: 700; font-size: 0.7rem;">📌 ${categoryLabel}</span>`;

      // Número de WhatsApp sincronizado desde columna whatsapp (con fallback a registros antiguos)
      let wa = t.whatsapp || '';
      if (!wa && t.message && t.message.includes('WhatsApp:')) {
        const match = t.message.match(/WhatsApp:\s*([0-9+\s-]+)/i);
        if (match) wa = match[1].trim();
      }

      const cleanWa = wa ? wa.replace(/[^0-9]/g, '') : '';
      const waNumber = cleanWa ? (cleanWa.startsWith('57') ? cleanWa : '57' + cleanWa) : '';
      const waMessage = `Hola ${t.name || 'Usuario'}, te saludamos de Soporte BulaPay.`;
      const waLinkUrl = waNumber ? `https://wa.me/${waNumber}?text=${encodeURIComponent(waMessage)}` : '#';

      const waLinkHtml = wa
        ? `<a href="${waLinkUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-flex; align-items: center; gap: 0.3rem; background: rgba(34, 197, 94, 0.18); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.35); padding: 0.25rem 0.6rem; border-radius: 6px; font-weight: 700; font-size: 0.78rem; text-decoration: none; white-space: nowrap;" title="Abrir chat en WhatsApp">📱 ${this._escapeSupportHtml(wa)}</a>`
        : `<span style="color: #64748b; font-size: 0.78rem;">N/A</span>`;

      // Limpiar mensaje desplegado (compatibilidad con mensajes antiguos y nuevos)
      let cleanMessage = t.message || '';
      if (cleanMessage.includes('💬 Inquietud:')) {
        cleanMessage = cleanMessage.split('💬 Inquietud:')[1].trim();
      } else if (cleanMessage.includes('💬 Mensaje:')) {
        cleanMessage = cleanMessage.split('💬 Mensaje:')[1].trim();
      }

      // Escapar HTML y enmascarar contraseña si está presente en el mensaje de soporte
      let formattedMsg = this._escapeSupportHtml(cleanMessage);
      const pwdRegex = /(suministraste:|contraseña:|clave:)\s*([^\s<"']+)/i;
      const pwdMatch = cleanMessage.match(pwdRegex);
      if (pwdMatch) {
        const fullPrefixLabel = pwdMatch[1];
        const rawPwd = pwdMatch[2].trim();
        if (rawPwd) {
          const parts = cleanMessage.split(pwdMatch[0]);
          const textBefore = this._escapeSupportHtml(parts[0] + fullPrefixLabel + ' ');
          const textAfter = this._escapeSupportHtml(parts.slice(1).join(pwdMatch[0]));
          const masked = '•'.repeat(Math.max(6, rawPwd.length));
          const uid = `sop-pwd-${String(t.id || Math.random().toString(36).substring(2, 8)).replace(/[^a-zA-Z0-9_-]/g, '')}`;
          const safePwdAttr = this._escapeSupportHtml(rawPwd);
          formattedMsg = `
            ${textBefore}<span id="${uid}" data-real="${safePwdAttr}" data-masked="${masked}" style="font-weight: 800; color: #38bdf8; background: rgba(56, 189, 248, 0.15); padding: 0.15rem 0.45rem; border-radius: 4px; font-family: monospace; letter-spacing: 1px;">${masked}</span>
            <button onclick="
              const el = document.getElementById('${uid}');
              if (el) {
                const isMasked = el.textContent === el.dataset.masked;
                el.textContent = isMasked ? el.dataset.real : el.dataset.masked;
                this.textContent = isMasked ? '🙈 Ocultar' : '👁️ Ver';
              }
            " style="background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.25); color: #fbbf24; font-size: 0.72rem; padding: 0.15rem 0.45rem; border-radius: 4px; cursor: pointer; margin-left: 0.35rem; font-weight: 700; display: inline-flex; align-items: center; gap: 0.2rem;" title="Ver o proteger contraseña">👁️ Ver</button>${textAfter}
          `;
        }
      }

      let attachmentHtml = '';
      const hasAttachment = Boolean(t.attachment && typeof t.attachment === 'object' && (t.attachment.data || t.attachment.url || t.attachment.path || t.attachment.name));
      if (hasAttachment) {
        const attName = this._escapeSupportHtml(t.attachment.name || 'Archivo');
        const attSrc = this._getSupportAttachmentDirectSrc(t.attachment);
        const isImgAtt = this._isSupportAttachmentImage(t.attachment, attSrc);
        if (isImgAtt && attSrc) {
          attachmentHtml = `
            <div style="margin-top: 0.5rem; padding-top: 0.45rem; border-top: 1px dashed rgba(255,255,255,0.12); font-size: 0.75rem; color: #38bdf8;">
              <div style="margin-bottom: 0.35rem;">📎 Comprobante adjunto: <strong style="word-break: break-all;">${attName}</strong></div>
              <img src="${this._escapeSupportHtml(attSrc)}" alt="${attName}" onclick="superadminModule.openSupportAttachmentLightbox('${safeIdAttr}')" style="max-width: 140px; max-height: 140px; width: auto; height: auto; object-fit: cover; border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.45); cursor: pointer; display: block; box-shadow: 0 4px 12px rgba(0,0,0,0.35);" title="Haz clic para ampliar el comprobante" />
              <button type="button" onclick="superadminModule.openSupportAttachmentLightbox('${safeIdAttr}')" style="margin-top: 0.35rem; background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc; font-size: 0.72rem; font-weight: 700; padding: 0.22rem 0.55rem; border-radius: 6px; cursor: pointer;">
                🔍 Ampliar imagen
              </button>
            </div>
          `;
        } else {
          attachmentHtml = `
            <div style="margin-top: 0.5rem; padding-top: 0.45rem; border-top: 1px dashed rgba(255,255,255,0.12); font-size: 0.75rem; color: #38bdf8;">
              📎 Adjunto: <strong style="word-break: break-all;">${attName}</strong>
              <br>
              <button type="button" onclick="superadminModule.openSupportAttachmentLightbox('${safeIdAttr}')" style="margin-top: 0.3rem; background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc; font-size: 0.72rem; font-weight: 700; padding: 0.22rem 0.55rem; border-radius: 6px; cursor: pointer;">
                👁️ Ver / Descargar Adjunto
              </button>
            </div>
          `;
        }
      }

      const msgLowerCheck = String(cleanMessage || t.message || '').toLowerCase();
      const isRenewalReceiptTicket = isPending && (
        msgLowerCheck.includes('comprobante de renovación') ||
        msgLowerCheck.includes('comprobante de renovacion') ||
        msgLowerCheck.includes('comprobante de pago') ||
        hasAttachment
      );

      rowsHtml += `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.06); background: ${isPending ? 'rgba(245, 158, 11, 0.02)' : 'transparent'};">
          <td style="padding: 0.85rem 1rem; color: #94a3b8; font-size: 0.78rem; font-weight: 600; white-space: nowrap;">
            ${this._escapeSupportHtml(dateStr)}
          </td>
          <td style="padding: 0.85rem 1rem;">
            <div style="font-weight: 800; color: #ffffff; font-size: 0.9rem;">${safeName}</div>
            <div style="font-size: 0.75rem; color: #38bdf8; font-weight: 600; margin-top: 0.15rem;">💳 CC: ${safeDoc}</div>
          </td>
          <td style="padding: 0.85rem 1rem; vertical-align: middle;">
            ${roleBadge}
          </td>
          <td style="padding: 0.85rem 1rem; vertical-align: middle;">
            ${waLinkHtml}
          </td>
          <td style="padding: 0.85rem 1rem; color: #e2e8f0; line-height: 1.4; max-width: 340px;">
            <div style="background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.08); padding: 0.6rem 0.8rem; border-radius: 8px; font-size: 0.83rem;">
              <div>${categoryBadge}</div>
              <div>"${formattedMsg}"</div>
              ${attachmentHtml}
            </div>
          </td>
          <td style="padding: 0.85rem 1rem; vertical-align: middle;">
            ${statusBadge}
          </td>
          <td style="padding: 0.85rem 1rem; vertical-align: middle; text-align: center;">
            <div style="display: flex; gap: 0.4rem; justify-content: center; flex-wrap: wrap;">
              ${isRenewalReceiptTicket ? `
                <button onclick="superadminModule.approvePaymentFromSupportTicket('${safeIdAttr}')" style="padding: 0.42rem 0.78rem; font-size: 0.75rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%); border: 1px solid rgba(52, 211, 153, 0.55); color: #ffffff; font-weight: 800; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.3rem; box-shadow: 0 3px 10px rgba(16, 185, 129, 0.3);" title="Aprobar pago, avanzar al siguiente ciclo (+30 días) y notificar al usuario">
                  ✅ Aprobar Pago
                </button>
              ` : ''}
              ${isPending ? `
                <button onclick="superadminModule.toggleTicketStatus('${safeIdAttr}', 'Resuelto')" style="padding: 0.4rem 0.75rem; font-size: 0.75rem; background: rgba(16, 185, 129, 0.2); border: 1px solid rgba(16, 185, 129, 0.4); color: #34d399; font-weight: 700; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 0.3rem;">
                  ✅ Resolver
                </button>
              ` : `
                <button onclick="superadminModule.toggleTicketStatus('${safeIdAttr}', 'Pendiente')" style="padding: 0.4rem 0.75rem; font-size: 0.75rem; background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #fbbf24; font-weight: 700; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 0.3rem;">
                  ↩️ Pendiente
                </button>
              `}
              <button onclick="superadminModule.deleteTicket('${safeIdAttr}')" style="padding: 0.4rem 0.6rem; font-size: 0.75rem; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #fca5a5; font-weight: 700; border-radius: 6px; cursor: pointer;" title="Eliminar Mensaje">
                🗑️
              </button>
            </div>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = rowsHtml;
  },

  _getSupportAttachmentDirectSrc(att) {
    if (!att || typeof att !== 'object') return '';
    const raw = String(att.data || att.url || '').trim();
    if (raw.startsWith('data:') || raw.startsWith('https://') || raw.startsWith('http://')) {
      return raw;
    }
    return '';
  },

  _isSupportAttachmentImage(att, directSrc = '') {
    if (!att || typeof att !== 'object') return false;
    const src = directSrc || String(att.data || att.url || att.path || '').trim();
    const mime = String(att.type || '').trim().toLowerCase();
    const name = String(att.name || '').trim().toLowerCase();
    if (src.startsWith('data:image/')) return true;
    if (mime.startsWith('image/')) return true;
    return /\.(jpe?g|png|webp|gif|bmp)(\?.*|#.*)?$/i.test(name) || /\.(jpe?g|png|webp|gif|bmp)(\?.*|#.*)?$/i.test(src);
  },

  async _resolveSupportAttachmentUrlAsync(att) {
    const direct = this._getSupportAttachmentDirectSrc(att);
    if (direct) return direct;
    const rawPath = String(att?.path || att?.storage_path || att?.data || '').trim();
    if (!rawPath) return '';
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
        const supabase = await window.BulaPayDB.initSupabase();
        if (supabase && supabase.storage) {
          const bucket = String(att.bucket || 'comprobantes').trim();
          const cleanPath = rawPath.replace(/^\/+/, '');
          const { data: signedData } = await supabase.storage.from(bucket).createSignedUrl(cleanPath, 3600);
          if (signedData && signedData.signedUrl) return signedData.signedUrl;
          const { data: pubData } = supabase.storage.from(bucket).getPublicUrl(cleanPath);
          if (pubData && pubData.publicUrl) return pubData.publicUrl;
        }
      }
    } catch (err) {
      console.warn('⚠️ No se pudo resolver URL en Supabase Storage para adjunto de soporte:', err);
    }
    return '';
  },

  async downloadSupportAttachment(ticketId) {
    const ticket = this._supportTicketsById ? this._supportTicketsById[String(ticketId)] : null;
    if (!ticket || !ticket.attachment) return;
    const attName = String(ticket.attachment.name || 'comprobante_bulapay').trim();
    const src = await this._resolveSupportAttachmentUrlAsync(ticket.attachment);
    if (!src) {
      alert('⚠️ No se pudo obtener el archivo adjunto.');
      return;
    }
    try {
      if (src.startsWith('data:')) {
        const resp = await fetch(src);
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = attName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      } else {
        window.open(src, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      console.error('Error descargando adjunto de soporte:', err);
      alert('❌ No se pudo descargar el adjunto.');
    }
  },

  closeSupportAttachmentLightbox() {
    const modal = document.getElementById('sa-support-image-lightbox');
    if (modal) {
      modal.style.display = 'none';
    }
  },

  async openSupportAttachmentLightbox(ticketId) {
    const ticket = this._supportTicketsById ? this._supportTicketsById[String(ticketId)] : null;
    if (!ticket || !ticket.attachment) {
      alert('⚠️ No se encontró el adjunto de este registro.');
      return;
    }

    const src = await this._resolveSupportAttachmentUrlAsync(ticket.attachment);
    if (!src) {
      alert('⚠️ El archivo adjunto no tiene una imagen o enlace válido.');
      return;
    }

    const isImg = this._isSupportAttachmentImage(ticket.attachment, src);
    if (!isImg) {
      await this.downloadSupportAttachment(ticketId);
      return;
    }

    const attName = this._escapeSupportHtml(ticket.attachment.name || 'Comprobante de pago');
    const safeIdAttr = this._escapeSupportHtml(String(ticketId)).replace(/'/g, "\\'");

    let modal = document.getElementById('sa-support-image-lightbox');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'sa-support-image-lightbox';
      modal.style.cssText = 'display: none; position: fixed; inset: 0; width: 100vw; height: 100vh; background: rgba(2, 6, 23, 0.92); backdrop-filter: blur(6px); z-index: 2147483647; align-items: center; justify-content: center; padding: 1.25rem; box-sizing: border-box;';
      modal.addEventListener('click', (evt) => {
        if (evt.target === modal) this.closeSupportAttachmentLightbox();
      });
      document.addEventListener('keydown', (evt) => {
        if (evt.key === 'Escape') this.closeSupportAttachmentLightbox();
      });
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div style="background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 16px; max-width: 92vw; max-height: 92vh; padding: 1rem 1.25rem 1.25rem; display: flex; flex-direction: column; gap: 0.85rem; box-shadow: 0 24px 60px rgba(0,0,0,0.75); box-sizing: border-box;">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 1rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.65rem;">
          <div style="color: #f8fafc; font-weight: 800; font-size: 0.95rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 68vw;">
            🖼️ ${attName}
          </div>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <button type="button" onclick="superadminModule.downloadSupportAttachment('${safeIdAttr}')" style="background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.4); color: #7dd3fc; font-weight: 700; font-size: 0.8rem; padding: 0.4rem 0.8rem; border-radius: 8px; cursor: pointer;">
              ⬇️ Descargar
            </button>
            <button type="button" onclick="superadminModule.closeSupportAttachmentLightbox()" style="background: rgba(239, 68, 68, 0.2); border: 1px solid rgba(239, 68, 68, 0.45); color: #fecaca; font-weight: 800; font-size: 0.82rem; padding: 0.4rem 0.9rem; border-radius: 8px; cursor: pointer;">
              ✕ Cerrar
            </button>
          </div>
        </div>
        <div style="display: flex; align-items: center; justify-content: center; overflow: auto; max-height: 76vh;">
          <img src="${this._escapeSupportHtml(src)}" alt="${attName}" style="max-width: 86vw; max-height: 74vh; width: auto; height: auto; object-fit: contain; border-radius: 10px; box-shadow: 0 12px 30px rgba(0,0,0,0.5);" />
        </div>
      </div>
    `;
    modal.style.display = 'flex';
  },

  async _resolveUserForSupportTicket(ticket) {
    if (!ticket || !window.BulaPayDB) return null;
    const rawMsg = String(ticket.message || '');
    const userMatch = rawMsg.match(/Usuario:\s*([^\s|/]+)/i);
    const parsedUsername = userMatch && userMatch[1] ? String(userMatch[1]).trim() : '';

    if (parsedUsername && typeof window.BulaPayDB.getUserByUsername === 'function') {
      const byParsed = await window.BulaPayDB.getUserByUsername(parsedUsername, true, true);
      if (byParsed) return byParsed;
    }

    const docNum = String(ticket.document_number || '').trim();
    if (docNum && typeof window.BulaPayDB.getUserByUsername === 'function') {
      const byDoc = await window.BulaPayDB.getUserByUsername(docNum, true, true);
      if (byDoc) return byDoc;
    }

    if (typeof window.BulaPayDB.getAllUsers === 'function') {
      const allUsers = await window.BulaPayDB.getAllUsers();
      if (Array.isArray(allUsers)) {
        const cleanName = String(ticket.name || '').trim().toLowerCase();
        const cleanWa = String(ticket.whatsapp || '').replace(/\D/g, '');
        return allUsers.find(u => {
          if (!u) return false;
          if (parsedUsername && String(u.username || '').trim().toLowerCase() === parsedUsername.toLowerCase()) return true;
          if (docNum && String(u.documentNumber || '').trim() === docNum) return true;
          if (cleanName && String(u.name || '').trim().toLowerCase() === cleanName) return true;
          if (cleanWa && String(u.phone || '').replace(/\D/g, '').endsWith(cleanWa.slice(-10))) return true;
          return false;
        }) || null;
      }
    }
    return null;
  },

  async approvePaymentFromSupportTicket(ticketId) {
    const ticket = this._supportTicketsById ? this._supportTicketsById[String(ticketId)] : null;
    if (!ticket) {
      alert('❌ No se encontró el registro de soporte seleccionado.');
      return;
    }
    if (!window.BulaPayDB || typeof window.BulaPayDB.renovarCicloManual !== 'function') {
      alert('❌ Módulo de base de datos BulaPayDB no disponible.');
      return;
    }

    const targetUser = await this._resolveUserForSupportTicket(ticket);
    if (!targetUser || !targetUser.username) {
      const fallbackMsg = `No se encontró el usuario en la tabla users para "${ticket.name || 'Sin Nombre'}" (CC: ${ticket.document_number || 'N/A'}). Verifica su cuenta en la pestaña de Usuarios.`;
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'error', title: 'Usuario no encontrado', text: fallbackMsg, background: '#0f172a', color: '#ffffff' });
      } else {
        alert(`❌ ${fallbackMsg}`);
      }
      return;
    }

    const usernameTarget = targetUser.username;
    const nombreUser = targetUser.name || usernameTarget;
    const cicloActual = Number(targetUser.ciclo_actual || 1);

    // Calcular monto a cobrar: leer del comprobante o del descuento activo de la cuenta
    let montoCobrado = this._getSubscriptionBaseFee(targetUser);
    const amountMatch = String(ticket.message || '').match(/Valor\s+a\s+pagar:\s*\$?\s*([\d.,]+)/i);
    if (amountMatch && amountMatch[1]) {
      const digits = Number(String(amountMatch[1]).replace(/[^\d]/g, ''));
      if (!isNaN(digits) && digits >= 0) {
        montoCobrado = Math.round(digits);
      }
    } else if (typeof window.BulaPayDB.getActiveSubscriptionDiscount === 'function') {
      try {
        const discInfo = await window.BulaPayDB.getActiveSubscriptionDiscount(targetUser);
        if (discInfo && discInfo.valorFinal !== undefined) {
          montoCobrado = Math.max(0, Math.round(Number(discInfo.valorFinal)));
        }
      } catch (_) {}
    }
    const montoCobradoFormatted = `$${montoCobrado.toLocaleString('es-CO')} COP`;

    if (typeof Swal !== 'undefined') {
      const confirmResult = await Swal.fire({
        title: '✅ Aprobar Pago y Renovar Ciclo',
        html: `
          <div style="text-align: left; font-size: 0.88rem; color: #cbd5e1; display: flex; flex-direction: column; gap: 0.6rem;">
            <p style="margin: 0;">¿Confirmas la aprobación del comprobante de pago para renovar la licencia de este usuario?</p>
            <div style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); padding: 0.85rem; border-radius: 8px;">
              <div>• Usuario: <strong style="color: #ffffff;">${this._escapeSupportHtml(nombreUser)} (${this._escapeSupportHtml(usernameTarget)})</strong></div>
              <div>• Valor Aprobado: <strong style="color: #34d399;">${montoCobradoFormatted}</strong></div>
              <div>• Transición: <strong style="color: #38bdf8;">Ciclo ${cicloActual} ➜ Ciclo ${cicloActual + 1}</strong></div>
              <div>• Vigencia: <strong style="color: #34d399;">+30 Días desde hoy</strong> (descuento utilizado vuelve a 0%)</div>
              <div>• Notificación: <strong style="color: #fde68a;">🔔 Se enviará aviso automático a su campanita</strong></div>
            </div>
          </div>
        `,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: `✅ Aprobar Pago (${montoCobradoFormatted})`,
        confirmButtonColor: '#10b981',
        cancelButtonText: 'Cancelar',
        cancelButtonColor: '#64748b',
        background: '#0f172a',
        color: '#ffffff'
      });
      if (!confirmResult.isConfirmed) return;
    }

    try {
      // 1. Ejecutar exactamente la misma función que pasa al siguiente ciclo (+30 días) y limpia el descuento a 0
      const res = await window.BulaPayDB.renovarCicloManual(usernameTarget, { monto: montoCobrado });
      if (!res || !res.success) {
        alert(`❌ Error al renovar ciclo: ${(res && res.error) || 'Intente nuevamente'}`);
        return;
      }

      // 2. Enviar notificación exclusiva a la campanita del usuario que pagó
      if (typeof window.BulaPayDB.saveNotificacion === 'function') {
        try {
          await window.BulaPayDB.saveNotificacion({
            categoria: 'PAGO_APROBADO',
            tipo_mensaje: 'alerta',
            titulo: '🎉 ¡Pago aprobado! Licencia renovada',
            mensaje: 'Gracias por tu pago. Tu cuenta BulaPay ya fue renovada para el siguiente ciclo (+30 días). ¡Sigue trabajando y creciendo con nosotros!',
            target_username: usernameTarget,
            username: usernameTarget,
            destinatario_id: usernameTarget
          });
        } catch (notifErr) {
          console.warn('⚠️ Aviso enviando notificación PAGO_APROBADO a la campanita:', notifErr);
        }
      }

      // 3. Marcar el ticket de soporte como Resuelto / Atendido automáticamente
      if (typeof window.BulaPayDB.updateSupportTicketStatus === 'function') {
        try {
          await window.BulaPayDB.updateSupportTicketStatus(ticket.id, 'Resuelto');
        } catch (stErr) {
          console.warn('⚠️ Aviso marcando ticket de soporte como Resuelto:', stErr);
        }
      }

      await this.loadSupportTickets({ silent: true });

      const cascadeMsg = res.updatedAgentsCount > 0
        ? `<div style="margin-top: 0.65rem; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.55rem; border-radius: 6px; color: #38bdf8; font-weight: 700; font-size: 0.82rem;">👥 Se sincronizó la vigencia de ${res.updatedAgentsCount} agente(s) de ruta asociado(s).</div>`
        : '';

      if (typeof Swal !== 'undefined') {
        await Swal.fire({
          icon: 'success',
          title: '🎉 ¡Pago Aprobado!',
          html: `
            <div style="text-align: center; color: #cbd5e1; font-size: 0.9rem;">
              <p style="margin-bottom: 0.5rem;">Se cerró <strong>${this._escapeSupportHtml(res.cicloCerrado)}</strong> y <strong>${this._escapeSupportHtml(usernameTarget)}</strong> pasó a <strong>Ciclo ${res.nuevoCiclo}</strong>.</p>
              <div style="background: rgba(16, 185, 129, 0.15); padding: 0.75rem; border-radius: 8px; color: #34d399; font-weight: 700;">
                Nueva Fecha de Corte: ${this._escapeSupportHtml(res.nuevaFechaCorteStr)} (+30 Días)
              </div>
              <div style="margin-top: 0.55rem; font-size: 0.8rem; color: #fde68a; font-weight: 600;">
                🔔 Notificación enviada a la campanita de ${this._escapeSupportHtml(usernameTarget)} y ticket marcado como Resuelto.
              </div>
              ${cascadeMsg}
            </div>
          `,
          background: '#0f172a',
          color: '#ffffff'
        });
      } else {
        alert(`🎉 ¡Pago Aprobado! ${usernameTarget} pasó al Ciclo ${res.nuevoCiclo} (+30 días) y fue notificado.`);
      }
    } catch (err) {
      console.error('❌ Error aprobando pago desde soporte:', err);
      alert(`❌ Ocurrió un error al aprobar el pago: ${(err && err.message) ? err.message : err}`);
    }
  },

  async toggleTicketStatus(id, newStatus) {
    if (!window.BulaPayDB || typeof window.BulaPayDB.updateSupportTicketStatus !== 'function') {
      alert('❌ No se encontró el servicio BulaPayDB para actualizar el estado.');
      return;
    }

    try {
      await window.BulaPayDB.updateSupportTicketStatus(id, newStatus);
      await this.loadSupportTickets();
    } catch (e) {
      console.error('❌ Fallo actualizando estado del ticket en Supabase:', e);
      alert(`❌ No se pudo actualizar el estado del mensaje en Supabase.\n\nDetalle: ${(e && e.message) ? e.message : e}`);
    }
  },

  async deleteTicket(id) {
    if (!(await window.showCrediConfirm('¿Estás seguro de eliminar este registro de soporte?', "BulaPay"))) return;

    if (!window.BulaPayDB || typeof window.BulaPayDB.deleteSupportTicket !== 'function') {
      alert('❌ No se encontró el servicio BulaPayDB para eliminar el mensaje.');
      return;
    }

    try {
      await window.BulaPayDB.deleteSupportTicket(id);
      await this.loadSupportTickets();
    } catch (e) {
      console.error('❌ Fallo eliminando ticket en Supabase:', e);
      alert(`❌ No se pudo eliminar el registro en Supabase.\n\nDetalle: ${(e && e.message) ? e.message : e}`);
    }
  },

  async checkPendingNotifications() {
    try {
      if (!window.BulaPayDB || typeof window.BulaPayDB.getSupportTickets !== 'function') {
        return 0;
      }
      const tickets = await window.BulaPayDB.getSupportTickets();
      const pendingCount = this._updateSupportBadges(tickets);

      // Si el usuario está viendo la pestaña de soporte y llegaron cambios en Supabase, refrescar en vivo
      const supportTbody = document.getElementById('sa-support-table-body');
      const supportPane = document.getElementById('tab-content-support');
      const isSupportTabVisible = supportTbody && supportPane && supportPane.style.display !== 'none';
      if (isSupportTabVisible) {
        const sig = (tickets || []).map(t => `${t.id}:${t.status}`).join('|');
        if (sig !== this._lastSupportTicketsSignature) {
          await this.loadSupportTickets({ silent: true });
        }
      }

      return pendingCount;
    } catch (e) {
      console.warn("Fallo comprobando notificaciones de soporte en Supabase:", e);
      return 0;
    }
  },

  async subscribeSupportTicketsRealtime() {
    if (this._supportRealtimeChannel) return;
    try {
      if (!window.BulaPayDB || typeof window.BulaPayDB.initSupabase !== 'function') return;
      const supabase = await window.BulaPayDB.initSupabase();
      if (!supabase || typeof supabase.channel !== 'function') return;

      const handleSupportRealtime = async () => {
        const supportTbody = document.getElementById('sa-support-table-body');
        if (supportTbody) {
          await this.loadSupportTickets({ silent: true });
        } else {
          await this.checkPendingNotifications();
        }
      };

      this._supportRealtimeChannel = supabase
        .channel('superadmin_support_tickets_live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, handleSupportRealtime)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'referidos_descuentos' }, async () => {
          const usersWrapper = document.getElementById('sa-users-list-wrapper');
          if (usersWrapper && typeof this.refreshPendingReferralsUI === 'function') {
            await this.refreshPendingReferralsUI();
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bulapay_notificaciones' }, async (payload) => {
          const catNew = payload && payload.new ? String(payload.new.categoria || '').toUpperCase() : '';
          const catOld = payload && payload.old ? String(payload.old.categoria || '').toUpperCase() : '';
          if (catNew === 'SOPORTE_TICKET' || catOld === 'SOPORTE_TICKET' || (payload && payload.eventType === 'DELETE')) {
            await handleSupportRealtime();
          }
        })
        .subscribe();
    } catch (e) {
      console.warn('No se pudo suscribir a Realtime de support_tickets (se usará polling):', e);
    }
  },

  startSupportNotificationPolling() {
    if (this._pollingInterval) clearInterval(this._pollingInterval);
    this.subscribeSupportTicketsRealtime();
    this.checkPendingNotifications();
    this._pollingInterval = setInterval(() => {
      this.checkPendingNotifications();
    }, 6000);
  },

  // Módulo de Gestión de Anuncios y Publicidad (bulapay-v339)
  async renderAdsTab(container) {
    if (!container) return;

    const today = new Date().toISOString().split('T')[0];

    container.innerHTML = `
      <div class="superadmin-card" style="padding: 1.5rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 1rem; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem;">
          <div>
            <h3 style="color: #fbbf24; margin: 0; font-size: 1.3rem; display: flex; align-items: center; gap: 0.5rem;">
              <span>📢</span> Gestión de Anuncios, Comunicados y Publicidad
            </h3>
            <p style="color: #94a3b8; font-size: 0.85rem; margin: 0.25rem 0 0 0;">
              Crea comunicados gerenciales para la campanita de notificaciones PWA y publica banners/videos de anuncios.
            </p>
          </div>
        </div>

        <!-- REQUISITO 2: SECCIÓN Y ESPACIO PROPIO PARA CREAR Y GESTIONAR COMUNICADOS GERENCIALES -->
        <div class="ad-form-card" style="margin-bottom: 2rem; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 12px; padding: 1.25rem;">
          <h4 style="color: #38bdf8; margin-top: 0; margin-bottom: 1rem; font-size: 1.05rem; display: flex; align-items: center; gap: 0.5rem;">
            <span>📣</span> Crear Comunicado Gerencial (Sistema de Notificaciones / Campanita PWA)
          </h4>
          <form id="form-create-notif" onsubmit="superadminModule.handleCreateNotificacion(event)">
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin-bottom: 1rem;">
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  📌 Título del Comunicado:
                </label>
                <input type="text" id="notif-title" placeholder="Ej: Aviso Importante de Mantenimiento..." style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; outline: none;" required>
              </div>
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  🏷️ Categoría:
                </label>
                <select id="notif-category" onchange="superadminModule.handleNotifCategoryChange()" style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-weight: 600; outline: none;">
                  <option value="Institucional">🏛️ Institucional</option>
                  <option value="Aviso Gerencial">📣 Aviso Gerencial</option>
                  <option value="Urgente">🚨 Urgente</option>
                  <option value="Informativo">💡 Informativo</option>
                </select>
              </div>
            </div>

            <div style="margin-bottom: 1rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                📝 Contenido del Mensaje o Alerta Gerencial:
              </label>
              <textarea id="notif-message" rows="3" placeholder="Escribe la notificación o aviso gerencial que recibirán los usuarios en la campanita de la PWA..." style="width: 100%; padding: 0.75rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-family: inherit; font-size: 0.88rem; outline: none; resize: vertical;" required></textarea>
            </div>

            <!-- Bloque Multimedia Condicional para Capacitación (Solo Categoría Institucional) -->
            <div id="notif-institucional-media-box" style="margin-bottom: 1rem; padding: 1rem; background: rgba(16, 185, 129, 0.08); border: 1px dashed rgba(16, 185, 129, 0.4); border-radius: 10px;">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.65rem; flex-wrap: wrap;">
                <label style="font-size: 0.82rem; font-weight: 800; color: #34d399; margin: 0;">
                  🎓 Multimedia de Capacitación (Video corto o Imagen - Opcional):
                </label>
                <button type="button" id="notif-media-clear-btn" onclick="superadminModule.clearNotifMedia()" style="display: none; padding: 0.25rem 0.6rem; font-size: 0.72rem; font-weight: 700; background: rgba(239, 68, 68, 0.18); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 6px; cursor: pointer;">
                  ✕ Quitar adjunto
                </button>
              </div>

              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.75rem;">
                <div>
                  <label for="notif-media-file" style="display: block; font-size: 0.74rem; font-weight: 600; color: #cbd5e1; margin-bottom: 0.3rem;">
                    📤 Subir desde equipo / celular (MP4, WebM o Imagen):
                  </label>
                  <input type="file" id="notif-media-file" accept="video/mp4,video/webm,video/quicktime,image/*" onchange="superadminModule.handleNotifMediaSelect(event)" style="width: 100%; padding: 0.45rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #94a3b8; font-size: 0.8rem;">
                </div>
                <div>
                  <label for="notif-media-url" style="display: block; font-size: 0.74rem; font-weight: 600; color: #cbd5e1; margin-bottom: 0.3rem;">
                    🔗 O URL directa del video / imagen (opcional):
                  </label>
                  <input type="url" id="notif-media-url" placeholder="https://.../tutorial-30s.mp4" oninput="superadminModule.handleNotifMediaUrlInput(event)" style="width: 100%; padding: 0.55rem 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.82rem; outline: none;">
                </div>
              </div>

              <div id="notif-media-preview-container" style="display: none; margin-top: 0.75rem; padding-top: 0.65rem; border-top: 1px solid rgba(255,255,255,0.08);">
                <p style="margin: 0 0 0.45rem 0; font-size: 0.75rem; color: #93c5fd; font-weight: 700;">Vista previa del material:</p>
                <div id="notif-media-preview-box" style="max-height: 180px; display: flex; justify-content: center; align-items: center;"></div>
              </div>
            </div>

            <button type="submit" id="btn-submit-notif" class="btn btn-primary" style="padding: 0.65rem 1.3rem; font-weight: 700; background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); border: none; color: #ffffff; cursor: pointer; border-radius: 8px; font-size: 0.88rem;">
              📢 Publicar Comunicado Gerencial
            </button>
          </form>

          <div style="margin-top: 1.5rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 1rem;">
            <h5 style="color: #93c5fd; margin-top: 0; margin-bottom: 0.75rem; font-size: 0.95rem; font-weight: 700;">
              📜 Comunicados Gerenciales Emitidos
            </h5>
            <div id="sa-notifs-list-container">
              <p style="color: #94a3b8; font-size: 0.85rem;">Cargando comunicados...</p>
            </div>
          </div>
        </div>

        <!-- Formulario de Creación de Anuncios -->
        <div class="ad-form-card" style="margin-bottom: 2rem;">
          <h4 style="color: #34d399; margin-top: 0; margin-bottom: 1rem; font-size: 1.05rem; display: flex; align-items: center; gap: 0.5rem;">
            <span>➕</span> Crear Nuevo Anuncio Publicitario (Banner / Video)
          </h4>
          <form id="form-create-ad" onsubmit="superadminModule.handleCreateAd(event)">
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1rem;">
              
              <!-- Categoría -->
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  🏷️ Categoría:
                </label>
                <select id="ad-category" style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-weight: 600; outline: none;" required>
                  <option value="Comercial">🛍️ Comercial</option>
                  <option value="Institucional">🏛️ Institucional</option>
                  <option value="Promoción">🔥 Promoción</option>
                </select>
              </div>

              <!-- Duración de la Campaña: Fecha Inicio -->
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  📅 Fecha Inicio:
                </label>
                <input type="date" id="ad-start-date" value="${today}" style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; outline: none;" required>
              </div>

              <!-- Hora Inicio -->
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  ⏰ Hora Inicio:
                </label>
                <input type="time" id="ad-start-time" value="00:00" style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; outline: none;" required>
              </div>

              <!-- Duración de la Campaña: Fecha Fin -->
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  🏁 Fecha Fin:
                </label>
                <input type="date" id="ad-end-date" value="${today}" style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; outline: none;" required>
              </div>

              <!-- Hora Fin -->
              <div>
                <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                  ⏰ Hora Fin:
                </label>
                <input type="time" id="ad-end-time" value="23:59" style="width: 100%; padding: 0.65rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; outline: none;" required>
              </div>
            </div>

            <!-- Detonantes (Casillas de Selección Múltiple) -->
            <div style="margin-bottom: 1rem; background: rgba(15, 23, 42, 0.6); padding: 1rem; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08);">
              <label style="display: block; font-size: 0.82rem; font-weight: 700; color: #fbbf24; margin-bottom: 0.5rem;">
                ⚡ Detonantes de Visualización (Selección Múltiple - Se pueden marcar ambas):
              </label>
              <div style="display: flex; flex-direction: column; gap: 0.6rem;">
                <label style="display: flex; align-items: center; gap: 0.6rem; color: #f8fafc; font-size: 0.85rem; cursor: pointer;">
                  <input type="checkbox" id="ad-trigger-nav" style="width: 18px; height: 18px; accent-color: #34d399;" checked>
                  <span><strong>1. Anuncio General (Navegación):</strong> Se activa al hacer clic en botones de navegación interna entre roles (ej: pasar de Supervisor a Agente Independiente).</span>
                </label>
                <label style="display: flex; align-items: center; gap: 0.6rem; color: #f8fafc; font-size: 0.85rem; cursor: pointer;">
                  <input type="checkbox" id="ad-trigger-client" style="width: 18px; height: 18px; accent-color: #38bdf8;" checked>
                  <span><strong>2. Anuncio de Clientes:</strong> Se activa únicamente cuando un cliente ingresa su número de cédula en su portal de consulta.</span>
                </label>
              </div>
            </div>

            <!-- Descripción -->
            <div style="margin-bottom: 1rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                📝 Descripción del Mensaje Publicitario:
              </label>
              <textarea id="ad-description" rows="3" placeholder="Escribe el contenido o mensaje publicitario que se mostrará al usuario..." style="width: 100%; padding: 0.75rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-family: inherit; font-size: 0.88rem; outline: none; resize: vertical;" required></textarea>
            </div>

            <!-- Carga Multimedia -->
            <div style="margin-bottom: 1.25rem;">
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                🖼️🎬 Carga Multimedia (Gráfico, Imagen o Video del Anuncio):
              </label>
              <input type="file" id="ad-media-file" accept="image/*,video/*" onchange="superadminModule.handleAdImageSelect(event)" style="width: 100%; padding: 0.5rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #94a3b8; font-size: 0.85rem;">
              <input type="hidden" id="ad-media-url-base64">
              
              <div id="ad-image-preview-container" class="ad-dropzone-preview" style="display: none;">
                <p style="margin: 0 0 0.5rem 0; font-size: 0.78rem; color: #fbbf24; font-weight: 700;">Vista Previa Adjunta:</p>
                <div id="ad-preview-media-box" style="max-height: 180px; max-width: 100%; display: flex; justify-content: center;">
                  <img id="ad-image-preview" src="" alt="Previsualización" style="max-height: 180px; max-width: 100%; border-radius: 8px; object-fit: contain;">
                </div>
              </div>
            </div>

            <button type="submit" class="btn btn-primary" style="padding: 0.75rem 1.5rem; font-weight: 700; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); border: none; color: #0b132b; cursor: pointer; border-radius: 8px; font-size: 0.9rem;">
              💾 Publicar Anuncio
            </button>
          </form>
        </div>

        <!-- Lista de Anuncios Creados -->
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1rem;">
            <h4 style="color: #f8fafc; margin: 0; font-size: 1.05rem; display: flex; align-items: center; gap: 0.5rem;">
              <span>📋</span> Anuncios Registrados
            </h4>
            <button type="button" onclick="superadminModule.openAdsAnalyticsModal()" style="background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%); color: #ffffff; border: none; padding: 0.55rem 1.1rem; border-radius: 8px; font-weight: 700; font-size: 0.85rem; cursor: pointer; display: flex; align-items: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(59, 130, 246, 0.35); transition: transform 0.15s ease;" onmouseover="this.style.transform='scale(1.02)'" onmouseout="this.style.transform='scale(1)'">
              📊 Reporte Detallado de Anuncios
            </button>
          </div>
          <div id="sa-ads-list-container">
            <p style="color: #94a3b8; font-size: 0.85rem;">Cargando anuncios...</p>
          </div>
        </div>
      </div>
    `;

    this._selectedNotifMediaFile = null;
    this._selectedNotifMediaType = null;
    this.handleNotifCategoryChange();

    await this.loadNotificacionesList();
    await this.loadAdsList();
  },

  handleNotifCategoryChange() {
    const category = document.getElementById('notif-category')?.value || 'Institucional';
    const mediaBox = document.getElementById('notif-institucional-media-box');
    if (!mediaBox) return;
    mediaBox.style.display = category === 'Institucional' ? 'block' : 'none';
  },

  clearNotifMedia() {
    this._selectedNotifMediaFile = null;
    this._selectedNotifMediaType = null;
    const fileInp = document.getElementById('notif-media-file');
    const urlInp = document.getElementById('notif-media-url');
    const previewCont = document.getElementById('notif-media-preview-container');
    const previewBox = document.getElementById('notif-media-preview-box');
    const clearBtn = document.getElementById('notif-media-clear-btn');
    if (fileInp) fileInp.value = '';
    if (urlInp) urlInp.value = '';
    if (previewCont) previewCont.style.display = 'none';
    if (previewBox) previewBox.innerHTML = '';
    if (clearBtn) clearBtn.style.display = 'none';
  },

  _inferNotifMediaTypeFromUrl(url) {
    const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
    return /\.(mp4|webm|mov|m4v|ogv|ogg)$/i.test(clean) ? 'video' : 'image';
  },

  _renderNotifMediaPreview(srcUrl, mediaType) {
    const previewCont = document.getElementById('notif-media-preview-container');
    const previewBox = document.getElementById('notif-media-preview-box');
    const clearBtn = document.getElementById('notif-media-clear-btn');
    if (!previewCont || !previewBox) return;

    const safeSrc = this._escapeSupportHtml(srcUrl);
    if (mediaType === 'video') {
      previewBox.innerHTML = `<video src="${safeSrc}" controls muted playsinline style="max-height: 170px; max-width: 100%; border-radius: 8px; background: #000;"></video>`;
    } else {
      previewBox.innerHTML = `<img src="${safeSrc}" alt="Vista previa capacitación" style="max-height: 170px; max-width: 100%; border-radius: 8px; object-fit: contain;">`;
    }
    previewCont.style.display = 'block';
    if (clearBtn) clearBtn.style.display = 'inline-flex';
  },

  handleNotifMediaSelect(event) {
    const fileInput = event && event.target ? event.target : null;
    const file = fileInput && fileInput.files ? fileInput.files[0] : null;
    if (!file) {
      if (!document.getElementById('notif-media-url')?.value.trim()) {
        this.clearNotifMedia();
      }
      return;
    }

    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
    const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name);
    if (!isVideo && !isImage) {
      alert('⚠️ Selecciona un archivo de video (MP4/WebM) o imagen válido.');
      if (fileInput) fileInput.value = '';
      return;
    }

    this._selectedNotifMediaFile = file;
    this._selectedNotifMediaType = isVideo ? 'video' : 'image';
    const urlInp = document.getElementById('notif-media-url');
    if (urlInp) urlInp.value = '';

    const objUrl = URL.createObjectURL(file);
    this._renderNotifMediaPreview(objUrl, this._selectedNotifMediaType);
  },

  handleNotifMediaUrlInput(event) {
    const rawUrl = event && event.target ? event.target.value.trim() : '';
    if (!rawUrl) {
      if (!this._selectedNotifMediaFile) this.clearNotifMedia();
      return;
    }
    if (rawUrl.startsWith('https://') || rawUrl.startsWith('http://')) {
      this._selectedNotifMediaFile = null;
      const fileInp = document.getElementById('notif-media-file');
      if (fileInp) fileInp.value = '';
      this._selectedNotifMediaType = this._inferNotifMediaTypeFromUrl(rawUrl);
      this._renderNotifMediaPreview(rawUrl, this._selectedNotifMediaType);
    }
  },

  handleAdImageSelect(event) {
    const fileInput = event.target;
    const file = fileInput.files ? fileInput.files[0] : null;
    const previewContainer = document.getElementById('ad-image-preview-container');
    const previewMediaBox = document.getElementById('ad-preview-media-box');
    const base64Input = document.getElementById('ad-media-url-base64');

    const resetSelection = () => {
      this._selectedAdFile = null;
      if (fileInput) fileInput.value = '';
      if (base64Input) base64Input.value = '';
      if (previewContainer) previewContainer.style.display = 'none';
      if (previewMediaBox) previewMediaBox.innerHTML = '';
    };

    if (file) {
      const isVideo = file.type.startsWith('video/') || ['.mp4', '.webm', '.mov', '.m4v', '.ogv'].some(ext => file.name.toLowerCase().endsWith(ext));

      if (isVideo) {
        // Validar duración máxima de 60 segundos (1 minuto)
        const tempVideo = document.createElement('video');
        tempVideo.preload = 'metadata';
        const objectUrl = URL.createObjectURL(file);
        tempVideo.src = objectUrl;

        tempVideo.onloadedmetadata = () => {
          const durationSecs = tempVideo.duration;

          if (durationSecs && durationSecs > 60) {
            URL.revokeObjectURL(objectUrl);
            if (typeof Swal !== 'undefined') {
              Swal.fire({
                icon: 'warning',
                title: 'Duración excedida',
                text: `El video dura ${Math.round(durationSecs)}s. El máximo permitido es 60 segundos.`,
                confirmButtonColor: '#f59e0b'
              });
            } else {
              alert(`⚠️ El video seleccionado dura ${Math.round(durationSecs)} segundos. La duración máxima permitida es de 60 segundos.`);
            }
            resetSelection();
            return;
          }

          this._selectedAdFile = file;
          if (previewMediaBox) {
            previewMediaBox.innerHTML = `<video src="${objectUrl}" controls muted style="max-height: 180px; max-width: 100%; border-radius: 8px; object-fit: contain;"></video>`;
          }
          if (previewContainer) previewContainer.style.display = 'block';
        };

        tempVideo.onerror = () => {
          this._selectedAdFile = file;
          if (previewMediaBox) {
            previewMediaBox.innerHTML = `<video src="${objectUrl}" controls muted style="max-height: 180px; max-width: 100%; border-radius: 8px; object-fit: contain;"></video>`;
          }
          if (previewContainer) previewContainer.style.display = 'block';
        };
      } else {
        this._selectedAdFile = file;
        const objectUrl = URL.createObjectURL(file);
        if (previewMediaBox) {
          previewMediaBox.innerHTML = `<img id="ad-image-preview" src="${objectUrl}" style="max-height: 180px; max-width: 100%; border-radius: 8px; object-fit: contain;">`;
        }
        if (previewContainer) previewContainer.style.display = 'block';
      }
    } else {
      resetSelection();
    }
  },

  async handleCreateAd(event) {
    if (event) event.preventDefault();

    const category = document.getElementById('ad-category')?.value || 'Comercial';
    const startDate = document.getElementById('ad-start-date')?.value || '';
    const endDate = document.getElementById('ad-end-date')?.value || '';
    const startTime = document.getElementById('ad-start-time')?.value || '00:00';
    const endTime = document.getElementById('ad-end-time')?.value || '23:59';
    const triggerNav = Boolean(document.getElementById('ad-trigger-nav')?.checked);
    const triggerClient = Boolean(document.getElementById('ad-trigger-client')?.checked);
    const description = document.getElementById('ad-description')?.value.trim() || '';

    if (!startDate || !endDate) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Fechas requeridas', text: 'Por favor indica la fecha de inicio y fecha de fin de la campaña.', confirmButtonColor: '#f59e0b' });
      } else {
        alert('⚠️ Por favor indica la fecha de inicio y fecha de fin de la campaña.');
      }
      return;
    }

    if (startDate > endDate) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Rango de fechas no válido', text: 'La fecha de inicio no puede ser posterior a la fecha de fin.', confirmButtonColor: '#f59e0b' });
      } else {
        alert('⚠️ La fecha de inicio no puede ser posterior a la fecha de fin.');
      }
      return;
    }

    if (!triggerNav && !triggerClient) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Detonante requerido', text: 'Debes marcar al menos un detonante para la visualización del anuncio.', confirmButtonColor: '#f59e0b' });
      } else {
        alert('⚠️ Debes marcar al menos un detonante para la visualización del anuncio.');
      }
      return;
    }

    if (!description) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Descripción requerida', text: 'Por favor ingresa la descripción o mensaje del anuncio.', confirmButtonColor: '#f59e0b' });
      } else {
        alert('⚠️ Por favor ingresa la descripción o mensaje del anuncio.');
      }
      return;
    }

    let supabase = null;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
        supabase = await window.BulaPayDB.initSupabase();
      }
    } catch(e) {}

    if (!supabase) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'error', title: 'Error de Conexión', text: 'No fue posible inicializar el cliente de Supabase Cloud.', confirmButtonColor: '#ef4444' });
      } else {
        alert('❌ No se pudo conectar con Supabase.');
      }
      return;
    }

    let mediaUrl = '';

    // Subida de Multimedia a Supabase Storage Bucket ('bulapay-multimedia')
    if (this._selectedAdFile) {
      try {
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            title: 'Subiendo Multimedia...',
            text: 'Cargando archivo en Supabase Storage (bulapay-multimedia)...',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
          });
        }

        const fileExt = this._selectedAdFile.name.split('.').pop() || 'bin';
        const cleanName = this._selectedAdFile.name.replace(/[^a-zA-Z0-9]/g, '_');
        const filePath = `ad_media_${Date.now()}_${cleanName}.${fileExt}`;

        const { data: uploadData, error: uploadErr } = await supabase.storage
          .from('bulapay-multimedia')
          .upload(filePath, this._selectedAdFile, { cacheControl: '3600', upsert: true });

        if (uploadErr) {
          console.error("❌ Error subiendo multimedia a Supabase Storage:", uploadErr);
          if (typeof Swal !== 'undefined') {
            Swal.fire({
              icon: 'error',
              title: 'Error de Almacenamiento',
              text: `No se pudo subir la imagen/video al Bucket (bulapay-multimedia): ${uploadErr.message}`,
              confirmButtonColor: '#ef4444'
            });
          } else {
            alert(`❌ Error subiendo multimedia: ${uploadErr.message}`);
          }
          return; // DETENERSE!
        }

        const { data: publicUrlData } = supabase.storage
          .from('bulapay-multimedia')
          .getPublicUrl(filePath);

        mediaUrl = publicUrlData ? publicUrlData.publicUrl : '';
      } catch(stgException) {
        console.error("Excepción en subida de storage:", stgException);
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            icon: 'error',
            title: 'Error de Almacenamiento',
            text: `Excepción durante la subida multimedia: ${stgException.message}`,
            confirmButtonColor: '#ef4444'
          });
        } else {
          alert(`❌ Error durante la subida multimedia: ${stgException.message}`);
        }
        return; // DETENERSE!
      }
    }

    const newAd = {
      id: 'ad_' + Date.now(),
      categoria: category,
      fecha_inicio: startDate,
      fecha_fin: endDate,
      hora_inicio: startTime,
      hora_fin: endTime,
      detonante_general: triggerNav,
      detonante_cliente: triggerClient,
      descripcion: description,
      multimedia_url: mediaUrl,
      impresiones: 0,
      clics: 0,
      active: true
    };

    try {
      const { data, error, status } = await supabase
        .from('bulapay_anuncios')
        .insert([newAd])
        .select();

      if (error) {
        console.error("❌ Error de inserción en Supabase bulapay_anuncios:", error);
        if (typeof Swal !== 'undefined') {
          Swal.fire({
            icon: 'error',
            title: 'Error al Guardar Anuncio',
            text: error.message || 'Ocurrió un error al guardar en Supabase Cloud.',
            confirmButtonColor: '#ef4444'
          });
        } else {
          alert(`❌ Error al guardar anuncio: ` + (error.message || 'Error en servidor'));
        }
        return;
      }

      // Si todo fue exitoso
      this._selectedAdFile = null;
      const form = document.getElementById('form-create-ad');
      if (form) form.reset();
      const previewContainer = document.getElementById('ad-image-preview-container');
      if (previewContainer) previewContainer.style.display = 'none';

      // REQUISITO ESTRICTO: Recargar inmediatamente la lista de anuncios en pantalla
      await this.loadAdsList();
      if (window.adsModule && typeof window.adsModule.preloadAndCacheAds === 'function') {
        window.adsModule.preloadAndCacheAds();
      }

      if (typeof Swal !== 'undefined') {
        await Swal.fire({
          icon: 'success',
          title: '¡Anuncio Publicado!',
          text: 'El anuncio fue registrado y renderizado exitosamente.',
          confirmButtonColor: '#34d399'
        });
      } else {
        alert('✅ ¡Anuncio publicado correctamente!');
      }
    } catch(err) {
      console.error("Excepción al crear anuncio:", err);
      if (typeof Swal !== 'undefined') {
        Swal.fire({
          icon: 'error',
          title: 'Error inesperado',
          text: err.message || 'Ocurrió un fallo de conexión.',
          confirmButtonColor: '#ef4444'
        });
      } else {
        alert('❌ Error inesperado: ' + err.message);
      }
    }
  },

  async handleCreateNotificacion(event) {
    if (event) event.preventDefault();

    const title = document.getElementById('notif-title')?.value.trim() || '';
    const category = document.getElementById('notif-category')?.value || 'Institucional';
    const message = document.getElementById('notif-message')?.value.trim() || '';
    const submitBtn = document.getElementById('btn-submit-notif');
    const directUrl = document.getElementById('notif-media-url')?.value.trim() || '';

    if (!title || !message) {
      alert('⚠️ Por favor ingresa el título y el contenido del comunicado.');
      return;
    }

    let mediaUrl = null;
    let mediaType = null;

    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ Publicando comunicado...';
      }

      if (category === 'Institucional') {
        if (this._selectedNotifMediaFile) {
          const supabase = (window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function')
            ? await window.BulaPayDB.initSupabase()
            : null;
          if (!supabase || !supabase.storage) {
            throw new Error('No se pudo conectar con Supabase Storage (bulapay-multimedia) para subir el archivo.');
          }

          if (submitBtn) submitBtn.textContent = '⏳ Subiendo multimedia...';
          const file = this._selectedNotifMediaFile;
          const fileExt = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
          const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'capacitacion';
          const filePath = `comunicados/comunicado_${Date.now()}_${baseName}.${fileExt}`;

          const { error: uploadErr } = await supabase.storage
            .from('bulapay-multimedia')
            .upload(filePath, file, { cacheControl: '3600', upsert: true });

          if (uploadErr) {
            throw new Error(`No se pudo subir el archivo a Supabase Storage (bulapay-multimedia): ${uploadErr.message}`);
          }

          const { data: publicUrlData } = supabase.storage
            .from('bulapay-multimedia')
            .getPublicUrl(filePath);

          mediaUrl = publicUrlData ? publicUrlData.publicUrl : null;
          mediaType = this._selectedNotifMediaType || this._inferNotifMediaTypeFromUrl(mediaUrl);
        } else if (directUrl) {
          if (!directUrl.startsWith('https://') && !directUrl.startsWith('http://')) {
            throw new Error('La URL multimedia debe comenzar por https:// o http://.');
          }
          mediaUrl = directUrl;
          mediaType = this._inferNotifMediaTypeFromUrl(directUrl);
        }
      }

      if (submitBtn) submitBtn.textContent = '⏳ Guardando comunicado...';
      await window.BulaPayDB.saveNotificacion({
        titulo: title,
        categoria: category,
        mensaje: message,
        media_url: mediaUrl,
        media_type: mediaType
      });

      alert('✅ ¡Comunicado gerencial publicado exitosamente!');
      const form = document.getElementById('form-create-notif');
      if (form) form.reset();
      this.clearNotifMedia();
      this.handleNotifCategoryChange();
      await this.loadNotificacionesList();
      if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
        window.adsModule.updateComunicadosBadge();
      }
    } catch(e) {
      console.error("Error al enviar comunicado:", e);
      alert('❌ Hubo un error al enviar el comunicado: ' + (e.message || 'Verifica la conexión.'));
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '📢 Publicar Comunicado Gerencial';
      }
    }
  },

  async loadNotificacionesList() {
    const container = document.getElementById('sa-notifs-list-container');
    if (!container) return;

    try {
      const notifs = (window.BulaPayDB && typeof window.BulaPayDB.getNotificaciones === 'function')
        ? await window.BulaPayDB.getNotificaciones()
        : [];

      if (!notifs || notifs.length === 0) {
        container.innerHTML = `
          <div style="background: rgba(15, 23, 42, 0.6); border: 1px dashed rgba(255,255,255,0.15); border-radius: 12px; padding: 1.5rem; text-align: center; color: #94a3b8;">
            <span style="font-size: 1.8rem;">📭</span>
            <p style="margin-top: 0.5rem; font-weight: 600; font-size: 0.85rem;">No hay comunicados gerenciales registrados.</p>
          </div>
        `;
        return;
      }

      let html = '<div style="display: flex; flex-direction: column; gap: 0.75rem;">';
      notifs.forEach(n => {
        const dateStr = n.created_at ? new Date(n.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        const cat = n.categoria || 'Institucional';
        let badgeColor = 'rgba(59, 130, 246, 0.2)';
        let textColor = '#60a5fa';
        if (cat.includes('Urgente') || cat.includes('Gerencial')) {
          badgeColor = 'rgba(245, 158, 11, 0.2)';
          textColor = '#fbbf24';
        } else if (cat.includes('Institucional')) {
          badgeColor = 'rgba(16, 185, 129, 0.2)';
          textColor = '#34d399';
        }

        html += `
          <div style="background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; padding: 1rem; display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
            <div style="flex: 1; min-width: 240px;">
              <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.4rem; flex-wrap: wrap;">
                <span style="background: ${badgeColor}; color: ${textColor}; font-size: 0.72rem; font-weight: 800; padding: 0.2rem 0.55rem; border-radius: 6px; text-transform: uppercase;">
                  ${cat}
                </span>
                <span style="font-size: 0.75rem; color: #94a3b8;">${dateStr}</span>
              </div>
              <h5 style="color: #ffffff; margin: 0 0 0.3rem 0; font-size: 0.92rem; font-weight: 700;">
                ${n.titulo || n.title || 'Comunicado Gerencial'}
              </h5>
              <p style="color: #cbd5e1; font-size: 0.83rem; line-height: 1.4; margin: 0; white-space: pre-line;">
                ${this._escapeSupportHtml(n.mensaje || n.message || '')}
              </p>
              ${n.media_url ? `
                <div style="margin-top: 0.5rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                  <button type="button" onclick="if(window.adsModule && window.adsModule.openDirectMediaModal){ window.adsModule.openDirectMediaModal(${JSON.stringify({ title: n.titulo || 'Capacitación', mediaUrl: n.media_url, mediaType: n.media_type || 'image', message: n.mensaje || '' }).replace(/"/g, '&quot;')}); }" style="padding: 0.3rem 0.7rem; font-size: 0.74rem; font-weight: 800; border-radius: 6px; background: rgba(2, 132, 199, 0.25); border: 1px solid rgba(56, 189, 248, 0.45); color: #38bdf8; cursor: pointer;">
                    ▶ Ver ${n.media_type === 'video' ? 'video' : 'imagen'} adjunto
                  </button>
                </div>
              ` : ''}
            </div>
            <button onclick="superadminModule.deleteNotificacion('${n.id}')" style="padding: 0.4rem 0.75rem; font-size: 0.75rem; font-weight: 700; border-radius: 6px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; cursor: pointer; white-space: nowrap;">
              🗑️ Eliminar
            </button>
          </div>
        `;
      });
      html += '</div>';
      container.innerHTML = html;
    } catch(e) {
      console.warn("Error cargando lista de comunicados:", e);
      container.innerHTML = `<p style="color: #94a3b8; font-size: 0.85rem;">No fue posible cargar los comunicados.</p>`;
    }
  },

  async deleteNotificacion(notifId) {
    if (!(await window.showCrediConfirm('¿Estás seguro de eliminar este comunicado gerencial?', "BulaPay"))) return;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.deleteNotificacion === 'function') {
        await window.BulaPayDB.deleteNotificacion(notifId);
      }
      await this.loadNotificacionesList();
      if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
        window.adsModule.updateComunicadosBadge();
      }
    } catch(e) {
      console.error("Error eliminando comunicado:", e);
    }
  },

  // Helper de validación de expiración en tiempo real (combina fecha_fin y hora_fin vs Date())
  isAdExpired(ad) {
    if (window.adsModule && typeof window.adsModule.isAdExpired === 'function') {
      return window.adsModule.isAdExpired(ad);
    }
    if (!ad) return false;
    const endDateStr = ad.fecha_fin || ad.end_date;
    if (!endDateStr || endDateStr === 'N/A' || endDateStr === 'undefined') return false;

    try {
      const cleanEnd = String(endDateStr).split('T')[0].trim();
      if (!cleanEnd) return false;

      const dateParts = cleanEnd.split('-').map(Number);
      if (dateParts.length !== 3 || dateParts.some(isNaN)) return false;

      const year = dateParts[0];
      const month = dateParts[1] - 1;
      const day = dateParts[2];

      const endTimeStr = String(ad.hora_fin || ad.end_time || '23:59').trim();
      const timeParts = endTimeStr.split(':').map(Number);
      const hours = isNaN(timeParts[0]) ? 23 : timeParts[0];
      const minutes = isNaN(timeParts[1]) ? 59 : timeParts[1];
      const seconds = isNaN(timeParts[2]) ? 59 : timeParts[2];

      const endDateTime = new Date(year, month, day, hours, minutes, seconds, 999);
      if (isNaN(endDateTime.getTime())) return false;

      const now = new Date();
      return now.getTime() > endDateTime.getTime();
    } catch(e) {
      return false;
    }
  },

  async loadAdsList() {
    const listContainer = document.getElementById('sa-ads-list-container');
    if (!listContainer) return;

    try {
      let ads = [];
      try {
        ads = await window.BulaPayDB.getAnnouncements();
      } catch(errAds) {
        console.warn("Excepción al cargar anuncios en superadmin:", errAds);
        ads = [];
      }

      if (!ads || ads.length === 0) {
        listContainer.innerHTML = `
          <div style="background: rgba(15, 23, 42, 0.6); border: 1px dashed rgba(255,255,255,0.15); border-radius: 12px; padding: 2rem; text-align: center; color: #94a3b8;">
            <span style="font-size: 2rem;">📭</span>
            <p style="margin-top: 0.5rem; font-weight: 600;">No hay anuncios registrados actualmente.</p>
          </div>
        `;
        return;
      }

      const todayObj = new Date();
      const yyyy = todayObj.getFullYear();
      const mm = String(todayObj.getMonth() + 1).padStart(2, '0');
      const dd = String(todayObj.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;

      // REQUISITO ESTRICTO: Declaración explícita de let html antes del bucle forEach
      let html = '<div style="display: flex; flex-direction: column; gap: 1rem;">';

      ads.forEach(ad => {
        const isActive = ad.active !== false && ad.active !== 'false' && ad.active !== 0 && ad.active !== '0';
        const cat = ad.categoria || ad.category || 'Comercial';
        const startDate = ad.fecha_inicio || ad.start_date || 'N/A';
        const endDate = ad.fecha_fin || ad.end_date || 'N/A';
        const startTime = ad.hora_inicio || ad.start_time || '00:00';
        const endTime = ad.hora_fin || ad.end_time || '23:59';
        const impresiones = ad.impresiones || ad.impressions || ad.views || 0;
        const clics = ad.clics || ad.clicks || 0;
        const isNav = ad.detonante_general || ad.trigger_navigation;
        const isClient = ad.detonante_cliente || ad.trigger_client_search;
        const desc = ad.descripcion || ad.title_description || ad.description || '';
        const imgUrl = ad.multimedia_url || ad.media_url || '';
        
        let catBadgeStyle = 'background: rgba(59, 130, 246, 0.2); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.4);';
        if (cat === 'Institucional') catBadgeStyle = 'background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4);';
        if (cat === 'Promoción') catBadgeStyle = 'background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4);';

        const triggersText = [
          (isNav ? '🌐 Navegación' : null),
          (isClient ? '💳 Consulta Cédula' : null)
        ].filter(Boolean).join(' | ') || 'Ninguno';

        // Validación en tiempo real combinando fecha_fin y hora_fin con Date() actual
        const isExpired = this.isAdExpired(ad);

        let statusBadgeHtml = '';
        let cardBorderColor = 'rgba(255,255,255,0.1)';

        if (isExpired) {
          statusBadgeHtml = `<span style="padding: 0.15rem 0.55rem; border-radius: 4px; font-size: 0.72rem; font-weight: 800; background: rgba(239, 68, 68, 0.25); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5);">🔴 Expirado</span>`;
          cardBorderColor = 'rgba(239, 68, 68, 0.35)';
        } else if (isActive) {
          statusBadgeHtml = `<span style="padding: 0.15rem 0.55rem; border-radius: 4px; font-size: 0.72rem; font-weight: 800; background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4);">● Activo</span>`;
          cardBorderColor = 'rgba(52, 211, 153, 0.3)';
        } else {
          statusBadgeHtml = `<span style="padding: 0.15rem 0.55rem; border-radius: 4px; font-size: 0.72rem; font-weight: 800; background: rgba(148, 163, 184, 0.2); color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.3);">○ Inactivo</span>`;
        }

        html += `
          <div style="background: #0f172a; border: 1px solid ${cardBorderColor}; border-radius: 12px; padding: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem;">
            
            <div style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 0.5rem 0.85rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; width: 100%;">
              <div style="display: flex; align-items: center; gap: 0.85rem; font-size: 0.85rem; font-weight: 700; color: #34d399;">
                <span>👁️ Impresiones: <strong style="color: #ffffff; font-size: 0.95rem;">${impresiones}</strong></span>
                <span style="color: rgba(255,255,255,0.25);">|</span>
                <span>🖱️ Clics: <strong style="color: #ffffff; font-size: 0.95rem;">${clics}</strong></span>
              </div>
              <span style="font-size: 0.72rem; color: #94a3b8; font-weight: 600;">📊 Métricas en Tiempo Real (Supabase Cloud)</span>
            </div>

            <div style="display: flex; flex-wrap: wrap; gap: 1rem; justify-content: space-between; align-items: center; width: 100%;">
              <div style="flex: 1; min-width: 260px;">
                <div style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.5rem; flex-wrap: wrap;">
                  <span style="padding: 0.2rem 0.6rem; border-radius: 6px; font-size: 0.75rem; font-weight: 700; ${catBadgeStyle}">
                    ${cat}
                  </span>
                  <span style="font-size: 0.78rem; color: ${isExpired ? '#fca5a5' : '#94a3b8'};">
                    📅 ${startDate} al ${endDate} (⏰ ${startTime} - ${endTime})
                  </span>
                  ${statusBadgeHtml}
                </div>

                <p style="color: #f8fafc; font-size: 0.9rem; margin: 0 0 0.5rem 0; white-space: pre-line;">
                  ${desc}
                </p>

                <div style="font-size: 0.76rem; color: #fbbf24; font-weight: 600;">
                  ⚡ Detonantes: ${triggersText}
                </div>
              </div>

              ${imgUrl ? `
                <div style="width: 100px; height: 75px; background: #0b132b; border-radius: 8px; overflow: hidden; display: flex; align-items: center; justify-content: center; border: 1px solid rgba(255,255,255,0.1);">
                  ${(window.adsModule && typeof window.adsModule.isVideoUrl === 'function' && window.adsModule.isVideoUrl(imgUrl)) ? `
                    <video src="${imgUrl}" muted style="width: 100%; height: 100%; object-fit: contain;"></video>
                  ` : `
                    <img src="${imgUrl}" style="width: 100%; height: 100%; object-fit: contain;">
                  `}
                </div>
              ` : ''}

              <div style="display: flex; gap: 0.5rem; align-items: center;">
                <button onclick="superadminModule.toggleAdStatus('${ad.id}', ${!isActive})" style="padding: 0.45rem 0.85rem; font-size: 0.78rem; font-weight: 700; border-radius: 6px; border: none; cursor: pointer; background: ${isActive ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)'}; color: ${isActive ? '#fca5a5' : '#34d399'}; border: 1px solid ${isActive ? 'rgba(239, 68, 68, 0.4)' : 'rgba(16, 185, 129, 0.4)'};">
                  ${isActive ? '⏸️ Desactivar' : '▶️ Activar'}
                </button>
                <button onclick="superadminModule.deleteAd('${ad.id}')" style="padding: 0.45rem 0.85rem; font-size: 0.78rem; font-weight: 700; border-radius: 6px; background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; cursor: pointer;">
                  🗑️ Eliminar
                </button>
              </div>
            </div>
          </div>
        `;
      });

      html += '</div>';
      listContainer.innerHTML = html;
    } catch(err) {
      console.warn("Error al cargar la lista de anuncios:", err);
      listContainer.innerHTML = `
        <div style="background: rgba(15, 23, 42, 0.6); border: 1px dashed rgba(255,255,255,0.15); border-radius: 12px; padding: 2rem; text-align: center; color: #94a3b8;">
          <span style="font-size: 2rem;">📭</span>
          <p style="margin-top: 0.5rem; font-weight: 600;">No hay anuncios registrados actualmente.</p>
        </div>
      `;
    }
  },

  async toggleAdStatus(adId, active) {
    try {
      await window.BulaPayDB.toggleAnnouncementStatus(adId, active);
      await this.loadAdsList();
    } catch(e) {
      console.error("Error cambiando estado del anuncio:", e);
    }
  },

  async deleteAd(adId) {
    if (!(await window.showCrediConfirm('¿Estás seguro de eliminar este anuncio publicitario?', "BulaPay"))) return;
    try {
      await window.BulaPayDB.deleteAnnouncement(adId);
      await this.loadAdsList();
    } catch(e) {
      console.error("Error eliminando anuncio:", e);
    }
  },

  // -------------------------------------------------------------
  // MÓDULO ANALÍTICO DE ANUNCIOS ACTIVOS / EN LÍNEA (bulapay-v353)
  // -------------------------------------------------------------
  async openAdsAnalyticsModal() {
    const modal = document.getElementById('modal-ads-analytics');
    if (modal) {
      modal.style.display = 'flex';
      await this.loadActiveAdsAnalytics();
    }
  },

  closeAdsAnalyticsModal() {
    const modal = document.getElementById('modal-ads-analytics');
    if (modal) {
      modal.style.display = 'none';
    }
  },

  async loadActiveAdsAnalytics() {
    const selectEl = document.getElementById('select-analytics-active-ad');
    const cardEl = document.getElementById('analytics-ad-detail-card');
    if (!selectEl || !cardEl) return;

    selectEl.innerHTML = '<option value="">⏳ Consultando anuncios activos en Supabase Cloud...</option>';
    cardEl.innerHTML = '<p style="color: #94a3b8; font-size: 0.85rem; text-align: center;">Cargando ficha analítica...</p>';

    try {
      let ads = [];
      try {
        ads = await window.BulaPayDB.getAnnouncements();
      } catch(err) {
        console.warn("Error consultando anuncios para analíticas:", err);
        ads = [];
      }

      this._cachedAnnouncements = ads || [];
      const activeAds = (ads || []).filter(ad => {
        const isActive = ad.active !== false && ad.active !== 'false' && ad.active !== 0 && ad.active !== '0';
        const isExpired = this.isAdExpired(ad);
        return isActive && !isExpired;
      });

      if (!activeAds || activeAds.length === 0) {
        selectEl.innerHTML = '<option value="">⚠️ No hay anuncios activos / en línea</option>';
        cardEl.innerHTML = `
          <div style="background: rgba(15, 23, 42, 0.7); border: 1px dashed rgba(239, 68, 68, 0.4); border-radius: 12px; padding: 2rem; text-align: center; color: #94a3b8;">
            <span style="font-size: 2.5rem;">📭</span>
            <h4 style="color: #f8fafc; margin: 0.75rem 0 0.25rem 0; font-size: 1.05rem;">Sin Anuncios Activos en Línea</h4>
            <p style="font-size: 0.83rem; margin: 0; color: #94a3b8;">Todos los anuncios en Supabase se encuentran desactivados, expirados o no hay anuncios registrados. Activa un anuncio en la lista para ver su reporte analítico.</p>
          </div>
        `;
        return;
      }

      let optionsHtml = '';
      activeAds.forEach(ad => {
        const cat = ad.categoria || ad.category || 'Comercial';
        const snippet = ad.descripcion ? (ad.descripcion.length > 50 ? ad.descripcion.substring(0, 50) + '...' : ad.descripcion) : `Anuncio ID: ${ad.id}`;
        optionsHtml += `<option value="${ad.id}">🟢 [${cat}] ${snippet}</option>`;
      });

      selectEl.innerHTML = optionsHtml;
      this.renderSelectedAdAnalytics(activeAds[0].id);
    } catch(err) {
      console.error("Error al cargar analíticas de anuncios:", err);
      selectEl.innerHTML = '<option value="">❌ Error de conexión con Supabase</option>';
    }
  },

  renderSelectedAdAnalytics(adId) {
    const cardEl = document.getElementById('analytics-ad-detail-card');
    if (!cardEl) return;

    if (!adId || !this._cachedAnnouncements) {
      cardEl.innerHTML = '<p style="color: #94a3b8;">Selecciona un anuncio válido de la lista.</p>';
      return;
    }

    const ad = this._cachedAnnouncements.find(a => String(a.id) === String(adId));
    if (!ad) {
      cardEl.innerHTML = '<p style="color: #f87171;">El anuncio seleccionado no fue encontrado en Supabase.</p>';
      return;
    }

    const isActive = ad.active !== false && ad.active !== 'false';
    const isExpired = this.isAdExpired(ad);
    const cat = ad.categoria || ad.category || 'Comercial';
    const startDate = ad.fecha_inicio || ad.start_date || 'N/A';
    const endDate = ad.fecha_fin || ad.end_date || 'N/A';
    const startTime = ad.hora_inicio || ad.start_time || '00:00';
    const endTime = ad.hora_fin || ad.end_time || '23:59';
    const impresiones = Number(ad.impresiones || ad.impressions || ad.views || 0);
    const clics = Number(ad.clics || ad.clicks || 0);
    const ctr = impresiones > 0 ? ((clics / impresiones) * 100).toFixed(1) : '0.0';
    const isNav = Boolean(ad.detonante_general || ad.trigger_navigation);
    const isClient = Boolean(ad.detonante_cliente || ad.trigger_client_search);
    const desc = ad.descripcion || ad.title_description || ad.description || 'Sin contenido de mensaje.';
    const imgUrl = ad.multimedia_url || ad.media_url || '';

    let catBadgeStyle = 'background: rgba(59, 130, 246, 0.2); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.4);';
    if (cat === 'Institucional') catBadgeStyle = 'background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4);';
    if (cat === 'Promoción') catBadgeStyle = 'background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4);';

    const isVideo = (window.adsModule && typeof window.adsModule.isVideoUrl === 'function' && window.adsModule.isVideoUrl(imgUrl));

    let statusLabel = 'Inactivo';
    let statusBadgeStyle = 'background: rgba(148, 163, 184, 0.2); color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.3);';

    if (isExpired) {
      statusLabel = 'Expirado';
      statusBadgeStyle = 'background: rgba(239, 68, 68, 0.25); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5);';
    } else if (isActive) {
      statusLabel = 'Activo / En Línea';
      statusBadgeStyle = 'background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4);';
    }

    cardEl.innerHTML = `
      <!-- Tarjeta Principal de Información Profunda -->
      <div style="background: #0f172a; border: 1px solid rgba(59, 130, 246, 0.3); border-radius: 14px; padding: 1.25rem; display: flex; flex-direction: column; gap: 1.25rem;">
        
        <!-- Fila Superior: Badge Categoria + Vigencia -->
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 0.85rem;">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <span style="padding: 0.25rem 0.75rem; border-radius: 6px; font-size: 0.8rem; font-weight: 700; ${catBadgeStyle}">
              ${cat}
            </span>
            <span style="padding: 0.2rem 0.6rem; border-radius: 6px; font-size: 0.78rem; font-weight: 700; ${statusBadgeStyle}">
              ● ${statusLabel}
            </span>
          </div>
          <div style="font-size: 0.8rem; color: #94a3b8; font-weight: 600; display: flex; align-items: center; gap: 0.3rem;">
            <span>📅 Vigencia:</span>
            <strong style="color: #f8fafc;">${startDate} al ${endDate} (${startTime} - ${endTime})</strong>
          </div>
        </div>

        <!-- Fila de Métricas KPIs (3 Cajas de Impacto) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.85rem;">
          <!-- KPI: Impresiones -->
          <div style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.08) 100%); border: 1px solid rgba(16, 185, 129, 0.35); border-radius: 10px; padding: 1rem; text-align: center;">
            <span style="font-size: 0.75rem; color: #34d399; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px; display: block; margin-bottom: 0.25rem;">Impresiones</span>
            <div style="font-size: 1.8rem; font-weight: 900; color: #ffffff; display: flex; align-items: center; justify-content: center; gap: 0.4rem;">
              <span>👀</span> ${impresiones}
            </div>
            <span style="font-size: 0.7rem; color: #94a3b8;">Vistas acumuladas</span>
          </div>

          <!-- KPI: Clics -->
          <div style="background: linear-gradient(135deg, rgba(59, 130, 246, 0.15) 0%, rgba(29, 78, 216, 0.08) 100%); border: 1px solid rgba(59, 130, 246, 0.35); border-radius: 10px; padding: 1rem; text-align: center;">
            <span style="font-size: 0.75rem; color: #60a5fa; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px; display: block; margin-bottom: 0.25rem;">Clics Interactivos</span>
            <div style="font-size: 1.8rem; font-weight: 900; color: #ffffff; display: flex; align-items: center; justify-content: center; gap: 0.4rem;">
              <span>🖱️</span> ${clics}
            </div>
            <span style="font-size: 0.7rem; color: #94a3b8;">Interacciones directas</span>
          </div>

          <!-- KPI: CTR Ratio -->
          <div style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.15) 0%, rgba(217, 119, 6, 0.08) 100%); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 10px; padding: 1rem; text-align: center;">
            <span style="font-size: 0.75rem; color: #fbbf24; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px; display: block; margin-bottom: 0.25rem;">Ratio CTR</span>
            <div style="font-size: 1.8rem; font-weight: 900; color: #ffffff; display: flex; align-items: center; justify-content: center; gap: 0.2rem;">
              📈 ${ctr}%
            </div>
            <span style="font-size: 0.7rem; color: #94a3b8;">Conversión clic / vista</span>
          </div>
        </div>

        <!-- Fila: Detonantes Configurados -->
        <div style="background: rgba(30, 41, 59, 0.7); border-radius: 10px; padding: 0.85rem 1rem; border: 1px solid rgba(255,255,255,0.06);">
          <span style="font-size: 0.8rem; font-weight: 800; color: #fbbf24; display: block; margin-bottom: 0.5rem;">⚡ Detonantes de Presentación Configurados:</span>
          <div style="display: flex; gap: 1rem; flex-wrap: wrap; font-size: 0.82rem;">
            <div style="display: flex; align-items: center; gap: 0.4rem; background: rgba(15, 23, 42, 0.8); padding: 0.35rem 0.75rem; border-radius: 6px; border: 1px solid ${isNav ? 'rgba(52, 211, 153, 0.4)' : 'rgba(255,255,255,0.1)'};">
              <span>${isNav ? '✅' : '❌'}</span>
              <span style="color: ${isNav ? '#f8fafc' : '#64748b'};">🌐 Navegación / Inicio de Sesión: <strong>${isNav ? 'Habilitado' : 'Deshabilitado'}</strong></span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.4rem; background: rgba(15, 23, 42, 0.8); padding: 0.35rem 0.75rem; border-radius: 6px; border: 1px solid ${isClient ? 'rgba(52, 211, 153, 0.4)' : 'rgba(255,255,255,0.1)'};">
              <span>${isClient ? '✅' : '❌'}</span>
              <span style="color: ${isClient ? '#f8fafc' : '#64748b'};">💳 Consulta de Cédula (Cliente): <strong>${isClient ? 'Habilitado' : 'Deshabilitado'}</strong></span>
            </div>
          </div>
        </div>

        <!-- Fila: Contenido del Mensaje y Previsualización Multimedia -->
        <div style="display: flex; flex-direction: column; gap: 0.75rem;">
          <span style="font-size: 0.8rem; font-weight: 800; color: #94a3b8;">📝 Contenido del Mensaje y Banner Adjunto:</span>
          <div style="background: rgba(30, 41, 59, 0.5); border-left: 4px solid #3b82f6; border-radius: 6px; padding: 0.85rem 1rem; font-size: 0.88rem; color: #f8fafc; line-height: 1.5; white-space: pre-line;">
            ${desc}
          </div>

          ${imgUrl ? `
            <div style="margin-top: 0.25rem;">
              <span style="font-size: 0.75rem; color: #60a5fa; font-weight: 700; display: block; margin-bottom: 0.4rem;">
                ${isVideo ? '🎥 Previsualización del Video Anuncio:' : '🖼️ Previsualización de la Imagen / Banner:'}
              </span>
              <div style="max-height: 220px; width: 100%; background: #000000; border-radius: 10px; overflow: hidden; display: flex; align-items: center; justify-content: center; border: 1px solid rgba(255,255,255,0.15);">
                ${isVideo ? `
                  <video src="${imgUrl}" controls muted style="max-height: 220px; width: 100%; object-fit: contain;"></video>
                ` : `
                  <img src="${imgUrl}" style="max-height: 220px; width: 100%; object-fit: contain;">
                `}
              </div>
            </div>
          ` : `
            <div style="padding: 0.75rem; border: 1px dashed rgba(255,255,255,0.1); border-radius: 8px; text-align: center; color: #64748b; font-size: 0.8rem;">
              (Este anuncio es de tipo textual, sin banner o video adjunto)
            </div>
          `}
        </div>

      </div>
    `;
  },

  // ----------------------------------------------------
  // NUEVAS FUNCIONALIDADES: BLOQUEO POR MORA Y PROGRAMACIÓN DE COBROS
  // ----------------------------------------------------
  async toggleUserBloqueo(username, currentlyBlocked) {
    const targetStatus = !currentlyBlocked;
    const actionText = targetStatus ? '🔴 BLOQUEAR ACCESO POR IMPAGO/MORA' : '🟢 DESBLOQUEAR Y RESTABLECER SERVICIO';
    const confirmMsg = `¿Confirma cambiar el estado del usuario "${username}"?\n\nAcción: ${actionText}\n\n` +
      (targetStatus ? 'El usuario quedará impedido de iniciar sesión de forma inmediata.' : 'El usuario podrá volver a ingresar normalmente a la aplicación.');

    if (!(await window.showCrediConfirm(confirmMsg, "BulaPay"))) return;

    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.toggleUserBloqueoMora === 'function') {
        await window.BulaPayDB.toggleUserBloqueoMora(username, targetStatus);
      }
      alert(`🎉 Estado actualizado con éxito.\n\n👤 Usuario: ${username}\nNuevo Estado: ${targetStatus ? '🔴 Suspendido por Mora' : '🟢 Activo'}`);
      if (typeof this.renderCurrentTab === 'function') {
        await this.renderCurrentTab();
      }
    } catch(err) {
      console.error("Error al actualizar bloqueo por mora:", err);
      alert('❌ Error al actualizar el estado de bloqueo en Supabase.');
    }
  },

  async openProgramarCobroModal(e) {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }

    let modal = document.getElementById('modal-programar-cobro');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'modal-programar-cobro';
    modal.style.cssText = `
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      background: rgba(11, 19, 43, 0.88) !important;
      backdrop-filter: blur(8px) !important;
      z-index: 999999 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding: 1rem !important;
      box-sizing: border-box !important;
      font-family: system-ui, -apple-system, sans-serif !important;
    `;

    document.body.appendChild(modal);
    await this.renderProgramarCobroModalContent();
  },

  async renderProgramarCobroModalContent() {
    const modal = document.getElementById('modal-programar-cobro');
    if (!modal) return;

    let progs = [];
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getProgramacionCobros === 'function') {
        progs = await window.BulaPayDB.getProgramacionCobros();
      }
    } catch(e) {}

    const isOnRegisterItem = (p) => {
      if (window.BulaPayDB && typeof window.BulaPayDB.isRegistroProgramacionCobro === 'function') {
        return window.BulaPayDB.isRegistroProgramacionCobro(p);
      }
      return Boolean(p && (p.id === 'prog_al_registrarse' || String(p.target_roles || '').toLowerCase() === 'al_registrarse' || Number(p.dias_previos) === -1));
    };

    const getTipoMensajeItem = (p) => {
      if (window.BulaPayDB && typeof window.BulaPayDB.getProgramacionTipoMensaje === 'function') {
        return window.BulaPayDB.getProgramacionTipoMensaje(p);
      }
      return String((p && (p.tipo_mensaje || p.tipoMensaje)) || 'alerta').trim().toLowerCase() || 'alerta';
    };

    let rowsHtml = '';
    if (Array.isArray(progs) && progs.length > 0) {
      // Ordenar: primero 'al_registrarse' (si existe) y luego 5 -> 4 -> 3 -> 2 -> 1 días
      progs.sort((a, b) => {
        const aReg = isOnRegisterItem(a) ? 1 : 0;
        const bReg = isOnRegisterItem(b) ? 1 : 0;
        if (aReg !== bReg) return bReg - aReg;
        return (Number(b.dias_previos) || 0) - (Number(a.dias_previos) || 0);
      });
      progs.forEach(p => {
        const isReg = isOnRegisterItem(p);
        const tipoMsg = getTipoMensajeItem(p);
        const isOferta = tipoMsg === 'oferta_descuento';
        const isInfo = tipoMsg === 'informativo';

        let badgeColor = p.dias_previos <= 1 ? 'rgba(239, 68, 68, 0.25)' : (p.dias_previos <= 3 ? 'rgba(245, 158, 11, 0.25)' : 'rgba(59, 130, 246, 0.25)');
        let textColor = p.dias_previos <= 1 ? '#fca5a5' : (p.dias_previos <= 3 ? '#fcd34d' : '#93c5fd');
        let badgeLabel = `📅 Faltan ${p.dias_previos} Días ${p.dias_previos === 1 ? '(Último Día)' : ''}`;
        let cardBorderColor = 'rgba(255, 255, 255, 0.12)';
        let extraTypeBadgeHtml = '';

        if (isReg) {
          if (isOferta) {
            badgeColor = 'rgba(245, 158, 11, 0.26)';
            textColor = '#fde68a';
            badgeLabel = '🎁 OFERTA DE DESCUENTO — Al registrarse';
            cardBorderColor = 'rgba(245, 158, 11, 0.45)';
          } else if (isInfo) {
            badgeColor = 'rgba(56, 189, 248, 0.25)';
            textColor = '#7dd3fc';
            badgeLabel = '📢 INFORMATIVO — Al registrarse';
            cardBorderColor = 'rgba(56, 189, 248, 0.4)';
          } else {
            badgeColor = 'rgba(16, 185, 129, 0.25)';
            textColor = '#34d399';
            badgeLabel = '🎉 AL REGISTRARSE — Permanente';
            cardBorderColor = 'rgba(16, 185, 129, 0.35)';
          }
        } else if (isOferta) {
          extraTypeBadgeHtml = `<span style="background: rgba(245, 158, 11, 0.22); color: #fde68a; padding: 0.18rem 0.5rem; border-radius: 6px; font-weight: 800; font-size: 0.7rem;">🎁 Oferta de descuento</span>`;
        } else if (isInfo) {
          extraTypeBadgeHtml = `<span style="background: rgba(56, 189, 248, 0.22); color: #7dd3fc; padding: 0.18rem 0.5rem; border-radius: 6px; font-weight: 800; font-size: 0.7rem;">📢 Informativo</span>`;
        }

        rowsHtml += `
          <div style="background: rgba(15, 23, 42, 0.8); border: 1px solid ${cardBorderColor}; border-radius: 12px; padding: 0.9rem; margin-bottom: 0.75rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;">
            <div style="flex: 1; min-width: 260px;">
              <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem; flex-wrap: wrap;">
                <span style="background: ${badgeColor}; color: ${textColor}; padding: 0.2rem 0.6rem; border-radius: 6px; font-weight: 800; font-size: 0.75rem; text-transform: uppercase;">
                  ${badgeLabel}
                </span>
                ${extraTypeBadgeHtml}
                <span style="font-size: 0.72rem; color: ${p.activo !== false ? '#34d399' : '#94a3b8'}; font-weight: 700;">
                  ${p.activo !== false ? '🟢 Programado Activo' : '⚪ Pausado'}
                </span>
              </div>
              <h5 style="color: #ffffff; margin: 0 0 0.25rem 0; font-size: 0.92rem; font-weight: 800;">${p.titulo}</h5>
              <p style="color: #cbd5e1; font-size: 0.82rem; margin: 0; line-height: 1.35;">${p.mensaje}</p>
            </div>
            <div style="display: flex; gap: 0.4rem; align-items: center;">
              <button onclick="superadminModule.toggleCobroActivo('${p.id}', ${p.activo !== false})" class="btn" style="padding: 0.4rem 0.75rem; font-size: 0.75rem; font-weight: 700; background: rgba(255,255,255,0.1); color: #f8fafc; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; cursor: pointer;">
                ${p.activo !== false ? '⏸️ Pausar' : '▶️ Activar'}
              </button>
              <button onclick="superadminModule.eliminarCobroProgramado('${p.id}')" class="btn" style="padding: 0.4rem 0.75rem; font-size: 0.75rem; font-weight: 700; background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 6px; cursor: pointer;">
                🗑️ Eliminar
              </button>
            </div>
          </div>
        `;
      });
    } else {
      rowsHtml = `<p style="color: #94a3b8; text-align: center; padding: 1rem;">No hay recordatorios programados actualmente.</p>`;
    }

    modal.innerHTML = `
      <div style="background: #1c2541; border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 16px; width: 100%; max-width: 820px; max-height: 90vh; overflow-y: auto; padding: 1.75rem; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.7); color: #f8fafc;">
        
        <!-- Header -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.12); padding-bottom: 1rem; margin-bottom: 1.25rem;">
          <div>
            <span style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; font-weight: 800; font-size: 0.75rem; padding: 0.25rem 0.65rem; border-radius: 9999px; text-transform: uppercase;">🔔 MÓDULO DE NOTIFICACIONES Y CAMPANITA BULAPAY</span>
            <h3 style="font-size: 1.35rem; font-weight: 900; color: #ffffff; margin-top: 0.4rem; margin-bottom: 0.15rem; display: flex; align-items: center; gap: 0.5rem;">
              <span>📅 Programación de Mensajes de Cobro Preventivo</span>
            </h3>
            <p style="color: #94a3b8; font-size: 0.82rem; margin: 0;">Configura el envío progresivo y automatizado de avisos de suspensión por mora a los usuarios.</p>
          </div>
          <button onclick="document.getElementById('modal-programar-cobro').remove()" style="background: rgba(255,255,255,0.1); border: none; color: #ffffff; font-size: 1.2rem; font-weight: 800; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center;">✕</button>
        </div>

        <!-- Botones de Acción Rápida -->
        <div style="background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 12px; padding: 1rem; margin-bottom: 1.25rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.8rem;">
          <div>
            <h5 style="color: #fbbf24; margin: 0 0 0.2rem 0; font-size: 0.9rem; font-weight: 800;">⚡ Cadena 100% Automática e Interna</h5>
            <p style="color: #cbd5e1; font-size: 0.78rem; margin: 0;">Los avisos (5 a 1 días) se evalúan internamente contra la fecha de cada usuario al iniciar sesión y aparecen de forma privada en su campanita.</p>
          </div>
          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
            <button onclick="superadminModule.cargarPlantillaProgresivaCobros()" class="btn" style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #0b132b; font-weight: 800; font-size: 0.8rem; padding: 0.55rem 1rem; border: none; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 10px rgba(245, 158, 11, 0.3);">
              🚀 Restablecer / Cargar Cadena de 5 Días
            </button>
          </div>
        </div>

        <!-- Formulario para Añadir/Editar Mensaje de Cobro -->
        <form id="form-nuevo-mensaje-cobro" onsubmit="event.preventDefault(); superadminModule.guardarMensajeCobroForm(event);" style="background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 1.2rem; margin-bottom: 1.5rem;">
          <h4 style="color: #38bdf8; font-size: 0.95rem; font-weight: 800; margin: 0 0 0.85rem 0;">✏️ Agregar o Modificar Recordatorio Programado</h4>
          
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.85rem; margin-bottom: 0.85rem;">
            <div>
              <label for="cobro-dias-previos" style="display: block; font-size: 0.78rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.3rem;">Días Previos al Corte:</label>
              <select id="cobro-dias-previos" style="width: 100%; padding: 0.55rem; font-size: 0.85rem; border-radius: 8px; background: #1e293b; color: #ffffff; border: 1px solid rgba(255,255,255,0.2); outline: none;">
                <option value="al_registrarse">Al registrarse (Mensaje Permanente)</option>
                <option value="5" selected>5 Días Antes</option>
                <option value="4">4 Días Antes</option>
                <option value="3">3 Días Antes (Advertencia)</option>
                <option value="2">2 Días Antes (Urgente)</option>
                <option value="1">1 Día Antes (Último Día previo a suspensión)</option>
              </select>
            </div>
            <div>
              <label for="cobro-tipo-mensaje" style="display: block; font-size: 0.78rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.3rem;">Tipo de Mensaje:</label>
              <select id="cobro-tipo-mensaje" style="width: 100%; padding: 0.55rem; font-size: 0.85rem; border-radius: 8px; background: #1e293b; color: #ffffff; border: 1px solid rgba(255,255,255,0.2); outline: none;">
                <option value="alerta" selected>Alerta / Preventivo</option>
                <option value="oferta_descuento">🎁 Oferta de descuento</option>
                <option value="informativo">📢 Informativo / General</option>
              </select>
            </div>
          </div>

          <div style="margin-bottom: 0.85rem;">
            <label for="cobro-titulo-input" style="display: block; font-size: 0.78rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.3rem;">Título del Mensaje:</label>
            <input type="text" id="cobro-titulo-input" placeholder="Ej: 🚨 Advertencia Preventiva - Faltan 3 días para suspensión" required style="width: 100%; padding: 0.55rem; font-size: 0.85rem; border-radius: 8px; background: #1e293b; color: #ffffff; border: 1px solid rgba(255,255,255,0.2); outline: none; box-sizing: border-box;">
          </div>

          <div style="margin-bottom: 1rem;">
            <label for="cobro-mensaje-textarea" style="display: block; font-size: 0.78rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.3rem;">Texto de Advertencia Preventiva:</label>
            <textarea id="cobro-mensaje-textarea" rows="3" placeholder="Ingresa el mensaje preventivo de cobro que se mostrará en las notificaciones..." required style="width: 100%; padding: 0.65rem; font-size: 0.85rem; border-radius: 8px; background: #1e293b; color: #ffffff; border: 1px solid rgba(255,255,255,0.2); outline: none; line-height: 1.4; resize: vertical; box-sizing: border-box;"></textarea>
          </div>

          <div style="display: flex; justify-content: flex-end;">
            <button type="submit" class="btn" style="background: rgba(56, 189, 248, 0.2); color: #38bdf8; font-weight: 800; font-size: 0.85rem; padding: 0.6rem 1.3rem; border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 8px; cursor: pointer;">
              💾 Guardar Recordatorio
            </button>
          </div>
        </form>

        <!-- Lista de Mensajes Programados -->
        <h4 style="color: #ffffff; font-size: 1rem; font-weight: 800; margin: 0 0 0.85rem 0;">📋 Cadena Progresiva de Cobro Configurada</h4>
        <div id="lista-cobros-programados-container">
          ${rowsHtml}
        </div>

      </div>
    `;
  },

  async guardarMensajeCobroForm(e) {
    if (e) e.preventDefault();
    const diasInput = document.getElementById('cobro-dias-previos');
    const tipoMensajeInput = document.getElementById('cobro-tipo-mensaje');
    const tituloInput = document.getElementById('cobro-titulo-input');
    const mensajeInput = document.getElementById('cobro-mensaje-textarea');

    if (!diasInput || !tituloInput || !mensajeInput) return;
    const dias = diasInput.value;
    const tipoMensaje = tipoMensajeInput ? String(tipoMensajeInput.value || 'alerta').trim().toLowerCase() : 'alerta';
    const titulo = tituloInput.value.trim();
    const mensaje = mensajeInput.value.trim();

    if (!titulo || !mensaje) {
      alert('Por favor completa todos los campos.');
      return;
    }

    try {
      const isOnRegister = String(dias || '').trim().toLowerCase() === 'al_registrarse';
      await window.BulaPayDB.saveProgramacionCobro(
        isOnRegister
          ? {
              id: 'prog_al_registrarse',
              dias_previos: 'al_registrarse',
              target_roles: 'al_registrarse',
              prioridad: 'Permanente',
              tipo_mensaje: tipoMensaje,
              titulo: titulo,
              mensaje: mensaje,
              activo: true
            }
          : {
              id: `prog_${dias}d`,
              dias_previos: parseInt(dias),
              tipo_mensaje: tipoMensaje,
              titulo: titulo,
              mensaje: mensaje,
              activo: true
            }
      );
      let okMsg = '✅ Mensaje de cobro programado guardado correctamente.';
      if (isOnRegister && tipoMensaje === 'oferta_descuento') {
        okMsg = '✅ Recordatorio "🎁 OFERTA DE DESCUENTO — Al registrarse" guardado correctamente.';
      } else if (isOnRegister) {
        okMsg = '✅ Recordatorio "Al registrarse (Mensaje Permanente)" guardado correctamente.';
      }
      alert(okMsg);
      await this.renderProgramarCobroModalContent();
    } catch(err) {
      console.error("Error al guardar mensaje de cobro:", err);
      alert('❌ Error al guardar el recordatorio de cobro.');
    }
  },

  async cargarPlantillaProgresivaCobros() {
    if (!(await window.showCrediConfirm('¿Confirma cargar la cadena progresiva estándar de recordatorios de cobro (5 a 1 días)?', 'BulaPay'))) return;

    const plantillas = [
      { id: 'prog_5d', dias_previos: 5, titulo: '📢 Recordatorio de Pago - 5 Días', mensaje: 'Estimado usuario: Le recordamos que faltan 5 días para la fecha de vencimiento de su servicio BulaPay. Realice su pago a tiempo para evitar suspensiones.', activo: true },
      { id: 'prog_4d', dias_previos: 4, titulo: '⚠️ Recordatorio Preventivo - 4 Días', mensaje: 'Faltan 4 días para el corte de su suscripción. Por favor efectúe el pago para mantener sus rutas y cobros activos.', activo: true },
      { id: 'prog_3d', dias_previos: 3, titulo: '🚨 Advertencia Preventiva - 3 Días', mensaje: 'Atención: Solo restan 3 días antes de la suspensión del servicio por impago. Evite la interrupción de su acceso.', activo: true },
      { id: 'prog_2d', dias_previos: 2, titulo: '🔥 URGENTE: Corte Próximo - 2 Días', mensaje: 'Faltan 2 días para el bloqueo por mora de su cuenta. Por favor reporte su pago inmediatamente a administración.', activo: true },
      { id: 'prog_1d', dias_previos: 1, titulo: '⛔ ÚLTIMO AVISO - Suspensión Mañana', mensaje: '🚨 ULTIMO DÍA PREVIO A SUSPENSIÓN: Su cuenta entrará en bloqueo automático por impago al finalizar el día de mañana.', activo: true }
    ];

    try {
      for (const p of plantillas) {
        await window.BulaPayDB.saveProgramacionCobro(p);
      }
      alert('🎉 Cadena progresiva de 5 días de cobro preventivo cargada con éxito.');
      await this.renderProgramarCobroModalContent();
    } catch(e) {
      console.error("Error cargando plantillas:", e);
    }
  },

  async toggleCobroActivo(id, currentlyActive) {
    try {
      const progs = await window.BulaPayDB.getProgramacionCobros();
      const item = progs.find(p => p.id === id);
      if (item) {
        item.activo = !currentlyActive;
        await window.BulaPayDB.saveProgramacionCobro(item);
        await this.renderProgramarCobroModalContent();
      }
    } catch(e) {}
  },

  async eliminarCobroProgramado(id) {
    if (!(await window.showCrediConfirm('¿Confirma eliminar este recordatorio programado?', "BulaPay"))) return;
    try {
      await window.BulaPayDB.deleteProgramacionCobro(id);
      await this.renderProgramarCobroModalContent();
    } catch(e) {}
  },

  // ----------------------------------------------------
  // NUEVA SECCIÓN Y MODAL: GESTIÓN RÁPIDA POR CÉDULA
  // ----------------------------------------------------
  async buscarUsuarioPorCedulaDirecto(cedulaQuery, containerId = 'sa-quick-cedula-result-container') {
    const inputEl = document.getElementById('sa-quick-cedula-input') || document.getElementById('sa-modal-cedula-input');
    const query = (cedulaQuery || (inputEl ? inputEl.value : '')).toString().trim().toLowerCase();
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!query) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    let allUsers = [];
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getAllUsers === 'function') {
        allUsers = await window.BulaPayDB.getAllUsers();
      }
    } catch(e) {}
    if (!allUsers || allUsers.length === 0) {
      allUsers = this._allLoadedUsers || (window.BulaPayDB && window.BulaPayDB.cachedUsers) || this.getFallbackUsers();
    }

    const matchingUsers = allUsers.filter(u => 
      (u.documentNumber && String(u.documentNumber).toLowerCase().trim() === query) ||
      (u.username && String(u.username).toLowerCase().trim() === query) ||
      (u.name && String(u.name).toLowerCase().includes(query))
    );

    if (!matchingUsers || matchingUsers.length === 0) {
      container.style.display = 'block';
      container.innerHTML = `
        <div style="background: #0b132b; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 10px; padding: 1.25rem; text-align: center; color: #fca5a5;">
          <span style="font-size: 1.5rem;">🔍</span>
          <p style="margin: 0.3rem 0 0 0; font-weight: 700; font-size: 0.9rem;">No se encontró ningún usuario registrado con la cédula / término "${query}".</p>
        </div>
      `;
      return;
    }

    // Priorizar inteligentemente si varios usuarios comparten cédula o coinciden
    matchingUsers.sort((a, b) => {
      const getScore = (u) => {
        let s = 0;
        const uName = String(u.username || '').toLowerCase().trim();
        const uRole = String(u.role || '').toLowerCase().trim();
        if (uName === query) s += 100;
        if (uRole.includes('supervis') || uRole.includes('admin')) s += 50;
        if (u.bloqueado_por_mora !== true && u.bloqueado_por_mora !== 'true') s += 20;
        s += Number(u.ciclo_actual || 1);
        return s;
      };
      return getScore(b) - getScore(a);
    });

    const matchedUser = matchingUsers[0];

    // Identificar si es Agente de Ruta y sincronizar con su supervisor
    const rLower = String(matchedUser.role || '').toLowerCase().trim();
    const isAgent = rLower === 'agente de ruta' || rLower === 'agent' || rLower === 'agente' || rLower === 'cobrador' || (!matchedUser.role && (matchedUser.supervisor_id || matchedUser.supervisor || matchedUser.routeId));
    let supUser = null;

    if (isAgent) {
      let supId = matchedUser.supervisor_id || matchedUser.supervisor || (
        (['carlos26', 'cesar26', 'jesus26'].includes(String(matchedUser.username || '').toLowerCase())) ? 'erick26' : null
      );
      if (!supId && matchedUser.routeId && window.BulaPayDB && typeof window.BulaPayDB.getAllRoutes === 'function') {
        try {
          const routes = await window.BulaPayDB.getAllRoutes();
          const rMatch = routes.find(r => String(r.id) === String(matchedUser.routeId) || String(r.agentUsername || '').toLowerCase() === String(matchedUser.username || '').toLowerCase());
          if (rMatch && rMatch.supervisor_id) supId = rMatch.supervisor_id;
        } catch(e) {}
      }
      if (supId) {
        const sLow = String(supId).toLowerCase().trim();
        supUser = allUsers.find(u => {
          return String(u.username || '').toLowerCase().trim() === sLow ||
                 String(u.documentNumber || u.documento_firmante || '').trim() === sLow ||
                 String(u.id || '').trim() === sLow;
        });
        if (!supUser && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
          try {
            supUser = await window.BulaPayDB.getUserByUsername(supId, true);
          } catch(e) {}
        }
      }
      if (supUser) {
        matchedUser._supervisorUser = supUser;
        matchedUser.supervisor_id = matchedUser.supervisor_id || supUser.username;
        matchedUser.supervisor = matchedUser.supervisor || supUser.username;

        const supDias = window.BulaPayDB.getDiasRestantes(supUser, allUsers);
        const isSupActive = (supUser.bloqueado_por_mora !== true && supUser.bloqueado_por_mora !== 'true') &&
                            supDias.status !== 'suspendido' &&
                            supDias.dias > 0;

        if (isSupActive) {
          matchedUser.bloqueado_por_mora = false;
          matchedUser.fecha_vencimiento = supUser.fecha_vencimiento || supUser.fecha_corte;
          matchedUser.fecha_corte = supUser.fecha_corte || supUser.fecha_vencimiento;
          matchedUser.estado_suscripcion = supUser.estado_suscripcion || 'activa';
          matchedUser.ciclo_actual = supUser.ciclo_actual || 1;

          // Si el agente en Supabase tenía fecha desfasada o bloqueo residual, sincronizar en background
          const agCanon = window.BulaPayDB.getCanonicalVigenciaDate(matchedUser);
          const supCanon = window.BulaPayDB.getCanonicalVigenciaDate(supUser);
          if (agCanon !== supCanon || matchedUser.ciclo_actual !== supUser.ciclo_actual) {
            if (typeof window.BulaPayDB.syncAgentVigenciaWithSupervisor === 'function') {
              window.BulaPayDB.syncAgentVigenciaWithSupervisor(matchedUser.username, supUser).catch(e => console.warn(e));
            }
          }
        } else {
          matchedUser.bloqueado_por_mora = true;
          matchedUser.estado_suscripcion = supUser.estado_suscripcion || 'suspendida';
        }
      }
    }

    // Obtener información adicional de Cartera / Rutas
    let carteraText = 'Sin Ruta Registrada';
    if (supUser) {
      carteraText = `Supervisado por ${supUser.name || supUser.username} (@${supUser.username})` + (matchedUser.routeId ? ` [Ruta: ${matchedUser.routeId}]` : '');
    } else if (matchedUser.routeId) {
      carteraText = `Ruta ID: ${matchedUser.routeId}`;
    } else if (matchedUser.company) {
      carteraText = matchedUser.company;
    } else if (matchedUser.supervisor) {
      carteraText = `Supervisado por ${matchedUser.supervisor}`;
    } else {
      carteraText = `Rol: ${matchedUser.role || 'Usuario General'}`;
    }

    const diasInfo = window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function' 
      ? window.BulaPayDB.getDiasRestantes(matchedUser, allUsers) 
      : { dias: 0, fechaCorteStr: 'N/A' };
    const isBlocked = matchedUser.bloqueado_por_mora === true || diasInfo.status === 'suspendido';

    container.style.display = 'block';
    container.innerHTML = `
      <div style="background: #0b132b; border: 1px solid rgba(255,255,255,0.15); border-radius: 12px; padding: 1.25rem; color: #f8fafc; display: flex; flex-direction: column; gap: 1rem; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
        
        <!-- Cabecera de Datos Básicos -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.85rem;">
          <div>
            <span style="font-size: 0.75rem; color: #38bdf8; font-weight: 800; text-transform: uppercase; background: rgba(56, 189, 248, 0.15); padding: 0.15rem 0.55rem; border-radius: 5px; border: 1px solid rgba(56, 189, 248, 0.3);">💳 ${matchedUser.documentType || 'CC'}: ${matchedUser.documentNumber || matchedUser.username}</span>
            <h4 style="margin: 0.4rem 0 0.15rem 0; font-size: 1.2rem; font-weight: 900; color: #ffffff;">${matchedUser.name || matchedUser.nombre_firmante || 'Sin Nombre'}</h4>
            <p style="margin: 0; color: #94a3b8; font-size: 0.82rem;">Usuario: <strong style="color: #ffffff;">${matchedUser.username}</strong> | Rol: <span style="color: #60a5fa; font-weight: 700;">${matchedUser.role || 'Usuario'}</span></p>
          </div>
          <div style="text-align: right;">
            <span style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; display: block; margin-bottom: 0.25rem;">Estado Actual:</span>
            ${isBlocked 
              ? `<span style="background: rgba(239, 68, 68, 0.25); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5); padding: 0.3rem 0.8rem; border-radius: 9999px; font-weight: 800; font-size: 0.8rem; display: inline-block;">🔴 SUSPENDIDO (${supUser ? 'Supervisor Impago' : 'Impago'})</span>`
              : `<span style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.3rem 0.8rem; border-radius: 9999px; font-weight: 800; font-size: 0.8rem; display: inline-block;">🟢 SERVICIO ACTIVO${supUser ? ' (Heredado)' : ''}</span>`
            }
          </div>
        </div>

        <!-- Información de Cartera, Vigencia y Contacto -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 0.85rem; font-size: 0.82rem; background: rgba(15, 23, 42, 0.6); padding: 0.85rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.06);">
          <div>
            <span style="color: #94a3b8; display: block; font-weight: 600;">📞 Teléfono Contacto:</span>
            <span style="color: #f8fafc; font-weight: 700;">${matchedUser.phone || 'N/A'}</span>
          </div>
          <div>
            <span style="color: #94a3b8; display: block; font-weight: 600;">✉️ Correo Electrónico:</span>
            <span style="color: #f8fafc; font-weight: 700;">${matchedUser.email || 'N/A'}</span>
          </div>
          <div>
            <span style="color: #94a3b8; display: block; font-weight: 600;">💼 Cartera / Asignación:</span>
            <span style="color: #fbbf24; font-weight: 700;">${carteraText}</span>
          </div>
          <div>
            <span style="color: #94a3b8; display: block; font-weight: 600;">📅 Fecha de Corte:</span>
            <span style="color: #34d399; font-weight: 700;">${diasInfo.fechaCorteStr}</span>
          </div>
          <div>
            <span style="color: #94a3b8; display: block; font-weight: 600;">⏳ Vigencia Restante:</span>
            <button class="btn-ciclo-gestion" onclick="superadminModule.openGestionSuscripcionModal('${supUser ? supUser.username : (diasInfo.supervisorUsername || matchedUser.username)}')" style="color: ${diasInfo.dias <= 5 ? '#fca5a5' : '#38bdf8'}; font-weight: 800; background: ${diasInfo.dias <= 5 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.15)'}; border: 1px solid ${diasInfo.dias <= 5 ? 'rgba(239, 68, 68, 0.4)' : 'rgba(56, 189, 248, 0.3)'}; padding: 0.2rem 0.65rem; border-radius: 6px; cursor: pointer; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 0.3rem;" title="${supUser ? 'Vigencia heredada de Supervisor @' + supUser.username : 'Clic para Gestor de Ciclos'}">🔄 Faltan ${diasInfo.dias} días (Ciclo ${diasInfo.ciclo_actual || matchedUser.ciclo_actual || (supUser && supUser.ciclo_actual) || 1})${supUser ? ' · Supervisor' : ''}</button>
          </div>
          <div>
            <span style="color: #94a3b8; display: block; font-weight: 600;">🕒 Último Acceso:</span>
            ${this.formatUltimoAcceso(matchedUser).badgeHtml}
          </div>
        </div>

        <!-- Dos Botones Claros al Final de la Tarjeta (Rojo: Suspender | Verde: Liberar) -->
        <div style="display: flex; gap: 0.75rem; justify-content: flex-end; align-items: center; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.85rem; flex-wrap: wrap;">
          <button onclick="superadminModule.suspenderUsuarioCedula('${(matchedUser.username || matchedUser.documentNumber || matchedUser.documento_firmante || '').toString().replace(/'/g, "\\'")}', '${containerId}')" class="btn" style="padding: 0.65rem 1.4rem; font-size: 0.85rem; font-weight: 900; background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); color: #ffffff; border: none; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 14px rgba(239, 68, 68, 0.4); flex: 1; max-width: 240px; text-align: center;">
            🔴 Suspender
          </button>
          <button onclick="superadminModule.liberarUsuarioCedula('${(matchedUser.username || matchedUser.documentNumber || matchedUser.documento_firmante || '').toString().replace(/'/g, "\\'")}', '${containerId}')" class="btn" style="padding: 0.65rem 1.4rem; font-size: 0.85rem; font-weight: 900; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; border: none; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.4); flex: 1; max-width: 240px; text-align: center;">
            🟢 Liberar
          </button>
        </div>

      </div>
    `;
  },

  async suspenderUsuarioCedula(username, containerId) {
    const inputEl = document.getElementById('sa-quick-cedula-input') || document.getElementById('sa-modal-cedula-input');
    const currentQuery = (inputEl && inputEl.value ? inputEl.value.trim() : '') || username;

    if (!(await window.showCrediConfirm(`¿Confirma SUSPENDER Y BLOQUEAR inmediatamente el acceso del usuario "${username}" en Supabase?`, "BulaPay"))) return;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.toggleUserBloqueoMora === 'function') {
        await window.BulaPayDB.toggleUserBloqueoMora(username, true);
      }
      alert(`🔴 Acceso Suspendido con Éxito\n\nEl usuario "${username}" ha sido bloqueado por mora en Supabase.`);
      await this.buscarUsuarioPorCedulaDirecto(currentQuery, containerId);
      if (typeof this.renderCurrentTab === 'function') await this.renderCurrentTab();
    } catch(e) {
      console.error("Error al suspender por cédula:", e);
      alert('❌ Error al actualizar el estado en Supabase: ' + (e.message || e));
    }
  },

  async liberarUsuarioCedula(username, containerId) {
    const inputEl = document.getElementById('sa-quick-cedula-input') || document.getElementById('sa-modal-cedula-input');
    const currentQuery = (inputEl && inputEl.value ? inputEl.value.trim() : '') || username;

    if (!(await window.showCrediConfirm(`¿Confirma LIBERAR Y REACTIVAR el servicio de inmediato para el usuario "${username}"?`, "BulaPay"))) return;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.toggleUserBloqueoMora === 'function') {
        await window.BulaPayDB.toggleUserBloqueoMora(username, false);
      }
      alert(`🟢 Servicio Liberado con Éxito\n\nEl usuario "${username}" ha sido reactivado en Supabase y puede acceder normalmente.`);
      await this.buscarUsuarioPorCedulaDirecto(currentQuery, containerId);
      if (typeof this.renderCurrentTab === 'function') await this.renderCurrentTab();
    } catch(e) {
      console.error("Error al liberar por cédula:", e);
      alert('❌ Error al actualizar el estado en Supabase: ' + (e.message || e));
    }
  },

  async openGestionCedulaModal(e) {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }

    let modal = document.getElementById('modal-gestion-cedula');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'modal-gestion-cedula';
    modal.style.cssText = `
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      background: rgba(11, 19, 43, 0.88) !important;
      backdrop-filter: blur(8px) !important;
      z-index: 999999 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding: 1rem !important;
      box-sizing: border-box !important;
      font-family: system-ui, -apple-system, sans-serif !important;
    `;

    modal.innerHTML = `
      <div style="background: #1c2541; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 16px; width: 100%; max-width: 680px; max-height: 90vh; overflow-y: auto; padding: 1.75rem; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.7); color: #f8fafc;">
        
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.12); padding-bottom: 0.85rem; margin-bottom: 1.2rem;">
          <div>
            <span style="background: rgba(56, 189, 248, 0.2); color: #38bdf8; font-weight: 800; font-size: 0.75rem; padding: 0.25rem 0.65rem; border-radius: 9999px; text-transform: uppercase;">🔍 BÚSQUEDA RÁPIDA DE USUARIO / AGENTE</span>
            <h3 style="font-size: 1.25rem; font-weight: 900; color: #ffffff; margin-top: 0.4rem; margin-bottom: 0.1rem;">Gestión Rápida por Cédula</h3>
          </div>
          <button onclick="document.getElementById('modal-gestion-cedula').remove()" style="background: rgba(255,255,255,0.1); border: none; color: #ffffff; font-size: 1.2rem; font-weight: 800; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center;">✕</button>
        </div>

        <div style="margin-bottom: 1.2rem;">
          <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.4rem;">Número de Cédula o Usuario:</label>
          <div style="display: flex; gap: 0.6rem;">
            <input type="text" id="sa-modal-cedula-input" placeholder="Ingresa el número de cédula o usuario..." oninput="superadminModule.buscarUsuarioPorCedulaDirecto(this.value, 'sa-modal-cedula-result')" style="width: 100%; padding: 0.7rem 1rem; font-size: 0.95rem; border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.4); background: #0f172a; color: #ffffff; outline: none; font-weight: 700;">
            <button onclick="superadminModule.buscarUsuarioPorCedulaDirecto(document.getElementById('sa-modal-cedula-input').value, 'sa-modal-cedula-result')" class="btn" style="padding: 0.7rem 1.2rem; background: rgba(56, 189, 248, 0.2); color: #38bdf8; font-weight: 800; border: 1px solid rgba(56, 189, 248, 0.4); border-radius: 8px; cursor: pointer;">🔍 Buscar</button>
          </div>
        </div>

        <div id="sa-modal-cedula-result"></div>

      </div>
    `;

    document.body.appendChild(modal);
  },

  // -------------------------------------------------------------
  // MÓDULO DE GESTIÓN Y SEGURIDAD DE CUENTAS DE RECAUDO (25081998)
  // -------------------------------------------------------------
  async openCuentasRecaudoWithSecurity(e) {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }

    if (typeof Swal === 'undefined') {
      const pwd = prompt("🔐 Contraseña de seguridad Superadmin:");
      if (pwd === null) return;
      if (pwd !== '25081998') {
        alert("❌ Contraseña incorrecta");
        return;
      }
      this.openCuentasRecaudoModal();
      return;
    }

    const { value: password, isConfirmed } = await Swal.fire({
      title: '🔐 Verificación de Seguridad',
      text: 'Ingresa la contraseña de Superadmin para acceder a Cuentas de Recaudo:',
      input: 'password',
      inputPlaceholder: 'Contraseña de seguridad',
      showCancelButton: true,
      confirmButtonText: 'Acceder',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#10b981',
      background: '#0f172a',
      color: '#ffffff',
      customClass: {
        container: 'swal2-top-layer'
      },
      inputValidator: (value) => {
        if (!value) {
          return '¡Debes ingresar la contraseña!';
        }
      }
    });

    if (!isConfirmed) return;

    if (password !== '25081998') {
      Swal.fire({
        icon: 'error',
        title: 'Acceso Denegado',
        text: 'Contraseña incorrecta. No tienes permisos para gestionar las cuentas de recaudo.',
        confirmButtonColor: '#ef4444',
        background: '#0f172a',
        color: '#ffffff'
      });
      return;
    }

    this.openCuentasRecaudoModal();
  },

  async openCuentasRecaudoModal() {
    let cuentas = [];
    let waNumber = '3044191522';
    try {
      if (window.BulaPayDB) {
        if (typeof window.BulaPayDB.getCuentas === 'function') {
          cuentas = await window.BulaPayDB.getCuentas();
        }
        if (typeof window.BulaPayDB.getWhatsAppRecaudo === 'function') {
          waNumber = await window.BulaPayDB.getWhatsAppRecaudo();
        }
      }
    } catch(err) {
      console.error("Error cargando cuentas de recaudo:", err);
      cuentas = [];
    }

    this.renderCuentasRecaudoSA(cuentas, waNumber);
  },

  renderCuentasRecaudoSA(cuentas, waNumber) {
    let modalEl = document.getElementById('modal-cuentas-recaudo-sa');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'modal-cuentas-recaudo-sa';
      modalEl.style.cssText = 'display: flex; position: fixed; inset: 0; z-index: 1000000; background: rgba(11, 19, 43, 0.88); align-items: center; justify-content: center; padding: 1rem; backdrop-filter: blur(4px);';
      document.body.appendChild(modalEl);
    }

    let cuentasListHtml = '';
    if (!cuentas || cuentas.length === 0) {
      cuentasListHtml = `
        <div style="background: rgba(255,255,255,0.03); border: 1px dashed rgba(255,255,255,0.15); border-radius: 10px; padding: 1.5rem; text-align: center; color: #94a3b8;">
          <span style="font-size: 1.8rem;">📭</span>
          <p style="margin-top: 0.4rem; font-weight: 600; font-size: 0.85rem;">No hay cuentas de recaudo registradas.</p>
        </div>
      `;
    } else {
      cuentasListHtml = '<div style="display: flex; flex-direction: column; gap: 0.75rem; max-height: 220px; overflow-y: auto; padding-right: 0.25rem;">';
      cuentas.forEach(c => {
        cuentasListHtml += `
          <div style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 10px; padding: 0.85rem; display: flex; justify-content: space-between; align-items: center; gap: 0.75rem;">
            <div>
              <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.2rem;">
                <span style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-weight: 800; font-size: 0.75rem; padding: 0.15rem 0.5rem; border-radius: 4px;">
                  🏦 ${c.banco || 'Banco'}
                </span>
                <span style="color: #94a3b8; font-size: 0.75rem; font-weight: 600;">(${c.tipo_cuenta || 'Ahorros'})</span>
              </div>
              <div style="font-size: 0.95rem; font-weight: 800; color: #ffffff; letter-spacing: 0.5px;">
                💳 ${c.numero_cuenta}
              </div>
              <div style="font-size: 0.75rem; color: #cbd5e1; margin-top: 0.15rem;">
                👤 Titular: <strong>${c.titular || 'N/A'}</strong>
              </div>
            </div>
            <button onclick="superadminModule.deleteCuentaRecaudo('${c.id}')" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4); color: #fca5a5; font-size: 0.75rem; font-weight: 700; padding: 0.4rem 0.65rem; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 0.3rem;">
              🗑️ Eliminar
            </button>
          </div>
        `;
      });
      cuentasListHtml += '</div>';
    }

    modalEl.innerHTML = `
      <div style="background: #0f172a; border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 16px; padding: 1.5rem; max-width: 540px; width: 100%; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.7); display: flex; flex-direction: column; gap: 1.15rem; max-height: 90vh; overflow-y: auto;">
        
        <!-- Cabecera -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.85rem;">
          <h3 style="margin: 0; color: #34d399; font-size: 1.15rem; font-weight: 800; display: flex; align-items: center; gap: 0.5rem;">
            <span>🏦</span> Cuentas de Recaudo BulaPay
          </h3>
          <button onclick="document.getElementById('modal-cuentas-recaudo-sa').style.display='none'" style="background: rgba(255,255,255,0.1); border: none; color: #ffffff; width: 30px; height: 30px; border-radius: 50%; cursor: pointer; font-weight: bold;">✕</button>
        </div>

        <!-- Configuración Dinámica de WhatsApp Receptor -->
        <div style="background: rgba(37, 211, 102, 0.1); border: 1px solid rgba(37, 211, 102, 0.3); border-radius: 12px; padding: 0.85rem; display: flex; flex-direction: column; gap: 0.5rem;">
          <h4 style="margin: 0; font-size: 0.83rem; color: #25d366; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px; display: flex; align-items: center; gap: 0.4rem;">
            <span>📲</span> Configurar WhatsApp de Recaudo
          </h4>
          <div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;">
            <input id="sa-input-whatsapp-recaudo" type="text" placeholder="Ej: 3044191522" value="${waNumber || '3044191522'}" style="flex: 1; min-width: 180px; background: #0b132b; border: 1px solid rgba(255,255,255,0.15); color: #fff; padding: 0.45rem 0.6rem; border-radius: 6px; font-size: 0.85rem; font-weight: 700;">
            <button type="button" onclick="superadminModule.saveWhatsAppRecaudo()" style="background: #25d366; border: none; color: #0b132b; padding: 0.45rem 0.85rem; border-radius: 6px; font-weight: 800; font-size: 0.8rem; cursor: pointer; display: flex; align-items: center; gap: 0.3rem; box-shadow: 0 2px 8px rgba(37, 211, 102, 0.3);">
              💾 Guardar WhatsApp
            </button>
          </div>
          <span style="font-size: 0.72rem; color: #94a3b8;">Los clientes y agentes serán redirigidos a este número al presionar 'Enviar Comprobante'.</span>
        </div>

        <!-- Formulario para Agregar Nueva Cuenta -->
        <div style="background: rgba(30, 41, 59, 0.7); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem;">
          <h4 style="margin: 0; font-size: 0.85rem; color: #fbbf24; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px;">➕ Registrar Nueva Cuenta</h4>
          
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem;">
            <div>
              <label style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; display: block; margin-bottom: 0.2rem;">Banco / Plataforma:</label>
              <input id="sa-input-cuenta-banco" type="text" placeholder="Ej: Bancolombia, Nequi" style="width: 100%; background: #0b132b; border: 1px solid rgba(255,255,255,0.15); color: #fff; padding: 0.45rem 0.6rem; border-radius: 6px; font-size: 0.8rem;">
            </div>
            <div>
              <label style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; display: block; margin-bottom: 0.2rem;">Tipo de Cuenta:</label>
              <select id="sa-input-cuenta-tipo" style="width: 100%; background: #0b132b; border: 1px solid rgba(255,255,255,0.15); color: #fff; padding: 0.45rem 0.6rem; border-radius: 6px; font-size: 0.8rem;">
                <option value="Ahorros">Ahorros</option>
                <option value="Corriente">Corriente</option>
                <option value="Nequi / Monedero">Nequi / Monedero</option>
                <option value="Daviplata">Daviplata</option>
                <option value="Transfiya">Transfiya</option>
              </select>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem;">
            <div>
              <label style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; display: block; margin-bottom: 0.2rem;">Número de Cuenta / Teléfono:</label>
              <input id="sa-input-cuenta-numero" type="text" placeholder="Ej: 1234567890" style="width: 100%; background: #0b132b; border: 1px solid rgba(255,255,255,0.15); color: #fff; padding: 0.45rem 0.6rem; border-radius: 6px; font-size: 0.8rem;">
            </div>
            <div>
              <label style="font-size: 0.72rem; color: #94a3b8; font-weight: 700; display: block; margin-bottom: 0.2rem;">Nombre Titular:</label>
              <input id="sa-input-cuenta-titular" type="text" placeholder="Ej: BulaPay S.A.S." style="width: 100%; background: #0b132b; border: 1px solid rgba(255,255,255,0.15); color: #fff; padding: 0.45rem 0.6rem; border-radius: 6px; font-size: 0.8rem;">
            </div>
          </div>

          <button onclick="superadminModule.saveNuevaCuentaRecaudo()" style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); border: none; color: #fff; padding: 0.5rem; border-radius: 6px; font-weight: 800; font-size: 0.82rem; cursor: pointer; margin-top: 0.25rem;">
            💾 Guardar Cuenta
          </button>
        </div>

        <!-- Lista de Cuentas Existentes -->
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.85rem; color: #94a3b8; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px;">📋 Cuentas Activas Registradas</h4>
          ${cuentasListHtml}
        </div>

        <!-- Footer -->
        <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.75rem; text-align: right;">
          <button onclick="document.getElementById('modal-cuentas-recaudo-sa').style.display='none'" style="padding: 0.45rem 1rem; font-size: 0.8rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #fff; border-radius: 6px; cursor: pointer; font-weight: 600;">
            Cerrar
          </button>
        </div>

      </div>
    `;

    modalEl.style.display = 'flex';
  },

  async saveWhatsAppRecaudo() {
    const input = document.getElementById('sa-input-whatsapp-recaudo');
    const val = input ? input.value.trim() : '';

    if (!val) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Número Requerido', text: 'Por favor ingresa un número de WhatsApp válido.', confirmButtonColor: '#f59e0b', background: '#0f172a', color: '#fff' });
      } else {
        alert('⚠️ Por favor ingresa un número de WhatsApp válido.');
      }
      return;
    }

    try {
      const res = await window.BulaPayDB.saveWhatsAppRecaudo(val);
      if (res && res.success !== false) {
        if (typeof Swal !== 'undefined') {
          Swal.fire({ icon: 'success', title: '¡WhatsApp Guardado!', text: `Los comprobantes serán enviados a: +57 ${res.valor}`, timer: 2000, showConfirmButton: false, background: '#0f172a', color: '#fff' });
        } else {
          alert(`✅ WhatsApp configurado con éxito: ${res.valor}`);
        }
      } else {
        throw new Error(res?.error?.message || 'Error guardando en Supabase');
      }
    } catch(e) {
      console.error("Error guardando WhatsApp de recaudo:", e);
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar el número: ' + e.message, confirmButtonColor: '#ef4444', background: '#0f172a', color: '#fff' });
      } else {
        alert('❌ Error guardando WhatsApp: ' + e.message);
      }
    }
  },

  async saveNuevaCuentaRecaudo() {
    const banco = document.getElementById('sa-input-cuenta-banco')?.value?.trim();
    const tipo = document.getElementById('sa-input-cuenta-tipo')?.value?.trim() || 'Ahorros';
    const numero = document.getElementById('sa-input-cuenta-numero')?.value?.trim();
    const titular = document.getElementById('sa-input-cuenta-titular')?.value?.trim();

    if (!banco || !numero || !titular) {
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Campos requeridos', text: 'Por favor completa Banco, Número de cuenta y Titular.', confirmButtonColor: '#f59e0b', background: '#0f172a', color: '#fff' });
      } else {
        alert('⚠️ Por favor completa Banco, Número de cuenta y Titular.');
      }
      return;
    }

    try {
      const res = await window.BulaPayDB.saveCuenta({
        banco,
        tipo_cuenta: tipo,
        numero_cuenta: numero,
        titular
      });

      if (res && res.success !== false) {
        if (typeof Swal !== 'undefined') {
          Swal.fire({ icon: 'success', title: '¡Cuenta Guardada!', text: 'La cuenta de recaudo fue registrada exitosamente.', timer: 1800, showConfirmButton: false, background: '#0f172a', color: '#fff' });
        }
        await this.openCuentasRecaudoModal();
      } else {
        throw new Error(res?.error?.message || 'Error guardando en Supabase');
      }
    } catch(e) {
      console.error("Error guardando cuenta de recaudo:", e);
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar la cuenta de recaudo: ' + e.message, confirmButtonColor: '#ef4444', background: '#0f172a', color: '#fff' });
      } else {
        alert('❌ Error al guardar cuenta: ' + e.message);
      }
    }
  },

  async deleteCuentaRecaudo(id) {
    let confirmDel = true;
    if (typeof window.showCrediConfirm === 'function') {
      confirmDel = await window.showCrediConfirm('¿Estás seguro de eliminar esta cuenta de recaudo?', "BulaPay");
    } else if (typeof Swal !== 'undefined') {
      const res = await Swal.fire({ title: '¿Eliminar cuenta?', text: 'Esta acción no se puede deshacer.', icon: 'warning', showCancelButton: true, confirmButtonColor: '#ef4444', confirmButtonText: 'Sí, eliminar', background: '#0f172a', color: '#fff' });
      confirmDel = res.isConfirmed;
    }
    if (!confirmDel) return;

    try {
      await window.BulaPayDB.deleteCuenta(id);
      if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'success', title: 'Eliminada', text: 'La cuenta fue eliminada correctamente.', timer: 1500, showConfirmButton: false, background: '#0f172a', color: '#fff' });
      }
      await this.openCuentasRecaudoModal();
    } catch(e) {
      console.error("Error eliminando cuenta de recaudo:", e);
    }
  },

  // ---------------------------------------------------------------------------
  // PANEL DE GESTIÓN DE CICLOS DE SUSCRIPCIÓN (SUPERADMIN)
  // ---------------------------------------------------------------------------
  _getSubscriptionBaseFee(userObj, supUser = null) {
    if (window.BulaPayDB && typeof window.BulaPayDB.getSubscriptionBaseFee === 'function') {
      return window.BulaPayDB.getSubscriptionBaseFee(userObj, supUser);
    }
    const target = supUser || userObj;
    const roleLower = String((target && target.role) || '').toLowerCase().trim();
    return (roleLower.includes('supervisor') || roleLower.includes('administrador')) ? 100000 : 50000;
  },

  _buildActiveCycleDetailHtml(baseFee, currentAmount, roleLabel = '') {
    const val = Math.max(0, Math.round(Number(currentAmount ?? baseFee) || 0));
    const formatted = `$${val.toLocaleString('es-CO')} COP`;
    const baseFormatted = `$${Number(baseFee).toLocaleString('es-CO')} COP`;
    const roleNote = roleLabel ? ` (${roleLabel}: ${baseFormatted})` : ` (Tarifa base: ${baseFormatted})`;

    return `
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;">
        <span style="color: #f8fafc; font-weight: 700;">Ciclo Activo en Curso</span>
        <span id="sa-suscrip-monto-badge" style="color: #34d399; font-weight: 800;">${formatted}</span>
      </div>
      <p style="margin: 0.25rem 0 0.65rem 0; font-size: 0.75rem;">
        En vigencia actual. Presione <strong>'Marcar como Pagado'</strong> para cerrar este ciclo e iniciar el siguiente.
      </p>
      <div style="background: rgba(30, 41, 59, 0.75); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 8px; padding: 0.6rem 0.75rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem; flex-wrap: wrap;">
          <label for="sa-suscrip-monto-input" style="font-size: 0.74rem; font-weight: 700; color: #bae6fd; margin: 0;">
            💵 Valor a cobrar${roleNote}:
          </label>
          <button type="button" id="btn-editar-monto-suscripcion" onclick="const inp = document.getElementById('sa-suscrip-monto-input'); if(inp){ inp.focus(); inp.select(); }" style="background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.35); color: #38bdf8; font-size: 0.72rem; font-weight: 700; padding: 0.2rem 0.55rem; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem;" title="Editar valor o aplicar descuento">
            ✏️ Editar valor / Descuento
          </button>
        </div>
        <input type="number"
               id="sa-suscrip-monto-input"
               min="0"
               step="1000"
               value="${val}"
               oninput="superadminModule.onSubscriptionAmountInput(this.value)"
               style="width: 100%; padding: 0.5rem 0.7rem; background: #0b132b; border: 1px solid rgba(52, 211, 153, 0.45); border-radius: 6px; color: #34d399; font-weight: 800; font-size: 0.92rem; outline: none; box-sizing: border-box;"
               placeholder="Ej: 90000">
      </div>
    `;
  },

  onSubscriptionAmountInput(rawValue) {
    const modalEl = document.getElementById('modal-gestion-suscripcion-sa');
    const cleaned = String(rawValue == null ? '' : rawValue).replace(/[^\d.]/g, '');
    const parsed = Math.max(0, Math.round(Number(cleaned) || 0));
    const formatted = `$${parsed.toLocaleString('es-CO')} COP`;

    if (modalEl) {
      modalEl._customPayAmount = parsed;
    }

    const badgeEl = document.getElementById('sa-suscrip-monto-badge');
    if (badgeEl) {
      badgeEl.textContent = formatted;
    }

    const payBtn = document.getElementById('btn-marcar-ciclo-pagado');
    if (payBtn) {
      payBtn.textContent = `✅ Marcar como Pagado (${formatted})`;
    }
  },

  async openGestionSuscripcionModal(usernameTarget) {
    if (!usernameTarget) return;

    let user = null;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        user = await window.BulaPayDB.getUserByUsername(usernameTarget);
      }
    } catch(err) {
      console.error("Error obteniendo datos del usuario para gestión de ciclo:", err);
    }

    if (!user) {
      alert("No se pudo cargar la información del usuario.");
      return;
    }

    const rLower = String(user.role || '').toLowerCase().trim();
    const isAgent = rLower === 'agente de ruta' || rLower === 'agent' || rLower === 'agente' || rLower === 'cobrador';
    let supUser = user._supervisorUser || null;
    if (isAgent && !supUser) {
      let supId = user.supervisor_id || user.supervisor || (
        (['carlos26', 'cesar26', 'jesus26'].includes(String(user.username || '').toLowerCase())) ? 'erick26' : null
      );
      if (supId && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        try {
          supUser = await window.BulaPayDB.getUserByUsername(supId, true);
        } catch(e) {}
      }
      if (supUser) {
        user._supervisorUser = supUser;
      }
    }

    const effectiveFeeUser = (isAgent && supUser) ? supUser : user;
    const baseFee = this._getSubscriptionBaseFee(user, isAgent ? supUser : null);
    let suggestedPayAmount = baseFee;
    let activeDiscountPct = 0;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getActiveSubscriptionDiscount === 'function') {
        const discInfo = await window.BulaPayDB.getActiveSubscriptionDiscount(effectiveFeeUser);
        if (discInfo && discInfo.porcentajeDescuento > 0) {
          activeDiscountPct = discInfo.porcentajeDescuento;
          suggestedPayAmount = discInfo.valorFinal;
        }
      }
    } catch (_) {}
    const effectiveRoleLabel = baseFee >= 100000 ? 'Supervisor' : (effectiveFeeUser.role || 'Agente Independiente');
    const suggestedFeeFormatted = `$${suggestedPayAmount.toLocaleString('es-CO')} COP`;

    const cicloActual = Number((supUser && supUser.ciclo_actual) || user.ciclo_actual || 1);
    const diasInfo = (window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function')
      ? window.BulaPayDB.getDiasRestantes(user)
      : { dias: 0, diasExactos: 0, fechaCorteStr: 'N/A', status: 'expirado' };

    // Progreso del ciclo (ej. Día 15 de 30)
    const diasExactos = Number(diasInfo.diasExactos || 0);
    const diasTranscurridos = Math.max(1, Math.min(30, 30 - Math.max(0, diasExactos) + 1));
    const porcentajeProgreso = Math.round((diasTranscurridos / 30) * 100);

    const anioActual = new Date().getFullYear();
    const nombreCicloActual = `Ciclo ${cicloActual} - ${anioActual}`;

    // Obtener historial de ciclos anteriores
    let historial = [];
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getHistorialCiclos === 'function') {
        historial = await window.BulaPayDB.getHistorialCiclos(usernameTarget);
      }
    } catch(err) {
      console.warn("Error cargando historial de ciclos:", err);
    }

    // Modal DOM Container
    let modalEl = document.getElementById('modal-gestion-suscripcion-sa');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'modal-gestion-suscripcion-sa';
      modalEl.style.cssText = 'display: flex; position: fixed; inset: 0; z-index: 1000000; background: rgba(11, 19, 43, 0.88); align-items: center; justify-content: center; padding: 1rem; backdrop-filter: blur(5px);';
      document.body.appendChild(modalEl);
    }

    // Construcción de Opciones del Dropdown de Historial (Nomenclatura: Ciclo X - Año YYYY)
    let optionsHtml = `<option value="actual">⚡ ${nombreCicloActual} (En Curso - Día ${diasTranscurridos} de 30)</option>`;
    if (Array.isArray(historial) && historial.length > 0) {
      historial.forEach((h, idx) => {
        const nom = h.nombre_ciclo || `Ciclo ${h.ciclo_numero || (idx + 1)} - ${h.anio || anioActual}`;
        const fechaStr = h.fecha_pago ? new Date(h.fecha_pago).toLocaleDateString('es-CO') : 'Fecha N/A';
        optionsHtml += `<option value="${h.id || idx}">📜 ${nom} (Pagado) - ${fechaStr}</option>`;
      });
    }

    const isBlocked = user.bloqueado_por_mora === true || diasInfo.status === 'suspendido';
    const statusBadge = isBlocked 
      ? `<span style="background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.4); padding: 0.25rem 0.65rem; border-radius: 6px; font-weight: 800; font-size: 0.8rem;">🔴 Suspendido por Mora</span>`
      : `<span style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.25rem 0.65rem; border-radius: 6px; font-weight: 800; font-size: 0.8rem;">🟢 Activo</span>`;

    modalEl.innerHTML = `
      <div style="max-width: 560px; width: 100%; background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 16px; padding: 1.75rem; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.7); color: #ffffff; position: relative; max-height: 92vh; overflow-y: auto;">
        
        <!-- Botón de Cierre -->
        <button type="button" 
                onclick="document.getElementById('modal-gestion-suscripcion-sa').remove()" 
                style="position: absolute; top: 1.1rem; right: 1.1rem; background: rgba(255,255,255,0.1); border: none; color: #94a3b8; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 1.1rem; display: flex; align-items: center; justify-content: center; transition: all 0.2s;">
          ✕
        </button>

        <!-- Cabecera -->
        <div style="display: flex; align-items: center; gap: 0.75rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 1rem; margin-bottom: 1.25rem;">
          <div style="background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.65rem; border-radius: 12px; font-size: 1.5rem;">
            🔄
          </div>
          <div>
            <h3 style="margin: 0; font-size: 1.25rem; font-weight: 900; color: #ffffff;">Gestión de Suscripción</h3>
            <p style="margin: 0.1rem 0 0 0; color: #94a3b8; font-size: 0.85rem;">
              Usuario: <strong style="color: #38bdf8;">${user.name || user.username}</strong> (@${user.username}) · ${effectiveRoleLabel}
            </p>
          </div>
        </div>

        ${isAgent && supUser ? `
          <div style="background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.65rem 0.9rem; border-radius: 8px; margin-bottom: 1rem; font-size: 0.8rem; color: #bae6fd;">
            👥 <strong>Vigencia Heredada de Supervisor:</strong> Este usuario es un Agente de Ruta asociado al Supervisor <strong style="color: #38bdf8;">@${supUser.username}</strong> (${supUser.name || 'Supervisor'}). Su vigencia, ciclo y días restantes se sincronizan automáticamente con la suscripción activa del Supervisor.
          </div>
        ` : ''}

        <!-- 1. Visualización del Ciclo Actual -->
        <div style="background: rgba(30, 41, 59, 0.7); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 1.1rem; margin-bottom: 1.25rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.6rem;">
            <span style="color: #cbd5e1; font-weight: 800; font-size: 0.95rem;">⚡ ${nombreCicloActual}</span>
            ${statusBadge}
          </div>

          <!-- Barra de Progreso del Ciclo -->
          <div style="margin: 0.75rem 0;">
            <div style="display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 700; color: #94a3b8; margin-bottom: 0.3rem;">
              <span>Progreso del Ciclo:</span>
              <strong style="color: #38bdf8;">Día ${diasTranscurridos} de 30</strong>
            </div>
            <div style="background: rgba(15, 23, 42, 0.8); border-radius: 9999px; height: 10px; width: 100%; overflow: hidden; border: 1px solid rgba(255,255,255,0.1);">
              <div style="width: ${porcentajeProgreso}%; height: 100%; background: linear-gradient(90deg, #10b981, #06b6d4); border-radius: 9999px; transition: width 0.4s ease;"></div>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; font-size: 0.8rem; margin-top: 0.75rem; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 0.6rem;">
            <div>
              <span style="color: #64748b; display: block;">Fecha de Corte:</span>
              <strong style="color: #f8fafc; font-size: 0.88rem;">📅 ${diasInfo.fechaCorteStr}</strong>
            </div>
            <div>
              <span style="color: #64748b; display: block;">Días Restantes:</span>
              <strong style="color: ${diasInfo.dias <= 5 ? '#fca5a5' : '#34d399'}; font-size: 0.88rem;">⏳ ${diasInfo.dias} Días</strong>
            </div>
          </div>
        </div>

        <!-- 2. Historial por Ciclos (Dropdown) -->
        <div style="margin-bottom: 1.25rem;">
          <label style="display: block; color: #cbd5e1; font-weight: 700; font-size: 0.85rem; margin-bottom: 0.4rem;">
            📜 Historial por Ciclos (Dropdown)
          </label>
          <select id="select-historial-ciclos-sa" 
                  onchange="superadminModule.onSelectHistorialCicloChange('${usernameTarget}', this.value)"
                  style="width: 100%; padding: 0.65rem 0.8rem; font-size: 0.85rem; border-radius: 8px; background: #1e293b; color: #ffffff; border: 1px solid rgba(56, 189, 248, 0.4); outline: none; cursor: pointer; font-weight: 600;">
            ${optionsHtml}
          </select>

          <!-- Detalle dinámico del Ciclo Seleccionado -->
          <div id="detalle-ciclo-container" style="margin-top: 0.6rem; background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 0.75rem; font-size: 0.8rem; color: #94a3b8;">
            ${activeDiscountPct > 0 ? `<div style="margin-bottom: 0.55rem; padding: 0.45rem 0.65rem; border-radius: 6px; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.4); color: #fde68a; font-size: 0.76rem; font-weight: 700;">🏷️ Descuento activo aplicado: -${activeDiscountPct}% sobre $${baseFee.toLocaleString('es-CO')} COP → <strong>${suggestedFeeFormatted}</strong> (se reiniciará a 0% al confirmar pago).</div>` : ''}
            ${this._buildActiveCycleDetailHtml(baseFee, suggestedPayAmount, effectiveRoleLabel)}
          </div>
        </div>

        <!-- 3. Botón de Renovación Manual -->
        <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 1.1rem; display: flex; gap: 0.75rem; align-items: center;">
          <button type="button" 
                  id="btn-marcar-ciclo-pagado"
                  onclick="superadminModule.ejecutarRenovacionManual('${usernameTarget}')" 
                  style="flex: 1; background: linear-gradient(135deg, #10b981, #059669); color: #ffffff; padding: 0.85rem 1rem; border-radius: 10px; font-weight: 800; font-size: 0.95rem; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.5rem; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.35); transition: all 0.2s;">
            ✅ Marcar como Pagado (${suggestedFeeFormatted})
          </button>
          <button type="button" 
                  onclick="document.getElementById('modal-gestion-suscripcion-sa').remove()" 
                  style="background: rgba(255,255,255,0.08); color: #cbd5e1; padding: 0.85rem 1rem; border-radius: 10px; font-weight: 700; font-size: 0.85rem; border: 1px solid rgba(255,255,255,0.15); cursor: pointer;">
            Cerrar
          </button>
        </div>

      </div>
    `;

    modalEl._historialData = historial;
    modalEl._baseFee = baseFee;
    modalEl._roleLabel = effectiveRoleLabel;
    modalEl._customPayAmount = suggestedPayAmount;
  },

  onSelectHistorialCicloChange(usernameTarget, selectedValue) {
    const container = document.getElementById('detalle-ciclo-container');
    if (!container) return;

    const modalEl = document.getElementById('modal-gestion-suscripcion-sa');
    const baseFee = modalEl && modalEl._baseFee != null ? Number(modalEl._baseFee) : 50000;
    const roleLabel = modalEl && modalEl._roleLabel ? modalEl._roleLabel : '';
    const currentAmount = modalEl && modalEl._customPayAmount != null ? Number(modalEl._customPayAmount) : baseFee;

    if (selectedValue === 'actual') {
      container.innerHTML = this._buildActiveCycleDetailHtml(baseFee, currentAmount, roleLabel);
      return;
    }

    const historial = modalEl ? modalEl._historialData : [];
    const item = Array.isArray(historial) ? historial.find((h, idx) => String(h.id || idx) === String(selectedValue)) : null;

    if (item) {
      const fechaPagoStr = item.fecha_pago ? new Date(item.fecha_pago).toLocaleString('es-CO') : 'N/A';
      const itemMonto = (item.monto !== undefined && item.monto !== null && item.monto !== '') ? Number(item.monto) : baseFee;
      const montoFormatted = `$${itemMonto.toLocaleString('es-CO')} COP`;
      container.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.3rem;">
          <strong style="color: #38bdf8;">${item.nombre_ciclo || 'Ciclo Anterior'}</strong>
          <span style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-size: 0.72rem; padding: 0.15rem 0.45rem; border-radius: 4px; font-weight: 800;">
            ✓ ${item.estado || 'Pagado'}
          </span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem; font-size: 0.78rem;">
          <div><span style="color: #64748b;">Monto:</span> <strong style="color: #ffffff;">${montoFormatted}</strong></div>
          <div><span style="color: #64748b;">Fecha de Pago:</span> <strong style="color: #cbd5e1;">${fechaPagoStr}</strong></div>
          <div><span style="color: #64748b;">Método:</span> <strong style="color: #cbd5e1;">${item.metodo_pago || 'Manual'}</strong></div>
          <div><span style="color: #64748b;">Registrado Por:</span> <strong style="color: #cbd5e1;">${item.registrado_por || 'Superadmin'}</strong></div>
        </div>
      `;
    }
  },

  async ejecutarRenovacionManual(usernameTarget) {
    if (!usernameTarget) return;

    let userObj = null;
    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        userObj = await window.BulaPayDB.getUserByUsername(usernameTarget);
      }
    } catch(e) {}

    const nombreUser = userObj ? (userObj.name || userObj.username) : usernameTarget;
    const cicloActual = userObj ? Number(userObj.ciclo_actual || 1) : 1;

    const modalEl = document.getElementById('modal-gestion-suscripcion-sa');
    const montoInp = document.getElementById('sa-suscrip-monto-input');
    const defaultFee = this._getSubscriptionBaseFee(userObj);

    let montoCobrado = defaultFee;
    if (montoInp && montoInp.value !== undefined && String(montoInp.value).trim() !== '') {
      const parsedInp = Number(String(montoInp.value).trim());
      if (isNaN(parsedInp) || parsedInp < 0) {
        alert('⚠️ Por favor ingresa un monto válido (en pesos COP) antes de marcar como pagado.');
        return;
      }
      montoCobrado = Math.round(parsedInp);
    } else if (modalEl && modalEl._customPayAmount !== undefined && modalEl._customPayAmount !== null && !isNaN(Number(modalEl._customPayAmount))) {
      montoCobrado = Math.max(0, Math.round(Number(modalEl._customPayAmount)));
    }
    const montoCobradoFormatted = `$${montoCobrado.toLocaleString('es-CO')} COP`;

    if (typeof Swal !== 'undefined') {
      const confirmResult = await Swal.fire({
        title: '✅ Confirmar Renovación de Ciclo',
        html: `
          <div style="text-align: left; font-size: 0.88rem; color: #cbd5e1; display: flex; flex-direction: column; gap: 0.6rem;">
            <p style="margin: 0;">¿Está seguro de cerrar el <strong>Ciclo ${cicloActual}</strong> y marcar la suscripción como <strong>PAGADA</strong> para el usuario?</p>
            <div style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.85rem; border-radius: 8px;">
              <div>• Usuario: <strong style="color: #ffffff;">${nombreUser}</strong></div>
              <div>• Valor de Pago: <strong style="color: #34d399;">${montoCobradoFormatted}</strong></div>
              <div>• Transición: <strong style="color: #38bdf8;">Ciclo ${cicloActual} ➜ Ciclo ${cicloActual + 1}</strong></div>
              <div>• Vigencia: <strong style="color: #34d399;">+30 Días desde hoy</strong></div>
            </div>
          </div>
        `,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: `✅ Marcar como Pagado (${montoCobradoFormatted})`,
        confirmButtonColor: '#10b981',
        cancelButtonText: 'Cancelar',
        cancelButtonColor: '#64748b',
        background: '#0f172a',
        color: '#ffffff'
      });

      if (!confirmResult.isConfirmed) return;
    }

    try {
      if (!window.BulaPayDB || typeof window.BulaPayDB.renovarCicloManual !== 'function') {
        alert("Error: Módulo de base de datos no disponible.");
        return;
      }

      const res = await window.BulaPayDB.renovarCicloManual(usernameTarget, { monto: montoCobrado });
      if (res && res.success) {
        const cascadeMsg = res.updatedAgentsCount > 0 
          ? `<div style="margin-top: 0.65rem; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.35); padding: 0.55rem; border-radius: 6px; color: #38bdf8; font-weight: 700; font-size: 0.82rem;">👥 Se sincronizó la vigencia de ${res.updatedAgentsCount} agente(s) de ruta asociado(s).</div>`
          : '';
        if (typeof Swal !== 'undefined') {
          await Swal.fire({
            icon: 'success',
            title: '¡Ciclo Renovado!',
            html: `
              <div style="text-align: center; color: #cbd5e1; font-size: 0.9rem;">
                <p style="margin-bottom: 0.5rem;">Se cerró <strong>${res.cicloCerrado}</strong> y se dio inicio a <strong>Ciclo ${res.nuevoCiclo}</strong>.</p>
                <div style="background: rgba(16, 185, 129, 0.15); padding: 0.75rem; border-radius: 8px; color: #34d399; font-weight: 700;">
                  Nueva Fecha de Corte: ${res.nuevaFechaCorteStr} (+30 Días)
                </div>
                ${cascadeMsg}
              </div>
            `,
            background: '#0f172a',
            color: '#ffffff'
          });
        } else {
          alert(`¡Ciclo Renovado! Se dio inicio al Ciclo ${res.nuevoCiclo}. Nueva fecha de corte: ${res.nuevaFechaCorteStr}` + (res.updatedAgentsCount > 0 ? `\n(Se sincronizaron ${res.updatedAgentsCount} agentes de ruta asociados)` : ''));
        }

        // Re-renderizar modal de gestión
        await this.openGestionSuscripcionModal(usernameTarget);

        // Re-renderizar lista de usuarios en el panel superadmin en tiempo real
        try {
          if (typeof this.renderCurrentTab === 'function') {
            await this.renderCurrentTab();
          } else if (typeof this.renderUsersListTable === 'function') {
            const allUsers = typeof window.BulaPayDB.getAllUsers === 'function' ? await window.BulaPayDB.getAllUsers() : [];
            this.renderUsersListTable(allUsers);
          }
        } catch (eRend) {
          console.warn("⚠️ Aviso al refrescar tabla superadmin tras renovación:", eRend);
        }
      } else {
        alert(`Error al renovar ciclo: ${res.error || 'Intente nuevamente'}`);
      }
    } catch(err) {
      console.error("Error al ejecutar renovación manual:", err);
      alert("Ocurrió un error inesperado al procesar la renovación.");
    }
  },

  // ---------------------------------------------------------------------------
  // GESTOR DE VIDEOS DE AYUDA (FACEBOOK) EN #SUPERADMIN -> 🎬 VIDEOS AYUDA
  // ---------------------------------------------------------------------------
  _ayudaVideosRoleTabs: [
    { key: 'supervisor', label: '👔 Supervisor' },
    { key: 'agente_ruta', label: '🛵 Agente de Ruta' },
    { key: 'agente_independiente', label: '💼 Agente Independiente' }
  ],

  async openAyudaVideosModal(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();

    let modalEl = document.getElementById('modal-sa-ayuda-videos');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'modal-sa-ayuda-videos';
      modalEl.style.cssText = 'display: flex; position: fixed; inset: 0; z-index: 1000010; background: rgba(11, 19, 43, 0.9); align-items: center; justify-content: center; padding: 1rem; backdrop-filter: blur(6px);';
      document.body.appendChild(modalEl);
    } else {
      modalEl.style.display = 'flex';
    }

    modalEl.innerHTML = `
      <div style="max-width: 780px; width: 100%; max-height: 92vh; background: #0f172a; border: 1px solid rgba(59, 130, 246, 0.35); border-radius: 18px; padding: 1.4rem; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.8); color: #ffffff; display: flex; flex-direction: column;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.9rem; margin-bottom: 1rem; gap: 0.75rem;">
          <div>
            <h3 style="margin: 0; font-size: 1.18rem; font-weight: 900; color: #ffffff; display: flex; align-items: center; gap: 0.5rem;">
              <span>🎬</span> Gestor de Videos Cortos de Ayuda (Facebook)
            </h3>
            <p style="margin: 0.2rem 0 0 0; font-size: 0.8rem; color: #94a3b8;">
              Pega los enlaces de Facebook para cada tema y presiona <strong>💾 Guardar Enlaces</strong> para actualizarlos al instante en Supabase.
            </p>
          </div>
          <button type="button" onclick="superadminModule.closeAyudaVideosModal()" style="background: rgba(255,255,255,0.1); border: none; color: #cbd5e1; width: 34px; height: 34px; border-radius: 50%; font-size: 1.05rem; cursor: pointer; flex-shrink: 0;">✕</button>
        </div>
        <div id="sa-ayuda-videos-body" style="flex: 1; overflow-y: auto; padding-right: 0.2rem; text-align: center; color: #94a3b8; padding: 2rem 0;">
          ⏳ Cargando videos desde Supabase (ayuda_videos)...
        </div>
      </div>
    `;

    this._ayudaActiveTab = this._ayudaActiveTab || 'supervisor';
    try {
      const rows = (window.BulaPayDB && typeof window.BulaPayDB.getAyudaVideos === 'function')
        ? await window.BulaPayDB.getAyudaVideos()
        : [];
      this._ayudaVideosItems = Array.isArray(rows) ? rows : [];
      this._ayudaVideosDraft = {};
      this._ayudaVideosItems.forEach(r => {
        if (r && r.clave) this._ayudaVideosDraft[r.clave] = String(r.facebook_url || '');
      });
      this.renderAyudaVideosModalBody();
    } catch (err) {
      console.error('Error cargando videos de ayuda:', err);
      const body = document.getElementById('sa-ayuda-videos-body');
      if (body) {
        body.innerHTML = `<p style="color: #fca5a5;">❌ No se pudieron cargar los registros: ${this._escapeSupportHtml(err && err.message ? err.message : err)}</p>`;
      }
    }
  },

  closeAyudaVideosModal() {
    const modalEl = document.getElementById('modal-sa-ayuda-videos');
    if (modalEl) modalEl.remove();
  },

  switchAyudaVideosTab(roleKey) {
    this._ayudaActiveTab = roleKey;
    this.renderAyudaVideosModalBody();
  },

  handleAyudaVideoUrlInput(clave, rawVal) {
    if (!this._ayudaVideosDraft) this._ayudaVideosDraft = {};
    this._ayudaVideosDraft[clave] = String(rawVal == null ? '' : rawVal);
  },

  renderAyudaVideosModalBody() {
    const body = document.getElementById('sa-ayuda-videos-body');
    if (!body) return;

    const activeRol = this._ayudaActiveTab || 'supervisor';
    const items = (this._ayudaVideosItems || [])
      .filter(it => it.rol === activeRol)
      .sort((a, b) => Number(a.orden) - Number(b.orden));

    const tabsHtml = this._ayudaVideosRoleTabs.map(t => {
      const isActive = t.key === activeRol;
      const count = (this._ayudaVideosItems || []).filter(i => i.rol === t.key).length;
      return `
        <button type="button"
                id="sa-ayuda-tab-${t.key}"
                onclick="superadminModule.switchAyudaVideosTab('${t.key}')"
                style="padding: 0.55rem 0.9rem; font-size: 0.82rem; font-weight: 800; border-radius: 8px; cursor: pointer; white-space: nowrap; border: 1px solid ${isActive ? 'rgba(56, 189, 248, 0.6)' : 'rgba(255,255,255,0.12)'}; background: ${isActive ? 'rgba(56, 189, 248, 0.2)' : 'rgba(30, 41, 59, 0.7)'}; color: ${isActive ? '#38bdf8' : '#cbd5e1'};">
          ${t.label} <span style="opacity: 0.75; font-size: 0.74rem;">(${count})</span>
        </button>
      `;
    }).join('');

    const rowsHtml = items.map(item => {
      const safeClave = this._escapeSupportHtml(item.clave);
      const safeTitle = this._escapeSupportHtml(item.titulo);
      const currentVal = (this._ayudaVideosDraft && item.clave in this._ayudaVideosDraft)
        ? this._ayudaVideosDraft[item.clave]
        : String(item.facebook_url || '');
      const safeVal = this._escapeSupportHtml(currentVal);
      const hasUrl = /^https?:\/\//i.test(currentVal.trim());

      return `
        <div style="background: rgba(30, 41, 59, 0.65); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 0.75rem 0.9rem; display: flex; flex-direction: column; gap: 0.45rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span style="font-size: 0.86rem; font-weight: 800; color: #f8fafc;">
              <span style="color: #38bdf8;">${Number(item.orden)}.</span> ${safeTitle}
            </span>
            <span style="font-size: 0.7rem; font-weight: 700; color: ${hasUrl ? '#34d399' : '#94a3b8'};">
              ${hasUrl ? '✅ Enlace configurado' : '⏳ Sin enlace'}
            </span>
          </div>
          <input type="url"
                 class="sa-ayuda-url-input"
                 data-clave="${safeClave}"
                 value="${safeVal}"
                 oninput="superadminModule.handleAyudaVideoUrlInput('${safeClave}', this.value)"
                 placeholder="https://www.facebook.com/watch/?v=... o https://fb.watch/..."
                 style="width: 100%; padding: 0.52rem 0.7rem; background: #0b132b; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.82rem; outline: none; box-sizing: border-box;">
        </div>
      `;
    }).join('');

    body.style.textAlign = 'left';
    body.style.padding = '0';
    body.innerHTML = `
      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem;">
        ${tabsHtml}
      </div>
      <div id="sa-ayuda-videos-list" style="display: flex; flex-direction: column; gap: 0.6rem; max-height: 52vh; overflow-y: auto; padding-right: 0.25rem;">
        ${rowsHtml}
      </div>
      <div style="margin-top: 1rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.9rem; display: flex; justify-content: flex-end; gap: 0.65rem; flex-wrap: wrap;">
        <button type="button" onclick="superadminModule.closeAyudaVideosModal()" style="padding: 0.65rem 1.1rem; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; border-radius: 8px; font-weight: 700; font-size: 0.85rem; cursor: pointer;">
          Cerrar
        </button>
        <button type="button" id="btn-guardar-enlaces-ayuda" onclick="superadminModule.saveAyudaVideosLinks()" style="padding: 0.65rem 1.3rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%); border: none; color: #ffffff; border-radius: 8px; font-weight: 800; font-size: 0.88rem; cursor: pointer; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.35);">
          💾 Guardar Enlaces
        </button>
      </div>
    `;
  },

  async saveAyudaVideosLinks() {
    const saveBtn = document.getElementById('btn-guardar-enlaces-ayuda');
    const draft = this._ayudaVideosDraft || {};
    const allItems = Array.isArray(this._ayudaVideosItems) ? this._ayudaVideosItems : [];

    // Validar enlaces no vacíos antes de guardar
    for (const item of allItems) {
      const rawUrl = String((item.clave in draft) ? draft[item.clave] : (item.facebook_url || '')).trim();
      if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
        alert(`⚠️ El enlace de "${item.titulo}" debe comenzar por https:// o http://`);
        return;
      }
    }

    const payload = allItems.map(item => ({
      rol: item.rol,
      clave: item.clave,
      titulo: item.titulo,
      orden: item.orden,
      facebook_url: String((item.clave in draft) ? draft[item.clave] : (item.facebook_url || '')).trim()
    }));

    try {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = '⏳ Guardando enlaces...';
      }

      if (!window.BulaPayDB || typeof window.BulaPayDB.saveAyudaVideos !== 'function') {
        throw new Error('Servicio BulaPayDB.saveAyudaVideos no disponible.');
      }

      const curUser = (typeof window.BulaPayDB.getCurrentUser === 'function') ? window.BulaPayDB.getCurrentUser() : null;
      const adminId = (curUser && (curUser.documentNumber || curUser.username)) || this.DEFAULT_SUPERADMIN_ID || '1121338578';

      await window.BulaPayDB.saveAyudaVideos(payload, adminId);

      // Reflejar valores guardados en memoria
      allItems.forEach(item => {
        if (item.clave in draft) item.facebook_url = String(draft[item.clave] || '').trim();
      });
      this.renderAyudaVideosModalBody();

      alert('✅ ¡Enlaces de videos guardados correctamente en Supabase!');
    } catch (err) {
      console.error('Error guardando enlaces de ayuda:', err);
      alert('❌ No se pudieron guardar los enlaces: ' + (err && err.message ? err.message : err));
    } finally {
      const btnNow = document.getElementById('btn-guardar-enlaces-ayuda');
      if (btnNow) {
        btnNow.disabled = false;
        btnNow.textContent = '💾 Guardar Enlaces';
      }
    }
  }
};

window.addEventListener('credi_support_updated', () => {
  if (window.superadminModule) {
    if (typeof window.superadminModule.loadSupportTickets === 'function') {
      window.superadminModule.loadSupportTickets();
    }
    if (typeof window.superadminModule.checkPendingNotifications === 'function') {
      window.superadminModule.checkPendingNotifications();
    }
  }
});

window.addEventListener('credi_ad_metrics_updated', async () => {
  if (window.superadminModule) {
    const modal = document.getElementById('modal-ads-analytics');
    if (modal && (modal.style.display === 'flex' || modal.classList.contains('active'))) {
      await window.superadminModule.loadActiveAdsAnalytics();
    }
    const listContainer = document.getElementById('sa-ads-list-container');
    if (listContainer) {
      await window.superadminModule.loadAdsList();
    }
  }
});

window.superadminModule = superadminModule;
