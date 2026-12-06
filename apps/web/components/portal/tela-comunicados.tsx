'use client';

/**
 * T-0217 (desenho docs/desenho/T-0217.md §7; RN-CORE-93 e RN-CORE-95): Portal › Comunicados, só o time da Macuxi (super-admin).
 * O admin do cliente não vê o item no cabeçalho e, no endereço direto, recebe "Esta área é só do time Macuxi." (a API também
 * responde 403). Mesmo padrão das Frases da carga:
 * - `PageHeader` "Comunicados" com a ação única "Publicar comunicado".
 * - `Panel` com a tabela Publicado · Tipo · Comunicado (título e texto) · Destino · "Editar" e "Retirar"; abaixo de 640 px, um
 *   cartão por comunicado com as mesmas informações. O link fica só no formulário (abrir é no sino).
 * - Publicar: tipo, título (80), texto (280), link opcional e empresa ("Todas" = as ativas agora, ou uma).
 * - Editar: só título, texto e link (tipo, destino e hora ficam). Retirar: com confirmação.
 * Regras e textos em `lib/portal-comunicados.ts`. testIDs: comunicados.*.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ComunicadoPortalSchema, ComunicadosPortalListaSchema, type ComunicadoPortal } from '@macuxi/platform-sdk';
import {
  Badge,
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  DEFAULT_TZ,
  Dialog,
  ErrorBlock,
  formatDataHoraCurta,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  Panel,
  RodapeFixo,
  ROTULO_DO_TIPO,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';

import { chamarPortal, ErroPortal, mensagemDoErro } from '@/lib/portal-api';
import {
  contadorDoTexto,
  contadorDoTitulo,
  corpoDaAlteracao,
  corpoDaPublicacao,
  cortarTexto,
  cortarTitulo,
  destinoDoComunicado,
  errosDoFormulario,
  FORMULARIO_VAZIO,
  formularioDe,
  OPCOES_TIPO,
  perguntaRetirar,
  TEXTOS_PORTAL_COMUNICADOS as T,
  type ErrosDoComunicado,
  type FormularioComunicado,
} from '@/lib/portal-comunicados';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { BotaoAtualizar } from './botao-atualizar';
import { MolduraPlataforma } from './moldura-plataforma';
import { useEmpresas } from './tela-empresas';

const CHAVE = ['portal', 'comunicados'] as const;

type Dialogo = { tipo: 'publicar' } | { tipo: 'editar'; c: ComunicadoPortal } | { tipo: 'retirar'; c: ComunicadoPortal };

export function TelaComunicados() {
  const pode = useTimeMacuxi();
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  return (
    <MolduraPlataforma titulo={pode ? <PageHeader title={T.titulo} /> : undefined}>
      {pode === null ? (
        <LoadingBlock label={T.carregando} />
      ) : pode ? (
        <ListaComunicados dialogo={dialogo} setDialogo={setDialogo} />
      ) : (
        <SemAcessoTimeMacuxi testId="comunicados.sem-acesso" />
      )}
    </MolduraPlataforma>
  );
}

function ListaComunicados({ dialogo, setDialogo }: { dialogo: Dialogo | null; setDialogo: (d: Dialogo | null) => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () => chamarPortal(ROTAS_PORTAL.comunicados, { schema: ComunicadosPortalListaSchema }).then((r) => r.itens),
  });
  const empresas = useEmpresas();
  const nomes = useMemo(() => new Map((empresas.data ?? []).map((e) => [e.id, e.razao_social])), [empresas.data]);
  const ativas = useMemo(() => (empresas.data ?? []).filter((e) => e.status === 'ativo'), [empresas.data]);
  const lista = q.data ?? [];

  const salvou = (c: ComunicadoPortal) => {
    qc.setQueryData<ComunicadoPortal[]>(CHAVE, (atual) => (atual?.some((x) => x.id === c.id) ? atual.map((x) => (x.id === c.id ? c : x)) : [c, ...(atual ?? [])]));
    setDialogo(null);
  };
  const retirou = (id: string) => {
    qc.setQueryData<ComunicadoPortal[]>(CHAVE, (atual) => atual?.filter((x) => x.id !== id));
    setDialogo(null);
  };

  return (
    <>
      <div className="flex flex-col gap-3">
        {q.isPending ? (
          <LoadingBlock label={T.carregando} />
        ) : q.isError ? (
          <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />
        ) : lista.length === 0 ? (
          <Panel>
            <div data-testid="comunicados.vazio" className="py-4 text-[15px] font-semibold">
              {T.vazio}
            </div>
          </Panel>
        ) : (
          <Panel>
            {/* < 640 px: um cartão por comunicado (título inteiro, tipo, hora e destino, ações); a partir de 640 px, a tabela */}
            <ul data-testid="comunicados.cartoes" className="m-0 list-none p-0 sm:hidden">
              {lista.map((c) => (
                <li key={c.id} data-testid={`comunicados.cartao-${c.id}`} className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words text-[15px] font-semibold">{c.titulo}</span>
                    <Badge tone="neutral">{ROTULO_DO_TIPO[c.tipo]}</Badge>
                  </span>
                  {c.texto !== '' && <span className="break-words text-[13px] text-ink-2">{c.texto}</span>}
                  <span className="flex flex-wrap items-center justify-between gap-x-3">
                    <span className="text-[13px] text-ink-2 tabular-nums">
                      {formatDataHoraCurta(c.publicado_em, DEFAULT_TZ)} · {destinoDoComunicado(c, nomes)}
                    </span>
                    <AcoesDoComunicado c={c} setDialogo={setDialogo} />
                  </span>
                </li>
              ))}
            </ul>
            <div className="hidden sm:block">
              <TableScroll minWidth={820}>
                <table data-testid="comunicados.lista" className="w-full table-auto border-collapse text-[13px]">
                  <thead>
                    <tr>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap')}>Publicado</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap')}>{T.tipo}</th>
                      <th className={th}>Comunicado</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap')}>Destino</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-right')}>
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.map((c) => (
                      <tr key={c.id} data-testid={`comunicados.linha-${c.id}`}>
                        <td className={cx(td, 'w-[1%] whitespace-nowrap tabular-nums text-ink-2')}>{formatDataHoraCurta(c.publicado_em, DEFAULT_TZ)}</td>
                        <td className={cx(td, 'w-[1%] whitespace-nowrap')}>
                          <Badge tone="neutral">{ROTULO_DO_TIPO[c.tipo]}</Badge>
                        </td>
                        <td className={td}>
                          <span className="block font-semibold">{c.titulo}</span>
                          {c.texto !== '' && <span className="block text-[13px] text-ink-2">{c.texto}</span>}
                        </td>
                        <td className={cx(td, 'w-[1%] whitespace-nowrap')}>{destinoDoComunicado(c, nomes)}</td>
                        <td className={cx(td, 'w-[1%] whitespace-nowrap text-right')}>
                          <AcoesDoComunicado c={c} setDialogo={setDialogo} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          </Panel>
        )}
        {dialogo?.tipo === 'publicar' && <DialogoComunicado empresas={ativas} fechar={() => setDialogo(null)} salvou={salvou} />}
        {dialogo?.tipo === 'editar' && <DialogoComunicado original={dialogo.c} empresas={ativas} fechar={() => setDialogo(null)} salvou={salvou} />}
        {dialogo?.tipo === 'retirar' && <DialogoRetirar c={dialogo.c} fechar={() => setDialogo(null)} retirou={retirou} />}
      </div>
      <RodapeFixo>
        <Button variant="primary" data-testid="comunicados.publicar" onClick={() => setDialogo({ tipo: 'publicar' })}>
          {T.publicar}
        </Button>
        <BotaoAtualizar
          testId="comunicados.atualizar"
          atualizando={q.isFetching || empresas.isFetching}
          aoAtualizar={async () => {
            await Promise.all([q.refetch(), empresas.refetch()]);
          }}
        />
      </RodapeFixo>
    </>
  );
}

