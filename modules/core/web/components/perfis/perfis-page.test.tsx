import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { novoQueryClient, renderizar } from '../tarefas/api-simulada';
import { PerfisPage } from './perfis-page';

let paramsAtuais = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/parametros/acesso',
  useSearchParams: () => paramsAtuais,
}));

const PERFIS_RESUMO = [
  { codigo: 'vendedor', nome: 'Vendedor', descricao: null, cargo: 'vendedor' as const, ativo: true, usuarios: 3, sistema: true },
  { codigo: 'custom_1', nome: 'Consultor externo', descricao: null, cargo: 'vendedor' as const, ativo: true, usuarios: 0, sistema: false },
  { codigo: 'inativo_1', nome: 'Antigo', descricao: null, cargo: 'promotor' as const, ativo: false, usuarios: 0, sistema: false },
];

const MODELOS = [
  { modelo: 'vendedor', nome: 'Vendedor', cargo: 'vendedor' as const, permissoes: [{ codigo: 'cliente.ver', escopo: 'carteira' }] },
];

const DETALHE_VENDEDOR = {
  perfil: { codigo: 'vendedor', nome: 'Vendedor', descricao: null, cargo: 'vendedor' as const, ativo: true, usuarios: 3, sistema: true, versao: 2, autogestao: false },
  teto_escopo: 'carteira' as const,
  alvos_possiveis: [{ codigo: 'vendedor', nome: 'Vendedor' }],
  permissoes: [
    { chave: 'acesso.app_campo', concedida: true, nivel: null, alvos: null, disponivel: true, trava: null },
    { chave: 'dados.escopo', concedida: true, nivel: 'carteira', alvos: null, disponivel: true, trava: null },
  ],
};

const CATALOGO = {
  areas: [
    {
      area: 'acesso',
      rotulo: 'Acesso',
      chaves: [{ chave: 'acesso.app_campo', modulo: 'core', descricao: 'Entrar no app Campo', nivel: null, alvos: false, so_bko: false, disponivel: true }],
    },
    {
      area: 'dados',
      rotulo: 'Escopo de dados',
      chaves: [{ chave: 'dados.escopo', modulo: 'core', descricao: 'Clientes e pedidos visíveis', nivel: 'escopo', alvos: false, so_bko: false, disponivel: true }],
    },
  ],
};

function montarCache() {
  const qc = novoQueryClient();
  qc.setQueryData(['core', 'perfis'], PERFIS_RESUMO);
  qc.setQueryData(['core', 'perfis', 'modelos'], MODELOS);
  qc.setQueryData(['core', 'perfis', 'vendedor'], DETALHE_VENDEDOR);
  qc.setQueryData(['core', 'permissoes', 'catalogo'], CATALOGO);
  qc.setQueryData(['core', 'usuarios', '', '', ''], []);
  return qc;
}

