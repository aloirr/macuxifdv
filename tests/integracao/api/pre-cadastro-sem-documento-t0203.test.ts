/**
 * T-0203 (v1.0.44, agente testes) — CNPJ/CPF no pré-cadastro, fase final: regras confirmadas pelo dono do produto em 30/11.
 *  (1) sem CNPJ/CPF o pré-cadastro é salvo e entra como cadastro incompleto, com a linha "Cadastro incompleto: falta CNPJ/CPF." (RN-CORE-17);
 *  (2) a RN-CORE-79 exige os campos da RN-CORE-16 menos complemento, geolocalização e CNPJ/CPF (os demais seguem obrigatórios);
 *  (3) CNPJ/CPF preenchido com dígito inválido não salva: o domain (o que o app roda offline) recusa e a API responde 422.
 * `createApp` REAL, JWT de verdade, Postgres pelo `macuxi_app` (RLS), fixture dois-tenants num banco efêmero do arquivo, push real
 * (`/v1/sync/push`), rota do BKO, pull do aparelho, despachante real e Hub (Conector simulado) para a recusa e a correção.
 * Matriz: caminho feliz (app e BKO); multi-tenant e unicidade só com documento; reenvio duplicado; dígito inválido; perfil (promotor);
 * correção do recusado sem documento (app e BKO); valor × regra da linha automática no pull.
 * Premissas: licença `integracao` ligada no tenant e nos perfis admin e analista de A e B (como na v1.0.30); o Core não desliga
 * (RN-CORE-01), então não há MODULO_INATIVO nestas rotas. Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { completarCnpj, completarCpf } from '@macuxi/comum/documento';
import { PEPPER_HUB_FIXTURE } from '@macuxi/db/teste';
import { semBanco } from '@macuxi/db/teste/estado';
import { ClienteParaErp, VERSAO_CONTRATO } from '@macuxi/integracao/contracts';
import type { LightMyRequestResponse } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ClienteSyncSchema,
  PreCadastroAtualSchema,
  PreCadastroClienteSaidaSchema,
  RecusadosSaidaSchema,
} from '../../../modules/core/contracts';
import {
  CAMPOS_CADASTRO_PADRAO,
  camposExigidos,
  observacaoComCadastro,
  planejarClienteDoErp,
  validarPreCadastro,
  type EventoClienteAtualizado,
} from '../../../modules/core/domain';
import { criarBancoApp } from '../../../apps/api/src/banco';
import { criarDespachante } from '../../../apps/api/src/despachante';
import { A, B, erroDe, licenca, puxarTudo, subirApi, type ApiDeTeste, type Tenant } from '../apoio/api';

const VERSAO_CONECTOR = '1.2.0';
const IP_A = '198.51.100.20';
const ENDERECO = {
  logradouro: 'Rua das Flores',
  numero: '100',
  bairro: 'Centro',
  cidade: 'Manaus',
  uf: 'AM',
  cep: '69005-000',
};
const LINHA_SEM_DOCUMENTO = 'Cadastro incompleto: falta CNPJ/CPF.';
const DESTE_ARQUIVO = new Set<string>();
/** O pull só devolve linha com updated_at abaixo do horizonte (now() − 2 s, MARGEM_HORIZONTE_PADRAO_MS): espera a margem. */
const esperarHorizonte = () => new Promise((fim) => setTimeout(fim, 2_500));

const cnpj = (base: number): string => completarCnpj(`${String(base).padStart(8, '0')}0001`);
const cpf = (base: number): string => completarCpf(String(base).padStart(9, '0'));
/** Troca o último dígito: o tamanho fica certo e o dígito verificador quebra. */
const quebrar = (doc: string): string => `${doc.slice(0, -1)}${(Number(doc.at(-1)) + 1) % 10}`;

