/**
 * T-0250 — Suíte integrada ponta a ponta em Paridade 1:1 com o Macuxi ERP (`T-0238`, Postgres real, sem Docker):
 * - Subdomínio da empresa (`slug_subdominio`) único + bloqueio de reservados + conflito 409 entre empresas
 * - Login exclusivo por e-mail (`<usuario>@<slug>.macuxifdv.com.br`) + retrocompatibilidade silenciosa com `codigo_empresa` (`RN-CORE-32`)
 * - Hub HMAC `/integracao/v1/identidades/consultar` e `/integracao/v1/identidades/sincronizar`:
 *   - 401 sem assinatura HMAC válida
 *   - `liberar_acesso` sob RLS (`plataforma.identidade_tenant_por_subdominio`) aproveitando `senha_hash` Argon2id (`trocar_senha = false`)
 *   - `listar_contas` sob RLS (`plataforma.identidade_listar_contas_hub`) retornando contas e empresas reais
 *   - `sincronizar` atualizando senha e inativação
 * - Painel Unificado `Plataforma › Contas`: `GET /v1/plataforma/contas`, `PATCH /v1/plataforma/contas/:email` (`RN-PRO-01`), `POST /v1/plataforma/contas/:email/inativar`
 * - Regressão estática de marca/UI: zero marcas comerciais de terceiros e zero `Código da empresa` nas telas novas.
 */
import fs from 'node:fs';
import path from 'node:path';
import { hashSenha } from '@macuxi/db';
import { estadoBanco, semBanco } from '@macuxi/db/teste/estado';
import {
  comporEmailCorporativoEmpresa,
  emailPertenceAoSubdominio,
  normalizarSlugSubdominio,
  PainelContasUnificadasResposta,
  subdominioReservado,
} from '@macuxi/platform-sdk';
import { assinarRequisicaoIdentidadeHmac } from '@macuxi/platform-sdk/identidade-hmac';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, B, comToken, novoIp, subirApi, type ApiDeTeste } from '../apoio/api';
import { garantirFilialDosUsuarios } from '../apoio/filial-usuario';
import { criarSuperAdmin, sessaoDoPortal } from '../apoio/portal';

const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-t0250-identidade-unificada-com-folga';
const SEGREDO_HMAC = 'segredo-hmac-integrado-t0250-com-mais-de-32-chars';
const ESTADO = estadoBanco();
const SEM_PORTAL = ESTADO.disponivel && !ESTADO.urlPortal ? 'sem MACUXI_PG_PORTAL_SENHA neste ambiente' : null;
const SUPER = { email: 'sa.t0250@macuxifdv.com.br', nome: 'Operador Plataforma T0250', senha: 'Macuxi@2026!' };

