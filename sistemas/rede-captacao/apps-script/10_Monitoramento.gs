/**
 * Sistema de Monitoramento da Rede de Captação · 10_Monitoramento.gs  (v2.1.0)
 * Monitoramento de projetos em quatro etapas sequenciais:
 *   1. Reporte de Situação · 2. Execução Física · 3. Execução Financeira · 4. Entrega PPA.
 *
 * Fluxo:
 *   Em elaboração ──(Salvar + Enviar)──▶ Enviado para análise ──(análise da Entrega PPA)──▶ Aprovado
 *        ▲                                         │
 *        └──────────── Devolvido para ajustes ◀────┘
 *  - Preencher (Rascunho, Salvar + Enviar, Excluir etapa): módulo MONITORAMENTO + órgão do projeto,
 *    somente nas situações "Em elaboração" e "Devolvido para ajustes".
 *  - Analisar (Status, Parecer do Analista, Desempenho da Gestão): SOMENTE quem tem o módulo ANALISE
 *    marcado no perfil (inclusive administradores: o módulo não é implícito), nos órgãos do perfil,
 *    quando o monitoramento está "Enviado para análise".
 *  - Excluir Tudo: exclusão lógica (reversível na Auditoria). Monitoramentos enviados ou
 *    aprovados só podem ser excluídos por administradores.
 * Todo o histórico vai para a Auditoria e pode ser revertido (controle por valor, como nos registros).
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

var CAMPOS_REPORTE_ = ['situacao', 'dataConclusao', 'estagio', 'marcoAtual', 'statusTransferencia', 'processoSeiTransferencia',
  'detalhes', 'entraves', 'proximosPassos'];
var CAMPOS_MARCO_ = ['atividade', 'pdf', 'responsavel', 'previsaoInicio', 'previsaoFim', 'inicioRealizado', 'fimRealizado', 'percentual'];
var CAMPOS_FINANCEIRA_ = ['repasseDesembolsado', 'dataRecebimentoRepasse', 'contrapartidaDesembolsada', 'dataDesembolsoContrapartida',
  'valorDesembolso', 'valorEmpenhado', 'valorLiquidado', 'valorPago', 'execucaoConcluida', 'prestacaoContas', 'dataEnvioPrestacao',
  'programaPdf', 'observacoes'];
var CAMPOS_GUIA_ = ['numero', 'valor', 'dataEntrada'];
var CAMPOS_PDF_ = ['numeroPdf', 'tipoPdf', 'dataEmpenho', 'numeroEmpenho', 'valorEmpenho', 'dataPagamento', 'valorParcela', 'fonte'];
var CAMPOS_ANALISE_ = ['status', 'parecer', 'desempenho'];

/** Rótulos usados nas mensagens de crítica (iguais aos da tela). */
var ROTULOS_MON_ = {
  situacao: 'Situação', dataConclusao: 'Data prevista de conclusão', estagio: 'Estágio do projeto (%)', marcoAtual: 'Marco atual',
  statusTransferencia: 'Status de Transferência da Obra', processoSeiTransferencia: 'Processo SEI Transferência',
  detalhes: 'Detalhes da Execução Física/Avanços', entraves: 'Entraves: Riscos ou pontos de atenção', proximosPassos: 'Próximos passos',
  atividade: 'Marco/Atividade', pdf: 'PDF', responsavel: 'Responsável', previsaoInicio: 'Previsão de início', previsaoFim: 'Previsão de fim',
  inicioRealizado: 'Início realizado', fimRealizado: 'Fim realizado', percentual: '% Executado atividade',
  repasseDesembolsado: 'Repasse Desembolsado', dataRecebimentoRepasse: 'Data de recebimento do Repasse',
  contrapartidaDesembolsada: 'Contrapartida Desembolsada', dataDesembolsoContrapartida: 'Data do desembolso da Contrapartida',
  valorDesembolso: 'Valor Desembolso', valorEmpenhado: 'Valor empenhado', valorLiquidado: 'Valor liquidado', valorPago: 'Valor pago',
  execucaoConcluida: 'Execução Financeira Concluída', prestacaoContas: 'Prestação de conta', dataEnvioPrestacao: 'Data de envio da prestação',
  programaPdf: 'Programa PDF Guarda-Chuva', observacoes: 'Observações',
  numero: 'Número', valor: 'Valor', dataEntrada: 'Data de entrada',
  numeroPdf: 'Número do PDF', tipoPdf: 'Tipo de PDF', dataEmpenho: 'Data do Empenho', numeroEmpenho: 'Número completo do Empenho',
  valorEmpenho: 'Valor do Empenho', dataPagamento: 'Data do Pagamento realizado', valorParcela: 'Valor da Parcela', fonte: 'Fonte',
  status: 'Status', parecer: 'Parecer do Analista', desempenho: 'Desempenho da Gestão'
};

/* ----------------------------------------------------------------------------- estrutura */

function etapasVazias_() {
  var reporte = {};
  CAMPOS_REPORTE_.forEach(function (k) { reporte[k] = ''; });
  var financeira = { guias: [], opextra: [], pdfs: [] };
  CAMPOS_FINANCEIRA_.forEach(function (k) { financeira[k] = k === 'execucaoConcluida' ? false : ''; });
  return { reporte: reporte, fisica: { marcos: [] }, financeira: financeira };
}

