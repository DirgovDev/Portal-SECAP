# Sistema de Monitoramento da Rede de Captação — código-fonte do Apps Script

- `apps-script/`: arquivos do projeto Apps Script "Monitoramento da Rede de Captação" (conta dirgov.goiania@gmail.com), publicado como app da Web. A página do portal `public/rede-captacao/` abre este app.
- `login-google/`: projeto Apps Script separado ("Login Google"), publicado como app da Web executado pelo **usuário que acessa** (qualquer pessoa com Conta do Google). Confirma o e-mail da conta Google e devolve ao sistema uma confirmação assinada (HMAC-SHA256, válida por 3 minutos, uso único).
- Nenhum segredo fica no código: a chave das senhas (`PIMENTA_SENHAS`) e a chave compartilhada do login Google (`SEGREDO_LOGIN_GOOGLE`) ficam nas propriedades de cada script.
- Fonte completa, testes e manuais: pacote `Rede_Captacao_v2.x_pacote.zip` entregue à SECAP. Não edite estes arquivos à mão sem atualizar o pacote.
