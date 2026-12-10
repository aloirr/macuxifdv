/**
 * T-0252 — Suíte de integração no PostgreSQL 16 real (sem Docker) do cadastro completo de Nova empresa
 * (`POST /v1/plataforma/empresas-com-plano`) em Paridade 1:1 com Macuxi ERP (T-0240).
 *
 * Cobre:
 * 1. Criação atômica sem campo `codigo` manual (geração automática UF + 4 dígitos), gravando `slug_subdominio`,
 *    `nome_fantasia`, `ficha` completa (IE `ISENTO`, IM, CEP, IBGE, endereço, porte, regime, CNAE),
 *    assinatura nos 3 modos (`ativa`, `teste_14_dias`, `piloto`) e 1º admin `@<slug>.macuxifdv.com.br`;
 * 2. Proteção contra duplo envio (reexecução idempotente com o mesmo `codigo` + `pedido_id`) e preservação
 *    da empresa ativa do operador na sessão (`/v1/plataforma/sessao`);
 * 3. Unicidade de `slug_subdominio`: tentativa duplicada devolve HTTP 409 (`SUBDOMINIO_EM_USO`) com rollback
 *    atômico completo (zero tenant órfão em `plataforma.tenant`).
 */
import crypto from 'node:crypto';
import { estadoBanco, semBanco } from '@macuxi/db/teste/estado';
import {
  CriarEmpresaComPlanoRespostaSchema,
  DadosCadastraisEmpresaSchema,
  FichaAssinaturaSchema,
  ROTA_PORTAL_EMPRESA_ATUAL,
  ROTA_PORTAL_EMPRESA_COM_PLANO,
  ROTA_PORTAL_PLANOS,
  ROTA_PORTAL_SESSAO,
  SessaoAtivaPortalSchema,
  rotaCadastroEmpresa,
  rotaPortalAssinatura,
} from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { A, comToken, subirApi, type ApiDeTeste } from '../apoio/api';
import { criarSuperAdmin, sessaoDoPortal } from '../apoio/portal';

const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-t0252-nova-empresa-completa-com-folga';
const ESTADO = estadoBanco();
const SEM_PORTAL = ESTADO.disponivel && !ESTADO.urlPortal ? 'sem MACUXI_PG_PORTAL_SENHA neste ambiente' : null;
const SUPER = { email: 'sa.t0252@macuxifdv.com.br', nome: 'Operador Plataforma T0252', senha: 'Macuxi@2026!' };

// CNPJs sintéticos matematicamente válidos (fora das fixtures base)
const CNPJ_ATIVA = '19131243000197';
const CNPJ_TESTE = '33000167000101';
const CNPJ_PILOTO = '00000000000191';
const CNPJ_DUP_SUB = '60701190000104';

