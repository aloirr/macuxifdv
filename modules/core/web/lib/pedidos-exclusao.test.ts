import { describe, expect, it } from 'vitest';
import { MENSAGEM_MOTIVO_CURTO, MENSAGEM_MOTIVO_LONGO, type PedidoExclusaoItem } from '../../contracts';
import { csvDePedidos, problemaDoMotivo, situacaoDaUrl } from './pedidos-exclusao';

const item: PedidoExclusaoItem = {
  id: '11111111-1111-4111-8111-111111111111',
  usuario_id: '22222222-2222-4222-8222-222222222222',
  nome: 'Maria',
  email: 'maria@empresa.com',
  perfil: 'vendedor',
  origem: 'web',
  situacao: 'recusada',
  pedida_em: '2026-11-30T14:00:00.000Z',
  decidida_em: '2026-11-30T15:00:00.000Z',
  motivo_recusa: 'Há pedido em aberto',
};

describe('RN-CORE-97 (c): lista de pedidos de exclusão no BKO', () => {
  it('RN-CORE-97 (c): o filtro da URL só aceita as três situações e cai em "pedida"', () => {
    expect(situacaoDaUrl('executada')).toBe('executada');
    expect(situacaoDaUrl('recusada')).toBe('recusada');
    expect(situacaoDaUrl('x')).toBe('pedida');
    expect(situacaoDaUrl(null)).toBe('pedida');
  });
  it('RN-CORE-97 (c): o motivo da recusa tem de 10 a 500 letras depois de aparado', () => {
    expect(problemaDoMotivo('   curto ')).toMatch(/pelo menos 10/);
    expect(problemaDoMotivo('x'.repeat(501))).toMatch(/até 500/);
    expect(problemaDoMotivo('Há pedido em aberto')).toBeNull();
  });
  it('RN-CORE-97 (c): a mensagem do motivo é a do contrato (Zod), a mesma da API', () => {
    expect(problemaDoMotivo('curto')).toBe(MENSAGEM_MOTIVO_CURTO);
    expect(problemaDoMotivo('x'.repeat(501))).toBe(MENSAGEM_MOTIVO_LONGO);
  });
  it('RN-CORE-97 (c): o CSV sai com ponto e vírgula, no fuso do tenant', () => {
    const csv = csvDePedidos([item], 'America/Manaus');
    expect(csv).toContain('"Usuário";"E-mail";"Perfil";"Origem";"Situação";"Pedido em";"Decidido em";"Motivo da recusa"');
    expect(csv).toContain('"Maria";"maria@empresa.com";"Vendedor";"Página pública";"Recusada";');
    expect(csv).toContain('Há pedido em aberto');
  });
});
