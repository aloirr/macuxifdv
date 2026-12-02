/**
 * Layout raiz do shell mobile (copiado da Fase M). O AppStore monolítico da Fase M virou o estado de
 * plataforma (state/plataforma.tsx, motor de sync do platform-sdk — ADR 0003) e o `ShellProvider`
 * que as telas dos módulos usam (`@macuxi/platform-sdk/react`). As folhas de visita da Fase M voltam
 * como telas/extensões do core na B2.
 */
import Constants from 'expo-constants';
import { DefaultTheme, router, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef } from 'react';
import { View } from 'react-native';

import { ProvedorBloqueioDeSaida, ShellProvider } from '@macuxi/platform-sdk/react';
import type { VisaoShell } from '@macuxi/platform-sdk';
import { Banner, colors, ProvedorSaidaDaTela, transicaoDeAvancar, useReduzirMovimento } from '@macuxi/ui/mobile';
import { avisoDuranteUso } from '@/lib/versao-app';
import { AreaSeguraInferior, AreaSeguraSuperior } from '@/components/area-segura';
import { FolhaFotoPdv } from '@/components/folha-foto-pdv';
import { TelaErroArmazenamento } from '@/components/preparo-aparelho';
import { SincronizacaoDoShell } from '@/components/sincronizacao-do-shell';
import { TelaAtualizacaoApp } from '@/components/tela-atualizacao';
import { TelaAvisoLocalizacao } from '@/components/tela-aviso-localizacao';
import { TelaDeErroDaRaiz } from '@/components/tela-de-erro';
import { TelaEntrada } from '@/components/tela-entrada';
import { TelaPermissoes } from '@/components/tela-permissoes';
import { percentualDaPassagem } from '@/lib/armazenamento-aparelho';
import { ROTULO_ATUALIZANDO } from '@/lib/entrada';
import { rotaLiberadaParaResolver } from '@/lib/portao-atualizacao';
import { registrarCameraNosModulos } from '@/services/camera';
import { useVibracaoDoShell } from '@/services/vibracao';
import { bloqueioDoShell } from '@/state/bloqueio-do-shell';
import { PlataformaProvider, usePlataforma } from '@/state/plataforma';

void SplashScreen.preventAutoHideAsync().catch(() => {});
// câmera do aparelho para a foto da fachada do cliente fechado (RN-CORE-14): o Core só recebe a referência
registrarCameraNosModulos();

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.ground,
    card: colors.surface,
    primary: colors.accent,
    text: colors.ink,
    border: colors.line,
  },
};

/** Erro fora das telas de módulo (abertura, carga inicial, abas): tela de erro em vez de fechar o app (T-0140, relato de 08/11). */
export const ErrorBoundary = TelaDeErroDaRaiz;

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <PlataformaProvider>
        <StatusBar style="dark" />
        <AreaSeguraInferior><Gate /></AreaSeguraInferior>
      </PlataformaProvider>
    </ThemeProvider>
  );
}

/**
 * Só renderiza as rotas depois de carregar sessão e fila do aparelho (fonte do sistema, nada a carregar: R-20261115-110600).
 * Até lá, a tela de entrada (T-0172): o mesmo fundo e o mesmo logo da splash nativa, que some assim que o logo do JS está
 * desenhado (sem corte). T-0088: a passagem do AsyncStorage para o SQLite ("Atualizando o app", na tela de entrada) e a
 * tela de erro do armazenamento ficam POR CIMA, sem desmontar o roteador (o login que está esperando a abertura continua
 * montado).
 */
