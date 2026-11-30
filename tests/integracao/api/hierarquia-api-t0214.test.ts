/**
 * T-0214 (ADR 0081; RN-CORE-83 a 90) — hierarquia por superior, "Acessa o sistema" e carteira com histórico pela API REAL
 * (createApp × Postgres como macuxi_app × fixture dois-tenants; migrações 0115 e 0116), mais o Hub → despachante → consumidores do Core
 * para o vendedor e a nota do ERP.
 *
 * Critérios cobertos aqui (os de domínio estão em tests/modulos/hierarquia-carteira-t0214.test.ts e no Core):
 * - 8: o sync entrega `usuario_hierarquia` (superior e gerente herdado) e a linha de `usuario` segue o contrato de antes (APK anterior);
 * - 5a/H4 (RN-CORE-89): o gerente lista só a equipe dele (direta e indireta); o supervisor, a dele; o analista vê o tenant;
 * - 5a/H5 (RN-CORE-90): supervisor ou gerente transferindo carteira para fora da equipe = 422 `CARTEIRA_FORA_DA_EQUIPE`, sem gravar;
 *   o admin transfere, o reenvio com o mesmo id não grava de novo (RN-CORE-86/87);
 * - 4 (RN-CORE-85): sem acesso, o login é recusado como o do inativo, as sessões caem e a licença não conta; ligar exige superior
 *   quando o cargo exige; o vendedor que chega pelo ERP nasce sem acesso e o reenvio do ERP nunca muda o acesso;
 * - 3: isolamento entre tenants nas rotas novas (acesso, carteira/movimentos, superiores-possiveis, empresa/cadastro);
 * - 5/H3 (RN-CORE-88): a nota do ERP copia o trio do pedido de origem, mesmo depois da troca do supervisor; sem pedido, fotografa a
 *   hierarquia do vendedor da nota ao recebê-la;
 * - valor × regra (RN-CORE-88): com troca de supervisor no meio, pedido e meta gravam o trio que a regra dá NO MOMENTO de cada gravação.
 *
 * ORÁCULO pelo texto das RN, sem chamar o domain do Core: `trioPelaRegra` sobe `core.usuario.superior_id` lido pelo admin. Supervisor
 * = o próprio (cargo supervisor) ou o superior imediato quando o cargo dele é supervisor; gerente = o próprio (cargo gerente) ou o
 * primeiro gerente subindo a partir do superior (RN-CORE-84). Hierarquia da fixture (0115, traduzida de core.equipe):
 * gerente ← supervisor ← {vendedor-1, promotor}; gerente ← vendedor-2 (equipe 2 sem responsável sobe pelas equipes-pai).
 * Os casos rodam em ordem: os primeiros leem a hierarquia da fixture; os do fim a trocam. Convenção: `it` = critério (vermelho =
 * defeito em recado ao dono). Os casos de valor × regra e H3 trocam o superior pelo banco (a projeção da 0115 acerta core.equipe),
 * para não depender do `PUT usuarios/:id`, que tem caso próprio.
 * Permissões de fábrica: supervisor e gerente têm `carteira.editar` (0115); a carteira também anda pelo app Gestão (sem superfície BKO).
 */
import { createHash, randomUUID } from 'node:crypto';
import { completarCnpj } from '@macuxi/comum/documento';
import { UsuarioSyncSchema } from '@macuxi/core/contracts';
import { PAGAMENTO_FIXTURE, PEPPER_HUB_FIXTURE } from '@macuxi/db/teste';
import { semBanco } from '@macuxi/db/teste/estado';
import { LoteAceito, LoteResultado, VERSAO_CONTRATO } from '@macuxi/integracao/contracts';
import type { ResultadoItemPush } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBancoApp } from '../../../apps/api/src/banco';
import { criarDespachante } from '../../../apps/api/src/despachante';
import { A, B, erroDe, licenca, subirApi, type ApiDeTeste } from '../apoio/api';

const U = A.usuarios;
const PA = PAGAMENTO_FIXTURE.A;
const P = `T214${randomUUID().slice(0, 4).toUpperCase()}`;
const VERSAO_CONECTOR = '1.2.0';
const IP_HUB = '198.51.100.14';
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
let seq = 0;
// hora-fixa-ok: alterado_em do Hub no relógio real (só ordena as versões da linha)
const alterado = () => new Date(Date.now() - 900_000 + (seq += 1) * 1_000).toISOString();
// hora-fixa-ok: nota de 3 dias atrás (passado em qualquer fuso; o mês não é o que se confere aqui)
const EMITIDA = `${new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10)}T15:00:00Z`;
/** Mês corrente no fuso do tenant A (as rotas usam o relógio real). */
const PERIODO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Manaus',
  year: 'numeric',
  month: '2-digit',
})
  .format(new Date())
  .slice(0, 7);

type Cargo = 'vendedor' | 'promotor' | 'supervisor' | 'gerente' | 'administrativo';
interface Trio {
  vendedor_id: string | null;
  supervisor_id: string | null;
  gerente_id: string | null;
}
const CARGO_DO_PERFIL: Record<string, Cargo> = {
  vendedor: 'vendedor',
  promotor: 'promotor',
  supervisor: 'supervisor',
  gerente: 'gerente',
};

