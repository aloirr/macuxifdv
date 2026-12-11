import { describe, expect, it } from 'vitest';

import { CampoSenha } from './campo-senha';
import { AsteriscoObrigatorio, CampoFormulario } from './ui';

type No = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

function nos(x: unknown): No[] {
  if (Array.isArray(x)) return x.flatMap(nos);
  if (!x || typeof x !== 'object' || !('props' in x)) return [];
  const n = x as No;
  return [n, ...nos(n.props.children)];
}

describe('T-0254: destaque de campos obrigatórios (#FFF8EB / #A47838 + asterisco *)', () => {
  it('CampoFormulario obrigatório inclui data-campo-obrigatorio, classes #FFF8EB/#A47838 e AsteriscoObrigatorio', () => {
    const arvore = nos(CampoFormulario({ rotulo: 'CNPJ', children: null }));
    const label = arvore.find((n) => n.type === 'label')!;
    expect(label.props['data-campo-obrigatorio']).toBe('');
    expect(String(label.props.className)).toContain('bg-[#FFF8EB]');
    expect(String(label.props.className)).toContain('border-[#A47838]');
    expect(arvore.some((n) => n.type === AsteriscoObrigatorio)).toBe(true);
  });

  it('CampoFormulario opcional não exibe AsteriscoObrigatorio nem destaque de fundo obrigatório', () => {
    const arvore = nos(CampoFormulario({ rotulo: 'Nome fantasia', opcional: true, children: null }));
    const label = arvore.find((n) => n.type === 'label')!;
    expect(label.props['data-campo-obrigatorio']).toBeUndefined();
    expect(String(label.props.className)).not.toContain('bg-[#FFF8EB]');
    expect(arvore.some((n) => n.type === AsteriscoObrigatorio)).toBe(false);
  });

  it('CampoSenha com required exibe AsteriscoObrigatorio e destaque #FFF8EB / #A47838; sem required mantém padrão', () => {
    const obg = nos(CampoSenha({ id: 's1', rotulo: 'Senha', visivel: false, required: true }));
    const inpObg = obg.find((n) => n.type === 'input')!;
    expect(obg.some((n) => n.type === AsteriscoObrigatorio)).toBe(true);
    expect(String(inpObg.props.className)).toContain('bg-[#FFF8EB]');
    expect(String(inpObg.props.className)).toContain('border-[#A47838]');

    const opc = nos(CampoSenha({ id: 's2', rotulo: 'Senha', visivel: false }));
    const inpOpc = opc.find((n) => n.type === 'input')!;
    expect(opc.some((n) => n.type === AsteriscoObrigatorio)).toBe(false);
    expect(String(inpOpc.props.className)).not.toContain('bg-[#FFF8EB]');
  });

  it('AsteriscoObrigatorio renderiza * decorativo acessível em text-danger', () => {
    const ast = nos(AsteriscoObrigatorio())[0]!;
    expect(ast.props['aria-hidden']).toBe('true');
    expect(String(ast.props.className)).toContain('text-danger');
    expect(ast.props.children).toBe('*');
  });
});
