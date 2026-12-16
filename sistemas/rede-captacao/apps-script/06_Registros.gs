/**
 * Sistema de Monitoramento da Rede de Captação · 06_Registros.gs
 * Gestão de registros (instrumentos de captação) e de campos da base de dados.
 *  - Registro: { id, situacao (Ativo | Excluído), criadoEm, criadoPor, atualizadoEm, atualizadoPor, valores{} }.
 *    Exclusão é lógica (o registro some das listas, mas continua guardado para permitir reversão).
 *  - Campo: { chave, rotulo, tipo, opcoes[], obrigatorio, modulo, ativo, ordem, padrao, formula }.
 *    A chave nunca muda; renomear altera apenas o rótulo (nome da coluna). Desativar oculta o campo
 *    sem apagar os dados.
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

/* ----------------------------------------------------------------------------- campos */

function lerCampos_() {
  return REPO.ler('Campos').sort(function (a, b) { return a.ordem - b.ordem; });
}

function camposAtivos_() {
  return lerCampos_().filter(function (c) { return c.ativo; });
}

function buscarCampo_(chave) {
  return lerCampos_().filter(function (c) { return c.chave === chave; })[0] || null;
}

function rotuloDoCampo_(chave) {
  var c = buscarCampo_(chave);
  return c ? c.rotulo : chave;
}

function rotuloEmUso_(rotulo, excetoChave) {
  return lerCampos_().some(function (c) { return c.chave !== excetoChave && mesmoCabecalho_(c.rotulo, rotulo); }) ||
    mesmoCabecalho_(rotulo, COLUNA_ID);
}

function retratoCampo_(c) {
  return { rotulo: c.rotulo, tipo: c.tipo, opcoes: (c.opcoes || []).slice(), obrigatorio: !!c.obrigatorio, modulo: c.modulo, ativo: !!c.ativo };
}

function aplicarEstadoCampo_(campo, estado) {
  if (estado.rotulo && estado.rotulo !== campo.rotulo) REPO.campoRenomeado(campo, estado.rotulo);
  Object.keys(estado).forEach(function (k) { campo[k] = estado[k]; });
  REPO.atualizar('Campos', campo);
}

function acaoListarCampos_(ctx) {
  exigirAdmin_(ctx);
  return { campos: lerCampos_(), tipos: TIPOS_CAMPO, modulos: MODULOS_DE_CAMPO.map(function (m) { return { codigo: m, nome: MODULOS[m] }; }) };
}

function lerOpcoes_(v) {
  var lista = Array.isArray(v) ? v : String(v || '').split(/\n|;/);
  return lista.map(limpar_).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; });
}

