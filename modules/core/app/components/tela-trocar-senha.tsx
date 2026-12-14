/**
 * "Trocar senha" no Perfil (T-0178 / APP-UI-04; RF-CORE-01; RN-CORE-32 e RN-CORE-34; docs/design/trocar-senha/spec.md).
 * Exporta `FolhaTrocarSenha` (superfície `Folha` com `evitarTeclado` e `rodapeFixo` F12 sobre o Perfil) e mantém
 * `TelaTrocarSenha` 100% compatível para a rota `/trocar-senha`. Só online; a senha só vive na memória enquanto aberto e some ao sair.
 * `trocar` chama a API (o shell liga a `trocarMinhaSenha` e salva a sessão nova); em caso de erro LANÇA o erro HTTP do cliente
 * do app, com `codigo` (`CREDENCIAIS_INVALIDAS`, `RN-CORE-32`, `RN-CORE-34`, `MUITAS_TENTATIVAS`, `USUARIO_BLOQUEADO`...),
 * `detalhes` e `status`; sem rede, o `ErroSemConexao` do SDK. Sucesso: `aoConcluir` (o shell volta ao Perfil e mostra "Senha trocada.").
 * testIDs: trocar-senha.tela / trocar-senha.folha, .atual, .esqueci, .nova, .repita, .regras, .salvar, .cancelar, .fechar, .aviso, .sucesso (e `<campo>.olho`).
 */
import {
  Banner,
  BARRA_DE_ACOES,
  BarraDeAcoes,
  Botao,
  CampoSenha,
  CAMPO_REPITA_A_SENHA,
  CAMPO_SENHA_NOVA,
  Folha,
  RegrasDaSenha,
  Screen,
} from '@macuxi/ui/mobile';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View, type TextInput } from 'react-native';

import {
  mensagemDaSenha,
  repeticaoDaSenha,
  SENHA_MIN_CARACTERES,
  faltasNaSenha,
  TEXTOS_ESQUECI,
  TEXTOS_TROCAR_SENHA,
  erroDaTrocaVoluntaria,
  precheckDaTrocaVoluntaria,
  type ErroDaTrocaVoluntaria,
} from '../../contracts';
import { entradaCompacta } from './entrada-compacta';
import { estilosDeAcesso } from './estilos-de-acesso';

export interface PropsTelaTrocarSenha {
  /** O app sabe que está online. Sem rede, o aviso aparece antes de tocar em Salvar (o botão continua ativo). */
  online: boolean;
  /** Troca a senha; lança o erro HTTP em caso de falha (ver o cabeçalho). */
  trocar: (corpo: { senha_atual: string; senha_nova: string }) => Promise<void>;
  aoConcluir: () => void;
  /** Abre o "Esqueci a senha" dentro do app. */
  aoEsqueci: () => void;
}

export interface PropsFolhaTrocarSenha extends PropsTelaTrocarSenha {
  visivel: boolean;
  onFechar: () => void;
}

