(function (global) {
  'use strict';

  var Storage = global.VSStorage;
  var Xtream = global.VSXtream;
  var Kids = global.VSKids;
  var Remote = global.VSRemote;
  var Player = global.VSPlayer;

  var state = {
    view: 'ondemand',          // 'ondemand' | 'live' | 'streaming' | 'search' | 'settings'
    onDemandTab: 'all',        // 'all' | 'vod' | 'series' | 'browse'
    browseKind: 'vod',         // 'vod' | 'series'
    accountInfo: null,
    liveCatId: 'FAV',
    liveFiltered: [],
    liveSelectedIdx: 0,
    liveChannelLimit: 120,
    vodCatId: 'ALL',
    vodLimit: 60,
    vodSort: 'default',
    vodFilter: '',
    seriesCatId: 'ALL',
    seriesLimit: 60,
    seriesSort: 'default',
    seriesFilter: '',
    detailStack: null,
    searchQuery: '',
    profileManageMode: false
  };

  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2800);
  }

  function updateClock() {
    var now = new Date();
    var hh = (now.getHours() < 10 ? '0' : '') + now.getHours();
    var mm = (now.getMinutes() < 10 ? '0' : '') + now.getMinutes();
    var text = hh + ':' + mm;
    var c1 = $('clock');
    var c2 = $('osd-clock');
    if (c1) c1.textContent = text;
    if (c2) c2.textContent = text;
  }

  function formatRemaining(pos, dur) {
    if (!dur || dur <= 0) return '';
    var remMin = Math.max(1, Math.ceil((dur - pos) / 60));
    return remMin + 'm restantes';
  }

  function getSetupUrl() {
    if (global.LumaDevice) return global.LumaDevice.getSetupUrl();
    return global.location.origin + '/setup.html';
  }

  function setActiveNav(nav) {
    var items = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].getAttribute('data-nav') === nav);
    }
  }

  function updateTopbarProfile() {
    var prof = Storage.getActiveProfile();
    if (!prof) return;
    var av = $('topbar-avatar');
    var nm = $('topbar-profile-name');
    if (av) {
      av.textContent = (prof.name || 'P').charAt(0).toUpperCase();
      av.style.background = prof.color || '#3b82f6';
    }
    if (nm) {
      nm.innerHTML = esc(prof.name) + (prof.isKids ? ' <span class="kids-badge" style="margin-left:6px;">KIDS</span>' : '');
    }
    // Hide Live Streaming & Settings in Kids profile
    var strTab = document.querySelector('[data-nav="streaming"]');
    var setTab = document.querySelector('[data-nav="settings"]');
    if (strTab) strTab.classList.toggle('hidden', Boolean(prof.isKids));
    if (setTab) setTab.classList.toggle('hidden', Boolean(prof.isKids));
  }

  function renderLoading(text) {
    $('view-container').innerHTML =
      '<div class="loading-screen"><div class="spinner"></div><p>' + esc(text || 'Carregando...') + '</p></div>';
  }

  function renderNotConfigured() {
    var setupUrl = getSetupUrl();
    var baseSetupUrl = global.location.origin + '/setup.html';
    var devId = global.LumaDevice ? global.LumaDevice.getDeviceId() : '—';
    var devPin = global.LumaDevice ? global.LumaDevice.getPin() : '—';
    var qrUrl = global.LumaDevice ? global.LumaDevice.getQrImageUrl(setupUrl) : '';
    $('view-container').innerHTML =
      '<div class="empty-state" style="max-width:860px;margin:0 auto;">' +
        '<h2>Parear esta TV no LumaPlay</h2>' +
        '<p>Escaneie o QR Code abaixo com seu <strong>celular</strong> (ou acesse <strong>' + esc(baseSetupUrl) + '</strong>) e configure sua conta Xtream Codes sem digitar no controle remoto:</p>' +
        '<div style="display:flex;gap:28px;align-items:center;justify-content:center;flex-wrap:wrap;margin:18px 0;">' +
          (qrUrl ? '<img src="' + esc(qrUrl) + '" alt="QR Code de Pareamento" style="width:200px;height:200px;border-radius:14px;background:#fff;padding:8px;box-shadow:0 12px 32px rgba(0,0,0,0.45);">' : '') +
          '<div style="text-align:left;min-width:280px;">' +
            '<div style="font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;">Device ID</div>' +
            '<div style="font-family:monospace;font-size:28px;font-weight:900;color:#38bdf8;letter-spacing:1.5px;margin:4px 0 14px;">' + esc(devId) + '</div>' +
            '<div style="font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;">PIN de Pareamento</div>' +
            '<div style="font-family:monospace;font-size:28px;font-weight:900;color:#fff;letter-spacing:4px;margin:4px 0 12px;">' + esc(devPin) + '</div>' +
            '<div style="font-size:13px;color:var(--muted);">Suas credenciais ficam isoladas apenas neste dispositivo.</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:12px;margin-top:8px;">' +
          '<button id="btn-reload-cfg" class="btn btn-primary focusable">Já configurei — Recarregar</button>' +
        '</div>' +
      '</div>';
    $('btn-reload-cfg').onclick = function () { boot(); };
    Remote.focus($('btn-reload-cfg'));
  }

  // =========================================================================
  // PROFILE SELECTOR SCREEN ("Quem está assistindo?")
  // =========================================================================
  function showProfileScreen(forceCreateForm) {
    $('app').classList.add('hidden');
    $('profile-screen').classList.remove('hidden');

    var profiles = Storage.getProfiles();
    var body = $('profile-screen-body');

    if (forceCreateForm || !profiles.length) {
      var isFirst = !profiles.length;
      var selectedColor = Storage.AVATAR_COLORS[profiles.length % Storage.AVATAR_COLORS.length];
      var isKidsMode = false;

      var swatches = Storage.AVATAR_COLORS.map(function (c) {
        return '<button type="button" class="color-swatch focusable' + (c === selectedColor ? ' selected' : '') + '" data-color="' + c + '" style="background:' + c + ';"></button>';
      }).join('');

      body.innerHTML =
        '<h1 class="profile-heading">' + (isFirst ? 'Crie seu primeiro perfil' : 'Novo Perfil') + '</h1>' +
        '<p class="profile-sub">' + (isFirst
          ? 'Cada perfil guarda seus próprios favoritos, Continuar Assistindo e canais de Live Streaming.'
          : 'Escolha um nome, tipo de perfil (Adulto ou Infantil com allowlist) e cor do avatar.') + '</p>' +
        '<div class="profile-form-box">' +
          '<label style="font-size:15px;font-weight:700;color:var(--muted);">Nome do Perfil</label>' +
          '<input id="new-profile-name" class="search-input focusable" type="text" placeholder="Ex: Filons, Kids, Maria..." maxlength="24">' +
          '<label style="font-size:15px;font-weight:700;color:var(--muted);">Tipo de Perfil</label>' +
          '<div style="display:flex;gap:10px;">' +
            '<button type="button" id="btn-type-adult" class="btn btn-primary focusable" style="flex:1;">Adulto (Completo)</button>' +
            '<button type="button" id="btn-type-kids" class="btn focusable" style="flex:1;">&#9733; Infantil (Allowlist)</button>' +
          '</div>' +
          '<label style="font-size:15px;font-weight:700;color:var(--muted);">Cor do Avatar</label>' +
          '<div class="color-swatches" id="color-swatches">' + swatches + '</div>' +
          '<div style="display:flex;gap:12px;margin-top:8px;">' +
            '<button id="btn-save-profile" class="btn btn-primary focusable" style="flex:1;">Criar e Entrar</button>' +
            (!isFirst ? '<button id="btn-cancel-profile" class="btn focusable">Cancelar</button>' : '') +
          '</div>' +
        '</div>';

      $('btn-type-adult').onclick = function () {
        isKidsMode = false;
        $('btn-type-adult').classList.add('btn-primary');
        $('btn-type-kids').classList.remove('btn-primary');
      };
      $('btn-type-kids').onclick = function () {
        isKidsMode = true;
        $('btn-type-kids').classList.add('btn-primary');
        $('btn-type-adult').classList.remove('btn-primary');
      };

      var swBtns = $('color-swatches').querySelectorAll('[data-color]');
      for (var i = 0; i < swBtns.length; i++) {
        swBtns[i].onclick = function () {
          selectedColor = this.getAttribute('data-color');
          for (var k = 0; k < swBtns.length; k++) swBtns[k].classList.remove('selected');
          this.classList.add('selected');
        };
      }

      function doCreate() {
        var name = ($('new-profile-name').value || '').trim();
        if (!name) {
          showToast('Digite um nome para o perfil.');
          Remote.focus($('new-profile-name'));
          return;
        }
        var created = Storage.createProfile(name, selectedColor, isKidsMode);
        if (created) enterProfile(created.id);
      }

      $('btn-save-profile').onclick = doCreate;
      $('new-profile-name').onkeydown = function (e) { if (e.key === 'Enter') doCreate(); };
      if ($('btn-cancel-profile')) {
        $('btn-cancel-profile').onclick = function () { showProfileScreen(false); };
      }
      Remote.focus($('new-profile-name'));
      return;
    }

    var cardsHtml = profiles.map(function (p) {
      var initial = (p.name || 'P').charAt(0).toUpperCase();
      return '<button class="profile-card focusable" data-pick-profile="' + esc(p.id) + '">' +
        '<div class="profile-avatar" style="background:' + esc(p.color || '#3b82f6') + ';">' + esc(initial) + '</div>' +
        '<div class="profile-card-name">' + esc(p.name) + '</div>' +
        (p.isKids ? '<span class="kids-badge">KIDS</span>' : '') +
        (state.profileManageMode ? '<span style="font-size:13px;color:#fca5a5;font-weight:700;">&#10005; Remover</span>' : '') +
      '</button>';
    }).join('');

    cardsHtml += '<button id="btn-add-profile" class="profile-card focusable">' +
      '<div class="profile-avatar add-avatar">+</div>' +
      '<div class="profile-card-name" style="color:var(--muted);">Novo Perfil</div>' +
    '</button>';

    body.innerHTML =
      '<h1 class="profile-heading">' + (state.profileManageMode ? 'Remover qual perfil?' : 'Quem está assistindo?') + '</h1>' +
      '<div class="profile-grid">' + cardsHtml + '</div>' +
      '<div style="display:flex;gap:12px;">' +
        '<button id="btn-manage-profiles" class="btn focusable">' + (state.profileManageMode ? 'Concluir' : 'Gerenciar Perfis') + '</button>' +
      '</div>';

    var pickBtns = body.querySelectorAll('[data-pick-profile]');
    for (var j = 0; j < pickBtns.length; j++) {
      pickBtns[j].onclick = function () {
        var pid = this.getAttribute('data-pick-profile');
        if (state.profileManageMode) {
          Storage.deleteProfile(pid);
          showToast('Perfil removido.');
          state.profileManageMode = false;
          showProfileScreen(false);
        } else {
          enterProfile(pid);
        }
      };
    }

    $('btn-add-profile').onclick = function () {
      state.profileManageMode = false;
      showProfileScreen(true);
    };
    $('btn-manage-profiles').onclick = function () {
      state.profileManageMode = !state.profileManageMode;
      showProfileScreen(false);
    };

    Remote.focusFirst('.profile-card', body);
  }

  function enterProfile(profileId) {
    var prof = Storage.setActiveProfile(profileId);
    if (!prof) { showProfileScreen(false); return; }
    state.profileManageMode = false;
    updateTopbarProfile();
    $('profile-screen').classList.add('hidden');
    $('app').classList.remove('hidden');
    navigateTo('ondemand');
  }

  // =========================================================================
  // ON DEMAND CONTEXT (Netflix-like Rails, No Hero Banner)
  // =========================================================================
  function renderOnDemandPills() {
    var tabs = [
      { id: 'all', label: 'Tudo' },
      { id: 'vod', label: 'Filmes' },
      { id: 'series', label: 'Séries' },
      { id: 'browse', label: 'Explorar Categorias' }
    ];
    return '<div class="subfilter-row">' +
      tabs.map(function (t) {
        return '<button class="pill-btn focusable' + (state.onDemandTab === t.id ? ' active' : '') + '" data-od-tab="' + t.id + '">' + t.label + '</button>';
      }).join('') +
    '</div>';
  }

  function bindOnDemandPills() {
    var btns = $('view-container').querySelectorAll('[data-od-tab]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].onclick = function () {
        state.onDemandTab = this.getAttribute('data-od-tab');
        renderOnDemand();
      };
    }
  }

  function renderPosterCardHtml(item, kind, actionAttr, idx) {
    var img = kind === 'series' ? item.cover : item.stream_icon;
    var rating = item.rating ? ('&#9733; ' + esc(item.rating)) : '';
    return '<button class="poster-card focusable" ' + actionAttr + '="' + idx + '" data-kind="' + kind + '">' +
      '<div class="poster-thumb">' +
        (img ? '<img src="' + esc(img) + '" loading="lazy" alt="">' : '<div class="poster-fallback">' + (kind === 'series' ? 'S' : 'F') + '</div>') +
        (rating ? '<span class="poster-badge">' + rating + '</span>' : '') +
      '</div>' +
      '<div class="poster-info"><div class="poster-title">' + esc(item.name) + '</div></div>' +
    '</button>';
  }

  function renderOnDemand() {
    state.detailStack = null;
    setActiveNav('ondemand');

    if (state.onDemandTab === 'browse') {
      renderBrowseCategories();
      return;
    }

    renderLoading('Carregando On Demand...');

    var needVod = state.onDemandTab === 'all' || state.onDemandTab === 'vod';
    var needSer = state.onDemandTab === 'all' || state.onDemandTab === 'series';

    Promise.all([
      needVod ? Xtream.getVodStreams().catch(function () { return []; }) : Promise.resolve([]),
      needSer ? Xtream.getSeriesList().catch(function () { return []; }) : Promise.resolve([]),
      needVod ? Xtream.getVodCategories().catch(function () { return []; }) : Promise.resolve([]),
      needSer ? Xtream.getSeriesCategories().catch(function () { return []; }) : Promise.resolve([])
    ]).then(function (res) {
      var activeProf = Storage.getActiveProfile();
      var vods = Kids ? Kids.filterTitles(res[0], activeProf) : res[0];
      var series = Kids ? Kids.filterTitles(res[1], activeProf) : res[1];
      var vodCats = res[2];
      var serCats = res[3];

      var cont = Storage.getContinueWatching().filter(function (x) {
        if (state.onDemandTab === 'vod') return x.type === 'vod';
        if (state.onDemandTab === 'series') return x.type === 'series';
        return true;
      });
      var favVods = needVod ? Storage.getFavVods() : [];
      var favSeries = needSer ? Storage.getFavSeries() : [];
      var myList = favSeries.map(function (s) { return { kind: 'series', item: s }; })
        .concat(favVods.map(function (v) { return { kind: 'vod', item: v }; }));

      // Recent & Top Rated pools
      var recentPool = [];
      if (needVod) {
        vods.slice().sort(function (a, b) { return Number(b.added || 0) - Number(a.added || 0); })
          .slice(0, state.onDemandTab === 'all' ? 12 : 20)
          .forEach(function (v) { recentPool.push({ kind: 'vod', item: v, ts: Number(v.added || 0) }); });
      }
      if (needSer) {
        series.slice().sort(function (a, b) { return Number(b.last_modified || 0) - Number(a.last_modified || 0); })
          .slice(0, state.onDemandTab === 'all' ? 12 : 20)
          .forEach(function (s) { recentPool.push({ kind: 'series', item: s, ts: Number(s.last_modified || 0) }); });
      }
      recentPool.sort(function (a, b) { return b.ts - a.ts; });

      var topPool = [];
      if (needVod) {
        vods.slice().sort(function (a, b) { return (parseFloat(b.rating_5based || b.rating || 0) || 0) - (parseFloat(a.rating_5based || a.rating || 0) || 0); })
          .slice(0, state.onDemandTab === 'all' ? 10 : 20)
          .forEach(function (v) { topPool.push({ kind: 'vod', item: v, r: parseFloat(v.rating_5based || v.rating || 0) || 0 }); });
      }
      if (needSer) {
        series.slice().sort(function (a, b) { return (parseFloat(b.rating_5based || b.rating || 0) || 0) - (parseFloat(a.rating_5based || a.rating || 0) || 0); })
          .slice(0, state.onDemandTab === 'all' ? 10 : 20)
          .forEach(function (s) { topPool.push({ kind: 'series', item: s, r: parseFloat(s.rating_5based || s.rating || 0) || 0 }); });
      }
      topPool.sort(function (a, b) { return b.r - a.r; });

      // Category rails (first 6 non-empty categories for fast TV rendering)
      var catRails = [];
      if (needSer && serCats.length) {
        serCats.slice(0, state.onDemandTab === 'all' ? 3 : 7).forEach(function (c) {
          var items = series.filter(function (s) { return String(s.category_id) === String(c.category_id); }).slice(0, 16);
          if (items.length) catRails.push({ title: c.category_name, kind: 'series', items: items });
        });
      }
      if (needVod && vodCats.length) {
        vodCats.slice(0, state.onDemandTab === 'all' ? 4 : 7).forEach(function (c) {
          var items = vods.filter(function (v) { return String(v.category_id) === String(c.category_id); }).slice(0, 16);
          if (items.length) catRails.push({ title: c.category_name, kind: 'vod', items: items });
        });
      }

      var html = renderOnDemandPills();
      var itemRegistry = [];

      function register(kind, item) {
        var idx = itemRegistry.length;
        itemRegistry.push({ kind: kind, item: item });
        return idx;
      }

      // Rail 1: Continuar Assistindo (16:9 widescreen cards matching mockup; hold OK for menu)
      if (cont.length) {
        html += '<section class="rail"><div class="rail-title">Continuar Assistindo <span class="rail-hint">• Segure OK para opções</span></div><div class="rail-row">';
        cont.forEach(function (entry, idx) {
          var pct = entry.duration > 0 ? Math.min(100, Math.round((entry.position / entry.duration) * 100)) : 0;
          var sub = entry.type === 'series'
            ? ('T' + entry.season + 'E' + entry.episodeNum + (entry.absNum ? (' • Ep. #' + entry.absNum) : '') + (entry.completed ? ' • Próx. Ep.' : (' • ' + formatRemaining(entry.position, entry.duration))))
            : formatRemaining(entry.position, entry.duration);
          html += '<button class="poster-card wide focusable" data-cont-idx="' + idx + '" data-longpress="1">' +
            '<div class="poster-thumb">' +
              (entry.poster ? '<img src="' + esc(entry.poster) + '" loading="lazy" alt="">' : '<div class="poster-fallback">&#9654;</div>') +
              '<div class="wide-overlay">' +
                '<div class="poster-title">' + esc(entry.name) + '</div>' +
                '<div class="poster-sub">' + esc(sub) + '</div>' +
              '</div>' +
              '<div class="poster-progress-bar"><div class="poster-progress-fill" style="width:' + pct + '%"></div></div>' +
            '</div></button>';
        });
        html += '</div></section>';
      }

      // Rail 2: Minha Lista (Favorites of active profile)
      if (myList.length) {
        html += '<section class="rail"><div class="rail-title">Minha Lista</div><div class="rail-row">';
        myList.forEach(function (entry) {
          var rid = register(entry.kind, entry.item);
          html += renderPosterCardHtml(entry.item, entry.kind, 'data-reg-idx', rid);
        });
        html += '</div></section>';
      }

      // Rail 3: Adicionados Recentemente
      if (recentPool.length) {
        html += '<section class="rail"><div class="rail-title">Adicionados Recentemente</div><div class="rail-row">';
        recentPool.slice(0, 18).forEach(function (entry) {
          var rid = register(entry.kind, entry.item);
          html += renderPosterCardHtml(entry.item, entry.kind, 'data-reg-idx', rid);
        });
        html += '</div></section>';
      }

      // Rail 4: Melhor Avaliados
      if (topPool.length) {
        html += '<section class="rail"><div class="rail-title">Melhor Avaliados</div><div class="rail-row">';
        topPool.slice(0, 18).forEach(function (entry) {
          var rid = register(entry.kind, entry.item);
          html += renderPosterCardHtml(entry.item, entry.kind, 'data-reg-idx', rid);
        });
        html += '</div></section>';
      }

      // Category Rails
      catRails.forEach(function (rail) {
        html += '<section class="rail"><div class="rail-title">' + esc(rail.title) + '</div><div class="rail-row">';
        rail.items.forEach(function (it) {
          var rid = register(rail.kind, it);
          html += renderPosterCardHtml(it, rail.kind, 'data-reg-idx', rid);
        });
        html += '</div></section>';
      });

      $('view-container').innerHTML = html;
      bindOnDemandPills();

      var contBtns = $('view-container').querySelectorAll('[data-cont-idx]');
      for (var i = 0; i < contBtns.length; i++) {
        (function (btn) {
          var mouseHold = null;
          var mouseLong = false;
          function getEntry() { return cont[Number(btn.getAttribute('data-cont-idx'))]; }

          btn.addEventListener('vs-longpress', function () {
            var entry = getEntry();
            if (entry) openContinueContextModal(entry);
          });
          btn.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            var entry = getEntry();
            if (entry) openContinueContextModal(entry);
          });
          btn.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            mouseLong = false;
            mouseHold = setTimeout(function () {
              mouseLong = true;
              var entry = getEntry();
              if (entry) openContinueContextModal(entry);
            }, 580);
          });
          btn.addEventListener('mouseup', function () { clearTimeout(mouseHold); });
          btn.addEventListener('mouseleave', function () { clearTimeout(mouseHold); });

          btn.onclick = function () {
            if (mouseLong) { mouseLong = false; return; }
            var entry = getEntry();
            if (!entry) return;
            if (entry.type === 'vod') {
              playVod({ stream_id: entry.id, name: entry.name, stream_icon: entry.poster, container_extension: entry.ext }, entry.position);
            } else {
              openSeriesDetail({ series_id: entry.id, name: entry.name, cover: entry.poster }, true);
            }
          };
        })(contBtns[i]);
      }

      var regBtns = $('view-container').querySelectorAll('[data-reg-idx]');
      for (var j = 0; j < regBtns.length; j++) {
        regBtns[j].onclick = function () {
          var rec = itemRegistry[Number(this.getAttribute('data-reg-idx'))];
          if (!rec) return;
          if (rec.kind === 'series') openSeriesDetail(rec.item, false);
          else openVodDetail(rec.item);
        };
      }

      if (!Remote.focusFirst('.poster-card', $('view-container'))) {
        Remote.focusFirst('.pill-btn', $('view-container'));
      }
    }).catch(function (err) {
      $('view-container').innerHTML = '<div class="empty-state"><h2>Erro ao carregar catálogo</h2><p>' + esc(err.message) + '</p></div>';
    });
  }

  function closeContextModal() {
    var modal = $('context-modal');
    if (modal) modal.classList.add('hidden');
  }

  function openContinueContextModal(entry) {
    var modal = $('context-modal');
    if (!modal || !entry) return;
    $('context-modal-title').textContent = entry.name || 'Opções';
    $('context-modal-sub').textContent = entry.type === 'series'
      ? ('T' + entry.season + 'E' + entry.episodeNum + (entry.absNum ? (' • Ep. #' + entry.absNum) : ''))
      : 'Filme em andamento';

    var actions = $('context-modal-actions');
    actions.innerHTML =
      '<button id="ctx-play" class="btn btn-primary focusable">&#9654; Continuar Assistindo</button>' +
      '<button id="ctx-details" class="btn focusable">&#8505; Ver Detalhes</button>' +
      '<button id="ctx-remove" class="btn btn-danger focusable">&#10005; Remover de Continuar Assistindo</button>' +
      '<button id="ctx-cancel" class="btn focusable">Cancelar</button>';

    $('ctx-play').onclick = function () {
      closeContextModal();
      if (entry.type === 'vod') {
        playVod({ stream_id: entry.id, name: entry.name, stream_icon: entry.poster, container_extension: entry.ext }, entry.position);
      } else {
        openSeriesDetail({ series_id: entry.id, name: entry.name, cover: entry.poster }, true);
      }
    };
    $('ctx-details').onclick = function () {
      closeContextModal();
      if (entry.type === 'vod') {
        openVodDetail({ stream_id: entry.id, name: entry.name, stream_icon: entry.poster, container_extension: entry.ext });
      } else {
        openSeriesDetail({ series_id: entry.id, name: entry.name, cover: entry.poster }, false);
      }
    };
    $('ctx-remove').onclick = function () {
      closeContextModal();
      Storage.removeFromContinueWatching(entry.entryId);
      showToast('Removido de Continuar Assistindo');
      renderOnDemand();
    };
    $('ctx-cancel').onclick = function () {
      closeContextModal();
      Remote.focusFirst('.poster-card', $('view-container'));
    };

    modal.classList.remove('hidden');
    Remote.focus($('ctx-remove'));
  }

  // =========================================================================
  // EXPLORE CATEGORIES (Full Category Column + Sort + Inline Filter)
  // =========================================================================
  function sortAndFilterItems(items, sortMode, filterText, recentField) {
    var list = items.slice();
    var q = (filterText || '').trim().toLowerCase();
    if (q) list = list.filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; });
    if (sortMode === 'recent') {
      list.sort(function (a, b) { return Number(b[recentField] || b.added || 0) - Number(a[recentField] || a.added || 0); });
    } else if (sortMode === 'rating') {
      list.sort(function (a, b) { return (parseFloat(b.rating_5based || b.rating || 0) || 0) - (parseFloat(a.rating_5based || a.rating || 0) || 0); });
    } else if (sortMode === 'az') {
      list.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    }
    return list;
  }

  function renderBrowseCategories() {
    renderLoading('Carregando categorias...');
    var isVod = state.browseKind === 'vod';
    var pCats = isVod ? Xtream.getVodCategories() : Xtream.getSeriesCategories();
    var pList = isVod ? Xtream.getVodStreams() : Xtream.getSeriesList();

    Promise.all([pCats, pList]).then(function (res) {
      var activeProf = Storage.getActiveProfile();
      var allItems = Kids ? Kids.filterTitles(res[1], activeProf) : res[1];
      var cats = res[0];
      if (activeProf && activeProf.isKids) {
        var usedCatIds = {};
        allItems.forEach(function (x) { usedCatIds[String(x.category_id)] = true; });
        cats = cats.filter(function (c) { return usedCatIds[String(c.category_id)]; });
      }
      var curCat = isVod ? state.vodCatId : state.seriesCatId;
      var curSort = isVod ? state.vodSort : state.seriesSort;
      var curFilter = isVod ? state.vodFilter : state.seriesFilter;
      var curLimit = isVod ? state.vodLimit : state.seriesLimit;

      var byCat = curCat === 'ALL' ? allItems : allItems.filter(function (x) { return String(x.category_id) === String(curCat); });
      var filtered = sortAndFilterItems(byCat, curSort, curFilter, isVod ? 'added' : 'last_modified');

      var sorts = [
        { id: 'default', label: 'Padrão' },
        { id: 'recent', label: 'Recentes' },
        { id: 'rating', label: 'Melhor Nota' },
        { id: 'az', label: 'A–Z' }
      ];

      var html = renderOnDemandPills() +
        '<div class="page-header" style="margin-bottom:14px;">' +
          '<div style="display:flex;gap:10px;align-items:center;">' +
            '<button id="browse-vod-btn" class="btn focusable' + (isVod ? ' btn-primary' : '') + '">Filmes</button>' +
            '<button id="browse-ser-btn" class="btn focusable' + (!isVod ? ' btn-primary' : '') + '">Séries</button>' +
            '<span class="page-sub" style="margin-left:8px;">' + filtered.length + ' títulos</span>' +
          '</div>' +
          '<div class="catalog-toolbar">' +
            '<input id="browse-filter-input" class="catalog-filter-input focusable" type="text" placeholder="Filtrar categoria..." value="' + esc(curFilter) + '">' +
            sorts.map(function (s) {
              return '<button class="sort-btn focusable' + (curSort === s.id ? ' active' : '') + '" data-sort="' + s.id + '">' + s.label + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="catalog-layout">' +
          '<div class="cat-column" id="browse-cats"></div>' +
          '<div class="grid-column" id="browse-grid"></div>' +
        '</div>';

      $('view-container').innerHTML = html;
      bindOnDemandPills();

      $('browse-vod-btn').onclick = function () { state.browseKind = 'vod'; renderBrowseCategories(); };
      $('browse-ser-btn').onclick = function () { state.browseKind = 'series'; renderBrowseCategories(); };

      var fInput = $('browse-filter-input');
      fInput.onchange = function () {
        if (isVod) { state.vodFilter = fInput.value; state.vodLimit = 60; }
        else { state.seriesFilter = fInput.value; state.seriesLimit = 60; }
        renderBrowseCategories();
      };

      var sBtns = $('view-container').querySelectorAll('[data-sort]');
      for (var s = 0; s < sBtns.length; s++) {
        sBtns[s].onclick = function () {
          var m = this.getAttribute('data-sort');
          if (isVod) { state.vodSort = m; state.vodLimit = 60; }
          else { state.seriesSort = m; state.seriesLimit = 60; }
          renderBrowseCategories();
        };
      }

      var catHtml = '<button class="cat-btn focusable' + (curCat === 'ALL' ? ' active' : '') + '" data-cat="ALL">Todos (' + allItems.length + ')</button>';
      cats.forEach(function (c) {
        catHtml += '<button class="cat-btn focusable' + (String(curCat) === String(c.category_id) ? ' active' : '') + '" data-cat="' + esc(c.category_id) + '">' + esc(c.category_name) + '</button>';
      });
      $('browse-cats').innerHTML = catHtml;

      var catBtns = $('browse-cats').querySelectorAll('.cat-btn');
      for (var i = 0; i < catBtns.length; i++) {
        catBtns[i].onclick = function () {
          var cid = this.getAttribute('data-cat');
          if (isVod) { state.vodCatId = cid; state.vodLimit = 60; }
          else { state.seriesCatId = cid; state.seriesLimit = 60; }
          renderBrowseCategories();
        };
      }

      var slice = filtered.slice(0, curLimit);
      var gridHtml = '<div class="poster-grid">';
      slice.forEach(function (it, idx) {
        gridHtml += renderPosterCardHtml(it, isVod ? 'vod' : 'series', 'data-b-idx', idx);
      });
      gridHtml += '</div>';
      if (filtered.length > curLimit) {
        gridHtml += '<div class="load-more-wrap"><button id="btn-more-browse" class="btn focusable">Carregar mais</button></div>';
      }
      $('browse-grid').innerHTML = gridHtml;

      var cards = $('browse-grid').querySelectorAll('[data-b-idx]');
      for (var j = 0; j < cards.length; j++) {
        cards[j].onclick = function () {
          var item = slice[Number(this.getAttribute('data-b-idx'))];
          if (isVod) openVodDetail(item);
          else openSeriesDetail(item, false);
        };
      }
      if ($('btn-more-browse')) {
        $('btn-more-browse').onclick = function () {
          if (isVod) state.vodLimit += 60; else state.seriesLimit += 60;
          renderBrowseCategories();
        };
      }

      if (!Remote.focusFirst('.poster-card', $('browse-grid'))) {
        Remote.focusFirst('.cat-btn', $('browse-cats'));
      }
    });
  }

  // =========================================================================
  // LIVE TV CONTEXT (3 Columns + Profile Favorites + EPG Progress)
  // =========================================================================
  function renderLiveTv() {
    state.detailStack = null;
    setActiveNav('live');
    renderLoading('Carregando canais ao vivo...');

    Promise.all([Xtream.getLiveCategories(), Xtream.getLiveStreams()]).then(function (res) {
      var activeProf = Storage.getActiveProfile();
      var streams = Kids ? Kids.filterChannels(res[1], activeProf) : res[1];
      var cats = res[0];
      if (activeProf && activeProf.isKids) {
        var usedLiveCats = {};
        streams.forEach(function (s) { usedLiveCats[String(s.category_id)] = true; });
        cats = cats.filter(function (c) { return usedLiveCats[String(c.category_id)]; });
      }
      var favs = Kids ? Kids.filterChannels(Storage.getFavChannels(), activeProf) : Storage.getFavChannels();

      if (state.liveCatId === 'FAV' && !favs.length && cats.length) state.liveCatId = 'ALL';

      var filtered = [];
      if (state.liveCatId === 'FAV') filtered = favs;
      else if (state.liveCatId === 'ALL') filtered = streams;
      else filtered = streams.filter(function (s) { return String(s.category_id) === String(state.liveCatId); });
      state.liveFiltered = filtered;

      var html = '<div class="page-header" style="margin-bottom:14px;"><div><h1 class="page-title">TV ao Vivo</h1>' +
        '<div class="page-sub">' + filtered.length + ' canais nesta categoria</div></div></div>' +
        '<div class="live-layout">' +
          '<div class="cat-column" id="live-cats"></div>' +
          '<div class="channel-list" id="live-channels"></div>' +
          '<div class="epg-panel" id="live-epg"><p style="color:var(--muted);">Selecione um canal para ver a programação (EPG).</p></div>' +
        '</div>';
      $('view-container').innerHTML = html;

      var catHtml = '<button class="cat-btn fav-cat focusable' + (state.liveCatId === 'FAV' ? ' active' : '') + '" data-cat="FAV">&#9733; Favoritos (' + favs.length + ')</button>' +
        '<button class="cat-btn focusable' + (state.liveCatId === 'ALL' ? ' active' : '') + '" data-cat="ALL">Todos os Canais (' + streams.length + ')</button>';
      cats.forEach(function (c) {
        catHtml += '<button class="cat-btn focusable' + (String(state.liveCatId) === String(c.category_id) ? ' active' : '') + '" data-cat="' + esc(c.category_id) + '">' + esc(c.category_name) + '</button>';
      });
      $('live-cats').innerHTML = catHtml;

      var catBtns = $('live-cats').querySelectorAll('.cat-btn');
      for (var i = 0; i < catBtns.length; i++) {
        catBtns[i].onclick = function () {
          state.liveCatId = this.getAttribute('data-cat');
          state.liveChannelLimit = 120;
          state.liveSelectedIdx = 0;
          renderLiveTv();
        };
      }

      var chHtml = '';
      if (!filtered.length) {
        chHtml = '<div class="empty-state" style="min-height:200px;"><p>Nenhum canal encontrado nesta categoria.</p></div>';
      } else {
        var slice = filtered.slice(0, state.liveChannelLimit);
        slice.forEach(function (ch, idx) {
          var isFav = Storage.isFavChannel(ch.stream_id);
          chHtml += '<button class="channel-row focusable" data-ch-idx="' + idx + '">' +
            (ch.stream_icon ? '<img class="channel-logo" src="' + esc(ch.stream_icon) + '" referrerpolicy="no-referrer" loading="lazy" alt="" onerror="this.style.display=\'none\'">' : '<div class="channel-logo" style="display:flex;align-items:center;justify-content:center;">TV</div>') +
            '<div class="channel-row-info"><div class="channel-row-name">' + esc(ch.name) + '</div>' +
            '<div class="channel-row-num">#' + (idx + 1) + '</div></div>' +
            (isFav ? '<span class="channel-star">&#9733;</span>' : '') +
            '</button>';
        });
        if (filtered.length > state.liveChannelLimit) {
          chHtml += '<button id="btn-more-ch" class="btn focusable">Carregar mais canais (' + (filtered.length - state.liveChannelLimit) + ')</button>';
        }
      }
      $('live-channels').innerHTML = chHtml;

      var chBtns = $('live-channels').querySelectorAll('[data-ch-idx]');
      for (var j = 0; j < chBtns.length; j++) {
        chBtns[j].onfocus = function () {
          var idx = Number(this.getAttribute('data-ch-idx'));
          state.liveSelectedIdx = idx;
          showChannelEpg(filtered[idx]);
        };
        chBtns[j].onclick = function () {
          var idx = Number(this.getAttribute('data-ch-idx'));
          state.liveSelectedIdx = idx;
          playLiveChannel(filtered[idx]);
        };
      }
      if ($('btn-more-ch')) {
        $('btn-more-ch').onclick = function () { state.liveChannelLimit += 120; renderLiveTv(); };
      }

      if (filtered.length) {
        showChannelEpg(filtered[0]);
        Remote.focusFirst('.channel-row', $('live-channels'));
      } else {
        Remote.focusFirst('.cat-btn', $('live-cats'));
      }
    }).catch(function (err) {
      $('view-container').innerHTML = '<div class="empty-state"><h2>Erro ao carregar TV ao Vivo</h2><p>' + esc(err.message) + '</p></div>';
    });
  }

  function showChannelEpg(ch) {
    if (!ch) return;
    var panel = $('live-epg');
    if (!panel) return;
    var isFav = Storage.isFavChannel(ch.stream_id);
    panel.innerHTML =
      '<div class="epg-header">' +
        (ch.stream_icon ? '<img class="epg-logo" src="' + esc(ch.stream_icon) + '" referrerpolicy="no-referrer" alt="" onerror="this.style.display=\'none\'">' : '') +
        '<div class="epg-ch-name">' + esc(ch.name) + '</div>' +
      '</div>' +
      '<div class="epg-actions">' +
        '<button id="epg-play-btn" class="btn btn-primary focusable">&#9654; Assistir</button>' +
        '<button id="epg-fav-btn" class="btn focusable">' + (isFav ? '&#9733; Favorito' : '&#9734; Favoritar') + '</button>' +
      '</div>' +
      '<div id="epg-items" class="epg-list"><p style="color:var(--muted);font-size:14px;">Carregando EPG...</p></div>';

    $('epg-play-btn').onclick = function () { playLiveChannel(ch); };
    $('epg-fav-btn').onclick = function () {
      var added = Storage.toggleFavChannel(ch);
      showToast(added ? 'Canal adicionado aos Favoritos' : 'Canal removido dos Favoritos');
      renderLiveTv();
    };

    Xtream.getShortEpg(ch.stream_id, 5).then(function (list) {
      var box = $('epg-items');
      if (!box) return;
      if (!list.length) {
        box.innerHTML = '<p style="color:var(--muted);font-size:14px;">Sem guia EPG disponível para este canal.</p>';
        return;
      }
      var nowSec = Math.floor(Date.now() / 1000);
      box.innerHTML = list.map(function (p, i) {
        var t1 = p.start ? p.start.slice(11, 16) : '';
        var t2 = p.end ? p.end.slice(11, 16) : '';
        var bar = '';
        if (i === 0 && p.start_timestamp && p.stop_timestamp > p.start_timestamp) {
          var pct = Math.max(0, Math.min(100, Math.round(((nowSec - p.start_timestamp) / (p.stop_timestamp - p.start_timestamp)) * 100)));
          bar = '<div class="epg-progress"><div class="epg-progress-fill" style="width:' + pct + '%"></div></div>';
        }
        return '<div class="epg-item' + (i === 0 ? ' now' : '') + '">' +
          '<div class="epg-time">' + (i === 0 ? 'AGORA • ' : '') + esc(t1 + (t2 ? ' - ' + t2 : '')) + '</div>' +
          '<div class="epg-title">' + esc(p.title) + '</div>' +
          (p.description ? '<div class="epg-desc">' + esc(p.description) + '</div>' : '') +
          bar + '</div>';
      }).join('');
    });
  }

  function playLiveChannel(ch) {
    if (!ch) return;
    Player.open({
      type: 'live',
      item: ch,
      title: ch.name,
      subtitle: 'Carregando programação...',
      url: Xtream.getLiveUrl(ch.stream_id, 'm3u8')
    });
    Xtream.getShortEpg(ch.stream_id, 2).then(function (list) {
      if (list.length && Player.isOpen()) {
        var sub = $('osd-subtitle');
        if (sub) sub.textContent = 'Agora: ' + list[0].title + (list[1] ? '  |  A seguir: ' + list[1].title : '');
      }
    });
  }

  // =========================================================================
  // VOD & SERIES DETAILS
  // =========================================================================
  function openVodDetail(vod) {
    state.detailStack = { type: 'vod', item: vod };
    renderLoading('Carregando detalhes do filme...');

    Xtream.getVodInfo(vod.stream_id).catch(function () { return {}; }).then(function (data) {
      var info = (data && data.info) || {};
      var movieData = (data && data.movie_data) || {};
      var merged = Object.assign({}, vod, { container_extension: movieData.container_extension || vod.container_extension || 'mp4' });
      var prog = Storage.getVodProgress(merged.stream_id);
      var isFav = Storage.isFavVod(merged.stream_id);

      $('view-container').innerHTML =
        '<div class="detail-view">' +
          '<div><button id="detail-back" class="btn focusable">&#8592; Voltar</button></div>' +
          '<div class="detail-hero">' +
            (info.movie_image || merged.stream_icon ? '<img class="detail-poster" src="' + esc(info.movie_image || merged.stream_icon) + '" alt="">' : '') +
            '<div class="detail-body">' +
              '<h1 class="detail-title">' + esc(info.name || merged.name) + '</h1>' +
              '<div class="detail-meta">' +
                (info.releasedate ? '<span>' + esc(info.releasedate) + '</span>' : '') +
                (info.duration ? '<span>' + esc(info.duration) + '</span>' : '') +
                (info.rating ? '<span>&#9733; ' + esc(info.rating) + '</span>' : '') +
                (info.genre ? '<span>' + esc(info.genre) + '</span>' : '') +
              '</div>' +
              '<p class="detail-plot">' + esc(info.plot || info.description || 'Sem sinopse disponível.') + '</p>' +
              '<div class="detail-actions">' +
                (prog ? '<button id="btn-resume-vod" class="btn btn-primary focusable">&#9654; Continuar (' + esc(formatRemaining(prog.position, prog.duration)) + ')</button>' : '') +
                '<button id="btn-play-vod" class="btn ' + (prog ? '' : 'btn-primary ') + 'focusable">&#9654; ' + (prog ? 'Assistir do Início' : 'Assistir Agora') + '</button>' +
                '<button id="btn-fav-vod" class="btn focusable">' + (isFav ? '&#9733; Na Minha Lista' : '+ Minha Lista') + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';

      $('detail-back').onclick = function () { navigateTo(state.view); };
      if ($('btn-resume-vod')) $('btn-resume-vod').onclick = function () { playVod(merged, prog.position); };
      $('btn-play-vod').onclick = function () { playVod(merged, 0); };
      $('btn-fav-vod').onclick = function () {
        var added = Storage.toggleFavVod(merged);
        showToast(added ? 'Adicionado à Minha Lista' : 'Removido da Minha Lista');
        openVodDetail(merged);
      };
      Remote.focus($('btn-resume-vod') || $('btn-play-vod'));
    });
  }

  function playVod(vod, resumeAt) {
    Player.open({
      type: 'vod',
      item: vod,
      title: vod.name,
      subtitle: 'Filme VOD',
      url: Xtream.getVodUrl(vod.stream_id, vod.container_extension || 'mp4'),
      resumeAt: resumeAt || 0
    });
  }

  function cleanEpisodeTitle(ep, fallbackNum) {
    var raw = (ep.title || (ep.info && ep.info.name) || '').trim();
    raw = raw.replace(/\s*-\s*$/, '').trim();
    return raw || ('Episódio ' + fallbackNum);
  }

  function flattenEpisodes(episodesBySeason) {
    var seasons = Object.keys(episodesBySeason || {}).sort(function (a, b) { return Number(a) - Number(b); });
    var all = [];
    var byId = {};
    var absCounter = 0;
    seasons.forEach(function (sKey) {
      var eps = episodesBySeason[sKey] || [];
      eps.forEach(function (ep, idx) {
        absCounter++;
        var enriched = Object.assign({}, ep, {
          season: String(sKey),
          episode_num: Number(ep.episode_num || (idx + 1)),
          abs_num: absCounter,
          title: cleanEpisodeTitle(ep, idx + 1)
        });
        all.push(enriched);
        byId[String(enriched.id)] = enriched;
      });
    });
    return { seasons: seasons, all: all, byId: byId };
  }

  function findResumeTarget(seriesId, allEpisodes) {
    if (!allEpisodes.length) return null;
    var first = allEpisodes[0];
    var last = Storage.getSeriesLastState(seriesId);
    if (!last) {
      return { episode: first, resumeAt: 0, label: 'Assistir T' + first.season + 'E' + first.episode_num + ' (Ep. #' + first.abs_num + ')' };
    }
    var idx = -1;
    for (var i = 0; i < allEpisodes.length; i++) {
      if (String(allEpisodes[i].id) === String(last.episodeId)) { idx = i; break; }
    }
    if (idx === -1) {
      return { episode: first, resumeAt: 0, label: 'Assistir T' + first.season + 'E' + first.episode_num + ' (Ep. #' + first.abs_num + ')' };
    }
    if (last.completed && allEpisodes[idx + 1]) {
      var nxt = allEpisodes[idx + 1];
      return { episode: nxt, resumeAt: 0, label: 'Próximo: T' + nxt.season + 'E' + nxt.episode_num + ' (Ep. #' + nxt.abs_num + ')' };
    }
    var cur = allEpisodes[idx];
    return { episode: cur, resumeAt: last.position || 0, label: 'Continuar T' + cur.season + 'E' + cur.episode_num + ' (Ep. #' + cur.abs_num + ')' };
  }

  function openSeriesDetail(series, autoPlayResume) {
    renderLoading('Carregando episódios...');
    Xtream.getSeriesInfo(series.series_id).then(function (data) {
      var info = (data && data.info) || {};
      var flat = flattenEpisodes(data && data.episodes);
      var target = findResumeTarget(series.series_id, flat.all);
      var activeSeason = (target && target.episode) ? target.episode.season : (flat.seasons[0] || '1');

      state.detailStack = {
        type: 'series',
        item: Object.assign({}, series, { name: info.name || series.name, cover: info.cover || series.cover }),
        seriesInfo: data,
        flat: flat,
        season: activeSeason
      };

      if (autoPlayResume && target && target.episode) {
        playSeriesEpisode(state.detailStack.item, target.episode, target.resumeAt, flat.all);
        return;
      }
      renderSeriesDetailScreen();
    }).catch(function (err) {
      $('view-container').innerHTML = '<div class="empty-state"><h2>Erro ao carregar Série</h2><p>' + esc(err.message) + '</p></div>';
    });
  }

  function renderSeriesDetailScreen() {
    var ctx = state.detailStack;
    if (!ctx || ctx.type !== 'series') return;
    var series = ctx.item;
    var info = (ctx.seriesInfo && ctx.seriesInfo.info) || {};
    var flat = ctx.flat;
    var target = findResumeTarget(series.series_id, flat.all);
    var isFav = Storage.isFavSeries(series.series_id);
    var seasonEps = (ctx.seriesInfo && ctx.seriesInfo.episodes && ctx.seriesInfo.episodes[ctx.season]) || [];

    var html = '<div class="detail-view">' +
      '<div><button id="detail-back" class="btn focusable">&#8592; Voltar</button></div>' +
      '<div class="detail-hero">' +
        (series.cover ? '<img class="detail-poster" src="' + esc(series.cover) + '" alt="">' : '') +
        '<div class="detail-body">' +
          '<h1 class="detail-title">' + esc(series.name) + '</h1>' +
          '<div class="detail-meta">' +
            (info.releaseDate ? '<span>' + esc(info.releaseDate) + '</span>' : '') +
            (info.rating ? '<span>&#9733; ' + esc(info.rating) + '</span>' : '') +
            (info.genre ? '<span>' + esc(info.genre) + '</span>' : '') +
            '<span>' + flat.seasons.length + ' temporada(s)</span>' +
          '</div>' +
          '<p class="detail-plot">' + esc(info.plot || 'Sem sinopse disponível.') + '</p>' +
          '<div class="detail-actions">' +
            (target ? '<button id="btn-ser-resume" class="btn btn-primary focusable">&#9654; ' + esc(target.label) + '</button>' : '') +
            '<button id="btn-ser-fav" class="btn focusable">' + (isFav ? '&#9733; Na Minha Lista' : '+ Minha Lista') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    html += '<div class="season-tabs" id="season-tabs">';
    flat.seasons.forEach(function (sKey) {
      html += '<button class="btn focusable' + (String(sKey) === String(ctx.season) ? ' btn-primary' : '') + '" data-season="' + esc(sKey) + '">Temporada ' + esc(sKey) + '</button>';
    });
    html += '</div>';

    html += '<div class="episode-list" id="episode-list">';
    seasonEps.forEach(function (rawEp, idx) {
      var ep = (flat.byId && flat.byId[String(rawEp.id)]) || Object.assign({}, rawEp, {
        season: String(ctx.season), episode_num: Number(rawEp.episode_num || (idx + 1)), abs_num: idx + 1, title: cleanEpisodeTitle(rawEp, idx + 1)
      });
      var epProg = Storage.getEpisodeProgress(ep.id);
      var isCurrent = target && target.episode && String(target.episode.id) === String(ep.id);
      var badge = '';
      var subParts = [];
      if (ep.info && ep.info.duration) subParts.push(ep.info.duration);
      if (epProg) {
        if (epProg.completed) badge = '<span class="ep-badge done">Assistido</span>';
        else if (epProg.position > 10) {
          badge = '<span class="ep-badge">Em andamento</span>';
          subParts.push(formatRemaining(epProg.position, epProg.duration));
        }
      }
      var plot = (ep.info && ep.info.plot) ? '<div class="ep-plot">' + esc(ep.info.plot) + '</div>' : '';
      html += '<button class="episode-row focusable' + (isCurrent ? ' current-ep' : '') + '" data-ep-idx="' + idx + '" data-ep-num="' + esc(ep.episode_num) + '" data-abs-num="' + esc(ep.abs_num) + '">' +
        '<div class="ep-num-wrap"><div class="ep-num">T' + esc(ctx.season) + 'E' + esc(ep.episode_num) + '</div>' +
        '<div class="ep-abs">Ep. #' + esc(ep.abs_num) + '</div></div>' +
        '<div class="ep-info"><div class="ep-title-row"><span class="ep-title">' + esc(ep.title) + '</span><span class="ep-rating hidden"></span></div>' +
        (subParts.length ? '<div class="ep-status">' + esc(subParts.join(' • ')) + '</div>' : '') +
        plot + '</div>' + badge + '</button>';
    });
    html += '</div></div>';

    $('view-container').innerHTML = html;

    $('detail-back').onclick = function () { navigateTo(state.view); };
    if ($('btn-ser-resume') && target) {
      $('btn-ser-resume').onclick = function () { playSeriesEpisode(series, target.episode, target.resumeAt, flat.all); };
    }
    $('btn-ser-fav').onclick = function () {
      var added = Storage.toggleFavSeries(series);
      showToast(added ? 'Adicionado à Minha Lista' : 'Removido da Minha Lista');
      renderSeriesDetailScreen();
    };
    var sBtns = $('season-tabs').querySelectorAll('[data-season]');
    for (var i = 0; i < sBtns.length; i++) {
      sBtns[i].onclick = function () { ctx.season = this.getAttribute('data-season'); renderSeriesDetailScreen(); };
    }
    var epBtns = $('episode-list').querySelectorAll('[data-ep-idx]');
    for (var j = 0; j < epBtns.length; j++) {
      epBtns[j].onclick = function () {
        var rawEp = seasonEps[Number(this.getAttribute('data-ep-idx'))];
        var ep = (flat.byId && flat.byId[String(rawEp.id)]) || Object.assign({}, rawEp, { season: String(ctx.season) });
        var epProg = Storage.getEpisodeProgress(ep.id);
        playSeriesEpisode(series, ep, (epProg && !epProg.completed) ? epProg.position : 0, flat.all);
      };
    }

    Remote.focus($('btn-ser-resume') || $('detail-back'));

    // Async metadata enrichment (TMDB PT-BR / TVMaze fallback + OMDb IMDb episode ratings)
    if (global.VSSkip && global.VSSkip.getSeriesSeasonMetadata) {
      var reqSeriesId = series.series_id;
      var reqSeason = String(ctx.season);
      var absNums = [];
      seasonEps.forEach(function (rawEp, idx) {
        var eObj = (flat.byId && flat.byId[String(rawEp.id)]) || { abs_num: idx + 1 };
        if (eObj.abs_num) absNums.push(Number(eObj.abs_num));
      });
      var absStart = absNums.length ? Math.min.apply(null, absNums) : 1;
      var absEnd = absNums.length ? Math.max.apply(null, absNums) : seasonEps.length;
      global.VSSkip.getSeriesSeasonMetadata(series.name, reqSeason, info.imdb_id || '', absStart, absEnd).then(function (meta) {
        if (!meta || !state.detailStack || state.detailStack.type !== 'series' ||
            String(state.detailStack.item.series_id) !== String(reqSeriesId) ||
            String(state.detailStack.season) !== reqSeason) return;

        if (meta.imdbId && ctx.seriesInfo && ctx.seriesInfo.info && !ctx.seriesInfo.info.imdb_id) {
          ctx.seriesInfo.info.imdb_id = meta.imdbId;
        }
        var plotEl = $('view-container').querySelector('.detail-plot');
        if (plotEl && meta.seriesPlot && (!info.plot || info.plot.trim().length < 20)) {
          plotEl.textContent = meta.seriesPlot;
        }
        var epMap = meta.episodes || {};
        var absMap = meta.episodesByAbs || {};
        var rows = $('episode-list') ? $('episode-list').querySelectorAll('[data-ep-num]') : [];
        for (var r = 0; r < rows.length; r++) {
          var row = rows[r];
          var num = row.getAttribute('data-ep-num');
          var absN = row.getAttribute('data-abs-num');
          var em = absMap[absN] || epMap[num];
          if (!em) continue;
          var titleEl = row.querySelector('.ep-title');
          if (titleEl && em.title) {
            var curT = titleEl.textContent || '';
            if (!curT || /-\s*$/.test(curT) || /^Episódio\s+\d+$/i.test(curT) || /S\d+E\d+\s*-\s*(Episódio\s+\d+)?$/i.test(curT)) {
              titleEl.textContent = em.title;
            }
          }
          var ratingEl = row.querySelector('.ep-rating');
          if (ratingEl && em.rating) {
            ratingEl.textContent = '★ ' + em.rating + (em.ratingSource === 'IMDb' ? ' IMDb' : '');
            ratingEl.classList.remove('hidden');
          }
          if (em.plot && !row.querySelector('.ep-plot')) {
            var infoBox = row.querySelector('.ep-info');
            if (infoBox) {
              var pDiv = document.createElement('div');
              pDiv.className = 'ep-plot';
              pDiv.textContent = em.plot;
              infoBox.appendChild(pDiv);
            }
          }
        }
      });
    }
  }

  function playSeriesEpisode(series, episode, resumeAt, allEpisodes) {
    var nextEp = null;
    if (allEpisodes && allEpisodes.length) {
      for (var i = 0; i < allEpisodes.length; i++) {
        if (String(allEpisodes[i].id) === String(episode.id) && allEpisodes[i + 1]) {
          nextEp = allEpisodes[i + 1];
          break;
        }
      }
    }
    var absLabel = episode.abs_num ? (' (Ep. #' + episode.abs_num + ')') : '';
    var imdbId = (state.detailStack && state.detailStack.seriesInfo && state.detailStack.seriesInfo.info && state.detailStack.seriesInfo.info.imdb_id) || '';
    Player.open({
      type: 'series',
      series: series,
      episode: episode,
      nextEpisode: nextEp,
      imdbId: imdbId,
      title: series.name,
      subtitle: 'T' + episode.season + 'E' + episode.episode_num + absLabel + ' — ' + (episode.title || ''),
      url: Xtream.getEpisodeUrl(episode.id, episode.container_extension || 'mp4'),
      resumeAt: resumeAt || 0
    });
  }

  // =========================================================================
  // LIVE STREAMING CONTEXT (Twitch Native HLS + Kick Auto-Fullscreen)
  // =========================================================================
  function renderStreaming() {
    state.detailStack = null;
    setActiveNav('streaming');
    var streamers = Storage.getStreamers();
    var prof = Storage.getActiveProfile();

    var html = '<div class="page-header"><div><h1 class="page-title">Live Streaming</h1>' +
      '<div class="page-sub">Twitch e Kick do perfil <strong>' + esc(prof ? prof.name : '') + '</strong></div></div></div>' +
      '<div class="streamer-add-bar">' +
        '<button id="btn-plat-twitch" class="btn btn-primary focusable" data-plat="twitch">Twitch</button>' +
        '<button id="btn-plat-kick" class="btn focusable" data-plat="kick">Kick</button>' +
        '<input id="streamer-channel-input" class="search-input focusable" style="padding:10px 14px;font-size:17px;" type="text" placeholder="Nome do canal (ex: gaules, coringa)">' +
        '<button id="btn-add-streamer" class="btn btn-primary focusable">+ Adicionar</button>' +
      '</div>';

    if (!streamers.length) {
      html += '<div class="empty-state" style="min-height:240px;">' +
        '<h2>Nenhum streamer adicionado neste perfil</h2>' +
        '<p>Adicione canais da <strong>Twitch</strong> ou da <strong>Kick</strong> acima (ou pelo celular em <strong>' + esc(getSetupUrl()) + '</strong>).</p>' +
      '</div>';
    } else {
      html += '<div class="streamer-grid">';
      streamers.forEach(function (s, idx) {
        var isKick = s.platform === 'kick';
        html += '<div class="streamer-card">' +
          '<div class="streamer-card-top">' +
            '<span class="plat-badge ' + (isKick ? 'kick' : 'twitch') + '">' + (isKick ? 'KICK' : 'TWITCH') + '</span>' +
            '<span class="streamer-handle">@' + esc(s.channel) + '</span>' +
          '</div>' +
          '<div class="streamer-name">' + esc(s.label || s.channel) + '</div>' +
          '<div class="streamer-actions">' +
            '<button class="btn btn-primary focusable" data-play-streamer="' + idx + '">&#9654; Assistir</button>' +
            '<button class="btn btn-danger focusable" data-del-streamer="' + idx + '">Remover</button>' +
          '</div>' +
        '</div>';
      });
      html += '</div>';
    }

    $('view-container').innerHTML = html;

    var selectedPlatform = 'twitch';
    var btnTw = $('btn-plat-twitch');
    var btnKk = $('btn-plat-kick');
    btnTw.onclick = function () { selectedPlatform = 'twitch'; btnTw.classList.add('btn-primary'); btnKk.classList.remove('btn-primary'); };
    btnKk.onclick = function () { selectedPlatform = 'kick'; btnKk.classList.add('btn-primary'); btnTw.classList.remove('btn-primary'); };

    $('btn-add-streamer').onclick = function () {
      var val = ($('streamer-channel-input').value || '').trim();
      if (!val) { showToast('Digite o nome do canal.'); return; }
      if (Storage.addStreamer(selectedPlatform, val, val)) {
        showToast('Canal adicionado!');
        renderStreaming();
      } else {
        showToast('Este canal já está na lista.');
      }
    };

    var playBtns = $('view-container').querySelectorAll('[data-play-streamer]');
    for (var i = 0; i < playBtns.length; i++) {
      playBtns[i].onclick = function () {
        var s = streamers[Number(this.getAttribute('data-play-streamer'))];
        if (!s) return;
        if (s.platform === 'kick') {
          Player.openEmbed('KICK — ' + (s.label || s.channel), 'https://player.kick.com/' + encodeURIComponent(s.channel) + '?autoplay=true');
        } else {
          Player.open({
            type: 'twitch',
            title: s.label || s.channel,
            subtitle: 'Twitch ao Vivo • @' + s.channel,
            url: '/api/twitch?channel=' + encodeURIComponent(s.channel)
          });
        }
      };
    }

    var delBtns = $('view-container').querySelectorAll('[data-del-streamer]');
    for (var j = 0; j < delBtns.length; j++) {
      delBtns[j].onclick = function () {
        var s = streamers[Number(this.getAttribute('data-del-streamer'))];
        if (!s) return;
        Storage.removeStreamer(s.platform, s.channel);
        showToast('Canal removido.');
        renderStreaming();
      };
    }

    if (!Remote.focusFirst('[data-play-streamer]', $('view-container'))) {
      Remote.focus($('streamer-channel-input'));
    }
  }

  // =========================================================================
  // SEARCH VIEW
  // =========================================================================
  function renderSearch() {
    state.detailStack = null;
    setActiveNav('search');

    var keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
    var vkbHtml = keys.map(function (k) {
      return '<button class="vkb-key focusable" data-key="' + k + '">' + k + '</button>';
    }).join('') +
      '<button class="vkb-key focusable" data-key="SPACE">ESPAÇO</button>' +
      '<button class="vkb-key focusable" data-key="DEL">&#9003;</button>' +
      '<button class="vkb-key focusable" data-key="CLEAR">LIMPAR</button>';

    $('view-container').innerHTML =
      '<div class="page-header"><div><h1 class="page-title">Busca</h1>' +
      '<div class="page-sub">Pesquise em Canais, Filmes e Séries</div></div></div>' +
      '<div class="search-bar-row">' +
        '<input id="search-input" class="search-input focusable" type="text" placeholder="Digite o nome..." value="' + esc(state.searchQuery) + '">' +
        '<button id="btn-do-search" class="btn btn-primary focusable">Buscar</button>' +
      '</div>' +
      '<div class="vkb" id="vkb">' + vkbHtml + '</div>' +
      '<div id="search-results"></div>';

    var input = $('search-input');
    input.oninput = function () { state.searchQuery = input.value; };
    $('btn-do-search').onclick = function () { state.searchQuery = input.value.trim(); executeSearch(); };

    var kBtns = $('vkb').querySelectorAll('.vkb-key');
    for (var i = 0; i < kBtns.length; i++) {
      kBtns[i].onclick = function () {
        var k = this.getAttribute('data-key');
        if (k === 'SPACE') input.value += ' ';
        else if (k === 'DEL') input.value = input.value.slice(0, -1);
        else if (k === 'CLEAR') input.value = '';
        else input.value += k;
        state.searchQuery = input.value;
        if (state.searchQuery.trim().length >= 2) executeSearch();
      };
    }

    if (state.searchQuery.trim().length >= 2) executeSearch();
    Remote.focusFirst('.vkb-key', $('vkb'));
  }

  function executeSearch() {
    var q = state.searchQuery.trim().toLowerCase();
    var box = $('search-results');
    if (!box) return;
    if (q.length < 2) { box.innerHTML = '<p style="color:var(--muted);">Digite pelo menos 2 caracteres.</p>'; return; }
    box.innerHTML = '<p style="color:var(--muted);">Buscando...</p>';

    Promise.all([
      Xtream.getLiveStreams().catch(function () { return []; }),
      Xtream.getVodStreams().catch(function () { return []; }),
      Xtream.getSeriesList().catch(function () { return []; })
    ]).then(function (res) {
      var activeProf = Storage.getActiveProfile();
      var livePool = Kids ? Kids.filterChannels(res[0], activeProf) : res[0];
      var vodPool = Kids ? Kids.filterTitles(res[1], activeProf) : res[1];
      var serPool = Kids ? Kids.filterTitles(res[2], activeProf) : res[2];
      var liveHits = livePool.filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 20);
      var vodHits = vodPool.filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 20);
      var serHits = serPool.filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 20);

      if (!liveHits.length && !vodHits.length && !serHits.length) {
        box.innerHTML = '<p style="color:var(--muted);">Nenhum resultado encontrado para "' + esc(state.searchQuery) + '".</p>';
        return;
      }

      var html = '';
      if (liveHits.length) {
        html += '<section class="rail"><div class="rail-title">Canais (' + liveHits.length + ')</div><div class="rail-row">';
        liveHits.forEach(function (ch, idx) {
          html += '<button class="channel-tile focusable" data-sr="live" data-idx="' + idx + '">' +
            (ch.stream_icon ? '<img src="' + esc(ch.stream_icon) + '" referrerpolicy="no-referrer" alt="" onerror="this.style.display=\'none\'">' : '<div style="height:60px;display:flex;align-items:center;">TV</div>') +
            '<div class="tile-name">' + esc(ch.name) + '</div></button>';
        });
        html += '</div></section>';
      }
      if (vodHits.length) {
        html += '<section class="rail"><div class="rail-title">Filmes (' + vodHits.length + ')</div><div class="rail-row">';
        vodHits.forEach(function (v, idx) { html += renderPosterCardHtml(v, 'vod', 'data-sr-vod', idx); });
        html += '</div></section>';
      }
      if (serHits.length) {
        html += '<section class="rail"><div class="rail-title">Séries (' + serHits.length + ')</div><div class="rail-row">';
        serHits.forEach(function (s, idx) { html += renderPosterCardHtml(s, 'series', 'data-sr-ser', idx); });
        html += '</div></section>';
      }

      box.innerHTML = html;
      var lBtns = box.querySelectorAll('[data-sr="live"]');
      for (var i = 0; i < lBtns.length; i++) {
        lBtns[i].onclick = function () {
          var idx = Number(this.getAttribute('data-idx'));
          state.liveFiltered = liveHits;
          state.liveSelectedIdx = idx;
          playLiveChannel(liveHits[idx]);
        };
      }
      var vBtns = box.querySelectorAll('[data-sr-vod]');
      for (var j = 0; j < vBtns.length; j++) {
        vBtns[j].onclick = function () { openVodDetail(vodHits[Number(this.getAttribute('data-sr-vod'))]); };
      }
      var sBtns = box.querySelectorAll('[data-sr-ser]');
      for (var k = 0; k < sBtns.length; k++) {
        sBtns[k].onclick = function () { openSeriesDetail(serHits[Number(this.getAttribute('data-sr-ser'))], false); };
      }
    });
  }

  // =========================================================================
  // SETTINGS VIEW
  // =========================================================================
  function renderSettings() {
    state.detailStack = null;
    setActiveNav('settings');
    var cfg = Xtream.getConfig() || {};
    var u = (state.accountInfo && state.accountInfo.user_info) || {};
    var exp = u.exp_date ? new Date(Number(u.exp_date) * 1000).toLocaleDateString('pt-BR') : '—';
    var bufMode = Storage.getBufferMode();
    var picMode = Storage.getPictureMode();
    var aspMode = Storage.getAspectMode();
    var prof = Storage.getActiveProfile();

    $('view-container').innerHTML =
      '<div class="page-header"><div><h1 class="page-title">Configurações</h1>' +
      '<div class="page-sub">Perfil ativo: <strong>' + esc(prof ? prof.name : '—') + '</strong> • Preferências do player e conta Xtream</div></div></div>' +
      '<div class="settings-grid">' +
        '<div class="settings-card">' +
          '<h3>Reprodução &amp; Imagem</h3>' +
          '<p>Padrões aplicados ao player (também em <strong>&#9881; Opções</strong> durante o vídeo):</p>' +
          '<div style="font-size:14px;font-weight:700;margin-top:6px;">Buffer (Ao Vivo / HLS)</div>' +
          '<div class="buffer-options">' +
            '<button class="btn focusable' + (bufMode === 'low' ? ' btn-primary' : '') + '" data-buf="low">&#9889; Rápido</button>' +
            '<button class="btn focusable' + (bufMode === 'balanced' ? ' btn-primary' : '') + '" data-buf="balanced">Padrão</button>' +
            '<button class="btn focusable' + (bufMode === 'high' ? ' btn-primary' : '') + '" data-buf="high">Alto</button>' +
          '</div>' +
          '<div style="font-size:14px;font-weight:700;margin-top:8px;">Proporção de Tela</div>' +
          '<div class="buffer-options">' +
            '<button class="btn focusable' + (aspMode === 'contain' ? ' btn-primary' : '') + '" data-asp="contain">Ajustar</button>' +
            '<button class="btn focusable' + (aspMode === 'cover' ? ' btn-primary' : '') + '" data-asp="cover">Preencher</button>' +
            '<button class="btn focusable' + (aspMode === 'fill' ? ' btn-primary' : '') + '" data-asp="fill">Esticar</button>' +
          '</div>' +
          '<div style="font-size:14px;font-weight:700;margin-top:8px;">Modo de Imagem</div>' +
          '<div class="buffer-options">' +
            '<button class="btn focusable' + (picMode === 'normal' ? ' btn-primary' : '') + '" data-pic="normal">Padrão</button>' +
            '<button class="btn focusable' + (picMode === 'cinema' ? ' btn-primary' : '') + '" data-pic="cinema">Cinema</button>' +
            '<button class="btn focusable' + (picMode === 'vivid' ? ' btn-primary' : '') + '" data-pic="vivid">Vibrante</button>' +
          '</div>' +
        '</div>' +
        '<div class="settings-card">' +
          '<h3>Conta Xtream Codes</h3>' +
          '<div class="kv-row"><span>Servidor</span><span>' + esc(cfg.server || 'Não configurado') + '</span></div>' +
          '<div class="kv-row"><span>Usuário</span><span>' + esc(cfg.username || '—') + '</span></div>' +
          '<div class="kv-row"><span>Status</span><span>' + esc(u.status || '—') + '</span></div>' +
          '<div class="kv-row"><span>Validade</span><span>' + esc(exp) + '</span></div>' +
          '<div class="kv-row"><span>Conexões</span><span>' + esc((u.active_cons || 0) + ' / ' + (u.max_connections || '—')) + '</span></div>' +
          '<div class="kv-row"><span>Sync Multi-Dispositivo</span><span style="color:var(--ok);">Ativo</span></div>' +
        '</div>' +
        '<div class="settings-card">' +
          '<h3>Dispositivo &amp; Painel Celular</h3>' +
          '<div class="kv-row"><span>Device ID</span><span style="font-family:monospace;color:#38bdf8;font-weight:800;">' + esc(global.LumaDevice ? global.LumaDevice.getDeviceId() : '—') + '</span></div>' +
          '<div class="kv-row"><span>PIN de Pareamento</span><span style="font-family:monospace;color:#fff;font-weight:800;letter-spacing:2px;">' + esc(global.LumaDevice ? global.LumaDevice.getPin() : '—') + '</span></div>' +
          '<p style="margin-top:8px;">Configure conta, perfis e streamers pelo celular em <strong>' + esc(global.location.origin + '/setup.html') + '</strong>:</p>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;">' +
            '<button id="btn-switch-profile" class="btn btn-primary focusable">Trocar Perfil</button>' +
            '<button id="btn-rotate-pin" class="btn focusable">Gerar Novo PIN</button>' +
            '<button id="btn-cfg-reload" class="btn focusable">Recarregar Catálogo</button>' +
            '<button id="btn-cfg-clear-hist" class="btn btn-danger focusable">Limpar Histórico do Perfil</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var bBtns = $('view-container').querySelectorAll('[data-buf]');
    for (var b = 0; b < bBtns.length; b++) {
      bBtns[b].onclick = function () { Storage.setBufferMode(this.getAttribute('data-buf')); showToast('Buffer salvo!'); renderSettings(); };
    }
    var aBtns = $('view-container').querySelectorAll('[data-asp]');
    for (var a = 0; a < aBtns.length; a++) {
      aBtns[a].onclick = function () { Storage.setAspectMode(this.getAttribute('data-asp')); showToast('Proporção salva!'); renderSettings(); };
    }
    var pBtns = $('view-container').querySelectorAll('[data-pic]');
    for (var p = 0; p < pBtns.length; p++) {
      pBtns[p].onclick = function () { Storage.setPictureMode(this.getAttribute('data-pic')); showToast('Modo de imagem salvo!'); renderSettings(); };
    }
    $('btn-switch-profile').onclick = function () { showProfileScreen(false); };
    if ($('btn-rotate-pin')) {
      $('btn-rotate-pin').onclick = function () {
        if (!global.LumaDevice) return;
        global.LumaDevice.rotatePin().then(function () {
          showToast('Novo PIN gerado com sucesso!');
          renderSettings();
        }).catch(function () {
          showToast('Erro ao girar PIN no servidor.');
        });
      };
    }
    $('btn-cfg-reload').onclick = function () { Xtream.clearCache(); showToast('Recarregando...'); boot(); };
    $('btn-cfg-clear-hist').onclick = function () { Storage.clearHistory(); showToast('Histórico deste perfil limpo.'); };
    Remote.focusFirst('.focusable', $('view-container'));
  }

  // =========================================================================
  // NAVIGATION & BOOTSTRAP
  // =========================================================================
  function navigateTo(view) {
    state.view = view;
    if (!Xtream.getConfig() && view !== 'settings' && view !== 'streaming') {
      renderNotConfigured();
      return;
    }
    if (view === 'ondemand') renderOnDemand();
    else if (view === 'live') renderLiveTv();
    else if (view === 'streaming') renderStreaming();
    else if (view === 'search') renderSearch();
    else if (view === 'settings') renderSettings();
  }

  function boot() {
    Promise.all([Xtream.loadConfigFromRouter(), Storage.syncFromRouter()]).then(function (res) {
      var cfg = res[0];
      if (cfg) {
        Xtream.authenticate().then(function (info) { state.accountInfo = info; }).catch(function () {});
      }
      // Always start at Profile Selector Screen (or Create First Profile if none)
      showProfileScreen(false);
    });
  }

  function init() {
    updateClock();
    setInterval(updateClock, 15000);

    var navItems = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < navItems.length; i++) {
      navItems[i].onclick = function () { navigateTo(this.getAttribute('data-nav')); };
    }

    $('topbar-profile-btn').onclick = function () { showProfileScreen(false); };

    Remote.onKey(function (action) {
      if (action !== 'back') return false;
      if (Player.isOpen()) return false;
      if (!$('context-modal').classList.contains('hidden')) {
        closeContextModal();
        Remote.focusFirst('.poster-card', $('view-container'));
        return true;
      }
      if (!$('profile-screen').classList.contains('hidden')) {
        if (Storage.getActiveProfile()) {
          $('profile-screen').classList.add('hidden');
          $('app').classList.remove('hidden');
          Remote.focusFirst('.tab-item.active');
          return true;
        }
        return false;
      }
      if (state.detailStack) {
        navigateTo(state.view);
        return true;
      }
      var cur = Remote.getCurrent();
      if (cur && cur.getAttribute('data-zone') !== 'topbar') {
        Remote.focusFirst('.tab-item.active') || Remote.focusFirst('.tab-item');
        return true;
      }
      return false;
    });

    Player.init({
      onClose: function () {
        if (state.detailStack && state.detailStack.type === 'series') renderSeriesDetailScreen();
        else if (state.detailStack && state.detailStack.type === 'vod') openVodDetail(state.detailStack.item);
        else if (state.view === 'ondemand') renderOnDemand();
        else Remote.focusFirst('.focusable', $('view-container'));
      },
      onZap: function (delta) {
        if (!state.liveFiltered.length) return;
        state.liveSelectedIdx = (state.liveSelectedIdx + delta + state.liveFiltered.length) % state.liveFiltered.length;
        var nextCh = state.liveFiltered[state.liveSelectedIdx];
        showToast('Canal: ' + nextCh.name);
        playLiveChannel(nextCh);
      },
      onNextEpisode: function (series, nextEp) {
        var all = (state.detailStack && state.detailStack.flat) ? state.detailStack.flat.all : [];
        showToast('Reproduzindo T' + nextEp.season + 'E' + nextEp.episode_num + (nextEp.abs_num ? (' (Ep. #' + nextEp.abs_num + ')') : ''));
        playSeriesEpisode(series, nextEp, 0, all);
      },
      onFavChange: function (added) { showToast(added ? 'Adicionado aos Favoritos' : 'Removido dos Favoritos'); },
      onSelectChannel: function (ch, list, idx) {
        state.liveFiltered = list;
        state.liveSelectedIdx = idx;
        showToast('Canal: ' + ch.name);
        playLiveChannel(ch);
      },
      getChannels: function () { return state.liveFiltered; },
      onNotify: function (msg) { showToast(msg); }
    });

    boot();
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
