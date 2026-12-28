// Módulo de Autenticación y Sesiones de BulaPay

const authModule = {
  initialized: false,
  isProfileModalOpen: false,

  init() {
    const authWrapper = document.querySelector('.auth-wrapper');
    if (authWrapper) {
      const isSuperadminUrl = window.location.hash === '#superadmin' || (window.superadminModule && window.superadminModule.isLoggedIn() && window.location.hash === '#superadmin');
      
      if (isSuperadminUrl) {
        authWrapper.style.setProperty('display', 'none', 'important');
      } else {
        authWrapper.style.display = 'block';
      }
    }

    if (this.initialized) {
      this.checkCurrentSession();
      return;
    }
    this.formLogin = document.getElementById('form-login');
    this.formRegister = document.getElementById('form-register');
    this.formAgentLogin = document.getElementById('form-agent-login');
    
    this.tabLogin = document.getElementById('tab-login');
    this.tabRegister = document.getElementById('tab-register');
    this.authSwitchText = document.getElementById('auth-switch-text');
    this.authLinkRegister = document.getElementById('auth-link-register');
    
    this.userNavInfo = document.getElementById('user-nav-info');
    this.navUserName = document.getElementById('nav-user-name');
    this.navUserRole = document.getElementById('nav-user-role');
    this.btnLogout = document.getElementById('btn-logout');

    this.linkTerms = document.getElementById('link-terms-conditions');
    this.modalTerms = document.getElementById('terms-modal');
    this.btnCloseTerms = document.getElementById('btn-close-terms');

    this.bindEvents();
    this.initialized = true;
    this.checkCurrentSession();
  },

  bindEvents() {
    // Alternancia de Pestañas (Iniciar Sesión / Registrarse)
    this.tabLogin.addEventListener('click', () => this.switchTab('login'));
    this.tabRegister.addEventListener('click', () => this.switchTab('register'));
    
    if (this.authLinkRegister) {
      this.authLinkRegister.addEventListener('click', (e) => {
        e.preventDefault();
        this.switchTab('register');
      });
    }

    // Listener dinámico para inyectar nombre y documento en el enlace de Términos y Condiciones
    const regNameInput = document.getElementById('register-name');
    const regDocTypeSelect = document.getElementById('register-doc-type');
    const regDocNumInput = document.getElementById('register-doc-num');

    const updateTermsParams = () => {
      const nameVal = regNameInput ? regNameInput.value.trim() : '';
      const docTypeVal = regDocTypeSelect ? regDocTypeSelect.value : 'CC';
      const docNumVal = regDocNumInput ? regDocNumInput.value.trim() : '';
      
      if (this.linkTerms) {
        const params = new URLSearchParams();
        if (nameVal) params.set('name', nameVal);
        if (docTypeVal) params.set('docType', docTypeVal);
        if (docNumVal) params.set('docNum', docNumVal);
        const q = params.toString();
        this.linkTerms.href = q ? `terminos.html?${q}` : 'terminos.html';
      }

      const modalName = document.getElementById('modal-sig-name');
      const modalDoc = document.getElementById('modal-sig-doc');
      if (modalName) modalName.textContent = nameVal ? nameVal.toUpperCase() : '[Capturado en formulario]';
      if (modalDoc) modalDoc.textContent = docNumVal ? `${docTypeVal}: ${docNumVal}` : '[Capturado en formulario]';
    };

    if (regNameInput) regNameInput.addEventListener('input', updateTermsParams);
    if (regDocTypeSelect) regDocTypeSelect.addEventListener('change', updateTermsParams);
    if (regDocNumInput) regDocNumInput.addEventListener('input', updateTermsParams);

    // Abrir Términos y Condiciones en nueva pestaña (abrir terminos.html de forma nativa con query params)
    if (this.linkTerms) {
      this.linkTerms.addEventListener('click', () => {
        updateTermsParams();
      });
    }

    // Cerrar Modal de Términos y Condiciones
    if (this.btnCloseTerms) {
      this.btnCloseTerms.addEventListener('click', (e) => {
        e.preventDefault();
        if (this.modalTerms) {
          this.modalTerms.classList.remove('active');
        }
      });
    }

    // Limpiar mensajes de error de login al escribir
    ['login-username', 'login-password', 'agent-login-username', 'agent-login-password'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', () => this.clearLoginErrors());
    });

    // Submit Iniciar Sesión (#view-auth: Supervisor, Agente Independiente o Comercio)
    this.formLogin.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.clearLoginErrors();

      const usernameInput = document.getElementById('login-username').value.trim();
      const passwordInput = document.getElementById('login-password').value;
      const passInputEl = document.getElementById('login-password');
      const activePortal = this.getActiveAuthPortal();

      // Acceso directo por credenciales de Superadmin Maestro (solo desde portal Supervisor)
      if (activePortal === 'supervisor' && (usernameInput === '1121338578' || usernameInput === 'admin') && window.superadminModule) {
        if (window.superadminModule.login(usernameInput, passwordInput)) {
          alert('🔑 Acceso concedido al Panel de Superadministrador Maestro.');
          await window.superadminModule.openSuperadminPanel();
          return;
        }
      }

      try {
        // Consultar siempre el registro fresco en Supabase para obtener el rol real de la cuenta
        const user = await window.BulaPayDB.getUserByUsername(usernameInput, false, true);

        const storedLoginPwd = user ? String(user.password || user.clave || user.pin || user.contrasena || '').trim() : '';
        const inputLoginPwd = String(passwordInput).trim();

        if (!user || storedLoginPwd === '' || inputLoginPwd === '' || storedLoginPwd !== inputLoginPwd) {
          if (passInputEl) passInputEl.value = '';
          alert('❌ Credenciales inválidas. Por favor intente nuevamente.');
          return;
        }

        // VALIDACIÓN ESTRICTA DE ROL REAL EN BASE DE DATOS CONTRA EL PORTAL ACTUAL
        const portalCheck = this.validatePortalRole(user, activePortal);
        if (!portalCheck.allowed) {
          if (passInputEl) passInputEl.value = '';
          await this.forceClearLocalSession(activePortal);
          alert(`Acceso denegado: esta cuenta es de ${portalCheck.realRoleLabel}. Ingresa por tu portal correspondiente.`);
          return;
        }

        const isSuspended = await this.isUserAccountSuspended(user);

        if (isSuspended) {
          if (passInputEl) passInputEl.value = '';
          await this.showSuspensionError(this.formLogin, user);
          return;
        }

        await this.loginUser(user);
      } catch (err) {
        console.error("Error de inicio de sesión:", err);
        alert('❌ Error al iniciar sesión. Por favor intente nuevamente.');
      }
    });

    // Submit Iniciar Sesión Agente de Ruta (#view-agent-login)
    if (this.formAgentLogin) {
      this.formAgentLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        this.clearLoginErrors();

        const userInputEl = document.getElementById('agent-login-username');
        const passInputEl = document.getElementById('agent-login-password');
        const usernameInput = userInputEl ? String(userInputEl.value || '').trim() : '';
        const passwordInput = passInputEl ? String(passInputEl.value || '').trim() : '';

        // Bloqueo inmediato si los campos están vacíos
        if (!usernameInput || !passwordInput) {
          if (passInputEl) passInputEl.value = '';
          alert('❌ Por favor ingrese su usuario y contraseña.');
          return;
        }

        try {
          // Consultar siempre el registro fresco en Supabase para obtener el rol real de la cuenta
          const user = await window.BulaPayDB.getUserByUsername(usernameInput, false, true);

          // Si el usuario no existe, bloquear de inmediato
          if (!user) {
            if (passInputEl) passInputEl.value = '';
            alert('❌ Usuario o contraseña incorrectos. Por favor verifique sus credenciales.');
            return;
          }

          // VALIDACIÓN ESTRICTA DE CONTRASEÑA:
          // La contraseña ingresada DEBE coincidir exactamente con la registrada en la base de datos
          const storedPwd = String(user.password || user.clave || user.pin || user.contrasena || '').trim();
          const inputPwd = String(passwordInput).trim();

          const isPwdValid = storedPwd !== '' && inputPwd !== '' && storedPwd === inputPwd;

          if (!isPwdValid) {
            if (passInputEl) passInputEl.value = '';
            alert('❌ Usuario o contraseña incorrectos. Por favor verifique sus credenciales.');
            return;
          }

          // VALIDACIÓN ESTRICTA DE ROL REAL EN BASE DE DATOS PARA PORTAL AGENTE DE RUTA
          const portalCheck = this.validatePortalRole(user, 'route');
          if (!portalCheck.allowed) {
            if (passInputEl) passInputEl.value = '';
            await this.forceClearLocalSession('route');
            alert(`Acceso denegado: esta cuenta es de ${portalCheck.realRoleLabel}. Ingresa por tu portal correspondiente.`);
            return;
          }

          // Validación de vigencia y bloqueo
          const isSuspended = await this.isUserAccountSuspended(user);
          if (isSuspended) {
            if (passInputEl) passInputEl.value = '';
            await this.showSuspensionError(this.formAgentLogin, user);
            return;
          }

          // Credenciales y rol estrictamente válidos: proceder con el inicio de sesión
          await this.loginUser(user);
        } catch (err) {
          console.error("Error de inicio de sesión agente:", err);
          if (passInputEl) passInputEl.value = '';
          alert('❌ Error al iniciar sesión del agente. Por favor intente nuevamente.');
        }
      });
    }

    // Submit Registrarse
    this.formRegister.addEventListener('submit', async (e) => {
      e.preventDefault();
      const registerTypeElem = document.getElementById('register-type');
      let selectedType = (registerTypeElem && registerTypeElem.value) ? registerTypeElem.value.trim() : null;
      if (!selectedType) {
        const crediRole = localStorage.getItem('crediRole');
        if (crediRole === 'independent') selectedType = 'Agente Independiente';
        else if (crediRole === 'commerce') selectedType = 'Otros (Comercios, Compraventas, Mercados)';
        else selectedType = 'Usuario Supervisor';
      }
      console.log('📌 [REGISTRO] Rol exacto capturado para la inserción:', selectedType);
      const email = document.getElementById('register-email').value.trim();
      const username = document.getElementById('register-username').value.trim().toLowerCase();
      const password = document.getElementById('register-password').value;
      const legalChecked = document.getElementById('register-legal').checked;

      if (!legalChecked) {
        alert('⚠️ Debe aceptar los Términos y Condiciones para registrarse.');
        return;
      }

      const docNum = document.getElementById('register-doc-num').value.trim();
      const referralInputEl = document.getElementById('register-referral-code');
      const referralFeedbackEl = document.getElementById('register-referral-feedback');
      const rawReferralCode = referralInputEl ? String(referralInputEl.value || '').trim().toUpperCase() : '';
      const isReferralEligibleNewUser = Boolean(
        window.BulaPayDB &&
        typeof window.BulaPayDB.getReferralEligibleRoleKey === 'function' &&
        window.BulaPayDB.getReferralEligibleRoleKey(selectedType)
      );

      try {
        // Validar coincidencia exacta de username para evitar bloqueos cruzados
        const existingUser = await window.BulaPayDB.getUserByUsername(username, true, true, true);
        if (existingUser) {
          alert('❌ Este nombre de usuario ya está registrado en BulaPay.');
          return;
        }

        // Validación opcional del código de referido (solo Supervisor y Agente Independiente)
        let validatedReferral = null;
        if (isReferralEligibleNewUser && rawReferralCode) {
          const refCheck = await window.BulaPayDB.validateReferralCode(rawReferralCode, username);
          if (!refCheck || !refCheck.valid) {
            const errReason = (refCheck && refCheck.reason) ? refCheck.reason : 'El código de referido ingresado no es válido.';
            if (referralFeedbackEl) {
              referralFeedbackEl.textContent = `⚠️ ${errReason} Puedes corregirlo o borrarlo para continuar sin código.`;
              referralFeedbackEl.style.color = '#f59e0b';
              referralFeedbackEl.style.display = 'block';
            }
            alert(`⚠️ Código de referido no válido: ${errReason}\n\nCorrige el código o bórralo del campo para continuar tu registro normalmente.`);
            if (referralInputEl) referralInputEl.focus();
            return;
          }
          validatedReferral = refCheck;
          if (referralFeedbackEl) {
            referralFeedbackEl.textContent = `✅ Código válido de ${refCheck.referrer?.name || refCheck.referrer?.username}. Quedará pendiente de aprobación por el administrador.`;
            referralFeedbackEl.style.color = '#10b981';
            referralFeedbackEl.style.display = 'block';
          }
        } else if (referralFeedbackEl) {
          referralFeedbackEl.style.display = 'none';
          referralFeedbackEl.textContent = '';
        }

        // Limpiar cualquier sesión o caché local residual antes de crear el nuevo espacio aislado
        if (typeof window.BulaPayDB.logout === 'function') {
          window.BulaPayDB.logout();
        }

        const name = document.getElementById('register-name').value.trim();
        const company = name;
        const docType = document.getElementById('register-doc-type').value;
        const phone = document.getElementById('register-phone') ? document.getElementById('register-phone').value.trim() : '';
        const representanteLegal = null;
        const cedulaRepresentante = null;

        const acceptationTimestamp = new Date().toISOString();
        const docFormatted = `${docType}: ${docNum}`;
        const signatureHash = 'BULAPAY-SIG-' + Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Date.now();
        const personalReferralCode = isReferralEligibleNewUser && window.BulaPayDB && typeof window.BulaPayDB.generatePersonalReferralCode === 'function'
          ? window.BulaPayDB.generatePersonalReferralCode(username)
          : null;

        const newUser = {
          username,
          password,
          name,
          role: selectedType,
          company,
          phone,
          email,
          documentType: docType,
          documentNumber: docNum,
          estado_suscripcion: 'activa_prueba',
          routeId: null,
          supervisor_id: username,
          supervisor: username,
          representante_legal: representanteLegal,
          cedula_representante: cedulaRepresentante,
          aceptacion_terminos: true,
          fecha_aceptacion_terminos: acceptationTimestamp,
          version_terminos: '1.0',
          nombre_firmante: name,
          documento_firmante: docFormatted,
          tipo_documento_firmante: docType,
          hash_firma_digital: signatureHash,
          ...(isReferralEligibleNewUser ? {
            codigo_referido: personalReferralCode,
            descuento_acumulado_pct: 0
          } : {})
        };

        // Guardar usuario en base de datos en espacio 100% independiente sin rutas ni datos heredados
        const savedUser = await window.BulaPayDB.saveUser(newUser);
        const finalRegisteredUser = savedUser || newUser;

        // Post-registro exclusivo para Supervisor y Agente Independiente:
        // 1) Registrar canje de código en estado 'pendiente' (si aplicó código válido)
        // 2) Enviar notificación privada permanente de bienvenida al recién registrado
        if (isReferralEligibleNewUser) {
          if (validatedReferral && validatedReferral.referrer && typeof window.BulaPayDB.createReferralRedemption === 'function') {
            try {
              await window.BulaPayDB.createReferralRedemption({
                referrerUser: validatedReferral.referrer,
                newUser: finalRegisteredUser,
                codigoUsado: validatedReferral.code
              });
            } catch (eRef) {
              console.warn('Aviso registrando canje de referido:', eRef);
            }
          }
          let onRegisterSentOrPaused = false;
          if (typeof window.BulaPayDB.triggerOnRegisterPermanentNotification === 'function') {
            try {
              const onRegRes = await window.BulaPayDB.triggerOnRegisterPermanentNotification(finalRegisteredUser);
              if (onRegRes && (onRegRes.sent || onRegRes.paused)) {
                onRegisterSentOrPaused = true;
              }
            } catch (eRegNotif) {
              console.warn('Aviso disparando recordatorio al_registrarse:', eRegNotif);
            }
          }
          if (!onRegisterSentOrPaused && typeof window.BulaPayDB.sendWelcomeReferralNotification === 'function') {
            try {
              await window.BulaPayDB.sendWelcomeReferralNotification(finalRegisteredUser);
            } catch (eWel) {
              console.warn('Aviso enviando notificación de bienvenida referidos:', eWel);
            }
          }
        }

        if (newUser.role === 'Otros (Comercios, Compraventas, Mercados)' || newUser.role === 'Comercio Independiente' || (newUser.role && (newUser.role.toLowerCase().includes('comercio') || newUser.role.toLowerCase().includes('vitrina')))) {
          alert('¡Tu Vitrina Digital ha sido creada y guardada en Neon PostgreSQL!');
        } else if (validatedReferral) {
          alert('🎉 Registro exitoso. ¡Bienvenido a BulaPay!\n\n🎁 Tu código de referido fue registrado y quedó pendiente de aprobación por el administrador.');
        } else {
          alert('🎉 Registro exitoso. ¡Bienvenido a BulaPay!');
        }
        if (referralInputEl) referralInputEl.value = '';
        if (referralFeedbackEl) {
          referralFeedbackEl.style.display = 'none';
          referralFeedbackEl.textContent = '';
        }
        await this.loginUser(finalRegisteredUser);
      } catch (err) {
        console.error(err);
        alert('❌ Error al registrar usuario.');
      }
    });

    // Cerrar Sesión (escucha a todos los botones con clase .btn-logout, incluyendo el del drawer)
    document.querySelectorAll('.btn-logout').forEach(btn => {
      btn.addEventListener('click', () => {
        window.BulaPayDB.logout();
        localStorage.removeItem('crediRole');
        window.location.hash = '';
        window.location.reload();
      });
    });

    // Listener de Tipo de Cuenta en Registro
    const registerTypeSelect = document.getElementById('register-type');
    if (registerTypeSelect) {
      registerTypeSelect.addEventListener('change', () => this.handleRegisterTypeChange());
    }

    // Triggers de Perfil de Usuario
    const supTrigger = document.getElementById('supervisor-profile-trigger');
    if (supTrigger && !supTrigger.dataset.profileBound) {
      supTrigger.dataset.profileBound = 'true';
      const openSupProfile = () => {
        if (window.supervisorModule && typeof window.supervisorModule.openSupervisorProfileModal === 'function') {
          window.supervisorModule.openSupervisorProfileModal();
        } else {
          this.openUserProfileModal();
        }
      };
      supTrigger.addEventListener('click', openSupProfile);
      supTrigger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openSupProfile();
        }
      });
    }
    const agentTrigger = document.getElementById('agent-profile-trigger');
    if (agentTrigger) {
      agentTrigger.addEventListener('click', () => this.openUserProfileModal());
    }
  },

  switchTab(tab) {
    this.clearLoginErrors();
    if (tab === 'login') {
      this.tabLogin.classList.add('active');
      this.tabRegister.classList.remove('active');
      this.formLogin.style.display = 'block';
      this.formRegister.style.display = 'none';
      if (this.authSwitchText) {
        this.authSwitchText.innerHTML = `¿No tienes cuenta? <a href="#" id="auth-link-register">Regístrate gratis</a>`;
        // Re-enlazar evento
        document.getElementById('auth-link-register').addEventListener('click', (e) => {
          e.preventDefault();
          this.switchTab('register');
        });
      }
      const forgotWrap = document.getElementById('auth-forgot-password-wrap');
      if (forgotWrap) forgotWrap.style.display = 'block';
    } else {
      this.tabRegister.classList.add('active');
      this.tabLogin.classList.remove('active');
      this.formRegister.style.display = 'block';
      this.formLogin.style.display = 'none';
      if (this.authSwitchText) {
        this.authSwitchText.innerHTML = `¿Ya tienes una cuenta? <a href="#" id="auth-link-login">Inicia Sesión</a>`;
        document.getElementById('auth-link-login').addEventListener('click', (e) => {
          e.preventDefault();
          this.switchTab('login');
        });
      }
      const forgotWrap = document.getElementById('auth-forgot-password-wrap');
      if (forgotWrap) forgotWrap.style.display = 'none';
      // Sincronizar el selector de tipo de cuenta con la navegación actual
      const regSelect = document.getElementById('register-type');
      const currentBulaRole = localStorage.getItem('crediRole');
      if (regSelect && currentBulaRole) {
        if (currentBulaRole === 'independent') regSelect.value = 'Agente Independiente';
        else if (currentBulaRole === 'supervisor') regSelect.value = 'Usuario Supervisor';
        else if (currentBulaRole === 'commerce') regSelect.value = 'Otros (Comercios, Compraventas, Mercados)';
      }
      this.handleRegisterTypeChange();
    }
  },

  handleRegisterTypeChange() {
    const registerTypeElem = document.getElementById('register-type');
    const type = registerTypeElem ? registerTypeElem.value : 'Agente Independiente';
    const stdFields = document.getElementById('register-fields-standard');
    const otherFields = document.getElementById('register-fields-others');
    
    // Mostrar campo opcional de código de referido únicamente para Supervisor y Agente Independiente
    const refGroup = document.getElementById('register-referral-group');
    const refInput = document.getElementById('register-referral-code');
    const refFeedback = document.getElementById('register-referral-feedback');
    const isRefEligible = window.BulaPayDB && typeof window.BulaPayDB.getReferralEligibleRoleKey === 'function'
      ? Boolean(window.BulaPayDB.getReferralEligibleRoleKey(type))
      : (type === 'Usuario Supervisor' || type === 'Agente Independiente');
    if (refGroup) {
      refGroup.style.display = isRefEligible ? 'block' : 'none';
      if (!isRefEligible) {
        if (refInput) refInput.value = '';
        if (refFeedback) {
          refFeedback.style.display = 'none';
          refFeedback.textContent = '';
        }
      }
    }
    if (refInput && !refInput.dataset.referralBound) {
      refInput.dataset.referralBound = 'true';
      refInput.addEventListener('input', () => {
        if (!refInput.value.trim() && refFeedback) {
          refFeedback.style.display = 'none';
          refFeedback.textContent = '';
        }
      });
    }

    if (!stdFields || !otherFields) return;
    
    const stdInputs = stdFields.querySelectorAll('input, select');
    const otherInputs = otherFields.querySelectorAll('input');

    stdFields.style.display = 'block';
    otherFields.style.display = 'none';
    
    stdInputs.forEach(i => i.setAttribute('required', ''));
    otherInputs.forEach(i => i.removeAttribute('required'));
  },

  // =========================================================================
  // RESOLUCIÓN CANÓNICA DE ROLES Y VALIDACIÓN ESTRICTA DE PORTALES
  // =========================================================================
  resolveUserRoleKey(user) {
    if (!user) return null;
    const rawRole = String(user.role || user.rol || '').trim();
    const roleLower = rawRole.toLowerCase();
    const uname = String(user.username || '').trim().toLowerCase();

    if (uname === 'admin' || roleLower === 'superadministrador' || roleLower === 'superadmin') {
      return 'superadmin';
    }
    if (
      roleLower === 'agente independiente' ||
      roleLower === 'agente_independiente' ||
      roleLower === 'independiente'
    ) {
      return 'agente_independiente';
    }
    if (
      roleLower === 'agente de ruta' ||
      roleLower === 'agente_ruta' ||
      roleLower === 'agent' ||
      roleLower === 'agente' ||
      roleLower === 'cobrador'
    ) {
      return 'agente_ruta';
    }
    if (
      roleLower === 'otros (comercios, compraventas, mercados)' ||
      roleLower === 'comercio independiente' ||
      ((roleLower.includes('comercio') || roleLower.includes('vitrina')) && !roleLower.includes('independiente'))
    ) {
      return 'comercio';
    }
    if (
      roleLower === 'usuario supervisor' ||
      roleLower === 'supervisor' ||
      roleLower === 'administrador' ||
      roleLower === 'administrador de rutas' ||
      (roleLower.includes('supervisor') && !roleLower.includes('independiente') && !roleLower.includes('superadmin'))
    ) {
      return 'supervisor';
    }
    return 'unknown';
  },

  getRoleDisplayLabel(userOrKey) {
    const key = (userOrKey && typeof userOrKey === 'object')
      ? this.resolveUserRoleKey(userOrKey)
      : String(userOrKey || '').trim().toLowerCase();

    if (key === 'superadmin') return 'Superadministrador';
    if (key === 'supervisor') return 'Supervisor';
    if (key === 'agente_ruta') return 'Agente de Ruta';
    if (key === 'agente_independiente') return 'Agente Independiente';
    if (key === 'comercio') return 'Comercio / Tienda';

    if (userOrKey && typeof userOrKey === 'object') {
      const raw = String(userOrKey.role || userOrKey.rol || '').trim();
      if (raw) return raw;
    }
    return 'Otro rol';
  },

  getHomeRouteForUser(user) {
    const roleKey = this.resolveUserRoleKey(user);
    if (roleKey === 'superadmin') return { route: 'superadmin', crediRole: 'supervisor' };
    if (roleKey === 'supervisor') return { route: 'supervisor', crediRole: 'supervisor' };
    if (roleKey === 'comercio') return { route: 'supervisor', crediRole: 'commerce' };
    if (roleKey === 'agente_ruta') return { route: 'agent', crediRole: 'route' };
    if (roleKey === 'agente_independiente') return { route: 'agent', crediRole: 'independent' };
    return { route: 'auth', crediRole: 'supervisor' };
  },

  getActiveAuthPortal() {
    const raw = String(localStorage.getItem('crediRole') || 'supervisor').trim().toLowerCase();
    if (raw === 'independent' || raw === 'agente_independiente' || raw === 'independiente') {
      return 'independent';
    }
    if (raw === 'commerce' || raw === 'comercio') {
      return 'commerce';
    }
    return 'supervisor';
  },

  validatePortalRole(user, portal) {
    const portalKey = String(portal || 'supervisor').trim().toLowerCase();
    let expectedRoleKey = 'supervisor';
    if (portalKey === 'route' || portalKey === 'agente_ruta' || portalKey === 'ruta') {
      expectedRoleKey = 'agente_ruta';
    } else if (portalKey === 'independent' || portalKey === 'agente_independiente' || portalKey === 'independiente') {
      expectedRoleKey = 'agente_independiente';
    } else if (portalKey === 'commerce' || portalKey === 'comercio') {
      expectedRoleKey = 'comercio';
    } else {
      expectedRoleKey = 'supervisor';
    }

    const actualRoleKey = this.resolveUserRoleKey(user);
    const realRoleLabel = this.getRoleDisplayLabel(user);

    return {
      allowed: Boolean(actualRoleKey && actualRoleKey === expectedRoleKey),
      actualRoleKey,
      expectedRoleKey,
      realRoleLabel
    };
  },

  async forceClearLocalSession(preservePortalRole = null) {
    try {
      if (typeof initSupabase === 'function') {
        const supabase = await initSupabase();
        if (supabase && supabase.auth && typeof supabase.auth.signOut === 'function') {
          await supabase.auth.signOut().catch(() => {});
        }
      }
    } catch (_) {}

    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.logout === 'function') {
        window.BulaPayDB.logout();
      } else {
        ['bulapay_current_user', 'bulapay_user', 'currentUser', 'credi_user'].forEach(k => {
          localStorage.removeItem(k);
          sessionStorage.removeItem(k);
        });
      }
    } catch (_) {}

    try {
      sessionStorage.removeItem('credi_superadmin_active');
      window.currentUser = null;
    } catch (_) {}

    this.updateNavBar(null);

    if (preservePortalRole) {
      try {
        localStorage.setItem('crediRole', preservePortalRole);
        if (typeof window.applyDynamicTheme === 'function') {
          window.applyDynamicTheme();
        }
      } catch (_) {}
    }
  },

  async loginUser(user) {
    // 1. Limpieza total de memoria caché y localStorage operativo previo para garantizar aislamiento limpio por usuario
    const prevUser = window.BulaPayDB.getCurrentUser();
    const prevUname = prevUser ? String(prevUser.username || '').trim().toLowerCase() : '';
    const nextUname = user ? String(user.username || '').trim().toLowerCase() : '';
    if (!prevUname || prevUname !== nextUname) {
      [
        'bulapay_routes', 'bulapay_clients', 'bulapay_cartones', 'bulapay_payments',
        'bulapay_cierres_jornada', 'bulapay_capital_autorizado_uso', 'bulapay_active_route',
        'bulapay_capital_injections', 'bulapay_caja_movimientos', 'bulapay_users',
        'bulapay_blacklist_last_update'
      ].forEach(k => {
        try { localStorage.removeItem(k); } catch (_) {}
      });
      if (window.supervisorModule) {
        try {
          window.supervisorModule.cachedUsers = null;
          window.supervisorModule._allArchivedJornadas = [];
          window.supervisorModule.cajaGlobalCacheData = null;
          window.supervisorModule.selectedCajaRouteId = '';
          window.supervisorModule.activeBlacklistRouteFilter = null;
          window.supervisorModule.selectedAuditAgentUsername = null;
          window.supervisorModule.currentAuditAgentId = null;
          window.supervisorModule.currentLiqAgentUsername = null;
          window.supervisorModule.currentLiqRouteId = null;
        } catch (_) {}
      }
      if (window.agentModule) {
        try {
          window.agentModule.currentClient = null;
          window.agentModule.activeCarton = null;
          window.agentModule.currentCashReportData = null;
        } catch (_) {}
      }
    }
    window.BulaPayDB.invalidateCache();
    window.BulaPayDB._currentUserRouteCache = null;
    window.BulaPayDB._memCache = {};

    window.BulaPayDB.setCurrentUser(user);
    this.updateNavBar(user);

    // 2. Si es agente de ruta, resolver dinámicamente y enlazar su ruta activa
    if (this.resolveUserRoleKey(user) === 'agente_ruta') {
      try {
        const route = await window.BulaPayDB.getRouteForCurrentUser(true);
        if (route) {
          user.routeId = route.id;
          user.route_id = route.id;
          user.routeName = route.name;
          user.route_name = route.name;
          user.route = route;
          if (route.supervisor_id) {
            user.supervisor_id = route.supervisor_id;
            user.supervisor = route.supervisor_id;
          }
          window.BulaPayDB.setCurrentUser(user);
          localStorage.setItem('bulapay_active_route', JSON.stringify(route));
        }
      } catch (eR) {
        console.warn("Aviso resolviendo ruta en loginUser:", eR);
      }
    }

    if (user && user.username) {
      user.last_sign_in_at = new Date().toISOString();
      if (window.BulaPayDB && typeof window.BulaPayDB.updateUserLastSignIn === 'function') {
        window.BulaPayDB.updateUserLastSignIn(user.username);
      }
    }

    const roleKey = this.resolveUserRoleKey(user);
    const isMasterSuperadmin = roleKey === 'superadmin';
    const isIndependentAgent = roleKey === 'agente_independiente';
    const isRouteAgent = roleKey === 'agente_ruta';
    const isCommerce = roleKey === 'comercio';
    const isSupervisor = roleKey === 'supervisor' || isCommerce;

    // Sincronizar el rol del usuario con el tema de colores dinámico
    let targetThemeRole = 'supervisor';
    if (isMasterSuperadmin || roleKey === 'supervisor') {
      targetThemeRole = 'supervisor';
    } else if (isCommerce) {
      targetThemeRole = 'commerce';
    } else if (isRouteAgent) {
      targetThemeRole = 'route';
    } else if (isIndependentAgent) {
      targetThemeRole = 'independent';
    }
    localStorage.setItem('crediRole', targetThemeRole);
    if (typeof window.applyDynamicTheme === 'function') {
      window.applyDynamicTheme();
    }

    // Redirección Estricta por Jerarquía de Rol:
    if (isMasterSuperadmin) {
      // Cédula Maestra / Superadmin -> Panel de Superadministrador Maestro (#superadmin)
      sessionStorage.setItem('credi_superadmin_active', 'true');
      if (window.superadminModule && typeof window.superadminModule.openSuperadminPanel === 'function') {
        await window.superadminModule.openSuperadminPanel();
      } else if (window.app && window.app.router) {
        window.app.router.navigate('superadmin');
      }
    } else if (isSupervisor) {
      // Usuario Supervisor Estándar -> Panel de Supervisor (#supervisor)
      sessionStorage.removeItem('credi_superadmin_active');
      if (window.app && window.app.router) {
        window.app.router.navigate('supervisor');
      }
    } else if (isRouteAgent || isIndependentAgent) {
      // Agente Independiente / Agente de Ruta -> Terminal de Agente (#agent)
      sessionStorage.removeItem('credi_superadmin_active');
      if (window.app && window.app.router) {
        window.app.router.navigate('agent');
        if (window.agentModule && typeof window.agentModule.init === 'function') {
          setTimeout(async () => {
            try {
              await window.agentModule.init();
              // Disparo automático e infalible de revisión de vencimiento límite (2 meses y 10 días) al iniciar sesión
              if (typeof window.agentModule.checkGraveOverdueLoansOnLoad === 'function') {
                setTimeout(() => {
                  window.agentModule.checkGraveOverdueLoansOnLoad({ force: true });
                }, 300);
              }
            } catch(e) {}
          }, 30);
        }
      }
    } else {
      await this.forceClearLocalSession();
      alert('Acceso denegado: tu cuenta no tiene un rol válido asignado.');
      return;
    }

    // Evaluación automática e interna de notificaciones de cobro privadas y actualización de campanita para este usuario
    this.updateNavBar(user);
    if (window.BulaPayDB && typeof window.BulaPayDB.evaluateUserCobroNotifications === 'function') {
      window.BulaPayDB.evaluateUserCobroNotifications(user).then(() => {
        if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
          window.adsModule.updateComunicadosBadge();
        }
      });
    } else if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
      window.adsModule.updateComunicadosBadge();
    }
  },

  updateNavBar(user) {
    if (user) {
      if (this.navUserName) this.navUserName.textContent = user.name;
      if (this.navUserRole) this.navUserRole.textContent = user.role;
      if (this.userNavInfo) {
        this.userNavInfo.style.display = 'flex';
        let badge = document.getElementById('nav-user-vigencia-badge');
        if (badge) {
          badge.style.display = 'none';
        }
      }
    } else {
      if (this.userNavInfo) this.userNavInfo.style.display = 'none';
    }
    if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
      window.adsModule.updateComunicadosBadge();
    }
    if (window.helpModule && typeof window.helpModule.syncHeaderButton === 'function') {
      window.helpModule.syncHeaderButton(null, user);
    }
  },

  async isUserAccountSuspended(user) {
    if (!user) return false;
    const roleLower = String(user.role || '').toLowerCase();
    const isAgent = roleLower === 'agente de ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador';

    if (isAgent) {
      let supId = user.supervisor_id || user.supervisor || (
        (user.username === 'carlos26' || user.username === 'cesar26' || user.username === 'jesus26') ? 'erick26' : null
      );

      // Si no tiene supervisor_id directo, intentar resolver desde su ruta asignada
      if (!supId && (user.routeId || user.route_id || user.username)) {
        try {
          if (window.BulaPayDB && typeof window.BulaPayDB.getRouteByAgent === 'function') {
            const rMatch = await window.BulaPayDB.getRouteByAgent(user.username);
            if (rMatch && rMatch.supervisor_id) {
              supId = rMatch.supervisor_id;
              user.supervisor_id = rMatch.supervisor_id;
              user.supervisor = rMatch.supervisor_id;
            }
          }
        } catch(eR) {}
      }

      let supervisorUser = user._supervisorUser || null;
      if (!supervisorUser && supId && window.BulaPayDB && typeof window.BulaPayDB.getUserByUsername === 'function') {
        try {
          supervisorUser = await window.BulaPayDB.getUserByUsername(supId, true);
        } catch(e) {}
      }
      if (!supervisorUser && window.BulaPayDB && typeof window.BulaPayDB.getUsersFromLocalStorage === 'function') {
        try {
          const localUsers = window.BulaPayDB.getUsersFromLocalStorage() || [];
          supervisorUser = localUsers.find(u => supId && (String(u.username).toLowerCase() === String(supId).toLowerCase() || String(u.documentNumber || '').trim() === String(supId).trim()));
        } catch(e) {}
      }

      if (supervisorUser) {
        user._supervisorUser = supervisorUser;
        const supDias = window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function'
          ? window.BulaPayDB.getDiasRestantes(supervisorUser)
          : { status: 'activo', dias: 30 };
        const supervisorActivo = (supervisorUser.bloqueado_por_mora !== true && supervisorUser.bloqueado_por_mora !== 'true') &&
                                 supDias.status !== 'suspendido' &&
                                 supDias.dias > 0;

        if (supervisorActivo) {
          // El supervisor está renovado y al día: el agente hereda automáticamente la vigencia y queda habilitado
          user.bloqueado_por_mora = false;
          user.fecha_vencimiento = supervisorUser.fecha_vencimiento || supervisorUser.fecha_corte;
          user.fecha_corte = supervisorUser.fecha_corte || supervisorUser.fecha_vencimiento;
          user.estado_suscripcion = supervisorUser.estado_suscripcion || 'activa';
          user.ciclo_actual = supervisorUser.ciclo_actual || 1;
          user.supervisor_id = user.supervisor_id || supervisorUser.username;
          user.supervisor = user.supervisor || supervisorUser.username;

          // Sincronizar en Supabase si el agente estaba desfasado o en mora
          if (user.username && window.BulaPayDB && typeof window.BulaPayDB.syncAgentVigenciaWithSupervisor === 'function') {
            try {
              window.BulaPayDB.syncAgentVigenciaWithSupervisor(user.username, supervisorUser).catch(e => console.warn(e));
            } catch(e) {}
          } else if (user.username && window.BulaPayDB && typeof window.BulaPayDB.toggleUserBloqueoMora === 'function') {
            try {
              window.BulaPayDB.toggleUserBloqueoMora(user.username, false).catch(e => console.warn(e));
            } catch(e) {}
          }
          return false;
        } else {
          // El supervisor está suspendido o en mora: el agente no puede operar
          user.bloqueado_por_mora = true;
          user.estado_suscripcion = 'suspendida';
          return true;
        }
      } else {
        // Si no se pudo contactar al supervisor en tiempo real, el agente no debe bloquearse por su propia fecha desfasada
        // Únicamente se bloquea si tiene bloqueado_por_mora explícitamente en true
        return (user.bloqueado_por_mora === true || user.bloqueado_por_mora === 'true');
      }
    }

    return (
      user.bloqueado_por_mora === true ||
      user.bloqueado_por_mora === 'true' ||
      (window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function' && window.BulaPayDB.getDiasRestantes(user).status === 'suspendido')
    );
  },

  async checkCurrentSession() {
    const user = window.BulaPayDB.getCurrentUser();
    if (user) {
      const isSuspended = await this.isUserAccountSuspended(user);
      if (isSuspended) {
        console.warn("🔒 Sesión finalizada silenciosamente: cuenta suspendida por mora.");
        window.BulaPayDB.logout();
        this.updateNavBar(null);
        return;
      }
    }
    if (user) {
      this.updateNavBar(user);
      const isAgentRole = user && (['agente de ruta', 'agent', 'agente', 'cobrador'].includes(String(user.role || '').toLowerCase()));
      // Alertas de suscripción exclusivas para supervisores / administradores
      if (!isAgentRole && window.BulaPayDB && typeof window.BulaPayDB.evaluateUserCobroNotifications === 'function') {
        window.BulaPayDB.evaluateUserCobroNotifications(user).then(() => {
          if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
            window.adsModule.updateComunicadosBadge();
          }
        });
      }
    } else {
      this.updateNavBar(null);
    }

    // Sincronizar visibilidad de enlaces rápidos condicionalmente (Ocultar si hay sesión iniciada)
    const devLinks = document.getElementById('demo-quick-links');
    if (devLinks) {
      if (user) {
        devLinks.style.display = 'none';
      } else {
        devLinks.style.display = 'flex';
      }
    }
  },

  // Modal de perfil de usuario con fetch en tiempo real
  async openUserProfileModal() {
    const modal = document.getElementById('modal-user-profile');
    if (!modal) return;

    const currentUser = window.BulaPayDB.getCurrentUser();
    if (!currentUser) return;

    // Sincronizar estado de apertura
    this.isProfileModalOpen = true;

    // Mostrar el modal inmediatamente con los datos locales mientras carga
    this.populateProfileFields(currentUser);
    modal.classList.add('active');

    try {
      // Fetch rápido a la base de datos Supabase
      const freshUser = await window.BulaPayDB.getUserByUsername(currentUser.username, false, true);
      const userObj = freshUser || currentUser;
      if (window.BulaPayDB && typeof window.BulaPayDB.ensureUserReferralCode === 'function' && window.BulaPayDB.getReferralEligibleRoleKey(userObj)) {
        await window.BulaPayDB.ensureUserReferralCode(userObj);
      }
      this.populateProfileFields(userObj);
    } catch (e) {
      console.warn("Fallo al traer datos en tiempo real de Supabase, usando sesión en memoria:", e);
    }
  },

  populateProfileFields(user) {
    const fields = {
      'profile-input-name': user.name || '',
      'profile-input-doc': user.documentNumber || user.cedula || '',
      'profile-input-phone': user.phone || '',
      'profile-input-email': user.email || '',
      'profile-input-role': user.role || ''
    };

    for (const [id, value] of Object.entries(fields)) {
      const el = document.getElementById(id);
      if (el) el.value = value;
    }

    // Mostrar código personal de referido únicamente a Supervisor / Agente Independiente (nunca Agente de Ruta)
    const refBox = document.getElementById('profile-referral-box');
    const refCodeInput = document.getElementById('profile-referral-code');
    const refDiscountEl = document.getElementById('profile-referral-discount');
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

  copyMyReferralCode(inputId) {
    const el = document.getElementById(inputId);
    const code = el ? String(el.value || '').trim() : '';
    if (!code || code.toLowerCase().includes('generando')) return;
    const notifyCopied = () => {
      if (typeof Swal !== 'undefined') {
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: `Código ${code} copiado`,
          showConfirmButton: false,
          timer: 2200,
          background: '#0f172a',
          color: '#ffffff'
        });
      } else {
        alert(`✅ Código de referido copiado: ${code}`);
      }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(code).then(notifyCopied).catch(() => {
        if (el) { el.select(); document.execCommand('copy'); }
        notifyCopied();
      });
    } else {
      if (el) { el.select(); document.execCommand('copy'); }
      notifyCopied();
    }
  },

  async handleUserProfileUpdate(event) {
    if (event) event.preventDefault();

    const currentUser = window.BulaPayDB.getCurrentUser();
    if (!currentUser) return;

    const nameVal = document.getElementById('profile-input-name').value.trim();
    const docVal = document.getElementById('profile-input-doc').value.trim();
    const phoneVal = document.getElementById('profile-input-phone').value.trim();
    const emailVal = document.getElementById('profile-input-email').value.trim();

    if (!nameVal || !docVal || !phoneVal || !emailVal) {
      alert('⚠️ Por favor complete todos los campos obligatorios.');
      return;
    }

    try {
      const updatedData = {
        name: nameVal,
        documentNumber: docVal,
        phone: phoneVal,
        email: emailVal
      };

      await window.BulaPayDB.updateUserProfile(currentUser.username, updatedData);
      
      // Construir el objeto de usuario actualizado para la sesión
      const updatedUser = {
        ...currentUser,
        ...updatedData
      };

      // Guardar en la sesión local
      window.BulaPayDB.setCurrentUser(updatedUser);

      // Sincronizar UI
      this.updateNavBar(updatedUser);

      // Sincronizar Supervisor Dashboard reactivamente si está activo
      if (window.location.hash === '#supervisor' && window.supervisorModule && typeof window.supervisorModule.renderDashboard === 'function') {
        await window.supervisorModule.renderDashboard();
      }

      // Sincronizar Agente Dashboard reactivamente si está activo
      if (window.location.hash === '#agent' && window.agentModule && typeof window.agentModule.updateAgentHeader === 'function') {
        await window.agentModule.updateAgentHeader();
      }

      alert('✔ Datos actualizados correctamente.');
      this.closeUserProfileModal();
    } catch (e) {
      console.error("Error al guardar cambios de perfil:", e);
      alert('❌ Error al actualizar los datos en el servidor.');
    }
  },

  closeUserProfileModal() {
    const modal = document.getElementById('modal-user-profile');
    if (modal) {
      modal.classList.remove('active');
      this.isProfileModalOpen = false;
    }
  },

  openSupportModal() {
    if (typeof window.abrirModalSoporteDirecto === 'function') {
      window.abrirModalSoporteDirecto();
    }
  },

  closeSupportModal() {
    const modals = document.querySelectorAll('#modal-login-support');
    modals.forEach(modal => {
      modal.style.setProperty('display', 'none', 'important');
      modal.classList.remove('active', 'show');
    });
  },

  async handleSupportSubmit(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const nomInp = document.getElementById('sop_nombre') || document.getElementById('support-name');
    const cedInp = document.getElementById('sop_cedula') || document.getElementById('support-doc');
    const rolInp = document.getElementById('sop_rol') || document.getElementById('support-role');
    const waInp = document.getElementById('sop_whatsapp') || document.getElementById('support-phone');
    const catInp = document.getElementById('sop_categoria');
    const msgInp = document.getElementById('sop_mensaje') || document.getElementById('support-message');
    const fileInp = document.getElementById('sop_archivo');

    const nom = nomInp ? nomInp.value.trim() : '';
    const ced = cedInp ? cedInp.value.trim() : '';
    const rol = rolInp ? rolInp.value : 'Otro';
    const wa = waInp ? waInp.value.trim() : '';
    const cat = catInp ? catInp.value : 'hablar_asesor';
    const msg = msgInp ? msgInp.value.trim() : '';

    if (!nom || !wa || !msg) {
      alert('⚠️ Por favor completa tu Nombre, WhatsApp y la Inquietud / Mensaje de soporte.');
      return;
    }

    if (!window.BulaPayDB || typeof window.BulaPayDB.createSupportTicket !== 'function') {
      alert('❌ Error: El servicio de base de datos Supabase (BulaPayDB) no está disponible. Recarga la página e intenta nuevamente.');
      return;
    }

    try {
      let attachmentData = null;
      if (fileInp && fileInp.files && fileInp.files.length > 0 && fileInp.files[0]) {
        const file = fileInp.files[0];
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('No se pudo leer el archivo adjunto seleccionado.'));
          reader.readAsDataURL(file);
        });
        attachmentData = {
          name: file.name || 'archivo',
          type: file.type || '',
          size: file.size || 0,
          data: base64
        };
      }

      await window.BulaPayDB.createSupportTicket({
        name: nom,
        documentNumber: ced,
        role: rol,
        whatsapp: wa,
        category: cat,
        message: msg,
        attachment: attachmentData
      });

      window.dispatchEvent(new CustomEvent('credi_support_updated'));
      if (window.superadminModule && typeof window.superadminModule.loadSupportTickets === 'function') {
        window.superadminModule.loadSupportTickets();
      }

      alert('✅ ¡Mensaje de soporte enviado exitosamente! El equipo de administración revisará tu inquietud en breve.');
      this.closeSupportModal();
      if (msgInp) msgInp.value = '';
      if (fileInp) fileInp.value = '';
    } catch (err) {
      console.error('❌ Fallo guardando ticket de soporte en Supabase:', err);
      const errMsg = (err && err.message) ? err.message : String(err || 'Error desconocido al conectar con Supabase.');
      alert(`❌ No se pudo enviar tu mensaje de soporte.\n\nDetalle del error: ${errMsg}`);
    }
  },

  clearLoginErrors() {
    const errorContainers = document.querySelectorAll('.login-error-container');
    errorContainers.forEach(container => {
      container.style.display = 'none';
      container.innerHTML = '';
    });
  },

  async showSuspensionError(formElement, user) {
    if (!formElement) return;

    let container = formElement.querySelector('.login-error-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'login-error-container';
      const submitBtn = formElement.querySelector('button[type="submit"]');
      if (submitBtn) {
        formElement.insertBefore(container, submitBtn);
      } else {
        formElement.appendChild(container);
      }
    }

    container.style.cssText = 'display: block; margin-top: 1rem; margin-bottom: 0.5rem; text-align: center; animation: fadeIn 0.3s ease;';
    container.innerHTML = `
      <div style="background: rgba(239, 68, 68, 0.12); border: 1.5px solid #ef4444; border-radius: 12px; padding: 1.1rem; box-shadow: 0 4px 15px rgba(239, 68, 68, 0.2);">
        <div style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; color: #ef4444; font-weight: 800; font-size: 0.95rem; margin-bottom: 0.4rem;">
          <span style="font-size: 1.2rem;">⛔</span> ACCESO DENEGADO POR IMPAGO / MORA
        </div>
        <p style="color: #f87171; font-size: 0.85rem; margin: 0 0 0.9rem 0; line-height: 1.45; font-weight: 600;">
          Estimado usuario, su cuenta ha sido suspendida temporalmente por mora en la suscripción. El acceso ha sido denegado hasta regularizar el pago.
        </p>
        <button type="button" onclick="if(window.authModule && typeof window.authModule.openSupportModal === 'function'){ window.authModule.openSupportModal(event); } else if(typeof window.abrirContactoMailto === 'function'){ window.abrirContactoMailto(event); }" style="display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; padding: 0.7rem 1rem; background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); color: #ffffff; font-weight: 800; font-size: 0.9rem; border: none; border-radius: 8px; cursor: pointer; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.35); box-sizing: border-box; transition: transform 0.15s ease;">
          💬 Contáctanos
        </button>
      </div>
    `;
  },

  // =========================================================================
  // RECUPERACIÓN NATIVA DE CONTRASEÑA (#auth: SUPERVISOR / AGENTE INDEPENDIENTE)
  // =========================================================================
  _recoveryMaxAttempts: 3,
  _recoveryVerifiedUser: null,
  _recoveryLastReason: 'Recuperación de contraseña bloqueada',
  _recoveryLastCedula: '',
  _recoveryLastPhone: '',

  _normDocForRecovery(val) {
    const raw = String(val || '').trim();
    const digits = raw.replace(/\D/g, '');
    return digits || raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  },

  _normEmailForRecovery(val) {
    return String(val || '').trim().toLowerCase();
  },

  _normPhoneDigits(val) {
    return String(val || '').replace(/\D/g, '');
  },

  _phonesMatchForRecovery(storedPhone, inputPhone) {
    const a = this._normPhoneDigits(storedPhone);
    const b = this._normPhoneDigits(inputPhone);
    if (!a || !b || a.length < 7 || b.length < 7) return false;
    if (a === b) return true;
    const aLast10 = a.length >= 10 ? a.slice(-10) : a;
    const bLast10 = b.length >= 10 ? b.slice(-10) : b;
    return aLast10 === bLast10;
  },

  _getRecoveryAttempts(docNorm = '') {
    let sessionCount = 0;
    let docCount = 0;
    try {
      sessionCount = parseInt(localStorage.getItem('bulapay_pwd_rec_session_attempts') || '0', 10) || 0;
      if (docNorm) {
        docCount = parseInt(localStorage.getItem(`bulapay_pwd_rec_doc_${docNorm}`) || '0', 10) || 0;
      }
    } catch (e) {}
    return Math.max(sessionCount, docCount);
  },

  _incrementRecoveryAttempts(docNorm = '') {
    let nextSession = 1;
    let nextDoc = 1;
    try {
      const curSession = parseInt(localStorage.getItem('bulapay_pwd_rec_session_attempts') || '0', 10) || 0;
      nextSession = curSession + 1;
      localStorage.setItem('bulapay_pwd_rec_session_attempts', String(nextSession));

      if (docNorm) {
        const curDoc = parseInt(localStorage.getItem(`bulapay_pwd_rec_doc_${docNorm}`) || '0', 10) || 0;
        nextDoc = curDoc + 1;
        localStorage.setItem(`bulapay_pwd_rec_doc_${docNorm}`, String(nextDoc));
      }
    } catch (e) {}
    return Math.max(nextSession, nextDoc);
  },

  _clearRecoveryAttempts(docNorm = '') {
    try {
      localStorage.removeItem('bulapay_pwd_rec_session_attempts');
      if (docNorm) {
        localStorage.removeItem(`bulapay_pwd_rec_doc_${docNorm}`);
      }
    } catch (e) {}
  },

  _setRecoveryAlert(type, message, showContactAdmin = false, contactReason = '') {
    const alertBox = document.getElementById('rec-alert-box');
    const contactWrap = document.getElementById('rec-contact-admin-wrap');

    if (alertBox) {
      if (!message) {
        alertBox.textContent = '';
        alertBox.style.display = 'none';
        alertBox.className = 'pwd-recovery-alert';
      } else {
        alertBox.textContent = message;
        alertBox.className = `pwd-recovery-alert ${type ? `pwd-alert-${type}` : ''}`;
        alertBox.style.display = 'block';
      }
    }

    if (contactWrap) {
      contactWrap.style.display = showContactAdmin ? 'block' : 'none';
    }
    if (contactReason) {
      this._recoveryLastReason = contactReason;
    }
  },

  _setRecoveryVerifyLocked(isLocked) {
    const verifyBtn = document.getElementById('btn-rec-verify');
    if (verifyBtn) {
      verifyBtn.disabled = Boolean(isLocked);
    }
  },

  openPasswordRecoveryModal() {
    const modal = document.getElementById('modal-password-recovery');
    if (!modal) return;

    this._recoveryVerifiedUser = null;
    this._recoveryLastReason = 'Recuperación de contraseña bloqueada';

    const step1 = document.getElementById('form-recovery-step-1');
    const step2 = document.getElementById('form-recovery-step-2');
    const pill1 = document.getElementById('rec-step-pill-1');
    const pill2 = document.getElementById('rec-step-pill-2');
    const subtitle = document.getElementById('pwd-recovery-subtitle');

    if (step1) {
      step1.reset();
      step1.style.display = 'block';
    }
    if (step2) {
      step2.reset();
      step2.style.display = 'none';
    }
    if (pill1) pill1.classList.add('active');
    if (pill2) pill2.classList.remove('active');
    if (subtitle) subtitle.textContent = 'Valida tus 3 datos registrados para restablecer tu acceso.';

    ['rec-new-password', 'rec-confirm-password'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.type = 'password';
    });
    modal.querySelectorAll('.pwd-eye-btn').forEach(btn => { btn.textContent = '👁️'; });

    this._setRecoveryAlert('', '', false);
    this._setRecoveryVerifyLocked(false);

    // Revisar si la sesión del navegador ya superó los 3 intentos permitidos
    const currentAttempts = this._getRecoveryAttempts('');
    if (currentAttempts >= this._recoveryMaxAttempts) {
      this._setRecoveryVerifyLocked(true);
      this._setRecoveryAlert(
        'locked',
        '🔒 Has superado los 3 intentos permitidos. Por seguridad, contacta al administrador para recuperar tu cuenta.',
        true,
        'Recuperación de contraseña bloqueada'
      );
    }

    if (!modal.dataset.backdropBound) {
      modal.dataset.backdropBound = 'true';
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closePasswordRecoveryModal();
      });
    }

    modal.classList.add('active');
  },

  closePasswordRecoveryModal() {
    const modal = document.getElementById('modal-password-recovery');
    if (modal) modal.classList.remove('active');
    this._recoveryVerifiedUser = null;
    ['rec-new-password', 'rec-confirm-password'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        el.type = 'password';
      }
    });
  },

  checkRecoveryLockStateForInput() {
    const docInput = (document.getElementById('rec-input-cedula')?.value || '').trim();
    const docNorm = this._normDocForRecovery(docInput);
    const attempts = this._getRecoveryAttempts(docNorm);

    if (attempts >= this._recoveryMaxAttempts) {
      this._recoveryLastCedula = docInput;
      this._setRecoveryVerifyLocked(true);
      this._setRecoveryAlert(
        'locked',
        '🔒 Has superado los 3 intentos permitidos. Por seguridad, contacta al administrador para recuperar tu cuenta.',
        true,
        'Recuperación de contraseña bloqueada'
      );
    } else {
      this._setRecoveryVerifyLocked(false);
    }
  },

  async handlePasswordRecoveryVerify(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();

    const rawCedula = (document.getElementById('rec-input-cedula')?.value || '').trim();
    const rawEmail = (document.getElementById('rec-input-email')?.value || '').trim();
    const rawPhone = (document.getElementById('rec-input-phone')?.value || '').trim();

    this._recoveryLastCedula = rawCedula;
    this._recoveryLastPhone = rawPhone;

    const docNorm = this._normDocForRecovery(rawCedula);
    const emailNorm = this._normEmailForRecovery(rawEmail);

    // 1. Verificar si ya está bloqueado por 3 intentos fallidos
    const existingAttempts = this._getRecoveryAttempts(docNorm);
    if (existingAttempts >= this._recoveryMaxAttempts) {
      this._setRecoveryVerifyLocked(true);
      this._setRecoveryAlert(
        'locked',
        '🔒 Has superado los 3 intentos permitidos. Por seguridad, contacta al administrador para recuperar tu cuenta.',
        true,
        'Recuperación de contraseña bloqueada'
      );
      return;
    }

    if (!rawCedula || !rawEmail || !rawPhone) {
      this._setRecoveryAlert('warning', '⚠️ Por favor ingresa tu Cédula, Correo Electrónico y Teléfono / WhatsApp registrados.', false);
      return;
    }

    const verifyBtn = document.getElementById('btn-rec-verify');
    const origText = verifyBtn ? verifyBtn.innerHTML : '🔍 Verificar Datos';
    if (verifyBtn) {
      verifyBtn.disabled = true;
      verifyBtn.innerHTML = '⏳ Verificando...';
    }

    let keepLocked = false;
    try {
      const supabase = typeof initSupabase === 'function' ? await initSupabase() : null;
      if (!supabase) {
        throw new Error('No se pudo conectar con Supabase en este momento.');
      }

      // Consultar candidatos desde tabla users en Supabase
      let candidates = [];
      const { data: qData, error: qErr } = await supabase
        .from('users')
        .select('*')
        .or(`documentNumber.eq."${rawCedula}",documentNumber.eq."${docNorm}",documento_firmante.ilike.%${docNorm}%`);

      if (!qErr && Array.isArray(qData) && qData.length > 0) {
        candidates = qData;
      } else {
        // Respaldo de consulta por correo exacto si la cédula tenía formato distinto
        const { data: emailData, error: emailErr } = await supabase
          .from('users')
          .select('*')
          .ilike('email', emailNorm);
        if (!emailErr && Array.isArray(emailData)) {
          candidates = emailData;
        }
      }

      // Triple validación estricta: Cédula + Correo + Teléfono (excluyendo superadmin maestro)
      const matchedUsers = (candidates || []).filter(u => {
        if (!u || !u.username) return false;
        const unameLower = String(u.username).trim().toLowerCase();
        const roleLower = String(u.role || '').trim().toLowerCase();
        if (unameLower === 'admin' || roleLower === 'superadmin' || roleLower === 'superadministrador') {
          return false;
        }

        const storedDocs = [u.documentNumber, u.cedula, u.documento_firmante]
          .filter(Boolean)
          .map(v => this._normDocForRecovery(v));
        const docOk = storedDocs.some(sd => sd && sd === docNorm);

        const storedEmail = this._normEmailForRecovery(u.email || u.correo);
        const emailOk = Boolean(storedEmail && storedEmail === emailNorm);

        const phoneOk = this._phonesMatchForRecovery(u.phone || u.telefono, rawPhone);

        return docOk && emailOk && phoneOk;
      });

      // Si hay más de una cuenta con la misma cédula/correo/teléfono, priorizar la cuenta activa y del portal actual
      const activePortalRole = (localStorage.getItem('crediRole') || '').toLowerCase();
      const isUserPortalMatch = (u) => {
        const r = String(u.role || '').toLowerCase();
        if (activePortalRole === 'independent') return r.includes('independiente');
        if (activePortalRole === 'supervisor') return r.includes('supervisor') || r.includes('administrador') || r.includes('comercio') || r.includes('otros');
        return true;
      };
      const isUserQuickActive = (u) => {
        if (u.bloqueado_por_mora === true || u.bloqueado_por_mora === 'true') return false;
        if (window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function') {
          const di = window.BulaPayDB.getDiasRestantes(u);
          if (di && (di.status === 'suspendido' || di.diasExactos <= 0)) return false;
        }
        return true;
      };

      const matchedUser =
        matchedUsers.find(u => isUserPortalMatch(u) && isUserQuickActive(u)) ||
        matchedUsers.find(u => isUserQuickActive(u)) ||
        matchedUsers.find(u => isUserPortalMatch(u)) ||
        matchedUsers[0] ||
        null;

      if (!matchedUser) {
        const nextAttempts = this._incrementRecoveryAttempts(docNorm);
        const remaining = Math.max(0, this._recoveryMaxAttempts - nextAttempts);

        if (nextAttempts >= this._recoveryMaxAttempts) {
          keepLocked = true;
          this._setRecoveryAlert(
            'locked',
            '🔒 Has superado los 3 intentos permitidos. Por seguridad, contacta al administrador para recuperar tu cuenta.',
            true,
            'Recuperación de contraseña bloqueada'
          );
        } else {
          this._setRecoveryAlert(
            'error',
            `⚠️ Los datos ingresados no coinciden. Te quedan ${remaining} ${remaining === 1 ? 'intento' : 'intentos'}.`,
            false
          );
        }
        return;
      }

      // 2. Validar estado de mora / suscripción vencida con la MISMA regla canónica del Superadmin y Login
      const isSuspended = await this.isUserAccountSuspended(matchedUser);
      const diasInfo = (window.BulaPayDB && typeof window.BulaPayDB.getDiasRestantes === 'function')
        ? window.BulaPayDB.getDiasRestantes(matchedUser)
        : null;
      const isExplicitBlocked = matchedUser.bloqueado_por_mora === true || matchedUser.bloqueado_por_mora === 'true';
      const isVigenciaExpired = diasInfo ? (diasInfo.status === 'suspendido' || diasInfo.diasExactos <= 0) : false;
      const isMoroso = Boolean(isExplicitBlocked || isSuspended || isVigenciaExpired);

      if (isMoroso) {
        this._setRecoveryAlert(
          'mora',
          '⚠️ Cuenta en mora: Tu suscripción está vencida. Ponte al día para recuperar el acceso',
          true,
          'Recuperación de contraseña bloqueada - Cuenta en mora'
        );
        return;
      }

      // 3. Coincidencia válida y cuenta al día -> desbloquear Paso 2
      this._recoveryVerifiedUser = matchedUser;
      this._setRecoveryAlert('', '', false);

      const step1 = document.getElementById('form-recovery-step-1');
      const step2 = document.getElementById('form-recovery-step-2');
      const pill1 = document.getElementById('rec-step-pill-1');
      const pill2 = document.getElementById('rec-step-pill-2');
      const subtitle = document.getElementById('pwd-recovery-subtitle');
      const banner = document.getElementById('rec-verified-user-banner');

      if (step1) step1.style.display = 'none';
      if (step2) step2.style.display = 'block';
      if (pill1) pill1.classList.remove('active');
      if (pill2) pill2.classList.add('active');
      if (subtitle) subtitle.textContent = 'Identidad confirmada. Crea tu nueva contraseña de acceso.';
      if (banner) {
        banner.innerHTML = `✅ Identidad verificada: <strong>${matchedUser.name || matchedUser.username}</strong> <span class="pwd-verified-username">(@${matchedUser.username})</span>`;
      }

      const newPassInput = document.getElementById('rec-new-password');
      if (newPassInput) newPassInput.focus();
    } catch (err) {
      console.error('Error en validación de recuperación de contraseña:', err);
      this._setRecoveryAlert('error', `❌ Error al verificar los datos: ${err && err.message ? err.message : 'Intenta nuevamente.'}`, false);
    } finally {
      if (verifyBtn) {
        verifyBtn.innerHTML = origText;
        verifyBtn.disabled = keepLocked;
      }
    }
  },

  toggleRecoveryPasswordVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    if (btnEl) btnEl.textContent = isHidden ? '🙈' : '👁️';
  },

  async handlePasswordRecoverySave(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    this._setRecoveryAlert('', '', false);

    const verifiedUser = this._recoveryVerifiedUser;
    if (!verifiedUser || !verifiedUser.username) {
      this._setRecoveryAlert('error', '⚠️ La sesión de verificación expiró. Vuelve a validar tus datos.', false);
      return;
    }

    const newPwd = document.getElementById('rec-new-password')?.value || '';
    const confirmPwd = document.getElementById('rec-confirm-password')?.value || '';

    if (newPwd.length < 6) {
      this._setRecoveryAlert('warning', '⚠️ La nueva contraseña debe tener al menos 6 caracteres.', false);
      return;
    }
    if (newPwd !== confirmPwd) {
      this._setRecoveryAlert('error', '⚠️ Las contraseñas no coinciden. Verifica ambos campos.', false);
      return;
    }

    const saveBtn = document.getElementById('btn-rec-save-password');
    const origText = saveBtn ? saveBtn.innerHTML : '💾 Guardar Nueva Contraseña';
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '⏳ Guardando...';
    }

    try {
      const supabase = typeof initSupabase === 'function' ? await initSupabase() : null;
      if (!supabase) {
        throw new Error('No se pudo conectar con Supabase en este momento.');
      }

      const { error: updErr } = await supabase
        .from('users')
        .update({ password: newPwd })
        .eq('username', verifiedUser.username);

      if (updErr) throw updErr;

      // Sincronizar caché local si el usuario estaba almacenado localmente
      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.getUsersFromLocalStorage === 'function' && typeof window.BulaPayDB.saveUsersToLocalStorage === 'function') {
          const localUsers = window.BulaPayDB.getUsersFromLocalStorage();
          const idx = localUsers.findIndex(u => u && String(u.username || '').toLowerCase() === String(verifiedUser.username).toLowerCase());
          if (idx >= 0) {
            localUsers[idx].password = newPwd;
            window.BulaPayDB.saveUsersToLocalStorage(localUsers);
          }
        }
      } catch (eLoc) {}

      // Limpiar contador de intentos fallidos para esta cédula y sesión
      const docNorm = this._normDocForRecovery(verifiedUser.documentNumber || this._recoveryLastCedula);
      this._clearRecoveryAttempts(docNorm);

      const targetUsername = verifiedUser.username;
      this.closePasswordRecoveryModal();

      // Regresar limpio al formulario de login con el usuario listo
      this.switchTab('login');
      const loginUserInput = document.getElementById('login-username');
      const loginPassInput = document.getElementById('login-password');
      if (loginUserInput) loginUserInput.value = targetUsername;
      if (loginPassInput) {
        loginPassInput.value = '';
        loginPassInput.focus();
      }

      if (window.Swal) {
        Swal.fire({
          icon: 'success',
          title: 'Contraseña actualizada',
          text: '✅ Contraseña actualizada exitosamente. Ya puedes iniciar sesión',
          confirmButtonColor: '#10b981'
        });
      } else {
        alert('✅ Contraseña actualizada exitosamente. Ya puedes iniciar sesión');
      }
    } catch (err) {
      console.error('Error al actualizar contraseña recuperada:', err);
      this._setRecoveryAlert('error', `❌ Error al guardar la nueva contraseña: ${err && err.message ? err.message : 'Intenta nuevamente.'}`, false);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = origText;
      }
    }
  },

  contactAdminFromRecovery() {
    const cedulaVal = (document.getElementById('rec-input-cedula')?.value || this._recoveryLastCedula || '').trim();
    const phoneVal = (document.getElementById('rec-input-phone')?.value || this._recoveryLastPhone || '').trim();
    const reasonVal = this._recoveryLastReason || 'Recuperación de contraseña bloqueada';

    this.closePasswordRecoveryModal();

    if (typeof window.abrirContactoMailto === 'function') {
      window.abrirContactoMailto();
    } else if (typeof this.openSupportModal === 'function') {
      this.openSupportModal();
    }

    setTimeout(() => {
      const cedInp = document.getElementById('sop_cedula');
      const waInp = document.getElementById('sop_whatsapp');
      const catInp = document.getElementById('sop_categoria');
      const msgInp = document.getElementById('sop_mensaje');
      const rolInp = document.getElementById('sop_rol');

      if (cedInp && cedulaVal) cedInp.value = cedulaVal;
      if (waInp && phoneVal) waInp.value = phoneVal;
      if (rolInp) {
        const curRole = localStorage.getItem('crediRole');
        rolInp.value = curRole === 'independent' ? 'Agente Independiente' : 'Usuario Supervisor';
      }
      if (catInp) {
        catInp.value = 'hablar_asesor';
        catInp.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (msgInp) {
        msgInp.value = cedulaVal
          ? `${reasonVal} (Cédula: ${cedulaVal})`
          : reasonVal;
      }
    }, 60);
  }
};

