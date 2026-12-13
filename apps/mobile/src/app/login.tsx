/**
 * Login do app (T-0003 F2; T-0094).
 * - Faixa do login (T-0172, quadro 3 de docs/marca/propostas/2026-11-12-entrada-sync): nas três etapas (Entrar, Esqueci a
 *   senha e Crie sua senha), a `FaixaDoLogin` (Azul noite, logo horizontal negativo) fica no topo e o formulário no Pérola.
 * - API real (padrão): a tela do Core (`TelaLogin`: e-mail + senha; T-0209, ADR 0078: a empresa vem do usuário e nenhuma
 *   etapa pede o código dela). A faixa leva o nome da área ("Campo" ou "Gestão"). O login manda `app` = variante (RN-CORE-33): perfil de outro app (ex.: supervisor no Campo) recebe 403
 *   `PERFIL_FORA_DO_APP` sem sessão, e o aviso diz qual app usar.
 * - T-0094: 403 `SENHA_A_TROCAR` leva à "Crie sua senha" (`TelaCrieSuaSenha` do Core) e o link "Esqueci a senha" à
 *   `TelaEsqueciSenha`, as duas nesta mesma rota: nada do app abre antes da troca. Depois da troca, a sessão vem na resposta e o
 *   Início mostra "Senha criada.".
 * - T-0176 (RN-CORE-39; spec docs/design/filial-cadastro-venda §4, tela 13): conta sem filial de cadastro — no login (sessão com
 *   `sem_filial`) ou depois, pelo 403 `USUARIO_SEM_FILIAL` — o login fica aberto, com os campos preenchidos e o aviso no
 *   lugar do erro (`aviso` da `TelaLogin`). O mesmo "Entrar" funciona depois que a filial for informada.
 * - Demonstração (`EXPO_PUBLIC_API_MODO=demo`, mock-api da Fase M): escolher o usuário numa lista, sem senha. O papel
 *   em inglês vira o perfil do doc 03 (`perfilDaFaseM`); entram só os perfis que entram na variante pelo motor de permissões do SDK (`entraEm`).
 * - T-0204: rodapé legal (`RodapeLegal` do kit) no pé do Entrar, só nessa etapa; some com o teclado aberto. T-0220: os links
 *   abrem os Termos e a Política no site (`lib/paginas-legais.ts`).
 * Servidor (T-0038, `endereco-do-build.ts`; T-0209): a entrada não tem campo nem escolha de servidor; o app usa o endereço
 * do build e, se a verificação de `/v1/saude` falhar, o build de produção mostra só "Servidor indisponível — tente mais tarde".
 * Teclado e área segura (R-20261101-023401 e 023857): `KeyboardAvoidingView` (padding; o Android edge-to-edge não
 * redimensiona a janela) e o espaço da barra de navegação embaixo do cartão quando o teclado está fechado.
 */
import {
  AVISO_SENHA_CRIADA,
  detalhesDaTroca,
  ehAparelhoBloqueado,
  TelaCrieSuaSenha,
  TelaEsqueciSenha,
  TelaLogin,
  type CamposLogin,
} from '@macuxi/core/app';
import type { FakeUser } from '@macuxi/core/contracts';
import { ehUsuarioSemFilial, entraEm, ErroHttp, MENSAGEM_USUARIO_SEM_FILIAL, type Perfil } from '@macuxi/platform-sdk';
import { Banner, Button, Card, colors, fonte, Icon, initials, RodapeLegal, rotuloDoPerfil, Screen, type as t } from '@macuxi/ui/mobile';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AcimaDoTeclado } from '@/components/acima-do-teclado';
import { FaixaDoLogin } from '@/components/faixa-login';
import { ENTRADA_SERVIDOR } from '@/components/servidor';
import { TelaEntrada } from '@/components/tela-entrada';
import { ondeOPerfilEntra, ordenarUsuariosDaDemo } from '@/lib/acesso';
import { normalizeApiUrl } from '@/lib/api-url';
import { ESPERA_BARRA_SERVIDOR_MS, ROTULO_SERVIDOR, servidorNaAbertura, TEMPO_SERVIDOR_ABERTURA_MS } from '@/lib/entrada';
import { areaDaFaixa, ETAPA_INICIAL, etapaDeVolta, propsDoLogin, type EtapaLogin } from '@/lib/etapa-login';
import { guardarAvisoPosLogin } from '@/lib/aviso-pos-login';
import { URL_PRIVACIDADE, URL_TERMOS } from '@/lib/paginas-legais';
import { avisoDeServidorNoLogin, mensagemServidorFalhou } from '@/lib/endereco-do-build';
import { ApiClient, errorMessage } from '@/services/api';
import { usePlataforma, usuarioDaFaseM } from '@/state/plataforma';

