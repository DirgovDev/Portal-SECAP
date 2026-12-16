/**
 * Sistema de Monitoramento da Rede de Captação · 04_Acesso.gs
 * Usuários, perfis, situação do acesso, sessões e permissões por módulo.
 *
 * Reproduz a lógica do "Sistema de solicitações de Modernização - SECAP":
 *  - aba Usuarios: E-mail, Nome, Matrícula, Lotação, Primeiro acesso, Último acesso, Situação do acesso;
 *  - situação do acesso: Ativo, Pendente (aguarda aprovação) ou Recusado (acesso inativo/bloqueado);
 *  - aba Configuracoes: lista de e-mails de administradores e lista de "acesso permitido"
 *    (e-mail ou @domínio liberados automaticamente no primeiro acesso);
 *  - a conta proprietária é sempre administradora; administradores estão sempre ativos e não podem
 *    ser recusados sem antes perder o perfil de administrador;
 *  - aba Permissoes (equivalente à aba Papeis): perfil, módulos, órgãos e ato de designação (nº SEI).
 * Acesso (v2.2.0): e-mail e senha própria OU conta Google (confirmada por um app auxiliar do Apps Script,
 * ver ferramentas/login-google). Recuperação de senha por código enviado ao e-mail.
 * Senhas: a senha em texto nunca sai do navegador (lá vira uma prova PBKDF2-SHA256 com 100 mil iterações);
 * o servidor guarda só HMAC-SHA256 repetido da prova, com sal aleatório e chave secreta fora da planilha.
 * Nem administradores nem quem abre a planilha conseguem ver ou recuperar a senha de alguém.
 * Usa apenas PLAT (plataforma) e REPO (repositório), definidos em 01_Plataforma.gs.
 */

var EMAIL_RE_ = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailValido_(e) {
  return EMAIL_RE_.test(String(e || ''));
}

function normEmail_(e) {
  return String(e || '').trim().toLowerCase();
}

/* ---------------------------------------------------------------- configurações */

/** Configurações com o proprietário sempre incluído entre os administradores. */
function lerConfiguracoes_() {
  var c = REPO.lerConfig();
  var admins = (c.administradores || []).map(normEmail_).filter(emailValido_);
  if (admins.indexOf(APP.EMAIL_PROPRIETARIO) === -1) admins.push(APP.EMAIL_PROPRIETARIO);
  return { administradores: admins, acessoPermitido: (c.acessoPermitido || []).map(normEmail_).filter(Boolean) };
}

function ehAdmin_(email) {
  return lerConfiguracoes_().administradores.indexOf(normEmail_(email)) !== -1;
}

function acessoPermitido_(email, lista) {
  var dominio = email.slice(email.indexOf('@'));
  return lista.some(function (item) { return item.charAt(0) === '@' ? item === dominio : item === email; });
}

/* ---------------------------------------------------------------- usuários */

function buscarUsuario_(email) {
  email = normEmail_(email);
  return REPO.ler('Usuarios').filter(function (u) { return u.email === email; })[0] || null;
}

function normalizarSituacao_(v) {
  var s = String(v || '').trim();
  if (!s || s === SITUACAO.ATIVO) return SITUACAO.ATIVO;
  if (s === SITUACAO.PENDENTE) return SITUACAO.PENDENTE;
  return SITUACAO.RECUSADO;
}

/** Situação efetiva: administradores sempre ativos. */
function situacaoDoUsuario_(email) {
  if (ehAdmin_(email)) return SITUACAO.ATIVO;
  var u = buscarUsuario_(email);
  return u ? normalizarSituacao_(u.situacao) : SITUACAO.PENDENTE;
}

function situacaoInicial_(email) {
  if (ehAdmin_(email)) return SITUACAO.ATIVO;
  var cfg = lerConfiguracoes_();
  return cfg.acessoPermitido.length && acessoPermitido_(email, cfg.acessoPermitido) ? SITUACAO.ATIVO : SITUACAO.PENDENTE;
}

/** Perfil, módulos e órgãos de um usuário (estado usado também pela auditoria). */
function estadoPerfil_(email) {
  email = normEmail_(email);
  if (ehAdmin_(email)) {
    var p0 = REPO.ler('Permissoes').filter(function (p) { return p.email === email; })[0];
    var explicitos = ((p0 && p0.modulos) || []).filter(function (m) { return MODULOS_EXPLICITOS.indexOf(m) !== -1; });
    return { perfil: PERFIS.ADMIN, modulos: Object.keys(MODULOS).filter(function (m) { return MODULOS_EXPLICITOS.indexOf(m) === -1; }).concat(explicitos),
      orgaos: [], ato: p0 ? (p0.ato || '') : '' };
  }
  var p = REPO.ler('Permissoes').filter(function (x) { return x.email === email; })[0];
  if (!p) return { perfil: PERFIS.CONSULTA, modulos: [], orgaos: [], ato: '' };
  return {
    perfil: p.perfil === PERFIS.EDITOR ? PERFIS.EDITOR : PERFIS.CONSULTA,
    modulos: p.perfil === PERFIS.EDITOR ? (p.modulos || []).filter(function (m) { return MODULOS[m]; }) : [],
    orgaos: (p.orgaos || []).map(normalizarOrgao_).filter(Boolean),
    ato: p.ato || ''
  };
}

