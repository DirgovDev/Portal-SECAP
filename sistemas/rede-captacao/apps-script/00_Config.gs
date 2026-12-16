/**
 * Sistema de Monitoramento da Rede de Captação · 00_Config.gs
 * Constantes do sistema: perfis, situações, módulos de edição, campos padrão
 * (estrutura da aba Nov.26), listas de valores controlados e tipos de ação da auditoria.
 *
 * Este arquivo NÃO usa nenhum serviço do Apps Script: o mesmo código roda no
 * protótipo offline (navegador) e no projeto Apps Script.
 */

var APP = Object.freeze({
  NOME: 'Sistema de Monitoramento da Rede de Captação',
  VERSAO: '2.4.0',
  // Conta proprietária: sempre administradora (mesma regra do sistema de Modernização).
  EMAIL_PROPRIETARIO: 'secap.goiania@gmail.com',
  SESSAO_TTL_SEG: 21600,          // 6 horas sem uso encerram a sessão
  ITERACOES_SENHA: 1000,          // esquema antigo (até v2.1.2): SHA-256 com sal, repetido N vezes — só para conferir senhas antigas
  SENHA_MIN: 8,
  // Esquema de senha v2 (v2.2.0). A senha nunca sai do navegador: lá ela vira uma "prova" PBKDF2-SHA256
  // (PBKDF2_ITERACOES, sal = PREFIXO_SAL + e-mail). No servidor a prova recebe sal aleatório próprio e
  // HMAC-SHA256 repetido com uma chave secreta (fora da planilha, nas propriedades do script).
  PBKDF2_ITERACOES: 100000,
  PREFIXO_SAL: 'rede-captacao|',
  ITERACOES_SERVIDOR: 2000,
  LOGIN_FALHAS_MAX: 5,            // tentativas erradas seguidas antes do bloqueio temporário
  LOGIN_BLOQUEIO_SEG: 900,        // 15 minutos
  RECUPERACAO_TTL_SEG: 1800,      // código de recuperação vale 30 minutos
  CONVITE_TTL_SEG: 21600,         // código de primeiro acesso (usuário criado pelo administrador) vale 6 horas
  RECUPERACAO_TENTATIVAS: 5,      // tentativas de código antes de invalidá-lo
  RECUPERACAO_PEDIDOS_MAX: 3,     // pedidos de código por e-mail a cada 15 minutos
  GOOGLE_VALIDADE_SEG: 180,
  AVISOS_ADMIN_DIA: 30,           // e-mails de "nova solicitação de acesso" aos administradores por dia (proteção da cota)       // validade da confirmação de login com Google
  ANALISE_TTL_SEG: 3600,          // análise de upload fica disponível por 1 hora
  DIAS_RISCO: 60,                 // regra da planilha: fim da vigência a menos de 60 dias = "Em Risco"
  ORIGEM_CARGA: 'Carga inicial (aba Nov.26)',
  EMAIL_SISTEMA: 'sistema@carga-inicial'
});

/** Situação do acesso (igual ao sistema de Modernização). Recusado = acesso inativo/bloqueado. */
var SITUACAO = Object.freeze({ ATIVO: 'Ativo', PENDENTE: 'Pendente', RECUSADO: 'Recusado' });

/** Perfis. Administrador = e-mail na lista de administradores (aba Configuracoes). */
var PERFIS = Object.freeze({ ADMIN: 'Administrador', EDITOR: 'Editor', CONSULTA: 'Consulta' });

/** Módulos que podem ser liberados para edição a cada usuário com perfil Editor. */
var MODULOS = Object.freeze({
  CADASTRO: 'Cadastro e exclusão de registros',
  IDENTIFICACAO: 'Identificação e objeto',
  RECURSOS: 'Recursos, valores e vigência',
  EXECUCAO: 'Macroetapa e execução',
  RISCO: 'Risco e monitoramento',
  IMPORTACAO: 'Importação por planilha',
  INDICADORES: 'Indicadores (resultados por ciclo)',
  MONITORAMENTO: 'Monitoramento (preenchimento das etapas)',
  ANALISE: 'Análise do monitoramento (parecer)'
});
/** Módulos aos quais um campo pode pertencer (os demais são de ações). */
var MODULOS_DE_CAMPO = ['IDENTIFICACAO', 'RECURSOS', 'EXECUCAO', 'RISCO'];

