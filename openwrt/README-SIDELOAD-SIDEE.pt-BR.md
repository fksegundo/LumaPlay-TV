# Como Instalar o LumaPlay TV na Hisense (VIDAA OS) usando o Sidee

<p align="left">
  <a href="README-SIDELOAD-SIDEE.md">🇺🇸 English</a> | <strong>🇧🇷 Português (Brasil)</strong>
</p>

Com o **LumaPlay TV** já hospedado (em Docker, Cloudflare Workers ou OpenWrt — ex.: `http://192.168.1.10:8088/` ou `https://lumaplay-tv.seu-subdominio.workers.dev/`), você só precisa registrar o Web App **uma única vez** na sua TV Hisense usando o **[Empi9245/Sidee](https://github.com/Empi9245/Sidee)**.

> Não é necessário root nem modificação destrutiva no firmware: o Sidee apenas pareia com a TV na rede local usando o PIN exibido na tela e registra o atalho do Web App em **Meus Apps**.

---

## Passo 1: Registrar o App na TV Hisense com o Sidee

1. No seu PC (conectado à mesma rede Wi-Fi/cabo da TV), baixe o Sidee:
   ```bash
   git clone https://github.com/Empi9245/Sidee.git
   cd Sidee
   pip install -r requirements.txt
   python sidee.py
   ```
2. Ligue a TV Hisense e digite o **PIN de 4 dígitos** exibido na tela da Hisense para parear.
3. Adicione um novo app personalizado com os dados da sua hospedagem:
   - **App Name:** `LumaPlay`
   - **App ID:** `lumaplay_tv`
   - **App URL:** `https://SEU-SERVIDOR/` *(ou `http://IP-LOCAL:8088/`)*
   - **Icon URL:** `https://SEU-SERVIDOR/icon.svg`
4. Salve/instale e reinicie a TV (se solicitado).

O **LumaPlay** aparecerá em **Meus Apps** na tela inicial da Hisense, abrindo em tela cheia controlado 100% pelo controle remoto.

---

## Passo 2: Parear sua TV pelo Celular (QR Code + Device ID + PIN)

1. Abra o **LumaPlay** na TV Hisense.
2. Na primeira abertura, a TV exibirá um **QR Code**, o **Device ID** (ex.: `LP-A4:3F:9C:12`) e o **PIN de Pareamento**.
3. Aponte a câmera do celular para o QR Code (ou acesse `/setup.html` e digite o Device ID + PIN).
4. Preencha a **URL do servidor**, **Usuário** e **Senha** Xtream Codes, clique em **Testar Conexão** e depois em **Salvar para a TV**.
5. Na TV, clique em **Já configurei — Recarregar** — pronto!
