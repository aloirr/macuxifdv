/**
 * Formulário do login real (RF-CORE-01; ADR 0078): só e-mail + senha (a empresa vem do usuário). Componente de apresentação:
 * o shell (apps/mobile) passa `onEntrar` (que chama `entrarComSenha` com o transporte HTTP, guarda os tokens e abre
 * o app). Alvos de toque >= 48 dp; erros em português com a ação seguinte.
 * testIDs: login.tela, login.email, login.senha, login.entrar, login.erro, login.senha-olho, login.esqueci.
 * T-0094: `onEsqueci` (link "Esqueci a senha", alvo >= 48 dp) leva o e-mail já digitado para a `TelaEsqueciSenha`;
 * `aviso` mostra, no lugar do erro, o texto de uma volta (ex.: "Esta senha não vale mais. Entre de novo.").
 * Um aviso só, entre a Senha e o "Entrar" (R-20261110-093124): o erro do login ou o `aviso` do shell (string = perigo; `{ tom, texto }` = tom escolhido).
 */
import { Banner, BARRA_DE_ACOES, Button, CampoSenha, CampoTexto, colors, Screen, type as t } from '@macuxi/ui/mobile';
import { useRef, useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';

import { codigoDoErro, tomDoErroDoLogin } from '../../contracts';
import { camposIniciaisDoLogin, mensagemDeErroDeLogin, validarLogin, type CamposLogin, type ErrosLogin } from '../lib/login';
import { entradaCompacta } from './entrada-compacta';
import { estilosDeAcesso } from './estilos-de-acesso';

export interface AvisoDoLogin {
  tom: 'danger' | 'warning';
  texto: string;
}

export interface PropsTelaLogin {
  /** A entrada pública rola o formulário junto com a marca e os termos. */
  rolagemExterna?: boolean;
  /** E-mail para reabrir o login preenchido (volta de Crie sua senha / Esqueci a senha). */
  emailInicial?: string;
  /** Faz o login; lança em caso de erro (a tela mostra a mensagem). */
  onEntrar: (campos: CamposLogin) => Promise<void>;
  /** "Esqueci a senha": o shell abre a tela de pedido com o que já foi digitado. */
  onEsqueci?: (campos: Pick<CamposLogin, 'email'>) => void;
  /** Aviso do shell (volta de "Crie sua senha", aparelho bloqueado, perfil fora do app, servidor fora), no lugar do `login.erro`. */
  aviso?: string | AvisoDoLogin | null;
}

export function TelaLogin({ emailInicial, onEntrar, onEsqueci, aviso, rolagemExterna }: PropsTelaLogin) {
  const [campos, setCampos] = useState<CamposLogin>(camposIniciaisDoLogin(emailInicial));
  const [erros, setErros] = useState<ErrosLogin>({});
  const [erro, setErro] = useState<AvisoDoLogin | null>(null);
  const [entrando, setEntrando] = useState(false);
  const senha = useRef<TextInput>(null);
  const [senhaVisivel, setSenhaVisivel] = useState(false);

  const mudar = (campo: keyof CamposLogin) => (v: string) => setCampos((c) => ({ ...c, [campo]: v }));

  const entrar = async () => {
    if (entrando) return;
    const e = validarLogin(campos);
    setErros(e);
    setErro(null);
    if (Object.keys(e).length > 0) return;
    Keyboard.dismiss();
    setEntrando(true);
    try {
      await onEntrar(campos);
    } catch (x) {
      setErro({ tom: tomDoErroDoLogin(codigoDoErro(x)), texto: mensagemDeErroDeLogin(x) });
      setCampos((c) => ({ ...c, senha: '' }));
    } finally {
      setEntrando(false);
    }
  };

  const doShell: AvisoDoLogin | null = typeof aviso === 'string' ? { tom: 'danger', texto: aviso } : (aviso ?? null);
  const avisoVisivel = erro ?? doShell;

  return (
    <Screen
      compacta
      rolagemExterna={rolagemExterna}
      gap={16}
      top={20}
      contentStyle={entradaCompacta.corpo}
      testID="login.tela"
      rodape={
        <View style={entradaCompacta.acoesLogin}>
          <Button
            testID="login.entrar"
            label="Entrar"
            variant="accent"
            height={BARRA_DE_ACOES.alturaNoCelular}
            quebrarLinha
            loading={entrando}
            onPress={() => void entrar()}
          />
          {onEsqueci ? (
            <Pressable
              testID="login.esqueci"
              accessibilityRole="button"
              accessibilityLabel="Esqueci a senha"
              onPress={() => onEsqueci({ email: campos.email })}
              style={estilosDeAcesso.link}
            >
              <Text style={estilosDeAcesso.linkTexto}>Esqueci a senha</Text>
            </Pressable>
          ) : null}
        </View>
      }
    >
      <Text style={t.h1} accessibilityRole="header">Entrar</Text>

      <CampoTexto
        rotulo="E-mail"
        obrigatorio
        valor={campos.email}
        erro={erros.email}
        testID="login.email"
        aoMudar={mudar('email')}
        autoCapitalize="none"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => senha.current?.focus()}
      />
      <View style={{ gap: 4 }}>
        <CampoSenha
          rotulo="Senha"
          obrigatorio
          valor={campos.senha}
          erro={Boolean(erros.senha)}
          testID="login.senha"
          testIDOlho="login.senha-olho"
          aoMudar={mudar('senha')}
          visivel={senhaVisivel}
          aoAlternar={() => setSenhaVisivel((v) => !v)}
          returnKeyType="go"
          submitBehavior="submit"
          inputRef={senha}
          onSubmitEditing={() => void entrar()}
        />
        {erros.senha ? <Text accessibilityLiveRegion="polite" style={[t.small, { color: colors.danger }]}>{erros.senha}</Text> : null}
      </View>

      {avisoVisivel ? (
        <Banner tone={avisoVisivel.tom} icon="alert" testID="login.erro">
          {avisoVisivel.texto}
        </Banner>
      ) : null}
    </Screen>
  );
}
