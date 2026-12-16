/**
 * Sistema de Monitoramento da Rede de Captação · 07_Importacao.gs
 * Modelo de planilha, upload com validação crítica registro a registro e confirmação
 * explícita de importação TOTAL ou PARCIAL.
 *
 * Fluxo:
 *  1. acaoModelo_            → campos atuais para o navegador gerar o .xlsx (vazio ou com os dados).
 *  2. acaoAnalisarPlanilha_  → o navegador lê o arquivo e envia cabeçalho + linhas; o servidor critica
 *                              colunas e cada linha, guarda a análise por 1 hora e devolve o relatório.
 *  3. acaoConfirmarImportacao_ → o usuário escolhe total ou parcial e confirma; somente então grava.
 *  4. acaoCancelarImportacao_  → descarta a análise.
 * Cada etapa é registrada na auditoria (UPLOAD_ANALISE, IMPORTACAO, REGISTRO_IMPORTAR, IMPORTACAO_CANCELADA).
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

var LIMITE_LINHAS_IMPORTACAO = 2000;

function instrucoesDoCampo_(c) {
  var aceitos = '';
  if (c.tipo === 'data') aceitos = 'dd/mm/aaaa';
  else if (c.tipo === 'moeda') aceitos = 'R$ 0.000,00 ou número';
  else if (c.tipo === 'inteiro') aceitos = 'número inteiro';
  else if (c.tipo === 'simnao') aceitos = 'Sim; Não';
  else if (c.tipo === 'calculado') aceitos = 'calculado pelo sistema — valores desta coluna são ignorados';
  else if (c.opcoes && c.opcoes.length) aceitos = c.opcoes.join('; ');
  return [c.rotulo, TIPOS_CAMPO[c.tipo], c.obrigatorio ? 'Sim' : 'Não', MODULOS[c.modulo], aceitos];
}

/** Dados para o modelo de planilha. d.comDados = true inclui os registros atuais (para atualização). */
function acaoModelo_(ctx, d) {
  exigirModulo_(ctx, 'IMPORTACAO');
  var campos = camposAtivos_();
  var linhas = [];
  if (d && d.comDados) {
    REPO.ler('Registros').filter(function (r) { return r.situacao === 'Ativo' && podeOrgao_(ctx, r.valores.gestor); })
      .forEach(function (r) {
        linhas.push([r.id].concat(campos.map(function (c) { return c.tipo === 'calculado' ? valorEfetivo_(c, r.valores, PLAT.hoje()) : texto_(r.valores[c.chave]); })));
      });
  }
  registrarAuditoria_(ctx, { acao: 'MODELO_DOWNLOAD', entidade: 'Modelo', entidadeId: d && d.comDados ? 'com dados' : 'vazio',
    descricao: 'Download do modelo de planilha ' + (d && d.comDados ? 'com ' + linhas.length + ' registro(s) atuais' : 'vazio') +
      ' (' + campos.length + ' campos)' });
  return {
    cabecalho: [COLUNA_ID].concat(campos.map(function (c) { return c.rotulo; })),
    linhas: linhas,
    instrucoes: [['Coluna', 'Tipo', 'Obrigatório', 'Módulo', 'Valores aceitos']]
      .concat([[COLUNA_ID, 'Identificador do sistema', 'Não', '—', 'vazio = novo registro; preenchido = atualização do registro']])
      .concat(campos.map(instrucoesDoCampo_)),
    nomeArquivo: 'modelo_rede_captacao' + (d && d.comDados ? '_com_dados' : '') + '.xlsx'
  };
}

function idAnalise_() {
  return 'UPL-' + PLAT.agoraTexto().replace(/\D/g, '').slice(0, 14) + '-' + PLAT.uuid().slice(0, 4).toUpperCase();
}

/** Valor de identificação usado na crítica de duplicidade (ignora vazio e "N/A"). */
function identificadorUtil_(v) {
  var k = chaveNorm_(v).replace(/\s/g, '');
  return k && k !== 'n/a' && k !== 'na' && k !== '-' ? k : '';
}

/**
 * Analisa o arquivo enviado. d: { arquivo, cabecalho: [], linhas: [[]] }.
 * Nada é gravado na base nesta etapa.
 */
