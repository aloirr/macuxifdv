'use client';

/**
 * Layout do BKO (copiado de components/app-shell.tsx da Fase M). O menu deixou de ser fixo: vem do
 * registro dos módulos efetivos do usuário (lib/modulos.ts → `criarShell`), filtrado por perfil e por
 * permissão por ação (ADR 0004), mais as páginas da plataforma (Auditoria, no grupo Acesso). Promotor e vendedor não
 * usam o BKO (Q6, doc 03). Cada item tem `data-testid` estável (`nav-<modulo>-<id>`). Itens do slot
 * `menu.itens` do Core (`ItemMenu`, modules/core/contracts/extensoes.ts) entram no grupo "Mais".
 * Menu (R-20261114-192700; docs/design/telas/bko-revisao.md §M2–§M4): grupos do SDK (`grupoMenu`/`rotuloGrupo`, ADR 0050), em ordem alfabética
 * (lib/menu-bko.ts); tudo aberto quando cabe na altura, senão sanfona com o grupo da tela atual aberto e painel ao lado
 * do menu ao passar o ponteiro (ou dar foco) num grupo fechado. Marca, data, trilha e menu do usuário no cabeçalho (T-0216, `cabecalho-bko.tsx`).
 * ADR 0060 (spec docs/design/menu-parametros/spec.md §2–§3; `menuParametros: true` no SDK), T-0214 e T-0223: grupos e
 * itens em ordem alfabética pt-BR, só o Início no topo, com Parâmetros com uma opção por seção (`/parametros/<secao>`); todo grupo tem a seta, mesmo com um item só (R-20261124-094002); Pesquisa, Trade e Treinamento sem a licença da EMPRESA (`modulos_contratados`
 * de `/v1/me/modulos`) aparecem com cadeado, não navegam e mostram o balão "Contrate o módulo para usar"; os endereços
 * antigos que viraram painel de Parâmetros (`/perfis`, `/motivos`, `/alcadas`…) vão para `/parametros/<secao>#<ancora>`
 * (`visao.destinoParametros`), e os que viraram Empresa ou Parâmetros › Carteira vão para a tela nova quando ela existe
 * (`destinoDeEnderecoAntigo`), com a query preservada.
 * As páginas recebem o ambiente do navegador (`useHttp()`/`useAmbiente()` — lib/ambiente.ts).
 * RN-CORE-33 (T-0094; spec docs/design/ciclo-de-senha.md §1): perfil sem backoffice (a sessão cujo perfil não tem `acesso.bko`
 * no motor de permissões do SDK, `entraEm`, ou o 403 `PERFIL_SEM_BKO` de qualquer chamada) encerra a sessão e volta ao
 * Entrar com o aviso. Nenhuma lista de perfis no shell: onde entra e o que aparece vêm do motor (ADR 0033).
 * T-0176 (RN-CORE-39; ADR 0056): conta sem filial de cadastro (403 `USUARIO_SEM_FILIAL` nos módulos ou em qualquer chamada): o
 * BKO abre só a "Escolha a sua filial" (spec docs/design/filial-cadastro-venda §5), sem menu; a sessão fica (`eu/filial-cadastro`).
 */
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TrocarSenhaRequestSchema, type ItemMenu } from '@macuxi/core/contracts';
import { ehUsuarioSemFilial, entraEm, type Perfil, type VisaoShell } from '@macuxi/platform-sdk';
import { ShellProvider } from '@macuxi/platform-sdk/react';
import { errorMessage, MODO_API, tentarRestaurarSessao } from '@macuxi/platform-sdk/web';
import { DEFAULT_TZ, ErrorBlock, LoadingBlock } from '@macuxi/ui/web';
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
  montarGruposMenu,
} from '@/lib/menu-bko';
import { esquecerCodigoDaEmpresa } from '@/lib/login';
import { identidadeDoBko } from '@/lib/menu-usuario';
import { SHELL_WEB } from '@/lib/modulos';
import { secoesParametros } from '@/lib/parametros';
import { ROTA_MEU_PERFIL, useFotoPerfilBlob, useMeuPerfil } from '@/lib/perfil-eu';
import { INICIO_DO_BKO } from '@/lib/portal';
import { aoSemFilial } from '@/lib/sem-filial';
import { consultaLogoDaEmpresa, consultaMeusModulos, qk, useLogoQueSubstituiAMarca, useMe, useModulosContratados, useModulosEfetivos, useParametrosDosModulos } from '@/lib/queries';
import { encerrarPortalAuxiliar, encerrarSessao, lembrarEmailDaSessao, pedirTrocaDeSenha, PORTA_DA_SESSAO_BKO, salvarSessaoReal, useSessao, type UsuarioSessao } from '@/lib/session';
import { useUrlDoBlob } from '@/lib/url-do-blob';
import { CascaBko, type FonteDaCasca } from './casca-bko';
import { CHAVE_MINHA_FILIAL, EscolherFilial } from './escolher-filial';
import { SinoBko } from './notificacoes-bko';
import { MenuUsuario, type PedidoDeTroca, type TrocaDeSenhaNoMenu } from './menu-usuario';
import { SessaoSemConexao } from './sessao-sem-conexao';
import { VigiaDeSessao } from './vigia-sessao';

