'use client';

import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { formatarDocumento } from '@macuxi/comum/documento';
import { ConsultaCnpjRespostaSchema, GravarDadosCadastraisEmpresaSchema } from '@macuxi/platform-sdk';
import { useAmbiente, usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  BarraDeAcoes,
  Button,
  ErrorBlock,
  JanelaCadastro,
  LoadingBlock,
  Notice,
  Panel,
  RESERVA_DA_BARRA_WEB,
  TextField,
} from '@macuxi/ui/web';
import {
  EmpresaCadastroGravarRespostaSchema,
  EmpresaCadastroGravarSchema,
  EmpresaDadosSchema,
  type EmpresaCadastroGravar,
  type EmpresaDados,
} from '../../../contracts';

import { completarCadastro } from '../../lib/empresa-bko';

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
} satisfies Record<keyof EmpresaCadastroGravar, string>;
const campos = EmpresaCadastroGravarSchema.keyof().options;

function Editar({ dados, fechar, salvo }: { dados: EmpresaDados; fechar: () => void; salvo: () => void }) {
  const [form, setForm] = useState<EmpresaCadastroGravar>(() =>
    EmpresaCadastroGravarSchema.parse(Object.fromEntries(campos.map((campo) => [campo, dados[campo]]))),
  );
  const [erros, setErros] = useState<Partial<Record<keyof EmpresaCadastroGravar, string>>>({});
  const receita = useMutation({
    mutationFn: async () =>
      ConsultaCnpjRespostaSchema.parse(await api('/core/empresa/cadastro/receita', { method: 'POST' })),
    onSuccess: (r) => setForm((atual) => completarCadastro(atual, r)),
  });
  const gravar = useMutation({
    mutationFn: async (corpo: EmpresaCadastroGravar) =>
      EmpresaCadastroGravarRespostaSchema.parse(
        await api('/core/empresa/cadastro', { method: 'PUT', body: corpo }),
      ),
    onSuccess: salvo,
  });
  const alterado = campos.some((c) => (form[c] ?? '') !== (dados[c] ?? ''));
  const salvar = () => {
    const entrada = GravarDadosCadastraisEmpresaSchema.safeParse(form);
    const corpo = entrada.success ? EmpresaCadastroGravarSchema.safeParse(entrada.data) : entrada;
    if (!corpo.success) {
      setErros(Object.fromEntries(corpo.error.issues.map((i) => [i.path[0], i.message])));
      return;
    }
    gravar.mutate(corpo.data);
  };
  return (
    <JanelaCadastro
      open
      tamanho="media"
      titulo="Editar dados cadastrais"
      alterado={alterado}
      salvando={gravar.isPending}
      salvarDesligado={!alterado || receita.isPending}
      aoSalvar={salvar}
      onClose={fechar}
    >
      {dados.cnpj && (
        <Button disabled={receita.isPending || gravar.isPending} onClick={() => receita.mutate()}>
          Trazer dados da Receita Federal
        </Button>
      )}
      {receita.isError && <Notice tone="warning">{errorMessage(receita.error)}</Notice>}
      {receita.data?.pelo_cep?.length ? <Notice tone="info">Consulta completada pelo CEP.</Notice> : null}
      {gravar.isError && <Notice tone="danger">{errorMessage(gravar.error)}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="CNPJ" value={formatarDocumento(dados.cnpj)} readOnly />
        <TextField label="Nome fantasia" value={dados.nome_fantasia ?? ''} readOnly />
        {campos.map((campo) => (
          <div key={campo}>
            <TextField
              label={rotulos[campo]}
              value={form[campo] ?? ''}
              disabled={gravar.isPending}
              aria-invalid={!!erros[campo]}
              aria-describedby={erros[campo] ? 'erro-' + campo : undefined}
              onChange={(e) => {
                setErros({ ...erros, [campo]: undefined });
                setForm({ ...form, [campo]: e.target.value });
              }}
            />
            {erros[campo] && (
              <span id={'erro-' + campo} role="alert">
                {erros[campo]}
              </span>
            )}
          </div>
        ))}
      </div>
    </JanelaCadastro>
  );
}

function DadosDaSessao({ usuario }: { usuario: string }) {
  const ambiente = useAmbiente();
  const [editando, setEditando] = useState(false);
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
  const linhas = [
    ['Razão social', dados.razao_social],
    ['Nome fantasia', dados.nome_fantasia],
    ['CNPJ', formatarDocumento(dados.cnpj)],
    ['Inscrição estadual', dados.inscricao_estadual],
    ['Endereço', endereco],
    ['Telefone', dados.telefone],
    ['E-mail', dados.email],
    ['Fuso horário', dados.fuso],
    ['Código', dados.codigo],
  ];
  return (
    <div className={RESERVA_DA_BARRA_WEB}>
      <Panel title="Dados da empresa">
        <dl className="grid gap-4 sm:grid-cols-2">
          {linhas.map(([rotulo, valor]) => (
            <div key={rotulo}>
              <dt className="text-ink-2">{rotulo}</dt>
              <dd className={rotulo === 'Código' ? 'font-mono' : 'tabular-nums'}>{valor}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Logo">
        {logo.isError ? (
          <ErrorBlock message={errorMessage(logo.error)} onRetry={() => void logo.refetch()} />
        ) : logo.isPending ? (
          <LoadingBlock label="Carregando a logo…" />
        ) : logo.data ? (
          <img src={logo.data} alt="Logo da empresa" className="max-h-20 max-w-full" />
        ) : (
          'Sem logo cadastrada.'
        )}
      </Panel>
      <BarraDeAcoes
        acoes={[{ id: 'editar', rotulo: 'Editar', papel: 'principal', aoAcionar: () => setEditando(true) }]}
      />
      {editando && (
        <Editar
          dados={dados}
          fechar={() => setEditando(false)}
          salvo={() => {
            setEditando(false);
            void q.refetch();
          }}
        />
      )}
    </div>
  );
}

export function EmpresaDadosPage() {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? <DadosDaSessao key={user.id} usuario={user.id} /> : null;
}
