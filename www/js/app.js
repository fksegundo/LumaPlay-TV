(function (global) {
  'use strict';

  var Storage = global.VSStorage;
  var Xtream = global.VSXtream;
  var Remote = global.VSRemote;
  var Player = global.VSPlayer;

  var state = {
    view: 'home',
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
    detailStack: null, // { type: 'vod'|'series', item, seriesInfo, season }
    searchQuery: ''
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
    var loc = global.location;
    return loc.origin + '/setup.html';
  }

  function setActiveNav(nav) {
    var items = document.querySelectorAll('.nav-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].getAttribute('data-nav') === nav);
    }
  }

  function renderLoading(text) {
    $('view-container').innerHTML =
      '<div class="loading-screen"><div class="spinner"></div><p>' + esc(text || 'Carregando...') + '</p></div>';
  }

  function renderNotConfigured() {
    var setupUrl = getSetupUrl();
    $('view-container').innerHTML =
      '<div class="empty-state">' +
        '<h2>Nenhuma conta Xtream Codes configurada</h2>' +
        '<p>Para não precisar digitar no controle remoto, abra o endereço abaixo no seu <strong>celular ou PC</strong> conectado na mesma Wi-Fi e salve os dados do seu servidor:</p>' +
        '<div class="setup-url-box">' + esc(setupUrl) + '</div>' +
        '<div style="display:flex;gap:12px;margin-top:8px;">' +
          '<button id="btn-reload-cfg" class="btn btn-primary focusable">Já salvei — Recarregar</button>' +
        '</div>' +
      '</div>';
    $('btn-reload-cfg').onclick = function () { boot(); };
    Remote.focus($('btn-reload-cfg'));
  }

  // =========================================================================
  // HOME VIEW (Continue Watching + Favorite Channels + Favorite VOD/Series)
  // =========================================================================
  function renderHome() {
    state.detailStack = null;
    setActiveNav('home');

    var cont = Storage.getContinueWatching();
    var favCh = Storage.getFavChannels();
    var favVod = Storage.getFavVods();
    var favSer = Storage.getFavSeries();

    var html = '<div class="page-header"><div><h1 class="page-title">Início</h1>' +
      '<div class="page-sub">Acesso rápido aos seus canais favoritos e onde você parou</div></div></div>';

    // Rail 1: Continue Watching
    if (cont.length) {
      html += '<section class="rail"><div class="rail-title">&#9654; Continuar Assistindo</div><div class="rail-row">';
      cont.forEach(function (item, idx) {
        var pct = item.duration > 0 ? Math.min(100, Math.round((item.position / item.duration) * 100)) : 0;
        var absTag = (item.type === 'series' && item.absNum) ? (' • Ep. #' + item.absNum) : '';
        var badge = item.type === 'series'
          ? ('T' + item.season + 'E' + item.episodeNum + absTag + (item.completed ? ' • Concluído' : ''))
          : 'FILME';
        var sub = item.type === 'series'
          ? (item.completed ? 'Abrir para próximo episódio' : (formatRemaining(item.position, item.duration) || item.episodeTitle))
          : formatRemaining(item.position, item.duration);

        html += '<button class="poster-card wide focusable" data-action="continue" data-idx="' + idx + '">' +
          '<div class="poster-thumb">' +
            (item.poster ? '<img src="' + esc(item.poster) + '" loading="lazy" alt="">' : '<div class="poster-fallback">&#9654;</div>') +
            '<span class="poster-badge">' + esc(badge) + '</span>' +
            '<div class="poster-progress-bar"><div class="poster-progress-fill" style="width:' + pct + '%"></div></div>' +
          '</div>' +
          '<div class="poster-info"><div class="poster-title">' + esc(item.name) + '</div>' +
          '<div class="poster-sub">' + esc(sub) + '</div></div></button>';
      });
      html += '</div></section>';
    }

    // Rail 2: Favorite Channels
    html += '<section class="rail"><div class="rail-title">&#9733; Canais Favoritos (' + favCh.length + ')</div>';
    if (favCh.length) {
      html += '<div class="rail-row">';
      favCh.forEach(function (ch, idx) {
        html += '<button class="channel-tile focusable" data-action="play-fav-ch" data-idx="' + idx + '">' +
          (ch.stream_icon ? '<img src="' + esc(ch.stream_icon) + '" loading="lazy" alt="">' : '<div style="height:60px;display:flex;align-items:center;font-size:28px;">&#128250;</div>') +
          '<div class="tile-name">' + esc(ch.name) + '</div></button>';
      });
      html += '</div>';
    } else {
      html += '<p style="color:var(--muted);font-size:16px;">Nenhum canal favorito ainda. Vá em <strong>TV ao Vivo</strong> e marque seus canais com &#9733;.</p>';
    }
    html += '</section>';

    // Rail 3: Favorite Movies & Series
    if (favVod.length || favSer.length) {
      html += '<section class="rail"><div class="rail-title">&#9733; Filmes e Séries Favoritos</div><div class="rail-row">';
      favSer.forEach(function (s, idx) {
        html += '<button class="poster-card focusable" data-action="open-fav-series" data-idx="' + idx + '">' +
          '<div class="poster-thumb">' +
            (s.cover ? '<img src="' + esc(s.cover) + '" loading="lazy" alt="">' : '<div class="poster-fallback">S</div>') +
            '<span class="poster-badge">SÉRIE</span>' +
          '</div>' +
          '<div class="poster-info"><div class="poster-title">' + esc(s.name) + '</div></div></button>';
      });
      favVod.forEach(function (v, idx) {
        html += '<button class="poster-card focusable" data-action="open-fav-vod" data-idx="' + idx + '">' +
          '<div class="poster-thumb">' +
            (v.stream_icon ? '<img src="' + esc(v.stream_icon) + '" loading="lazy" alt="">' : '<div class="poster-fallback">F</div>') +
            '<span class="poster-badge">FILME</span>' +
          '</div>' +
          '<div class="poster-info"><div class="poster-title">' + esc(v.name) + '</div></div></button>';
      });
      html += '</div></section>';
    }

    if (!cont.length && !favCh.length && !favVod.length && !favSer.length) {
      html += '<div class="empty-state" style="min-height:220px;">' +
        '<h2>Tudo pronto!</h2>' +
        '<p>Use o menu à esquerda para abrir <strong>TV ao Vivo</strong>, <strong>Filmes</strong> ou <strong>Séries</strong>. Seus canais favoritos e episódios em andamento aparecerão aqui.</p>' +
      '</div>';
    }

    $('view-container').innerHTML = html;

    // Bind clicks
    var btns = $('view-container').querySelectorAll('[data-action]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].onclick = function () {
        var act = this.getAttribute('data-action');
        var idx = Number(this.getAttribute('data-idx'));
        if (act === 'continue') {
          var entry = cont[idx];
          if (!entry) return;
          if (entry.type === 'vod') {
            playVod({
              stream_id: entry.id,
              name: entry.name,
              stream_icon: entry.poster,
              container_extension: entry.ext
            }, entry.position);
          } else {
            openSeriesDetail({ series_id: entry.id, name: entry.name, cover: entry.poster }, true);
          }
        } else if (act === 'play-fav-ch') {
          state.liveFiltered = favCh;
          state.liveSelectedIdx = idx;
          playLiveChannel(favCh[idx]);
        } else if (act === 'open-fav-series') {
          openSeriesDetail(favSer[idx], false);
        } else if (act === 'open-fav-vod') {
          openVodDetail(favVod[idx]);
        }
      };
    }

    if (!Remote.focusFirst('.focusable', $('view-container'))) {
      Remote.focusFirst('[data-nav="home"]');
    }
  }

  // =========================================================================
  // LIVE TV VIEW (Categories + ★ Favoritos + Channels + EPG)
  // =========================================================================
  function renderLiveTv() {
    state.detailStack = null;
    setActiveNav('live');
    renderLoading('Carregando canais ao vivo...');

    Promise.all([Xtream.getLiveCategories(), Xtream.getLiveStreams()]).then(function (res) {
      var cats = res[0];
      var streams = res[1];
      var favs = Storage.getFavChannels();

      if (state.liveCatId === 'FAV' && !favs.length && cats.length) {
        state.liveCatId = 'ALL';
      }

      var filtered = [];
      if (state.liveCatId === 'FAV') {
        filtered = favs;
      } else if (state.liveCatId === 'ALL') {
        filtered = streams;
      } else {
        filtered = streams.filter(function (s) { return String(s.category_id) === String(state.liveCatId); });
      }
      state.liveFiltered = filtered;

      var html = '<div class="page-header"><div><h1 class="page-title">TV ao Vivo</h1>' +
        '<div class="page-sub">' + filtered.length + ' canais nesta categoria</div></div></div>' +
        '<div class="live-layout">' +
          '<div class="cat-column" id="live-cats"></div>' +
          '<div class="channel-list" id="live-channels"></div>' +
          '<div class="epg-panel" id="live-epg"><p style="color:var(--muted);">Selecione um canal para ver a programação (EPG).</p></div>' +
        '</div>';

      $('view-container').innerHTML = html;

      // Render categories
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

      // Render channels
      var chHtml = '';
      if (!filtered.length) {
        chHtml = '<div class="empty-state" style="min-height:200px;"><p>Nenhum canal encontrado nesta categoria.</p></div>';
      } else {
        var slice = filtered.slice(0, state.liveChannelLimit);
        slice.forEach(function (ch, idx) {
          var isFav = Storage.isFavChannel(ch.stream_id);
          chHtml += '<button class="channel-row focusable" data-ch-idx="' + idx + '">' +
            (ch.stream_icon ? '<img class="channel-logo" src="' + esc(ch.stream_icon) + '" loading="lazy" alt="">' : '<div class="channel-logo" style="display:flex;align-items:center;justify-content:center;">TV</div>') +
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

      var moreBtn = $('btn-more-ch');
      if (moreBtn) {
        moreBtn.onclick = function () {
          state.liveChannelLimit += 120;
          renderLiveTv();
        };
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
        (ch.stream_icon ? '<img class="epg-logo" src="' + esc(ch.stream_icon) + '" alt="">' : '') +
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
          bar +
          '</div>';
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
  // SORT & FILTER HELPERS FOR VOD / SERIES
  // =========================================================================
  function sortAndFilterItems(items, sortMode, filterText, recentField) {
    var list = items.slice();
    var q = (filterText || '').trim().toLowerCase();
    if (q) {
      list = list.filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; });
    }
    if (sortMode === 'recent') {
      list.sort(function (a, b) {
        return Number(b[recentField] || b.added || 0) - Number(a[recentField] || a.added || 0);
      });
    } else if (sortMode === 'rating') {
      list.sort(function (a, b) {
        var ra = parseFloat(a.rating_5based || a.rating || 0) || 0;
        var rb = parseFloat(b.rating_5based || b.rating || 0) || 0;
        return rb - ra;
      });
    } else if (sortMode === 'az') {
      list.sort(function (a, b) {
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
    }
    return list;
  }

  function renderToolbarHtml(kind, sortMode, filterText) {
    var sorts = [
      { id: 'default', label: 'Padrão' },
      { id: 'recent', label: 'Recentes' },
      { id: 'rating', label: 'Melhor Nota' },
      { id: 'az', label: 'A–Z' }
    ];
    return '<div class="catalog-toolbar">' +
      '<input id="' + kind + '-filter-input" class="catalog-filter-input focusable" type="text" placeholder="Filtrar nesta categoria..." value="' + esc(filterText || '') + '">' +
      sorts.map(function (s) {
        return '<button class="sort-btn focusable' + (sortMode === s.id ? ' active' : '') + '" data-sort="' + s.id + '">' + s.label + '</button>';
      }).join('') +
    '</div>';
  }

  // =========================================================================
  // MOVIES (VOD) VIEW
  // =========================================================================
  function renderVod() {
    state.detailStack = null;
    setActiveNav('vod');
    renderLoading('Carregando catálogo de filmes...');

    Promise.all([Xtream.getVodCategories(), Xtream.getVodStreams()]).then(function (res) {
      var cats = res[0];
      var streams = res[1];
      var byCat = state.vodCatId === 'ALL'
        ? streams
        : streams.filter(function (v) { return String(v.category_id) === String(state.vodCatId); });
      var filtered = sortAndFilterItems(byCat, state.vodSort, state.vodFilter, 'added');

      var html = '<div class="page-header"><div><h1 class="page-title">Filmes</h1>' +
        '<div class="page-sub">' + filtered.length + ' títulos</div></div>' +
        renderToolbarHtml('vod', state.vodSort, state.vodFilter) +
        '</div>' +
        '<div class="catalog-layout">' +
          '<div class="cat-column" id="vod-cats"></div>' +
          '<div class="grid-column" id="vod-grid-col"></div>' +
        '</div>';
      $('view-container').innerHTML = html;

      var fInput = $('vod-filter-input');
      if (fInput) {
        fInput.onchange = function () { state.vodFilter = fInput.value; state.vodLimit = 60; renderVod(); };
        fInput.onkeydown = function (e) {
          if (e.key === 'Enter') { state.vodFilter = fInput.value; state.vodLimit = 60; renderVod(); }
        };
      }
      var sBtns = $('view-container').querySelectorAll('[data-sort]');
      for (var s = 0; s < sBtns.length; s++) {
        sBtns[s].onclick = function () {
          state.vodSort = this.getAttribute('data-sort');
          state.vodLimit = 60;
          renderVod();
        };
      }

      var catHtml = '<button class="cat-btn focusable' + (state.vodCatId === 'ALL' ? ' active' : '') + '" data-cat="ALL">Todos (' + streams.length + ')</button>';
      cats.forEach(function (c) {
        catHtml += '<button class="cat-btn focusable' + (String(state.vodCatId) === String(c.category_id) ? ' active' : '') + '" data-cat="' + esc(c.category_id) + '">' + esc(c.category_name) + '</button>';
      });
      $('vod-cats').innerHTML = catHtml;

      var catBtns = $('vod-cats').querySelectorAll('.cat-btn');
      for (var i = 0; i < catBtns.length; i++) {
        catBtns[i].onclick = function () {
          state.vodCatId = this.getAttribute('data-cat');
          state.vodLimit = 60;
          renderVod();
        };
      }

      var slice = filtered.slice(0, state.vodLimit);
      var gridHtml = '<div class="poster-grid">';
      slice.forEach(function (v, idx) {
        var prog = Storage.getVodProgress(v.stream_id);
        var pct = prog && prog.duration > 0 ? Math.min(100, Math.round((prog.position / prog.duration) * 100)) : 0;
        gridHtml += '<button class="poster-card focusable" data-vod-idx="' + idx + '">' +
          '<div class="poster-thumb">' +
            (v.stream_icon ? '<img src="' + esc(v.stream_icon) + '" loading="lazy" alt="">' : '<div class="poster-fallback">&#127916;</div>') +
            (v.rating ? '<span class="poster-badge">&#9733; ' + esc(v.rating) + '</span>' : '') +
            (pct > 0 ? '<div class="poster-progress-bar"><div class="poster-progress-fill" style="width:' + pct + '%"></div></div>' : '') +
          '</div>' +
          '<div class="poster-info"><div class="poster-title">' + esc(v.name) + '</div></div></button>';
      });
      gridHtml += '</div>';
      if (filtered.length > state.vodLimit) {
        gridHtml += '<div class="load-more-wrap"><button id="btn-more-vod" class="btn focusable">Carregar mais filmes</button></div>';
      }
      $('vod-grid-col').innerHTML = gridHtml;

      var cards = $('vod-grid-col').querySelectorAll('[data-vod-idx]');
      for (var j = 0; j < cards.length; j++) {
        cards[j].onclick = function () {
          openVodDetail(slice[Number(this.getAttribute('data-vod-idx'))]);
        };
      }
      var more = $('btn-more-vod');
      if (more) {
        more.onclick = function () {
          state.vodLimit += 60;
          renderVod();
        };
      }

      if (!Remote.focusFirst('.poster-card', $('vod-grid-col'))) {
        Remote.focusFirst('.cat-btn', $('vod-cats'));
      }
    }).catch(function (err) {
      $('view-container').innerHTML = '<div class="empty-state"><h2>Erro ao carregar Filmes</h2><p>' + esc(err.message) + '</p></div>';
    });
  }

  function openVodDetail(vod) {
    state.detailStack = { type: 'vod', item: vod };
    renderLoading('Carregando detalhes do filme...');

    Xtream.getVodInfo(vod.stream_id).catch(function () { return {}; }).then(function (data) {
      var info = (data && data.info) || {};
      var movieData = (data && data.movie_data) || {};
      var merged = Object.assign({}, vod, {
        container_extension: movieData.container_extension || vod.container_extension || 'mp4'
      });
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
                '<button id="btn-fav-vod" class="btn focusable">' + (isFav ? '&#9733; Nos Favoritos' : '&#9734; Favoritar') + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';

      $('detail-back').onclick = function () { navigateTo(state.view); };
      if ($('btn-resume-vod')) {
        $('btn-resume-vod').onclick = function () { playVod(merged, prog.position); };
      }
      $('btn-play-vod').onclick = function () { playVod(merged, 0); };
      $('btn-fav-vod').onclick = function () {
        var added = Storage.toggleFavVod(merged);
        showToast(added ? 'Filme adicionado aos Favoritos' : 'Filme removido dos Favoritos');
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

  // =========================================================================
  // SERIES VIEW (With Smart Last-Episode & Absolute Episode Number)
  // =========================================================================
  function renderSeries() {
    state.detailStack = null;
    setActiveNav('series');
    renderLoading('Carregando catálogo de séries...');

    Promise.all([Xtream.getSeriesCategories(), Xtream.getSeriesList()]).then(function (res) {
      var cats = res[0];
      var list = res[1];
      var byCat = state.seriesCatId === 'ALL'
        ? list
        : list.filter(function (s) { return String(s.category_id) === String(state.seriesCatId); });
      var filtered = sortAndFilterItems(byCat, state.seriesSort, state.seriesFilter, 'last_modified');

      var html = '<div class="page-header"><div><h1 class="page-title">Séries</h1>' +
        '<div class="page-sub">' + filtered.length + ' séries</div></div>' +
        renderToolbarHtml('ser', state.seriesSort, state.seriesFilter) +
        '</div>' +
        '<div class="catalog-layout">' +
          '<div class="cat-column" id="ser-cats"></div>' +
          '<div class="grid-column" id="ser-grid-col"></div>' +
        '</div>';
      $('view-container').innerHTML = html;

      var fInput = $('ser-filter-input');
      if (fInput) {
        fInput.onchange = function () { state.seriesFilter = fInput.value; state.seriesLimit = 60; renderSeries(); };
        fInput.onkeydown = function (e) {
          if (e.key === 'Enter') { state.seriesFilter = fInput.value; state.seriesLimit = 60; renderSeries(); }
        };
      }
      var sBtns = $('view-container').querySelectorAll('[data-sort]');
      for (var s = 0; s < sBtns.length; s++) {
        sBtns[s].onclick = function () {
          state.seriesSort = this.getAttribute('data-sort');
          state.seriesLimit = 60;
          renderSeries();
        };
      }

      var catHtml = '<button class="cat-btn focusable' + (state.seriesCatId === 'ALL' ? ' active' : '') + '" data-cat="ALL">Todas (' + list.length + ')</button>';
      cats.forEach(function (c) {
        catHtml += '<button class="cat-btn focusable' + (String(state.seriesCatId) === String(c.category_id) ? ' active' : '') + '" data-cat="' + esc(c.category_id) + '">' + esc(c.category_name) + '</button>';
      });
      $('ser-cats').innerHTML = catHtml;

      var catBtns = $('ser-cats').querySelectorAll('.cat-btn');
      for (var i = 0; i < catBtns.length; i++) {
        catBtns[i].onclick = function () {
          state.seriesCatId = this.getAttribute('data-cat');
          state.seriesLimit = 60;
          renderSeries();
        };
      }

      var slice = filtered.slice(0, state.seriesLimit);
      var gridHtml = '<div class="poster-grid">';
      slice.forEach(function (s, idx) {
        var last = Storage.getSeriesLastState(s.series_id);
        var lastBadge = last ? ('T' + last.season + 'E' + last.episodeNum + (last.absNum ? (' • #' + last.absNum) : '')) : '';
        gridHtml += '<button class="poster-card focusable" data-ser-idx="' + idx + '">' +
          '<div class="poster-thumb">' +
            (s.cover ? '<img src="' + esc(s.cover) + '" loading="lazy" alt="">' : '<div class="poster-fallback">&#128250;</div>') +
            (lastBadge ? '<span class="poster-badge">' + esc(lastBadge) + '</span>' : (s.rating ? '<span class="poster-badge">&#9733; ' + esc(s.rating) + '</span>' : '')) +
          '</div>' +
          '<div class="poster-info"><div class="poster-title">' + esc(s.name) + '</div></div></button>';
      });
      gridHtml += '</div>';
      if (filtered.length > state.seriesLimit) {
        gridHtml += '<div class="load-more-wrap"><button id="btn-more-ser" class="btn focusable">Carregar mais séries</button></div>';
      }
      $('ser-grid-col').innerHTML = gridHtml;

      var cards = $('ser-grid-col').querySelectorAll('[data-ser-idx]');
      for (var j = 0; j < cards.length; j++) {
        cards[j].onclick = function () {
          openSeriesDetail(slice[Number(this.getAttribute('data-ser-idx'))], false);
        };
      }
      var more = $('btn-more-ser');
      if (more) {
        more.onclick = function () {
          state.seriesLimit += 60;
          renderSeries();
        };
      }

      if (!Remote.focusFirst('.poster-card', $('ser-grid-col'))) {
        Remote.focusFirst('.cat-btn', $('ser-cats'));
      }
    }).catch(function (err) {
      $('view-container').innerHTML = '<div class="empty-state"><h2>Erro ao carregar Séries</h2><p>' + esc(err.message) + '</p></div>';
    });
  }

  function cleanEpisodeTitle(ep, fallbackNum) {
    var raw = (ep.title || (ep.info && ep.info.name) || '').trim();
    // Clean dangling dashes like "Black Clover - S02E02 -" from Xtream providers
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
      return {
        episode: first,
        resumeAt: 0,
        label: 'Assistir T' + first.season + 'E' + first.episode_num + ' (Ep. #' + first.abs_num + ')'
      };
    }

    var idx = -1;
    for (var i = 0; i < allEpisodes.length; i++) {
      if (String(allEpisodes[i].id) === String(last.episodeId)) { idx = i; break; }
    }
    if (idx === -1) {
      return {
        episode: first,
        resumeAt: 0,
        label: 'Assistir T' + first.season + 'E' + first.episode_num + ' (Ep. #' + first.abs_num + ')'
      };
    }

    if (last.completed && allEpisodes[idx + 1]) {
      var nxt = allEpisodes[idx + 1];
      return {
        episode: nxt,
        resumeAt: 0,
        label: 'Próximo: T' + nxt.season + 'E' + nxt.episode_num + ' (Ep. #' + nxt.abs_num + ')'
      };
    }
    var cur = allEpisodes[idx];
    return {
      episode: cur,
      resumeAt: last.position || 0,
      label: 'Continuar T' + cur.season + 'E' + cur.episode_num + ' (Ep. #' + cur.abs_num + ')'
    };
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
            '<button id="btn-ser-fav" class="btn focusable">' + (isFav ? '&#9733; Nos Favoritos' : '&#9734; Favoritar') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    // Season tabs
    html += '<div class="season-tabs" id="season-tabs">';
    flat.seasons.forEach(function (sKey) {
      html += '<button class="btn focusable' + (String(sKey) === String(ctx.season) ? ' btn-primary' : '') + '" data-season="' + esc(sKey) + '">Temporada ' + esc(sKey) + '</button>';
    });
    html += '</div>';

    // Episodes (with Absolute Episode Number + optional plot/duration)
    html += '<div class="episode-list" id="episode-list">';
    seasonEps.forEach(function (rawEp, idx) {
      var ep = (flat.byId && flat.byId[String(rawEp.id)]) || Object.assign({}, rawEp, {
        season: String(ctx.season),
        episode_num: Number(rawEp.episode_num || (idx + 1)),
        abs_num: idx + 1,
        title: cleanEpisodeTitle(rawEp, idx + 1)
      });
      var epProg = Storage.getEpisodeProgress(ep.id);
      var isCurrent = target && target.episode && String(target.episode.id) === String(ep.id);
      var badge = '';
      var subParts = [];
      if (ep.info && ep.info.duration) subParts.push(ep.info.duration);
      if (epProg) {
        if (epProg.completed) {
          badge = '<span class="ep-badge done">Assistido</span>';
        } else if (epProg.position > 10) {
          badge = '<span class="ep-badge">Em andamento</span>';
          subParts.push(formatRemaining(epProg.position, epProg.duration));
        }
      }
      var plot = (ep.info && ep.info.plot) ? '<div class="ep-plot">' + esc(ep.info.plot) + '</div>' : '';
      html += '<button class="episode-row focusable' + (isCurrent ? ' current-ep' : '') + '" data-ep-idx="' + idx + '">' +
        '<div class="ep-num-wrap"><div class="ep-num">T' + esc(ctx.season) + 'E' + esc(ep.episode_num) + '</div>' +
        '<div class="ep-abs">Ep. #' + esc(ep.abs_num) + '</div></div>' +
        '<div class="ep-info"><div class="ep-title">' + esc(ep.title) + '</div>' +
        (subParts.length ? '<div class="ep-status">' + esc(subParts.join(' • ')) + '</div>' : '') +
        plot + '</div>' +
        badge + '</button>';
    });
    html += '</div></div>';

    $('view-container').innerHTML = html;

    $('detail-back').onclick = function () { navigateTo(state.view); };
    if ($('btn-ser-resume') && target) {
      $('btn-ser-resume').onclick = function () {
        playSeriesEpisode(series, target.episode, target.resumeAt, flat.all);
      };
    }
    $('btn-ser-fav').onclick = function () {
      var added = Storage.toggleFavSeries(series);
      showToast(added ? 'Série adicionada aos Favoritos' : 'Série removida dos Favoritos');
      renderSeriesDetailScreen();
    };

    var sBtns = $('season-tabs').querySelectorAll('[data-season]');
    for (var i = 0; i < sBtns.length; i++) {
      sBtns[i].onclick = function () {
        ctx.season = this.getAttribute('data-season');
        renderSeriesDetailScreen();
      };
    }

    var epBtns = $('episode-list').querySelectorAll('[data-ep-idx]');
    for (var j = 0; j < epBtns.length; j++) {
      epBtns[j].onclick = function () {
        var rawEp = seasonEps[Number(this.getAttribute('data-ep-idx'))];
        var ep = (flat.byId && flat.byId[String(rawEp.id)]) || Object.assign({}, rawEp, { season: String(ctx.season) });
        var epProg = Storage.getEpisodeProgress(ep.id);
        var resumeAt = (epProg && !epProg.completed) ? epProg.position : 0;
        playSeriesEpisode(series, ep, resumeAt, flat.all);
      };
    }

    Remote.focus($('btn-ser-resume') || $('detail-back'));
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
  // SEARCH VIEW (Unified across Live, VOD, Series + Virtual Keyboard)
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
    $('btn-do-search').onclick = function () {
      state.searchQuery = input.value.trim();
      executeSearch();
    };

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
    if (q.length < 2) {
      box.innerHTML = '<p style="color:var(--muted);">Digite pelo menos 2 caracteres.</p>';
      return;
    }
    box.innerHTML = '<p style="color:var(--muted);">Buscando...</p>';

    Promise.all([
      Xtream.getLiveStreams().catch(function () { return []; }),
      Xtream.getVodStreams().catch(function () { return []; }),
      Xtream.getSeriesList().catch(function () { return []; })
    ]).then(function (res) {
      var liveHits = res[0].filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 20);
      var vodHits = res[1].filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 20);
      var serHits = res[2].filter(function (x) { return (x.name || '').toLowerCase().indexOf(q) !== -1; }).slice(0, 20);

      if (!liveHits.length && !vodHits.length && !serHits.length) {
        box.innerHTML = '<p style="color:var(--muted);">Nenhum resultado encontrado para "' + esc(state.searchQuery) + '".</p>';
        return;
      }

      var html = '';
      if (liveHits.length) {
        html += '<section class="rail"><div class="rail-title">Canais (' + liveHits.length + ')</div><div class="rail-row">';
        liveHits.forEach(function (ch, idx) {
          html += '<button class="channel-tile focusable" data-sr="live" data-idx="' + idx + '">' +
            (ch.stream_icon ? '<img src="' + esc(ch.stream_icon) + '" alt="">' : '<div style="height:60px;display:flex;align-items:center;">TV</div>') +
            '<div class="tile-name">' + esc(ch.name) + '</div></button>';
        });
        html += '</div></section>';
      }
      if (vodHits.length) {
        html += '<section class="rail"><div class="rail-title">Filmes (' + vodHits.length + ')</div><div class="rail-row">';
        vodHits.forEach(function (v, idx) {
          html += '<button class="poster-card focusable" data-sr="vod" data-idx="' + idx + '">' +
            '<div class="poster-thumb">' + (v.stream_icon ? '<img src="' + esc(v.stream_icon) + '" alt="">' : '<div class="poster-fallback">F</div>') + '</div>' +
            '<div class="poster-info"><div class="poster-title">' + esc(v.name) + '</div></div></button>';
        });
        html += '</div></section>';
      }
      if (serHits.length) {
        html += '<section class="rail"><div class="rail-title">Séries (' + serHits.length + ')</div><div class="rail-row">';
        serHits.forEach(function (s, idx) {
          html += '<button class="poster-card focusable" data-sr="series" data-idx="' + idx + '">' +
            '<div class="poster-thumb">' + (s.cover ? '<img src="' + esc(s.cover) + '" alt="">' : '<div class="poster-fallback">S</div>') + '</div>' +
            '<div class="poster-info"><div class="poster-title">' + esc(s.name) + '</div></div></button>';
        });
        html += '</div></section>';
      }

      box.innerHTML = html;
      var srBtns = box.querySelectorAll('[data-sr]');
      for (var i = 0; i < srBtns.length; i++) {
        srBtns[i].onclick = function () {
          var kind = this.getAttribute('data-sr');
          var idx = Number(this.getAttribute('data-idx'));
          if (kind === 'live') {
            state.liveFiltered = liveHits;
            state.liveSelectedIdx = idx;
            playLiveChannel(liveHits[idx]);
          } else if (kind === 'vod') {
            openVodDetail(vodHits[idx]);
          } else {
            openSeriesDetail(serHits[idx], false);
          }
        };
      }
    });
  }

  // =========================================================================
  // LIVE STREAMING VIEW (Twitch Native HLS + Kick Embed)
  // =========================================================================
  function renderStreaming() {
    state.detailStack = null;
    setActiveNav('streaming');
    var streamers = Storage.getStreamers();

    var html = '<div class="page-header"><div><h1 class="page-title">Live Streaming</h1>' +
      '<div class="page-sub">Twitch (player nativo) e Kick — gerencie seus canais aqui ou pelo celular em /setup.html</div></div></div>' +
      '<div class="streamer-add-bar">' +
        '<button id="btn-plat-twitch" class="btn btn-primary focusable" data-plat="twitch">Twitch</button>' +
        '<button id="btn-plat-kick" class="btn focusable" data-plat="kick">Kick</button>' +
        '<input id="streamer-channel-input" class="search-input focusable" style="padding:10px 14px;font-size:17px;" type="text" placeholder="Nome do canal (ex: gaules, coringa)">' +
        '<button id="btn-add-streamer" class="btn btn-primary focusable">+ Adicionar</button>' +
      '</div>';

    if (!streamers.length) {
      html += '<div class="empty-state" style="min-height:240px;">' +
        '<h2>Nenhum streamer adicionado</h2>' +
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
    btnTw.onclick = function () {
      selectedPlatform = 'twitch';
      btnTw.classList.add('btn-primary');
      btnKk.classList.remove('btn-primary');
    };
    btnKk.onclick = function () {
      selectedPlatform = 'kick';
      btnKk.classList.add('btn-primary');
      btnTw.classList.remove('btn-primary');
    };

    $('btn-add-streamer').onclick = function () {
      var val = ($('streamer-channel-input').value || '').trim();
      if (!val) { showToast('Digite o nome do canal.'); return; }
      if (Storage.addStreamer(selectedPlatform, val, val)) {
        showToast('Canal adicionado em Live Streaming!');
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
            url: '/cgi-bin/twitch?channel=' + encodeURIComponent(s.channel)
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

    $('view-container').innerHTML =
      '<div class="page-header"><div><h1 class="page-title">Configurações</h1>' +
      '<div class="page-sub">Preferências do player (imagem, tela, buffer) e conta Xtream Codes</div></div></div>' +
      '<div class="settings-grid">' +
        '<div class="settings-card">' +
          '<h3>Reprodução &amp; Imagem</h3>' +
          '<p>Padrões aplicados automaticamente ao player (também acessíveis em <strong>&#9881; Opções</strong> durante o vídeo):</p>' +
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
          '<div class="kv-row"><span>Sync OpenWrt</span><span style="color:var(--ok);">Ativo</span></div>' +
        '</div>' +
        '<div class="settings-card">' +
          '<h3>Painel Celular / PC (LAN)</h3>' +
          '<p>Gerencie sua conta Xtream Codes e adicione streamers da Twitch/Kick pelo celular:</p>' +
          '<div class="setup-url-box">' + esc(getSetupUrl()) + '</div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;">' +
            '<button id="btn-cfg-reload" class="btn btn-primary focusable">Recarregar Tudo</button>' +
            '<button id="btn-cfg-clear-hist" class="btn btn-danger focusable">Limpar Histórico</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var bBtns = $('view-container').querySelectorAll('[data-buf]');
    for (var b = 0; b < bBtns.length; b++) {
      bBtns[b].onclick = function () {
        Storage.setBufferMode(this.getAttribute('data-buf'));
        showToast('Buffer salvo!');
        renderSettings();
      };
    }
    var aBtns = $('view-container').querySelectorAll('[data-asp]');
    for (var a = 0; a < aBtns.length; a++) {
      aBtns[a].onclick = function () {
        Storage.setAspectMode(this.getAttribute('data-asp'));
        showToast('Proporção de tela salva!');
        renderSettings();
      };
    }
    var pBtns = $('view-container').querySelectorAll('[data-pic]');
    for (var p = 0; p < pBtns.length; p++) {
      pBtns[p].onclick = function () {
        Storage.setPictureMode(this.getAttribute('data-pic'));
        showToast('Modo de imagem salvo!');
        renderSettings();
      };
    }

    $('btn-cfg-reload').onclick = function () {
      Xtream.clearCache();
      showToast('Recarregando configuração do roteador...');
      boot();
    };
    $('btn-cfg-clear-hist').onclick = function () {
      Storage.clearHistory();
      showToast('Histórico de Continuar Assistindo limpo.');
    };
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
    if (view === 'home') renderHome();
    else if (view === 'live') renderLiveTv();
    else if (view === 'vod') renderVod();
    else if (view === 'series') renderSeries();
    else if (view === 'streaming') renderStreaming();
    else if (view === 'search') renderSearch();
    else if (view === 'settings') renderSettings();
  }

  function boot() {
    renderLoading('Conectando ao roteador OpenWrt...');
    Promise.all([Xtream.loadConfigFromRouter(), Storage.syncFromRouter()]).then(function (res) {
      var cfg = res[0];
      if (!cfg) {
        renderNotConfigured();
        return;
      }
      renderLoading('Validando conta Xtream Codes...');
      return Xtream.authenticate().then(function (info) {
        state.accountInfo = info;
        navigateTo('home');
      }).catch(function (err) {
        $('view-container').innerHTML =
          '<div class="empty-state">' +
            '<h2>Falha ao autenticar no Xtream Codes</h2>' +
            '<p>' + esc(err.message) + '</p>' +
            '<p>Verifique as credenciais em <strong>' + esc(getSetupUrl()) + '</strong>.</p>' +
            '<button id="btn-retry-boot" class="btn btn-primary focusable">Tentar Novamente</button>' +
          '</div>';
        $('btn-retry-boot').onclick = function () { boot(); };
        Remote.focus($('btn-retry-boot'));
      });
    });
  }

  function init() {
    updateClock();
    setInterval(updateClock, 15000);

    // Sidebar clicks
    var navItems = document.querySelectorAll('.nav-item');
    for (var i = 0; i < navItems.length; i++) {
      navItems[i].onclick = function () {
        navigateTo(this.getAttribute('data-nav'));
      };
    }

    // Back key handling outside player
    Remote.onKey(function (action) {
      if (action !== 'back') return false;
      if (Player.isOpen()) return false;
      if (state.detailStack) {
        navigateTo(state.view);
        return true;
      }
      var cur = Remote.getCurrent();
      if (cur && cur.getAttribute('data-zone') !== 'sidebar') {
        Remote.focusFirst('.nav-item.active') || Remote.focusFirst('.nav-item');
        return true;
      }
      return false;
    });

    // Player hooks
    Player.init({
      onClose: function () {
        if (state.detailStack && state.detailStack.type === 'series') {
          renderSeriesDetailScreen();
        } else if (state.detailStack && state.detailStack.type === 'vod') {
          openVodDetail(state.detailStack.item);
        } else if (state.view === 'home') {
          renderHome();
        } else {
          Remote.focusFirst('.focusable', $('view-container'));
        }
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
      onFavChange: function (added) {
        showToast(added ? 'Adicionado aos Favoritos' : 'Removido dos Favoritos');
      },
      onSelectChannel: function (ch, list, idx) {
        state.liveFiltered = list;
        state.liveSelectedIdx = idx;
        showToast('Canal: ' + ch.name);
        playLiveChannel(ch);
      },
      getChannels: function () {
        return state.liveFiltered;
      },
      onNotify: function (msg) {
        showToast(msg);
      }
    });

    boot();
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
