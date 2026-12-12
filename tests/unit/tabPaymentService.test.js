import { describe, expect, it } from 'vitest';
import { reconcilePayments } from '../../src/services/tabPaymentService.js';
import { tabCloseSchema } from '../../src/validators/tabSchemas.js';

const methods = [
  { id: '1', codigo: 'PIX', nome: 'Pix', ativo: true },
  { id: '2', codigo: 'DINHEIRO', nome: 'Dinheiro', ativo: true },
  { id: '3', codigo: 'CREDITO', nome: 'Credito', ativo: false },
];
describe('conciliacao de recebimentos presenciais', () => {
  it('soma centavos e separa troco do faturamento', () => {
    expect(reconcilePayments('115.01', [{ metodo_pagamento_id: '1', valor: '50.01' }, { metodo_pagamento_id: '2', valor: '65.00', valor_entregue: '70.00' }], methods)).toMatchObject([{ valor: '50.01', troco: '0.00' }, { valor: '65.00', valor_entregue: '70.00', troco: '5.00' }]);
  });
  it.each(['114.99', '115.01'])('rejeita divergencia %s', (valor) => {
    expect(() => reconcilePayments('115.00', [{ metodo_pagamento_id: '1', valor }], methods)).toThrow(expect.objectContaining({ code: 'TAB_PAYMENT_MISMATCH' }));
  });
  it('rejeita troco no pix, metodo inativo e dinheiro insuficiente', () => {
    expect(() => reconcilePayments('10.00', [{ metodo_pagamento_id: '1', valor: '10.00', valor_entregue: '20.00' }], methods)).toThrow();
    expect(() => reconcilePayments('10.00', [{ metodo_pagamento_id: '3', valor: '10.00' }], methods)).toThrow();
    expect(() => reconcilePayments('10.00', [{ metodo_pagamento_id: '2', valor: '10.00', valor_entregue: '9.99' }], methods)).toThrow();
  });
  it('rejeita precisao excessiva e campos de total arbitrarios', () => {
    const input = { chave: 'd362fae7-65e4-4dd0-8423-afd74c6289b0', versao: 1, pagamentos: [{ metodo_pagamento_id: '1', valor: '0.001' }] };
    expect(tabCloseSchema.safeParse(input).success).toBe(false);
    expect(tabCloseSchema.safeParse({ ...input, pagamentos: [{ metodo_pagamento_id: '1', valor: '10.00' }] }).success).toBe(true);
    expect(tabCloseSchema.safeParse({ ...input, total: '10.00' }).success).toBe(false);
  });
});