function acaoAnalisarPlanilha_(ctx, d) {
  exigirModulo_(ctx, 'IMPORTACAO');
  var cab = (d.cabecalho || []).map(limpar_);
  var linhasArq = d.linhas || [];
  if (!cab.length) throw erroUsuario_('O arquivo não tem linha de cabeçalho.');
  if (linhasArq.length > LIMITE_LINHAS_IMPORTACAO) throw erroUsuario_('O arquivo tem mais de ' + LIMITE_LINHAS_IMPORTACAO + ' linhas. Divida-o em partes.');
  var todosCampos = lerCampos_();
  var campos = todosCampos.filter(function (c) { return c.ativo; });

  // --- crítica das colunas
  var mapa = {}, colId = -1, extras = [], avisosColunas = [], reconhecidas = [];
  cab.forEach(function (h, i) {
    if (!h) return;
    if (mesmoCabecalho_(h, COLUNA_ID)) {
      if (colId === -1) colId = i; else avisosColunas.push('Coluna "' + h + '" repetida — apenas a primeira é usada.');
      return;
    }
    var c = todosCampos.filter(function (x) { return mesmoCabecalho_(x.rotulo, h); })[0];
    if (!c) { extras.push(h + ' (fora do modelo — ignorada)'); return; }
    if (!c.ativo) { extras.push(h + ' (campo desativado — ignorada)'); return; }
    if (c.chave in mapa) { avisosColunas.push('Coluna "' + h + '" repetida — apenas a primeira é usada.'); return; }
    if (c.tipo === 'calculado') { avisosColunas.push('Coluna "' + h + '" é calculada pelo sistema — os valores do arquivo são ignorados.'); return; }
    mapa[c.chave] = i;
    reconhecidas.push(c.rotulo);
  });
  if (!reconhecidas.length) throw erroUsuario_('Nenhuma coluna do arquivo corresponde aos campos da base. Baixe o modelo e use-o como base.');
  var ausentes = campos.filter(function (c) { return c.tipo !== 'calculado' && !(c.chave in mapa); });
  var ausentesObrig = ausentes.filter(function (c) { return c.obrigatorio; });
  if (colId === -1) avisosColunas.push('Coluna "' + COLUNA_ID + '" ausente: todas as linhas serão tratadas como registros novos.');
  if (ausentes.length) avisosColunas.push('Colunas ausentes: ' + ausentes.map(function (c) { return c.rotulo; }).join(', ') +
    '. Em atualizações, os valores atuais desses campos são mantidos; em registros novos, ficam vazios.');

  // --- índices da base para duplicidade
  var base = REPO.ler('Registros');
  var porId = {}, instBase = {}, ordemBase = {};
  base.forEach(function (r) {
    porId[r.id] = r;
    if (r.situacao !== 'Ativo') return;
    var k = identificadorUtil_(r.valores.instrumento); if (k) (instBase[k] = instBase[k] || []).push(r);
    var o = lerInteiro_(r.valores.ordem); if (o.ok) (ordemBase[o.valor] = ordemBase[o.valor] || []).push(r);
  });
  var idsVistos = {}, instArq = {}, ordemArq = {};
  linhasArq.forEach(function (l, i) {
    var k = identificadorUtil_('instrumento' in mapa ? l[mapa.instrumento] : ''); if (k) (instArq[k] = instArq[k] || []).push(i + 2);
    var o = lerInteiro_('ordem' in mapa ? valorParaGravar_(l[mapa.ordem]) : ''); if (o.ok) (ordemArq[o.valor] = ordemArq[o.valor] || []).push(i + 2);
  });

  // --- crítica registro a registro
  var resultado = linhasArq.map(function (l, i) {
    var n = i + 2;  // número da linha na planilha (linha 1 = cabeçalho)
    var r = { n: n, status: 'valida', operacao: 'criar', id: '', mensagens: [], alteracoes: [], valores: {}, de: {} };
    var celulas = cab.map(function (_, j) { return valorParaGravar_(l[j]); });
    if (celulas.every(function (v) { return !limpar_(v); })) { r.status = 'vazia'; r.operacao = '—'; return r; }
    var id = colId >= 0 ? limpar_(celulas[colId]) : '';
    var reg = null;
    if (id) {
      reg = porId[id];
      r.id = id;
      r.operacao = 'atualizar';
      if (!reg) r.mensagens.push(msg_('erro', null, 'ID do registro "' + id + '" não existe na base (deixe vazio para criar um registro novo)'));
      else if (reg.situacao !== 'Ativo') r.mensagens.push(msg_('erro', null, 'o registro deste ID foi excluído; reverta a exclusão antes de atualizá-lo'));
      if (idsVistos[id]) r.mensagens.push(msg_('erro', null, 'ID do registro repetido no arquivo (já usado na linha ' + idsVistos[id] + ')'));
      else idsVistos[id] = n;
    }
    var atuais = reg ? reg.valores : {};
    var novos = Object.assign({}, atuais), alterados = [];
    Object.keys(mapa).forEach(function (k) {
      var v = celulas[mapa[k]];
      if (limpar_(v) !== limpar_(atuais[k])) { alterados.push(k); novos[k] = v; }
    });
    if (reg && reg.situacao === 'Ativo' && !alterados.length && !r.mensagens.length) { r.status = 'igual'; r.operacao = 'sem alteração'; return r; }

    // permissões
    if (!reg && !podeModulo_(ctx, 'CADASTRO')) r.mensagens.push(msg_('erro', null, 'sem permissão para criar registros (módulo "' + MODULOS.CADASTRO + '")'));
    alterados.forEach(function (k) {
      var c = buscarCampo_(k);
      if (!podeModulo_(ctx, c.modulo)) r.mensagens.push(msg_('erro', c, 'sem permissão para alterar este campo (módulo "' + MODULOS[c.modulo] + '")'));
    });
    if (reg && !podeOrgao_(ctx, atuais.gestor)) r.mensagens.push(msg_('erro', null, 'sem permissão para o órgão ' + normalizarOrgao_(atuais.gestor)));
    else if (!podeOrgao_(ctx, novos.gestor)) r.mensagens.push(msg_('erro', null, 'sem permissão para o órgão ' + (normalizarOrgao_(novos.gestor) || '(vazio)')));
    if (!reg) ausentesObrig.forEach(function (c) { r.mensagens.push(msg_('erro', c, 'coluna obrigatória ausente no arquivo')); });

    // valores (tipos, listas, obrigatórios, coerência)
    r.mensagens = r.mensagens.concat(validarValores_(campos, novos, reg ? alterados : null));

    // identificadores duplicados
    var kInst = identificadorUtil_(novos.instrumento);
    if (kInst && alterados.indexOf('instrumento') !== -1 || kInst && !reg) {
      var outrasLinhas = (instArq[kInst] || []).filter(function (x) { return x !== n; });
      if (outrasLinhas.length) r.mensagens.push(msg_('alerta', buscarCampo_('instrumento'), 'INSTRUMENTO "' + limpar_(novos.instrumento) + '" repetido no arquivo (linha ' + outrasLinhas.join(', ') + ')'));
      var naBase = (instBase[kInst] || []).filter(function (x) { return !reg || x.id !== reg.id; });
      if (naBase.length) r.mensagens.push(msg_('alerta', buscarCampo_('instrumento'), 'INSTRUMENTO "' + limpar_(novos.instrumento) + '" já existe na base (' + naBase.map(function (x) { return descricaoRegistro_(x.valores); }).join('; ') + ')'));
    }
    var o = lerInteiro_(novos.ordem);
    if (o.ok && (alterados.indexOf('ordem') !== -1 || !reg)) {
      var oLinhas = (ordemArq[o.valor] || []).filter(function (x) { return x !== n; });
      if (oLinhas.length) r.mensagens.push(msg_('alerta', buscarCampo_('ordem'), 'Ordem ' + o.valor + ' repetida no arquivo (linha ' + oLinhas.join(', ') + ')'));
      var oBase = (ordemBase[o.valor] || []).filter(function (x) { return !reg || x.id !== reg.id; });
      if (oBase.length) r.mensagens.push(msg_('alerta', buscarCampo_('ordem'), 'Ordem ' + o.valor + ' já usada na base (' + oBase.map(function (x) { return descricaoRegistro_(x.valores); }).join('; ') + ')'));
    }

    r.status = temErro_(r.mensagens) ? 'bloqueada' : (r.mensagens.length ? 'criticada' : 'valida');
    alterados.forEach(function (k) {
      r.valores[k] = novos[k];
      r.de[k] = texto_(atuais[k]);
      r.alteracoes.push({ campo: rotuloDoCampo_(k), de: limpar_(atuais[k]), para: limpar_(novos[k]) });
    });
    r.descricao = descricaoRegistro_(novos);
    return r;
  });

  var resumo = { total: resultado.length, valida: 0, criticada: 0, bloqueada: 0, igual: 0, vazia: 0 };
  resultado.forEach(function (r) { resumo[r.status]++; });
  var analiseId = idAnalise_();
  var colunas = { reconhecidas: reconhecidas, ausentes: ausentes.map(function (c) { return c.rotulo; }), extras: extras, avisos: avisosColunas, temId: colId >= 0 };
  PLAT.guardarTemp('ANALISE_' + analiseId, { email: ctx.email, arquivo: limpar_(d.arquivo), colunas: colunas, linhas: resultado }, APP.ANALISE_TTL_SEG);
  registrarAuditoria_(ctx, { acao: 'UPLOAD_ANALISE', entidade: 'Importação', entidadeId: analiseId,
    descricao: 'Upload de "' + limpar_(d.arquivo) + '": ' + resumo.total + ' linha(s) — ' + resumo.valida + ' válida(s), ' +
      resumo.criticada + ' criticada(s), ' + resumo.bloqueada + ' bloqueada(s), ' + resumo.igual + ' sem alteração, ' + resumo.vazia + ' vazia(s)',
    novo: { arquivo: limpar_(d.arquivo), resumo: resumo, colunas: colunas,
      linhas: resultado.filter(function (r) { return r.mensagens.length; }).map(function (r) {
        return { linha: r.n, status: r.status, mensagens: r.mensagens.map(function (m) { return m.nivel + ': ' + (m.campo ? m.campo + ' — ' : '') + m.mensagem; }) };
      }) } });
  return {
    analiseId: analiseId, arquivo: limpar_(d.arquivo), colunas: colunas, resumo: resumo,
    linhas: resultado.map(function (r) {
      return { n: r.n, status: r.status, operacao: r.operacao, id: r.id, descricao: r.descricao || '', mensagens: r.mensagens, alteracoes: r.alteracoes };
    })
  };
}