function analisesVazias_() {
  var a = {};
  MONITORAMENTO.ETAPAS.forEach(function (e) { a[e.codigo] = { status: '', parecer: '', desempenho: '' }; });
  return a;
}

function nomeEtapa_(codigo) {
  var e = MONITORAMENTO.ETAPAS.filter(function (x) { return x.codigo === codigo; })[0];
  return e ? e.numero + '. ' + e.nome : codigo;
}

function buscarMonitoramento_(id) {
  return REPO.ler('Monitoramentos').filter(function (m) { return m.id === id; })[0] || null;
}

function monitoramentoAtivoDoRegistro_(registroId) {
  return REPO.ler('Monitoramentos').filter(function (m) { return m.registroId === registroId && m.situacao === 'Ativo'; })[0] || null;
}

function statusEditavel_(status) {
  return status === MONITORAMENTO.STATUS.ELABORACAO || status === MONITORAMENTO.STATUS.DEVOLVIDO;
}

/** Permissões do usuário sobre um monitoramento (e o projeto a que ele pertence). */
function permissoesMonitoramento_(ctx, m, reg) {
  var orgaoOk = reg ? podeOrgao_(ctx, reg.valores.gestor) : false;
  var ativo = m && m.situacao === 'Ativo';
  var preencher = !!(ativo && orgaoOk && podeModulo_(ctx, 'MONITORAMENTO') && statusEditavel_(m.status));
  var analisar = !!(ativo && orgaoOk && podeModulo_(ctx, 'ANALISE') && m.status === MONITORAMENTO.STATUS.ENVIADO);
  var excluir = !!(ativo && orgaoOk && podeModulo_(ctx, 'MONITORAMENTO') && (statusEditavel_(m.status) || ctx.admin));
  return { preencher: preencher, analisar: analisar, excluir: excluir };
}

/* ----------------------------------------------------------------------------- normalização */

/** Converte datas aceitas (dd/mm/aaaa ou aaaa-mm-dd) para dd/mm/aaaa; mantém o texto se inválido. */
function dataMon_(v) {
  var t = limpar_(v);
  if (!t) return '';
  var d = lerData_(t);
  return d.ok ? d.exibicao : t;
}

function textoMon_(v, max) {
  return String(v === null || v === undefined ? '' : v).replace(/\r\n/g, '\n').slice(0, (max || 5000) + 1);
}

function idItem_(v) {
  var t = limpar_(v);
  return /^[A-Za-z0-9-]{4,40}$/.test(t) ? t : PLAT.uuid();
}

/** Limpa e padroniza os dados recebidos da tela (só os campos conhecidos são guardados). */
function normalizarEtapas_(entrada) {
  entrada = entrada || {};
  var r = entrada.reporte || {}, f = entrada.fisica || {}, fin = entrada.financeira || {};
  var reporte = {};
  CAMPOS_REPORTE_.forEach(function (k) {
    var v = r[k];
    if (k === 'dataConclusao') reporte[k] = dataMon_(v);
    else if (k === 'detalhes' || k === 'entraves' || k === 'proximosPassos') reporte[k] = textoMon_(v, MONITORAMENTO.LIMITE_TEXTO);
    else reporte[k] = limpar_(v).slice(0, 300);
  });
  var marcos = (Array.isArray(f.marcos) ? f.marcos : []).slice(0, MONITORAMENTO.LIMITE_LINHAS_LISTA + 1).map(function (x) {
    var o = { id: idItem_(x && x.id) };
    CAMPOS_MARCO_.forEach(function (k) {
      var v = x ? x[k] : '';
      o[k] = /^(previsao|inicio|fim)/.test(k) ? dataMon_(v) : limpar_(v).slice(0, 300);
    });
    return o;
  });
  var lista = function (arr, campos) {
    return (Array.isArray(arr) ? arr : []).slice(0, MONITORAMENTO.LIMITE_LINHAS_LISTA + 1).map(function (x) {
      var o = { id: idItem_(x && x.id) };
      campos.forEach(function (k) { var v = x ? x[k] : ''; o[k] = /^data/.test(k) ? dataMon_(v) : limpar_(v).slice(0, 300); });
      return o;
    });
  };
  var financeira = { guias: lista(fin.guias, CAMPOS_GUIA_), opextra: lista(fin.opextra, CAMPOS_GUIA_), pdfs: lista(fin.pdfs, CAMPOS_PDF_) };
  CAMPOS_FINANCEIRA_.forEach(function (k) {
    var v = fin[k];
    if (k === 'execucaoConcluida') financeira[k] = v === true || v === 'true' || v === 'Sim';
    else if (/^data/.test(k)) financeira[k] = dataMon_(v);
    else if (k === 'observacoes') financeira[k] = textoMon_(v, MONITORAMENTO.LIMITE_TEXTO);
    else financeira[k] = limpar_(v).slice(0, 300);
  });
  return { reporte: reporte, fisica: { marcos: marcos }, financeira: financeira };
}

function normalizarAnalises_(entrada) {
  var a = {};
  MONITORAMENTO.ETAPAS.forEach(function (e) {
    var x = (entrada || {})[e.codigo];
    if (!x) return;
    a[e.codigo] = { status: limpar_(x.status), parecer: textoMon_(x.parecer, MONITORAMENTO.LIMITE_TEXTO), desempenho: limpar_(x.desempenho) };
  });
  return a;
}

