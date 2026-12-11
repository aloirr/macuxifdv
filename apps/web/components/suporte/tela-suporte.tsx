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
import { AsteriscoObrigatorio } from '@macuxi/ui/web';
import { enviarChamadoSuporte, ErroBibliotecaApi } from '@/lib/biblioteca-api';
import { SRC_LOGO_NEGATIVO_HORIZONTAL } from '@/lib/logo-marca';
import { BotaoAjuda } from '@/components/botao-ajuda';

export interface TelaSuporteFdvProps {
  usuarioNome: string;
  usuarioEmail: string;
  empresaNome: string;
  perfil: string;
  token?: string | null;
  sistemaPadrao?: 'ERP' | 'FDV' | 'Biblioteca' | 'E-mail';
  hrefVoltar?: string;
  /** Verdadeiro quando montada dentro da `CascaBko` (`<AppShell>`), preservando Paridade 1:1 com o ERP. */
  emCasca?: boolean;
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
 * - MENOS É MAIS: grade de 12 colunas 100% preenchida na horizontal antes de descer (sem max-w artificial).
 * - Botões sempre embaixo e juntos: barra única no rodapé (fixa no desktop, empilhada 100% no mobile <= 640 px).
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
  emCasca = false,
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

  const corpoFormulario = (
    <>
      <h1 className="m-0 text-[20px] font-semibold leading-tight text-ink">Suporte técnico</h1>

      <section
        aria-label="Dados cadastrais do solicitante"
        className="w-full rounded-xl border border-line bg-surface p-5"
      >
        <h2 className="m-0 text-[13px] font-bold tracking-wide text-accent-ink uppercase">Solicitante</h2>
        <dl className="mt-3 grid grid-cols-12 gap-4 text-[14px]">
          <div className="col-span-12 sm:col-span-6 lg:col-span-3">
            <dt className="text-[12px] font-semibold text-ink-2">Nome</dt>
            <dd className="mt-0.5 font-medium text-ink">{usuarioNome || '—'}</dd>
          </div>
          <div className="col-span-12 sm:col-span-6 lg:col-span-4">
            <dt className="text-[12px] font-semibold text-ink-2">E-mail</dt>
            <dd className="mt-0.5 break-all font-medium text-ink">{usuarioEmail || '—'}</dd>
          </div>
          <div className="col-span-12 sm:col-span-6 lg:col-span-3">
            <dt className="text-[12px] font-semibold text-ink-2">Empresa</dt>
            <dd className="mt-0.5 font-medium text-ink">{empresaNome || 'Plataforma Macuxi'}</dd>
          </div>
          <div className="col-span-12 sm:col-span-6 lg:col-span-2">
            <dt className="text-[12px] font-semibold text-ink-2">Perfil</dt>
            <dd className="mt-0.5 font-medium text-ink">{perfil || '—'}</dd>
          </div>
        </dl>
      </section>

      {erroGeral && (
        <div role="alert" className="w-full rounded-lg border border-danger bg-danger-soft px-4 py-3 text-[14px] text-danger">
          {erroGeral}
        </div>
      )}

      {sucesso && (
        <div
          role="status"
          data-testid="suporte-fdv-sucesso"
          className="w-full rounded-lg border border-success bg-success-soft px-4 py-3 text-[14px] text-success"
        >
          <p className="m-0 font-semibold">Chamado registrado — Protocolo {sucesso.protocolo}</p>
          <p className="mt-1 mb-0">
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
        className="grid w-full grid-cols-12 gap-4 rounded-xl border border-line bg-surface p-5"
      >
        <div className="col-span-12 flex flex-col gap-1.5 md:col-span-4">
          <label htmlFor="fdv-sup-sistema" className="text-[13px] font-semibold text-ink">
            Sistema
          </label>
          <select
            id="fdv-sup-sistema"
            value={sistema}
            disabled={enviando}
            onChange={(e) => setSistema(e.target.value as 'ERP' | 'FDV' | 'Biblioteca' | 'E-mail')}
            className="h-11 w-full rounded-lg border border-field bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <option value="FDV">Macuxi FDV</option>
            <option value="ERP">Macuxi ERP</option>
            <option value="E-mail">E-mail corporativo</option>
            <option value="Biblioteca">Biblioteca de Conhecimento</option>
          </select>
        </div>

        <div className="col-span-12 flex flex-col gap-1.5 md:col-span-4">
          <label htmlFor="fdv-sup-categoria" className="text-[13px] font-semibold text-ink">
            Categoria
          </label>
          <select
            id="fdv-sup-categoria"
            value={categoria}
            disabled={enviando}
            onChange={(e) => setCategoria(e.target.value)}
            className="h-11 w-full rounded-lg border border-field bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {CATEGORIAS_SUPORTE_TECNICO.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="col-span-12 flex flex-col gap-1.5 md:col-span-4">
          <label htmlFor="fdv-sup-urgencia" className="text-[13px] font-semibold text-ink">
            Urgência
          </label>
          <select
            id="fdv-sup-urgencia"
            value={urgencia}
            disabled={enviando}
            onChange={(e) => setUrgencia(e.target.value as 'baixa' | 'normal' | 'alta' | 'critica')}
            className="h-11 w-full rounded-lg border border-field bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {ROTULOS_URGENCIA.map((u) => (
              <option key={u.valor} value={u.valor}>
                {u.rotulo}
              </option>
            ))}
          </select>
        </div>