window.authModule = authModule;

// Creador e inyector dinámico del Modal de Soporte Directo Nativo
window.ensureSupportModalExists = function() {
  let modal = document.getElementById('modal-login-support');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-login-support';
    modal.style.cssText = 'display: none; position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0, 0, 0, 0.85); backdrop-filter: blur(6px); z-index: 9999999; justify-content: center; align-items: center; padding: 1rem; box-sizing: border-box;';
    modal.innerHTML = `
    <div style="background: #1e293b; border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 16px; padding: 1.5rem; width: 100%; max-width: 440px; box-shadow: 0 20px 40px rgba(0,0,0,0.6); color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; position: relative;">
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.85rem; margin-bottom: 1.25rem;">
        <div style="display: flex; align-items: center; gap: 0.6rem;">
          <span style="font-size: 1.4rem;">💬</span>
          <div>
            <h3 style="margin: 0; font-size: 1.15rem; font-weight: 800; color: #38bdf8;">Mensajería Interna de Soporte BulaPay</h3>
            <p style="margin: 0; font-size: 0.78rem; color: #94a3b8;">Tu mensaje se enviará directamente al panel de administración</p>
          </div>
        </div>
        <button type="button" onclick="if(window.authModule && typeof window.authModule.closeSupportModal === 'function'){ window.authModule.closeSupportModal(); } else { const m = document.getElementById('modal-login-support'); if(m) m.style.display = 'none'; }" style="background: rgba(255,255,255,0.1); border: none; color: #ffffff; font-weight: 800; font-size: 1.1rem; border-radius: 50%; width: 32px; height: 32px; cursor: pointer; display: flex; align-items: center; justify-content: center;">✕</button>
      </div>

      <form id="form-login-support" onsubmit="event.preventDefault(); if(window.authModule && typeof window.authModule.handleSupportSubmit === 'function'){ window.authModule.handleSupportSubmit(event); }">
        <div class="form-group" style="margin-bottom: 0.85rem;">
          <label style="display: block; font-size: 0.78rem; color: #cbd5e1; font-weight: 700; margin-bottom: 0.35rem;">NOMBRE COMPLETO:</label>
          <input type="text" id="sop_nombre" placeholder="Ej. Mario Alberto Pérez" required style="width: 100%; padding: 0.65rem 0.85rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.88rem; outline: none; box-sizing: border-box;">
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.85rem; margin-bottom: 0.85rem;">
          <div class="form-group">
            <label style="display: block; font-size: 0.78rem; color: #cbd5e1; font-weight: 700; margin-bottom: 0.35rem;">ROL O CARGO:</label>
            <select id="sop_rol" required style="width: 100%; padding: 0.65rem 0.85rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.85rem; outline: none; box-sizing: border-box;">
              <option value="Agente de Ruta" selected>Agente de Ruta</option>
              <option value="Agente Independiente">Agente Independiente</option>
              <option value="Usuario Supervisor">Usuario Supervisor</option>
              <option value="Comercio / Cliente">Comercio / Cliente</option>
              <option value="Otro">Otro</option>
            </select>
          </div>

          <div class="form-group">
            <label style="display: block; font-size: 0.78rem; color: #cbd5e1; font-weight: 700; margin-bottom: 0.35rem;">NÚMERO DE CÉDULA:</label>
            <input type="text" id="sop_cedula" placeholder="Ej. 1098765432" required style="width: 100%; padding: 0.65rem 0.85rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.88rem; outline: none; box-sizing: border-box;">
          </div>
        </div>

        <div class="form-group" style="margin-bottom: 0.85rem;">
          <label style="display: block; font-size: 0.78rem; color: #cbd5e1; font-weight: 700; margin-bottom: 0.35rem;">NÚMERO DE WHATSAPP:</label>
          <input type="tel" id="sop_whatsapp" placeholder="Ej. 3001234567" required style="width: 100%; padding: 0.65rem 0.85rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.88rem; outline: none; box-sizing: border-box;">
        </div>

        <div class="form-group" style="margin-bottom: 1.25rem;">
          <label style="display: block; font-size: 0.78rem; color: #cbd5e1; font-weight: 700; margin-bottom: 0.35rem;">INQUIETUD / MENSAJE DE SOPORTE:</label>
          <textarea id="sop_mensaje" rows="3" placeholder="Describe brevemente el inconveniente..." required style="width: 100%; padding: 0.65rem 0.85rem; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #ffffff; font-size: 0.88rem; outline: none; resize: vertical; box-sizing: border-box; font-family: inherit;"></textarea>
        </div>

        <div style="display: flex; gap: 0.75rem; justify-content: flex-end;">
          <button type="button" onclick="if(window.authModule && typeof window.authModule.closeSupportModal === 'function'){ window.authModule.closeSupportModal(); } else { const m = document.getElementById('modal-login-support'); if(m) m.style.display = 'none'; }" style="padding: 0.65rem 1.1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #cbd5e1; font-weight: 600; border-radius: 8px; cursor: pointer; font-size: 0.85rem;">Cancelar</button>
          <button type="submit" style="padding: 0.65rem 1.25rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%); border: none; color: #ffffff; font-weight: 700; border-radius: 8px; cursor: pointer; font-size: 0.85rem; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3); display: inline-flex; align-items: center; gap: 0.4rem;">
            🚀 Enviar Mensaje
          </button>
        </div>
      </form>
    </div>`;
    document.body.appendChild(modal);
  }
  return modal;
};

window.openSupportModal = function(e) {
  if (typeof window.abrirContactoMailto === 'function') {
    window.abrirContactoMailto(e);
  }
};

window.openSupportModalDirect = function(e) {
  if (typeof window.abrirContactoMailto === 'function') {
    window.abrirContactoMailto(e);
  }
};
