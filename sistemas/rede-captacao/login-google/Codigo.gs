/**
 * Login Google · Sistema de Monitoramento da Rede de Captação (SECAP · Prefeitura de Goiânia) · v2.2.0
 *
 * Projeto Apps Script SEPARADO do sistema, publicado como app da Web:
 *   Executar como: "Usuário que acessa o app da Web"   ·   Quem pode acessar: "Qualquer pessoa com Conta do Google"
 * Assim o Google informa, com segurança, o e-mail da conta de quem clicou em "Entrar com Google".
 * O único escopo pedido é ver o endereço de e-mail (userinfo.email): este app não lê nem grava nada da conta.
 *
 * O app devolve ao sistema uma confirmação { v, e, t, n, s } assinada com HMAC-SHA256 usando a chave
 * SEGREDO_LOGIN_GOOGLE (a MESMA chave nas propriedades dos dois projetos; nunca na planilha nem no código).
 * O sistema aceita a confirmação por 3 minutos e uma única vez.
 *
 * Propriedades do script (Configurações do projeto › Propriedades do script):
 *   SEGREDO_LOGIN_GOOGLE  chave compartilhada (64 caracteres aleatórios)
 *   URL_SISTEMA           endereço /exec do sistema
 *   URL_LOGIN             endereço /exec deste app (para o link "Usar outra conta Google")
 *   URL_PORTAL            (opcional) página do portal que abre o sistema, ex.: https://<portal>/rede-captacao/
 */

function doGet(e) {
  var props = PropertiesService.getScriptProperties();
  var email = '';
  try { email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch (x) { email = ''; }
  var segredo = props.getProperty('SEGREDO_LOGIN_GOOGLE') || '';
  var portal = props.getProperty('URL_PORTAL') || '';
  var sistema = props.getProperty('URL_SISTEMA') || '';
  var destino = (e && e.parameter && e.parameter.r === 'portal' && portal) ? portal : sistema;
  var t = HtmlService.createTemplateFromFile('Pagina');
  t.email = email;
  t.destino = '';
  t.erro = '';
  var proprio = props.getProperty('URL_LOGIN') || '';
  t.trocar = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(proprio + (e && e.parameter && e.parameter.r ? '?r=' + encodeURIComponent(e.parameter.r) : ''));
  if (!segredo || !/^https:\/\//.test(destino)) t.erro = 'A entrada com Google ainda não foi configurada. Avise a equipe da SECAP.';
  else if (!email) t.erro = 'Não foi possível identificar a sua conta Google. Entre em uma conta Google e tente novamente.';
  else {
    var c = { v: 1, e: email, t: Date.now(), n: Utilities.getUuid() };
    c.s = hex_(Utilities.computeHmacSha256Signature(c.v + '\n' + c.e + '\n' + c.t + '\n' + c.n, segredo, Utilities.Charset.UTF_8));
    t.destino = destino + (destino.indexOf('?') === -1 ? '?' : '&') + 'g=' + encodeURIComponent(JSON.stringify(c));
  }
  return t.evaluate()
    .setTitle('Entrar com Google · Monitoramento da Rede de Captação')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