/**
 * Módulos de atribuição explícita: não vêm implícitos no perfil Administrador; precisam ser marcados
 * em "Perfil e módulos" para quem for exercer a função (Editor ou Administrador).
 * ANALISE: somente quem tem o módulo analisa o monitoramento (Status, Parecer do Analista, Desempenho da Gestão).
 */
var MODULOS_EXPLICITOS = ['ANALISE'];

/** Macroetapa: lista de valores controlados. */
var MACROETAPAS = Object.freeze([
  '00 – Em estruturação', '01 – Planejamento', '02 – Preparatório Licitação', '03 – Contratação',
  '04 – Mobilização', '05 – Execução', '06 – Paralisado'
]);

/**
 * Tipos de campo.
 *  lista_controlada: valor fora da lista BLOQUEIA (erro).
 *  lista_sugerida:   valor fora da lista é aceito com crítica (alerta).
 *  calculado:        valor calculado pelo sistema (não editável; coluna ignorada no upload).
 */
var TIPOS_CAMPO = Object.freeze({
  texto: 'Texto curto', texto_longo: 'Texto longo', inteiro: 'Número inteiro', data: 'Data (dd/mm/aaaa)',
  moeda: 'Valor em R$', simnao: 'Sim/Não', lista_controlada: 'Lista controlada',
  lista_sugerida: 'Lista sugerida', calculado: 'Calculado pelo sistema'
});

/**
 * Campos padrão: nomes exatos das colunas da aba Nov.26 (espaços finais removidos).
 * chave = identificador interno estável (não muda quando o campo é renomeado).
 */
var CAMPOS_PADRAO = Object.freeze([
  { chave: 'ordem', rotulo: 'Ordem', tipo: 'inteiro', modulo: 'IDENTIFICACAO' },
  { chave: 'instrumento', rotulo: 'INSTRUMENTO', tipo: 'texto', modulo: 'IDENTIFICACAO' },
  { chave: 'gestor', rotulo: 'GESTOR DO CONTRATO', tipo: 'texto', modulo: 'IDENTIFICACAO', obrigatorio: true },
  { chave: 'tipo_instrumento', rotulo: 'TIPO DE INSTRUMENTO', tipo: 'lista_sugerida', modulo: 'IDENTIFICACAO',
    opcoes: ['Contrato de Repasse', 'Convênio', 'Financiamento', 'Emenda', 'Fundo a Fundo', 'Termo de Compromisso'] },
  { chave: 'processos_sei', rotulo: 'PROCESSOS SEIs', tipo: 'texto_longo', modulo: 'IDENTIFICACAO' },
  { chave: 'origem_recurso', rotulo: 'ORIGEM DO RECURSO', tipo: 'texto', modulo: 'RECURSOS' },
  { chave: 'ministerio', rotulo: 'MINISTÉRIO', tipo: 'texto', modulo: 'RECURSOS' },
  { chave: 'programa', rotulo: 'PROGRAMA', tipo: 'texto', modulo: 'RECURSOS' },
  { chave: 'contrato_caixa', rotulo: 'nº CONTRATO CAIXA', tipo: 'texto', modulo: 'IDENTIFICACAO' },
  { chave: 'apelido', rotulo: 'APELIDO OPERAÇÃO', tipo: 'texto', modulo: 'IDENTIFICACAO' },
  { chave: 'id_obras', rotulo: 'ID Obras Prioritárias', tipo: 'texto', modulo: 'IDENTIFICACAO' },
  { chave: 'objeto', rotulo: 'OBJETO', tipo: 'texto_longo', modulo: 'IDENTIFICACAO' },
  { chave: 'macroetapa', rotulo: 'MACROETAPA', tipo: 'lista_controlada', modulo: 'EXECUCAO', obrigatorio: true,
    opcoes: MACROETAPAS.slice() },
  { chave: 'inicio_vigencia', rotulo: 'INICIO DA VIGÊNCIA', tipo: 'data', modulo: 'RECURSOS' },
  { chave: 'fim_vigencia', rotulo: 'FIM DA VIGÊNCIA', tipo: 'data', modulo: 'RECURSOS' },
  { chave: 'valor_global', rotulo: 'VALOR GLOBAL', tipo: 'moeda', modulo: 'RECURSOS' },
  { chave: 'valor_repasse', rotulo: 'VALOR DO REPASSE', tipo: 'moeda', modulo: 'RECURSOS' },
  { chave: 'contrapartida', rotulo: 'CONTRAPARTIDA', tipo: 'moeda', modulo: 'RECURSOS' },
  { chave: 'clausula_suspensiva', rotulo: 'CLÁUSULA SUSPENSIVA', tipo: 'lista_sugerida', modulo: 'RECURSOS',
    opcoes: ['Retirada', 'Sem suspensiva', 'A vencer'] },
  { chave: 'data_suspensiva', rotulo: 'DATA SUSPENSIVA', tipo: 'data', modulo: 'RECURSOS' },
  { chave: 'risco', rotulo: 'RISCO', tipo: 'calculado', modulo: 'RISCO', formula: 'risco_vigencia',
    opcoes: ['Em Risco', 'No Prazo', 'Sem Data'] },
  { chave: 'gestao_risco', rotulo: 'GESTÃO DE RISCO', tipo: 'texto_longo', modulo: 'RISCO' },
  { chave: 'monitoramento', rotulo: 'MONITORAMENTO CICLO OUT/26', tipo: 'simnao', modulo: 'RISCO' },
  { chave: 'status_atual', rotulo: 'STATUS ATUAL', tipo: 'texto_longo', modulo: 'EXECUCAO' },
  { chave: 'status_execucao', rotulo: 'STATUS DA EXECUÇÃO', tipo: 'texto_longo', modulo: 'EXECUCAO' },
  { chave: 'medicao', rotulo: 'MEDIÇÃO', tipo: 'texto', modulo: 'EXECUCAO' },
  { chave: 'valor_pago', rotulo: 'VALOR PAGO', tipo: 'moeda', modulo: 'EXECUCAO' },
  { chave: 'focal', rotulo: 'FOCAL DA PASTA', tipo: 'texto', modulo: 'IDENTIFICACAO' }
]);