/** Teclado aberto? Com ele aberto a barra de navegação fica coberta e o espaço dela não é somado. */
function useTecladoAberto() {
  // a etapa pode montar com o teclado já aberto (volta do Esqueci com o campo em foco)
  const [aberto, setAberto] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const mostrou = Keyboard.addListener('keyboardDidShow', () => setAberto(true));
    const escondeu = Keyboard.addListener('keyboardDidHide', () => setAberto(false));
    return () => {
      mostrou.remove();
      escondeu.remove();
    };
  }, []);
  return aberto;
}

/**
 * Antes do login, na tela de entrada (T-0172): confere o servidor (`/saude`). O logo fica enquanto confere; a barra
 * "Conferindo o servidor" só aparece se passar de `ESPERA_BARRA_SERVIDOR_MS`, e o login abre no máximo em
 * `TEMPO_SERVIDOR_ABERTURA_MS`. Servidor fora: o login já abre com o aviso de servidor indisponível.
 */
function useServidorNaAbertura(aoFalhar: (mensagem: string) => void): { conferindo: boolean; barra: boolean } {
  const { apiUrl, testApiUrl, offline, perfilBuild } = usePlataforma();
  // o que vale é o endereço e o build da abertura: o teste roda uma vez por montagem
  const inicial = useRef({ conferir: !servidorNaAbertura.conferido && !offline, apiUrl, testApiUrl, perfilBuild, aoFalhar }).current;
  const [conferindo, setConferindo] = useState(inicial.conferir);
  const [barra, setBarra] = useState(false);
  useEffect(() => {
    if (!inicial.conferir) return;
    servidorNaAbertura.conferido = true;
    let vivo = true;
    // timer-permitido: barra da entrada e limite do teste do servidor, uma vez por abertura (sem consulta repetida)
    const mostrar = setTimeout(() => vivo && setBarra(true), ESPERA_BARRA_SERVIDOR_MS);
    // timer-permitido: idem
    const limite = setTimeout(() => vivo && setConferindo(false), TEMPO_SERVIDOR_ABERTURA_MS);
    void inicial
      .testApiUrl(inicial.apiUrl)
      .then((r) => {
        if (vivo && !r.ok) inicial.aoFalhar(mensagemServidorFalhou(inicial.perfilBuild) ?? r.message);
      })
      .catch(() => undefined)
      .finally(() => {
        if (vivo) setConferindo(false);
      });
    return () => {
      vivo = false;
      clearTimeout(mostrar);
      clearTimeout(limite);
    };
  }, [inicial]);
  return { conferindo, barra };
}

export default function LoginScreen() {
  const { modo } = usePlataforma();
  return modo === 'demo' ? <LoginDemo /> : <LoginReal />;
}

