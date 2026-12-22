(function () {
  'use strict';

  var form = document.getElementById('setup-form');
  var serverEl = document.getElementById('server');
  var userEl = document.getElementById('username');
  var passEl = document.getElementById('password');
  var proxyEl = document.getElementById('useProxy');
  var btnTest = document.getElementById('btn-test');
  var btnSave = document.getElementById('btn-save');
  var statusEl = document.getElementById('status');

  function showStatus(type, msg) {
    statusEl.className = 'status ' + type;
    statusEl.textContent = msg;
  }

  function getPayload() {
    return {
      server: serverEl.value.trim().replace(/\/+$/, ''),
      username: userEl.value.trim(),
      password: passEl.value.trim(),
      useProxy: proxyEl.checked
    };
  }

  function loadCurrent() {
    fetch('/cgi-bin/config', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg) return;
        if (cfg.server) serverEl.value = cfg.server;
        if (cfg.username) userEl.value = cfg.username;
        if (cfg.password) passEl.value = cfg.password;
        if (typeof cfg.useProxy === 'boolean') proxyEl.checked = cfg.useProxy;
      })
      .catch(function () {});
  }

  function testConnection(payload) {
    var target = payload.server + '/player_api.php?username=' +
      encodeURIComponent(payload.username) + '&password=' +
      encodeURIComponent(payload.password);
    var url = payload.useProxy ? ('/cgi-bin/proxy?target=' + encodeURIComponent(target)) : target;
    return fetch(url, { cache: 'no-store' }).then(function (res) {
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
    var payload = getPayload();
    if (!payload.server || !payload.username || !payload.password) {
      showStatus('err', 'Preencha todos os campos obrigatórios.');
      return;
    }
    btnSave.disabled = true;
    showStatus('info', 'Salvando configuração no OpenWrt...');

    fetch('/cgi-bin/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) throw new Error('Erro HTTP ' + res.status + ' ao salvar');
      return res.json();
    }).then(function () {
      showStatus('ok', 'Configuração salva com sucesso! Agora abra o VidaaStream na sua TV Hisense.');
    }).catch(function (err) {
      showStatus('err', 'Erro ao salvar: ' + err.message);
    }).finally(function () {
      btnSave.disabled = false;
    });
  };

  // --- Streamers (Twitch & Kick) synced in /cgi-bin/state ---
  var stPlatform = document.getElementById('st-platform');
  var stChannel = document.getElementById('st-channel');
  var stAdd = document.getElementById('st-add');
  var stList = document.getElementById('st-list');
  var routerState = {};

  function renderStreamers() {
    var list = Array.isArray(routerState.streamers) ? routerState.streamers : [];
    if (!list.length) {
      stList.innerHTML = '<div style="font-size:13px;color:var(--muted);">Nenhum streamer adicionado ainda.</div>';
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
        routerState.streamers.splice(idx, 1);
        saveStreamers();
      };
    }
  }

  function saveStreamers() {
    fetch('/cgi-bin/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(routerState)
    }).then(function () { renderStreamers(); }).catch(function () {});
  }

  function loadStreamers() {
    fetch('/cgi-bin/state', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (d) {
        routerState = (d && typeof d === 'object') ? d : {};
        if (!Array.isArray(routerState.streamers)) routerState.streamers = [];
        renderStreamers();
      })
      .catch(function () {});
  }

  if (stAdd) {
    stAdd.onclick = function () {
      var ch = (stChannel.value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (!ch) return;
      var plat = stPlatform.value === 'kick' ? 'kick' : 'twitch';
      if (!Array.isArray(routerState.streamers)) routerState.streamers = [];
      if (!routerState.streamers.some(function (s) { return s.platform === plat && s.channel === ch; })) {
        routerState.streamers.unshift({ platform: plat, channel: ch, label: ch, addedAt: Date.now() });
        stChannel.value = '';
        saveStreamers();
      }
    };
  }

  loadCurrent();
  loadStreamers();
})();