/** Duração em dias entre duas datas dd/mm/aaaa (null se faltar alguma ou se forem inválidas). */
function duracaoDias_(ini, fim) {
  var a = lerData_(ini), b = lerData_(fim);
  if (!a.ok || !b.ok) return null;
  var pa = a.iso.split('-'), pb = b.iso.split('-');
  return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
}

function lerPercentualTexto_(v) {
  var t = limpar_(v).replace('%', '').replace(',', '.');
  if (!t) return { vazio: true, ok: true };
  var n = Number(t);
  return isFinite(n) && n >= 0 && n <= 100 ? { ok: true, valor: n } : { ok: false };
}

/* ----------------------------------------------------------------------------- validação */

function msgMon_(nivel, etapa, campo, mensagem, linha) {
  return { nivel: nivel, etapa: etapa, etapaNome: nomeEtapa_(etapa), campo: campo ? ROTULOS_MON_[campo] || campo : '', chave: campo || '',
    linha: linha || null, mensagem: mensagem };
}

/**
 * Valida as etapas 1 a 3. modo 'rascunho' confere só formatos e limites; modo 'enviar'
 * confere também os campos obrigatórios (*) e a coerência dos valores.
 */
function validarMonitoramento_(et, modo, reg) {
  var L = [], enviar = modo === 'enviar', OP = MONITORAMENTO.OPCOES, LIM = MONITORAMENTO.LIMITE_TEXTO;
  var r = et.reporte, fin = et.financeira;
  var lista = function (etapa, campo, v, opcoes) {
    if (v && opcoes.indexOf(v) === -1) L.push(msgMon_('erro', etapa, campo, 'valor "' + v + '" fora da lista'));
  };
  var data = function (etapa, campo, v, linha) {
    if (v && !lerData_(v).ok) L.push(msgMon_('erro', etapa, campo, 'data inválida: "' + v + '" (use dd/mm/aaaa)', linha));
  };
  var moeda = function (etapa, campo, v, linha) {
    if (v && !lerMoeda_(v).ok) L.push(msgMon_('erro', etapa, campo, 'valor em R$ inválido: "' + v + '"', linha));
  };
  var texto = function (etapa, campo, v, obrig) {
    if (String(v || '').length > LIM) L.push(msgMon_('erro', etapa, campo, 'texto com mais de ' + LIM + ' caracteres (' + String(v).length + ')'));
    if (obrig && enviar && vazio_(v)) L.push(msgMon_('erro', etapa, campo, 'campo obrigatório para enviar'));
  };

  // 1. Reporte de Situação
  lista('reporte', 'situacao', r.situacao, OP.situacao);
  data('reporte', 'dataConclusao', r.dataConclusao);
  if (!lerPercentualTexto_(r.estagio).ok) L.push(msgMon_('erro', 'reporte', 'estagio', 'informe um número de 0 a 100'));
  lista('reporte', 'marcoAtual', r.marcoAtual, OP.marcoAtual);
  lista('reporte', 'statusTransferencia', r.statusTransferencia, OP.statusTransferencia);
  texto('reporte', 'detalhes', r.detalhes, true);
  texto('reporte', 'entraves', r.entraves, true);
  texto('reporte', 'proximosPassos', r.proximosPassos, true);
  if (enviar && vazio_(r.situacao)) L.push(msgMon_('alerta', 'reporte', 'situacao', 'situação não informada'));
  var dc = lerData_(r.dataConclusao), fv = reg ? lerData_(reg.valores.fim_vigencia) : { ok: false };
  if (dc.ok && fv.ok && dc.iso > fv.iso) {
    L.push(msgMon_('alerta', 'reporte', 'dataConclusao', 'conclusão prevista (' + dc.exibicao + ') depois do fim da vigência do instrumento (' + fv.exibicao + ')'));
  }

  // 2. Execução Física
  var marcos = et.fisica.marcos;
  if (marcos.length > MONITORAMENTO.LIMITE_LINHAS_LISTA) L.push(msgMon_('erro', 'fisica', null, 'mais de ' + MONITORAMENTO.LIMITE_LINHAS_LISTA + ' marcos'));
  marcos.forEach(function (m, i) {
    var n = i + 1;
    if (vazio_(m.atividade)) L.push(msgMon_('erro', 'fisica', 'atividade', 'marco sem descrição', n));
    ['previsaoInicio', 'previsaoFim', 'inicioRealizado', 'fimRealizado'].forEach(function (k) { data('fisica', k, m[k], n); });
    if (!lerPercentualTexto_(m.percentual).ok) L.push(msgMon_('erro', 'fisica', 'percentual', 'informe um número de 0 a 100', n));
    var dp = duracaoDias_(m.previsaoInicio, m.previsaoFim), dr = duracaoDias_(m.inicioRealizado, m.fimRealizado);
    if (dp !== null && dp < 0) L.push(msgMon_('erro', 'fisica', 'previsaoFim', 'previsão de fim anterior à previsão de início', n));
    if (dr !== null && dr < 0) L.push(msgMon_('erro', 'fisica', 'fimRealizado', 'fim realizado anterior ao início realizado', n));
    var p = lerPercentualTexto_(m.percentual);
    if (enviar && p.ok && p.valor === 100 && vazio_(m.fimRealizado)) L.push(msgMon_('alerta', 'fisica', 'fimRealizado', 'atividade 100% executada sem fim realizado', n));
  });
  if (enviar && !marcos.length) L.push(msgMon_('alerta', 'fisica', null, 'nenhum marco registrado'));

  // 3. Execução Financeira
  ['repasseDesembolsado', 'contrapartidaDesembolsada', 'valorDesembolso', 'valorEmpenhado', 'valorLiquidado', 'valorPago'].forEach(function (k) { moeda('financeira', k, fin[k]); });
  ['dataRecebimentoRepasse', 'dataDesembolsoContrapartida', 'dataEnvioPrestacao'].forEach(function (k) { data('financeira', k, fin[k]); });
  lista('financeira', 'prestacaoContas', fin.prestacaoContas, OP.prestacaoContas);
  texto('financeira', 'observacoes', fin.observacoes, false);
  if (enviar) ['valorEmpenhado', 'valorLiquidado', 'valorPago'].forEach(function (k) {
    if (vazio_(fin[k])) L.push(msgMon_('erro', 'financeira', k, 'campo obrigatório para enviar'));
  });
  var emp = lerMoeda_(fin.valorEmpenhado), liq = lerMoeda_(fin.valorLiquidado), pag = lerMoeda_(fin.valorPago);
  if (emp.ok && liq.ok && liq.valor > emp.valor + 0.005) L.push(msgMon_('erro', 'financeira', 'valorLiquidado', 'valor liquidado (' + formatarMoeda_(liq.valor) + ') maior que o empenhado (' + formatarMoeda_(emp.valor) + ')'));
  if (liq.ok && pag.ok && pag.valor > liq.valor + 0.005) L.push(msgMon_('erro', 'financeira', 'valorPago', 'valor pago (' + formatarMoeda_(pag.valor) + ') maior que o liquidado (' + formatarMoeda_(liq.valor) + ')'));
  var rep = lerMoeda_(fin.repasseDesembolsado), repProj = reg ? lerMoeda_(reg.valores.valor_repasse) : { ok: false };
  if (rep.ok && repProj.ok && rep.valor > repProj.valor + 0.005) {
    L.push(msgMon_('alerta', 'financeira', 'repasseDesembolsado', 'repasse desembolsado (' + formatarMoeda_(rep.valor) + ') maior que o valor do repasse do instrumento (' + formatarMoeda_(repProj.valor) + ')'));
  }
  if (['Enviada', 'Aprovada', 'Aprovada com ressalvas', 'Reprovada'].indexOf(fin.prestacaoContas) !== -1 && vazio_(fin.dataEnvioPrestacao)) {
    L.push(msgMon_('alerta', 'financeira', 'dataEnvioPrestacao', 'prestação de contas "' + fin.prestacaoContas + '" sem data de envio'));
  }
  if (fin.execucaoConcluida && emp.ok && pag.ok && pag.valor + 0.005 < emp.valor) {
    L.push(msgMon_('alerta', 'financeira', 'execucaoConcluida', 'execução marcada como concluída com valor pago menor que o empenhado'));
  }
  [['guias', 'Guia de receita'], ['opextra', 'OpExtra']].forEach(function (par) {
    var arr = fin[par[0]];
    if (arr.length > MONITORAMENTO.LIMITE_LINHAS_LISTA) L.push(msgMon_('erro', 'financeira', null, 'lista de ' + par[1] + ' com mais de ' + MONITORAMENTO.LIMITE_LINHAS_LISTA + ' linhas'));
    arr.forEach(function (g, i) {
      if (vazio_(g.numero)) L.push(msgMon_('erro', 'financeira', 'numero', par[1] + ' sem número', i + 1));
      moeda('financeira', 'valor', g.valor, i + 1);
      data('financeira', 'dataEntrada', g.dataEntrada, i + 1);
    });
  });
  fin.pdfs.forEach(function (p, i) {
    if (vazio_(p.numeroPdf)) L.push(msgMon_('erro', 'financeira', 'numeroPdf', 'linha do detalhamento da PDF sem número', i + 1));
    ['valorEmpenho', 'valorParcela'].forEach(function (k) { moeda('financeira', k, p[k], i + 1); });
    ['dataEmpenho', 'dataPagamento'].forEach(function (k) { data('financeira', k, p[k], i + 1); });
  });
  return L;
}

