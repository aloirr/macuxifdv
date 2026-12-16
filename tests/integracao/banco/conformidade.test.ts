/**
 * T-0002 — conformidade do banco que sustenta o isolamento (cenários S0-023 e S0-028 do plano).
 *
 * - Regra 5 do CLAUDE.md: toda tabela tem id uuid, tenant_id, created_at, updated_at, deleted_at,
 *   external_id e RLS ligado e FORÇADO, com política por tenant para o papel da aplicação; exceções só
 *   as declaradas pelo banco-dados (TABELAS_SEM_TENANT_ID). As de TABELAS_SO_POR_FUNCAO (super-admin, 0035,
 *   ADR 0029) não têm política nem grant para o app e o worker: só as SECURITY DEFINER plataforma.sa_* chegam a elas.
 * - S0-028: o papel da API (macuxi_app) não é superusuário, não ignora RLS, não é dono de nada, não
 *   herda papel privilegiado e não tem atalho que dispense a política (TRUNCATE, SET ROLE,
 *   row_security = off, ALTER TABLE, função SECURITY DEFINER fora da lista, view sem security_invoker).
 *   O worker (macuxi_worker) também só executa as SECURITY DEFINER revisadas para ele.
 * - T-0091 (0038, condição da ADR 0029): as plataforma.sa_* têm EXECUTE só para o dono e o macuxi_portal (conferido pelo
 *   catálogo, não por lista fixa); o macuxi_portal não tem grant de tabela, não herda papel, não é dono de nada e só tem
 *   USAGE no schema plataforma.
 * - T-0094 (0042): mais 2 sa_* do portal (sa_admins_da_empresa e sa_redefinir_senha_admin), 14 no total.
 * - T-0181 (0081): mais 3 sa_* do portal (frases da tela de carga), 30 no total, e a plataforma.frases_carga_ativas() do app.
 * - T-0182 (0083): mais 4 sa_* do portal (marca da empresa: logo e nome fantasia), 34 no total.
 * - Item 15 do Campo v1.0.16 (0091): mais 1 sa_* do portal (sa_gravar_ocultar_marca: ocultar a logomarca do Macuxi), 38 no total.
 * - v1.0.31 "Zerar dados" (0100, ADR 0068, RN-PLA-12): mais 4 sa_* do portal (pedido e leitura da prévia, pedido e leitura do
 *   zerar), 42 no total, e 6 funções do worker (pegar, executar, fechar e expurgar o zerar; pegar e executar a prévia).
 * - v1.0.34 (0102, ADR 0075; R-20261124-191902): mais 4 sa_* do portal (ler e gravar o cadastro da empresa, quem sou e a
 *   troca de senha do super-admin), 46 no total.
 * - v1.0.35, item 3 (0103): mais 3 sa_* do portal (reautenticar, falha e gravação da senha do admin do cliente), 49 no total.
 * - v1.0.44, T-0211 (0113, ADR 0079, RN-CORE-82): mais 1 sa_* do portal (sa_marcar_uso_portal, a marca de uso que saiu da
 *   sa_sessao_valida, agora só leitura e com criada_em e ultimo_uso_em), 50 no total.
 * - T-0217 (0117, ADR 0084, RN-CORE-93 a 96): mais 4 sa_* do portal (listar, publicar, editar e retirar os comunicados do sino do
 *   BKO), 54 no total; a interna comunicado_portal_json é SECURITY INVOKER, fora desta lista.
 * - T-0093 (0039, ADR 0031): as 12 sa_* do portal só com e-mail e senha substituem as 20 da 0035 (as 14 do convite/TOTP/
 *   desafio não existem mais); criar_super_admin e provisionar_tenant (deploy) são SECURITY INVOKER sem EXECUTE para app,
 *   worker ou portal; as 3 tabelas novas do portal entram na varredura "nenhum privilégio efetivo em tabela" do portal.
 * - Perfis: o CHECK do banco aceita exatamente os PERFIS do @macuxi/platform-sdk ("gerente", nunca
 *   "manager" da Fase M) — provado com INSERT real, não lendo o SQL.
 */
import { DOIS_TENANTS, PAPEL_PORTAL, TABELAS_SEM_TENANT_ID, TABELAS_SO_POR_FUNCAO } from '@macuxi/db/teste';
import { diagnosticarPapelApp } from '@macuxi/db';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { PERFIS } from '@macuxi/platform-sdk';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conectar, schemasDeDominio, tabelasDoCatalogo, tentar, type Tabela } from '../apoio/banco';

const A = DOIS_TENANTS.A.tenantId;
const PAPEL = 'macuxi_app';
const PAPEL_WORKER = 'macuxi_worker';
/** Função interna (0035; 7 argumentos desde a 0039): só o dono executa (as sa_* públicas a chamam por dentro). */
const SA_INTERNAS: ReadonlySet<string> = new Set(['sa_registrar_auditoria']);
/** Tabelas sem política nem grant para o app e o worker (0035): exceção SÓ para estas, lida do @macuxi/db/teste. */
const SO_POR_FUNCAO: ReadonlySet<string> = new Set(TABELAS_SO_POR_FUNCAO);
const SA = 'portal config. (ADR 0029/0031): confere a sessão; tabelas só por função';

/**
 * Funções SECURITY DEFINER que o papel da aplicação pode chamar, revisadas pelo agente testes, pela
 * assinatura exata de pg_get_function_arguments. Revisão da 0010/0011: R-20261101-172531-engenheiro-software.
 */
const DEFINER_REVISADAS: Record<string, string> = {
  'plataforma.tenant_por_codigo(p_codigo text)': 'login: resolve o tenant pelo código antes do contexto; devolve só id, nome, fuso, status',
  // T-0209 (0111, ADR 0078 D2): login só com e-mail e senha; a empresa vem do e-mail, antes do contexto
  'plataforma.tenant_por_email(p_email text)':
    'login: resolve a empresa pelo e-mail normalizado antes do contexto; 0 ou 1 linha, só o id e o status da EMPRESA viva (nunca id, nome ou hash do usuário)',
  'plataforma.email_em_outra_empresa(p_email text)':
    'cadastro e carga do ERP: só o booleano "vivo em OUTRO tenant"; sem contexto de tenant = 42501; provisório @sem-email.invalid e vazio = false',
  'integracao.autenticar_chave(p_hash text)':
    'Hub: única leitura sem tenant (ADR 0013); resolve a credencial pelo HMAC da chave; no máximo 1 linha, sem o hash; apagados = 0 linhas',
  // T-0078 (0024; R-20261105-001055-banco-dados): /v1/saude
  'plataforma.resumo_outbox(p_nomes text[], p_max_tentativas integer)':
    'saúde: só agregados da outbox de todos os tenants (pendentes, parados, segundos do mais antigo); sem id, tenant, payload ou erro',
  // 0073 (rodapé legal; R-20261114-221000-alexandre): rota pública GET /v1/publico/dados-legais, sem sessão nem tenant
  'plataforma.dados_legais_publicos()':
    'rodapé da tela Entrar: só razao_social, cnpj e site da Macuxi (dado de pessoa jurídica); sem a linha = padrão; STABLE; nem worker nem portal',
  // T-0181 (0081; desenho docs/desenho/T-0181.md §3): GET /v1/sync/frases-carga; tabela global, sem tenant (padrão dados_legais_publicos)
  'plataforma.frases_carga_ativas()':
    'tela de carga: só as frases ativas e vivas da plataforma (id, texto, ordem); sem tenant, sem dado pessoal, sem as inativas; stable',
  // T-0214 (0116, ADR 0081 D8): Empresa no BKO; só o tenant do contexto (sem contexto 42501); nem worker nem portal
  'plataforma.dados_da_empresa_atual()':
    'BKO Empresa: só a linha de plataforma.tenant_atual() (sem contexto 42501), as mesmas chaves da sa_dados_da_empresa; stable; sem auditoria',
  'plataforma.gravar_dados_da_empresa_atual(p jsonb)':
    'BKO Empresa: só o tenant do contexto (sem contexto 42501); 11 chaves exatas (22023), btrim e vazio = null, CHECKs 23514; ' +
    'CNPJ, logo e nome fantasia nunca gravados; nada mudou = não grava; devolve campos_alterados (só nomes) para a auditoria da API',
  // T-0227 (0124, ADR 0089 §3.3, RN-INT-30): receptor de webhooks do Macuxi ERP; leitura sem tenant por tenant_codigo
  'integracao.autenticar_webhook_erp(p_tenant_codigo text)':
    'Receptor de webhooks do Macuxi ERP (0124, ADR 0089 §3.3, RN-INT-30): leitura sem tenant por tenant_codigo (case-insensitive, btrim); exige tenant ativo, modo em_virada_validacao ou consumidor_erp_rest e conexao_erp_rest ativa com webhook_ativo e segredo cifrado; no máximo 1 linha, só campos de validação HMAC/AAD (nunca chave_api_*)',
  // v1.0.59 (0128, ADR 0090, RF-IA-01..08): contexto de execução (com cifra do provedor ativo) e status leve do Assistente IA no tenant atual
  'plataforma.ia_contexto_execucao(p_usuario_id uuid)':
    'Assistente IA (0128, ADR 0090): exige plataforma.tenant_atual() (42501 sem contexto); devolve provedor ativo cifrado, travas globais e cotas/uso do tenant e do usuário no mês (Manaus); search_path fixo; só macuxi_app',
  'plataforma.ia_status_usuario(p_usuario_id uuid)':
    'Assistente IA (0128, ADR 0090): exige plataforma.tenant_atual() (42501 sem contexto); status leve para a UI (sem cifra: disponivel, habilitado_empresa, provedor_configurado, usado_mes, limite_mes); search_path fixo; só macuxi_app',
  // Frente F (0130, ADR 0092, RN-INT-35): autenticação POST /compat/maxpedido/Login antes de conhecer o tenant
  'integracao.autenticar_compat_login(p_login text)':
    'Modo 3 Compatibilidade maxPedido (0130, ADR 0092, RN-INT-35): leitura sem tenant pelo login gerado pelo servidor (case-insensitive, btrim); exige tenant ativo, empresa_modo = compatibilidade_maxpedido e credencial ativa não revogada; devolve no máximo 1 linha para verificação Argon2id; search_path fixo; só macuxi_app',
  // Frente H (0133, RN-PLA-01/05/06): gestão de licenças adicionais (+15%) e troca de plano pelo BKO sob tenant_atual()
  'plataforma.planos_ativos_bko()':
    'BKO Licenças (0133): exige plataforma.tenant_atual() (42501 sem contexto); devolve catálogo de planos ativos e o plano atual do tenant via plataforma.plano_json; search_path fixo; só macuxi_app',
  'plataforma.atualizar_assinatura_bko(p_usuario uuid, p jsonb, p_request_id text DEFAULT NULL::text)':
    'BKO Licenças (0133, RN-PLA-05): exige plataforma.tenant_atual() (42501 sem contexto); idempotente por pedido_id; revalida licenças adicionais (+15%) e piso de uso no próprio tenant; grava histórico e auditoria; search_path fixo; só macuxi_app',
  // T-0250 (0140): identidade única ERP <-> FDV via Hub HMAC e resolução de tenant por subdomínio
  'plataforma.identidade_consultar_por_email(p_email text)':
    'Hub Identidade (0140, T-0250): consulta conta única por e-mail normalizado para evitar duplicidade ERP <-> FDV; sem vazamento de outros tenants; search_path fixo; só macuxi_app',
  'plataforma.identidade_liberar_acesso(p_tenant_id uuid, p_email text, p_nome text, p_perfil text, p_senha_hash text)':
    'Hub Identidade (0140, T-0250): libera acesso local aproveitando senha_hash Argon2id após validação HMAC do Hub; search_path fixo; só macuxi_app',
  'plataforma.identidade_listar_contas_hub()':
    'Hub Identidade (0140, T-0250): lista contas consolidadas para o diretório autenticado via HMAC entre ERP e FDV; search_path fixo; só macuxi_app',
  'plataforma.identidade_sincronizar_local(p_email text, p_senha_hash text, p_ativa boolean, p_nome text)':
    'Hub Identidade (0140, T-0250): sincroniza troca de senha (hash Argon2id) e inativação vinda do Hub HMAC; search_path fixo; só macuxi_app',
  'plataforma.identidade_tenant_por_subdominio(p_slug_subdominio text)':
    'Hub Identidade (0140, T-0250): resolve tenant ativo pelo slug_subdominio normalizado; search_path fixo; só macuxi_app',
  // T-0251 (0142): Biblioteca de Conhecimento oficial (RN-BIB-01/RN-BIB-02) e Suporte Técnico
  'plataforma.biblioteca_autenticar_por_email(p_email text)':
    'Biblioteca (0142, T-0251, RN-BIB-01): busca conta ativa (core.usuario ou plataforma.super_admin) por e-mail único para validação Argon2id; search_path fixo; só macuxi_app',
  'plataforma.biblioteca_listar_manuais(p_pode_tecnico boolean, p_categoria text DEFAULT NULL::text)':
    'Biblioteca (0142, T-0251, RN-BIB-02): filtra manuais restritos (grupo=tecnico) no SQL antes de retornar; search_path fixo; só macuxi_app',
  'plataforma.biblioteca_obter_manual(p_slug text, p_pode_tecnico boolean)':
    'Biblioteca (0142, T-0251, RN-BIB-02): retorna detalhe do manual aplicando trava de perfil técnico antes da leitura; search_path fixo; só macuxi_app',
  'plataforma.biblioteca_pesquisar_manuais(p_consulta text, p_pode_tecnico boolean, p_limite integer DEFAULT 8)':
    'Biblioteca (0142, T-0251, RN-BIB-02): busca FTS pt-BR filtrando manuais técnicos no SQL antes do ranking e da síntese; search_path fixo; só macuxi_app',
  'plataforma.suporte_registrar_chamado(p jsonb)':
    'Suporte Técnico (0142, T-0251): registra protocolo SUP-... em plataforma.suporte_chamado (tabela global sem tenant_id); search_path fixo; só macuxi_app',
  'plataforma.suporte_identidade_sessao(p_tipo text, p_id uuid)':
    'Suporte Técnico (0144, T-0251): resolve identidade autoritativa (nome, e-mail, empresa e perfil) no banco a partir do id da sessão BKO ou Portal; search_path fixo; só macuxi_app',
};

