'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatarDocumento } from '@macuxi/comum/documento';
import { UFS_BRASIL } from '@macuxi/comum/endereco';
import {
  ConsultaCnpjRespostaSchema,
  GravarDadosCadastraisEmpresaSchema,
  rotuloDaLogo,
  type GravarDadosCadastraisEmpresa,
} from '@macuxi/platform-sdk';
import { useAmbiente, usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  cx,
  ErrorBlock,
  JanelaCadastro,
  LoadingBlock,
  Notice,
  Panel,
  RodapeFixo,
} from '@macuxi/ui/web';
import {
  EmpresaCadastroGravarRespostaSchema,
  EmpresaDadosSchema,
  type EmpresaDados,
} from '../../../contracts';

import { completarCadastro } from '../../lib/empresa-bko';

type CampoEmpresa = keyof GravarDadosCadastraisEmpresa;
type FormEmpresa = Record<CampoEmpresa, string>;

const rotulos = {
  razao_social: 'Razão social',
  logradouro: 'Logradouro',
  numero: 'Número',
  complemento: 'Complemento',
  bairro: 'Bairro',
  municipio: 'Município',
  uf: 'UF',
  cep: 'CEP',
  telefone: 'Telefone',
  email: 'E-mail',
  inscricao_estadual: 'Inscrição estadual',
} satisfies Record<CampoEmpresa, string>;
const campos = GravarDadosCadastraisEmpresaSchema.keyof().options;
const COLUNAS_CAMPO: Readonly<Record<CampoEmpresa, string>> = {
  razao_social: 'sm:col-span-12',
  logradouro: 'sm:col-span-7',
  numero: 'sm:col-span-2',
  complemento: 'sm:col-span-3',
  bairro: 'sm:col-span-5',
  municipio: 'sm:col-span-5',
  uf: 'sm:col-span-2',
  cep: 'sm:col-span-3',
  telefone: 'sm:col-span-3',
  email: 'sm:col-span-4',
  inscricao_estadual: 'sm:col-span-2',
};

const formInicial = (dados: EmpresaDados): FormEmpresa => ({
  razao_social: dados.razao_social ?? '',
  logradouro: dados.logradouro ?? '',
  numero: dados.numero ?? '',
  complemento: dados.complemento ?? '',
  bairro: dados.bairro ?? '',
  municipio: dados.municipio ?? '',
  uf: dados.uf ?? '',
  cep: dados.cep ?? '',
  telefone: dados.telefone ?? '',
  email: dados.email ?? '',
  inscricao_estadual: dados.inscricao_estadual ?? '',
});

