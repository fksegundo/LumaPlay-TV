(function (global) {
  'use strict';

  var KEYS = {
    FAV_CHANNELS: 'vs_fav_channels_v1',
    FAV_VOD: 'vs_fav_vod_v1',
    FAV_SERIES: 'vs_fav_series_v1',
    CONTINUE_WATCHING: 'vs_continue_v1',
    EPISODE_PROGRESS: 'vs_ep_progress_v1',
    LOCAL_CONFIG: 'vs_local_config_v1',
    BUFFER_MODE: 'vs_buffer_mode_v1',
    ASPECT_MODE: 'vs_aspect_mode_v1',
    PICTURE_MODE: 'vs_picture_mode_v1',
    STREAMERS: 'vs_streamers_v1'
  };

  var syncTimer = null;
  var routerSyncEnabled = true;

  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, val, skipSync) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      // Ignore quota errors on restricted TV browsers
    }
    if (!skipSync && key !== KEYS.LOCAL_CONFIG) {
      scheduleRouterSync();
    }
  }

  function exportSyncPayload() {
    return {
      favChannels: readJSON(KEYS.FAV_CHANNELS, {}),
      favVod: readJSON(KEYS.FAV_VOD, {}),
      favSeries: readJSON(KEYS.FAV_SERIES, {}),
      continueWatching: readJSON(KEYS.CONTINUE_WATCHING, []),
      episodeProgress: readJSON(KEYS.EPISODE_PROGRESS, {}),
      streamers: readJSON(KEYS.STREAMERS, []),
      bufferMode: Storage.getBufferMode(),
      aspectMode: Storage.getAspectMode(),
      pictureMode: Storage.getPictureMode(),
      updatedAt: Date.now()
    };
  }

  function scheduleRouterSync() {
    if (!routerSyncEnabled) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      try {
        fetch('/cgi-bin/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(exportSyncPayload())
        }).catch(function () {});
      } catch (e) {}
    }, 1200);
  }

  function mergeMaps(localMap, remoteMap) {
    var out = Object.assign({}, remoteMap || {});
    Object.keys(localMap || {}).forEach(function (k) {
      var l = localMap[k];
      var r = out[k];
      if (!r || (l.savedAt || l.updatedAt || 0) >= (r.savedAt || r.updatedAt || 0)) {
        out[k] = l;
      }
    });
    return out;
  }

  function mergeContinue(localList, remoteList) {
    var byId = {};
    (remoteList || []).forEach(function (x) { if (x && x.entryId) byId[x.entryId] = x; });
    (localList || []).forEach(function (x) {
      if (!x || !x.entryId) return;
      var cur = byId[x.entryId];
      if (!cur || (x.updatedAt || 0) >= (cur.updatedAt || 0)) byId[x.entryId] = x;
    });
    return Object.keys(byId)
      .map(function (k) { return byId[k]; })
      .sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); })
      .slice(0, 30);
  }

  function toggleInMap(key, id, itemData) {
    var map = readJSON(key, {});
    var sid = String(id);
    var added = false;
    if (map[sid]) {
      delete map[sid];
    } else {
      map[sid] = Object.assign({ id: sid, savedAt: Date.now() }, itemData || {});
      added = true;
    }
    writeJSON(key, map);
    return added;
  }

  function isInMap(key, id) {
    var map = readJSON(key, {});
    return Boolean(map[String(id)]);
  }

  function listMap(key) {
    var map = readJSON(key, {});
    return Object.keys(map)
      .map(function (k) { return map[k]; })
      .sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
  }

  var Storage = {
    syncFromRouter: function () {
      return fetch('/cgi-bin/state', { cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (remote) {
          if (!remote || typeof remote !== 'object') return false;
          if (!Object.keys(remote).length) {
            // Router has empty state; push local if any
            if (Storage.getContinueWatching().length || Storage.getFavChannels().length) {
              scheduleRouterSync();
            }
            return true;
          }
          writeJSON(KEYS.FAV_CHANNELS, mergeMaps(readJSON(KEYS.FAV_CHANNELS, {}), remote.favChannels), true);
          writeJSON(KEYS.FAV_VOD, mergeMaps(readJSON(KEYS.FAV_VOD, {}), remote.favVod), true);
          writeJSON(KEYS.FAV_SERIES, mergeMaps(readJSON(KEYS.FAV_SERIES, {}), remote.favSeries), true);
          writeJSON(KEYS.CONTINUE_WATCHING, mergeContinue(readJSON(KEYS.CONTINUE_WATCHING, []), remote.continueWatching), true);
          writeJSON(KEYS.EPISODE_PROGRESS, mergeMaps(readJSON(KEYS.EPISODE_PROGRESS, {}), remote.episodeProgress), true);
          if (Array.isArray(remote.streamers) && remote.streamers.length) {
            var localS = readJSON(KEYS.STREAMERS, []);
            var mergedS = remote.streamers.slice();
            localS.forEach(function (ls) {
              var exists = mergedS.some(function (rs) { return rs.platform === ls.platform && rs.channel === ls.channel; });
              if (!exists) mergedS.push(ls);
            });
            writeJSON(KEYS.STREAMERS, mergedS, true);
          }
          if (remote.bufferMode && !global.localStorage.getItem(KEYS.BUFFER_MODE)) {
            try { global.localStorage.setItem(KEYS.BUFFER_MODE, remote.bufferMode); } catch (e) {}
          }
          if (remote.aspectMode && !global.localStorage.getItem(KEYS.ASPECT_MODE)) {
            try { global.localStorage.setItem(KEYS.ASPECT_MODE, remote.aspectMode); } catch (e) {}
          }
          if (remote.pictureMode && !global.localStorage.getItem(KEYS.PICTURE_MODE)) {
            try { global.localStorage.setItem(KEYS.PICTURE_MODE, remote.pictureMode); } catch (e) {}
          }
          return true;
        })
        .catch(function () {
          return false;
        });
    },

    // --- Buffer Mode ('low' | 'balanced' | 'high') ---
    getBufferMode: function () {
      try {
        var v = global.localStorage.getItem(KEYS.BUFFER_MODE);
        if (v === 'low' || v === 'balanced' || v === 'high') return v;
      } catch (e) {}
      return 'balanced';
    },
    setBufferMode: function (mode) {
      if (mode !== 'low' && mode !== 'balanced' && mode !== 'high') return;
      try { global.localStorage.setItem(KEYS.BUFFER_MODE, mode); } catch (e) {}
      scheduleRouterSync();
    },

    // --- Aspect Ratio Mode ('contain' | 'cover' | 'fill') ---
    getAspectMode: function () {
      try {
        var v = global.localStorage.getItem(KEYS.ASPECT_MODE);
        if (v === 'contain' || v === 'cover' || v === 'fill') return v;
      } catch (e) {}
      return 'contain';
    },
    setAspectMode: function (mode) {
      if (mode !== 'contain' && mode !== 'cover' && mode !== 'fill') return;
      try { global.localStorage.setItem(KEYS.ASPECT_MODE, mode); } catch (e) {}
      scheduleRouterSync();
    },

    // --- Picture Mode ('normal' | 'cinema' | 'vivid') ---
    getPictureMode: function () {
      try {
        var v = global.localStorage.getItem(KEYS.PICTURE_MODE);
        if (v === 'normal' || v === 'cinema' || v === 'vivid') return v;
      } catch (e) {}
      return 'normal';
    },
    setPictureMode: function (mode) {
      if (mode !== 'normal' && mode !== 'cinema' && mode !== 'vivid') return;
      try { global.localStorage.setItem(KEYS.PICTURE_MODE, mode); } catch (e) {}
      scheduleRouterSync();
    },

    // --- Live Streamers (Twitch & Kick) ---
    getStreamers: function () {
      return readJSON(KEYS.STREAMERS, []);
    },
    addStreamer: function (platform, channel, label) {
      var cleanP = platform === 'kick' ? 'kick' : 'twitch';
      var cleanCh = String(channel || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (!cleanCh) return false;
      var list = readJSON(KEYS.STREAMERS, []);
      if (list.some(function (s) { return s.platform === cleanP && s.channel === cleanCh; })) {
        return false;
      }
      list.unshift({
        platform: cleanP,
        channel: cleanCh,
        label: (label || cleanCh).trim(),
        addedAt: Date.now()
      });
      writeJSON(KEYS.STREAMERS, list);
      return true;
    },
    removeStreamer: function (platform, channel) {
      var list = readJSON(KEYS.STREAMERS, []);
      var next = list.filter(function (s) { return !(s.platform === platform && s.channel === channel); });
      writeJSON(KEYS.STREAMERS, next);
    },

    // --- Favorite Live Channels ---
    toggleFavChannel: function (ch) {
      return toggleInMap(KEYS.FAV_CHANNELS, ch.stream_id, {
        stream_id: ch.stream_id,
        name: ch.name,
        stream_icon: ch.stream_icon || '',
        epg_channel_id: ch.epg_channel_id || '',
        category_id: ch.category_id || ''
      });
    },
    isFavChannel: function (streamId) {
      return isInMap(KEYS.FAV_CHANNELS, streamId);
    },
    getFavChannels: function () {
      return listMap(KEYS.FAV_CHANNELS);
    },

    // --- Favorite Movies (VOD) ---
    toggleFavVod: function (vod) {
      return toggleInMap(KEYS.FAV_VOD, vod.stream_id, {
        stream_id: vod.stream_id,
        name: vod.name,
        stream_icon: vod.stream_icon || '',
        container_extension: vod.container_extension || 'mp4',
        rating: vod.rating || ''
      });
    },
    isFavVod: function (streamId) {
      return isInMap(KEYS.FAV_VOD, streamId);
    },
    getFavVods: function () {
      return listMap(KEYS.FAV_VOD);
    },

    // --- Favorite Series ---
    toggleFavSeries: function (series) {
      return toggleInMap(KEYS.FAV_SERIES, series.series_id, {
        series_id: series.series_id,
        name: series.name,
        cover: series.cover || '',
        rating: series.rating || ''
      });
    },
    isFavSeries: function (seriesId) {
      return isInMap(KEYS.FAV_SERIES, seriesId);
    },
    getFavSeries: function () {
      return listMap(KEYS.FAV_SERIES);
    },

    // --- Continue Watching (Movies & Series last episode + absolute episode number) ---
    saveVodProgress: function (vod, currentTime, duration) {
      if (!vod || !vod.stream_id || !duration || duration < 30) return;
      var ratio = currentTime / duration;
      var list = readJSON(KEYS.CONTINUE_WATCHING, []);
      var entryId = 'vod:' + vod.stream_id;
      list = list.filter(function (x) { return x.entryId !== entryId; });

      if (ratio < 0.93 && currentTime > 10) {
        list.unshift({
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
      writeJSON(KEYS.CONTINUE_WATCHING, list.slice(0, 30));
    },

    saveSeriesProgress: function (series, episode, currentTime, duration) {
      if (!series || !series.series_id || !episode || !episode.id) return;
      var safeDur = duration && duration > 10 ? Math.floor(duration) : 0;
      var safePos = Math.floor(currentTime || 0);
      var ratio = safeDur > 0 ? safePos / safeDur : 0;

      var epMap = readJSON(KEYS.EPISODE_PROGRESS, {});
      epMap[String(episode.id)] = {
        seriesId: String(series.series_id),
        season: String(episode.season || '1'),
        episodeNum: Number(episode.episode_num || 1),
        absNum: Number(episode.abs_num || 0),
        position: safePos,
        duration: safeDur,
        completed: ratio >= 0.9,
        updatedAt: Date.now()
      };
      writeJSON(KEYS.EPISODE_PROGRESS, epMap, true);

      var list = readJSON(KEYS.CONTINUE_WATCHING, []);
      var entryId = 'series:' + series.series_id;
      list = list.filter(function (x) { return x.entryId !== entryId; });

      list.unshift({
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
      writeJSON(KEYS.CONTINUE_WATCHING, list.slice(0, 30));
    },

    getContinueWatching: function () {
      return readJSON(KEYS.CONTINUE_WATCHING, []);
    },

    getVodProgress: function (streamId) {
      var list = readJSON(KEYS.CONTINUE_WATCHING, []);
      var found = list.find(function (x) { return x.entryId === 'vod:' + streamId; });
      return found || null;
    },

    getSeriesLastState: function (seriesId) {
      var list = readJSON(KEYS.CONTINUE_WATCHING, []);
      var found = list.find(function (x) { return x.entryId === 'series:' + seriesId; });
      return found || null;
    },

    getEpisodeProgress: function (episodeId) {
      var epMap = readJSON(KEYS.EPISODE_PROGRESS, {});
      return epMap[String(episodeId)] || null;
    },

    clearHistory: function () {
      writeJSON(KEYS.CONTINUE_WATCHING, [], true);
      writeJSON(KEYS.EPISODE_PROGRESS, {});
    },

    saveLocalConfig: function (cfg) {
      writeJSON(KEYS.LOCAL_CONFIG, cfg, true);
    },
    getLocalConfig: function () {
      return readJSON(KEYS.LOCAL_CONFIG, null);
    }
  };

  global.VSStorage = Storage;
})(window);