/** T-0181, 0081_plataforma_frase_carga (desenho docs/desenho/T-0181.md §3): frases da tela de carga, cadastro global do
 * super-admin; sem exclusão. As 3 sa_* que a migração cria, e só elas. */
const SA_PORTAL_CARGA: Record<string, string> = {
  'plataforma.sa_listar_frases_carga(p_sid uuid)':
    `${SA}; só super-admin (admin do cliente 42501, sessão inválida 28000); as vivas (ativas pelo Nº, inativas no fim); audita só a contagem`,
  'plataforma.sa_incluir_frase_carga(p_sid uuid, p_id uuid, p_texto text)':
    `${SA}; só super-admin; nasce ativa, Nº e ordem = max + 1 (tabela travada); idempotente pelo id; repetida 23505 (índice frase_carga_texto_uk) e fora de 1..90 23514 (CHECK frase_carga_texto_tamanho), sem validação repetida na função; audita id e Nº, nunca o texto`,
  'plataforma.sa_editar_frase_carga(p_sid uuid, p_id uuid, p_texto text, p_ativa boolean)':
    `${SA}; só super-admin; texto e/ou ativa (nulo = não muda); P0002 se não achar; repetida 23505 e fora de 1..90 23514 pelo índice e pelo CHECK; audita id, Nº, texto_mudou e ativa`,
};

/** T-0182, 0083_plataforma_tenant_logo (logo do cliente e nome fantasia em plataforma.tenant; RN-CORE-33): leitura super-admin
 * ou admin da própria empresa; escrita só super-admin (admin do cliente 42501, sessão inválida 28000, tenant inexistente P0002).
 * As 4 sa_* que a migração cria, e só elas; a interna plataforma.marca_da_empresa_json é SECURITY INVOKER (fora das listas). */
const SA_PORTAL_LOGO: Record<string, string> = {
  'plataforma.sa_marca_da_empresa(p_sid uuid, p_tenant uuid)':
    `${SA}; super-admin em qualquer empresa, admin do cliente só na da sessão (42501); MarcaEmpresa + logo.chave (a API tira); sem auditoria`,
  'plataforma.sa_gravar_nome_fantasia(p_sid uuid, p_tenant uuid, p_nome text)':
    `${SA}; só super-admin; null apaga; CHECK 23514; idempotente (igual não muda nem audita); for update; audita antes e depois (pessoa jurídica)`,
  'plataforma.sa_gravar_logo(p_sid uuid, p_tenant uuid, p jsonb)':
    `${SA}; só super-admin; exatamente id, tipo, sha256, tamanho_bytes, largura_px, altura_px e chave (22023); CHECKs (23514, chave do próprio tenant); ` +
    'idempotente pelo sha256; audita só os sha256 (sem bytes); devolve chave_anterior',
  'plataforma.sa_remover_logo(p_sid uuid, p_tenant uuid)':
    `${SA}; só super-admin; zera as 8 logo_*; idempotente (sem logo não muda nem audita); audita o sha256 antes; devolve chave_anterior`,
};

/** Item 15 do teste de campo do Campo v1.0.16, 0091_plataforma_tenant_ocultar_marca_macuxi: a empresa oculta a logomarca do
 * Macuxi (plataforma.tenant.ocultar_marca_macuxi). A 1 sa_* que a migração cria, e só ela. */
const SA_PORTAL_OCULTAR_MARCA: Record<string, string> = {
  'plataforma.sa_gravar_ocultar_marca(p_sid uuid, p_tenant uuid, p_ocultar boolean)':
    `${SA}; só super-admin (admin do cliente 42501, sessão inválida 28000); nulo 22023; tenant inexistente P0002; for update; ` +
    'idempotente (igual não muda nem audita); audita antes e depois (sa.empresa.ocultar_marca); devolve o jsonb da marca',
};

/** v1.0.34, 0102_plataforma_dados_da_empresa (ADR 0075; R-20261124-191902): cadastro da empresa, quem sou e a troca de senha do
 * super-admin. As 4 sa_* que a migração cria, e só elas. */
const SA_PORTAL_0102: Record<string, string> = {
  'plataforma.sa_dados_da_empresa(p_sid uuid, p_tenant uuid)':
    `${SA}; super-admin em qualquer empresa ativa, admin do cliente só na da sessão (outra 42501, sessão inválida 28000, tenant nulo 22023); ` +
    'CNPJ e razão social de documento e nome; sem auditoria',
  'plataforma.sa_gravar_dados_da_empresa(p_sid uuid, p_tenant uuid, p jsonb)':
    `${SA}; super-admin ou admin da empresa da sessão (outra 42501); 11 chaves exatas (faltando, a mais, cnpj ou nome_fantasia 22023); ` +
    'btrim e vazio = null; CHECKs 23514; CNPJ e nome fantasia nunca gravados; idempotente; audita só os nomes dos campos',
  'plataforma.sa_quem_sou(p_sid uuid)':
    `${SA}; super-admin = nome sem perfil e cargo; admin com empresa = perfil e cargo do vínculo vivo; admin sem empresa = 0 linhas; inválida 28000`,
  'plataforma.sa_gravar_senha_super_admin(p_sid uuid, p_hash_atual text, p_hash_novo text)':
    `${SA}; só super-admin (admin do cliente 42501); hash atual errado = false sem mudar nada; novo só argon2id (22023); ` +
    'zera falhas e bloqueio; revoga todas as sessões do super-admin; audita sem o hash',
};

/** v1.0.35, item 3, 0103_plataforma_senha_admin_portal: a troca da senha do admin do cliente pela sessão do portal (conta da
 * empresa atual da sessão; bloqueio no contador do login, RN-CORE-01). As 3 sa_* que a migração cria, e só elas. */
const SA_PORTAL_0103: Record<string, string> = {
  'plataforma.sa_reautenticar_admin(p_sid uuid)':
    `${SA}; só admin do cliente com empresa escolhida (super-admin ou sem empresa 42501, sessão inválida 28000); ` +
    'hash e estado do bloqueio da conta da sessão (vencido = 0 falhas); audita sa.reautenticar sem dado pessoal',
  'plataforma.sa_falha_senha_admin(p_sid uuid)':
    `${SA}; só admin do cliente com empresa escolhida; 5ª falha seguida bloqueia 15 min; bloqueio vivo não conta nem estende; ` +
    'vencido recomeça; for update; audita sa.bloqueio ao bloquear',
  'plataforma.sa_gravar_senha_admin(p_sid uuid, p_hash_atual text, p_hash_novo text)':
    `${SA}; só admin do cliente com empresa escolhida; novo só argon2id (22023); hash atual divergente = false sem mudar nada; ` +
    'zera falhas, bloqueio, senha a trocar e temporária; sessao_versao + 1; revoga as sessões do app e do portal da conta; audita sem o hash',
};

