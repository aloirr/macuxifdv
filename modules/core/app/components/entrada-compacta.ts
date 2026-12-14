import { BARRA_DE_ACOES } from '@macuxi/ui/mobile';
import { StyleSheet } from 'react-native';

// A faixa continua de ponta a ponta. Corpo e ações têm até 440 dp úteis com as margens do kit.
const coluna = { width: '100%', maxWidth: 480, alignSelf: 'center' } as const;

export const entradaCompacta = StyleSheet.create({
  corpo: { ...coluna, paddingBottom: 16 },
  acoesLogin: { ...coluna, paddingHorizontal: BARRA_DE_ACOES.respiro.lados, gap: 8 },
  acoesRecuperacao: coluna,
});
