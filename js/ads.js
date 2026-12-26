// Módulo Interceptor de Anuncios y Publicidad BulaPay (bulapay-v337)

const adsModule = {
  isShowing: false,
  pendingCallback: null,
  currentAd: null,

  // Obtener fecha actual local en formato ISO YYYY-MM-DD
  getTodayString() {
    try {
      const today = new Date();
      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const day = String(today.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    } catch(e) {
      return '';
    }
  },

  // Helper para evaluación booleana estricta y segura
  isTrue(val) {
    if (val === undefined || val === null) return false;
    if (val === false || val === 'false' || val === 0 || val === '0') return false;
    return true;
  },

  // Evaluar en tiempo real si un anuncio está expirado combinando fecha_fin y hora_fin vs Date actual
  isAdExpired(ad) {
    if (!ad) return false;
    const endDateStr = ad.fecha_fin || ad.end_date;
    if (!endDateStr || endDateStr === 'N/A' || endDateStr === 'undefined') return false;

    try {
      const cleanEnd = String(endDateStr).split('T')[0].trim();
      if (!cleanEnd) return false;

      const dateParts = cleanEnd.split('-').map(Number);
      if (dateParts.length !== 3 || dateParts.some(isNaN)) return false;

      const year = dateParts[0];
      const month = dateParts[1] - 1; // Month 0-indexed en JavaScript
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
      console.warn("Excepción comprobando expiración de anuncio:", e);
      return false;
    }
  },

  // Evaluar si una fecha cae dentro del rango (comprobando fecha_inicio y fecha_fin estricta)
  isDateInRange(todayStr, startDateStr, endDateStr, startTimeStr = '00:00', endTimeStr = '23:59') {
    if (!todayStr) return true;
    try {
      const cleanToday = String(todayStr).split('T')[0].trim();

      // 1. REGLA ESTRICTA DE FECHA DE FIN (Expiración en tiempo real):
      if (endDateStr) {
        const adObj = { fecha_fin: endDateStr, hora_fin: endTimeStr };
        if (this.isAdExpired(adObj)) {
          return false;
        }
      }

      // 2. REGLA DE FECHA DE INICIO:
      if (startDateStr) {
        const cleanStart = String(startDateStr).split('T')[0].trim();
        if (cleanStart) {
          const dateToday = new Date(cleanToday).getTime();
          const dateStart = new Date(cleanStart).getTime();
          if (!isNaN(dateToday) && !isNaN(dateStart)) {
            // Descartar si la fecha de inicio es más de 24h en el futuro
            if (dateStart - dateToday > 86400000) {
              return false;
            }
          }
        }
      }

      return true;
    } catch(e) {
      return true;
    }
  },

  // Helper para evaluación de franja horaria HH:MM
  isTimeInRange(currentTimeStr, startTimeStr, endTimeStr) {
    if (!startTimeStr || !endTimeStr) return true;
    try {
      const toMinutes = (tStr) => {
        if (!tStr || typeof tStr !== 'string') return 0;
        const parts = tStr.trim().split(':').map(Number);
        return (parts[0] || 0) * 60 + (parts[1] || 0);
      };
      const cur = toMinutes(currentTimeStr);
      const start = toMinutes(startTimeStr);
      const end = toMinutes(endTimeStr);

      if (start <= end) {
        return cur >= start && cur <= end;
      } else {
        return cur >= start || cur <= end;
      }
    } catch(e) {
      return true;
    }
  },

  // Helper para detectar si la URL o base64 corresponde a un video
  isVideoUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const cleanUrl = url.trim().toLowerCase();
    
    // 1. Data URI de video
    if (cleanUrl.startsWith('data:video/')) return true;

    // 2. Extensiones de archivo de video conocidas
    const videoExtensions = ['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.ogg', '.3gp', '.mkv'];
    if (videoExtensions.some(ext => cleanUrl.includes(ext))) return true;

    // 3. Tipos MIME o parametros URL
    if (cleanUrl.includes('video/') || cleanUrl.includes('type=video') || cleanUrl.includes('format=mp4')) return true;

    return false;
  },

  // Método principal para evaluar e interceptar navegación o acciones del usuario
  async checkAndShowAd(triggerType, onCompleteCallback) {
    let callbackExecuted = false;
    const safeCallback = () => {
      if (!callbackExecuted && typeof onCompleteCallback === 'function') {
        callbackExecuted = true;
        try {
          onCompleteCallback();
        } catch(errCb) {
          console.warn("Error ejecutando callback tras anuncio:", errCb);
        }
      }
    };

    try {
      if (typeof window.BulaPayDB === 'undefined' || typeof window.BulaPayDB.getAnnouncements !== 'function') {
        console.warn("⚠️ [BulaPay Anuncios] BulaPayDB.getAnnouncements no está disponible.");
        safeCallback();
        return;
      }

      const allAds = await window.BulaPayDB.getAnnouncements();
      const todayStr = this.getTodayString();

      console.log(`📢 [BulaPay Anuncios bulapay-v356] Evaluando evento: "${triggerType}". Fecha actual local: "${todayStr}". Total anuncios en sistema:`, (allAds || []).length);

      const now = new Date();
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${currentHours}:${currentMinutes}`;

      // Filtrar anuncios activos con lógica permisiva para renderizado inmediato en PWA
      let matchingAds = (allAds || []).filter((ad, idx) => {
        if (!ad) return false;
        
        const isActive = ad.active !== false && ad.active !== 'false' && ad.active !== 0 && ad.active !== '0';
        if (!isActive) return false;

        // Descartar inmediatamente si el anuncio expiró en tiempo real por fecha_fin + hora_fin
        if (this.isAdExpired(ad)) {
          console.log(`⏰ [Anuncio #${idx + 1} - ${ad.id}] Expiró en tiempo real (Fin: ${ad.fecha_fin || ad.end_date} ${ad.hora_fin || ad.end_time}). Excluido.`);
          return false;
        }

        const startDate = String(ad.fecha_inicio || ad.start_date || '').split('T')[0].trim();
        const endDate = String(ad.fecha_fin || ad.end_date || '').split('T')[0].trim();
        const startTime = String(ad.hora_inicio || ad.start_time || '00:00').trim();
        const endTime = String(ad.hora_fin || ad.end_time || '23:59').trim();

        const inRange = this.isDateInRange(todayStr, startDate, endDate, startTime, endTime);
        const inTimeRange = this.isTimeInRange(currentTimeStr, startTime, endTime);

        const hasNavConfig = ad.detonante_general !== undefined || ad.trigger_navigation !== undefined;
        const hasClientConfig = ad.detonante_cliente !== undefined || ad.trigger_client_search !== undefined;

        let isNavTrigger = this.isTrue(ad.detonante_general) || this.isTrue(ad.trigger_navigation);
        let isClientTrigger = this.isTrue(ad.detonante_cliente) || this.isTrue(ad.trigger_client_search);

        if ((!isNavTrigger && !isClientTrigger) || (!hasNavConfig && !hasClientConfig)) {
          isNavTrigger = true;
          isClientTrigger = true;
        }

        let triggerMatch = true;
        if (triggerType === 'navigation') triggerMatch = isNavTrigger;
        if (triggerType === 'client_search') triggerMatch = isClientTrigger;

        const passes = isActive && inRange && inTimeRange && triggerMatch;

        console.log(`🔎 [Anuncio #${idx + 1} - ${ad.id}] Categoría: "${ad.categoria || ad.category}", Activo: ${isActive}, Fechas: [${startDate} a ${endDate}], En Franja: ${inTimeRange}, Match Trigger: ${triggerMatch} ==> RESULTADO: ${passes ? '✅ ACEPTADO' : '❌ DESCARTADO'}`);

        return passes;
      });

      // Fallback de seguridad: Si no hubo coincidencia por franja/detonante, tomar cualquier anuncio activo QUE NO HAYA VENCIDO
      if (!matchingAds || matchingAds.length === 0) {
        const activeFallback = (allAds || []).filter(a => {
          if (!a) return false;
          const isActive = a.active !== false && a.active !== 'false' && a.active !== 0 && a.active !== '0';
          const isExpired = this.isAdExpired(a);
          return isActive && !isExpired;
        });
        if (activeFallback.length > 0) {
          console.log(`💡 [BulaPay Anuncios] Tomando anuncio activo y no vencido mediante fallback PWA.`);
          matchingAds = activeFallback;
        } else {
          console.log(`ℹ️ [BulaPay Anuncios] No hay anuncios activos y vigentes en el sistema.`);
          safeCallback();
          return;
        }
      }

      // Ordenar anuncios por fecha de creación descendente (los más recientes primero)
      matchingAds.sort((a, b) => {
        const timeA = new Date(a.created_at || a.fecha_inicio || a.start_date || 0).getTime();
        const timeB = new Date(b.created_at || b.fecha_inicio || b.start_date || 0).getTime();
        if (timeB !== timeA) return timeB - timeA;
        return String(b.id || '').localeCompare(String(a.id || ''));
      });

      // LÓGICA DE ROTACIÓN SECUENCIAL CON PRIORIDAD A NUEVOS ANUNCIOS
      const videoAds = matchingAds.filter(a => this.isVideoUrl(a.multimedia_url || a.media_url || a.imagen || a.image));
      const imageAds = matchingAds.filter(a => !this.isVideoUrl(a.multimedia_url || a.media_url || a.imagen || a.image));

      let lastInfo = {};
      try {
        const rawLast = localStorage.getItem('credi_last_ad_info');
        if (rawLast) lastInfo = JSON.parse(rawLast);
      } catch(e) {}

      const lastType = lastInfo.type; // 'video' | 'image'
      const lastId = lastInfo.id;
      const lastIndex = parseInt(lastInfo.index ?? -1, 10);

      let selectedAd = null;

      // Alternancia estricta si existen ambos tipos
      if (lastType === 'image' && videoAds.length > 0) {
        selectedAd = videoAds.find(a => a.id !== lastId) || videoAds[0];
      } else if (lastType === 'video' && imageAds.length > 0) {
        selectedAd = imageAds.find(a => a.id !== lastId) || imageAds[0];
      }

      // Rotación secuencial asegurando prioridad al anuncio recién creado (matchingAds[0]) si no fue mostrado recientemente
      if (!selectedAd) {
        if (matchingAds[0] && matchingAds[0].id !== lastId) {
          selectedAd = matchingAds[0];
        } else {
          let nextIndex = (lastIndex + 1) % matchingAds.length;
          if (matchingAds.length > 1 && matchingAds[nextIndex].id === lastId) {
            nextIndex = (nextIndex + 1) % matchingAds.length;
          }
          selectedAd = matchingAds[nextIndex] || matchingAds[0];
        }
      }

      if (!selectedAd) {
        selectedAd = matchingAds[0];
      }

      // Guardar el anuncio seleccionado para la próxima rotación
      const isSelectedVid = this.isVideoUrl(selectedAd.multimedia_url || selectedAd.media_url || selectedAd.imagen || selectedAd.image);
      const newIndex = matchingAds.findIndex(a => a.id === selectedAd.id);
      try {
        localStorage.setItem('credi_last_ad_info', JSON.stringify({
          id: selectedAd.id,
          type: isSelectedVid ? 'video' : 'image',
          index: newIndex >= 0 ? newIndex : 0,
          timestamp: Date.now()
        }));
      } catch(e) {}

      console.log(`🎯 [BulaPay Anuncios bulapay-v356] ¡Anuncio seleccionado para mostrar en PWA (${isSelectedVid ? 'VIDEO' : 'IMAGEN'})!`, selectedAd);

      this.displayAdModal(selectedAd, safeCallback);

    } catch (e) {
      console.error("❌ Excepción en verificación de anuncios:", e);
      safeCallback();
    }
  },

  displayAdModal(ad, callback) {
    try {
      this.pendingCallback = callback;
      this.isShowing = true;
      this.currentAd = ad;

      // Incrementar impresiones dinámicamente en Supabase/Local DB
      if (ad && ad.id && window.BulaPayDB && typeof window.BulaPayDB.incrementAdImpression === 'function') {
        window.BulaPayDB.incrementAdImpression(ad.id);
      }

      const modal = document.getElementById('pwa-ad-modal');
      if (!modal) {
        console.warn("⚠️ [BulaPay Anuncios] Elemento #pwa-ad-modal no existe en el DOM.");
        if (typeof callback === 'function') callback();
        return;
      }

      // Re-anexar a <body> para asegurar que no quede atrapado en ningún contenedor con overflow
      if (modal.parentNode !== document.body) {
        document.body.appendChild(modal);
      }

      console.log("🚀 [BulaPay Anuncios bulapay-v337] Inyectando datos y mostrando #pwa-ad-modal en pantalla...");

      const badgeEl = document.getElementById('pwa-ad-badge');
      const categoryEl = document.getElementById('pwa-ad-category');
      const descEl = document.getElementById('pwa-ad-desc');
      const mediaContainer = document.getElementById('pwa-ad-media-container');
      const continueBtn = document.getElementById('pwa-ad-btn-continue');

      // Categoría badge
      const cat = (ad && (ad.categoria || ad.category)) || 'Comercial';
      if (categoryEl) categoryEl.textContent = cat;

      let badgeColor = 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)';
      if (cat === 'Institucional') badgeColor = 'linear-gradient(135deg, #10b981 0%, #047857 100%)';
      if (cat === 'Promoción') badgeColor = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)';

      if (badgeEl && badgeEl.style) {
        badgeEl.style.background = badgeColor;
      }

      // Descripción, título o mensaje del anuncio (tolerante a esquema Supabase: mensaje, message, descripcion, title, etc.)
      const descText = (ad && (
        ad.mensaje || 
        ad.message || 
        ad.descripcion || 
        ad.title_description || 
        ad.description || 
        ad.titulo || 
        ad.title
      )) || '';

      if (descEl) {
        descEl.textContent = descText.trim();
      }

      // Multimedia: renderizado dinámico de <video> o <img> (tolerante a esquema Supabase: multimedia_url, media_url, imagen, image)
      const mediaUrl = (ad && (ad.multimedia_url || ad.media_url || ad.imagen || ad.image)) || '';
      const isVideo = mediaUrl && typeof mediaUrl === 'string' && this.isVideoUrl(mediaUrl);

      // ELIMINACIÓN TOTAL DE LA "X" EN ANUNCIOS DE VIDEO (REQUISITO CRÍTICO UI/UX MÓVIL)
      const closeBtn = modal.querySelector('.pwa-ad-close-btn');
      if (closeBtn) {
        if (isVideo) {
          closeBtn.style.setProperty('display', 'none', 'important');
        } else {
          closeBtn.style.setProperty('display', 'flex', 'important');
        }
      }

      // BLOQUEO INICIAL DEL BOTÓN CONTINUAR EN VIDEOS
      if (isVideo && continueBtn) {
        continueBtn.disabled = true;
        continueBtn.style.opacity = '0.5';
        continueBtn.style.pointerEvents = 'none';
        continueBtn.style.cursor = 'not-allowed';
        continueBtn.innerHTML = '⏳ Viendo Video... ➔';
      } else if (continueBtn) {
        continueBtn.disabled = false;
        continueBtn.style.opacity = '1';
        continueBtn.style.pointerEvents = 'auto';
        continueBtn.style.cursor = 'pointer';
        continueBtn.innerHTML = 'Continuar ➔';
      }

      if (mediaContainer) {
        // CORRECCIÓN RENDERIZADO: Limpieza absoluta inicial para garantizar UNA ÚNICA miniatura/imagen por anuncio
        mediaContainer.innerHTML = '';
        const cleanMediaUrl = typeof mediaUrl === 'string' ? mediaUrl.trim() : '';

        if (cleanMediaUrl !== '') {
          mediaContainer.style.display = 'flex';
          if (isVideo) {
            console.log("🎬 [BulaPay Anuncios bulapay-v355] Detectado archivo de video. Renderizando <video> único:", cleanMediaUrl.substring(0, 60));
            mediaContainer.innerHTML = `
              <video 
                id="pwa-ad-video" 
                class="pwa-ad-modal-video" 
                controls 
                autoplay 
                muted 
                playsinline 
                style="width: 100%; height: 100%; max-height: 80vh; object-fit: contain; border: none; background: transparent; display: block;">
                <source src="${cleanMediaUrl}">
                Tu navegador no soporta la reproducción de video.
              </video>
            `;

            // Escuchar finalización del video (100% de reproducción) para desbloquear botón "Continuar"
            setTimeout(() => {
              const videoEl = document.getElementById('pwa-ad-video');
              if (videoEl) {
                const unlockContinueBtn = () => {
                  if (continueBtn) {
                    continueBtn.disabled = false;
                    continueBtn.style.opacity = '1';
                    continueBtn.style.pointerEvents = 'auto';
                    continueBtn.style.cursor = 'pointer';
                    continueBtn.innerHTML = 'Continuar ➔';
                    console.log("✅ [BulaPay Anuncios bulapay-v355] Video finalizado (ended/60s). Botón 'Continuar' desbloqueado.");
                  }
                };

                // 1. Evento ended al llegar al 100%
                videoEl.addEventListener('ended', unlockContinueBtn);

                // 2. Evento timeupdate para restringir máximo a 60 segundos
                videoEl.addEventListener('timeupdate', () => {
                  if (videoEl.currentTime >= 60) {
                    videoEl.pause();
                    unlockContinueBtn();
                  }
                });

                // Fallback de seguridad en 60s
                setTimeout(() => {
                  if (continueBtn && continueBtn.disabled) {
                    unlockContinueBtn();
                  }
                }, 60000);
              }
            }, 100);

          } else {
            console.log("🖼️ [BulaPay Anuncios bulapay-v355] Detectada imagen. Renderizando <img> única:", cleanMediaUrl.substring(0, 60));
            mediaContainer.innerHTML = `
              <img 
                id="pwa-ad-image" 
                class="pwa-ad-modal-image" 
                src="${cleanMediaUrl}" 
                alt="Anuncio Publicitario" 
                style="width: 100%; height: 100%; max-height: 80vh; object-fit: contain; border: none; background: transparent; display: block;">
            `;
          }

          // REQUISITO: Renderizado completo del mensaje/texto del anuncio junto a la imagen
          if (descEl) {
            if (isVideo) {
              descEl.style.display = 'none';
            } else if (descText && descText.trim() !== '') {
              descEl.textContent = descText.trim();
              descEl.style.display = 'block';
            } else {
              descEl.style.display = 'none';
            }
          }
        } else {
          mediaContainer.style.display = 'none';
          mediaContainer.innerHTML = '';
          if (descEl) {
            if (descText && descText.trim() !== '') {
              descEl.textContent = descText.trim();
              descEl.style.display = 'block';
            } else {
              descEl.style.display = 'none';
            }
          }
        }
      }

      // Mostrar modal en primer plano forzando inline cssText absoluto
      modal.style.cssText = 'display: flex !important; z-index: 1000000 !important; opacity: 1 !important; visibility: visible !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; top: 0 !important; left: 0 !important; background: rgba(11, 19, 43, 0.92) !important; align-items: center !important; justify-content: center !important;';
      modal.classList.add('active');

      console.log("✅ [BulaPay Anuncios bulapay-v337] Modal publicitario visible en pantalla.");

    } catch (e) {
      console.error("❌ Error mostrando modal de anuncio:", e);
      if (typeof callback === 'function') callback();
    }
  },

  closeAdModal() {
    try {
      // Incrementar clics / interacciones al cerrar o continuar
      if (this.currentAd && this.currentAd.id && window.BulaPayDB && typeof window.BulaPayDB.incrementAdClick === 'function') {
        window.BulaPayDB.incrementAdClick(this.currentAd.id);
      }

      const modal = document.getElementById('pwa-ad-modal');
      if (modal) {
        modal.classList.remove('active');
        if (modal.style) {
          modal.style.setProperty('display', 'none', 'important');
        }

        const videoEl = modal.querySelector('video');
        if (videoEl) {
          try {
            if (typeof videoEl.pause === 'function') videoEl.pause();
            videoEl.src = '';
            videoEl.load();
          } catch(eVid) {}
        }
      }
    } catch(e) {
      console.warn("Error cerrando modal de anuncio:", e);
    }

    this.isShowing = false;
    this.currentAd = null;
    if (typeof this.pendingCallback === 'function') {
      const cb = this.pendingCallback;
      this.pendingCallback = null;
      try { cb(); } catch(e) {}
    }
  },

  setupRealtimeNotificaciones() {
    if (this._realtimeSubscribed) return;
    this._realtimeSubscribed = true;
    setTimeout(async () => {
      try {
        if (window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
          const supabase = await window.BulaPayDB.initSupabase();
          if (supabase && typeof supabase.channel === 'function') {
            supabase.channel('public:bulapay_notificaciones')
              .on('postgres_changes', { event: '*', schema: 'public', table: 'bulapay_notificaciones' }, async (payload) => {
                const catNew = payload && payload.new ? String(payload.new.categoria || '').toUpperCase() : '';
                const catOld = payload && payload.old ? String(payload.old.categoria || '').toUpperCase() : '';
                if (catNew === 'SOPORTE_TICKET' || catOld === 'SOPORTE_TICKET') return;
                console.log('⚡ [Supabase Realtime bulapay-v350] Cambio detectado en bulapay_notificaciones:', payload);
                await this.updateComunicadosBadge();
                const modal = document.getElementById('modal-pwa-comunicados');
                if (modal && (modal.style.display === 'flex' || modal.classList.contains('active'))) {
                  this.openComunicadosModal();
                }
              })
              .subscribe();
            console.log('📡 [Supabase Realtime bulapay-v350] Canal de notificaciones activado con éxito.');
          }
        }
      } catch(e) {
        console.warn("⚠️ Error suscribiendo a Supabase Realtime:", e);
      }
    }, 500);
  },

  _getAuthenticatedUserKey() {
    try {
      const hash = String((window.location && window.location.hash) || '').toLowerCase();
      if (hash.startsWith('#agent-login') || hash.startsWith('#auth')) {
        return null;
      }
      const curUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
        ? window.BulaPayDB.getCurrentUser()
        : null;
      if (curUser && (curUser.username || curUser.documentNumber || curUser.id)) {
        return String(curUser.username || curUser.documentNumber || curUser.id).trim().toLowerCase();
      }
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('credi_superadmin_active') === 'true') {
        if (hash === '#superadmin' || hash.startsWith('#superadmin/')) {
          return 'superadmin';
        }
      }
    } catch (e) {}
    return null;
  },

  _getReadNotifStorageKey(userKey) {
    return userKey ? `credi_read_notif_ids_${userKey}` : 'credi_read_notif_ids';
  },

  async updateComunicadosBadge() {
    const btnList = document.querySelectorAll('.btn-comunicados-nav, #btn-pwa-comunicados');
    const badgeList = document.querySelectorAll('.comunicados-badge, #pwa-comunicados-count');
    const authUserKey = this._getAuthenticatedUserKey();

    if (!authUserKey) {
      btnList.forEach(btn => {
        btn.classList.remove('has-unread');
        btn.style.display = 'none';
      });
      badgeList.forEach(badgeEl => {
        badgeEl.textContent = '0';
        badgeEl.style.display = 'none';
      });
      return;
    }

    btnList.forEach(btn => {
      btn.style.display = 'inline-flex';
    });
    this.setupRealtimeNotificaciones();

    try {
      const notifs = (window.BulaPayDB && typeof window.BulaPayDB.getNotificaciones === 'function')
        ? await window.BulaPayDB.getNotificaciones()
        : [];

      let readIds = new Set();
      try {
        const rawRead = localStorage.getItem(this._getReadNotifStorageKey(authUserKey));
        if (rawRead) readIds = new Set(JSON.parse(rawRead));
      } catch(e) {}

      // Excluir el de bienvenida limpio para no marcar badge falso si no hay notificaciones reales
      const unreadList = (notifs || []).filter(n => n && n.id && n.id !== 'notif_welcome_clean' && !readIds.has(String(n.id)));
      const count = unreadList.length;

      btnList.forEach(btn => {
        if (count > 0) {
          btn.classList.add('has-unread');
        } else {
          btn.classList.remove('has-unread');
        }
      });

      badgeList.forEach(badgeEl => {
        if (count > 0) {
          badgeEl.textContent = count > 99 ? '99+' : String(count);
          badgeEl.style.display = 'inline-flex';
        } else {
          badgeEl.textContent = '0';
          badgeEl.style.display = 'none';
        }
      });
    } catch(e) {
      console.warn("Error actualizando badge de comunicados:", e);
    }
  },

  _escapeComunicadoHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  async openComunicadosModal() {
    const modal = document.getElementById('modal-pwa-comunicados');
    const content = document.getElementById('modal-pwa-comunicados-content');
    if (!modal) return;

    const authUserKey = this._getAuthenticatedUserKey();
    if (!authUserKey) {
      if (content) {
        content.innerHTML = `
          <div style="text-align: center; padding: 2rem; color: #94a3b8;">
            <span style="font-size: 2rem;">🔒</span>
            <p style="margin-top: 0.5rem; font-weight: 600;">Inicia sesión con tu usuario para ver tus comunicados.</p>
          </div>
        `;
      }
      return;
    }

    if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }

    modal.style.setProperty('display', 'flex', 'important');
    modal.classList.add('active');

    if (content) {
      content.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 1.5rem;">⏳ Cargando comunicados oficiales en tiempo real...</p>';
      try {
        // Purga de llaves obsoletas en local storage para enfoque Cloud-Only
        ['bulapay_comunicados_oficiales', 'bulapay_comunicados_local', 'credi_notificaciones'].forEach(k => localStorage.removeItem(k));

        let notifs = [];
        if (window.BulaPayDB && typeof window.BulaPayDB.getNotificaciones === 'function') {
          notifs = await window.BulaPayDB.getNotificaciones();
        }

        if (Array.isArray(notifs)) {
          // Orden descendente estricto por fecha
          notifs.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
        }

        // Marcar notificaciones como leídas para este usuario al abrir la bandeja
        if (Array.isArray(notifs) && notifs.length > 0) {
          try {
            const readKey = this._getReadNotifStorageKey(authUserKey);
            let readIds = new Set();
            try {
              const rawRead = localStorage.getItem(readKey);
              if (rawRead) readIds = new Set(JSON.parse(rawRead));
            } catch(e) {}
            notifs.forEach(n => { if (n && n.id) readIds.add(String(n.id)); });
            localStorage.setItem(readKey, JSON.stringify(Array.from(readIds)));
          } catch(e) {}
        }

        await this.updateComunicadosBadge();

        if (!notifs || !Array.isArray(notifs) || notifs.length === 0) {
          content.innerHTML = `
            <div style="text-align: center; padding: 2rem; color: #94a3b8;">
              <span style="font-size: 2rem;">📭</span>
              <p style="margin-top: 0.5rem; font-weight: 600;">No hay comunicados disponibles</p>
            </div>
          `;
          return;
        }

        const curUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function') ? window.BulaPayDB.getCurrentUser() : null;
        const curRoleLower = curUser ? String(curUser.role || curUser.rol || '').toLowerCase() : '';
        const isAgentViewer = curRoleLower === 'agente de ruta' || curRoleLower === 'agente_ruta' || curRoleLower === 'agent' || curRoleLower === 'agente' || curRoleLower === 'cobrador';
        const isReferralEligibleViewer = Boolean(
          curUser && !isAgentViewer && (
            (window.BulaPayDB && typeof window.BulaPayDB.getReferralEligibleRoleKey === 'function' && window.BulaPayDB.getReferralEligibleRoleKey(curUser)) ||
            curRoleLower.includes('supervisor') ||
            curRoleLower.includes('independiente') ||
            curRoleLower.includes('administrador')
          )
        );

        this._comunicadosMediaCache = {};
        let html = '<div style="display: flex; flex-direction: column; gap: 0.85rem;">';
        notifs.forEach((n, idx) => {
          const dateStr = n.created_at ? new Date(n.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
          const cat = n.categoria || n.category || 'Institucional';
          const title = n.titulo || n.title || 'Comunicado Oficial';
          const rawMsg = n.mensaje || n.message || n.content || '';
          const rawMediaUrl = String(n.media_url || n.mediaUrl || '').trim();
          const hasValidMedia = rawMediaUrl.startsWith('https://') || rawMediaUrl.startsWith('http://');
          const mediaType = n.media_type === 'video' || /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(rawMediaUrl) ? 'video' : 'image';

          const catUpper = String(cat).toUpperCase();
          const titleUpper = String(title).toUpperCase();
          const tipoMensaje = String(n.tipo_mensaje || n.tipoMensaje || 'alerta').trim().toLowerCase();
          const isOfertaDescuento = tipoMensaje === 'oferta_descuento';
          const isRegistroWelcome = catUpper === 'REGISTRO_BIENVENIDA' || catUpper === 'REFERRAL_BIENVENIDA';

          const isCobroOrRecordatorio = !(isOfertaDescuento && isRegistroWelcome) && (
            catUpper.includes('COBRO PREVENTIVO') ||
            catUpper.includes('COBRO') ||
            catUpper.includes('SUSCRIPCI') ||
            titleUpper.includes('RECORDATORIO DE PAGO') ||
            titleUpper.includes('RECORDATORIO') ||
            titleUpper.includes('ADVERTENCIA PREVENTIVA')
          );

          const isPagoAprobado = catUpper === 'PAGO_APROBADO';

          // Omitir alertas de suscripción en la vista del agente de ruta
          if (isAgentViewer && (isCobroOrRecordatorio || isOfertaDescuento || isRegistroWelcome || isPagoAprobado)) {
            return;
          }

          let badgeColor = 'rgba(59, 130, 246, 0.2)';
          let textColor = '#60a5fa';
          let displayCat = cat;
          if (isPagoAprobado) {
            badgeColor = 'rgba(16, 185, 129, 0.24)';
            textColor = '#34d399';
            displayCat = '✅ Pago Aprobado';
          } else if (isOfertaDescuento && !isCobroOrRecordatorio) {
            badgeColor = 'rgba(245, 158, 11, 0.24)';
            textColor = '#fde68a';
            displayCat = isRegistroWelcome ? '🎁 Oferta de descuento' : cat;
          } else if (isCobroOrRecordatorio) {
            badgeColor = 'rgba(239, 68, 68, 0.2)';
            textColor = '#fca5a5';
          } else if (isRegistroWelcome && tipoMensaje === 'informativo') {
            badgeColor = 'rgba(56, 189, 248, 0.22)';
            textColor = '#7dd3fc';
            displayCat = '📢 Informativo';
          } else if (isRegistroWelcome) {
            badgeColor = 'rgba(16, 185, 129, 0.22)';
            textColor = '#34d399';
            displayCat = '🎉 Bienvenida';
          } else if (cat.includes('Gerencial') || cat.includes('Aviso') || cat.includes('Urgente')) {
            badgeColor = 'rgba(245, 158, 11, 0.2)';
            textColor = '#fbbf24';
          } else if (cat.includes('Institucional')) {
            badgeColor = 'rgba(16, 185, 129, 0.2)';
            textColor = '#34d399';
          }

          let verMediaBtnHtml = '';
          if (hasValidMedia) {
            const cacheKey = 'media_' + idx + '_' + String(n.id || idx).replace(/[^a-zA-Z0-9_-]/g, '');
            this._comunicadosMediaCache[cacheKey] = {
              title,
              mediaUrl: rawMediaUrl,
              mediaType,
              message: rawMsg
            };
            verMediaBtnHtml = `
              <button type="button" onclick="adsModule.openComunicadoMediaModal('${cacheKey}')" style="padding: 0.42rem 0.95rem; font-size: 0.78rem; font-weight: 800; background: linear-gradient(135deg, #0284c7 0%, #2563eb 100%); color: #ffffff; border: none; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem; box-shadow: 0 3px 10px rgba(37, 99, 235, 0.35);" title="Reproducir o ver capacitación dentro de BulaPay">
                ▶ Ver
              </button>
            `;
          }

          const obtenerCodigoBtnHtml = (isOfertaDescuento && isReferralEligibleViewer) ? `
            <button type="button" class="btn-obtener-codigo-oferta" onclick="adsModule.openObtenerCodigoModal()" style="padding: 0.55rem 1.15rem; font-size: 0.84rem; font-weight: 800; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #0f172a; border: none; border-radius: 10px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.45rem; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.42);" title="Obtener tu código personal de descuento">
              🎟️ Obtener código
            </button>
          ` : '';

          const payButtonHtml = isCobroOrRecordatorio ? `
            <button type="button" onclick="if(window.showCuentasRecaudoModal) window.showCuentasRecaudoModal();" style="padding: 0.42rem 0.9rem; font-size: 0.78rem; font-weight: 800; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; border: none; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem; box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3);" title="Ver Cuentas Bancarias de Recaudo">
              💵 Pagar
            </button>
          ` : '';

          const actionFooterHtml = (verMediaBtnHtml || obtenerCodigoBtnHtml || payButtonHtml) ? `
            <div style="margin-top: 0.75rem; padding-top: 0.6rem; border-top: 1px solid rgba(255, 255, 255, 0.08); display: flex; justify-content: ${obtenerCodigoBtnHtml && !verMediaBtnHtml && !payButtonHtml ? 'flex-start' : 'flex-end'}; gap: 0.5rem; flex-wrap: wrap;">
              ${obtenerCodigoBtnHtml}
              ${verMediaBtnHtml}
              ${payButtonHtml}
            </div>
          ` : '';

          html += `
            <div style="background: rgba(15, 23, 42, 0.7); border: 1px solid ${isOfertaDescuento ? 'rgba(245, 158, 11, 0.38)' : 'rgba(255, 255, 255, 0.12)'}; border-radius: 14px; padding: 1rem;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem; flex-wrap: wrap; gap: 0.4rem;">
                <span style="background: ${badgeColor}; color: ${textColor}; font-size: 0.72rem; font-weight: 800; padding: 0.2rem 0.55rem; border-radius: 6px; text-transform: uppercase;">
                  ${this._escapeComunicadoHtml(displayCat)}
                </span>
                <span style="font-size: 0.72rem; color: #94a3b8;">${this._escapeComunicadoHtml(dateStr)}</span>
              </div>
              <h4 style="color: #ffffff; margin: 0 0 0.4rem 0; font-size: 0.95rem; font-weight: 700;">
                ${this._escapeComunicadoHtml(title)}
              </h4>
              <p style="color: #cbd5e1; font-size: 0.85rem; line-height: 1.45; margin: 0; white-space: pre-line;">
                ${this._escapeComunicadoHtml(rawMsg)}
              </p>
              ${actionFooterHtml}
            </div>
          `;
        });
        html += '</div>';
        content.innerHTML = html;

      } catch(e) {
        console.error("Error al renderizar comunicados:", e);
        content.innerHTML = '<p style="color: #ef4444; text-align: center; padding: 1rem;">Error al cargar los comunicados.</p>';
      }
    }
  },

  _ensureComunicadoMediaModal() {
    let modal = document.getElementById('modal-pwa-comunicado-media');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-pwa-comunicado-media';
      modal.className = 'pwa-ad-modal-overlay';
      modal.style.cssText = 'display: none; z-index: 1000010;';
      modal.innerHTML = `
        <div class="pwa-ad-modal-card" style="max-width: 640px; width: 94vw; max-height: 90vh; border-radius: 20px; padding: 1.15rem !important; background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.3); display: flex; flex-direction: column;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.12); padding-bottom: 0.75rem; margin-bottom: 0.85rem; gap: 0.5rem;">
            <h3 id="pwa-comunicado-media-title" style="margin: 0; color: #38bdf8; font-size: 1.05rem; font-weight: 800; line-height: 1.25;">🎓 Capacitación BulaPay</h3>
            <button type="button" onclick="adsModule.closeComunicadoMediaModal()" aria-label="Cerrar reproductor" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #ffffff; width: 32px; height: 32px; border-radius: 50%; font-size: 1rem; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">✕</button>
          </div>
          <div id="pwa-comunicado-media-stage" style="width: 100%; max-height: 62vh; background: #020617; border-radius: 12px; display: flex; justify-content: center; align-items: center; overflow: hidden;"></div>
          <p id="pwa-comunicado-media-desc" style="color: #cbd5e1; font-size: 0.84rem; line-height: 1.4; margin: 0.8rem 0 0 0; max-height: 14vh; overflow-y: auto; white-space: pre-line;"></p>
          <div style="margin-top: 0.9rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.75rem; display: flex; justify-content: flex-end;">
            <button type="button" class="btn btn-primary" onclick="adsModule.closeComunicadoMediaModal()" style="padding: 0.55rem 1.25rem; font-size: 0.84rem; font-weight: 800; border-radius: 8px; background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); border: none; color: #ffffff; cursor: pointer;">
              Cerrar y volver al trabajo
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    } else if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }
    return modal;
  },

  openComunicadoMediaModal(cacheKey) {
    const item = this._comunicadosMediaCache ? this._comunicadosMediaCache[cacheKey] : null;
    if (!item || !item.mediaUrl) return;
    this.openDirectMediaModal(item);
  },

  openDirectMediaModal(item) {
    if (!item || !item.mediaUrl) return;
    const rawUrl = String(item.mediaUrl || '').trim();
    if (!rawUrl.startsWith('https://') && !rawUrl.startsWith('http://')) return;

    const modal = this._ensureComunicadoMediaModal();
    const titleEl = document.getElementById('pwa-comunicado-media-title');
    const stageEl = document.getElementById('pwa-comunicado-media-stage');
    const descEl = document.getElementById('pwa-comunicado-media-desc');

    if (titleEl) {
      titleEl.textContent = `🎓 ${item.title || 'Capacitación BulaPay'}`;
    }
    if (descEl) {
      const msg = String(item.message || '').trim();
      descEl.textContent = msg;
      descEl.style.display = msg ? 'block' : 'none';
    }
    if (stageEl) {
      const safeUrl = this._escapeComunicadoHtml(rawUrl);
      const isVideo = item.mediaType === 'video' || /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(rawUrl);
      if (isVideo) {
        stageEl.innerHTML = `<video id="pwa-comunicado-media-video" src="${safeUrl}" controls autoplay playsinline preload="metadata" style="width: 100%; max-height: 60vh; border-radius: 10px; background: #000; outline: none;"></video>`;
      } else {
        stageEl.innerHTML = `<img src="${safeUrl}" alt="${this._escapeComunicadoHtml(item.title || 'Capacitación')}" style="width: 100%; max-height: 60vh; object-fit: contain; border-radius: 10px;">`;
      }
    }

    modal.style.zIndex = '1000010';
    modal.style.setProperty('display', 'flex', 'important');
    modal.classList.add('active');
  },

  closeComunicadoMediaModal() {
    const modal = document.getElementById('modal-pwa-comunicado-media');
    const stageEl = document.getElementById('pwa-comunicado-media-stage');
    if (stageEl) {
      const vid = stageEl.querySelector('video');
      if (vid) {
        try { vid.pause(); } catch (_) {}
        try { vid.removeAttribute('src'); vid.load(); } catch (_) {}
      }
      stageEl.innerHTML = '';
    }
    if (modal) {
      modal.style.setProperty('display', 'none', 'important');
      modal.classList.remove('active');
    }
  },

  _ensureObtenerCodigoModal() {
    let modal = document.getElementById('modal-pwa-obtener-codigo');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-pwa-obtener-codigo';
      modal.className = 'pwa-ad-modal-overlay';
      modal.style.cssText = 'display: none; z-index: 1000020;';
      modal.innerHTML = `
        <div class="pwa-ad-modal-card" style="max-width: 460px; width: 92vw; max-height: 90vh; overflow-y: auto; border-radius: 20px; padding: 1.35rem !important; background: #0f172a; border: 1px solid rgba(245, 158, 11, 0.45); box-shadow: 0 25px 50px rgba(0, 0, 0, 0.75); color: #f8fafc;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.12); padding-bottom: 0.75rem; margin-bottom: 1rem; gap: 0.5rem;">
            <h3 id="pwa-obtener-codigo-title" style="margin: 0; color: #fbbf24; font-size: 1.08rem; font-weight: 800; display: flex; align-items: center; gap: 0.45rem;">
              <span>🎟️</span> Obtener código de descuento
            </h3>
            <button type="button" onclick="adsModule.closeObtenerCodigoModal()" aria-label="Cerrar modal de código" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #ffffff; width: 32px; height: 32px; border-radius: 50%; font-size: 1rem; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">✕</button>
          </div>
          <div id="modal-pwa-obtener-codigo-body"></div>
        </div>
      `;
      document.body.appendChild(modal);
    } else if (modal.parentNode !== document.body) {
      document.body.appendChild(modal);
    }
    return modal;
  },

  async _lookupExistingReferralCode(curUser) {
    if (!curUser) return null;
    const sessionCode = String(curUser.codigo_referido || '').trim().toUpperCase();
    if (sessionCode) return sessionCode;

    try {
      if (window.BulaPayDB && typeof window.BulaPayDB.initSupabase === 'function') {
        const supabase = await window.BulaPayDB.initSupabase();
        if (supabase) {
          const uname = String(curUser.username || '').trim();
          const docNum = String(curUser.documentNumber || curUser.cedula || '').trim();
          let found = null;

          if (uname) {
            const r1 = await supabase
              .from('users')
              .select('codigo_referido')
              .eq('username', uname)
              .maybeSingle();
            if (!r1.error && r1.data && r1.data.codigo_referido) {
              found = String(r1.data.codigo_referido).trim().toUpperCase();
            }
            if (!found) {
              const r2 = await supabase
                .from('users')
                .select('codigo_referido')
                .ilike('username', uname)
                .limit(1);
              if (!r2.error && Array.isArray(r2.data) && r2.data[0] && r2.data[0].codigo_referido) {
                found = String(r2.data[0].codigo_referido).trim().toUpperCase();
              }
            }
          }

          if (!found && docNum) {
            const r3 = await supabase
              .from('users')
              .select('codigo_referido')
              .eq('documentNumber', docNum)
              .limit(1);
            if (!r3.error && Array.isArray(r3.data) && r3.data[0] && r3.data[0].codigo_referido) {
              found = String(r3.data[0].codigo_referido).trim().toUpperCase();
            }
          }

          if (found) {
            curUser.codigo_referido = found;
            if (typeof window.BulaPayDB.setCurrentUser === 'function') {
              window.BulaPayDB.setCurrentUser(curUser);
            }
            return found;
          }
        }
      }
    } catch (err) {
      console.warn('Aviso consultando codigo_referido existente:', err);
    }

    return null;
  },

  _renderObtenerCodigoAlreadyExistsView(code) {
    const safeCode = this._escapeComunicadoHtml(code);
    const titleEl = document.getElementById('pwa-obtener-codigo-title');
    const bodyEl = document.getElementById('modal-pwa-obtener-codigo-body');
    this._lastReferralCodeObtained = code;

    if (titleEl) {
      titleEl.innerHTML = '<span>⚠️</span> Solo puedes tener un código';
    }
    if (!bodyEl) return;

    bodyEl.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 1rem; text-align: center;">
        <div style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.16), rgba(239, 68, 68, 0.14)); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 14px; padding: 1.15rem 1rem;">
          <p style="margin: 0 0 0.55rem 0; font-size: 0.98rem; font-weight: 800; color: #fde68a; line-height: 1.35;">
            ⚠️ Acción denegada: Solo puedes tener un código
          </p>
          <p style="margin: 0 0 0.75rem 0; font-size: 0.85rem; color: #e2e8f0; line-height: 1.45;">
            Ya cuentas con un código activo asignado a tu cuenta. Este es tu código:
          </p>
          <div id="bp-codigo-referido-valor" style="display: inline-block; background: rgba(15, 23, 42, 0.92); border: 1px dashed rgba(251, 191, 36, 0.75); border-radius: 10px; padding: 0.65rem 1.35rem; font-size: 1.28rem; font-weight: 900; color: #fbbf24; letter-spacing: 0.08em; user-select: all;">
            ${safeCode}
          </div>
        </div>

        <div id="bp-copy-code-feedback" style="display: none; font-size: 0.8rem; font-weight: 700; color: #34d399;"></div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem;">
          <button type="button" id="btn-copiar-codigo-oferta" onclick="adsModule.copyReferralCodeFromModal('${safeCode}')" style="padding: 0.7rem 0.9rem; background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); color: #ffffff; border: none; border-radius: 10px; font-weight: 800; font-size: 0.84rem; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.35);">
            📋 Copiar código
          </button>
          <button type="button" id="btn-whatsapp-codigo-oferta" onclick="adsModule.shareReferralCodeWhatsApp('${safeCode}')" style="padding: 0.7rem 0.9rem; background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%); color: #ffffff; border: none; border-radius: 10px; font-weight: 800; font-size: 0.84rem; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(34, 197, 94, 0.35);">
            📲 Compartir por WhatsApp
          </button>
        </div>

        <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.75rem; text-align: right;">
          <button type="button" onclick="adsModule.closeObtenerCodigoModal()" style="padding: 0.5rem 1.2rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #e2e8f0; font-weight: 700; font-size: 0.82rem; cursor: pointer;">Cerrar</button>
        </div>
      </div>
    `;
  },

  async openObtenerCodigoModal() {
    const curUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
      ? window.BulaPayDB.getCurrentUser()
      : null;

    const modal = this._ensureObtenerCodigoModal();
    const titleEl = document.getElementById('pwa-obtener-codigo-title');
    const bodyEl = document.getElementById('modal-pwa-obtener-codigo-body');

    modal.style.zIndex = '1000020';
    modal.style.setProperty('display', 'flex', 'important');
    modal.classList.add('active');

    if (bodyEl && !(curUser && String(curUser.codigo_referido || '').trim())) {
      bodyEl.innerHTML = '<p style="text-align: center; color: #cbd5e1; padding: 1.25rem 0; margin: 0; font-size: 0.86rem;">⏳ Verificando tu código de descuento...</p>';
    }

    // 1. Validar primero si el usuario ya tiene un codigo_referido asignado (sesión o Supabase)
    const existingCode = await this._lookupExistingReferralCode(curUser);
    if (existingCode) {
      this._renderObtenerCodigoAlreadyExistsView(existingCode);
      return;
    }

    // 2. Si NO tiene código aún, mantener el formulario para generarlo
    if (titleEl) {
      titleEl.innerHTML = '<span>🎟️</span> Obtener código de descuento';
    }

    const preNombre = curUser ? String(curUser.name || curUser.nombre || curUser.nombre_firmante || '').trim() : '';
    const preCedula = curUser ? String(curUser.documentNumber || curUser.cedula || curUser.documento || '').trim() : '';
    let preRol = 'supervisor';
    if (curUser) {
      const roleKey = (window.BulaPayDB && typeof window.BulaPayDB.getReferralEligibleRoleKey === 'function')
        ? window.BulaPayDB.getReferralEligibleRoleKey(curUser)
        : null;
      if (roleKey === 'agente_independiente') {
        preRol = 'agente_independiente';
      } else if (!roleKey && String(curUser.role || curUser.rol || '').toLowerCase().includes('independiente')) {
        preRol = 'agente_independiente';
      }
    }

    if (bodyEl) {
      bodyEl.innerHTML = `
        <form id="form-pwa-obtener-codigo" onsubmit="adsModule.submitObtenerCodigoForm(event)" style="display: flex; flex-direction: column; gap: 0.9rem;">
          <p style="margin: 0; font-size: 0.84rem; color: #cbd5e1; line-height: 1.45;">
            Confirma tus datos para ver o generar tu código personal de referidos en BulaPay.
          </p>
          <div>
            <label for="bp-obtener-codigo-nombre" style="display: block; font-size: 0.78rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Nombre completo:</label>
            <input type="text" id="bp-obtener-codigo-nombre" value="${this._escapeComunicadoHtml(preNombre)}" placeholder="Tu nombre completo" required style="width: 100%; padding: 0.6rem 0.75rem; background: #1e293b; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #ffffff; font-size: 0.88rem; outline: none; box-sizing: border-box;">
          </div>
          <div>
            <label for="bp-obtener-codigo-cedula" style="display: block; font-size: 0.78rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Cédula:</label>
            <input type="text" id="bp-obtener-codigo-cedula" value="${this._escapeComunicadoHtml(preCedula)}" placeholder="Número de cédula" required style="width: 100%; padding: 0.6rem 0.75rem; background: #1e293b; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #ffffff; font-size: 0.88rem; outline: none; box-sizing: border-box;">
          </div>
          <div>
            <label for="bp-obtener-codigo-rol" style="display: block; font-size: 0.78rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.3rem;">Rol:</label>
            <select id="bp-obtener-codigo-rol" required style="width: 100%; padding: 0.6rem 0.75rem; background: #1e293b; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #ffffff; font-size: 0.88rem; font-weight: 700; outline: none; box-sizing: border-box;">
              <option value="supervisor" ${preRol === 'supervisor' ? 'selected' : ''}>Supervisor</option>
              <option value="agente_independiente" ${preRol === 'agente_independiente' ? 'selected' : ''}>Agente Independiente</option>
            </select>
          </div>
          <div id="bp-obtener-codigo-error" style="display: none; color: #fca5a5; font-size: 0.8rem; background: rgba(239,68,68,0.15); border: 1px solid rgba(239,68,68,0.35); border-radius: 8px; padding: 0.5rem 0.75rem;"></div>
          <div style="display: flex; justify-content: flex-end; gap: 0.55rem; margin-top: 0.25rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.85rem;">
            <button type="button" onclick="adsModule.closeObtenerCodigoModal()" style="padding: 0.55rem 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #cbd5e1; font-weight: 700; font-size: 0.84rem; cursor: pointer;">Cancelar</button>
            <button type="submit" id="btn-aceptar-obtener-codigo" style="padding: 0.55rem 1.35rem; background: linear-gradient(135deg, #10b981 0%, #059669 100%); border: none; border-radius: 8px; color: #ffffff; font-weight: 800; font-size: 0.86rem; cursor: pointer; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.35);">Aceptar</button>
          </div>
        </form>
      `;
    }
  },

  async submitObtenerCodigoForm(e) {
    if (e) e.preventDefault();
    const nombreEl = document.getElementById('bp-obtener-codigo-nombre');
    const cedulaEl = document.getElementById('bp-obtener-codigo-cedula');
    const rolEl = document.getElementById('bp-obtener-codigo-rol');
    const errEl = document.getElementById('bp-obtener-codigo-error');
    const btnEl = document.getElementById('btn-aceptar-obtener-codigo');

    const nombre = nombreEl ? nombreEl.value.trim() : '';
    const cedula = cedulaEl ? cedulaEl.value.trim() : '';
    const rolSelected = rolEl ? rolEl.value : 'supervisor';

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.style.display = 'block';
      }
    };

    if (!nombre || !cedula) {
      showErr('Por favor completa tu nombre completo y cédula.');
      return;
    }

    if (errEl) errEl.style.display = 'none';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '⏳ Obteniendo código...';
    }

    try {
      const curUser = (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function')
        ? window.BulaPayDB.getCurrentUser()
        : null;

      const lookupUser = {
        ...(curUser || {}),
        username: (curUser && curUser.username) ? curUser.username : cedula,
        documentNumber: cedula || (curUser && curUser.documentNumber) || '',
        name: nombre || (curUser && curUser.name) || '',
        role: (curUser && curUser.role) ? curUser.role : (rolSelected === 'agente_independiente' ? 'Agente Independiente' : 'Usuario Supervisor')
      };

      let code = null;
      if (window.BulaPayDB && typeof window.BulaPayDB.ensureUserReferralCode === 'function') {
        code = await window.BulaPayDB.ensureUserReferralCode(lookupUser, { preferSupabase: true });
      }

      if (!code) {
        throw new Error('No se pudo obtener o generar tu código de descuento. Intenta nuevamente.');
      }

      this._lastReferralCodeObtained = code;
      this._renderObtenerCodigoSuccessView(code);
    } catch (err) {
      console.error('Error obteniendo código de referido:', err);
      showErr((err && err.message) || 'Ocurrió un error consultando tu código de descuento.');
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = 'Aceptar';
      }
    }
  },

  _renderObtenerCodigoSuccessView(code) {
    const safeCode = this._escapeComunicadoHtml(code);
    const titleEl = document.getElementById('pwa-obtener-codigo-title');
    const bodyEl = document.getElementById('modal-pwa-obtener-codigo-body');
    if (titleEl) {
      titleEl.innerHTML = '<span>🎉</span> ¡Tu Código BulaPay está listo!';
    }
    if (!bodyEl) return;

    bodyEl.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 1rem; text-align: center;">
        <div style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.16), rgba(245, 158, 11, 0.16)); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 14px; padding: 1.15rem 1rem;">
          <p style="margin: 0 0 0.65rem 0; font-size: 1rem; font-weight: 800; color: #ffffff; line-height: 1.35;">
            🎉 ¡Felicidades! Este es tu código: <span id="bp-codigo-referido-valor" style="color: #fde68a; letter-spacing: 0.04em;">${safeCode}</span>
          </p>
          <div style="display: inline-block; background: rgba(15, 23, 42, 0.9); border: 1px dashed rgba(251, 191, 36, 0.7); border-radius: 10px; padding: 0.6rem 1.25rem; font-size: 1.25rem; font-weight: 900; color: #fbbf24; letter-spacing: 0.08em; margin-bottom: 0.75rem; user-select: all;">
            ${safeCode}
          </div>
          <p style="margin: 0; font-size: 0.85rem; color: #e2e8f0; line-height: 1.5;">
            Por cada persona que se registre con tu código tienes un <strong style="color: #34d399;">descuento del 10%</strong> en tu próximo mes (¡sin límite de referidos!) y tu amigo recibe un <strong style="color: #fde68a;">20% de descuento</strong> en su primera cuota.
          </p>
        </div>

        <div id="bp-copy-code-feedback" style="display: none; font-size: 0.8rem; font-weight: 700; color: #34d399;"></div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem;">
          <button type="button" id="btn-copiar-codigo-oferta" onclick="adsModule.copyReferralCodeFromModal('${safeCode}')" style="padding: 0.7rem 0.9rem; background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); color: #ffffff; border: none; border-radius: 10px; font-weight: 800; font-size: 0.84rem; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.35);">
            📋 Copiar código
          </button>
          <button type="button" id="btn-whatsapp-codigo-oferta" onclick="adsModule.shareReferralCodeWhatsApp('${safeCode}')" style="padding: 0.7rem 0.9rem; background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%); color: #ffffff; border: none; border-radius: 10px; font-weight: 800; font-size: 0.84rem; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; box-shadow: 0 4px 12px rgba(34, 197, 94, 0.35);">
            📲 Compartir por WhatsApp
          </button>
        </div>

        <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.75rem; text-align: right;">
          <button type="button" onclick="adsModule.closeObtenerCodigoModal()" style="padding: 0.5rem 1.2rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: #e2e8f0; font-weight: 700; font-size: 0.82rem; cursor: pointer;">Cerrar</button>
        </div>
      </div>
    `;
  },

  async copyReferralCodeFromModal(code) {
    const cleanCode = String(code || this._lastReferralCodeObtained || '').trim();
    if (!cleanCode) return;

    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(cleanCode);
        copied = true;
      }
    } catch (_) {}

    if (!copied) {
      try {
        const tmp = document.createElement('textarea');
        tmp.value = cleanCode;
        tmp.setAttribute('readonly', '');
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        copied = document.execCommand('copy');
        document.body.removeChild(tmp);
      } catch (_) {}
    }

    const btn = document.getElementById('btn-copiar-codigo-oferta');
    const fb = document.getElementById('bp-copy-code-feedback');
    if (btn) {
      btn.textContent = copied ? '✅ ¡Código copiado!' : `Código: ${cleanCode}`;
      setTimeout(() => {
        if (btn) btn.textContent = '📋 Copiar código';
      }, 2500);
    }
    if (fb) {
      fb.textContent = copied
        ? `✅ Código ${cleanCode} copiado al portapapeles.`
        : `Selecciona y copia manualmente tu código: ${cleanCode}`;
      fb.style.display = 'block';
    }
  },

  shareReferralCodeWhatsApp(code) {
    const cleanCode = String(code || this._lastReferralCodeObtained || '').trim();
    if (!cleanCode) return;
    const message = `¡Hola! 🎉 Te invito a registrarte en BulaPay usando mi código de descuento *${cleanCode}* y recibe un *20% de descuento* en tu primera cuota.\n\nRegístrate aquí: https://www.bulapay.online`;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  },

  closeObtenerCodigoModal() {
    const modal = document.getElementById('modal-pwa-obtener-codigo');
    if (modal) {
      modal.style.setProperty('display', 'none', 'important');
      modal.classList.remove('active');
    }
  },

  closeComunicadosModal() {
    this.closeComunicadoMediaModal();
    const modal = document.getElementById('modal-pwa-comunicados');
    if (modal) {
      modal.style.setProperty('display', 'none', 'important');
      modal.classList.remove('active');
    }
    this.updateComunicadosBadge();
  }
};