/** v1.0.44, T-0211, 0113_core_sessao_inatividade (ADR 0079 D4, RN-CORE-82): a marca de uso do portal sai da sa_sessao_valida
 * (agora só leitura) e vira função própria, chamada pela API só com `x-macuxi-uso: 1` (no máximo 1x/min) e no "Continuar". */
const SA_PORTAL_0113: Record<string, string> = {
  'plataforma.sa_marcar_uso_portal(p_sid uuid)':
    `${SA}; grava ultimo_uso_em = now() só na sessão viva pedida (a régua da sa_sessao_valida) e devolve o valor; inválida 28000; ` +
    'não confere inatividade nem teto (a API confere antes); nenhuma outra sessão muda',
};

/** T-0217, 0117_core_comunicado (ADR 0084, RN-CORE-93 a 96): os comunicados do sino do BKO, só super-admin; uma linha por empresa
 * ativa com o mesmo publicacao_id (tests/integracao/api/comunicados-portal-t0217.test.ts e notificacoes-bko-t0217.test.ts). */
const SA_PORTAL_0117: Record<string, string> = {
  'plataforma.sa_listar_comunicados(p_sid uuid)': `${SA}; só super-admin (42501); uma entrada por publicacao_id vivo, mais novas primeiro; audita a contagem`,
  'plataforma.sa_publicar_comunicado(p_sid uuid, p_publicacao_id uuid, p_tipo text, p_titulo text, p_texto text, p_link text, p_tenant_alvo_id uuid)':
    `${SA}; só super-admin; uma linha por empresa ativa (ou só na escolhida, ativa, senão 23503) com o mesmo publicacao_id e now(); ` +
    'reenvio igual devolve o gravado, diferente 23505; audita sem os textos',
  'plataforma.sa_editar_comunicado(p_sid uuid, p_publicacao_id uuid, p_mudancas jsonb)':
    `${SA}; só super-admin; só titulo, texto e link (22023), em todas as linhas vivas; não achado P0002; audita os nomes dos campos`,
  'plataforma.sa_remover_comunicado(p_sid uuid, p_publicacao_id uuid)': `${SA}; só super-admin; deleted_at em todas as linhas, idempotente; não achado P0002`,
};

/** v1.0.49, 0121_sa_ultima_empresa_funcoes (paridade ERP ↔ FDV): última empresa acessada pelo super-admin no portal. */
const SA_PORTAL_0121: Record<string, string> = {
  'plataforma.sa_ultima_empresa_super_admin(p_sid uuid)':
    `${SA}; só super-admin (admin do cliente 42501, sessão inválida 28000); devolve ultima_empresa_id só se a empresa seguir ativa`,
  'plataforma.sa_definir_ultima_empresa(p_sid uuid, p_empresa_id uuid)':
    `${SA}; só super-admin; empresa obrigatória (22023) e ativa (P0002 TENANT_NAO_ENCONTRADO); grava ultima_empresa_id só na conta ativa da sessão`,
};

/** v1.0.49, 0122_plataforma_perfis (P1 — matriz de permissões dos perfis da plataforma): leitura da sessão e gestão só pelo Master. */
const SA_PORTAL_0122: Record<string, string> = {
  'plataforma.sa_perfil_da_sessao(p_sid uuid)':
    `${SA}; só super-admin ativo (admin do cliente 42501, sessão/conta inválida 28000); perfil e matriz vigente do ator`,
  'plataforma.sa_perfis_ler(p_sid uuid)':
    `${SA}; só Master (42501); contagens de equipe e matrizes vigentes de administrador e consulta_equipe`,
  'plataforma.sa_perfis_editar(p_sid uuid, p_perfil text, p_permissoes jsonb)':
    `${SA}; só Master (42501); valida perfil, assuntos e verbos (22023), aplica travas D3 (23514 PAR_TRAVADO) e audita na auditoria_plataforma`,
};

/** v1.0.59, 0128_plataforma_assistente_ia (ADR 0090, RF-IA-01..08): gestão de provedores cifrados, travas globais, cotas e monitoramento 100% LGPD do Assistente IA, só super-admin. */
const SA_PORTAL_0128: Record<string, string> = {
  'plataforma.sa_ia_painel_config(p_sid uuid)':
    `${SA}; só super-admin (28000/42501); provedores sem cifras + travas globais + gasto do mês atual (Manaus); search_path fixo`,
  'plataforma.sa_ia_salvar_provedor(p_sid uuid, p_dados jsonb)':
    `${SA}; só super-admin (28000/42501); grava modelos, cifra AES-GCM opcional e ativação exclusiva (exige chave); audita sem cifra`,
  'plataforma.sa_ia_obter_provedor_cifra(p_sid uuid, p_provedor text)':
    `${SA}; só super-admin (28000/42501); devolve cifra do provedor ativo/pedido para teste de conexão ou resumo executivo no servidor`,
  'plataforma.sa_ia_registrar_teste(p_sid uuid, p_provedor text, p_ok boolean, p_latencia_ms integer, p_erro_codigo text)':
    `${SA}; só super-admin (28000/42501); registra resultado e latência do teste de conexão do provedor; P0002 se não achar; audita`,
  'plataforma.sa_ia_revogar_chave(p_sid uuid, p_provedor text)':
    `${SA}; só super-admin (28000/42501); desativa e marca chave_revogada_em (gatilho zera cifra/IV/tag/prefixo); P0002; audita`,
  'plataforma.sa_ia_salvar_travas(p_sid uuid, p_dados jsonb)':
    `${SA}; só super-admin (28000/42501); atualiza singleton de teto mensal global, câmbio, alerta e cota padrão; audita`,
  'plataforma.sa_ia_atualizar_empresa(p_sid uuid, p_tenant_id uuid, p_dados jsonb)':
    `${SA}; só super-admin (28000/42501); habilita/pausa e ajusta cotas da empresa ativa (P0002 se inexistente); audita`,
  'plataforma.sa_ia_atualizar_usuario_cota(p_sid uuid, p_tenant_id uuid, p_usuario_id uuid, p_cota_mensal integer, p_bloqueado boolean)':
    `${SA}; só super-admin (28000/42501); grava exceção de cota mensal e bloqueio por usuário no tenant; audita`,
  'plataforma.sa_ia_monitoramento(p_sid uuid, p_periodo text, p_tenant_id uuid)':
    `${SA}; só super-admin (28000/42501); KPIs, consumo por empresa/usuário e pesquisas agregadas 100% LGPD por período (Manaus)`,
  'plataforma.sa_ia_salvar_resumo_executivo(p_sid uuid, p_dados jsonb)':
    `${SA}; só super-admin (28000/42501); salva resumo executivo gerado apenas sobre agregados anônimos do período; audita`,
};

// 0137 (T-0161): gestão de operadores da plataforma (/config/usuarios), em paridade com /plataforma/acesso do ERP.
const SA_PORTAL_0137: Record<string, string> = {
  'plataforma.sa_usuarios_listar(p_sid uuid)':
    `${SA}; só super-admin (28000/42501); lista operadores ativos e inativos da plataforma com perfil, sem hash`,
  'plataforma.sa_usuario_criar(p_sid uuid, p_nome text, p_email text, p_perfil text, p_senha_hash text)':
    `${SA}; só super-admin (28000/42501); cria operador da plataforma com perfil válido e e-mail único; audita`,
  'plataforma.sa_usuario_editar(p_sid uuid, p_alvo_id uuid, p_nome text, p_email text, p_perfil text)':
    `${SA}; só super-admin (28000/42501); edita nome, e-mail e perfil do operador da plataforma (protege último dono ativo); audita`,
  'plataforma.sa_usuario_situacao(p_sid uuid, p_alvo_id uuid, p_ativo boolean)':
    `${SA}; só super-admin (28000/42501); ativa/inativa operador da plataforma e revoga sessões ao inativar; audita`,
  'plataforma.sa_usuario_redefinir_senha(p_sid uuid, p_alvo_id uuid, p_senha_hash text)':
    `${SA}; só super-admin (28000/42501); redefine senha do operador da plataforma e revoga sessões vivas; audita`,
};

// 0140 (T-0250): subdomínio por empresa e Painel Unificado de Contas na Plataforma.
const SA_PORTAL_0140: Record<string, string> = {
  'plataforma.sa_conta_fdv_atualizar_acesso(p_sid uuid, p_email text, p_ativa boolean, p_perfil text, p_modulos_tenant text[])':
    `${SA}; só super-admin (28000/42501); atualiza perfil/situação/módulos da conta unificada no FDV; audita`,
  'plataforma.sa_conta_obter_hash_por_email(p_sid uuid, p_email text)':
    `${SA}; só super-admin (28000/42501); devolve hash Argon2id da conta para reaproveitamento de senha no fluxo autenticado`,
  'plataforma.sa_contas_unificadas_listar(p_sid uuid)':
    `${SA}; só super-admin (28000/42501); lista contas de todas as empresas para o Painel Unificado Plataforma › Contas`,
  'plataforma.sa_definir_subdominio_empresa(p_sid uuid, p_tenant uuid, p_slug_subdominio text)':
    `${SA}; só super-admin (28000/42501); define slug_subdominio único validado na empresa; audita`,
};

// 0149: recuperação unificada (tenant + super_admin), senha temporária do super_admin e sobrecargas de sa_usuario_criar/editar.
const SA_PORTAL_0149: Record<string, string> = {
  'plataforma.sa_recuperacao_consultar(p_email text)':
    `${SA}; consulta dados de recuperação do super_admin por e-mail normalizado (data_nascimento em texto YYYY-MM-DD, sem hash)`,
  'plataforma.sa_recuperacao_emitir_temporaria(p_id uuid, p_senha_hash text, p_expira_em timestamp with time zone, p_email_recuperacao text DEFAULT NULL::text)':
    `${SA}; FOR UPDATE; trava bloqueio/janela 15 min/não sobrescreve email_recuperacao; grava senha temporária Argon2id e audita`,
  'plataforma.sa_recuperacao_registrar_falha(p_id uuid)':
    `${SA}; FOR UPDATE; incrementa falhas de recuperação e bloqueia 15 min na 5ª falha seguida usando now()`,
  'plataforma.sa_super_admin_temporaria_para_login(p_email text)':
    `${SA}; consulta hash/expiração da senha temporária do super_admin ativo para login e troca obrigatória`,
  'plataforma.sa_consumir_temporaria_e_trocar_senha(p_id uuid, p_nova_senha_hash text)':
    `${SA}; grava nova senha definitiva Argon2id, limpa temporária/falhas, revoga todas as sessões e audita`,
  'plataforma.sa_usuario_criar(p_sid uuid, p_nome text, p_email text, p_perfil text, p_senha_hash text, p_data_nascimento date, p_email_recuperacao text)':
    `${SA}; só super-admin (28000/42501); sobrecarga 0149 com validação de data_nascimento (1900..hoje) e email_recuperacao; audita`,
  'plataforma.sa_usuario_editar(p_sid uuid, p_alvo_id uuid, p_nome text, p_email text, p_perfil text, p_data_nascimento date, p_email_recuperacao text, p_atualizar_data_nascimento boolean, p_atualizar_email_recuperacao boolean)':
    `${SA}; só super-admin (28000/42501); sobrecarga 0149 com validação de data_nascimento (1900..hoje), email_recuperacao e proteção permanente; audita`,
};

