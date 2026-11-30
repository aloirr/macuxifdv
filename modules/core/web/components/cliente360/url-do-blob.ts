'use client';

import { useEffect, useState } from 'react';
import { ligarUrlDoBlob } from '../../lib/fotos-cliente';

/** Endereço local do arquivo baixado, liberado quando a imagem sai da tela (cada imagem tem o seu; a foto não fica presa na memória). */
export function useUrlDoBlob(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => (blob ? ligarUrlDoBlob(blob, URL, setUrl) : undefined), [blob]);
  return url;
}
