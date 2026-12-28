# LumaPlay TV (Smart TVs / Hisense VIDAA OS)

<p align="left">
  <strong>🇺🇸 English</strong> | <a href="README.pt-BR.md">🇧🇷 Português (Brasil)</a>
</p>

Lightweight, zero-bundler **HTML5 / JS / CSS** web media player built for **Smart TVs (especially Hisense VIDAA OS)** with 100% remote-control (D-Pad) navigation and **multi-device isolation via Device ID + PIN**.

> Looking for the native **Android (Phone, Tablet, Android TV, Google TV & Projectors)** app? Check out the companion repository: **[fksegundo/LumaPlay](https://github.com/fksegundo/LumaPlay)**.

> **Legal Disclaimer:** **LumaPlay TV** is strictly an open-source media player / Xtream Codes client. This repository does **not** provide, host, distribute, or promote any IPTV playlists, channels, movies, TV shows, or copyrighted content. Users are solely responsible for supplying their own legally authorized server credentials.

---

## Screenshots

| Smart TV — First Profile Setup (16:9) | Mobile / PC — Multi-Device Setup Panel |
| :---: | :---: |
| ![LumaPlay TV Profile Setup](docs/screenshots/tv-create-profile.png) | <img src="docs/screenshots/setup-panel.png" alt="Multi-Device Setup Panel" width="280" /> |

---

## Key Features

- **Multi-Device Isolation (Device ID + PIN + QR Code):**
  - A single hosted instance can safely serve **multiple TVs and users with strict isolation** — each TV generates a random `Device ID` (`LP-XX:XX:XX:XX`) and a 6-character pairing `PIN` (stored server-side only as a **SHA-256 hash**).
  - No device can read or modify another device's credentials, profiles, or history, and there is no device enumeration endpoint.
  - Scan the on-screen **QR Code** from your phone to configure the TV in seconds (no typing URLs with a TV remote) + **Rotate PIN** button in TV Settings.
- **Multi-Profile (*Who's Watching?*) & Kids Mode:**
  - Isolated profiles with separate favorites, *Continue Watching*, episode progress, and live streamers.
  - **Kids Profile** with a curated allowlist (editable from your phone at `/setup.html`) + safety blocklist.
- **3 Dedicated Contexts:**
  - **On Demand:** Movies & Series with *Continue Watching* (long-press OK to remove), *My List*, episode synopses & ratings (TVMaze + optional TMDB & OMDb/IMDb), season selector, and automatic **Next Episode** banner & auto-play.
  - **Live TV:** Categories, favorites (`★`), short EPG, fast channel zapping (`▲`/`▼` or `CH+`/`CH-`), and a **TiviMate-style side Mini Channel List** (`◀`).
  - **Live Streaming:** Live **Twitch** (HLS) and **Kick** (fullscreen embed) channels.
- **Advanced HTML5 / HLS Player:**
  - Audio & subtitle track selection (remembers preferred language), aspect ratio (*Fit / Fill / Stretch*), picture modes (*Standard / Cinema / Vivid*), buffer presets, `4K UHD` / `1080p FHD` / `720p HD` resolution badge, **"Ends at HH:MM"** indicator, progressive D-Pad seekbar scrubbing (`10s → 30s → 60s → 120s`), and **Skip Intro / Recap / Outro** (AniSkip + IntroDB) with a direct **OK** shortcut.

---

## Self-Hosting Options (Deploy Anywhere)

Video streams (HLS/MP4) go **directly from the TV to your media server** — the lightweight backend only stores isolated per-device configs/profiles and proxies small JSON metadata/catalog calls.

### Option 1 — Docker / Docker Compose (PC, Raspberry Pi, NAS, or VPS)
```bash
git clone https://github.com/fksegundo/LumaPlay-TV.git
cd LumaPlay-TV
docker compose up -d
```
Open `http://<YOUR-SERVER-IP>:8088/` on the TV and `http://<YOUR-SERVER-IP>:8088/setup.html` on your phone/PC.  
Isolated per-device data is persisted in the `/data` volume.

### Option 2 — Cloudflare Workers + KV (Free Cloud Hosting)
1. Create a Cloudflare KV namespace:
   ```bash
   npx wrangler kv namespace create LUMAPLAY_KV
   ```
2. Paste the returned `id` into `kv_namespaces[0].id` in [wrangler.jsonc](wrangler.jsonc).
3. Deploy:
   ```bash
   npx wrangler deploy
   ```
Your multi-device instance will be live at `https://lumaplay-tv.<your-subdomain>.workers.dev/`.

### Option 3 — Local Python (Development / Quick Test)
```bash
python3 server.py
# Open http://127.0.0.1:8088/ and http://127.0.0.1:8088/setup.html
```

### Option 4 — OpenWrt Router (`uhttpd` + CGI)
See the scripts in [openwrt/](openwrt/) and run `./openwrt/deploy-openwrt.sh <ROUTER-IP>`.

---

## Installing on Hisense Smart TV (VIDAA OS)

Use **[Empi9245/Sidee](https://github.com/Empi9245/Sidee)** to register LumaPlay TV as a fullscreen app under **My Apps** on your Hisense TV (no root or destructive firmware modification required):

1. On a PC connected to the same network as the TV, clone and run Sidee:
   ```bash
   git clone https://github.com/Empi9245/Sidee.git
   cd Sidee
   pip install -r requirements.txt
   python sidee.py
   ```
2. Pair with your Hisense TV by entering the **4-digit PIN** shown on screen.
3. Register a custom app pointing to your hosted instance:
   - **App Name:** `LumaPlay`
   - **App ID:** `lumaplay_tv`
   - **App URL:** `https://<YOUR-HOST>/` *(or `http://<LAN-IP>:8088/`)*
   - **Icon URL:** `https://<YOUR-HOST>/icon.svg`
4. Launch **LumaPlay** from **My Apps**, scan the **QR Code** on your phone, and save your Xtream Codes account!

See the full walkthrough in [openwrt/README-SIDELOAD-SIDEE.md](openwrt/README-SIDELOAD-SIDEE.md) ([PT-BR](openwrt/README-SIDELOAD-SIDEE.pt-BR.md)).

---

## Remote Control Shortcuts

| Key | Action in Player |
| :--- | :--- |
| **OK / Enter** | Play / Pause, toggle OSD, or **Skip Intro** when the prompt is visible |
| **◀ / ▶** | Rewind / Forward 15s (or progressive `10s → 30s → 60s → 120s` scrub on seekbar) |
| **◀ (Live TV)** | Open **TiviMate-style Mini Channel Drawer** |
| **▲ / ▼ or CH+/CH- (Live TV)** | Instant channel zapping |
| **Back** | Close drawer / OSD or exit player |

---

## License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.
