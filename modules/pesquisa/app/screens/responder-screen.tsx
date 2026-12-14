/**
 * Responder pesquisa (RF-PES-01/04, RN-PES-01): formulário da versão vigente quando abre, rascunho salvo a cada toque
 * no aparelho, regras condicionais aplicadas na hora e envio pela fila do motor (funciona sem sinal).
 * Parâmetros: `questionario` (obrigatório), `cliente` e `visita` (pesquisa do cliente ou da etapa do checkout).
 * Visual T-0072: progresso "3 de 5" (RD-0184: sem chips), um só principal ("Enviar") que abre Folha de confirmação (resposta é
 * imutável), descartar com Dialogo, AvisoRodape para o Desfazer da foto, estados com EstadoVazio.
 * Quando falta altura para a resposta, o kit inclui o cabeçalho e as ações na mesma rolagem.
 */
import { AvisoRodape, Banner, BarraDeAcoes, Botao, ChipEstado, Dialogo, EstadoVazio, Folha, Icon, Loading, OpcaoFolha, ProgressBar, Screen, colors, type as t, useAvisoRodape } from '@macuxi/ui/mobile';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, StatusBar, Text, View, type ScrollView } from 'react-native';
import type { ItemResposta, QuestionarioVersao } from '../../contracts';
import { CampoPergunta } from '../components/campo-pergunta';
import { acompanharResposta, focarPergunta } from '../lib/foco-pergunta';
import { camposVisiveis, chaveDoRascunho, erroGeral, errosPorPergunta, novoRascunho, prepararEnvio, primeiraPerguntaComErro, progresso, responder, revalidarCampo, type Preparo, type RascunhoResposta } from '../lib/formulario';
import { hrefPesquisas } from '../rotas';
import { usePesquisa } from '../state/use-pesquisa';