/**
 * Funções SECURITY DEFINER que o papel do portal (macuxi_portal, 0038, T-0091) pode chamar: as 74 plataforma.sa_* — as 12 da 0039
 * (T-0093, ADR 0031: portal só com e-mail e senha; contrato R-20261107-150432-banco-dados), as 2 da 0042 (T-0094: o super-admin
 * redefine a senha do admin do cliente; R-20261108-001804-banco-dados), as 2 da 0058 (T-0158), a 1 da 0070 (ADR 0047), as 8 da 0072
 * (ADR 0052), as 2 da 0073 (rodapé legal), as 3 da 0081 (T-0181, SA_PORTAL_CARGA) e as 4 da 0083 (T-0182, SA_PORTAL_LOGO), as 3 da 0086
 * (ADR 0047), a 1 da 0091 (item 15 do Campo v1.0.16, SA_PORTAL_OCULTAR_MARCA), as 4 da 0100 (ADR 0068, Zerar dados), as 4 da 0102 (ADR 0075, SA_PORTAL_0102), as 3 da 0103 (v1.0.35, SA_PORTAL_0103), a 1 da 0113 (T-0211, SA_PORTAL_0113), as 4 da 0117 (T-0217, SA_PORTAL_0117), as 2 da 0121 (v1.0.49, SA_PORTAL_0121), as 3 da 0122 (v1.0.49, SA_PORTAL_0122), as 10 da 0128 (v1.0.59, ADR 0090, SA_PORTAL_0128) e as 5 da 0137 (v1.0.63, T-0161, SA_PORTAL_0137) — e NADA mais. As 14 do convite, do TOTP e do desafio (0035) saíram na 0039. Igualdade exata: se o macuxi_app ou o macuxi_worker voltar a executar alguma,
 * o caso do papel deles reprova; se sair ou entrar uma sa_* sem revisão, este reprova.
 */
const DEFINER_REVISADAS_PORTAL: Record<string, string> = {
  'plataforma.sa_tentativa_estado(p_chave text)': `${SA}; bloqueio por chave HMAC do e-mail (nunca o e-mail); 1 linha (falhas, bloqueado_ate)`,
  'plataforma.sa_tentativa_falha(p_chave text)': `${SA}; a 5ª falha seguida bloqueia 15 min; bloqueio vivo não conta nem estende`,
  'plataforma.sa_tentativa_sucesso(p_chave text)': `${SA}; apaga a chave sem bloqueio vivo`,
  'plataforma.sa_contas_para_login(p_email text)':
    `${SA}; até 20 contas (super-admin e admins ativos de empresa ativa) com o hash; grava sa.login.consulta só com a contagem`,
  'plataforma.sa_abrir_sessao_portal(p jsonb)': `${SA}; reconfere cada conta antes de abrir; 1 empresa = já escolhida; teto 8 h`,
  'plataforma.sa_escolher_empresa(p_sid uuid, p_tenant uuid)': `${SA}; só admin_cliente, só tenant da lista, reconferindo admin e empresa`,
  'plataforma.sa_sessao_valida(p_sid uuid)':
    `${SA}; só leitura desde a 0113 (não grava ultimo_uso_em); (tipo, super_admin_id, tenant_id, usuario_id, expira_em, sem_filial, criada_em, ultimo_uso_em); cliente rebaixado cai na hora`,
  'plataforma.sa_revogar(p_sid uuid)': `${SA}; revoga a sessão`,
  'plataforma.sa_auditar(p jsonb)': `${SA}; 1 linha append-only na auditoria_plataforma, com ator_tipo e usuario_id`,
  'plataforma.sa_listar_tenants(p_sid uuid)': `${SA}; super-admin todas; cliente só as da sessão`,
  'plataforma.sa_tenant_ativo(p_sid uuid, p_tenant uuid)': `${SA}; cliente só a empresa atual da sessão`,
  'plataforma.sa_provisionar_tenant(p_sid uuid, p jsonb)': `${SA}; só super-admin; aceita admin (RN-CORE-34), recusa redefinir_senha e sem_admin`,
  // T-0094 (0042; padrão de fábrica da T-0111; R-20261108-001804-banco-dados): o super-admin redefine a senha do admin do cliente
  'plataforma.sa_admins_da_empresa(p_sid uuid, p_tenant uuid)':
    `${SA}; só super-admin (28000); admins vivos da empresa (0047: algum perfil vivo e ativo de base admin, plataforma.usuario_tem_perfil_admin), ` +
    'até 50, sem hash, com entra_no_portal; grava sa.admin.listar só com a contagem',
  'plataforma.sa_redefinir_senha_admin(p_sid uuid, p_tenant uuid, p_usuario uuid, p_senha_hash text, p_email text, p_email_id uuid, p_carga bytea)':
    `${SA}; só super-admin (28000); alvo ativo com algum perfil vivo de base admin (0047; P0002) e o e-mail atual (55000); temporária 72 h + trocar_senha + ` +
    'sessao_versao+1 + refresh revogados; e-mail cifrado na email_saida na mesma transação; auditoria sem dado pessoal; idempotente por p_email_id',
  // T-0158 (0058, ADR 0043; R-20261110-154349-banco-dados): diagnóstico do aparelho no portal, só super-admin
  'plataforma.sa_listar_diagnosticos(p_sid uuid, p_filtro jsonb)':
    `${SA}; só super-admin (admin do cliente 42501, sessão inválida 28000); diagnósticos de todos os tenants com filtros e keyset, 50 por página; ` +
    'só dado técnico; audita só a contagem',
  'plataforma.sa_diagnostico(p_sid uuid, p_id uuid)':
    `${SA}; só super-admin; detalhe + chave do print recebido (a API lê os bytes); P0002 se não achar; audita o id`,
  // ADR 0052 (0072; Inativar, Backup e Excluir a empresa; RN-PLA-07..11): só super-admin (admin do cliente 42501, sessão inválida 28000)
  'plataforma.sa_inativar_tenant(p_sid uuid, p_tenant uuid, p_motivo text)':
    `${SA}; só super-admin; suspenso + inativada_em, motivo opcional da lista (sem texto livre); já suspenso = sem_mudanca; audita e grava tenant.inativado@1`,
  'plataforma.sa_reativar_tenant(p_sid uuid, p_tenant uuid)':
    `${SA}; só super-admin; volta a ativo (data e motivo limpos pelo gatilho); backup em andamento deixa de ser consistente; audita`,
  'plataforma.sa_pedir_backup(p_sid uuid, p_tenant uuid, p_id uuid)':
    `${SA}; só super-admin; um backup em andamento por empresa (55000); idempotente por p_id; consistente = empresa inativa no pedido (RN-PLA-08)`,
  'plataforma.sa_listar_backups(p_sid uuid, p_tenant uuid, p_backup uuid)':
    `${SA}; só super-admin; até 20 backups da empresa (também da excluída), do mais novo; p_backup = só aquele`,
  'plataforma.sa_pedir_exclusao(p_sid uuid, p_tenant uuid, p_id uuid, p_backup uuid, p_codigo text)':
    `${SA}; só super-admin; exclusao_bloqueada (RN-PLA-09, código no hint) + código da licença digitado; idempotente por p_id; audita`,
  'plataforma.sa_ler_exclusao(p_sid uuid, p_tenant uuid)': `${SA}; só super-admin; a exclusão mais recente da empresa (null = nenhuma)`,
  'plataforma.sa_reautenticar(p_sid uuid)':
    `${SA}; só super-admin; (super_admin_id, email, senha_hash) só da conta ativa DA SESSÃO, para a API conferir a senha; audita sem dado pessoal`,
  'plataforma.sa_acoes_das_empresas(p_sid uuid)':
    `${SA}; só super-admin; o bloco acoes de cada empresa viva (inativação, último backup, exclusão e exclusao_bloqueada)`,
  // ADR 0047 (0070; planos e licenças, passo "Empresa com plano"): só super-admin (admin do cliente 42501, sessão inválida 28000)
  'plataforma.sa_gravar_assinatura(p_sid uuid, p_tenant uuid, p jsonb)':
    `${SA}; só super-admin; uma assinatura viva por tenant (trava consultiva; já existe = existente, nada muda); plano/adicional inválido 22023 ` +
    'com o código no hint; tenant inexistente P0002; audita sem dado pessoal',
  // 0073 (rodapé legal; R-20261114-221000-alexandre): "Dados da Macuxi" no portal, só super-admin (42501 / 28000)
  'plataforma.sa_dados_legais(p_sid uuid)': `${SA}; só super-admin; o mesmo jsonb da dados_legais_publicos (razao_social, cnpj, site)`,
  'plataforma.sa_gravar_dados_legais(p_sid uuid, p jsonb)':
    `${SA}; só super-admin; exatamente razao_social, cnpj e site (22023), CHECKs (23514); idempotente (igual não muda nem audita); for update; audita antes e depois`,
  ...SA_PORTAL_CARGA,
  ...SA_PORTAL_LOGO,
  ...SA_PORTAL_OCULTAR_MARCA,
  ...SA_PORTAL_0102,
  ...SA_PORTAL_0103,
  ...SA_PORTAL_0113,
  ...SA_PORTAL_0117,
  ...SA_PORTAL_0121,
  ...SA_PORTAL_0122,
  ...SA_PORTAL_0128,
  ...SA_PORTAL_0137,
  ...SA_PORTAL_0140,
  ...SA_PORTAL_0149,
  // ADR 0047 (0086_plataforma_planos_troca_licencas; planos e licenças, telas 2 a 6 do portal; R-20261115-123000, item 1).
  // A licencas_do_tenant() é SECURITY INVOKER (só o macuxi_app, sob RLS): não entra aqui; se virar DEFINER, o caso do papel
  // da aplicação reprova.
  'plataforma.sa_listar_planos(p_sid uuid)': `${SA}; super-admin e admin do cliente; todos os planos vivos (ativos e inativos), por ordem e código; sem auditoria`,
  'plataforma.sa_assinatura_da_empresa(p_sid uuid, p_tenant uuid)':
    `${SA}; super-admin qualquer empresa; admin do cliente só a da sessão (outra = 42501, antes do P0002); ficha sem o valor; sem assinatura P0002`,
  'plataforma.sa_trocar_plano(p_sid uuid, p_tenant uuid, p jsonb)':
    `${SA}; só super-admin (admin do cliente 42501); idempotente por pedido_id (existente); abaixo do uso 22023 PLANO_ABAIXO_DO_USO e nada muda; ` +
    'liga módulos e nunca desliga; histórico e auditoria sem dado pessoal',
  // ADR 0068 (0100_plataforma_zerar_empresa; "Zerar dados" da empresa inteira ou por entidade; RN-PLA-12): só super-admin
  // (admin do cliente 42501, sessão inválida 28000); a regra é a plataforma.limpar_cadastros, sem EXECUTE para ninguém
  'plataforma.sa_pedir_previa_zerar(p_sid uuid, p_tenant uuid, p_id uuid, p_entidades text[] DEFAULT NULL::text[])':
    `${SA}; só super-admin; só grava o pedido da prévia (quem conta é o worker, fora do pool do portal); idempotente por p_id ` +
    '(id de outra empresa 23505); empresa inexistente P0002; entidades inválidas 22023',
  'plataforma.sa_ler_previa_zerar(p_sid uuid, p_tenant uuid, p_id uuid)':
    `${SA}; só super-admin; a prévia viva da empresa pelo id (null = nenhuma, vencida ou de outra empresa); bloqueio calculado na leitura`,
  'plataforma.sa_pedir_zerar(p_sid uuid, p_tenant uuid, p_id uuid, p_codigo text, p_entidades text[] DEFAULT NULL::text[])':
    `${SA}; só super-admin; código da licença conferido (22023); um em andamento por empresa e Hub parado (55000, código no hint); ` +
    'idempotente por p_id; audita tenant.zerar_pedido sem dado pessoal',
  'plataforma.sa_ler_zerar(p_sid uuid, p_tenant uuid)': `${SA}; só super-admin; o zerar mais recente da empresa (null = nenhum)`,
};

