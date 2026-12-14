/**
 * Novo cliente / Corrigir cliente (APP-UI-01; v1.0.28 / v1.0.30: RF-CORE-10, RN-CORE-78 e RN-CORE-79, ADR 0069;
 * docs/design/telas/campo-cliente-pre-cadastro.md).
 * Superfície principal: `FolhaNovoCliente` (`Folha` de tela quase cheia com `evitarTeclado`, `rodapeFixo` F12 e rascunho SQLite
 * offline via `motor.armazenamentoDoModulo('core')`), aberta sobre a carteira (`TelaClientes`) ou sobre a ficha do recusado (`TelaCliente`).
 * Fallback: a rota `/m/novo-cliente` (`PaginaNovoCliente` / `TelaNovoClientePreCadastro`) segue funcionando se chamada diretamente.
 */
import { AvisoRodape, Botao, CabecalhoTela, CampoEscolha, CampoTexto, colors, Folha, Icon, RotuloSecao, faltaVisivel, type as t, useAvisoRodape, type FaltaDoCampo } from '@macuxi/ui/mobile';
import { somenteDigitos } from '@macuxi/comum';
import { useAmbiente, useBloquearSaida, useMotorSync } from '@macuxi/platform-sdk/react';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, Text, View } from 'react-native';

import type { ClienteSync, ParametroSync } from '../../contracts';
import {
  copiarEnderecoPrincipal,
  ENDERECO_IBGE_VAZIO,
  FALTA_OBRIGATORIO_PRE_CADASTRO,
  motivoSoDeCamposFaltantes,
  payloadDoEnderecoIbge,
  podePreCadastrarCliente,
  ROTULO_TIPO_ENDERECO,
  situacaoDoPreCadastro,
  validarPreCadastro,
  type EnderecoFormularioIbge,
} from '../../domain';
import { BlocoEnderecoIbgeMobile, useIbgeMobile } from '../components/bloco-endereco-ibge-mobile';
import { abrirCliente, PARAM_CLIENTE_ID, ROTA_CLIENTES } from '../lib/navegacao';
import {
  avisarClienteSalvo,
  clienteComDocumento,
  correcaoDoCliente,
  ENTIDADE_PRE_CADASTRO,
  gravarRascunhoPreCadastro,
  lerRascunhoPreCadastro,
  limparRascunhoPreCadastro,
  obrigatoriosDasLinhas,
  salvarPreCadastro,
  sobreporPreCadastros,
  type BaseDaCorrecao,
} from '../lib/pre-cadastro-local';
import { CAMPO_VENDEDOR, colunaExigida, COLUNAS_FORMULARIO, primeiraColunaMarcada, rotuloDoCampo, valoresDosDados, type ColunaFormulario as Coluna, type ValoresPreCadastro } from '../lib/pre-cadastro-formulario';

export interface PropsTelaNovoClientePreCadastro {
  /** "Corrigir e reenviar": abre o formulário preenchido do mesmo cliente (mesmo id), que vai como revisão nova. */
  clienteId?: string;
}

export interface PropsFolhaNovoCliente extends PropsTelaNovoClientePreCadastro {
  visivel: boolean;
  onFechar: () => void;
  /** Chamado após salvar com sucesso na fila offline/online (para a lista/ficha mostrar o feedback sem sair do lugar). */
  onSalvo?: (id: string) => void;
}

const vazioDoFormulario = (): ValoresPreCadastro => valoresDosDados({});

/** A página do shell (`/m/novo-cliente`, fallback direto): lê `clienteId` da query e monta a tela. */
export function PaginaNovoCliente() {
  const params = useLocalSearchParams<{ [K in typeof PARAM_CLIENTE_ID]?: string }>();
  return <TelaNovoClientePreCadastro clienteId={params[PARAM_CLIENTE_ID] || undefined} />;
}

export function TelaNovoClientePreCadastro({ clienteId }: PropsTelaNovoClientePreCadastro) {
  const { motor } = useMotorSync();
  const perfil = motor?.ambiente.usuario()?.perfil;
  // RN-CORE-78: sem usuário, ou com perfil que não pré-cadastra, a tela não abre (a página já é só do vendedor; a API revalida)
  if (!perfil || !podePreCadastrarCliente(perfil)) return null;
  return <Formulario key={clienteId ?? 'novo'} clienteId={clienteId} modo="pagina" />;
}