/** Coluna de identificação do sistema no modelo de planilha. */
var COLUNA_ID = 'ID do registro';

/** Indicadores (aba Resultado Medicao). Ciclos 1 a 4 = out/26, nov/26, dez/26, jan/27. */
var INDICADORES = Object.freeze({
  CICLOS: ['out/26', 'nov/26', 'dez/26', 'jan/27'],
  COMPONENTES: [
    { codigo: 'R', nome: 'R - Rede de Captação' },
    { codigo: 'M', nome: 'M - Monitoramento' },
    { codigo: 'G', nome: 'G - Gestão Preventiva' },
    { codigo: 'IGCR', nome: 'IGCR (Índice de Gestão da Captação de Recursos)' }
  ],
  METAS_PADRAO: { R: [0.5, 0.7, 0.9, 1.0], M: [0.9, 0.92, 0.95, 1.0], G: [0.75, 0.8, 0.85, 0.9], IGCR: [0.7, 0.8, 0.9, 0.96] },
  RESULTADO_OUT26: { ciclo: 'out/26', R: 0.55, M: 0.6052631579, G: 0.8, IGCR: 0.651754386 }
});

/**
 * Ações registradas na auditoria. reversivel = pode ser revertida pela tela "Auditoria".
 */
var ACOES = Object.freeze({
  LOGIN: { rotulo: 'Login', reversivel: false },
  LOGIN_FALHA: { rotulo: 'Tentativa de login recusada', reversivel: false },
  LOGOUT: { rotulo: 'Saída do sistema', reversivel: false },
  SENHA_ALTERAR: { rotulo: 'Alteração da própria senha', reversivel: false },
  SENHA_RECUPERACAO: { rotulo: 'Pedido de código de recuperação de senha', reversivel: false },
  SENHA_REDEFINIR: { rotulo: 'Senha redefinida com código enviado por e-mail', reversivel: false },
  CARGA_INICIAL: { rotulo: 'Carga inicial da base', reversivel: false },
  REGISTRO_CRIAR: { rotulo: 'Criação de registro', reversivel: true },
  REGISTRO_EDITAR: { rotulo: 'Edição de registro', reversivel: true },
  REGISTRO_EXCLUIR: { rotulo: 'Exclusão de registro', reversivel: true },
  REGISTRO_IMPORTAR: { rotulo: 'Registro importado por planilha', reversivel: true },
  CAMPO_CRIAR: { rotulo: 'Criação de campo', reversivel: true },
  CAMPO_EDITAR: { rotulo: 'Alteração de campo (nome/regras)', reversivel: true },
  CAMPO_DESATIVAR: { rotulo: 'Desativação de campo', reversivel: true },
  CAMPO_REATIVAR: { rotulo: 'Reativação de campo', reversivel: true },
  USUARIO_CADASTRO: { rotulo: 'Cadastro de conta pelo próprio usuário', reversivel: true },
  USUARIO_CRIAR: { rotulo: 'Cadastro de usuário pelo administrador', reversivel: true },
  USUARIO_SITUACAO: { rotulo: 'Alteração da situação do acesso', reversivel: true },
  PERFIL_ALTERAR: { rotulo: 'Alteração de perfil e módulos', reversivel: true },
  ACESSO_PERMITIDO: { rotulo: 'Alteração da lista de acesso permitido', reversivel: true },
  MODELO_DOWNLOAD: { rotulo: 'Download do modelo de planilha', reversivel: false },
  UPLOAD_ANALISE: { rotulo: 'Upload de planilha (validação crítica)', reversivel: false },
  IMPORTACAO: { rotulo: 'Importação de planilha confirmada', reversivel: true },
  IMPORTACAO_CANCELADA: { rotulo: 'Importação cancelada', reversivel: false },
  INDICADOR_RESULTADO: { rotulo: 'Registro de resultado de indicador', reversivel: true },
  MONITORAMENTO_CRIAR: { rotulo: 'Abertura de monitoramento', reversivel: true },
  MONITORAMENTO_RASCUNHO: { rotulo: 'Monitoramento salvo como rascunho', reversivel: true },
  MONITORAMENTO_ENVIAR: { rotulo: 'Monitoramento enviado para análise', reversivel: true },
  MONITORAMENTO_ANALISAR: { rotulo: 'Análise do monitoramento', reversivel: true },
  MONITORAMENTO_EXCLUIR_ETAPA: { rotulo: 'Exclusão dos dados de uma etapa do monitoramento', reversivel: true },
  MONITORAMENTO_EXCLUIR: { rotulo: 'Exclusão do monitoramento (todas as etapas)', reversivel: true },
  REVERSAO: { rotulo: 'Reversão de ação', reversivel: false }
});