/** Login real: tela do Core + "Crie sua senha" + "Esqueci a senha" + aviso de aparelho bloqueado (RN-CORE-15) + rodapé legal. */
function LoginReal() {
  const {
    apiUrl,
    apiOverride,
    defaultApiUrl,
    avisoLogin,
    loginComSenha,
    offline,
    pedirSenha,
    perfilBuild,
    servidorEditavelNoLogin,
    setApiUrl,
    testApiUrl,
    semFilial,
    trocarSenha,
    variante,
  } = usePlataforma();
  const [aviso, setAviso] = useState<string | null>(null);
  const [servidorFora, setServidorFora] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<EtapaLogin>(ETAPA_INICIAL);
  const [editandoServidor, setEditandoServidor] = useState(false);
  const [urlServidor, setUrlServidor] = useState(apiUrl);
  const [msgServidor, setMsgServidor] = useState<{ ok: boolean; message: string } | null>(null);
  const [salvandoServidor, setSalvandoServidor] = useState(false);
  const insets = useSafeAreaInsets();
  const teclado = useTecladoAberto();
  const area = areaDaFaixa(variante);
  const podeAlterarServidor = Boolean(servidorEditavelNoLogin ?? perfilBuild === 'homologacao');
  // volta com o e-mail preenchido (spec ciclo-de-senha §2 item 8 e §3 Confirmação item 4); a senha nunca volta
  const voltarAoLogin = useCallback((avisoDoLogin: string | null | undefined, email: string) => setEtapa(etapaDeVolta(avisoDoLogin, email)), []);
  const servidor = useServidorNaAbertura(setServidorFora);

  useEffect(() => {
    setUrlServidor(apiUrl);
  }, [apiUrl]);

  const salvarServidorLogin = async () => {
    if (!podeAlterarServidor || salvandoServidor) return;
    setSalvandoServidor(true);
    setMsgServidor(null);
    try {
      const u = normalizeApiUrl(urlServidor);
      const res = await testApiUrl(u);
      setMsgServidor(res);
      if (res.ok) {
        setUrlServidor(u);
        setServidorFora(null);
        await setApiUrl(u === defaultApiUrl ? null : u);
      }
    } finally {
      setSalvandoServidor(false);
    }
  };

  // voltar do Android na troca ou no pedido: volta ao login (nunca para dentro do app, que não abriu)
  useEffect(() => {
    if (etapa.tipo === 'entrar') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      voltarAoLogin(null, etapa.email);
      return true;
    });
    return () => sub.remove();
  }, [etapa, voltarAoLogin]);

  const entrar = async (campos: CamposLogin) => {
    setAviso(null);
    setServidorFora(null);
    try {
      await loginComSenha(campos);
      router.replace('/sync');
    } catch (e) {
      // senha certa e temporária: direto à "Crie sua senha", sem texto
      const troca = detalhesDaTroca(e);
      if (troca) {
        setEtapa({ tipo: 'trocar', email: campos.email.trim(), senha_atual: campos.senha, motivo: troca.motivo });
        return;
      }
      // T-0176: sem filial de cadastro — o aviso vem do estado da plataforma; sem erro, a senha digitada fica no campo
      if (ehUsuarioSemFilial(e)) return;
      if (e instanceof ErroHttp && e.codigo === 'PERFIL_FORA_DO_APP') {
        setAviso(e.message);
        return;
      }
      // endereço fixo (T-0038): servidor fora do ar não pede endereço; a mensagem é só "tente mais tarde"
      const fora = avisoDeServidorNoLogin(perfilBuild, e);
      if (fora) {
        setServidorFora(fora);
        return;
      }
      // RN-CORE-15: o aparelho já foi limpo; o aviso (`avisoLogin`) vai no lugar do erro da TelaLogin
      if (ehAparelhoBloqueado(e)) return;
      throw e;
    }
  };

  if (servidor.conferindo) return <TelaEntrada variante={variante} barra={servidor.barra ? { rotulo: ROTULO_SERVIDOR, pct: null } : null} />;

  if (etapa.tipo === 'trocar') {
    const atual = etapa;
    return (
      <AcimaDoTeclado>
        <FaixaDoLogin area={area} />
        <TelaCrieSuaSenha
          motivo={atual.motivo}
          email={atual.email}
          semInternet={offline}
          onSalvar={async (senhaNova) => {
            await trocarSenha({ email: atual.email, senha_atual: atual.senha_atual, senha_nova: senhaNova });
            guardarAvisoPosLogin(AVISO_SENHA_CRIADA);
            router.replace('/sync');
          }}
          onVoltar={(avisoDaTroca) => voltarAoLogin(avisoDaTroca, atual.email)}
        />
      </AcimaDoTeclado>
    );
  }

  if (etapa.tipo === 'esqueci') {
    return (
      <AcimaDoTeclado>
        <FaixaDoLogin area={area} />
        <TelaEsqueciSenha inicial={{ email: etapa.email }} semInternet={offline} onPedir={pedirSenha} onVoltar={(c) => voltarAoLogin(null, c.email)} />
      </AcimaDoTeclado>
    );
  }

  // o e-mail que veio da troca ou do pedido
  const { key: chaveDoLogin, ...doLogin } = propsDoLogin(etapa);
  // T-0176 (tela 13): o aviso de sem filial ocupa o lugar do erro; quem saiu pelo 403 volta com o e-mail preenchido
  const emailInicial = doLogin.emailInicial ?? semFilial?.email ?? undefined;
  // um aviso por vez, no lugar do `login.erro` da TelaLogin (spec v1044-entrada-sem-empresa §3; R-20261110-093124): aparelho
  // bloqueado (RN-CORE-15), perfil fora do app (RN-CORE-33, atenção), servidor fora, sem filial (T-0176) ou o da volta
  const avisoDoShell = avisoLogin
    ? { tom: 'danger' as const, texto: avisoLogin }
    : aviso
      ? { tom: 'warning' as const, texto: aviso }
      : servidorFora
        ? { tom: 'danger' as const, texto: servidorFora }
        : semFilial
          ? MENSAGEM_USUARIO_SEM_FILIAL
          : doLogin.aviso;
  return (
    <AcimaDoTeclado>
      <FaixaDoLogin area={area} />
      <TelaLogin
        key={chaveDoLogin}
        aviso={avisoDoShell}
        {...(emailInicial ? { emailInicial } : {})}
        onEntrar={entrar}
        onEsqueci={(c) => setEtapa({ tipo: 'esqueci', email: c.email.trim() })}
      />
      <View style={[styles.rodape, { paddingBottom: 12 + (teclado ? 0 : insets.bottom) }]} testID="login.rodape">
        {/* 1A-01: seletor de servidor exclusivo para homologação (ou flag explícita fora de produção) */}
        {podeAlterarServidor ? (
          editandoServidor ? (
            <Card testID="login.servidor-card" style={{ padding: 14, gap: 10 }}>
              <Text style={t.bodyStrong}>Alterar servidor (homologação)</Text>
              <TextInput
                testID="login.servidor-input"
                value={urlServidor}
                onChangeText={setUrlServidor}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={ENTRADA_SERVIDOR}
              />
              <Text style={t.small}>
                {apiOverride ? `Personalizado. Padrão: ${defaultApiUrl}` : `Usando padrão: ${defaultApiUrl}`}
              </Text>
              {msgServidor ? (
                <Text testID="login.servidor-msg" style={[t.small, { color: msgServidor.ok ? colors.success : colors.danger }]}>
                  {msgServidor.message}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  testID="login.servidor-salvar"
                  label={salvandoServidor ? 'Testando…' : 'Testar e salvar'}
                  variant="dark"
                  disabled={salvandoServidor}
                  style={{ flex: 1 }}
                  onPress={() => void salvarServidorLogin()}
                />
                <Button
                  testID="login.servidor-padrao"
                  label="Padrão"
                  variant="outline"
                  disabled={salvandoServidor}
                  onPress={() => {
                    setUrlServidor(defaultApiUrl);
                    setMsgServidor(null);
                    setServidorFora(null);
                    void setApiUrl(null);
                  }}
                />
                <Button
                  testID="login.servidor-fechar"
                  label="Fechar"
                  variant="outline"
                  disabled={salvandoServidor}
                  onPress={() => setEditandoServidor(false)}
                />
              </View>
            </Card>
          ) : !teclado ? (
            <Button
              testID="login.alterar-servidor"
              label="Alterar servidor"
              variant="outline"
              onPress={() => setEditandoServidor(true)}
            />
          ) : null
        ) : null}
        {/* T-0204: rodapé legal só no Entrar e com o teclado fechado */}
        {teclado ? null : <RodapeLegal termosUrl={URL_TERMOS} privacidadeUrl={URL_PRIVACIDADE} />}
      </View>
    </AcimaDoTeclado>
  );
}

/** Demonstração (mock-api da Fase M): escolher um usuário fictício, sem senha. */
function LoginDemo() {
  const { apiUrl, loginDemo, perfilBuild, variante } = usePlataforma();
  const insets = useSafeAreaInsets();
  // endereço fixo (T-0038): falha de servidor vira "Servidor indisponível — tente mais tarde", sem detalhe de endereço
  const falhaServidor = mensagemServidorFalhou(perfilBuild);
  const [users, setUsers] = useState<FakeUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (url: string) => {
    setError(null);
    setUsers(null);
    try {
      const res = await new ApiClient(url, null).users();
      setUsers(res.items);
    } catch (e) {
      setError(falhaServidor ?? `Não foi possível falar com o servidor. ${errorMessage(e)}`);
      setUsers([]);
    }
  }, [falhaServidor]);

  useEffect(() => {
    void load(apiUrl);
  }, [apiUrl, load]);

  const enter = async (u: FakeUser) => {
    setBusy(u.id);
    setError(null);
    try {
      await loginDemo(u);
      router.replace('/sync');
    } catch (e) {
      setError(avisoDeServidorNoLogin(perfilBuild, e) ?? `Não foi possível falar com o servidor. ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const todos = ordenarUsuariosDaDemo((users ?? []).map(usuarioDaFaseM));
  const sellers = todos.filter((u) => entraEm(variante, u.perfil));
  const others = todos.filter((u) => !entraEm(variante, u.perfil));
  const rotulo = (p: Perfil | null) => (p ? rotuloDoPerfil(p) : 'Perfil desconhecido');

  return (
    <AcimaDoTeclado>
      <Screen gap={16} top={36} contentStyle={{ paddingBottom: 20 + insets.bottom }}>
        <View style={{ gap: 4 }}>
          <Text style={styles.brand}>MACUXI FDV</Text>
          <Text style={t.h1}>Quem está entrando?</Text>
          <Text style={t.sub}>Demonstração: escolha um usuário fictício. Sem senha.</Text>
        </View>

        {error ? (
          <Banner icon="alert" tone="danger" testID="login.demo-erro">
            {error}
          </Banner>
        ) : null}

        <View style={{ gap: 8 }}>
          <Text style={t.rotulo}>{variante === 'gestao' ? 'Supervisores e gerentes' : 'Vendedores e promotores'}</Text>
          {users === null ? (
            <ActivityIndicator color={colors.accent} style={{ paddingVertical: 20 }} />
          ) : (
            <Card>
              {sellers.map((u, i) => (
                <Pressable
                  key={u.id}
                  testID={`user-${u.name}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Entrar como ${u.name}`}
                  onPress={() => void enter(u)}
                  disabled={Boolean(busy)}
                  style={({ pressed }) => [styles.userRow, i < sellers.length - 1 && styles.divider, pressed && { backgroundColor: colors.accentTint }]}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{initials(u.name)}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={t.bodyStrong}>{u.name}</Text>
                    <Text style={t.small}>
                      {rotulo(u.perfil)}
                      {u.team_name ? ` · ${u.team_name}` : ''}
                    </Text>
                  </View>
                  {busy === u.id ? <ActivityIndicator color={colors.accent} /> : <Icon name="chevron" size={18} color={colors.ink2} />}
                </Pressable>
              ))}
            </Card>
          )}
        </View>

        {others.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={t.rotulo}>Outros perfis</Text>
            <Card>
              {others.map((u, i) => (
                <View key={u.id} style={[styles.userRow, styles.muted, i < others.length - 1 && styles.divider]}>
                  <View style={[styles.avatar, { backgroundColor: colors.neutralBg }]}>
                    <Text style={[styles.avatarText, { color: colors.neutralInk }]}>{initials(u.name)}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={t.bodyStrong}>{u.name}</Text>
                    <Text style={t.small}>{rotulo(u.perfil)}
                      {ondeOPerfilEntra(u.perfil) ? ` · usa ${ondeOPerfilEntra(u.perfil)}` : ''}</Text>
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}
      </Screen>
    </AcimaDoTeclado>
  );
}

const styles = StyleSheet.create({
  // texto laranja sobre claro: accentInk (contraste >= 4,5:1; docs/design/componentes.md §1.1)
  brand: { ...fonte.bold, fontSize: 12, letterSpacing: 1.2, color: colors.accentInk },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 60 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
  muted: { opacity: 0.75 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  avatarText: { ...fonte.bold, fontSize: 14, color: '#FFFFFF' },
  rodape: { gap: 10, paddingHorizontal: 16, paddingBottom: 16 },
});