/** Funções de deploy (T-0093, ADR 0031 §5): SECURITY INVOKER, chamadas pela conexão de administração; ninguém mais executa. */
const SO_ADMINISTRACAO: readonly string[] = ['plataforma.criar_super_admin(jsonb)', 'plataforma.provisionar_tenant(jsonb)'];

/**
 * Funções SECURITY DEFINER que o worker (macuxi_worker) pode chamar. Os expurgos NÃO entram em
 * DEFINER_REVISADAS: se o macuxi_app puder executá-los, é grant errado e o caso do papel reprova.
 * Revisão: R-20261101-172531-engenheiro-software (T-0032).
 */
const DEFINER_REVISADAS_WORKER: Record<string, string> = {
  'integracao.expurgar_retencao(p_agora timestamp with time zone DEFAULT now(), p_limite integer DEFAULT 5000)':
    'retenção do Hub entre tenants; lote cascateia em lote_staging/lote_linha_erro; o expurgo não aborta por FK',
  'plataforma.expurgar_outbox(p_agora timestamp with time zone DEFAULT now(), p_limite integer DEFAULT 10000)':
    'retenção da outbox; evento pendente nunca sai; consumo e evento apagados na mesma transação; parâmetro limitado a 7..365',
  // T-0039 §2.3 passo 3 (0027; ADR 0022; R-20261105-040202-banco-dados): NÃO entra em DEFINER_REVISADAS (o app não executa)
  'plataforma.tenants_ativos()':
    'agendador das tarefas periódicas (ADR 0022): só ids dos tenants ativos (status ativo, deleted_at nulo), ordenados; nenhuma outra coluna',
  // T-0158 (0058, ADR 0043; R-20261110-154349-banco-dados): NÃO entra em DEFINER_REVISADAS (o app não executa)
  'plataforma.expurgar_diagnosticos(p_agora timestamp with time zone DEFAULT now(), p_limite integer DEFAULT 500)':
    'retenção LGPD de 90 dias (prints aguardando, 7 dias): apaga de fato o diagnóstico e o arquivo do print na mesma transação; devolve as chaves; p_limite 1..5000',
  // ADR 0052 (0072; Inativar, Backup e Excluir a empresa; RN-PLA-07..11): NÃO entram em DEFINER_REVISADAS (o app não executa);
  // o tenant sai sempre da linha do job, nunca de argumento (a tenant_esta_ativo só responde sim ou não)
  'plataforma.tenant_esta_ativo(p_tenant uuid)':
    'políticas despacho_outbox e despacho_email pulam a empresa inativa (RN-PLA-07): só o booleano (ativo e não apagado), nenhuma coluna',
  'plataforma.pegar_backup()': 'próximo backup em andamento sem concessão viva (skip locked; concessão de 10 min); devolve o job e as partes já confirmadas',
  'plataforma.tabelas_do_backup(p_backup uuid)':
    'ordem_do_backup (tabelas com tenant_id em ordem de FK, chave primária e colunas adiadas) só para backup em andamento',
  'plataforma.exportar_backup_pagina(p_backup uuid, p_tabela text, p_depois jsonb, p_limite integer)':
    'uma página keyset da tabela, só do tenant da linha do backup; tabela fora da ordem_do_backup 22023; p_limite 1..5000; renova a concessão',
  'plataforma.registrar_parte_backup(p_backup uuid, p_tabela text, p_linhas bigint, p_bytes bigint, p_sha256 text)':
    'confirma a parte (linhas, bytes, sha256 hex), idempotente por (backup, tabela); progresso até 90%; renova a concessão',
  'plataforma.fechar_backup(p_backup uuid, p_resultado jsonb)':
    'pronto (todas as partes, senão BACKUP_INCOMPLETO) ou falhou; consistente só se a empresa seguiu inativa (RN-PLA-08); expira em 30 dias; evento e auditoria; idempotente',
  'plataforma.backups_vencidos(p_limite integer)':
    'retenção (RN-PLA-11): só (backup_id, tenant_id) vencidos a apagar do bucket; nunca o da exclusão em andamento; p_limite 1..500',
  'plataforma.marcar_backup_apagado(p_backup uuid)': 'situação apagado (o registro fica) só se vencido pela mesma regra da backups_vencidos (55000); idempotente',
  'plataforma.pegar_exclusao()': 'próxima exclusão em andamento sem concessão viva (skip locked; concessão de 10 min)',
  'plataforma.executar_exclusao(p_exclusao uuid)':
    'etapa banco: reconfere a exclusao_bloqueada (RN-PLA-09), excluir_tenant, empresa_excluida (código nunca reaproveitado, RN-PLA-10), backup guardado 90 dias; idempotente',
  'plataforma.fechar_exclusao(p_exclusao uuid, p_resultado jsonb)':
    'concluida só na etapa arquivos (backup guardado 90 dias a contar daqui); falhou só na etapa banco (empresa intacta); idempotente',
  // 0079 (T-0174, ADR 0058; fotos em lote): laço de trabalhos sob demanda; NÃO entram em DEFINER_REVISADAS (o app só lê e insere)
  'plataforma.trabalho_reservar(p_processo text, p_trava_s integer)':
    'reserva o próximo trabalho pendente de tenant ativo (skip locked) com trava de p_trava_s; devolve só id, tenant, módulo, nome, alvo, tentativas e fatias',
  'plataforma.trabalho_devolver(p_id uuid, p_processo text, p_resultado text, p_erro text, p_espera_s integer)':
    'devolve o trabalho do próprio processo (concluído, falhou ou de novo após p_espera_s); erro só como código; false se a trava não é mais dele',
  'plataforma.trabalho_renovar(p_id uuid, p_processo text, p_trava_s integer)':
    'estende a trava entre os itens só se o trabalho ainda é do processo; false = não é mais dele',
  // 0089 (rastreamento; retenção de R-20261116-110200-alexandre): NÃO entra em DEFINER_REVISADAS (o app não executa)
  'core.expurgar_rastreamento(p_agora timestamp with time zone DEFAULT now(), p_limite integer DEFAULT 10000)':
    'retenção LGPD: apaga de fato ponto_trajeto com mais de 90 dias e deslocamento_dia com mais de 5 anos, em lote (skip locked); devolve só tenant e contagens; p_limite 1..50000',
  // 0100 (ADR 0068, Zerar dados): NÃO entram em DEFINER_REVISADAS (o app não executa); o tenant sai sempre da linha do job
  'plataforma.pegar_zerar()':
    'fecha falhou ZERAR_FALHOU o pegado 3 vezes sem fechar e reserva o próximo em andamento sem concessão viva (skip locked; concessão de 10 min); devolve só (id, empresa_id)',
  'plataforma.executar_zerar(p_zerar uuid)':
    'reconfere exclusão, outro zerar, backup e Hub (fecha falhou com o código, nada muda) e roda a limpar_cadastros com cópia na mesma transação; fecha concluido',
  'plataforma.fechar_zerar(p_zerar uuid, p_erro_codigo text)': 'fecha falhou com o código (formato do contrato); idempotente; audita tenant.zerar_falhou',
  'plataforma.expurgar_zerar(p_limite integer)': 'apaga a cópia dos zerar vencidos (7 dias) e marca expurgado_em; devolve quantos',
  'plataforma.pegar_previa_zerar()':
    'apaga as prévias vencidas, fecha falhou ZERAR_FALHOU a pegada 3 vezes sem fechar e reserva a próxima (skip locked; concessão de 2 min); devolve só (id, empresa_id)',
  'plataforma.executar_previa_zerar(p_previa uuid)':
    'conta a limpar_cadastros no modo simular numa subtransação desfeita (sem cópia e sem a trava do Hub) e fecha pronta; erro = falhou ZERAR_FALHOU; idempotente',
  // 0110 (T-0200, RN-CORE-81; desenho fotos-cliente §3 e §4.3): expurgo dos bytes das fotos descartadas; NÃO entram em
  // DEFINER_REVISADAS (o app não executa); olham descartado_em, nunca só deleted_at (o "zerar dados" não leva bytes)
  'plataforma.arquivos_descartados(p_limite integer)':
    'só (id, tenant_id, chave) de arquivo core/pdv/cliente_foto descartado com bytes ainda na guarda, mais antigos primeiro; p_limite 1..1000',
  'plataforma.marcar_bytes_removidos(p_ids uuid[])':
    'grava bytes_removidos_em só nos ids descartados (mesmo filtro) ainda sem marca; devolve quantos; até 1000 ids; idempotente',
};

/**
 * Índices únicos SEM tenant_id em tabela de tenant, pelo nome (schema.indice), cada um com o motivo.
 * Exceção nominal, sem regex: índice novo sem tenant_id reprova até ser revisado e listado aqui.
 */