/** Grava um estado de perfil (inclui entrar/sair da lista de administradores). */
function aplicarPerfil_(email, estado) {
  email = normEmail_(email);
  var cfgBruta = REPO.lerConfig();
  var admins = (cfgBruta.administradores || []).map(normEmail_);
  if (estado.perfil === PERFIS.ADMIN) {
    if (admins.indexOf(email) === -1) admins.push(email);
  } else {
    if (email === APP.EMAIL_PROPRIETARIO) throw erroUsuario_('A conta proprietária (' + APP.EMAIL_PROPRIETARIO + ') é sempre administradora.');
    admins = admins.filter(function (a) { return a !== email; });
  }
  REPO.gravarConfig({ administradores: admins, acessoPermitido: cfgBruta.acessoPermitido || [] });
  var linha = {
    email: email,
    perfil: estado.perfil === PERFIS.ADMIN ? PERFIS.ADMIN : (estado.perfil === PERFIS.EDITOR ? PERFIS.EDITOR : PERFIS.CONSULTA),
    // Editor: módulos marcados. Administrador: só os módulos de atribuição explícita (ex.: Análise), pois os demais são implícitos.
    modulos: estado.perfil === PERFIS.EDITOR ? (estado.modulos || []).filter(function (m) { return MODULOS[m]; })
      : (estado.perfil === PERFIS.ADMIN ? (estado.modulos || []).filter(function (m) { return MODULOS_EXPLICITOS.indexOf(m) !== -1; }) : []),
    orgaos: estado.perfil === PERFIS.ADMIN ? [] : (estado.orgaos || []).map(normalizarOrgao_).filter(Boolean),
    ato: String(estado.ato || '').slice(0, 200)
  };
  var existe = REPO.ler('Permissoes').some(function (p) { return p.email === email; });
  if (existe) REPO.atualizar('Permissoes', linha); else REPO.inserir('Permissoes', linha);
}

/* ---------------------------------------------------------------- senhas */

/**
 * Esquema v2. "prova" = PBKDF2-SHA256(senha, APP.PREFIXO_SAL + e-mail, APP.PBKDF2_ITERACOES), calculada no navegador.
 * Guardado: 'v2$<iterações>$<sal>$<hex>', com hex = HMAC-SHA256 repetido usando a chave secreta PIMENTA_SENHAS.
 */
var PROVA_RE_ = /^[0-9a-f]{64}$/;

function hashSenha_(prova, sal, iteracoes) {
  prova = String(prova || '').toLowerCase();
  if (!PROVA_RE_.test(prova)) throw erroUsuario_('A senha não pôde ser protegida neste navegador. Atualize a página e tente novamente.');
  sal = sal || PLAT.aleatorioHex(32);
  iteracoes = iteracoes || APP.ITERACOES_SERVIDOR;
  var chave = PLAT.segredo('PIMENTA_SENHAS', true);
  var h = PLAT.hmacSha256Hex(chave, sal + ':' + prova);
  for (var i = 1; i < iteracoes; i++) h = PLAT.hmacSha256Hex(chave, h + sal);
  return 'v2$' + iteracoes + '$' + sal + '$' + h;
}

