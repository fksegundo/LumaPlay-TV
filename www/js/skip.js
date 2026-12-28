(function (global) {
  'use strict';

  var idCache = {};       // normalizedTitle -> { malId, imdbId, tvmazeId, tvmazePlot, tvmazeRating }
  var segCache = {};      // key -> [{ type, label, start, end }]
  var metaCache = {};     // key -> { seriesPlot, seriesRating, imdbId, episodes: { epNum -> { title, plot, rating, ratingSource } } }
  var tmdbIdCache = {};   // normalizedTitle -> tmdbShowId

  function cleanTitle(name) {
    return String(name || '')
      .replace(/\s*\(\d{4}\)\s*/g, ' ')
      .replace(/\s*\[[^\]]*\]\s*/g, ' ')
      .replace(/\b(LEG|DUB|DUBLADO|LEGENDADO|4K|FHD|HD|UHD)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripHtml(html) {
    return String(html || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  }

  function proxiedUrl(url) {
    var cfg = global.VSXtream && global.VSXtream.getConfig ? global.VSXtream.getConfig() : null;
    if (!cfg || cfg.useProxy !== false) {
      return '/api/proxy?target=' + encodeURIComponent(url);
    }
    return url;
  }

  function fetchJsonTimeout(url, ms, useProxy) {
    var finalUrl = useProxy ? proxiedUrl(url) : url;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 7000) : null;
    var opts = ctrl ? { signal: ctrl.signal } : {};
    if (useProxy && global.LumaDevice) opts.headers = global.LumaDevice.authHeaders();
    return fetch(finalUrl, opts)
      .then(function (r) {
        if (timer) clearTimeout(timer);
        return r.ok ? r.json() : null;
      })
      .then(function (data) {
        if (data && (data.error === 'upstream_failed' || data.error === 'forbidden_target')) return null;
        return data;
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

    return fetchJsonTimeout('https://api.tvmaze.com/singlesearch/shows?q=' + encodeURIComponent(clean), 6000, true)
      .then(function (d) {
        var imdbId = existingImdb || (d && d.externals && d.externals.imdb) || null;
        var tvmazeId = (d && d.id) || null;
        var tvmazePlot = (d && d.summary) ? stripHtml(d.summary) : '';
        var tvmazeRating = (d && d.rating && d.rating.average) ? String(d.rating.average) : '';

        // Resolve MyAnimeList ID via fast ARM mapping (imdb -> mal_id)
        var pMal = imdbId
          ? fetchJsonTimeout('https://arm.haglund.dev/api/v2/imdb?id=' + encodeURIComponent(imdbId), 5000, true)
              .then(function (arr) {
                if (!Array.isArray(arr) || !arr.length) return null;
                var tvEntry = arr.find(function (x) { return x && x.media === 'TV' && x.myanimelist; }) ||
                              arr.find(function (x) { return x && x.myanimelist; });
                return tvEntry ? tvEntry.myanimelist : null;
              })
          : Promise.resolve(null);

        return pMal.then(function (malId) {
          var entry = {
            malId: malId,
            imdbId: imdbId,
            tvmazeId: tvmazeId,
            tvmazePlot: tvmazePlot,
            tvmazeRating: tvmazeRating
          };
          idCache[key] = entry;
          return entry;
        });
      });
  }

  function fetchIntroDb(imdbId, season, episodeNum) {
    if (!imdbId) return Promise.resolve([]);
    var url = 'https://api.introdb.app/segments?imdb_id=' + encodeURIComponent(imdbId) +
      '&season=' + encodeURIComponent(season) +
      '&episode=' + encodeURIComponent(episodeNum);
    // MUST go through OpenWrt proxy because IntroDB restricts Access-Control-Allow-Origin
    return fetchJsonTimeout(url, 6000, true).then(function (d) {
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
    return fetchJsonTimeout(url, 6000, true).then(function (d) {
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

  function fetchTmdbSeason(seriesName, season, tmdbKey, absStart, absEnd) {
    if (!tmdbKey) return Promise.resolve(null);
    var clean = cleanTitle(seriesName);
    var key = clean.toLowerCase();
    var encKey = encodeURIComponent(tmdbKey);
    var pShow = tmdbIdCache[key]
      ? Promise.resolve(tmdbIdCache[key])
      : fetchJsonTimeout(
          'https://api.themoviedb.org/3/search/tv?api_key=' + encKey +
          '&language=pt-BR&query=' + encodeURIComponent(clean),
          6000,
          true
        ).then(function (d) {
          var first = d && Array.isArray(d.results) && d.results[0];
          if (!first || !first.id) return null;
          return fetchJsonTimeout(
            'https://api.themoviedb.org/3/tv/' + first.id + '?api_key=' + encKey + '&language=pt-BR',
            6000,
            true
          ).then(function (det) {
            var obj = det || first;
            var counts = [];
            if (obj && Array.isArray(obj.seasons)) {
              obj.seasons.forEach(function (s) {
                if (s && s.season_number > 0 && s.episode_count > 0) {
                  counts.push({ num: s.season_number, count: s.episode_count });
                }
              });
              counts.sort(function (a, b) { return a.num - b.num; });
            }
            var info = {
              id: first.id,
              overview: obj.overview || first.overview || '',
              rating: obj.vote_average ? Number(obj.vote_average).toFixed(1) : '',
              counts: counts
            };
            tmdbIdCache[key] = info;
            return info;
          });
        });

    return pShow.then(function (show) {
      if (!show) return null;
      var toFetch = {};
      var reqNum = Number(season);
      if (reqNum > 0) toFetch[reqNum] = true;
      var offsets = {};
      var running = 0;
      (show.counts || []).forEach(function (c) {
        offsets[c.num] = running;
        var sStart = running + 1;
        var sEnd = running + c.count;
        if (absStart && absEnd && sStart <= absEnd && sEnd >= absStart) {
          toFetch[c.num] = true;
        }
        running += c.count;
      });
      var seasonNums = Object.keys(toFetch).map(Number).slice(0, 5);
      return Promise.all(seasonNums.map(function (sn) {
        return fetchJsonTimeout(
          'https://api.themoviedb.org/3/tv/' + show.id + '/season/' + sn +
          '?api_key=' + encKey + '&language=pt-BR',
          6000,
          true
        ).then(function (sd) { return { sn: sn, sd: sd }; });
      })).then(function (results) {
        var eps = {};
        var byAbs = {};
        results.forEach(function (r) {
          var offset = offsets[r.sn] || 0;
          if (r.sd && Array.isArray(r.sd.episodes)) {
            r.sd.episodes.forEach(function (e, idx) {
              if (!e) return;
              var epNum = e.episode_number || (idx + 1);
              var meta = {
                title: e.name || '',
                plot: e.overview || '',
                rating: e.vote_average && e.vote_average > 0 ? Number(e.vote_average).toFixed(1) : '',
                ratingSource: 'TMDB'
              };
              if (r.sn === reqNum) eps[String(epNum)] = meta;
              byAbs[String(offset + idx + 1)] = meta;
            });
          }
        });
        return { seriesPlot: show.overview, seriesRating: show.rating, episodes: eps, episodesByAbs: byAbs };
      });
    });
  }

  function fetchTvMazeSeason(tvmazeId, season) {
    if (!tvmazeId) return Promise.resolve({ episodes: {}, episodesByAbs: {} });
    return fetchJsonTimeout('https://api.tvmaze.com/shows/' + tvmazeId + '/episodes', 6000, true)
      .then(function (arr) {
        var eps = {};
        var byAbs = {};
        var absCounter = 0;
        if (!Array.isArray(arr)) return { episodes: eps, episodesByAbs: byAbs };
        arr.forEach(function (e) {
          if (!e || !e.number) return;
          absCounter++;
          var meta = {
            title: e.name || '',
            plot: stripHtml(e.summary),
            rating: (e.rating && e.rating.average) ? String(e.rating.average) : '',
            ratingSource: 'TVMaze'
          };
          byAbs[String(absCounter)] = meta;
          if (String(e.season) === String(season)) eps[String(e.number)] = meta;
        });
        return { episodes: eps, episodesByAbs: byAbs };
      });
  }

  function fetchOmdbSeason(imdbId, season, omdbKey) {
    if (!imdbId || !omdbKey) return Promise.resolve({});
    var url = 'https://www.omdbapi.com/?i=' + encodeURIComponent(imdbId) +
      '&Season=' + encodeURIComponent(season) +
      '&apikey=' + encodeURIComponent(omdbKey);
    return fetchJsonTimeout(url, 6000, true).then(function (d) {
      var ratings = {};
      if (!d || !Array.isArray(d.Episodes)) return ratings;
      d.Episodes.forEach(function (e) {
        if (!e || !e.Episode) return;
        if (e.imdbRating && e.imdbRating !== 'N/A') {
          ratings[String(e.Episode)] = { title: e.Title || '', rating: String(e.imdbRating) };
        }
      });
      return ratings;
    });
  }

  var Skip = {
    getSegmentsForEpisode: function (seriesName, season, episodeNum, absNum, existingImdb) {
      var cacheKey = cleanTitle(seriesName).toLowerCase() + '|s' + season + 'e' + episodeNum + '|a' + (absNum || 0);
      if (segCache[cacheKey]) return Promise.resolve(segCache[cacheKey]);

      return resolveExternalIds(seriesName, existingImdb).then(function (ids) {
        var queries = [];
        // 1. For animes (malId present), prioritize AniSkip using absolute episode number (immune to IPTV season splits)
        if (ids.malId) {
          queries.push(
            fetchAniSkip(ids.malId, absNum || episodeNum).then(function (segs) {
              if (segs.length || !absNum || Number(absNum) === Number(episodeNum)) return segs;
              return fetchAniSkip(ids.malId, episodeNum);
            })
          );
        }
        // 2. IntroDB (primary for Western TV shows, fallback for animes)
        if (ids.imdbId) queries.push(fetchIntroDb(ids.imdbId, season, episodeNum));
        if (!queries.length) return [];
        return Promise.all(queries).then(function (results) {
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
    },

    getSeriesSeasonMetadata: function (seriesName, season, existingImdb, absStart, absEnd) {
      var cfg = global.VSXtream && global.VSXtream.getConfig ? global.VSXtream.getConfig() : null;
      var tmdbKey = (cfg && cfg.tmdbApiKey) ? String(cfg.tmdbApiKey).trim() : '';
      var omdbKey = (cfg && cfg.omdbApiKey) ? String(cfg.omdbApiKey).trim() : '';
      var cacheKey = cleanTitle(seriesName).toLowerCase() + '|s' + season + '|r' + (absStart || 0) + '-' + (absEnd || 0) + '|' + (tmdbKey ? 't' : '') + (omdbKey ? 'o' : '');
      if (metaCache[cacheKey]) return Promise.resolve(metaCache[cacheKey]);

      return resolveExternalIds(seriesName, existingImdb).then(function (ids) {
        var pPrimary = tmdbKey
          ? fetchTmdbSeason(seriesName, season, tmdbKey, absStart, absEnd)
          : fetchTvMazeSeason(ids.tvmazeId, season).then(function (tv) {
              return { seriesPlot: ids.tvmazePlot, seriesRating: ids.tvmazeRating, episodes: tv.episodes, episodesByAbs: tv.episodesByAbs };
            });
        var pOmdb = fetchOmdbSeason(ids.imdbId, season, omdbKey);

        return Promise.all([pPrimary, pOmdb]).then(function (res) {
          var primary = res[0] || { seriesPlot: ids.tvmazePlot, seriesRating: ids.tvmazeRating, episodes: {}, episodesByAbs: {} };
          var omdb = res[1] || {};
          var mergedEps = Object.assign({}, primary.episodes || {});

          Object.keys(omdb).forEach(function (epNum) {
            var cur = mergedEps[epNum] || { title: omdb[epNum].title || '', plot: '' };
            mergedEps[epNum] = Object.assign({}, cur, {
              rating: omdb[epNum].rating,
              ratingSource: 'IMDb'
            });
          });

          var out = {
            imdbId: ids.imdbId || '',
            seriesPlot: primary.seriesPlot || ids.tvmazePlot || '',
            seriesRating: primary.seriesRating || ids.tvmazeRating || '',
            episodes: mergedEps,
            episodesByAbs: primary.episodesByAbs || {}
          };
          metaCache[cacheKey] = out;
          return out;
        });
      }).catch(function () {
        return null;
      });
    }
  };

  global.VSSkip = Skip;
})(window);
