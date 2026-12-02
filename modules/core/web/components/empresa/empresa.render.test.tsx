import { describe, expect, it, vi } from 'vitest';
import { criarShell } from '@macuxi/platform-sdk';
import { moduloWeb } from '../../index';
import { novoQueryClient, renderizar } from '../tarefas/api-simulada';
import { EmpresaDadosPage } from './empresa-dados';
import { EmpresaLicencasPage } from './empresa-licencas';

vi.mock('next/navigation', async (importar) => ({
  ...(await importar<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@macuxi/platform-sdk/web', async (importar) => ({
  ...(await importar<typeof import('@macuxi/platform-sdk/web')>()),
  useSession: () => ({ user: { id: 'admin-a' } }),
}));

describe('T-0226: páginas de empresa do BKO', () => {
  const qc = novoQueryClient();
  qc.setQueryData(['core', 'empresa-dados', 'admin-a'], {
    razao_social: 'Empresa da sessão',
    nome_fantasia: 'Empresa A',
    codigo: 'AM001',
    fuso: 'America/Manaus',
  });
  qc.setQueryData(['core', 'empresa-logo', 'admin-a'], null);
  qc.setQueryData(['core', 'empresa-licencas', 'admin-a'], {
    plano: 'Exemplo',
    em_uso: 7,
    contratadas: 10,
    modulos: ['core', 'vendedor'],
  });
  qc.setQueryData(['core', 'empresa-licencas-usuarios', 'admin-a'], {
    modulos: ['core', 'vendedor'],
    dependencias: {},
    tenant: { vendedor: true },
    perfis: { vendedor: ['vendedor'] },
    usuarios: [{ id: 'u', nome: 'Pessoa autorizada', perfil_codigo: 'vendedor', removidos: [] }],
  });
  qc.setQueryData(['core', 'empresa-dados', 'outra-conta'], { razao_social: 'Outra empresa' });

  it('o registro real publica as duas páginas apenas para quem tem a permissão', () => {
    const shell = criarShell('web', [moduloWeb]);
    for (const caminho of ['empresa/dados', 'empresa/licencas']) {
      expect(shell.montar({ perfil: 'admin', modulosAtivos: ['core'] }).pagina(caminho)).toBeTruthy();
      expect(shell.montar({ perfil: 'analista', modulosAtivos: ['core'] }).pagina(caminho)).toBeNull();
    }
  });

  it('a ficha mostra os dados desta sessão e o Editar, com autorização', () => {
    const html = renderizar(<EmpresaDadosPage />, ['acesso.portal'], qc);
    expect(html).toContain('Empresa da sessão');
    expect(html).toContain('Editar');
    expect(html).not.toContain('Outra empresa');
    expect(renderizar(<EmpresaDadosPage />, [], qc)).toBe('');
  });

  it('ver o plano e a página oficial de apps não concede a gestão de módulos', () => {
    const resumo = renderizar(<EmpresaLicencasPage />, ['acesso.portal'], qc);
    expect(resumo).toContain('Plano Exemplo');
    expect(resumo).toContain('7 de 10');
    expect(resumo).toContain('href="/apps"');
    expect(resumo).not.toContain('Pessoa autorizada');
    const gestao = renderizar(<EmpresaLicencasPage />, ['acesso.portal', 'modulo.gerir_licencas'], qc);
    expect(gestao).toContain('Pessoa autorizada');
    expect(gestao).toContain('type="checkbox"');
  });
});
