/**
 * Sistema de Monitoramento da Rede de Captação · 03_Validacao.gs
 * Validação crítica de valores, usada tanto no formulário de edição quanto no upload.
 *   nivel "erro"   → bloqueia (o registro não pode ser gravado/importado);
 *   nivel "alerta" → registro criticado: pode ser gravado se o usuário confirmar.
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

function msg_(nivel, campo, mensagem) {
  return { nivel: nivel, campo: campo ? campo.rotulo : '', chave: campo ? campo.chave : '', mensagem: mensagem };
}

/**
 * Valida os valores de um registro.
 * campos: campos ATIVOS; valores: { chave: valor } completos (após mesclar com o existente);
 * alterados: lista de chaves enviadas (só elas recebem crítica de formato; obrigatórios valem sempre).
 */
function validarValores_(campos, valores, alterados) {
  var lista = [];
  var verificar = function (c) { return !alterados || alterados.indexOf(c.chave) !== -1; };
  campos.forEach(function (c) {
    if (c.tipo === 'calculado') return;
    var v = valores[c.chave];
    var t = limpar_(v);
    if (c.obrigatorio && !t) { lista.push(msg_('erro', c, 'campo obrigatório vazio')); return; }
    if (!t || !verificar(c)) return;
    if (t.length > 5000) lista.push(msg_('erro', c, 'texto com mais de 5.000 caracteres'));
    switch (c.tipo) {
      case 'inteiro':
        var i = lerInteiro_(v);
        if (!i.ok) lista.push(msg_('erro', c, 'tipo inválido — ' + i.motivo));
        break;
      case 'data':
        var d = lerData_(v);
        if (!d.ok) lista.push(msg_('alerta', c, (d.motivo || 'data não reconhecida') + '; o texto será mantido como está'));
        else if (d.ajustado) lista.push(msg_('alerta', c, 'data interpretada como ' + d.exibicao + ' (' + d.motivo + ')'));
        break;
      case 'moeda':
        var m = lerMoeda_(v);
        if (!m.ok) lista.push(msg_('alerta', c, (m.motivo || 'valor não reconhecido') + '; o texto será mantido e o campo não entra em somas'));
        else if (m.ajustado) lista.push(msg_('alerta', c, 'valor interpretado como ' + formatarMoeda_(m.valor) + ' (formato fora do padrão "R$ 0.000,00")'));
        break;
      case 'simnao':
        var s = lerSimNao_(v);
        if (!s.ok) lista.push(msg_('alerta', c, s.motivo));
        break;
      case 'lista_controlada':
        var ok = c.chave === 'macroetapa' ? normalizarMacroetapa_(v) : valorDaLista_(v, c.opcoes);
        if (!ok) lista.push(msg_('erro', c, 'valor "' + t + '" fora da lista controlada (' + (c.opcoes || []).join('; ') + ')'));
        else if (ok !== t) lista.push(msg_('alerta', c, 'valor "' + t + '" será lido como "' + ok + '"'));
        break;
      case 'lista_sugerida':
        if (!valorDaLista_(v, c.opcoes)) lista.push(msg_('alerta', c, 'valor "' + t + '" fora da lista usual (' + (c.opcoes || []).join('; ') + ')'));
        break;
    }
  });
  // Coerência entre campos (apenas quando os campos existem e estão ativos).
  var tem = function (k) { return campos.some(function (c) { return c.chave === k; }); };
  var mexeu = function (ks) { return !alterados || ks.some(function (k) { return alterados.indexOf(k) !== -1; }); };
  if (tem('inicio_vigencia') && tem('fim_vigencia') && mexeu(['inicio_vigencia', 'fim_vigencia'])) {
    var ini = lerData_(valores.inicio_vigencia), fim = lerData_(valores.fim_vigencia);
    if (ini.ok && fim.ok && fim.iso < ini.iso) {
      lista.push(msg_('alerta', campos.filter(function (c) { return c.chave === 'fim_vigencia'; })[0],
        'fim da vigência (' + fim.exibicao + ') anterior ao início (' + ini.exibicao + ')'));
    }
  }
  if (tem('valor_global') && tem('valor_repasse') && mexeu(['valor_global', 'valor_repasse', 'contrapartida'])) {
    var g = lerMoeda_(valores.valor_global), r = lerMoeda_(valores.valor_repasse), cp = lerMoeda_(valores.contrapartida);
    var cg = campos.filter(function (c) { return c.chave === 'valor_global'; })[0];
    if (g.ok && r.ok && r.valor > g.valor + 0.005) {
      lista.push(msg_('alerta', cg, 'valor do repasse (' + formatarMoeda_(r.valor) + ') maior que o valor global (' + formatarMoeda_(g.valor) + ')'));
    } else if (g.ok && r.ok && cp.ok && Math.abs(r.valor + cp.valor - g.valor) > 0.05) {
      lista.push(msg_('alerta', cg, 'repasse + contrapartida (' + formatarMoeda_(r.valor + cp.valor) + ') diferente do valor global (' + formatarMoeda_(g.valor) + ')'));
    }
  }
  return lista;
}

function temErro_(lista) {
  return lista.some(function (m) { return m.nivel === 'erro'; });
}
