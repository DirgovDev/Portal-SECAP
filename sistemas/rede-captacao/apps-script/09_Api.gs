/**
 * Sistema de Monitoramento da Rede de Captação · 09_Api.gs
 * Ponto único de entrada da interface: api(token, acao, dados) e apiPublica(acao, dados).
 * Também contém a carga inicial da base (campos padrão, registros da aba Nov.26,
 * metas e resultado de out/26), comum ao protótipo e ao Apps Script.
 * Sem serviços do Apps Script (código compartilhado com o protótipo).
 */

/** Ações que exigem sessão (v2.0.0: inclui o Monitoramento). */
var ROTAS_ = {
  iniciar: function (ctx) {
    return {
      usuario: { email: ctx.email, nome: ctx.nome, perfil: ctx.perfil, admin: ctx.admin, modulos: ctx.modulos, orgaos: ctx.orgaos,
        temSenha: !!credencialDe_(ctx.email), via: ctx.via },
      trocarSenha: ctx.trocarSenha,
      pendentes: ctx.admin ? contarPendentes_() : 0,
      modulos: MODULOS, app: { nome: APP.NOME, versao: APP.VERSAO }
    };
  },
  sair: acaoSair_,
  trocarSenha: acaoTrocarSenha_,
  listarRegistros: acaoListarRegistros_,
  obterRegistro: acaoObterRegistro_,
  salvarRegistro: acaoSalvarRegistro_,
  excluirRegistro: acaoExcluirRegistro_,
  listarCampos: acaoListarCampos_,
  salvarCampo: acaoSalvarCampo_,
  alterarAtivoCampo: acaoAlterarAtivoCampo_,
  listarUsuarios: acaoListarUsuarios_,
  criarUsuario: acaoCriarUsuario_,
  alterarSituacao: acaoAlterarSituacao_,
  definirPerfil: acaoDefinirPerfil_,
  enviarCodigoAcesso: acaoEnviarCodigoAcesso_,
  contarPendentes: function (ctx) { exigirAdmin_(ctx); return { pendentes: contarPendentes_() }; },
  alterarAcessoPermitido: acaoAlterarAcessoPermitido_,
  listarAuditoria: acaoListarAuditoria_,
  reverter: acaoReverter_,
  modelo: acaoModelo_,
  analisarPlanilha: acaoAnalisarPlanilha_,
  confirmarImportacao: acaoConfirmarImportacao_,
  cancelarImportacao: acaoCancelarImportacao_,
  indicadores: acaoIndicadores_,
  registrarResultado: acaoRegistrarResultado_,
  listarMonitoramentos: acaoListarMonitoramentos_,
  opcoesMonitoramento: acaoOpcoesMonitoramento_,
  obterMonitoramento: acaoObterMonitoramento_,
  criarMonitoramento: acaoCriarMonitoramento_,
  salvarMonitoramento: acaoSalvarMonitoramento_,
  analisarMonitoramento: acaoAnalisarMonitoramento_,
  excluirEtapaMonitoramento: acaoExcluirEtapaMonitoramento_,
  excluirMonitoramento: acaoExcluirMonitoramento_
};

/** Ações sem sessão (tela de entrada). */
var ROTAS_PUBLICAS_ = {
  configEntrada: contaConfigEntrada_,
  entrar: contaEntrar_,
  cadastrar: contaCadastrar_,
  entrarGoogle: contaEntrarGoogle_,
  solicitarRecuperacao: contaSolicitarRecuperacao_,
  redefinirSenha: contaRedefinirSenha_
};

/** Enquanto a senha antiga não for trocada, a sessão só pode trocar a senha, sair ou se identificar. */
var ROTAS_COM_SENHA_PENDENTE_ = ['iniciar', 'trocarSenha', 'sair'];

function respostaDeErro_(e) {
  if (e && e.usuario) return { ok: false, erro: e.message, codigo: e.codigo || '' };
  PLAT.log('Erro interno', e && (e.stack || e.message || e));
  return { ok: false, erro: 'Erro inesperado. Tente novamente; se persistir, avise a equipe da SECAP.' };
}