function validarAnalises_(analises, final) {
  var L = [], OP = MONITORAMENTO.OPCOES;
  Object.keys(analises).forEach(function (cod) {
    var a = analises[cod];
    if (a.status && OP.statusAnalise.indexOf(a.status) === -1) L.push(msgMon_('erro', cod, 'status', 'status fora da lista'));
    if (a.desempenho && OP.desempenho.indexOf(a.desempenho) === -1) L.push(msgMon_('erro', cod, 'desempenho', 'desempenho fora da lista'));
    if (a.parecer.length > MONITORAMENTO.LIMITE_TEXTO) L.push(msgMon_('erro', cod, 'parecer', 'texto com mais de ' + MONITORAMENTO.LIMITE_TEXTO + ' caracteres'));
  });
  var ppa = final;
  if (ppa && ppa.status && ppa.status !== 'Pendente de análise') {
    if (vazio_(ppa.parecer)) L.push(msgMon_('erro', 'ppa', 'parecer', 'informe o parecer para concluir a análise'));
    if (ppa.status !== 'Devolvido para ajustes' && vazio_(ppa.desempenho)) L.push(msgMon_('erro', 'ppa', 'desempenho', 'informe o desempenho da gestão para aprovar'));
  }
  return L;
}

/* ----------------------------------------------------------------------------- consultas */

