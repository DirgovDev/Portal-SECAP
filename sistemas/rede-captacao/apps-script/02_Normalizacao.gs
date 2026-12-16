/**
 * Sistema de Monitoramento da Rede de Captação · 02_Normalizacao.gs
 * Leitura tolerante dos dados: datas, valores em R$, macroetapa, órgão e textos.
 * Regra geral: o DADO ORIGINAL é sempre preservado; a normalização serve para
 * exibir, filtrar, calcular e criticar, nunca para sobrescrever o que foi digitado.
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

/** Erro de negócio com mensagem para o usuário. */
function erroUsuario_(mensagem, codigo) {
  var e = new Error(mensagem);
  e.usuario = true;
  if (codigo) e.codigo = codigo;
  return e;
}

function texto_(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

/** Texto para exibição: sem espaços nas pontas e sem espaços repetidos. */
function limpar_(v) {
  return texto_(v).replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

function vazio_(v) {
  return limpar_(v) === '';
}

/** Remove acentos e padroniza para comparação. */
function chaveNorm_(v) {
  return limpar_(v).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').toLowerCase();
}

/** Compara cabeçalhos ignorando maiúsculas, acentos e espaços. */
function mesmoCabecalho_(a, b) {
  return chaveNorm_(a).replace(/\s/g, '') === chaveNorm_(b).replace(/\s/g, '');
}

function doisDigitos_(n) {
  return (n < 10 ? '0' : '') + n;
}

function dataValida_(a, m, d) {
  if (a < 1900 || a > 2100 || m < 1 || m > 12 || d < 1) return false;
  var dias = [31, (a % 4 === 0 && (a % 100 !== 0 || a % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= dias[m - 1];
}

/**
 * Interpreta uma data em formatos variados.
 * Aceita: dd/mm/aaaa, d/m/aa, dd-mm-aaaa, aaaa-mm-dd, número de série de planilha
 * e objetos Date. Barras repetidas ("12/12//2025") são corrigidas com alerta.
 * Devolve { vazio, ok, iso, exibicao, ajustado, motivo }.
 */
function lerData_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return dataOk_(v.getFullYear(), v.getMonth() + 1, v.getDate(), false);
  }
  var t = limpar_(v);
  if (!t) return { vazio: true, ok: false };
  var m;
  if (/^\d{4,5}(\.\d+)?$/.test(t)) {               // número de série (dias desde 30/12/1899)
    var serie = Math.floor(Number(t));
    if (serie > 20000 && serie < 80000) {
      var dt = new Date(Date.UTC(1899, 11, 30) + serie * 86400000);
      return dataOk_(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), true, 'número de série de planilha convertido');
    }
  }
  if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) {
    return dataOk_(+m[1], +m[2], +m[3], false);
  }
  var limpo = t.replace(/[.\-]/g, '/').replace(/\/{2,}/g, '/');
  if ((m = limpo.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) {
    var ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    var ajustado = limpo !== t || m[3].length === 2 || m[1].length === 1 || m[2].length === 1;
    var r = dataOk_(ano, +m[2], +m[1], ajustado, ajustado ? 'formato corrigido de "' + t + '"' : '');
    if (r.ok) return r;
    return { vazio: false, ok: false, motivo: 'data inexistente: "' + t + '"' };
  }
  return { vazio: false, ok: false, motivo: 'data em formato não reconhecido: "' + t + '"' };
}

function dataOk_(a, m, d, ajustado, motivo) {
  if (!dataValida_(a, m, d)) return { vazio: false, ok: false, motivo: 'data inexistente' };
  return {
    vazio: false, ok: true, ajustado: !!ajustado, motivo: motivo || '',
    iso: a + '-' + doisDigitos_(m) + '-' + doisDigitos_(d),
    exibicao: doisDigitos_(d) + '/' + doisDigitos_(m) + '/' + a
  };
}

/**
 * Interpreta valores em R$: "R$ 1.234,56", "R$ 9 668 067,37", "R$32.427.548,10",
 * "1234.56", números. Textos como "Sem contrapartida" ou "N/A" não são valores:
 * devolvem ok=false e o texto é mantido.
 * Devolve { vazio, ok, valor, ajustado, motivo }.
 */
function lerMoeda_(v) {
  if (typeof v === 'number' && isFinite(v)) return { vazio: false, ok: true, valor: v, ajustado: false };
  var t = limpar_(v);
  if (!t) return { vazio: true, ok: false };
  var s = t.replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!/^-?[\d.,]+$/.test(s)) return { vazio: false, ok: false, motivo: 'valor não numérico: "' + t + '"' };
  var n;
  if (s.indexOf(',') !== -1) {
    n = Number(s.replace(/\./g, '').replace(',', '.'));      // padrão brasileiro
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    n = Number(s.replace(/\./g, ''));                       // 1.500.000 (milhar com ponto)
  } else {
    n = Number(s);                                          // 466071.33
  }
  if (!isFinite(n)) return { vazio: false, ok: false, motivo: 'valor não reconhecido: "' + t + '"' };
  var padrao = /^R\$ ?-?\d{1,3}(\.\d{3})*,\d{2}$/.test(t);
  return { vazio: false, ok: true, valor: Math.round(n * 100) / 100, ajustado: !padrao && typeof v !== 'number' };
}

function formatarMoeda_(n) {
  var neg = n < 0;
  var partes = Math.abs(n).toFixed(2).split('.');
  var inteiro = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + 'R$ ' + inteiro + ',' + partes[1];
}

function lerInteiro_(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? { ok: true, valor: v } : { ok: false, motivo: 'não é inteiro' };
  var t = limpar_(v);
  if (!t) return { vazio: true, ok: false };
  if (/^-?\d+(\.0+)?$/.test(t)) return { ok: true, valor: parseInt(t, 10) };
  return { ok: false, motivo: 'não é um número inteiro: "' + t + '"' };
}

/** "03- Contratação", "01 - Planejamento", "3", "contratação" → "03 – Contratação". */
function normalizarMacroetapa_(v) {
  var t = limpar_(v);
  if (!t) return '';
  var m = t.match(/^(\d{1,2})\s*[-–—.)]?\s*(.*)$/);
  if (m) {
    var cod = doisDigitos_(Number(m[1]));
    var achada = MACROETAPAS.filter(function (x) { return x.slice(0, 2) === cod; })[0];
    if (achada && (!m[2] || chaveNorm_(achada.slice(5)) === chaveNorm_(m[2]))) return achada;
    return null;
  }
  var porNome = MACROETAPAS.filter(function (x) { return chaveNorm_(x.slice(5)) === chaveNorm_(t); })[0];
  return porNome || null;
}

