/**
 * Sistema de Monitoramento da Rede de Captação · 08_Indicadores.gs
 * Relatórios: indicadores da aba "Resultado Medicao" (metas por ciclo, resultados e apuração com a base atual).
 *
 * Regras de cálculo (conferidas nas fórmulas da planilha):
 *  M (Monitoramento)     = instrumentos com "Sim" na coluna de monitoramento ÷ total de instrumentos
 *                          (planilha: COUNTIF(...;"Sim") ÷ total → out/26 = 23/38 = 0,6052631579).
 *  G (Gestão Preventiva) = instrumentos "Em Risco" com GESTÃO DE RISCO preenchida ÷ instrumentos "Em Risco".
 *                          (premissa: na planilha o valor de out/26, 0,8, veio de uma contagem digitada.)
 *  R (Rede de Captação)  = informado (a planilha não traz fórmula: 0,55 foi digitado).
 *  IGCR                  = (R + M + G) ÷ 3  (planilha: =(B10+B11+B12)/3 → 0,651754386).
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

function registrosAtivos_() {
  return REPO.ler('Registros').filter(function (r) { return r.situacao === 'Ativo'; });
}

/** Apuração automática de M e G a partir da base atual. */
function apurarIndicadores_() {
  var hoje = PLAT.hoje();
  var regs = registrosAtivos_();
  var sim = regs.filter(function (r) { var s = lerSimNao_(r.valores.monitoramento); return s.ok && s.valor === 'Sim'; }).length;
  var emRisco = regs.filter(function (r) { return calcularRiscoVigencia_(r.valores, hoje) === 'Em Risco'; });
  var comGestao = emRisco.filter(function (r) { return !vazio_(r.valores.gestao_risco); }).length;
  return {
    M: { num: sim, den: regs.length, valor: regs.length ? sim / regs.length : null },
    G: { num: comGestao, den: emRisco.length, valor: emRisco.length ? comGestao / emRisco.length : null },
    data: PLAT.agoraTexto()
  };
}

function acaoIndicadores_(ctx) {
  var metas = {};
  REPO.ler('Metas').forEach(function (m) { metas[m.codigo] = m.valores; });
  var resultados = REPO.ler('Resultados');
  var nomes = nomesDosUsuarios_();
  resultados.forEach(function (r) { r.registradoPorNome = nomes[r.registradoPor] || r.registradoPor; });
  return {
    ciclos: INDICADORES.CICLOS, componentes: INDICADORES.COMPONENTES, metas: metas, resultados: resultados,
    apuracao: apurarIndicadores_(), podeRegistrar: podeModulo_(ctx, 'INDICADORES')
  };
}

function lerPercentual_(v, nome) {
  var n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  if (!isFinite(n) || n < 0 || n > 1) throw erroUsuario_('Valor de ' + nome + ' inválido (use de 0 a 100%).');
  return n;
}

/** Registra (ou substitui) o resultado de um ciclo. d: { ciclo, R, M, G } com valores de 0 a 1. */
function acaoRegistrarResultado_(ctx, d) {
  exigirModulo_(ctx, 'INDICADORES');
  if (INDICADORES.CICLOS.indexOf(d.ciclo) === -1) throw erroUsuario_('Ciclo inválido.');
  var R = lerPercentual_(d.R, 'R'), M = lerPercentual_(d.M, 'M'), G = lerPercentual_(d.G, 'G');
  return PLAT.travar(function () {
    var atual = REPO.ler('Resultados').filter(function (r) { return r.ciclo === d.ciclo; })[0] || null;
    var ap = apurarIndicadores_();
    var novo = { ciclo: d.ciclo, R: R, M: M, G: G, IGCR: (R + M + G) / 3, registradoEm: PLAT.agoraTexto(), registradoPor: ctx.email,
      memoria: 'M apurado: ' + ap.M.num + '/' + ap.M.den + '; G apurado: ' + ap.G.num + '/' + ap.G.den + '; R informado' };
    if (atual && iguais_(semMeta_(atual), semMeta_(novo))) throw erroUsuario_('Os valores são iguais aos já registrados.');
    if (atual) REPO.atualizar('Resultados', novo); else REPO.inserir('Resultados', novo);
    registrarAuditoria_(ctx, { acao: 'INDICADOR_RESULTADO', entidade: 'Indicador', entidadeId: d.ciclo,
      descricao: 'Resultado do ciclo ' + d.ciclo + ': R ' + pct_(R) + ', M ' + pct_(M) + ', G ' + pct_(G) + ', IGCR ' + pct_(novo.IGCR),
      anterior: atual, novo: novo });
    return acaoIndicadores_(ctx);
  });
}

function pct_(v) {
  return v === null || v === undefined ? '—' : (Math.round(v * 1000) / 10).toString().replace('.', ',') + '%';
}