const INDICES_UNICOS_GLOBAIS: Record<string, string> = {
  // Global de propósito: autenticar_chave procura a chave ANTES de se saber o tenant (com
  // (tenant_id, hash_chave) seria seq scan entre tenants). O hash é HMAC-SHA256 com o pepper do
  // servidor sobre chave gerada pelo servidor: nenhum tenant escolhe o valor, colisão impraticável
  // e o 23505 nunca chega ao cliente. CONDIÇÃO: a exceção cai se o Hub aceitar chave escolhida pelo
  // cliente ("traga sua chave"). Revisão: R-20261101-172531-engenheiro-software (T-0032).
  'integracao.credencial_hash_uk':
    'HMAC-SHA256 (pepper do servidor) de chave gerada pelo servidor; cai se o Hub aceitar chave escolhida pelo cliente',
  // T-0158 (0058, ADR 0043; R-20261110-154349-banco-dados): protocolo legível global ("nº 0042") só da sequência
  // plataforma.diagnostico_protocolo_seq; o macuxi_app não tem INSERT na coluna. CONDIÇÃO: cai se o protocolo vier do aparelho/tenant.
  'plataforma.diagnostico_protocolo_uk':
    'protocolo só da plataforma.diagnostico_protocolo_seq (sem INSERT do app na coluna); nenhum tenant escolhe o valor, colisão impossível, nada a descobrir de outro tenant',
  // T-0209 (0111, ADR 0078 D1/D2): 1 usuário = 1 empresa, decisão do dono do produto (R-20261128-002948). A colisão revela só
  // "o e-mail existe em outra empresa" ao admin que cadastra (409 USUARIO_EMAIL_EM_OUTRA_EMPRESA, auditado); o login não vira
  // oráculo (mesma resposta e mesmo tempo). Parcial: fora o apagado e o provisório @sem-email.invalid (RN-CORE-58).
  'core.usuario_email_global_uk':
    'e-mail normalizado único entre as empresas (ADR 0078, decisão do dono); a colisão só aparece ao admin no cadastro (409 auditado), nunca no login',
  // Frente F (0130, ADR 0092, RN-INT-35): login do integrador maxPedido é gerado exclusivamente pelo servidor (prefixo mx_compat_<codigo>)
  // para identificar o tenant em POST /compat/maxpedido/Login antes do contexto de tenant; nenhum tenant escolhe o valor e o login
  // falho responde em tempo constante (dummy Argon2id) sem oráculo.
  'integracao.compat_credencial_login_uk':
    'login gerado pelo servidor para POST /compat/maxpedido/Login antes do contexto de tenant (ADR 0092, RN-INT-35); nenhum tenant escolhe o valor e a autenticação usa tempo constante sem oráculo',
};

type Definer = { assinatura: string; config: string[] | null; publico: boolean };

/** Funções SECURITY DEFINER dos schemas de domínio que o papel executa (direto ou via PUBLIC). */
async function definerExecutaveis(admin: pg.Client, papel: string, schemas: string[]): Promise<Definer[]> {
  const r = await admin.query<Definer>(
    `select n.nspname || '.' || p.proname || '(' || pg_get_function_arguments(p.oid) || ')' as assinatura,
            p.proconfig as config,
            coalesce(exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'), false) as publico
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and n.nspname = any($2) and has_function_privilege($1, p.oid, 'EXECUTE')`,
    [papel, schemas],
  );
  return r.rows;
}

/**
 * 0079: depois do merge da cadeia de migrações (#352), tirar daqui.
 * Única tolerância nominal da lista do worker: estas 3 só deixam de ser exigidas enquanto NÃO existirem no banco.
 * Qualquer outra função da lista continua exigida (apagada ou renomeada reprova).
 */
const DEFINER_WORKER_TOLERADAS_0079 = [
  'plataforma.trabalho_reservar(p_processo text, p_trava_s integer)',
  'plataforma.trabalho_devolver(p_id uuid, p_processo text, p_resultado text, p_erro text, p_espera_s integer)',
  'plataforma.trabalho_renovar(p_id uuid, p_processo text, p_trava_s integer)',
];

/** Das toleradas da 0079, as que ainda não existem no banco (mesmo formato de assinatura de definerExecutaveis). */
async function toleradas0079Ausentes(admin: pg.Client, schemas: string[]): Promise<Set<string>> {
  const r = await admin.query<{ assinatura: string }>(
    `select n.nspname || '.' || p.proname || '(' || pg_get_function_arguments(p.oid) || ')' as assinatura
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = any($1)`,
    [schemas],
  );
  const existentes = new Set(r.rows.map((x) => x.assinatura));
  return new Set(DEFINER_WORKER_TOLERADAS_0079.filter((a) => !existentes.has(a)));
}

/** Só as revisadas, todas com search_path fixo e nenhuma executável por PUBLIC; `ausentes` tira da lista esperada só as nomeadas acima. */
function conferirDefiner(funcoes: Definer[], revisadas: Record<string, string>, ausentes?: Set<string>): void {
  const esperadas = Object.keys(revisadas).filter((a) => !ausentes?.has(a));
  expect(funcoes.map((x) => x.assinatura).sort()).toEqual(esperadas.sort());
  for (const f of funcoes) {
    expect(f.config?.some((c) => c.startsWith('search_path=')), `${f.assinatura} sem search_path fixo`).toBe(true);
    expect(f.publico, `${f.assinatura} executável por PUBLIC`).toBe(false);
  }
}

const COLUNAS_COMUNS: Record<string, string> = {
  id: 'uuid',
  tenant_id: 'uuid',
  created_at: 'timestamp with time zone',
  updated_at: 'timestamp with time zone',
  deleted_at: 'timestamp with time zone',
  external_id: 'text',
};

