/**
 * Sistema de Monitoramento da Rede de Captação · 01_Plataforma.gs  (SOMENTE Apps Script) · v2.0.0
 * Camada que liga o núcleo do sistema aos serviços do Google:
 *  - PLAT: data/hora, identificadores, hash SHA-256, cache, bloqueio de concorrência, log;
 *  - REPO: repositório em planilha (uma aba por tabela; base de dados em aba única com colunas identificadoras);
 *  - doGet / api / apiPublica: publicação como aplicativo da Web;
 *  - configurarSistema: criação das abas e carga inicial (executar uma vez, no editor).
 * No protótipo offline este arquivo é substituído por uma versão com localStorage
 * (mesmos nomes e mesmas funções), por isso os demais arquivos .gs não mudam.
 */

var FUSO_ = 'America/Sao_Paulo';
var PROP_PLANILHA_ = 'PLANILHA_DADOS_ID';
var PLANILHA_ORIGEM_ID_ = '1pYvwkGIA1RDJ9W8QqCtEyQZOu6-kj61lPbq9SFMHUds'; // Monitoramento da Rede Captacao
var ABA_ORIGEM_ = 'Nov.26';

/* =============================================================================
 *  PLAT — serviços de plataforma
 * ========================================================================== */
var PLAT = (function () {
  var profundidade = 0, lock = null;
  return {
    agoraTexto: function () { return Utilities.formatDate(new Date(), FUSO_, 'yyyy-MM-dd HH:mm:ss'); },
    hoje: function () {
      var p = Utilities.formatDate(new Date(), FUSO_, 'yyyy-MM-dd').split('-');
      return new Date(+p[0], +p[1] - 1, +p[2]);
    },
    uuid: function () { return Utilities.getUuid(); },
    sha256Hex: function (texto) {
      return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(texto), Utilities.Charset.UTF_8)
        .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
    },
    /** HMAC-SHA256 (chave e texto em UTF-8), em hexadecimal. */
    hmacSha256Hex: function (chave, texto) {
      return Utilities.computeHmacSha256Signature(String(texto), String(chave), Utilities.Charset.UTF_8)
        .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
    },
    /** Hexadecimal aleatório (UUID v4 do Apps Script: 122 bits aleatórios cada). */
    aleatorioHex: function (n) {
      var s = '';
      while (s.length < n) s += Utilities.getUuid().replace(/-/g, '');
      return s.slice(0, n);
    },
    /**
     * Segredo guardado nas propriedades do script (fora da planilha: nem quem edita a planilha o vê).
     * criar = true gera um valor aleatório na primeira vez.
     */
    segredo: function (nome, criar) {
      var props = PropertiesService.getScriptProperties();
      var v = props.getProperty(nome);
      if (!v && criar) {
        var lock = LockService.getScriptLock(); lock.waitLock(20000);
        try { v = props.getProperty(nome); if (!v) { v = this.aleatorioHex(64); props.setProperty(nome, v); } } finally { lock.releaseLock(); }
      }
      return v || '';
    },
    /** Configuração não secreta guardada nas propriedades do script (ex.: endereço do login com Google). */
    propriedade: function (nome) { return PropertiesService.getScriptProperties().getProperty(nome) || ''; },
    /** GET de um JSON (usado só para conferir o ID token do Google em oauth2.googleapis.com/tokeninfo). */
    buscarJson: function (url) {
      var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: false });
      var json = null;
      try { json = JSON.parse(r.getContentText()); } catch (e) { json = null; }
      return { status: r.getResponseCode(), json: json };
    },
    emailSimulado: false,
    /** Envia e-mail pela conta que executa o app (cota diária do Google). */
    enviarEmail: function (para, assunto, texto, html) {
      MailApp.sendEmail({ to: para, subject: assunto, body: texto, htmlBody: html, name: 'Rede de Captação · SECAP' });
      return { enviado: true };
    },
    cacheGet: function (k) { return CacheService.getScriptCache().get(k); },
    cachePut: function (k, v, ttl) { CacheService.getScriptCache().put(k, v, Math.min(ttl, 21600)); },
    cacheRemove: function (k) { CacheService.getScriptCache().remove(k); },
    /** Objetos grandes no cache (limite de 100 KB por item): grava em partes. */
    guardarTemp: function (k, obj, ttl) {
      var s = JSON.stringify(obj), partes = [], c = CacheService.getScriptCache();
      for (var i = 0; i < s.length; i += 90000) partes.push(s.slice(i, i + 90000));
      if (partes.length > 50) throw erroUsuario_('Arquivo grande demais para análise. Divida-o em partes menores.');
      var mapa = {};
      partes.forEach(function (p, i) { mapa[k + '_' + i] = p; });
      mapa[k + '_n'] = String(partes.length);
      c.putAll(mapa, Math.min(ttl, 21600));
    },
    lerTemp: function (k) {
      var c = CacheService.getScriptCache(), n = Number(c.get(k + '_n') || 0);
      if (!n) return null;
      var chaves = []; for (var i = 0; i < n; i++) chaves.push(k + '_' + i);
      var m = c.getAll(chaves), s = '';
      for (var j = 0; j < n; j++) { if (m[k + '_' + j] === undefined) return null; s += m[k + '_' + j]; }
      return JSON.parse(s);
    },
    removerTemp: function (k) {
      var c = CacheService.getScriptCache(), n = Number(c.get(k + '_n') || 0);
      var chaves = [k + '_n']; for (var i = 0; i < n; i++) chaves.push(k + '_' + i);
      c.removeAll(chaves);
    },
    /** Executa fn com bloqueio do script (reentrante na mesma execução). */
    travar: function (fn) {
      if (profundidade === 0) { lock = LockService.getScriptLock(); lock.waitLock(30000); }
      profundidade++;
      try { return fn(); } finally {
        profundidade--;
        if (profundidade === 0) { SpreadsheetApp.flush(); lock.releaseLock(); }
      }
    },
    log: function (titulo, detalhe) { console.error(titulo, detalhe); }
  };
})();

