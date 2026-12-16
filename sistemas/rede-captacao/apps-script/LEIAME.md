# Implantação — versão online (Apps Script + página estática)

## Como a versão online funciona

O sistema continua rodando no Google Apps Script (planilha da SECAP como base de dados).

A página estática (GitHub Pages) é a porta de entrada:
- mostra a identidade da Prefeitura;
- usa fontes e logo locais;
- aplica uma política de segurança (CSP);
- abre o sistema dentro de um quadro, com tela de carregamento e mensagem de falha com "Tentar novamente" / "Abrir em nova aba".

Uma única base de código atende às duas versões. Os arquivos de `src/nucleo` são os mesmos no Apps Script e na versão offline; muda só a plataforma:
- `01_Plataforma.gs`: Sheets, Cache, Lock;
- `01_Plataforma_local.js`: armazenamento do navegador.

## 0. Situação da implantação (16/12/2026)

- **Projeto**: "Monitoramento da Rede de Captação", da conta dirgov.goiania@gmail.com (ID `1N06iSNwscZgEDGdnxu0T0QdjZ72ZJp8J2hxQNbhkZmkW2mR-54dfTsvV`).
- **App da Web**: versão 4 da implantação (v2.2.0, 16/12/2026), executando como dirgov, com acesso de qualquer pessoa. Endereço:
  `https://script.google.com/macros/s/AKfycbx-3tSakfI9XE6WhyDsNO6cCtrI7Bidmetf7FPIvSi-R54OHOWupwF0GT_lOzOBRi3LNA/exec`
- **Base de dados**: planilha `https://docs.google.com/spreadsheets/d/17pPIH1i-ElIeD459dl4d_fQ20WLinLIq4cbK7hJwOW8/edit`, da conta dirgov.
- **Administrador inicial**: secap.goiania@gmail.com. Entre com a conta Google ou defina a senha em "Esqueci minha senha" (código enviado ao e-mail). A senha provisória criada na v2.1.1 só vale para uma última entrada: em seguida o sistema exige uma senha nova.
- **Login Google (v2.2.0)**: projeto "Login Google · Rede de Captação" na conta dirgov (ID `1FA0H_D9ijIu993VMnE5XjMlX7dI6wbexOocFgEQV6kMRq5IXQKqslWyq`; código em `ferramentas/login-google`). Endereço:
  `https://script.google.com/macros/s/AKfycbxlv9XeP1Uc72H4xVzVY8dZI6qPsOUiMU_hyLRxusjkudKg_sYP6nB60gdSUkr9gGTT/exec`. Publicado como app da Web com "Executar como: usuário que acessa" e "Quem pode acessar: qualquer pessoa com Conta do Google".
  - Propriedades do script do Login Google: `SEGREDO_LOGIN_GOOGLE`, `URL_SISTEMA` (o /exec do sistema) e `URL_LOGIN` (o /exec do próprio Login Google) e `URL_PORTAL` (`https://portal-secap.vercel.app/rede-captacao/`) — configuradas em 16/12/2026.