/** Cria (sem chave) ou altera (com chave) um campo. */
function acaoSalvarCampo_(ctx, d) {
  exigirAdmin_(ctx);
  var rotulo = limpar_(d.rotulo).slice(0, 80);
  if (rotulo.length < 2) throw erroUsuario_('Informe o nome do campo (coluna).');
  if (MODULOS_DE_CAMPO.indexOf(d.modulo) === -1) throw erroUsuario_('Escolha o módulo do campo.');
  return PLAT.travar(function () {
    if (!d.chave) {
      if (!TIPOS_CAMPO[d.tipo] || d.tipo === 'calculado') throw erroUsuario_('Tipo de campo inválido.');
      if (rotuloEmUso_(rotulo, null)) throw erroUsuario_('Já existe um campo com o nome "' + rotulo + '".');
      var opcoes = lerOpcoes_(d.opcoes);
      if ((d.tipo === 'lista_controlada' || d.tipo === 'lista_sugerida') && opcoes.length < 2) {
        throw erroUsuario_('Informe ao menos dois valores para a lista (um por linha).');
      }
      var base = 'c_' + chaveNorm_(rotulo).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);
      var chave = base, n = 2;
      while (buscarCampo_(chave)) chave = base + '_' + (n++);
      var campos = lerCampos_();
      var novo = { chave: chave, rotulo: rotulo, tipo: d.tipo, opcoes: opcoes, obrigatorio: !!d.obrigatorio, modulo: d.modulo,
        ativo: true, ordem: campos.length ? campos[campos.length - 1].ordem + 1 : 1, padrao: false, formula: '' };
      REPO.inserir('Campos', novo);
      REPO.campoCriado(novo);
      registrarAuditoria_(ctx, { acao: 'CAMPO_CRIAR', entidade: 'Campo', entidadeId: chave,
        descricao: 'Campo "' + rotulo + '" criado (' + TIPOS_CAMPO[d.tipo] + ')', anterior: null, novo: retratoCampo_(novo) });
      return acaoListarCampos_(ctx);
    }
    var c = buscarCampo_(d.chave);
    if (!c) throw erroUsuario_('Campo não encontrado.');
    if (rotuloEmUso_(rotulo, c.chave)) throw erroUsuario_('Já existe um campo com o nome "' + rotulo + '".');
    var antes = retratoCampo_(c);
    var estado = { rotulo: rotulo, obrigatorio: c.tipo === 'calculado' ? false : !!d.obrigatorio, modulo: d.modulo };
    if (c.tipo === 'lista_controlada' || c.tipo === 'lista_sugerida') {
      var op = lerOpcoes_(d.opcoes);
      if (op.length < 2) throw erroUsuario_('A lista precisa de ao menos dois valores.');
      if (c.chave === 'macroetapa' && !iguais_(op, MACROETAPAS.slice())) {
        throw erroUsuario_('A lista da MACROETAPA é fixa (códigos 00 a 06).');
      }
      estado.opcoes = op;
    }
    if (!c.padrao && d.tipo && d.tipo !== c.tipo) {
      if (!TIPOS_CAMPO[d.tipo] || d.tipo === 'calculado') throw erroUsuario_('Tipo de campo inválido.');
      estado.tipo = d.tipo;
    }
    var depois = Object.assign(retratoCampo_(c), estado);
    var mudou = {}, eraAntes = {};
    Object.keys(depois).forEach(function (k) { if (!iguais_(antes[k], depois[k])) { mudou[k] = depois[k]; eraAntes[k] = antes[k]; } });
    if (!Object.keys(mudou).length) throw erroUsuario_('Nada foi alterado.');
    aplicarEstadoCampo_(c, mudou);
    registrarAuditoria_(ctx, { acao: 'CAMPO_EDITAR', entidade: 'Campo', entidadeId: c.chave,
      descricao: mudou.rotulo ? 'Campo renomeado: "' + antes.rotulo + '" → "' + mudou.rotulo + '"' : 'Regras do campo "' + c.rotulo + '" alteradas',
      anterior: eraAntes, novo: mudou });
    return acaoListarCampos_(ctx);
  });
}

function acaoAlterarAtivoCampo_(ctx, d) {
  exigirAdmin_(ctx);
  return PLAT.travar(function () {
    var c = buscarCampo_(d.chave);
    if (!c) throw erroUsuario_('Campo não encontrado.');
    var ativo = !!d.ativo;
    if (c.ativo === ativo) throw erroUsuario_('O campo já está ' + (ativo ? 'ativo' : 'desativado') + '.');
    if (!ativo && c.chave === 'gestor') throw erroUsuario_('O campo GESTOR DO CONTRATO identifica o órgão (filtros e permissões) e não pode ser desativado.');
    aplicarEstadoCampo_(c, { ativo: ativo });
    registrarAuditoria_(ctx, { acao: ativo ? 'CAMPO_REATIVAR' : 'CAMPO_DESATIVAR', entidade: 'Campo', entidadeId: c.chave,
      descricao: 'Campo "' + c.rotulo + '" ' + (ativo ? 'reativado' : 'desativado (dados preservados)'),
      anterior: { ativo: !ativo }, novo: { ativo: ativo } });
    return acaoListarCampos_(ctx);
  });
}

