/**
 * Perfil (copiado da Fase M): sincronizar agora, fila do aparelho,
 * sair/trocar usuário. A fila é a do motor de sync (genérica, de todos os
 * módulos) e mostra os itens de módulo desativado como o selo "Não enviado"; os dados do
 * módulo só são apagados depois que o usuário confirma (RN-CORE-02, Q4).
 * T-0059 (R-20261102-090915): o cartão de sincronização não mostra nome de entidade nem etapa; o detalhe técnico da
 * última falha (etapa e mensagem) e as entidades ainda sem provedor ficam na área "Diagnóstico", fechada por padrão.
 * RN-CORE-23 (T-0065): botão Sincronizar do kit (última sincronização · N na fila, no máximo 1 vez a cada 30 s — R-20261115-125500) e puxar para baixo.
 * ADR 0017: o Diagnóstico mostra também a "Última sincronização em segundo plano" (resultado, duração e mensagem).
 * T-0088: e o armazenamento ativo (SQLite do usuário e tenant com o marcador da passagem, ou AsyncStorage de reserva).
 * T-0178 / APP-UI-04 (spec docs/design/trocar-senha/spec.md §2 e §7): seção "Conta" com a linha "Trocar senha" (só na API real)
 * que abre a `FolhaTrocarSenha` diretamente sobre o Perfil e exibe "Senha trocada." no rodapé ao concluir (mantendo `AvisoAoVoltar` para o fallback da rota `/trocar-senha`).
 * Quando as páginas cabem na barra, os atalhos adicionais dos módulos ficam em Atalhos.
 */
import { FolhaTrocarSenha } from '@macuxi/core/app';
import { TEXTOS_TROCAR_SENHA } from '@macuxi/core/contracts';
import type { SituacaoArquivo } from '@macuxi/platform-sdk';
import { useMotorSync } from '@macuxi/platform-sdk/react';
import {
  AvisoRodape,
  Badge,
  BotaoSincronizar,
  Button,
  Card,
  colors,
  dateTimeLabel,
  fonte,
  Icon,
  initials,
  Pressionavel,
  ProgressBar,
  rotuloDoPerfil,
  Screen,
  SectionHeader,
  type as t,
  useAtualizacaoAutomatica,
  useAvisoRodape,
  vibrarLeve,
} from '@macuxi/ui/mobile';
import Constants from 'expo-constants';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AvisoAoVoltar } from '@/components/aviso-pos-login';
import { EnviarDiagnostico } from '@/components/enviar-diagnostico';
import { ItensDoMenu } from '@/components/extensoes-shell';
import { BotaoVerificarAtualizacao } from '@/components/verificar-atualizacao';
import { abasDaVariante } from '@/lib/abas';
import { linhasDoArmazenamento } from '@/lib/armazenamento-aparelho';
import { criarContadorToques, diagnosticoDisponivel } from '@/lib/diagnostico-carga';
import { semEndereco } from '@/lib/endereco-do-build';
import { textoDoUltimoErro, type ErroRegistrado } from '@/lib/erro-de-tela';
import { linhasDasSaidas, type SaidaAndroid } from '@/lib/saida-android';
import { erroDeSinal } from '@/lib/entrada';
import { mensagemDeErroDaCarga } from '@/lib/frases-carga';
import { textoDaVersao } from '@/lib/nome-build';
import { textoDoResultado } from '@/lib/segundo-plano';
import { contaDaSessao } from '@/lib/trocar-senha-shell';
import { varianteAtual } from '@/lib/variante';
import { perfilBuildAtual } from '@/services/device';
import { useDiagnosticoNuvem } from '@/services/diagnostico';
import { lerUltimoErro } from '@/services/erros';
import { lerSaidasDoAndroid } from '@/services/saida-android';
import { idDoBuildAtual } from '@/services/segundo-plano';
import { usePlataforma } from '@/state/plataforma';

