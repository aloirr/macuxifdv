'use client';

/**
 * Login do BKO (T-0003 F2; T-0094).
 * - API real (padrão): e-mail + senha (`POST /v1/auth/entrar` do Core com `app: 'web'`, contrato
 *   `LoginSenhaRequestSchema`/`SessaoWebRespostaSchema`; T-0117: modo cookie, o refresh fica no cookie httpOnly). RN-CORE-33: a API recusa o perfil que não usa o backoffice (403
 *   `PERFIL_FORA_DO_APP`, sem sessão) e a tela mostra a frase dela; a conferência do SDK (`mensagemPerfilForaDoApp`) fica como reserva
 *   para a API antiga. Mensagens: `lib/login.ts` e `lib/ciclo-senha.ts`.
 * - T-0209 (ADR 0078, RN-CORE-32): a empresa vem do usuário; nenhuma etapa pede o código dela e a chave antiga do navegador
 *   é apagada sem derrubar a sessão. A empresa suspensa (só com a senha certa) aparece em atenção; o resto, em perigo.
 * - T-0204: rodapé legal (`RodapeLegal` do kit) no pé do Entrar, só nessa etapa; T-0220: com os links de `/termos` e `/privacidade`.
 * - T-0094 (spec docs/design/ciclo-de-senha.md §1 a §3): 403 `SENHA_A_TROCAR` abre "Crie sua senha" sem texto (nada abre antes:
 *   a sessão só nasce na resposta da troca); a senha digitada fica só no estado desta tela (nunca em storage, URL ou log) e some
 *   ao voltar ou entrar. Link "Esqueci a senha" abaixo do Entrar. 410 `SENHA_TEMPORARIA_VENCIDA` com o texto do §1. Aviso de volta
 *   (ex.: 403 `PERFIL_SEM_BKO` durante o uso) em `info`, uma vez.
 * - T-0211 (ADR 0079; spec docs/design/v1044-sessao-inatividade.md §3): sessão encerrada por inatividade ou no teto volta aqui
 *   com o texto do SDK em atenção (`Notice tone="warning"`), uma vez (não volta no F5); o e-mail de quem estava na sessão fica
 *   preenchido e o foco vai para a Senha.
 * - Demonstração (`NEXT_PUBLIC_API_MODO=demo`, mock-api da Fase M): escolher um usuário fictício sem senha; o papel
 *   em inglês vira o perfil do doc 03 (`perfilDaFaseM`) e só aparecem os perfis que entram no BKO pelo motor de permissões do
 *   SDK (`entraEm`; RN-CORE-33: supervisor fora).
 * testIDs do login real: login.tela, login.email, login.senha, login.senha.olho, login.entrar, login.erro, login.aviso, login.esqueci.
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  codigoDoErro,
  detalhesDaTroca,
  EntrarRequestSchema,
  TEXTOS_CRIE_SENHA,
  TEXTOS_LOGIN_SENHA,
  tomDoErroDoLogin,
  TrocarSenhaRequestSchema,
  validarLogin,
  type CamposLogin,
  type DetalhesSenhaATrocar,
  type FakeUser,
  type LoginResponse,
  type EntrarResposta,
} from '@macuxi/core/contracts';
import { entraEm, mensagemDoFimDeSessao, mensagemPerfilForaDoApp, perfisDeFabricaQueEntram, type Perfil } from '@macuxi/platform-sdk';
import { api, apiFetch, descartarFimDaSessao, errorMessage, fimDaSessao, MODO_API } from '@macuxi/platform-sdk/web';
import { Button, CampoSenha, ErrorBlock, IconChevronRight, LoadingBlock, Notice, rotuloDoPerfil, useToast } from '@macuxi/ui/web';
import { RodapeLegalDasPaginas } from '@/components/legal/rodape-legal-paginas';
import { Campo } from '@/components/campo-acesso';
import { CrieSuaSenha, EsqueciSenha } from '@/components/ciclo-senha';
import { MarcaNaFaixa } from '@/components/marca-faixa';
import { CAMINHO_ESQUECI_SENHA, CAMINHO_ESQUECI_SENHA_CONSULTAR, consultarEsqueci, consumirAvisoDoLogin, pedirEsqueci } from '@/lib/ciclo-senha';
import { esquecerCodigoDaEmpresa, mensagemDoLogin } from '@/lib/login';
import { safeNext } from '@/lib/destino-login';
import { ROTA_PRIMEIRA_CONFIGURACAO } from '@/lib/portal';
import { MENSAGEM_SESSAO_TERMINOU, MODO_PORTAL_FALSO } from '@/lib/portal-api';
import { consumirAvisoPortal, consumirFimDoPortal, consumirRetornoPortal, guardarRetornoPortal, lerRetornoPortal } from '@/lib/portal-sessao';
import { lerModoServidorCliente } from '@/lib/setup-primeira-configuracao';
import { abrirSessaoDaEntrada, encerrarPortalAuxiliar, encerrarSessao, entradaAposTroca, lembrarEmailDaSessao, pedirEntrada, pedirTrocaDeSenhaUnificada, retirarEmailDaSessao, salvarSessao, usuarioDaFaseM } from '@/lib/session';

const DICA: Partial<Record<Perfil, string>> = {
  gerente: 'Aprova pedidos fora da alçada, acompanha a equipe e fecha o mês.',
  analista: 'Edita o plano de RV, as metas e as alçadas de desconto.',
  assistente: 'Trata pedidos e pendências; acompanha os faróis.',
  admin: 'Usuários, módulos, filiais e integração com o ERP.',
};

/** Perfis que entram no BKO (motor do SDK), do de linha de frente ao admin. */
const ORDEM = perfisDeFabricaQueEntram('bko');