/** T-0233: botão único `Ações ▾` na linha e no cartão, agrupando Editar e Retirar. */
function AcoesDoComunicado({ c, setDialogo }: { c: ComunicadoPortal; setDialogo: (d: Dialogo) => void }) {
  return (
    <MenuAcoes
      variante="acoes"
      rotulo={`Ações de "${c.titulo}"`}
      testId={`comunicados.acoes-${c.id}`}
      acoes={[
        {
          id: 'editar',
          rotulo: T.editar,
          testId: 'comunicados.editar',
          aoEscolher: () => setDialogo({ tipo: 'editar', c }),
        },
        {
          id: 'retirar',
          rotulo: T.retirar,
          perigo: true,
          testId: 'comunicados.retirar',
          aoEscolher: () => setDialogo({ tipo: 'retirar', c }),
        },
      ]}
    />
  );
}

/** Publicar (sem `original`) ou editar título, texto e link. A publicação leva o `id` gerado aqui: o reenvio é idempotente. */
function DialogoComunicado({
  original,
  empresas,
  fechar,
  salvou,
}: {
  original?: ComunicadoPortal;
  empresas: readonly { id: string; razao_social: string }[];
  fechar: () => void;
  salvou: (c: ComunicadoPortal) => void;
}) {
  const [f, setF] = useState<FormularioComunicado>(() => (original ? formularioDe(original) : FORMULARIO_VAZIO));
  const [id] = useState(() => crypto.randomUUID());
  const [erros, setErros] = useState<ErrosDoComunicado & { empresa?: string }>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = <K extends keyof FormularioComunicado>(k: K, v: FormularioComunicado[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setErros((e) => ({ ...e, [k]: undefined }));
  };

  const sair = () => {
    if (!enviando) fechar();
  };
  const enviar = async () => {
    if (enviando) return;
    const e = errosDoFormulario(f);
    setErros(e);
    setErroGeral(null);
    if (Object.keys(e).length > 0) return;
    const mudancas = original ? corpoDaAlteracao(original, f) : null;
    if (original && !mudancas) return fechar();
    setEnviando(true);
    try {
      const c = original
        ? await chamarPortal(ROTAS_PORTAL.comunicado(original.id), { metodo: 'PATCH', corpo: mudancas, schema: ComunicadoPortalSchema })
        : await chamarPortal(ROTAS_PORTAL.comunicados, { metodo: 'POST', corpo: corpoDaPublicacao(f, id), schema: ComunicadoPortalSchema });
      salvou(c);
    } catch (x) {
      if (x instanceof ErroPortal && x.codigo === 'EMPRESA_NAO_ENCONTRADA') setErros({ empresa: x.message });
      else setErroGeral(mensagemDoErro(x));
    } finally {
      setEnviando(false);
    }
  };

  const rotuloEnviar = original ? (enviando ? T.salvando : T.salvar) : enviando ? T.publicando : T.enviar;
  return (
    <Dialog
      open
      title={original ? 'Editar comunicado' : T.publicar}
      onClose={sair}
      footer={
        <>
          <Button variant="primary" data-testid="comunicados.enviar" disabled={enviando} onClick={() => void enviar()}>
            {rotuloEnviar}
          </Button>
          <Button data-testid="comunicados.cancelar" disabled={enviando} onClick={sair}>
            {T.cancelar}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!original && (
          <div className="grid gap-3 sm:grid-cols-2">
            <CampoFormulario rotulo={T.tipo}>
              <select data-testid="comunicados.campo-tipo" className={CLASSE_CAMPO} value={f.tipo} onChange={(e) => mudar('tipo', e.target.value as FormularioComunicado['tipo'])}>
                {OPCOES_TIPO.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            </CampoFormulario>
            <CampoFormulario rotulo={T.empresa} erro={erros.empresa}>
              <select data-testid="comunicados.campo-empresa" className={CLASSE_CAMPO} value={f.empresa} aria-invalid={erros.empresa ? true : undefined} onChange={(e) => mudar('empresa', e.target.value)}>
                <option value="">{T.todas}</option>
                {empresas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.razao_social}
                  </option>
                ))}
              </select>
            </CampoFormulario>
          </div>
        )}
        <CampoFormulario rotulo={T.campoTitulo} erro={erros.titulo}>
          <input
            data-testid="comunicados.campo-titulo"
            className={CLASSE_CAMPO}
            value={f.titulo}
            aria-invalid={erros.titulo ? true : undefined}
            onChange={(e) => mudar('titulo', cortarTitulo(e.target.value))}
          />
          <span className="self-end text-[12px] font-normal text-ink-2 tabular-nums">{contadorDoTitulo(f.titulo)}</span>
        </CampoFormulario>
        <CampoFormulario rotulo={T.campoTexto} opcional>
          <textarea
            data-testid="comunicados.campo-texto"
            rows={4}
            className={cx(CLASSE_CAMPO, 'h-auto resize-none py-2.5 leading-[22px]')}
            value={f.texto}
            onChange={(e) => mudar('texto', cortarTexto(e.target.value))}
          />
          <span className="self-end text-[12px] font-normal text-ink-2 tabular-nums">{contadorDoTexto(f.texto)}</span>
        </CampoFormulario>
        <CampoFormulario rotulo={T.campoLink} opcional erro={erros.link}>
          <input
            data-testid="comunicados.campo-link"
            className={CLASSE_CAMPO}
            value={f.link}
            aria-invalid={erros.link ? true : undefined}
            onChange={(e) => mudar('link', e.target.value)}
          />
          {!erros.link && <span className="text-[12px] font-normal text-ink-2">{T.dicaLink}</span>}
        </CampoFormulario>
        {erroGeral && (
          <div data-testid="comunicados.erro-geral">
            <Notice tone="danger">{erroGeral}</Notice>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Retirar com confirmação: sai do sino de todas as empresas que o receberam. */
function DialogoRetirar({ c, fechar, retirou }: { c: ComunicadoPortal; fechar: () => void; retirou: (id: string) => void }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const sair = () => {
    if (!enviando) fechar();
  };
  const retirar = async () => {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await chamarPortal(ROTAS_PORTAL.comunicado(c.id), { metodo: 'DELETE' });
      retirou(c.id);
    } catch (x) {
      if (x instanceof ErroPortal && x.status === 404) retirou(c.id);
      else setErro(mensagemDoErro(x));
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Dialog
      open
      title="Retirar comunicado"
      onClose={sair}
      footer={
        <>
          <Button data-testid="comunicados.cancelar" disabled={enviando} onClick={sair}>
            {T.cancelar}
          </Button>
          <Button variant="danger" data-testid="comunicados.confirmar-retirar" disabled={enviando} onClick={() => void retirar()}>
            {enviando ? T.retirando : T.retirar}
          </Button>
        </>
      }
    >
      <p className="m-0 text-[15px]">{perguntaRetirar(c.titulo)}</p>
      {erro && (
        <div className="pt-2">
          <Notice tone="danger">{erro}</Notice>
        </div>
      )}
    </Dialog>
  );
}
