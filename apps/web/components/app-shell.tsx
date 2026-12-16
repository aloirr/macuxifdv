'use client';

/**
 * Layout unificado do Backoffice e da Plataforma (Bloco 2 · FDV-2D):
 * - Suporte dual: usuário comum do BKO (`useSessao()`) OU `super_admin` do time Macuxi (`useContextoSuperAdmin()`).
 * - Quando `super_admin`:
 *   - `useContextoSuperAdmin()` registra `registrarContextoPlataforma(...)` para a empresa ativa, renova o token e usa `PORTA_DA_SESSAO_PORTAL`;
 *   - Perfil efetivo `'admin'` em `SHELL_WEB.montar`, carregando `GET /v1/me/modulos` com `tenantId` na `queryKey`;
 *   - `montarGruposMenu()` exibe TODOS os grupos dos módulos licenciados da empresa ativa + o grupo `Plataforma` em ordem alfabética;
 *   - Não chama `useMeuPerfil()` nem renderiza `<SinoBko>` de tenant.
 * - Quando usuário comum do BKO:
 *   - NUNCA mostra o grupo `Plataforma` no menu;
 *   - Ao acessar `/config/*` diretamente (`modoPlataforma = true`), exibe tela 403 limpa (`Acesso restrito`) dentro da
 *     própria `CascaBko`, sem derrubar a sessão do BKO.
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TrocarSenhaRequestSchema, type ItemMenu } from '@macuxi/core/contracts';
import { ehUsuarioSemFilial, entraEm, type Perfil, type VisaoShell } from '@macuxi/platform-sdk';
import { ShellProvider } from '@macuxi/platform-sdk/react';
import { errorMessage, MODO_API, tentarRestaurarSessao } from '@macuxi/platform-sdk/web';
import { DEFAULT_TZ, ErrorBlock, FAIXA, IconSino, LoadingBlock, Notice, Panel, SINO_WEB } from '@macuxi/ui/web';
import { criarAmbienteWeb } from '@/lib/ambiente';
import { trilhaDoMenu } from '@/lib/cabecalho-bko';
import { aoPerfilSemBko, guardarAvisoDoLogin, mensagemSemBko } from '@/lib/ciclo-senha';
import { estadoDaSessao, estadoDoConteudo } from '@/lib/estado-shell';
import {
  destinoComBusca,
  destinoDeEnderecoAntigo,
  existeNoShell,
  hrefAtivo,
  hrefsNavegaveis,
  itensGrupoPlataforma,
  montarGruposMenu,
} from '@/lib/menu-bko';
import { esquecerCodigoDaEmpresa } from '@/lib/login';
import { identidadeDoBko } from '@/lib/menu-usuario';
import { SHELL_WEB } from '@/lib/modulos';
import { secoesParametros } from '@/lib/parametros';
import { CAMINHO_COMUNICADOS } from '@/lib/portal-comunicados';
import { ROTA_MEU_PERFIL, useFotoPerfilBlob, useMeuPerfil } from '@/lib/perfil-eu';
import { INICIO_DO_BKO, noPortal } from '@/lib/portal';
import { aoSemFilial } from '@/lib/sem-filial';
import {
  consultaLogoDaEmpresa,
  consultaMeusModulos,
  qk,
  useLogoQueSubstituiAMarca,
  useMe,
  useModulosContratados,
  useModulosEfetivos,
  useParametrosDosModulos,
} from '@/lib/queries';
import {
  encerrarPortalAuxiliar,
  encerrarSessao,
  lembrarEmailDaSessao,
  pedirTrocaDeSenha,
  PORTA_DA_SESSAO_BKO,
  salvarSessaoReal,
  useSessao,
  type UsuarioSessao,
} from '@/lib/session';
import { useUrlDoBlob } from '@/lib/url-do-blob';
import { CascaBko, type FonteDaCasca } from './casca-bko';
import { CHAVE_MINHA_FILIAL, EscolherFilial } from './escolher-filial';
import { SinoBko } from './notificacoes-bko';
import { MenuUsuario, type PedidoDeTroca, type TrocaDeSenhaNoMenu } from './menu-usuario';
import { useContextoSuperAdmin } from './portal/contexto-super-admin';
import { SessaoSemConexao } from './sessao-sem-conexao';
import { VigiaDeSessao } from './vigia-sessao';

const ROTA_EMPRESAS = noPortal('/empresas');

/** Âncora do endereço (`#...`) para o redirecionamento de `/parametros/acesso#usuarios-e-modulos` (T-0214). */
function assinarHash(aviso: () => void) {
  window.addEventListener('hashchange', aviso);
  return () => window.removeEventListener('hashchange', aviso);
}