export default function ResponderScreen() {
  const params = useLocalSearchParams<{ questionario?: string; cliente?: string; visita?: string }>();
  const questionarioId = params.questionario ?? '';
  const contexto = useMemo(() => ({ cliente_id: params.cliente || null, visita_id: params.visita || null }), [params.cliente, params.visita]);
  const { carregado, versaoPara, lerRascunho, gravarRascunho, apagarRascunho, enviar, novoId, agora, offline, parametros } = usePesquisa();
  const aviso = useAvisoRodape();

  // RN-PES-01: a versão fica fixa enquanto o formulário está aberto (a resposta cita a versão que o usuário viu)
  const [versao, setVersao] = useState<QuestionarioVersao | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoResposta | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [tentativa, setTentativa] = useState(0);
  const [alturaRodape, setAlturaRodape] = useState(0);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviada, setEnviada] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const chave = chaveDoRascunho(questionarioId, contexto);
  const iniciou = useRef(false);
  const rolagem = useRef<ScrollView>(null);
  const formulario = useRef<View>(null);
  const primeiroCartao = useRef<View>(null);
  const primeiroTitulo = useRef<Text>(null);
  const teclado = useMemo(() => acompanharResposta(rolagem), []);

  useEffect(() => {
    if (versao && !enviada && !confirmando && !descartando) return teclado.observar();
  }, [teclado, versao, enviada, confirmando, descartando]);

  // A altura dos cartões muda com os avisos. Meça após cada tentativa, sem mover o foco durante a digitação.
  useLayoutEffect(() => focarPergunta(rolagem, formulario, primeiroCartao, primeiroTitulo), [tentativa]);

  useEffect(() => {
    if (!carregado || iniciou.current) return;
    iniciou.current = true;
    void (async () => {
      const salvo = await lerRascunho(chave);
      const vigente = versaoPara(questionarioId);
      // rascunho de uma versão que saiu do aparelho é descartado; o de versão ainda válida continua
      const v = salvo ? (salvo.versao_id === vigente?.id ? vigente : null) : vigente;
      if (!v) {
        setVersao(vigente);
        if (vigente) setRascunho(novoRascunho({ id: novoId(), versao: vigente, ...contexto, agora: agora().toISOString() }));
        return;
      }
      setVersao(v);
      setRascunho(salvo ?? novoRascunho({ id: novoId(), versao: v, ...contexto, agora: agora().toISOString() }));
    })();
  }, [carregado, chave, contexto, lerRascunho, versaoPara, questionarioId, novoId, agora]);

  const alterar = useCallback(
    (perguntaId: string, item?: ItemResposta) => {
      setRascunho((atual) => {
        if (!atual) return atual;
        const novo = item ? responder(atual, item) : { ...atual, itens: atual.itens.filter((i) => i.pergunta_id !== perguntaId) };
        void gravarRascunho(chave, novo); // RF-PES-04: salvamento automático
        return novo;
      });
      const pergunta = versao?.perguntas.find((p) => p.id === perguntaId);
      if (pergunta) setErros((atuais) => revalidarCampo(atuais, pergunta, item, parametros));
      setMensagem(null);
    },
    [chave, gravarRascunho, versao, parametros],
  );

  const onResponder = useCallback((it: ItemResposta) => alterar(it.pergunta_id, it), [alterar]);

  const exibirErros = (p: Extract<Preparo, { ok: false }>) => {
    if (!versao) return;
    setErros(errosPorPergunta(p.erros, versao.perguntas));
    setMensagem(erroGeral(p.erros));
    setTentativa((n) => n + 1);
  };

  /** 1º toque: valida no aparelho; passando, pede a confirmação (a resposta não volta atrás). */
  const pedirEnvio = () => {
    if (!versao || !rascunho) return;
    const p = prepararEnvio(versao, rascunho, { agora: agora().toISOString(), parametros });
    if (!p.ok) return exibirErros(p);
    Keyboard.dismiss();
    setErros({});
    setMensagem(null);
    setConfirmando(true);
  };

  const concluir = async () => {
    if (!versao || !rascunho) return;
    setConfirmando(false);
    setEnviando(true);
    try {
      const p = await enviar(versao, chave, rascunho);
      if (!p.ok) return exibirErros(p);
      setErros({});
      setEnviada(true);
    } finally {
      setEnviando(false);
    }
  };

  const descartar = async () => {
    setDescartando(false);
    await apagarRascunho(chave);
    if (router.canGoBack()) router.back();
    else router.replace(hrefPesquisas() as never);
  };

  const voltar = () => (router.canGoBack() ? router.back() : router.replace(hrefPesquisas() as never));

  if (!carregado) return <Loading />;
  if (!versao || !rascunho) {
    return (
      <Screen testID="pesquisa.responder" cabecalho={{ titulo: 'Pesquisa', voltar: { label: 'Pesquisas', fallback: hrefPesquisas() } }}>
        <EstadoVazio icone="clipboard" titulo="Pesquisa indisponível" texto="Sincronize e tente de novo." acao={{ rotulo: 'Voltar', onPress: voltar }} testID="pesquisa.indisponivel" />
      </Screen>
    );
  }

  if (enviada) {
    return (
      <Screen testID="pesquisa.responder" cabecalho={{ titulo: versao.titulo }}>
        <View style={{ alignItems: 'center', gap: 10, paddingTop: 24 }} testID="pesquisa.enviada">
          <Icon name="check" size={32} color={colors.success} />
          <Text style={t.h1}>Resposta registrada</Text>
          {offline ? <ChipEstado tom="aviso" icone="wifiOff" texto="Na fila" /> : null}
        </View>
        <Botao testID="pesquisa.voltar" rotulo="Voltar" onPress={voltar} />
      </Screen>
    );
  }

  const campos = camposVisiveis(versao, rascunho);
  const primeira = primeiraPerguntaComErro(campos, erros);
  const pr = progresso(versao, rascunho);
  const pct = pr.visiveis > 0 ? Math.round((pr.respondidas / pr.visiveis) * 100) : 0;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0}
    >
      <View style={{ flex: 1 }} onLayout={teclado.revelar} onFocus={teclado.revelar}>
        <Screen
          testID="pesquisa.responder"
          compacta
          adaptarAltura
          rolagemRef={rolagem}
          rodape={
            <View onLayout={(e) => {
              setAlturaRodape(e.nativeEvent.layout.height);
              teclado.revelar();
            }}>
              {mensagem ? <Banner tone="danger" icon="alert" testID="pesquisa.erro">{mensagem}</Banner> : null}
              <BarraDeAcoes acoes={[
                { id: 'enviar', testID: 'pesquisa.enviar', papel: 'principal', rotulo: 'Enviar', carregando: enviando, aoAcionar: pedirEnvio },
                { id: 'descartar', testID: 'pesquisa.descartar', papel: 'perigo', rotulo: 'Descartar', desabilitada: enviando, aoAcionar: () => { Keyboard.dismiss(); setDescartando(true); } },
              ]} />
            </View>
          }
          cabecalho={{ titulo: versao.titulo, ...(versao.descricao ? { subtitulo: versao.descricao } : {}), voltar: { label: 'Pesquisas', fallback: hrefPesquisas() } }}>
          <View ref={formulario} collapsable={false} style={{ gap: 14 }}>
            <View style={{ gap: 8 }}>
              <ProgressBar pct={pct} />
              <Text style={t.bodyStrong} testID="pesquisa.progresso">
                {pr.respondidas} de {pr.visiveis}
              </Text>
            </View>
            {campos.map((c) => (
              <View key={c.pergunta.id} ref={c.pergunta.id === primeira ? primeiroCartao : undefined} collapsable={c.pergunta.id !== primeira}>
                <CampoPergunta
                  tituloRef={c.pergunta.id === primeira ? primeiroTitulo : undefined}
                  pergunta={c.pergunta} item={c.item} ordem={c.ordem} erro={erros[c.pergunta.id]}
                  agora={agora} onResponder={onResponder} onLimpar={() => alterar(c.pergunta.id)} avisar={aviso.mostrar}
                />
              </View>
            ))}
          </View>
        </Screen>

        <Folha visivel={confirmando} onFechar={() => setConfirmando(false)} rotuloFechar="Fechar" titulo="Enviar resposta?" rodape={{ rotulo: 'Voltar', onPress: () => setConfirmando(false) }} testID="pesquisa.folha-enviar">
          <OpcaoFolha testID="pesquisa.confirmar-enviar" icone="send" titulo="Enviar agora" onPress={() => void concluir()} />
        </Folha>
        <Dialogo
          visivel={descartando}
          perigo
          titulo="Descartar o rascunho?"
          cancelar={{ rotulo: 'Voltar', onPress: () => setDescartando(false) }}
          confirmar={{ rotulo: 'Descartar', onPress: () => void descartar(), testID: 'pesquisa.confirmar-descartar' }}
          testID="pesquisa.dialogo-descartar"
        />
        <AvisoRodape {...aviso.props} respiroInferior={alturaRodape} />
      </View>
    </KeyboardAvoidingView>
  );
}
