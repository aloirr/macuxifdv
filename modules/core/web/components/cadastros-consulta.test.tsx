import { describe, expect, it, vi } from 'vitest';
import { FiliaisPage } from './filiais/filiais-page';
import { AusenciasPanel } from './rastreamento/ausencias-panel';
import { novoQueryClient, renderizar, trecho } from './tarefas/api-simulada';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/filiais',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Consulta na entrada do cadastro', () => {
  it('o nome identifica a filial na primeira coluna e o código fica no resumo estreito', () => {
    const cliente = novoQueryClient();
    cliente.setQueryData(['core', 'filiais'], [{
      id: '11111111-1111-4111-8111-111111111111', nome: 'Loja Norte', codigo: '02',
      clientes_ativos: 3, ativo: true, padrao: false, external_id: null,
    }]);
    const html = renderizar(<FiliaisPage />, ['filial.editar'], cliente);
    const primeira = trecho(html, 'filiais.linha.02', '</td>');
    expect(primeira).toContain('Loja Norte');
    expect(primeira.indexOf('Loja Norte')).toBeLessThan(primeira.indexOf('>02<'));
    expect(primeira.match(/>02</g)).toHaveLength(1);
    expect(trecho(html, 'filiais.linha.02', '</tr>')).toMatch(/@lg\/tabela:table-cell[^<]+<span class="font-mono">02<\/span>/);
    expect(html).not.toContain('role="dialog"');
  });

  it('ausências abre a consulta vazia com botão para incluir e sem formulário exposto', () => {
    const cliente = novoQueryClient();
    cliente.setQueryData(['core', 'hierarquia'], []);
    cliente.setQueryData(['core', 'ausencias'], []);
    const html = renderizar(<AusenciasPanel />, ['ausencia.cadastrar'], cliente);
    expect(html).toContain('Nenhuma ausência cadastrada');
    expect(html).toContain('rastreamento.ausencias.nova');
    expect(html).not.toContain('rastreamento.ausencias.usuario');
    expect(html).not.toContain('role="dialog"');
  });
});
