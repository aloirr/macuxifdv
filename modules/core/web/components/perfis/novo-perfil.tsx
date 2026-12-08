'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Cargo } from '@macuxi/platform-sdk';
import { api, ApiRequestError, errorMessage } from '@macuxi/platform-sdk/web';
import { ErrorBlock, JanelaCadastro, LoadingBlock, Notice, useToast } from '@macuxi/ui/web';
import { CODIGO_REPETIDO, MENSAGEM_NOME_OBRIGATORIO, MENSAGEM_PERFIL_REPETIDO, PerfilDetalheV2Schema } from '../../../contracts';
import { MENSAGEM_CARGO_OBRIGATORIO } from '../../../contracts/cargos';
import { frasesDaRecusa } from '../../lib/perfis';
import { urlDaJanelaDePerfil } from '../../lib/parametros-url';
import { ehSemConexao, origemDoValor, SEM_CONEXAO } from '../../lib/perfis-tabela';
import { useModelosDePerfil, usePerfisV2 } from '../../lib/queries';
import { IdentificacaoDoPerfil, SeletorDeOrigem } from './cabecalho-perfil';

export interface PropsNovoPerfil {
  onClose?: () => void;
  onCriado?: (codigo: string) => void;
}

/**
 * "Novo perfil" em `JanelaCadastro` sobre a lista (FDV-UI-01; ADR 0073 §4.2): Nome, Cargo e cópia opcional de outro perfil
 * ativo da empresa ou modelo oficial (zero presets não autorizados). Criado, atualiza a lista ao fundo e transiciona na
 * própria janela para configurar as permissões do perfil recém-criado sem perder o contexto.
 */
export function NovoPerfil({ onClose, onCriado }: PropsNovoPerfil = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const [nome, setNome] = useState('');
  const [cargo, setCargo] = useState<Cargo | ''>('');
  const [origem, setOrigem] = useState('');
  const [tentou, setTentou] = useState(false);
  const [erro, setErro] = useState<string[]>([]);
  // o id nasce no aparelho: repetir o envio devolve o mesmo perfil (idempotente)
  const [id] = useState(() => crypto.randomUUID());

  const lista = usePerfisV2();
  const modelos = useModelosDePerfil();
  const fechar = onClose ?? (() => router.replace(urlDaJanelaDePerfil(pathname, params, { tipo: 'fechar' }), { scroll: false }));
  const abrirEdicao = onCriado ?? ((codigo: string) => router.replace(urlDaJanelaDePerfil(pathname, params, { tipo: 'editar', codigo }), { scroll: false }));

  const criar = useMutation({
    mutationFn: async () => {
      const copiar_de = origemDoValor(origem);
      return PerfilDetalheV2Schema.parse(await api('/core/perfis', { method: 'POST', body: { id, nome: nome.trim(), cargo, ...(copiar_de ? { copiar_de } : {}) } }));
    },
    onSuccess: async (d) => {
      qc.setQueryData(['core', 'perfis', d.perfil.codigo], d);
      await qc.invalidateQueries({ queryKey: ['core', 'perfis'], exact: true });
      toast('success', 'Perfil criado. Marque as permissões e salve.');
      abrirEdicao(d.perfil.codigo);
    },
    onError: (e) => {
      if (e instanceof ApiRequestError && e.code === CODIGO_REPETIDO) setErro([MENSAGEM_PERFIL_REPETIDO]);
      else if (e instanceof ApiRequestError && e.status === 422) setErro(frasesDaRecusa(e.details, e.message));
      else setErro([ehSemConexao(e) ? SEM_CONEXAO : 'Não foi possível criar agora. Tente de novo.']);
    },
  });

  const enviar = () => {
    setTentou(true);
    setErro([]);
    if (nome.trim() === '' || cargo === '') return;
    criar.mutate();
  };

  const alterado = nome.trim() !== '' || cargo !== '' || origem !== '';

  return (
    <JanelaCadastro
      open
      titulo="Novo perfil de acesso"
      tamanho="media"
      alterado={alterado}
      salvando={criar.isPending}
      salvarDesligado={lista.isPending || lista.isError}
      aoSalvar={enviar}
      onClose={fechar}
      testId="perfil.novo"
    >
      {lista.isPending ? (
        <LoadingBlock label="Carregando os perfis…" />
      ) : lista.isError ? (
        <ErrorBlock message={ehSemConexao(lista.error) ? SEM_CONEXAO : errorMessage(lista.error)} onRetry={() => void lista.refetch()} />
      ) : (
        <div className="flex w-full flex-col gap-4" data-testid="perfil.novo.formulario">
          <IdentificacaoDoPerfil
            nome={nome}
            cargo={cargo}
            onNome={(v) => {
              setErro([]);
              setNome(v);
            }}
            onCargo={(v) => {
              setErro([]);
              setCargo(v);
            }}
            erroNome={tentou && nome.trim() === '' ? MENSAGEM_NOME_OBRIGATORIO : null}
            erroCargo={tentou && cargo === '' ? MENSAGEM_CARGO_OBRIGATORIO : null}
            idNome="perfil-novo-nome"
          />
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Copiar permissões de (opcional)
            <SeletorDeOrigem valor={origem} onChange={setOrigem} perfis={(lista.data ?? []).filter((p) => p.ativo)} modelos={modelos.data ?? []} vazio="Começar sem permissões" testId="perfil.novo.copiar" />
          </label>
          {erro.length > 0 && (
            <Notice tone="danger">
              <span data-testid="perfil.novo.erro">{erro.join(' ')}</span>
            </Notice>
          )}
        </div>
      )}
    </JanelaCadastro>
  );
}
