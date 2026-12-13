/**
 * RN-CORE-23 no shell: monta o `SincronizacaoProvider` do kit (botão Sincronizar e `useAtualizacaoAutomatica` das telas)
 * com o agendador único do app e o estado do motor, e liga o push (T-0065 A, item 3):
 * - registra o token do aparelho no servidor (`PUT /v1/dispositivos/atual/push`) uma vez por sessão (API real);
 * - push recebido com o app aberto → o agendador sincroniza só as entidades indicadas (sem lista = novidades);
 * - toque no push → abre a tela certa (ex.: detalhe do pedido).
 * Fica dentro do `ShellProvider` e do `Stack` (o roteador já existe para abrir a rota do push).
 *
 * R-20261115-100000: o toque do botão é a parcial (o `manual` do agendador, ver `lib/sync-completa.ts`); segurar 10 s chama
 * `sincronizarCompleta`, que abre o popup da completa (`PopupSyncCompleta`, montado aqui uma vez para o Início e o Perfil).
 */
import { useMotorSync } from '@macuxi/platform-sdk/react';
import { SincronizacaoProvider, useReduzirMovimento, type ValorSincronizacao } from '@macuxi/ui/mobile';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { PopupSyncCompleta } from '@/components/popup-sync-completa';
import { completaVisivel, criarPopupCompleta, type FaseCompleta } from '@/lib/sync-completa';

import { dispositivoId } from '@/services/motor-do-usuario';
import { ouvirPush, registrarPush } from '@/services/push';
import { vibrarSegurar } from '@/services/vibracao';
import { usePlataforma } from '@/state/plataforma';

/** Espera entre o fim da carga (ou a abertura com carga) e o registro do push, que pode pedir a permissão. */
const ESPERA_REGISTRO_PUSH_MS = 4_000;

export function SincronizacaoDoShell({ children }: { children: ReactNode }) {
  const app = usePlataforma();
  const { estado } = useMotorSync();
  const { agendador, estadoAgendador, sessao, me, modo, ambiente, sincronizar } = app;
  const reduzir = useReduzirMovimento();
  const tz = me?.tenant.timezone ?? sessao?.tenant?.fuso ?? 'America/Manaus';
  const naFila = estado.fila.length + estado.arquivos.filter((a) => a.situacao !== 'enviado').length;

  // ---------- R-20261115-100000: sincronização completa (segurar 10 s) e o popup dela ----------
  const sincronizarRef = useRef(sincronizar);
  sincronizarRef.current = sincronizar;
  const [completa, setCompleta] = useState<{ fase: FaseCompleta; rodada: number }>({ fase: 'fechado', rodada: 0 });
  const popup = useMemo(
    () =>
      criarPopupCompleta({
        executar: () => sincronizarRef.current(),
        aoMudar: (fase, rodada) => setCompleta({ fase, rodada }),
      }),
    // outro usuário (ou saiu): popup novo, fechado; o da sessão anterior não muda mais nada
    [sessao?.user.id],
  );
  useEffect(() => {
    setCompleta({ fase: 'fechado', rodada: 0 });
    return () => popup.desligar();
  }, [popup]);
  const emCurso = completaVisivel(completa.fase);

  const valor = useMemo<ValorSincronizacao | null>(
    () =>
      agendador
        ? {
            agendador,
            estado: estadoAgendador,
            sincronizadoEm: estado.sincronizado_em,
            naFila,
            sincronizando: estado.sincronizando,
            // A trava manual do kit não se aplica. Falhas de rede deixam o botão livre para tentar de novo.
            semSinal: false,
            tz,
            sincronizarCompleta: () => popup.abrir(),
            vibrar: (forca) => vibrarSegurar(forca, reduzir),
            completaEmCurso: emCurso,
          }
        : null,
    [agendador, estadoAgendador, estado.sincronizado_em, estado.sincronizando, naFila, tz, popup, reduzir, emCurso],
  );

  // ---------- push: ouvintes (app aberto) ----------
  const agendadorRef = useRef(agendador);
  agendadorRef.current = agendador;
  const temSessao = sessao !== null;
  useEffect(() => {
    if (!temSessao) return;
    return ouvirPush({
      aoAviso: (entidades) => void agendadorRef.current?.aviso(entidades ?? undefined),
      aoAbrir: (rota) => {
        try {
          router.push(rota as never);
        } catch {
          // rota que não existe nesta variante: fica no Início
        }
      },
    });
  }, [temSessao]);

  // ---------- push: registro do token (uma vez por sessão, só na API real) ----------
  const usuarioId = sessao?.user.id ?? null;
  const cargaFeita = estado.sincronizado_em !== null;
  // O registro só precisa rodar de novo com outro usuário (lido por ref)
  const httpRef = useRef(ambiente.http);
  httpRef.current = ambiente.http;
  useEffect(() => {
    if (!usuarioId || modo !== 'v1' || !cargaFeita) return;
    let vivo = true;
    // T-0140 (relato 6, "ao sincronizar inicialmente o app é minimizado"): o pedido de permissão de notificação do Android
    // abre por cima do app; ele espera a passagem da tela de carga para o Início (e o agendamento da tarefa) assentar
    const espera = setTimeout(() => {
      void (async () => {
        const id = await dispositivoId();
        if (!vivo) return;
        await registrarPush({
          usuarioId,
          dispositivoId: id,
          enviar: (corpo) => httpRef.current.requisitar('PUT', '/dispositivos/atual/push', { body: corpo }),
        });
      })().catch(() => undefined);
    }, ESPERA_REGISTRO_PUSH_MS);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [usuarioId, modo, cargaFeita]);

  return (
    <SincronizacaoProvider value={valor}>
      {children}
      {temSessao ? (
        <PopupSyncCompleta
          fase={completa.fase}
          rodada={completa.rodada}
          aoTentarDeNovo={() => popup.tentarDeNovo()}
          aoFechar={() => popup.fechar()}
        />
      ) : null}
    </SincronizacaoProvider>
  );
}
