'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import {
  CATEGORIAS_SUPORTE_TECNICO,
  EMAIL_SUPORTE_TECNICO,
  URL_BIBLIOTECA_OFICIAL,
  type SuporteChamadoEntrada,
  type SuporteChamadoResposta,
} from '@macuxi/platform-sdk';
import { enviarChamadoSuporte, ErroBibliotecaApi } from '@/lib/biblioteca-api';

export interface TelaSuporteFdvProps {
  usuarioNome: string;
  usuarioEmail: string;
  empresaNome: string;
  perfil: string;
  token?: string | null;
  sistemaPadrao?: 'ERP' | 'FDV' | 'Biblioteca' | 'E-mail';
  hrefVoltar?: string;
  aoEnviarChamado?: (entrada: SuporteChamadoEntrada) => Promise<SuporteChamadoResposta>;
}

const ROTULOS_URGENCIA: ReadonlyArray<{ valor: 'baixa' | 'normal' | 'alta' | 'critica'; rotulo: string }> = [
  { valor: 'baixa', rotulo: 'Baixa' },
  { valor: 'normal', rotulo: 'Normal' },
  { valor: 'alta', rotulo: 'Alta' },
  { valor: 'critica', rotulo: 'Crítica' },
];

/**
 * Formulário de Suporte Técnico do Macuxi FDV (`/suporte`, T-0251 — Paridade 1:1 com T-0239 no ERP).
 * - MENOS É MAIS: grade de 12 colunas totalmente preenchida antes de descer.
 * - Botões sempre embaixo e juntos: barra única fixa no rodapé.
 * - Dados cadastrais preenchidos automaticamente conforme login e empresa ativa.
 */