function Gate() {
  const {
    ready,
    sessao,
    visao,
    motor,
    ambiente,
    preparo,
    erroArmazenamento,
    tentandoAbrir,
    tentarAbrirDeNovo,
    logout,
    telaPermissoes,
    permissoesLidas,
    pedindoPermissao,
    tocarBotaoPermissoes,
    avisoLocalizacao,
    responderAvisoLocalizacao,
    variante,
    versaoPublicada,
    telaBloqueio,
    resolvendo,
    portaoAtualizacao,
    destinoParaAtualizar,
    resolverAtualizacao,
    rotaDuranteResolucao,
  } = usePlataforma();
  // pedido de 14/11/2026 (manual da marca §4): a faixa da barra de status segue a rota (Azul noite onde há cabeçalho)
  const rota = usePathname();
  // T-0072: avançar lateral em 240 ms; com "reduzir movimento", troca instantânea (docs/design/componentes.md §6)
  const reduzir = useReduzirMovimento();
  // T-0072: vibração leve do kit (principal, confirmar e Desfazer); desligada com "reduzir movimento" (R-20261104-231036)
  useVibracaoDoShell(reduzir);
  // T-0145: sem as permissões obrigatórias, só a tela de permissões (nada de login, carga ou abas por baixo)
  const semPermissao = permissoesLidas ? telaPermissoes : null;
  const show = ready && permissoesLidas;
  // T-0195 (ADR 0070, RN-CORE-80): depois das 24 h, só a tela de reinstalar (a troca acontece na entrada, não no meio do uso);
  // ela sai do caminho só enquanto a tela que resolve um item do portão está aberta (Rascunhos, "Não aceito", login)
  useEffect(() => {
    if (resolvendo) rotaDuranteResolucao(rotaLiberadaParaResolver(rota, resolvendo));
  }, [rota, resolvendo, rotaDuranteResolucao]);
  const ultimaRotaEmUso = useRef<{ rota: string; usuario?: string; empresa?: string } | null>(null);
  const usuario = sessao?.user.id;
  const empresa = sessao?.tenant?.id;
  const anterior = ultimaRotaEmUso.current;
  const aviso = avisoDuranteUso(versaoPublicada, Constants.expoConfig?.version, variante, rota, Boolean(resolvendo), {
    bloqueioNaEntrada: telaBloqueio,
    rotaJaEmUso: anterior?.rota === rota && anterior.usuario === usuario && anterior.empresa === empresa,
  });
  const bloqueioApp =
    ready && (aviso === 'bloqueio' || (telaBloqueio && aviso !== 'aviso')) && !resolvendo && versaoPublicada && !preparo && !erroArmazenamento ? (
      <TelaAtualizacaoApp
        portao={portaoAtualizacao}
        versao={versaoPublicada.versao}
        aoAbrir={(acao) => resolverAtualizacao(destinoParaAtualizar(acao))}
      />
    ) : null;
  const sobre = !permissoesLidas ? null : preparo ? (
    <TelaEntrada
      variante={variante}
      sobreposta
      testID="preparo-aparelho"
      barra={{ rotulo: ROTULO_ATUALIZANDO, pct: percentualDaPassagem(preparo.progresso) }}
    />
  ) : erroArmazenamento ? (
    <TelaErroArmazenamento
      detalhe={erroArmazenamento.detalhe}
      falhouDeNovo={erroArmazenamento.falhouDeNovo}
      tentando={tentandoAbrir}
      onTentar={() => void tentarAbrirDeNovo()}
      onSair={() => {
        void logout().then(() => {
          try {
            router.replace('/login');
          } catch {
            // roteador ainda não montado: sem sessão, as abas já levam ao login
          }
        });
      }}
    />
  ) : (
    bloqueioApp
  );
  useEffect(() => {
    if (show && !sobre && !semPermissao && !avisoLocalizacao) ultimaRotaEmUso.current = { rota, usuario, empresa };
  }, [show, sobre, semPermissao, avisoLocalizacao, rota, usuario, empresa]);
  const esconderSplash = useCallback(() => void SplashScreen.hideAsync().catch(() => {}), []);
  const visivel = show || sobre !== null || semPermissao !== null || avisoLocalizacao;
  useEffect(() => {
    if (visivel) esconderSplash();
  }, [visivel, esconderSplash]);
  // T-0221 (RN-CORE-13): o aviso em destaque da localização fica por cima de tudo enquanto espera a resposta
  if (avisoLocalizacao) return <TelaAvisoLocalizacao variante={variante} onResponder={responderAvisoLocalizacao} />;
  if (semPermissao && !bloqueioApp) {
    return (
      <TelaPermissoes
        tela={semPermissao}
        pedindo={pedindoPermissao}
        onBotao={() => void tocarBotaoPermissoes()}
      />
    );
  }
  if (!show)
    return (
      sobre ?? (
        <TelaEntrada
          variante={variante}
          sobreposta
          aoDesenhar={esconderSplash}
          nomeDoApp={Constants.expoConfig?.name}
        />
      )
    );
  return (
    <ShellProvider visao={visao as VisaoShell<unknown>} motor={motor} ambiente={ambiente}>
      {/* RN-VEN-38 (T-0128): formulário alterado segura a barra inferior e o Voltar do Android (useBloquearSaida do SDK) */}
      <ProvedorBloqueioDeSaida value={bloqueioDoShell}>
        {/* T-0128: o `BackLink` do kit (cabeçalho das telas de módulo e do shell) também passa por `tentarSair` */}
        <ProvedorSaidaDaTela value={bloqueioDoShell}>
          {/* área segura superior para todas as telas, abas e empilhadas (R-20261102-111044, T-0064) */}
          {/* RN-CORE-23: botão Sincronizar, puxar para baixo e push usam o agendador único do app */}
          <SincronizacaoDoShell>
            {/* T-0088: com a tela de preparo ou de erro por cima, o TalkBack não alcança o login nem as abas por baixo
              (`accessibilityViewIsModal` da tela só vale no iOS) */}
            <View
              style={{ flex: 1 }}
              importantForAccessibility={sobre ? 'no-hide-descendants' : 'auto'}
              accessibilityElementsHidden={sobre !== null}
            >
              <AreaSeguraSuperior rota={rota}>
                {aviso === 'aviso' && !sobre ? <Banner tone="warning" icon="alert" anunciar testID="versao-aviso-fixo">Atualização necessária. Salve seus dados e volte ao Início para atualizar.</Banner> : null}
                {/* login, carga e abas trocam sem deslizar (não é "avançar"); o perfil entra pela direita */}
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.ground },
                    ...transicaoDeAvancar(reduzir),
                  }}
                >
                  <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
                  <Stack.Screen name="login" options={{ animation: 'none' }} />
                  <Stack.Screen name="sync" options={{ animation: 'none' }} />
                  <Stack.Screen name="profile" />
                  {/* T-0178: "Trocar senha" e "Esqueci a senha" do Perfil, empilhadas (avanço lateral, sem barra de abas) */}
                  <Stack.Screen name="trocar-senha" />
                  <Stack.Screen name="esqueci-senha" />
                  {/* T-0147, RD-0088 e T-0186: o visor comum (foto do PDV, do produto, fachada e
                      documentos do cliente) abre por cima, sem deslizar */}
                  <Stack.Screen name="foto" options={{ animation: 'fade' }} />
                  {/* T-0186 (v1.0.16): o visor de PDF (NF e documentos do cliente), do mesmo jeito */}
                  <Stack.Screen name="pdf" options={{ animation: 'fade' }} />
                  {/* T-0195: a folha "Versão X.Y.Z disponível" das primeiras 24 h, por cima da tela em que o vendedor está */}
                  <Stack.Screen
                    name="atualizar-app"
                    options={{ presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } }}
                  />
                </Stack>
              </AreaSeguraSuperior>
            </View>
            {/* T-0147: folha "Tirar foto / Escolher da galeria" que o Core pede pela porta da captura da foto do PDV */}
            <FolhaFotoPdv />
            {sobre}
          </SincronizacaoDoShell>
        </ProvedorSaidaDaTela>
      </ProvedorBloqueioDeSaida>
    </ShellProvider>
  );
}