/** Comparação em tempo constante (não revela em que posição os textos diferem). */
function iguaisSeguro_(a, b) {
  a = String(a || ''); b = String(b || '');
  var d = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

function senhaLegada_(registro) { return /^sha256i\$/.test(String(registro || '')); }

/** Confere a prova contra o hash v2. Hashes do esquema antigo nunca conferem por aqui. */
function conferirSenha_(prova, registro) {
  var p = String(registro || '').split('$');
  if (p.length !== 4 || p[0] !== 'v2' || !PROVA_RE_.test(String(prova || '').toLowerCase())) return false;
  return iguaisSeguro_(hashSenha_(prova, p[2], Number(p[1])), registro);
}

/** Esquema antigo (até v2.1.2): SHA-256 com sal repetido. Só para a primeira entrada depois da atualização. */
function conferirSenhaLegada_(senha, registro) {
  var p = String(registro || '').split('$');
  if (p.length !== 4 || p[0] !== 'sha256i') return false;
  var h = PLAT.sha256Hex(p[2] + ':' + String(senha || ''));
  for (var i = 1; i < Number(p[1]); i++) h = PLAT.sha256Hex(h + p[2]);
  return iguaisSeguro_('sha256i$' + p[1] + '$' + p[2] + '$' + h, registro);
}

function credencialDe_(email) {
  return REPO.ler('Credenciais').filter(function (c) { return c.email === email; })[0] || null;
}

/** Grava (ou substitui) a senha de uma conta a partir da prova. */
function gravarSenha_(email, prova) {
  var cred = credencialDe_(email);
  var linha = { email: email, hash: hashSenha_(prova), alteradaEm: PLAT.agoraTexto() };
  if (cred) REPO.atualizar('Credenciais', linha); else REPO.inserir('Credenciais', linha);
}

/** Encerra todas as sessões abertas de uma conta (troca ou redefinição de senha). */
function revogarSessoes_(email) {
  PLAT.cachePut('REVOGA_' + email, String(Date.now()), APP.SESSAO_TTL_SEG);
}

/* ---------------------------------------------------------------- sessões */

/** opcoes: { via: 'senha'|'google', trocarSenha: true quando a senha precisa ser redefinida antes de usar o sistema } */
function criarSessao_(email, nome, opcoes) {
  opcoes = opcoes || {};
  var token = PLAT.aleatorioHex(64);
  var criadaMs = Math.max(Date.now(), Number(PLAT.cacheGet('REVOGA_' + email) || 0) + 1); // sempre depois da última revogação
  PLAT.cachePut('SESSAO_' + token, JSON.stringify({ email: email, nome: nome, criada: PLAT.agoraTexto(), criadaMs: criadaMs,
    via: opcoes.via || 'senha', trocarSenha: !!opcoes.trocarSenha }), APP.SESSAO_TTL_SEG);
  return token;
}

/**
 * Contexto da chamada: quem é o usuário, se é administrador, perfil, módulos e órgãos.
 * Recusa sessões expiradas e usuários que deixaram de estar ativos.
 */
function contextoDeSessao_(token) {
  var bruto = token ? PLAT.cacheGet('SESSAO_' + token) : null;
  if (!bruto) throw erroUsuario_('Sua sessão expirou ou não é válida. Entre novamente.', 'sessao');
  var s = JSON.parse(bruto);
  var revogada = Number(PLAT.cacheGet('REVOGA_' + s.email) || 0);
  if (revogada && (!s.criadaMs || s.criadaMs <= revogada)) {
    PLAT.cacheRemove('SESSAO_' + token);
    throw erroUsuario_('Sua senha foi alterada. Entre novamente.', 'sessao');
  }
  PLAT.cachePut('SESSAO_' + token, bruto, APP.SESSAO_TTL_SEG); // renova
  var situacao = situacaoDoUsuario_(s.email);
  if (situacao !== SITUACAO.ATIVO) {
    PLAT.cacheRemove('SESSAO_' + token);
    throw erroUsuario_('Seu acesso não está ativo (situação: ' + situacao + ').', 'sessao');
  }
  var u = buscarUsuario_(s.email);
  var est = estadoPerfil_(s.email);
  return {
    email: s.email, nome: (u && u.nome) || s.nome || s.email, token: token,
    admin: est.perfil === PERFIS.ADMIN, perfil: est.perfil, modulos: est.modulos, orgaos: est.orgaos,
    trocarSenha: !!s.trocarSenha, via: s.via || 'senha'
  };
}

function exigirAdmin_(ctx) {
  if (!ctx.admin) throw erroUsuario_('Operação permitida apenas para administradores.');
}

/**
 * Módulos comuns: administrador sempre pode; Editor, se o módulo estiver marcado.
 * Módulos de atribuição explícita (MODULOS_EXPLICITOS, ex.: Análise do monitoramento): somente quem tiver o módulo
 * marcado no perfil — inclusive administradores. Consulta nunca tem módulos.
 */
function podeModulo_(ctx, modulo) {
  if (MODULOS_EXPLICITOS.indexOf(modulo) !== -1) {
    return (ctx.admin || ctx.perfil === PERFIS.EDITOR) && (ctx.modulos || []).indexOf(modulo) !== -1;
  }
  return ctx.admin || (ctx.perfil === PERFIS.EDITOR && ctx.modulos.indexOf(modulo) !== -1);
}

function exigirModulo_(ctx, modulo) {
  if (!podeModulo_(ctx, modulo)) throw erroUsuario_('Você não tem permissão para o módulo "' + MODULOS[modulo] + '".');
}

/** Restrição por órgão (vazio = todos os órgãos). */
function podeOrgao_(ctx, orgao) {
  return ctx.admin || !ctx.orgaos.length || ctx.orgaos.indexOf(normalizarOrgao_(orgao)) !== -1;
}

/* ---------------------------------------------------------------- ações públicas (sem sessão) */

var ERRO_LOGIN_ = 'E-mail ou senha incorretos. Confira os dados e tente novamente.';

function bloqueioLogin_(email) {
  var n = Number(PLAT.cacheGet('FALHAS_' + email) || 0);
  if (n >= APP.LOGIN_FALHAS_MAX) {
    throw erroUsuario_('Muitas tentativas sem sucesso. Aguarde 15 minutos ou use "Esqueci minha senha".', 'bloqueado');
  }
}
function registrarFalhaLogin_(email) {
  PLAT.cachePut('FALHAS_' + email, String(Number(PLAT.cacheGet('FALHAS_' + email) || 0) + 1), APP.LOGIN_BLOQUEIO_SEG);
}

/** Abre a sessão de quem já provou a identidade (senha ou Google), conferindo a situação do acesso. */
function abrirSessao_(email, via, trocarSenha) {
  var u = buscarUsuario_(email);
  var ator = { email: email, nome: u ? u.nome : '' };
  var sit = situacaoDoUsuario_(email);
  if (sit !== SITUACAO.ATIVO) {
    registrarAuditoria_(ator, { acao: 'LOGIN_FALHA', entidade: 'Sessão', entidadeId: email, descricao: 'Acesso ' + sit.toLowerCase() + (via === 'google' ? ' (conta Google)' : '') });
    throw erroUsuario_(sit === SITUACAO.PENDENTE
      ? 'Seu acesso ainda aguarda aprovação de um administrador.'
      : 'Seu acesso a este sistema não está liberado. Procure um administrador da SECAP.');
  }
  var agora = PLAT.agoraTexto();
  if (u) {
    u.ultimoAcesso = agora;
    if (!u.primeiroAcesso) u.primeiroAcesso = agora;
    if (ehAdmin_(email) && u.situacao !== SITUACAO.ATIVO) u.situacao = SITUACAO.ATIVO;
    REPO.atualizar('Usuarios', u);
  } else {
    REPO.inserir('Usuarios', { email: email, nome: email.split('@')[0], matricula: '', lotacao: '', primeiroAcesso: agora, ultimoAcesso: agora, situacao: SITUACAO.ATIVO });
  }
  PLAT.cacheRemove('FALHAS_' + email);
  registrarAuditoria_(ator, { acao: 'LOGIN', entidade: 'Sessão', entidadeId: email,
    descricao: via === 'google' ? 'Entrada no sistema com a conta Google' : 'Entrada no sistema com e-mail e senha' });
  return { token: criarSessao_(email, ator.nome, { via: via, trocarSenha: trocarSenha }), trocarSenha: !!trocarSenha };
}

/**
 * Entrar com e-mail e senha. dados: { email, prova } — e, só para contas com senha no esquema antigo, { senha }
 * uma única vez (o servidor pede com o código 'senha_antiga'); nesse caso a pessoa define uma senha nova antes de continuar.
 */
function contaEntrar_(dados) {
  var email = normEmail_(dados.email);
  var ator = { email: email || '(não informado)', nome: '' };
  bloqueioLogin_(email);
  var cred = credencialDe_(email);
  var ok = false, trocar = false;
  if (cred && senhaLegada_(cred.hash)) {
    if (dados.senha === undefined || dados.senha === null || dados.senha === '') {
      throw erroUsuario_('Esta conta usa a proteção de senha antiga. Confirme a senha para atualizá-la.', 'senha_antiga');
    }
    ok = conferirSenhaLegada_(dados.senha, cred.hash);
    trocar = ok;
  } else if (cred) {
    ok = conferirSenha_(dados.prova, cred.hash);
  }
  if (!ok) {
    registrarFalhaLogin_(email);
    registrarAuditoria_(ator, { acao: 'LOGIN_FALHA', entidade: 'Sessão', entidadeId: email, descricao: 'E-mail ou senha incorretos' });
    throw erroUsuario_(ERRO_LOGIN_);
  }
  return abrirSessao_(email, 'senha', trocar);
}

/**
 * Cadastro feito pela própria pessoa. Fica Ativo se o e-mail/domínio estiver na lista de
 * acesso permitido; senão fica Pendente até um administrador aprovar. dados.prova: senha já protegida no navegador.
 */
function contaCadastrar_(dados) {
  var email = normEmail_(dados.email);
  var nome = limpar_(dados.nome).slice(0, 120);
  if (!emailValido_(email)) throw erroUsuario_('Informe um e-mail válido.');
  if (nome.length < 3) throw erroUsuario_('Informe o nome completo.');
  if (!PROVA_RE_.test(String(dados.prova || ''))) throw erroUsuario_('Defina uma senha (mínimo de ' + APP.SENHA_MIN + ' caracteres, com letras e números).');
  return PLAT.travar(function () {
    if (credencialDe_(email)) throw erroUsuario_('Já existe uma conta com este e-mail. Use "Entrar" ou "Esqueci minha senha".');
    var existente = buscarUsuario_(email);
    if (existente) throw erroUsuario_('Este e-mail já está cadastrado. Use "Entrar com Google" ou "Esqueci minha senha" para definir a senha.');
    var sit = situacaoInicial_(email);
    REPO.inserir('Usuarios', { email: email, nome: nome, matricula: limpar_(dados.matricula).slice(0, 40), lotacao: limpar_(dados.lotacao).slice(0, 120),
      primeiroAcesso: '', ultimoAcesso: '', situacao: sit });
    gravarSenha_(email, dados.prova);
    registrarAuditoria_({ email: email, nome: nome }, {
      acao: 'USUARIO_CADASTRO', entidade: 'Usuário', entidadeId: email,
      descricao: 'Conta criada pelo próprio usuário — situação inicial: ' + sit, anterior: null, novo: { situacao: sit }
    });
    if (sit === SITUACAO.PENDENTE) notificarAdminsSolicitacao_({ email: email, nome: nome, matricula: limpar_(dados.matricula), lotacao: limpar_(dados.lotacao) }, 'e-mail e senha');
    return { situacao: sit, mensagem: sit === SITUACAO.ATIVO
      ? 'Conta criada. Você já pode entrar.'
      : 'Conta criada. Um administrador precisa aprovar seu acesso antes do primeiro login.' };
  });
}

/* ------------------------------------------------ recuperação de senha (código por e-mail) */

var ALFABETO_CODIGO_ = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I

function gerarCodigo_() {
  var hex = PLAT.aleatorioHex(16), c = '';
  for (var i = 0; i < 8; i++) c += ALFABETO_CODIGO_.charAt(parseInt(hex.substr(i * 2, 2), 16) % ALFABETO_CODIGO_.length);
  return c;
}
function hashCodigo_(email, codigo) { return PLAT.sha256Hex('codigo|' + email + '|' + String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '')); }

