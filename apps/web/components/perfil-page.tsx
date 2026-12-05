'use client';

/**
 * Tela "Meu perfil" do BKO (`/perfil`, T-0229, 100% aprovada pelo Alexandre em 04/12/2026):
 * - Cabeçalho do cartão com avatar circular de 60 px (foto ou iniciais) + botão discreto de câmera e nome uma única vez;
 *   zero redundâncias (sem "Conta ativa", sem chip "Ativo", sem repetir o nome em campo separado).
 * - Grade com `E-mail de acesso` folgado (`md:grid-cols-[2.2fr_1.2fr_1fr]`): E-mail de acesso, Perfil de acesso, Último acesso;
 *   abaixo, Empresa ativa.
 * - Segundo cartão com tabela responsiva `Filiais vinculadas` (`Código`, `Filial`, `CNPJ`, `Cidade / UF`, `Papel`).
 * - Barra única de ações embaixo via `RodapeFixo` (sempre acima do rodapé institucional azul escuro):
 *   `Alterar foto` (primário), `Alterar senha` e `Voltar ao início` à esquerda; `Remover foto` (destrutivo) à direita.
 */
import Link from 'next/link';
import { useRef, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TEXTOS_TROCAR_SENHA, type MeuPerfilResposta } from '@macuxi/core/contracts';
import { MODO_API, errorMessage } from '@macuxi/platform-sdk/web';
import {
  Button,
  DEFAULT_TZ,
  ErrorBlock,
  LoadingBlock,
  Notice,
  PageHeader,
  Panel,
  RodapeFixo,
  TableScroll,
  cx,
  formatDateTimeFull,
  rotuloDoPerfil,
  td,
  th,
  useToast,
} from '@macuxi/ui/web';

import { trocaDeSenhaDoBko } from '@/components/app-shell';
import { GavetaTrocarSenha } from '@/components/menu-usuario';
import { iniciais } from '@/lib/menu-usuario';
import {
  QK_MEU_PERFIL,
  enviarFotoMeuPerfil,
  formatarCidadeUfPerfil,
  formatarCnpjPerfil,
  prepararBlobFotoPerfil,
  removerFotoMeuPerfil,
  useFotoPerfilBlob,
  useMeuPerfil,
  validarArquivoFotoPerfil,
} from '@/lib/perfil-eu';
import { INICIO_DO_BKO } from '@/lib/portal';
import { useMe } from '@/lib/queries';
import { useSessao } from '@/lib/session';
import { useUrlDoBlob } from '@/lib/url-do-blob';

export interface ConteudoMeuPerfilProps {
  dados: MeuPerfilResposta;
  fuso: string;
  fotoUrl: string | null;
  podeTrocarFoto: boolean;
  salvandoFoto: boolean;
  erroFoto: string | null;
  onLimparErroFoto: () => void;
  onEscolherArquivo: (ev: ChangeEvent<HTMLInputElement>) => void;
  onRemoverFoto: () => void;
  onAbrirAlterarSenha?: () => void;
}