function resumoEtapas_(m) {
  var et = m.etapas || etapasVazias_(), r = et.reporte, fin = et.financeira;
  var preenchidos = function (obj, campos) { return campos.filter(function (k) { return obj[k] === true || !vazio_(obj[k]); }).length; };
  return [
    { codigo: 'reporte', preenchidos: preenchidos(r, CAMPOS_REPORTE_), total: CAMPOS_REPORTE_.length },
    { codigo: 'fisica', preenchidos: et.fisica.marcos.length, total: null, unidade: 'marco(s)' },
    { codigo: 'financeira', preenchidos: preenchidos(fin, CAMPOS_FINANCEIRA_.filter(function (k) { return k !== 'execucaoConcluida'; })) + fin.guias.length + fin.opextra.length + fin.pdfs.length, total: null, unidade: 'informação(ões)' }
  ].map(function (x) {
    var e = MONITORAMENTO.ETAPAS.filter(function (y) { return y.codigo === x.codigo; })[0];
    var a = (m.analises || {})[x.codigo] || {};
    return Object.assign(x, { nome: e.nome, numero: e.numero, analise: a.status || '' });
  });
}

/** Lista de monitoramentos com filtros (órgão, status, texto). */
function acaoListarMonitoramentos_(ctx, f) {
  f = f || {};
  var regs = {};
  REPO.ler('Registros').forEach(function (r) { regs[r.id] = r; });
  var nomes = nomesDosUsuarios_();
  var texto = chaveNorm_(f.texto);
  var todos = REPO.ler('Monitoramentos').filter(function (m) { return m.situacao === 'Ativo' && regs[m.registroId]; });
  var lista = todos.filter(function (m) {
    var reg = regs[m.registroId];
    if (f.orgao && normalizarOrgao_(reg.valores.gestor) !== f.orgao) return false;
    if (f.status && m.status !== f.status) return false;
    if (texto && chaveNorm_([descricaoRegistro_(reg.valores), reg.valores.objeto].join(' ')).indexOf(texto) === -1) return false;
    return true;
  }).map(function (m) {
    var reg = regs[m.registroId];
    return { id: m.id, registroId: m.registroId, projeto: descricaoRegistro_(reg.valores), orgao: normalizarOrgao_(reg.valores.gestor),
      status: m.status, atualizadoEm: m.atualizadoEm, atualizadoPorNome: nomes[m.atualizadoPor] || m.atualizadoPor,
      etapas: resumoEtapas_(m), permissoes: permissoesMonitoramento_(ctx, m, reg) };
  });
  lista.sort(function (a, b) { return String(b.atualizadoEm).localeCompare(String(a.atualizadoEm)); });
  var orgaos = {};
  todos.forEach(function (m) { orgaos[normalizarOrgao_(regs[m.registroId].valores.gestor)] = true; });
  return {
    monitoramentos: lista, total: lista.length, totalGeral: todos.length,
    orgaos: Object.keys(orgaos).sort(), status: Object.keys(MONITORAMENTO.STATUS).map(function (k) { return MONITORAMENTO.STATUS[k]; }),
    podeCriar: podeModulo_(ctx, 'MONITORAMENTO')
  };
}

/** Órgãos e projetos disponíveis para abrir um monitoramento (cabeçalho Órgão / Projetos). */
function acaoOpcoesMonitoramento_(ctx) {
  var ocupados = {};
  REPO.ler('Monitoramentos').forEach(function (m) { if (m.situacao === 'Ativo') ocupados[m.registroId] = m.id; });
  var projetos = REPO.ler('Registros').filter(function (r) { return r.situacao === 'Ativo' && podeOrgao_(ctx, r.valores.gestor); })
    .map(function (r) {
      return { id: r.id, orgao: normalizarOrgao_(r.valores.gestor), nome: descricaoRegistro_(r.valores), monitoramentoId: ocupados[r.id] || '' };
    }).sort(function (a, b) { return a.nome.localeCompare(b.nome); });
  var orgaos = {};
  projetos.forEach(function (p) { if (p.orgao) orgaos[p.orgao] = true; });
  return { orgaos: Object.keys(orgaos).sort(), projetos: projetos, etapas: MONITORAMENTO.ETAPAS, opcoes: MONITORAMENTO.OPCOES,
    status: MONITORAMENTO.STATUS, limiteTexto: MONITORAMENTO.LIMITE_TEXTO, podeCriar: podeModulo_(ctx, 'MONITORAMENTO') };
}

