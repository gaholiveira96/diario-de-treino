# Eixo

App pessoal (PWA) para organizar treino, agenda, metas, tarefas, hábitos, vencimentos e compras. Nasceu como Diário de Treino. Sem servidor e sem plataforma paga:

- **App:** HTML/CSS/JS puro, sem build, hospedado no GitHub Pages.
- **Dados:** ficam no celular (IndexedDB, funciona sem internet) e são sincronizados com uma **planilha do Google Sheets** sua, via Apps Script (`apps-script/Code.gs`).

Configuração da planilha: veja [SETUP.md](SETUP.md).

## Estrutura
| Arquivo | O quê |
|---|---|
| `index.html`, `app.css` | casca do app |
| `js/app.js` | inicialização e rotas |
| `js/home.js` | painel do início, tela Áreas e botão + |
| `js/life.js` | metas, tarefas, hábitos, vencimentos e compras |
| `js/money.js` | finanças, só as contas: saldo, fatura, parcelas, fixas, projeção |
| `js/extrato.js` | leitura de extratos OFX e CSV |
| `js/finance.js` | telas de Finanças |
| `js/food.js` | alimentação: refeições, meta do dia, pratos, código de barras |
| `js/foods.js` | 615 alimentos, gerado por `tools/make-foods.mjs` a partir da Tabela TACO (NEPA/UNICAMP) |
| `js/review.js` | revisão da semana, a partir de todas as áreas |
| `js/agenda.js` | Google Agenda, eventos do app e tudo que tem data |
| `js/lock.js` | bloqueio por PIN |
| `js/views.js` | área Treino (histórico, rotinas, progresso, exercícios, corridas) e ajustes |
| `js/session.js` | treino ao vivo, edição de treino, cronômetro de descanso |
| `js/hold.js` | temporizador e cronômetro das séries isométricas, sons |
| `js/body.js` | corpo: perfil, peso, metabolismo basal (Mifflin-St Jeor / Katch-McArdle) e gráficos |
| `js/stats.js` | consultas: recordes, 1RM (Epley), volume, grupos parados |
| `js/db.js` / `js/sync.js` | armazenamento local + fila de envio / sincronização com a planilha |
| `js/exercises.js` | biblioteca base (~160 exercícios) |
| `apps-script/Code.gs` | backend na planilha: cria as abas sozinho e liga o Google Agenda |
| `apps-script/Strava.gs` | opcional, importa corridas do Strava (em stand-by) |
| `tools/test-strava.mjs` | testa o Code.gs (importação do Strava) com Google e Strava simulados |
| `tools/test-extrato.mjs` | testa valores, faturas e leitura de extratos |
| `tools/test-script.mjs` | testa o Code.gs com planilha e agenda simuladas |
| `tools/serve.mjs` | servidor local com planilha simulada (`node tools/serve.mjs`, chave `teste`, URL `http://localhost:5190/mock/exec`) |

## Publicar uma nova versão
Ao alterar arquivos, troque `VERSION` em `sw.js` (e `APP_VERSION` em `js/app.js`) e faça push na `main`.
