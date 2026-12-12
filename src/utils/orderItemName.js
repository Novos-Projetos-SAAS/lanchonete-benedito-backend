export function orderItemName(item) {
  const first = String(item.produto_nome_snapshot ?? '').trim();
  const second = String(item.segundo_sabor_nome_snapshot ?? '').trim();
  return second ? `Meia ${first} + meia ${second}` : first;
}
