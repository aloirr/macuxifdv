/**
 * Bloco reutilizável de endereço com cascata IBGE (UF → Município → Bairro) para o App mobile
 * (RN-CORE-97, Frente B — paridade 1:1 com BKO e Macuxi ERP).
 * Quando o município não possui malha oficial de bairros no IBGE (`tem_malha_bairros = false`) ou sem internet,
 * libera digitação livre do bairro sem bloquear o cadastro offline.
 */
import { Botao, CampoEscolha, CampoTexto, colors, Icon, RotuloSecao, type as t } from '@macuxi/ui/mobile';
import { UFS_BRASIL } from '@macuxi/comum/endereco';
import { useAmbiente } from '@macuxi/platform-sdk/react';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import {
  ListaBairrosIbgeSchema,
  ListaMunicipiosIbgeSchema,
  ListaUfsIbgeSchema,
  type BairroIbge,
  type MunicipioIbge,
  type UfIbge,
} from '../../contracts';
import type { EnderecoFormularioIbge } from '../../domain';

export function useIbgeMobile(ufSelecionada: string, codigoMunicipio: string) {
  const ambiente = useAmbiente();
  const [ufs, setUfs] = useState<readonly UfIbge[]>([]);
  const [municipios, setMunicipios] = useState<readonly MunicipioIbge[]>([]);
  const [bairros, setBairros] = useState<readonly BairroIbge[]>([]);
  const [temMalhaBairros, setTemMalhaBairros] = useState(false);

  const online = ambiente.online();

  useEffect(() => {
    if (!online) return;
    let ativo = true;
    void (async () => {
      try {
        const res = ListaUfsIbgeSchema.parse(await ambiente.http.requisitar('GET', '/v1/core/ibge/ufs'));
        if (ativo) setUfs(res.itens);
      } catch {
        // fallback offline para UFS_BRASIL
      }
    })();
    return () => {
      ativo = false;
    };
  }, [ambiente, online]);

  const ufLimpa = ufSelecionada.trim().toUpperCase();
  useEffect(() => {
    if (!online || ufLimpa.length !== 2) {
      setMunicipios([]);
      return;
    }
    let ativo = true;
    void (async () => {
      try {
        const res = ListaMunicipiosIbgeSchema.parse(
          await ambiente.http.requisitar('GET', `/v1/core/ibge/ufs/${ufLimpa}/municipios`),
        );
        if (ativo) setMunicipios(res.itens);
      } catch {
        if (ativo) setMunicipios([]);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [ambiente, online, ufLimpa]);

  const munLimpo = codigoMunicipio.trim();
  useEffect(() => {
    if (!online || !/^[0-9]{7}$/.test(munLimpo)) {
      setBairros([]);
      setTemMalhaBairros(false);
      return;
    }
    let ativo = true;
    void (async () => {
      try {
        const res = ListaBairrosIbgeSchema.parse(
          await ambiente.http.requisitar('GET', `/v1/core/ibge/municipios/${munLimpo}/bairros`),
        );
        if (ativo) {
          setBairros(res.itens);
          setTemMalhaBairros(res.tem_malha_bairros);
        }
      } catch {
        if (ativo) {
          setBairros([]);
          setTemMalhaBairros(false);
        }
      }
    })();
    return () => {
      ativo = false;
    };
  }, [ambiente, online, munLimpo]);

  const opcoesUf = useMemo(
    () =>
      ufs.length > 0
        ? ufs.map((u) => ({ id: u.sigla, rotulo: `${u.sigla} · ${u.nome} (${u.codigo})` }))
        : UFS_BRASIL.map((sigla) => ({ id: sigla, rotulo: sigla })),
    [ufs],
  );

  return { ufs, municipios, bairros, temMalhaBairros, opcoesUf };
}

export interface PropsBlocoEnderecoIbgeMobile {
  titulo: string;
  testIDPrefixo: string;
  valor: EnderecoFormularioIbge;
  aoMudar: (proximo: EnderecoFormularioIbge) => void;
  mesmoQuePrincipal: boolean;
  aoAlternarMesmo: (marcado: boolean) => void;
  aoCopiarDoPrincipal: () => void;
}

export function BlocoEnderecoIbgeMobile({
  titulo,
  testIDPrefixo,
  valor,
  aoMudar,
  mesmoQuePrincipal,
  aoAlternarMesmo,
  aoCopiarDoPrincipal,
}: PropsBlocoEnderecoIbgeMobile) {
  const { ufs, municipios, bairros, temMalhaBairros, opcoesUf } = useIbgeMobile(valor.uf, valor.codigo_municipio);

  const alterar = (parcial: Partial<EnderecoFormularioIbge>) => aoMudar({ ...valor, ...parcial });

  return (
    <View style={{ gap: 10 }} testID={testIDPrefixo}>
      <RotuloSecao texto={titulo} />
      <View style={{ gap: 8 }}>
        <Pressable
          testID={`${testIDPrefixo}-mesmo`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: mesmoQuePrincipal }}
          onPress={() => aoAlternarMesmo(!mesmoQuePrincipal)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}
        >
          <Icon
            name={mesmoQuePrincipal ? 'check' : 'plus'}
            size={18}
            color={mesmoQuePrincipal ? colors.accent : colors.ink2}
          />
          <Text style={[t.bodyStrong, { color: colors.ink, flex: 1 }]}>Mesmo endereço principal</Text>
        </Pressable>
      </View>

      {!mesmoQuePrincipal ? (
        <View style={{ gap: 12 }}>
          <Botao
            testID={`${testIDPrefixo}-copiar`}
            rotulo="Copiar do endereço principal"
            onPress={aoCopiarDoPrincipal}
          />
          <CampoEscolha
            testID={`${testIDPrefixo}-uf`}
            rotulo="UF (IBGE)"
            titulo="Escolher UF"
            opcoes={opcoesUf}
            valor={valor.uf || null}
            onEscolher={(o: { id: string }) => {
              const achada = ufs.find((u) => u.sigla === o.id);
              alterar({
                uf: o.id,
                codigo_uf: achada?.codigo ?? '',
                codigo_municipio: '',
                municipio: '',
                bairro: '',
              });
            }}
            placeholder="Escolher UF"
            placeholderBusca="Buscar UF"
            rotuloFechar="Fechar"
          />

          {municipios.length > 0 ? (
            <CampoEscolha
              testID={`${testIDPrefixo}-municipio-ibge`}
              rotulo="Cidade (IBGE)"
              titulo="Escolher cidade"
              opcoes={municipios.map((m) => ({ id: m.codigo, rotulo: `${m.nome} (${m.codigo})` }))}
              valor={valor.codigo_municipio || null}
              onEscolher={(o: { id: string }) => {
                const m = municipios.find((item) => item.codigo === o.id);
                if (!m) return;
                alterar({
                  codigo_municipio: m.codigo,
                  codigo_uf: m.codigo_uf,
                  municipio: m.nome,
                  bairro: '',
                });
              }}
              placeholder="Escolher cidade"
              placeholderBusca="Buscar cidade"
              rotuloFechar="Fechar"
            />
          ) : (
            <CampoTexto
              testID={`${testIDPrefixo}-cidade`}
              rotulo="Cidade"
              valor={valor.municipio}
              aoMudar={(texto) => alterar({ municipio: texto })}
              autoCapitalize="words"
              opcional
            />
          )}

          {temMalhaBairros && bairros.length > 0 ? (
            <CampoEscolha
              testID={`${testIDPrefixo}-bairro-ibge`}
              rotulo="Bairro (IBGE)"
              titulo="Escolher bairro"
              opcoes={bairros.map((b) => ({ id: b.nome, rotulo: b.nome }))}
              valor={valor.bairro || null}
              onEscolher={(o: { id: string }) => alterar({ bairro: o.id })}
              placeholder="Escolher bairro"
              placeholderBusca="Buscar bairro"
              rotuloFechar="Fechar"
            />
          ) : (
            <CampoTexto
              testID={`${testIDPrefixo}-bairro`}
              rotulo="Bairro"
              valor={valor.bairro}
              aoMudar={(texto) => alterar({ bairro: texto })}
              autoCapitalize="words"
              opcional
            />
          )}

          {valor.codigo_uf || valor.codigo_municipio ? (
            <Text style={[t.sub, { color: colors.ink2 }]} testID={`${testIDPrefixo}-ibge-codigos`}>
              {[
                valor.codigo_uf ? `Cód. UF IBGE: ${valor.codigo_uf}` : null,
                valor.codigo_municipio ? `Cód. Município IBGE: ${valor.codigo_municipio}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}

          <CampoTexto
            testID={`${testIDPrefixo}-cep`}
            rotulo="CEP"
            valor={valor.cep}
            aoMudar={(texto) => alterar({ cep: texto })}
            mascara="cep"
            opcional
          />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 2 }}>
              <CampoTexto
                testID={`${testIDPrefixo}-logradouro`}
                rotulo="Logradouro"
                valor={valor.logradouro}
                aoMudar={(texto) => alterar({ logradouro: texto })}
                autoCapitalize="words"
                opcional
              />
            </View>
            <View style={{ flex: 1 }}>
              <CampoTexto
                testID={`${testIDPrefixo}-numero`}
                rotulo="Número"
                valor={valor.numero}
                aoMudar={(texto) => alterar({ numero: texto })}
                keyboardType="number-pad"
                opcional
              />
            </View>
          </View>
          <CampoTexto
            testID={`${testIDPrefixo}-complemento`}
            rotulo="Complemento"
            valor={valor.complemento}
            aoMudar={(texto) => alterar({ complemento: texto })}
            autoCapitalize="words"
            opcional
          />
        </View>
      ) : null}
    </View>
  );
}