export function TelaSuporteFdv({
  usuarioNome,
  usuarioEmail,
  empresaNome,
  perfil,
  token = null,
  sistemaPadrao = 'FDV',
  hrefVoltar = '/bko',
  aoEnviarChamado,
}: TelaSuporteFdvProps) {
  const [sistema, setSistema] = useState<'ERP' | 'FDV' | 'Biblioteca' | 'E-mail'>(sistemaPadrao);
  const [categoria, setCategoria] = useState<string>(CATEGORIAS_SUPORTE_TECNICO[0]);
  const [urgencia, setUrgencia] = useState<'baixa' | 'normal' | 'alta' | 'critica'>('normal');
  const [assunto, setAssunto] = useState('');
  const [descricao, setDescricao] = useState('');
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<SuporteChamadoResposta | null>(null);
  const [enviando, setEnviando] = useState(false);

  const refAssunto = useRef<HTMLInputElement>(null);
  const refDescricao = useRef<HTMLTextAreaElement>(null);

  function limpar() {
    setSistema(sistemaPadrao);
    setCategoria(CATEGORIAS_SUPORTE_TECNICO[0]);
    setUrgencia('normal');
    setAssunto('');
    setDescricao('');
    setErros({});
    setErroGeral(null);
    setSucesso(null);
  }

  async function aoEnviar(ev: FormEvent) {
    ev.preventDefault();
    setErroGeral(null);
    setSucesso(null);

    const novosErros: Record<string, string> = {};
    if (assunto.trim().length < 3) novosErros.assunto = 'Informe o assunto (mínimo 3 caracteres).';
    if (descricao.trim().length < 10) novosErros.descricao = 'Descreva o ocorrido com pelo menos 10 caracteres.';

    if (Object.keys(novosErros).length > 0) {
      setErros(novosErros);
      if (novosErros.assunto) refAssunto.current?.focus();
      else if (novosErros.descricao) refDescricao.current?.focus();
      return;
    }

    setErros({});
    setEnviando(true);
    try {
      const payload: SuporteChamadoEntrada = {
        sistema,
        categoria,
        urgencia,
        assunto: assunto.trim(),
        descricao: descricao.trim(),
        usuario_nome: usuarioNome,
        ...(usuarioEmail ? { usuario_email: usuarioEmail } : {}),
        empresa_nome: empresaNome,
        perfil,
      };
      const resp = aoEnviarChamado
        ? await aoEnviarChamado(payload)
        : await enviarChamadoSuporte(payload, token);
      setSucesso(resp);
      setAssunto('');
      setDescricao('');
    } catch (e) {
      setErroGeral(e instanceof ErroBibliotecaApi ? e.message : 'Não foi possível enviar o chamado agora.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div data-testid="tela-suporte-fdv" className="flex min-h-screen w-full flex-col bg-[#F8F6F1] text-[#16202A]">
      <header className="flex h-14 items-center justify-between bg-[#1E3350] px-4 text-white md:px-8">
        <span className="text-[16px] font-semibold">Suporte técnico</span>
        <span className="truncate text-[13px] text-[#C9CED5]">{usuarioEmail || usuarioNome}</span>
      </header>

      <main className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-5 px-4 py-6 md:px-8">
        <section
          aria-label="Dados cadastrais do solicitante"
          className="rounded-xl border border-[#DFE2E6] bg-white p-5"
        >
          <h1 className="text-[13px] font-bold tracking-wide text-[#1E3350] uppercase">
            Solicitante (preenchido automaticamente)
          </h1>
          <dl className="mt-3 grid grid-cols-12 gap-4 text-[14px]">
            <div className="col-span-12 sm:col-span-6 lg:col-span-3">
              <dt className="text-[12px] font-semibold text-[#4A5562]">Nome</dt>
              <dd className="mt-0.5 font-medium text-[#16202A]">{usuarioNome || '—'}</dd>
            </div>
            <div className="col-span-12 sm:col-span-6 lg:col-span-4">
              <dt className="text-[12px] font-semibold text-[#4A5562]">E-mail</dt>
              <dd className="mt-0.5 break-all font-medium text-[#16202A]">{usuarioEmail || '—'}</dd>
            </div>
            <div className="col-span-12 sm:col-span-6 lg:col-span-3">
              <dt className="text-[12px] font-semibold text-[#4A5562]">Empresa</dt>
              <dd className="mt-0.5 font-medium text-[#16202A]">{empresaNome || 'Plataforma Macuxi'}</dd>
            </div>
            <div className="col-span-12 sm:col-span-6 lg:col-span-2">
              <dt className="text-[12px] font-semibold text-[#4A5562]">Perfil</dt>
              <dd className="mt-0.5 font-medium text-[#16202A]">{perfil || '—'}</dd>
            </div>
          </dl>
        </section>

        {erroGeral && (
          <div role="alert" className="rounded-lg border border-[#A8261B] bg-[#FDE8E6] px-4 py-3 text-[14px] text-[#A8261B]">
            {erroGeral}
          </div>
        )}

        {sucesso && (
          <div
            role="status"
            data-testid="suporte-fdv-sucesso"
            className="rounded-lg border border-[#1D6B4F] bg-[#E2F1EA] px-4 py-3 text-[14px] text-[#1D6B4F]"
          >
            <p className="font-semibold">Chamado registrado — Protocolo {sucesso.protocolo}</p>
            <p className="mt-1">
              Enviado para <strong>{sucesso.email_destino}</strong>. Nossa equipe responderá para{' '}
              <strong>{usuarioEmail || usuarioNome}</strong>.
            </p>
          </div>
        )}

        <form
          id="form-suporte-fdv"
          onSubmit={(ev) => void aoEnviar(ev)}
          noValidate
          aria-busy={enviando}
          className="grid grid-cols-12 gap-4 rounded-xl border border-[#DFE2E6] bg-white p-5"
        >
          <div className="col-span-12 flex flex-col gap-1.5 md:col-span-4">
            <label htmlFor="fdv-sup-sistema" className="text-[13px] font-semibold text-[#16202A]">
              Sistema
            </label>
            <select
              id="fdv-sup-sistema"
              value={sistema}
              disabled={enviando}
              onChange={(e) => setSistema(e.target.value as 'ERP' | 'FDV' | 'Biblioteca' | 'E-mail')}
              className="h-11 rounded-lg border border-[#7A8593] bg-white px-3 text-[15px]"
            >
              <option value="FDV">Macuxi FDV</option>
              <option value="ERP">Macuxi ERP</option>
              <option value="E-mail">E-mail corporativo</option>
              <option value="Biblioteca">Biblioteca de Conhecimento</option>
            </select>
          </div>

          <div className="col-span-12 flex flex-col gap-1.5 md:col-span-4">
            <label htmlFor="fdv-sup-categoria" className="text-[13px] font-semibold text-[#16202A]">
              Categoria
            </label>
            <select
              id="fdv-sup-categoria"
              value={categoria}
              disabled={enviando}
              onChange={(e) => setCategoria(e.target.value)}
              className="h-11 rounded-lg border border-[#7A8593] bg-white px-3 text-[15px]"
            >
              {CATEGORIAS_SUPORTE_TECNICO.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="col-span-12 flex flex-col gap-1.5 md:col-span-4">
            <label htmlFor="fdv-sup-urgencia" className="text-[13px] font-semibold text-[#16202A]">
              Urgência
            </label>
            <select
              id="fdv-sup-urgencia"
              value={urgencia}
              disabled={enviando}
              onChange={(e) => setUrgencia(e.target.value as 'baixa' | 'normal' | 'alta' | 'critica')}
              className="h-11 rounded-lg border border-[#7A8593] bg-white px-3 text-[15px]"
            >
              {ROTULOS_URGENCIA.map((u) => (
                <option key={u.valor} value={u.valor}>
                  {u.rotulo}
                </option>
              ))}
            </select>
          </div>

          <div className="col-span-12 flex flex-col gap-1.5">
            <label htmlFor="fdv-sup-assunto" className="text-[13px] font-semibold text-[#16202A]">
              Assunto
            </label>
            <input
              ref={refAssunto}
              id="fdv-sup-assunto"
              type="text"
              maxLength={160}
              required
              disabled={enviando}
              value={assunto}
              aria-invalid={Boolean(erros.assunto)}
              placeholder="Resumo direto da dúvida ou problema"
              onChange={(e) => {
                setAssunto(e.target.value);
                if (erros.assunto) setErros((prev) => ({ ...prev, assunto: '' }));
              }}
              className="h-11 rounded-lg border border-[#7A8593] bg-white px-3 text-[15px]"
            />
            {erros.assunto && (
              <span role="alert" className="text-[12px] text-[#A8261B]">
                {erros.assunto}
              </span>
            )}
          </div>

          <div className="col-span-12 flex flex-col gap-1.5">
            <label htmlFor="fdv-sup-descricao" className="text-[13px] font-semibold text-[#16202A]">
              Descrição do problema ou dúvida
            </label>
            <textarea
              ref={refDescricao}
              id="fdv-sup-descricao"
              rows={5}
              maxLength={4000}
              required
              disabled={enviando}
              value={descricao}
              aria-invalid={Boolean(erros.descricao)}
              placeholder={`Informe a tela, o que tentou fazer e a mensagem exibida. O chamado é enviado para ${EMAIL_SUPORTE_TECNICO}.`}
              onChange={(e) => {
                setDescricao(e.target.value);
                if (erros.descricao) setErros((prev) => ({ ...prev, descricao: '' }));
              }}
              className="rounded-lg border border-[#7A8593] bg-white p-3 text-[15px]"
            />
            {erros.descricao && (
              <span role="alert" className="text-[12px] text-[#A8261B]">
                {erros.descricao}
              </span>
            )}
          </div>
        </form>
      </main>

      {/* Barra única fixa no rodapé da página: ação principal à esquerda, secundários à direita */}
      <footer
        role="region"
        aria-label="Ações da página"
        className="sticky bottom-0 z-20 border-t border-[#DFE2E6] bg-white px-4 py-3 md:px-8"
      >
        <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center gap-2.5">
          <button
            type="submit"
            form="form-suporte-fdv"
            disabled={enviando}
            className="min-h-11 cursor-pointer rounded-lg bg-[#1E3350] px-5 text-[14px] font-semibold text-white hover:opacity-95 disabled:opacity-60"
          >
            {enviando ? 'Enviando…' : 'Enviar chamado'}
          </button>
          <a
            href={URL_BIBLIOTECA_OFICIAL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-lg border border-[#DFE2E6] bg-white px-4 text-[14px] font-medium text-[#16202A] no-underline hover:bg-[#ECEEF1]"
          >
            Biblioteca de Conhecimento
          </a>
          <button
            type="button"
            disabled={enviando}
            onClick={limpar}
            className="ml-auto min-h-11 cursor-pointer rounded-lg border border-[#DFE2E6] bg-white px-4 text-[14px] font-medium text-[#16202A] hover:bg-[#ECEEF1]"
          >
            Limpar
          </button>
          <Link
            href={hrefVoltar}
            className="inline-flex min-h-11 items-center rounded-lg border border-[#DFE2E6] bg-white px-4 text-[14px] font-medium text-[#16202A] no-underline hover:bg-[#ECEEF1]"
          >
            Voltar
          </Link>
        </div>
      </footer>
    </div>
  );
}