// Función global de diagnóstico del sistema de anuncios
window.diagnoseAds = async function() {
  console.group("🔍 === DIAGNÓSTICO COMPLETO DEL MÓDULO DE ANUNCIOS BULAPAY ===");
  
  const modal = document.getElementById('pwa-ad-modal');
  console.log("1️⃣ Elemento #pwa-ad-modal en DOM:", modal ? "✅ ENCONTRADO EN DOM" : "❌ NO EXISTE EN DOM");

  const rawLocal = localStorage.getItem('credi_announcements');
  const localList = rawLocal ? JSON.parse(rawLocal) : [];
  console.log("2️⃣ Anuncios guardados en localStorage ('credi_announcements'):", localList.length, localList);

  let dbAds = [];
  try {
    if (window.BulaPayDB && typeof window.BulaPayDB.getAnnouncements === 'function') {
      dbAds = await window.BulaPayDB.getAnnouncements();
      console.log("3️⃣ Anuncios leídos desde Supabase/DB (BulaPayDB.getAnnouncements):", dbAds.length, dbAds);
    }
  } catch(e) {
    console.error("❌ Error consultando BulaPayDB.getAnnouncements:", e);
  }

  const allAds = (dbAds && dbAds.length > 0) ? dbAds : localList;
  console.log("4️⃣ Anuncios combinados activos a evaluar:", allAds.length);

  const todayStr = new Date().toISOString().split('T')[0];
  allAds.forEach((ad, i) => {
    const isActive = adsModule.isTrue(ad.activo) || adsModule.isTrue(ad.active) || adsModule.isTrue(ad.estado);
    const startDate = ad.fecha_inicio || ad.start_date || '';
    const endDate = ad.fecha_fin || ad.end_date || '';
    const inRange = adsModule.isDateInRange(todayStr, startDate, endDate);
    const navTrig = adsModule.isTrue(ad.detonante_navegacion) || adsModule.isTrue(ad.trigger_navigation);
    const clientTrig = adsModule.isTrue(ad.detonante_cliente) || adsModule.isTrue(ad.trigger_client_search);

    console.log(`   📌 Anuncio #${i + 1} [ID: ${ad.id}]`);
    console.log(`      • Mensaje: "${ad.descripcion || ad.title_description}"`);
    console.log(`      • Categoría: ${ad.categoria || ad.category}`);
    console.log(`      • Activo: ${isActive}`);
    console.log(`      • Rango Fechas: ${startDate || 'Sin inicio'} a ${endDate || 'Sin fin'} (En rango: ${inRange})`);
    console.log(`      • Detonante Navegación: ${navTrig}`);
    console.log(`      • Detonante Cliente: ${clientTrig}`);
    console.log(`      • Apto para Buscar Cédula: ${isActive && inRange && clientTrig ? '✅ SÍ' : '❌ NO'}`);
    console.log(`      • Apto para Navegación: ${isActive && inRange && navTrig ? '✅ SÍ' : '❌ NO'}`);
  });

  console.groupEnd();
  return "Diagnóstico finalizado. Revisa los detalles arriba.";
};

window.adsModule = adsModule;

// Auto-ejecución inicial para lectura y actualización dinámica del badge de comunicados (bulapay-v339)
const triggerBadgeUpdate = () => {
  if (window.adsModule && typeof window.adsModule.updateComunicadosBadge === 'function') {
    window.adsModule.updateComunicadosBadge();
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', triggerBadgeUpdate);
} else {
  setTimeout(triggerBadgeUpdate, 150);
}

// Escuchas de reactivación al cambiar foco de pantalla o navegar entre portales
window.addEventListener('focus', triggerBadgeUpdate);
window.addEventListener('hashchange', triggerBadgeUpdate);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') triggerBadgeUpdate();
});

// Actualización periódica cada 15s y ante cambios de visibilidad en PWA (bulapay-v350)
setInterval(triggerBadgeUpdate, 15000);