function Editar({ dados, fechar, salvo }: { dados: EmpresaDados; fechar: () => void; salvo: () => void }) {
  const inicial = formInicial(dados);
  const [form, setForm] = useState<FormEmpresa>(inicial);
  const [erros, setErros] = useState<Partial<Record<CampoEmpresa, string>>>({});
  const receita = useMutation({
    mutationFn: async () =>
      ConsultaCnpjRespostaSchema.parse(await api('/core/empresa/cadastro/receita', { method: 'POST' })),
    onSuccess: (r) => setForm((atual) => completarCadastro(atual, r)),
  });
  const gravar = useMutation({
    mutationFn: async (corpo: GravarDadosCadastraisEmpresa) =>
      EmpresaCadastroGravarRespostaSchema.parse(
        await api('/core/empresa/cadastro', { method: 'PUT', body: corpo }),
      ),
    onSuccess: salvo,
  });
  const alterado = campos.some((c) => form[c] !== inicial[c]);
  const salvar = () => {
    const corpo = GravarDadosCadastraisEmpresaSchema.safeParse(form);
    if (!corpo.success) {
      const mapa: Partial<Record<CampoEmpresa, string>> = {};
      for (const issue of corpo.error.issues) {
        const campo = issue.path[0] as CampoEmpresa | undefined;
        if (campo && !mapa[campo]) mapa[campo] = issue.message;
      }
      setErros(mapa);
      return;
    }
    gravar.mutate(corpo.data);
  };
  const mudar = (campo: CampoEmpresa, valor: string) => {
    setErros((atual) => ({ ...atual, [campo]: undefined }));
    setForm((atual) => ({ ...atual, [campo]: valor }));
  };
  return (
    <JanelaCadastro
      open
      tamanho="grande"
      titulo="Editar dados cadastrais"
      alterado={alterado}
      salvando={gravar.isPending}
      salvarDesligado={!alterado || receita.isPending}
      aoSalvar={salvar}
      onClose={fechar}
      testId="empresa-dados.janela"
    >
      <div className="flex flex-col gap-4">
        {receita.isError && <Notice tone="warning">{errorMessage(receita.error)}</Notice>}
        {gravar.isError && <Notice tone="danger">{errorMessage(gravar.error)}</Notice>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <CampoFormulario rotulo="CNPJ" className="sm:col-span-4">
            <input value={formatarDocumento(dados.cnpj)} disabled readOnly className={CLASSE_CAMPO} />
          </CampoFormulario>
          <CampoFormulario rotulo="Nome fantasia" className="sm:col-span-8">
            <input value={dados.nome_fantasia ?? ''} disabled readOnly className={CLASSE_CAMPO} />
          </CampoFormulario>
          {campos.map((campo) => (
            <CampoFormulario
              key={campo}
              rotulo={rotulos[campo]}
              opcional={campo !== 'razao_social'}
              erro={erros[campo]}
              className={cx(COLUNAS_CAMPO[campo])}
            >
              {campo === 'uf' ? (
                <select
                  value={form.uf}
                  disabled={gravar.isPending}
                  aria-invalid={!!erros.uf || undefined}
                  onChange={(e) => mudar('uf', e.target.value)}
                  className={CLASSE_CAMPO}
                >
                  <option value="" />
                  {UFS_BRASIL.map((uf) => (
                    <option key={uf} value={uf}>
                      {uf}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form[campo]}
                  type={campo === 'email' ? 'email' : campo === 'telefone' ? 'tel' : 'text'}
                  disabled={gravar.isPending}
                  aria-invalid={!!erros[campo] || undefined}
                  onChange={(e) => mudar(campo, e.target.value)}
                  className={CLASSE_CAMPO}
                />
              )}
            </CampoFormulario>
          ))}
        </div>
        {dados.cnpj && (
          <div className="flex justify-end border-t border-line pt-3">
            <Button
              type="button"
              data-salvar="false"
              disabled={receita.isPending || gravar.isPending}
              onClick={() => receita.mutate()}
            >
              {receita.isPending ? 'Buscando na Receita…' : 'Buscar na Receita'}
            </Button>
          </div>
        )}
      </div>
    </JanelaCadastro>
  );
}

function DadosDaSessao({ usuario, editarInicial = false }: { usuario: string; editarInicial?: boolean }) {
  const qc = useQueryClient();
  const ambiente = useAmbiente();
  const [editando, setEditando] = useState(editarInicial);
  const q = useQuery({
    queryKey: ['core', 'empresa-dados', usuario],
    queryFn: async () => EmpresaDadosSchema.parse(await api('/core/empresa/dados')),
  });
  const logo = useQuery({
    queryKey: ['core', 'empresa-logo', usuario],
    queryFn: async () => (await ambiente.logoDaEmpresa?.()) ?? null,
  });
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingBlock label="Carregando a empresa…" />;
  const dados = q.data;
  const endereco = [
    dados.logradouro,
    dados.numero,
    dados.complemento,
    dados.bairro,
    dados.municipio,
    dados.uf,
    dados.cep,
  ]
    .filter(Boolean)
    .join(', ');
  const linhas: readonly [string, string | null | undefined, string][] = [
    ['Razão social', dados.razao_social, 'sm:col-span-6'],
    ['Nome fantasia', dados.nome_fantasia, 'sm:col-span-6'],
    ['CNPJ', formatarDocumento(dados.cnpj), 'sm:col-span-4'],
    ['Inscrição estadual', dados.inscricao_estadual, 'sm:col-span-4'],
    ['Código', dados.codigo, 'sm:col-span-2'],
    ['Fuso horário', dados.fuso, 'sm:col-span-2'],
    ['Endereço', endereco, 'sm:col-span-6'],
    ['Telefone', dados.telefone, 'sm:col-span-3'],
    ['E-mail', dados.email, 'sm:col-span-3'],
  ];
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <Panel title="Dados da empresa">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          {linhas.map(([rotulo, valor, col]) => (
            <div key={rotulo} className={cx('min-w-0', col)}>
              <dt className="text-ink-2">{rotulo}</dt>
              <dd className={rotulo === 'Código' ? 'font-mono break-words' : 'tabular-nums break-words'}>{valor || '—'}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      {logo.isError ? (
        <Panel title="Logo">
          <ErrorBlock message={errorMessage(logo.error)} onRetry={() => void logo.refetch()} />
        </Panel>
      ) : logo.data ? (
        <Panel title="Logo">
          <img src={logo.data} alt={rotuloDaLogo(dados.razao_social)} className="max-h-20 max-w-full" />
        </Panel>
      ) : null}
      <RodapeFixo testId="empresa-dados.rodape">
        <Button variant="primary" onClick={() => setEditando(true)}>
          Editar
        </Button>
      </RodapeFixo>
      {editando && (
        <Editar
          dados={dados}
          fechar={() => setEditando(false)}
          salvo={() => {
            setEditando(false);
            void qc.invalidateQueries({ queryKey: ['core', 'empresa-dados', usuario] });
          }}
        />
      )}
    </div>
  );
}

export function EmpresaDadosPage({ editarInicial = false }: { editarInicial?: boolean } = {}) {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? <DadosDaSessao key={user.id} usuario={user.id} editarInicial={editarInicial} /> : null;
}