/* ----------------------------------------------------------------------------- registros */

function buscarRegistro_(id) {
  return REPO.ler('Registros').filter(function (r) { return r.id === id; })[0] || null;
}

function aplicarEstadoRegistro_(reg, estado, ctx) {
  if (estado.valores) Object.keys(estado.valores).forEach(function (k) { reg.valores[k] = estado.valores[k]; });
  if (estado.situacao) reg.situacao = estado.situacao;
  reg.atualizadoEm = PLAT.agoraTexto();
  reg.atualizadoPor = ctx.email;
  REPO.atualizar('Registros', reg);
}

function orgaosDaBase_() {
  var o = {};
  REPO.ler('Registros').forEach(function (r) { var g = normalizarOrgao_(r.valores.gestor); if (g) o[g] = true; });
  return Object.keys(o).sort();
}

function nomesDosUsuarios_() {
  var m = {};
  REPO.ler('Usuarios').forEach(function (u) { m[u.email] = u.nome; });
  m[APP.EMAIL_SISTEMA] = APP.ORIGEM_CARGA;
  return m;
}

/** Campos que o usuário pode editar em um registro (módulo + órgão). */
function camposEditaveis_(ctx, campos, orgao) {
  if (!podeOrgao_(ctx, orgao)) return [];
  return campos.filter(function (c) { return c.tipo !== 'calculado' && podeModulo_(ctx, c.modulo); }).map(function (c) { return c.chave; });
}

/**
 * Lista registros com filtros:
 *  orgao, de/ate (período da última atualização, aaaa-mm-dd), responsavel (e-mail),
 *  macroetapa, texto, excluidos (somente administradores).
 */
function acaoListarRegistros_(ctx, f) {
  f = f || {};
  var hoje = PLAT.hoje();
  var campos = camposAtivos_();
  var nomes = nomesDosUsuarios_();
  var todos = REPO.ler('Registros');
  var texto = chaveNorm_(f.texto);
  var responsaveis = {};
  todos.forEach(function (r) { if (r.atualizadoPor) responsaveis[r.atualizadoPor] = nomes[r.atualizadoPor] || r.atualizadoPor; });
  var lista = todos.filter(function (r) {
    if (r.situacao !== 'Ativo' && !(f.excluidos && ctx.admin)) return false;
    if (f.excluidos && ctx.admin && r.situacao === 'Ativo') return false;
    if (f.orgao && normalizarOrgao_(r.valores.gestor) !== f.orgao) return false;
    var dia = String(r.atualizadoEm || '').slice(0, 10);
    if (f.de && dia < f.de) return false;
    if (f.ate && dia > f.ate) return false;
    if (f.responsavel && r.atualizadoPor !== f.responsavel) return false;
    if (f.macroetapa && normalizarMacroetapa_(r.valores.macroetapa) !== f.macroetapa) return false;
    if (texto && chaveNorm_(campos.map(function (c) { return r.valores[c.chave]; }).join(' ')).indexOf(texto) === -1) return false;
    return true;
  }).map(function (r) {
    var exib = {};
    campos.forEach(function (c) { exib[c.chave] = exibirValor_(c, r.valores, hoje); });
    return { id: r.id, situacao: r.situacao, atualizadoEm: r.atualizadoEm, atualizadoPor: r.atualizadoPor,
      atualizadoPorNome: nomes[r.atualizadoPor] || r.atualizadoPor, exib: exib };
  });
  lista.sort(function (a, b) {
    var oa = lerInteiro_(a.exib.ordem ? a.exib.ordem.texto : ''), ob = lerInteiro_(b.exib.ordem ? b.exib.ordem.texto : '');
    return (oa.ok ? oa.valor : 1e9) - (ob.ok ? ob.valor : 1e9);
  });
  return {
    campos: campos, registros: lista, total: lista.length, orgaos: orgaosDaBase_(), macroetapas: MACROETAPAS,
    responsaveis: Object.keys(responsaveis).sort().map(function (e) { return { email: e, nome: responsaveis[e] }; }),
    podeCriar: podeModulo_(ctx, 'CADASTRO')
  };
}