function conectorSimulado(api: ApiDeTeste, t: Tenant, ip: string) {
  const cab = {
    authorization: `Bearer ${t.integracao.chave.chave}`,
    'x-macuxi-conector-id': t.integracao.identificador,
    'x-macuxi-conector-versao': VERSAO_CONECTOR,
    'user-agent': `macuxi-conector/${VERSAO_CONECTOR}`,
  };
  const chamar = (method: 'GET' | 'POST', url: string, payload?: object): Promise<LightMyRequestResponse> =>
    api.app.inject({
      method,
      url: `/integracao/v1${url}`,
      headers: cab,
      remoteAddress: ip,
      ...(payload ? { payload } : {}),
    });
  return {
    pendentes: async () => {
      const r = await chamar('GET', '/clientes/pendentes?limite=100');
      expect(r.statusCode, r.body).toBe(200);
      const clientes = (r.json() as { clientes: Array<{ cliente_uuid?: unknown }> }).clientes;
      return clientes
        .filter((c) => typeof c.cliente_uuid === 'string' && DESTE_ARQUIVO.has(c.cliente_uuid))
        .map((c) => ClienteParaErp.parse(c));
    },
    retorno: (uuid: string, corpo: object) =>
      chamar('POST', `/clientes/${uuid}/retorno`, {
        versao_contrato: VERSAO_CONTRATO,
        cliente_uuid: uuid,
        ocorrido_em: new Date().toISOString(), // hora-fixa-ok: carimbo do Hub, nunca comparado
        ...corpo,
      }),
  };
}

type LinhaCadastro = {
  tenant_id: string;
  documento: string | null;
  status_cadastro: string;
  revisao_cadastro: number;
  cadastro_incompleto: boolean;
  cadastro_campos_faltantes: string[];
};