function useFormularioTrocarSenha({
  online,
  trocar,
  aoConcluir,
  ativo,
}: Pick<PropsTelaTrocarSenha, 'online' | 'trocar' | 'aoConcluir'> & { ativo: boolean }) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [olhoAtual, setOlhoAtual] = useState(false);
  const [olhoNova, setOlhoNova] = useState(false);
  const [olhoRepita, setOlhoRepita] = useState(false);
  const [tentou, setTentou] = useState(false);
  const [atualComErro, setAtualComErro] = useState(false);
  const [aviso, setAviso] = useState<ErroDaTrocaVoluntaria | null>(null);
  const [sucesso, setSucesso] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const atual$ = useRef<TextInput>(null);
  const nova$ = useRef<TextInput>(null);
  const repita$ = useRef<TextInput>(null);

  const limpar = useCallback(() => {
    setAtual('');
    setNova('');
    setRepetida('');
    setOlhoAtual(false);
    setOlhoNova(false);
    setOlhoRepita(false);
    setTentou(false);
    setAtualComErro(false);
    setAviso(null);
    setSucesso(false);
  }, []);

  useEffect(() => {
    if (!ativo) limpar();
  }, [ativo, limpar]);

  const faltas = faltasNaSenha(nova);
  const repeticao = repeticaoDaSenha(nova, repetida);
  const destacar = tentou && (faltas.length > 0 || repeticao !== 'igual');
  const focar = (campo: 'atual' | 'nova' | 'repita' | null) =>
    (campo === 'atual'
      ? atual$
      : campo === 'nova'
        ? nova$
        : campo === 'repita'
          ? repita$
          : null
    )?.current?.focus();
  const editar = (f: (v: string) => void) => (v: string) => {
    setAviso(null);
    setSucesso(false);
    f(v);
  };

  // o aviso de "sem internet" vale já ao abrir; o de uma tentativa o substitui
  const avisoNoTopo: ErroDaTrocaVoluntaria | null =
    aviso ?? (online || sucesso ? null : { texto: TEXTOS_TROCAR_SENHA.semInternet, tom: 'warning', acao: 'ficar' });

  const salvar = async () => {
    if (salvando) return;
    setTentou(true);
    setAviso(null);
    setSucesso(false);
    const p = precheckDaTrocaVoluntaria(atual, nova, repetida);
    setAtualComErro(p.atualVazia);
    if (!p.ok) {
      focar(p.foco);
      return;
    }
    setSalvando(true);
    try {
      await trocar({ senha_atual: atual, senha_nova: nova });
      setAtual('');
      setNova('');
      setRepetida('');
      setTentou(false);
      setAtualComErro(false);
      setSucesso(true);
      aoConcluir();
    } catch (x) {
      const e = erroDaTrocaVoluntaria(x, nova);
      setAviso(e.texto ? e : null);
      if (e.acao === 'limpar_atual') {
        setAtual('');
        setAtualComErro(true);
        focar('atual');
      } else if (e.acao === 'limpar_novas') {
        setNova('');
        setRepetida('');
        setTentou(false);
        focar('nova');
      }
    } finally {
      setSalvando(false);
    }
  };

  return {
    atual,
    setAtual,
    nova,
    setNova,
    repetida,
    setRepetida,
    olhoAtual,
    setOlhoAtual,
    olhoNova,
    setOlhoNova,
    olhoRepita,
    setOlhoRepita,
    atualComErro,
    setAtualComErro,
    avisoNoTopo,
    sucesso,
    salvando,
    faltas,
    repeticao,
    destacar,
    atual$,
    nova$,
    repita$,
    editar,
    salvar,
    limpar,
  };
}

function CamposTrocarSenha({
  form,
  aoEsqueci,
  autoFocusAtual,
}: {
  form: ReturnType<typeof useFormularioTrocarSenha>;
  aoEsqueci: () => void;
  autoFocusAtual?: boolean;
}) {
  return (
    <>
      {form.sucesso ? (
        <Banner tone="success" icon="check" testID="trocar-senha.sucesso" anunciar>
          {TEXTOS_TROCAR_SENHA.trocada}
        </Banner>
      ) : null}
      {form.avisoNoTopo?.texto ? (
        <Banner
          tone={form.avisoNoTopo.tom}
          icon={form.avisoNoTopo.tom === 'warning' ? 'wifiOff' : 'alert'}
          testID="trocar-senha.aviso"
          anunciar
        >
          {form.avisoNoTopo.texto}
        </Banner>
      ) : null}

      <CampoSenha
        rotulo={TEXTOS_TROCAR_SENHA.senhaAtual}
        obrigatorio
        valor={form.atual}
        aoMudar={form.editar((v) => {
          form.setAtual(v);
          form.setAtualComErro(false);
        })}
        visivel={form.olhoAtual}
        aoAlternar={() => form.setOlhoAtual((x) => !x)}
        finalidade="login"
        erro={form.atualComErro}
        testID="trocar-senha.atual"
        inputRef={form.atual$}
        autoFocus={autoFocusAtual}
        returnKeyType="next"
        onSubmitEditing={() => form.nova$.current?.focus()}
      />
      <Pressable
        testID="trocar-senha.esqueci"
        accessibilityRole="button"
        accessibilityLabel={TEXTOS_ESQUECI.titulo}
        disabled={form.salvando}
        accessibilityState={{ disabled: form.salvando }}
        onPress={aoEsqueci}
        style={[estilosDeAcesso.link, { alignSelf: 'flex-end' }]}
      >
        <Text style={estilosDeAcesso.linkTexto}>{TEXTOS_ESQUECI.titulo}</Text>
      </Pressable>

      <CampoSenha
        rotulo={CAMPO_SENHA_NOVA}
        obrigatorio
        valor={form.nova}
        aoMudar={form.editar(form.setNova)}
        visivel={form.olhoNova}
        aoAlternar={() => form.setOlhoNova((x) => !x)}
        finalidade="criacao"
        erro={form.destacar && form.faltas.length > 0}
        testID="trocar-senha.nova"
        inputRef={form.nova$}
        returnKeyType="next"
        onSubmitEditing={() => form.repita$.current?.focus()}
      />
      <CampoSenha
        rotulo={CAMPO_REPITA_A_SENHA}
        obrigatorio
        valor={form.repetida}
        aoMudar={form.editar(form.setRepetida)}
        visivel={form.olhoRepita}
        aoAlternar={() => form.setOlhoRepita((x) => !x)}
        finalidade="criacao"
        erro={form.destacar && form.repeticao !== 'igual'}
        testID="trocar-senha.repita"
        inputRef={form.repita$}
        returnKeyType="done"
        onSubmitEditing={() => void form.salvar()}
      />

      <RegrasDaSenha
        faltas={form.faltas}
        minimo={SENHA_MIN_CARACTERES}
        resumo={mensagemDaSenha(form.faltas, form.nova) ?? undefined}
        repeticao={form.repeticao}
        destacar={form.destacar}
        testID="trocar-senha.regras"
      />
    </>
  );
}

