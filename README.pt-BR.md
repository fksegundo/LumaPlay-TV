# LumaPlay TV (Smart TVs / Hisense VIDAA OS)

<p align="left">
  <a href="README.md">🇺🇸 English</a> | <strong>🇧🇷 Português (Brasil)</strong>
</p>

Cliente web leve de mídia em **HTML5 / JS / CSS puro (zero bundler)**, projetado para **Smart TVs (especialmente Hisense VIDAA OS)** com navegação 100% por controle remoto (D-Pad) e arquitetura **multi-dispositivo isolada por Device ID + PIN**.

> Procurando a versão nativa para **Smartphones, Android TV, Google TV e Projetores**? Veja o projeto irmão: **[fksegundo/LumaPlay](https://github.com/fksegundo/LumaPlay)**.

> **Aviso Legal (Disclaimer):** O **LumaPlay TV** é estritamente um reprodutor de mídia (player/cliente) de código aberto. Este repositório **não** fornece, hospeda, distribui nem promove listas IPTV, canais, filmes, séries ou qualquer conteúdo protegido por direitos autorais. O usuário é integralmente responsável por fornecer suas próprias credenciais de servidor legalmente autorizadas.

---

## Screenshots

| Smart TV — Criação de Perfil (16:9) | Celular / PC — Painel Multi-Dispositivo |
| :---: | :---: |
| ![Criação de Perfil na TV](docs/screenshots/tv-create-profile.png) | <img src="docs/screenshots/setup-panel.png" alt="Painel de Configuração Multi-Dispositivo" width="280" /> |

---

## Principais Recursos

- **Isolamento Multi-Dispositivo (Device ID + PIN + QR Code):**
  - Uma única instância hospedada pode atender **várias TVs/usuários com isolamento total** — cada TV gera um `Device ID` aleatório (`LP-XX:XX:XX:XX`) e um `PIN` de pareamento (salvo apenas como hash **SHA-256** no servidor).
  - Nenhuma TV consegue ler ou alterar credenciais, perfis ou histórico de outra, e não existe endpoint de listagem de dispositivos.
  - Pareamento instantâneo pelo celular via **QR Code** (sem digitar URLs no controle remoto) + opção **Gerar Novo PIN** nos Ajustes da TV.
- **Multi-Perfis (*Quem está assistindo?*) & Modo Infantil (Kids):**
  - Perfis isolados com favoritos, *Continuar Assistindo*, progresso por episódio e streamers.
  - **Perfil Infantil (Kids)** com allowlist curada (editável pelo celular em `/setup.html`) + blocklist de segurança.
- **3 Contextos Separados:**
  - **On Demand:** Filmes e Séries com *Continuar Assistindo* (segurar OK para remover), *Minha Lista*, sinopses e notas por episódio (TVMaze + TMDB PT-BR + OMDb IMDb), seleção de temporada e **Próximo Episódio** automático.
  - **TV ao Vivo:** Categorias, favoritos (`★`), EPG curto, zapping rápido com `▲`/`▼` (`CH+`/`CH-`) e **Mini-Lista lateral estilo TiviMate** (`◀`).
  - **Live Streaming:** Canais ao vivo da **Twitch** (via HLS) e **Kick** (embed fullscreen).
- **Player HTML5/HLS Avançado:**
  - Seleção de faixas de áudio e legendas (com memória de idioma preferido), proporção de tela (*Ajustar / Preencher / Esticar*), modo de imagem (*Padrão / Cinema / Vibrante*), controle de buffer, badge de resolução `4K UHD` / `1080p FHD` / `720p HD`, previsão **"Termina às HH:MM"**, barra de tempo com aceleração progressiva pelo D-Pad e **Pular Abertura / Recap / Encerramento** (AniSkip + IntroDB) com atalho direto no botão **OK**.

---

## Como Hospedar (Escolha Onde Preferir)

O vídeo (HLS/MP4) flui **direto da TV para o seu servidor de mídia** — o backend leve do LumaPlay TV só armazena configurações/perfis por dispositivo e faz proxy de JSONs leves de catálogo/metadados.

### Opção 1 — Docker / Docker Compose (PC, Raspberry Pi, NAS ou VPS)
```bash
git clone https://github.com/fksegundo/LumaPlay-TV.git
cd LumaPlay-TV
docker compose up -d
```
Acesse `http://<IP-DO-SERVIDOR>:8088/` na TV e `http://<IP-DO-SERVIDOR>:8088/setup.html` no celular.  
Os dados isolados de cada dispositivo ficam persistidos no volume `/data`.

### Opção 2 — Cloudflare Workers + KV (Nuvem Gratuita)
1. Crie um namespace KV na Cloudflare:
   ```bash
   npx wrangler kv namespace create LUMAPLAY_KV
   ```
2. Cole o `id` retornado no campo `kv_namespaces[0].id` em [wrangler.jsonc](wrangler.jsonc).
3. Faça o deploy:
   ```bash
   npx wrangler deploy
   ```
Pronto! Sua instância estará no ar em `https://lumaplay-tv.<seu-subdominio>.workers.dev/`.

### Opção 3 — Python Local (Desenvolvimento / Testes)
```bash
python3 server.py
# Acesse http://127.0.0.1:8088/ e http://127.0.0.1:8088/setup.html
```

### Opção 4 — Roteador OpenWrt (`uhttpd` + CGI)
Veja os scripts em [openwrt/](openwrt/) e rode `./openwrt/deploy-openwrt.sh <IP-DO-ROTEADOR>`.

---

## Como Instalar na TV Hisense (VIDAA OS)

Use o **[Empi9245/Sidee](https://github.com/Empi9245/Sidee)** para registrar o LumaPlay TV como um app nativo em **Meus Apps** na sua Hisense (sem root nem jailbreak destrutivo):

1. No PC (mesma rede da TV), clone e execute o Sidee:
   ```bash
   git clone https://github.com/Empi9245/Sidee.git
   cd Sidee
   pip install -r requirements.txt
   python sidee.py
   ```
2. Pareie digitando o **PIN de 4 dígitos** exibido na TV Hisense.
3. Cadastre o app apontando para a URL da sua hospedagem:
   - **App Name:** `LumaPlay`
   - **App ID:** `lumaplay_tv`
   - **App URL:** `https://<SUA-URL>/` *(ou `http://<IP>:8088/`)*
   - **Icon URL:** `https://<SUA-URL>/icon.svg`
4. Abra o **LumaPlay** em **Meus Apps**, escaneie o **QR Code** com o celular e salve sua conta Xtream Codes!

Veja o guia detalhado em [openwrt/README-SIDELOAD-SIDEE.pt-BR.md](openwrt/README-SIDELOAD-SIDEE.pt-BR.md).

---

## Controle Remoto (Atalhos)

| Botão | Ação no Player |
| :--- | :--- |
| **OK / Enter** | Pausar / Reproduzir, abrir menu OSD ou **Pular Abertura** (quando o botão aparecer) |
| **◀ / ▶** | Retroceder / Avançar 15s (ou acelerar busca `10s → 30s → 60s → 120s` na barra de tempo) |
| **◀ (TV ao Vivo)** | Abrir **Mini-Lista lateral de Canais** (estilo TiviMate) |
| **▲ / ▼ ou CH+/CH- (TV ao Vivo)** | Zapping rápido entre canais |
| **Voltar** | Fecha drawer/OSD ou sai do player |

---

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE) para mais detalhes.
