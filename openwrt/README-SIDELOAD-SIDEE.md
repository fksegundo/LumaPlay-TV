# Como Instalar o VidaaStream na Hisense U6QV (VIDAA OS) usando o Sidee

Com o VidaaStream já rodando no seu OpenWrt em `http://192.168.1.1:8088/`, você só precisa registrar o atalho/app **uma única vez** na TV usando o **[Empi9245/Sidee](https://github.com/Empi9245/Sidee)**.

---

## Passo 1: Configurar sua conta Xtream Codes pelo celular ou PC
Antes mesmo de abrir na TV:
1. No celular ou PC (na mesma rede Wi-Fi), acesse:
   `http://192.168.1.1:8088/setup.html`
2. Preencha a **URL do servidor**, **Usuário** e **Senha** do seu provedor Xtream Codes.
3. Clique em **Testar Conexão** para validar e depois em **Salvar para a TV**.

---

## Passo 2: Registrar o App na Hisense U6QV com o Sidee
1. No seu PC (conectado na mesma rede da TV), baixe o projeto Sidee:
   ```bash
   git clone https://github.com/Empi9245/Sidee.git
   cd Sidee
   pip install -r requirements.txt
   ```
2. Ligue a TV Hisense U6QV na mesma rede local e rode o Sidee (seguindo o comando principal do repositório, ex. `python sidee.py`).
3. Quando o Sidee encontrar a TV, digite o **PIN de 4 dígitos** exibido na tela da Hisense para parear.
4. No painel/menu do Sidee, adicione um novo app personalizado com estes dados:
   - **App Name:** `VidaaStream`
   - **App ID:** `vidaastream_iptv`
   - **App URL:** `http://192.168.1.1:8088/`
   - **Icon URL:** `http://192.168.1.1:8088/icon.svg`
5. Salve/instale e reinicie a TV (se o Sidee solicitar).

Pronto! O **VidaaStream** aparecerá em **Meus Apps** na tela inicial da Hisense U6QV, abrindo em tela cheia como um app nativo controlado 100% pelo controle remoto.

---

## Dicas de Uso no Controle Remoto
- **Setas (D-Pad):** Navegar entre menu lateral, categorias, canais, filmes e episódios.
- **OK / Enter:** Abrir item ou pausar/mostrar controles no player.
- **Voltar:** Fecha o player ou volta para a tela anterior / menu lateral.
- **CH+ / CH- (ou setas Cima/Baixo no player ao vivo):** Zapping rápido entre canais da categoria atual (incluindo sua lista **★ Favoritos**).
- **Setas Esquerda/Direita no player (Filmes/Séries):** Avança ou retrocede 15 segundos.
