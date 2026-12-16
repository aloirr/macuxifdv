'use client';

/**
 * Entrada do portal (T-0093; ADR 0031; spec docs/design/portal-entrar.md §1 e §4): só e-mail e senha → `POST
 * /v1/plataforma/auth/login` → `SessaoPortal`. Time da Macuxi → Empresas (ou a página de onde a guarda mandou); admin do cliente
 * → direto na empresa dele (T-0209, ADR 0078: o e-mail pertence a uma empresa só; a escolha da empresa fica para o time da
 * Macuxi, que administra todas). Sem primeiro acesso, convite nem código de 6 dígitos. T-0204: rodapé legal no pé (só no Entrar).
 * T-0209: link "Esqueci a senha" → o mesmo `EsqueciSenha` do BKO (só o e-mail, resposta sempre igual), na mesma moldura.
 * T-0094: admin com a senha ainda temporária recebe 403 `SENHA_A_TROCAR` e a frase manda criar a senha no backoffice.
 * T-0211 (ADR 0079; spec docs/design/v1044-sessao-inatividade.md §3): sessão encerrada por inatividade ou no teto volta aqui com
 * o texto do SDK em atenção (`Notice tone="warning"`), uma vez (não volta no F5); o e-mail da última entrada desta aba (só na
 * memória, nunca em storage) fica preenchido e o foco vai para a Senha.
 * A senha nunca vai ao `sessionStorage` nem a log; é limpa depois de cada tentativa. testIDs: entrar.*.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CODIGOS_PORTAL,
  detalhesDaTroca,
  MENSAGEM_CREDENCIAIS,
  mensagemBloqueioPorTentativas,
  mensagemMuitasTentativas,
  TEXTOS_LOGIN_SENHA,
  TrocarSenhaPlataformaRespostaSchema,
  TrocarSenhaRequestSchema,
  type DetalhesSenhaATrocar,
} from '@macuxi/core/contracts';
import { SessaoPortalSchema } from '@macuxi/platform-sdk';
import { ApiRequestError } from '@macuxi/platform-sdk/web';
import { Button, CampoSenha, Notice } from '@macuxi/ui/web';

import { consultarEsqueci, pedirEsqueci } from '@/lib/ciclo-senha';
import { ROTA_PRIMEIRA_CONFIGURACAO } from '@/lib/portal';
import { chamarPortal, ErroPortal, MENSAGEM_PORTAL_SEM_SEGREDOS, MENSAGEM_SEM_CONEXAO, MENSAGEM_SESSAO_TERMINOU, mensagemDoErro, MODO_PORTAL_FALSO } from '@/lib/portal-api';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { lerModoServidorCliente } from '@/lib/setup-primeira-configuracao';
import {
  apagarRetornoPortal,
  CAMINHO_ESCOLHER_EMPRESA,
  consumirAvisoPortal,
  consumirFimDoPortal,
  destinoDaSessao,
  destinoDepoisDoLogin,
  estadoDaSessao,
  guardarRetornoPortal,
  lerRetornoPortal,
  lerSessaoPortal,
  salvarSessaoPortal,
} from '@/lib/portal-sessao';
import { Campo } from '@/components/campo-acesso';
import { CrieSuaSenha, EsqueciSenha } from '@/components/ciclo-senha';

import { MolduraEstreita } from './base';

/** Textos da entrada (spec portal-entrar §1 e §4; portal-config-enxuto §1): sem variação. */
export const TEXTOS_ENTRAR = Object.freeze({
  titulo: 'Entrar',
  vazio: 'Informe o e-mail e a senha.',
  credenciais: MENSAGEM_CREDENCIAIS,
  /** T-0094 (RN-CORE-34; spec ciclo-de-senha §7): a senha conferiu, mas ainda é a temporária; a troca é no backoffice. */
  senhaATrocar: 'Crie a sua senha no backoffice antes de entrar aqui.',
});

/**
 * Frase da entrada pelo erro da API. O 401 é o mesmo para e-mail inexistente, senha errada e conta sem empresa (sem revelar se o
 * e-mail existe); a tela mostra sempre a frase da spec, não a da API.
 */