describe.skipIf(semBanco())(
  'T-0203 — pré-cadastro sem CNPJ/CPF entra incompleto; com dígito inválido não salva (RN-CORE-16, 17, 79)',
  () => {
    let api: ApiDeTeste;
    let worker: pg.Pool;
    let erpA: ReturnType<typeof conectorSimulado>;
    const tk = { adminA: '', analistaA: '', vendedor1A: '', promotorA: '', adminB: '' };
    const pepperAntes = process.env.MACUXI_HUB_CHAVE_PEPPER;
    const novoId = () => {
      const id = randomUUID();
      DESTE_ARQUIVO.add(id);
      return id;
    };

    const linhas = async <T extends pg.QueryResultRow>(sql: string, p: unknown[] = []) =>
      (await api.admin.query<T>(sql, p)).rows;
    const cadastro = async (id: string) =>
      (
        await linhas<LinhaCadastro>(
          'select tenant_id, documento, status_cadastro, revisao_cadastro, cadastro_incompleto, cadastro_campos_faltantes from core.cliente where id = $1 and deleted_at is null',
          [id],
        )
      )[0];
    const despachar = async () => {
      const d = criarDespachante({ worker, app: criarBancoApp(api.pool), modulos: api.modulos });
      for (let i = 0; i < 40; i += 1) if ((await d.ciclo()).lidos === 0) return;
      throw new Error('a outbox não esvaziou em 40 ciclos');
    };
    /** Corpo do pré-cadastro; `documento` undefined = a chave nem vai no corpo (APK que não manda o campo vazio). */
    const pre = (id: string, documento: string | null | undefined, extra: Record<string, unknown> = {}) => ({
      id,
      origem: 'campo',
      razao_social: 'Mercado Sem Documento Ltda',
      ...(documento === undefined ? {} : { documento }),
      inscricao_estadual: 'ISENTO',
      ...ENDERECO,
      ...extra,
    });
    const postar = (token: string, corpo: object) =>
      api.chamar(token, { method: 'POST', url: '/v1/core/clientes/pre-cadastro', payload: corpo });
    const push = async (token: string, payload: { id: string } & Record<string, unknown>) => {
      const r = await api.chamar(token, {
        method: 'POST',
        url: '/v1/sync/push',
        payload: {
          itens: [{ entidade: 'cliente_pre_cadastro', id: payload.id, operacao: 'upsert', payload }],
        },
      });
      expect(r.statusCode, r.body).toBe(200);
      return (
        r.json() as { resultados: Array<{ id: string; status: string; codigo?: string; mensagem?: string }> }
      ).resultados[0]!;
    };
    const incompletoSemDocumento = {
      documento: null,
      status_cadastro: 'pendente',
      cadastro_incompleto: true,
      cadastro_campos_faltantes: ['documento'],
    };

    beforeAll(async () => {
      process.env.MACUXI_HUB_CHAVE_PEPPER = PEPPER_HUB_FIXTURE;
      api = await subirApi();
      if (!api.banco.urlWorker)
        throw new Error(
          'banco de teste sem urlWorker (MACUXI_PG_WORKER_SENHA): o fluxo precisa do despachante',
        );
      worker = new pg.Pool({ connectionString: api.banco.urlWorker, max: 2 });
      tk.adminA = (await api.sessao('admin@exemplo.com.br', A)).access_token;
      tk.analistaA = (await api.sessao('analista@exemplo.com.br', A)).access_token;
      tk.vendedor1A = (await api.sessao('vendedor@exemplo.com.br', A)).access_token;
      tk.promotorA = (await api.sessao('promotor@exemplo.com.br', A)).access_token;
      tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
      for (const [t, token] of [
        [A, tk.adminA],
        [B, tk.adminB],
      ] as const) {
        expect(
          (await licenca(api, token, 'tenant', 'integracao', true)).statusCode,
          `licença integracao em ${t.codigo}`,
        ).toBe(200);
        for (const perfil of ['admin', 'analista'])
          expect((await licenca(api, token, 'perfil', 'integracao', true, perfil)).statusCode).toBe(200);
      }
      await despachar();
      erpA = conectorSimulado(api, A, IP_A);
    }, 240_000);

    afterAll(async () => {
      if (pepperAntes === undefined) delete process.env.MACUXI_HUB_CHAVE_PEPPER;
      else process.env.MACUXI_HUB_CHAVE_PEPPER = pepperAntes;
      await worker?.end().catch(() => undefined);
      await api?.fechar();
    });

    it('(1) app e BKO sem CNPJ/CPF (nulo, vazio, só máscara ou sem a chave): salvo pendente, incompleto, faltando só o documento; o pull traz a linha "Cadastro incompleto: falta CNPJ/CPF."', async () => {
      const [s1, s2, s3, s4, completo] = [novoId(), novoId(), novoId(), novoId(), novoId()];
      expect(await push(tk.vendedor1A, pre(s1, null))).toMatchObject({ id: s1, status: 'aceito' });
      expect(await push(tk.vendedor1A, pre(s2, ''))).toMatchObject({ id: s2, status: 'aceito' });
      expect(await push(tk.vendedor1A, pre(s3, '___.___.___-__'))).toMatchObject({
        id: s3,
        status: 'aceito',
      });
      const bko = await postar(tk.adminA, pre(s4, undefined, { origem: 'bko' }));
      expect(bko.statusCode, bko.body).toBe(200);
      expect(PreCadastroClienteSaidaSchema.parse(bko.json())).toMatchObject({
        id: s4,
        status_cadastro: 'pendente',
        revisao: 1,
        ja_existia: false,
      });
      for (const id of [s1, s2, s3, s4])
        expect(await cadastro(id), id).toMatchObject({
          ...incompletoSemDocumento,
          tenant_id: A.tenantId,
          revisao_cadastro: 1,
        });
      // com documento válido o mesmo corpo entra completo
      expect(await push(tk.vendedor1A, pre(completo, cnpj(72_030_001)))).toMatchObject({ status: 'aceito' });
      expect(await cadastro(completo)).toMatchObject({
        cadastro_incompleto: false,
        cadastro_campos_faltantes: [],
      });

      // valor × regra: o aparelho recebe a lista do servidor e monta a linha da RN-CORE-17 (a mesma função da ficha e do Cliente 360)
      await esperarHorizonte();
      const pull = (await puxarTudo(api, tk.vendedor1A, 'cliente')).map((l) => ClienteSyncSchema.parse(l));
      const doPull = (id: string) => pull.find((c) => c.id === id);
      for (const id of [s1, s2, s3]) {
        const c = doPull(id);
        expect(c, `${id} no pull do vendedor`).toMatchObject({
          documento: null,
          cadastro_incompleto: true,
          cadastro_campos_faltantes: ['documento'],
        });
        expect(observacaoComCadastro(c!.observacao, c!.cadastro_campos_faltantes ?? [])).toBe(
          LINHA_SEM_DOCUMENTO,
        );
      }
      const c = doPull(completo)!;
      expect(observacaoComCadastro(c.observacao, c.cadastro_campos_faltantes ?? [])).toBeNull();
    });

    it('multi-tenant: documento nulo não colide entre clientes nem entre tenants; a unicidade vale só com documento, por tenant', async () => {
      const [a1, a2, b1, b2, aDoc, bDoc, aDup] = [
        novoId(),
        novoId(),
        novoId(),
        novoId(),
        novoId(),
        novoId(),
        novoId(),
      ];
      for (const [token, id] of [
        [tk.vendedor1A, a1],
        [tk.vendedor1A, a2],
        [tk.adminB, b1],
        [tk.adminB, b2],
      ] as const) {
        const r = await postar(token, pre(id, null, token === tk.adminB ? { origem: 'bko' } : {}));
        expect(r.statusCode, `${id}: ${r.body}`).toBe(200);
        expect(r.json()).toMatchObject({ ja_existia: false });
      }
      expect(await cadastro(b1)).toMatchObject({ ...incompletoSemDocumento, tenant_id: B.tenantId });
      expect(await cadastro(b2)).toMatchObject({ ...incompletoSemDocumento, tenant_id: B.tenantId });
      // o mesmo CNPJ em A e em B: cada tenant tem o seu
      const doc = cnpj(72_030_010);
      expect((await postar(tk.vendedor1A, pre(aDoc, doc))).statusCode).toBe(200);
      expect((await postar(tk.adminB, pre(bDoc, doc, { origem: 'bko' }))).statusCode).toBe(200);
      // no mesmo tenant, outro id com o documento de um pendente = 409, sem gravar
      const dup = await postar(tk.vendedor1A, pre(aDup, doc));
      expect([dup.statusCode, erroDe(dup).codigo]).toEqual([409, 'DOCUMENTO_JA_CADASTRADO']);
      expect(await cadastro(aDup)).toBeUndefined();
      // B não enxerga os clientes de A pelo pull, e A vê os seus
      await esperarHorizonte();
      const idsDeA = new Set((await puxarTudo(api, tk.vendedor1A, 'cliente')).map((l) => l.id));
      expect([a1, a2, aDoc].filter((id) => !idsDeA.has(id))).toEqual([]);
      const ids = new Set((await puxarTudo(api, tk.adminB, 'cliente')).map((l) => l.id));
      expect([a1, a2, aDoc].filter((id) => ids.has(id))).toEqual([]);
    });

    it('reenvio duplicado sem documento (push e rota): o mesmo id devolve ja_existia, sem regravar nem duplicar', async () => {
      const id = novoId();
      expect(await push(tk.vendedor1A, pre(id, null))).toMatchObject({ status: 'aceito' });
      expect(await push(tk.vendedor1A, pre(id, null))).toMatchObject({ status: 'aceito' });
      const r = await postar(tk.vendedor1A, pre(id, ''));
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ id, ja_existia: true, revisao: 1 });
      expect(await linhas('select 1 from core.cliente where id = $1', [id])).toHaveLength(1);
      expect(
        await linhas(
          "select 1 from plataforma.evento where agregado_id = $1 and nome = 'core.cliente.pre_cadastrado@1'",
          [id],
        ),
      ).toHaveLength(1);
    });

    it('(3) CNPJ/CPF com dígito inválido: o domain (offline) recusa no campo e a API responde 422 na rota e no push, sem gravar', async () => {
      const exigidos = camposExigidos(
        (
          await api.chamar(tk.adminA, { method: 'GET', url: '/v1/core/parametros/campos-obrigatorios' })
        ).json<{ obrigatorios: unknown }>().obrigatorios,
      );
      for (const [documento, texto] of [
        [quebrar(cnpj(72_030_020)), 'CNPJ inválido'],
        [quebrar(cpf(720_300_020)), 'CPF inválido'],
        ['11.222.333/0001-80', 'CNPJ inválido'],
        ['529.982.247-24', 'CPF inválido'],
      ] as const) {
        const id = novoId();
        expect(validarPreCadastro(pre(id, documento), exigidos).erros, documento).toEqual({
          documento: texto,
        });
        const r = await postar(tk.vendedor1A, pre(id, documento));
        expect([r.statusCode, erroDe(r).codigo], documento).toEqual([422, 'CAMPOS_OBRIGATORIOS']);
        expect((erroDe(r).detalhes as { campos?: string[] } | undefined)?.campos, documento).toEqual([
          'documento',
        ]);
        expect(r.body).toContain(`${texto}.`);
        expect(await push(tk.vendedor1A, pre(id, documento))).toMatchObject({
          id,
          status: 'rejeitado',
          codigo: 'CAMPOS_OBRIGATORIOS',
        });
        const bko = await postar(tk.adminA, pre(id, documento, { origem: 'bko' }));
        expect([bko.statusCode, erroDe(bko).codigo]).toEqual([422, 'CAMPOS_OBRIGATORIOS']);
        expect(await linhas('select 1 from core.cliente where id = $1', [id]), documento).toHaveLength(0);
      }
    });

    it('permissões inalteradas: promotor não pré-cadastra, com ou sem documento (403 na rota, PERFIL_SEM_ACESSO no push), sem gravar', async () => {
      for (const documento of [null, cnpj(72_030_030)]) {
        const id = novoId();
        const r = await postar(tk.promotorA, pre(id, documento));
        expect(r.statusCode, r.body).toBe(403);
        expect(await push(tk.promotorA, pre(id, documento))).toMatchObject({
          id,
          status: 'rejeitado',
          codigo: 'PERFIL_SEM_ACESSO',
        });
        expect(await linhas('select 1 from core.cliente where id = $1', [id])).toHaveLength(0);
      }
    });

    it('Hub e correção do recusado: o ERP recebe o pré-cadastro com documento nulo; a correção sem documento (app e BKO) segue incompleta e a com dígito inválido é recusada', async () => {
      const [app, bko] = [novoId(), novoId()];
      expect(await push(tk.vendedor1A, pre(app, null))).toMatchObject({ status: 'aceito' });
      expect(await push(tk.vendedor1A, pre(bko, null))).toMatchObject({ status: 'aceito' });
      await despachar();
      const entregues = await erpA.pendentes();
      for (const id of [app, bko])
        expect(
          entregues.find((c) => c.cliente_uuid === id),
          `${id} no Hub`,
        ).toMatchObject({ documento: null, revisao: 1 });
      for (const id of [app, bko]) {
        const r = await erpA.retorno(id, { status: 'rejeitado_erp', motivo: 'Falta o CNPJ', revisao: 1 });
        expect(r.statusCode, r.body).toBe(200);
      }
      await despachar();
      for (const id of [app, bko])
        expect(await cadastro(id)).toMatchObject({ status_cadastro: 'recusado', revisao_cadastro: 1 });

      // app: dígito inválido na correção = recusado, sem mudar a revisão; sem documento = revisão 2, incompleta
      expect(
        await push(tk.vendedor1A, pre(app, quebrar(cnpj(72_030_040)), { revisao_base: 1 })),
      ).toMatchObject({ status: 'rejeitado', codigo: 'CAMPOS_OBRIGATORIOS' });
      expect(await cadastro(app)).toMatchObject({
        status_cadastro: 'recusado',
        revisao_cadastro: 1,
        documento: null,
      });
      expect(await push(tk.vendedor1A, pre(app, null, { revisao_base: 1, numero: '200' }))).toMatchObject({
        status: 'aceito',
      });
      expect(await cadastro(app)).toMatchObject({ ...incompletoSemDocumento, revisao_cadastro: 2 });

      // BKO: a lista de recusados aceita o documento nulo; os dados atuais vêm com documento nulo
      const lista = await api.chamar(tk.analistaA, {
        method: 'GET',
        url: '/v1/core/clientes/pre-cadastro/recusados?situacao=recusado',
      });
      expect(lista.statusCode, lista.body).toBe(200);
      expect(RecusadosSaidaSchema.parse(lista.json()).itens.find((i) => i.cliente_id === bko)).toMatchObject({
        documento_mascarado: null,
      });
      const atual = await api.chamar(tk.analistaA, {
        method: 'GET',
        url: `/v1/core/clientes/${bko}/pre-cadastro`,
      });
      expect(atual.statusCode, atual.body).toBe(200);
      expect(PreCadastroAtualSchema.parse(atual.json())).toMatchObject({
        id: bko,
        documento: null,
        status_cadastro: 'recusado',
      });
      const { id: _id, origem: _origem, ...dados } = pre(bko, null, { numero: '300' });
      const put = (corpo: object) =>
        api.chamar(tk.analistaA, {
          method: 'PUT',
          url: `/v1/core/clientes/${bko}/pre-cadastro`,
          payload: { ...dados, revisao_base: 1, ...corpo },
        });
      const invalido = await put({ documento: quebrar(cpf(720_300_040)) });
      expect([invalido.statusCode, erroDe(invalido).codigo]).toEqual([422, 'CAMPOS_OBRIGATORIOS']);
      const ok = await put({});
      expect(ok.statusCode, ok.body).toBe(200);
      expect(await cadastro(bko)).toMatchObject({ ...incompletoSemDocumento, revisao_cadastro: 2 });
    });

    it('(2) RN-CORE-79: sem CNPJ/CPF, os demais campos da RN-CORE-16 seguem obrigatórios (domain = API)', async () => {
      // empresa sem a linha do parâmetro: padrão da RN-CORE-16 (este teste é o último: apaga a linha de A)
      await api.admin.query(
        // hora-fixa-ok: deleted_at do parâmetro apagado, nunca comparado
        "update plataforma.parametro set deleted_at = now() where tenant_id = $1 and modulo = 'core' and chave in ('cliente.campos_obrigatorios', 'cliente.pre_cadastro.obrigatorios') and deleted_at is null",
        [A.tenantId],
      );
      const exigidos = camposExigidos(undefined);
      const casos: Array<[string, Record<string, unknown>, number, string[]]> = [
        [
          'sem documento, o resto completo (IE não se aplica sem CNPJ)',
          pre(novoId(), null, { inscricao_estadual: null }),
          200,
          [],
        ],
        ['sem documento e sem CEP', pre(novoId(), null, { cep: null }), 422, ['cep']],
        ['sem documento e sem logradouro', pre(novoId(), null, { logradouro: null }), 422, ['logradouro']],
        [
          'CNPJ válido sem IE',
          pre(novoId(), cnpj(72_030_050), { inscricao_estadual: null }),
          422,
          ['inscricao_estadual'],
        ],
      ];
      for (const [nome, corpo, status, campos] of casos) {
        const dom = validarPreCadastro(corpo, exigidos);
        expect([dom.ok, Object.keys(dom.erros).sort()], `domain: ${nome}`).toEqual([status === 200, campos]);
        const r = await postar(tk.vendedor1A, corpo);
        const naApi =
          r.statusCode === 200
            ? []
            : (((erroDe(r).detalhes as { campos?: string[] } | undefined)?.campos ?? []) as string[]);
        expect([r.statusCode, [...naApi].sort()], `API: ${nome}: ${r.body}`).toEqual([status, campos]);
        if (status === 422) expect(r.body, nome).not.toContain('CPF/CNPJ');
      }
      expect(await cadastro(casos[0]![1].id as string)).toMatchObject(incompletoSemDocumento);
    });
  },
);

