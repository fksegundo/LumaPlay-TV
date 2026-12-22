# LumaPlay TV (Smart TV / VIDAA OS + OpenWrt)

Cliente Xtream Codes leve em HTML5/JS/CSS puro (zero bundler), desenhado para **Smart TVs (Hisense VIDAA OS)** com navegação 100% por controle remoto (D-Pad) e backend enxuto hospedado diretamente no roteador **OpenWrt** (`uhttpd` na porta `8088`).

## Recursos Principais
- **Identidade visual LumaPlay** com Top Bar estilo streaming, foco de alto contraste para leitura a 3m e relógio integrado.
- **Multi-Perfis (*Quem está assistindo?*)** sincronizados no roteador (`/cgi-bin/state`), isolando favoritos, *Continuar Assistindo* e streamers por perfil.
- **Perfil Infantil (Kids)** baseado em allowlist curada (editável em `/setup.html`) + blocklist de segurança.
- **3 Contextos Separados:**
  - **On Demand:** Filmes e Séries com *Continuar Assistindo* (long-press no OK para remover), *Minha Lista*, numeração absoluta de episódios (`Ep. #`), seleção de temporada e botão **Próximo Episódio**.
  - **TV ao Vivo:** Categorias, favoritos (`★`), EPG curto, mini-lista lateral estilo TiviMate e ícones de canais com `no-referrer` (compatível com Imgur).
  - **Live Streaming:** Canais ao vivo da **Twitch** (via proxy HLS) e **Kick** (embed fullscreen automático).
- **Player HTML5/HLS Avançado:** seleção de faixas de áudio e legenda, proporção de tela (Ajustar / Preencher / Esticar), controle de buffer, badge de resolução 4K UHD (compatível com filmes CinemaScope 21:9), barra de tempo arrastável pelo D-Pad e **Pular Abertura** (AniSkip / IntroDB).

## Estrutura do Repositório
- `www/` — Aplicação web da TV (`index.html`, `setup.html`, `icon.svg`, `icon.png`, `css/tv.css`, `js/*.js`).
- `openwrt/` — Scripts CGI (`config`, `proxy`, `state`, `twitch`), script de deploy (`deploy-openwrt.sh`) e guia de sideload na TV (`README-SIDELOAD-SIDEE.md`).
- `dev_server.py` — Servidor local em Python para desenvolvimento e testes no navegador do PC.
- `tests/` — Testes automatizados básicos (`test_app.py`).

## Branches
- `main` — Versão atual **LumaPlay** (Top Bar, Multi-Perfis, Kids Allowlist, identidade visual unificada com o app Android).
- `minimal-ui` — Versão clássica v1 com barra lateral fixa (arquivada).

## Desenvolvimento Local & Deploy
```bash
# Testar localmente no PC (porta 8088)
python3 dev_server.py

# Publicar no OpenWrt (ajuste o IP se necessário)
./openwrt/deploy-openwrt.sh 192.168.1.1
```

A página de configuração rápida pelo celular/PC fica disponível em `http://<IP-DO-ROTEADOR>:8088/setup.html`.