/**
 * Monitoramento (v2.0.0): quatro etapas sequenciais por projeto (registro da base).
 * As listas de opções abaixo não constam do material de referência (telas de modelo) e
 * são PREMISSAS a validar com a SECAP; podem ser ajustadas aqui sem mudar o restante do código.
 */
var MONITORAMENTO = Object.freeze({
  ETAPAS: [
    { codigo: 'reporte', numero: 1, nome: 'Reporte de Situação' },
    { codigo: 'fisica', numero: 2, nome: 'Execução Física' },
    { codigo: 'financeira', numero: 3, nome: 'Execução Financeira' },
    { codigo: 'ppa', numero: 4, nome: 'Entrega PPA' }
  ],
  STATUS: {
    ELABORACAO: 'Em elaboração',
    ENVIADO: 'Enviado para análise',
    DEVOLVIDO: 'Devolvido para ajustes',
    APROVADO: 'Aprovado'
  },
  LIMITE_TEXTO: 1500,
  LIMITE_LINHAS_LISTA: 500,
  OPCOES: {
    situacao: ['Não iniciado', 'Em andamento – no prazo', 'Em andamento – com atraso', 'Paralisado', 'Concluído', 'Cancelado'],
    marcoAtual: MACROETAPAS.slice(),
    statusTransferencia: ['Não se aplica', 'Não iniciada', 'Em andamento', 'Concluída'],
    prestacaoContas: ['Não iniciada', 'Em elaboração', 'Enviada', 'Aprovada', 'Aprovada com ressalvas', 'Reprovada'],
    statusAnalise: ['Pendente de análise', 'Aprovado', 'Aprovado com ressalvas', 'Devolvido para ajustes'],
    desempenho: ['Ótimo', 'Bom', 'Regular', 'Insuficiente']
  }
});
