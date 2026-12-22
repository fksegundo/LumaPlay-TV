(function (global) {
  'use strict';

  var idCache = {}; // normalizedTitle -> { malId, imdbId }
  var segCache = {}; // key -> [{ type, label, start, end }]

  function cleanTitle(name) {
    return String(name || '')
      .replace(/\s*\(\d{4}\)\s*/g, ' ')
      .replace(/\s*\[[^\]]*\]\s*/g, ' ')
      .replace(/\b(LEG|DUB|DUBLADO|LEGENDADO|4K|FHD|HD|UHD)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function fetchJsonTimeout(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 5000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (timer) clearTimeout(timer);
        return r.ok ? r.json() : null;
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        return null;
      });
  }

  function resolveExternalIds(seriesName, existingImdb) {
    var clean = cleanTitle(seriesName);
    var key = clean.toLowerCase();
    if (idCache[key]) return Promise.resolve(idCache[key]);

    var pMal = fetchJsonTimeout('https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(clean) + '&limit=1', 5000)
      .then(function (d) {
        if (d && Array.isArray(d.data) && d.data[0] && d.data[0].mal_id) {
          return d.data[0].mal_id;
        }
        return null;
      });

    var pImdb = existingImdb
      ? Promise.resolve(existingImdb)
      : fetchJsonTimeout('https://api.tvmaze.com/singlesearch/shows?q=' + encodeURIComponent(clean), 5000)
          .then(function (d) {
            return (d && d.externals && d.externals.imdb) ? d.externals.imdb : null;
          });

    return Promise.all([pMal, pImdb]).then(function (res) {
      var entry = { malId: res[0], imdbId: res[1] };
      idCache[key] = entry;
      return entry;
    });
  }

  function fetchIntroDb(imdbId, season, episodeNum) {
    if (!imdbId) return Promise.resolve([]);
    var url = 'https://api.introdb.app/segments?imdb_id=' + encodeURIComponent(imdbId) +
      '&season=' + encodeURIComponent(season) +
      '&episode=' + encodeURIComponent(episodeNum);
    return fetchJsonTimeout(url, 5000).then(function (d) {
      if (!d) return [];
      var out = [];
      if (d.recap && typeof d.recap.start_sec === 'number' && d.recap.end_sec > d.recap.start_sec) {
        out.push({ type: 'recap', label: 'Pular Recap', start: d.recap.start_sec, end: d.recap.end_sec });
      }
      if (d.intro && typeof d.intro.start_sec === 'number' && d.intro.end_sec > d.intro.start_sec) {
        out.push({ type: 'op', label: 'Pular Abertura', start: d.intro.start_sec, end: d.intro.end_sec });
      }
      if (d.outro && typeof d.outro.start_sec === 'number' && d.outro.end_sec > d.outro.start_sec) {
        out.push({ type: 'ed', label: 'Pular Encerramento', start: d.outro.start_sec, end: d.outro.end_sec });
      }
      return out;
    });
  }

  function fetchAniSkip(malId, epNum) {
    if (!malId || !epNum) return Promise.resolve([]);
    var url = 'https://api.aniskip.com/v2/skip-times/' + encodeURIComponent(malId) + '/' + encodeURIComponent(epNum) +
      '?types[]=op&types[]=ed&types[]=recap&types[]=mixed-op&episodeLength=0';
    return fetchJsonTimeout(url, 5000).then(function (d) {
      if (!d || !d.found || !Array.isArray(d.results)) return [];
      var out = [];
      d.results.forEach(function (r) {
        if (!r || !r.interval || typeof r.interval.startTime !== 'number') return;
        if (r.interval.endTime <= r.interval.startTime) return;
        var t = r.skipType || 'op';
        var label = (t === 'ed' || t === 'mixed-ed')
          ? 'Pular Encerramento'
          : (t === 'recap' ? 'Pular Recap' : 'Pular Abertura');
        out.push({
          type: t,
          label: label,
          start: r.interval.startTime,
          end: r.interval.endTime
        });
      });
      return out;
    });
  }

  var Skip = {
    getSegmentsForEpisode: function (seriesName, season, episodeNum, absNum, existingImdb) {
      var cacheKey = cleanTitle(seriesName).toLowerCase() + '|s' + season + 'e' + episodeNum + '|a' + (absNum || 0);
      if (segCache[cacheKey]) return Promise.resolve(segCache[cacheKey]);

      return resolveExternalIds(seriesName, existingImdb).then(function (ids) {
        var queries = [];
        if (ids.imdbId) queries.push(fetchIntroDb(ids.imdbId, season, episodeNum));
        if (ids.malId) {
          // Try absolute episode number first (essential for long anime like Black Clover), fallback to season episode
          queries.push(
            fetchAniSkip(ids.malId, absNum || episodeNum).then(function (segs) {
              if (segs.length || !absNum || Number(absNum) === Number(episodeNum)) return segs;
              return fetchAniSkip(ids.malId, episodeNum);
            })
          );
        }
        if (!queries.length) return [];
        return Promise.all(queries).then(function (results) {
          // Prefer IntroDB if present, otherwise AniSkip (or first non-empty)
          var merged = [];
          for (var i = 0; i < results.length; i++) {
            if (results[i] && results[i].length) {
              merged = results[i];
              break;
            }
          }
          segCache[cacheKey] = merged;
          return merged;
        });
      }).catch(function () {
        return [];
      });
    }
  };

  global.VSSkip = Skip;
})(window);
