(function () {
  'use strict';

  var form = document.getElementById('setup-form');
  var deviceIdEl = document.getElementById('deviceId');
  var devicePinEl = document.getElementById('devicePin');
  var btnConnectDevice = document.getElementById('btn-connect-device');
  var serverEl = document.getElementById('server');
  var userEl = document.getElementById('username');
  var passEl = document.getElementById('password');
  var proxyEl = document.getElementById('useProxy');
  var tmdbEl = document.getElementById('tmdbApiKey');
  var omdbEl = document.getElementById('omdbApiKey');
  var btnTest = document.getElementById('btn-test');
  var btnSave = document.getElementById('btn-save');
  var statusEl = document.getElementById('status');

  var LAST_DEVICE_KEY = 'lp_setup_last_device_v1';

  function getDeviceCreds() {
    var id = (deviceIdEl ? deviceIdEl.value : '').trim().toUpperCase();
    var pin = (devicePinEl ? devicePinEl.value : '').trim().toUpperCase();
    return { id: id, pin: pin };
  }

  function authHeaders(extra) {
    var c = getDeviceCreds();
    var h = { 'X-Device-Id': c.id, 'X-Device-Pin': c.pin };
    if (extra) {
      Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    }
    return h;
  }

  function requireDeviceCreds() {
    var c = getDeviceCreds();
    if (!c.id || !c.pin) {
      showStatus('err', 'Informe o Device ID e o PIN exibidos na tela da TV (ou escaneie o QR Code).');
      return false;
    }
    try { localStorage.setItem(LAST_DEVICE_KEY, JSON.stringify(c)); } catch (e) {}
    return true;
  }

  function initDeviceFromUrlOrStorage() {
    var params = new URLSearchParams(window.location.search || '');
    var qDev = (params.get('device') || '').trim().toUpperCase();
    var qPin = (params.get('pin') || '').trim().toUpperCase();
    if (qDev && qPin) {
      if (deviceIdEl) deviceIdEl.value = qDev;
      if (devicePinEl) devicePinEl.value = qPin;
      try { localStorage.setItem(LAST_DEVICE_KEY, JSON.stringify({ id: qDev, pin: qPin })); } catch (e) {}
      return true;
    }
    try {
      var saved = JSON.parse(localStorage.getItem(LAST_DEVICE_KEY) || 'null');
      if (saved && saved.id && saved.pin) {
        if (deviceIdEl) deviceIdEl.value = saved.id;
        if (devicePinEl) devicePinEl.value = saved.pin;
        return true;
      }
    } catch (e) {}
    return false;
  }

  function showStatus(type, msg) {
    statusEl.className = 'status ' + type;
    statusEl.textContent = msg;
  }

  function getPayload() {
    return {
      server: serverEl.value.trim().replace(/\/+$/, ''),
      username: userEl.value.trim(),
      password: passEl.value.trim(),
      useProxy: proxyEl.checked,
      tmdbApiKey: tmdbEl ? tmdbEl.value.trim() : '',
      omdbApiKey: omdbEl ? omdbEl.value.trim() : ''
    };
  }

  function loadCurrent() {
    var c = getDeviceCreds();
    if (!c.id || !c.pin) return;
    fetch('/api/config', { cache: 'no-store', headers: authHeaders() })
      .then(function (r) {
        if (r.status === 401) {
          showStatus('err', 'PIN inválido para o Device ID ' + c.id + '. Verifique na tela da TV.');
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then(function (cfg) {
        if (!cfg) return;
        serverEl.value = cfg.server || '';
        userEl.value = cfg.username || '';
        passEl.value = cfg.password || '';
        if (typeof cfg.useProxy === 'boolean') proxyEl.checked = cfg.useProxy;
        if (tmdbEl) tmdbEl.value = cfg.tmdbApiKey || '';
        if (omdbEl) omdbEl.value = cfg.omdbApiKey || '';
        if (cfg.server) showStatus('ok', 'Conectado à TV ' + c.id + '. Configuração carregada.');
        else showStatus('info', 'TV ' + c.id + ' pronta para configuração.');
      })
      .catch(function () {});
  }

  function testConnection(payload) {
    var target = payload.server + '/player_api.php?username=' +
      encodeURIComponent(payload.username) + '&password=' +
      encodeURIComponent(payload.password);
    var url = payload.useProxy ? ('/api/proxy?target=' + encodeURIComponent(target)) : target;
    var opts = { cache: 'no-store' };
    if (payload.useProxy) opts.headers = authHeaders();
    return fetch(url, opts).then(function (res) {
      if (!res.ok) throw new Error('Servidor respondeu HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || !data.user_info || String(data.user_info.auth) === '0') {
        throw new Error('Autenticação recusada (usuário ou senha inválidos).');
      }
      return data;
    });
  }

  btnTest.onclick = function () {
    var payload = getPayload();
    if (!payload.server || !payload.username || !payload.password) {
      showStatus('err', 'Preencha servidor, usuário e senha primeiro.');
      return;
    }
    btnTest.disabled = true;
    showStatus('info', 'Testando conexão com o servidor Xtream Codes...');
    testConnection(payload).then(function (data) {
      var u = data.user_info || {};
      var exp = u.exp_date ? new Date(Number(u.exp_date) * 1000).toLocaleDateString('pt-BR') : 'N/A';
      showStatus('ok', 'Conexão OK! Status: ' + (u.status || 'Active') + ' | Validade: ' + exp + ' | Conexões: ' + (u.active_cons || 0) + '/' + (u.max_connections || '?'));
    }).catch(function (err) {
      showStatus('err', 'Falha no teste: ' + err.message);
    }).finally(function () {
      btnTest.disabled = false;
    });
  };

  form.onsubmit = function (e) {
    e.preventDefault();
    if (!requireDeviceCreds()) return;
    var payload = getPayload();
    if (!payload.server || !payload.username || !payload.password) {
      showStatus('err', 'Preencha todos os campos obrigatórios.');
      return;
    }
    btnSave.disabled = true;
    showStatus('info', 'Salvando configuração para ' + getDeviceCreds().id + '...');

    fetch('/api/config', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (res.status === 401) throw new Error('PIN inválido para este Device ID.');
      if (!res.ok) throw new Error('Erro HTTP ' + res.status + ' ao salvar');
      return res.json();
    }).then(function () {
      showStatus('ok', 'Configuração salva para a TV ' + getDeviceCreds().id + '! Agora clique em "Recarregar" na TV.');
    }).catch(function (err) {
      showStatus('err', 'Erro ao salvar: ' + err.message);
    }).finally(function () {
      btnSave.disabled = false;
    });
  };

  // --- Profiles, Streamers & Kids Allowlist (v2 state synced in /cgi-bin/state) ---
  var stProfile = document.getElementById('st-profile');
  var stNewProf = document.getElementById('st-new-prof');
  var stNewKids = document.getElementById('st-new-kids');
  var stAddProf = document.getElementById('st-add-prof');
  var stStreamersBox = document.getElementById('st-streamers-box');
  var stKidsBox = document.getElementById('st-kids-box');
  var kidsAddInput = document.getElementById('kids-add-input');
  var kidsAddBtn = document.getElementById('kids-add-btn');
  var kidsChips = document.getElementById('kids-chips');
  var stPlatform = document.getElementById('st-platform');
  var stChannel = document.getElementById('st-channel');
  var stAdd = document.getElementById('st-add');
  var stList = document.getElementById('st-list');
  var routerState = { version: 2, profiles: [], profileData: {} };
  var COLORS = ['#3b82f6', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899'];

  function ensureV2State(d) {
    if (!d || typeof d !== 'object') return { version: 2, profiles: [], profileData: {} };
    if (d.version === 2) {
      if (!Array.isArray(d.profiles)) d.profiles = [];
      if (!d.profileData || typeof d.profileData !== 'object') d.profileData = {};
      return d;
    }
    return { version: 2, profiles: [], profileData: {}, pendingLegacy: d };
  }

  function getSelectedProfile() {
    var pid = stProfile ? stProfile.value : '';
    return (routerState.profiles || []).find(function (p) { return p.id === pid; }) || null;
  }

  function renderProfileSelect() {
    if (!stProfile) return;
    var cur = stProfile.value;
    var list = routerState.profiles || [];
    if (!list.length) {
      stProfile.innerHTML = '<option value="">Crie um perfil primeiro...</option>';
      return;
    }
    stProfile.innerHTML = list.map(function (p) {
      return '<option value="' + p.id + '">' + String(p.name || '').replace(/</g, '&lt;') + (p.isKids ? ' (Infantil)' : '') + '</option>';
    }).join('');
    if (cur && list.some(function (p) { return p.id === cur; })) stProfile.value = cur;
  }

  function renderKidsAllowlist(prof) {
    var list = Array.isArray(prof.kidsAllowlist) && prof.kidsAllowlist.length
      ? prof.kidsAllowlist
      : (window.VSKids ? window.VSKids.DEFAULT_ALLOWLIST.slice() : []);
    prof.kidsAllowlist = list;
    kidsChips.innerHTML = list.map(function (term, idx) {
      return '<span style="display:inline-flex;align-items:center;gap:6px;background:#1c2433;border:1px solid var(--border);border-radius:999px;padding:4px 10px;font-size:12px;">' +
        '<span>' + String(term).replace(/</g, '&lt;') + '</span>' +
        '<button type="button" data-rm-kid="' + idx + '" style="flex:0 0 auto;border:0;background:transparent;color:#fca5a5;padding:0 2px;font-size:13px;cursor:pointer;">&#10005;</button>' +
      '</span>';
    }).join('');
    var rms = kidsChips.querySelectorAll('[data-rm-kid]');
    for (var i = 0; i < rms.length; i++) {
      rms[i].onclick = function () {
        prof.kidsAllowlist.splice(Number(this.getAttribute('data-rm-kid')), 1);
        saveRouterState();
      };
    }
  }

  function renderStreamers() {
    var prof = getSelectedProfile();
    if (!prof) {
      if (stStreamersBox) stStreamersBox.style.display = 'block';
      if (stKidsBox) stKidsBox.style.display = 'none';
      stList.innerHTML = '<div style="font-size:13px;color:var(--muted);">Crie um perfil acima para gerenciar.</div>';
      return;
    }
    if (prof.isKids) {
      if (stStreamersBox) stStreamersBox.style.display = 'none';
      if (stKidsBox) stKidsBox.style.display = 'block';
      renderKidsAllowlist(prof);
      return;
    }
    if (stStreamersBox) stStreamersBox.style.display = 'block';
    if (stKidsBox) stKidsBox.style.display = 'none';

    var bucket = routerState.profileData[prof.id] || {};
    var list = Array.isArray(bucket.streamers) ? bucket.streamers : [];
    if (!list.length) {
      stList.innerHTML = '<div style="font-size:13px;color:var(--muted);">Nenhum streamer adicionado neste perfil.</div>';
      return;
    }
    stList.innerHTML = list.map(function (s, idx) {
      var bg = s.platform === 'kick' ? '#53fc18;color:#05070b' : '#9146ff;color:#fff';
      return '<div style="display:flex;align-items:center;justify-content:space-between;background:#0d1118;border:1px solid var(--border);border-radius:10px;padding:8px 12px;">' +
        '<div><span style="display:inline-block;padding:2px 7px;border-radius:5px;font-size:11px;font-weight:800;margin-right:8px;background:' + bg + ';">' + s.platform.toUpperCase() + '</span>' +
        '<strong>' + (s.label || s.channel).replace(/</g, '&lt;') + '</strong></div>' +
        '<button type="button" data-rm="' + idx + '" style="flex:0 0 auto;padding:6px 10px;font-size:12px;">Remover</button>' +
      '</div>';
    }).join('');
    var rms = stList.querySelectorAll('[data-rm]');
    for (var i = 0; i < rms.length; i++) {
      rms[i].onclick = function () {
        var idx = Number(this.getAttribute('data-rm'));
        bucket.streamers.splice(idx, 1);
        saveRouterState();
      };
    }
  }

  function saveRouterState() {
    if (!requireDeviceCreds()) return;
    routerState.updatedAt = Date.now();
    fetch('/api/state', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(routerState)
    }).then(function () { renderProfileSelect(); renderStreamers(); }).catch(function () {});
  }

  function loadStreamers() {
    var c = getDeviceCreds();
    if (!c.id || !c.pin) return;
    fetch('/api/state', { cache: 'no-store', headers: authHeaders() })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (d) {
        routerState = ensureV2State(d);
        renderProfileSelect();
        renderStreamers();
      })
      .catch(function () {});
  }

  if (stProfile) stProfile.onchange = renderStreamers;

  if (stAddProf) {
    stAddProf.onclick = function () {
      var name = (stNewProf.value || '').trim().slice(0, 24);
      if (!name) return;
      var isKids = Boolean(stNewKids && stNewKids.checked);
      var id = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      routerState.profiles.push({
        id: id,
        name: name,
        color: isKids ? '#f59e0b' : COLORS[routerState.profiles.length % COLORS.length],
        isKids: isKids,
        kidsAllowlist: isKids && window.VSKids ? window.VSKids.DEFAULT_ALLOWLIST.slice() : null,
        createdAt: Date.now()
      });
      routerState.profileData[id] = { favChannels: {}, favVod: {}, favSeries: {}, continueWatching: [], episodeProgress: {}, streamers: [] };
      stNewProf.value = '';
      if (stNewKids) stNewKids.checked = false;
      renderProfileSelect();
      stProfile.value = id;
      saveRouterState();
    };
  }

  if (kidsAddBtn) {
    kidsAddBtn.onclick = function () {
      var prof = getSelectedProfile();
      if (!prof || !prof.isKids) return;
      var term = (kidsAddInput.value || '').trim().toLowerCase();
      if (!term) return;
      if (!Array.isArray(prof.kidsAllowlist)) prof.kidsAllowlist = [];
      if (prof.kidsAllowlist.indexOf(term) === -1) {
        prof.kidsAllowlist.unshift(term);
        kidsAddInput.value = '';
        saveRouterState();
      }
    };
  }

  if (stAdd) {
    stAdd.onclick = function () {
      var prof = getSelectedProfile();
      if (!prof) { showStatus('err', 'Crie ou selecione um perfil primeiro.'); return; }
      var ch = (stChannel.value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (!ch) return;
      var plat = stPlatform.value === 'kick' ? 'kick' : 'twitch';
      if (!routerState.profileData[prof.id]) routerState.profileData[prof.id] = { favChannels: {}, favVod: {}, favSeries: {}, continueWatching: [], episodeProgress: {}, streamers: [] };
      var list = routerState.profileData[prof.id].streamers;
      if (!list.some(function (s) { return s.platform === plat && s.channel === ch; })) {
        list.unshift({ platform: plat, channel: ch, label: ch, addedAt: Date.now() });
        stChannel.value = '';
        saveRouterState();
      }
    };
  }

  if (btnConnectDevice) {
    btnConnectDevice.onclick = function () {
      if (!requireDeviceCreds()) return;
      loadCurrent();
      loadStreamers();
    };
  }

  if (initDeviceFromUrlOrStorage()) {
    loadCurrent();
    loadStreamers();
  }
})();