        <div className="col-span-12 flex flex-col gap-1.5">
          <label htmlFor="fdv-sup-assunto" className="text-[13px] font-semibold text-ink">
            Assunto<AsteriscoObrigatorio />
          </label>
          <input
            ref={refAssunto}
            id="fdv-sup-assunto"
            type="text"
            maxLength={160}
            required
            aria-required="true"
            disabled={enviando}
            value={assunto}
            aria-invalid={Boolean(erros.assunto)}
            aria-describedby={erros.assunto ? 'fdv-sup-erro-assunto' : undefined}
            placeholder="Resumo direto da dúvida ou problema"
            onChange={(e) => {
              setAssunto(e.target.value);
              if (erros.assunto) setErros((prev) => ({ ...prev, assunto: '' }));
            }}
            className="h-11 w-full rounded-lg border border-field bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          />
          {erros.assunto && (
            <span id="fdv-sup-erro-assunto" role="alert" className="text-[12px] text-danger">
              {erros.assunto}
            </span>
          )}
        </div>

        <div className="col-span-12 flex flex-col gap-1.5">
          <label htmlFor="fdv-sup-descricao" className="text-[13px] font-semibold text-ink">
            Descrição do problema ou dúvida<AsteriscoObrigatorio />
          </label>
          <textarea
            ref={refDescricao}
            id="fdv-sup-descricao"
            rows={5}
            maxLength={4000}
            required
            aria-required="true"
            disabled={enviando}
            value={descricao}
            aria-invalid={Boolean(erros.descricao)}
            aria-describedby={erros.descricao ? 'fdv-sup-erro-descricao' : undefined}
            placeholder={`Informe a tela, o que tentou fazer e a mensagem exibida. O chamado é enviado para ${EMAIL_SUPORTE_TECNICO}.`}
            onChange={(e) => {
              setDescricao(e.target.value);
              if (erros.descricao) setErros((prev) => ({ ...prev, descricao: '' }));
            }}
            className="w-full rounded-lg border border-field bg-surface p-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          />
          {erros.descricao && (
            <span id="fdv-sup-erro-descricao" role="alert" className="text-[12px] text-danger">
              {erros.descricao}
            </span>
          )}
        </div>
      </form>
    </>
  );

  const barraRodape = (
    <footer
      role="region"
      aria-label="Ações da página"
      className={
        emCasca
          ? 'static z-20 -mx-4 mt-auto border-t border-line bg-surface px-4 py-3 sm:sticky sm:bottom-(--faixa-rodape-altura,0px) md:-mx-8 md:px-8'
          : 'static z-20 mt-auto border-t border-line bg-surface px-4 py-3 sm:sticky sm:bottom-0 md:px-8'
      }
    >
      <div className="flex w-full flex-wrap items-center gap-2.5">
        <button
          type="submit"
          form="form-suporte-fdv"
          disabled={enviando}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg bg-accent px-5 text-[14px] font-semibold text-on-accent hover:opacity-95 disabled:opacity-60 sm:w-auto"
        >
          {enviando ? 'Enviando…' : 'Enviar chamado'}
        </button>
        <a
          href={URL_BIBLIOTECA_OFICIAL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-surface px-4 text-[14px] font-medium text-ink no-underline hover:bg-neutral-soft sm:w-auto"
        >
          Biblioteca de Conhecimento
        </a>
        <button
          type="button"
          disabled={enviando}
          onClick={limpar}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-line bg-surface px-4 text-[14px] font-medium text-ink hover:bg-neutral-soft sm:ml-auto sm:w-auto"
        >
          Limpar
        </button>
        <Link
          href={hrefVoltar}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-surface px-4 text-[14px] font-medium text-ink no-underline hover:bg-neutral-soft sm:w-auto"
        >
          Voltar
        </Link>
      </div>
    </footer>
  );

  if (emCasca) {
    return (
      <div data-testid="tela-suporte-fdv" className="flex w-full flex-1 flex-col gap-5 text-ink">
        {corpoFormulario}
        {barraRodape}
      </div>
    );
  }

  return (
    <div data-testid="tela-suporte-fdv" className="flex min-h-screen w-full flex-col bg-ground text-ink">
      <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between gap-3 bg-faixa px-4 text-on-accent md:px-8">
        <div className="flex min-w-0 items-center gap-5">
          <img
            src={SRC_LOGO_NEGATIVO_HORIZONTAL}
            alt="Macuxi"
            className="h-6 w-auto shrink-0 object-contain md:h-7"
          />
          <span className="truncate text-[15px] font-semibold">Suporte técnico</span>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden truncate text-[13px] text-faixa-texto sm:inline">{usuarioEmail || usuarioNome}</span>
          <BotaoAjuda />
        </div>
      </header>

      <main className="flex w-full flex-1 flex-col gap-5 px-4 py-6 md:px-8">{corpoFormulario}</main>
      {barraRodape}
    </div>
  );
}
