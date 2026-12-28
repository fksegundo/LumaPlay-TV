(function (global) {
  'use strict';

  var config = null;
  var inflight = {};
  var cache = {
    liveCats: null,
    liveStreams: null,
    vodCats: null,
    vodStreams: null,
    seriesCats: null,
    seriesList: null
  };

  function cachedFetch(key, fetcher) {
    if (cache[key]) return Promise.resolve(cache[key]);
    if (inflight[key]) return inflight[key];
    inflight[key] = fetcher().then(function (d) {
      cache[key] = Array.isArray(d) ? d : [];
      delete inflight[key];
      return cache[key];
    }).catch(function (err) {
      delete inflight[key];
      throw err;
    });
    return inflight[key];
  }

  function normalizeServer(url) {
    if (!url) return '';
    return String(url).trim().replace(/\/+$/, '');
  }

  function decodeBase64Utf8(str) {
    if (!str) return '';
    try {
      var bin = atob(str);
      if (typeof TextDecoder !== 'undefined') {
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new TextDecoder('utf-8').decode(bytes);
      }
      return decodeURIComponent(escape(bin));
    } catch (e) {
      return str;
    }
  }

  function buildApiUrl(params) {
    if (!config || !config.server || !config.username || !config.password) {
      throw new Error('Conta Xtream Codes não configurada.');
    }
    var base = normalizeServer(config.server) + '/player_api.php';
    var q = [
      'username=' + encodeURIComponent(config.username),
      'password=' + encodeURIComponent(config.password)
    ];
    if (params) {
      Object.keys(params).forEach(function (k) {
        if (params[k] !== undefined && params[k] !== null && params[k] !== '') {
          q.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
        }
      });
    }
    var target = base + '?' + q.join('&');
    if (config.useProxy !== false) {
      return '/api/proxy?target=' + encodeURIComponent(target);
    }
    return target;
  }

  function fetchJson(url) {
    var headers = global.LumaDevice ? global.LumaDevice.authHeaders() : {};
    return fetch(url, { cache: 'no-store', headers: headers }).then(function (res) {
      if (!res.ok) {
        throw new Error('HTTP ' + res.status + ' ao consultar servidor');
      }
      return res.json();
    });
  }

  var Xtream = {
    setConfig: function (cfg) {
      config = cfg ? {
        server: normalizeServer(cfg.server),
        username: String(cfg.username || '').trim(),
        password: String(cfg.password || '').trim(),
        useProxy: cfg.useProxy !== false,
        tmdbApiKey: String(cfg.tmdbApiKey || '').trim(),
        omdbApiKey: String(cfg.omdbApiKey || '').trim()
      } : null;
      this.clearCache();
    },

    getConfig: function () {
      return config;
    },

    clearCache: function () {
      inflight = {};
      cache.liveCats = null;
      cache.liveStreams = null;
      cache.vodCats = null;
      cache.vodStreams = null;
      cache.seriesCats = null;
      cache.seriesList = null;
    },

    loadConfigFromRouter: function () {
      var headers = global.LumaDevice ? global.LumaDevice.authHeaders() : {};
      return fetch('/api/config', { cache: 'no-store', headers: headers })
        .then(function (res) {
          if (!res.ok) throw new Error('no-router-config');
          return res.json();
        })
        .then(function (data) {
          if (data && data.server && data.username && data.password) {
            Xtream.setConfig(data);
            if (global.VSStorage) global.VSStorage.saveLocalConfig(data);
            return data;
          }
          return null;
        })
        .catch(function () {
          var local = global.VSStorage ? global.VSStorage.getLocalConfig() : null;
          if (local && local.server && local.username && local.password) {
            Xtream.setConfig(local);
            return local;
          }
          return null;
        });
    },

    authenticate: function () {
      return fetchJson(buildApiUrl({})).then(function (data) {
        if (!data || !data.user_info || String(data.user_info.auth) === '0') {
          throw new Error('Usuário ou senha inválidos no servidor Xtream.');
        }
        return data;
      });
    },

    getLiveCategories: function () {
      return cachedFetch('liveCats', function () {
        return fetchJson(buildApiUrl({ action: 'get_live_categories' }));
      });
    },

    getLiveStreams: function () {
      return cachedFetch('liveStreams', function () {
        return fetchJson(buildApiUrl({ action: 'get_live_streams' }));
      });
    },

    getShortEpg: function (streamId, limit) {
      return fetchJson(buildApiUrl({
        action: 'get_short_epg',
        stream_id: streamId,
        limit: limit || 5
      })).then(function (d) {
        var list = (d && Array.isArray(d.epg_listings)) ? d.epg_listings : [];
        return list.map(function (item) {
          return {
            title: decodeBase64Utf8(item.title),
            description: decodeBase64Utf8(item.description),
            start: item.start || '',
            end: item.end || '',
            start_timestamp: Number(item.start_timestamp || 0),
            stop_timestamp: Number(item.stop_timestamp || 0)
          };
        });
      }).catch(function () {
        return [];
      });
    },

    getVodCategories: function () {
      return cachedFetch('vodCats', function () {
        return fetchJson(buildApiUrl({ action: 'get_vod_categories' }));
      });
    },

    getVodStreams: function () {
      return cachedFetch('vodStreams', function () {
        return fetchJson(buildApiUrl({ action: 'get_vod_streams' }));
      });
    },

    getVodInfo: function (vodId) {
      return fetchJson(buildApiUrl({ action: 'get_vod_info', vod_id: vodId }));
    },

    getSeriesCategories: function () {
      return cachedFetch('seriesCats', function () {
        return fetchJson(buildApiUrl({ action: 'get_series_categories' }));
      });
    },

    getSeriesList: function () {
      return cachedFetch('seriesList', function () {
        return fetchJson(buildApiUrl({ action: 'get_series' }));
      });
    },

    getSeriesInfo: function (seriesId) {
      return fetchJson(buildApiUrl({ action: 'get_series_info', series_id: seriesId }));
    },

    // --- Direct Stream URLs (Video goes TV -> Provider directly, never through router CGI) ---
    getLiveUrl: function (streamId, format) {
      var ext = format || 'm3u8';
      return normalizeServer(config.server) + '/live/' +
        encodeURIComponent(config.username) + '/' +
        encodeURIComponent(config.password) + '/' +
        encodeURIComponent(streamId) + '.' + ext;
    },

    getVodUrl: function (streamId, ext) {
      var cleanExt = (ext || 'mp4').replace(/^\./, '');
      return normalizeServer(config.server) + '/movie/' +
        encodeURIComponent(config.username) + '/' +
        encodeURIComponent(config.password) + '/' +
        encodeURIComponent(streamId) + '.' + cleanExt;
    },

    getEpisodeUrl: function (episodeId, ext) {
      var cleanExt = (ext || 'mp4').replace(/^\./, '');
      return normalizeServer(config.server) + '/series/' +
        encodeURIComponent(config.username) + '/' +
        encodeURIComponent(config.password) + '/' +
        encodeURIComponent(episodeId) + '.' + cleanExt;
    }
  };

  global.VSXtream = Xtream;
})(window);
