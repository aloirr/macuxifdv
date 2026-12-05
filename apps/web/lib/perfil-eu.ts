'use client';

/**
 * T-0229: dados e helpers da tela "Meu perfil" (`/perfil`) e da foto de perfil no cabeçalho do BKO.
 * - `GET /v1/core/eu/perfil`: nome, e-mail, perfil, último acesso, empresa ativa, avatar atual e filiais vinculadas.
 * - `PUT /v1/core/eu/avatar` + `PUT /v1/arquivos/:id`: envio de foto (PNG/JPG até 2 MB, redimensionada para JPEG <= 300 KB, RN-CORE-42) e remoção.
 */
import { useQuery } from '@tanstack/react-query';
import {
  AVATAR_FOTO_MAX_BYTES,
  MeuPerfilRespostaSchema,
  TrocarMeuAvatarRespostaSchema,
  UsuarioAvatarPushSchema,
  type FilialVinculadaPerfil,
  type MeuPerfilResposta,
} from '@macuxi/core/contracts';
import { api, apiFetch, baseDaChamada, buildUrl, getToken, MODO_API, renovarAcesso } from '@macuxi/platform-sdk/web';
import { useSessao } from './session';

export const ROTA_MEU_PERFIL = '/perfil';
export const QK_MEU_PERFIL = ['core', 'eu', 'perfil'] as const;
export const QK_FOTO_PERFIL = (arquivoId: string) => ['core', 'eu', 'perfil', 'foto', arquivoId] as const;

export const TIPOS_FOTO_ACEITOS = new Set(['image/png', 'image/jpeg']);
export const MAX_UPLOAD_FOTO_BYTES = 2 * 1024 * 1024;
const LADO_AVATAR_PX = 480;

/** Valida tipo (PNG/JPG) e tamanho máximo de entrada (2 MB) antes do redimensionamento no navegador. */
export function validarArquivoFotoPerfil(arquivo: Pick<File, 'type' | 'size'>): string | null {
  if (!TIPOS_FOTO_ACEITOS.has(arquivo.type)) return 'Escolha uma imagem PNG ou JPG.';
  if (arquivo.size > MAX_UPLOAD_FOTO_BYTES) return 'A imagem escolhida passa de 2 MB. Escolha uma imagem menor.';
  return null;
}