describe('T-0203 — regressão da carga do ERP (RN-INT-14): CNPJ/CPF inválido vindo do ERP conta como ausente, sem recusar a linha', () => {
  const registro = (documento: string | null) =>
    ({
      external_id: 'ERP-T0203',
      ocorrido_em: '2026-11-30T12:00:00Z',
      acao: 'atualizado',
      registro: {
        external_id: 'ERP-T0203',
        alterado_em: '2026-11-30T11:00:00Z',
        ativo: true,
        razao_social: 'Mercado do ERP',
        documento,
        inscricao_estadual: 'ISENTO',
        observacao: 'Entregar pela manhã',
        endereco: {
          logradouro: 'Rua A',
          numero: '10',
          bairro: 'Centro',
          cidade: 'Manaus',
          uf: 'AM',
          cep: '69005-000',
        },
      },
    }) as unknown as EventoClienteAtualizado;

  it('dígito inválido (CNPJ e CPF), sem documento e documento curto: upsert incompleto com "documento" faltando; a observação do ERP fica embaixo da linha automática', () => {
    for (const documento of [quebrar(cnpj(72_030_060)), quebrar(cpf(720_300_060)), null, '123']) {
      const p = planejarClienteDoErp(registro(documento), CAMPOS_CADASTRO_PADRAO);
      expect(p, String(documento)).toMatchObject({
        tipo: 'upsert',
        linha: { cadastro_incompleto: true, cadastro_campos_faltantes: ['documento'] },
      });
      if (p.tipo === 'upsert')
        expect(observacaoComCadastro(p.linha.observacao, p.linha.cadastro_campos_faltantes)).toBe(
          `${LINHA_SEM_DOCUMENTO}\nEntregar pela manhã`,
        );
    }
    expect(planejarClienteDoErp(registro(cnpj(72_030_060)), CAMPOS_CADASTRO_PADRAO)).toMatchObject({
      tipo: 'upsert',
      linha: { cadastro_incompleto: false, cadastro_campos_faltantes: [] },
    });
  });
});