/**
 * Confirma a importação. d: { analiseId, modo: 'total' | 'parcial', selecionadas: [nº da linha], ciente: true }
 *  total   = todas as linhas válidas e criticadas;
 *  parcial = somente as linhas selecionadas (entre as válidas e criticadas).
 * Linhas bloqueadas nunca são importadas.
 */
function acaoConfirmarImportacao_(ctx, d) {
  exigirModulo_(ctx, 'IMPORTACAO');
  var an = PLAT.lerTemp('ANALISE_' + d.analiseId);
  if (!an || an.email !== ctx.email) throw erroUsuario_('A análise expirou ou não pertence a você. Envie o arquivo novamente.');
  var modo = d.modo === 'parcial' ? 'parcial' : (d.modo === 'total' ? 'total' : '');
  if (!modo) throw erroUsuario_('Escolha importação total ou parcial.');
  var elegiveis = an.linhas.filter(function (r) { return r.status === 'valida' || r.status === 'criticada'; });
  var sel = (d.selecionadas || []).map(Number);
  var escolhidas = modo === 'total' ? elegiveis : elegiveis.filter(function (r) { return sel.indexOf(r.n) !== -1; });
  if (!escolhidas.length) throw erroUsuario_('Nenhum registro selecionado para importar.');
  var criticadas = escolhidas.filter(function (r) { return r.status === 'criticada'; });
  if (criticadas.length && d.ciente !== true) throw erroUsuario_('Confirme que leu as críticas das linhas criticadas antes de importar.');

  return PLAT.travar(function () {
    var lote = 'IMP-' + d.analiseId.slice(4);
    var agora = PLAT.agoraTexto();
    var importadas = [], rejeitadas = [];
    an.linhas.forEach(function (r) {
      if (r.status === 'vazia' || r.status === 'igual') return;
      if (r.status === 'bloqueada') {
        rejeitadas.push({ linha: r.n, motivo: 'bloqueada: ' + r.mensagens.filter(function (m) { return m.nivel === 'erro'; }).map(function (m) { return (m.campo ? m.campo + ' — ' : '') + m.mensagem; }).join('; ') });
        return;
      }
      if (escolhidas.indexOf(r) === -1) { rejeitadas.push({ linha: r.n, motivo: 'não selecionada na importação parcial' }); return; }
      if (r.operacao === 'atualizar') {
        var reg = buscarRegistro_(r.id);
        var conflito = !reg || reg.situacao !== 'Ativo' || Object.keys(r.de).some(function (k) { return limpar_(reg.valores[k]) !== limpar_(r.de[k]); });
        if (conflito) { rejeitadas.push({ linha: r.n, motivo: 'o registro foi alterado por outra ação depois da análise; envie o arquivo novamente' }); return; }
        var antes = {};
        Object.keys(r.valores).forEach(function (k) { antes[k] = texto_(reg.valores[k]); reg.valores[k] = r.valores[k]; });
        reg.atualizadoEm = agora; reg.atualizadoPor = ctx.email;
        REPO.atualizar('Registros', reg);
        var aud = registrarAuditoria_(ctx, { acao: 'REGISTRO_IMPORTAR', entidade: 'Registro', entidadeId: reg.id, lote: lote,
          descricao: 'Atualizado por importação (linha ' + r.n + '): ' + descricaoRegistro_(reg.valores) + (r.status === 'criticada' ? ' — com críticas aceitas' : ''),
          anterior: { valores: antes }, novo: { valores: r.valores } });
        importadas.push({ linha: r.n, registro: reg.id, operacao: 'atualizar', status: r.status, auditoria: aud });
      } else {
        var id = PLAT.uuid();
        var valores = r.valores;
        REPO.inserir('Registros', { id: id, situacao: 'Ativo', criadoEm: agora, criadoPor: ctx.email, atualizadoEm: agora, atualizadoPor: ctx.email, valores: valores });
        var aud2 = registrarAuditoria_(ctx, { acao: 'REGISTRO_IMPORTAR', entidade: 'Registro', entidadeId: id, lote: lote,
          descricao: 'Criado por importação (linha ' + r.n + '): ' + descricaoRegistro_(valores) + (r.status === 'criticada' ? ' — com críticas aceitas' : ''),
          anterior: null, novo: { situacao: 'Ativo', valores: soPreenchidos_(valores) } });
        importadas.push({ linha: r.n, registro: id, operacao: 'criar', status: r.status, auditoria: aud2 });
      }
    });
    var decisao = modo === 'total'
      ? 'Importação TOTAL: todas as linhas válidas e criticadas'
      : 'Importação PARCIAL: somente as linhas ' + escolhidas.map(function (r) { return r.n; }).join(', ');
    registrarAuditoria_(ctx, { acao: 'IMPORTACAO', entidade: 'Importação', entidadeId: lote,
      descricao: decisao + ' — arquivo "' + an.arquivo + '": ' + importadas.length + ' importada(s), ' + rejeitadas.length + ' rejeitada(s)',
      novo: { arquivo: an.arquivo, analise: d.analiseId, modo: modo, decisao: decisao, ciente: d.ciente === true,
        importadas: importadas, rejeitadas: rejeitadas } });
    PLAT.removerTemp('ANALISE_' + d.analiseId);
    return { lote: lote, importadas: importadas, rejeitadas: rejeitadas, decisao: decisao };
  });
}

function acaoCancelarImportacao_(ctx, d) {
  var an = PLAT.lerTemp('ANALISE_' + d.analiseId);
  PLAT.removerTemp('ANALISE_' + d.analiseId);
  registrarAuditoria_(ctx, { acao: 'IMPORTACAO_CANCELADA', entidade: 'Importação', entidadeId: d.analiseId,
    descricao: 'Importação cancelada pelo usuário' + (an ? ' — arquivo "' + an.arquivo + '"' : ' (análise já expirada)') + '; nada foi gravado na base' });
  return true;
}
