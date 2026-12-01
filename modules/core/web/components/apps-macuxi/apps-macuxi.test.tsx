/**
 * RN-CORE-67 (T-0218): página "Apps Macuxi", janela do link e linha do Início, renderizadas com react-dom/server (sem DOM):
 * admin licenciado, sem licença com motivo, não-admin, sem pacote, versão anterior aberta, janela com QR e "Copiar link".
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { NovidadesAppsResposta } from '../../../contracts';

vi.mock('@tanstack/react-query', () => ({ useQuery: vi.fn() }));

import { copiarTexto } from '../../lib/apps-macuxi';
import { AppsMacuxiView } from './apps-macuxi-page';
import { LinhaAppsView } from './linha-apps-inicio';

const app = (
  variante: 'campo' | 'gestao',
  motivo: NovidadesAppsResposta['apps'][number]['motivo'],
  versao: string | null = '1.0.44',
) => ({
  variante,
  versao,
  publicada_em: versao ? '2026-11-30T12:00:00Z' : null,
  motivo,
  link: motivo === null ? `https://api.macuxifdv.com.br/v1/apps/baixar/${variante}` : null,
});
const versoes: NovidadesAppsResposta['versoes'] = [
  {
    versao: '1.0.44',
    data: '2026-11-30',
    apps: ['campo', 'gestao'],
    destaque: { titulo: 'Entrar só com e-mail', texto: 'Sem o código da empresa.' },
    novidades: ['Entrar só com e-mail.'],
    correcoes: ['Sessão avisa ao expirar.'],
    vigente_em: ['campo', 'gestao'],
  },
  {
    versao: '1.0.43',
    data: '2026-11-28',
    apps: ['campo'],
    destaque: { titulo: 'ST e IPI do ERP', texto: 'Impostos vindos do ERP.' },
    novidades: ['ST e IPI vindos do ERP.'],
    correcoes: [],
    vigente_em: [],
  },
];
const dados = (apps: NovidadesAppsResposta['apps']): NovidadesAppsResposta => ({ apps, versoes });
const html = (d: NovidadesAppsResposta, extra: object = {}) =>
  renderToStaticMarkup(<AppsMacuxiView dados={d} {...extra} />);
describe('RN-CORE-67: página Apps Macuxi', () => {
  it('RN-CORE-67: admin licenciado vê destaque, um link por app e o que mudou', () => {
    const h = html(dados([app('campo', null), app('gestao', null)]));
    expect(h).toContain('Novo · 1.0.44 · 30/11/2026');
    expect(h).toContain('Entrar só com e-mail');
    expect(h).toContain('/marca/icone-campo-128.png');
    expect(h).toContain('/marca/icone-gestao-128.png');
    expect(h).toContain('O que mudou na 1.0.44');
    expect(h).toContain('Versões anteriores');
    expect(h).not.toContain('Peça o link');
  });

  it('RN-CORE-67: sem licença, o app mostra só o motivo, sem link', () => {
    const h = html(dados([app('campo', null), app('gestao', 'APP_SEM_LICENCA')]));
    const g = h.split('data-testid="apps-macuxi.app.gestao"')[1] ?? '';
    expect(g).not.toContain('Copiar link');
    expect(g).toContain('Sem licença para este app');
  });

  it('RN-CORE-67: não-admin nos dois apps vê "Peça o link a quem administra a empresa" uma vez, sem link', () => {
    const h = html(dados([app('campo', 'SEM_PERMISSAO'), app('gestao', 'SEM_PERMISSAO')]));
    expect(h.split('Peça o link a quem administra a empresa').length - 1).toBe(1);
    expect(h).not.toContain('apps-macuxi.campo.copiar');
  });

  it('RN-CORE-67: app sem pacote mostra "Em breve" e nenhum link', () => {
    const h = html(dados([app('campo', 'APP_SEM_PACOTE', null), app('gestao', null)]));
    expect(h).toContain('Em breve');
    expect(h).not.toContain('versão null');
  });

  it('RN-CORE-67: versão anterior aberta mostra o que mudou daquela versão', () => {
    const h = html(dados([app('campo', null), app('gestao', null)]), {
      inicial: { tipo: 'versao', versao: '1.0.43' },
    });
    expect(h).toContain('role="dialog"');
    expect(h).toContain('ST e IPI vindos do ERP.');
    expect(h).toContain('apps-macuxi.anterior.1.0.43');
  });
});

describe('RN-CORE-67: vigente publicada sem entrada no arquivo (D1)', () => {
  const d = dados([app('campo', null, '1.0.45'), app('gestao', null, '1.0.45')]);
  it('RN-CORE-67: destaque mostra a 1.0.45 sem notas, sem "O que mudou" e a 1.0.44 segue em anteriores', () => {
    const h = html({ ...d, versoes: versoes.map((v) => ({ ...v, vigente_em: [] })) });
    expect(h).toContain('Novo · 1.0.45');
    expect(h).not.toContain('Novo · 1.0.44');
    expect(h).not.toContain('O que mudou na');
    expect(h).not.toContain('Entrar só com e-mail</p>');
    expect(h).toContain('apps-macuxi.anterior.1.0.44');
    expect(h).toContain('apps-macuxi.anterior.1.0.43');
  });
});

describe('RN-CORE-67: link fixo na página (T-0219)', () => {
  const URL_CAMPO = 'https://api.macuxifdv.com.br/v1/apps/baixar/campo';
  it('RN-CORE-67: admin vê o link fixo, "Copiar link" e o QR do mesmo link, sem validade nem "Gerar link"', () => {
    const h = html(dados([app('campo', null), app('gestao', null)]));
    expect(h).toContain(URL_CAMPO);
    expect(h).toContain('https://api.macuxifdv.com.br/v1/apps/baixar/gestao');
    expect(h.match(/Copiar link<\/button>/g)).toHaveLength(2);
    expect(h).toContain('apps-macuxi.campo.copiar');
    expect(h).toContain('aria-label="QR code do link do Macuxi Campo"');
    expect(h).not.toMatch(/Gerar link|vale até|SHA-256|role="dialog"/);
  });
  it('RN-CORE-67: não-admin não recebe o link e vê "Peça o link a quem administra a empresa" uma vez', () => {
    const h = html(dados([app('campo', 'SEM_PERMISSAO'), app('gestao', 'SEM_PERMISSAO')]));
    expect(h).not.toContain('/v1/apps/baixar/');
    expect(h).not.toContain('Copiar link');
    expect(h.split('Peça o link a quem administra a empresa').length - 1).toBe(1);
  });
  it('RN-CORE-67: link fora de https (ou lixo) não vira texto de link nem QR', () => {
    const d = dados([{ ...app('campo', null), link: 'javascript:alert(1)' }, app('gestao', null)]);
    const h = html(d);
    expect(h).not.toContain('javascript:');
    expect(h).toContain('apps-macuxi.campo.link-invalido');
  });
  it('RN-CORE-67: dois tenants veem o mesmo link fixo', () => {
    const a = html(dados([app('campo', null), app('gestao', null)]));
    const b = html(dados([app('campo', null), app('gestao', 'APP_SEM_LICENCA')]));
    expect(a).toContain(URL_CAMPO);
    expect(b).toContain(URL_CAMPO);
  });
  it('RN-CORE-67: copiar grava o link na área de transferência; sem acesso, devolve falso', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copiarTexto(URL_CAMPO, { writeText })).toBe(true);
    expect(writeText).toHaveBeenCalledWith(URL_CAMPO);
    expect(await copiarTexto(URL_CAMPO, { writeText: vi.fn().mockRejectedValue(new Error('x')) })).toBe(false);
    expect(await copiarTexto(URL_CAMPO, undefined)).toBe(false);
  });
});

describe('RN-CORE-64: linha Apps Macuxi no Início', () => {
  it('RN-CORE-64: mostra os dois ícones, a versão e "Ver e baixar" para /apps', () => {
    const h = renderToStaticMarkup(
      <LinhaAppsView apps={[app('campo', null), app('gestao', null, '1.0.43')]} />,
    );
    expect(h).toContain('versão 1.0.44 disponível');
    expect(h).toContain('Ver e baixar');
    expect(h).toContain('href="/apps"');
    expect(h).toContain('icone-gestao-128.png');
  });
  it('RN-CORE-64: sem versão vigente a linha não aparece', () => {
    expect(
      renderToStaticMarkup(
        <LinhaAppsView
          apps={[app('campo', 'APP_SEM_PACOTE', null), app('gestao', 'APP_SEM_PACOTE', null)]}
        />,
      ),
    ).toBe('');
  });
});
