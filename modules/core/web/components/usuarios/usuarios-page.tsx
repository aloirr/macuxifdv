'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROTULO_PERFIL, type ModuloId } from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, ApiRequestError } from '@macuxi/platform-sdk/web';
import { Badge, Button, CampoSenha, ConfirmarExclusao, Dialog, ErrorBlock, JanelaCadastro, ListaCadastro, LoadingBlock, Notice, PainelAba, RegrasDaSenha, SelectField, textoDeSalvo, useToast, rotuloDoPerfil, type AcaoDoMenu, type ColunaDaTabela } from '@macuxi/ui/web';
import { FiliaisListaSchema, CriarUsuarioRespostaSchema, DesbloquearUsuarioRespostaSchema, LicencasEstadoSchema, RedefinirSenhaRespostaSchema, SuperioresPossiveisRespostaSchema, UsuarioListaRespostaSchema, VincularErpRespostaSchema, SENHA_MIN_CARACTERES, mensagemDaSenha, type HorarioAlmoco, type LicencasEstado, type UsuarioItem } from '../../../contracts';
import { efetivosPelasDependencias } from '../../../domain/licencas';
import {
  acaoDeSenha,
  codigoErpParaLista,
  corpoDeVinculoErp,
  podeVincularErp,
  provisoriosParaVincular,
  textoDaOpcaoDoProvisorio,
  textoDaConfirmacaoDoVinculo,
  textoDoVinculoErp,
  tituloDaConfirmacaoDoVinculo,
  almocoPadraoDoTenant,
  corpoDeRedefinicao,
  faltasDaSenhaDigitada,
  gerarSenhaNoNavegador,
  resultadoDeCriar,
  resultadoDeRedefinir,
  TEXTO_ENVIAR_ACESSO_SEM_EMAIL,
  TEXTO_SENHA_NAO_REDEFINIVEL,
  textoAcessoEnviado,
  type ResultadoDoEmail,
  corpoDeCriacao,
  corpoDeEdicao,
  errosDoFormulario,
  FORMULARIO_VAZIO,
  formularioDoUsuario,
  formularioNovo,
  type FormularioUsuario,
  pessoasDaLista,
  seloDoUsuario,
  type SeloDoUsuario,
} from '../../lib/usuarios';
import {
  abaDoCampo,
  abaDoPrimeiroErro,
  abasDoUsuario,
  abaValida,
  acoesDaLinha,
  alvoDaJanela,
  formularioAlterado,
  queryDaJanela,
  TEXTO_SEM_PERMISSAO_NA_JANELA,
  TEXTO_USUARIO_NAO_ENCONTRADO,
  type AbaDoUsuario,
  type EstadoDoFormulario,
} from '../../lib/usuarios-cadastro';
import { avisoSemFilial, erroDaFilialCadastro, estaSemFilial, filiaisEmOrdem, filtrarPorFilial, FILTRO_FILIAL_SEM, mostraColunaFilial, nomeDaFilialDe, SELO_SEM_FILIAL } from '../../lib/filial-usuario';
import { regrasDoCargo } from '../../../domain/cargos';
import { modulosExibiveis, mudancasDeExcecoes, removidosDoFormulario } from '../../lib/acesso';
import { lerPerfilOpcoesV2, useMe } from '../../lib/queries';
import { perfilTemEndereco } from '../../../domain/base-vendedor';
import { avisoDoRodape, erroDoServidorNoCampo, gerenteHerdadoNaTela, opcoesComOAtual, opcoesDeSuperior, resumoDoUsuario, semAcesso, temCarteira, type ErroNoCampo } from '../../lib/hierarquia-usuario';
import { TransferirCarteiraJanela } from '../carteira/transferir-carteira-janela';
import { AbaCarteira } from './aba-carteira';
import { AbaDados } from './aba-dados';
import { AbaEquipe } from './aba-equipe';
import { AbaModulos } from './aba-modulos';
import { SecaoEndereco, type EnderecoDaGaveta } from './secao-endereco';

const BOTAO_LINHA = 'h-[44px] min-w-[88px] rounded-xl border border-field bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-ground disabled:cursor-not-allowed disabled:text-disabled';
const ID_DAS_ABAS = 'usuarios-janela';

/** `form` é a janela de cadastro; `ativo` e `senha` são os diálogos pequenos (Inativar, Redefinir senha ou Enviar acesso). */
type Modal = { tipo: 'form'; usuario: UsuarioItem | null } | { tipo: 'ativo'; usuario: UsuarioItem } | { tipo: 'senha'; usuario: UsuarioItem } | null;

/**
 * Tela "Usuários" do BKO (RF-CORE-02; T-0067; T-0094; T-0213, padrão de cadastro; T-0214): lista com busca e filtros, "Editar" e "Ações ▾" no fim da
 * linha (Transferir carteira, Desbloquear, Redefinir senha · Inativar; Reativar escrito no inativo) e "+ Novo" no rodapé fixo. Na linha, o selo de
 * situação (Inativo, Bloqueado ou Bloqueado até HHhMM, docs/design/telas/usuario-bloqueio.md) e, só na exceção, "Provisório" ou "Sem acesso" (um dos
 * dois: o provisório já nasce sem acesso); "Desbloquear" age na hora, sem confirmação: o selo some. Editar e "+ Novo" abrem a
 * janela grande, em abas (Dados · Equipe e expediente · Endereço · Módulos · Carteira), pelas rotas `?editar=<id>` e `?novo=1`; sem Duplicar, o usuário é
 * único. A senha inicial é gerada e vai por e-mail (RN-CORE-34). Os módulos vêm da licença (RN-CORE-01: a exceção do usuário só remove, e só dentro
 * do que o perfil tem); Core, Catálogo e Integração não aparecem. Escrita só para quem tem as chaves do motor
 * (`usuario.criar|editar|desativar`, `senha.redefinir`); a API revalida. testIDs: docs/modulos/core/test-ids.md.
 */
