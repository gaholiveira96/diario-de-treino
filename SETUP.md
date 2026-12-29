# Ligar o app à sua planilha (uns 5 minutos, feito uma vez só)

Faça no computador, logado na sua conta Google pessoal.

## 1. Criar a planilha
1. Abra <https://sheets.new> — cria uma planilha em branco.
2. Dê um nome, por exemplo **Eixo**.

## 2. Colar o script
1. Na planilha: **Extensões → Apps Script**.
2. Apague o que estiver no editor e cole **todo** o conteúdo do arquivo `apps-script/Code.gs`.
3. Clique no disquete (**Salvar**).

## 3. Preparar as abas
1. No topo do editor, escolha a função **`setup`** e clique em **Executar**.
2. O Google pede autorização: **Revisar permissões → sua conta → Avançado → Acessar (não seguro) → Permitir**.
   (O aviso aparece porque o script é seu e não passou por revisão do Google; ele só mexe nesta planilha.)
3. Volte à planilha: devem aparecer as abas Treinos, Series, Corridas, Rotinas e Exercicios.

## 4. Publicar o script
1. No editor: **Implantar → Nova implantação**.
2. Na engrenagem ao lado de "Selecione o tipo", escolha **App da Web**.
3. Preencha:
   - **Executar como:** Eu
   - **Quem pode acessar:** Qualquer pessoa
4. **Implantar** e copie a **URL do app da Web** (termina em `/exec`).

> "Qualquer pessoa" é necessário para o celular conseguir falar com a planilha sem login. Mesmo assim, ninguém grava nada sem a chave secreta que o `setup` criou.

## 5. Conectar o celular
1. Recarregue a planilha (F5). Aparece o menu **Eixo**.
2. **Eixo → Gerar link de conexão do celular**, cole a URL `/exec` e confirme.
3. Copie o link que aparece, mande para você mesmo (WhatsApp/e-mail) e **abra no celular, no Chrome**.
4. O app abre, conecta e mostra "Planilha conectada ✅".

## 6. Instalar na tela inicial
No Chrome do celular: menu **⋮ → Adicionar à tela inicial → Instalar**.

---

### Se precisar mudar o script depois
1. **Extensões → Apps Script**, apague tudo, cole o `Code.gs` novo e salve.
2. Escolha a função **`setup`** e clique em **Executar** — cria abas novas, se houver (não apaga nada).
3. **Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar**. A URL continua a mesma, não precisa reconectar o celular.

Histórico de versões do script:
- **v4** (dez/2026): o script passa a criar sozinho as abas e colunas de que o app precisar, então **áreas novas não exigem mais trocar o código**. Lê o Google Agenda e cria nele os eventos feitos no app. Ao rodar o `setup`, o Google pede autorização para a agenda. O Strava foi para um arquivo separado e opcional, e a permissão dele deixou de ser pedida.
- **v2** (dez/2026): abas **Medidas** e **Perfil** (peso, % de gordura, cintura, altura, nascimento). Enquanto a planilha estiver no v1, o app guarda essas informações no celular e avisa em Ajustes; elas sobem sozinhas depois da atualização.
- **v3** (dez/2026): importação de corridas do **Strava**. Acrescenta as colunas `nome`, `origem` e `strava_id` no fim da aba Corridas (as linhas antigas não mudam). Ao rodar o `setup`, o Google pede autorização de novo, agora também para "conectar a um serviço externo" e "executar quando você não estiver presente" — é o acesso ao Strava e a busca de hora em hora.

## Strava (opcional)
Só corridas (Run, Trail Run e esteira/Virtual Run); pedal, caminhada e musculação são ignorados. Somente leitura: nada é enviado ao Strava.

1. No Apps Script, crie um segundo arquivo com o conteúdo de `apps-script/Strava.gs`, publique uma nova versão e abra <https://www.strava.com/settings/api> e crie um aplicativo:
   - **Nome:** `Eixo pessoal` (o Strava não aceita a palavra "Strava" no nome)
   - **Categoria:** Training
   - **Site:** `https://gaholiveira96.github.io/diario-de-treino/`
   - **Domínio de retorno da autorização:** `script.google.com`
   - **Ícone:** qualquer imagem (pode usar `icons/icon-512.png` deste repositório)
2. Na planilha: **Eixo → Conectar Strava**. Cole a URL `/exec` (se pedir), o **Client ID** e o **Client Secret** que o Strava mostrou.
3. Clique em **Autorizar no Strava** e confirme, deixando marcada a permissão de ver as atividades.
4. Todo o histórico é importado em segundo plano (alguns minutos; com muitas corridas, continua sozinho a cada minuto). Depois disso, a cada hora e sempre que o app sincroniza.

Detalhes:
- O Client Secret e a autorização ficam nas Propriedades do script — nunca no app nem na planilha.
- Corrida excluída ou editada no app não é desfeita pela próxima importação.
- Se você tinha lançado uma corrida à mão e ela também veio do Strava, a tela Corridas pergunta qual manter.
- **Importar agora** e **Desconectar Strava** ficam no mesmo menu da planilha.
- Para testar o script fora do Google: `node tools/test-strava.mjs`.

### Boas práticas
- Pode olhar, filtrar e criar gráficos à vontade na planilha. Se editar um valor à mão, ele chega ao app na próxima sincronização.
- Para apagar um registro, escreva `sim` na coluna **excluido** (não apague a linha — senão o celular manda de volta).
- Não renomeie as abas nem os cabeçalhos.
- Exercícios isométricos (prancha etc.) são gravados por tempo: na aba Series, a coluna **reps** mostra os segundos, por exemplo `45s`.
