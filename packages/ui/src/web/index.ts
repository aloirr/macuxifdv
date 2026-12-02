/**
 * Kit de UI do BKO web (copiado de apps/web da Fase M): componentes, ícones, overlay/toasts,
 * formatação pt-BR e cores dos faróis. Usado pelo shell (apps/web) e pelas páginas `modules/<m>/web`.
 * As classes Tailwind são resolvidas pelo globals.css do shell (`@source` aponta para cá).
 */
export * from './ui';
export * from './icons';
export * from './overlay';
export * from './obrigatorios';
export * from './format';
export * from './erros';
export * from './tones';
export * from './cores';
export * from './cliente';
export * from './senha';
export * from '../comum/sincronizacao';
export * from './permissoes';
// T-0133: histórico do pedido/orçamento em tags (o mesmo do app)
export * from './historico';
// Revisão do BKO (docs/design/telas/bko-revisao.md): tabela sem rolagem lateral, menu "⋯", mapa único dos módulos
export * from './tabela-dados';
export * from './tabela-dados-componente';
export * from './menu-acoes';
export * from './modulos';
// MC-0042: módulos adicionais do plano (nome e ícone)
export * from './adicionais';
// R-20261115-071000: campo de senha único (olho em ícone, "Mostrar senha"/"Ocultar senha")
export * from './campo-senha';
// T-0174: barra de progresso (envio e processamento de Fotos em lote, docs/design/telas/fotos-em-lote.md)
export * from './progresso';
export * from './lista-parametros';
// RD-0323 (T-0104): abas acessíveis (Abas, PainelAba, ItemAba, idDaAba, idDoPainel)
export * from './abas';
// T-0191: opção exclusiva em cartão de 52 px (OpcaoCartao, GrupoOpcoesCartao); IconCasa, IconLapis e svgDaCasa ficam em icons
export * from './opcao-cartao';
// v1.0.30: máscaras ao digitar no campo de texto (aplicarMascara, propsDoInputComMascara; CPF/CNPJ, CEP e telefone)
export * from './mascara';
// v1.0.30: códigos do cliente (ERP · FDV), parte pura em src/comum, a mesma do kit mobile (partesDosCodigos, textoDosCodigos, leituraDosCodigos, SEPARADOR_CODIGOS)
export * from '../comum/codigos-cliente';
// ADR 0073 (E5): kit da tabela de permissões de um perfil (TabelaPermissoes, GrupoPermissoes, LinhaPermissao, SeletorEscopo, CaixaMarcar)
export * from './tabela-permissoes';
// T-0217: sino de notificações do BKO (BotaoSino, PainelNotificacoes, ItemNotificacao; o ERP da T-0153 usa o mesmo)
export * from './notificacoes';
export * from './sino';
// T-0218: QR code da URL na janela do link de download (QrCodigo, matrizDoQr, caminhoDoQr, MARGEM_DO_QR)
export * from './qr-codigo';
// T-0212 (RN-INT-23, ADR 0080): chave de API copiável (prefixo e máscara, "Copiar chave" com a senha de novo)
export * from './campo-segredo-copiavel';
// T-0211 (ADR 0079, RN-CORE-82): aviso "Sua sessão vai expirar" do BKO e do portal (AvisoDeSessao; parte pura
// conteudoDoAvisoDeSessao, relogioDoRestante, leituraDoRestante, TEXTOS_AVISO_DE_SESSAO)
export * from '../comum/aviso-de-sessao';
export * from './aviso-de-sessao';
// T-0204 (v1.0.44): rodapé legal da tela de Entrar (RodapeLegal; parte pura partesDoRodapeLegal, TEXTOS_RODAPE_LEGAL)
export * from '../comum/rodape-legal';
export * from './rodape-legal';
// T-0209 (ADR 0078 D6): aviso sem prefixo (temPrefixoDeAviso; o Notice acusa em desenvolvimento)
export * from '../comum/aviso';
// Regra 12 (30/11/2026): barra de ações fixa no rodapé da página (BarraDeAcoes, RESERVA_DA_BARRA_WEB; parte pura
// ordenarAcoesDaBarra, conferirBarraDeAcoes, BARRA_DE_ACOES)
export * from '../comum/barra-de-acoes';
export * from './barra-de-acoes';
// T-0223: ordem alfabética do pt-BR (compararPtBr, ordenarPorRotulo, opcoesNaOrdem, compararValores); SelectField e TabelaDados já usam
export * from '../comum/ordem';
export { ordenarOpcoesDoSelect } from './select-ordem';
// T-0213: tela de cadastro do BKO (componentes.md §5.7).
export * from './acoes-cadastro';
export * from './rodape-fixo';
export * from './janela-cadastro';
export * from './confirmar-exclusao';
export * from './lista-cadastro';
export * from './cadastro';