/** Gera e envia um código de uso único. tipo: 'recuperacao' (30 min) ou 'convite' (6 h, conta criada pelo administrador). */
function enviarCodigo_(email, nome, tipo) {
  var codigo = gerarCodigo_();
  var ttl = tipo === 'convite' ? APP.CONVITE_TTL_SEG : APP.RECUPERACAO_TTL_SEG;
  PLAT.cachePut('CODIGO_' + email, JSON.stringify({ h: hashCodigo_(email, codigo), t: 0 }), ttl);
  var minutos = Math.round(ttl / 60), validade = minutos >= 120 ? (minutos / 60) + ' horas' : minutos + ' minutos';
  var assunto = tipo === 'convite' ? 'Seu acesso ao Sistema de Monitoramento da Rede de Captação' : 'Código para redefinir sua senha — Rede de Captação';
  var abertura = tipo === 'convite'
    ? 'Um administrador da SECAP cadastrou você no Sistema de Monitoramento da Rede de Captação. Para definir a sua senha, abra o sistema, clique em "Esqueci minha senha" › "Já tenho um código" e informe:'
    : 'Recebemos um pedido para redefinir a senha da sua conta no Sistema de Monitoramento da Rede de Captação. Para continuar, informe o código abaixo na tela "Esqueci minha senha":';
  var texto = 'Olá, ' + (nome || email) + '.\n\n' + abertura + '\n\n    ' + codigo + '\n\nO código vale por ' + validade + ' e só pode ser usado uma vez.' +
    (tipo === 'convite' ? ' Se o seu e-mail for uma conta Google, você também pode usar "Entrar com Google".' : '') +
    '\nSe você não pediu isto, ignore esta mensagem: sua senha continua a mesma.\n\nNinguém da SECAP pede a sua senha ou este código.\n\nSECAP · Prefeitura de Goiânia';
  var html = '<div style="font-family:Arial,sans-serif;color:#1d2b33;max-width:560px">' +
    '<div style="height:6px;background:linear-gradient(90deg,#FFF200 25%,#F37021 25% 50%,#194621 50% 75%,#002F47 75%)"></div>' +
    '<h2 style="color:#002F47;font-size:18px">Sistema de Monitoramento da Rede de Captação</h2>' +
    '<p>Olá, ' + escaparHtml_(nome || email) + '.</p><p>' + escaparHtml_(abertura) + '</p>' +
    '<p style="font-size:28px;letter-spacing:6px;font-weight:bold;color:#002F47;background:#E6EEF2;padding:12px 18px;display:inline-block">' + codigo + '</p>' +
    '<p>O código vale por ' + validade + ' e só pode ser usado uma vez.' + (tipo === 'convite' ? ' Se o seu e-mail for uma conta Google, você também pode usar <strong>Entrar com Google</strong>.' : '') + '</p>' +
    '<p style="color:#556563;font-size:13px">Se você não pediu isto, ignore esta mensagem: sua senha continua a mesma. Ninguém da SECAP pede a sua senha ou este código.</p>' +
    '<p style="color:#556563;font-size:13px">SECAP · Prefeitura de Goiânia</p></div>';
  PLAT.enviarEmail(email, assunto, texto, html);
  return codigo;
}