export function mensagemDoLoginPortal(x: unknown): string {
  if (x instanceof ErroPortal) {
    if (x.status === 401) return TEXTOS_ENTRAR.credenciais;
    if (x.codigo === CODIGOS_PORTAL.senhaATrocar) return TEXTOS_ENTRAR.senhaATrocar;
    // RN-CORE-01: textos do contrato do Core; sem `minutos_restantes`, os 15 min da regra; o 429 traz a espera real
    if (x.status === 423 || x.codigo === CODIGOS_PORTAL.bloqueado) return mensagemBloqueioPorTentativas(x.detalhes?.minutos_restantes);
    if (x.status === 429) return mensagemMuitasTentativas(x.detalhes?.retry_after_s);
    if (x.status === 503) return MENSAGEM_PORTAL_SEM_SEGREDOS;
    if (x.status === 0 && x.codigo === 'sem_conexao') return MENSAGEM_SEM_CONEXAO;
  }
  return mensagemDoErro(x);
}

const consultarSenhaTemporaria = (c: { email: string }) =>
  consultarEsqueci(c, async (corpo) => {
    try {
      return await chamarPortal(ROTAS_PORTAL.esqueciSenhaConsultar, { metodo: 'POST', corpo });
    } catch (x) {
      throw x instanceof ErroPortal ? new ApiRequestError(x.status, x.codigo, x.message, x.detalhes) : x;
    }
  });

/** `POST /auth/senha/esqueci` pelo portal; o erro do portal vira o `ApiRequestError` que o `mensagemDoEsqueci` do BKO lê. */
const pedirSenhaTemporaria = (c: { email: string; email_recuperacao?: string; data_nascimento?: string }): Promise<void> =>
  pedirEsqueci(c, async (corpo) => {
    try {
      await chamarPortal(ROTAS_PORTAL.esqueciSenha, { metodo: 'POST', corpo });
    } catch (x) {
      throw x instanceof ErroPortal ? new ApiRequestError(x.status, x.codigo, x.message, x.detalhes) : x;
    }
  });

/** Id do campo de senha (o foco vai para ele quando o e-mail já vem preenchido). */
const ID_SENHA = 'entrar-senha';

/** E-mail da última entrada nesta aba, só na memória (some no F5): preenche o Entrar depois do fim da sessão (T-0211). */
let emailDaUltimaEntrada: string | null = null;

/** Aviso do topo: destaque (empresa indisponível, sessão terminou) ou atenção (fim por inatividade ou teto, T-0211). */
interface AvisoDoEntrar {
  texto: string;
  tom: 'destaque' | 'warning';
}

interface TrocaPendentePortal {
  email: string;
  senha: string;
  motivo: DetalhesSenhaATrocar['motivo'];
}

