# Ligar o app à sua planilha (uns 5 minutos, feito uma vez só)

Faça no computador, logado na sua conta Google pessoal.

## 1. Criar a planilha
1. Abra <https://sheets.new> — cria uma planilha em branco.
2. Dê um nome, por exemplo **Diário de Treino**.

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
1. Recarregue a planilha (F5). Aparece o menu **Diário de Treino**.
2. **Diário de Treino → Gerar link de conexão do celular**, cole a URL `/exec` e confirme.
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
- **v2** (dez/2026): abas **Medidas** e **Perfil** (peso, % de gordura, cintura, altura, nascimento). Enquanto a planilha estiver no v1, o app guarda essas informações no celular e avisa em Ajustes; elas sobem sozinhas depois da atualização.

### Boas práticas
- Pode olhar, filtrar e criar gráficos à vontade na planilha. Se editar um valor à mão, ele chega ao app na próxima sincronização.
- Para apagar um registro, escreva `sim` na coluna **excluido** (não apague a linha — senão o celular manda de volta).
- Não renomeie as abas nem os cabeçalhos.