/** Detalhe de um registro com o responsável pela última atualização de cada campo. */
function acaoObterRegistro_(ctx, d) {
  var r = buscarRegistro_(d.id);
  if (!r || (r.situacao !== 'Ativo' && !ctx.admin)) throw erroUsuario_('Registro não encontrado.');
  var hoje = PLAT.hoje();
  var campos = camposAtivos_();
  var resp = responsaveisPorCampo_(r.id);
  var nomes = nomesDosUsuarios_();
  var orgao = r.valores.gestor;
  return {
    id: r.id, situacao: r.situacao, criadoEm: r.criadoEm, criadoPor: nomes[r.criadoPor] || r.criadoPor,
    atualizadoEm: r.atualizadoEm, atualizadoPor: nomes[r.atualizadoPor] || r.atualizadoPor,
    campos: campos.map(function (c) {
      var rp = resp[c.chave];
      return { chave: c.chave, rotulo: c.rotulo, tipo: c.tipo, opcoes: c.opcoes, obrigatorio: c.obrigatorio, modulo: c.modulo,
        valor: texto_(r.valores[c.chave]), exib: exibirValor_(c, r.valores, hoje),
        responsavel: rp ? { nome: nomes[rp.email] || rp.nome || rp.email, email: rp.email, dataHora: rp.dataHora, auditoria: rp.auditoria, acao: rp.acao } : null };
    }),
    editaveis: r.situacao === 'Ativo' ? camposEditaveis_(ctx, campos, orgao) : [],
    podeExcluir: r.situacao === 'Ativo' && podeModulo_(ctx, 'CADASTRO') && podeOrgao_(ctx, orgao)
  };
}

/**
 * Cria (sem id) ou edita (com id) um registro.
 * d: { id?, valores: { chave: valor }, confirmar: true para gravar mesmo com alertas }
 * Devolve { id } ou { mensagens, precisaConfirmar } ou { mensagens, bloqueado }.
 */