/** Âncora do endereço (`#...`) para o redirecionamento de `/parametros/acesso#usuarios-e-modulos` (T-0214). */
function assinarHash(aviso: () => void) {
  window.addEventListener('hashchange', aviso);
  return () => window.removeEventListener('hashchange', aviso);
}

export function AppShell({ children }: { children: ReactNode }) {
  const session = useSessao();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const me = useMe();
  const perfil = session.user?.perfil ?? null;
  const modulos = useModulosEfetivos(perfil);
  const contratados = useModulosContratados(perfil);
  // item 15: a logo do cliente no lugar da do Macuxi (chave ligada no portal e a logo da empresa)
  const logoCliente = useUrlDoBlob(useLogoQueSubstituiAMarca(perfil));
  // T-0229: foto de perfil e código da empresa ativa (compartilhados em cache com `/perfil`)
  const meuPerfil = useMeuPerfil();
  const fotoPerfilUrl = useUrlDoBlob(useFotoPerfilBlob(meuPerfil.data?.avatar.tipo === 'foto' ? meuPerfil.data.avatar.arquivo_id : null));

  // T-0117 (G2): só `anonymous` (401/423 ou sem usuário) vai ao login; `sem_conexao` fica na aba com o aviso
  const estadoSessao = estadoDaSessao(session.status);
  useEffect(() => {
    if (estadoSessao === 'ir_ao_login') {
      void encerrarPortalAuxiliar();
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [estadoSessao, router, pathname]);
  // T-0209 (ADR 0078 D4): quem já estava dentro continua; só a chave antiga do código da empresa sai do navegador
  useEffect(() => esquecerCodigoDaEmpresa(), []);
  // T-0211: o Entrar deixa o e-mail preenchido quando a sessão acaba por inatividade ou no teto (só na memória da aba)
  const emailDaSessao = session.user?.email;
  useEffect(() => lembrarEmailDaSessao(emailDaSessao), [emailDaSessao]);

  // menu: só o Core enquanto `/v1/me/modulos` carrega; o miolo (páginas, que decidem 404) espera os efetivos (D-B30)
  // ADR 0060: menu novo (Parâmetros, grupos de módulo, vitrine) ligado com a rota `/parametros`; `modulosContratados` só
  // quando a API manda (ausente: nada aparece desativado)
  const visao = useMemo(
    () => SHELL_WEB.montar({ perfil, modulosAtivos: modulos.data ?? ['core'], menuParametros: true, ...(contratados ? { modulosContratados: contratados } : {}) }),
    [perfil, modulos.data, contratados],
  );
  const secoes = useMemo(() => secoesParametros(visao), [visao]);
  // ADR 0060: endereço antigo que virou painel de Parâmetros (`/perfis` → `/parametros/acesso#core-perfis`), com os efetivos
  // já carregados e a query preservada; as rotas `/parametros/...` são da página Parâmetros (não vão ao SDK). T-0214: depois,
  // os endereços que viraram Empresa ou Parâmetros › Carteira, só com a tela nova no shell (`destinoDeEnderecoAntigo`)
  const existe = useMemo(() => existeNoShell(visao, secoes), [visao, secoes]);
  const hash = useSyncExternalStore(assinarHash, () => window.location.hash, () => '');
  const destinoAntigo = modulos.data ? destinoDeEnderecoAntigo(pathname, hash, visao, existe) : null;
  useEffect(() => {
    if (destinoAntigo) router.replace(destinoComBusca(destinoAntigo, window.location.search));
  }, [destinoAntigo, router]);
  const usuario = session.user;
  // D-PAR-04: os parâmetros do tenant (`useParametros` das páginas) saem da mesma consulta `qk.modulos` (RD-0700)
  const parametros = useParametrosDosModulos(perfil);
  // RD-0700 e RD-1325: a logo do PDF sai do cache de `/v1/me/modulos` (a mesma consulta do menu) e da logo, sem nova chamada
  const ambiente = useMemo(
    () =>
      criarAmbienteWeb(
        () => (usuario ? { id: usuario.id, nome: usuario.name, perfil: usuario.perfil } : null),
        async () => {
          const logo = perfil ? (await qc.fetchQuery(consultaMeusModulos(perfil))).logo : null;
          return logo ? qc.fetchQuery(consultaLogoDaEmpresa(logo.sha256)) : null;
        },
        parametros,
      ),
    [usuario, perfil, qc, parametros],
  );

  const sair = () => {
    void encerrarSessao();
    qc.clear();
    router.replace('/login');
  };

  // RN-CORE-33: perfil sem backoffice durante o uso (403 PERFIL_SEM_BKO): sai e mostra o motivo no Entrar
  useEffect(
    () =>
      aoPerfilSemBko(() => {
        guardarAvisoDoLogin(mensagemSemBko(perfil));
        void encerrarSessao();
        qc.clear();
        router.replace('/login');
      }),
    [perfil, qc, router],
  );

  // T-0176: 403 USUARIO_SEM_FILIAL numa página (o dos módulos efetivos o shell lê direto da consulta)
  const [semFilialNaPagina, setSemFilialNaPagina] = useState(false);
  useEffect(() => aoSemFilial(() => setSemFilialNaPagina(true)), []);
  // T-0176 (spec §5, 16e): filial salva = some a tela, os módulos efetivos são relidos e o BKO entra no Início, com o menu
  const filialSalva = useCallback(() => {
    setSemFilialNaPagina(false);
    qc.removeQueries({ queryKey: CHAVE_MINHA_FILIAL });
    void qc.resetQueries({ queryKey: qk.modulos });
    router.replace(INICIO_DO_BKO);
  }, [qc, router]);

  if (session.status === 'sem_conexao') return <SessaoSemConexao aviso={session.aviso} onTentar={() => void tentarRestaurarSessao()} />;
  if (session.status !== 'authenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground">
        <LoadingBlock label={estadoSessao === 'ir_ao_login' ? 'Indo para o login…' : 'Carregando…'} />
      </div>
    );
  }

  // API real: empresa do login (Core); demonstração: `GET /me` do mock-api
  const company = MODO_API === 'demo' ? (me.data?.tenant.name ?? '') : (session.user?.empresa ?? '');
  const fuso = MODO_API === 'demo' ? (me.data?.tenant.timezone ?? DEFAULT_TZ) : (session.user?.fuso ?? DEFAULT_TZ);
  const user = session.user;
  const grupos = montarGruposMenu({
    navegacao: visao.navegacao,
    mais: visao.extensoes<ItemMenu>('menu.itens').map((i) => i.payload),
    plataforma: entraEm('bko', perfil),
    parametros: secoes,
    existe,
  });
  const ativo = hrefAtivo(pathname, hrefsNavegaveis(grupos));
  const conteudo = estadoDoConteudo({
    erroMe: MODO_API === 'demo' && me.isError,
    perfilUsaWeb: entraEm('bko', perfil),
    modulos,
    semFilial: semFilialNaPagina || ehUsuarioSemFilial(modulos.error),
  });

  // T-0176 (spec §5): sem filial de cadastro, o BKO abre só a "Escolha a sua filial" (moldura do login, sem menu)
  if (conteudo === 'sem_filial') {
    return (
      <>
        <VigiaDeSessao porta={PORTA_DA_SESSAO_BKO} />
        <EscolherFilial onSalvo={filialSalva} onSair={sair} />
      </>
    );
  }

  // T-0229: caixa de perfil no canto superior direito igual ao ERP (Avatar + Nome + Papel, sem empresa; empresa acima do menu lateral)
  const menuUsuario = user ? (
    <MenuUsuario
      identidade={identidadeDoBko(user, company || null)}
      onSair={sair}
      trocarSenha={trocaDeSenhaDoBko(user)}
      onAbrirPerfil={() => router.push(ROTA_MEU_PERFIL)}
      fotoUrl={fotoPerfilUrl}
      soPerfil
      className="shrink-0"
    />
  ) : null;

  const fonte: FonteDaCasca = {
    grupos,
    ativo: pathname === INICIO_DO_BKO ? INICIO_DO_BKO : ativo,
    trilha: trilhaDoMenu(grupos, ativo, pathname),
    inicio: INICIO_DO_BKO,
    empresa: company,
    codigoEmpresa: meuPerfil.data?.empresa.codigo ?? null,
    logoCliente,
    fuso,
    sino: user ? <SinoBko fuso={fuso} /> : null,
    menuUsuario,
  };
  return (
    <>
      <VigiaDeSessao porta={PORTA_DA_SESSAO_BKO} />
      <CascaBko fonte={fonte}>
        {conteudo === 'erro_me' ? (
          <ErrorBlock message={errorMessage(me.error)} onRetry={() => void me.refetch()} />
        ) : conteudo === 'perfil_fora_do_bko' ? (
          <SemBko perfil={perfil} />
        ) : conteudo === 'erro_modulos' ? (
          <ErrorBlock message={errorMessage(modulos.error)} onRetry={() => void modulos.refetch()} />
        ) : conteudo === 'carregando_modulos' || destinoAntigo ? (
          <div data-testid="shell-carregando-modulos">
            <LoadingBlock label="Carregando…" />
          </div>
        ) : (
          <ShellProvider visao={visao as VisaoShell<unknown>} ambiente={ambiente}>
            {children}
          </ShellProvider>
        )}
      </CascaBko>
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
      const corpo = TrocarSenhaRequestSchema.parse({ email: u.email, senha_atual: p.senha_atual, senha_nova: p.senha_nova, app: 'web' });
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