export function UsuariosConteudo() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const podeCriar = usePode('usuario.criar');
  const podeEditar = usePode('usuario.editar');
  const podeDesativar = usePode('usuario.desativar');
  const podeSenha = usePode('senha.redefinir');
  const podeDesbloquear = usePode('usuario.desbloquear');
  const podeFilial = usePode('usuario.filial_editar');
  const podeCarteira = usePode('carteira.editar');
  const fuso = useMe().data.tenant.timezone;
  const [agora, setAgora] = useState(() => new Date());
  const [anuncio, setAnuncio] = useState('');
  const [erroDaLista, setErroDaLista] = useState<string | null>(null);
  const campoNome = useRef<HTMLInputElement>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [form, setForm] = useState<FormularioUsuario>(FORMULARIO_VAZIO);
  const [aba, setAba] = useState<AbaDoUsuario>('dados');
  // o que a janela abriu com: base do "Descartar as alterações?"
  const [inicial, setInicial] = useState<EstadoDoFormulario | null>(null);
  const [enderecoMexeu, setEnderecoMexeu] = useState(false);
  // T-0180 (D5; RN-CORE-44): o padrão da empresa vem na própria lista de usuários (quem edita usuário não precisa de `parametro.inicio`)
  const [padraoDaLista, setPadraoDaLista] = useState<HorarioAlmoco | undefined>(undefined);
  const padraoAlmoco = almocoPadraoDoTenant(padraoDaLista ? { almoco_padrao: padraoDaLista } : undefined);
  const [desmarcados, setDesmarcados] = useState<ReadonlySet<string>>(new Set());
  const [tentou, setTentou] = useState(false);
  const [erroApi, setErroApi] = useState<string | null>(null);
  // T-0214: erro do servidor que pertence a um campo (superior, acesso ou e-mail), mostrado nele
  const [erroCampo, setErroCampo] = useState<ErroNoCampo | null>(null);
  // T-0214: "Transferir carteira" aberto do "Ações ▾" da linha
  const [transferir, setTransferir] = useState<UsuarioItem | null>(null);
  const [novaSenha, setNovaSenha] = useState('');
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  // e-mail que não saiu: a senha aparece UMA vez, da memória da tela, e some ao fechar o aviso ou sair da página
  const [semEmail, setSemEmail] = useState<Extract<ResultadoDoEmail, { tipo: 'sem_email' }> | null>(null);
  const toast = useToast();
  const [vinculo, setVinculo] = useState<{ real: UsuarioItem; escolhido: string; etapa: 'escolher' | 'confirmar'; erro: string | null } | null>(null);
  const copiarCodigoFdv = async (codigo: string) => {
    try {
      await navigator.clipboard.writeText(codigo);
      toast('success', 'Código copiado');
    } catch {
      toast('danger', 'Não foi possível copiar. Selecione o código e copie.');
    }
  };
  const copiarSenha = async (senha: string) => {
    try {
      await navigator.clipboard.writeText(senha);
      toast('success', 'Senha copiada.');
    } catch {
      toast('danger', 'Não foi possível copiar. Selecione a senha e copie.');
    }
  };

  const q = params.get('q') ?? '';
  const perfil = params.get('perfil') ?? '';
  const situacao = params.get('situacao') ?? '';
  const acesso = params.get('acesso') ?? '';
  const filialFiltro = params.get('filial') ?? '';
  const provisorios = params.get('provisorios') === '1';
  const [busca, setBusca] = useState(q);

  const lista = useQuery({
    queryKey: ['core', 'usuarios', q, perfil, situacao, acesso, provisorios],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (perfil) qs.set('perfil', perfil);
      if (situacao) qs.set('ativo', situacao === 'ativo' ? 'true' : 'false');
      if (acesso) qs.set('acessa_sistema', acesso === 'com' ? 'true' : 'false');
      if (provisorios) qs.set('provisorio', 'true');
      const resposta = UsuarioListaRespostaSchema.parse(await api(`/core/usuarios${qs.size ? `?${qs.toString()}` : ''}`));
      if (resposta.almoco_padrao) setPadraoDaLista(resposta.almoco_padrao);
      return resposta.itens;
    },
  });
  // §2: o selo "Bloqueado até" some sozinho, na hora em que o bloqueio vence (um único aviso do relógio, sem rede)
  const proximoFim = (lista.data ?? [])
    .map((u) => (u.bloqueio === 'tentativas' && u.bloqueio_ate ? new Date(u.bloqueio_ate).getTime() : NaN))
    .filter((t) => t > agora.getTime())
    .reduce((min, t) => Math.min(min, t), Infinity);
  useEffect(() => setAgora(new Date()), [lista.dataUpdatedAt]);
  useEffect(() => {
    if (!Number.isFinite(proximoFim)) return;
    const t = setTimeout(() => setAgora(new Date()), proximoFim - Date.now() + 500);
    return () => clearTimeout(t);
  }, [proximoFim]);
  const perfisQ = useQuery({ queryKey: ['core', 'perfis', 'opcoes'], queryFn: () => lerPerfilOpcoesV2() });
  const opcoesDePerfil = perfisQ.data ?? [];
  // só o admin lê as licenças (`modulo.gerir_licencas`); sem elas a coluna e a lista de módulos não aparecem
  const licencasQ = useQuery({
    queryKey: ['core', 'licencas'],
    queryFn: async () => LicencasEstadoSchema.parse(await api('/core/licencas')),
    retry: false,
  });
  const licencas: LicencasEstado | undefined = licencasQ.data;
  // todos os usuários, sem filtro: a rota `?editar=<id>` acha o inativo e a hierarquia (RN-CORE-55, 0069) usa só os ativos (a lista da tela pode estar filtrada)
  const todosQ = useQuery({ queryKey: ['core', 'usuarios', 'todos'], queryFn: async () => UsuarioListaRespostaSchema.parse(await api('/core/usuarios')).itens });
  const todos = todosQ.data;
  const ativos = useMemo(() => (todos ?? []).filter((u) => u.ativo), [todos]);
  // filiais para a coluna, o filtro e a janela (RN-CORE-39); quem não consegue lê-las vê a lista sem a coluna
  const filiaisQ = useQuery({ queryKey: ['core', 'filiais', 'opcoes'], queryFn: async () => FiliaisListaSchema.parse(await api('/core/filiais')).itens.filter((f) => f.ativo), retry: false });
  const filiais = filiaisEmOrdem(filiaisQ.data ?? []);
  const semFilialNoApp = ativos.filter(estaSemFilial).length;
  const aviso0 = avisoSemFilial(semFilialNoApp, filialFiltro);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  // busca ao digitar, com espera de 300 ms (§P4); a URL manda quando muda de fora (ex.: "Ver sem filial")
  useEffect(() => setBusca(q), [q]);
  useEffect(() => {
    if (busca === q) return;
    const t = setTimeout(() => set({ q: busca }), 300);
    return () => clearTimeout(t);
  }, [busca]);

  /** Troca só `editar` e `novo` da URL; os filtros ficam. */
  const irParaJanela = (patch: { editar?: string | null; novo?: string | null }) => {
    const qs = queryDaJanela(params.toString(), patch);
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const fechar = () => {
    setModal(null);
    setErroApi(null);
    setErroCampo(null);
    setTentou(false);
    setNovaSenha('');
    setSenhaVisivel(false);
  };
  /** Fecha a janela (ou o diálogo) e limpa `?editar` e `?novo`. */
  const fecharJanela = () => {
    fechar();
    if (params.get('editar') || params.get('novo')) irParaJanela({ editar: null, novo: null });
  };
  const concluir = async (msg: string | null) => {
    fecharJanela();
    if (msg) toast('success', msg);
    await qc.invalidateQueries({ queryKey: ['core', 'usuarios'] });
    await qc.invalidateQueries({ queryKey: ['core', 'licencas'] });
    await qc.invalidateQueries({ queryKey: ['core', 'perfis'] });
  };

  const mostrar = (res: ResultadoDoEmail) => {
    if (res.tipo === 'enviado') {
      setSemEmail(null);
      return concluir(res.texto);
    }
    setSemEmail(res);
    return concluir(null);
  };

  const editando = modal?.tipo === 'form' ? modal.usuario : null;
  /** Módulos do perfil escolhido (perfil_modulo, RN-CORE-01) e os efetivos do formulário. */
  const perfilEscolhido = opcoesDePerfil.find((p) => p.codigo === form.perfis[0]);
  const cargo = perfilEscolhido?.cargo ?? null;
  const regras = regrasDoCargo(cargo);
  // RN-CORE-83: candidatos pelo cargo, sem o próprio e sem os subordinados dele (a API tira, para não haver ciclo)
  const superioresQ = useQuery({
    queryKey: ['core', 'usuarios', 'superiores-possiveis', cargo, editando?.id ?? ''],
    queryFn: async () => SuperioresPossiveisRespostaSchema.parse(await api('/core/usuarios/superiores-possiveis', { query: { cargo: cargo ?? '', usuario_id: editando?.id } })).itens,
    enabled: modal?.tipo === 'form' && cargo !== null,
  });
  const superiores = opcoesComOAtual(opcoesDeSuperior(superioresQ.data ?? []), editando?.superior_id ? { id: editando.superior_id, nome: editando.superior_nome } : null);
  const doPerfil: ModuloId[] = licencas && perfilEscolhido ? (licencas.perfis[perfilEscolhido.codigo] ?? []) : [];
  const efetivosDoForm = licencas
    ? efetivosPelasDependencias({
        modulos: licencas.modulos,
        dependencias: licencas.dependencias,
        ativosNoTenant: licencas.modulos.filter((m) => licencas.tenant[m] === true),
        doPerfil,
        removidosDoUsuario: [...desmarcados] as ModuloId[],
      })
    : [];
  const modulosDoForm = licencas ? modulosExibiveis(licencas.modulos.filter((m) => licencas.tenant[m] === true)) : [];

  /** Grava só a diferença das exceções do usuário (PUT por módulo; só o admin chega aqui, a API revalida). */
  const gravarModulos = async (usuarioId: string, antes: readonly string[]) => {
    if (!licencas) return;
    const depois = removidosDoFormulario(doPerfil, new Set(modulosDoForm.map((m) => m.id).filter((m) => !desmarcados.has(m))));
    for (const { modulo, ativo } of mudancasDeExcecoes(antes, depois)) {
      await api(`/core/licencas/usuarios/${usuarioId}/${modulo}`, { method: 'PUT', body: { ativo } });
    }
  };

  const enderecoRef = useRef<EnderecoDaGaveta | null>(null);
  const registrarEndereco = useCallback((h: EnderecoDaGaveta | null) => {
    enderecoRef.current = h;
  }, []);
  const aoMexerNoEndereco = useCallback(() => setEnderecoMexeu(true), []);

  const salvar = useMutation({
    mutationFn: async ({ editando, corpo }: { editando: UsuarioItem | null; corpo: FormularioUsuario }) => {
      if (editando) {
        await api(`/core/usuarios/${editando.id}`, { method: 'PUT', body: corpoDeEdicao(corpo, cargo, podeFilial) });
        await enderecoRef.current?.gravar();
        await gravarModulos(editando.id, licencas?.usuarios.find((x) => x.id === editando.id)?.removidos ?? []);
        return null;
      }
      const criado = CriarUsuarioRespostaSchema.parse(await api('/core/usuarios', { method: 'POST', body: corpoDeCriacao(corpo, cargo, podeFilial) }));
      await gravarModulos(criado.id, []);
      // o usuário já existe: se só o endereço falhar, não repete a criação; avisa e o endereço se informa em Editar
      const enderecoFalhou = (await enderecoRef.current?.gravar(criado.id).then(() => false, () => true)) ?? false;
      return { criado, enderecoFalhou };
    },
    onSuccess: async (r, { editando, corpo }) => {
      setForm(FORMULARIO_VAZIO);
      const salvo = textoDeSalvo('Usuário', 'm');
      if (editando || !r) return concluir(salvo);
      // e-mail que não saiu: o aviso com a senha fica na lista; com o e-mail enviado, basta o "salvo"
      if (corpo.senha === '') return concluir(salvo);
      const res = resultadoDeCriar(r.criado.email_acesso, corpo.email.trim().toLowerCase(), corpo.senha);
      if (res.tipo === 'enviado') await concluir(salvo);
      else await mostrar(res);
      if (r.enderecoFalhou) setErroDaLista('Usuário criado sem o endereço. Abra Editar para informar.');
    },
    onError: (e) => {
      const noCampo = erroDoServidorNoCampo(e instanceof ApiRequestError ? e : null, { superiorEscolhido: superiores.find((s) => s.id === form.superior_id)?.nome ?? '', usuario: form.nome.trim() });
      if (noCampo) {
        setErroCampo(noCampo);
        setAba(noCampo.campo === 'superior_id' ? 'equipe' : 'dados');
        return;
      }
      setErroApi(errorMessage(e));
    },
  });
  const alternar = useMutation({
    mutationFn: async (u: UsuarioItem) => api(`/core/usuarios/${u.id}/ativo`, { method: 'PUT', body: { ativo: !u.ativo } }),
    onSuccess: (_r, u) => concluir(u.ativo ? 'Usuário inativado.' : 'Usuário reativado.'),
    onError: (e) => toast('danger', errorMessage(e)),
  });
  const vincular = useMutation({
    mutationFn: async ({ provisorio, real }: { provisorio: UsuarioItem; real: UsuarioItem }) => VincularErpRespostaSchema.parse(await api(`/core/usuarios/${provisorio.id}/vincular-erp`, { method: 'POST', body: corpoDeVinculoErp(real.id) })),
    onSuccess: async (r, { provisorio, real }) => {
      setVinculo(null);
      toast('success', textoDoVinculoErp(r, real.nome));
      setForm((f) => ({ ...f, external_id: r.external_id }));
      setInicial((i) => (i ? { ...i, form: { ...i.form, external_id: r.external_id } } : i));
      if (modal?.tipo === 'form' && modal.usuario?.id === real.id) setModal({ tipo: 'form', usuario: { ...modal.usuario, external_id: r.external_id } });
      qc.setQueriesData<UsuarioItem[]>({ queryKey: ['core', 'usuarios'] }, (velha) => velha?.filter((x) => x.id !== provisorio.id));
      await qc.invalidateQueries({ queryKey: ['core', 'usuarios'] });
    },
    onError: (e) => setVinculo((v) => (v ? { ...v, erro: errorMessage(e) } : v)),
  });
  const redefinir = useMutation({
    mutationFn: async (u: UsuarioItem) => api(`/core/usuarios/${u.id}/senha`, { method: 'PUT', body: corpoDeRedefinicao(novaSenha) }),
    onSuccess: (r, u) => {
      const email = RedefinirSenhaRespostaSchema.parse(r).email_acesso;
      if (u.sem_senha) return concluir(textoAcessoEnviado(u.email));
      return mostrar(resultadoDeRedefinir(email, u.email, novaSenha));
    },
    onError: (e, u) => {
      const codigo = (e as { code?: string } | null)?.code;
      if (codigo === 'EMAIL_INDISPONIVEL' && u.sem_senha) setErroApi(TEXTO_ENVIAR_ACESSO_SEM_EMAIL);
      else if (codigo === 'SENHA_PROPRIA' || codigo === 'SENHA_DE_ADMIN') setErroApi(TEXTO_SENHA_NAO_REDEFINIVEL);
      else setErroApi(errorMessage(e));
    },
  });

  const desbloquear = useMutation({
    mutationFn: async ({ u }: { u: UsuarioItem; naGaveta: boolean }) => DesbloquearUsuarioRespostaSchema.parse(await api(`/core/usuarios/${u.id}/bloqueio`, { method: 'DELETE' })),
    onMutate: () => {
      setErroDaLista(null);
      setAnuncio('');
    },
    onSuccess: async (_r, { u, naGaveta }) => {
      // §5: sem toast nem aviso; o selo some e o leitor de tela ouve "Desbloqueado."
      qc.setQueriesData<UsuarioItem[]>({ queryKey: ['core', 'usuarios'] }, (velha) => velha?.map((x) => (x.id === u.id ? { ...x, bloqueio: null, bloqueio_ate: null } : x)));
      if (modal?.tipo === 'form' && modal.usuario?.id === u.id) setModal({ tipo: 'form', usuario: { ...modal.usuario, bloqueio: null, bloqueio_ate: null } });
      setAnuncio('Desbloqueado.');
      if (naGaveta) campoNome.current?.focus();
      await qc.invalidateQueries({ queryKey: ['core', 'usuarios'] });
    },
    onError: (e, { naGaveta }) => (naGaveta ? setErroApi(errorMessage(e)) : setErroDaLista(errorMessage(e))),
  });
  const desbloqueando = (u: UsuarioItem) => desbloquear.isPending && desbloquear.variables?.u.id === u.id;
  const seloDe = (u: UsuarioItem): SeloDoUsuario | null => seloDoUsuario(u, agora, fuso);

  const abrirForm = (u: UsuarioItem | null) => {
    setSemEmail(null);
    setErroApi(null);
    setErroCampo(null);
    setTentou(false);
    const aberto = u ? formularioDoUsuario(u, padraoAlmoco) : formularioNovo(padraoAlmoco);
    const semExcecao = new Set<string>(u ? (licencas?.usuarios.find((x) => x.id === u.id)?.removidos ?? []) : []);
    setForm(aberto);
    setDesmarcados(semExcecao);
    setInicial({ form: aberto, desmarcados: semExcecao });
    setEnderecoMexeu(false);
    setAba('dados');
    setModal({ tipo: 'form', usuario: u });
  };

  // A URL manda na janela (`?editar=<id>`, `?novo=1`): abre quando os dados chegam; link com id que não existe ou sem permissão não abre janela.
  const alvo = alvoDaJanela({ editar: params.get('editar'), novo: params.get('novo') }, { criar: podeCriar, editar: podeEditar });
  const chaveDoAlvo = alvo.tipo === 'editar' ? `editar:${alvo.id}` : alvo.tipo;
  const dadosProntos = !lista.isPending && !todosQ.isPending && !licencasQ.isPending;
  useEffect(() => {
    if (alvo.tipo === 'nenhum') {
      setModal((m) => (m?.tipo === 'form' ? null : m));
      return;
    }
    if (alvo.tipo === 'sem_permissao') {
      toast('warning', TEXTO_SEM_PERMISSAO_NA_JANELA);
      irParaJanela({ editar: null, novo: null });
      return;
    }
    if (!dadosProntos) return;
    if (alvo.tipo === 'novo') return abrirForm(null);
    const achado = (todos ?? []).find((x) => x.id === alvo.id);
    if (!achado) {
      toast('warning', TEXTO_USUARIO_NAO_ENCONTRADO);
      irParaJanela({ editar: null, novo: null });
      return;
    }
    abrirForm(achado);
  }, [chaveDoAlvo, dadosProntos]);

  const comSenha = (f: FormularioUsuario): FormularioUsuario => (editando || (!f.acessa_sistema && f.email.trim() === '') ? f : { ...f, senha: f.senha || gerarSenhaNoNavegador() });
  const erros = modal?.tipo === 'form' ? errosDoFormulario(comSenha(form), editando ? 'editar' : 'criar', { cargo, pessoas: pessoasDaLista(ativos) }) : [];
  const erroDe = (campo: string) => (erroCampo?.campo === campo ? erroCampo.mensagem : tentou ? erros.find((e) => e.campo === campo)?.mensagem : undefined);
  const avisoNoRodape = modal?.tipo === 'form' ? avisoDoRodape({ erroDoServidor: erroCampo, tentou, errosDoFormulario: erros.length }) : null;
  const ocupado = salvar.isPending || alternar.isPending || redefinir.isPending || vincular.isPending;
  const upd = (patch: Partial<FormularioUsuario>) => {
    setErroCampo(null);
    setForm((f) => ({ ...f, ...patch }));
  };
  const comEndereco = editando ? podeEditar && perfilTemEndereco(editando.perfil) : perfilTemEndereco(cargo ?? '');
  const abas = abasDoUsuario({ endereco: comEndereco, modulos: !!licencas && form.acessa_sistema, carteira: !!editando && podeCarteira && temCarteira(editando) });
  const abaAtiva = abaValida(aba, abas);
  const alterado = modal?.tipo === 'form' && !!inicial && formularioAlterado(inicial, { form, desmarcados, enderecoMexeu });

  const tentarSalvar = () => {
    setTentou(true);
    setErroApi(null);
    const corpo = comSenha(form);
    const filialErro = erroDaFilialCadastro(form, podeFilial);
    const enderecoOk = comEndereco ? (enderecoRef.current?.validar() ?? true) : true;
    if (erros.length === 0 && !filialErro && enderecoOk) {
      if (!ocupado) salvar.mutate({ editando, corpo });
      return;
    }
    const comErro = new Set<AbaDoUsuario>([...erros.map((e) => abaDoCampo(e.campo)), ...(filialErro ? (['dados'] as const) : []), ...(enderecoOk ? [] : (['endereco'] as const))]);
    setAba(abaDoPrimeiroErro(abas, comErro, abaAtiva));
  };

  const itens = filtrarPorFilial(lista.data ?? [], filialFiltro);
  const comColunaFilial = mostraColunaFilial(filialFiltro);
  const filtrado = !!(q || perfil || situacao || acesso || provisorios || filialFiltro);
  // um perfil por usuário (0069, R-20261114-153500)
  const rotuloDoPerfilDe = (u: UsuarioItem) => (u.perfis[0] ? rotuloDoPerfil(u.perfis[0].codigo, { nome: u.perfis[0].nome }) : ROTULO_PERFIL[u.perfil]);
  const gerenteHerdado = gerenteHerdadoNaTela(form.superior_id, todos ?? []);

  /** Ações do "Ações ▾" da linha, na ordem de `acoesDaLinha` (o MenuAcoes põe o perigo por último). */
  const acoesExtrasDe = (u: UsuarioItem): AcaoDoMenu[] => {
    const { extras } = acoesDaLinha(u, seloDe(u), { editar: podeEditar, desbloquear: podeDesbloquear, senha: podeSenha, desativar: podeDesativar, carteira: podeCarteira });
    return extras.map((id): AcaoDoMenu => {
      if (id === 'transferir') return { id, rotulo: 'Transferir carteira', aoEscolher: () => setTransferir(u), testId: `usuarios.transferir.${u.id}` };
      if (id === 'desbloquear') return { id, rotulo: desbloqueando(u) ? 'Desbloqueando…' : 'Desbloquear', desligada: desbloqueando(u), aoEscolher: () => desbloquear.mutate({ u, naGaveta: false }), testId: `usuarios.desbloquear.${u.id}` };
      if (id === 'senha')
        return {
          id,
          rotulo: acaoDeSenha(u)!.rotulo,
          testId: `usuarios.senha.${u.id}`,
          aoEscolher: () => {
            setErroApi(null);
            setNovaSenha('');
            setModal({ tipo: 'senha', usuario: u });
          },
        };
      if (id === 'inativar')
        return {
          id,
          rotulo: 'Inativar',
          perigo: true,
          testId: `usuarios.alternar.${u.id}`,
          aoEscolher: () => {
            setErroApi(null);
            setModal({ tipo: 'ativo', usuario: u });
          },
        };
      return { id, rotulo: 'Reativar', desligada: alternar.isPending, testId: `usuarios.alternar.${u.id}`, aoEscolher: () => alternar.mutate(u) };
    });
  };

  const colunas: ColunaDaTabela<UsuarioItem>[] = [
    {
      id: 'nome',
      titulo: 'Nome',
      texto: (u) => u.nome,
      celula: (u) => {
        const selo = seloDe(u);
        return (
          <span className="flex flex-wrap items-center gap-2">
            {u.nome}
            {u.provisorio && (
              <span data-testid={`usuarios.provisorio.${u.id}`}>
                <Badge tone="neutral">Provisório</Badge>
              </span>
            )}
            {semAcesso(u) && (
              <span data-testid={`usuarios.sem-acesso.${u.id}`}>
                <Badge tone="neutral">Sem acesso</Badge>
              </span>
            )}
            {selo && (
              <span data-testid={`usuarios.selo.${u.id}`}>
                <Badge tone={selo.tom}>{selo.texto}</Badge>
              </span>
            )}
          </span>
        );
      },
    },
    { id: 'perfil', titulo: 'Perfil', prioridade: 2, texto: rotuloDoPerfilDe, celula: rotuloDoPerfilDe },
    { id: 'superior', titulo: 'Superior imediato', prioridade: 2, texto: (u) => u.superior_nome ?? '—', celula: (u) => <span data-testid={`usuarios.superior.${u.id}`}>{u.superior_nome ?? '—'}</span> },
    ...(comColunaFilial
      ? [
          {
            id: 'filial',
            titulo: 'Filial',
            prioridade: 2 as const,
            texto: (u: UsuarioItem) => nomeDaFilialDe(u, filiais) ?? '',
            celula: (u: UsuarioItem) => (
              <span data-testid={`usuarios.filial.${u.id}`}>{estaSemFilial(u) ? <Badge tone="danger">{SELO_SEM_FILIAL}</Badge> : (nomeDaFilialDe(u, filiais) ?? '—')}</span>
            ),
          },
        ]
      : []),
    {
      id: 'codigo-erp',
      titulo: 'Código no ERP',
      prioridade: 3,
      naoQuebra: true,
      texto: (u) => codigoErpParaLista(u),
      celula: (u) => (
        <span className="font-mono" data-testid={`usuarios.codigo-erp.${u.id}`}>
          {codigoErpParaLista(u)}
        </span>
      ),
    },
  ];

  const vinculoAberto = vinculo
    ? (() => {
        const opcoes = provisoriosParaVincular(ativos, vinculo.real);
        const escolhido = opcoes.find((x) => x.id === vinculo.escolhido);
        return { vinculo, opcoes, escolhido, confirmando: vinculo.etapa === 'confirmar' && escolhido };
      })()
    : null;

  return (
    <div className="w-full max-w-[1180px]">
      <ListaCadastro
        testId="usuarios.tela"
        titulo="Usuários"
        topo={
          <>
            {semEmail && (
              <Notice tone="warning" onClose={() => setSemEmail(null)}>
                <span data-testid="usuarios.aviso-sem-email">
                  {semEmail.antes}
                  <strong className="font-mono">{semEmail.senha}</strong>
                  {semEmail.depois}
                </span>{' '}
                <button type="button" className={BOTAO_LINHA} onClick={() => void copiarSenha(semEmail.senha)} data-testid="usuarios.copiar-senha">
                  Copiar senha
                </button>
              </Notice>
            )}
            {erroDaLista && (
              <Notice tone="danger" onClose={() => setErroDaLista(null)}>
                <span data-testid="usuarios.erro-lista">{erroDaLista}</span>
              </Notice>
            )}
            <span className="sr-only" aria-live="polite" data-testid="usuarios.anuncio">
              {anuncio}
            </span>
            {aviso0 && (
              <Notice tone="warning">
                <span className="flex flex-wrap items-center gap-3" data-testid="usuarios.aviso-sem-filial">
                  {aviso0.texto}
                  <button type="button" className={BOTAO_LINHA} onClick={() => set({ filial: FILTRO_FILIAL_SEM, q: null, perfil: null, situacao: 'ativo' })} data-testid="usuarios.ver-sem-filial">
                    {aviso0.botao}
                  </button>
                </span>
              </Notice>
            )}
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={{ rotulo: 'Buscar nome, e-mail ou código', valor: busca, aoMudar: setBusca, testId: 'usuarios.busca' }}
        filtros={
          <>
            <SelectField label="Perfil" value={perfil} onChange={(e) => set({ perfil: e.target.value })} data-testid="usuarios.filtro-perfil">
              <option value="">Todos</option>
              {opcoesDePerfil.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  {rotuloDoPerfil(p.codigo, { nome: p.nome })}
                </option>
              ))}
            </SelectField>
            <SelectField label="Acesso" value={acesso} onChange={(e) => set({ acesso: e.target.value })} data-testid="usuarios.filtro-acesso">
              <option value="">Todos</option>
              <option value="com">Com acesso</option>
              <option value="sem">Sem acesso</option>
            </SelectField>
            <SelectField label="Situação" value={situacao} onChange={(e) => set({ situacao: e.target.value })} data-testid="usuarios.filtro-situacao">
              <option value="">Todos</option>
              <option value="ativo">Ativos</option>
              <option value="inativo">Inativos</option>
            </SelectField>
            <SelectField label="Provisórios" value={provisorios ? '1' : ''} onChange={(e) => set({ provisorios: e.target.value })} data-testid="usuarios.filtro-provisorios">
              <option value="">Todos os usuários</option>
              <option value="1">Só provisórios</option>
            </SelectField>
            {filiaisQ.data && (
              <SelectField label="Filial de cadastro" value={filialFiltro} onChange={(e) => set({ filial: e.target.value })} data-testid="usuarios.filtro-filial">
                <option value="">Todas</option>
                <option value={FILTRO_FILIAL_SEM}>{SELO_SEM_FILIAL}</option>
                {filiais.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </SelectField>
            )}
          </>
        }
        carregando={lista.isPending}
        tabela={{
          rotulo: 'Usuários',
          colunas,
          linhas: itens,
          chave: (u) => u.id,
          testId: 'usuarios.tabela',
          linhaTestId: (u) => `usuarios.linha.${u.id}`,
          esmaecida: (u) => !u.ativo,
          resumo: (u) => resumoDoUsuario(rotuloDoPerfilDe(u), u.superior_nome),
          acaoPrincipal: (u) => (podeEditar ? { id: 'editar', rotulo: 'Editar', aoEscolher: () => irParaJanela({ editar: u.id, novo: null }), testId: `usuarios.editar.${u.id}` } : null),
          acoesExtras: acoesExtrasDe,
        }}
        vazio="Nenhum usuário cadastrado"
        vazioComFiltro="Nenhum usuário com esses filtros."
        filtrado={filtrado}
        rodape={podeCriar ? { novo: { aoClicar: () => irParaJanela({ novo: '1', editar: null }), testId: 'usuarios.novo' } } : undefined}
      />

      <JanelaCadastro
        open={modal?.tipo === 'form'}
        titulo={editando ? 'Editar usuário' : 'Novo usuário'}
        tamanho="grande"
        testId="usuarios.janela"
        abas={{ itens: abas, valor: abaAtiva, onChange: setAba, rotulo: 'Partes do cadastro do usuário', idBase: ID_DAS_ABAS }}
        aoSalvar={tentarSalvar}
        onClose={fecharJanela}
        alterado={alterado}
        salvando={salvar.isPending}
        salvarDesligado={ocupado}
      >
        {erroApi && modal?.tipo === 'form' && (
          <div className="mb-4">
            <Notice tone="danger">
              <span data-testid="usuarios.erro">{erroApi}</span>
            </Notice>
          </div>
        )}
        <PainelAba idBase={ID_DAS_ABAS} id="dados" ativo={abaAtiva === 'dados'}>
          <AbaDados
            form={form}
            upd={upd}
            erroDe={erroDe}
            tentou={tentou}
            opcoesDePerfil={opcoesDePerfil}
            editando={editando}
            podeFilial={podeFilial}
            filiais={filiais}
            campoNome={campoNome}
            bloqueio={editando && podeDesbloquear ? seloDe(editando) : null}
            desbloqueando={!!editando && desbloqueando(editando)}
            aoDesbloquear={() => editando && desbloquear.mutate({ u: editando, naGaveta: true })}
            aoVincular={editando && podeEditar && podeVincularErp(ativos, editando) && form.external_id.trim() === '' ? () => setVinculo({ real: editando, escolhido: '', etapa: 'escolher', erro: null }) : null}
            aoCopiarCodigoFdv={(codigo) => void copiarCodigoFdv(codigo)}
          />
        </PainelAba>
        <PainelAba idBase={ID_DAS_ABAS} id="equipe" ativo={abaAtiva === 'equipe'}>
          <AbaEquipe form={form} upd={upd} erroDe={erroDe} regras={regras} superiores={superiores} gerente={gerenteHerdado} podeFilial={podeFilial} filiais={filiais} padraoAlmoco={padraoAlmoco} />
        </PainelAba>
        {comEndereco && (
          <PainelAba idBase={ID_DAS_ABAS} id="endereco" ativo={abaAtiva === 'endereco'}>
            <SecaoEndereco key={editando?.id ?? 'novo'} usuarioId={editando?.id ?? null} registrar={registrarEndereco} aoMexer={aoMexerNoEndereco} />
          </PainelAba>
        )}
        {licencas && form.acessa_sistema && (
          <PainelAba idBase={ID_DAS_ABAS} id="modulos" ativo={abaAtiva === 'modulos'}>
            <AbaModulos
              modulos={modulosDoForm}
              doPerfil={doPerfil}
              marcados={efetivosDoForm}
              aoAlternar={(id, marcado) =>
                setDesmarcados((d) => {
                  const novo = new Set(d);
                  if (marcado) novo.add(id);
                  else novo.delete(id);
                  return novo;
                })
              }
            />
          </PainelAba>
        )}
        {editando && abas.some((a) => a.id === 'carteira') && (
          <PainelAba idBase={ID_DAS_ABAS} id="carteira" ativo={abaAtiva === 'carteira'}>
            <AbaCarteira usuarioId={editando.id} />
          </PainelAba>
        )}
        {avisoNoRodape && (
          // o kit só avisa campo obrigatório vazio; o erro de campo (licença, ciclo) pede o aviso do padrão T-0213, colado ao rodapé
          <div className="sticky bottom-0 mt-4" data-testid="usuarios.aviso-rodape">
            <Notice tone="danger">{avisoNoRodape}</Notice>
          </div>
        )}
      </JanelaCadastro>

      {transferir && <TransferirCarteiraJanela origem={{ id: transferir.id, nome: transferir.nome }} onClose={() => setTransferir(null)} />}

      {vinculoAberto && (
        <Dialog
          open
          title={vinculoAberto.confirmando ? tituloDaConfirmacaoDoVinculo(vinculoAberto.escolhido!, vinculoAberto.vinculo.real) : 'Vincular vendedor do ERP'}
          onClose={() => setVinculo(null)}
          footer={
            vinculoAberto.confirmando ? (
              <>
                <Button onClick={() => setVinculo({ ...vinculoAberto.vinculo, etapa: 'escolher', erro: null })} data-testid="usuarios.vincular-voltar">
                  Voltar
                </Button>
                <Button variant="primary" disabled={vincular.isPending} onClick={() => vincular.mutate({ provisorio: vinculoAberto.escolhido!, real: vinculoAberto.vinculo.real })} data-testid="usuarios.vincular-confirmar">
                  {vincular.isPending ? 'Vinculando…' : 'Vincular'}
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => setVinculo(null)} data-testid="usuarios.vincular-cancelar">
                  Cancelar
                </Button>
                <Button variant="primary" disabled={!vinculoAberto.escolhido} onClick={() => setVinculo({ ...vinculoAberto.vinculo, etapa: 'confirmar', erro: null })} data-testid="usuarios.vincular-continuar">
                  Continuar
                </Button>
              </>
            )
          }
        >
          <div className="flex flex-col gap-3">
            {vinculoAberto.confirmando ? (
              <p className="m-0">{textoDaConfirmacaoDoVinculo(vinculoAberto.escolhido!)}</p>
            ) : (
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-2 p-0 text-[15px] font-normal text-ink">Escolha o vendedor provisório que é {vinculoAberto.vinculo.real.nome}.</legend>
                {vinculoAberto.opcoes.map((x) => (
                  <label key={x.id} className={`flex min-h-[56px] items-center gap-3 rounded-xl border px-3 text-[15px] ${vinculoAberto.vinculo.escolhido === x.id ? 'border-2 border-accent' : 'border-line'}`}>
                    <input type="radio" name="provisorio" className="h-5 w-5 accent-accent" checked={vinculoAberto.vinculo.escolhido === x.id} onChange={() => setVinculo({ ...vinculoAberto.vinculo, escolhido: x.id })} data-testid={`usuarios.vincular-opcao.${x.id}`} />
                    <span className="flex flex-col">
                      <span className="font-semibold text-ink">{x.nome}</span>
                      <span className="text-[13px] text-ink-2">{textoDaOpcaoDoProvisorio(x)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {vinculoAberto.vinculo.erro && <Notice tone="danger">{vinculoAberto.vinculo.erro}</Notice>}
          </div>
        </Dialog>
      )}

      <ConfirmarExclusao
        open={modal?.tipo === 'ativo'}
        acao="Inativar"
        objeto="o usuário"
        nome={modal?.tipo === 'ativo' ? modal.usuario.nome : ''}
        aoConfirmar={() => modal?.tipo === 'ativo' && alternar.mutate(modal.usuario)}
        onClose={fechar}
        executando={alternar.isPending}
        testId="usuarios.ativo"
      />

      <Dialog
        open={modal?.tipo === 'senha'}
        title={modal?.tipo === 'senha' ? (modal.usuario.sem_senha ? `Enviar acesso para ${modal.usuario.nome}?` : `Redefinir a senha de ${modal.usuario.nome}?`) : 'Redefinir senha'}
        onClose={fechar}
        footer={
          <>
            <Button
              variant="primary"
              disabled={ocupado || (modal?.tipo === 'senha' && !modal.usuario.sem_senha && faltasDaSenhaDigitada(novaSenha).length > 0)}
              onClick={() => modal?.tipo === 'senha' && redefinir.mutate(modal.usuario)}
              data-testid="usuarios.senha-confirmar"
            >
              {modal?.tipo === 'senha' && modal.usuario.sem_senha ? (redefinir.isPending ? 'Enviando…' : 'Enviar acesso') : redefinir.isPending ? 'Redefinindo…' : 'Redefinir senha'}
            </Button>
            <Button onClick={fechar} data-testid="usuarios.senha-cancelar">
              Cancelar
            </Button>
          </>
        }
      >
        {modal?.tipo === 'senha' && (
          <div className="flex flex-col gap-3">
            {modal.usuario.sem_senha ? (
              <p className="m-0">O acesso vai para {modal.usuario.email}.</p>
            ) : (
              <>
                <p className="m-0">
                  {modal.usuario.nome} sai de todos os aparelhos e recebe a senha nova em {modal.usuario.email}.
                </p>
                <CampoSenha
                  id="usuarios-senha-nova"
                  rotulo="Senha nova"
                  finalidade="criacao"
                  visivel={senhaVisivel}
                  onAlternar={() => setSenhaVisivel((v) => !v)}
                  value={novaSenha}
                  onChange={(e) => setNovaSenha(e.target.value)}
                  descrito="usuarios-regras-senha-nova"
                  testId="usuarios.senha-campo"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={BOTAO_LINHA}
                    onClick={() => {
                      setNovaSenha(gerarSenhaNoNavegador());
                      setSenhaVisivel(true);
                    }}
                    data-testid="usuarios.senha-gerar"
                  >
                    Gerar senha
                  </button>
                </div>
                <RegrasDaSenha id="usuarios-regras-senha-nova" faltas={faltasDaSenhaDigitada(novaSenha)} minimo={SENHA_MIN_CARACTERES} resumo={mensagemDaSenha(faltasDaSenhaDigitada(novaSenha)) ?? undefined} />
              </>
            )}
            {erroApi && <Notice tone="danger">{erroApi}</Notice>}
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** `useSearchParams` exige Suspense no Next. */
export function UsuariosPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando…" />}>
      <UsuariosConteudo />
    </Suspense>
  );
}