export { safeNext };

export function LoginScreen() {
  return MODO_API === 'demo' ? <LoginDemo /> : <LoginReal />;
}

/** Id do campo de senha (o `CampoSenha` do kit liga o rótulo e o erro por ele). */
const ID_SENHA = 'login-senha';

/** A troca pendente: só na memória desta tela (estado do React). A senha usada no login nunca vai a storage. */
interface TrocaPendente {
  email: string;
  senha: string;
  motivo: DetalhesSenhaATrocar['motivo'];
}

/** Erro mostrado no topo do Entrar: perigo (credenciais) ou atenção (empresa suspensa). */
interface ErroDoEntrar {
  texto: string;
  tom: 'danger' | 'warning';
}

/** Aviso de volta ao Entrar: destaque (ex.: perfil sem backoffice) ou atenção (fim da sessão por inatividade ou teto, T-0211). */
interface AvisoDoEntrar {
  texto: string;
  tom: 'destaque' | 'warning';
}

/** Login real: e-mail + senha (a empresa vem do usuário); "Crie sua senha" e "Esqueci a senha" na mesma moldura. */
function LoginReal() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const [campos, setCampos] = useState<CamposLogin>({ email: '', senha: '' });
  const [erros, setErros] = useState<Partial<Record<keyof CamposLogin, string>>>({});
  const [erro, setErro] = useState<ErroDoEntrar | null>(null);
  const [aviso, setAviso] = useState<AvisoDoEntrar | null>(null);
  const [entrando, setEntrando] = useState(false);
  const [etapa, setEtapa] = useState<'entrar' | 'esqueci'>('entrar');
  const [troca, setTroca] = useState<TrocaPendente | null>(null);
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const emailRef = useRef<HTMLInputElement | null>(null);
  // Defeito 7 (revisão geral 24/11): antes da hidratação, o que se digitava sumia ao hidratar e o "Entrar" fazia o envio nativo
  // do formulário (GET na própria página), e a tela voltava vazia e sem a mensagem de erro. Campos e botão só valem com o React no
  // ar (o Enter também, sem botão ativo).
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    setPronto(true);
    // T-0209 (ADR 0078 D4): a chave antiga do código da empresa sai; nada da sessão muda
    esquecerCodigoDaEmpresa();
    // T-0211: a sessão acabou por inatividade ou no teto; o motivo vale uma vez (não volta no F5)
    const fim = fimDaSessao();
    const fimPortal = consumirFimDoPortal();
    const retorno = lerRetornoPortal();
    if (fim || fimPortal) {
      if (fim) {
        descartarFimDaSessao();
        void encerrarPortalAuxiliar();
      }
      if (retorno) guardarRetornoPortal({ ...retorno, sessaoTerminou: false });
      setAviso({ texto: mensagemDoFimDeSessao((fim ?? fimPortal)!.codigo), tom: 'warning' });
      const email = retirarEmailDaSessao();
      if (email) {
        setCampos((c) => ({ ...c, email }));
        document.getElementById(ID_SENHA)?.focus();
      }
      return;
    }
    // motivo de ter voltado ao Entrar (ex.: 403 PERFIL_SEM_BKO durante o uso), uma vez
    const avisoBko = consumirAvisoDoLogin();
    const avisoPortal = consumirAvisoPortal();
    const a = avisoBko ?? avisoPortal ?? (retorno?.sessaoTerminou ? MENSAGEM_SESSAO_TERMINOU : null);
    emailRef.current?.focus();
    if (a) setAviso({ texto: a, tom: 'destaque' });
  }, []);

  useEffect(() => {
    if (MODO_PORTAL_FALSO || process.env.NODE_ENV === 'test') return;
    let ativo = true;
    void lerModoServidorCliente().then((modo) => {
      if (!ativo) return;
      if (modo === 'primeira_configuracao') {
        router.replace(ROTA_PRIMEIRA_CONFIGURACAO);
      } else if (modo === 'manutencao_banco') {
        setAviso({
          texto: 'Banco de dados temporariamente indisponível. O serviço encontra-se em manutenção.',
          tom: 'warning',
        });
      }
    });
    return () => {
      ativo = false;
    };
  }, [router]);

  const mudar = (campo: keyof CamposLogin) => (e: { target: { value: string } }) => setCampos((c) => ({ ...c, [campo]: e.target.value }));

  /** Sessão aberta (login ou troca): o acesso, pela sessão do SDK; a renovação, no cookie httpOnly. */
  const abrirSessao = (entrada: EntrarResposta) => {
    abrirSessaoDaEntrada(entrada);
    lembrarEmailDaSessao(campos.email);
    qc.clear();
    const retorno = consumirRetornoPortal();
    router.replace(safeNext(params.get('next') ?? retorno?.caminho ?? null, entrada.destino));
  };

  const entrar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (entrando) return;
    const e = validarLogin(campos);
    setErros(e);
    setErro(null);
    setAviso(null);
    if (Object.keys(e).length > 0) {
      // foco no primeiro campo com erro (Y10)
      if (e.email) emailRef.current?.focus();
      else if (e.senha) document.getElementById(ID_SENHA)?.focus();
      return;
    }
    setEntrando(true);
    const senha = campos.senha;
    try {
      const corpo = EntrarRequestSchema.parse({ email: campos.email.trim(), senha, app: 'web' });
      const entrada = await pedirEntrada(corpo);
      if (entrada.destino === 'bko' && !entraEm('bko', entrada.sessao.usuario.perfil)) {
        const fora = mensagemPerfilForaDoApp(entrada.sessao.usuario.perfil, 'web') ?? TEXTOS_LOGIN_SENHA.semBko;
        // reserva para a API sem a conferência do `app`: encerra a sessão que acabou de nascer (revoga e apaga o cookie)
        await encerrarSessao();
        setErro({ texto: fora, tom: 'danger' });
        setCampos((c) => ({ ...c, senha: '' }));
        return;
      }
      setCampos((c) => ({ ...c, senha: '' }));
      abrirSessao(entrada);
    } catch (x) {
      setCampos((c) => ({ ...c, senha: '' }));
      const d = detalhesDaTroca(x);
      // senha certa e temporária: vai direto à "Crie sua senha", sem texto
      if (d) setTroca({ email: campos.email.trim(), senha, motivo: d.motivo });
      else setErro({ texto: mensagemDoLogin(x), tom: tomDoErroDoLogin(codigoDoErro(x)) });
    } finally {
      setEntrando(false);
    }
  };

  const salvarSenhaNova = async (senhaNova: string) => {
    if (!troca) return;
    const corpo = TrocarSenhaRequestSchema.parse({ email: troca.email, senha_atual: troca.senha, senha_nova: senhaNova, app: 'web' });
    const sessao = await pedirTrocaDeSenhaUnificada(corpo);
    setTroca(null);
    toast('success', TEXTOS_CRIE_SENHA.criada);
    try {
      abrirSessao(await entradaAposTroca(sessao, senhaNova));
    } catch (x) {
      setErro({ texto: mensagemDoLogin(x), tom: tomDoErroDoLogin(codigoDoErro(x)) });
    }
  };

  const voltarDaTroca = (mensagem?: string) => {
    // a senha usada some da memória; o e-mail continua no login
    setTroca(null);
    setErro(mensagem ? { texto: mensagem, tom: 'danger' } : null);
  };

  const consultarSenhaTemporaria = (c: { email: string }) =>
    consultarEsqueci(c, async (corpo) => api<unknown>(CAMINHO_ESQUECI_SENHA_CONSULTAR, { method: 'POST', body: corpo, semToken: true }));

  const pedirSenhaTemporaria = (c: { email: string; email_recuperacao?: string; data_nascimento?: string }) =>
    pedirEsqueci(c, async (corpo) => {
      await apiFetch(CAMINHO_ESQUECI_SENHA, { method: 'POST', body: corpo, semToken: true });
    });

  if (troca) {
    return (
      <Moldura>
        <CrieSuaSenha email={troca.email} motivo={troca.motivo} onSalvar={salvarSenhaNova} onVoltarAoLogin={voltarDaTroca} />
      </Moldura>
    );
  }

  if (etapa === 'esqueci') {
    return (
      <Moldura rodapeLegal>
        <EsqueciSenha
          noCartaoDeLogin
          email={campos.email}
          onConsultar={consultarSenhaTemporaria}
          onPedir={pedirSenhaTemporaria}
          onVoltarAoLogin={(c) => {
            setCampos((x) => ({ ...x, email: c.email, senha: '' }));
            setErro(null);
            setEtapa('entrar');
            requestAnimationFrame(() => document.getElementById('login-recuperar')?.focus());
          }}
        />
      </Moldura>
    );
  }

  return (
    <Moldura rodapeLegal>
      <form data-testid="login.tela" onSubmit={(e) => void entrar(e)} noValidate className="flex flex-col gap-5">
        <h1 className="m-0 text-[24px] font-bold">Acesse sua conta</h1>
        {aviso && !erro && (
          <div data-testid="login.aviso">
            <Notice tone={aviso.tom}>{aviso.texto}</Notice>
          </div>
        )}
        {erro && (
          <div data-testid="login.erro">
            <Notice tone={erro.tom}>{erro.texto}</Notice>
          </div>
        )}
        <Campo
          rotulo="E-mail"
          testId="login.email"
          name="email"
          ref={emailRef}
          type="email"
          autoComplete="username"
          value={campos.email}
          onChange={mudar('email')}
          erro={erros.email}
          readOnly={!pronto}
        />
        <CampoSenha
          id={ID_SENHA}
          rotulo="Senha"
          testId="login.senha"
          name="senha"
          visivel={senhaVisivel}
          onAlternar={() => setSenhaVisivel((v) => !v)}
          value={campos.senha}
          onChange={mudar('senha')}
          erro={erros.senha}
          readOnly={!pronto}
        />
        <div className="acoes-do-login">
          <Button data-testid="login.entrar" type="submit" variant="primary" disabled={entrando || !pronto}>
            {entrando ? 'Entrando…' : 'Entrar'}
          </Button>
          <Button
            id="login-recuperar"
            data-testid="login.esqueci"
            variant="link"
            className="acao-de-voltar"
            onClick={() => {
              setErro(null);
              setAviso(null);
              setCampos((c) => ({ ...c, senha: '' }));
              setEtapa('esqueci');
            }}
          >
            {TEXTOS_LOGIN_SENHA.esqueci}
          </Button>
        </div>
      </form>
    </Moldura>
  );
}

