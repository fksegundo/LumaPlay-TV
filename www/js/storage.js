(function (global) {
  'use strict';

  var KEYS = {
    STATE_V2: 'vs_state_v2',
    LOCAL_CONFIG: 'vs_local_config_v1',
    // Legacy v1 keys for seamless migration into the first profile
    LEGACY_FAV_CH: 'vs_fav_channels_v1',
    LEGACY_FAV_VOD: 'vs_fav_vod_v1',
    LEGACY_FAV_SER: 'vs_fav_series_v1',
    LEGACY_CONT: 'vs_continue_v1',
    LEGACY_EP: 'vs_ep_progress_v1',
    LEGACY_STREAMERS: 'vs_streamers_v1',
    LEGACY_BUF: 'vs_buffer_mode_v1',
    LEGACY_ASP: 'vs_aspect_mode_v1',
    LEGACY_PIC: 'vs_picture_mode_v1'
  };

  var AVATAR_COLORS = [
    '#3b82f6', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#ef4444'
  ];

  var activeProfileId = null;
  var syncTimer = null;

  function readRaw(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeRaw(key, val) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  function emptyProfileData() {
    return {
      favChannels: {},
      favVod: {},
      favSeries: {},
      continueWatching: [],
      episodeProgress: {},
      streamers: []
    };
  }

  function defaultState() {
    var legacyBuf = null, legacyAsp = null, legacyPic = null;
    try {
      legacyBuf = global.localStorage.getItem(KEYS.LEGACY_BUF);
      legacyAsp = global.localStorage.getItem(KEYS.LEGACY_ASP);
      legacyPic = global.localStorage.getItem(KEYS.LEGACY_PIC);
    } catch (e) {}

    return {
      version: 2,
      profiles: [], // [{ id, name, color, createdAt }]
      profileData: {}, // profileId -> emptyProfileData()
      pendingLegacy: collectLegacyData(),
      bufferMode: (legacyBuf === 'low' || legacyBuf === 'high') ? legacyBuf : 'balanced',
      aspectMode: (legacyAsp === 'cover' || legacyAsp === 'fill') ? legacyAsp : 'contain',
      pictureMode: (legacyPic === 'cinema' || legacyPic === 'vivid') ? legacyPic : 'normal',
      updatedAt: 0
    };
  }

  function collectLegacyData() {
    var favCh = readRaw(KEYS.LEGACY_FAV_CH, {});
    var favVod = readRaw(KEYS.LEGACY_FAV_VOD, {});
    var favSer = readRaw(KEYS.LEGACY_FAV_SER, {});
    var cont = readRaw(KEYS.LEGACY_CONT, []);
    var ep = readRaw(KEYS.LEGACY_EP, {});
    var streamers = readRaw(KEYS.LEGACY_STREAMERS, []);
    var hasAny = Object.keys(favCh).length || Object.keys(favVod).length ||
      Object.keys(favSer).length || cont.length || streamers.length;
    if (!hasAny) return null;
    return {
      favChannels: favCh,
      favVod: favVod,
      favSeries: favSer,
      continueWatching: cont,
      episodeProgress: ep,
      streamers: streamers
    };
  }

  function loadState() {
    var st = readRaw(KEYS.STATE_V2, null);
    if (!st || st.version !== 2) {
      st = defaultState();
      writeRaw(KEYS.STATE_V2, st);
    }
    if (!Array.isArray(st.profiles)) st.profiles = [];
    if (!st.profileData || typeof st.profileData !== 'object') st.profileData = {};
    return st;
  }

  function saveState(st, skipSync) {
    st.updatedAt = Date.now();
    writeRaw(KEYS.STATE_V2, st);
    if (!skipSync) scheduleRouterSync(st);
  }

  function scheduleRouterSync(st) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      try {
        var payload = st || loadState();
        var headers = global.LumaDevice
          ? global.LumaDevice.authHeaders({ 'Content-Type': 'application/json' })
          : { 'Content-Type': 'application/json' };
        fetch('/api/state', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify(payload)
        }).catch(function () {});
      } catch (e) {}
    }, 900);
  }

  function ensureProfileBucket(st, pid) {
    if (!pid) return emptyProfileData();
    if (!st.profileData[pid]) st.profileData[pid] = emptyProfileData();
    var b = st.profileData[pid];
    if (!b.favChannels) b.favChannels = {};
    if (!b.favVod) b.favVod = {};
    if (!b.favSeries) b.favSeries = {};
    if (!Array.isArray(b.continueWatching)) b.continueWatching = [];
    if (!b.episodeProgress) b.episodeProgress = {};
    if (!Array.isArray(b.streamers)) b.streamers = [];
    return b;
  }

  function getActiveBucket(st) {
    var pid = activeProfileId || (st.profiles[0] && st.profiles[0].id);
    return ensureProfileBucket(st, pid);
  }

  function toggleInMap(map, id, itemData) {
    var sid = String(id);
    if (map[sid]) {
      delete map[sid];
      return false;
    }
    map[sid] = Object.assign({ id: sid, savedAt: Date.now() }, itemData || {});
    return true;
  }

  function listMap(map) {
    return Object.keys(map || {})
      .map(function (k) { return map[k]; })
      .sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
  }

  var Storage = {
    AVATAR_COLORS: AVATAR_COLORS,

    syncFromRouter: function () {
      var headers = global.LumaDevice ? global.LumaDevice.authHeaders() : {};
      return fetch('/api/state', { cache: 'no-store', headers: headers })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (remote) {
          if (!remote || typeof remote !== 'object' || !Object.keys(remote).length) return false;
          var local = loadState();

          // If router still has v1 flat format, keep it in pendingLegacy so first created profile inherits it
          if (remote.version !== 2) {
            var hasRemoteLegacy = (remote.favChannels && Object.keys(remote.favChannels).length) ||
              (remote.continueWatching && remote.continueWatching.length) ||
              (remote.streamers && remote.streamers.length);
            if (hasRemoteLegacy && !local.profiles.length) {
              local.pendingLegacy = {
                favChannels: remote.favChannels || {},
                favVod: remote.favVod || {},
                favSeries: remote.favSeries || {},
                continueWatching: remote.continueWatching || [],
                episodeProgress: remote.episodeProgress || {},
                streamers: remote.streamers || []
              };
            }
            if (remote.bufferMode) local.bufferMode = remote.bufferMode;
            if (remote.aspectMode) local.aspectMode = remote.aspectMode;
            if (remote.pictureMode) local.pictureMode = remote.pictureMode;
            saveState(local, true);
            return true;
          }

          // v2 state from router: merge preferring newer timestamp
          if ((remote.updatedAt || 0) >= (local.updatedAt || 0) || !local.profiles.length) {
            writeRaw(KEYS.STATE_V2, remote);
          } else {
            scheduleRouterSync(local);
          }
          return true;
        })
        .catch(function () { return false; });
    },

    // --- Profiles ---
    getProfiles: function () {
      return loadState().profiles;
    },

    getActiveProfile: function () {
      var st = loadState();
      if (!activeProfileId) return null;
      return st.profiles.find(function (p) { return p.id === activeProfileId; }) || null;
    },

    setActiveProfile: function (id) {
      var st = loadState();
      var found = st.profiles.find(function (p) { return p.id === id; });
      if (!found) return null;
      activeProfileId = found.id;
      ensureProfileBucket(st, found.id);
      return found;
    },

    clearActiveProfile: function () {
      activeProfileId = null;
    },

    createProfile: function (name, color, isKids) {
      var clean = String(name || '').trim().slice(0, 24);
      if (!clean) return null;
      var st = loadState();
      var id = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      var prof = {
        id: id,
        name: clean,
        color: color || (isKids ? '#f59e0b' : AVATAR_COLORS[st.profiles.length % AVATAR_COLORS.length]),
        isKids: Boolean(isKids),
        kidsAllowlist: isKids && global.VSKids ? global.VSKids.DEFAULT_ALLOWLIST.slice() : null,
        createdAt: Date.now()
      };
      st.profiles.push(prof);

      // Migrate any legacy v1 data into the very first non-kids profile created
      if (!isKids && st.pendingLegacy) {
        st.profileData[id] = Object.assign(emptyProfileData(), st.pendingLegacy);
        st.pendingLegacy = null;
      } else {
        st.profileData[id] = emptyProfileData();
      }
      saveState(st);
      return prof;
    },

    updateKidsAllowlist: function (profileId, list) {
      var st = loadState();
      var prof = st.profiles.find(function (p) { return p.id === profileId; });
      if (!prof) return false;
      prof.kidsAllowlist = Array.isArray(list) ? list : [];
      saveState(st);
      return true;
    },

    deleteProfile: function (id) {
      var st = loadState();
      st.profiles = st.profiles.filter(function (p) { return p.id !== id; });
      delete st.profileData[id];
      if (activeProfileId === id) activeProfileId = null;
      saveState(st);
    },

    // --- Global Player Preferences ---
    getBufferMode: function () { return loadState().bufferMode || 'balanced'; },
    setBufferMode: function (mode) {
      if (mode !== 'low' && mode !== 'balanced' && mode !== 'high') return;
      var st = loadState();
      st.bufferMode = mode;
      saveState(st);
    },

    getAspectMode: function () { return loadState().aspectMode || 'contain'; },
    setAspectMode: function (mode) {
      if (mode !== 'contain' && mode !== 'cover' && mode !== 'fill') return;
      var st = loadState();
      st.aspectMode = mode;
      saveState(st);
    },

    getPictureMode: function () { return loadState().pictureMode || 'normal'; },
    setPictureMode: function (mode) {
      if (mode !== 'normal' && mode !== 'cinema' && mode !== 'vivid') return;
      var st = loadState();
      st.pictureMode = mode;
      saveState(st);
    },

    // --- Profile-Scoped Favorite Live Channels ---
    toggleFavChannel: function (ch) {
      var st = loadState();
      var b = getActiveBucket(st);
      var added = toggleInMap(b.favChannels, ch.stream_id, {
        stream_id: ch.stream_id,
        name: ch.name,
        stream_icon: ch.stream_icon || '',
        epg_channel_id: ch.epg_channel_id || '',
        category_id: ch.category_id || ''
      });
      saveState(st);
      return added;
    },
    isFavChannel: function (streamId) {
      var st = loadState();
      return Boolean(getActiveBucket(st).favChannels[String(streamId)]);
    },
    getFavChannels: function () {
      var st = loadState();
      return listMap(getActiveBucket(st).favChannels);
    },

    // --- Profile-Scoped Favorite Movies ---
    toggleFavVod: function (vod) {
      var st = loadState();
      var b = getActiveBucket(st);
      var added = toggleInMap(b.favVod, vod.stream_id, {
        stream_id: vod.stream_id,
        name: vod.name,
        stream_icon: vod.stream_icon || '',
        container_extension: vod.container_extension || 'mp4',
        rating: vod.rating || ''
      });
      saveState(st);
      return added;
    },
    isFavVod: function (streamId) {
      var st = loadState();
      return Boolean(getActiveBucket(st).favVod[String(streamId)]);
    },
    getFavVods: function () {
      var st = loadState();
      return listMap(getActiveBucket(st).favVod);
    },

    // --- Profile-Scoped Favorite Series ---
    toggleFavSeries: function (series) {
      var st = loadState();
      var b = getActiveBucket(st);
      var added = toggleInMap(b.favSeries, series.series_id, {
        series_id: series.series_id,
        name: series.name,
        cover: series.cover || '',
        rating: series.rating || ''
      });
      saveState(st);
      return added;
    },
    isFavSeries: function (seriesId) {
      var st = loadState();
      return Boolean(getActiveBucket(st).favSeries[String(seriesId)]);
    },
    getFavSeries: function () {
      var st = loadState();
      return listMap(getActiveBucket(st).favSeries);
    },

    // --- Profile-Scoped Continue Watching ---
    saveVodProgress: function (vod, currentTime, duration) {
      if (!vod || !vod.stream_id || !duration || duration < 30) return;
      var ratio = currentTime / duration;
      var st = loadState();
      var b = getActiveBucket(st);
      var entryId = 'vod:' + vod.stream_id;
      b.continueWatching = b.continueWatching.filter(function (x) { return x.entryId !== entryId; });
      if (ratio < 0.93 && currentTime > 10) {
        b.continueWatching.unshift({
          entryId: entryId,
          type: 'vod',
          id: String(vod.stream_id),
          name: vod.name,
          poster: vod.stream_icon || vod.poster || '',
          ext: vod.container_extension || vod.ext || 'mp4',
          position: Math.floor(currentTime),
          duration: Math.floor(duration),
          updatedAt: Date.now()
        });
      }
      b.continueWatching = b.continueWatching.slice(0, 30);
      saveState(st);
    },

    saveSeriesProgress: function (series, episode, currentTime, duration) {
      if (!series || !series.series_id || !episode || !episode.id) return;
      var safeDur = duration && duration > 10 ? Math.floor(duration) : 0;
      var safePos = Math.floor(currentTime || 0);
      var ratio = safeDur > 0 ? safePos / safeDur : 0;
      var st = loadState();
      var b = getActiveBucket(st);

      b.episodeProgress[String(episode.id)] = {
        seriesId: String(series.series_id),
        season: String(episode.season || '1'),
        episodeNum: Number(episode.episode_num || 1),
        absNum: Number(episode.abs_num || 0),
        position: safePos,
        duration: safeDur,
        completed: ratio >= 0.9,
        updatedAt: Date.now()
      };

      var entryId = 'series:' + series.series_id;
      b.continueWatching = b.continueWatching.filter(function (x) { return x.entryId !== entryId; });
      b.continueWatching.unshift({
        entryId: entryId,
        type: 'series',
        id: String(series.series_id),
        name: series.name,
        poster: series.cover || series.poster || '',
        season: String(episode.season || '1'),
        episodeNum: Number(episode.episode_num || 1),
        absNum: Number(episode.abs_num || 0),
        episodeId: String(episode.id),
        episodeTitle: episode.title || ('Episódio ' + (episode.episode_num || '')),
        ext: episode.container_extension || 'mp4',
        position: safePos,
        duration: safeDur,
        completed: ratio >= 0.9,
        updatedAt: Date.now()
      });
      b.continueWatching = b.continueWatching.slice(0, 30);
      saveState(st);
    },

    getContinueWatching: function () {
      var st = loadState();
      return getActiveBucket(st).continueWatching;
    },

    getVodProgress: function (streamId) {
      var list = this.getContinueWatching();
      return list.find(function (x) { return x.entryId === 'vod:' + streamId; }) || null;
    },

    getSeriesLastState: function (seriesId) {
      var list = this.getContinueWatching();
      return list.find(function (x) { return x.entryId === 'series:' + seriesId; }) || null;
    },

    getEpisodeProgress: function (episodeId) {
      var st = loadState();
      return getActiveBucket(st).episodeProgress[String(episodeId)] || null;
    },

    removeFromContinueWatching: function (entryId) {
      var st = loadState();
      var b = getActiveBucket(st);
      b.continueWatching = b.continueWatching.filter(function (x) { return x.entryId !== entryId; });
      saveState(st);
    },

    clearHistory: function () {
      var st = loadState();
      var b = getActiveBucket(st);
      b.continueWatching = [];
      b.episodeProgress = {};
      saveState(st);
    },

    // --- Profile-Scoped Live Streamers (Twitch & Kick) ---
    getStreamers: function () {
      var st = loadState();
      return getActiveBucket(st).streamers;
    },
    addStreamer: function (platform, channel, label) {
      var cleanP = platform === 'kick' ? 'kick' : 'twitch';
      var cleanCh = String(channel || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (!cleanCh) return false;
      var st = loadState();
      var b = getActiveBucket(st);
      if (b.streamers.some(function (s) { return s.platform === cleanP && s.channel === cleanCh; })) {
        return false;
      }
      b.streamers.unshift({
        platform: cleanP,
        channel: cleanCh,
        label: (label || cleanCh).trim(),
        addedAt: Date.now()
      });
      saveState(st);
      return true;
    },
    removeStreamer: function (platform, channel) {
      var st = loadState();
      var b = getActiveBucket(st);
      b.streamers = b.streamers.filter(function (s) { return !(s.platform === platform && s.channel === channel); });
      saveState(st);
    },

    // Local fallback config cache
    saveLocalConfig: function (cfg) { writeRaw(KEYS.LOCAL_CONFIG, cfg); },
    getLocalConfig: function () { return readRaw(KEYS.LOCAL_CONFIG, null); }
  };

  global.VSStorage = Storage;
})(window);
