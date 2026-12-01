/**
 * Rota do visor de foto comum (RD-0088): aberta pela porta `abrirFoto` (`services/visor-foto.ts`) que os módulos recebem no
 * ambiente e o Core usa para a foto do PDV. Fonte `arquivo_id`: foto deste aparelho abre sem sinal; a da nuvem precisa de
 * sinal e fica só em memória (`carregarFotoPdv`). Fonte `uri`: local abre sempre; de rede, só com sinal. O desenho é do
 * `VisorDeFoto` (tela cheia, zoom, fechar). T-0200: uma foto só; com `trocar` no pedido, o ⋮ "Trocar foto" abre a folha de foto
 * do PDV e envia pelo Core (`trocarFotoPdv`, que não lança); enviada, o visor fecha e volta à ficha.
 * T-0205: com `galeria` (fonte `uri`), o índice da foto vive aqui; deslizar troca a foto, cada uma com a regra do endereço
 * (local sem sinal, de rede só com sinal; `/v1/arquivos/<uuid>` baixa com a sessão só ao chegar nela). Fechar volta à tela que abriu.
 */
import { trocarFotoPdv } from '@macuxi/core/app';
import { useMotorSync } from '@macuxi/platform-sdk/react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { VisorDeFoto } from '@/components/visor-foto';
import { TEXTO_FOTO_INDISPONIVEL, TEXTO_SEM_SINAL_FOTO } from '@/lib/foto-pdv';
import { criarResolvedorDoVisor, pedidoDoVisor, type EstadoVisor } from '@/lib/visor-foto';
import { carregarFotoPdv } from '@/services/foto-pdv';
import { usePlataforma } from '@/state/plataforma';

export default function TelaVisorDeFoto() {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const pedido = pedidoDoVisor(params);
  const { sessao, offline } = usePlataforma();
  const { motor } = useMotorSync();
  const [aviso, setAviso] = useState<string | null>(null);
  const [trocando, setTrocando] = useState(false);
  const online = !offline;
  const [estado, setEstado] = useState<EstadoVisor>({ tipo: 'carregando' });
  const arquivo = pedido?.arquivo_id ?? null;
  const galeria = pedido?.galeria ?? null;
  const [indice, setIndice] = useState(galeria?.indice ?? 0);
  const uri = (galeria ? galeria.uris[indice] : undefined) ?? pedido?.uri ?? null;
  const [resolver] = useState(() => criarResolvedorDoVisor(carregarFotoPdv));

  useEffect(() => {
    let vivo = true;
    if (uri) {
      const r = resolver(uri, online);
      if (!(r instanceof Promise)) {
        setEstado(r);
        return;
      }
      setEstado({ tipo: 'carregando' });
      void r.then((e) => {
        if (vivo) setEstado(e);
      });
      return () => {
        vivo = false;
      };
    }
    if (!arquivo) return;
    setEstado({ tipo: 'carregando' });
    void carregarFotoPdv(arquivo).then((r) => {
      if (vivo) setEstado(r);
    });
    return () => {
      vivo = false;
    };
    // `online` fora das dependências: o sinal vale no momento de abrir (a carga do arquivo também o lê na hora)
  }, [arquivo, uri, resolver]);

  if (!sessao) return <Redirect href="/login" />;
  if (!pedido) return <Redirect href="/" />;

  const fechar = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const troca = pedido.trocar;
  const trocar =
    troca && motor
      ? () => {
          if (trocando) return;
          setAviso(null);
          setTrocando(true);
          void trocarFotoPdv({ motor }, troca).then((r) => {
            setTrocando(false);
            if (r.kind === 'enviada') fechar();
            else if (r.kind === 'erro') setAviso(r.mensagem);
          });
        }
      : undefined;
  const falhou = () => setEstado({ tipo: 'erro', mensagem: online ? TEXTO_FOTO_INDISPONIVEL : TEXTO_SEM_SINAL_FOTO });

  return (
    <VisorDeFoto
      {...(pedido.titulo ? { titulo: pedido.titulo } : {})}
      {...(pedido.subtitulo ? { subtitulo: pedido.subtitulo } : {})}
      estado={estado}
      aoFechar={fechar}
      aoFalharImagem={falhou}
      {...(trocar ? { aoTrocar: trocar } : {})}
      aviso={aviso}
      {...(galeria ? { galeria: { indice, total: galeria.uris.length, aoMudar: setIndice } } : {})}
    />
  );
}