/**
 * Superfície modal `Folha` reutilizável para troca de senha (APP-UI-04): sobe com o teclado (`evitarTeclado`),
 * botões juntos no rodapé fixo (ordem F12: Salvar à esquerda, Cancelar à direita) e `aoEsqueci` que fecha a folha antes de navegar.
 */
export function FolhaTrocarSenha({ visivel, onFechar, online, trocar, aoConcluir, aoEsqueci }: PropsFolhaTrocarSenha) {
  const form = useFormularioTrocarSenha({ online, trocar, aoConcluir, ativo: visivel });
  const { width, fontScale } = useWindowDimensions();
  const { alturaNoCelular, respiro } = BARRA_DE_ACOES;
  // Mesma distribuição da barra de ações. A Folha já mede o teclado e os próprios recuos.
  const largura = Math.max(0, width - 2 * respiro.lados);
  const acao = { flexBasis: '40%', flexGrow: 1, minWidth: Math.min(2 * alturaNoCelular * fontScale + 32, largura) } as const;
  const fechar = () => {
    if (form.salvando) return;
    form.limpar();
    onFechar();
  };
  const lidarEsqueci = () => {
    if (form.salvando) return;
    form.limpar();
    onFechar();
    aoEsqueci();
  };
  return (
    <Folha
      visivel={visivel}
      onFechar={fechar}
      onVoltar={fechar}
      titulo={TEXTOS_TROCAR_SENHA.titulo}
      fechar={{ rotulo: 'Fechar', testID: 'trocar-senha.fechar' }}
      rotuloFechar="Fechar troca de senha"
      evitarTeclado
      testID="trocar-senha.folha"
      rodapeFixo={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: respiro.entre }}>
          <Botao
            testID="trocar-senha.salvar"
            rotulo={form.salvando ? TEXTOS_TROCAR_SENHA.salvando : TEXTOS_TROCAR_SENHA.salvar}
            nivel="principal"
            alto
            quebrarLinha
            style={acao}
            ocupado={form.salvando}
            onPress={() => void form.salvar()}
          />
          <Botao testID="trocar-senha.cancelar" rotulo="Cancelar" alto quebrarLinha style={acao} desligado={form.salvando} onPress={fechar} />
        </View>
      }
    >
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <CamposTrocarSenha form={form} aoEsqueci={lidarEsqueci} />
      </View>
    </Folha>
  );
}

export function TelaTrocarSenha({ online, trocar, aoConcluir, aoEsqueci }: PropsTelaTrocarSenha) {
  const form = useFormularioTrocarSenha({ online, trocar, aoConcluir, ativo: true });
  const recuperar = () => {
    if (form.salvando) return;
    // A recuperação é empilhada sobre esta tela, que continua montada até o retorno.
    form.limpar();
    aoEsqueci();
  };
  return (
    <Screen
      compacta
      adaptarAltura
      contentStyle={entradaCompacta.corpo}
      gap={16}
      cabecalho={{ titulo: TEXTOS_TROCAR_SENHA.titulo, voltar: { label: TEXTOS_TROCAR_SENHA.voltarAoPerfil, fallback: '/profile' } }}
      testID="trocar-senha.tela"
      rodape={
        <View style={entradaCompacta.acoesRecuperacao}>
          <BarraDeAcoes
            acoes={[{
              id: 'salvar',
              testID: 'trocar-senha.salvar',
              rotulo: form.salvando ? TEXTOS_TROCAR_SENHA.salvando : TEXTOS_TROCAR_SENHA.salvar,
              papel: 'principal',
              carregando: form.salvando,
              aoAcionar: () => void form.salvar(),
            }]}
          />
        </View>
      }
    >
      <CamposTrocarSenha form={form} aoEsqueci={recuperar} autoFocusAtual />
    </Screen>
  );
}
