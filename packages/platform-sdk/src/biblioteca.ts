/**
 * Regras puras e contratos da Biblioteca de Conhecimento (`biblioteca.macuxifdv.com.br`)
 * e do Suporte Técnico (`suporte@macuxifdv.com.br`) — T-0251 / Paridade 1:1 com T-0239 (ERP).
 *
 * - RN-BIB-01: todo usuário ativo do Time (vendedor, promotor, supervisor, gerente, assistente,
 *   operador, analista, admin e superadmin) autentica na Biblioteca usando apenas E-mail + Senha
 *   (sem Código da empresa), preservando RN-CORE-33 no BKO e na Plataforma.
 * - RN-BIB-02: todo o Time vê o grupo `Sistemas` (`Todos`, `E-mail`, `ERP`, `FDV`);
 *   SOMENTE `analista`, `admin`, `administrador` e `superadmin` veem o grupo `Técnico`.
 *   O filtro ocorre ANTES da listagem, do ranking e da síntese da busca (zero vazamento).
 */
import { z } from 'zod';

export const URL_BIBLIOTECA_OFICIAL = 'https://biblioteca.macuxifdv.com.br';
export const EMAIL_SUPORTE_TECNICO = 'suporte@macuxifdv.com.br';

export const CATEGORIAS_SISTEMAS_BIBLIOTECA = ['E-mail', 'ERP', 'FDV'] as const;

export const MANUAIS_TECNICOS_ORDEM_ALFABETICA = [
  'Configuração de APIs',
  'Dados sobre sistemas',
  'Instalação e 1º acesso',
  'Troca de banco de dados',
  'Troca de e-mail',
  'Troca de VM',
] as const;

export const PERFIS_TIME_BIBLIOTECA = [
  'vendedor',
  'promotor',
  'supervisor',
  'gerente',
  'assistente',
  'operador',
  'financeiro',
  'faturamento',
  'analista',
  'consulta_equipe',
  'admin',
  'administrador',
  'superadmin',
] as const;

export const PERFIS_TECNICOS_BIBLIOTECA = [
  'analista',
  'consulta_equipe',
  'admin',
  'administrador',
  'superadmin',
] as const;

export const CATEGORIAS_SUPORTE_TECNICO = [
  'Dúvida operacional',
  'Erro ou lentidão',
  'Acesso e senha',
  'Integração / API',
  'Fiscal e notas',
  'Outro',
] as const;

export const URGENCIAS_SUPORTE_TECNICO = ['baixa', 'normal', 'alta', 'critica'] as const;

/** RN-BIB-01: verifica se o perfil ativo do Time pode autenticar na Biblioteca. */
export function perfilPodeEntrarNaBiblioteca(perfil: string | null | undefined): boolean {
  const norm = (perfil ?? '').trim().toLowerCase();
  if (!norm) return false;
  return (PERFIS_TIME_BIBLIOTECA as readonly string[]).includes(norm);
}

/** RN-BIB-02: somente `analista`, `admin`, `administrador` e `superadmin` veem o grupo Técnico. */
export function perfilPodeVerTecnicoNaBiblioteca(perfil: string | null | undefined): boolean {
  const norm = (perfil ?? '').trim().toLowerCase();
  return (PERFIS_TECNICOS_BIBLIOTECA as readonly string[]).includes(norm);
}

export const BibliotecaLoginEntrada = z
  .object({
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
    senha: z.string().min(1, 'Informe sua senha.'),
  })
  .strict();
export type BibliotecaLoginEntrada = z.infer<typeof BibliotecaLoginEntrada>;

export const BibliotecaEsqueciSenhaEntrada = z
  .object({
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
  })
  .strict();
export type BibliotecaEsqueciSenhaEntrada = z.infer<typeof BibliotecaEsqueciSenhaEntrada>;

export const BibliotecaUsuarioSchema = z.object({
  id: z.string().min(1),
  nome: z.string().min(1),
  email: z.string().email(),
  perfil: z.string().min(1),
  empresa_nome: z.string(),
  pode_tecnico: z.boolean(),
});
export type BibliotecaUsuario = z.infer<typeof BibliotecaUsuarioSchema>;

export const BibliotecaSessaoResposta = z.object({
  token: z.string().min(16),
  usuario: BibliotecaUsuarioSchema,
});
export type BibliotecaSessaoResposta = z.infer<typeof BibliotecaSessaoResposta>;