/* =============================================================================
 *  REPO — repositório em Planilhas Google
 * ========================================================================== */

/** Definição das abas. Tipos: t texto, n número, b Sim/Não, l lista ("a; b"), j JSON. */
var TABELAS_ = {
  Campos: { aba: 'Campos', chave: 'chave', colunas: [
    ['chave', 'Chave', 't'], ['rotulo', 'Nome da coluna', 't'], ['tipo', 'Tipo', 't'], ['opcoes', 'Valores da lista', 'l'],
    ['obrigatorio', 'Obrigatório', 'b'], ['modulo', 'Módulo', 't'], ['ativo', 'Ativo', 'b'], ['ordem', 'Ordem', 'n'],
    ['padrao', 'Campo padrão', 'b'], ['formula', 'Fórmula', 't']] },
  Usuarios: { aba: 'Usuarios', chave: 'email', colunas: [
    ['email', 'E-mail', 't'], ['nome', 'Nome', 't'], ['matricula', 'Matrícula', 't'], ['lotacao', 'Lotação', 't'],
    ['primeiroAcesso', 'Primeiro acesso', 't'], ['ultimoAcesso', 'Último acesso', 't'], ['situacao', 'Situação do acesso', 't']] },
  Credenciais: { aba: 'Credenciais', chave: 'email', colunas: [
    ['email', 'E-mail', 't'], ['hash', 'Hash da senha (PBKDF2 no navegador + HMAC-SHA256 com sal e chave secreta)', 't'], ['alteradaEm', 'Senha alterada em', 't']] },
  Permissoes: { aba: 'Permissoes', chave: 'email', colunas: [
    ['email', 'E-mail', 't'], ['perfil', 'Perfil', 't'], ['modulos', 'Módulos autorizados', 'l'], ['orgaos', 'Órgãos (vazio = todos)', 'l'],
    ['ato', 'Ato de designação (nº SEI)', 't']] },
  Auditoria: { aba: 'Auditoria', chave: 'id', colunas: [
    ['id', 'ID', 't'], ['dataHora', 'Data/Hora', 't'], ['email', 'Usuário (e-mail)', 't'], ['nome', 'Usuário (nome)', 't'],
    ['acao', 'Ação', 't'], ['entidade', 'Entidade', 't'], ['entidadeId', 'ID da entidade', 't'], ['descricao', 'Descrição', 't'],
    ['anterior', 'Valores anteriores', 'j'], ['novo', 'Valores novos', 'j'], ['lote', 'Lote', 't'], ['reverte', 'Reverte (ID)', 't']] },
  Metas: { aba: 'Metas', chave: 'codigo', colunas: [
    ['codigo', 'Código', 't'], ['nome', 'Componente', 't'], ['valores', 'Metas (1º; 2º; 3º; 4º ciclo)', 'j']] },
  Monitoramentos: { aba: 'Monitoramentos', chave: 'id', colunas: [
    ['id', 'ID do monitoramento', 't'], ['registroId', 'ID do registro (projeto)', 't'], ['situacao', 'Situação', 't'], ['status', 'Status', 't'],
    ['etapas', 'Etapas (JSON)', 'j'], ['analises', 'Análises (JSON)', 'j'], ['criadoEm', 'Criado em', 't'], ['criadoPor', 'Criado por', 't'],
    ['atualizadoEm', 'Atualizado em', 't'], ['atualizadoPor', 'Atualizado por', 't'], ['enviadoEm', 'Enviado em', 't'], ['enviadoPor', 'Enviado por', 't']] },
  Resultados: { aba: 'Resultados', chave: 'ciclo', colunas: [
    ['ciclo', 'Ciclo', 't'], ['R', 'R - Rede de Captação', 'n'], ['M', 'M - Monitoramento', 'n'], ['G', 'G - Gestão Preventiva', 'n'],
    ['IGCR', 'IGCR', 'n'], ['registradoEm', 'Registrado em', 't'], ['registradoPor', 'Registrado por', 't'], ['memoria', 'Memória de cálculo', 't']] }
};
var ABA_BASE_ = 'Base de Dados';
/*
 * Colunas de controle da aba "Base de Dados". v2.3.1: montadas sob demanda. O Apps Script carrega os arquivos na ordem
 * em que aparecem no projeto; se este arquivo vier antes do 00_Config.gs, COLUNA_ID ainda não existe no carregamento
 * e o cabeçalho "ID do registro" ficava vazio (registros gravados sem ID e invisíveis no sistema).
 */
