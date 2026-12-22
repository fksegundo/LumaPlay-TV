(function (global) {
  'use strict';

  var hlsScriptPromise = null;
  var hlsInstance = null;
  var currentMedia = null;
  var osdTimer = null;
  var saveTimer = null;
  var stallTimer = null;
  var reconnectAttempts = 0;
  var MAX_RECONNECTS = 3;
  var nextEpShown = false;
  var channelDrawerFavOnly = false;
  var optionsSubmenu = null; // null | 'quality' | 'audio' | 'sub'
  var embedBarTimer = null;
  var skipSegments = [];
  var activeSkipSeg = null;
  var scrubTarget = null;
  var scrubCommitTimer = null;
  var scrubStreak = 0;
  var lastScrubAt = 0;
  var mouseDragging = false;

  var ASPECT_LABELS = { contain: 'Ajustar', cover: 'Preencher', fill: 'Esticar' };
  var ASPECT_ORDER = ['contain', 'cover', 'fill'];

  var PICTURE_LABELS = { normal: 'Padrão', cinema: 'Cinema', vivid: 'Vibrante' };
  var PICTURE_FILTERS = {
    normal: 'none',
    cinema: 'contrast(1.06) saturate(0.96) brightness(0.98)',
    vivid: 'contrast(1.12) saturate(1.18) brightness(1.02)'
  };
  var PICTURE_ORDER = ['normal', 'cinema', 'vivid'];

  var BUFFER_PROFILES = {
    low: {
      label: 'Rápido',
      lowLatencyMode: true,
      liveSyncDurationCount: 2,
      liveMaxLatencyDurationCount: 4,
      maxBufferLength: 10,
      maxMaxBufferLength: 18,
      backBufferLength: 5
    },
    balanced: {
      label: 'Padrão',
      lowLatencyMode: false,
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 8,
      maxBufferLength: 24,
      maxMaxBufferLength: 45,
      backBufferLength: 15
    },
    high: {
      label: 'Alto',
      lowLatencyMode: false,
      liveSyncDurationCount: 6,
      liveMaxLatencyDurationCount: 12,
      maxBufferLength: 60,
      maxMaxBufferLength: 90,
      backBufferLength: 30
    }
  };
  var BUFFER_ORDER = ['low', 'balanced', 'high'];

  var onCloseCallback = null;
  var onZapCallback = null;
  var onNextEpCallback = null;
  var onFavChangeCallback = null;
  var onSelectChannelCallback = null;
  var getChannelsCallback = null;
  var onNotifyCallback = null;

  var PREF_AUDIO_KEY = 'vs_pref_audio_lang_v1';
  var PREF_SUB_KEY = 'vs_pref_sub_lang_v1';

  function $(id) { return document.getElementById(id); }
  function notify(msg) { if (onNotifyCallback) onNotifyCallback(msg); }

  function getPref(key) {
    try { return global.localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function setPref(key, val) {
    try { global.localStorage.setItem(key, val || ''); } catch (e) {}
  }

  function formatTime(sec) {
    if (!sec || isNaN(sec) || !isFinite(sec)) return '00:00';
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var mm = (m < 10 ? '0' : '') + m;
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? (h + ':' + mm + ':' + ss) : (mm + ':' + ss);
  }

  function formatEndsAt(remainingSec) {
    if (!remainingSec || !isFinite(remainingSec) || remainingSec <= 0) return '';
    var end = new Date(Date.now() + remainingSec * 1000);
    var hh = (end.getHours() < 10 ? '0' : '') + end.getHours();
    var mm = (end.getMinutes() < 10 ? '0' : '') + end.getMinutes();
    return 'Termina às ' + hh + ':' + mm;
  }

  function formatTrackLabel(name, lang, idx, fallbackPrefix) {
    var cleanName = (name || '').trim();
    var cleanLang = (lang || '').trim().toUpperCase();
    if (cleanName && cleanLang && cleanName.toUpperCase().indexOf(cleanLang) === -1) {
      return cleanName + ' (' + cleanLang + ')';
    }
    if (cleanName) return cleanName;
    if (cleanLang) return fallbackPrefix + ' ' + cleanLang;
    return fallbackPrefix + ' ' + (idx + 1);
  }

  function loadHlsJs() {
    if (global.Hls) return Promise.resolve(global.Hls);
    if (hlsScriptPromise) return hlsScriptPromise;
    hlsScriptPromise = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js';
      s.async = true;
      s.onload = function () { resolve(global.Hls || null); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
    return hlsScriptPromise;
  }

  function destroyHls() {
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (e) {}
      hlsInstance = null;
    }
  }

  // =========================================================================
  // VISUAL & BUFFER SETTINGS
  // =========================================================================
  function applyVisualSettings() {
    var video = $('video-el');
    if (!video || !global.VSStorage) return;
    video.style.objectFit = global.VSStorage.getAspectMode();
    var pic = global.VSStorage.getPictureMode();
    video.style.filter = PICTURE_FILTERS[pic] || 'none';
  }

  function getBufferProfile() {
    var mode = global.VSStorage ? global.VSStorage.getBufferMode() : 'balanced';
    return BUFFER_PROFILES[mode] || BUFFER_PROFILES.balanced;
  }

  function clearStallWatchdog() {
    clearTimeout(stallTimer);
    stallTimer = null;
  }

  function armStallWatchdog() {
    clearStallWatchdog();
    if (!currentMedia || (currentMedia.type !== 'live' && currentMedia.type !== 'twitch')) return;
    stallTimer = setTimeout(function () {
      if (!Player.isOpen() || !currentMedia) return;
      var video = $('video-el');
      if (video && !video.paused && reconnectAttempts < MAX_RECONNECTS) {
        reconnectAttempts++;
        $('player-loading').classList.remove('hidden');
        $('player-loading-text').textContent = 'Reconectando (' + reconnectAttempts + '/' + MAX_RECONNECTS + ')...';
        notify('Sinal instável — reconectando (' + reconnectAttempts + '/' + MAX_RECONNECTS + ')');
        startPlayback(currentMedia.url, 0);
      }
    }, 8500);
  }

  // =========================================================================
  // TRACKS & QUALITY LEVELS (hls.js + Native)
  // =========================================================================
  function getQualityLevels() {
    if (!hlsInstance || !Array.isArray(hlsInstance.levels) || hlsInstance.levels.length <= 1) return [];
    return hlsInstance.levels.map(function (lvl, idx) {
      var h = lvl.height || 0;
      var fps = lvl.attrs && lvl.attrs['FRAME-RATE'] ? Math.round(parseFloat(lvl.attrs['FRAME-RATE'])) : 0;
      var label = h ? (h + 'p' + (fps >= 50 ? fps : '')) : (lvl.name || ('Nível ' + (idx + 1)));
      if (lvl.bitrate) label += ' • ' + (lvl.bitrate / 1000000).toFixed(1) + ' Mbps';
      return { index: idx, height: h, label: label, active: !hlsInstance.autoLevelEnabled && hlsInstance.currentLevel === idx };
    }).sort(function (a, b) { return b.height - a.height; });
  }

  function getAudioTracks() {
    var list = [];
    if (hlsInstance && Array.isArray(hlsInstance.audioTracks) && hlsInstance.audioTracks.length) {
      for (var i = 0; i < hlsInstance.audioTracks.length; i++) {
        var t = hlsInstance.audioTracks[i];
        list.push({
          source: 'hls', index: i, lang: (t.lang || '').toLowerCase(),
          label: formatTrackLabel(t.name, t.lang, i, 'Áudio'),
          active: hlsInstance.audioTrack === i
        });
      }
      return list;
    }
    var video = $('video-el');
    if (video && video.audioTracks && video.audioTracks.length) {
      for (var j = 0; j < video.audioTracks.length; j++) {
        var nt = video.audioTracks[j];
        list.push({
          source: 'native', index: j, lang: (nt.language || '').toLowerCase(),
          label: formatTrackLabel(nt.label, nt.language, j, 'Áudio'),
          active: Boolean(nt.enabled)
        });
      }
    }
    return list;
  }

  function getSubtitleTracks() {
    var list = [];
    if (hlsInstance && Array.isArray(hlsInstance.subtitleTracks) && hlsInstance.subtitleTracks.length) {
      for (var i = 0; i < hlsInstance.subtitleTracks.length; i++) {
        var t = hlsInstance.subtitleTracks[i];
        list.push({
          source: 'hls', index: i, lang: (t.lang || '').toLowerCase(),
          label: formatTrackLabel(t.name, t.lang, i, 'Legenda'),
          active: hlsInstance.subtitleTrack === i
        });
      }
      return list;
    }
    var video = $('video-el');
    if (video && video.textTracks && video.textTracks.length) {
      for (var j = 0; j < video.textTracks.length; j++) {
        var tt = video.textTracks[j];
        if (tt.kind && tt.kind !== 'subtitles' && tt.kind !== 'captions') continue;
        list.push({
          source: 'native', index: j, lang: (tt.language || '').toLowerCase(),
          label: formatTrackLabel(tt.label, tt.language, j, 'Legenda'),
          active: tt.mode === 'showing'
        });
      }
    }
    return list;
  }

  function selectAudioTrack(track) {
    if (!track) return;
    if (track.source === 'hls' && hlsInstance) {
      hlsInstance.audioTrack = track.index;
    } else if (track.source === 'native') {
      var video = $('video-el');
      if (video && video.audioTracks) {
        for (var i = 0; i < video.audioTracks.length; i++) {
          video.audioTracks[i].enabled = (i === track.index);
        }
      }
    }
    if (track.lang) setPref(PREF_AUDIO_KEY, track.lang);
  }

  function selectSubtitleTrack(track) {
    if (hlsInstance && Array.isArray(hlsInstance.subtitleTracks) && hlsInstance.subtitleTracks.length) {
      if (!track) {
        hlsInstance.subtitleTrack = -1;
        hlsInstance.subtitleDisplay = false;
        setPref(PREF_SUB_KEY, 'off');
      } else {
        hlsInstance.subtitleDisplay = true;
        hlsInstance.subtitleTrack = track.index;
        if (track.lang) setPref(PREF_SUB_KEY, track.lang);
      }
    } else {
      var video = $('video-el');
      if (video && video.textTracks) {
        for (var i = 0; i < video.textTracks.length; i++) {
          var tt = video.textTracks[i];
          if (tt.kind && tt.kind !== 'subtitles' && tt.kind !== 'captions') continue;
          tt.mode = (track && i === track.index) ? 'showing' : 'disabled';
        }
      }
      setPref(PREF_SUB_KEY, track ? (track.lang || '') : 'off');
    }
  }

  function applyPreferredTracks() {
    var prefAudio = getPref(PREF_AUDIO_KEY);
    var audioTracks = getAudioTracks();
    if (prefAudio && audioTracks.length > 1) {
      var matchA = audioTracks.find(function (t) { return t.lang && t.lang.indexOf(prefAudio) === 0; });
      if (matchA && !matchA.active) selectAudioTrack(matchA);
    }
    var prefSub = getPref(PREF_SUB_KEY);
    var subTracks = getSubtitleTracks();
    if (prefSub && subTracks.length) {
      if (prefSub === 'off') selectSubtitleTrack(null);
      else {
        var matchS = subTracks.find(function (t) { return t.lang && t.lang.indexOf(prefSub) === 0; });
        if (matchS && !matchS.active) selectSubtitleTrack(matchS);
      }
    }
  }

  // =========================================================================
  // CONSOLIDATED OPTIONS DRAWER (Quality / Audio / Subtitles / Picture / Aspect / Buffer)
  // =========================================================================
  function renderOptionsDrawer() {
    var drawer = $('track-drawer');
    var listEl = $('track-drawer-list');
    var titleEl = $('track-drawer-title');
    if (!drawer || !listEl) return;

    listEl.innerHTML = '';

    if (optionsSubmenu === 'quality') {
      titleEl.textContent = 'Qualidade de Vídeo';
      var levels = getQualityLevels();
      var autoOn = !hlsInstance || hlsInstance.autoLevelEnabled;
      addDrawerItem(listEl, 'Automática (Recomendado)', autoOn, function () {
        if (hlsInstance) hlsInstance.currentLevel = -1;
        optionsSubmenu = null;
        renderOptionsDrawer();
      });
      levels.forEach(function (lvl) {
        addDrawerItem(listEl, lvl.label, lvl.active, function () {
          if (hlsInstance) hlsInstance.currentLevel = lvl.index;
          optionsSubmenu = null;
          renderOptionsDrawer();
        });
      });
      focusDrawerFirst(drawer);
      return;
    }

    if (optionsSubmenu === 'audio') {
      titleEl.textContent = 'Faixa de Áudio';
      getAudioTracks().forEach(function (t) {
        addDrawerItem(listEl, t.label, t.active, function () {
          selectAudioTrack(t);
          optionsSubmenu = null;
          renderOptionsDrawer();
        });
      });
      focusDrawerFirst(drawer);
      return;
    }

    if (optionsSubmenu === 'sub') {
      titleEl.textContent = 'Legendas';
      var subs = getSubtitleTracks();
      var anyActive = subs.some(function (s) { return s.active; });
      addDrawerItem(listEl, 'Desativadas', !anyActive, function () {
        selectSubtitleTrack(null);
        optionsSubmenu = null;
        renderOptionsDrawer();
      });
      subs.forEach(function (s) {
        addDrawerItem(listEl, s.label, s.active, function () {
          selectSubtitleTrack(s);
          optionsSubmenu = null;
          renderOptionsDrawer();
        });
      });
      focusDrawerFirst(drawer);
      return;
    }

    // Main consolidated Player Settings menu
    titleEl.textContent = 'Opções do Player';

    var levels = getQualityLevels();
    if (levels.length) {
      var curLvl = (!hlsInstance || hlsInstance.autoLevelEnabled)
        ? 'Auto'
        : (levels.find(function (l) { return l.active; }) || { label: 'Auto' }).label;
      addDrawerRow(listEl, 'Qualidade', curLvl, function () {
        optionsSubmenu = 'quality';
        renderOptionsDrawer();
      });
    }

    var audios = getAudioTracks();
    if (audios.length > 1) {
      var curA = audios.find(function (a) { return a.active; });
      addDrawerRow(listEl, 'Áudio', curA ? curA.label : (audios.length + ' faixas'), function () {
        optionsSubmenu = 'audio';
        renderOptionsDrawer();
      });
    }

    var subsList = getSubtitleTracks();
    if (subsList.length > 0) {
      var curS = subsList.find(function (s) { return s.active; });
      addDrawerRow(listEl, 'Legendas', curS ? curS.label : 'Desativadas', function () {
        optionsSubmenu = 'sub';
        renderOptionsDrawer();
      });
    }

    var curAspect = global.VSStorage.getAspectMode();
    addDrawerRow(listEl, 'Proporção de Tela', ASPECT_LABELS[curAspect] || 'Ajustar', function () {
      var nxt = ASPECT_ORDER[(ASPECT_ORDER.indexOf(curAspect) + 1) % ASPECT_ORDER.length];
      global.VSStorage.setAspectMode(nxt);
      applyVisualSettings();
      renderOptionsDrawer();
    });

    var curPic = global.VSStorage.getPictureMode();
    addDrawerRow(listEl, 'Modo de Imagem', PICTURE_LABELS[curPic] || 'Padrão', function () {
      var nxt = PICTURE_ORDER[(PICTURE_ORDER.indexOf(curPic) + 1) % PICTURE_ORDER.length];
      global.VSStorage.setPictureMode(nxt);
      applyVisualSettings();
      renderOptionsDrawer();
    });

    var curBuf = global.VSStorage.getBufferMode();
    addDrawerRow(listEl, 'Buffer (Ao Vivo / HLS)', BUFFER_PROFILES[curBuf].label, function () {
      var nxt = BUFFER_ORDER[(BUFFER_ORDER.indexOf(curBuf) + 1) % BUFFER_ORDER.length];
      global.VSStorage.setBufferMode(nxt);
      notify('Buffer alterado para ' + BUFFER_PROFILES[nxt].label);
      renderOptionsDrawer();
      if (currentMedia && currentMedia.type !== 'embed') {
        var resume = (currentMedia.type === 'live' || currentMedia.type === 'twitch') ? 0 : ($('video-el').currentTime || 0);
        reconnectAttempts = 0;
        startPlayback(currentMedia.url, resume);
      }
    });

    focusDrawerFirst(drawer);
  }

  function addDrawerItem(parent, label, active, onClick) {
    var btn = document.createElement('button');
    btn.className = 'track-item focusable' + (active ? ' active' : '');
    btn.innerHTML = '<span>' + String(label).replace(/</g, '&lt;') + '</span>' + (active ? '<span class="track-check">&#10003;</span>' : '');
    btn.onclick = onClick;
    parent.appendChild(btn);
  }

  function addDrawerRow(parent, label, value, onClick) {
    var btn = document.createElement('button');
    btn.className = 'track-item focusable';
    btn.innerHTML = '<span>' + label + '</span><span class="track-value">' + String(value).replace(/</g, '&lt;') + ' &#8250;</span>';
    btn.onclick = onClick;
    parent.appendChild(btn);
  }

  function focusDrawerFirst(drawer) {
    if (global.VSRemote) {
      global.VSRemote.focusFirst('.track-item.active', drawer) || global.VSRemote.focusFirst('.track-item', drawer);
    }
  }

  function openOptionsDrawer() {
    clearTimeout(osdTimer);
    optionsSubmenu = null;
    $('track-drawer').classList.remove('hidden');
    renderOptionsDrawer();
  }

  function closeOptionsDrawer() {
    optionsSubmenu = null;
    var d = $('track-drawer');
    if (d) d.classList.add('hidden');
    showOsd(true);
  }

  // =========================================================================
  // MINI CHANNEL LIST DRAWER (TiviMate-style for Live TV)
  // =========================================================================
  function renderChannelDrawer() {
    var listEl = $('channel-drawer-list');
    var titleEl = $('channel-drawer-title');
    var favBtn = $('channel-drawer-fav-toggle');
    if (!listEl) return;

    var channels = [];
    if (channelDrawerFavOnly) {
      channels = global.VSStorage.getFavChannels();
      titleEl.textContent = '\u2605 Favoritos (' + channels.length + ')';
      favBtn.textContent = 'Ver Categoria';
    } else {
      channels = getChannelsCallback ? getChannelsCallback() : [];
      titleEl.textContent = 'Canais (' + channels.length + ')';
      favBtn.textContent = '\u2605 Favoritos';
    }

    listEl.innerHTML = '';
    if (!channels.length) {
      listEl.innerHTML = '<p style="color:var(--muted);padding:12px;">Nenhum canal nesta lista.</p>';
      return;
    }

    var curId = currentMedia && currentMedia.item ? String(currentMedia.item.stream_id) : '';
    var activeBtn = null;

    channels.slice(0, 180).forEach(function (ch, idx) {
      var isCurrent = String(ch.stream_id) === curId;
      var isFav = global.VSStorage.isFavChannel(ch.stream_id);
      var btn = document.createElement('button');
      btn.className = 'track-item focusable' + (isCurrent ? ' active' : '');
      btn.innerHTML =
        '<span class="ch-drawer-name">' + (idx + 1) + '. ' + String(ch.name || '').replace(/</g, '&lt;') + '</span>' +
        '<span class="ch-drawer-badges">' + (isFav ? '<span style="color:var(--gold);margin-right:6px;">&#9733;</span>' : '') + (isCurrent ? '<span class="track-check">&#9654;</span>' : '') + '</span>';
      btn.onclick = function () {
        closeChannelDrawer();
        if (onSelectChannelCallback) onSelectChannelCallback(ch, channels, idx);
      };
      listEl.appendChild(btn);
      if (isCurrent) activeBtn = btn;
    });

    if (global.VSRemote) {
      if (activeBtn) global.VSRemote.focus(activeBtn);
      else global.VSRemote.focusFirst('.track-item', $('channel-drawer'));
    }
  }

  function openChannelDrawer() {
    if (!currentMedia || currentMedia.type !== 'live') return;
    hideOsd();
    channelDrawerFavOnly = false;
    $('channel-drawer').classList.remove('hidden');
    renderChannelDrawer();
  }

  function closeChannelDrawer() {
    var d = $('channel-drawer');
    if (d) d.classList.add('hidden');
  }

  function updateResolutionBadge() {
    var video = $('video-el');
    var badge = $('osd-res-badge');
    if (!video || !badge) return;
    var w = video.videoWidth || 0;
    var h = video.videoHeight || 0;
    if (!w && !h) { badge.classList.add('hidden'); return; }
    var label;
    if (w >= 3200 || h >= 2000) label = '4K UHD';
    else if (w >= 2400 || h >= 1400) label = '1440p QHD';
    else if (w >= 1700 || h >= 1000) label = '1080p FHD';
    else if (w >= 1100 || h >= 700) label = '720p HD';
    else label = (h || w) + 'p';
    badge.textContent = label;
    badge.classList.remove('hidden');
  }

  function updateFavButton() {
    var btn = $('osd-fav-btn');
    if (!btn || !currentMedia) return;
    if (currentMedia.type === 'twitch') {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    var isFav = false;
    if (currentMedia.type === 'live') isFav = global.VSStorage.isFavChannel(currentMedia.item.stream_id);
    else if (currentMedia.type === 'vod') isFav = global.VSStorage.isFavVod(currentMedia.item.stream_id);
    else if (currentMedia.type === 'series') isFav = global.VSStorage.isFavSeries(currentMedia.series.series_id);
    btn.textContent = isFav ? '\u2605 Favorito' : '\u2606 Favoritar';
  }

  function showOsd(focusBtn) {
    var osd = $('player-osd');
    if (!osd) return;
    osd.classList.remove('hidden');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(hideOsd, 6000);
    if (focusBtn && global.VSRemote) global.VSRemote.focus($('osd-play-btn'));
  }

  function updateProgressVisual(cur, dur) {
    var pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    $('osd-time-cur').textContent = formatTime(cur);
    $('osd-time-dur').textContent = formatTime(dur);
    $('osd-bar-fill').style.width = pct + '%';
    var thumb = $('osd-bar-thumb');
    if (thumb) thumb.style.left = pct + '%';
    var tip = $('osd-bar-tooltip');
    if (tip) tip.textContent = formatTime(cur);
  }

  function commitScrub() {
    clearTimeout(scrubCommitTimer);
    scrubCommitTimer = null;
    if (scrubTarget === null) return;
    var video = $('video-el');
    if (video && video.duration && isFinite(video.duration)) {
      video.currentTime = Math.max(0, Math.min(video.duration - 1, scrubTarget));
    }
    scrubTarget = null;
    var bar = $('osd-seekbar');
    if (bar) bar.classList.remove('scrubbing');
  }

  function stepScrub(dir) {
    var video = $('video-el');
    if (!video || !video.duration || !isFinite(video.duration)) return;
    var now = Date.now();
    if (now - lastScrubAt < 420) scrubStreak++;
    else scrubStreak = 0;
    lastScrubAt = now;

    // Progressive acceleration when holding/tapping left or right on the progress bar
    var step = 10;
    if (scrubStreak >= 14) step = 120;
    else if (scrubStreak >= 8) step = 60;
    else if (scrubStreak >= 3) step = 30;

    var base = scrubTarget !== null ? scrubTarget : (video.currentTime || 0);
    scrubTarget = Math.max(0, Math.min(video.duration - 1, base + dir * step));
    var bar = $('osd-seekbar');
    if (bar) bar.classList.add('scrubbing');
    updateProgressVisual(scrubTarget, video.duration);

    clearTimeout(osdTimer);
    osdTimer = setTimeout(hideOsd, 6000);
    clearTimeout(scrubCommitTimer);
    scrubCommitTimer = setTimeout(commitScrub, 420);
  }

  function scrubFromClientX(clientX) {
    var bar = $('osd-seekbar');
    var video = $('video-el');
    if (!bar || !video || !video.duration || !isFinite(video.duration)) return;
    var rect = bar.getBoundingClientRect();
    var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    scrubTarget = ratio * video.duration;
    bar.classList.add('scrubbing');
    updateProgressVisual(scrubTarget, video.duration);
  }

  function hideOsd() {
    commitScrub();
    var osd = $('player-osd');
    if (osd) osd.classList.add('hidden');
    clearTimeout(osdTimer);
  }

  function persistProgress() {
    var video = $('video-el');
    if (!video || !currentMedia) return;
    if (currentMedia.type === 'vod') {
      global.VSStorage.saveVodProgress(currentMedia.item, video.currentTime, video.duration);
    } else if (currentMedia.type === 'series') {
      global.VSStorage.saveSeriesProgress(currentMedia.series, currentMedia.episode, video.currentTime, video.duration);
    }
  }

  function showError(msg) {
    clearStallWatchdog();
    $('player-loading').classList.add('hidden');
    $('player-error-msg').textContent = msg || 'Não foi possível reproduzir este conteúdo.';
    $('player-error').classList.remove('hidden');
    if (global.VSRemote) global.VSRemote.focus($('player-retry-btn'));
  }

  function hideError() { $('player-error').classList.add('hidden'); }

  function startPlayback(url, resumeAt) {
    var video = $('video-el');
    destroyHls();
    hideError();
    clearStallWatchdog();
    $('next-ep-banner').classList.add('hidden');
    $('skip-intro-btn').classList.add('hidden');
    $('track-drawer').classList.add('hidden');
    $('osd-res-badge').classList.add('hidden');
    $('osd-ends-at').classList.add('hidden');
    nextEpShown = false;
    activeSkipSeg = null;
    $('player-loading').classList.remove('hidden');
    $('player-loading-text').textContent = 'Conectando ao stream...';
    applyVisualSettings();

    var isHls = /\.m3u8(\?|$)/i.test(url) || url.indexOf('/cgi-bin/twitch') !== -1;
    var prof = getBufferProfile();
    var isLiveLike = currentMedia && (currentMedia.type === 'live' || currentMedia.type === 'twitch');

    function applyResumeAndPlay() {
      if (resumeAt && resumeAt > 5 && !isLiveLike) {
        try { video.currentTime = resumeAt; } catch (e) {}
      }
      applyPreferredTracks();
      var p = video.play();
      if (p && p.catch) p.catch(function () { showOsd(true); });
      armStallWatchdog();
    }

    if (isHls) {
      loadHlsJs().then(function (Hls) {
        if (Hls && Hls.isSupported()) {
          hlsInstance = new Hls({
            enableWorker: true,
            lowLatencyMode: Boolean(isLiveLike && prof.lowLatencyMode),
            liveSyncDurationCount: prof.liveSyncDurationCount,
            liveMaxLatencyDurationCount: prof.liveMaxLatencyDurationCount,
            maxBufferLength: prof.maxBufferLength,
            maxMaxBufferLength: prof.maxMaxBufferLength,
            backBufferLength: prof.backBufferLength
          });
          hlsInstance.loadSource(url);
          hlsInstance.attachMedia(video);
          hlsInstance.on(Hls.Events.MANIFEST_PARSED, function () { applyResumeAndPlay(); });
          hlsInstance.on(Hls.Events.AUDIO_TRACKS_UPDATED, applyPreferredTracks);
          hlsInstance.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, applyPreferredTracks);
          hlsInstance.on(Hls.Events.ERROR, function (ev, data) {
            if (data && data.fatal) {
              if (data.response && data.response.code === 404 && currentMedia && currentMedia.type === 'twitch') {
                destroyHls();
                showError('Este canal da Twitch está offline no momento.');
                return;
              }
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hlsInstance.startLoad();
              else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hlsInstance.recoverMediaError();
              else {
                destroyHls();
                video.src = url;
                applyResumeAndPlay();
              }
            }
          });
        } else {
          video.src = url;
          video.addEventListener('loadedmetadata', function onMeta() {
            video.removeEventListener('loadedmetadata', onMeta);
            applyResumeAndPlay();
          });
        }
      });
    } else {
      video.src = url;
      video.addEventListener('loadedmetadata', function onMeta() {
        video.removeEventListener('loadedmetadata', onMeta);
        applyResumeAndPlay();
      });
    }
  }

  function setupVideoEvents() {
    var video = $('video-el');
    if (!video) return;

    video.addEventListener('loadedmetadata', updateResolutionBadge);
    video.addEventListener('resize', updateResolutionBadge);

    video.addEventListener('playing', function () {
      reconnectAttempts = 0;
      clearStallWatchdog();
      $('player-loading').classList.add('hidden');
      $('osd-play-btn').textContent = '\u275A\u275A Pausar';
      updateResolutionBadge();
    });

    video.addEventListener('waiting', function () {
      $('player-loading').classList.remove('hidden');
      $('player-loading-text').textContent = 'Carregando buffer...';
      armStallWatchdog();
    });

    video.addEventListener('stalled', armStallWatchdog);

    video.addEventListener('pause', function () {
      clearStallWatchdog();
      $('osd-play-btn').textContent = '\u25B6 Reproduzir';
      persistProgress();
    });

    video.addEventListener('timeupdate', function () {
      if (!currentMedia) return;
      if (currentMedia.type === 'live' || currentMedia.type === 'twitch') {
        clearStallWatchdog();
        return;
      }
      var cur = video.currentTime || 0;
      var dur = video.duration || 0;
      if (scrubTarget === null) {
        updateProgressVisual(cur, dur);
      }
      if (dur > 0) {
        var ends = formatEndsAt(dur - cur);
        var endsEl = $('osd-ends-at');
        if (endsEl && ends) {
          endsEl.textContent = ends;
          endsEl.classList.remove('hidden');
        }
        if (currentMedia.type === 'series' && currentMedia.nextEpisode && !nextEpShown && (dur - cur) <= 20 && dur > 60) {
          nextEpShown = true;
          var absTxt = currentMedia.nextEpisode.abs_num ? (' (Ep. #' + currentMedia.nextEpisode.abs_num + ')') : '';
          $('next-ep-title').textContent = 'T' + currentMedia.nextEpisode.season + 'E' + currentMedia.nextEpisode.episode_num + absTxt + ' — ' + (currentMedia.nextEpisode.title || 'Próximo Episódio');
          $('next-ep-banner').classList.remove('hidden');
          if (global.VSRemote) global.VSRemote.focus($('next-ep-play-btn'));
        }

        // Skip Intro / Recap / Outro detection
        if (skipSegments.length) {
          var foundSeg = null;
          for (var si = 0; si < skipSegments.length; si++) {
            var seg = skipSegments[si];
            if (cur >= seg.start && cur < (seg.end - 1.5)) {
              foundSeg = seg;
              break;
            }
          }
          var skipBtn = $('skip-intro-btn');
          if (foundSeg && skipBtn) {
            if (!activeSkipSeg || activeSkipSeg.start !== foundSeg.start) {
              activeSkipSeg = foundSeg;
              skipBtn.textContent = '\u23ED ' + foundSeg.label;
              skipBtn.classList.remove('hidden');
              if ($('player-osd').classList.contains('hidden') && global.VSRemote) {
                global.VSRemote.focus(skipBtn);
              }
            }
          } else if (activeSkipSeg && skipBtn) {
            activeSkipSeg = null;
            skipBtn.classList.add('hidden');
          }
        }
      }
    });

    video.addEventListener('ended', function () {
      persistProgress();
      if (currentMedia && currentMedia.type === 'series' && currentMedia.nextEpisode && onNextEpCallback) {
        onNextEpCallback(currentMedia.series, currentMedia.nextEpisode);
      } else {
        Player.close();
      }
    });

    video.addEventListener('error', function () {
      if (!currentMedia || currentMedia.type === 'embed') return;
      if ((currentMedia.type === 'live' || currentMedia.type === 'twitch') && reconnectAttempts < MAX_RECONNECTS) {
        reconnectAttempts++;
        notify('Erro no sinal — reconectando (' + reconnectAttempts + '/' + MAX_RECONNECTS + ')');
        setTimeout(function () {
          if (Player.isOpen() && currentMedia) startPlayback(currentMedia.url, 0);
        }, 1200);
        return;
      }
      showError('Falha ao decodificar ou conectar no stream. Verifique se o canal está online.');
    });

    // Buttons
    $('osd-back-btn').onclick = function () { Player.close(); };
    // Mouse/pointer drag support on seekbar
    var seekbar = $('osd-seekbar');
    if (seekbar) {
      seekbar.addEventListener('mousedown', function (e) {
        if (!currentMedia || currentMedia.type === 'live' || currentMedia.type === 'twitch') return;
        mouseDragging = true;
        scrubFromClientX(e.clientX);
      });
      document.addEventListener('mousemove', function (e) {
        if (!mouseDragging) return;
        scrubFromClientX(e.clientX);
      });
      document.addEventListener('mouseup', function () {
        if (!mouseDragging) return;
        mouseDragging = false;
        commitScrub();
      });
    }
    $('embed-close-btn').onclick = function () { Player.close(); };
    $('osd-play-btn').onclick = function () { Player.togglePlay(); showOsd(false); };
    $('osd-rw-btn').onclick = function () { Player.seek(-15); showOsd(false); };
    $('osd-ff-btn').onclick = function () { Player.seek(15); showOsd(false); };
    $('osd-prev-ch-btn').onclick = function () { if (onZapCallback) onZapCallback(-1); };
    $('osd-next-ch-btn').onclick = function () { if (onZapCallback) onZapCallback(1); };
    $('osd-ch-list-btn').onclick = function () { openChannelDrawer(); };
    $('channel-drawer-fav-toggle').onclick = function () {
      channelDrawerFavOnly = !channelDrawerFavOnly;
      renderChannelDrawer();
    };
    $('osd-options-btn').onclick = function () { openOptionsDrawer(); };
    $('track-drawer-close').onclick = function () {
      if (optionsSubmenu) { optionsSubmenu = null; renderOptionsDrawer(); }
      else closeOptionsDrawer();
    };
    $('osd-fav-btn').onclick = function () {
      if (!currentMedia) return;
      var added = false;
      if (currentMedia.type === 'live') added = global.VSStorage.toggleFavChannel(currentMedia.item);
      else if (currentMedia.type === 'vod') added = global.VSStorage.toggleFavVod(currentMedia.item);
      else if (currentMedia.type === 'series') added = global.VSStorage.toggleFavSeries(currentMedia.series);
      updateFavButton();
      if (onFavChangeCallback) onFavChangeCallback(added);
      showOsd(false);
    };
    $('osd-next-ep-btn').onclick = function () {
      if (currentMedia && currentMedia.nextEpisode && onNextEpCallback) {
        persistProgress();
        onNextEpCallback(currentMedia.series, currentMedia.nextEpisode);
      }
    };
    $('next-ep-play-btn').onclick = function () {
      if (currentMedia && currentMedia.nextEpisode && onNextEpCallback) {
        persistProgress();
        onNextEpCallback(currentMedia.series, currentMedia.nextEpisode);
      }
    };
    $('next-ep-cancel-btn').onclick = function () { $('next-ep-banner').classList.add('hidden'); };
    $('skip-intro-btn').onclick = function () {
      if (activeSkipSeg) {
        var v = $('video-el');
        if (v) v.currentTime = activeSkipSeg.end;
        notify(activeSkipSeg.label + '!');
        activeSkipSeg = null;
        $('skip-intro-btn').classList.add('hidden');
      }
    };
    $('player-retry-btn').onclick = function () {
      reconnectAttempts = 0;
      if (currentMedia) startPlayback(currentMedia.url, $('video-el').currentTime || currentMedia.resumeAt || 0);
    };
    $('player-close-err-btn').onclick = function () { Player.close(); };

    // Remote control handler while player is open
    global.VSRemote.onKey(function (action) {
      if (!Player.isOpen()) return false;

      var embedVisible = !$('embed-frame-wrap').classList.contains('hidden');
      if (embedVisible) {
        if (action === 'back') { Player.close(); return true; }
        var bar = $('embed-topbar');
        if (bar && bar.classList.contains('autohide')) {
          bar.classList.remove('autohide');
          clearTimeout(embedBarTimer);
          embedBarTimer = setTimeout(function () { bar.classList.add('autohide'); }, 4000);
          if (global.VSRemote) global.VSRemote.focus($('embed-close-btn'));
          return true;
        }
        return false;
      }

      var errVisible = !$('player-error').classList.contains('hidden');
      var drawerVisible = !$('track-drawer').classList.contains('hidden');
      var chDrawerVisible = !$('channel-drawer').classList.contains('hidden');
      var nextVisible = !$('next-ep-banner').classList.contains('hidden');
      var osdVisible = !$('player-osd').classList.contains('hidden');

      if (action === 'back') {
        if (chDrawerVisible) { closeChannelDrawer(); return true; }
        if (drawerVisible) {
          if (optionsSubmenu) { optionsSubmenu = null; renderOptionsDrawer(); }
          else closeOptionsDrawer();
          return true;
        }
        if (nextVisible) { $('next-ep-banner').classList.add('hidden'); return true; }
        if (osdVisible && !errVisible) { hideOsd(); return true; }
        Player.close();
        return true;
      }

      if (errVisible || drawerVisible || chDrawerVisible || nextVisible) return false;

      if (action === 'play_pause') { Player.togglePlay(); showOsd(false); return true; }
      if (action === 'ff') { Player.seek(30); showOsd(false); return true; }
      if (action === 'rw') { Player.seek(-30); showOsd(false); return true; }
      if (action === 'ch_up' && currentMedia && currentMedia.type === 'live') { if (onZapCallback) onZapCallback(-1); return true; }
      if (action === 'ch_down' && currentMedia && currentMedia.type === 'live') { if (onZapCallback) onZapCallback(1); return true; }

      if (!osdVisible) {
        if (action === 'ok' && activeSkipSeg && !$('skip-intro-btn').classList.contains('hidden')) {
          $('skip-intro-btn').click();
          return true;
        }
        if (action === 'left' && currentMedia && currentMedia.type === 'live') { openChannelDrawer(); return true; }
        if (action === 'left' && currentMedia && currentMedia.type !== 'live' && currentMedia.type !== 'twitch') { Player.seek(-15); showOsd(false); return true; }
        if (action === 'right' && currentMedia && currentMedia.type !== 'live' && currentMedia.type !== 'twitch') { Player.seek(15); showOsd(false); return true; }
        if ((action === 'up' || action === 'down') && currentMedia && currentMedia.type === 'live') {
          if (onZapCallback) onZapCallback(action === 'up' ? -1 : 1);
          return true;
        }
        showOsd(true);
        return true;
      }

      // When the progress bar itself is focused in OSD, Left/Right scrubs smoothly & OK confirms immediately
      var seekEl = $('osd-seekbar');
      var onSeekbar = seekEl && (global.VSRemote.getCurrent() === seekEl || document.activeElement === seekEl);
      if (onSeekbar && currentMedia && currentMedia.type !== 'live' && currentMedia.type !== 'twitch') {
        if (action === 'left') { stepScrub(-1); return true; }
        if (action === 'right') { stepScrub(1); return true; }
        if (action === 'ok') { commitScrub(); showOsd(false); return true; }
        if (action === 'down') {
          commitScrub();
          global.VSRemote.focus($('osd-play-btn'));
          return true;
        }
      }

      clearTimeout(osdTimer);
      osdTimer = setTimeout(hideOsd, 6000);
      return false;
    });
  }

  var Player = {
    init: function (hooks) {
      hooks = hooks || {};
      onCloseCallback = hooks.onClose || null;
      onZapCallback = hooks.onZap || null;
      onNextEpCallback = hooks.onNextEpisode || null;
      onFavChangeCallback = hooks.onFavChange || null;
      onSelectChannelCallback = hooks.onSelectChannel || null;
      getChannelsCallback = hooks.getChannels || null;
      onNotifyCallback = hooks.onNotify || null;
      setupVideoEvents();
    },

    isOpen: function () {
      var overlay = $('player-overlay');
      return overlay && !overlay.classList.contains('hidden');
    },

    openEmbed: function (title, iframeUrl) {
      currentMedia = { type: 'embed', title: title, url: iframeUrl };
      $('player-overlay').classList.remove('hidden');
      $('video-el').classList.add('hidden');
      $('player-osd').classList.add('hidden');
      $('player-loading').classList.add('hidden');
      $('skip-intro-btn').classList.add('hidden');
      $('embed-title').textContent = title;
      $('embed-iframe').src = iframeUrl;
      $('embed-frame-wrap').classList.remove('hidden');
      var bar = $('embed-topbar');
      if (bar) {
        bar.classList.remove('autohide');
        clearTimeout(embedBarTimer);
        embedBarTimer = setTimeout(function () { bar.classList.add('autohide'); }, 2500);
      }
      if (global.VSRemote) global.VSRemote.focus($('embed-close-btn'));
    },

    open: function (media) {
      currentMedia = media;
      reconnectAttempts = 0;
      skipSegments = [];
      activeSkipSeg = null;
      $('skip-intro-btn').classList.add('hidden');
      $('embed-frame-wrap').classList.add('hidden');
      $('embed-iframe').src = 'about:blank';
      $('video-el').classList.remove('hidden');
      $('player-overlay').classList.remove('hidden');

      var isLive = media.type === 'live';
      var isTwitch = media.type === 'twitch';
      var isLiveLike = isLive || isTwitch;
      $('osd-badge').textContent = isTwitch ? 'TWITCH' : (isLive ? 'AO VIVO' : (media.type === 'series' ? 'SÉRIE' : 'FILME'));
      $('osd-badge').className = 'osd-badge' + (isTwitch ? ' twitch' : (isLive ? '' : ' vod'));
      $('osd-title').textContent = media.title || '';
      $('osd-subtitle').textContent = media.subtitle || '';

      $('osd-progress-wrap').classList.toggle('hidden', isLiveLike);
      $('osd-rw-btn').classList.toggle('hidden', isLiveLike);
      $('osd-ff-btn').classList.toggle('hidden', isLiveLike);
      $('osd-prev-ch-btn').classList.toggle('hidden', !isLive);
      $('osd-next-ch-btn').classList.toggle('hidden', !isLive);
      $('osd-ch-list-btn').classList.toggle('hidden', !isLive);
      $('osd-next-ep-btn').classList.toggle('hidden', !(media.type === 'series' && media.nextEpisode));

      closeChannelDrawer();
      updateFavButton();
      showOsd(true);

      clearInterval(saveTimer);
      if (!isLiveLike) saveTimer = setInterval(persistProgress, 10000);

      // Fetch Skip Intro / Recap / Outro timestamps in background (AniSkip + IntroDB)
      if (media.type === 'series' && global.VSSkip && media.series && media.episode) {
        var reqMedia = media;
        global.VSSkip.getSegmentsForEpisode(
          media.series.name,
          media.episode.season,
          media.episode.episode_num,
          media.episode.abs_num,
          media.imdbId || ''
        ).then(function (segs) {
          if (currentMedia === reqMedia && Array.isArray(segs) && segs.length) {
            skipSegments = segs;
          }
        });
      }

      startPlayback(media.url, media.resumeAt || 0);
    },

    togglePlay: function () {
      var video = $('video-el');
      if (!video) return;
      if (video.paused) video.play().catch(function () {});
      else video.pause();
    },

    seek: function (deltaSec) {
      var video = $('video-el');
      if (!video || !currentMedia || currentMedia.type === 'live' || currentMedia.type === 'twitch') return;
      if (!video.duration || isNaN(video.duration)) return;
      video.currentTime = Math.max(0, Math.min(video.duration - 1, video.currentTime + deltaSec));
    },

    close: function () {
      persistProgress();
      clearInterval(saveTimer);
      clearTimeout(osdTimer);
      clearTimeout(embedBarTimer);
      clearStallWatchdog();
      destroyHls();
      skipSegments = [];
      activeSkipSeg = null;
      $('skip-intro-btn').classList.add('hidden');
      var video = $('video-el');
      if (video) {
        try { video.pause(); } catch (e) {}
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        video.classList.remove('hidden');
      }
      $('embed-iframe').src = 'about:blank';
      $('embed-frame-wrap').classList.add('hidden');
      $('player-overlay').classList.add('hidden');
      $('next-ep-banner').classList.add('hidden');
      $('track-drawer').classList.add('hidden');
      closeChannelDrawer();
      hideError();
      currentMedia = null;
      if (onCloseCallback) onCloseCallback();
    }
  };

  global.VSPlayer = Player;
})(window);