export const BibliotecaManualResumoSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(3),
  grupo: z.enum(['sistemas', 'tecnico']),
  categoria: z.enum(['E-mail', 'ERP', 'FDV', 'Técnico']),
  titulo: z.string().min(3),
  resumo: z.string().min(5),
  ordem: z.number().int(),
  updated_at: z.string().optional(),
});
export type BibliotecaManualResumo = z.infer<typeof BibliotecaManualResumoSchema>;

export const BibliotecaManualDetalheSchema = BibliotecaManualResumoSchema.extend({
  conteudo: z.string().min(10),
  palavras_chave: z.string().optional(),
});
export type BibliotecaManualDetalhe = z.infer<typeof BibliotecaManualDetalheSchema>;

export const BibliotecaPesquisaEntrada = z
  .object({
    consulta: z.string().trim().min(2, 'Digite pelo menos 2 caracteres para pesquisar.').max(240),
    limite: z.number().int().min(1).max(20).optional(),
  })
  .strict();
export type BibliotecaPesquisaEntrada = z.infer<typeof BibliotecaPesquisaEntrada>;

export const BibliotecaResultadoItemSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(3),
  grupo: z.enum(['sistemas', 'tecnico']),
  categoria: z.enum(['E-mail', 'ERP', 'FDV', 'Técnico']),
  titulo: z.string().min(3),
  resumo: z.string().min(5),
  trecho: z.string(),
  pontuacao: z.number(),
});
export type BibliotecaResultadoItem = z.infer<typeof BibliotecaResultadoItemSchema>;

export const BibliotecaPesquisaResposta = z.object({
  consulta: z.string(),
  resposta: z.string(),
  manual_principal: z
    .object({
      slug: z.string(),
      titulo: z.string(),
      categoria: z.string(),
    })
    .nullable(),
  resultados: z.array(BibliotecaResultadoItemSchema),
});
export type BibliotecaPesquisaResposta = z.infer<typeof BibliotecaPesquisaResposta>;

/** RN-BIB-02: filtra itens do grupo `tecnico` ANTES de listagem, ranking ou síntese. */
export function filtrarManuaisPorPermissao<T extends { grupo: 'sistemas' | 'tecnico' }>(
  itens: readonly T[],
  podeTecnico: boolean,
): T[] {
  if (podeTecnico) return [...itens];
  return itens.filter((item) => item.grupo === 'sistemas');
}

function extrairTrechoRelevante(conteudo: string, consulta: string): string {
  const paragrafos = conteudo
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragrafos.length === 0) return '';
  const termos = consulta
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  let melhor = paragrafos[0]!;
  let melhorPontos = -1;
  for (const p of paragrafos) {
    const norm = p
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const pontos = termos.reduce((acc, t) => acc + (norm.includes(t) ? 1 : 0), 0);
    if (pontos > melhorPontos) {
      melhorPontos = pontos;
      melhor = p;
    }
  }
  return melhor.length > 260 ? `${melhor.slice(0, 257).trimEnd()}...` : melhor;
}

/**
 * Síntese determinística em linguagem natural (100% funcional sem chave externa de IA)
 * respeitando RN-BIB-02 antes de qualquer montagem de resposta.
 */
export function sintetizarRespostaBiblioteca(
  consulta: string,
  candidatos: ReadonlyArray<{
    id: string;
    slug: string;
    grupo: 'sistemas' | 'tecnico';
    categoria: 'E-mail' | 'ERP' | 'FDV' | 'Técnico';
    titulo: string;
    resumo: string;
    conteudo: string;
    pontuacao: number;
  }>,
  podeTecnico: boolean,
): BibliotecaPesquisaResposta {
  const seguros = filtrarManuaisPorPermissao(candidatos, podeTecnico);
  const resultados: BibliotecaResultadoItem[] = seguros.map((m) => ({
    id: m.id,
    slug: m.slug,
    grupo: m.grupo,
    categoria: m.categoria,
    titulo: m.titulo,
    resumo: m.resumo,
    trecho: extrairTrechoRelevante(m.conteudo, consulta),
    pontuacao: Number(m.pontuacao ?? 0),
  }));

  const principal = resultados[0] ?? null;
  if (!principal) {
    return {
      consulta,
      resposta:
        'Nenhum manual encontrado para esta pergunta. Tente usar termos mais simples ou acione o suporte técnico pelo menu de ajuda (?).',
      manual_principal: null,
      resultados: [],
    };
  }

  const complemento =
    resultados.length > 1
      ? ` Também há orientação relacionada em "${resultados[1]!.titulo}".`
      : '';

  return {
    consulta,
    resposta: `${principal.trecho}${complemento}`,
    manual_principal: {
      slug: principal.slug,
      titulo: principal.titulo,
      categoria: principal.categoria,
    },
    resultados,
  };
}

