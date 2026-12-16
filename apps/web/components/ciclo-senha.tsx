'use client';

/**
 * Telas do ciclo de senha do BKO, na moldura do login (T-0094; RN-CORE-32/34; spec docs/design/ciclo-de-senha.md §2 e §3).
 * - `CrieSuaSenha`: troca obrigatória depois do 403 `SENHA_A_TROCAR`. Recebe do login o e-mail e o motivo (T-0209: sem a empresa);
 *   a senha usada no login NÃO entra aqui: quem chama a API é o login (`onSalvar(senhaNova)`), que a guarda só na memória.
 *   Nada abre antes: a sessão só existe depois da resposta do `POST /auth/senha/trocar`.
 * - `EsqueciSenha`: pede a senha temporária; a confirmação é sempre a mesma (`info`), exista ou não o cadastro.
 * Textos e regras puras da fonte única do Core (`@macuxi/core/contracts`, RD-0019); o mapa de erro do BKO em `lib/ciclo-senha.ts`.
 * Regra 12 (30/11/2026, docs/design/v1044-entrada-sem-empresa.md §6): os botões ficam na `BarraDeAcoes` fixa no pé da janela,
 * dentro do `<form>` (o Enter envia), principal à esquerda; o miolo da barra segue a coluna da moldura (BKO 400, portal 440)
 * e o conteúdo reserva o espaço dela (`RESERVA_DA_BARRA_WEB`).
 * testIDs: crie-senha.*, esqueci.*, barra-de-acoes.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  aplicarMascaraDataBr,
  dataBrParaIso,
  ehEmailValido,
  faltasNaSenha,
  mensagemDaSenha,
  repeticaoDaSenha,
  SENHA_MIN_CARACTERES,
  subtituloDaTroca,
  TEXTOS_CRIE_SENHA,
  TEXTOS_ESQUECI,
  trocaProntaParaEnviar,
  validarEsqueci,
  type ConsultarEsqueciSenhaResposta,
  type DetalhesSenhaATrocar,
} from '@macuxi/core/contracts';
import {
  BarraDeAcoes,
  CAMPO_REPITA_A_SENHA,
  CAMPO_SENHA_NOVA,
  CampoSenha,
  cx,
  Notice,
  RegrasDaSenha,
  RESERVA_DA_BARRA_WEB,
} from '@macuxi/ui/web';

import { Campo } from '@/components/campo-acesso';
import { mensagemDoEsqueci, resultadoDoErroDaTroca } from '@/lib/ciclo-senha';

/** Id do campo "Senha nova" (foco depois de limpar). */
const ID_SENHA_NOVA = 'crie-senha-nova';

/** Largura da coluna da moldura onde a tela entra: BKO 400 px, portal 440 px (o miolo da barra alinha com os campos). */
export type LarguraDaColuna = 'max-w-[400px]' | 'max-w-[440px]';
const COLUNA_DO_BKO: LarguraDaColuna = 'max-w-[400px]';

/** O navegador acha que está sem internet? (o aviso não trava o botão: se a detecção errar, a pessoa não fica presa). */
function useSemInternet(): boolean {
  const [sem, setSem] = useState(false);
  useEffect(() => {
    const atualizar = () => setSem(typeof navigator !== 'undefined' && navigator.onLine === false);
    atualizar();
    window.addEventListener('online', atualizar);
    window.addEventListener('offline', atualizar);
    return () => {
      window.removeEventListener('online', atualizar);
      window.removeEventListener('offline', atualizar);
    };
  }, []);
  return sem;
}

export interface PropsCrieSuaSenha {
  email: string;
  motivo: DetalhesSenhaATrocar['motivo'];
  /** Chama `POST /auth/senha/trocar` com a senha guardada pelo login; lança o erro da API (a tela decide pela tabela do §2). */
  onSalvar: (senhaNova: string) => Promise<void>;
  /** Volta ao login, com o texto a mostrar lá (ou nenhum). A senha usada some da memória. */
  onVoltarAoLogin: (mensagem?: string) => void;
  /** Coluna da moldura (padrão: a do BKO; o portal passa `max-w-[440px]`). */
  larguraConteudo?: LarguraDaColuna;
  /** Reserva o espaço da barra no próprio conteúdo (padrão `true`; portal passa `false` pois a moldura já reserva). */
  reservaNoConteudo?: boolean;
}

