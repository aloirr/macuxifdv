'use client';

/**
 * T-0161: Plataforma › Usuários (`/config/usuarios`), gestão dos operadores da plataforma em paridade
 * com `/plataforma/acesso` do Macuxi ERP.
 * - MENOS É MAIS + Enxuto e confortável: barra de busca e filtros preenchendo a largura horizontal,
 *   tabela responsiva em moldura única (`table-auto w-full`) no desktop e cartão único com divisórias no mobile.
 * - Botões sempre embaixo e juntos: `+ Novo usuário` exclusivamente no `RodapeFixo`; diálogos com barra
 *   única de ações à esquerda no rodapé (`Salvar`/`Confirmar` + `Cancelar`).
 * - Botão único `Ações ▾` (`MenuAcoes variante="acoes"`) em cada linha gerenciável; Master e o próprio
 *   usuário ficam em `Somente leitura`.
 */
import { aplicarMascaraDataBr, dataBrParaIso, dataIsoParaBr, ehEmailValido, faltasNaSenha, mensagemDaSenha, SENHA_MIN_CARACTERES } from '@macuxi/core/contracts';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ListaUsuariosPlataformaSchema,
  RedefinirSenhaUsuarioPlataformaRespostaSchema,
  ROTULO_PERFIL_PLATAFORMA,
  UsuarioPlataformaSchema,
  type ListaUsuariosPlataforma,
  type PerfilPlataformaEditavel,
  type SessaoAtivaPortal,
  type UsuarioPlataforma,
} from '@macuxi/platform-sdk';
import {
  AsteriscoObrigatorio,
  Badge,
  Button,
  CampoSenha,
  RegrasDaSenha,
  SENHA_ATENDE_AS_REGRAS,
  CLASSE_CAMPO_BASE,
  CLASSE_MOLDURA_TABELA,
  cx,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  Panel,
  RodapeFixo,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';

import { chamarPortal, ErroPortal, mensagemDoErro, sessaoAtivaPortal } from '@/lib/portal-api';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import {
  filtrarUsuariosPlataforma,
  formatarUltimoAcesso,
  OPCOES_PERFIL_FILTRO,
  perfisDisponiveisParaAtor,
  permissoesUsuariosPlataforma,
  podeGerirAlvoPlataforma,
  TEXTOS_PORTAL_USUARIOS as T,
  type FiltroPerfilUsuarioPlataforma,
  type FiltroSituacaoUsuarioPlataforma,
  type PermissoesUsuariosPlataforma,
} from '@/lib/portal-usuarios';

import { SemAcessoTimeMacuxi, useSessaoPortal, useTimeMacuxi } from './base';
import { BotaoAtualizar } from './botao-atualizar';

export const CHAVE_USUARIOS_PLATAFORMA = ['portal', 'usuarios-plataforma'] as const;

export function TelaUsuarios() {
  const pode = useTimeMacuxi();
  const sessao = useSessaoPortal();
  const sessaoAtiva = useQuery({
    queryKey: ['portal', 'sessao-ativa', sessao?.tipo ?? '', sessao?.usuario?.nome ?? ''],
    queryFn: sessaoAtivaPortal,
    enabled: pode === true,
    retry: false,
    staleTime: 60_000,
  });
  const q = useQuery({
    queryKey: CHAVE_USUARIOS_PLATAFORMA,
    queryFn: () => chamarPortal(ROTAS_PORTAL.usuariosPlataforma, { schema: ListaUsuariosPlataformaSchema }),
    enabled: pode === true,
    retry: false,
  });

  if (pode === null) return <LoadingBlock label={T.carregando} />;
  if (!pode) return <SemAcessoTimeMacuxi testId="usuarios-plataforma.sem-acesso" />;
  return (
    <>
      <PageHeader title={T.titulo} />
      <ConteudoUsuarios consulta={q} sessaoAtiva={sessaoAtiva.data} />
    </>
  );
}

export function ConteudoUsuarios({
  consulta,
  sessaoAtiva,
}: {
  consulta: {
    data: ListaUsuariosPlataforma | undefined;
    isPending: boolean;
    isFetching?: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => Promise<unknown>;
  };
  sessaoAtiva?: SessaoAtivaPortal | null;
}) {
  const qc = useQueryClient();
  const [busca, setBusca] = useState('');
  const [filtroPerfil, setFiltroPerfil] = useState<FiltroPerfilUsuarioPlataforma>('todos');
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroSituacaoUsuarioPlataforma>('todas');
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<UsuarioPlataforma | null>(null);
  const [redefinindoSenha, setRedefinindoSenha] = useState<UsuarioPlataforma | null>(null);
  const [alterandoSituacao, setAlterandoSituacao] = useState<UsuarioPlataforma | null>(null);

  const dados = consulta.data;
  const permissoes: PermissoesUsuariosPlataforma = useMemo(() => {
    if (sessaoAtiva) return permissoesUsuariosPlataforma(sessaoAtiva);
    if (dados?.ator_perfil === 'superadmin') {
      return { ver: true, criar: true, editar: true, inativar: true };
    }
    if (dados?.ator_perfil === 'administrador') {
      return { ver: true, criar: true, editar: true, inativar: true };
    }
    return { ver: true, criar: false, editar: false, inativar: false };
  }, [sessaoAtiva, dados?.ator_perfil]);

  const filtrados = useMemo(
    () => (dados ? filtrarUsuariosPlataforma(dados.usuarios, busca, filtroPerfil, filtroSituacao) : []),
    [dados, busca, filtroPerfil, filtroSituacao],
  );

  if (consulta.isPending) return <LoadingBlock label={T.carregando} />;
  if (consulta.isError) {
    if (consulta.error instanceof ErroPortal && consulta.error.status === 403) {
      return (
        <Panel>
          <div data-testid="usuarios-plataforma.sem-permissao" className="py-4 text-[15px] font-semibold text-ink">
            {T.semAcesso}
          </div>
        </Panel>
      );
    }
    return <ErrorBlock message={mensagemDoErro(consulta.error)} onRetry={() => void consulta.refetch()} />;
  }
  if (!dados) return null;

  const perfisPermitidos = perfisDisponiveisParaAtor(dados.ator_perfil);
  const podeCriar = permissoes.criar && perfisPermitidos.length > 0;

  const atualizarLista = (fn: (atual: ListaUsuariosPlataforma) => ListaUsuariosPlataforma) => {
    qc.setQueryData<ListaUsuariosPlataforma>(CHAVE_USUARIOS_PLATAFORMA, (atual) => (atual ? fn(atual) : atual));
  };

  const montarAcoes = (u: UsuarioPlataforma) => {
    if (!podeGerirAlvoPlataforma(dados.ator_id, dados.ator_perfil, u)) return [];
    const acoes: { id: string; rotulo: string; testId: string; tom?: 'danger'; aoEscolher: () => void }[] = [];
    if (permissoes.editar) {
      acoes.push({
        id: 'editar',
        rotulo: 'Editar',
        testId: `usuarios-plataforma.editar.${u.id}`,
        aoEscolher: () => {
          setSucesso(null);
          setEditando(u);
        },
      });
      if (u.ativo) {
        acoes.push({
          id: 'redefinir-senha',
          rotulo: 'Redefinir senha',
          testId: `usuarios-plataforma.senha.${u.id}`,
          aoEscolher: () => {
            setSucesso(null);
            setRedefinindoSenha(u);
          },
        });
      }
    }
    if (permissoes.inativar) {
      acoes.push({
        id: u.ativo ? 'inativar' : 'reativar',
        rotulo: u.ativo ? 'Inativar' : 'Reativar',
        testId: `usuarios-plataforma.situacao.${u.id}`,
        ...(u.ativo ? { tom: 'danger' as const } : {}),
        aoEscolher: () => {
          setSucesso(null);
          setAlterandoSituacao(u);
        },
      });
    }
    return acoes;
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        {sucesso && (
          <div data-testid="usuarios-plataforma.sucesso">
            <Notice tone="success" onClose={() => setSucesso(null)}>
              {sucesso}
            </Notice>
          </div>
        )}

        {/* Barra de filtros horizontal (MENOS É MAIS: ocupa 100% da largura antes de quebrar) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <label htmlFor="usuarios-plataforma-busca" className="sr-only">
              {T.buscarPlaceholder}
            </label>
            <input
              id="usuarios-plataforma-busca"
              type="search"
              data-testid="usuarios-plataforma.busca"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={T.buscarPlaceholder}
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="usuarios-plataforma-perfil" className="sr-only">
              Perfil
            </label>
            <select
              id="usuarios-plataforma-perfil"
              data-testid="usuarios-plataforma.filtro-perfil"
              value={filtroPerfil}
              onChange={(e) => setFiltroPerfil(e.target.value as FiltroPerfilUsuarioPlataforma)}
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            >
              {OPCOES_PERFIL_FILTRO.map((op) => (
                <option key={op.valor} value={op.valor}>
                  {op.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="usuarios-plataforma-situacao" className="sr-only">
              Situação
            </label>
            <select
              id="usuarios-plataforma-situacao"
              data-testid="usuarios-plataforma.filtro-situacao"
              value={filtroSituacao}
              onChange={(e) => setFiltroSituacao(e.target.value as FiltroSituacaoUsuarioPlataforma)}
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            >
              <option value="todas">{T.todasSituacoes}</option>
              <option value="ativo">{T.situacaoAtivo}</option>
              <option value="inativo">{T.situacaoInativo}</option>
            </select>
          </div>
        </div>

        {filtrados.length === 0 ? (
          <Panel>
            <p data-testid="usuarios-plataforma.vazio" className="py-4 text-[15px] text-ink-2">
              {T.vazio}
            </p>
          </Panel>
        ) : (
          <>
            {/* Desktop (≥ 640 px): tabela em moldura única */}
            <div className={cx(CLASSE_MOLDURA_TABELA, 'hidden sm:block')}>
              <TableScroll minWidth={720}>
                <table data-testid="usuarios-plataforma.tabela" className="w-full table-auto border-collapse text-[15px]">
                  <caption className="sr-only">{T.titulo}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className={th}>Nome</th>
                      <th scope="col" className={th}>E-mail</th>
                      <th scope="col" className={th}>Perfil</th>
                      <th scope="col" className={th}>Situação</th>
                      <th scope="col" className={th}>Último acesso</th>
                      <th scope="col" className={cx(th, 'text-right')}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtrados.map((u) => {
                      const acoes = montarAcoes(u);
                      const ehPermanente = u.permanente === true || u.email.toLowerCase() === 'superadmin@macuxifdv.com.br';
                      return (
                        <tr key={u.id} data-testid={`usuarios-plataforma.linha.${u.id}`}>
                          <td className={cx(td, 'font-semibold text-ink')}>
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span>{u.nome}</span>
                              {ehPermanente && (
                                <span data-testid={`usuarios-plataforma.permanente.${u.id}`}>
                                  <Badge tone="pending">{T.permanente}</Badge>
                                </span>
                              )}
                            </span>
                          </td>
                          <td className={cx(td, 'text-ink-2')}>{u.email}</td>
                          <td className={td}>{ROTULO_PERFIL_PLATAFORMA[u.perfil]}</td>
                          <td className={td}>
                            <Badge tone={u.ativo ? 'success' : 'neutral'}>
                              {u.ativo ? T.situacaoAtivo : T.situacaoInativo}
                            </Badge>
                          </td>
                          <td className={cx(td, 'whitespace-nowrap text-ink-2')}>
                            {formatarUltimoAcesso(u.ultimo_acesso_em)}
                          </td>
                          <td className={cx(td, 'text-right')}>
                            {acoes.length > 0 ? (
                              <div className="inline-flex justify-end">
                                <MenuAcoes
                                  variante="acoes"
                                  nome={u.nome}
                                  rotulo={`Ações de ${u.nome}`}
                                  testId={`usuarios-plataforma.acoes.${u.id}`}
                                  acoes={acoes}
                                />
                              </div>
                            ) : (
                              <span className="text-[15px] text-ink-2">{T.somenteLeitura}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            </div>

            {/* Mobile (< 640 px): único cartão com divisórias horizontais */}
            <div
              data-testid="usuarios-plataforma.cartoes"
              className={cx(CLASSE_MOLDURA_TABELA, 'divide-y divide-line overflow-hidden sm:hidden')}
            >
              {filtrados.map((u) => {
                const acoes = montarAcoes(u);
                const ehPermanente = u.permanente === true || u.email.toLowerCase() === 'superadmin@macuxifdv.com.br';
                return (
                  <div key={u.id} className="flex flex-col gap-1.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <strong className="text-[15px] font-semibold text-ink">{u.nome}</strong>
                        {ehPermanente && <Badge tone="pending">{T.permanente}</Badge>}
                      </span>
                      <Badge tone={u.ativo ? 'success' : 'neutral'}>
                        {u.ativo ? T.situacaoAtivo : T.situacaoInativo}
                      </Badge>
                    </div>
                    <span className="text-[15px] text-ink-2">{u.email}</span>
                    <span className="text-[13px] text-ink-2">
                      {ROTULO_PERFIL_PLATAFORMA[u.perfil]} · {formatarUltimoAcesso(u.ultimo_acesso_em)}
                    </span>
                    <div className="pt-1.5">
                      {acoes.length > 0 ? (
                        <MenuAcoes
                          variante="acoes"
                          nome={u.nome}
                          rotulo={`Ações de ${u.nome}`}
                          testId={`usuarios-plataforma.acoes-mobile.${u.id}`}
                          acoes={acoes}
                        />
                      ) : (
                        <span className="text-[15px] text-ink-2">{T.somenteLeitura}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Botões sempre embaixo e juntos */}
      <RodapeFixo testId="usuarios-plataforma.rodape">
        {podeCriar && (
          <Button
            variant="primary"
            data-testid="usuarios-plataforma.novo"
            onClick={() => {
              setSucesso(null);
              setCriando(true);
            }}
          >
            + {T.novoUsuario}
          </Button>
        )}
        <BotaoAtualizar
          testId="usuarios-plataforma.atualizar"
          atualizando={Boolean(consulta.isFetching)}
          aoAtualizar={() => consulta.refetch()}
        />
      </RodapeFixo>

      {(criando || editando) && (
        <ModalUsuarioPlataforma
          usuario={editando}
          perfisPermitidos={perfisPermitidos}
          onClose={() => {
            setCriando(false);
            setEditando(null);
          }}
          onSalvo={(salvo, ehNovo) => {
            atualizarLista((atual) => ({
              ...atual,
              usuarios: ehNovo
                ? [...atual.usuarios, salvo].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                : atual.usuarios.map((u) => (u.id === salvo.id ? salvo : u)),
            }));
            setCriando(false);
            setEditando(null);
            setSucesso(ehNovo ? T.criado : T.atualizado);
          }}
        />
      )}

      {redefinindoSenha && (
        <ModalRedefinirSenhaUsuario
          usuario={redefinindoSenha}
          onClose={() => setRedefinindoSenha(null)}
          onSalvo={() => {
            setRedefinindoSenha(null);
            setSucesso(T.senhaRedefinida);
          }}
        />
      )}

      {alterandoSituacao && (
        <ModalSituacaoUsuario
          usuario={alterandoSituacao}
          onClose={() => setAlterandoSituacao(null)}
          onSalvo={(salvo) => {
            atualizarLista((atual) => ({
              ...atual,
              usuarios: atual.usuarios.map((u) => (u.id === salvo.id ? salvo : u)),
            }));
            setAlterandoSituacao(null);
            setSucesso(salvo.ativo ? T.reativado : T.inativado);
          }}
        />
      )}
    </>
  );
}

function SenhaOperador({ id, rotulo, senha, aoMudar }: {
  id: string;
  rotulo: string;
  senha: string;
  aoMudar: (valor: string) => void;
}) {
  const [visivel, setVisivel] = useState(false);
  const faltas = faltasNaSenha(senha);
  return (
    <div className="flex flex-col gap-2 sm:col-span-6">
      <CampoSenha
        id={id}
        testId={id}
        rotulo={rotulo}
        finalidade="criacao"
        required
        aria-required="true"
        visivel={visivel}
        onAlternar={() => setVisivel((atual) => !atual)}
        descrito={`${id}-regras`}
        value={senha}
        maxLength={128}
        onChange={(e) => aoMudar(e.target.value)}
      />
      <RegrasDaSenha
        id={`${id}-regras`}
        testId={`${id}-regras`}
        faltas={faltas}
        destacar={senha !== '' && faltas.length > 0}
        minimo={SENHA_MIN_CARACTERES}
        resumo={mensagemDaSenha(faltas, senha) ?? SENHA_ATENDE_AS_REGRAS}
      />
    </div>
  );
}

export function ModalUsuarioPlataforma({
  usuario,
  perfisPermitidos,
  onClose,
  onSalvo,
}: {
  usuario: UsuarioPlataforma | null;
  perfisPermitidos: readonly PerfilPlataformaEditavel[];
  onClose: () => void;
  onSalvo: (salvo: UsuarioPlataforma, ehNovo: boolean) => void;
}) {
  const ehNovo = usuario === null;
  const perfilInicial: PerfilPlataformaEditavel =
    usuario && usuario.perfil !== 'superadmin'
      ? usuario.perfil
      : (perfisPermitidos[0] ?? 'consulta_equipe');

  const [nome, setNome] = useState(usuario?.nome ?? '');
  const [email, setEmail] = useState(usuario?.email ?? '');
  const [dataNascimento, setDataNascimento] = useState(dataIsoParaBr(usuario?.data_nascimento));
  const [emailRecuperacao, setEmailRecuperacao] = useState(usuario?.email_recuperacao ?? '');
  const [perfil, setPerfil] = useState<PerfilPlataformaEditavel>(perfilInicial);
  const [senha, setSenha] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    setErro(null);
    const nomeLimpo = nome.trim();
    const emailLimpo = email.trim().toLowerCase();
    const nascimentoLimpo = dataNascimento.trim();
    const recuperacaoLimpo = emailRecuperacao.trim().toLowerCase();
    if (nomeLimpo.length < 2) {
      setErro('Informe o nome completo.');
      return;
    }
    if (!ehEmailValido(emailLimpo)) {
      setErro('Informe um e-mail válido.');
      return;
    }
    if (ehNovo && nascimentoLimpo === '') {
      setErro('Informe a data de nascimento.');
      return;
    }
    let nascimentoIso: string | null = null;
    if (nascimentoLimpo !== '') {
      nascimentoIso = dataBrParaIso(nascimentoLimpo);
      if (!nascimentoIso) {
        setErro('Informe uma data de nascimento válida (DD/MM/AAAA).');
        return;
      }
    }
    if (recuperacaoLimpo !== '') {
      if (!ehEmailValido(recuperacaoLimpo)) {
        setErro('Informe um e-mail de recuperação válido.');
        return;
      }
      if (recuperacaoLimpo === emailLimpo) {
        setErro('O e-mail de recuperação deve ser diferente do e-mail de acesso.');
        return;
      }
    }
    const erroSenha = ehNovo ? mensagemDaSenha(faltasNaSenha(senha), senha) : null;
    if (erroSenha) {
      setErro(erroSenha);
      return;
    }

    setSalvando(true);
    try {
      if (ehNovo) {
        const corpoCriar: {
          nome: string;
          email: string;
          perfil: PerfilPlataformaEditavel;
          senha: string;
          data_nascimento?: string;
          email_recuperacao?: string;
        } = { nome: nomeLimpo, email: emailLimpo, perfil, senha };
        if (nascimentoIso) corpoCriar.data_nascimento = nascimentoIso;
        if (recuperacaoLimpo !== '') corpoCriar.email_recuperacao = recuperacaoLimpo;
        const criado = await chamarPortal(ROTAS_PORTAL.usuariosPlataforma, {
          metodo: 'POST',
          corpo: corpoCriar,
          schema: UsuarioPlataformaSchema,
        });
        setSenha('');
        onSalvo(criado, true);
        return;
      }

      const corpo: {
        nome?: string;
        email?: string;
        perfil?: PerfilPlataformaEditavel;
        data_nascimento?: string | null;
        email_recuperacao?: string | null;
      } = {};
      if (nomeLimpo !== usuario.nome) corpo.nome = nomeLimpo;
      if (emailLimpo !== usuario.email) corpo.email = emailLimpo;
      if (perfil !== usuario.perfil) corpo.perfil = perfil;
      const nascimentoOriginal = usuario.data_nascimento ?? null;
      if (nascimentoIso !== nascimentoOriginal) corpo.data_nascimento = nascimentoIso;
      const recuperacaoNovo = recuperacaoLimpo === '' ? null : recuperacaoLimpo;
      const recuperacaoOriginal = usuario.email_recuperacao ?? null;
      if (recuperacaoNovo !== recuperacaoOriginal) corpo.email_recuperacao = recuperacaoNovo;
      if (Object.keys(corpo).length === 0) {
        setErro(T.nadaAlterado);
        setSalvando(false);
        return;
      }

      const atualizado = await chamarPortal(ROTAS_PORTAL.usuarioPlataforma(usuario.id), {
        metodo: 'PUT',
        corpo,
        schema: UsuarioPlataformaSchema,
      });
      onSalvo(atualizado, false);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog
      open
      largura="media"
      title={ehNovo ? 'Novo usuário da plataforma' : `Editar usuário · ${usuario.nome}`}
      onClose={() => {
        if (!salvando) onClose();
      }}
      footer={
        <div className="flex w-full flex-wrap items-center justify-start gap-2">
          <Button
            variant="primary"
            data-testid="usuarios-plataforma.modal.salvar"
            disabled={salvando}
            onClick={() => void salvar()}
          >
            {salvando ? T.salvando : T.salvar}
          </Button>
          <Button
            variant="secondary"
            data-testid="usuarios-plataforma.modal.cancelar"
            disabled={salvando}
            onClick={onClose}
          >
            {T.cancelar}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && (
          <div data-testid="usuarios-plataforma.modal.erro">
            <Notice tone="danger" onClose={() => setErro(null)}>
              {erro}
            </Notice>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <label className="flex flex-col gap-1 sm:col-span-6">
            <span className="text-[13px] font-semibold text-ink">
              Nome
              <AsteriscoObrigatorio />
            </span>
            <input
              type="text"
              required
              aria-required="true"
              data-testid="usuarios-plataforma.campo.nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={200}
              autoComplete="off"
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            />
          </label>
          <label className="flex flex-col gap-1 sm:col-span-6">
            <span className="text-[13px] font-semibold text-ink">
              E-mail
              <AsteriscoObrigatorio />
            </span>
            <input
              type="email"
              required
              aria-required="true"
              data-testid="usuarios-plataforma.campo.email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
              autoComplete="off"
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            />
          </label>
          <label className="flex flex-col gap-1 sm:col-span-4">
            <span className="text-[13px] font-semibold text-ink">
              Data de nascimento
              {ehNovo && <AsteriscoObrigatorio />}
            </span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="DD/MM/AAAA"
              required={ehNovo}
              aria-required={ehNovo || undefined}
              data-testid="usuarios-plataforma.campo.data-nascimento"
              value={dataNascimento}
              onChange={(e) => setDataNascimento(aplicarMascaraDataBr(e.target.value))}
              maxLength={10}
              autoComplete="off"
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            />
          </label>
          <label className="flex flex-col gap-1 sm:col-span-8">
            <span className="text-[13px] font-semibold text-ink">E-mail de recuperação</span>
            <input
              type="email"
              placeholder="nome@exemplo.com.br"
              data-testid="usuarios-plataforma.campo.email-recuperacao"
              value={emailRecuperacao}
              onChange={(e) => setEmailRecuperacao(e.target.value)}
              maxLength={180}
              autoComplete="off"
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            />
          </label>
          <label className={cx('flex flex-col gap-1', ehNovo ? 'sm:col-span-6' : 'sm:col-span-12')}>
            <span className="text-[13px] font-semibold text-ink">
              Perfil
              <AsteriscoObrigatorio />
            </span>
            <select
              required
              aria-required="true"
              data-testid="usuarios-plataforma.campo.perfil"
              value={perfil}
              onChange={(e) => setPerfil(e.target.value as PerfilPlataformaEditavel)}
              className={cx(CLASSE_CAMPO_BASE, 'w-full')}
            >
              {perfisPermitidos.map((p) => (
                <option key={p} value={p}>
                  {ROTULO_PERFIL_PLATAFORMA[p]}
                </option>
              ))}
            </select>
          </label>
          {ehNovo && (
            <SenhaOperador id="usuarios-plataforma.campo.senha" rotulo="Senha inicial" senha={senha} aoMudar={setSenha} />
          )}
        </div>
      </div>
    </Dialog>
  );
}

export function ModalRedefinirSenhaUsuario({
  usuario,
  onClose,
  onSalvo,
}: {
  usuario: UsuarioPlataforma;
  onClose: () => void;
  onSalvo: () => void;
}) {
  const [senha, setSenha] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const enviar = async () => {
    setErro(null);
    const erroSenha = mensagemDaSenha(faltasNaSenha(senha), senha);
    if (erroSenha) {
      setErro(erroSenha);
      return;
    }
    setSalvando(true);
    try {
      await chamarPortal(ROTAS_PORTAL.usuarioPlataformaRedefinirSenha(usuario.id), {
        metodo: 'POST',
        corpo: { senha },
        schema: RedefinirSenhaUsuarioPlataformaRespostaSchema,
      });
      setSenha('');
      onSalvo();
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog
      open
      largura="media"
      title={`Redefinir senha · ${usuario.nome}`}
      onClose={() => {
        if (!salvando) onClose();
      }}
      footer={
        <div className="flex w-full flex-wrap items-center justify-start gap-2">
          <Button
            variant="primary"
            data-testid="usuarios-plataforma.senha-modal.salvar"
            disabled={salvando}
            onClick={() => void enviar()}
          >
            {salvando ? T.salvando : 'Salvar nova senha'}
          </Button>
          <Button
            variant="secondary"
            data-testid="usuarios-plataforma.senha-modal.cancelar"
            disabled={salvando}
            onClick={onClose}
          >
            {T.cancelar}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && (
          <Notice tone="danger" onClose={() => setErro(null)}>
            {erro}
          </Notice>
        )}
        <p className="text-[15px] text-ink-2">
          Todas as sessões abertas de <strong>{usuario.nome}</strong> serão encerradas após a redefinição.
        </p>
        <SenhaOperador id="usuarios-plataforma.senha-modal.campo" rotulo="Nova senha" senha={senha} aoMudar={setSenha} />
      </div>
    </Dialog>
  );
}

export function ModalSituacaoUsuario({
  usuario,
  onClose,
  onSalvo,
}: {
  usuario: UsuarioPlataforma;
  onClose: () => void;
  onSalvo: (salvo: UsuarioPlataforma) => void;
}) {
  const inativar = usuario.ativo;
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const confirmar = async () => {
    setErro(null);
    setSalvando(true);
    try {
      const salvo = await chamarPortal(ROTAS_PORTAL.usuarioPlataformaSituacao(usuario.id), {
        metodo: 'PUT',
        corpo: { ativo: !inativar },
        schema: UsuarioPlataformaSchema,
      });
      onSalvo(salvo);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog
      open
      largura="media"
      title={inativar ? `Inativar ${usuario.nome}?` : `Reativar ${usuario.nome}?`}
      onClose={() => {
        if (!salvando) onClose();
      }}
      footer={
        <div className="flex w-full flex-wrap items-center justify-start gap-2">
          <Button
            variant={inativar ? 'danger' : 'primary'}
            data-testid="usuarios-plataforma.situacao-modal.confirmar"
            disabled={salvando}
            onClick={() => void confirmar()}
          >
            {salvando ? T.salvando : inativar ? 'Inativar' : 'Reativar'}
          </Button>
          <Button
            variant="secondary"
            data-testid="usuarios-plataforma.situacao-modal.cancelar"
            disabled={salvando}
            onClick={onClose}
          >
            {T.cancelar}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && (
          <Notice tone="danger" onClose={() => setErro(null)}>
            {erro}
          </Notice>
        )}
        <p className="text-[15px] text-ink-2">
          {inativar
            ? 'O operador perde o acesso ao portal imediatamente e as sessões ativas são encerradas.'
            : 'O operador volta a ter acesso ao portal com o perfil atual.'}
        </p>
      </div>
    </Dialog>
  );
}
