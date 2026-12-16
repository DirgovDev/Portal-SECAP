/**
 * Sistema de Monitoramento da Rede de Captação · 05_Auditoria.gs
 * Trilha de auditoria (somente acréscimo) e reversão de ações.
 *
 *  - Toda ação do sistema chama registrarAuditoria_ (login, criação, edição, exclusão, campos,
 *    usuários e perfis, uploads, importações, indicadores, reversões).
 *  - Nenhuma linha da auditoria é alterada ou apagada. Uma reversão gera uma NOVA linha
 *    (ação REVERSAO) que aponta para a linha revertida (coluna "Reverte").
 *  - Antes de reverter, o sistema confere se o estado atual ainda é o que a ação deixou
 *    (controle por valor). Se houve alteração posterior, a reversão é recusada com explicação:
 *    reverta antes as ações mais recentes.
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

/** Grava uma linha na auditoria e devolve o seu identificador. */
function registrarAuditoria_(ator, e) {
  return PLAT.travar(function () {
    var n = REPO.contar('Auditoria') + 1;
    var id = 'AUD-' + ('000000' + n).slice(-6);
    REPO.inserir('Auditoria', {
      id: id,
      dataHora: PLAT.agoraTexto(),
      email: ator.email || '',
      nome: ator.nome || '',
      acao: e.acao,
      entidade: e.entidade || '',
      entidadeId: e.entidadeId === undefined ? '' : String(e.entidadeId),
      descricao: e.descricao || '',
      anterior: e.anterior === undefined ? null : e.anterior,
      novo: e.novo === undefined ? null : e.novo,
      lote: e.lote || '',
      reverte: e.reverte || ''
    });
    return id;
  });
}

/** Mapa id da linha revertida → linha de reversão. */
function mapaReversoes_(linhas) {
  var mapa = {};
  linhas.forEach(function (l) { if (l.acao === 'REVERSAO' && l.reverte) mapa[l.reverte] = l; });
  return mapa;
}

/** Lista a auditoria (somente administradores), com filtros e situação de reversão. */
function acaoListarAuditoria_(ctx, f) {
  exigirAdmin_(ctx);
  f = f || {};
  var linhas = REPO.ler('Auditoria');
  var rev = mapaReversoes_(linhas);
  var texto = chaveNorm_(f.texto);
  var lista = linhas.filter(function (l) {
    if (f.de && l.dataHora.slice(0, 10) < f.de) return false;
    if (f.ate && l.dataHora.slice(0, 10) > f.ate) return false;
    if (f.usuario && l.email !== f.usuario) return false;
    if (f.acao && l.acao !== f.acao) return false;
    if (f.entidade && l.entidade !== f.entidade) return false;
    if (f.entidadeId && l.entidadeId !== f.entidadeId) return false;
    if (texto && chaveNorm_([l.descricao, l.entidadeId, l.nome, l.email, l.id].join(' ')).indexOf(texto) === -1) return false;
    return true;
  }).map(function (l) {
    var r = rev[l.id];
    var def = ACOES[l.acao] || { rotulo: l.acao, reversivel: false };
    return Object.assign({}, l, {
      acaoRotulo: def.rotulo,
      reversivel: def.reversivel && !r,
      revertidaPor: r ? { id: r.id, dataHora: r.dataHora, nome: r.nome, email: r.email } : null
    });
  });
  lista.reverse(); // mais recentes primeiro
  var usuarios = {};
  linhas.forEach(function (l) { if (l.email) usuarios[l.email] = l.nome || l.email; });
  return {
    linhas: lista.slice(0, Number(f.limite) || 500), total: lista.length,
    acoes: Object.keys(ACOES).map(function (k) { return { codigo: k, rotulo: ACOES[k].rotulo }; }),
    usuarios: Object.keys(usuarios).sort().map(function (e) { return { email: e, nome: usuarios[e] }; }),
    entidades: ['Registro', 'Monitoramento', 'Campo', 'Usuário', 'Configurações', 'Importação', 'Indicador', 'Sessão', 'Modelo']
  };
}

/* ----------------------------------------------------------------------------- reversão */

function iguais_(a, b) {
  return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
}

/** Confere se cada chave de "esperado" tem o mesmo valor em "atual". Devolve lista de divergências. */
function divergencias_(atual, esperado) {
  var d = [];
  Object.keys(esperado || {}).forEach(function (k) {
    if (k === 'valores') {
      Object.keys(esperado.valores || {}).forEach(function (c) {
        if (limpar_(atual.valores[c]) !== limpar_(esperado.valores[c])) {
          d.push('campo "' + rotuloDoCampo_(c) + '" hoje vale "' + limpar_(atual.valores[c]) + '" (esperado "' + limpar_(esperado.valores[c]) + '")');
        }
      });
    } else if (!iguais_(atual[k], esperado[k])) {
      d.push(k + ' hoje vale "' + JSON.stringify(atual[k]) + '" (esperado "' + JSON.stringify(esperado[k]) + '")');
    }
  });
  return d;
}