describe.skipIf(semBanco())(
  'T-0214 — hierarquia, acesso e carteira pela API real (RN-CORE-83 a 90, Postgres)',
  () => {
    let api: ApiDeTeste;
    let worker: pg.Pool;
    const tk: Record<'admin' | 'analista' | 'gerente' | 'supervisor' | 'vendedor' | 'adminB', string> = {
      admin: '',
      analista: '',
      gerente: '',
      supervisor: '',
      vendedor: '',
      adminB: '',
    };
    let prodA = '';
    let entidadesAntes: string[] = [];

    const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
      (await api.admin.query<T>(sql, p)).rows;
    const usoDeLicenca = async (item: string) =>
      (
        await q<{ item: string; em_uso: number }>('select item, em_uso from plataforma.licencas_em_uso($1)', [
          A.tenantId,
        ])
      ).find((l) => l.item === item)!.em_uso;
    const idsDaLista = async (token: string): Promise<string[]> => {
      const r = await api.chamar(token, { method: 'GET', url: '/v1/core/usuarios' });
      expect(r.statusCode, r.body).toBe(200);
      return ((r.json() as { itens: Array<{ id: string }> }).itens ?? []).map((i) => i.id).sort();
    };
    const pull = async (token: string, entidade: string) => {
      const r = await api.chamar(token, { method: 'GET', url: `/v1/sync/pull?entidade=${entidade}` });
      expect(r.statusCode, `${entidade}: ${r.body}`).toBe(200);
      return (r.json() as { itens: Array<Record<string, unknown>> }).itens;
    };

    /** Oráculo de RN-CORE-84/88 pelo texto da regra, sobre o que está gravado em core.usuario. */
    async function trioPelaRegra(usuarioId: string): Promise<Trio> {
      const linhas = await q<{ id: string; superior_id: string | null; perfil: string }>(
        'select id, superior_id, perfil from core.usuario where tenant_id = $1 and deleted_at is null',
        [A.tenantId],
      );
      const por = new Map(linhas.map((l) => [l.id, l]));
      const cargo = (id: string): Cargo => CARGO_DO_PERFIL[por.get(id)!.perfil] ?? 'administrativo';
      const eu = por.get(usuarioId)!;
      const sup = eu.superior_id;
      const supervisor =
        cargo(usuarioId) === 'supervisor' ? usuarioId : sup && cargo(sup) === 'supervisor' ? sup : null;
      let gerente: string | null = cargo(usuarioId) === 'gerente' ? usuarioId : null;
      for (
        let atual = sup, n = 0;
        !gerente && atual && n < 10;
        atual = por.get(atual)?.superior_id ?? null, n += 1
      )
        if (cargo(atual) === 'gerente') gerente = atual;
      return { vendedor_id: usuarioId, supervisor_id: supervisor, gerente_id: gerente };
    }

    /** O mesmo conteúdo a cada envio do mesmo id (reenvio do aparelho, idempotente). */
    const pedidos = new Map<string, object>();
    const pedido = (pid: string) => {
      if (!pedidos.has(pid))
        pedidos.set(pid, {
          entidade: 'pedido',
          id: pid,
          operacao: 'upsert',
          payload: {
            id: pid,
            created_offline_at: new Date().toISOString(),
            customer_id: A.clientes.c1,
            discount_pct: 0,
            items: [{ product_id: prodA, quantity: 1 }],
            forma_pagamento_id: PA.formas.pix,
            prazo_pagamento_id: PA.prazos.pixAvista,
          },
        });
      return pedidos.get(pid)!;
    };
    const enviarPedido = async (pid: string) => {
      const r = await api.chamar(tk.vendedor, {
        method: 'POST',
        url: '/v1/sync/push',
        payload: { itens: [pedido(pid)] },
      });
      expect(r.statusCode, r.body).toBe(200);
      const [res] = (r.json() as { resultados: ResultadoItemPush[] }).resultados;
      expect(res, JSON.stringify(res)).toMatchObject({ id: pid, status: 'aceito' });
    };
    const trioDoPedido = async (pid: string) =>
      (
        await q<Trio>(
          'select vendedor_id::text, supervisor_id::text, gerente_id::text from vendedor.pedido where id = $1',
          [pid],
        )
      )[0];
    const trioDaMeta = async (usuario: string, indicador: string) =>
      (
        await q<Trio>(
          'select usuario_id::text as vendedor_id, supervisor_id::text, gerente_id::text from core.meta where tenant_id = $1 and usuario_id = $2 and periodo = $3 and indicador = $4 and deleted_at is null',
          [A.tenantId, usuario, PERIODO, indicador],
        )
      )[0];
    const gravarMeta = async (usuario: string, indicador: string, valor: number) => {
      const r = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/metas/${usuario}/${PERIODO}`,
        payload: { indicador, valor },
      });
      expect(r.statusCode, r.body).toBe(200);
    };
    /** Troca do superior pelo banco (a projeção da 0115 refaz core.equipe no commit). */
    const trocarSuperior = async (usuario: string, superior: string | null) => {
      await q('update core.usuario set superior_id = $2 where tenant_id = $1 and id = $3', [
        A.tenantId,
        superior,
        usuario,
      ]);
    };
    /** A horizonte do pull fica 2 s atrás do relógio do banco (ADR 0006): espera a linha recém-gravada entrar. */
    const esperarHorizonte = () => new Promise((ok) => setTimeout(ok, 2_500));

    // ---- Hub → despachante (mesmo caminho do T-0186) ----
    const despachar = async () => {
      const d = criarDespachante({ worker, app: criarBancoApp(api.pool), modulos: api.modulos });
      for (let i = 0; i < 40; i += 1) if ((await d.ciclo()).lidos === 0) return;
      throw new Error('a outbox não esvaziou em 40 ciclos');
    };
    async function aplicarDoErp(
      entidade: 'vendedor' | 'cliente' | 'nota',
      registros: object[],
    ): Promise<void> {
      const corpo = {
        versao_contrato: VERSAO_CONTRATO,
        entidade,
        modo: 'delta' as const,
        conector_id: A.integracao.identificador,
        versao_conector: VERSAO_CONECTOR,
        enviado_em: alterado(),
        registros,
      };
      const headers = {
        authorization: `Bearer ${A.integracao.chave.chave}`,
        'x-macuxi-conector-id': A.integracao.identificador,
        'x-macuxi-conector-versao': VERSAO_CONECTOR,
        'user-agent': `macuxi-conector/${VERSAO_CONECTOR}`,
        'idempotency-key': sha256(JSON.stringify({ ...corpo, enviado_em: undefined })),
      };
      const r = await api.app.inject({
        method: 'POST',
        url: '/integracao/v1/lotes',
        headers,
        remoteAddress: IP_HUB,
        payload: corpo,
      });
      expect(r.statusCode, `${entidade}: ${r.body}`).toBe(202);
      const aceito = LoteAceito.parse(r.json());
      await despachar();
      const c = await api.app.inject({
        method: 'GET',
        url: `/integracao/v1/lotes/${aceito.lote_id}`,
        headers,
        remoteAddress: IP_HUB,
      });
      const res = LoteResultado.parse(c.json());
      expect(res.erros, `${entidade}: ${JSON.stringify(res.erros)}`).toEqual([]);
      expect(res.status, entidade).toBe('concluido');
      const falhas = await q<{ nome: string; ultimo_erro: string | null }>(
        'select nome, ultimo_erro from plataforma.evento where tenant_id = $1 and publicado_em is null and tentativas > 0',
        [A.tenantId],
      );
      expect(falhas, 'eventos com falha no consumidor').toEqual([]);
    }

    beforeAll(async () => {
      process.env.MACUXI_HUB_CHAVE_PEPPER = PEPPER_HUB_FIXTURE;
      api = await subirApi();
      if (!api.banco.urlWorker)
        throw new Error('banco de teste sem urlWorker: a carga do ERP precisa do despachante');
      worker = new pg.Pool({ connectionString: api.banco.urlWorker, max: 2 });
      tk.admin = (await api.sessao('admin@exemplo.com.br')).access_token;
      tk.analista = (await api.sessao('analista@exemplo.com.br')).access_token;
      tk.gerente = (await api.sessao('gerente@exemplo.com.br')).access_token;
      tk.supervisor = (await api.sessao('supervisor@exemplo.com.br')).access_token;
      tk.vendedor = (await api.sessao('vendedor@exemplo.com.br')).access_token;
      tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
      prodA = (
        await q<{ id: string }>("select id from core.produto where tenant_id = $1 and sku = 'ALFA-001'", [
          A.tenantId,
        ])
      )[0]!.id;
      const lic = await licenca(api, tk.admin, 'tenant', 'integracao', true);
      expect(lic.statusCode, lic.body).toBe(200);
      const [orig] = await q<{ entidades: string[] }>(
        'select entidades from integracao.conector where id = $1',
        [A.integracao.conector],
      );
      entidadesAntes = orig!.entidades;
      const faltam = ['vendedor', 'cliente', 'nota'].filter((e) => !entidadesAntes.includes(e));
      if (faltam.length)
        await q('update integracao.conector set entidades = entidades || $2::text[] where id = $1', [
          A.integracao.conector,
          faltam,
        ]);
      await despachar();
      // hora-fixa-ok: concluido_em do lote antigo da fixture, nunca comparado
      await q(
        "update integracao.lote set status = 'concluido', concluido_em = now() where status in ('recebido', 'processando')",
      );
      // premissa da fixture traduzida pela 0115 (o oráculo dos casos abaixo depende dela): a equipe sem responsável do
      // vendedor-2 sobe pelas equipes-pai até o gerente (0115 sem perda)
      const sup = Object.fromEntries(
        (
          await q<{ id: string; superior_id: string | null }>(
            'select id, superior_id from core.usuario where tenant_id = $1',
            [A.tenantId],
          )
        ).map((l) => [l.id, l.superior_id]),
      );
      expect([
        sup[U.supervisor],
        sup[U.vendedor1],
        sup[U.promotor],
        sup[U.vendedor2],
        sup[U.gerente],
      ]).toEqual([U.gerente, U.supervisor, U.supervisor, U.gerente, null]);
    }, 300_000);

    afterAll(async () => {
      if (api)
        await q('update integracao.conector set entidades = $2::text[] where id = $1', [
          A.integracao.conector,
          entidadesAntes,
        ]).catch(() => undefined);
      await worker?.end();
      await api?.fechar();
    });

    // ------------------------------------------------------------------ critério 8: sync sem quebrar o APK anterior
    it('8 (ADR 0081 §5.4): o pull entrega usuario_hierarquia com superior e gerente herdado; a linha de usuario segue o contrato estrito de antes', async () => {
      await esperarHorizonte();
      const hier = await pull(tk.vendedor, 'usuario_hierarquia');
      const minha = hier.find((l) => l.id === U.vendedor1);
      expect(minha, JSON.stringify(hier)).toMatchObject({
        id: U.vendedor1,
        superior_id: U.supervisor,
        gerente_id: U.gerente,
      });
      const oraculo = await trioPelaRegra(U.vendedor1);
      expect(minha!.gerente_id).toBe(oraculo.gerente_id);
      const usuarios = await pull(tk.vendedor, 'usuario');
      expect(usuarios.length).toBeGreaterThan(0);
      for (const l of usuarios) {
        // o APK v1.0.45 valida com o schema estrito: nada novo na linha de usuario
        expect(() => UsuarioSyncSchema.parse(l), JSON.stringify(l)).not.toThrow();
        expect(Object.keys(l)).not.toEqual(expect.arrayContaining(['superior_id']));
        expect(Object.keys(l)).not.toEqual(expect.arrayContaining(['acessa_sistema']));
        expect(Object.keys(l)).not.toEqual(expect.arrayContaining(['gerente_id']));
      }
    });

    // ------------------------------------------------------------------ H4 (RN-CORE-89)
    it('H4 (RN-CORE-89): o gerente lista ele e a equipe abaixo (supervisor, vendedor-1, promotor e o vendedor-2 direto), nunca o administrativo', async () => {
      const lista = await idsDaLista(tk.gerente);
      expect(lista).toEqual(
        expect.arrayContaining([U.gerente, U.supervisor, U.vendedor1, U.promotor, U.vendedor2]),
      );
      for (const fora of [U.admin, U.analista, U.assistente]) expect(lista).not.toContain(fora);
    });

    it('H4 (RN-CORE-89): vendedor sem superior fica fora da lista do gerente e volta quando o superior volta', async () => {
      await trocarSuperior(U.vendedor2, null);
      try {
        expect(await trioPelaRegra(U.vendedor2)).toMatchObject({ gerente_id: null });
        expect(await idsDaLista(tk.gerente)).not.toContain(U.vendedor2);
      } finally {
        await trocarSuperior(U.vendedor2, U.gerente);
      }
      expect(await idsDaLista(tk.gerente)).toContain(U.vendedor2);
    });

    it('H4 (RN-CORE-89): o admin lista todos os usuários do tenant; o analista (administrativo) vê todos os clientes do tenant; nada do B', async () => {
      const todosA = (
        await q<{ id: string }>('select id from core.usuario where tenant_id = $1 and deleted_at is null', [
          A.tenantId,
        ])
      )
        .map((l) => l.id)
        .sort();
      expect(await idsDaLista(tk.admin)).toEqual(todosA);
      // o analista não tem usuario.ver de fábrica (permissões iguais às de hoje): o escopo dele se confere nos clientes
      const r = await api.chamar(tk.analista, { method: 'GET', url: '/v1/core/clientes?limite=200' });
      expect(r.statusCode, r.body).toBe(200);
      const vistos = ((r.json() as { itens: Array<{ id: string }> }).itens ?? []).map((c) => c.id);
      expect(vistos).toEqual(expect.arrayContaining(Object.values(A.clientes)));
      expect(vistos).not.toContain(B.clientes.c1);
    });

    // ------------------------------------------------------------------ H5 (RN-CORE-90) e RN-CORE-86/87
    const transferir = (id: string, de: string, para: string, clientes: string[]) => ({
      id,
      tipo: 'transferir',
      papel: 'vendedor',
      de_usuario_id: de,
      para_usuario_id: para,
      clientes: { ids: clientes },
    });
    const movimentosDa = async (op: string) =>
      Number(
        (
          await q<{ n: string }>('select count(*) as n from core.carteira_movimento where operacao_id = $1', [
            op,
          ])
        )[0]!.n,
      );

    const APP_GESTAO = { 'x-macuxi-app': 'gestao/1.0.45' };

    it('H5 (RN-CORE-90): supervisor transferindo do vendedor dele para o vendedor-2 (fora da equipe) = 422 CARTEIRA_FORA_DA_EQUIPE, na prévia e na gravação, sem gravar nada', async () => {
      const op = randomUUID();
      for (const url of ['/v1/core/carteira/movimentos/previa', '/v1/core/carteira/movimentos']) {
        const r = await api.chamar(tk.supervisor, {
          method: 'POST',
          url,
          payload: transferir(op, U.vendedor1, U.vendedor2, [A.clientes.c3]),
        });
        expect(r.statusCode, `${url}: ${r.body}`).toBe(422);
        const e = erroDe(r);
        expect(e.codigo).toBe('RN-CORE-90');
        expect(e.detalhes).toMatchObject({ erro: 'CARTEIRA_FORA_DA_EQUIPE' });
      }
      expect(await movimentosDa(op)).toBe(0);
      expect(
        await q(
          'select 1 from core.carteira where cliente_id = $1 and usuario_id = $2 and deleted_at is null',
          [A.clientes.c3, U.vendedor2],
        ),
      ).toEqual([]);
    });

    it('H5 (RN-CORE-90): supervisor pelo app Gestão; dentro da equipe aceito (prévia e gravação), fora da equipe 422 CARTEIRA_FORA_DA_EQUIPE', async () => {
      const chamar = (url: string, corpo: object) =>
        api.chamar(tk.supervisor, { method: 'POST', url, headers: APP_GESTAO, payload: corpo });
      // dentro: retirar o c3 do vendedor-1 (da equipe dele); o admin devolve no fim (o c3 sai do escopo do supervisor ao ser retirado)
      const tirar = { id: randomUUID(), tipo: 'retirar', papel: 'vendedor', de_usuario_id: U.vendedor1, clientes: { ids: [A.clientes.c3] } };
      const previa = await chamar('/v1/core/carteira/movimentos/previa', tirar);
      expect(previa.statusCode, previa.body).toBe(200);
      expect(await movimentosDa(tirar.id)).toBe(0);
      const gravou = await chamar('/v1/core/carteira/movimentos', tirar);
      expect(gravou.statusCode, gravou.body).toBe(200);
      expect(gravou.json()).toEqual(previa.json());
      expect(gravou.json()).toEqual({ id: tirar.id, afetados: 1, ignorados: [] });
      expect(await movimentosDa(tirar.id)).toBe(1);
      const devolver = { id: randomUUID(), tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: U.vendedor1, clientes: { ids: [A.clientes.c3] } };
      const devolveu = await api.chamar(tk.admin, { method: 'POST', url: '/v1/core/carteira/movimentos', payload: devolver });
      expect(devolveu.statusCode, devolveu.body).toBe(200);
      expect(
        await q<{ usuario_id: string }>(
          "select usuario_id::text from core.carteira where cliente_id = $1 and papel = 'vendedor' and deleted_at is null",
          [A.clientes.c3],
        ),
      ).toEqual([{ usuario_id: U.vendedor1 }]);
      // fora: o vendedor-2 responde ao gerente, não ao supervisor
      const op = randomUUID();
      for (const url of ['/v1/core/carteira/movimentos/previa', '/v1/core/carteira/movimentos']) {
        const r = await chamar(url, transferir(op, U.vendedor1, U.vendedor2, [A.clientes.c3]));
        expect(r.statusCode, `${url}: ${r.body}`).toBe(422);
        expect(erroDe(r).detalhes).toMatchObject({ erro: 'CARTEIRA_FORA_DA_EQUIPE' });
      }
      expect(await movimentosDa(op)).toBe(0);
    });

    it('H5 (RN-CORE-90): o gerente tem carteira.editar de fábrica; levar a carteira para um vendedor fora da equipe dele = 422 CARTEIRA_FORA_DA_EQUIPE', async () => {
      const op = randomUUID();
      // o vendedor-2 sai da equipe do gerente (sem superior) só neste caso
      await trocarSuperior(U.vendedor2, null);
      try {
        const r = await api.chamar(tk.gerente, {
          method: 'POST',
          url: '/v1/core/carteira/movimentos',
          payload: transferir(op, U.vendedor1, U.vendedor2, [A.clientes.c3]),
        });
        expect(r.statusCode, r.body).toBe(422);
        expect(erroDe(r).detalhes).toMatchObject({ erro: 'CARTEIRA_FORA_DA_EQUIPE' });
        expect(await movimentosDa(op)).toBe(0);
      } finally {
        await trocarSuperior(U.vendedor2, U.gerente);
      }
    });

    it('RN-CORE-86/87 e H5: o admin transfere (1 afetado, saiu e entrou no histórico); o reenvio com o mesmo id devolve o mesmo resultado sem gravar de novo', async () => {
      const op = randomUUID();
      const corpo = transferir(op, U.vendedor1, U.vendedor2, [A.clientes.c3]);
      const r1 = await api.chamar(tk.admin, {
        method: 'POST',
        url: '/v1/core/carteira/movimentos',
        payload: corpo,
      });
      expect(r1.statusCode, r1.body).toBe(200);
      expect(r1.json()).toEqual({ id: op, afetados: 1, ignorados: [] });
      expect(await movimentosDa(op)).toBe(2);
      const r2 = await api.chamar(tk.admin, {
        method: 'POST',
        url: '/v1/core/carteira/movimentos',
        payload: corpo,
      });
      expect(r2.statusCode, r2.body).toBe(200);
      expect(r2.json()).toEqual(r1.json());
      expect(await movimentosDa(op)).toBe(2);
      const vivos = await q<{ usuario_id: string }>(
        "select usuario_id::text from core.carteira where cliente_id = $1 and papel = 'vendedor' and deleted_at is null",
        [A.clientes.c3],
      );
      expect(vivos).toEqual([{ usuario_id: U.vendedor2 }]);
    });

    // ------------------------------------------------------------------ isolamento entre tenants nas rotas novas
    it('3 (RN-CORE-05): o admin do B não alcança o A nas rotas novas (acesso 404, carteira 422 USUARIO_INVALIDO, histórico, superiores e empresa só do B)', async () => {
      const acesso = await api.chamar(tk.adminB, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.vendedor1}/acesso`,
        payload: { acessa_sistema: false },
      });
      expect(acesso.statusCode, acesso.body).toBe(404);
      expect(
        (
          await q<{ acessa_sistema: boolean }>('select acessa_sistema from core.usuario where id = $1', [
            U.vendedor1,
          ])
        )[0]!.acessa_sistema,
      ).toBe(true);

      const op = randomUUID();
      const cart = await api.chamar(tk.adminB, {
        method: 'POST',
        url: '/v1/core/carteira/movimentos',
        payload: transferir(op, U.vendedor1, B.usuarios.vendedor, [A.clientes.c1]),
      });
      expect(cart.statusCode, cart.body).toBe(422);
      expect(erroDe(cart).detalhes).toMatchObject({ erro: 'USUARIO_INVALIDO' });
      expect(await movimentosDa(op)).toBe(0);

      const hist = await api.chamar(tk.adminB, {
        method: 'GET',
        url: '/v1/core/carteira/movimentos?limite=200',
      });
      expect(hist.statusCode, hist.body).toBe(200);
      const idsA = new Set([...Object.values(U), ...Object.values(A.clientes)]);
      for (const m of (hist.json() as { itens: Array<{ cliente_id: string; usuario_id: string }> }).itens) {
        expect(idsA.has(m.cliente_id) || idsA.has(m.usuario_id), JSON.stringify(m)).toBe(false);
      }

      const sup = await api.chamar(tk.adminB, {
        method: 'GET',
        url: '/v1/core/usuarios/superiores-possiveis?cargo=vendedor',
      });
      expect(sup.statusCode, sup.body).toBe(200);
      for (const s of (sup.json() as { itens: Array<{ id: string }> }).itens)
        expect(idsA.has(s.id), s.id).toBe(false);

      const empresa = await api.chamar(tk.adminB, { method: 'GET', url: '/v1/core/empresa/cadastro' });
      expect(empresa.statusCode, empresa.body).toBe(200);
      expect(JSON.stringify(empresa.json())).not.toContain(A.tenantId);

      expect((await idsDaLista(tk.adminB)).some((id) => idsA.has(id))).toBe(false);
    });

    // ------------------------------------------------------------------ critério 4 (RN-CORE-85)
    it('4 (RN-CORE-85): sem acesso, o login é recusado igual ao do inativo, a sessão aberta cai e a licença de promotor deixa de contar; religar volta tudo', async () => {
      // a fixture deixa o teste grátis do A vencido (RN-PLA-04 recusaria ligar); aqui o A está dentro do teste
      const [assinatura] = await q<{ teste_ate: Date }>(
        'select teste_ate from plataforma.assinatura where tenant_id = $1 and deleted_at is null',
        [A.tenantId],
      );
      await q(
        "update plataforma.assinatura set teste_ate = now() + interval '30 days' where tenant_id = $1 and deleted_at is null",
        [A.tenantId],
      );
      const promotor = await api.sessao('promotor@exemplo.com.br');
      const usoAntes = await usoDeLicenca('promotor');
      expect(usoAntes).toBeGreaterThan(0);

      const off = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.promotor}/acesso`,
        payload: { acessa_sistema: false },
      });
      expect(off.statusCode, off.body).toBe(200);
      expect(off.json()).toEqual({ id: U.promotor, acessa_sistema: false, sessoes_revogadas: true });
      expect(await usoDeLicenca('promotor')).toBe(usoAntes - 1);

      const semAcesso = await api.entrar('promotor@exemplo.com.br');
      // referência: o login do inativo (assistente desativado só para comparar a resposta)
      const desat = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.assistente}/ativo`,
        payload: { ativo: false },
      });
      expect(desat.statusCode, desat.body).toBe(200);
      const inativo = await api.entrar('assistente@exemplo.com.br');
      expect(semAcesso.statusCode).not.toBe(200);
      expect(semAcesso.statusCode).toBe(inativo.statusCode);
      expect(erroDe(semAcesso)).toEqual(erroDe(inativo));
      const reat = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.assistente}/ativo`,
        payload: { ativo: true },
      });
      expect(reat.statusCode, reat.body).toBe(200);

      const velha = await api.chamar(promotor.access_token, { method: 'GET', url: '/v1/me/modulos' });
      expect(velha.statusCode, 'a sessão aberta antes de tirar o acesso cai').toBe(401);

      const on = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.promotor}/acesso`,
        payload: { acessa_sistema: true },
      });
      expect(on.statusCode, on.body).toBe(200);
      expect(await usoDeLicenca('promotor')).toBe(usoAntes);
      expect((await api.entrar('promotor@exemplo.com.br')).statusCode).toBe(200);
      if (assinatura)
        await q(
          'update plataforma.assinatura set teste_ate = $2 where tenant_id = $1 and deleted_at is null',
          [A.tenantId, assinatura.teste_ate],
        );
    });

    it('RN-CORE-83: o admin troca o superior pelo BKO (PUT usuarios/:id) e o gerente herdado acompanha; supervisor como superior do gerente = 422 SUPERIOR_CARGO', async () => {
      const r = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.vendedor2}`,
        payload: { superior_id: U.supervisor },
      });
      expect(r.statusCode, r.body).toBe(200);
      expect(await trioPelaRegra(U.vendedor2)).toEqual({
        vendedor_id: U.vendedor2,
        supervisor_id: U.supervisor,
        gerente_id: U.gerente,
      });
      const h = await q<{ superior_id: string | null; gerente_id: string | null }>(
        'select superior_id::text, gerente_id::text from core.v_usuario_hierarquia where usuario_id = $1',
        [U.vendedor2],
      );
      expect(h).toEqual([{ superior_id: U.supervisor, gerente_id: U.gerente }]);
      const cargo = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.gerente}`,
        payload: { superior_id: U.supervisor },
      });
      expect(cargo.statusCode, cargo.body).toBe(422);
      expect(erroDe(cargo).detalhes).toMatchObject({ erro: 'SUPERIOR_CARGO' });
      await trocarSuperior(U.vendedor2, U.gerente);
    });

    it('RN-CORE-83: gerente → gerente → gerente; fechar o ciclo = 422 SUPERIOR_CICLO, sem gravar', async () => {
      // dois gerentes a mais, sem acesso (fora da licença): g3 → g2 → gerente da fixture
      const g2 = randomUUID();
      const g3 = randomUUID();
      for (const [id, nome, superior] of [
        [g2, 'Gerente Dois', U.gerente],
        [g3, 'Gerente Tres', g2],
      ] as const)
        await q(
          "insert into core.usuario (id, tenant_id, nome, email, perfil, superior_id, acessa_sistema) values ($1, $2, $3, $4, 'gerente', $5, false)",
          [id, A.tenantId, `${nome} ${P}`, `${id}@exemplo.com.br`, superior],
        );
      try {
        const ciclo = await api.chamar(tk.admin, {
          method: 'PUT',
          url: `/v1/core/usuarios/${U.gerente}`,
          payload: { superior_id: g3 },
        });
        expect(ciclo.statusCode, ciclo.body).toBe(422);
        expect(erroDe(ciclo).detalhes).toMatchObject({ erro: 'SUPERIOR_CICLO' });
        expect(
          (await q<{ superior_id: string | null }>('select superior_id::text from core.usuario where id = $1', [U.gerente]))[0]!
            .superior_id,
        ).toBeNull();
      } finally {
        // hora-fixa-ok: deleted_at das linhas do caso, nunca comparado
        await q('update core.usuario set deleted_at = now() where id = any($1::uuid[])', [[g3, g2]]);
      }
    });

    it('4 (RN-CORE-85 × RN-CORE-83): ligar o acesso do vendedor sem superior é recusado (422); idempotente quando já está no estado pedido', async () => {
      await trocarSuperior(U.vendedor2, null);
      const off = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.vendedor2}/acesso`,
        payload: { acessa_sistema: false },
      });
      expect(off.statusCode, off.body).toBe(200);
      const deNovo = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.vendedor2}/acesso`,
        payload: { acessa_sistema: false },
      });
      expect(deNovo.json()).toEqual({ id: U.vendedor2, acessa_sistema: false, sessoes_revogadas: false });
      const on = await api.chamar(tk.admin, {
        method: 'PUT',
        url: `/v1/core/usuarios/${U.vendedor2}/acesso`,
        payload: { acessa_sistema: true },
      });
      expect(on.statusCode, on.body).toBe(422);
      expect(erroDe(on).codigo).toBe('RN-CORE-85');
      expect(
        (
          await q<{ acessa_sistema: boolean }>('select acessa_sistema from core.usuario where id = $1', [
            U.vendedor2,
          ])
        )[0]!.acessa_sistema,
      ).toBe(false);
      // devolve como a fixture tinha (com acesso e o gerente de superior), pelo banco: o caso de cima já provou a recusa
      await q('update core.usuario set acessa_sistema = true where id = $1', [U.vendedor2]);
      await trocarSuperior(U.vendedor2, U.gerente);
    });

    it('4 (RN-CORE-85): o vendedor que chega pelo ERP nasce sem acesso e fora da licença; o reenvio do ERP não liga nem desliga o acesso', async () => {
      const ext = `${P}-V1`;
      const registro = (nome: string) => ({
        external_id: ext,
        alterado_em: alterado(),
        nome,
        email: `${P.toLowerCase()}.erp@exemplo.com.br`,
        telefone: null,
      });
      const usoAntes = await usoDeLicenca('vendedor');
      await aplicarDoErp('vendedor', [registro(`Vendedor ${P}`)]);
      const lido = async () =>
        (
          await q<{ id: string; acessa_sistema: boolean; nome: string }>(
            'select id, acessa_sistema, nome from core.usuario where tenant_id = $1 and external_id = $2 and deleted_at is null',
            [A.tenantId, ext],
          )
        )[0];
      const novo = await lido();
      expect(novo, 'o vendedor do ERP foi criado').toBeDefined();
      expect(novo!.acessa_sistema).toBe(false);
      expect(await usoDeLicenca('vendedor')).toBe(usoAntes);

      await aplicarDoErp('vendedor', [registro(`Vendedor ${P} Renomeado`)]);
      expect(await lido()).toMatchObject({
        id: novo!.id,
        acessa_sistema: false,
        nome: `Vendedor ${P} Renomeado`,
      });

      // o admin ligou (pelo banco: o provisório não tem e-mail real nem superior); o reenvio seguinte não desliga
      await q('update core.usuario set acessa_sistema = true where id = $1', [novo!.id]);
      await aplicarDoErp('vendedor', [registro(`Vendedor ${P}`)]);
      expect(await lido()).toMatchObject({ id: novo!.id, acessa_sistema: true, nome: `Vendedor ${P}` });
      await q('update core.usuario set acessa_sistema = false where id = $1', [novo!.id]);
    });

    // ------------------------------------------------------------------ valor × regra e H3 (RN-CORE-88), com troca de supervisor no meio
    it('valor × regra (RN-CORE-88): pedido e meta gravam o trio da regra no momento; a troca do supervisor muda só o que é gravado depois', async () => {
      const ped1 = randomUUID();
      const ped2 = randomUUID();
      // antes da troca: vendedor-1 → supervisor → gerente
      const antes = await trioPelaRegra(U.vendedor1);
      expect(antes).toEqual({ vendedor_id: U.vendedor1, supervisor_id: U.supervisor, gerente_id: U.gerente });
      await enviarPedido(ped1);
      await gravarMeta(U.vendedor1, 'venda_cents', 1_000_000);
      await gravarMeta(U.vendedor1, 'visitas', 40);
      expect(await trioDoPedido(ped1)).toEqual(antes);
      expect(await trioDaMeta(U.vendedor1, 'venda_cents')).toEqual(antes);
      expect(await trioDaMeta(U.vendedor1, 'visitas')).toEqual(antes);

      // troca no meio: o vendedor-1 passa a responder direto ao gerente (Q1)
      await trocarSuperior(U.vendedor1, U.gerente);
      try {
        const depois = await trioPelaRegra(U.vendedor1);
        expect(depois).toEqual({ vendedor_id: U.vendedor1, supervisor_id: null, gerente_id: U.gerente });

        await enviarPedido(ped2);
        await gravarMeta(U.vendedor1, 'venda_cents', 1_200_000);
        expect(await trioDoPedido(ped2), 'pedido novo: o trio do momento').toEqual(depois);
        expect(await trioDaMeta(U.vendedor1, 'venda_cents'), 'meta regravada: fotografa de novo').toEqual(
          depois,
        );
        expect(await trioDoPedido(ped1), 'pedido antigo: não muda').toEqual(antes);
        expect(
          await trioDaMeta(U.vendedor1, 'visitas'),
          'meta não regravada: fica com a fotografia anterior',
        ).toEqual(antes);
        // o reenvio do pedido antigo não fotografa de novo
        await enviarPedido(ped1);
        expect(await trioDoPedido(ped1)).toEqual(antes);
        // e o H4 acompanha: o gerente segue vendo o vendedor-1
        expect(await idsDaLista(tk.gerente)).toContain(U.vendedor1);
      } finally {
        await trocarSuperior(U.vendedor1, U.supervisor);
      }
    });

    it('H3 (RN-CORE-88): a nota do ERP copia o trio do pedido de origem mesmo depois da troca; sem pedido, fotografa o vendedor ao receber', async () => {
      const extV = `${P}-V06`;
      // o Hub só aceita nota de vendedor e cliente que ele já recebeu. O vendedor-1 vem do ERP pelo mesmo e-mail (adoção,
      // RN-CORE-58): ganha o código e segue com o acesso que tinha (RN-CORE-85: a carga nunca muda o acesso de quem já existe)
      await aplicarDoErp('vendedor', [
        {
          external_id: extV,
          alterado_em: alterado(),
          nome: 'Vendedor Um',
          email: 'vendedor@exemplo.com.br',
          telefone: null,
        },
      ]);
      expect(
        await q('select external_id, acessa_sistema from core.usuario where id = $1', [U.vendedor1]),
      ).toEqual([{ external_id: extV, acessa_sistema: true }]);
      // e um cliente do ERP só para a nota (o trio vem do pedido, não do cliente)
      const extCli = `${P}-C1`;
      await aplicarDoErp('cliente', [
        {
          external_id: extCli,
          alterado_em: alterado(),
          razao_social: `Mercado ${P} Ltda`,
          nome_fantasia: `Mercado ${P}`,
          documento: completarCnpj('214214214001'),
          inscricao_estadual: 'ISENTO',
          vendedor_external_id: null,
          endereco: {
            logradouro: 'Av. Djalma Batista',
            numero: '214',
            bairro: 'Chapada',
            cidade: 'Manaus',
            uf: 'AM',
            cep: '69050-010',
          },
          latitude: -3.1,
          longitude: -60.02,
          telefone: '92999990214',
          email: null,
          limite_credito_cents: 10_000_000,
          contatos: [],
        },
      ]);
      const ped = randomUUID();
      await enviarPedido(ped);
      const doPedido = await trioDoPedido(ped);
      expect(doPedido).toEqual({
        vendedor_id: U.vendedor1,
        supervisor_id: U.supervisor,
        gerente_id: U.gerente,
      });

      await trocarSuperior(U.vendedor1, U.gerente);
      try {
        const nota = (ext: string, pedidoUuid: string | null, numero: string) => ({
          external_id: ext,
          alterado_em: alterado(),
          cliente_external_id: extCli,
          vendedor_external_id: extV,
          tipo: 'faturamento',
          numero,
          serie: '1',
          emitida_em: EMITIDA,
          total_cents: 54_321,
          quantidade_itens: 1,
          pedido_uuid: pedidoUuid,
          cancelada: false,
        });
        await aplicarDoErp('nota', [nota(`${P}-NF1`, ped, '214001'), nota(`${P}-NF2`, null, '214002')]);
        const trioDaNota = async (ext: string) =>
          (
            await q<Trio>(
              'select usuario_id::text as vendedor_id, supervisor_id::text, gerente_id::text from core.nota_erp where tenant_id = $1 and external_id = $2 and deleted_at is null',
              [A.tenantId, ext],
            )
          )[0];
        expect(await trioDaNota(`${P}-NF1`), 'nota com pedido: o trio do pedido').toEqual(doPedido);
        expect(await trioDaNota(`${P}-NF2`), 'nota sem pedido: a hierarquia do vendedor ao receber').toEqual(
          await trioPelaRegra(U.vendedor1),
        );
      } finally {
        await trocarSuperior(U.vendedor1, U.supervisor);
      }
    });
  },
);
