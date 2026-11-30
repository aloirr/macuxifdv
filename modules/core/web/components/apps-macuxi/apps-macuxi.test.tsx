/**
 * RN-CORE-67 (T-0218): página "Apps Macuxi", janela do link e linha do Início, renderizadas com react-dom/server (sem DOM):
 * admin licenciado, sem licença com motivo, não-admin, sem pacote, versão anterior aberta, janela com QR e "Copiar link".
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { NovidadesAppsResposta } from '../../../contracts';

vi.mock('@tanstack/react-query', () => ({ useQuery: vi.fn() }));
vi.mock('@macuxi/platform-sdk/web', async (orig) => ({ ...(await orig<object>()), api: vi.fn() }));

import { api, ApiRequestError } from '@macuxi/platform-sdk/web';
import {
  copiarTexto,
  falhaDoLink,
  TEXTO_EM_BREVE,
  TEXTO_ESPERA,
  TEXTO_SEM_PERMISSAO,
} from '../../lib/apps-macuxi';
import { AppsMacuxiView } from './apps-macuxi-page';
import { ConteudoDoLink, gerarLinkDoApp } from './janela-link';
import { LinhaAppsView } from './linha-apps-inicio';

const app = (
  variante: 'campo' | 'gestao',
  motivo: NovidadesAppsResposta['apps'][number]['motivo'],
  versao: string | null = '1.0.44',
) => ({
  variante,
  versao,
  publicada_em: versao ? '2026-11-30T12:00:00Z' : null,
  baixavel: motivo === null,
  motivo,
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
  renderToStaticMarkup(<AppsMacuxiView dados={d} fuso="America/Manaus" {...extra} />);
const link = {
  variante: 'campo' as const,
  url: 'https://s3.exemplo.com/campo-1.0.44.apk?assinatura=x',
  expira_em: '2026-12-01T14:15:00Z',
  versao: '1.0.44',
  arquivo: 'macuxi-campo-1.0.44.apk',
  tamanho_bytes: 38 * 1024 * 1024,
  sha256: 'a'.repeat(64),
};

describe('RN-CORE-67: página Apps Macuxi', () => {
  it('RN-CORE-67: admin licenciado vê destaque, um botão por app e o que mudou', () => {
    const h = html(dados([app('campo', null), app('gestao', null)]));
    expect(h).toContain('Novo · 1.0.44 · 30/11/2026');
    expect(h).toContain('Entrar só com e-mail');
    expect(h.split('Gerar link de download').length - 1).toBeGreaterThanOrEqual(2);
    expect(h).toContain('/marca/icone-campo-128.png');
    expect(h).toContain('/marca/icone-gestao-128.png');
    expect(h).toContain('O que mudou na 1.0.44');
    expect(h).toContain('Versões anteriores');
    expect(h).not.toContain('Peça o link');
  });

  it('RN-CORE-67: sem licença, o botão fica desativado com o motivo visível', () => {
    const h = html(dados([app('campo', null), app('gestao', 'APP_SEM_LICENCA')]));
    const g = h.split('data-testid="apps-macuxi.app.gestao"')[1] ?? '';
    expect(g).toContain('disabled');
    expect(g).toContain('Sem licença para este app');
  });

  it('RN-CORE-67: não-admin nos dois apps vê "Peça o link a quem administra a empresa" uma vez, sem botões', () => {
    const h = html(dados([app('campo', 'SEM_PERMISSAO'), app('gestao', 'SEM_PERMISSAO')]));
    expect(h.split('Peça o link a quem administra a empresa').length - 1).toBe(1);
    expect(h).not.toContain('apps-macuxi.app.campo.gerar');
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

describe('RN-CORE-67: gerar link', () => {
  it('RN-CORE-67: cada geração (um clique) faz exatamente 1 POST e devolve o link pronto', async () => {
    vi.mocked(api).mockReset().mockResolvedValue(link);
    const e = await gerarLinkDoApp('campo');
    expect(api).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api).mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: { variante: 'campo' } });
    expect(e.fase).toBe('pronto');
  });
  it('RN-CORE-67: falha da API vira estado de falha, sem lançar', async () => {
    vi.mocked(api).mockReset().mockRejectedValue(new ApiRequestError(429, 'x', 'espere'));
    expect((await gerarLinkDoApp('campo')).fase).toBe('falha');
  });
});

describe('RN-CORE-67: janela do link', () => {
  const ver = (estado: Parameters<typeof ConteudoDoLink>[0]['estado']) =>
    renderToStaticMarkup(<ConteudoDoLink estado={estado} fuso="America/Manaus" onCopiar={() => {}} />);

  it('RN-CORE-67: link pronto mostra Baixar, QR, Copiar link, tamanho, validade no fuso e SHA-256 recolhido', () => {
    const h = ver({ fase: 'pronto', link });
    expect(h).toContain('Baixar macuxi-campo-1.0.44.apk');
    expect(h).toContain('aria-label="QR code do link de download"');
    expect(h).toContain('Copiar link');
    expect(h).toContain('38 MB');
    expect(h).toContain('O link vale até');
    expect(h).toContain('<details');
    expect(h).not.toContain('<details open');
  });

  it('RN-CORE-67: copiar grava a URL na área de transferência; sem acesso, devolve falso', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copiarTexto(link.url, { writeText })).toBe(true);
    expect(writeText).toHaveBeenCalledWith(link.url);
    expect(await copiarTexto(link.url, { writeText: vi.fn().mockRejectedValue(new Error('x')) })).toBe(false);
    expect(await copiarTexto(link.url, undefined)).toBe(false);
  });

  it('RN-CORE-67: mapa de falhas, 404/501/503 em breve, 403 sem licença, 429 espera, outro 403 sem acesso', () => {
    const e = (s: number, c = 'X') => new ApiRequestError(s, c, 'm');
    expect(falhaDoLink(e(404))).toMatchObject({ tipo: 'em-breve', texto: TEXTO_EM_BREVE });
    expect(falhaDoLink(e(501)).tipo).toBe('em-breve');
    expect(falhaDoLink(e(503)).tipo).toBe('em-breve');
    expect(falhaDoLink(e(403, 'APP_SEM_LICENCA')).tipo).toBe('sem-licenca');
    expect(falhaDoLink(e(429))).toMatchObject({ tipo: 'aviso', texto: TEXTO_ESPERA });
    expect(falhaDoLink(e(403, 'PERFIL_SEM_ACESSO'))).toMatchObject({
      tipo: 'erro',
      texto: TEXTO_SEM_PERMISSAO,
    });
    expect(ver({ fase: 'falha', falha: falhaDoLink(e(429)) })).toContain(TEXTO_ESPERA);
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