export function TelaEntrar() {
  const router = useRouter();
  const [etapa, setEtapa] = useState<'entrar' | 'esqueci'>('entrar');
  const [troca, setTroca] = useState<TrocaPendentePortal | null>(null);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<AvisoDoEntrar | null>(null);
  const [enviando, setEnviando] = useState(false);
  // página de onde a guarda mandou para cá (volta para ela depois do login, com o #aba; R-20261106-023316 🟡 10)
  const [retorno, setRetorno] = useState<string | null>(null);

  useEffect(() => {
    const s = lerSessaoPortal();
    const e = estadoDaSessao(s, Date.now());
    if (s && (e === 'valida' || e === 'renovar')) {
      apagarRetornoPortal();
      router.replace(destinoDaSessao(s));
      return;
    }
    const r = lerRetornoPortal();
    if (r?.caminho) setRetorno(r.caminho);
    // T-0211: fim por inatividade ou teto, uma vez; no F5 a tela abre sem aviso (a volta à página de origem continua)
    const fim = consumirFimDoPortal();
    if (fim) {
      if (r) guardarRetornoPortal({ caminho: r.caminho, sessaoTerminou: false });
      setAviso({ texto: fim.mensagem, tom: 'warning' });
      if (emailDaUltimaEntrada) {
        setEmail(emailDaUltimaEntrada);
        document.getElementById(ID_SENHA)?.focus();
      }
      return;
    }
    // aviso de empresa indisponível (403 com 1 empresa só: a sessão acabou)
    const a = consumirAvisoPortal();
    if (a) setAviso({ texto: a, tom: 'destaque' });
    // lê sem apagar: um F5 aqui mantém a página de origem e o aviso; apaga só depois do login (R-20261107-093612 🟢 4)
    else if (r?.sessaoTerminou) setAviso({ texto: MENSAGEM_SESSAO_TERMINOU, tom: 'destaque' });
  }, [router]);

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

  const concluirEntradaPortal = (s: ReturnType<typeof SessaoPortalSchema.parse>, emailUsado: string) => {
    salvarSessaoPortal(s);
    emailDaUltimaEntrada = emailUsado;
    const destino = destinoDepoisDoLogin(s, retorno);
    // com 2+ empresas a página de origem fica guardada para depois da escolha
    if (destino !== CAMINHO_ESCOLHER_EMPRESA) apagarRetornoPortal();
    setAviso(null);
    router.replace(destino);
  };

  const entrar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    setErro(null);
    if (!email.trim() || !senha) return setErro(TEXTOS_ENTRAR.vazio);
    setEnviando(true);
    const senhaDigitada = senha;
    const emailDigitado = email.trim();
    try {
      const s = await chamarPortal(ROTAS_PORTAL.login, { metodo: 'POST', corpo: { email: emailDigitado, senha: senhaDigitada }, schema: SessaoPortalSchema });
      concluirEntradaPortal(s, emailDigitado);
    } catch (x) {
      const erroApi = x instanceof ErroPortal ? new ApiRequestError(x.status, x.codigo, x.message, x.detalhes) : x;
      const d = detalhesDaTroca(erroApi);
      if (d?.destino === 'plataforma') {
        setTroca({ email: d.email ?? emailDigitado, senha: senhaDigitada, motivo: d.motivo });
      } else {
        setErro(mensagemDoLoginPortal(x));
      }
    } finally {
      setSenha('');
      setEnviando(false);
    }
  };

  const salvarSenhaTemporariaPortal = async (senhaNova: string) => {
    if (!troca) return;
    const corpo = TrocarSenhaRequestSchema.parse({ email: troca.email, senha_atual: troca.senha, senha_nova: senhaNova, app: 'web' });
    try {
      const res = await chamarPortal(ROTAS_PORTAL.trocarSenhaTemporaria, {
        metodo: 'POST',
        corpo,
        schema: TrocarSenhaPlataformaRespostaSchema,
      });
      setTroca(null);
      concluirEntradaPortal(res.sessao, troca.email);
    } catch (x) {
      throw x instanceof ErroPortal ? new ApiRequestError(x.status, x.codigo, x.message, x.detalhes) : x;
    }
  };

  if (troca) {
    return (
      <MolduraEstreita testId="entrar.tela" comBarraDeAcoes>
        <CrieSuaSenha
          larguraConteudo="max-w-[440px]"
          reservaNoConteudo={false}
          email={troca.email}
          motivo={troca.motivo}
          onSalvar={salvarSenhaTemporariaPortal}
          onVoltarAoLogin={(mensagem) => {
            setTroca(null);
            setErro(mensagem ?? null);
          }}
        />
      </MolduraEstreita>
    );
  }

  if (etapa === 'esqueci') {
    return (
      <MolduraEstreita testId="entrar.tela" comBarraDeAcoes>
        <EsqueciSenha
          larguraConteudo="max-w-[440px]"
          reservaNoConteudo={false}
          email={email}
          onConsultar={consultarSenhaTemporaria}
          onPedir={pedirSenhaTemporaria}
          onVoltarAoLogin={(c) => {
            setEmail(c.email);
            setErro(null);
            setEtapa('entrar');
          }}
        />
      </MolduraEstreita>
    );
  }

  return (
    <MolduraEstreita testId="entrar.tela" rodapeLegal>
      <form onSubmit={(e) => void entrar(e)} noValidate className="flex flex-col gap-4">
        {/* sem subtítulo: a Marca, logo acima do cartão, já diz "Portal de implantação · Macuxi FDV" (R-20261107-174216 🟡 1) */}
        <h1 className="m-0 text-[24px] font-bold">{TEXTOS_ENTRAR.titulo}</h1>
        {aviso && (
          <div data-testid="entrar.aviso">
            <Notice tone={aviso.tom}>{aviso.texto}</Notice>
          </div>
        )}
        {erro && (
          <div data-testid="entrar.erro">
            <Notice tone="danger">{erro}</Notice>
          </div>
        )}
        <Campo rotulo="E-mail" testId="entrar.email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <CampoSenha id={ID_SENHA} rotulo="Senha" testId="entrar.senha" visivel={senhaVisivel} onAlternar={() => setSenhaVisivel((v) => !v)} value={senha} onChange={(e) => setSenha(e.target.value)} />
        <div className="flex flex-col gap-1">
          <Button data-testid="entrar.entrar" type="submit" variant="primary" disabled={enviando}>
            {enviando ? 'Entrando…' : 'Entrar'}
          </Button>
          <Button
            data-testid="entrar.esqueci"
            variant="link"
            className="min-h-[44px] self-start text-[15px]"
            onClick={() => {
              setErro(null);
              setAviso(null);
              setSenha('');
              setEtapa('esqueci');
            }}
          >
            {TEXTOS_LOGIN_SENHA.esqueci}
          </Button>
        </div>
      </form>
    </MolduraEstreita>
  );
}