/**
 * Moldura do login (marca + coluna estreita), igual nas três etapas e na "Escolha a sua filial" (T-0176, spec §5).
 * O cartão de acesso e seu rodapé legal permanecem nas etapas de entrada e recuperação.
 */
export function Moldura({ children, rodapeLegal = false, area }: { children: ReactNode; rodapeLegal?: boolean; area?: string }) {
  if (rodapeLegal) {
    return (
      <div className="acesso-publico flex min-h-screen flex-col bg-ground">
        <main className="flex flex-1 items-start justify-center px-4 py-[8vh]">
          <div className="cartao-de-acesso">
            <header><MarcaNaFaixa naBarra /></header>
            <div className="miolo-de-acesso">{children}</div>
          </div>
        </main>
        <RodapeLegalDasPaginas />
      </div>
    );
  }
  return (
    <div className="flex min-h-screen flex-col bg-ground">
      <div className="flex flex-1 flex-col items-center px-4 pt-10 pb-10 sm:pt-16 sm:pb-16">
        <div className="flex w-full max-w-[400px] flex-col gap-5">
          <MarcaNaFaixa area={area} />
          {children}
        </div>
      </div>
    </div>
  );
}

/** Demonstração (mock-api da Fase M): escolher um usuário fictício, sem senha. */
function LoginDemo() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const users = useQuery({ queryKey: ['auth-users'], queryFn: () => api<{ items: FakeUser[] }>('/auth/users').then((r) => r.items) });
  const login = useMutation({
    mutationFn: (userId: string) => api<LoginResponse>('/auth/login', { method: 'POST', body: { user_id: userId } }),
    onSuccess: (res) => {
      qc.clear();
      salvarSessao(res.access_token, res.user);
      router.replace(safeNext(params.get('next')));
    },
  });

  const todos = (users.data ?? []).map(usuarioDaFaseM);
  const bko = todos
    .filter((u): u is typeof u & { perfil: Perfil } => !!u.perfil && ORDEM.includes(u.perfil))
    .sort((a, b) => ORDEM.indexOf(a.perfil) - ORDEM.indexOf(b.perfil));
  const doCampo = todos.length - bko.length;

  return (
    <div className="flex min-h-screen flex-col items-center bg-ground px-4 py-10 sm:py-16">
      <div className="flex w-full max-w-[1060px] flex-col gap-6">
        <MarcaNaFaixa area="Backoffice" />
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[24px] font-bold">Escolha um perfil para entrar</h1>
          <span className="text-[13px] text-ink-2">Ambiente de demonstração: sem senha e com dados fictícios. Cada perfil vê o que pode fazer.</span>
        </div>

        {users.isPending && <LoadingBlock label="Buscando perfis…" />}
        {users.isError && <ErrorBlock message={errorMessage(users.error)} onRetry={() => void users.refetch()} />}
        {login.isError && <ErrorBlock message={errorMessage(login.error)} />}

        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
          {bko.map((u) => {
            const busy = login.isPending && pickedId === u.id;
            return (
              <button
                key={u.id}
                type="button"
                data-testid={`login-${u.perfil}-${u.id}`}
                disabled={login.isPending}
                onClick={() => {
                  setPickedId(u.id);
                  login.mutate(u.id);
                }}
                className="group flex min-h-[132px] flex-col gap-1.5 rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-70"
              >
                <span className="text-[12px] font-semibold tracking-[0.06em] text-accent-ink uppercase">{rotuloDoPerfil(u.perfil)}</span>
                <span className="flex items-center justify-between gap-2 text-[17px] font-bold">
                  {u.name}
                  <IconChevronRight size={18} className="text-ink-2 transition-transform group-hover:translate-x-0.5" />
                </span>
                <span className="text-[13px] text-ink-2">{DICA[u.perfil]}</span>
                <span className="mt-auto text-[12px] text-ink-2">{busy ? 'Entrando…' : u.email}</span>
              </button>
            );
          })}
        </div>
        {doCampo > 0 && <span className="text-[12px] text-ink-2">Os {doCampo} usuários de campo e de supervisão usam os apps Macuxi Campo e Macuxi Gestão, não o backoffice.</span>}
      </div>
    </div>
  );
}
