/**
 * T-0195 (ADR 0070, RN-CORE-80; especificação docs/design/t0195-atualizacao-obrigatoria.md §2.1 e §3, designer-ux):
 * - `TelaAtualizacaoApp`: depois das 24 h, a única tela do app (sem abas, sem sino, sem menu). Mesmo esqueleto e medidas da
 *   `TelaDeErro` do kit, montado com as peças dele (o kit não tem o estado ocupado nem a linha de estado). Voltar do Android
 *   fecha o app, como na raiz de qualquer pilha;
 * - `BlocoAtualizacao`: linhas 3 a 6 (texto, estado da fila, principal e suporte), as mesmas na tela e na folha "Versão
 *   X.Y.Z disponível" das primeiras 24 h (`app/atualizar-app.tsx`).
 * O estado e os textos vêm de `lib/portao-atualizacao.ts` (o portão de nada se perde); aqui só o desenho e as ações.
 */
import { useMotorSync } from '@macuxi/platform-sdk/react';
import { Banner, Botao, CabecalhoTela, ChipEstado, colors, fonte, Icon, layout, space } from '@macuxi/ui/mobile';
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { varianteAtual } from '@/lib/variante';
import { canalAtual } from '@/lib/canal';
import { mensagemDoErroParaSuporte, registroDoErro } from '@/lib/erro-de-tela';
import {
  telaDoPortao,
  textosDoPortao,
  type AcaoQueAbre,
  type EstadoPortao,
  type PortaoAtualizacao,
} from '@/lib/portao-atualizacao';
import { usePlataforma } from '@/state/plataforma';

/**
 * Estado do portão na tela: entra ao montar (conta e envia sozinho), reconta quando a fila do motor muda por fora e entra de
 * novo quando a sessão, o motor ou a chave do modo sem sinal mudam (login concluído, modo desligado no Perfil).
 */
export function useEstadoPortao(portao: PortaoAtualizacao): EstadoPortao {
  const [estado, setEstado] = useState(portao.estado());
  const { estado: motor } = useMotorSync();
  const { offline, sessao, motor: motorAberto } = usePlataforma();
  const gatilho = `${offline}|${sessao?.user.id ?? ''}|${motorAberto !== null}`;
  useEffect(() => portao.assinar(setEstado), [portao]);
  useEffect(() => {
    void portao.entrar().catch(() => undefined);
  }, [portao, gatilho]);
  useEffect(() => {
    void portao.recontar().catch(() => undefined);
  }, [portao, motor.fila, motor.arquivos]);
  return estado;
}

/** Textos do portão no canal deste build (T-0221: no `loja`, o caminho da Play Store). */
const textos = () => textosDoPortao(canalAtual());

function enviarAoSuporte(detalhe: string | null, estado: string): void {
  const r = registroDoErro(new Error(detalhe ?? estado), 'raiz', new Date());
  const app = [Constants.expoConfig?.name ?? 'Macuxi FDV', Constants.expoConfig?.version].filter(Boolean).join(' ');
  void Share.share({ message: mensagemDoErroParaSuporte(r, { app, titulo: textos().titulo }) }).catch(() => undefined);
}

