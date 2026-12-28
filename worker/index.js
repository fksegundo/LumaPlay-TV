/**
 * LumaPlay TV — Multi-Device Cloudflare Worker + KV + Static Assets
 *
 * Isolation model:
 * - Each TV/device authenticates with X-Device-Id (LP-XX:XX:XX:XX) + X-Device-Pin.
 * - PIN is stored as SHA-256 hash in KV (`meta:<deviceId>`).
 * - Config (`cfg:<deviceId>`) and State (`state:<deviceId>`) are strictly isolated per device.
 */

const DEVICE_ID_RE = /^LP-[0-9A-F]{2}(:[0-9A-F]{2}){3}$/;
const PIN_RE = /^[A-Z0-9]{4,16}$/;
const CHANNEL_RE = /^[a-z0-9_]{1,40}$/;

const METADATA_HOSTS = new Set([
  'api.tvmaze.com',
  'arm.haglund.dev',
  'api.introdb.app',
  'api.aniskip.com',
  'api.themoviedb.org',
  'www.omdbapi.com',
  'omdbapi.com'
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-Device-Id, X-Device-Pin',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS
    }
  });
}

async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getDeviceHeaders(request) {
  const deviceId = (request.headers.get('X-Device-Id') || '').trim().toUpperCase();
  const pin = (request.headers.get('X-Device-Pin') || '').trim().toUpperCase();
  if (!DEVICE_ID_RE.test(deviceId) || !PIN_RE.test(pin)) {
    return null;
  }
  return { deviceId, pin };
}

async function verifyOrRegister(env, deviceId, pin, allowRegister = false) {
  const metaKey = `meta:${deviceId}`;
  const raw = await env.LUMAPLAY_KV.get(metaKey);
  const pinHash = await sha256Hex(pin);
  if (!raw) {
    if (!allowRegister) return true;
    await env.LUMAPLAY_KV.put(metaKey, JSON.stringify({ deviceId, pinHash }));
    return true;
  }
  try {
    const meta = JSON.parse(raw);
    return meta.pinHash === pinHash;
  } catch {
    return false;
  }
}

