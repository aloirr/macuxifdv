'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { rotuloDoPerfil } from '@macuxi/ui/web';
import { AppShell } from '@/components/app-shell';
import { TelaSuporteFdv } from '@/components/suporte/tela-suporte';
import { lerSessaoBiblioteca } from '@/lib/biblioteca-api';
import { lerSessaoPortal } from '@/lib/portal-sessao';
import { useSessao } from '@/lib/session';

interface ContextoSuporteResolvido {
  origem: 'bko' | 'portal' | 'biblioteca';
  usuarioNome: string;
  usuarioEmail: string;
  empresaNome: string;
  perfil: string;
  token: string;
  hrefVoltar: string;
}

export default function SuportePage() {
  const router = useRouter();
  const sessaoBko = useSessao();
  const [resolvido, setResolvido] = useState<ContextoSuporteResolvido | null>(null);
  const [verificado, setVerificado] = useState(false);

  useEffect(() => {
    if (sessaoBko.token && sessaoBko.user) {
      const u = sessaoBko.user;
      setResolvido({
        origem: 'bko',
        usuarioNome: u.name || u.email,
        usuarioEmail: u.email,
        empresaNome: u.empresa || 'Empresa ativa',
        perfil: u.perfil ? rotuloDoPerfil(u.perfil) : 'Operador',
        token: sessaoBko.token,
        hrefVoltar: '/bko',
      });
      setVerificado(true);
      return;
    }

    const portal = lerSessaoPortal();
    if (portal?.token) {
      const empresaAtiva = portal.empresa ?? portal.empresas[0] ?? null;
      setResolvido({
        origem: 'portal',
        usuarioNome: portal.usuario?.nome || 'Operador Plataforma',
        usuarioEmail: '',
        empresaNome: empresaAtiva?.nome || 'Plataforma Macuxi',
        perfil: portal.tipo === 'super_admin' ? 'Plataforma' : 'Administrador',
        token: portal.token,
        hrefVoltar: '/config/empresas',
      });
      setVerificado(true);
      return;
    }

    const bib = lerSessaoBiblioteca();
    if (bib?.token) {
      setResolvido({
        origem: 'biblioteca',
        usuarioNome: bib.usuario.nome,
        usuarioEmail: bib.usuario.email,
        empresaNome: bib.usuario.empresa_nome,
        perfil: bib.usuario.perfil,
        token: bib.token,
        hrefVoltar: '/biblioteca',
      });
      setVerificado(true);
      return;
    }

    setVerificado(true);
    router.replace('/login?next=/suporte');
  }, [router, sessaoBko.token, sessaoBko.user]);

  if (!verificado || !resolvido) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground text-[15px] text-ink-2">
        Carregando dados do solicitante…
      </div>
    );
  }

  const usarCasca = resolvido.origem === 'bko' || resolvido.origem === 'portal';
  const tela = (
    <TelaSuporteFdv
      emCasca={usarCasca}
      usuarioNome={resolvido.usuarioNome}
      usuarioEmail={resolvido.usuarioEmail}
      empresaNome={resolvido.empresaNome}
      perfil={resolvido.perfil}
      token={resolvido.token}
      sistemaPadrao="FDV"
      hrefVoltar={resolvido.hrefVoltar}
    />
  );

  return usarCasca ? <AppShell>{tela}</AppShell> : tela;
}
