// Centro de Ayuda BulaPay - Videos Cortos (Facebook) filtrados por rol desde Supabase

const helpModule = {
  _videosCache: [],

  ROLE_LABELS: {
    supervisor: 'Supervisor',
    agente_ruta: 'Agente de Ruta',
    agente_independiente: 'Agente Independiente'
  },

  _escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  resolveActiveRoleKey(user = null) {
    if (window.BulaPayDB && typeof window.BulaPayDB.resolveAyudaRoleKey === 'function') {
      return window.BulaPayDB.resolveAyudaRoleKey(user);
    }
    const u = user || (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null);
    if (!u) return null;
    const roleLower = String(u.role || u.rol || '').trim().toLowerCase();
    if (roleLower === 'agente independiente' || roleLower === 'agente_independiente' || roleLower === 'independiente') return 'agente_independiente';
    if (roleLower === 'agente de ruta' || roleLower === 'agente_ruta' || roleLower === 'agent' || roleLower === 'agente' || roleLower === 'cobrador') return 'agente_ruta';
    if (roleLower === 'usuario supervisor' || roleLower === 'supervisor' || roleLower === 'administrador' || roleLower === 'administrador de rutas' || (roleLower.includes('supervisor') && !roleLower.includes('independiente') && !roleLower.includes('superadmin'))) return 'supervisor';
    return null;
  },

  syncHeaderButton(routeOverride = null, userOverride = undefined) {
    const btn = document.getElementById('btn-header-ayuda');
    if (!btn) return;

    const hashRaw = String((window.location && window.location.hash) || '').replace(/^#/, '').split('/')[0].split('?')[0];
    const cleanRoute = String(routeOverride || hashRaw || '').trim().toLowerCase();
    const curUser = userOverride !== undefined
      ? userOverride
      : (window.BulaPayDB && typeof window.BulaPayDB.getCurrentUser === 'function' ? window.BulaPayDB.getCurrentUser() : null);

    const rolKey = this.resolveActiveRoleKey(curUser);
    const allowedRoutes = ['supervisor', 'agent', 'ruta', 'agente-ruta', 'agente', 'independiente'];
    const isRouteAllowed = allowedRoutes.includes(cleanRoute);
    const shouldShow = Boolean(curUser && rolKey && isRouteAllowed);

    btn.classList.toggle('is-visible', shouldShow);
    if (document.body && document.body.classList) {
      document.body.classList.toggle('ayuda-header-active', shouldShow);
    }
  },

  _ensureHelpModal() {
    let modal = document.getElementById('modal-ayuda-videos');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-ayuda-videos';
      modal.style.cssText = 'display: none; position: fixed; inset: 0; z-index: 1000010; background: rgba(11, 19, 43, 0.88); align-items: center; justify-content: center; padding: 0.85rem; backdrop-filter: blur(5px);';
      modal.onclick = (e) => {
        if (e && e.target === modal) this.closeHelpModal();
      };
      modal.innerHTML = `
        <div style="max-width: 520px; width: 100%; max-height: 88vh; background: #0f172a; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 18px; padding: 1.15rem; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.8); color: #ffffff; display: flex; flex-direction: column;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.65rem; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.8rem; margin-bottom: 0.85rem;">
            <div>
              <h3 style="margin: 0; font-size: 1.05rem; font-weight: 900; color: #38bdf8; line-height: 1.25;">
                ❓ Centro de Ayuda BulaPay · Videos (30-60 seg)
              </h3>
              <span id="ayuda-modal-role-pill" style="display: inline-block; margin-top: 0.35rem; background: rgba(56, 189, 248, 0.16); color: #93c5fd; border: 1px solid rgba(56, 189, 248, 0.32); font-size: 0.72rem; font-weight: 800; padding: 0.15rem 0.55rem; border-radius: 9999px;"></span>
            </div>
            <button type="button" onclick="helpModule.closeHelpModal()" aria-label="Cerrar Centro de Ayuda" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.18); color: #ffffff; width: 32px; height: 32px; border-radius: 50%; font-size: 1rem; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">✕</button>
          </div>
          <div id="ayuda-modal-list" style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 0.55rem; padding-right: 0.15rem;"></div>
          <div style="margin-top: 0.85rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.7rem; text-align: right;">
            <button type="button" onclick="helpModule.closeHelpModal()" style="padding: 0.5rem 1.15rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #e2e8f0; border-radius: 8px; font-weight: 700; font-size: 0.82rem; cursor: pointer;">
              Cerrar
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

  async openHelpModal() {
    const rolKey = this.resolveActiveRoleKey();
    if (!rolKey) {
      alert('Inicia sesión como Supervisor, Agente de Ruta o Agente Independiente para ver los tutoriales.');
      return;
    }

    const modal = this._ensureHelpModal();
    const rolePill = document.getElementById('ayuda-modal-role-pill');
    const listEl = document.getElementById('ayuda-modal-list');

    if (rolePill) {
      rolePill.textContent = `Perfil: ${this.ROLE_LABELS[rolKey] || rolKey}`;
    }
    if (listEl) {
      listEl.innerHTML = '<p style="color: #94a3b8; text-align: center; padding: 1.5rem 0; font-size: 0.86rem;">⏳ Cargando tutoriales...</p>';
    }

    modal.style.setProperty('display', 'flex', 'important');

    try {
      const items = (window.BulaPayDB && typeof window.BulaPayDB.getAyudaVideos === 'function')
        ? await window.BulaPayDB.getAyudaVideos(rolKey)
        : [];

      const sorted = (Array.isArray(items) ? items : [])
        .filter(it => it && it.rol === rolKey)
        .sort((a, b) => Number(a.orden) - Number(b.orden));

      this._videosCache = sorted;

      if (!listEl) return;
      if (sorted.length === 0) {
        listEl.innerHTML = '<p style="color: #94a3b8; text-align: center; padding: 1.5rem 0;">No hay videos disponibles para este rol.</p>';
        return;
      }

      listEl.innerHTML = sorted.map((item, idx) => {
        const safeTitle = this._escapeHtml(item.titulo);
        const url = String(item.facebook_url || '').trim();
        const hasValidUrl = /^https?:\/\//i.test(url);
        const badgeHtml = hasValidUrl
          ? `<span style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); padding: 0.22rem 0.55rem; border-radius: 9999px; font-size: 0.72rem; font-weight: 800; white-space: nowrap;">▶ Ver</span>`
          : `<span style="background: rgba(148, 163, 184, 0.14); color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.25); padding: 0.22rem 0.55rem; border-radius: 9999px; font-size: 0.7rem; font-weight: 700; white-space: nowrap;">Próximamente</span>`;

        return `
          <button type="button"
                  onclick="helpModule.handleSelectVideo(${idx})"
                  style="width: 100%; text-align: left; background: rgba(30, 41, 59, 0.75); border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 0.72rem 0.85rem; color: #f8fafc; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 0.65rem; transition: background 0.15s ease;">
            <span style="font-size: 0.85rem; font-weight: 700; line-height: 1.3;">
              <span style="color: #38bdf8; font-weight: 800;">${Number(item.orden)}.</span> ${safeTitle}
            </span>
            ${badgeHtml}
          </button>
        `;
      }).join('');
    } catch (err) {
      console.error('Error abriendo Centro de Ayuda:', err);
      if (listEl) {
        listEl.innerHTML = '<p style="color: #fca5a5; text-align: center; padding: 1.25rem;">❌ Error cargando los tutoriales de ayuda.</p>';
      }
    }
  },

  handleSelectVideo(index) {
    const item = Array.isArray(this._videosCache) ? this._videosCache[index] : null;
    if (!item) return;

    const url = String(item.facebook_url || '').trim();
    if (/^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    const msg = 'Video tutorial en preparación, disponible muy pronto.';
    if (typeof Swal !== 'undefined') {
      Swal.fire({
        toast: true,
        position: 'top',
        icon: 'info',
        title: msg,
        showConfirmButton: false,
        timer: 2600,
        background: '#0f172a',
        color: '#e2e8f0'
      });
    } else {
      alert(msg);
    }
  },

  closeHelpModal() {
    const modal = document.getElementById('modal-ayuda-videos');
    if (modal) {
      modal.style.setProperty('display', 'none', 'important');
    }
  }
};

window.helpModule = helpModule;

const syncAyudaHeader = () => {
  if (window.helpModule && typeof window.helpModule.syncHeaderButton === 'function') {
    window.helpModule.syncHeaderButton();
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', syncAyudaHeader);
} else {
  syncAyudaHeader();
}
window.addEventListener('hashchange', syncAyudaHeader);
