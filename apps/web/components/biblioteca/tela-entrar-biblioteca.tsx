'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { entrarBiblioteca, ErroBibliotecaApi, pedirRedefinicaoSenhaBiblioteca } from '@/lib/biblioteca-api';

export interface TelaEntrarBibliotecaProps {
  /** Destino após login bem-sucedido (padrão `/` no host `biblioteca.` ou `/biblioteca`). */
  destinoAposLogin?: string;
}

/**
 * Tela `/entrar` da Biblioteca de Conhecimento (`https://biblioteca.macuxifdv.com.br/entrar`, T-0251).
 * - Cartão centralizado sobre fundo Pérola (`#F8F6F1`).
 * - Faixa superior de `100 px` em Azul noite (`#1E3350`) exclusivamente com a Assinatura C vetorial oficial negativa.
 * - Grade de 12 colunas SEM campo `Código da empresa` (apenas E-mail 12/12 e Senha 12/12 com Mostrar/Ocultar).
 * - Erros por campo com foco automático no 1º inválido.
 * - `Esqueci a senha` (72 h, apenas E-mail 12/12) devolvendo foco ao voltar.
 * - Barra única no rodapé (`Entrar` à esquerda, `Esqueci a senha` à direita).
 */
export function TelaEntrarBiblioteca({ destinoAposLogin }: TelaEntrarBibliotecaProps = {}) {
  const router = useRouter();
  const [modo, setModo] = useState<'entrar' | 'esqueci'>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erroEmail, setErroEmail] = useState<string | null>(null);
  const [erroSenha, setErroSenha] = useState<string | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [avisoSucesso, setAvisoSucesso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const refEmail = useRef<HTMLInputElement>(null);
  const refSenha = useRef<HTMLInputElement>(null);
  const refBotaoEsqueci = useRef<HTMLButtonElement>(null);

  function resolverDestino(): string {
    if (destinoAposLogin) return destinoAposLogin;
    if (typeof window !== 'undefined' && window.location.hostname.startsWith('biblioteca.')) {
      return '/';
    }
    return '/biblioteca';
  }

  function validarEmail(v: string): string | null {
    const limpo = v.trim();
    if (!limpo) return 'Informe o seu e-mail corporativo.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo)) return 'Informe um e-mail válido.';
    return null;
  }

  async function aoEntrar(ev: FormEvent) {
    ev.preventDefault();
    setErroGeral(null);
    setAvisoSucesso(null);

    const eEmail = validarEmail(email);
    const eSenha = senha.length < 1 ? 'Informe a sua senha.' : null;
    setErroEmail(eEmail);
    setErroSenha(eSenha);

    if (eEmail) {
      refEmail.current?.focus();
      return;
    }
    if (eSenha) {
      refSenha.current?.focus();
      return;
    }

    setOcupado(true);
    try {
      await entrarBiblioteca(email.trim(), senha);
      router.replace(resolverDestino());
    } catch (e) {
      const msg = e instanceof ErroBibliotecaApi ? e.message : 'Não foi possível validar o acesso agora.';
      setErroGeral(msg);
      refSenha.current?.focus();
    } finally {
      setOcupado(false);
    }
  }

  async function aoPedirRedefinicao(ev: FormEvent) {
    ev.preventDefault();
    setErroGeral(null);
    setAvisoSucesso(null);

    const eEmail = validarEmail(email);
    setErroEmail(eEmail);
    if (eEmail) {
      refEmail.current?.focus();
      return;
    }

    setOcupado(true);
    try {
      const r = await pedirRedefinicaoSenhaBiblioteca(email.trim());
      setAvisoSucesso(r.mensagem);
    } catch (e) {
      setErroGeral(e instanceof ErroBibliotecaApi ? e.message : 'Não foi possível processar a solicitação.');
    } finally {
      setOcupado(false);
    }
  }

  function abrirEsqueci() {
    setErroEmail(null);
    setErroSenha(null);
    setErroGeral(null);
    setAvisoSucesso(null);
    setModo('esqueci');
    queueMicrotask(() => refEmail.current?.focus());
  }

  function voltarAoLogin() {
    setErroEmail(null);
    setErroGeral(null);
    setAvisoSucesso(null);
    setModo('entrar');
    queueMicrotask(() => refBotaoEsqueci.current?.focus());
  }

  return (
    <div
      data-testid="biblioteca-entrar"
      className="flex min-h-screen w-full items-center justify-center bg-[#F8F6F1] px-4 py-8 text-[#16202A]"
    >
      <main className="w-full max-w-[440px] overflow-hidden rounded-xl border border-[#DFE2E6] bg-white shadow-sm">
        {/* Faixa superior de 100 px em Azul noite exclusivamente com Assinatura C vetorial oficial negativa */}
        <header className="flex h-[100px] w-full items-center justify-center bg-[#1E3350] px-6 py-4">
          <img
            src="/marca/macuxi-logo-empilhado-negativo.svg"
            alt="Macuxi"
            className="h-[68px] w-auto object-contain"
          />
        </header>

        <div className="p-6">
          <h1 className="text-[20px] font-semibold leading-tight text-[#16202A]">
            {modo === 'entrar' ? 'Biblioteca de Conhecimento' : 'Redefinir senha'}
          </h1>
          <p className="mt-1 text-[13px] text-[#4A5562]">
            {modo === 'entrar'
              ? 'Entre com seu e-mail corporativo e senha.'
              : 'Informe seu e-mail corporativo para receber o link com validade de 72 horas.'}
          </p>

          {erroGeral && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-[#A8261B] bg-[#FDE8E6] px-3 py-2.5 text-[13px] text-[#A8261B]"
            >
              {erroGeral}
            </div>
          )}

          {avisoSucesso && (
            <div
              role="status"
              className="mt-4 rounded-lg border border-[#1D6B4F] bg-[#E2F1EA] px-3 py-2.5 text-[13px] text-[#1D6B4F]"
            >
              {avisoSucesso}
            </div>
          )}

          {modo === 'entrar' ? (
            <form onSubmit={(ev) => void aoEntrar(ev)} noValidate className="mt-5 grid grid-cols-12 gap-4">
              <div className="col-span-12 flex flex-col gap-1.5">
                <label htmlFor="bib-email" className="text-[13px] font-semibold text-[#16202A]">
                  E-mail
                </label>
                <input
                  ref={refEmail}
                  id="bib-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  disabled={ocupado}
                  value={email}
                  aria-invalid={Boolean(erroEmail)}
                  aria-describedby={erroEmail ? 'bib-erro-email' : undefined}
                  placeholder="operador@empresa.macuxifdv.com.br"
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (erroEmail) setErroEmail(null);
                  }}
                  className="h-11 w-full rounded-lg border border-[#7A8593] bg-white px-3 text-[15px] text-[#16202A] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E3350]"
                />
                {erroEmail && (
                  <span id="bib-erro-email" role="alert" className="text-[12px] text-[#A8261B]">
                    {erroEmail}
                  </span>
                )}
              </div>

              <div className="col-span-12 flex flex-col gap-1.5">
                <label htmlFor="bib-senha" className="text-[13px] font-semibold text-[#16202A]">
                  Senha
                </label>
                <div className="relative flex items-center">
                  <input
                    ref={refSenha}
                    id="bib-senha"
                    name="senha"
                    type={mostrarSenha ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    disabled={ocupado}
                    value={senha}
                    aria-invalid={Boolean(erroSenha)}
                    aria-describedby={erroSenha ? 'bib-erro-senha' : undefined}
                    onChange={(e) => {
                      setSenha(e.target.value);
                      if (erroSenha) setErroSenha(null);
                    }}
                    className="h-11 w-full rounded-lg border border-[#7A8593] bg-white pr-24 pl-3 text-[15px] text-[#16202A] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E3350]"
                  />
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => setMostrarSenha((v) => !v)}
                    className="absolute right-1.5 min-h-9 cursor-pointer rounded-md px-2.5 text-[13px] font-medium text-[#1E3350] hover:bg-[#ECEEF1] focus-visible:outline-2 focus-visible:outline-[#1E3350]"
                  >
                    {mostrarSenha ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
                {erroSenha && (
                  <span id="bib-erro-senha" role="alert" className="text-[12px] text-[#A8261B]">
                    {erroSenha}
                  </span>
                )}
              </div>

              {/* Barra única no rodapé do cartão: Entrar à esquerda, Esqueci a senha à direita */}
              <div className="col-span-12 mt-2 flex items-center justify-between gap-3 border-t border-[#DFE2E6] pt-4">
                <button
                  type="submit"
                  disabled={ocupado}
                  className="min-h-11 cursor-pointer rounded-lg bg-[#1E3350] px-5 text-[14px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3350]"
                >
                  {ocupado ? 'Entrando…' : 'Entrar'}
                </button>
                <button
                  ref={refBotaoEsqueci}
                  type="button"
                  disabled={ocupado}
                  onClick={abrirEsqueci}
                  className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-medium text-[#1E3350] underline hover:bg-[#ECEEF1] focus-visible:outline-2 focus-visible:outline-[#1E3350]"
                >
                  Esqueci a senha
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(ev) => void aoPedirRedefinicao(ev)} noValidate className="mt-5 grid grid-cols-12 gap-4">
              <div className="col-span-12 flex flex-col gap-1.5">
                <label htmlFor="bib-esqueci-email" className="text-[13px] font-semibold text-[#16202A]">
                  E-mail
                </label>
                <input
                  ref={refEmail}
                  id="bib-esqueci-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={ocupado}
                  value={email}
                  aria-invalid={Boolean(erroEmail)}
                  aria-describedby={erroEmail ? 'bib-esqueci-erro-email' : undefined}
                  placeholder="operador@empresa.macuxifdv.com.br"
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (erroEmail) setErroEmail(null);
                  }}
                  className="h-11 w-full rounded-lg border border-[#7A8593] bg-white px-3 text-[15px] text-[#16202A] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E3350]"
                />
                {erroEmail && (
                  <span id="bib-esqueci-erro-email" role="alert" className="text-[12px] text-[#A8261B]">
                    {erroEmail}
                  </span>
                )}
              </div>

              <div className="col-span-12 mt-2 flex items-center justify-between gap-3 border-t border-[#DFE2E6] pt-4">
                <button
                  type="submit"
                  disabled={ocupado}
                  className="min-h-11 cursor-pointer rounded-lg bg-[#1E3350] px-5 text-[14px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3350]"
                >
                  {ocupado ? 'Enviando…' : 'Enviar link'}
                </button>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={voltarAoLogin}
                  className="min-h-11 cursor-pointer rounded-lg border border-[#DFE2E6] bg-white px-4 text-[13px] font-medium text-[#16202A] hover:bg-[#ECEEF1] focus-visible:outline-2 focus-visible:outline-[#1E3350]"
                >
                  Voltar ao login
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