/** Responsável pela última alteração de cada etapa (lido da auditoria). */
function responsaveisPorEtapa_(id) {
  var mapa = {}, nomes = nomesDosUsuarios_();
  REPO.ler('Auditoria').forEach(function (l) {
    if (l.entidade !== 'Monitoramento' || l.entidadeId !== id || !l.novo) return;
    var quem = { nome: nomes[l.email] || l.nome || l.email, dataHora: l.dataHora, auditoria: l.id };
    Object.keys(l.novo.etapas || {}).forEach(function (c) { mapa[c] = quem; });
    Object.keys(l.novo.analises || {}).forEach(function (c) { mapa['analise_' + c] = quem; });
  });
  return mapa;
}

function acaoObterMonitoramento_(ctx, d) {
  var m = buscarMonitoramento_(d.id);
  if (!m || (m.situacao !== 'Ativo' && !ctx.admin)) throw erroUsuario_('Monitoramento não encontrado.');
  var reg = buscarRegistro_(m.registroId);
  if (!reg) throw erroUsuario_('O projeto deste monitoramento não foi encontrado.');
  var nomes = nomesDosUsuarios_();
  var et = m.etapas || etapasVazias_();
  et.fisica.marcos.forEach(function (x) {
    x.duracaoPrevista = duracaoDias_(x.previsaoInicio, x.previsaoFim);
    x.duracaoRealizada = duracaoDias_(x.inicioRealizado, x.fimRealizado);
  });
  return {
    id: m.id, situacao: m.situacao, status: m.status, registroId: m.registroId,
    projeto: { id: reg.id, nome: descricaoRegistro_(reg.valores), orgao: normalizarOrgao_(reg.valores.gestor),
      valorRepasse: exibirValor_({ chave: 'valor_repasse', tipo: 'moeda' }, reg.valores, PLAT.hoje()).texto,
      fimVigencia: exibirValor_({ chave: 'fim_vigencia', tipo: 'data' }, reg.valores, PLAT.hoje()).texto },
    etapas: et, analises: Object.assign(analisesVazias_(), m.analises || {}), resumo: resumoEtapas_(m),
    criadoEm: m.criadoEm, criadoPor: nomes[m.criadoPor] || m.criadoPor, atualizadoEm: m.atualizadoEm, atualizadoPor: nomes[m.atualizadoPor] || m.atualizadoPor,
    enviadoEm: m.enviadoEm || '', enviadoPor: m.enviadoPor ? (nomes[m.enviadoPor] || m.enviadoPor) : '',
    responsaveis: responsaveisPorEtapa_(m.id), permissoes: permissoesMonitoramento_(ctx, m, reg),
    opcoes: MONITORAMENTO.OPCOES, etapasDef: MONITORAMENTO.ETAPAS, limiteTexto: MONITORAMENTO.LIMITE_TEXTO
  };
}

/* ----------------------------------------------------------------------------- gravação */

function gravarMonitoramento_(m, ctx) {
  m.atualizadoEm = PLAT.agoraTexto();
  m.atualizadoPor = ctx.email;
  REPO.atualizar('Monitoramentos', m);
}

/** Abre o monitoramento de um projeto (um monitoramento ativo por projeto). */
function acaoCriarMonitoramento_(ctx, d) {
  exigirModulo_(ctx, 'MONITORAMENTO');
  return PLAT.travar(function () {
    var reg = buscarRegistro_(d.registroId);
    if (!reg || reg.situacao !== 'Ativo') throw erroUsuario_('Selecione um projeto ativo.');
    if (!podeOrgao_(ctx, reg.valores.gestor)) throw erroUsuario_('Você não tem permissão para o órgão ' + normalizarOrgao_(reg.valores.gestor) + '.');
    var existente = monitoramentoAtivoDoRegistro_(reg.id);
    if (existente) return { id: existente.id, existente: true };
    var agora = PLAT.agoraTexto();
    var m = { id: PLAT.uuid(), registroId: reg.id, situacao: 'Ativo', status: MONITORAMENTO.STATUS.ELABORACAO,
      etapas: etapasVazias_(), analises: analisesVazias_(), criadoEm: agora, criadoPor: ctx.email, atualizadoEm: agora, atualizadoPor: ctx.email,
      enviadoEm: '', enviadoPor: '' };
    REPO.inserir('Monitoramentos', m);
    registrarAuditoria_(ctx, { acao: 'MONITORAMENTO_CRIAR', entidade: 'Monitoramento', entidadeId: m.id,
      descricao: 'Monitoramento aberto para o projeto ' + descricaoRegistro_(reg.valores), anterior: null,
      novo: { situacao: 'Ativo', status: m.status } });
    return { id: m.id, existente: false };
  });
}

/**
 * Salva as etapas 1 a 3. d: { id, etapas: { reporte, fisica, financeira }, modo: 'rascunho' | 'enviar', confirmar }
 * Devolve { ok, status } ou { bloqueado, mensagens } ou { precisaConfirmar, mensagens }.
 */