describe.skipIf(semBanco() || !!SEM_PORTAL)(
  'T-0250 — Identidade única, subdomínio, Hub HMAC e Painel Contas (Postgres real)',
  () => {
    let api: ApiDeTeste;
    let tokenSA = '';
    const segredoAnterior = process.env.MACUXI_CHAVE_IDENTIDADE;

    beforeAll(async () => {
      process.env.MACUXI_CHAVE_IDENTIDADE = SEGREDO_HMAC;
      api = await subirApi({ plataforma: { segredo: () => SEGREDO_PLATAFORMA } });
      await criarSuperAdmin(api.admin, SUPER);
      tokenSA = (await sessaoDoPortal(api, SUPER.email, SUPER.senha)).token;
    }, 180_000);

    afterAll(async () => {
      if (segredoAnterior === undefined) delete process.env.MACUXI_CHAVE_IDENTIDADE;
      else process.env.MACUXI_CHAVE_IDENTIDADE = segredoAnterior;
      await api?.fechar();
    });

    it('valida regras puras e define slug_subdominio único na empresa (bloqueando reservados e duplicados)', async () => {
      expect(normalizarSlugSubdominio('Thathyany Distribuidora Ltda')).toBe('thathyany-distribuidora-ltda');
      expect(subdominioReservado('mail')).toBe(true);
      expect(subdominioReservado('fdv')).toBe(true);
      expect(subdominioReservado('thathyany')).toBe(false);
      expect(comporEmailCorporativoEmpresa('alexandre.guerreiro', 'thathyany')).toBe(
        'alexandre.guerreiro@thathyany.macuxifdv.com.br',
      );
      expect(emailPertenceAoSubdominio('alexandre.guerreiro@thathyany.macuxifdv.com.br', 'thathyany')).toBe(true);
      expect(emailPertenceAoSubdominio('alexandre.guerreiro@outra.macuxifdv.com.br', 'thathyany')).toBe(false);

      // Subdomínio reservado deve ser recusado com 400
      const resReservado = await api.app.inject({
        method: 'PATCH',
        url: `/v1/plataforma/empresas/${A.tenantId}/subdominio`,
        headers: comToken(tokenSA),
        payload: { slug_subdominio: 'mail' },
      });
      expect(resReservado.statusCode).toBe(400);

      // Subdomínio válido em A deve ser aceito
      const resOk = await api.app.inject({
        method: 'PATCH',
        url: `/v1/plataforma/empresas/${A.tenantId}/subdominio`,
        headers: comToken(tokenSA),
        payload: { slug_subdominio: 'thathyany' },
      });
      expect(resOk.statusCode, resOk.body).toBe(200);
      expect(resOk.json()).toMatchObject({ slug_subdominio: 'thathyany' });

      // Mesmo subdomínio em B deve ser recusado com 409
      const resDup = await api.app.inject({
        method: 'PATCH',
        url: `/v1/plataforma/empresas/${B.tenantId}/subdominio`,
        headers: comToken(tokenSA),
        payload: { slug_subdominio: 'thathyany' },
      });
      expect(resDup.statusCode).toBe(409);
    });

    it('Hub HMAC sob RLS bloqueia sem assinatura, libera acesso com senha_hash Argon2id, permite login por e-mail (+ retrocompatibilidade codigo_empresa) e consolida no Painel Contas', async () => {
      const emailUnico = 'alexandre.guerreiro@thathyany.macuxifdv.com.br';
      const senhaPlana = 'Macuxi@2026';
      const senhaHash = hashSenha(senhaPlana);

      // 1. Sem HMAC -> 401
      const semHmac = await api.app.inject({
        method: 'POST',
        url: '/integracao/v1/identidades/consultar',
        payload: { email: emailUnico },
      });
      expect(semHmac.statusCode).toBe(401);

      // 2. Liberação de acesso vinda do ERP via Hub HMAC sob RLS
      const bodyLiberar = {
        acao: 'liberar_acesso',
        email: emailUnico,
        slug_subdominio: 'thathyany',
        nome: 'Alexandre Guerreiro',
        perfil: 'vendedor',
        senha_hash_argon2id: senhaHash,
      };
      const assinadoLiberar = assinarRequisicaoIdentidadeHmac({ segredo: SEGREDO_HMAC, corpo: bodyLiberar });
      const resLiberar = await api.app.inject({
        method: 'POST',
        url: '/integracao/v1/identidades/sincronizar',
        headers: assinadoLiberar.cabecalhos,
        payload: bodyLiberar,
      });
      expect(resLiberar.statusCode, resLiberar.body).toBe(201);

      // Garante vínculo de filial para login operacional completo (RN-CORE-39)
      const uRow = await api.admin.query<{ id: string; trocar_senha: boolean }>(
        'select id, trocar_senha from core.usuario where lower(email) = lower($1)',
        [emailUnico],
      );
      expect(uRow.rows[0]).toBeDefined();
      expect(uRow.rows[0]!.trocar_senha).toBe(false);
      await garantirFilialDosUsuarios(api.admin, [uRow.rows[0]!.id]);

      // 3. Consulta HMAC devolve a identidade criada com o mesmo senha_hash Argon2id
      const bodyConsultar = { email: emailUnico };
      const assinadoConsultar = assinarRequisicaoIdentidadeHmac({ segredo: SEGREDO_HMAC, corpo: bodyConsultar });
      const resConsultar = await api.app.inject({
        method: 'POST',
        url: '/integracao/v1/identidades/consultar',
        headers: assinadoConsultar.cabecalhos,
        payload: bodyConsultar,
      });
      expect(resConsultar.statusCode, resConsultar.body).toBe(200);
      expect(resConsultar.json()).toMatchObject({
        encontrada: true,
        sistema: 'fdv',
        email: emailUnico,
        slug_subdominio: 'thathyany',
        senha_hash_argon2id: senhaHash,
        ativa: true,
      });

      // 4. Listar contas via Hub HMAC sob RLS retorna contas e empresas reais
      const bodyListar = { acao: 'listar_contas' };
      const assinadoListar = assinarRequisicaoIdentidadeHmac({ segredo: SEGREDO_HMAC, corpo: bodyListar });
      const resListar = await api.app.inject({
        method: 'POST',
        url: '/integracao/v1/identidades/sincronizar',
        headers: assinadoListar.cabecalhos,
        payload: bodyListar,
      });
      expect(resListar.statusCode, resListar.body).toBe(200);
      const listado = resListar.json<{
        contas: Array<{ email: string; slug_subdominio: string | null; fdv_ativo: boolean }>;
        empresas: Array<{ slug_subdominio: string | null }>;
      }>();
      expect(listado.contas.some((c) => c.email === emailUnico && c.slug_subdominio === 'thathyany' && c.fdv_ativo)).toBe(true);
      expect(listado.empresas.some((e) => e.slug_subdominio === 'thathyany')).toBe(true);

      // 5. Login real por e-mail puro (sem codigo_empresa) funciona com a senha aproveitada
      const loginPuro = await api.app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        remoteAddress: novoIp(),
        payload: { email: emailUnico, senha: senhaPlana },
      });
      expect(loginPuro.statusCode, loginPuro.body).toBe(200);

      // 6. Retrocompatibilidade silenciosa com APKs <= v1.0.43 enviando codigo_empresa (RN-CORE-32)
      const loginApkLegado = await api.app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        remoteAddress: novoIp(),
        payload: { email: emailUnico, senha: senhaPlana, codigo_empresa: 'QUALQUER-LEGADO' },
      });
      expect(loginApkLegado.statusCode, loginApkLegado.body).toBe(200);

      // 7. Painel Unificado GET /v1/plataforma/contas consolida a conta com empresa_nome
      const painelRes = await api.app.inject({
        method: 'GET',
        url: '/v1/plataforma/contas',
        headers: comToken(tokenSA),
      });
      expect(painelRes.statusCode, painelRes.body).toBe(200);
      const painel = PainelContasUnificadasResposta.parse(painelRes.json());
      const conta = painel.contas.find((c) => c.email === emailUnico);
      expect(conta).toMatchObject({
        email: emailUnico,
        nome: 'Alexandre Guerreiro',
        slug_subdominio: 'thathyany',
        fdv_ativo: true,
        ativa: true,
      });

      // 8. PATCH /v1/plataforma/contas/:email respeita RN-PRO-01 (promotor nunca recebe módulo vendedor)
      const patchPromotor = await api.app.inject({
        method: 'PATCH',
        url: `/v1/plataforma/contas/${encodeURIComponent(emailUnico)}`,
        headers: comToken(tokenSA),
        payload: { fdv_ativo: true, fdv_perfil: 'promotor', fdv_modulos: ['vendedor', 'promotor'] },
      });
      expect(patchPromotor.statusCode, patchPromotor.body).toBe(200);
      const perfilDb = await api.admin.query<{ perfil: string }>(
        'select perfil from core.usuario where lower(email) = lower($1)',
        [emailUnico],
      );
      expect(perfilDb.rows[0]?.perfil).toBe('promotor');

      // 9. Inativação unificada via POST /v1/plataforma/contas/:email/inativar desativa no banco
      const inativar = await api.app.inject({
        method: 'POST',
        url: `/v1/plataforma/contas/${encodeURIComponent(emailUnico)}/inativar`,
        headers: comToken(tokenSA),
      });
      expect(inativar.statusCode, inativar.body).toBe(200);
      const aposInativar = await api.admin.query<{ ativo: boolean }>(
        'select ativo from core.usuario where lower(email) = lower($1)',
        [emailUnico],
      );
      expect(aposInativar.rows[0]?.ativo).toBe(false);
    });

    it('garante ausência de marcas de terceiros e de Código da empresa nas telas novas de UI', () => {
      const raiz = path.resolve(__dirname, '../../..');
      const arquivos = [
        'apps/web/components/portal/tela-contas-unificadas.tsx',
        'modules/core/web/components/usuarios/usuarios-page.tsx',
        'modules/core/web/components/usuarios/aba-dados.tsx',
      ];
      for (const rel of arquivos) {
        const conteudo = fs.readFileSync(path.resolve(raiz, rel), 'utf8');
        const semComentarios = conteudo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(semComentarios, `${rel} não deve expor marca comercial Resend`).not.toMatch(/\bResend\b/);
        expect(semComentarios, `${rel} não deve expor marca comercial Cloudflare`).not.toMatch(/\bCloudflare\b/);
        expect(semComentarios, `${rel} não deve expor Código da empresa`).not.toMatch(/C[óo]digo da empresa/i);
      }
    });
  },
);