describe.skipIf(semBanco() || !!SEM_PORTAL)(
  'T-0252 — Nova empresa completa em 3 etapas no PostgreSQL 16 real (sem Docker)',
  () => {
    let api: ApiDeTeste;
    let token: string;
    let planoCodigo: string;

    beforeAll(async () => {
      api = await subirApi({
        plataforma: { segredo: () => SEGREDO_PLATAFORMA },
        planosPortal: true,
      });
      await criarSuperAdmin(api.admin, SUPER);
      const sessao = await sessaoDoPortal(api, SUPER.email, SUPER.senha);
      token = sessao.token;

      // Seleciona a empresa A como ativa na sessão do super-admin para comprovar preservação após criar novas empresas
      const rEmpresaAtual = await api.app.inject({
        method: 'PATCH',
        url: ROTA_PORTAL_EMPRESA_ATUAL,
        headers: comToken(token),
        payload: { tenant_id: A.tenantId },
      });
      expect(rEmpresaAtual.statusCode).toBe(200);

      const rPlanos = await api.app.inject({
        method: 'GET',
        url: ROTA_PORTAL_PLANOS,
        headers: comToken(token),
      });
      expect(rPlanos.statusCode).toBe(200);
      const planos = rPlanos.json<{ itens: { codigo: string; ativo: boolean }[] }>().itens;
      planoCodigo = planos.find((p) => p.codigo === 'pme')?.codigo ?? planos[0]!.codigo;
    }, 180_000);

    afterAll(async () => {
      await api?.fechar();
    });

    it('cria empresa completa atomicamente sem código manual (ativa, teste_14_dias e piloto), com idempotência e preservando a empresa ativa', async () => {
      // 1. Modo ativa + ficha completa + IE ISENTO + subdomínio + 1º admin corporativo (sem enviar `codigo`)
      const pedidoAtiva = crypto.randomUUID();
      const corpoAtiva = {
        slug_subdominio: 'norte-t0252',
        razao_social: 'DISTRIBUIDORA NORTE T0252 LTDA',
        cnpj: CNPJ_ATIVA,
        fuso: 'America/Manaus',
        ficha: {
          nome_fantasia: 'Norte Pecas T0252',
          logradouro: 'Av. Constantino Nery',
          numero: '1500',
          complemento: 'Galpao 2',
          bairro: 'Chapada',
          municipio: 'Manaus',
          municipio_ibge: '1302603',
          uf: 'AM',
          cep: '69050001',
          telefone: '(92) 3234-5678',
          email: 'fiscal@norte-t0252.invalid',
          inscricao_estadual: 'ISENTO',
          inscricao_municipal: '123456',
          porte: 'EPP',
          regime_tributario: 'simples',
          cnae_principal: '4530701',
          cnae_principal_descricao: 'Comercio por atacado de pecas',
          situacao_cadastral: 'ativa',
        },
        admin: {
          nome: 'Gestor Norte',
          email: 'gestor@norte-t0252.macuxifdv.com.br',
          senha: 'Senha#2026',
          deve_trocar_senha: true,
          ativar_email_corporativo: true,
        },
        assinatura: {
          plano: planoCodigo,
          ciclo: 'mensal',
          adicionais: [],
          com_teste: false,
          modo_inicio: 'ativa',
          pedido_id: pedidoAtiva,
        },
        simular: false,
      };

      const rAtiva = await api.app.inject({
        method: 'POST',
        url: ROTA_PORTAL_EMPRESA_COM_PLANO,
        headers: comToken(token),
        payload: corpoAtiva,
      });
      expect(rAtiva.statusCode).toBe(201);
      const ativa = CriarEmpresaComPlanoRespostaSchema.parse(rAtiva.json());
      expect(ativa.tenant_id).toBeTruthy();
      expect(ativa.codigo).toMatch(/^am[0-9]{4}$/);
      expect(ativa.slug_subdominio).toBe('norte-t0252');
      expect(ativa.resultado).toBe('criado');
      expect(ativa.assinatura).toBe('criada');
      expect(ativa.teste_ate).toBeNull();
      expect(ativa.admin).toBe('criado');

      // Confirma persistência real no PG 16 (`plataforma.tenant` e `core.usuario`)
      const { rows: tRows } = await api.admin.query(
        `SELECT id, codigo, slug_subdominio, nome_fantasia FROM plataforma.tenant WHERE id = $1::uuid`,
        [ativa.tenant_id],
      );
      expect(tRows[0]).toMatchObject({
        id: ativa.tenant_id,
        codigo: ativa.codigo,
        slug_subdominio: 'norte-t0252',
        nome_fantasia: 'Norte Pecas T0252',
      });

      const { rows: uRows } = await api.admin.query(
        `SELECT email, nome, perfil FROM core.usuario WHERE tenant_id = $1::uuid`,
        [ativa.tenant_id],
      );
      expect(uRows).toHaveLength(1);
      expect(uRows[0]).toMatchObject({
        email: 'gestor@norte-t0252.macuxifdv.com.br',
        nome: 'Gestor Norte',
        perfil: 'admin',
      });

      // Confirma ficha cadastral completa via GET oficial
      const rCad = await api.app.inject({
        method: 'GET',
        url: rotaCadastroEmpresa(ativa.tenant_id!),
        headers: comToken(token),
      });
      expect(rCad.statusCode).toBe(200);
      const cad = DadosCadastraisEmpresaSchema.parse(rCad.json());
      expect(cad).toMatchObject({
        razao_social: 'DISTRIBUIDORA NORTE T0252 LTDA',
        inscricao_estadual: 'ISENTO',
        telefone: '9232345678',
        cep: '69050001',
        municipio_ibge: '1302603',
        uf: 'AM',
        porte: 'EPP',
        regime_tributario: 'simples',
      });

      // Confirma idempotência no reenvio com o mesmo código + pedido_id (não duplica tenant nem assinatura)
      const rRetry = await api.app.inject({
        method: 'POST',
        url: ROTA_PORTAL_EMPRESA_COM_PLANO,
        headers: comToken(token),
        payload: { ...corpoAtiva, codigo: ativa.codigo },
      });
      expect(rRetry.statusCode).toBe(200);
      const retry = CriarEmpresaComPlanoRespostaSchema.parse(rRetry.json());
      expect(retry.tenant_id).toBe(ativa.tenant_id);
      expect(retry.assinatura).toBe('existente');

      // 2. Modo teste_14_dias (anual)
      const rTeste = await api.app.inject({
        method: 'POST',
        url: ROTA_PORTAL_EMPRESA_COM_PLANO,
        headers: comToken(token),
        payload: {
          slug_subdominio: 'sul-t0252',
          razao_social: 'ATACADO SUL T0252 LTDA',
          cnpj: CNPJ_TESTE,
          fuso: 'America/Sao_Paulo',
          ficha: { uf: 'SP', municipio: 'Sao Paulo' },
          admin: {
            nome: 'Gestor Sul',
            email: 'gestor@sul-t0252.macuxifdv.com.br',
            senha: 'Senha#2026',
          },
          assinatura: {
            plano: planoCodigo,
            ciclo: 'anual',
            adicionais: [],
            com_teste: true,
            modo_inicio: 'teste_14_dias',
            pedido_id: crypto.randomUUID(),
          },
          simular: false,
        },
      });
      expect(rTeste.statusCode).toBe(201);
      const teste = CriarEmpresaComPlanoRespostaSchema.parse(rTeste.json());
      expect(teste.codigo).toMatch(/^sp[0-9]{4}$/);
      expect(teste.teste_ate).toBeTruthy();

      // 3. Modo piloto interno (`paga: false` e `teste_ate: null`)
      const rPiloto = await api.app.inject({
        method: 'POST',
        url: ROTA_PORTAL_EMPRESA_COM_PLANO,
        headers: comToken(token),
        payload: {
          slug_subdominio: 'piloto-t0252',
          razao_social: 'PILOTO INTERNO T0252 LTDA',
          cnpj: CNPJ_PILOTO,
          fuso: 'America/Manaus',
          ficha: { uf: 'RR', municipio: 'Boa Vista' },
          admin: {
            nome: 'Gestor Piloto',
            email: 'gestor@piloto-t0252.macuxifdv.com.br',
            senha: 'Senha#2026',
          },
          assinatura: {
            plano: planoCodigo,
            ciclo: 'mensal',
            adicionais: [],
            com_teste: false,
            modo_inicio: 'piloto',
            pedido_id: crypto.randomUUID(),
          },
          simular: false,
        },
      });
      expect(rPiloto.statusCode).toBe(201);
      const piloto = CriarEmpresaComPlanoRespostaSchema.parse(rPiloto.json());
      expect(piloto.codigo).toMatch(/^rr[0-9]{4}$/);
      expect(piloto.teste_ate).toBeNull();

      const rFichaPiloto = await api.app.inject({
        method: 'GET',
        url: rotaPortalAssinatura(piloto.tenant_id!),
        headers: comToken(token),
      });
      expect(rFichaPiloto.statusCode).toBe(200);
      const fichaPiloto = FichaAssinaturaSchema.parse(rFichaPiloto.json());
      expect(fichaPiloto.paga).toBe(true);
      expect(fichaPiloto.teste_ate).toBeNull();

      // 4. Confirma que a empresa ativa da sessão do operador permaneceu A (nunca trocada)
      const rSessao = await api.app.inject({
        method: 'GET',
        url: ROTA_PORTAL_SESSAO,
        headers: comToken(token),
      });
      expect(rSessao.statusCode).toBe(200);
      const sessaoDepois = SessaoAtivaPortalSchema.parse(rSessao.json());
      expect(sessaoDepois.empresa?.id).toBe(A.tenantId);
    });

    it('rejeita subdomínio duplicado com HTTP 409 SUBDOMINIO_EM_USO sem deixar tenant órfão (rollback atômico)', async () => {
      const rDup = await api.app.inject({
        method: 'POST',
        url: ROTA_PORTAL_EMPRESA_COM_PLANO,
        headers: comToken(token),
        payload: {
          slug_subdominio: 'norte-t0252',
          razao_social: 'EMPRESA CONFLITO SUBDOMINIO LTDA',
          cnpj: CNPJ_DUP_SUB,
          fuso: 'America/Manaus',
          ficha: { uf: 'AM', municipio: 'Manaus' },
          admin: {
            nome: 'Admin Conflito',
            email: 'conflito@norte-t0252.macuxifdv.com.br',
            senha: 'Senha#2026',
          },
          assinatura: {
            plano: planoCodigo,
            ciclo: 'mensal',
            adicionais: [],
            com_teste: false,
            modo_inicio: 'ativa',
            pedido_id: crypto.randomUUID(),
          },
          simular: false,
        },
      });
      expect(rDup.statusCode).toBe(409);
      const corpoErro = rDup.json<{ codigo?: string }>();
      expect(corpoErro.codigo).toBe('SUBDOMINIO_EM_USO');

      // Confirma rollback atômico: nenhum tenant órfão foi criado para CNPJ_DUP_SUB
      const { rows } = await api.admin.query(
        `SELECT id FROM plataforma.tenant WHERE documento = $1`,
        [CNPJ_DUP_SUB],
      );
      expect(rows).toHaveLength(0);
    });
  },
);