function executarApi_(token, acao, dados) {
  try {
    if (!ROTAS_[acao]) throw erroUsuario_('Ação desconhecida: ' + acao);
    var ctx = contextoDeSessao_(token);
    if (ctx.trocarSenha && ROTAS_COM_SENHA_PENDENTE_.indexOf(acao) === -1) throw erroUsuario_('Defina uma nova senha para continuar.', 'trocar_senha');
    return { ok: true, dados: ROTAS_[acao](ctx, dados || {}) };
  } catch (e) {
    return respostaDeErro_(e);
  }
}

function executarApiPublica_(acao, dados) {
  try {
    if (!ROTAS_PUBLICAS_[acao]) throw erroUsuario_('Ação desconhecida: ' + acao);
    return { ok: true, dados: ROTAS_PUBLICAS_[acao](dados || {}) };
  } catch (e) {
    return respostaDeErro_(e);
  }
}

/**
 * Carga inicial. linhas = valores da aba Nov.26 (uma lista por registro, na ordem das colunas
 * de CAMPOS_PADRAO), já convertidos para texto. Só roda com a base vazia.
 */
function inicializarBase_(linhas) {
  if (REPO.contar('Campos') > 0) throw erroUsuario_('A base já foi inicializada.');
  CAMPOS_PADRAO.forEach(function (c, i) {
    REPO.inserir('Campos', { chave: c.chave, rotulo: c.rotulo, tipo: c.tipo, opcoes: (c.opcoes || []).slice(),
      obrigatorio: !!c.obrigatorio, modulo: c.modulo, ativo: true, ordem: i + 1, padrao: true, formula: c.formula || '' });
  });
  REPO.prepararColunasRegistros();
  var cfg = REPO.lerConfig();
  if (!(cfg.administradores || []).length) REPO.gravarConfig({ administradores: [APP.EMAIL_PROPRIETARIO], acessoPermitido: cfg.acessoPermitido || [] });
  var ator = { email: APP.EMAIL_SISTEMA, nome: APP.ORIGEM_CARGA };
  var agora = PLAT.agoraTexto();
  linhas.forEach(function (l) {
    var valores = {};
    CAMPOS_PADRAO.forEach(function (c, i) { valores[c.chave] = valorParaGravar_(l[i]); });
    var id = PLAT.uuid();
    REPO.inserir('Registros', { id: id, situacao: 'Ativo', criadoEm: agora, criadoPor: ator.email, atualizadoEm: agora, atualizadoPor: ator.email, valores: valores });
    registrarAuditoria_(ator, { acao: 'CARGA_INICIAL', entidade: 'Registro', entidadeId: id,
      descricao: 'Registro carregado da aba Nov.26: ' + descricaoRegistro_(valores), anterior: null, novo: { situacao: 'Ativo', valores: soPreenchidos_(valores) } });
  });
  INDICADORES.COMPONENTES.forEach(function (c) {
    REPO.inserir('Metas', { codigo: c.codigo, nome: c.nome, valores: INDICADORES.METAS_PADRAO[c.codigo] });
  });
  var r = INDICADORES.RESULTADO_OUT26;
  REPO.inserir('Resultados', { ciclo: r.ciclo, R: r.R, M: r.M, G: r.G, IGCR: r.IGCR, registradoEm: agora, registradoPor: ator.email,
    memoria: 'Valores da aba Resultado Medicao (M = 23/38; G e R conforme planilha; IGCR = média)' });
  registrarAuditoria_(ator, { acao: 'CARGA_INICIAL', entidade: 'Indicador', entidadeId: r.ciclo,
    descricao: 'Metas por ciclo e resultado de out/26 carregados da aba Resultado Medicao', anterior: null, novo: { ciclo: r.ciclo, R: r.R, M: r.M, G: r.G, IGCR: r.IGCR } });
  return linhas.length;
}
