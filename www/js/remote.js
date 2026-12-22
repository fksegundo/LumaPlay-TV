(function (global) {
  'use strict';

  var currentEl = null;
  var keyHandlers = [];

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.disabled) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getScopeRoot() {
    var playerOverlay = document.getElementById('player-overlay');
    if (playerOverlay && !playerOverlay.classList.contains('hidden')) {
      var embed = document.getElementById('embed-frame-wrap');
      if (embed && !embed.classList.contains('hidden')) return embed;
      var err = document.getElementById('player-error');
      if (err && !err.classList.contains('hidden')) return err;
      var drawer = document.getElementById('track-drawer');
      if (drawer && !drawer.classList.contains('hidden')) return drawer;
      var chDrawer = document.getElementById('channel-drawer');
      if (chDrawer && !chDrawer.classList.contains('hidden')) return chDrawer;
      var nextEp = document.getElementById('next-ep-banner');
      if (nextEp && !nextEp.classList.contains('hidden')) return nextEp;
      var osd = document.getElementById('player-osd');
      if (osd && !osd.classList.contains('hidden')) return osd;
      var skipBtn = document.getElementById('skip-intro-btn');
      if (skipBtn && !skipBtn.classList.contains('hidden')) return playerOverlay;
      return playerOverlay;
    }
    var profScreen = document.getElementById('profile-screen');
    if (profScreen && !profScreen.classList.contains('hidden')) return profScreen;
    var ctxModal = document.getElementById('context-modal');
    if (ctxModal && !ctxModal.classList.contains('hidden')) return ctxModal;
    return document.getElementById('app') || document.body;
  }

  function getFocusables(root) {
    var scope = root || getScopeRoot();
    var nodes = scope.querySelectorAll('.focusable');
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      if (isVisible(nodes[i])) list.push(nodes[i]);
    }
    return list;
  }

  function setFocus(el) {
    if (!el || !isVisible(el)) return false;
    if (currentEl && currentEl !== el) {
      currentEl.classList.remove('focused');
    }
    currentEl = el;
    el.classList.add('focused');
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      try { el.focus(); } catch (e2) {}
    }
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    } catch (e) {
      try { el.scrollIntoView(false); } catch (e2) {}
    }
    return true;
  }

  function moveFocus(direction) {
    var list = getFocusables();
    if (!list.length) return;
    if (!currentEl || !isVisible(currentEl) || list.indexOf(currentEl) === -1) {
      setFocus(list[0]);
      return;
    }

    var curRect = currentEl.getBoundingClientRect();
    var cx = curRect.left + curRect.width / 2;
    var cy = curRect.top + curRect.height / 2;

    var best = null;
    var bestScore = Infinity;

    for (var i = 0; i < list.length; i++) {
      var cand = list[i];
      if (cand === currentEl) continue;
      var r = cand.getBoundingClientRect();
      var tx = r.left + r.width / 2;
      var ty = r.top + r.height / 2;
      var dx = tx - cx;
      var dy = ty - cy;

      var primary = 0;
      var secondary = 0;

      if (direction === 'right') {
        if (dx <= 8) continue;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (direction === 'left') {
        if (dx >= -8) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (direction === 'down') {
        if (dy <= 8) continue;
        primary = dy;
        secondary = Math.abs(dx);
      } else if (direction === 'up') {
        if (dy >= -8) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      }

      // Strongly prefer aligned elements on the same row/column
      var score = primary + secondary * 2.6;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (best) {
      setFocus(best);
    }
  }

  function mapKey(e) {
    var code = e.keyCode || e.which;
    var key = e.key || '';

    // Back / Return keys across VIDAA, WebOS, Tizen, Desktop
    if (key === 'Backspace' || key === 'Escape' || key === 'BrowserBack' ||
        code === 8 || code === 27 || code === 461 || code === 10009) {
      // Allow Backspace inside text inputs
      if (document.activeElement && document.activeElement.tagName === 'INPUT' && code === 8) {
        return null;
      }
      return 'back';
    }
    if (key === 'ArrowUp' || code === 38) return 'up';
    if (key === 'ArrowDown' || code === 40) return 'down';
    if (key === 'ArrowLeft' || code === 37) return 'left';
    if (key === 'ArrowRight' || code === 39) return 'right';
    if (key === 'Enter' || code === 13) return 'ok';
    if (key === 'PageUp' || key === 'ChannelUp' || code === 33 || code === 427) return 'ch_up';
    if (key === 'PageDown' || key === 'ChannelDown' || code === 34 || code === 428) return 'ch_down';
    if (key === 'MediaPlayPause' || key === ' ' || code === 179 || code === 415 || code === 19) return 'play_pause';
    if (key === 'MediaFastForward' || code === 417) return 'ff';
    if (key === 'MediaRewind' || code === 412) return 'rw';
    return null;
  }

  var okHoldTimer = null;
  var okLongFired = false;

  document.addEventListener('keydown', function (e) {
    var action = mapKey(e);
    if (!action) return;

    // Long-press detection on OK / Enter for elements with data-longpress="1"
    if (action === 'ok' && currentEl && isVisible(currentEl) && currentEl.getAttribute('data-longpress') === '1') {
      e.preventDefault();
      if (!okHoldTimer && !okLongFired) {
        okHoldTimer = setTimeout(function () {
          okHoldTimer = null;
          okLongFired = true;
          if (currentEl && isVisible(currentEl)) {
            currentEl.dispatchEvent(new CustomEvent('vs-longpress', { bubbles: true }));
          }
        }, 580);
      }
      return;
    }

    // Give registered handlers (e.g. Player, App back stack) first chance
    for (var i = keyHandlers.length - 1; i >= 0; i--) {
      if (keyHandlers[i](action, e) === true) {
        e.preventDefault();
        return;
      }
    }

    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      e.preventDefault();
      moveFocus(action);
    } else if (action === 'ok') {
      if (currentEl && isVisible(currentEl)) {
        e.preventDefault();
        currentEl.click();
      }
    }
  });

  document.addEventListener('keyup', function (e) {
    var action = mapKey(e);
    if (action !== 'ok') return;
    if (okHoldTimer) {
      clearTimeout(okHoldTimer);
      okHoldTimer = null;
      if (!okLongFired && currentEl && isVisible(currentEl) && currentEl.getAttribute('data-longpress') === '1') {
        currentEl.click();
      }
    }
    okLongFired = false;
  });

  // Mouse/pointer support for desktop testing
  document.addEventListener('mouseover', function (e) {
    var target = e.target && e.target.closest ? e.target.closest('.focusable') : null;
    if (target && isVisible(target)) {
      if (currentEl && currentEl !== target) currentEl.classList.remove('focused');
      currentEl = target;
      target.classList.add('focused');
    }
  });

  var Remote = {
    focus: setFocus,
    focusFirst: function (selector, root) {
      var scope = root || getScopeRoot();
      var el = selector ? scope.querySelector(selector) : null;
      if (el && isVisible(el)) return setFocus(el);
      var all = getFocusables(scope);
      if (all.length) return setFocus(all[0]);
      return false;
    },
    getCurrent: function () { return currentEl; },
    onKey: function (fn) {
      keyHandlers.push(fn);
      return function () {
        keyHandlers = keyHandlers.filter(function (h) { return h !== fn; });
      };
    }
  };

  global.VSRemote = Remote;
})(window);
