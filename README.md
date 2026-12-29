# Diário de Treino

App pessoal (PWA) para registrar musculação e corrida pelo celular. Sem servidor e sem plataforma paga:

- **App:** HTML/CSS/JS puro, sem build, hospedado no GitHub Pages.
- **Dados:** ficam no celular (IndexedDB, funciona sem internet) e são sincronizados com uma **planilha do Google Sheets** sua, via Apps Script (`apps-script/Code.gs`).

Configuração da planilha: veja [SETUP.md](SETUP.md).

## Estrutura
| Arquivo | O quê |
|---|---|
| `index.html`, `app.css` | casca do app |
| `js/app.js` | inicialização e rotas |
| `js/views.js` | telas: início, histórico, rotinas, progresso, exercícios, corridas, ajustes |
| `js/session.js` | treino ao vivo, edição de treino, cronômetro de descanso |
| `js/hold.js` | temporizador e cronômetro das séries isométricas, sons |
| `js/body.js` | corpo: perfil, peso, metabolismo basal (Mifflin-St Jeor / Katch-McArdle) e gráficos |
| `js/stats.js` | consultas: recordes, 1RM (Epley), volume, grupos parados |
| `js/db.js` / `js/sync.js` | armazenamento local + fila de envio / sincronização com a planilha |
| `js/exercises.js` | biblioteca base (~160 exercícios) |
| `apps-script/Code.gs` | backend na planilha |
| `tools/test-strava.mjs` | testa o Code.gs (importação do Strava) com Google e Strava simulados |
| `tools/serve.mjs` | servidor local com planilha simulada (`node tools/serve.mjs`, chave `teste`, URL `http://localhost:5190/mock/exec`) |

## Publicar uma nova versão
Ao alterar arquivos, troque `VERSION` em `sw.js` (e `APP_VERSION` em `js/app.js`) e faça push na `main`.