function escaparHtml_(t) {
  return String(t || '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

var MSG_RECUPERACAO_ = 'Se o e-mail estiver cadastrado, você receberá em instantes um código para redefinir a senha. Confira também a caixa de spam.';

/** "Esqueci minha senha": sempre responde a mesma mensagem (não revela se o e-mail existe). */
function contaSolicitarRecuperacao_(dados) {
  var email = normEmail_(dados.email);
  if (!emailValido_(email)) throw erroUsuario_('Informe um e-mail válido.');
  var pedidos = Number(PLAT.cacheGet('PEDIDOS_' + email) || 0);
  if (pedidos >= APP.RECUPERACAO_PEDIDOS_MAX) throw erroUsuario_('Já enviamos códigos para este e-mail há pouco. Aguarde 15 minutos e tente de novo.');
  PLAT.cachePut('PEDIDOS_' + email, String(pedidos + 1), 900);
  var u = buscarUsuario_(email);
  var resposta = { mensagem: MSG_RECUPERACAO_ };
  if (u && situacaoDoUsuario_(email) !== SITUACAO.RECUSADO) {
    var codigo = enviarCodigo_(email, u.nome, 'recuperacao');
    registrarAuditoria_({ email: email, nome: u.nome }, { acao: 'SENHA_RECUPERACAO', entidade: 'Usuário', entidadeId: email, descricao: 'Código de recuperação enviado ao e-mail' });
    if (PLAT.emailSimulado) resposta.demonstracao = codigo; // só na versão offline (não há envio de e-mail)
  }
  return resposta;
}

/** Redefine a senha com o código recebido. dados: { email, codigo, prova } */
function contaRedefinirSenha_(dados) {
  var email = normEmail_(dados.email);
  var invalido = 'Código inválido ou expirado. Confira o código ou peça um novo.';
  var bruto = PLAT.cacheGet('CODIGO_' + email);
  if (!bruto) throw erroUsuario_(invalido);
  var c = JSON.parse(bruto);
  if (!iguaisSeguro_(c.h, hashCodigo_(email, dados.codigo))) {
    c.t = (c.t || 0) + 1;
    if (c.t >= APP.RECUPERACAO_TENTATIVAS) { PLAT.cacheRemove('CODIGO_' + email); throw erroUsuario_('Código incorreto várias vezes. Peça um novo código.'); }
    PLAT.cachePut('CODIGO_' + email, JSON.stringify(c), APP.RECUPERACAO_TTL_SEG);
    throw erroUsuario_(invalido);
  }
  if (!PROVA_RE_.test(String(dados.prova || ''))) throw erroUsuario_('Defina a nova senha (mínimo de ' + APP.SENHA_MIN + ' caracteres, com letras e números).');
  var u = buscarUsuario_(email);
  if (!u) throw erroUsuario_(invalido);
  return PLAT.travar(function () {
    gravarSenha_(email, dados.prova);
    PLAT.cacheRemove('CODIGO_' + email);
    PLAT.cacheRemove('FALHAS_' + email);
    revogarSessoes_(email);
    registrarAuditoria_({ email: email, nome: u.nome }, { acao: 'SENHA_REDEFINIR', entidade: 'Usuário', entidadeId: email,
      descricao: 'Senha definida com o código enviado ao e-mail (sessões anteriores encerradas)' });
    var sit = situacaoDoUsuario_(email);
    return { mensagem: sit === SITUACAO.ATIVO ? 'Senha definida. Você já pode entrar.' : 'Senha definida. Seu acesso ainda aguarda aprovação de um administrador.' };
  });
}

/* ------------------------------------------------ entrar com a conta Google */

/**
 * O app auxiliar "Login Google" (projeto Apps Script separado, executado como o usuário que acessa) confirma o
 * e-mail da conta Google e devolve ao sistema uma confirmação assinada com HMAC-SHA256 (chave compartilhada
 * SEGREDO_LOGIN_GOOGLE, só nas propriedades dos dois scripts). Validade de 3 minutos e uso único.
 */
function verificarConfirmacaoGoogle_(texto) {
  var segredo = PLAT.segredo('SEGREDO_LOGIN_GOOGLE', false);
  if (!segredo) throw erroUsuario_('A entrada com conta Google não está configurada neste sistema.');
  var c;
  try { c = JSON.parse(String(texto || '')); } catch (e) { c = null; }
  var invalida = 'Não foi possível confirmar a conta Google. Tente "Entrar com Google" de novo.';
  if (!c || c.v !== 1 || !c.e || !c.t || !c.n || !c.s) throw erroUsuario_(invalida);
  var esperado = PLAT.hmacSha256Hex(segredo, c.v + '\n' + c.e + '\n' + c.t + '\n' + c.n);
  if (!iguaisSeguro_(esperado, String(c.s).toLowerCase())) throw erroUsuario_(invalida);
  var idade = (Date.now() - Number(c.t)) / 1000;
  if (!(idade >= -60 && idade <= APP.GOOGLE_VALIDADE_SEG)) throw erroUsuario_('A confirmação da conta Google expirou. Clique em "Entrar com Google" de novo.');
  if (PLAT.cacheGet('GOOGLE_USADO_' + c.n)) throw erroUsuario_('Esta confirmação da conta Google já foi usada. Clique em "Entrar com Google" de novo.');
  var email = normEmail_(c.e);
  if (!emailValido_(email)) throw erroUsuario_(invalida);
  return { email: email, nonce: c.n };
}

/**
 * dados: { confirmacao, nome?, matricula?, lotacao? }. Conta já cadastrada → sessão. Conta nova → pede nome e lotação
 * ({ cadastro: true }) e depois cria o cadastro (Ativo se o e-mail/domínio estiver na lista de acesso permitido).
 */
/**
 * v2.2.1: "Entrar com Google" pela página de entrada (Google Identity Services). A página recebe do Google um
 * ID token (JWT) emitido para o cliente OAuth do sistema (GOOGLE_CLIENT_ID) e o repassa ao sistema. O token é
 * conferido no próprio Google (tokeninfo): emissor, destinatário (aud), validade e e-mail verificado. Uso único.
 * Este caminho não depende da conta Google padrão do navegador (resolve o erro 404 com várias contas conectadas).
 */
function verificarIdTokenGoogle_(token) {
  var cliente = PLAT.propriedade('GOOGLE_CLIENT_ID');
  if (!cliente) throw erroUsuario_('A entrada com conta Google não está configurada neste sistema.');
  token = String(token || '');
  var invalida = 'Não foi possível confirmar a conta Google. Clique em "Entrar com Google" de novo.';
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 4096) throw erroUsuario_(invalida);
  var marca = 'id' + PLAT.sha256Hex(token).slice(0, 40);
  if (PLAT.cacheGet('GOOGLE_USADO_' + marca)) throw erroUsuario_('Esta confirmação da conta Google já foi usada. Clique em "Entrar com Google" de novo.');
  var r = PLAT.buscarJson('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token));
  var t = r && r.json;
  if (!r || r.status !== 200 || !t) throw erroUsuario_(invalida);
  if (t.aud !== cliente) throw erroUsuario_(invalida);
  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(t.iss) === -1) throw erroUsuario_(invalida);
  if (!(Number(t.exp) * 1000 > Date.now())) throw erroUsuario_('A confirmação da conta Google expirou. Clique em "Entrar com Google" de novo.');
  if (!(t.email_verified === true || t.email_verified === 'true')) throw erroUsuario_('O e-mail desta conta Google não está verificado.');
  var email = normEmail_(t.email);
  if (!emailValido_(email)) throw erroUsuario_(invalida);
  return { email: email, nonce: marca };
}

function contaEntrarGoogle_(dados) {
  var g = dados.idToken ? verificarIdTokenGoogle_(dados.idToken) : verificarConfirmacaoGoogle_(dados.confirmacao);
  var email = g.email;
  var u = buscarUsuario_(email);
  if (!u && !ehAdmin_(email)) {
    var nome = limpar_(dados.nome).slice(0, 120);
    if (nome.length < 3) return { cadastro: true, email: email };
    return PLAT.travar(function () {
      PLAT.cachePut('GOOGLE_USADO_' + g.nonce, '1', 600);
      var sit = situacaoInicial_(email);
      REPO.inserir('Usuarios', { email: email, nome: nome, matricula: limpar_(dados.matricula).slice(0, 40), lotacao: limpar_(dados.lotacao).slice(0, 120),
        primeiroAcesso: '', ultimoAcesso: '', situacao: sit });
      registrarAuditoria_({ email: email, nome: nome }, { acao: 'USUARIO_CADASTRO', entidade: 'Usuário', entidadeId: email,
        descricao: 'Conta criada pelo próprio usuário com a conta Google — situação inicial: ' + sit, anterior: null, novo: { situacao: sit } });
      if (sit !== SITUACAO.ATIVO) {
        notificarAdminsSolicitacao_({ email: email, nome: nome, matricula: limpar_(dados.matricula), lotacao: limpar_(dados.lotacao) }, 'conta Google');
        return { mensagem: 'Cadastro recebido. Um administrador precisa aprovar seu acesso antes do primeiro login.' };
      }
      return abrirSessao_(email, 'google', false);
    });
  }
  PLAT.cachePut('GOOGLE_USADO_' + g.nonce, '1', 600);
  return abrirSessao_(email, 'google', false);
}

/** Configuração pública da tela de entrada. */
function contaConfigEntrada_() {
  return { google: PLAT.propriedade('URL_LOGIN_GOOGLE'), googleCliente: PLAT.propriedade('GOOGLE_CLIENT_ID'), emailSimulado: !!PLAT.emailSimulado,
    pbkdf2: { iteracoes: APP.PBKDF2_ITERACOES, prefixo: APP.PREFIXO_SAL }, senhaMin: APP.SENHA_MIN };
}

/* ---------------------------------------------------------------- ações com sessão */

function acaoSair_(ctx) {
  PLAT.cacheRemove('SESSAO_' + ctx.token);
  registrarAuditoria_(ctx, { acao: 'LOGOUT', entidade: 'Sessão', entidadeId: ctx.email, descricao: 'Saída do sistema' });
  return true;
}

/**
 * Troca da própria senha. dados: { atual (prova), nova (prova) }. A senha atual não é pedida quando a conta ainda
 * não tem senha (entrou só com Google) ou quando a sessão acabou de confirmar a senha antiga (troca obrigatória).
 * Encerra as outras sessões e devolve um token novo para esta.
 */
function acaoTrocarSenha_(ctx, dados) {
  var cred = credencialDe_(ctx.email);
  var semAtual = !cred || ctx.trocarSenha;
  if (!semAtual && !conferirSenha_(dados.atual, cred.hash)) throw erroUsuario_('A senha atual não confere.');
  if (!PROVA_RE_.test(String(dados.nova || ''))) throw erroUsuario_('Defina a nova senha (mínimo de ' + APP.SENHA_MIN + ' caracteres, com letras e números).');
  if (!semAtual && dados.nova === dados.atual) throw erroUsuario_('A nova senha precisa ser diferente da atual.');
  gravarSenha_(ctx.email, dados.nova);
  revogarSessoes_(ctx.email);
  PLAT.cacheRemove('SESSAO_' + ctx.token);
  registrarAuditoria_(ctx, { acao: 'SENHA_ALTERAR', entidade: 'Usuário', entidadeId: ctx.email,
    descricao: cred ? (ctx.trocarSenha ? 'Senha antiga substituída (nova proteção de senha)' : 'Senha alterada pelo próprio usuário') : 'Senha definida pelo próprio usuário (conta que entrava só com Google)' });
  return { token: criarSessao_(ctx.email, ctx.nome, { via: ctx.via }) };
}

function acaoListarUsuarios_(ctx) {
  exigirAdmin_(ctx);
  var cfg = lerConfiguracoes_();
  var usuarios = REPO.ler('Usuarios').map(function (u) {
    var est = estadoPerfil_(u.email);
    return {
      email: u.email, nome: u.nome, matricula: u.matricula, lotacao: u.lotacao,
      primeiroAcesso: u.primeiroAcesso, ultimoAcesso: u.ultimoAcesso,
      situacao: situacaoDoUsuario_(u.email), temSenha: !!credencialDe_(u.email), perfil: est.perfil, modulos: est.modulos, orgaos: est.orgaos, ato: est.ato,
      proprietario: u.email === APP.EMAIL_PROPRIETARIO
    };
  });
  usuarios.sort(function (a, b) {
    var ordem = { Pendente: 0, Ativo: 1, Recusado: 2 };
    return (ordem[a.situacao] - ordem[b.situacao]) || a.nome.localeCompare(b.nome);
  });
  return { usuarios: usuarios, pendentes: usuarios.filter(function (u) { return u.situacao === SITUACAO.PENDENTE; }).length, acessoPermitido: cfg.acessoPermitido, modulos: MODULOS, explicitos: MODULOS_EXPLICITOS, orgaos: orgaosDaBase_() };
}

/**
 * Administrador cadastra um usuário já ativo, com perfil — sem senha: o administrador nunca define nem conhece a senha
 * de ninguém. O usuário recebe por e-mail um código de primeiro acesso (6 h) para definir a própria senha, ou entra com Google.
 */
function acaoCriarUsuario_(ctx, dados) {
  exigirAdmin_(ctx);
  var email = normEmail_(dados.email);
  if (!emailValido_(email)) throw erroUsuario_('Informe um e-mail válido.');
  var nome = limpar_(dados.nome).slice(0, 120);
  if (nome.length < 3) throw erroUsuario_('Informe o nome completo.');
  return PLAT.travar(function () {
    if (buscarUsuario_(email)) throw erroUsuario_('Este e-mail já está cadastrado.');
    var u = { email: email, nome: nome, matricula: limpar_(dados.matricula).slice(0, 40), lotacao: limpar_(dados.lotacao).slice(0, 120),
      primeiroAcesso: '', ultimoAcesso: '', situacao: SITUACAO.ATIVO };
    REPO.inserir('Usuarios', u);
    var anteriorPerfil = estadoPerfil_(email);
    var est = { perfil: dados.perfil || PERFIS.CONSULTA, modulos: dados.modulos || [], orgaos: dados.orgaos || [], ato: dados.ato || '' };
    aplicarPerfil_(email, est);
    registrarAuditoria_(ctx, { acao: 'USUARIO_CRIAR', entidade: 'Usuário', entidadeId: email,
      descricao: 'Usuário ' + nome + ' cadastrado como ' + est.perfil,
      anterior: { situacao: null, perfil: anteriorPerfil }, novo: { situacao: SITUACAO.ATIVO, perfil: estadoPerfil_(email) } });
    var r = acaoListarUsuarios_(ctx);
    try { enviarCodigo_(email, nome, 'convite'); r.convite = PLAT.emailSimulado ? 'simulado' : 'enviado'; }
    catch (e) { PLAT.log('Convite não enviado', e); r.convite = 'falhou'; }
    return r;
  });
}

/* ------------------------------------------------ aviso aos administradores (novas solicitações de acesso) */

function contarPendentes_() {
  return REPO.ler('Usuarios').filter(function (u) { return situacaoDoUsuario_(u.email) === SITUACAO.PENDENTE; }).length;
}

/**
 * Envia um e-mail a cada administrador quando alguém pede acesso (cadastro que fica Pendente).
 * Limites contra abuso do cadastro público: um aviso por e-mail solicitante a cada 24 h e até
 * APP.AVISOS_ADMIN_DIA avisos por dia. Falha no envio não impede o cadastro (fica no log).
 */
function notificarAdminsSolicitacao_(sol, via) {
  try {
    var dia = PLAT.agoraTexto().slice(0, 10);
    if (PLAT.cacheGet('AVISO_SOL_' + sol.email)) return false;
    var n = Number(PLAT.cacheGet('AVISOS_ADMIN_' + dia) || 0);
    if (n >= APP.AVISOS_ADMIN_DIA) { PLAT.log('Limite diário de avisos aos administradores atingido', sol.email); return false; }
    var admins = lerConfiguracoes_().administradores;
    if (!admins.length) return false;
    PLAT.cachePut('AVISOS_ADMIN_' + dia, String(n + 1), 21600);
    PLAT.cachePut('AVISO_SOL_' + sol.email, '1', 21600);
    var pend = contarPendentes_();
    var link = PLAT.propriedade('URL_SISTEMA_PUBLICO');
    var assunto = 'Nova solicitação de acesso — Rede de Captação (' + pend + ' pendente' + (pend === 1 ? '' : 's') + ')';
    var linhas = [['Nome', sol.nome], ['E-mail', sol.email], ['Matrícula', sol.matricula || 'Não informado'], ['Lotação', sol.lotacao || 'Não informado'],
      ['Cadastro feito com', via], ['Solicitado em', PLAT.agoraTexto().slice(0, 16)]];
    var texto = 'Há uma nova solicitação de acesso ao Sistema de Monitoramento da Rede de Captação.\n\n' +
      linhas.map(function (l) { return l[0] + ': ' + l[1]; }).join('\n') +
      '\n\nSolicitações pendentes no momento: ' + pend + '.\n\nPara liberar ou recusar, entre no sistema' + (link ? ' (' + link + ')' : '') +
      ' e abra "Usuários e perfis". Antes de liberar, ajuste o perfil, os módulos e os órgãos.\n\nSECAP · Prefeitura de Goiânia';
    var html = '<div style="font-family:Arial,sans-serif;color:#1d2b33;max-width:560px">' +
      '<div style="height:6px;background:linear-gradient(90deg,#FFF200 25%,#F37021 25% 50%,#194621 50% 75%,#002F47 75%)"></div>' +
      '<h2 style="color:#002F47;font-size:18px">Nova solicitação de acesso</h2>' +
      '<p>Há uma nova solicitação de acesso ao Sistema de Monitoramento da Rede de Captação.</p>' +
      '<table style="border-collapse:collapse;font-size:14px">' + linhas.map(function (l) {
        return '<tr><td style="padding:4px 12px 4px 0;color:#556563">' + escaparHtml_(l[0]) + '</td><td style="padding:4px 0"><strong>' + escaparHtml_(l[1]) + '</strong></td></tr>';
      }).join('') + '</table>' +
      '<p style="background:#FDE9DC;padding:10px 14px;border-radius:8px"><strong>' + pend + '</strong> solicitaç' + (pend === 1 ? 'ão pendente' : 'ões pendentes') + ' no momento.</p>' +
      '<p>Para liberar ou recusar, entre no sistema e abra <strong>Usuários e perfis</strong>. Antes de liberar, ajuste o perfil, os módulos e os órgãos.</p>' +
      (link ? '<p><a href="' + escaparHtml_(link) + '" style="display:inline-block;background:#002F47;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Abrir o sistema</a></p>' : '') +
      '<p style="color:#556563;font-size:13px">Aviso automático enviado aos administradores do sistema. SECAP · Prefeitura de Goiânia</p></div>';
    PLAT.enviarEmail(admins.join(','), assunto, texto, html);
    return true;
  } catch (e) {
    PLAT.log('Aviso aos administradores não enviado', e);
    return false;
  }
}

/** Administrador (re)envia ao usuário um código para ele mesmo definir a senha. O administrador não vê o código. */
function acaoEnviarCodigoAcesso_(ctx, dados) {
  exigirAdmin_(ctx);
  var alvo = normEmail_(dados.email);
  var u = buscarUsuario_(alvo);
  if (!u) throw erroUsuario_('Usuário não encontrado.');
  if (situacaoDoUsuario_(alvo) === SITUACAO.RECUSADO) throw erroUsuario_('O acesso deste usuário está bloqueado. Reative-o antes.');
  enviarCodigo_(alvo, u.nome, 'convite');
  registrarAuditoria_(ctx, { acao: 'SENHA_RECUPERACAO', entidade: 'Usuário', entidadeId: alvo, descricao: 'Código para definir a senha enviado ao e-mail do usuário pelo administrador' });
  return { mensagem: PLAT.emailSimulado ? 'Versão offline: o e-mail é simulado. O usuário pode pedir o código em "Esqueci minha senha".' : 'Código enviado para ' + alvo + '. Ele vale por 6 horas.' };
}

/** Libera (Ativo), recusa ou bloqueia (Recusado) o acesso. */
function acaoAlterarSituacao_(ctx, dados) {
  exigirAdmin_(ctx);
  var alvo = normEmail_(dados.email);
  var nova = String(dados.situacao || '');
  if (nova !== SITUACAO.ATIVO && nova !== SITUACAO.RECUSADO) throw erroUsuario_('Situação inválida.');
  return PLAT.travar(function () {
    var u = buscarUsuario_(alvo);
    if (!u) throw erroUsuario_('Usuário não encontrado.');
    if (nova === SITUACAO.RECUSADO && ehAdmin_(alvo)) {
      throw erroUsuario_('Este usuário é administrador. Para bloquear o acesso, retire antes o perfil de administrador.');
    }
    var anterior = normalizarSituacao_(u.situacao);
    if (anterior === nova) throw erroUsuario_('Este usuário já está com a situação "' + nova + '".');
    u.situacao = nova;
    REPO.atualizar('Usuarios', u);
    var evento = nova === SITUACAO.ATIVO
      ? (anterior === SITUACAO.PENDENTE ? 'Acesso aprovado' : 'Acesso reativado')
      : (anterior === SITUACAO.PENDENTE ? 'Acesso recusado' : 'Acesso bloqueado (inativado)');
    registrarAuditoria_(ctx, { acao: 'USUARIO_SITUACAO', entidade: 'Usuário', entidadeId: alvo,
      descricao: evento + ': ' + u.nome, anterior: { situacao: anterior }, novo: { situacao: nova } });
    return acaoListarUsuarios_(ctx);
  });
}

/** Define perfil, módulos autorizados, órgãos e ato de designação. */
function acaoDefinirPerfil_(ctx, dados) {
  exigirAdmin_(ctx);
  var alvo = normEmail_(dados.email);
  if (!buscarUsuario_(alvo)) throw erroUsuario_('Usuário não encontrado.');
  var perfil = [PERFIS.ADMIN, PERFIS.EDITOR, PERFIS.CONSULTA].indexOf(dados.perfil) !== -1 ? dados.perfil : PERFIS.CONSULTA;
  if (perfil !== PERFIS.ADMIN && alvo === ctx.email) {
    throw erroUsuario_('Você não pode retirar o seu próprio perfil de administrador. Peça a outro administrador.');
  }
  return PLAT.travar(function () {
    var anterior = estadoPerfil_(alvo);
    aplicarPerfil_(alvo, { perfil: perfil, modulos: dados.modulos || [], orgaos: dados.orgaos || [], ato: dados.ato || '' });
    var novo = estadoPerfil_(alvo);
    if (JSON.stringify(anterior) === JSON.stringify(novo)) throw erroUsuario_('Nada foi alterado.');
    registrarAuditoria_(ctx, { acao: 'PERFIL_ALTERAR', entidade: 'Usuário', entidadeId: alvo,
      descricao: 'Perfil de ' + alvo + ': ' + anterior.perfil + ' → ' + novo.perfil, anterior: anterior, novo: novo });
    return acaoListarUsuarios_(ctx);
  });
}

function acaoAlterarAcessoPermitido_(ctx, dados) {
  exigirAdmin_(ctx);
  var lista = String(dados.lista || '').split(/[\s,;]+/).map(normEmail_).filter(Boolean);
  var invalidos = lista.filter(function (e) { return !(e.charAt(0) === '@' ? /^@[^\s@]+\.[^\s@]+$/.test(e) : emailValido_(e)); });
  if (invalidos.length) throw erroUsuario_('Itens inválidos: ' + invalidos.join(', ') + '. Use e-mails completos ou @domínio.');
  lista = lista.filter(function (e, i) { return lista.indexOf(e) === i; });
  return PLAT.travar(function () {
    var cfg = REPO.lerConfig();
    var anterior = (cfg.acessoPermitido || []).slice();
    REPO.gravarConfig({ administradores: cfg.administradores || [], acessoPermitido: lista });
    registrarAuditoria_(ctx, { acao: 'ACESSO_PERMITIDO', entidade: 'Configurações', entidadeId: 'acessoPermitido',
      descricao: 'Lista de acesso permitido alterada (' + lista.length + ' itens)', anterior: { lista: anterior }, novo: { lista: lista } });
    return acaoListarUsuarios_(ctx);
  });
}