/**
 * Reverte uma ação. Gera uma nova linha REVERSAO; o histórico nunca é apagado.
 * dados: { id, motivo }
 */
function acaoReverter_(ctx, dados) {
  exigirAdmin_(ctx);
  var motivo = limpar_(dados.motivo).slice(0, 500);
  if (motivo.length < 5) throw erroUsuario_('Informe o motivo da reversão (ao menos 5 caracteres).');
  return PLAT.travar(function () {
    var linhas = REPO.ler('Auditoria');
    var alvo = linhas.filter(function (l) { return l.id === dados.id; })[0];
    if (!alvo) throw erroUsuario_('Registro de auditoria não encontrado.');
    var def = ACOES[alvo.acao];
    if (!def || !def.reversivel) throw erroUsuario_('A ação "' + (def ? def.rotulo : alvo.acao) + '" não é reversível.');
    var rev = mapaReversoes_(linhas);
    if (rev[alvo.id]) throw erroUsuario_('Esta ação já foi revertida em ' + rev[alvo.id].dataHora + ' (' + rev[alvo.id].id + ').');

    if (alvo.acao === 'IMPORTACAO') return reverterImportacao_(ctx, alvo, linhas, rev, motivo);
    var plano = planejarReversao_(alvo, ctx);
    if (plano.divergencias.length) {
      throw erroUsuario_('Não é possível reverter ' + alvo.id + ': o dado foi alterado depois desta ação — ' +
        plano.divergencias.join('; ') + '. Reverta antes as ações mais recentes sobre o mesmo item.');
    }
    plano.aplicar();
    var idRev = registrarAuditoria_(ctx, {
      acao: 'REVERSAO', entidade: alvo.entidade, entidadeId: alvo.entidadeId, reverte: alvo.id,
      descricao: 'Reversão de ' + alvo.id + ' (' + def.rotulo + ') — motivo: ' + motivo,
      anterior: plano.antes, novo: plano.depois
    });
    return { id: idRev };
  });
}

/** Reverte todos os registros de um lote de importação (tudo ou nada). */
function reverterImportacao_(ctx, alvo, linhas, rev, motivo) {
  var filhos = linhas.filter(function (l) { return l.lote === alvo.entidadeId && l.acao === 'REGISTRO_IMPORTAR' && !rev[l.id]; });
  var planos = filhos.map(function (l) { return { linha: l, plano: planejarReversao_(l, ctx) }; });
  var problemas = planos.filter(function (p) { return p.plano.divergencias.length; });
  if (problemas.length) {
    throw erroUsuario_('Não é possível reverter a importação ' + alvo.entidadeId + ': ' + problemas.length +
      ' registro(s) foram alterados depois dela (' + problemas.map(function (p) { return p.linha.id; }).join(', ') +
      '). Reverta antes essas alterações ou reverta os registros individualmente.');
  }
  // Reverte na ordem inversa da importação.
  planos.reverse().forEach(function (p) {
    p.plano.aplicar();
    registrarAuditoria_(ctx, {
      acao: 'REVERSAO', entidade: p.linha.entidade, entidadeId: p.linha.entidadeId, reverte: p.linha.id, lote: alvo.entidadeId,
      descricao: 'Reversão de ' + p.linha.id + ' (parte da reversão da importação ' + alvo.entidadeId + ') — motivo: ' + motivo,
      anterior: p.plano.antes, novo: p.plano.depois
    });
  });
  var idRev = registrarAuditoria_(ctx, {
    acao: 'REVERSAO', entidade: 'Importação', entidadeId: alvo.entidadeId, reverte: alvo.id,
    descricao: 'Reversão da importação ' + alvo.entidadeId + ' (' + planos.length + ' registro(s)) — motivo: ' + motivo,
    anterior: alvo.novo, novo: { revertidos: filhos.map(function (l) { return l.id; }) }
  });
  return { id: idRev };
}

/**
 * Monta o plano de reversão de uma linha: { divergencias, antes, depois, aplicar() }.
 * Cada tipo de entidade sabe ler o seu estado atual e reaplicar o estado anterior.
 */