export function CrieSuaSenha({
  email,
  motivo,
  onSalvar,
  onVoltarAoLogin,
  larguraConteudo = COLUNA_DO_BKO,
  reservaNoConteudo = true,
}: PropsCrieSuaSenha) {
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [destacar, setDestacar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const semInternet = useSemInternet();

  const salvar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (salvando) return;
    setErro(null);
    // antes de enviar, na tela: falta na regra ou senhas diferentes = lista em vermelho, nada vai à API
    if (!trocaProntaParaEnviar(nova, repetida)) {
      setDestacar(true);
      return;
    }
    setSalvando(true);
    try {
      await onSalvar(nova);
    } catch (x) {
      const r = resultadoDoErroDaTroca(x, nova);
      if (r.acao === 'voltar_ao_login') return onVoltarAoLogin(r.mensagem);
      setErro(r.mensagem);
      if (r.acao === 'destacar') setDestacar(true);
      if (r.acao === 'limpar') {
        setNova('');
        setRepetida('');
        setDestacar(false);
        document.getElementById(ID_SENHA_NOVA)?.focus();
      }
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form data-testid="crie-senha.tela" onSubmit={(e) => void salvar(e)} noValidate className={cx('flex flex-col gap-4', reservaNoConteudo && RESERVA_DA_BARRA_WEB)}>
      {semInternet && (
        <div data-testid="crie-senha.sem-internet">
          <Notice tone="warning">{TEXTOS_CRIE_SENHA.semInternet}</Notice>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[24px] font-bold">{TEXTOS_CRIE_SENHA.titulo}</h1>
        <span className="text-[13px] text-ink-2">{subtituloDaTroca(motivo)}</span>
        <span data-testid="crie-senha.quem" className="text-[13px] text-ink-2">
          {email}
        </span>
      </div>
      {erro && (
        <div data-testid="crie-senha.erro">
          <Notice tone="danger">{erro}</Notice>
        </div>
      )}
      {/* um olho só, no "Senha nova", mostra os dois campos (spec docs/design/campo-senha/spec.md §2) */}
      <CampoSenha
        id={ID_SENHA_NOVA}
        rotulo={CAMPO_SENHA_NOVA}
        testId="crie-senha.nova"
        finalidade="criacao"
        visivel={mostrar}
        onAlternar={() => setMostrar((m) => !m)}
        autoFocus
        value={nova}
        onChange={(e) => setNova(e.target.value)}
        descrito="senha-regras"
      />
      <CampoSenha
        id="crie-senha-repita"
        rotulo={CAMPO_REPITA_A_SENHA}
        testId="crie-senha.repita"
        finalidade="criacao"
        visivel={mostrar}
        value={repetida}
        onChange={(e) => setRepetida(e.target.value)}
        descrito="senha-regras-repeticao"
      />
      <RegrasDaSenha
        id="senha-regras"
        faltas={faltasNaSenha(nova)}
        minimo={SENHA_MIN_CARACTERES}
        resumo={mensagemDaSenha(faltasNaSenha(nova)) ?? undefined}
        repeticao={repeticaoDaSenha(nova, repetida)}
        destacar={destacar}
        testId="crie-senha.regras"
      />
      <BarraDeAcoes
        larguraConteudo={larguraConteudo}
        acoes={[
          {
            id: 'salvar',
            rotulo: salvando ? TEXTOS_CRIE_SENHA.salvando : TEXTOS_CRIE_SENHA.salvar,
            papel: 'principal',
            tipo: 'submit',
            desabilitada: salvando,
            testId: 'crie-senha.salvar',
          },
          { id: 'voltar', rotulo: TEXTOS_CRIE_SENHA.voltar, papel: 'secundaria', aoAcionar: () => onVoltarAoLogin(), testId: 'crie-senha.voltar' },
        ]}
      />
    </form>
  );
}

export interface PropsEsqueciSenha {
  /** Agrupa as ações dentro do cartão do login único. */
  noCartaoDeLogin?: boolean;
  email: string;
  /** Passo 1 (0149): consulta `POST /auth/senha/esqueci/consultar`. Quando omitido, envia direto (modo legado dos testes). */
  onConsultar?: (c: { email: string }) => Promise<ConsultarEsqueciSenhaResposta>;
  /** Chama `POST /auth/senha/esqueci` com e-mail e dados de recuperação; lança o erro da API ou de rede. */
  onPedir: (c: { email: string; email_recuperacao?: string; data_nascimento?: string }) => Promise<void>;
  /** Volta ao login com o e-mail preenchido. */
  onVoltarAoLogin: (c: { email: string }) => void;
  /** Coluna da moldura (padrão: a do BKO; o portal passa a dele). */
  larguraConteudo?: LarguraDaColuna;
  /**
   * A tela reserva o espaço da barra no próprio conteúdo (padrão, BKO sem cartão). O portal passa `false`: a tela fica num cartão
   * branco e quem reserva é a página (`MolduraEstreita` com `comBarraDeAcoes`), para o cartão não ganhar um vão vazio.
   */
  reservaNoConteudo?: boolean;
}

type EtapaEsqueci = 'email' | 'confirmar_email' | 'cadastrar_recuperacao' | 'enviado';

function validarEmailRecuperacaoLocal(
  valor: string,
  emailAcesso: string,
): { email: string; erro: null } | { email: null; erro: string } {
  const rec = valor.trim().toLowerCase();
  if (!rec) return { email: null, erro: 'Informe o e-mail pessoal de recuperação.' };
  if (!ehEmailValido(rec)) return { email: null, erro: 'Informe um e-mail pessoal de recuperação válido.' };
  if (rec === emailAcesso.trim().toLowerCase()) {
    return { email: null, erro: 'O e-mail de recuperação deve ser diferente do e-mail de acesso.' };
  }
  return { email: rec, erro: null };
}

/**
 * "Esqueci a senha" unificado (T-0209 + 0149):
 * 1. Informar e-mail de acesso;
 * 2. Confirmar e-mail de recuperação (exibindo máscara quando existir); OU
 * 3. Cadastrar e-mail de recuperação validando Data de nascimento (`DD/MM/AAAA`) + E-mail pessoal de recuperação.
 */
export function EsqueciSenha({
  email: emailInicial,
  onConsultar,
  onPedir,
  onVoltarAoLogin,
  larguraConteudo = COLUNA_DO_BKO,
  reservaNoConteudo = true,
  noCartaoDeLogin = false,
}: PropsEsqueciSenha) {
  const titulo = noCartaoDeLogin ? 'Recuperar a senha' : TEXTOS_ESQUECI.titulo;
  const voltarTexto = noCartaoDeLogin ? 'Voltar para entrar' : TEXTOS_ESQUECI.voltar;
  const enviarTexto = onConsultar ? 'Continuar' : noCartaoDeLogin ? 'Enviar senha temporária' : TEXTOS_ESQUECI.enviar;
  const reserva = !noCartaoDeLogin && reservaNoConteudo && RESERVA_DA_BARRA_WEB;
  const [etapa, setEtapa] = useState<EtapaEsqueci>('email');
  const [email, setEmail] = useState(emailInicial);
  const [emailMascarado, setEmailMascarado] = useState<string | null>(null);
  const [possuiDataNascimento, setPossuiDataNascimento] = useState<boolean>(true);
  const [dataNascimentoBr, setDataNascimentoBr] = useState('');
  const [emailRecuperacao, setEmailRecuperacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (etapa === 'email') emailRef.current?.focus();
  }, [etapa]);

  const voltar = () => onVoltarAoLogin({ email: email.trim() });

  const voltarEtapaEmail = () => {
    setErro(null);
    setDataNascimentoBr('');
    setEmailRecuperacao('');
    setEtapa('email');
  };

  const enviarPassoEmail = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    const invalido = validarEsqueci({ email }).email ?? null;
    setErro(invalido);
    if (invalido) return;
    setEnviando(true);
    try {
      const emailLimpo = email.trim().toLowerCase();
      if (!onConsultar) {
        await onPedir({ email: emailLimpo });
        setEtapa('enviado');
        return;
      }
      const res = await onConsultar({ email: emailLimpo });
      setEmailMascarado(res.email_mascarado ?? null);
      setPossuiDataNascimento(res.possui_data_nascimento !== false);
      setEmailRecuperacao('');
      setDataNascimentoBr('');
      setEtapa(res.modo === 'cadastrar_recuperacao' ? 'cadastrar_recuperacao' : 'confirmar_email');
    } catch (x) {
      const m = mensagemDoEsqueci(x, { etapa: 'email' });
      if (m) setErro(m);
      else setEtapa('enviado');
    } finally {
      setEnviando(false);
    }
  };

  const enviarConfirmacao = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    const validado = validarEmailRecuperacaoLocal(emailRecuperacao, email);
    if (validado.erro !== null) {
      setErro(validado.erro);
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await onPedir({ email: email.trim().toLowerCase(), email_recuperacao: validado.email });
      setEtapa('enviado');
    } catch (x) {
      const m = mensagemDoEsqueci(x, { etapa: 'confirmar_email' });
      if (m) setErro(m);
      else setEtapa('enviado');
    } finally {
      setEnviando(false);
    }
  };

  const enviarCadastroRecuperacao = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    const dataIso = dataBrParaIso(dataNascimentoBr);
    if (!dataIso) {
      setErro('Informe uma data de nascimento válida (DD/MM/AAAA).');
      return;
    }
    const validado = validarEmailRecuperacaoLocal(emailRecuperacao, email);
    if (validado.erro !== null) {
      setErro(validado.erro);
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await onPedir({
        email: email.trim().toLowerCase(),
        data_nascimento: dataIso,
        email_recuperacao: validado.email,
      });
      setEtapa('enviado');
    } catch (x) {
      const m = mensagemDoEsqueci(x, { etapa: 'cadastrar_recuperacao' });
      if (m) setErro(m);
      else setEtapa('enviado');
    } finally {
      setEnviando(false);
    }
  };

  if (etapa === 'enviado') {
    return (
      <div data-testid="esqueci.tela" className={cx('flex flex-col gap-4', reserva)}>
        <h1 className="m-0 text-[24px] font-bold">{titulo}</h1>
        <div id="esqueci-confirmacao" data-testid="esqueci.confirmacao" aria-live="polite">
          <Notice tone="destaque">{TEXTOS_ESQUECI.confirmacao}</Notice>
        </div>
        <span className="text-[13px] text-ink-2">{TEXTOS_ESQUECI.naoChegou}</span>
        {/* único botão, no mesmo lugar do passo anterior; o foco vai para ele (a confirmação é lida pela região viva) */}
        <BarraDeAcoes
          fixa={!noCartaoDeLogin}
          className={noCartaoDeLogin ? 'acoes-recuperacao' : undefined}
          larguraConteudo={larguraConteudo}
          acoes={[
            {
              id: 'voltar',
              rotulo: voltarTexto,
              papel: 'principal',
              aoAcionar: voltar,
              autoFocus: true,
              descritaPor: 'esqueci-confirmacao',
              testId: 'esqueci.voltar',
            },
          ]}
        />
      </div>
    );
  }

  if (etapa === 'confirmar_email') {
    return (
      <form data-testid="esqueci.tela" onSubmit={(e) => void enviarConfirmacao(e)} noValidate className={cx('flex flex-col gap-4', reserva)}>
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[24px] font-bold">{titulo}</h1>
          <span className="text-[13px] text-ink-2" data-testid="esqueci.etapa-confirmar">
            {emailMascarado
              ? `Confirme seu e-mail de recuperação (${emailMascarado}) para receber a senha temporária.`
              : 'Confirme seu e-mail de recuperação para receber a senha temporária.'}
          </span>
        </div>
        {erro && (
          <div data-testid="esqueci.erro">
            <Notice tone="danger">{erro}</Notice>
          </div>
        )}
        <Campo
          rotulo="Repita o e-mail de recuperação"
          required
          placeholder="Digite o e-mail completo"
          testId="esqueci.email-recuperacao"
          type="email"
          autoComplete="email"
          autoFocus
          value={emailRecuperacao}
          onChange={(e) => setEmailRecuperacao(e.target.value)}
        />
        <BarraDeAcoes
          fixa={!noCartaoDeLogin}
          className={noCartaoDeLogin ? 'acoes-recuperacao' : undefined}
          larguraConteudo={larguraConteudo}
          acoes={[
            {
              id: 'enviar',
              rotulo: enviando ? TEXTOS_ESQUECI.enviando : 'Enviar senha temporária',
              papel: 'principal',
              tipo: 'submit',
              desabilitada: enviando,
              testId: 'esqueci.enviar',
            },
            { id: 'voltar', rotulo: 'Voltar', papel: 'secundaria', aoAcionar: voltarEtapaEmail, testId: 'esqueci.voltar-etapa' },
          ]}
        />
      </form>
    );
  }

  if (etapa === 'cadastrar_recuperacao') {
    if (!possuiDataNascimento) {
      return (
        <div data-testid="esqueci.tela" className={cx('flex flex-col gap-4', reserva)}>
          <h1 className="m-0 text-[24px] font-bold">{titulo}</h1>
          <div data-testid="esqueci.sem-data-nascimento">
            <Notice tone="warning">
              Sua conta ainda não tem data de nascimento cadastrada. Peça ao administrador para atualizar o seu cadastro antes de recuperar a senha.
            </Notice>
          </div>
          <BarraDeAcoes
            fixa={!noCartaoDeLogin}
            className={noCartaoDeLogin ? 'acoes-recuperacao' : undefined}
            larguraConteudo={larguraConteudo}
            acoes={[
              { id: 'voltar', rotulo: voltarTexto, papel: 'principal', aoAcionar: voltar, testId: 'esqueci.voltar' },
            ]}
          />
        </div>
      );
    }

    return (
      <form data-testid="esqueci.tela" onSubmit={(e) => void enviarCadastroRecuperacao(e)} noValidate className={cx('flex flex-col gap-4', reserva)}>
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[24px] font-bold">{titulo}</h1>
          <span className="text-[13px] text-ink-2" data-testid="esqueci.etapa-cadastrar">
            Confirme sua data de nascimento e informe um e-mail pessoal para receber a senha temporária.
          </span>
        </div>
        {erro && (
          <div data-testid="esqueci.erro">
            <Notice tone="danger">{erro}</Notice>
          </div>
        )}
        <Campo
          rotulo="Data de nascimento"
          required
          testId="esqueci.data-nascimento"
          type="text"
          inputMode="numeric"
          placeholder="DD/MM/AAAA"
          maxLength={10}
          autoFocus
          value={dataNascimentoBr}
          onChange={(e) => setDataNascimentoBr(aplicarMascaraDataBr(e.target.value))}
        />
        <Campo
          rotulo="E-mail pessoal de recuperação"
          required
          testId="esqueci.email-recuperacao"
          type="email"
          autoComplete="email"
          placeholder="nome@exemplo.com.br"
          value={emailRecuperacao}
          onChange={(e) => setEmailRecuperacao(e.target.value)}
        />
        <BarraDeAcoes
          fixa={!noCartaoDeLogin}
          className={noCartaoDeLogin ? 'acoes-recuperacao' : undefined}
          larguraConteudo={larguraConteudo}
          acoes={[
            {
              id: 'enviar',
              rotulo: enviando ? TEXTOS_ESQUECI.enviando : 'Validar e enviar senha temporária',
              papel: 'principal',
              tipo: 'submit',
              desabilitada: enviando,
              testId: 'esqueci.enviar',
            },
            { id: 'voltar', rotulo: 'Voltar', papel: 'secundaria', aoAcionar: voltarEtapaEmail, testId: 'esqueci.voltar-etapa' },
          ]}
        />
      </form>
    );
  }

  return (
    <form data-testid="esqueci.tela" onSubmit={(e) => void enviarPassoEmail(e)} noValidate className={cx('flex flex-col gap-4', reserva)}>
      <h1 className="m-0 text-[24px] font-bold">{titulo}</h1>
      {erro && (
        <div data-testid="esqueci.erro">
          <Notice tone="danger">{erro}</Notice>
        </div>
      )}
      <Campo
        rotulo="E-mail de acesso"
        required
        ref={emailRef}
        testId="esqueci.email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <BarraDeAcoes
        fixa={!noCartaoDeLogin}
        className={noCartaoDeLogin ? 'acoes-recuperacao' : undefined}
        larguraConteudo={larguraConteudo}
        acoes={[
          {
            id: 'enviar',
            rotulo: enviando ? TEXTOS_ESQUECI.enviando : enviarTexto,
            papel: 'principal',
            tipo: 'submit',
            desabilitada: enviando,
            testId: 'esqueci.enviar',
          },
          { id: 'voltar', rotulo: voltarTexto, papel: 'secundaria', aoAcionar: voltar, testId: 'esqueci.voltar' },
        ]}
      />
    </form>
  );
}