function acaoSalvarMonitoramento_(ctx, d) {
  var modo = d.modo === 'enviar' ? 'enviar' : 'rascunho';
  return PLAT.travar(function () {
    var m = buscarMonitoramento_(d.id);
    if (!m || m.situacao !== 'Ativo') throw erroUsuario_('Monitoramento não encontrado ou excluído.');
    var reg = buscarRegistro_(m.registroId);
    var perm = permissoesMonitoramento_(ctx, m, reg);
    if (!perm.preencher) {
      if (!statusEditavel_(m.status)) throw erroUsuario_('Este monitoramento está "' + m.status + '" e não pode ser alterado agora.');
      throw erroUsuario_('Você não tem permissão para preencher este monitoramento (módulo "' + MODULOS.MONITORAMENTO + '" e órgão do projeto).');
    }
    var atuais = m.etapas || etapasVazias_();
    var novas = normalizarEtapas_(Object.assign({}, atuais, d.etapas || {}));
    var mensagens = validarMonitoramento_(novas, modo, reg);
    if (temErro_(mensagens)) return { bloqueado: true, mensagens: mensagens };
    if (mensagens.length && !d.confirmar) return { precisaConfirmar: true, mensagens: mensagens };
    var antes = {}, depois = {};
    ['reporte', 'fisica', 'financeira'].forEach(function (k) {
      if (!iguais_(atuais[k], novas[k])) { antes[k] = atuais[k]; depois[k] = novas[k]; }
    });
    var statusAntes = m.status;
    var statusDepois = modo === 'enviar' ? MONITORAMENTO.STATUS.ENVIADO : m.status;
    if (!Object.keys(depois).length && statusAntes === statusDepois) throw erroUsuario_('Nenhum valor foi alterado.');
    m.etapas = novas;
    m.status = statusDepois;
    if (modo === 'enviar') { m.enviadoEm = PLAT.agoraTexto(); m.enviadoPor = ctx.email; }
    gravarMonitoramento_(m, ctx);
    var ant = { etapas: antes }, nov = { etapas: depois };
    if (statusAntes !== statusDepois) { ant.status = statusAntes; nov.status = statusDepois; }
    registrarAuditoria_(ctx, { acao: modo === 'enviar' ? 'MONITORAMENTO_ENVIAR' : 'MONITORAMENTO_RASCUNHO', entidade: 'Monitoramento', entidadeId: m.id,
      descricao: (modo === 'enviar' ? 'Monitoramento enviado para análise' : 'Rascunho salvo') + ': ' + descricaoRegistro_(reg.valores) +
        (Object.keys(depois).length ? ' — ' + Object.keys(depois).map(nomeEtapa_).join(', ') : '') +
        (mensagens.length ? ' (com ' + mensagens.length + ' crítica(s) aceitas)' : ''),
      anterior: ant, novo: nov });
    return { ok: true, status: m.status };
  });
}

/**
 * Registra a análise. d: { id, analises: { reporte|fisica|financeira|ppa: { status, parecer, desempenho } } }
 * O status da Entrega PPA decide o monitoramento: Aprovado / Aprovado com ressalvas → "Aprovado";
 * Devolvido para ajustes → "Devolvido para ajustes"; Pendente ou vazio → continua "Enviado para análise".
 */
function acaoAnalisarMonitoramento_(ctx, d) {
  return PLAT.travar(function () {
    var m = buscarMonitoramento_(d.id);
    if (!m || m.situacao !== 'Ativo') throw erroUsuario_('Monitoramento não encontrado ou excluído.');
    var reg = buscarRegistro_(m.registroId);
    var perm = permissoesMonitoramento_(ctx, m, reg);
    if (!perm.analisar) {
      if (m.status !== MONITORAMENTO.STATUS.ENVIADO) throw erroUsuario_('A análise só é possível quando o monitoramento está "' + MONITORAMENTO.STATUS.ENVIADO + '".');
      throw erroUsuario_('Você não tem permissão para analisar este monitoramento (módulo "' + MODULOS.ANALISE + '").');
    }
    var atuais = Object.assign(analisesVazias_(), m.analises || {});
    var recebidas = normalizarAnalises_(d.analises);
    var novas = Object.assign({}, atuais, recebidas);
    var mensagens = validarAnalises_(recebidas, novas.ppa);
    if (temErro_(mensagens)) return { bloqueado: true, mensagens: mensagens };
    var antes = {}, depois = {};
    Object.keys(recebidas).forEach(function (k) { if (!iguais_(atuais[k], novas[k])) { antes[k] = atuais[k]; depois[k] = novas[k]; } });
    var decisao = novas.ppa.status;
    var statusDepois = decisao === 'Aprovado' || decisao === 'Aprovado com ressalvas' ? MONITORAMENTO.STATUS.APROVADO
      : decisao === 'Devolvido para ajustes' ? MONITORAMENTO.STATUS.DEVOLVIDO : m.status;
    if (!Object.keys(depois).length && statusDepois === m.status) throw erroUsuario_('Nenhum valor foi alterado.');
    var statusAntes = m.status;
    m.analises = novas;
    m.status = statusDepois;
    gravarMonitoramento_(m, ctx);
    var ant = { analises: antes }, nov = { analises: depois };
    if (statusAntes !== statusDepois) { ant.status = statusAntes; nov.status = statusDepois; }
    registrarAuditoria_(ctx, { acao: 'MONITORAMENTO_ANALISAR', entidade: 'Monitoramento', entidadeId: m.id,
      descricao: 'Análise registrada: ' + descricaoRegistro_(reg.valores) + (statusAntes !== statusDepois ? ' — situação: ' + statusAntes + ' → ' + statusDepois : ''),
      anterior: ant, novo: nov });
    return { ok: true, status: m.status };
  });
}