/** Órgão = GESTOR DO CONTRATO em maiúsculas, sem espaços sobrando ("SECULT " → "SECULT"). */
function normalizarOrgao_(v) {
  return limpar_(v).toUpperCase();
}

/** Procura um valor em uma lista ignorando maiúsculas, acentos e espaços. */
function valorDaLista_(v, opcoes) {
  var k = chaveNorm_(v);
  for (var i = 0; i < (opcoes || []).length; i++) if (chaveNorm_(opcoes[i]) === k) return opcoes[i];
  return null;
}

function lerSimNao_(v) {
  var k = chaveNorm_(v);
  if (!k) return { vazio: true, ok: false };
  if (k === 'sim' || k === 's') return { ok: true, valor: 'Sim' };
  if (k === 'nao' || k === 'n') return { ok: true, valor: 'Não' };
  return { ok: false, motivo: 'esperado Sim ou Não: "' + limpar_(v) + '"' };
}

/** Converte qualquer valor recebido (planilha, formulário) em texto a ser gravado. */
function valorParaGravar_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return lerData_(v).exibicao || '';
  if (typeof v === 'number') return String(v);
  return String(v);
}

/** Cálculo do campo RISCO (mesma fórmula da planilha). */
function calcularRiscoVigencia_(valores, hoje) {
  if (vazio_(valores.instrumento)) return '';
  var d = lerData_(valores.fim_vigencia);
  if (!d.ok) return 'Sem Data';
  var p = d.iso.split('-');
  var fim = Date.UTC(+p[0], +p[1] - 1, +p[2]);
  var h = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return (fim - h) / 86400000 < APP.DIAS_RISCO ? 'Em Risco' : 'No Prazo';
}

/** Valor efetivo de um campo (aplica cálculo nos campos calculados). */
function valorEfetivo_(campo, valores, hoje) {
  if (campo.tipo === 'calculado' && campo.formula === 'risco_vigencia') return calcularRiscoVigencia_(valores, hoje);
  return texto_(valores[campo.chave]);
}

/**
 * Valor para exibição de um campo. Devolve { texto, original, aviso }:
 *  texto = forma normalizada; original = dado gravado (quando difere); aviso = observação.
 */
function exibirValor_(campo, valores, hoje) {
  var bruto = valorEfetivo_(campo, valores, hoje);
  var original = texto_(valores[campo.chave]);
  var r = { texto: limpar_(bruto), original: '', aviso: '' };
  if (campo.tipo === 'calculado') {
    if (limpar_(original) && chaveNorm_(original) !== chaveNorm_(bruto)) {
      r.original = original;
      r.aviso = 'calculado pelo sistema a partir do fim da vigência';
    }
    return r;
  }
  if (!r.texto) return r;
  if (campo.tipo === 'data') {
    var d = lerData_(bruto);
    if (d.ok) { r.texto = d.exibicao; if (d.ajustado) { r.original = original; r.aviso = d.motivo; } }
    else { r.aviso = 'data não reconhecida (mantido o texto original)'; }
  } else if (campo.tipo === 'moeda') {
    var m = lerMoeda_(bruto);
    if (m.ok) { r.texto = formatarMoeda_(m.valor); if (limpar_(original) !== r.texto) r.original = original; }
    else { r.aviso = 'não é um valor numérico (mantido o texto original)'; }
  } else if (campo.chave === 'macroetapa' || campo.tipo === 'lista_controlada') {
    var me = campo.chave === 'macroetapa' ? normalizarMacroetapa_(bruto) : valorDaLista_(bruto, campo.opcoes);
    if (me) { r.texto = me; if (me !== limpar_(original)) r.original = original; }
    else r.aviso = 'valor fora da lista controlada';
  } else if (campo.tipo === 'lista_sugerida') {
    var ls = valorDaLista_(bruto, campo.opcoes);
    if (ls) { r.texto = ls; if (ls !== limpar_(original)) r.original = original; }
  } else if (campo.tipo === 'simnao') {
    var sn = lerSimNao_(bruto);
    if (sn.ok) r.texto = sn.valor;
  } else if (campo.chave === 'gestor') {
    r.texto = normalizarOrgao_(bruto);
    if (r.texto !== original) r.original = original;
  }
  return r;
}