/** Selo da fila (spec rota-catalogo-perfil §4): "Na fila" na espera; "Não enviado" no módulo desativado. */
function SeloDaFila({ situacao }: { situacao: SituacaoArquivo }) {
  if (situacao === 'modulo_inativo') return <Badge label="Não enviado" tone="danger" />;
  return situacao === 'pendente' ? <Badge label="Na fila" tone="accent" /> : null;
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { mostrar: mostrarRodape, props: propsAviso } = useAvisoRodape();
  const mostrarAviso = useCallback(
    (texto: string) => {
      vibrarLeve();
      mostrarRodape({ texto, tom: 'sucesso' });
    },
    [mostrarRodape],
  );
  return (
    <View style={{ flex: 1 }}>
      <Perfil onAviso={mostrarAviso} />
      {/* T-0178: "Senha trocada." na volta da rota direta `/trocar-senha` */}
      <AvisoAoVoltar respiroInferior={insets.bottom} />
      {/* APP-UI-04: "Senha trocada." ao concluir na FolhaTrocarSenha sobre o Perfil */}
      <AvisoRodape {...propsAviso} respiroInferior={insets.bottom} testID="perfil.aviso-trocar-senha" />
    </View>
  );
}

function Perfil({ onAviso }: { onAviso: (texto: string) => void }) {
  const { origem } = useLocalSearchParams<{ origem?: string }>();
  const app = usePlataforma();
  const { sessao, me, perfil, visao } = app;
  const { motor, estado } = useMotorSync();
  const [confirmExit, setConfirmExit] = useState(false);
  const [diagnosticoAberto, setDiagnosticoAberto] = useState(false);
  const [suporteAberto, setSuporteAberto] = useState(false);
  const [trocarSenhaAberta, setTrocarSenhaAberta] = useState(false);
  const variante = varianteAtual();
  const abas = abasDaVariante(visao.navegacao, variante);
  const veioDoMais = origem === 'mais' && abas.mais.length > 0;
  const diagnosticoNuvem = useDiagnosticoNuvem();
  const auto = useAtualizacaoAutomatica();
  const falha = app.falhaSync;
  const segundoPlano = app.segundoPlano;
  // T-0140 (relato de 08/11): o último erro que teria fechado o app (tela de erro ou fatal), lido ao abrir o Diagnóstico
  const [ultimoErro, setUltimoErro] = useState<ErroRegistrado | null>(null);
  // T-0144: as últimas saídas do processo segundo o Android (erro nativo, memória, travamento, fechado pelo usuário)
  const [saidas, setSaidas] = useState<SaidaAndroid[] | null>(null);
  useEffect(() => {
    if (!diagnosticoAberto) return;
    let vivo = true;
    void lerUltimoErro().then((r) => {
      if (!vivo) return;
      setUltimoErro(r);
      setSaidas(lerSaidasDoAndroid());
    });
    return () => {
      vivo = false;
    };
  }, [diagnosticoAberto]);
  // Sete toques na versão revelam o suporte. Diagnóstico de carga continua restrito aos builds permitidos.
  const toques = useRef(criarContadorToques());
  const build = perfilBuildAtual();
  const comDiagnostico = diagnosticoDisponivel(build);
  const versao = Constants.expoConfig?.version;
  const canal = build === 'producao' ? '' : build === 'homologacao' ? ' · Homologação' : ' · Desenvolvimento';
  const versaoDoBuild = versao ? `Versão do ${variante === 'campo' ? 'Campo' : 'Gestão'} ${versao}${canal}` : textoDaVersao(variante, build, versao);

  if (!sessao) return <Redirect href="/login" />;
  const tz = me?.tenant.timezone ?? sessao.tenant?.fuso ?? 'America/Manaus';
  const empresa = me?.tenant.name ?? sessao.tenant?.nome ?? null;
  const name = me?.seller?.name ?? sessao.user.name;
  const fila = estado.fila;
  // ADR 0010 §4: fotos ainda não aceitas pelo servidor (as enviadas ficam 7 dias só para a tela offline)
  const fotos = estado.arquivos.filter((a) => a.situacao !== 'enviado');

  const pendentes = fila.length + fotos.length;

  const modulos = (
    <Button testID="abrir-meus-modulos" label="Meus módulos" icon="chevron" variant="outline" onPress={() => router.push('/m/meus-modulos')} />
  );
  const sair = (
    <>
      {confirmExit && pendentes > 0 ? (
        <Text style={[t.small, { color: colors.warning }]}>
          Os envios pendentes ficam neste aparelho e serão retomados quando {sessao.user.name.split(' ')[0]} entrar de novo.
        </Text>
      ) : null}
      <Button
        testID="logout"
        label={confirmExit && pendentes > 0 ? 'Sair mesmo assim' : 'Sair ou trocar usuário'}
        icon="logout"
        variant={confirmExit && pendentes > 0 ? 'danger' : 'outline'}
        onPress={() => {
          if (pendentes > 0 && !confirmExit) {
            setConfirmExit(true);
            return;
          }
          void app.logout().then(() => router.replace('/login'));
        }}
      />
    </>
  );
  const temConta = contaDaSessao(sessao) !== null;
  return (
    <>
      <Screen
        rodape={
          <View style={styles.rodape}>
            <BotaoVerificarAtualizacao />
            {modulos}
            {sair}
          </View>
        }
        testID="profile"
        refreshing={auto.puxando}
        onRefresh={auto.puxar}
        cabecalho={{ titulo: 'Perfil', voltar: veioDoMais ? { label: 'Mais', fallback: '/mais' } : { label: 'Início', fallback: '/' } }}
      >
        <View style={styles.who}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials(name)}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={t.h1Small}>{name}</Text>
            <Text style={t.sub} testID="perfil-rotulo">
              {/* RD-0014: aqui o perfil é apresentado (cabeçalho do Perfil), então vai o nome longo do kit */}
              {perfil ? rotuloDoPerfil(perfil, { forma: 'longo' }) : 'Perfil desconhecido'}
              {me?.seller ? ` · ${me.seller.team_name} · alçada ${me.seller.max_discount_pct.toLocaleString('pt-BR')}%` : ''}
            </Text>
            <Text style={t.small}>
              {sessao.user.email}
              {empresa ? ` · ${empresa}` : ''}
            </Text>
          </View>
        </View>

        {temConta ? (
          <View style={{ gap: 8 }}>
            <SectionHeader title="Conta" />
            <Card>
              <Pressionavel
                testID="perfil.trocar-senha"
                accessibilityRole="button"
                escala={false}
                onPress={() => setTrocarSenhaAberta(true)}
                style={styles.linhaConta}
              >
                <Icon name="lock" size={20} color={colors.accent} />
                <Text style={[t.bodyStrong, { flex: 1 }]}>{TEXTOS_TROCAR_SENHA.titulo}</Text>
                <Icon name="chevron" size={16} color={colors.ink2} />
              </Pressionavel>
            </Card>
          </View>
        ) : null}

      <Card style={{ padding: 14, gap: 10 }}>
        {estado.sincronizando ? (
          <View style={{ gap: 6 }}>
            <Text style={t.small} testID="sync-andamento">
              Sincronizando… {Math.round(estado.progresso * 100)}%
            </Text>
            <ProgressBar pct={estado.progresso * 100} />
          </View>
        ) : null}
        {estado.erro && !estado.sincronizando ? (
          <Text style={[t.small, { color: colors.danger }]} testID="sync-erro">
            {mensagemDeErroDaCarga(erroDeSinal(estado.erro))}
          </Text>
        ) : null}
        <BotaoSincronizar testID="sync-now" />
      </Card>

      <Pressable accessibilityRole="button" testID="versao-app" style={styles.versao}
        onPress={() => {
          if (!toques.current.tocar(Date.now())) return;
          setDiagnosticoAberto(false);
          setSuporteAberto((aberto) => !aberto);
        }}>
        <Text style={[t.small, { textAlign: 'center' }]}>{versaoDoBuild}</Text>
      </Pressable>
      {abas.mais.length === 0 ? <ItensDoMenu abas={abas} /> : null}

      {estado.limpezaPendente.map((modulo) => (
        <Card key={modulo} testID={`limpeza-${modulo}`} style={{ padding: 14, gap: 10 }}>
          <Text style={t.bodyStrong}>Módulo {modulo} desativado</Text>
          <Text style={t.small}>
            Ao confirmar, os itens “Não enviado” e os dados desse módulo são apagados deste aparelho.
          </Text>
          <Button testID={`confirmar-limpeza-${modulo}`} label="Entendi, apagar do aparelho" variant="danger" onPress={() => void motor?.confirmarLimpeza(modulo)} />
        </Card>
      ))}

      {estado.avisos.length > 0 ? (
        <Card testID="avisos-sync" style={{ padding: 14, gap: 6 }}>
          <Text style={t.bodyStrong}>Parte dos dados ainda não está disponível no servidor</Text>
          {suporteAberto ? <Pressable accessibilityRole="link" testID="avisos-sync-diagnostico" onPress={() => setDiagnosticoAberto(true)} hitSlop={8}>
            <Text style={[t.small, { color: colors.accent }]}>Diagnóstico</Text>
          </Pressable> : null}
        </Card>
      ) : null}

      {pendentes > 0 && <View style={{ gap: 8 }}>
        <SectionHeader title="Fila do aparelho" />
        {fila.length > 0 ? (
          <Card testID="outbox-card">
            {fila.map((it, i) => (
              <View key={it.id} testID={`fila-${it.id}`} style={[styles.qRow, i < fila.length - 1 && styles.divider]}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={t.bodyStrong} numberOfLines={1}>
                    {it.rotulo}
                  </Text>
                  {it.situacao === 'falhou' ? (
                    <Text style={[t.small, { color: colors.danger }]}>{semEndereco(it.ultimo_erro)}</Text>
                  ) : (
                    <Text style={t.small}>{dateTimeLabel(it.criado_em, new Date(), tz)}</Text>
                  )}
                </View>
                {it.situacao === 'falhou' ? (
                  <Pressable accessibilityRole="button" testID={`descartar-${it.id}`} onPress={() => void motor?.descartar(it.id)} hitSlop={8} style={styles.discard}>
                    <Text style={[t.label, { color: colors.danger }]}>Descartar</Text>
                  </Pressable>
                ) : (
                  <SeloDaFila situacao={it.situacao} />
                )}
              </View>
            ))}
          </Card>
        ) : null}
        {fotos.length > 0 ? (
          <Card testID="fotos-pendentes" style={{ padding: 14, gap: 6 }}>
            <Text style={t.bodyStrong}>Fotos pendentes</Text>
            {fotos.map((a) => (
              <View key={a.id} testID={`foto-${a.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={t.small} numberOfLines={1}>
                    {a.rotulo}
                  </Text>
                  {a.situacao === 'falhou' ? <Text style={[t.small, { color: colors.danger }]}>{semEndereco(a.ultimo_erro)}</Text> : null}
                </View>
                {a.situacao === 'falhou' ? (
                  <Pressable accessibilityRole="button" testID={`descartar-foto-${a.id}`} onPress={() => void motor?.descartarArquivo(a.id)} hitSlop={8} style={styles.discard}>
                    <Text style={[t.label, { color: colors.danger }]}>Descartar</Text>
                  </Pressable>
                ) : (
                  <SeloDaFila situacao={a.situacao} />
                )}
              </View>
            ))}
          </Card>
        ) : null}
      </View>}

      {suporteAberto ? (
        <>
          <View style={{ gap: 8 }}>
            <SectionHeader
              title="Diagnóstico"
              right={diagnosticoAberto ? 'ocultar' : 'mostrar'}
              onRightPress={() => setDiagnosticoAberto((v) => !v)}
              rightTestID="diagnostico-alternar"
            />
            {/* T-0158 (v1.0.4, chave do build ou remota do /v1/saude): enviar o diagnóstico à nossa nuvem, com o protocolo e o histórico */}
            {diagnosticoNuvem ? <EnviarDiagnostico usuarioId={sessao.user.id} tenantId={sessao.tenant?.id ?? null} tz={tz} /> : null}
            {diagnosticoAberto ? (
              <Card testID="diagnostico-sync" style={{ padding: 14, gap: 6 }}>
                <Text style={t.small}>Informações técnicas para o suporte.</Text>
                <Text selectable style={styles.mono}>
                  {falha
                    ? `Última falha da sincronização: ${dateTimeLabel(falha.quando, new Date(), tz)}${falha.etapa ? ` · etapa ${semEndereco(falha.etapa)}` : ''}\n${semEndereco(falha.mensagem)}`
                    : 'Nenhuma falha de sincronização registrada neste aparelho.'}
                </Text>
                <Text selectable style={styles.mono} testID="diagnostico-segundo-plano">
                  {segundoPlano
                    ? `Última sincronização em segundo plano: ${dateTimeLabel(segundoPlano.quando, new Date(), tz)} · ${semEndereco(textoDoResultado(segundoPlano))}`
                    : 'Nenhuma sincronização em segundo plano registrada neste aparelho.'}
                  {/* T-0140: versão + versionCode; a tarefa sem tela só roda depois de este build abrir com tela */}
                  {`\nBuild instalado: ${idDoBuildAtual()}`}
                </Text>
                <Text selectable style={styles.mono} testID="diagnostico-ultimo-erro">
                  {semEndereco(textoDoUltimoErro(ultimoErro, (iso) => dateTimeLabel(iso, new Date(), tz)))}
                </Text>
                <Text selectable style={styles.mono} testID="diagnostico-saidas">
                  {semEndereco(linhasDasSaidas(saidas, (iso) => dateTimeLabel(iso, new Date(), tz)).join('\n'))}
                </Text>
                {estado.avisos.length > 0 ? (
                  <Text selectable style={styles.mono}>
                    Sem provedor no servidor: {semEndereco(estado.avisos.map((a) => a.entidade).join(', '))}
                  </Text>
                ) : null}
                {/* T-0088 (desenho §4): SQLite (arquivo e marcador da passagem) ou AsyncStorage (reserva) e o motivo */}
                <Text selectable style={styles.mono} testID="diagnostico-armazenamento">
                  {semEndereco(linhasDoArmazenamento(app.armazenamento, (iso) => dateTimeLabel(iso, new Date(), tz)).join('\n'))}
                </Text>
                <Text selectable style={styles.mono}>
                  Módulos ativos: {estado.modulosAtivos.join(', ') || 'nenhum'}
                </Text>
              </Card>
            ) : null}
          </View>
          {comDiagnostico ? <Button label="Diagnóstico de carga" variant="outline" onPress={() => router.push('/diagnostico-carga')} /> : null}
        </>
      ) : null}
      </Screen>
      {temConta ? (
        <FolhaTrocarSenha
          visivel={trocarSenhaAberta}
          onFechar={() => setTrocarSenhaAberta(false)}
          online={app.ambiente.online()}
          trocar={app.trocarMinhaSenhaNoApp}
          aoConcluir={() => {
            setTrocarSenhaAberta(false);
            onAviso(TEXTOS_TROCAR_SENHA.trocada);
          }}
          aoEsqueci={() => {
            setTrocarSenhaAberta(false);
            router.push('/esqueci-senha');
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  rodape: { gap: 6, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.surface },
  who: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  avatarText: { ...fonte.bold, fontSize: 18, color: '#FFFFFF' },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 14 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
  discard: { height: 44, justifyContent: 'center' },
  versao: { alignSelf: 'center', maxWidth: '100%', minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  linhaConta: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 },
  mono: { ...fonte.mono, fontSize: 12, color: colors.ink2 },
});