function colunasSistema_() {
  return [['id', COLUNA_ID], ['situacao', 'Situação do registro'], ['criadoEm', 'Criado em'], ['criadoPor', 'Criado por'],
    ['atualizadoEm', 'Atualizado em'], ['atualizadoPor', 'Atualizado por']];
}

var REPO = (function () {
  var memo = {};   // leituras da execução atual

  function planilha() {
    var id = PropertiesService.getScriptProperties().getProperty(PROP_PLANILHA_);
    if (!id) throw new Error('Planilha de dados não configurada. Execute configurarSistema() no editor.');
    return SpreadsheetApp.openById(id);
  }
  function aba(nome) {
    var sh = planilha().getSheetByName(nome);
    if (!sh) throw new Error('Aba "' + nome + '" não encontrada. Execute configurarSistema() no editor.');
    return sh;
  }
  function paraCelula(v, t) {
    if (v === null || v === undefined) return '';
    if (t === 'b') return v ? 'Sim' : 'Não';
    if (t === 'l') return (v || []).join('; ');
    if (t === 'j') {
      var json = JSON.stringify(v);
      // Limite de 50.000 caracteres por célula do Planilhas Google.
      if (json && json.length > 49000) throw erroUsuario_('Os dados ficaram grandes demais para uma célula da planilha (' + json.length + ' caracteres). Reduza o volume de linhas ou textos.');
      return json;
    }
    if (t === 'n') return v === '' ? '' : Number(v);
    return String(v);
  }
  function daCelula(v, t) {
    if (t === 'b') return String(v) === 'Sim' || v === true;
    if (t === 'l') return String(v || '').split(';').map(function (x) { return x.trim(); }).filter(Boolean);
    if (t === 'j') { if (v === '' || v === null) return null; try { return JSON.parse(v); } catch (e) { return null; } }
    if (t === 'n') return v === '' ? null : Number(v);
    return v === null || v === undefined ? '' : String(v);
  }

  /* --- tabelas genéricas --- */
  function lerGenerica(nome) {
    if (memo[nome]) return memo[nome];
    var def = TABELAS_[nome], sh = aba(def.aba), ultima = sh.getLastRow();
    var dados = ultima > 1 ? sh.getRange(2, 1, ultima - 1, def.colunas.length).getValues() : [];
    memo[nome] = dados.map(function (l, i) {
      var o = { _linha: i + 2 };
      def.colunas.forEach(function (c, j) { o[c[0]] = daCelula(l[j], c[2]); });
      return o;
    });
    return memo[nome];
  }
  function linhaGenerica(nome, obj) {
    return TABELAS_[nome].colunas.map(function (c) { return paraCelula(obj[c[0]], c[2]); });
  }

  /* --- base de dados (aba única, colunas identificadoras + campos) --- */
  function mapaColunasBase(sh) {
    var ultCol = sh.getLastColumn();
    var cab = ultCol ? sh.getRange(1, 1, 1, ultCol).getValues()[0].map(String) : [];
    var campos = lerGenerica('Campos');
    var m = {};
    colunasSistema_().forEach(function (s) { var i = cab.indexOf(s[1]); if (i !== -1) m[s[0]] = i; });
    var porCampo = {};
    campos.forEach(function (c) { var i = cab.indexOf(c.rotulo); if (i !== -1) porCampo[c.chave] = i; });
    return { sistema: m, campos: porCampo, largura: cab.length };
  }
  function lerBase() {
    if (memo.Registros) return memo.Registros;
    var sh = aba(ABA_BASE_), ultima = sh.getLastRow(), mapa = mapaColunasBase(sh);
    var dados = ultima > 1 ? sh.getRange(2, 1, ultima - 1, mapa.largura).getValues() : [];
    memo.Registros = dados.filter(function (l) { return l[mapa.sistema.id]; }).map(function (l, i) {
      var r = { _linha: i + 2, valores: {} };
      colunasSistema_().forEach(function (s) { r[s[0]] = String(l[mapa.sistema[s[0]]] || ''); });
      Object.keys(mapa.campos).forEach(function (k) { r.valores[k] = valorParaGravar_(l[mapa.campos[k]]); });
      return r;
    });
    memo._mapaBase = mapa;
    return memo.Registros;
  }
  function linhaBase(r, mapa) {
    var linha = new Array(mapa.largura).fill('');
    colunasSistema_().forEach(function (s) { linha[mapa.sistema[s[0]]] = String(r[s[0]] || ''); });
    Object.keys(mapa.campos).forEach(function (k) { linha[mapa.campos[k]] = texto_(r.valores[k]); });
    return linha;
  }

  function copia(x) { return JSON.parse(JSON.stringify(x)); }

  return {
    ler: function (nome) {
      return copia(nome === 'Registros' ? lerBase() : lerGenerica(nome));
    },
    contar: function (nome) {
      var sh = aba(nome === 'Registros' ? ABA_BASE_ : TABELAS_[nome].aba);
      return Math.max(0, sh.getLastRow() - 1);
    },
    inserir: function (nome, obj) {
      if (nome === 'Registros') {
        lerBase();
        var shB = aba(ABA_BASE_);
        shB.getRange(shB.getLastRow() + 1, 1, 1, memo._mapaBase.largura).setNumberFormat('@').setValues([linhaBase(obj, memo._mapaBase)]);
        delete memo.Registros;
        return;
      }
      var sh = aba(TABELAS_[nome].aba);
      sh.getRange(sh.getLastRow() + 1, 1, 1, TABELAS_[nome].colunas.length).setValues([linhaGenerica(nome, obj)]);
      delete memo[nome];
    },
    atualizar: function (nome, obj) {
      if (nome === 'Registros') {
        var atual = lerBase().filter(function (r) { return r.id === obj.id; })[0];
        if (!atual) throw new Error('Registro não encontrado: ' + obj.id);
        aba(ABA_BASE_).getRange(atual._linha, 1, 1, memo._mapaBase.largura).setNumberFormat('@').setValues([linhaBase(obj, memo._mapaBase)]);
        delete memo.Registros;
        return;
      }
      var def = TABELAS_[nome];
      var alvo = lerGenerica(nome).filter(function (o) { return o[def.chave] === obj[def.chave]; })[0];
      if (!alvo) throw new Error(nome + ': item não encontrado: ' + obj[def.chave]);
      aba(def.aba).getRange(alvo._linha, 1, 1, def.colunas.length).setValues([linhaGenerica(nome, obj)]);
      delete memo[nome];
    },
    remover: function (nome, valorChave) {
      var def = TABELAS_[nome];
      var alvo = lerGenerica(nome).filter(function (o) { return o[def.chave] === valorChave; })[0];
      if (alvo) aba(def.aba).deleteRow(alvo._linha);
      delete memo[nome];
    },
    lerConfig: function () {
      var sh = aba('Configuracoes'), ultima = sh.getLastRow();
      var v = ultima > 1 ? sh.getRange(2, 1, ultima - 1, 2).getDisplayValues() : [];
      return {
        administradores: v.map(function (l) { return l[0].trim(); }).filter(Boolean),
        acessoPermitido: v.map(function (l) { return l[1].trim(); }).filter(Boolean)
      };
    },
    gravarConfig: function (cfg) {
      var sh = aba('Configuracoes');
      var n = Math.max(cfg.administradores.length, cfg.acessoPermitido.length);
      if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
      if (!n) return;
      var linhas = [];
      for (var i = 0; i < n; i++) linhas.push([cfg.administradores[i] || '', cfg.acessoPermitido[i] || '']);
      sh.getRange(2, 1, n, 2).setNumberFormat('@').setValues(linhas);
    },
    /** Novo campo: acrescenta a coluna na aba Base de Dados. */
    campoCriado: function (campo) {
      var sh = aba(ABA_BASE_);
      sh.getRange(1, sh.getLastColumn() + 1).setValue(campo.rotulo).setFontWeight('bold');
      sh.getRange(1, sh.getLastColumn(), Math.max(sh.getMaxRows(), 2), 1).setNumberFormat('@');
      delete memo.Registros; delete memo.Campos;
    },
    /** Campo renomeado: troca o cabeçalho da coluna (os dados permanecem). */
    campoRenomeado: function (campo, novoRotulo) {
      var sh = aba(ABA_BASE_);
      var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
      var i = cab.indexOf(campo.rotulo);
      if (i !== -1) sh.getRange(1, i + 1).setValue(novoRotulo);
      delete memo.Registros; delete memo.Campos;
    },
    prepararColunasRegistros: function () {
      delete memo.Campos;
      var sh = aba(ABA_BASE_);
      var cab = colunasSistema_().map(function (s) { return s[1]; })
        .concat(lerGenerica('Campos').sort(function (a, b) { return a.ordem - b.ordem; }).map(function (c) { return c.rotulo; }));
      sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
      sh.getRange(1, 1, sh.getMaxRows(), cab.length).setNumberFormat('@');
      sh.setFrozenRows(1); sh.setFrozenColumns(1);
      delete memo.Registros;
    },
    limparMemo: function () { memo = {}; }
  };
})();