/** "Excluir": limpa os dados de uma etapa (1 a 3). d: { id, etapa, motivo } */
function acaoExcluirEtapaMonitoramento_(ctx, d) {
  var motivo = limpar_(d.motivo).slice(0, 500);
  if (motivo.length < 5) throw erroUsuario_('Informe o motivo da exclusão (ao menos 5 caracteres).');
  if (['reporte', 'fisica', 'financeira'].indexOf(d.etapa) === -1) throw erroUsuario_('A etapa Entrega PPA não tem dados de preenchimento para excluir.');
  return PLAT.travar(function () {
    var m = buscarMonitoramento_(d.id);
    if (!m || m.situacao !== 'Ativo') throw erroUsuario_('Monitoramento não encontrado ou excluído.');
    var reg = buscarRegistro_(m.registroId);
    if (!permissoesMonitoramento_(ctx, m, reg).preencher) throw erroUsuario_('Você não pode alterar este monitoramento agora.');
    var atual = (m.etapas || etapasVazias_())[d.etapa];
    var vazia = etapasVazias_()[d.etapa];
    if (iguais_(atual, vazia)) throw erroUsuario_('A etapa ' + nomeEtapa_(d.etapa) + ' já está vazia.');
    m.etapas[d.etapa] = vazia;
    gravarMonitoramento_(m, ctx);
    var ant = { etapas: {} }, nov = { etapas: {} };
    ant.etapas[d.etapa] = atual; nov.etapas[d.etapa] = vazia;
    registrarAuditoria_(ctx, { acao: 'MONITORAMENTO_EXCLUIR_ETAPA', entidade: 'Monitoramento', entidadeId: m.id,
      descricao: 'Dados da etapa ' + nomeEtapa_(d.etapa) + ' excluídos: ' + descricaoRegistro_(reg.valores) + ' — motivo: ' + motivo, anterior: ant, novo: nov });
    return { ok: true };
  });
}

/** "Excluir Tudo": exclusão lógica do monitoramento. d: { id, motivo } */
function acaoExcluirMonitoramento_(ctx, d) {
  var motivo = limpar_(d.motivo).slice(0, 500);
  if (motivo.length < 5) throw erroUsuario_('Informe o motivo da exclusão (ao menos 5 caracteres).');
  return PLAT.travar(function () {
    var m = buscarMonitoramento_(d.id);
    if (!m || m.situacao !== 'Ativo') throw erroUsuario_('Monitoramento não encontrado ou já excluído.');
    var reg = buscarRegistro_(m.registroId);
    if (!permissoesMonitoramento_(ctx, m, reg).excluir) {
      throw erroUsuario_(statusEditavel_(m.status) ? 'Você não tem permissão para excluir este monitoramento.'
        : 'Monitoramentos "' + m.status + '" só podem ser excluídos por um administrador.');
    }
    m.situacao = 'Excluído';
    gravarMonitoramento_(m, ctx);
    registrarAuditoria_(ctx, { acao: 'MONITORAMENTO_EXCLUIR', entidade: 'Monitoramento', entidadeId: m.id,
      descricao: 'Monitoramento excluído (todas as etapas): ' + descricaoRegistro_(reg.valores) + ' — motivo: ' + motivo,
      anterior: { situacao: 'Ativo' }, novo: { situacao: 'Excluído' } });
    return { ok: true };
  });
}

/* ----------------------------------------------------------------------------- reversão */

/** Plano de reversão para linhas da auditoria com entidade "Monitoramento" (usado em 05_Auditoria.gs). */
function planejarReversaoMonitoramento_(l, ctx) {
  var m = buscarMonitoramento_(l.entidadeId);
  if (!m) return { divergencias: ['monitoramento não encontrado'] };
  var novo = l.novo || {}, ant = l.anterior;
  var d = [];
  if ('situacao' in novo && m.situacao !== novo.situacao) d.push('situação hoje é "' + m.situacao + '" (esperado "' + novo.situacao + '")');
  if ('status' in novo && m.status !== novo.status) d.push('status hoje é "' + m.status + '" (esperado "' + novo.status + '")');
  Object.keys(novo.etapas || {}).forEach(function (k) {
    if (!iguais_((m.etapas || {})[k], novo.etapas[k])) d.push('a etapa ' + nomeEtapa_(k) + ' foi alterada depois desta ação');
  });
  Object.keys(novo.analises || {}).forEach(function (k) {
    if (!iguais_((m.analises || {})[k], novo.analises[k])) d.push('a análise da etapa ' + nomeEtapa_(k) + ' foi alterada depois desta ação');
  });
  var depois = ant ? ant : { situacao: 'Excluído' };   // abertura revertida = monitoramento excluído
  if (depois.situacao === 'Ativo' && m.situacao !== 'Ativo' && monitoramentoAtivoDoRegistro_(m.registroId)) {
    d.push('o projeto já tem outro monitoramento ativo');
  }
  return {
    divergencias: d, antes: novo, depois: depois,
    aplicar: function () {
      if (depois.situacao) m.situacao = depois.situacao;
      if (depois.status) m.status = depois.status;
      Object.keys(depois.etapas || {}).forEach(function (k) { m.etapas[k] = depois.etapas[k]; });
      Object.keys(depois.analises || {}).forEach(function (k) { m.analises[k] = depois.analises[k]; });
      gravarMonitoramento_(m, ctx);
    }
  };
}