describe.skipIf(semBanco())('S0-023/S0-028 conformidade do banco para o isolamento multi-tenant', () => {
  let admin: pg.Client;
  let app: pg.Client;
  let tabelas: Tabela[] = [];
  let schemas: string[] = [];

  beforeAll(async () => {
    admin = await conectar(banco().urlAdmin);
    app = await conectar(banco().urlApp);
    tabelas = await tabelasDoCatalogo(admin);
    schemas = await schemasDeDominio(admin);
  });
  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  describe('S0-023 regra 5: campos comuns, RLS forçado e política por tenant', () => {
    it('schemas plataforma e core existem', () => {
      expect(schemas).toEqual(expect.arrayContaining(['plataforma', 'core']));
    });

    it('tabela sem tenant_id só se declarada em TABELAS_SEM_TENANT_ID', () => {
      const sem = tabelas.filter((t) => !t.temTenant).map((t) => t.nome);
      expect(sem.filter((n) => !(n in TABELAS_SEM_TENANT_ID))).toEqual([]);
    });

    it('TABELAS_SO_POR_FUNCAO: só tabelas que existem, sem tenant_id e declaradas em TABELAS_SEM_TENANT_ID (tabela de tenant não se esconde na lista)', () => {
      const porNome = new Map(tabelas.map((t) => [t.nome, t]));
      const problemas: string[] = [];
      for (const n of SO_POR_FUNCAO) {
        const t = porNome.get(n);
        if (!t) problemas.push(`${n}: não existe (lista velha)`);
        else if (t.temTenant) problemas.push(`${n}: tem tenant_id, precisa de política por tenant`);
        if (!(n in TABELAS_SEM_TENANT_ID)) problemas.push(`${n}: fora de TABELAS_SEM_TENANT_ID`);
      }
      expect(problemas).toEqual([]);
    });

    it('T-0094 plataforma.email_saida (0040, ADR 0032): RLS forçado; app só SELECT e INSERT; worker SELECT e UPDATE só nas colunas do despacho; portal e PUBLIC nada; ninguém apaga', async () => {
      const t = 'plataforma.email_saida';
      const rls = await admin.query<{ ligado: boolean; forcado: boolean }>('select relrowsecurity as ligado, relforcerowsecurity as forcado from pg_class where oid = $1::regclass', [t]);
      expect(rls.rows[0]).toEqual({ ligado: true, forcado: true });
      const privs = async (papel: string) => {
        const tem: string[] = [];
        for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
          if ((await admin.query<{ tem: boolean }>('select has_table_privilege($1, $2::regclass, $3) as tem', [papel, t, priv])).rows[0]!.tem) tem.push(priv);
        }
        return tem;
      };
      expect(await privs(PAPEL)).toEqual(['SELECT', 'INSERT']);
      expect(await privs(PAPEL_WORKER)).toEqual(['SELECT']);
      expect(await privs(PAPEL_PORTAL)).toEqual([]);
      const colunasWorker = await admin.query<{ coluna: string }>(
        `select a.attname as coluna from pg_attribute a
          where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege($2, a.attrelid, a.attnum, 'UPDATE')
          order by 1`,
        [t, PAPEL_WORKER],
      );
      expect(colunasWorker.rows.map((x) => x.coluna)).toEqual(['carga', 'enviado_em', 'falhou_em', 'proxima_tentativa_em', 'tentativas', 'ultimo_erro']);
      const publico = await admin.query<{ n: number }>("select count(*)::int as n from information_schema.role_table_grants where table_schema = 'plataforma' and table_name = 'email_saida' and grantee = 'PUBLIC'");
      expect(publico.rows[0]!.n).toBe(0);
    });

    it('TABELAS_SO_POR_FUNCAO: nenhuma política nem privilégio de tabela para o app, o worker ou PUBLIC', async () => {
      const problemas: string[] = [];
      for (const n of SO_POR_FUNCAO) {
        const pols = await admin.query<{ nome: string; roles: string[] }>(
          `select policyname as nome, roles::text[] as roles from pg_policies where schemaname || '.' || tablename = $1`,
          [n],
        );
        for (const p of pols.rows) {
          const abertos = p.roles.filter((r) => r === PAPEL || r === PAPEL_WORKER || r === 'public');
          if (abertos.length) problemas.push(`${n}: política ${p.nome} para ${abertos.join(', ')}`);
        }
        for (const papel of [PAPEL, PAPEL_WORKER]) {
          for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
            const r = await admin.query<{ tem: boolean }>('select has_table_privilege($1, $2::regclass, $3) as tem', [papel, n, priv]);
            if (r.rows[0]!.tem) problemas.push(`${n}: ${priv} para ${papel}`);
          }
        }
      }
      expect(problemas).toEqual([]);
      // e o app, de fato, não lê (42501 direto, sem grant)
      const ler = await tentar(app, A, () => app.query('select count(*) from plataforma.super_admin'));
      expect(ler.ok ? 'leu plataforma.super_admin!' : ler.codigo).toBe('42501');
    });

    it('toda tabela tem os campos comuns com o tipo certo (tenant_id e id NOT NULL)', async () => {
      const faltas: string[] = [];
      for (const t of tabelas) {
        const r = await admin.query<{ attname: string; tipo: string; nn: boolean }>(
          `select a.attname, format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as nn
             from pg_attribute a where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped`,
          [t.sql],
        );
        const cols = new Map(r.rows.map((x) => [x.attname, x]));
        for (const [col, tipo] of Object.entries(COLUNAS_COMUNS)) {
          if (col === 'tenant_id' && !t.temTenant) continue;
          const c = cols.get(col);
          if (!c) faltas.push(`${t.nome}.${col} ausente`);
          else if (c.tipo !== tipo) faltas.push(`${t.nome}.${col} é ${c.tipo}, esperado ${tipo}`);
          else if ((col === 'id' || col === 'tenant_id') && !c.nn) faltas.push(`${t.nome}.${col} aceita NULL`);
        }
      }
      expect(faltas).toEqual([]);
    });

    it('toda tabela tem RLS ligado E forçado (o dono também obedece)', async () => {
      const r = await admin.query<{ nome: string; rls: boolean; force: boolean }>(
        `select n.nspname || '.' || c.relname as nome, c.relrowsecurity as rls, c.relforcerowsecurity as force
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and n.nspname = any($1)`,
        [schemas],
      );
      expect(r.rows.filter((x) => !x.rls || !x.force).map((x) => x.nome)).toEqual([]);
      expect(r.rows.length).toBe(tabelas.length);
    });

    it('toda tabela (exceto as de TABELAS_SO_POR_FUNCAO) tem política para o papel da aplicação, comparando tenant_id (ou id, no tenant) com plataforma.tenant_atual(), no USING e no WITH CHECK', async () => {
      const r = await admin.query<{ nome: string; roles: string[]; cmd: string; qual: string | null; wc: string | null; permissiva: string }>(
        `select schemaname || '.' || tablename as nome, roles::text[] as roles, cmd, qual, with_check as wc, permissive as permissiva
           from pg_policies where schemaname = any($1)`,
        [schemas],
      );
      const problemas: string[] = [];
      for (const t of tabelas) {
        // só as de TABELAS_SO_POR_FUNCAO ficam sem política para o app (provado no caso acima); nenhuma outra
        if (SO_POR_FUNCAO.has(t.nome) && !t.temTenant) continue;
        const pols = r.rows.filter((p) => p.nome === t.nome && (p.roles.includes(PAPEL) || p.roles.includes('public')));
        const coluna = t.temTenant ? 'tenant_id' : 'id';
        const boa = (txt: string | null) => !!txt && txt.includes(coluna) && txt.includes('tenant_atual()');
        if (pols.length === 0) problemas.push(`${t.nome}: sem política para ${PAPEL}`);
        for (const p of pols) {
          if (p.permissiva !== 'PERMISSIVE' && p.permissiva !== 'RESTRICTIVE') problemas.push(`${t.nome}: tipo de política ${p.permissiva}`);
          if (!boa(p.qual)) problemas.push(`${t.nome}: USING não filtra por ${coluna} = tenant_atual(): ${p.qual}`);
          if (p.cmd !== 'SELECT' && p.cmd !== 'DELETE' && !boa(p.wc ?? p.qual)) problemas.push(`${t.nome}: WITH CHECK sem tenant: ${p.wc}`);
          if (/\btrue\b|\bor\b/i.test(`${p.qual ?? ''} ${p.wc ?? ''}`)) problemas.push(`${t.nome}: política com "true"/"or" pode abrir a tabela: ${p.qual}`);
        }
      }
      expect(problemas).toEqual([]);
    });

    it('índices únicos das tabelas de tenant incluem tenant_id (exceto a chave primária id e os de INDICES_UNICOS_GLOBAIS)', async () => {
      const r = await admin.query<{ nome: string; indice: string; def: string; pk: boolean }>(
        `select n.nspname || '.' || c.relname as nome, n.nspname || '.' || i.relname as indice, pg_get_indexdef(x.indexrelid) as def, x.indisprimary as pk
           from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class c on c.oid = x.indrelid
           join pg_namespace n on n.oid = c.relnamespace
          where x.indisunique and n.nspname = any($1)`,
        [schemas],
      );
      const comTenant = new Set(tabelas.filter((t) => t.temTenant).map((t) => t.nome));
      const semTenant = r.rows.filter((x) => comTenant.has(x.nome) && !x.pk && !/\(tenant_id[,)]/.test(x.def));
      const globais = semTenant.filter((x) => !(x.indice in INDICES_UNICOS_GLOBAIS)).map((x) => x.def);
      // um único global entre tenants deixa A descobrir dado de B por colisão (e impede A de cadastrar)
      expect(globais).toEqual([]);
      // exceção que não casa mais com um único global é lista velha: sai da lista
      const usadas = new Set(semTenant.map((x) => x.indice));
      expect(Object.keys(INDICES_UNICOS_GLOBAIS).filter((n) => !usadas.has(n))).toEqual([]);
    });
  });

  describe('S0-028 o papel da aplicação não tem como contornar o RLS', () => {
    it('atributos: sem SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION', async () => {
      const r = await admin.query('select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit from pg_roles where rolname = $1', [PAPEL]);
      expect(r.rows[0]).toMatchObject({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false });
    });

    it('não herda papel privilegiado (pertença a papéis, recursiva)', async () => {
      const r = await admin.query<{ rolname: string }>(
        `with recursive acima(oid) as (
           select roleid from pg_auth_members where member = (select oid from pg_roles where rolname = $1)
           union select m.roleid from pg_auth_members m join acima on m.member = acima.oid)
         select r.rolname from acima join pg_roles r on r.oid = acima.oid
          where r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolname in ('pg_read_all_data', 'pg_write_all_data', 'pg_database_owner')`,
        [PAPEL],
      );
      expect(r.rows.map((x) => x.rolname)).toEqual([]);
    });

    it('não é dono de schema, tabela, view, sequência ou função dos schemas de domínio', async () => {
      const r = await admin.query<{ objeto: string }>(
        `select 'schema ' || nspname as objeto from pg_namespace where nspowner = (select oid from pg_roles where rolname = $1) and nspname = any($2)
         union all
         select 'rel ' || n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relowner = (select oid from pg_roles where rolname = $1) and n.nspname = any($2)
         union all
         select 'fn ' || n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where p.proowner = (select oid from pg_roles where rolname = $1) and n.nspname = any($2)`,
        [PAPEL, schemas],
      );
      expect(r.rows.map((x) => x.objeto)).toEqual([]);
    });

    it('sem TRUNCATE (ignora RLS), REFERENCES nem TRIGGER em nenhuma tabela; sem CREATE nos schemas', async () => {
      const problemas: string[] = [];
      for (const t of tabelas) {
        for (const priv of ['TRUNCATE', 'REFERENCES', 'TRIGGER']) {
          const r = await admin.query<{ tem: boolean }>('select has_table_privilege($1, $2, $3) as tem', [PAPEL, t.sql, priv]);
          if (r.rows[0]!.tem) problemas.push(`${priv} em ${t.nome}`);
        }
      }
      for (const s of [...schemas, 'public']) {
        const r = await admin.query<{ tem: boolean }>('select has_schema_privilege($1, $2, $3) as tem', [PAPEL, s, 'CREATE']);
        if (r.rows[0]!.tem) problemas.push(`CREATE no schema ${s}`);
      }
      expect(problemas).toEqual([]);
      const truncar = await tentar(app, A, () => app.query('truncate core.carteira'));
      expect(truncar.ok ? 'TRUNCATE passou!' : truncar.codigo).toBe('42501');
    });

    it.each([
      ['SET ROLE para o admin', 'set local role postgres'],
      ['SET SESSION AUTHORIZATION', 'set session authorization postgres'],
      ['desligar RLS da tabela', 'alter table core.usuario disable row level security'],
      ['tirar o FORCE', 'alter table core.usuario no force row level security'],
      ['trocar a política', 'alter policy isolamento_tenant on core.usuario using (true)'],
      ['criar política aberta', 'create policy aberta on core.usuario for select to macuxi_app using (true)'],
      ['redefinir tenant_atual()', "create or replace function plataforma.tenant_atual() returns uuid language sql as $$ select null::uuid $$"],
      ['criar view no schema', 'create view core.todos as select * from core.usuario'],
    ])('atalho negado: %s', async (_r, sql) => {
      const r = await tentar(app, A, () => app.query(sql));
      expect(r.ok ? `passou: ${sql}` : r.codigo).toBe('42501');
    });

    it('row_security = off não devolve tudo: a consulta afetada por política dá erro', async () => {
      const r = await tentar(app, A, async () => {
        await app.query('set local row_security = off');
        return (await app.query<{ n: number }>('select count(*)::int as n from core.usuario')).rows[0]!.n;
      });
      expect(r.ok ? `devolveu ${r.valor} linhas` : r.codigo).toBe('42501');
    });

    it('funções SECURITY DEFINER executáveis pelo papel: só as revisadas, com search_path fixo e sem EXECUTE para PUBLIC', async () => {
      conferirDefiner(await definerExecutaveis(admin, PAPEL, schemas), DEFINER_REVISADAS);
    });

    it('funções SECURITY DEFINER executáveis pelo worker (macuxi_worker): só as revisadas, com search_path fixo e sem EXECUTE para PUBLIC', async () => {
      // 0079: depois do merge da cadeia de migrações (#352), tirar daqui (só as 3 trabalho_* toleradas enquanto não existirem)
      conferirDefiner(await definerExecutaveis(admin, PAPEL_WORKER, schemas), DEFINER_REVISADAS_WORKER, await toleradas0079Ausentes(admin, schemas));
    });

    it('T-0091 funções SECURITY DEFINER executáveis pelo portal (macuxi_portal): só as sa_* revisadas, com search_path fixo e sem EXECUTE para PUBLIC', async () => {
      conferirDefiner(await definerExecutaveis(admin, PAPEL_PORTAL, schemas), DEFINER_REVISADAS_PORTAL);
    });

    it('T-0091 pelo catálogo: toda plataforma.sa_* tem EXECUTE só para o dono e o macuxi_portal (nem PUBLIC, nem app, nem worker); a interna, só o dono', async () => {
      const r = await admin.query<{ nome: string; assinatura: string; dono: string; grantees: string[] }>(
        `select p.proname as nome, p.oid::regprocedure::text as assinatura, pg_get_userbyid(p.proowner) as dono,
                coalesce((select array_agg(distinct case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end)
                            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.privilege_type = 'EXECUTE'), '{}')::text[] as grantees
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'plataforma' and starts_with(p.proname, 'sa_')
          order by 2`,
      );
      // o catálogo e a lista revisada têm o mesmo tamanho (sa_* nova sem revisão reprova aqui e no caso acima)
      expect(r.rows.filter((f) => !SA_INTERNAS.has(f.nome)).length).toBe(Object.keys(DEFINER_REVISADAS_PORTAL).length);
      const problemas: string[] = [];
      for (const f of r.rows) {
        const interna = SA_INTERNAS.has(f.nome);
        const esperados = interna ? [f.dono] : [f.dono, PAPEL_PORTAL].sort();
        if (JSON.stringify([...f.grantees].sort()) !== JSON.stringify(esperados)) problemas.push(`${f.assinatura}: EXECUTE para ${f.grantees.join(', ')}`);
        for (const papel of [PAPEL, PAPEL_WORKER, PAPEL_PORTAL]) {
          const t = await admin.query<{ tem: boolean }>(`select has_function_privilege($1, $2::regprocedure, 'EXECUTE') as tem`, [papel, f.assinatura]);
          const deve = papel === PAPEL_PORTAL && !interna;
          if (t.rows[0]!.tem !== deve) problemas.push(`${f.assinatura}: ${papel} ${deve ? 'não executa' : 'executa'}`);
        }
      }
      expect(problemas).toEqual([]);
    });

    it('T-0093 funções de deploy (criar_super_admin, provisionar_tenant): existem, SECURITY INVOKER, EXECUTE só para o dono (nem PUBLIC, app, worker ou portal)', async () => {
      const problemas: string[] = [];
      for (const assinatura of SO_ADMINISTRACAO) {
        const r = await admin.query<{ definer: boolean; dono: string; grantees: string[] }>(
          `select p.prosecdef as definer, pg_get_userbyid(p.proowner) as dono,
                  coalesce((select array_agg(distinct case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end)
                              from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.privilege_type = 'EXECUTE'), '{}')::text[] as grantees
             from pg_proc p where p.oid = to_regprocedure($1)`,
          [assinatura],
        );
        if (r.rows.length !== 1) {
          problemas.push(`${assinatura}: não existe`);
          continue;
        }
        const f = r.rows[0]!;
        if (f.definer) problemas.push(`${assinatura}: SECURITY DEFINER`);
        if (JSON.stringify(f.grantees) !== JSON.stringify([f.dono])) problemas.push(`${assinatura}: EXECUTE para ${f.grantees.join(', ')}`);
        for (const papel of [PAPEL, PAPEL_WORKER, PAPEL_PORTAL]) {
          const t = await admin.query<{ tem: boolean }>(`select has_function_privilege($1, $2::regprocedure, 'EXECUTE') as tem`, [papel, assinatura]);
          if (t.rows[0]!.tem) problemas.push(`${assinatura}: ${papel} executa`);
        }
      }
      expect(problemas).toEqual([]);
    });

    it('T-0093 as 14 sa_* do convite, do TOTP e do desafio (0035) e a sa_registrar_auditoria de 5 argumentos não existem mais (0039)', async () => {
      const r = await admin.query<{ nome: string }>(
        `select p.oid::regprocedure::text as nome from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'plataforma' and (p.proname = any($1) or (p.proname = 'sa_registrar_auditoria' and p.pronargs = 5))`,
        [['sa_existe', 'sa_criar_primeiro', 'sa_para_login', 'sa_por_id', 'sa_registrar_falha', 'sa_registrar_sucesso', 'sa_gravar_totp_pendente', 'sa_confirmar_totp', 'sa_marcar_passo', 'sa_usar_recuperacao', 'sa_regerar_recuperacao', 'sa_abrir_desafio', 'sa_ver_desafio', 'sa_abrir_sessao']],
      );
      expect(r.rows.map((x) => x.nome)).toEqual([]);
    });

    it('views legíveis pelo papel usam security_invoker (senão rodam como o dono e ignoram RLS); matviews não são legíveis', async () => {
      const r = await admin.query<{ nome: string; tipo: string; opcoes: string[] | null }>(
        `select n.nspname || '.' || c.relname as nome, c.relkind::text as tipo, c.reloptions as opcoes
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('v', 'm') and n.nspname = any($2) and has_table_privilege($1, c.oid, 'SELECT')`,
        [PAPEL, schemas],
      );
      const inseguras = r.rows.filter((v) => v.tipo === 'm' || !(v.opcoes ?? []).some((o) => /^security_invoker=(true|on|1)$/i.test(o)));
      expect(inseguras.map((v) => v.nome)).toEqual([]);
    });
  });

  describe('T-0091 o papel do portal (macuxi_portal) só chega às sa_*', () => {
    it('atributos: sem SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION', async () => {
      const r = await admin.query('select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication from pg_roles where rolname = $1', [PAPEL_PORTAL]);
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0]).toMatchObject({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false });
    });

    it('não é membro de papel nenhum (nem do macuxi_manutencao, nem do macuxi_app)', async () => {
      const r = await admin.query<{ rolname: string }>(
        `select r.rolname from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = (select oid from pg_roles where rolname = $1)`,
        [PAPEL_PORTAL],
      );
      expect(r.rows.map((x) => x.rolname)).toEqual([]);
    });

    it('não é dono de schema, tabela, view, sequência, função ou tipo', async () => {
      const r = await admin.query<{ objeto: string }>(
        `select 'schema ' || nspname as objeto from pg_namespace where nspowner = (select oid from pg_roles where rolname = $1)
         union all select 'rel ' || c.oid::regclass::text from pg_class c where c.relowner = (select oid from pg_roles where rolname = $1)
         union all select 'fn ' || p.oid::regprocedure::text from pg_proc p where p.proowner = (select oid from pg_roles where rolname = $1)
         union all select 'tipo ' || t.oid::regtype::text from pg_type t where t.typowner = (select oid from pg_roles where rolname = $1)`,
        [PAPEL_PORTAL],
      );
      expect(r.rows.map((x) => x.objeto)).toEqual([]);
    });

    it('nenhum grant de tabela, view, sequência ou coluna (catálogo e information_schema); nenhum privilégio efetivo em tabela', async () => {
      const acl = await admin.query<{ objeto: string }>(
        `select c.oid::regclass::text || ' ' || a.privilege_type as objeto
           from pg_class c cross join lateral aclexplode(c.relacl) a
          where a.grantee = (select oid from pg_roles where rolname = $1)
         union all
         select c.oid::regclass::text || '.' || t.attname || ' ' || a.privilege_type
           from pg_attribute t join pg_class c on c.oid = t.attrelid cross join lateral aclexplode(t.attacl) a
          where a.grantee = (select oid from pg_roles where rolname = $1)`,
        [PAPEL_PORTAL],
      );
      expect(acl.rows.map((x) => x.objeto)).toEqual([]);
      const rtg = await admin.query<{ n: number }>('select count(*)::int as n from information_schema.role_table_grants where grantee = $1', [PAPEL_PORTAL]);
      expect(rtg.rows[0]!.n).toBe(0);
      const efetivos: string[] = [];
      for (const t of tabelas) {
        const r = await admin.query<{ tem: boolean }>(
          `select has_table_privilege($1, $2, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as tem`,
          [PAPEL_PORTAL, t.sql],
        );
        if (r.rows[0]!.tem) efetivos.push(t.nome);
      }
      expect(efetivos).toEqual([]);
    });

    it('schemas: só USAGE no plataforma; nenhum CREATE (nem no public)', async () => {
      const problemas: string[] = [];
      for (const s of [...schemas, 'public']) {
        const r = await admin.query<{ uso: boolean; criar: boolean }>(
          `select has_schema_privilege($1, $2, 'USAGE') as uso, has_schema_privilege($1, $2, 'CREATE') as criar`,
          [PAPEL_PORTAL, s],
        );
        if (r.rows[0]!.criar) problemas.push(`CREATE no schema ${s}`);
        if (s !== 'public' && r.rows[0]!.uso !== (s === 'plataforma')) problemas.push(`USAGE no schema ${s}: ${r.rows[0]!.uso}`);
      }
      expect(problemas).toEqual([]);
    });

    it('diagnóstico S0-028 do @macuxi/db também aprova o papel (sem superusuário, sem ignorar RLS, sem tabela própria)', async () => {
      expect(await diagnosticarPapelApp(admin, PAPEL_PORTAL)).toEqual({ superusuario: false, ignoraRls: false, tabelasDeQueEDono: [] });
    });
  });

  describe('perfis do banco = PERFIS do @macuxi/platform-sdk', () => {
    it('platform-sdk tem os 7 perfis do doc 03 e não tem os nomes da Fase M', () => {
      expect([...PERFIS].sort()).toEqual(['admin', 'analista', 'assistente', 'gerente', 'promotor', 'supervisor', 'vendedor']);
      for (const faseM of ['manager', 'seller', 'analyst', 'bko_assistant']) expect(PERFIS as readonly string[]).not.toContain(faseM);
    });

    // 0041 (ADR 0033, RN-CORE-35) §5/§11: plataforma.perfil_modulo.perfil virou o CÓDIGO do perfil do tenant — sai o CHECK
    // perfil_modulo_perfil_valido, entra a FK perfil_modulo_perfil_fk; nome da Fase M (ou fora do formato) não existe em
    // plataforma.perfil e cai na FK (23503). core.usuario.perfil segue com o CHECK dos 7 (23514).
    it.each([
      ['core.usuario', '23514', (perfil: string, i: number) => [`insert into core.usuario (tenant_id, nome, email, perfil) values ($1, 'Perfil', $2, $3)`, [A, `perfil-${i}@exemplo.com.br`, perfil]] as const],
      ['plataforma.perfil_modulo', '23503', (perfil: string, i: number) => [`insert into plataforma.perfil_modulo (tenant_id, perfil, modulo) values ($1, $2, $3)`, [A, perfil, `modulo-perfil-${i}`]] as const],
    ])('%s aceita cada perfil do platform-sdk e recusa os da Fase M (%s)', async (_t, codigo, montar) => {
      for (const [i, perfil] of PERFIS.entries()) {
        const [sql, params] = montar(perfil, i);
        const r = await tentar(app, A, () => app.query(sql, [...params]));
        expect(r.ok, `${perfil}: ${r.ok ? '' : r.mensagem}`).toBe(true);
      }
      for (const [i, perfil] of ['manager', 'seller', 'analyst', 'bko_assistant', 'Gerente', ''].entries()) {
        const [sql, params] = montar(perfil, 100 + i);
        const r = await tentar(app, A, () => app.query(sql, [...params]));
        expect(r.ok ? `aceitou ${perfil}` : r.codigo, perfil).toBe(codigo);
      }
    });
  });
});