- **Link recomendado (v2.2.1)**: `https://portal-secap.vercel.app/rede-captacao/` (Portal SECAP, pull request #5 publicado em 16/12/2026). Abre o sistema sem os cookies das contas Google e por isso funciona com várias contas conectadas (Chrome/Edge).
  - Propriedades do script do sistema: `SEGREDO_LOGIN_GOOGLE` (o **mesmo** valor) e `URL_LOGIN_GOOGLE` (o /exec do Login Google). Sem essas propriedades, o botão "Entrar com Google" não aparece.
  - Para trocar a chave compartilhada, gere 64 caracteres aleatórios e atualize os dois projetos ao mesmo tempo.
- **Chave das senhas**: `PIMENTA_SENHAS`, criada automaticamente nas propriedades do script do sistema. **Não apague nem altere**: sem ela, nenhuma senha confere, e todos precisariam usar "Esqueci minha senha" ou entrar com Google.
- **E-mails**: recuperação de senha e convites saem da conta dirgov (MailApp; cota de cerca de 100 e-mails por dia em contas gmail). Depois de atualizar o código, rode `configurarSistema` uma vez no editor para autorizar o envio de e-mails.
- **Atenção**: num navegador conectado à conta dona do projeto (dirgov) junto com outras contas, o Google redireciona o endereço para `/macros/u/N/...` e mostra "Página não encontrada". É uma limitação conhecida do Google. Para testar como usuário, use uma janela anônima ou outro navegador.

## 1. Atualizar o projeto Apps Script (v1.0.0 ou v2.0.0 → v2.1.0)

1. Faça uma cópia de segurança do projeto atual: Visão geral → Fazer uma cópia.
2. No editor do Apps Script, **substitua o conteúdo** destes arquivos pelo dos arquivos de `dist/online/apps-script/`:
   - `00_Config.gs` a `09_Api.gs`;
   - `Index.html`, `Estilo.html`, `Planilha.html` e `Scripts.html`;
   - `appsscript.json`.
3. **Crie** os arquivos novos, com os mesmos nomes:
   - `10_Monitoramento.gs` (script);
   - `Ativos.html` (HTML). Contém as fontes e a logo em base64; não edite à mão. Para regenerar, rode `ferramentas/montar.py`.
4. Execute `configurarSistema` uma vez, no menu Executar. A função:
   - cria a aba `Monitoramentos` na planilha de dados;
   - não altera os registros existentes (verificado pelo teste `plataforma_gas.test.js`).
5. Publique uma nova versão em Implantar → Gerenciar implantações → editar (lápis) → Versão: **Nova versão** → Implantar. O endereço `/exec` continua o mesmo.
6. Em **Usuários e perfis → Perfil e módulos**:
   - libere aos Editores dos órgãos o módulo "Monitoramento (preenchimento das etapas)";
   - **designe os analistas** marcando "Análise do monitoramento (parecer)", com os órgãos que cada um analisa. Sem essa designação, nenhum monitoramento pode ser analisado.

   O módulo de análise é de atribuição explícita: vale também para administradores, que não o têm automaticamente. A conta proprietária pode atribuí-lo a si mesma.
7. Quando a SECAP tiver os arquivos oficiais da assinatura, horizontal e vertical, colorida e negativa, substitua os quatro PNG de `assets/logo` mantendo os nomes. Depois rode `ferramentas/montar.py` e publique de novo.

## 2. Publicar a página estática (GitHub Pages)

1. Copie o conteúdo de `dist/online/pagina-estatica/` para um repositório (por exemplo, `gerempegoiania-max/rede-captacao`). O arquivo `.nojekyll` já vem incluído.
2. Se o endereço `/exec` mudar, ajuste a meta `rc-endereco-exec` em `index.html`.
3. Em Settings → Pages, escolha a branch principal, pasta raiz.
4. Abra a página publicada e confira:
   - a logo e as fontes carregam sem pedidos externos;
   - o sistema abre no quadro.

## 3. Versão offline

O arquivo `dist/offline/Rede_Captacao_v2_offline.html`:
- é único e não depende de internet nem de recursos externos;
- traz as contas de demonstração na tela de login;
- guarda os dados somente no navegador.

Para restaurar a base da aba Nov.26, use "Reiniciar dados do protótipo".

## 4. Gerar e testar

```
python3 ferramentas/montar.py                           # gera dist/ (offline, apps-script, zip, página estática)
node --test testes/nucleo/*.test.js testes/gas/*.test.js
python3 testes/interface/ui_teste.py                    # Playwright + Chrome; acessibilidade com axe-core (variável AXE)
python3 testes/interface/pagina_estatica_teste.py
python3 ferramentas/capturar_telas.py && python3 ferramentas/gerar_manuais.py   # telas e manuais em PDF
```