export function BlocoAtualizacao({
  portao,
  estado,
  versao,
  aoAbrir,
  testID = 'atualizacao',
  noRodape = false,
}: {
  portao: PortaoAtualizacao;
  estado: EstadoPortao;
  versao: string;
  /** "Entrar", "Abrir os não aceitos" e "Abrir os rascunhos": abre só a tela que resolve. */
  aoAbrir: (acao: AcaoQueAbre) => void;
  testID?: string;
  noRodape?: boolean;
}) {
  const tela = telaDoPortao(estado, versao, canalAtual());
  const tocar = () => {
    const acao = tela.principal.acao;
    if (acao === 'enviar') void portao.enviarAgora();
    else if (acao === 'baixar') void portao.baixar();
    else if (acao === 'desligar_modo_sem_sinal') void portao.desligarModoSemSinal().catch(() => undefined);
    else aoAbrir(acao);
  };
  const linha = tela.linha;
  const texto = noRodape && tela.estado === 'pronto' && canalAtual() === 'apk'
    ? 'Nenhum envio ou rascunho pendente. Instale por cima da versão atual.'
    : tela.texto;
  return (
    <View style={[s.bloco, noRodape && s.blocoInteiro]} testID={testID}>
      {texto ? (
        <Text style={s.texto} testID={`${testID}-texto`}>
          {texto}
        </Text>
      ) : null}
      {linha?.tipo === 'chip' ? (
        <View style={s.linha} accessibilityLiveRegion="polite">
          <ChipEstado tom="aviso" icone={linha.icone} texto={linha.texto} testID={`${testID}-chip`} />
        </View>
      ) : linha?.tipo === 'banner' ? (
        <Banner tone={linha.tom} icon={linha.icone} anunciar={linha.anunciar} testID={`${testID}-banner`}>
          {linha.texto}
        </Banner>
      ) : null}
      <View style={[s.acoes, noRodape && s.rodape]}>
        <Botao
          nivel="principal"
          rotulo={tela.principal.rotulo}
          ocupado={tela.principal.ocupado}
          onPress={tocar}
          testID={`${testID}-principal`}
        />
        {tela.suporte ? (
          <Botao
            nivel="neutro"
            icone="send"
            rotulo={textos().suporte}
            onPress={() => enviarAoSuporte(estado.detalhe, tela.estado)}
            testID={`${testID}-suporte`}
          />
        ) : null}
      </View>
    </View>
  );
}

export function TelaAtualizacaoApp({
  portao,
  versao,
  aoAbrir,
}: {
  portao: PortaoAtualizacao;
  versao: string;
  aoAbrir: (acao: AcaoQueAbre) => void;
}) {
  const estado = useEstadoPortao(portao);
  const { estado: motor } = useMotorSync();
  const campo = varianteAtual() === 'campo';
  const titulo = campo ? 'Atualize o Campo para continuar' : textos().titulo;
  // ao abrir, o leitor de tela lê "título. texto" (só na abertura: as mudanças seguintes são anunciadas pela linha de estado)
  const [anuncio] = useState(() => [titulo, telaDoPortao(estado, versao, canalAtual()).texto].filter(Boolean).join(' '));
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(anuncio);
  }, [anuncio]);
  // Voltar do Android fecha o app (não existe "pular" nem "lembrar depois")
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, []);
  return (
    <View style={s.raiz}>
      {campo ? <CabecalhoTela titulo="Atualização necessária" /> : null}
      <ScrollView testID="tela-atualizacao" contentContainerStyle={[s.conteudo, campo && s.conteudoCampo]} keyboardShouldPersistTaps="handled">
        <View style={s.topo}>
          <View style={s.icone} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Icon name="alert" size={26} color={colors.warning} />
          </View>
          <Text style={s.titulo} accessibilityRole="header" testID="tela-atualizacao-titulo">
            {titulo}
          </Text>
        </View>
        {campo ? (
          <View style={s.linha}>
            {Constants.expoConfig?.version ? <Text style={s.texto}>Versão instalada {Constants.expoConfig.version}</Text> : null}
            <Text style={s.texto}>Versão disponível {versao}</Text>
          </View>
        ) : null}
        {campo && motor.erro && !motor.sincronizando && estado.envio !== 'enviando' ? (
          <Text style={s.texto}>Sincronização interrompida</Text>
        ) : null}
        <BlocoAtualizacao portao={portao} estado={estado} versao={versao} aoAbrir={aoAbrir} noRodape={campo} testID="tela-atualizacao" />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  raiz: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.ground },
  // as medidas da `TelaDeErro` (docs/design/tela-de-erro.md §2): centralizado, rolável com fonte grande, respiro de 48 dp
  conteudo: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: layout.telaLateral, paddingVertical: space.xxxl + space.lg, gap: space.md },
  conteudoCampo: { justifyContent: 'flex-start', paddingVertical: space.lg },
  blocoInteiro: { flexGrow: 1 },
  rodape: { marginTop: 'auto' },
  topo: { alignItems: 'center', gap: space.md },
  icone: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.warningBg, alignItems: 'center', justifyContent: 'center' },
  titulo: { ...fonte.bold, fontSize: 22, lineHeight: 28, color: colors.ink, textAlign: 'center' },
  bloco: { gap: space.xxl },
  texto: { ...fonte.body, fontSize: 16, lineHeight: 22, color: colors.ink2, textAlign: 'center' },
  linha: { alignItems: 'center' },
  acoes: { gap: space.sm },
});