/** Formata CNPJ (14 dígitos) ou devolve o texto original / traço quando ausente. */
export function formatarCnpjPerfil(cnpj: string | null | undefined): string {
  if (!cnpj) return '—';
  const digitos = cnpj.replace(/\D/g, '');
  if (digitos.length !== 14) return cnpj;
  return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}`;
}

/** Formata `Cidade / UF` para a tabela "Filiais vinculadas". */
export function formatarCidadeUfPerfil(f: Pick<FilialVinculadaPerfil, 'cidade' | 'uf'>): string {
  const cidade = f.cidade?.trim() || '';
  const uf = f.uf?.trim() || '';
  if (cidade && uf) return `${cidade} / ${uf}`;
  if (cidade) return cidade;
  if (uf) return uf;
  return '—';
}

function canvasParaBlobJpeg(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', qualidade));
}

/**
 * Redimensiona a foto escolhida para um quadrado centralizado (até 480×480) e comprime em JPEG
 * dentro do limite da RN-CORE-42 (`AVATAR_FOTO_MAX_BYTES` = 300 KB).
 */
export async function prepararBlobFotoPerfil(arquivo: File): Promise<Blob> {
  const erro = validarArquivoFotoPerfil(arquivo);
  if (erro) throw new Error(erro);
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    if (arquivo.type === 'image/jpeg' && arquivo.size <= AVATAR_FOTO_MAX_BYTES) return arquivo;
    throw new Error('Não foi possível processar a imagem neste navegador.');
  }

  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = url;
    });
    const lado = Math.min(img.width, img.height);
    const sx = Math.max(0, Math.floor((img.width - lado) / 2));
    const sy = Math.max(0, Math.floor((img.height - lado) / 2));
    const destino = Math.min(LADO_AVATAR_PX, lado || LADO_AVATAR_PX);
    const canvas = document.createElement('canvas');
    canvas.width = destino;
    canvas.height = destino;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível preparar a imagem selecionada.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, destino, destino);
    ctx.drawImage(img, sx, sy, lado || destino, lado || destino, 0, 0, destino, destino);

    for (const qualidade of [0.85, 0.76, 0.65, 0.55]) {
      const blob = await canvasParaBlobJpeg(canvas, qualidade);
      if (blob && blob.size <= AVATAR_FOTO_MAX_BYTES) return blob;
    }
    throw new Error('A imagem ficou grande demais após o ajuste. Tente outra foto.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Grava a referência do avatar no Core (`PUT /core/eu/avatar`, criando o registro `aguardando` em `plataforma.arquivo`,
 * ADR 0010) e em seguida envia os bytes JPEG (<= 300 KB, RN-CORE-42) para `PUT /v1/arquivos/:arquivoId`.
 */
export async function enviarFotoMeuPerfil(usuarioId: string, blobJpeg: Blob): Promise<string> {
  const arquivoId = crypto.randomUUID();
  const corpo = UsuarioAvatarPushSchema.parse({
    id: crypto.randomUUID(),
    usuario_id: usuarioId,
    tipo: 'foto',
    avatar_codigo: null,
    arquivo_id: arquivoId,
    alterado_em: new Date().toISOString(),
  });
  TrocarMeuAvatarRespostaSchema.parse(
    await api<unknown>('/core/eu/avatar', { method: 'PUT', body: corpo }),
  );
  const url = buildUrl(`/arquivos/${arquivoId}`, undefined, baseDaChamada('PUT'));
  const mandar = (token: string | null) =>
    fetch(url, {
      method: 'PUT',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'image/jpeg',
      },
      body: blobJpeg,
      cache: 'no-store',
    });
  let res = await mandar(getToken());
  if (res.status === 401) {
    const novo = await renovarAcesso();
    if (novo) res = await mandar(novo);
  }
  if (!res.ok) {
    throw new Error('Não foi possível enviar a foto de perfil.');
  }
  return arquivoId;
}

/** Remove a foto atual voltando o avatar do usuário para iniciais (`PUT /core/eu/avatar`). */
export async function removerFotoMeuPerfil(usuarioId: string): Promise<void> {
  const corpo = UsuarioAvatarPushSchema.parse({
    id: crypto.randomUUID(),
    usuario_id: usuarioId,
    tipo: 'iniciais',
    avatar_codigo: null,
    arquivo_id: null,
    alterado_em: new Date().toISOString(),
  });
  TrocarMeuAvatarRespostaSchema.parse(
    await api<unknown>('/core/eu/avatar', { method: 'PUT', body: corpo }),
  );
}

/** Consulta `GET /v1/core/eu/perfil` do usuário autenticado (API real). */
export function useMeuPerfil(habilitado = true) {
  const authed = useSessao().status === 'authenticated';
  return useQuery({
    queryKey: QK_MEU_PERFIL,
    queryFn: async (): Promise<MeuPerfilResposta> =>
      MeuPerfilRespostaSchema.parse(await api<unknown>('/core/eu/perfil')),
    enabled: habilitado && authed && MODO_API === 'v1',
    staleTime: 60_000,
    retry: false,
  });
}

/** Bytes da foto de perfil (`GET /v1/arquivos/:arquivoId`), cacheados por `arquivoId`. */
export function useFotoPerfilBlob(arquivoId: string | null | undefined): Blob | null {
  const authed = useSessao().status === 'authenticated';
  const q = useQuery({
    queryKey: QK_FOTO_PERFIL(arquivoId ?? ''),
    queryFn: async (): Promise<Blob> => {
      const res = await apiFetch(`/arquivos/${arquivoId}`);
      if (!res.ok) throw new Error('Foto indisponível.');
      return res.blob();
    },
    enabled: authed && MODO_API === 'v1' && Boolean(arquivoId),
    staleTime: Infinity,
    retry: false,
  });
  return arquivoId ? (q.data ?? null) : null;
}