function acaoSalvarRegistro_(ctx, d) {
  return PLAT.travar(function () {
    var campos = camposAtivos_();
    var entrada = d.valores || {};
    var reg = d.id ? buscarRegistro_(d.id) : null;
    if (d.id && (!reg || reg.situacao !== 'Ativo')) throw erroUsuario_('Registro não encontrado ou excluído.');
    var atuais = reg ? reg.valores : {};
    var alterados = [];
    var novos = Object.assign({}, atuais);
    campos.forEach(function (c) {
      if (c.tipo === 'calculado' || !(c.chave in entrada)) return;
      var v = valorParaGravar_(entrada[c.chave]);
      if (limpar_(v) !== limpar_(atuais[c.chave])) { alterados.push(c.chave); novos[c.chave] = v; }
    });
    if (reg && !alterados.length) throw erroUsuario_('Nenhum valor foi alterado.');
    // Permissões: módulo de cada campo alterado e órgão (antes e depois).
    var negados = [];
    if (!reg && !podeModulo_(ctx, 'CADASTRO')) negados.push('criar registros (módulo "' + MODULOS.CADASTRO + '")');
    alterados.forEach(function (k) {
      var c = buscarCampo_(k);
      if (!podeModulo_(ctx, c.modulo)) negados.push('alterar "' + c.rotulo + '" (módulo "' + MODULOS[c.modulo] + '")');
    });
    if (reg && !podeOrgao_(ctx, atuais.gestor)) negados.push('editar registros do órgão ' + normalizarOrgao_(atuais.gestor));
    if (!podeOrgao_(ctx, novos.gestor)) negados.push('gravar registros do órgão ' + (normalizarOrgao_(novos.gestor) || '(vazio)'));
    if (negados.length) throw erroUsuario_('Você não tem permissão para: ' + negados.join('; ') + '.');

    var mensagens = validarValores_(campos, novos, reg ? alterados : null);
    if (temErro_(mensagens)) return { bloqueado: true, mensagens: mensagens };
    if (mensagens.length && !d.confirmar) return { precisaConfirmar: true, mensagens: mensagens };
    var agora = PLAT.agoraTexto();
    if (!reg) {
      var id = PLAT.uuid();
      var r = { id: id, situacao: 'Ativo', criadoEm: agora, criadoPor: ctx.email, atualizadoEm: agora, atualizadoPor: ctx.email, valores: novos };
      REPO.inserir('Registros', r);
      registrarAuditoria_(ctx, { acao: 'REGISTRO_CRIAR', entidade: 'Registro', entidadeId: id,
        descricao: 'Registro criado: ' + descricaoRegistro_(novos) + (mensagens.length ? ' (com ' + mensagens.length + ' crítica(s) aceitas)' : ''),
        anterior: null, novo: { situacao: 'Ativo', valores: soPreenchidos_(novos) } });
      return { id: id };
    }
    var antes = {}, depois = {};
    alterados.forEach(function (k) { antes[k] = texto_(atuais[k]); depois[k] = novos[k]; });
    reg.valores = novos;
    reg.atualizadoEm = agora;
    reg.atualizadoPor = ctx.email;
    REPO.atualizar('Registros', reg);
    registrarAuditoria_(ctx, { acao: 'REGISTRO_EDITAR', entidade: 'Registro', entidadeId: reg.id,
      descricao: 'Registro editado: ' + descricaoRegistro_(novos) + ' — ' + alterados.map(rotuloDoCampo_).join(', ') +
        (mensagens.length ? ' (com ' + mensagens.length + ' crítica(s) aceitas)' : ''),
      anterior: { valores: antes }, novo: { valores: depois } });
    return { id: reg.id };
  });
}

function acaoExcluirRegistro_(ctx, d) {
  exigirModulo_(ctx, 'CADASTRO');
  var motivo = limpar_(d.motivo).slice(0, 500);
  if (motivo.length < 5) throw erroUsuario_('Informe o motivo da exclusão (ao menos 5 caracteres).');
  return PLAT.travar(function () {
    var reg = buscarRegistro_(d.id);
    if (!reg || reg.situacao !== 'Ativo') throw erroUsuario_('Registro não encontrado ou já excluído.');
    if (!podeOrgao_(ctx, reg.valores.gestor)) throw erroUsuario_('Você não tem permissão para o órgão deste registro.');
    reg.situacao = 'Excluído';
    reg.atualizadoEm = PLAT.agoraTexto();
    reg.atualizadoPor = ctx.email;
    REPO.atualizar('Registros', reg);
    registrarAuditoria_(ctx, { acao: 'REGISTRO_EXCLUIR', entidade: 'Registro', entidadeId: reg.id,
      descricao: 'Registro excluído: ' + descricaoRegistro_(reg.valores) + ' — motivo: ' + motivo,
      anterior: { situacao: 'Ativo' }, novo: { situacao: 'Excluído' } });
    return true;
  });
}

function soPreenchidos_(valores) {
  var o = {};
  Object.keys(valores).forEach(function (k) { if (limpar_(valores[k])) o[k] = valores[k]; });
  return o;
}

function descricaoRegistro_(v) {
  var partes = [limpar_(v.ordem) ? 'nº ' + limpar_(v.ordem) : '', limpar_(v.instrumento), limpar_(v.apelido), normalizarOrgao_(v.gestor)];
  return partes.filter(Boolean).join(' · ') || '(sem identificação)';
}
