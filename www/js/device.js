(function (global) {
  'use strict';

  var STORAGE_KEY = 'lp_device_identity_v1';
  var PIN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function randomBytes(len) {
    var out = new Uint8Array(len);
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(out);
    } else {
      for (var i = 0; i < len; i++) {
        out[i] = Math.floor(Math.random() * 256);
      }
    }
    return out;
  }

  function generateDeviceId() {
    var b = randomBytes(4);
    var parts = [];
    for (var i = 0; i < 4; i++) {
      parts.push(('0' + b[i].toString(16).toUpperCase()).slice(-2));
    }
    return 'LP-' + parts.join(':');
  }

  function generatePin() {
    var b = randomBytes(6);
    var out = '';
    for (var i = 0; i < 6; i++) {
      out += PIN_CHARS.charAt(b[i] % PIN_CHARS.length);
    }
    return out;
  }

  function loadIdentity() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.deviceId && parsed.pin) {
          return parsed;
        }
      }
    } catch (e) {}

    var fresh = {
      deviceId: generateDeviceId(),
      pin: generatePin(),
      createdAt: Date.now()
    };
    saveIdentity(fresh);
    return fresh;
  }

  function saveIdentity(identity) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
    } catch (e) {}
  }

  var identity = loadIdentity();

  var LumaDevice = {
    getIdentity: function () {
      return identity;
    },

    getDeviceId: function () {
      return identity.deviceId;
    },

    getPin: function () {
      return identity.pin;
    },

    authHeaders: function (extra) {
      var h = {
        'X-Device-Id': identity.deviceId,
        'X-Device-Pin': identity.pin
      };
      if (extra) {
        Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
      }
      return h;
    },

    getSetupUrl: function () {
      return global.location.origin + '/setup.html?device=' +
        encodeURIComponent(identity.deviceId) + '&pin=' +
        encodeURIComponent(identity.pin);
    },

    getQrImageUrl: function (url) {
      var target = url || this.getSetupUrl();
      return 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=' +
        encodeURIComponent(target);
    },

    rotatePin: function () {
      var newPin = generatePin();
      return fetch('/api/rotate-pin', {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ newPin: newPin })
      }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        identity = {
          deviceId: identity.deviceId,
          pin: newPin,
          createdAt: identity.createdAt || Date.now()
        };
        saveIdentity(identity);
        return identity;
      });
    }
  };

  global.LumaDevice = LumaDevice;
})(window);
