'use client';

/**
 * Página pública "Excluir minha conta" (`/excluir-conta`, T-0221, RN-CORE-97; desenho docs/desenho/T-0221.md §3.6). Sem login;
 * a URL vai no Play Console. Regras e textos em `lib/excluir-conta.ts`.
 * - Ordem: título, o que é apagado, o que fica guardado, e-mail e senha, botão (as duas frases são o que a pessoa usa para decidir).
 * - Depois do envio, a mesma mensagem em todos os casos (a API responde sempre 202 e não revela se o e-mail existe), sem as frases.
 * - Falha do envio (sem conexão, limite, servidor): o erro no topo e o botão vira "Tentar de novo", com o mesmo `id`.
 * - Campos e botão só valem com o React no ar (como no Entrar: sem envio nativo do formulário antes da hidratação).
 * testIDs: excluir-conta.tela, excluir-conta.apagado, excluir-conta.guarda, excluir-conta.email, excluir-conta.senha, excluir-conta.pedir, excluir-conta.erro,
 * excluir-conta.enviado, excluir-conta.esqueci, excluir-conta.privacidade.
 */
import { useEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import type { CamposLogin, ErrosLogin } from '@macuxi/core/contracts';
import type { PedirExclusaoContaPublica } from '@macuxi/platform-sdk';
import { apiFetch } from '@macuxi/platform-sdk/web';
import { Button, CampoSenha, Notice } from '@macuxi/ui/web';

import { Campo } from '@/components/campo-acesso';
import { MarcaNaFaixa } from '@/components/marca-faixa';
import {
  CAMINHO_EXCLUSAO_PUBLICA,
  novoIdDoPedido,
  pedirExclusao,
  ROTA_ESQUECI_SENHA,
  ROTA_PRIVACIDADE,
  TEXTOS_EXCLUIR_CONTA as T,
  validarExclusao,
  } from '@/lib/excluir-conta';

const ID_SENHA = 'excluir-conta-senha';
const CLASSE_LINK = 'inline-flex min-h-[44px] items-center self-start text-[15px] font-semibold text-accent-ink underline underline-offset-2';

async function enviarDeVerdade(corpo: PedirExclusaoContaPublica): Promise<void> {
  await apiFetch(CAMINHO_EXCLUSAO_PUBLICA, { method: 'POST', body: corpo, semToken: true });
}

export type EstadoDaExclusao = 'formulario' | 'enviando' | 'erro' | 'enviado';

export interface ExcluirContaVistaProps {
  estado: EstadoDaExclusao;
  campos: CamposLogin;
  erros?: ErrosLogin;
  erroDoEnvio?: string | null;
  pronto?: boolean;
  senhaVisivel?: boolean;
  onMudar?: (campo: keyof CamposLogin, valor: string) => void;
  onAlternarSenha?: () => void;
  onEnviar?: (ev: FormEvent) => void;
  emailRef?: Ref<HTMLInputElement>;
}

/** O que a página mostra em cada estado (sem efeito: testável com `react-dom/server`). */
export function ExcluirContaVista({ estado, campos, erros = {}, erroDoEnvio, pronto = true, senhaVisivel = false, onMudar, onAlternarSenha, onEnviar, emailRef }: ExcluirContaVistaProps) {
  const enviado = estado === 'enviado';
  return (
    <div className="flex min-h-screen flex-col items-center bg-ground px-4 py-10 sm:py-16">
      <div className="flex w-full max-w-[400px] flex-col gap-5">
        <MarcaNaFaixa area="Conta" />
        <form data-testid="excluir-conta.tela" onSubmit={onEnviar} noValidate className="flex flex-col gap-5">
          <h1 className="m-0 text-[24px] font-bold">{T.titulo}</h1>
          {enviado ? (
            <div data-testid="excluir-conta.enviado">
              <Notice tone="success">{T.enviado}</Notice>
            </div>
          ) : (
            <>
              {estado === 'erro' && erroDoEnvio && (
                <div data-testid="excluir-conta.erro">
                  <Notice tone="danger">{erroDoEnvio}</Notice>
                </div>
              )}
              <p data-testid="excluir-conta.apagado" className="m-0 text-[15px] text-ink-2">
                {T.apagado}
              </p>
              <p data-testid="excluir-conta.guarda" className="m-0 text-[15px] text-ink-2">
                {T.guardaLegal}
              </p>
              <Campo
                rotulo="E-mail"
                testId="excluir-conta.email"
                name="email"
                ref={emailRef}
                type="email"
                autoComplete="username"
                value={campos.email}
                onChange={(e) => onMudar?.('email', e.target.value)}
                erro={erros.email}
                readOnly={!pronto}
              />
              <CampoSenha
                id={ID_SENHA}
                rotulo="Senha"
                testId="excluir-conta.senha"
                name="senha"
                visivel={senhaVisivel}
                onAlternar={() => onAlternarSenha?.()}
                value={campos.senha}
                onChange={(e) => onMudar?.('senha', e.target.value)}
                erro={erros.senha}
                readOnly={!pronto}
              />
            </>
          )}
          {!enviado && (
            <div className="flex flex-col gap-1">
              <Button data-testid="excluir-conta.pedir" type="submit" variant="primary" disabled={estado === 'enviando' || !pronto}>
                {estado === 'enviando' ? T.enviando : estado === 'erro' ? T.tentarDeNovo : T.pedir}
              </Button>
              <a data-testid="excluir-conta.esqueci" href={ROTA_ESQUECI_SENHA} className={CLASSE_LINK}>
                {T.esqueci}
              </a>
            </div>
          )}
          <a data-testid="excluir-conta.privacidade" href={ROTA_PRIVACIDADE} className={CLASSE_LINK}>
            {T.privacidade}
          </a>
        </form>
      </div>
    </div>
  );
}

/** A página com estado: um `id` por preenchimento, repetido no "Tentar de novo". */
export function ExcluirContaTela({ enviar = enviarDeVerdade }: { enviar?: (corpo: PedirExclusaoContaPublica) => Promise<void> }) {
  const [campos, setCampos] = useState<CamposLogin>({ email: '', senha: '' });
  const [erros, setErros] = useState<ErrosLogin>({});
  const [estado, setEstado] = useState<EstadoDaExclusao>('formulario');
  const [erroDoEnvio, setErroDoEnvio] = useState<string | null>(null);
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  const [pronto, setPronto] = useState(false);
  const idDoPedido = useRef<string | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => setPronto(true), []);

  const mudar = (campo: keyof CamposLogin, valor: string) => {
    setCampos((c) => ({ ...c, [campo]: valor }));
    // outro e-mail ou outra senha = outro pedido
    idDoPedido.current = null;
  };

  const enviarPedido = async (ev: FormEvent) => {
    ev.preventDefault();
    if (estado === 'enviando') return;
    const e = validarExclusao(campos);
    setErros(e);
    if (e.email) return emailRef.current?.focus();
    if (e.senha) return document.getElementById(ID_SENHA)?.focus();
    idDoPedido.current ??= novoIdDoPedido();
    setEstado('enviando');
    const r = await pedirExclusao(campos, idDoPedido.current, enviar);
    if (r.tipo === 'enviado') {
      // a senha some da memória da tela
      setCampos({ email: '', senha: '' });
      setErroDoEnvio(null);
      setEstado('enviado');
    } else {
      setErroDoEnvio(r.mensagem);
      setEstado('erro');
    }
  };

  return (
    <ExcluirContaVista
      estado={estado}
      campos={campos}
      erros={erros}
      erroDoEnvio={erroDoEnvio}
      pronto={pronto}
      senhaVisivel={senhaVisivel}
      onMudar={mudar}
      onAlternarSenha={() => setSenhaVisivel((v) => !v)}
      onEnviar={(ev) => void enviarPedido(ev)}
      emailRef={emailRef}
    />
  );
}