/**
 * Superfície modal `Folha` de tela quase cheia para Novo cliente e Corrigir cadastro recusado (APP-UI-01):
 * abre sobre a carteira ou sobre a ficha do cliente, preservando busca, filtro e posição ao fechar.
 */
export function FolhaNovoCliente({ visivel, clienteId, onFechar, onSalvo }: PropsFolhaNovoCliente) {
  const { motor } = useMotorSync();
  const perfil = motor?.ambiente.usuario()?.perfil;
  if (!visivel || !perfil || !podePreCadastrarCliente(perfil)) return null;
  return <Formulario key={clienteId ?? 'novo'} clienteId={clienteId} modo="folha" onFechar={onFechar} onSalvo={onSalvo} />;
}

interface PropsFormularioInterno {
  clienteId?: string;
  modo: 'folha' | 'pagina';
  onFechar?: () => void;
  onSalvo?: (id: string) => void;
}

function Formulario({ clienteId, modo, onFechar, onSalvo }: PropsFormularioInterno) {
  const { motor } = useMotorSync();
  const ambiente = useAmbiente();
  const armazem = useMemo(() => motor?.armazenamentoDoModulo('core') ?? null, [motor]);
  const aviso = useAvisoRodape();
  // o UUID nasce no aparelho uma vez (ou é restaurado do rascunho SQLite para evitar duplicação); a correção usa o id do cliente (RN-CORE-78)
  const [novoId, setNovoId] = useState<string>(() => clienteId ?? ambiente.novoId());
  const id = clienteId ?? novoId;
  const [base, setBase] = useState<BaseDaCorrecao | null>(null);
  // erros por campo da recusa: marcados desde a entrada; a marca de um campo sai quando o valor dele muda (spec §3.1)
  const [errosRecusa, setErrosRecusa] = useState<Partial<Record<Coluna, string>>>({});
  const [erroVendedor, setErroVendedor] = useState<string | null>(null);
  const [valores, setValores] = useState<ValoresPreCadastro>(vazioDoFormulario);
  const [codigoUf, setCodigoUf] = useState('');
  const [codigoMunicipio, setCodigoMunicipio] = useState('');
  const [complementoPrincipal, setComplementoPrincipal] = useState('');
  const [cobrancaMesmo, setCobrancaMesmo] = useState(true);
  const [cobranca, setCobranca] = useState<EnderecoFormularioIbge>({ ...ENDERECO_IBGE_VAZIO });
  const [entregaMesmo, setEntregaMesmo] = useState(true);
  const [entrega, setEntrega] = useState<EnderecoFormularioIbge>({ ...ENDERECO_IBGE_VAZIO });
  const [alterado, setAlterado] = useState(false);
  const [prontoRascunho, setProntoRascunho] = useState(false);
  const [tentou, setTentou] = useState(false);
  const [saiu, setSaiu] = useState<ReadonlySet<string>>(new Set());
  const [folhaDescartar, setFolhaDescartar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [obrigatorios, setObrigatorios] = useState(() => obrigatoriosDasLinhas([]));
  const [carteira, setCarteira] = useState<readonly ClienteSync[]>([]);
  const [motivo, setMotivo] = useState<string | null>(null);
  // Código FDV do cliente em correção (só leitura; o Código ERP não existe enquanto a correção é possível)
  const [codigoFdv, setCodigoFdv] = useState<string | null>(null);
  // faltas que só o schema do contrato pega ao salvar (a tela não volta em silêncio)
  const [errosSalvar, setErrosSalvar] = useState<Record<string, string>>({});
  const rolagem = useRef<ScrollView>(null);
  const posicoes = useRef<Partial<Record<Coluna, number>>>({});
  const ibgePrincipal = useIbgeMobile(valores.uf ?? '', codigoMunicipio);
  const salvo = useRef(false);
  const descartando = useRef(false);

  // parâmetro, carteira e rascunho SQLite lidos do aparelho (offline); a correção preenche o formulário uma vez
  useEffect(() => {
    if (!motor) return;
    let ativo = true;
    void (async () => {
      const [parametros, clientes] = await Promise.all([motor.linhas<ParametroSync>('parametro'), motor.linhas<ClienteSync>('cliente')]);
      if (!ativo) return;
      setObrigatorios(obrigatoriosDasLinhas(parametros));
      setCarteira(clientes);
      const fila = motor.sobreposicao([ENTIDADE_PRE_CADASTRO]);
      const correcao = clienteId ? correcaoDoCliente(clientes, fila, clienteId) : null;
      const atual = clienteId ? sobreporPreCadastros(clientes, fila, new Date().toISOString()).find((c) => c.id === clienteId) : undefined;
      if (correcao && atual) {
        setValores(correcao.valores);
        setBase(correcao.base);
        setErrosRecusa(correcao.erros);
        setErroVendedor(correcao.erro_vendedor);
        setMotivo(situacaoDoPreCadastro(atual).motivo);
        setCodigoFdv(atual.codigo_fdv ?? null);
        if (atual.codigo_uf) setCodigoUf(atual.codigo_uf);
        if (atual.codigo_municipio) setCodigoMunicipio(atual.codigo_municipio);
      } else if (clienteId) {
        // o cliente não está no aparelho (nem no pull nem na fila): não há o que corrigir, volta/fecha (spec §4)
        salvo.current = true;
        setAlterado(false);
        if (modo === 'folha' && onFechar) onFechar();
        else router.replace(ROTA_CLIENTES as never);
        return;
      }

      if (armazem) {
        const rascunho = await lerRascunhoPreCadastro(armazem, clienteId, correcao?.base.revisao_base).catch(() => null);
        if (!ativo) return;
        if (rascunho) {
          if (!clienteId) setNovoId(rascunho.id);
          setValores(rascunho.valores);
          setCodigoUf(rascunho.codigo_uf ?? '');
          setCodigoMunicipio(rascunho.codigo_municipio ?? '');
          setComplementoPrincipal(rascunho.complemento_principal ?? '');
          setCobrancaMesmo(rascunho.cobranca_mesmo ?? true);
          setCobranca(rascunho.cobranca ?? { ...ENDERECO_IBGE_VAZIO });
          setEntregaMesmo(rascunho.entrega_mesmo ?? true);
          setEntrega(rascunho.entrega ?? { ...ENDERECO_IBGE_VAZIO });
          setAlterado(true);
        }
      }
      if (ativo) setProntoRascunho(true);
    })();
    return () => {
      ativo = false;
    };
  }, [motor, armazem, clienteId, modo, onFechar]);

  // persiste rascunho inacabado no SQLite do módulo `core` enquanto houver alteração não salva
  useEffect(() => {
    if (!armazem || !prontoRascunho || !alterado || salvo.current || descartando.current) return;
    void gravarRascunhoPreCadastro(
      armazem,
      {
        id,
        cliente_id: clienteId ?? null,
        valores,
        codigo_uf: codigoUf,
        codigo_municipio: codigoMunicipio,
        complemento_principal: complementoPrincipal,
        cobranca_mesmo: cobrancaMesmo,
        cobranca,
        entrega_mesmo: entregaMesmo,
        entrega,
        revisao_base: base?.revisao_base ?? null,
        atualizado_em: new Date().toISOString(),
      },
      clienteId,
    ).catch(() => undefined);
  }, [armazem, prontoRascunho, alterado, id, clienteId, valores, codigoUf, codigoMunicipio, complementoPrincipal, cobrancaMesmo, cobranca, entregaMesmo, entrega, base]);

  const duplicado = useMemo(() => clienteComDocumento(carteira, valores.documento ?? '', id), [carteira, valores.documento, id]);
  const faltas = useMemo(() => {
    const r = validarPreCadastro(valores, obrigatorios).erros;
    if (duplicado) r.documento = 'Já é cliente';
    return { ...errosSalvar, ...r };
  }, [valores, obrigatorios, duplicado, errosSalvar]);

  // 422 CAMPOS_OBRIGATORIOS: o campo marcado já diz o que falta, então a linha do topo sai; nos outros motivos ela fica (RD-2655)
  const motivoNoCampo = tentou && motivoSoDeCamposFaltantes(motivo) && COLUNAS_FORMULARIO.some((c) => faltas[c]);
  const falta = (c: Coluna): string | null => {
    const texto = faltas[c];
    const f: FaltaDoCampo | null = texto ? { texto, quando: texto === FALTA_OBRIGATORIO_PRE_CADASTRO ? 'vazio' : 'invalido' } : null;
    return (f && faltaVisivel(f, { tentou, saiu: saiu.has(c) })) || errosRecusa[c] || null;
  };
  // só o rótulo: até 11 dígitos é pessoa física ("Nome"); a exigência da IE é a do domain (`colunaExigida`)
  const pessoaFisica = somenteDigitos(valores.documento).length <= 11;
  const mudar = (c: Coluna) => (texto: string) => {
    setAlterado(true);
    setErrosSalvar({});
    setErrosRecusa((e) => (e[c] ? { ...e, [c]: undefined } : e));
    setValores((v) => ({ ...v, [c]: texto }));
  };
  const principalForm = useMemo<EnderecoFormularioIbge>(
    () => ({
      codigo_uf: codigoUf,
      uf: (valores.uf ?? '').trim().toUpperCase(),
      codigo_municipio: codigoMunicipio,
      municipio: (valores.cidade ?? '').trim(),
      bairro: (valores.bairro ?? '').trim(),
      cep: (valores.cep ?? '').trim(),
      logradouro: (valores.logradouro ?? '').trim(),
      numero: (valores.numero ?? '').trim(),
      complemento: complementoPrincipal.trim(),
    }),
    [codigoUf, codigoMunicipio, complementoPrincipal, valores.uf, valores.cidade, valores.bairro, valores.cep, valores.logradouro, valores.numero],
  );
  const sair = () => {
    if (modo === 'folha' && onFechar) {
      onFechar();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace(ROTA_CLIENTES as never);
  };
  // RN-VEN-38: a confirmação "Descartar o cadastro?" vale no X, no Cancelar, no Voltar do cabeçalho, no Voltar do Android e na barra inferior
  const destino = useRef<() => void>(sair);
  const pedirSaida = (prosseguir: () => void) => {
    if (salvo.current || !alterado) return prosseguir();
    destino.current = prosseguir;
    setFolhaDescartar(true);
  };
  useBloquearSaida(alterado, pedirSaida);
  const aoVoltar = () => pedirSaida(sair);
  const confirmarDescarte = () => {
    descartando.current = true;
    setFolhaDescartar(false);
    setAlterado(false);
    if (armazem) void limparRascunhoPreCadastro(armazem, clienteId).catch(() => undefined);
    destino.current();
  };
  const marcarSaida = (c: Coluna) => () => setSaiu((s) => new Set(s).add(c));

  // a tela abre rolada até o primeiro campo com erro da recusa (spec §3.1), uma vez, quando a posição dele é conhecida
  const primeiraRecusa = primeiraColunaMarcada(errosRecusa);
  const rolouRecusa = useRef(false);
  const aoPosicionar = (c: Coluna, y: number) => {
    posicoes.current[c] = y;
    if (!rolouRecusa.current && c === primeiraRecusa) {
      rolouRecusa.current = true;
      rolarAte(c);
    }
  };
  const campoTexto = (c: Coluna, extra: Partial<React.ComponentProps<typeof CampoTexto>> = {}) => {
    const exigida = colunaExigida(valores, obrigatorios, c);
    return (
      <View key={c} onLayout={(e) => aoPosicionar(c, e.nativeEvent.layout.y)}>
        <CampoTexto
          testID={`novo-cliente-${c}`}
          rotulo={c === 'razao_social' && pessoaFisica ? 'Nome' : rotuloDoCampo(c)}
          valor={valores[c] ?? ''}
          aoMudar={mudar(c)}
          onBlur={marcarSaida(c)}
          opcional={!exigida}
          obrigatorio={exigida && c !== 'documento'}
          falta={falta(c)}
          returnKeyType="next"
          {...extra}
        />
      </View>
    );
  };

  function rolarAte(c: Coluna) {
    rolagem.current?.scrollTo({ y: Math.max(0, (posicoes.current[c] ?? 0) - 12), animated: true });
  }
  /** Rola até o primeiro campo com erro; devolve se achou algum. */
  function rolarAtePrimeira(erros: Partial<Record<Coluna, unknown>>): boolean {
    const primeira = primeiraColunaMarcada(erros);
    if (primeira) rolarAte(primeira);
    return primeira !== null;
  }

  async function salvar() {
    setTentou(true);
    if (rolarAtePrimeira(faltas) || !motor) return;
    setSalvando(true);
    const extras = {
      codigo_uf: codigoUf || null,
      codigo_municipio: codigoMunicipio || null,
      endereco_principal: payloadDoEnderecoIbge(principalForm),
      endereco_cobranca: payloadDoEnderecoIbge(cobrancaMesmo ? principalForm : cobranca, cobrancaMesmo),
      endereco_entrega: payloadDoEnderecoIbge(entregaMesmo ? principalForm : entrega, entregaMesmo),
    };
    const r = await salvarPreCadastro(motor, { id, valores, obrigatorios, online: motor.ambiente.online(), extras, base }).catch(() => null);
    setSalvando(false);
    if (!r) return aviso.mostrar({ texto: 'Não foi possível salvar. Toque em Salvar de novo.', tom: 'erro' });
    if (!r.ok) {
      setErrosSalvar(r.erros);
      // com campo marcado, o próprio campo diz o que corrigir; o aviso só entra quando o erro não aponta campo
      if (rolarAtePrimeira(r.erros)) return;
      return aviso.mostrar({ texto: 'Confira os campos marcados e toque em Salvar de novo.', tom: 'erro' });
    }
    // desmarca o formulário e limpa o rascunho SQLite antes de sair: o bloqueio de saída não pergunta depois de salvar
    salvo.current = true;
    setAlterado(false);
    if (armazem) await limparRascunhoPreCadastro(armazem, clienteId).catch(() => undefined);
    if (modo === 'folha') {
      if (onSalvo) onSalvo(r.id);
      else onFechar?.();
      return;
    }
    avisarClienteSalvo();
    // salvar = reenviar: volta à lista, com o cliente no topo, também na correção (spec §4)
    router.replace(ROTA_CLIENTES as never);
  }

  const titulo = clienteId ? 'Corrigir cliente' : 'Novo cliente';

  const campos = (
    <View style={{ gap: 12 }}>
      {codigoFdv && modo === 'folha' ? (
        <Text style={[t.sub, { color: colors.ink2 }]} testID="novo-cliente-codigo-fdv">
          {`Cód. FDV ${codigoFdv}`}
        </Text>
      ) : null}
      {motivo && !motivoNoCampo ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }} testID="novo-cliente-motivo" accessibilityRole="alert">
          <Icon name="alert" size={16} color={colors.danger} />
          <Text style={[t.sub, { flex: 1, color: colors.danger }]}>{motivo}</Text>
        </View>
      ) : null}
      {erroVendedor ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }} testID="novo-cliente-vendedor" accessibilityRole="alert">
          <Icon name="alert" size={16} color={colors.danger} />
          <Text style={[t.sub, { flex: 1, color: colors.danger }]}>{`${rotuloDoCampo(CAMPO_VENDEDOR)}: ${erroVendedor}`}</Text>
        </View>
      ) : null}
      {campoTexto('documento', { mascara: 'documento' })}
      {duplicado ? (
        <Pressable
          testID="novo-cliente-abrir-existente"
          accessibilityRole="link"
          onPress={() =>
            pedirSaida(() => {
              if (modo === 'folha') onFechar?.();
              abrirCliente(duplicado.id, 'Clientes');
            })
          }
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <Text style={[t.bodyStrong, { color: colors.accent }]}>Abrir</Text>
        </Pressable>
      ) : null}
      {campoTexto('razao_social', { autoCapitalize: 'words' })}
      {campoTexto('nome_fantasia', { autoCapitalize: 'words' })}
      <RotuloSecao texto="Contato" />
      {campoTexto('telefone', { mascara: 'telefone' })}
      {campoTexto('email', { keyboardType: 'email-address', autoCapitalize: 'none' })}
      <RotuloSecao texto={ROTULO_TIPO_ENDERECO.principal} />
      <CampoEscolha
        testID="novo-cliente-uf"
        obrigatorio={colunaExigida(valores, obrigatorios, 'uf')}
        rotulo={rotuloDoCampo('uf')}
        titulo={rotuloDoCampo('uf')}
        opcoes={ibgePrincipal.opcoesUf}
        valor={valores.uf ?? null}
        onEscolher={(o: { id: string }) => {
          const achada = ibgePrincipal.ufs.find((u) => u.sigla === o.id);
          setCodigoUf(achada?.codigo ?? '');
          setCodigoMunicipio('');
          mudar('uf')(o.id);
          marcarSaida('uf')();
        }}
        placeholder="Escolher"
        placeholderBusca="Buscar"
        rotuloFechar="Fechar"
        falta={falta('uf')}
      />
      {ibgePrincipal.municipios.length > 0 ? (
        <CampoEscolha
          testID="novo-cliente-municipio-ibge"
          rotulo="Cidade (IBGE)"
          titulo="Escolher cidade"
          opcoes={ibgePrincipal.municipios.map((m) => ({ id: m.codigo, rotulo: `${m.nome} (${m.codigo})` }))}
          valor={codigoMunicipio || null}
          onEscolher={(o: { id: string }) => {
            const m = ibgePrincipal.municipios.find((item) => item.codigo === o.id);
            if (!m) return;
            setCodigoMunicipio(m.codigo);
            setCodigoUf(m.codigo_uf);
            mudar('cidade')(m.nome);
            marcarSaida('cidade')();
          }}
          placeholder="Escolher cidade"
          placeholderBusca="Buscar cidade"
          rotuloFechar="Fechar"
        />
      ) : null}
      {/* cadeia do "Próximo": ... Bairro > Cidade; a Cidade fecha o teclado ("Concluir"), a UF abre por toque e a Inscrição é o último campo */}
      {campoTexto('cidade', { autoCapitalize: 'words', returnKeyType: 'done' })}
      {ibgePrincipal.temMalhaBairros && ibgePrincipal.bairros.length > 0 ? (
        <CampoEscolha
          testID="novo-cliente-bairro-ibge"
          rotulo="Bairro (IBGE)"
          titulo="Escolher bairro"
          opcoes={ibgePrincipal.bairros.map((b) => ({ id: b.nome, rotulo: b.nome }))}
          valor={valores.bairro || null}
          onEscolher={(o: { id: string }) => {
            mudar('bairro')(o.id);
            marcarSaida('bairro')();
          }}
          placeholder="Escolher bairro"
          placeholderBusca="Buscar bairro"
          rotuloFechar="Fechar"
        />
      ) : null}
      {campoTexto('bairro', { autoCapitalize: 'words' })}
      {codigoUf || codigoMunicipio ? (
        <Text style={[t.sub, { color: colors.ink2 }]} testID="novo-cliente-ibge-codigos">
          {[codigoUf ? `Cód. UF IBGE: ${codigoUf}` : null, codigoMunicipio ? `Cód. Município IBGE: ${codigoMunicipio}` : null].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      {campoTexto('cep', { mascara: 'cep' })}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 2 }}>{campoTexto('logradouro', { autoCapitalize: 'words' })}</View>
        <View style={{ flex: 1 }}>{campoTexto('numero', { keyboardType: 'number-pad' })}</View>
      </View>
      <CampoTexto
        testID="novo-cliente-complemento"
        rotulo="Complemento"
        valor={complementoPrincipal}
        aoMudar={(texto) => {
          setAlterado(true);
          setComplementoPrincipal(texto);
        }}
        autoCapitalize="words"
        opcional
      />
      <BlocoEnderecoIbgeMobile
        titulo={ROTULO_TIPO_ENDERECO.cobranca}
        testIDPrefixo="novo-cliente-cobranca"
        valor={cobranca}
        aoMudar={(proximo) => {
          setAlterado(true);
          setCobranca(proximo);
        }}
        mesmoQuePrincipal={cobrancaMesmo}
        aoAlternarMesmo={(marcado) => {
          setAlterado(true);
          setCobrancaMesmo(marcado);
          if (!marcado && !cobranca.logradouro) setCobranca(copiarEnderecoPrincipal(principalForm));
        }}
        aoCopiarDoPrincipal={() => {
          setAlterado(true);
          setCobrancaMesmo(false);
          setCobranca(copiarEnderecoPrincipal(principalForm));
        }}
      />
      <BlocoEnderecoIbgeMobile
        titulo={ROTULO_TIPO_ENDERECO.entrega}
        testIDPrefixo="novo-cliente-entrega"
        valor={entrega}
        aoMudar={(proximo) => {
          setAlterado(true);
          setEntrega(proximo);
        }}
        mesmoQuePrincipal={entregaMesmo}
        aoAlternarMesmo={(marcado) => {
          setAlterado(true);
          setEntregaMesmo(marcado);
          if (!marcado && !entrega.logradouro) setEntrega(copiarEnderecoPrincipal(principalForm));
        }}
        aoCopiarDoPrincipal={() => {
          setAlterado(true);
          setEntregaMesmo(false);
          setEntrega(copiarEnderecoPrincipal(principalForm));
        }}
      />
      <RotuloSecao texto="Outros" />
      {campoTexto('inscricao_estadual', { returnKeyType: 'done' })}
    </View>
  );

  const confirmacaoDescarte = (
    <Folha
      visivel={folhaDescartar}
      onFechar={() => setFolhaDescartar(false)}
      rotuloFechar="Continuar"
      titulo="Descartar o cadastro?"
      rodapeFixo={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Botao testID="novo-cliente-descartar" rotulo="Descartar" nivel="perigo" alto onPress={confirmarDescarte} />
          </View>
          <View style={{ flex: 1 }}>
            <Botao testID="novo-cliente-continuar" rotulo="Continuar" alto onPress={() => setFolhaDescartar(false)} />
          </View>
        </View>
      }
      testID="novo-cliente-folha-descartar"
    >
      <View />
    </Folha>
  );

  if (modo === 'folha') {
    return (
      <>
        <Folha
          visivel
          onFechar={aoVoltar}
          onVoltar={aoVoltar}
          titulo={titulo}
          fechar={{ rotulo: 'Fechar', testID: 'novo-cliente-fechar' }}
          rotuloFechar="Fechar cadastro de cliente"
          evitarTeclado
          testID="folha-novo-cliente"
          rodapeFixo={
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Botao testID="novo-cliente-salvar" rotulo="Salvar" nivel="principal" alto ocupado={salvando} onPress={() => void salvar()} />
              </View>
              <View style={{ flex: 1 }}>
                <Botao testID="novo-cliente-cancelar" rotulo="Cancelar" alto desligado={salvando} onPress={aoVoltar} />
              </View>
            </View>
          }
        >
          <View testID="tela-novo-cliente" style={{ paddingBottom: 8 }}>
            {campos}
          </View>
          <AvisoRodape {...aviso.props} />
        </Folha>
        {confirmacaoDescarte}
      </>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.ground }} testID="tela-novo-cliente">
      <CabecalhoTela titulo={clienteId ? 'Corrigir cliente' : 'Novo cliente'} codigos={{ fdv: codigoFdv }} voltar={{ label: 'Clientes', fallback: ROTA_CLIENTES, aoVoltar }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0}>
        <ScrollView ref={rolagem} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 24 }}>
          {campos}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 8, padding: 20, paddingTop: 8, backgroundColor: colors.ground }}>
          <View style={{ flex: 1 }}>
            <Botao testID="novo-cliente-salvar" rotulo="Salvar" nivel="principal" alto ocupado={salvando} onPress={() => void salvar()} />
          </View>
          <View style={{ flex: 1 }}>
            <Botao testID="novo-cliente-cancelar" rotulo="Cancelar" alto desligado={salvando} onPress={aoVoltar} />
          </View>
        </View>
      </KeyboardAvoidingView>
      {confirmacaoDescarte}
      <AvisoRodape {...aviso.props} />
    </View>
  );
}