/**
 * Tela 403 limpa exibida dentro da `CascaBko` quando um usuário comum do BKO tenta acessar `/config/*` diretamente.
 * Nunca derruba a sessão do BKO nem exibe itens do grupo `Plataforma`.
 */
export function AcessoRestritoPlataforma() {
  return (
    <Panel>
      <div data-testid="acesso-restrito-plataforma" className="flex flex-col items-start gap-3 py-4">
        <h1 className="m-0 text-[20px] font-bold text-ink">Acesso restrito</h1>
        <p className="m-0 text-[15px] text-ink-2">
          Esta área é exclusiva da administração da plataforma.
        </p>
        <Link
          href={INICIO_DO_BKO}
          data-testid="acesso-restrito-plataforma.voltar"
          className="inline-flex h-[42px] items-center justify-center rounded-xl bg-accent px-4 text-[15px] font-semibold text-white no-underline transition-colors hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Voltar ao Início
        </Link>
      </div>
    </Panel>
  );
}

export function AppShell({
  children,
  modoPlataforma = false,
}: {
  children: ReactNode;
  /** Verdadeiro nas rotas exclusivas `/config/*`: usuário comum do BKO recebe 403 limpo dentro da própria `CascaBko`, sem cair a sessão. */
  modoPlataforma?: boolean;
}) {
  const session = useSessao();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const me = useMe();

  const superAdmin = useContextoSuperAdmin(session.status === 'authenticated');
  const { ehSuperAdmin, empresaAtual, empresaAtualId, ehMaster, podeVerUsuarios } = superAdmin;

  // Perfil efetivo: `'admin'` para `super_admin` na empresa ativa; perfil do usuário no BKO comum
  const perfil: Perfil | null = ehSuperAdmin ? 'admin' : (session.user?.perfil ?? null);
  const tenantIdAtivo = ehSuperAdmin ? empresaAtualId : (session.user?.tenant_id ?? null);
  const opcoesModulos = useMemo(
    () => ({
      tenantId: tenantIdAtivo,
      habilitado: ehSuperAdmin ? Boolean(empresaAtualId) : session.status === 'authenticated',
    }),
    [tenantIdAtivo, ehSuperAdmin, empresaAtualId, session.status],
  );

  const modulos = useModulosEfetivos(perfil, opcoesModulos);
  const contratados = useModulosContratados(perfil, opcoesModulos);
  // item 15: a logo do cliente no lugar da do Macuxi (chave ligada no portal e a logo da empresa)
  const logoCliente = useUrlDoBlob(useLogoQueSubstituiAMarca(perfil, opcoesModulos));
  // T-0229: foto de perfil e código da empresa ativa — nunca chama `/v1/eu/perfil` para `super_admin`
  const meuPerfil = useMeuPerfil(!ehSuperAdmin && session.status === 'authenticated');
  const fotoPerfilUrl = useUrlDoBlob(
    useFotoPerfilBlob(!ehSuperAdmin && meuPerfil.data?.avatar.tipo === 'foto' ? meuPerfil.data.avatar.arquivo_id : null),
  );

  // T-0117 (G2): só `anonymous` sem sessão `super_admin` vai ao login; `sem_conexao` fica na aba com o aviso
  const estadoSessao = estadoDaSessao(session.status);
  const { hidrado, tratarSaidaOuExpiracao } = superAdmin;
  useEffect(() => {
    if (!hidrado || ehSuperAdmin) return;
    if (tratarSaidaOuExpiracao()) return;
    if (estadoSessao === 'ir_ao_login') {
      void encerrarPortalAuxiliar();
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [hidrado, ehSuperAdmin, tratarSaidaOuExpiracao, estadoSessao, router, pathname]);

  // Se `super_admin` abrir `/bko` sem nenhuma empresa cadastrada, vai para `/config/empresas`
  const semEmpresas =
    ehSuperAdmin &&
    !superAdmin.empresas.isPending &&
    !superAdmin.empresas.isError &&
    (superAdmin.empresas.data?.length ?? 0) === 0;
  useEffect(() => {
    if (semEmpresas && pathname === INICIO_DO_BKO) {
      router.replace(ROTA_EMPRESAS);
    }
  }, [semEmpresas, pathname, router]);

  // T-0209 (ADR 0078 D4): quem já estava dentro continua; só a chave antiga do código da empresa sai do navegador
  useEffect(() => esquecerCodigoDaEmpresa(), []);
  // T-0211: o Entrar deixa o e-mail preenchido quando a sessão acaba por inatividade ou no teto (só na memória da aba)
  const emailDaSessao = session.user?.email;
  useEffect(() => lembrarEmailDaSessao(emailDaSessao), [emailDaSessao]);

  // menu: só o Core enquanto `/v1/me/modulos` carrega; o miolo (páginas, que decidem 404) espera os efetivos (D-B30)
  const visao = useMemo(
    () =>
      SHELL_WEB.montar({
        perfil,
        modulosAtivos: modulos.data ?? ['core'],
        menuParametros: true,
        ...(contratados ? { modulosContratados: contratados } : {}),
      }),
    [perfil, modulos.data, contratados],
  );
  const secoes = useMemo(() => secoesParametros(visao), [visao]);
  const existe = useMemo(() => existeNoShell(visao, secoes), [visao, secoes]);
  const hash = useSyncExternalStore(assinarHash, () => window.location.hash, () => '');
  const destinoAntigo = !modoPlataforma && modulos.data ? destinoDeEnderecoAntigo(pathname, hash, visao, existe) : null;
  useEffect(() => {
    if (destinoAntigo) router.replace(destinoComBusca(destinoAntigo, window.location.search));
  }, [destinoAntigo, router]);

  const usuario = session.user;
  const parametros = useParametrosDosModulos(perfil, opcoesModulos);
  const { nomeOperador } = superAdmin;
  const ambiente = useMemo(
    () =>
      criarAmbienteWeb(
        () =>
          ehSuperAdmin
            ? { id: 'super-admin', nome: nomeOperador, perfil: 'admin' }
            : usuario
              ? { id: usuario.id, nome: usuario.name, perfil: usuario.perfil }
              : null,
        async () => {
          const logo = perfil ? (await qc.fetchQuery(consultaMeusModulos(perfil, tenantIdAtivo))).logo : null;
          return logo ? qc.fetchQuery(consultaLogoDaEmpresa(logo.sha256)) : null;
        },
        parametros,
      ),
    [ehSuperAdmin, nomeOperador, usuario, perfil, tenantIdAtivo, qc, parametros],
  );

  const sairBko = () => {
    void encerrarSessao();
    qc.clear();
    router.replace('/login');
  };

  // RN-CORE-33: perfil sem backoffice durante o uso (403 PERFIL_SEM_BKO): sai e mostra o motivo no Entrar (só BKO comum)
  useEffect(
    () =>
      aoPerfilSemBko(() => {
        if (ehSuperAdmin) return;
        guardarAvisoDoLogin(mensagemSemBko(perfil));
        void encerrarSessao();
        qc.clear();
        router.replace('/login');
      }),
    [ehSuperAdmin, perfil, qc, router],
  );

  // T-0176: 403 USUARIO_SEM_FILIAL numa página (só BKO comum)
  const [semFilialNaPagina, setSemFilialNaPagina] = useState(false);
  useEffect(() => aoSemFilial(() => setSemFilialNaPagina(true)), []);
  const filialSalva = useCallback(() => {
    setSemFilialNaPagina(false);
    qc.removeQueries({ queryKey: CHAVE_MINHA_FILIAL });
    void qc.resetQueries({ queryKey: qk.modulos });
    router.replace(INICIO_DO_BKO);
  }, [qc, router]);

  if (!ehSuperAdmin && session.status === 'sem_conexao') {
    return <SessaoSemConexao aviso={session.aviso} onTentar={() => void tentarRestaurarSessao()} />;
  }
  if (!ehSuperAdmin && session.status !== 'authenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground">
        <LoadingBlock label={estadoSessao === 'ir_ao_login' ? 'Indo para o login…' : 'Carregando…'} />
      </div>
    );
  }

  // Empresa e fuso do cabeçalho/menu
  const company = ehSuperAdmin
    ? (empresaAtual?.razao_social ?? 'Plataforma')
    : MODO_API === 'demo'
      ? (me.data?.tenant.name ?? '')
      : (session.user?.empresa ?? '');
  const fuso = ehSuperAdmin
    ? (empresaAtual?.fuso ?? DEFAULT_TZ)
    : MODO_API === 'demo'
      ? (me.data?.tenant.timezone ?? DEFAULT_TZ)
      : (session.user?.fuso ?? DEFAULT_TZ);

  const user = session.user;
  const grupos = montarGruposMenu({
    navegacao: ehSuperAdmin && !empresaAtualId ? [] : visao.navegacao,
    mais: ehSuperAdmin && !empresaAtualId ? [] : visao.extensoes<ItemMenu>('menu.itens').map((i) => i.payload),
    plataforma: ehSuperAdmin ? Boolean(empresaAtualId) : entraEm('bko', perfil),
    grupoPlataforma: ehSuperAdmin ? itensGrupoPlataforma({ ehMaster, podeVerUsuarios }) : undefined,
    parametros: ehSuperAdmin && !empresaAtualId ? [] : secoes,
    existe,
  });
  const ativo = hrefAtivo(pathname, hrefsNavegaveis(grupos));

  const conteudo = ehSuperAdmin
    ? modoPlataforma
      ? 'pronto'
      : estadoDoConteudo({
          erroMe: false,
          perfilUsaWeb: true,
          modulos,
          semFilial: false,
        })
    : estadoDoConteudo({
        erroMe: MODO_API === 'demo' && me.isError,
        perfilUsaWeb: entraEm('bko', perfil),
        modulos,
        semFilial: semFilialNaPagina || ehUsuarioSemFilial(modulos.error),
      });

  // T-0176 (spec §5): sem filial de cadastro (só BKO comum)
  if (!ehSuperAdmin && conteudo === 'sem_filial') {
    return (
      <>
        <VigiaDeSessao porta={PORTA_DA_SESSAO_BKO} />
        <EscolherFilial onSalvo={filialSalva} onSair={sairBko} />
      </>
    );
  }

  const menuUsuario = ehSuperAdmin
    ? superAdmin.menuUsuario
    : user
      ? (
          <MenuUsuario
            identidade={identidadeDoBko(user, company || null)}
            onSair={sairBko}
            trocarSenha={trocaDeSenhaDoBko(user)}
            onAbrirPerfil={() => router.push(ROTA_MEU_PERFIL)}
            fotoUrl={fotoPerfilUrl}
            soPerfil
            className="shrink-0"
          />
        )
      : null;

  const fonte: FonteDaCasca = {
    grupos,
    ativo: pathname === INICIO_DO_BKO ? INICIO_DO_BKO : ativo,
    trilha: !ehSuperAdmin && modoPlataforma ? [{ rotulo: 'Acesso restrito' }] : trilhaDoMenu(grupos, ativo, pathname),
    inicio: INICIO_DO_BKO,
    empresa: company,
    codigoEmpresa: ehSuperAdmin ? (empresaAtual?.codigo ?? null) : (meuPerfil.data?.empresa.codigo ?? null),
    logoCliente: ehSuperAdmin ? null : logoCliente,
    fuso,
    // O portal abre apenas a gestão de comunicados. A leitura da empresa continua exclusiva do BKO.
    sino: ehSuperAdmin ? (
      <Link
        href={CAMINHO_COMUNICADOS}
        aria-label="Comunicados da plataforma"
        title="Comunicados da plataforma"
        className="inline-flex h-12 w-12 items-center justify-center rounded-xl border text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        style={{ borderColor: FAIXA.trilho }}
      >
        <IconSino size={SINO_WEB.icone} />
      </Link>
    ) : user ? <SinoBko fuso={fuso} /> : null,
    menuUsuario,
    seletorEmpresa: superAdmin.seletorEmpresa,
    selo: superAdmin.selo,
    avisoTopo: superAdmin.avisoTopo,
  };

  let miolo: ReactNode;
  if (!ehSuperAdmin && modoPlataforma) {
    // Usuário comum do BKO tentando acessar `/config/*`: 403 limpo dentro da própria `CascaBko`, sem derrubar a sessão
    miolo = <AcessoRestritoPlataforma />;
  } else if (ehSuperAdmin && !modoPlataforma && superAdmin.empresas.isPending) {
    miolo = <LoadingBlock label="Carregando…" />;
  } else if (ehSuperAdmin && !modoPlataforma && superAdmin.empresas.isError) {
    miolo = (
      <ErrorBlock
        message={superAdmin.mensagemErroEmpresas}
        onRetry={() => void superAdmin.empresas.refetch()}
      />
    );
  } else if (ehSuperAdmin && !modoPlataforma && !empresaAtualId) {
    miolo =
      pathname === INICIO_DO_BKO ? (
        <LoadingBlock label="Abrindo Empresas…" />
      ) : (
        <Panel>
          <div className="flex flex-col items-start gap-3 py-2">
            <Notice tone="info">Nenhuma empresa cadastrada.</Notice>
            <Link
              href={ROTA_EMPRESAS}
              className="inline-flex h-[42px] items-center justify-center rounded-xl bg-accent px-4 text-[15px] font-semibold text-white no-underline transition-colors hover:bg-accent/90"
            >
              Ir para Empresas
            </Link>
          </div>
        </Panel>
      );
  } else if (conteudo === 'erro_me') {
    miolo = <ErrorBlock message={errorMessage(me.error)} onRetry={() => void me.refetch()} />;
  } else if (conteudo === 'perfil_fora_do_bko') {
    miolo = <SemBko perfil={perfil} />;
  } else if (conteudo === 'erro_modulos') {
    miolo = <ErrorBlock message={errorMessage(modulos.error)} onRetry={() => void modulos.refetch()} />;
  } else if (conteudo === 'carregando_modulos' || destinoAntigo) {
    miolo = (
      <div data-testid="shell-carregando-modulos">
        <LoadingBlock label="Carregando…" />
      </div>
    );
  } else {
    miolo = (
      <ShellProvider
        key={ehSuperAdmin && !modoPlataforma ? (empresaAtualId ?? 'sem-empresa') : 'casca'}
        visao={visao as VisaoShell<unknown>}
        ambiente={ambiente}
      >
        {children}
      </ShellProvider>
    );
  }

  return (
    <>
      {ehSuperAdmin ? superAdmin.vigia : <VigiaDeSessao porta={PORTA_DA_SESSAO_BKO} />}
      <CascaBko fonte={fonte}>{miolo}</CascaBko>
    </>
  );
}

/**
 * "Alterar senha" do BKO (só na API real; a demonstração não tem a rota): vai o e-mail da sessão (T-0209: a empresa vem do
 * usuário) e a sessão nova substitui a atual (a troca revoga as antigas).
 */
export function trocaDeSenhaDoBko(u: UsuarioSessao): TrocaDeSenhaNoMenu | undefined {
  if (MODO_API !== 'v1') return undefined;
  return {
    enviar: async (p: PedidoDeTroca) => {
      const corpo = TrocarSenhaRequestSchema.parse({
        email: u.email,
        senha_atual: p.senha_atual,
        senha_nova: p.senha_nova,
        app: 'web',
      });
      salvarSessaoReal(await pedirTrocaDeSenha(corpo, { semToken: true }));
      return true;
    },
  };
}

/** Sessão de um perfil sem backoffice (ex.: aberta antes da RN-CORE-33): encerra e volta ao Entrar com o aviso do SDK. */
function SemBko({ perfil }: { perfil: Perfil | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => {
    guardarAvisoDoLogin(mensagemSemBko(perfil));
    void encerrarSessao();
    qc.clear();
    router.replace('/login');
  }, [perfil, qc, router]);
  return (
    <div data-testid="shell-sem-bko">
      <LoadingBlock label="Indo para o login…" />
    </div>
  );
}
