# Dinâmica Uterina — Cronômetro Obstétrico

Web app estático, *mobile-first* e **100% local** (HTML, CSS e JavaScript puro) para avaliação à beira-leito da **Dinâmica Uterina (DU) em 10 minutos**, preparado para uso no Safari do iPhone e como atalho offline na Tela de Início (PWA).

**Acesso online (GitHub Pages):** https://projetosmedicos.github.io/Dinamica_Uterina/

---

## Principais funcionalidades

- **Toque rápido com uma mão:** botões amplos fixados na zona inferior do polegar e alternância opcional para **Modo Noturno (Sala de Parto)**.
- **Cronometragem precisa por *timestamps* (`Date.now()`):** mantém a contagem exata dos 10 minutos e da duração de cada contração mesmo se o app for minimizado ou o aparelho bloquear a tela (com encerramento automático de contração ativa no limite de 10 minutos).
- **Registro sequencial completo:** contagem, duração em segundos, intervalo automático entre inícios de contrações e seleção rápida de intensidade (**Fraca +**, **Moderada ++** ou **Forte +++**) durante ou após cada contração.
- **Tela ativa (Screen Wake Lock API + fallback iOS):** solicita bloqueio de tela nativo, reativa automaticamente no evento `visibilitychange` e usa um vídeo MP4 silencioso/inline como alternativa para o Safari no iOS.
- **Aviso sonoro discreto (Web Audio API):** tom suave de dois acordes ao término dos 10 minutos (sem arquivos de áudio externos e com desbloqueio para iOS).
- **Prévia do relatório para evolução:** alterna entre *Evolução completa* e *Resumo curto*, com botões para **Copiar** em um toque, **Enviar ao Notas** via `navigator.share` e **Confirmar e Salvar no Histórico**.
- **Histórico local (`localStorage`):** consulta em modal de detalhes, exportação em **TXT** e **CSV** (UTF-8 com `;`, pronto para Excel/Numbers) e limpeza total com confirmação.
- **Funcionamento offline (PWA):** `manifest.json` e Service Worker (`sw.js`) cacheiam todos os recursos locais após o primeiro acesso.

> **Privacidade:** nenhum dado é enviado a servidores externos. Todo o processamento e histórico permanecem exclusivamente no `localStorage` do dispositivo.

---

## Estrutura do projeto

```text
├── .nojekyll
├── index.html
├── styles.css
├── app.js
├── manifest.json
├── sw.js
├── assets/
│   └── keepawake.mp4
├── icons/
│   ├── apple-touch-icon.png
│   ├── icon-192.png
│   ├── icon-512.png
│   └── icon-maskable-512.png
└── js/
    ├── timer.js      # Motor de cronometragem por timestamps
    ├── wakelock.js   # Screen Wake Lock + fallback Safari iOS
    ├── audio.js      # Aviso sonoro via Web Audio API
    ├── report.js     # Formatação, cópia e compartilhamento
    └── storage.js    # Persistência localStorage e exportação TXT/CSV
```

---

## Como instalar no iPhone (Safari → Tela de Início)

1. Abra https://projetosmedicos.github.io/Dinamica_Uterina/ no **Safari** do iPhone.
2. Toque no botão **Compartilhar** (quadrado com seta para cima).
3. Selecione **Adicionar à Tela de Início** e confirme em **Adicionar**.
4. Abra o app pelo ícone **Dinâmica** na Tela de Início (uma primeira vez com internet para ativar o cache offline).

## Checklist de validação no iPhone

1. **Cronômetro em segundo plano:** inicie uma avaliação, minimize o app por 1–2 minutos e volte — confirme que o tempo restante descontou exatamente o período decorrido e que contrações em andamento mantiveram a duração correta.
2. **Tela ativa:** observe o indicador **Tela ativa** / **Tela ativa (iOS)** no cabeçalho e deixe o aparelho sem toques durante a contagem para confirmar que a tela não apaga.
3. **Aviso sonoro:** toque em **Testar som** antes de iniciar (fora do modo silencioso físico do iPhone) e confirme o chime discreto ao final dos 10 minutos.
4. **Relatório e app Notas:** ao concluir, teste **Copiar** e **Enviar ao Notas** (`navigator.share`).
5. **Persistência e offline:** clique em **Confirmar e Salvar no Histórico**, ative o **Modo Avião**, feche e reabra o atalho na Tela de Início — confirme que o app abre normalmente e preserva os registros salvos no **Histórico**.

> Dica para testes rápidos de desenvolvimento: é possível passar `?duration=15` na URL para testar o fluxo completo em 15 segundos (o padrão sem parâmetro é sempre 10 minutos).
