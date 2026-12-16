# Rede de Captação — módulo do Portal SECAP

Página de entrada do **Sistema de Monitoramento da Rede de Captação** (Prefeitura de Goiânia · SECAP), publicada junto com o portal em `/rede-captacao/`.

- O sistema em si roda no Google Apps Script (conta `dirgov.goiania@gmail.com`, projeto "Monitoramento da Rede de Captação"). Esta página só o carrega num quadro, com a identidade visual GYN UI v1.1, tela de carregamento e aviso de falha com "Tentar novamente" e "Abrir em nova aba".
- O endereço da implantação (termina em `/exec`) fica na meta `rc-endereco-exec` de `index.html`. Ao criar uma **nova implantação** no Apps Script, troque esse valor; ao publicar uma **nova versão da mesma implantação**, nada muda aqui.
- No menu do portal, o item **Rede de Captação** (grupo "Gestão e acompanhamento") abre esta página em nova aba. O link é configurado em `public/supabase-config.js` (`SECAP_LINKS.captacao`) e pode ser um caminho do portal ou um endereço https.
- O login e os perfis (Administrador, Editor, Consulta e o módulo de Análise) são os do próprio sistema, não os do portal; por isso o item fica visível para todos os usuários do portal.
- Quem estiver conectado a várias contas Google no mesmo navegador pode ver erro 404 dentro do quadro (limitação do Google). Use "Abrir em nova aba" ou uma janela com só uma conta.

Fonte: pacote `Rede_Captacao_v2.x` (pasta `pagina-estatica`). Não edite os arquivos daqui sem atualizar também o pacote.
