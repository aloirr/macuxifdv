/**
 * T-0251 — Suíte integrada ponta a ponta da Biblioteca de Conhecimento oficial (`biblioteca.macuxifdv.com.br`)
 * e do Suporte Técnico (`suporte@macuxifdv.com.br`) no Postgres 16 real (sem Docker).
 *
 * Cobre:
 * - RN-BIB-01: vendedor/promotor/supervisor/admin/superadmin entram na Biblioteca só com E-mail + Senha (sem código da empresa)
 * - RN-BIB-02:
 *   - vendedor vê os 11 manuais de Sistemas (E-mail, ERP, FDV) e NENHUM manual Técnico;
 *   - acesso direto a manual técnico retorna 403 sem vazar título nem trecho;
 *   - busca natural por termo técnico ("dbctl", "Troca de VM") retorna 0 resultados técnicos e síntese sem vazamento;
 *   - admin/superadmin vê todos os 17 manuais (11 Sistemas + 6 Técnicos em ordem alfabética estrita), abre técnico com 200 e encontra na busca.
 * - POST /v1/suporte/chamados:
 *   - recusa 401 sem autenticação;
 *   - autenticado grava protocolo SUP-... em `plataforma.suporte_chamado` e envia e-mail real ao transporte espião para `suporte@macuxifdv.com.br`.
 * - Regressão estática de marca/UI/Paridade 1:1 (Assinatura C negativa, logo grafite, zero `Código da empresa`, zero marcas de terceiros, botão `(?)`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { hashSenha } from '@macuxi/db';
import { estadoBanco, semBanco } from '@macuxi/db/teste/estado';
import {
  EMAIL_SUPORTE_TECNICO,
  MANUAIS_TECNICOS_ORDEM_ALFABETICA,
  URL_BIBLIOTECA_OFICIAL,
  type EmailParaEnvio,
  type TransporteEmail,
} from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, comToken, subirApi, type ApiDeTeste } from '../apoio/api';
import { criarSuperAdmin, entrarNoPortal } from '../apoio/portal';

const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-t0251-biblioteca-conhecimento-com-folga';
const ESTADO = estadoBanco();
const SEM_PORTAL = ESTADO.disponivel && !ESTADO.urlPortal ? 'sem MACUXI_PG_PORTAL_SENHA neste ambiente' : null;
const SUPER = { email: 'sa.t0251@macuxifdv.com.br', nome: 'Operador Plataforma T0251', senha: 'Macuxi@2026!' };
const ANALISTA = { email: 'analista.t0251@macuxifdv.com.br', nome: 'Analista Plataforma T0251', senha: 'Macuxi@2026!' };
const VENDEDOR = { email: 'vendedor.t0251@empresa-a.macuxifdv.com.br', nome: 'Lucas Vendedor', senha: 'Macuxi@2026!' };

describe.skipIf(semBanco() || !!SEM_PORTAL)(
  'T-0251 — Biblioteca de Conhecimento (RN-BIB-01/RN-BIB-02) e Suporte Técnico (Postgres 16 real)',
  () => {
    const enviados: EmailParaEnvio[] = [];
    const transporteEspiao: TransporteEmail = {
      nome: 'espiao-suporte',
      async entregar(email) {
        enviados.push(email);
        return { idMensagem: `<${email.idEnvio}@macuxifdv.com.br>` };
      },
    };
    let api: ApiDeTeste;

    beforeAll(async () => {
      api = await subirApi({
        plataforma: { segredo: () => SEGREDO_PLATAFORMA },
        transporteSuporte: transporteEspiao,
      });
      await criarSuperAdmin(api.admin, SUPER);
      await criarSuperAdmin(api.admin, ANALISTA);
      await api.admin.query(
        `UPDATE plataforma.super_admin SET perfil_plataforma = 'consulta_equipe' WHERE lower(email) = lower($1)`,
        [ANALISTA.email],
      );

      // Cria vendedor ativo na empresa A com e-mail corporativo no padrão @<slug>.macuxifdv.com.br
      const hashVend = hashSenha(VENDEDOR.senha);
      await api.admin.query(
        `INSERT INTO core.usuario (tenant_id, nome, email, perfil, senha_hash, ativo, trocar_senha)
         VALUES ($1::uuid, $2, $3, 'vendedor', $4, true, false)`,
        [A.tenantId, VENDEDOR.nome, VENDEDOR.email, hashVend],
      );
    }, 180_000);

    afterAll(async () => {
      await api?.fechar();
    });

    it('RN-BIB-01 e RN-BIB-02: vendedor autentica só por e-mail/senha, vê 11 manuais Sistemas, recebe 403 no Técnico e zero vazamento na busca', async () => {
      const login = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/auth/login',
        payload: { email: VENDEDOR.email, senha: VENDEDOR.senha },
      });
      expect(login.statusCode, login.body).toBe(200);
      const sessao = login.json<{ token: string; usuario: { email: string; perfil: string; pode_tecnico: boolean } }>();
      expect(sessao.usuario.email).toBe(VENDEDOR.email);
      expect(sessao.usuario.perfil).toBe('vendedor');
      expect(sessao.usuario.pode_tecnico).toBe(false);

      // Lista apenas os 11 manuais de Sistemas
      const lista = await api.app.inject({
        method: 'GET',
        url: '/v1/biblioteca/manuais',
        headers: comToken(sessao.token),
      });
      expect(lista.statusCode, lista.body).toBe(200);
      const corpoLista = lista.json<{ manuais: Array<{ grupo: string; categoria: string; slug: string; titulo: string }>; pode_tecnico: boolean }>();
      expect(corpoLista.pode_tecnico).toBe(false);
      expect(corpoLista.manuais).toHaveLength(11);
      expect(corpoLista.manuais.every((m) => m.grupo === 'sistemas')).toBe(true);

      // URL direta de manual técnico -> 403 sem vazar título nem conteúdo técnico
      const bloqueado = await api.app.inject({
        method: 'GET',
        url: '/v1/biblioteca/manuais/tecnico-troca-vm',
        headers: comToken(sessao.token),
      });
      expect(bloqueado.statusCode).toBe(403);
      expect(bloqueado.body).not.toContain('Troca de VM');
      expect(bloqueado.body).not.toContain('192.168.199.0/24');

      // Busca natural por termo estritamente técnico não vaza manual técnico
      const buscaTecnica = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/pesquisar',
        headers: comToken(sessao.token),
        payload: { consulta: 'dbctl verify-full 192.168.199' },
      });
      expect(buscaTecnica.statusCode, buscaTecnica.body).toBe(200);
      const resBusca = buscaTecnica.json<{ resultados: Array<{ grupo: string }>; resposta: string }>();
      expect(resBusca.resultados.filter((r) => r.grupo === 'tecnico')).toHaveLength(0);
      expect(resBusca.resposta).not.toContain('dbctl');
      expect(resBusca.resposta).not.toContain('Troca de VM');

      // Busca operacional funciona e devolve resposta sintetizada
      const buscaOp = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/pesquisar',
        headers: comToken(sessao.token),
        payload: { consulta: 'pedido vendedor' },
      });
      expect(buscaOp.statusCode, buscaOp.body).toBe(200);
      const resOp = buscaOp.json<{ resultados: Array<{ grupo: string }>; manual_principal: { slug: string } | null }>();
      expect(resOp.resultados.length).toBeGreaterThan(0);
      expect(resOp.resultados.every((r) => r.grupo === 'sistemas')).toBe(true);
      expect(resOp.manual_principal).not.toBeNull();
    });

    it('RN-BIB-02: superadmin vê 17 manuais (6 Técnicos em ordem alfabética estrita), abre técnico com 200 e busca técnica funciona', async () => {
      const login = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/auth/login',
        payload: { email: SUPER.email, senha: SUPER.senha },
      });
      expect(login.statusCode, login.body).toBe(200);
      const sessao = login.json<{ token: string; usuario: { pode_tecnico: boolean } }>();
      expect(sessao.usuario.pode_tecnico).toBe(true);

      const lista = await api.app.inject({
        method: 'GET',
        url: '/v1/biblioteca/manuais',
        headers: comToken(sessao.token),
      });
      expect(lista.statusCode, lista.body).toBe(200);
      const corpo = lista.json<{ manuais: Array<{ grupo: string; titulo: string }>; pode_tecnico: boolean }>();
      expect(corpo.pode_tecnico).toBe(true);
      expect(corpo.manuais).toHaveLength(17);

      const titulosTecnicos = corpo.manuais
        .filter((m) => m.grupo === 'tecnico')
        .map((m) => m.titulo);
      expect(titulosTecnicos).toEqual([...MANUAIS_TECNICOS_ORDEM_ALFABETICA]);

      const det = await api.app.inject({
        method: 'GET',
        url: '/v1/biblioteca/manuais/tecnico-troca-vm',
        headers: comToken(sessao.token),
      });
      expect(det.statusCode, det.body).toBe(200);
      expect(det.json<{ manual: { titulo: string } }>().manual.titulo).toBe('Troca de VM');

      const busca = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/pesquisar',
        headers: comToken(sessao.token),
        payload: { consulta: 'troca de banco de dados dbctl' },
      });
      expect(busca.statusCode, busca.body).toBe(200);
      const resBusca = busca.json<{ resultados: Array<{ slug: string }> }>();
      expect(resBusca.resultados.some((r) => r.slug === 'tecnico-troca-banco-dados')).toBe(true);
    });

    it('POST /v1/suporte/chamados recusa 401 sem sessão, grava protocolo e envia e-mail real para suporte@macuxifdv.com.br', async () => {
      const semAuth = await api.app.inject({
        method: 'POST',
        url: '/v1/suporte/chamados',
        payload: {
          sistema: 'FDV',
          categoria: 'Dúvida operacional',
          urgencia: 'normal',
          assunto: 'Sem token',
          descricao: 'Requisição sem token deve retornar 401.',
        },
      });
      expect(semAuth.statusCode).toBe(401);

      const login = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/auth/login',
        payload: { email: VENDEDOR.email, senha: VENDEDOR.senha },
      });
      const tokenVend = login.json<{ token: string }>().token;
      const antes = enviados.length;

      const chamado = await api.app.inject({
        method: 'POST',
        url: '/v1/suporte/chamados',
        headers: comToken(tokenVend),
        payload: {
          sistema: 'FDV',
          categoria: 'Erro ou lentidão',
          urgencia: 'alta',
          assunto: 'Dúvida ao sincronizar pedidos offline',
          descricao: 'O pedido ficou pendente de envio após reconexão da rede móvel.',
        },
      });
      expect(chamado.statusCode, chamado.body).toBe(201);
      const resp = chamado.json<{ protocolo: string; email_destino: string; status_envio: string }>();
      expect(resp.protocolo).toMatch(/^SUP-/);
      expect(resp.email_destino).toBe(EMAIL_SUPORTE_TECNICO);
      expect(resp.status_envio).toBe('enviado');

      // Transporte espião recebeu e-mail real para suporte@macuxifdv.com.br com os dados cadastrais do vendedor
      expect(enviados.length).toBe(antes + 1);
      const mail = enviados[enviados.length - 1]!;
      expect(mail.para.email).toBe(EMAIL_SUPORTE_TECNICO);
      expect(mail.assunto).toContain(resp.protocolo);
      expect(mail.texto).toContain(VENDEDOR.email);
      expect(mail.texto).toContain(VENDEDOR.nome);

      // Persistido em plataforma.suporte_chamado
      const dbRes = await api.admin.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM plataforma.suporte_chamado WHERE protocolo = $1 AND deleted_at IS NULL`,
        [resp.protocolo],
      );
      expect(Number(dbRes.rows[0]?.total)).toBe(1);
    });

    it('RN-BIB-01/02: Analista da Plataforma (consulta_equipe) autentica na Biblioteca (200), vê todos os 17 manuais e nenhum contém marca comercial de terceiros', async () => {
      const login = await api.app.inject({
        method: 'POST',
        url: '/v1/biblioteca/auth/login',
        payload: { email: ANALISTA.email, senha: ANALISTA.senha },
      });
      expect(login.statusCode, login.body).toBe(200);
      const sessao = login.json<{ token: string; usuario: { perfil: string; pode_tecnico: boolean } }>();
      expect(sessao.usuario.perfil).toBe('consulta_equipe');
      expect(sessao.usuario.pode_tecnico).toBe(true);

      const lista = await api.app.inject({
        method: 'GET',
        url: '/v1/biblioteca/manuais',
        headers: comToken(sessao.token),
      });
      expect(lista.statusCode, lista.body).toBe(200);
      const manuais = lista.json<{ manuais: Array<{ slug: string }> }>().manuais;
      expect(manuais).toHaveLength(17);

      for (const m of manuais) {
        const det = await api.app.inject({
          method: 'GET',
          url: `/v1/biblioteca/manuais/${m.slug}`,
          headers: comToken(sessao.token),
        });
        expect(det.statusCode, det.body).toBe(200);
        const man = det.json<{ manual: { titulo: string; resumo: string; conteudo: string } }>().manual;
        const texto = `${man.titulo}\n${man.resumo}\n${man.conteudo}`;
        expect(texto, `Marca comercial em ${m.slug}`).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS|Ubuntu|Docker|\bS3\b/i);
        expect(texto, `Código da empresa em ${m.slug}`).not.toMatch(/c[óo]digo da empresa/i);
      }
    });

    it('POST /v1/suporte/chamados com token do Portal (/config) sem usuario_email no corpo resolve e-mail autoritativo no banco (201)', async () => {
      const loginPortal = await entrarNoPortal(api, SUPER.email, SUPER.senha);
      expect(loginPortal.statusCode, loginPortal.body).toBe(200);
      const tokenPortal = loginPortal.json<{ token: string }>().token;
      const antes = enviados.length;

      const chamado = await api.app.inject({
        method: 'POST',
        url: '/v1/suporte/chamados',
        headers: comToken(tokenPortal),
        payload: {
          sistema: 'FDV',
          categoria: 'Dúvida operacional',
          urgencia: 'normal',
          assunto: 'Chamado aberto a partir do Portal da Plataforma',
          descricao: 'Operador autenticado no Portal abre chamado sem precisar enviar e-mail no corpo.',
        },
      });
      expect(chamado.statusCode, chamado.body).toBe(201);
      const resp = chamado.json<{ protocolo: string; email_destino: string; status_envio: string }>();
      expect(resp.email_destino).toBe(EMAIL_SUPORTE_TECNICO);
      expect(enviados.length).toBe(antes + 1);
      expect(enviados[enviados.length - 1]!.texto).toContain(SUPER.email);
    });
  },
);

describe('T-0251 — Regressão estática de marca, UX e Paridade 1:1 no FDV', () => {
  const raiz = path.join(__dirname, '..', '..', '..');

  it('Biblioteca, botão (?) e /suporte respeitam ativos oficiais de marca, zero Código da empresa e zero marcas de terceiros', () => {
    const semComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const entrar = semComentarios(fs.readFileSync(path.join(raiz, 'apps/web/components/biblioteca/tela-entrar-biblioteca.tsx'), 'utf8'));
    const bib = semComentarios(fs.readFileSync(path.join(raiz, 'apps/web/components/biblioteca/tela-biblioteca.tsx'), 'utf8'));
    const ajuda = semComentarios(fs.readFileSync(path.join(raiz, 'apps/web/components/botao-ajuda.tsx'), 'utf8'));
    const casca = semComentarios(fs.readFileSync(path.join(raiz, 'apps/web/components/casca-bko.tsx'), 'utf8'));
    const suporte = semComentarios(fs.readFileSync(path.join(raiz, 'apps/web/components/suporte/tela-suporte.tsx'), 'utf8'));

    expect(URL_BIBLIOTECA_OFICIAL).toBe('https://biblioteca.macuxifdv.com.br');
    expect(entrar).toContain('/marca/macuxi-logo-empilhado-negativo.svg');
    expect(entrar).not.toContain('Código da empresa');
    expect(bib).toContain('/marca/macuxi-logo-negativo-grafite.svg');
    expect(casca).toContain('<BotaoAjuda />');
    expect(ajuda).toContain('Biblioteca de Conhecimento');
    expect(ajuda).toContain('Acionar suporte técnico');
    expect(suporte).toContain('>Solicitante<');
    expect(suporte).not.toContain('preenchido automaticamente');
    expect(suporte).not.toContain('max-w-[1280px]');
    expect(suporte).not.toContain('Código da empresa');

    for (const [nome, conteudo] of [
      ['tela-entrar-biblioteca.tsx', entrar],
      ['tela-biblioteca.tsx', bib],
      ['botao-ajuda.tsx', ajuda],
      ['tela-suporte.tsx', suporte],
    ] as const) {
      expect(conteudo, nome).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS/i);
    }
  });
});