function isBlockedHost(hostname) {
  const low = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!low || low === 'localhost' || low === '127.0.0.1' || low === '::1') return true;
  if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(low)) return true;
  if (low.endsWith('.local') || low.endsWith('.internal')) return true;
  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/health') {
      return jsonResponse({ ok: true, service: 'lumaplay-tv-worker' });
    }

    if (url.pathname === '/api/config') {
      const creds = getDeviceHeaders(request);
      if (!creds) return jsonResponse({ error: 'missing_or_invalid_device_headers' }, 400);

      if (request.method === 'GET') {
        const ok = await verifyOrRegister(env, creds.deviceId, creds.pin, false);
        if (!ok) return jsonResponse({ error: 'invalid_pin' }, 401);
        const cfg = await env.LUMAPLAY_KV.get(`cfg:${creds.deviceId}`, { type: 'json' });
        return jsonResponse(cfg || { server: '', username: '', password: '', useProxy: true });
      }

      if (request.method === 'POST') {
        const ok = await verifyOrRegister(env, creds.deviceId, creds.pin, true);
        if (!ok) return jsonResponse({ error: 'invalid_pin' }, 401);
        const body = await request.json().catch(() => null);
        if (!body || !body.server || !body.username || !body.password) {
          return jsonResponse({ error: 'invalid_payload' }, 400);
        }
        await env.LUMAPLAY_KV.put(`cfg:${creds.deviceId}`, JSON.stringify(body));
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    if (url.pathname === '/api/state') {
      const creds = getDeviceHeaders(request);
      if (!creds) return jsonResponse({ error: 'missing_or_invalid_device_headers' }, 400);

      if (request.method === 'GET') {
        const ok = await verifyOrRegister(env, creds.deviceId, creds.pin, false);
        if (!ok) return jsonResponse({ error: 'invalid_pin' }, 401);
        const st = await env.LUMAPLAY_KV.get(`state:${creds.deviceId}`, { type: 'json' });
        return jsonResponse(st || {});
      }

      if (request.method === 'POST') {
        const ok = await verifyOrRegister(env, creds.deviceId, creds.pin, true);
        if (!ok) return jsonResponse({ error: 'invalid_pin' }, 401);
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
          return jsonResponse({ error: 'invalid_payload' }, 400);
        }
        await env.LUMAPLAY_KV.put(`state:${creds.deviceId}`, JSON.stringify(body));
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    if (url.pathname === '/api/rotate-pin' && request.method === 'POST') {
      const creds = getDeviceHeaders(request);
      if (!creds) return jsonResponse({ error: 'missing_or_invalid_device_headers' }, 400);
      const ok = await verifyOrRegister(env, creds.deviceId, creds.pin, true);
      if (!ok) return jsonResponse({ error: 'invalid_pin' }, 401);
      const body = await request.json().catch(() => null);
      const newPin = String((body && body.newPin) || '').trim().toUpperCase();
      if (!PIN_RE.test(newPin)) return jsonResponse({ error: 'invalid_new_pin' }, 400);
      const newHash = await sha256Hex(newPin);
      await env.LUMAPLAY_KV.put(`meta:${creds.deviceId}`, JSON.stringify({ deviceId: creds.deviceId, pinHash: newHash }));
      return jsonResponse({ ok: true });
    }

    if (url.pathname === '/api/proxy' && request.method === 'GET') {
      const target = (url.searchParams.get('target') || '').trim();
      let tUrl;
      try {
        tUrl = new URL(target);
      } catch {
        return jsonResponse({ error: 'forbidden_target' }, 403);
      }
      if (tUrl.protocol !== 'http:' && tUrl.protocol !== 'https:') {
        return jsonResponse({ error: 'forbidden_target' }, 403);
      }
      if (isBlockedHost(tUrl.hostname)) {
        return jsonResponse({ error: 'private_host_blocked' }, 403);
      }

      const isMetadata = METADATA_HOSTS.has(tUrl.hostname.toLowerCase());
      const isXtream = tUrl.pathname.includes('/player_api.php');
      if (!isMetadata && !isXtream) {
        return jsonResponse({ error: 'forbidden_target' }, 403);
      }
      if (isXtream) {
        const creds = getDeviceHeaders(request);
        if (!creds || !(await verifyOrRegister(env, creds.deviceId, creds.pin, false))) {
          return jsonResponse({ error: 'invalid_device_auth' }, 401);
        }
      }

      try {
        const upstream = await fetch(target, {
          headers: { 'User-Agent': 'LumaPlayTV/1.0' }
        });
        const body = await upstream.text();
        return new Response(body, {
          status: upstream.status,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...CORS_HEADERS
          }
        });
      } catch (err) {
        return jsonResponse({ error: 'upstream_failed', detail: String(err) }, 502);
      }
    }

    if (url.pathname === '/api/twitch' && request.method === 'GET') {
      const ch = (url.searchParams.get('channel') || '').trim().toLowerCase();
      if (!CHANNEL_RE.test(ch)) return jsonResponse({ error: 'invalid_channel' }, 400);
      try {
        const gqlRes = await fetch('https://gql.twitch.tv/gql', {
          method: 'POST',
          headers: {
            'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            operationName: 'PlaybackAccessToken_Template',
            query: 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: "web", playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) { value signature } }',
            variables: { isLive: true, login: ch, isVod: false, vodID: '', playerType: 'site' }
          })
        });
        const gqlData = await gqlRes.json();
        const tok = gqlData?.data?.streamPlaybackAccessToken;
        if (!tok?.value || !tok?.signature) {
          return jsonResponse({ error: 'token_failed' }, 502);
        }
        const usherParams = new URLSearchParams({
          allow_source: 'true',
          allow_audio_only: 'true',
          fast_bread: 'true',
          player_backend: 'mediaplayer',
          p: '987654',
          sig: tok.signature,
          token: tok.value
        });
        const usherRes = await fetch(`https://usher.ttvnw.net/api/channel/hls/${ch}.m3u8?${usherParams}`);
        const m3u8 = await usherRes.text();
        if (!m3u8.startsWith('#EXTM3U')) {
          return jsonResponse({ error: 'offline_or_unavailable' }, 404);
        }
        return new Response(m3u8, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
            ...CORS_HEADERS
          }
        });
      } catch {
        return jsonResponse({ error: 'offline_or_unavailable' }, 404);
      }
    }

    // Fallback: serve static frontend assets from ./www
    return env.ASSETS.fetch(request);
  }
};
