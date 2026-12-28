# Installing LumaPlay TV on Hisense (VIDAA OS) via Sidee

<p align="left">
  <strong>🇺🇸 English</strong> | <a href="README-SIDELOAD-SIDEE.pt-BR.md">🇧🇷 Português (Brasil)</a>
</p>

Once **LumaPlay TV** is hosted (via Docker, Cloudflare Workers, or OpenWrt — e.g. `http://192.168.1.10:8088/` or `https://lumaplay-tv.your-subdomain.workers.dev/`), you only need to register the Web App **once** on your Hisense TV using **[Empi9245/Sidee](https://github.com/Empi9245/Sidee)**.

> No root or destructive firmware modification is required: Sidee simply pairs with the TV over your local network using the on-screen 4-digit PIN and registers the Web App shortcut under **My Apps**.

---

## Step 1: Register the App on Your Hisense TV with Sidee

1. On a PC connected to the same network as the TV, clone and run Sidee:
   ```bash
   git clone https://github.com/Empi9245/Sidee.git
   cd Sidee
   pip install -r requirements.txt
   python sidee.py
   ```
2. Turn on your Hisense TV and enter the **4-digit PIN** displayed on screen to pair.
3. Add a custom app pointing to your LumaPlay TV instance:
   - **App Name:** `LumaPlay`
   - **App ID:** `lumaplay_tv`
   - **App URL:** `https://YOUR-HOST/` *(or `http://LAN-IP:8088/`)*
   - **Icon URL:** `https://YOUR-HOST/icon.svg`
4. Save/install and reboot the TV if requested.

**LumaPlay** will appear under **My Apps** on the Hisense home screen and launch fullscreen with full remote control support.

---

## Step 2: Pair Your TV from Your Phone (QR Code + Device ID + PIN)

1. Open **LumaPlay** on your Hisense TV.
2. On first launch, the TV displays a **QR Code**, its unique **Device ID** (e.g. `LP-A4:3F:9C:12`), and a **Pairing PIN**.
3. Scan the QR Code with your phone (or open `/setup.html` and enter the Device ID + PIN).
4. Enter your Xtream Codes **Server URL**, **Username**, and **Password**, click **Test Connection**, and click **Save**.
5. On the TV, press **Reload** — you're ready to watch!