/* =============================================================================
 *  Aplicativo da Web
 * ========================================================================== */

function doGet() {
  // v2.0.0: ALLOWALL permite abrir o sistema dentro da página estática de entrada (GitHub Pages).
  // O acesso continua protegido pelo login do próprio sistema.
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle(APP.NOME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Inclui um arquivo HTML (Ativos, Estilo, Planilha, Scripts) dentro do Index. */
function incluir(nome) {
  return HtmlService.createHtmlOutputFromFile(nome).getContent();
}

/** Chamada da interface com sessão (google.script.run.api). */
function api(token, acao, dados) {
  REPO.limparMemo();
  return JSON.stringify(executarApi_(token, acao, dados));
}

/** Chamada da interface sem sessão: entrar e cadastrar conta. */
function apiPublica(acao, dados) {
  REPO.limparMemo();
  return JSON.stringify(executarApiPublica_(acao, dados));
}

/* =============================================================================
 *  Funções do editor (executar manualmente pela conta proprietária)
 * ========================================================================== */

/**
 * Funções de editor só rodam quando quem executa é a própria conta que roda o script: a conta proprietária
 * do sistema ou a conta dona do projeto/implantação (no editor, usuário ativo = usuário efetivo). Pelo app da Web
 * (google.script.run), o visitante nunca é a conta efetiva — e o usuário ativo vem vazio para contas externas —,
 * então a chamada é recusada.
 */
function exigirEditor_() {
  var ativo = '', efetivo = '';
  try { ativo = String(Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (e) { ativo = ''; }
  try { efetivo = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (e) { efetivo = ''; }
  if (!ativo || (ativo !== APP.EMAIL_PROPRIETARIO && ativo !== efetivo)) {
    throw new Error('Função disponível apenas no editor do Apps Script, para a conta dona do projeto ou ' + APP.EMAIL_PROPRIETARIO + '.');
  }
}

/**
 * Cria a planilha de dados (se ainda não existir), as abas e faz a carga inicial a partir da
 * aba Nov.26 da planilha "Monitoramento da Rede Captacao". Cria o cadastro da conta proprietária
 * (sem senha) e a chave secreta das senhas. Também serve para autorizar o envio de e-mails
 * (recuperação de senha): rode uma vez depois de atualizar o código.
 */
function configurarSistema() {
  exigirEditor_();
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(PROP_PLANILHA_);
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Rede de Captação - Base de dados do sistema');
  if (!id) props.setProperty(PROP_PLANILHA_, ss.getId());
  Object.keys(TABELAS_).forEach(function (k) {
    var def = TABELAS_[k];
    var sh = ss.getSheetByName(def.aba) || ss.insertSheet(def.aba);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, def.colunas.length).setValues([def.colunas.map(function (c) { return c[1]; })]).setFontWeight('bold');
      sh.getRange(1, 1, sh.getMaxRows(), def.colunas.length).setNumberFormat('@');
      sh.setFrozenRows(1);
    }
  });
  var cfg = ss.getSheetByName('Configuracoes') || ss.insertSheet('Configuracoes');
  if (cfg.getLastRow() === 0) cfg.getRange(1, 1, 1, 2).setValues([['E-mails de administradores', 'Acesso permitido (e-mail ou @domínio)']]).setFontWeight('bold');
  if (!ss.getSheetByName(ABA_BASE_)) ss.insertSheet(ABA_BASE_, 0);
  var padrao = ss.getSheetByName('Página1') || ss.getSheetByName('Sheet1');
  if (padrao && ss.getSheets().length > 1) ss.deleteSheet(padrao);
  REPO.limparMemo();

  if (REPO.contar('Campos') === 0) {
    var origem = SpreadsheetApp.openById(PLANILHA_ORIGEM_ID_).getSheetByName(ABA_ORIGEM_);
    var valores = origem.getRange(3, 1, origem.getLastRow() - 2, CAMPOS_PADRAO.length).getValues();
    var linhas = [];
    for (var i = 0; i < valores.length; i++) {
      if (valores[i].every(function (v) { return v === '' || v === null; })) break; // fim dos registros
      linhas.push(valores[i]);
    }
    var n = inicializarBase_(linhas);
    Logger.log('Carga inicial: ' + n + ' registros da aba ' + ABA_ORIGEM_ + '.');
  }
  // v2.2.0: nenhuma senha é criada aqui (nem provisória): a conta proprietária entra com a conta Google
  // ou define a própria senha em "Esqueci minha senha" (código enviado ao e-mail dela).
  if (!buscarUsuario_(APP.EMAIL_PROPRIETARIO)) {
    REPO.inserir('Usuarios', { email: APP.EMAIL_PROPRIETARIO, nome: 'SECAP (conta proprietária)', matricula: '', lotacao: 'SECAP',
      primeiroAcesso: '', ultimoAcesso: '', situacao: SITUACAO.ATIVO });
    Logger.log('Conta ' + APP.EMAIL_PROPRIETARIO + ' criada sem senha: entre com a conta Google ou use "Esqueci minha senha" na tela de entrada.');
  }
  PLAT.segredo('PIMENTA_SENHAS', true); // chave secreta das senhas (propriedades do script)
  Logger.log('Cota de e-mails restante hoje: ' + MailApp.getRemainingDailyQuota() + ' (recuperação de senha e convites).');
  Logger.log('Planilha de dados: ' + ss.getUrl());
}

/**
 * v2.3.1 — reparo da aba "Base de Dados" gravada sem a coluna "ID do registro" (cabeçalho vazio na coluna A).
 * Escreve o cabeçalho e devolve a cada linha sem ID o identificador usado na carga inicial (lido da Auditoria,
 * na mesma ordem das linhas), para manter o histórico ligado ao registro. Linhas sem correspondência ganham ID novo.
 * Não altera nenhum outro dado. Pode ser executada mais de uma vez (só age onde falta ID).
 */
function repararIdsRegistros() {
  exigirEditor_();
  REPO.limparMemo();
  var sh = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty(PROP_PLANILHA_)).getSheetByName(ABA_BASE_);
  var ultLinha = sh.getLastRow(), ultCol = sh.getLastColumn();
  if (ultLinha < 1) { Logger.log('Aba vazia.'); return; }
  var cab = sh.getRange(1, 1, 1, ultCol).getValues()[0].map(String);
  var colId = cab.indexOf(COLUNA_ID);
  if (colId === -1) {
    if (cab[0] !== '') throw new Error('A coluna A não está vazia (' + cab[0] + '); reparo interrompido para não sobrescrever dados.');
    sh.getRange(1, 1).setValue(COLUNA_ID).setFontWeight('bold');
    colId = 0;
    Logger.log('Cabeçalho "' + COLUNA_ID + '" gravado na coluna A.');
  }
  if (ultLinha < 2) return;
  var ids = sh.getRange(2, colId + 1, ultLinha - 1, 1).getValues().map(function (l) { return String(l[0] || ''); });
  var usados = {};
  ids.forEach(function (x) { if (x) usados[x] = true; });
  var daCarga = REPO.ler('Auditoria').filter(function (a) { return a.acao === 'CARGA_INICIAL' && a.entidade === 'Registro'; })
    .map(function (a) { return a.entidadeId; }).filter(function (x) { return x && !usados[x]; });
  var semId = ids.filter(function (x) { return !x; }).length;
  var usarCarga = daCarga.length === semId;
  var k = 0, novos = 0;
  var saida = ids.map(function (x) {
    if (x) return [x];
    var id = usarCarga ? daCarga[k++] : Utilities.getUuid();
    if (!usarCarga) novos++;
    return [id];
  });
  sh.getRange(2, colId + 1, saida.length, 1).setNumberFormat('@').setValues(saida);
  REPO.limparMemo();
  Logger.log('Linhas sem ID: ' + semId + '. ' + (usarCarga ? 'IDs da carga inicial restaurados (histórico preservado).' : novos + ' IDs novos gerados.'));
  Logger.log('Registros visíveis no sistema agora: ' + REPO.ler('Registros').length + '.');
}