export const SuporteChamadoEntrada = z
  .object({
    sistema: z.enum(['FDV', 'ERP', 'Biblioteca', 'E-mail']).default('FDV'),
    categoria: z.string().trim().min(2, 'Selecione a categoria do atendimento.').max(80),
    urgencia: z.enum(URGENCIAS_SUPORTE_TECNICO).default('normal'),
    assunto: z.string().trim().min(3, 'Informe o assunto (mínimo 3 caracteres).').max(160),
    descricao: z.string().trim().min(10, 'Descreva o ocorrido com pelo menos 10 caracteres.').max(4000),
    usuario_nome: z.string().trim().max(160).optional(),
    usuario_email: z.string().trim().email().max(200).optional(),
    empresa_nome: z.string().trim().max(160).optional(),
    perfil: z.string().trim().max(80).optional(),
  })
  .strict();
export type SuporteChamadoEntrada = z.infer<typeof SuporteChamadoEntrada>;

export const SuporteChamadoResposta = z.object({
  id: z.string().min(1),
  protocolo: z.string().min(8),
  email_destino: z.string().email(),
  status_envio: z.enum(['enviado', 'enfileirado', 'pendente_smtp']),
  created_at: z.string(),
});
export type SuporteChamadoResposta = z.infer<typeof SuporteChamadoResposta>;

/** Monta o e-mail interno destinado a `suporte@macuxifdv.com.br` com os dados do solicitante e empresa. */
export function montarEmailSuporteTecnico(dados: {
  protocolo: string;
  usuario_nome: string;
  usuario_email: string;
  empresa_nome: string;
  perfil: string;
  sistema: string;
  categoria: string;
  urgencia: string;
  assunto: string;
  descricao: string;
}): { para: string; assunto: string; texto: string; html: string } {
  const assuntoEmail = `[Suporte ${dados.protocolo}] [${dados.sistema}] ${dados.assunto}`;
  const escapar = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const texto = [
    `Novo chamado de Suporte Técnico — Protocolo ${dados.protocolo}`,
    '',
    `Solicitante: ${dados.usuario_nome}`,
    `E-mail: ${dados.usuario_email}`,
    `Empresa: ${dados.empresa_nome || 'Plataforma Macuxi'}`,
    `Perfil: ${dados.perfil || 'Não informado'}`,
    `Sistema: ${dados.sistema}`,
    `Categoria: ${dados.categoria}`,
    `Urgência: ${dados.urgencia}`,
    '',
    `Assunto: ${dados.assunto}`,
    'Descrição:',
    dados.descricao,
  ].join('\n');

  const html = [
    `<h2>Chamado de Suporte Técnico — ${escapar(dados.protocolo)}</h2>`,
    '<ul>',
    `<li><strong>Solicitante:</strong> ${escapar(dados.usuario_nome)} (${escapar(dados.usuario_email)})</li>`,
    `<li><strong>Empresa:</strong> ${escapar(dados.empresa_nome || 'Plataforma Macuxi')}</li>`,
    `<li><strong>Perfil:</strong> ${escapar(dados.perfil || 'Não informado')}</li>`,
    `<li><strong>Sistema:</strong> ${escapar(dados.sistema)}</li>`,
    `<li><strong>Categoria:</strong> ${escapar(dados.categoria)}</li>`,
    `<li><strong>Urgência:</strong> ${escapar(dados.urgencia)}</li>`,
    '</ul>',
    `<p><strong>Assunto:</strong> ${escapar(dados.assunto)}</p>`,
    `<p style="white-space:pre-wrap">${escapar(dados.descricao)}</p>`,
  ].join('\n');

  return {
    para: EMAIL_SUPORTE_TECNICO,
    assunto: assuntoEmail,
    texto,
    html,
  };
}