/** Parte apresentacional da tela Meu perfil (facilita renderização em testes unitários sem rede). */
export function ConteudoMeuPerfil({
  dados,
  fuso,
  fotoUrl,
  podeTrocarFoto,
  salvandoFoto,
  erroFoto,
  onLimparErroFoto,
  onEscolherArquivo,
  onRemoverFoto,
  onAbrirAlterarSenha,
}: ConteudoMeuPerfilProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const perfilRotulo = dados.perfil_nome?.trim() || (dados.perfil ? rotuloDoPerfil(dados.perfil as Parameters<typeof rotuloDoPerfil>[0]) : '—');
  const ultimoAcessoTexto = dados.ultimo_acesso_em ? formatDateTimeFull(dados.ultimo_acesso_em, fuso) : '—';
  const empresaTexto = dados.empresa.codigo ? `${dados.empresa.nome} (${dados.empresa.codigo})` : dados.empresa.nome;
  const temFoto = Boolean(fotoUrl) || dados.avatar.tipo === 'foto';

  return (
    <div data-testid="tela-meu-perfil" className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title="Meu perfil" />

      {erroFoto && (
        <div data-testid="meu-perfil.erro-foto" aria-live="assertive">
          <Notice tone="danger" onClose={onLimparErroFoto}>
            {erroFoto}
          </Notice>
        </div>
      )}

      <Panel>
        <div className="flex flex-col gap-5">
          {/* Cabeçalho com avatar circular 60 px + nome uma única vez (zero redundâncias) */}
          <div className="flex items-center gap-4 border-b border-line-2 pb-4">
            <div className="relative shrink-0">
              <span
                data-testid="meu-perfil.avatar"
                aria-hidden="true"
                className="flex h-[60px] w-[60px] items-center justify-center overflow-hidden rounded-full bg-accent text-[20px] font-bold text-on-accent"
              >
                {fotoUrl ? (
                  <img src={fotoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  iniciais(dados.nome || perfilRotulo)
                )}
              </span>
              {podeTrocarFoto && (
                <button
                  type="button"
                  data-testid="meu-perfil.avatar-botao"
                  disabled={salvandoFoto}
                  aria-label="Alterar foto de perfil"
                  title="Alterar foto de perfil"
                  onClick={() => inputRef.current?.click()}
                  className="absolute -right-1 -bottom-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-accent-ink shadow-sm hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
                >
                  <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 7.5A1.5 1.5 0 0 1 4 6h1.6l1.1-1.5A1.5 1.5 0 0 1 7.9 4h4.2a1.5 1.5 0 0 1 1.2.5L14.4 6H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-7Z" />
                    <circle cx="10" cy="11" r="2.75" />
                  </svg>
                </button>
              )}
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg"
                data-testid="meu-perfil.input-foto"
                className="sr-only"
                aria-label="Selecionar foto de perfil"
                onChange={onEscolherArquivo}
              />
            </div>
            <div className="min-w-0">
              <h2 data-testid="meu-perfil.nome" className="m-0 truncate text-[17px] font-bold text-accent-ink">
                {dados.nome}
              </h2>
            </div>
          </div>

          {/* Grade com E-mail de acesso folgado (2.2fr 1.2fr 1fr) + Empresa ativa abaixo */}
          <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-[2.2fr_1.2fr_1fr]">
            <div className="min-w-0">
              <dt className="mb-1 text-[12px] font-semibold tracking-[0.04em] text-accent-ink uppercase">E-mail de acesso</dt>
              <dd data-testid="meu-perfil.email" className="m-0 break-words text-[15px] font-medium text-ink">
                {dados.email || '—'}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="mb-1 text-[12px] font-semibold tracking-[0.04em] text-accent-ink uppercase">Perfil de acesso</dt>
              <dd data-testid="meu-perfil.perfil" className="m-0 text-[15px] font-medium text-ink">
                {perfilRotulo}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="mb-1 text-[12px] font-semibold tracking-[0.04em] text-accent-ink uppercase">Último acesso</dt>
              <dd data-testid="meu-perfil.ultimo-acesso" className="m-0 text-[15px] font-medium text-ink tabular-nums">
                {ultimoAcessoTexto}
              </dd>
            </div>
            <div className="min-w-0 md:col-span-3">
              <dt className="mb-1 text-[12px] font-semibold tracking-[0.04em] text-accent-ink uppercase">Empresa ativa</dt>
              <dd data-testid="meu-perfil.empresa" className="m-0 text-[15px] font-medium text-ink">
                {empresaTexto || '—'}
              </dd>
            </div>
          </dl>
        </div>
      </Panel>

      {/* Cartão Filiais vinculadas */}
      <Panel title={`Filiais vinculadas · ${dados.filiais.length}`}>
        {dados.filiais.length === 0 ? (
          <p data-testid="meu-perfil.filiais-vazio" className="m-0 py-2 text-[13px] text-ink-2">
            Nenhuma filial vinculada.
          </p>
        ) : (
          <TableScroll minWidth={640}>
            <table data-testid="meu-perfil.filiais" className="w-full table-auto border-collapse text-[13px]">
              <thead>
                <tr>
                  <th scope="col" className={cx(th, 'w-[1%] whitespace-nowrap')}>Código</th>
                  <th scope="col" className={th}>Filial</th>
                  <th scope="col" className={cx(th, 'w-[1%] whitespace-nowrap')}>CNPJ</th>
                  <th scope="col" className={cx(th, 'w-[1%] whitespace-nowrap')}>Cidade / UF</th>
                  <th scope="col" className={cx(th, 'w-[1%] whitespace-nowrap')}>Papel</th>
                </tr>
              </thead>
              <tbody>
                {dados.filiais.map((f) => (
                  <tr key={f.id} data-testid={`meu-perfil.filial-${f.codigo}`} className="even:bg-linha-alternada">
                    <td className={cx(td, 'w-[1%] font-mono whitespace-nowrap tabular-nums')}>{f.codigo || '—'}</td>
                    <td className={cx(td, 'font-medium text-ink')}>{f.nome}</td>
                    <td className={cx(td, 'w-[1%] whitespace-nowrap tabular-nums')}>{formatarCnpjPerfil(f.cnpj)}</td>
                    <td className={cx(td, 'w-[1%] whitespace-nowrap')}>{formatarCidadeUfPerfil(f)}</td>
                    <td className={cx(td, 'w-[1%] whitespace-nowrap')}>{f.papel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      {/* Barra única de ações embaixo, sempre acima do rodapé institucional azul escuro */}
      <RodapeFixo testId="meu-perfil.rodape" rotulo="Ações do perfil">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          {podeTrocarFoto && (
            <Button
              variant="primary"
              data-testid="meu-perfil.alterar-foto"
              disabled={salvandoFoto}
              onClick={() => inputRef.current?.click()}
            >
              {salvandoFoto ? 'Salvando…' : 'Alterar foto'}
            </Button>
          )}
          {onAbrirAlterarSenha && (
            <Button data-testid="meu-perfil.alterar-senha" onClick={onAbrirAlterarSenha}>
              Alterar senha
            </Button>
          )}
          <Link
            href={INICIO_DO_BKO}
            data-testid="meu-perfil.voltar-inicio"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-4 text-[15px] font-semibold text-ink no-underline transition-colors hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-[42px]"
          >
            Voltar ao início
          </Link>
          {podeTrocarFoto && temFoto && (
            <Button
              variant="danger"
              data-testid="meu-perfil.remover-foto"
              className="ml-auto"
              disabled={salvandoFoto}
              onClick={onRemoverFoto}
            >
              Remover foto
            </Button>
          )}
        </div>
      </RodapeFixo>
    </div>
  );
}

export function PerfilPage() {
  const sessao = useSessao();
  const me = useMe();
  const qc = useQueryClient();
  const avisar = useToast();
  const perfilQuery = useMeuPerfil();
  const arquivoId = perfilQuery.data?.avatar.tipo === 'foto' ? perfilQuery.data.avatar.arquivo_id : null;
  const fotoUrl = useUrlDoBlob(useFotoPerfilBlob(arquivoId));
  const [salvandoFoto, setSalvandoFoto] = useState(false);
  const [erroFoto, setErroFoto] = useState<string | null>(null);
  const [senhaAberta, setSenhaAberta] = useState(false);

  const user = sessao.user;
  const fuso = MODO_API === 'demo' ? (me.data?.tenant.timezone ?? DEFAULT_TZ) : (user?.fuso ?? DEFAULT_TZ);
  const trocaSenha = user ? trocaDeSenhaDoBko(user) : undefined;

  if (MODO_API === 'v1' && perfilQuery.isPending) {
    return <LoadingBlock label="Carregando seu perfil…" />;
  }
  if (MODO_API === 'v1' && perfilQuery.isError) {
    return <ErrorBlock message={errorMessage(perfilQuery.error)} onRetry={() => void perfilQuery.refetch()} />;
  }

  const dadosFallback: MeuPerfilResposta = {
    id: user?.id ?? '00000000-0000-4000-8000-000000000000',
    nome: user?.name ?? '',
    email: user?.email ?? '',
    perfil: user?.perfil ?? '',
    perfil_nome: user?.perfil ? rotuloDoPerfil(user.perfil) : null,
    ultimo_acesso_em: null,
    empresa: {
      id: user?.tenant_id ?? '00000000-0000-4000-8000-000000000000',
      nome: MODO_API === 'demo' ? (me.data?.tenant.name ?? '') : (user?.empresa ?? ''),
      codigo: null,
    },
    avatar: { tipo: 'iniciais', avatar_codigo: null, arquivo_id: null },
    filiais: [],
  };

  const dados = perfilQuery.data ?? dadosFallback;

  const aoEscolherArquivo = async (ev: ChangeEvent<HTMLInputElement>) => {
    const arquivo = ev.target.files?.[0];
    ev.target.value = '';
    if (!arquivo || salvandoFoto) return;
    setErroFoto(null);
    const erroValidacao = validarArquivoFotoPerfil(arquivo);
    if (erroValidacao) {
      setErroFoto(erroValidacao);
      return;
    }
    setSalvandoFoto(true);
    try {
      const blobJpeg = await prepararBlobFotoPerfil(arquivo);
      await enviarFotoMeuPerfil(dados.id, blobJpeg);
      await qc.invalidateQueries({ queryKey: QK_MEU_PERFIL });
      avisar('success', 'Foto de perfil atualizada.');
    } catch (e) {
      setErroFoto(errorMessage(e));
    } finally {
      setSalvandoFoto(false);
    }
  };

  const aoRemoverFoto = async () => {
    if (salvandoFoto) return;
    setErroFoto(null);
    setSalvandoFoto(true);
    try {
      await removerFotoMeuPerfil(dados.id);
      await qc.invalidateQueries({ queryKey: QK_MEU_PERFIL });
      avisar('success', 'Foto de perfil removida.');
    } catch (e) {
      setErroFoto(errorMessage(e));
    } finally {
      setSalvandoFoto(false);
    }
  };

  return (
    <>
      <ConteudoMeuPerfil
        dados={dados}
        fuso={fuso}
        fotoUrl={fotoUrl}
        podeTrocarFoto={MODO_API === 'v1'}
        salvandoFoto={salvandoFoto}
        erroFoto={erroFoto}
        onLimparErroFoto={() => setErroFoto(null)}
        onEscolherArquivo={(ev) => void aoEscolherArquivo(ev)}
        onRemoverFoto={() => void aoRemoverFoto()}
        onAbrirAlterarSenha={trocaSenha ? () => setSenhaAberta(true) : undefined}
      />
      {trocaSenha && (
        <GavetaTrocarSenha
          aberta={senhaAberta}
          troca={trocaSenha}
          onFechar={() => setSenhaAberta(false)}
          onTrocada={(mostrar) => {
            setSenhaAberta(false);
            if (mostrar) avisar('success', TEXTOS_TROCAR_SENHA.trocada);
          }}
        />
      )}
    </>
  );
}