describe('FDV-UI-01 e FDV-UI-02: Perfis de acesso em ListaCadastro + JanelaCadastro', () => {
  it('renderiza a lista no padrão ListaCadastro + RodapeFixo com "+ Novo" no rodapé e sem botão solto no topo', () => {
    paramsAtuais = new URLSearchParams();
    const html = renderizar(<PerfisPage />, ['perfil.gerir'], montarCache());
    expect(html).toContain('data-testid="perfis.lista"');
    expect(html).toContain('data-testid="perfis.cadastro"');
    expect(html).toContain('data-testid="perfis.cadastro.rodape"');
    expect(html).toContain('data-testid="perfis.novo"');
    expect(html).toContain('+ Novo');
    expect(html).not.toContain('>Novo perfil<');
    expect(html).toContain('data-testid="perfis.linha.vendedor"');
    expect(html).toContain('data-testid="perfis.linha.custom_1"');
  });

  it('FDV-UI-01: ?novo=1 abre JanelaCadastro de criação mantendo a lista montada ao fundo e sem presets não autorizados', () => {
    paramsAtuais = new URLSearchParams('novo=1');
    const html = renderizar(<PerfisPage />, ['perfil.gerir'], montarCache());
    // lista continua montada ao fundo
    expect(html).toContain('data-testid="perfis.lista"');
    expect(html).toContain('data-testid="perfis.linha.vendedor"');
    // janela de criação sobre a lista
    expect(html).toContain('data-testid="perfil.novo"');
    expect(html).toContain('Novo perfil de acesso');
    expect(html).toContain('data-testid="perfil.nome"');
    expect(html).toContain('data-testid="perfil.cargo"');
    expect(html).toContain('data-testid="perfil.novo.copiar"');
    expect(html).toContain('Começar sem permissões');
    // ordem F12 na JanelaCadastro: Salvar à esquerda, Cancelar ao lado
    expect(html.indexOf('data-testid="perfil.novo.salvar"')).toBeLessThan(html.indexOf('data-testid="perfil.novo.cancelar"'));
  });

  it('FDV-UI-02: ?editar_perfil=, ?editar= e ?perfil= abrem JanelaCadastro grande (960 px) com abas limpas mantendo a lista ao fundo', () => {
    for (const qs of ['editar_perfil=vendedor', 'editar=vendedor', 'perfil=vendedor']) {
      paramsAtuais = new URLSearchParams(qs);
      const html = renderizar(<PerfisPage />, ['perfil.gerir'], montarCache());
      // lista permanece montada ao fundo
      expect(html).toContain('data-testid="perfis.lista"');
      expect(html).toContain('data-testid="perfis.linha.vendedor"');
      // janela grande 960 px
      expect(html).toContain('data-testid="perfil.edicao"');
      expect(html).toContain('sm:max-w-[960px]');
      expect(html).toContain('data-testid="perfil.aba.permissoes"');
      expect(html).toContain('data-testid="perfil.aba.copiar"');
      expect(html).toContain('data-testid="perfil.aba.historico"');
      // bloqueio de cargo preservado quando usuarios > 0
      expect(html).toContain('data-testid="perfil.cargo.motivo"');
      expect(html).toContain('Não muda enquanto houver usuários neste perfil.');
      // ordem F12 na JanelaCadastro: Salvar antes de Cancelar
      expect(html.indexOf('data-testid="perfil.edicao.salvar"')).toBeLessThan(html.indexOf('data-testid="perfil.edicao.cancelar"'));
    }
  });

  it('sem permissão perfil.gerir mostra apenas o aviso de acesso restrito', () => {
    paramsAtuais = new URLSearchParams('novo=1');
    const html = renderizar(<PerfisPage />, [], montarCache());
    expect(html).toContain('O seu perfil não gerencia perfis de acesso');
    expect(html).not.toContain('data-testid="perfis.lista"');
  });

  it('F12: diálogos auxiliares (Inativar, Reativar, Descartar) e transição pós-criação seguem a ordem oficial (ação principal/destrutiva à esquerda, Cancelar à direita)', () => {
    const fontePerfis = readFileSync(new URL('./perfis-page.tsx', import.meta.url), 'utf8');
    const fonteNovo = readFileSync(new URL('./novo-perfil.tsx', import.meta.url), 'utf8');
    // Inativar: danger antes de Cancelar
    expect(fontePerfis.indexOf('data-testid="perfis.confirmar-inativar"')).toBeLessThan(fontePerfis.indexOf('data-testid="perfis.cancelar-inativar"'));
    // Reativar: primary antes de Cancelar
    expect(fontePerfis.indexOf('data-testid="perfis.confirmar-reativar"')).toBeLessThan(fontePerfis.indexOf('data-testid="perfis.cancelar-reativar"'));
    // Ver os usuários: primary antes de Fechar
    expect(fontePerfis.indexOf('data-testid="perfis.ver-usuarios"')).toBeLessThan(fontePerfis.indexOf('data-testid="perfis.fechar-inativar"'));
    // Sem o antigo diálogo "Sair sem salvar?" invertido (agora usa ConfirmarPerigo F12 nativo da JanelaCadastro)
    expect(fontePerfis).not.toContain('Sair sem salvar?');
    expect(fontePerfis).toContain('alterado={sujo}');
    // Pós-criação atualiza cache/lista e transiciona para edição do perfil criado
    expect(fonteNovo).toContain("qc.setQueryData(['core', 'perfis', d.perfil.codigo], d)");
    expect(fonteNovo).toContain("qc.invalidateQueries({ queryKey: ['core', 'perfis'], exact: true })");
    expect(fonteNovo).toContain('abrirEdicao(d.perfil.codigo)');
  });
});