function planejarReversao_(l, ctx) {
  var ant = l.anterior, novo = l.novo || {};
  if (l.entidade === 'Registro') {
    var reg = buscarRegistro_(l.entidadeId);
    if (!reg) return { divergencias: ['registro não encontrado'] };
    var atual = { situacao: reg.situacao, valores: reg.valores };
    var depois = ant ? ant : { situacao: 'Excluído' };       // criação revertida = registro excluído
    return {
      divergencias: divergencias_(atual, novo),
      antes: novo, depois: depois,
      aplicar: function () { aplicarEstadoRegistro_(reg, depois, ctx); }
    };
  }
  if (l.entidade === 'Campo') {
    var campo = buscarCampo_(l.entidadeId);
    if (!campo) return { divergencias: ['campo não encontrado'] };
    var depoisC = ant ? ant : { ativo: false };
    var d = divergencias_(campo, novo);
    if (depoisC.rotulo && depoisC.rotulo !== campo.rotulo && rotuloEmUso_(depoisC.rotulo, campo.chave)) {
      d.push('o nome "' + depoisC.rotulo + '" está em uso por outro campo');
    }
    return { divergencias: d, antes: novo, depois: depoisC, aplicar: function () { aplicarEstadoCampo_(campo, depoisC); } };
  }
  if (l.entidade === 'Usuário') {
    var u = buscarUsuario_(l.entidadeId);
    if (!u) return { divergencias: ['usuário não encontrado'] };
    var atualU = { situacao: normalizarSituacao_(u.situacao), perfil: estadoPerfil_(u.email) };
    var esperado = {};
    if ('situacao' in novo) esperado.situacao = novo.situacao;
    if ('perfil' in novo) esperado.perfil = novo.perfil;
    if (l.acao === 'PERFIL_ALTERAR') esperado = { perfil: novo };
    var depoisU = l.acao === 'PERFIL_ALTERAR' ? { perfil: ant } : Object.assign({}, ant || {});
    if ('situacao' in esperado && (depoisU.situacao === null || depoisU.situacao === undefined)) depoisU.situacao = SITUACAO.RECUSADO;
    var dU = divergencias_(atualU, esperado);
    if (depoisU.situacao === SITUACAO.RECUSADO && ehAdmin_(u.email) && !(depoisU.perfil && depoisU.perfil.perfil !== PERFIS.ADMIN)) {
      dU.push('o usuário é administrador (retire o perfil antes de bloquear)');
    }
    if (depoisU.perfil && depoisU.perfil.perfil !== PERFIS.ADMIN && u.email === APP.EMAIL_PROPRIETARIO) {
      dU.push('a conta proprietária é sempre administradora');
    }
    return {
      divergencias: dU, antes: esperado, depois: depoisU,
      aplicar: function () {
        if (depoisU.perfil) aplicarPerfil_(u.email, depoisU.perfil);
        if (depoisU.situacao) { u.situacao = depoisU.situacao; REPO.atualizar('Usuarios', u); }
      }
    };
  }
  if (l.entidade === 'Configurações') {
    var cfg = REPO.lerConfig();
    var atualL = { lista: (cfg.acessoPermitido || []).slice() };
    return {
      divergencias: divergencias_(atualL, novo), antes: novo, depois: ant,
      aplicar: function () { REPO.gravarConfig({ administradores: cfg.administradores || [], acessoPermitido: ant.lista || [] }); }
    };
  }
  if (l.entidade === 'Monitoramento') return planejarReversaoMonitoramento_(l, ctx);
  if (l.entidade === 'Indicador') {
    var res = REPO.ler('Resultados').filter(function (r) { return r.ciclo === l.entidadeId; })[0] || null;
    var dI = iguais_(semMeta_(res), semMeta_(novo)) ? [] : ['o resultado do ciclo ' + l.entidadeId + ' foi alterado depois desta ação'];
    return {
      divergencias: dI, antes: novo, depois: ant,
      aplicar: function () {
        if (!ant) REPO.remover('Resultados', l.entidadeId);
        else if (res) REPO.atualizar('Resultados', ant);
        else REPO.inserir('Resultados', ant);
      }
    };
  }
  return { divergencias: ['tipo de entidade sem reversão definida'] };
}

function semMeta_(r) {
  if (!r) return null;
  return { ciclo: r.ciclo, R: r.R, M: r.M, G: r.G, IGCR: r.IGCR };
}

/**
 * Responsável pela última atualização de cada campo de um registro, lido da própria auditoria
 * (garante consistência entre a tela e a trilha).
 */
function responsaveisPorCampo_(registroId, linhas) {
  linhas = linhas || REPO.ler('Auditoria');
  var mapa = {};
  linhas.forEach(function (l) {
    if (l.entidade !== 'Registro' || l.entidadeId !== registroId || !l.novo || !l.novo.valores) return;
    Object.keys(l.novo.valores).forEach(function (c) {
      mapa[c] = { email: l.email, nome: l.nome, dataHora: l.dataHora, auditoria: l.id, acao: (ACOES[l.acao] || {}).rotulo || l.acao };
    });
  });
  return mapa;
}
