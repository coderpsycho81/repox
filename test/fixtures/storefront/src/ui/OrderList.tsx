import { listOrders } from '../api/orders';
import { query } from '../db/client';
import { Missing } from './Missing';

export default async function OrderList() {
  await query('select 1', []);
  return <ul>{(await listOrders(10)).map((row) => <Missing key={row}>{row}</Missing>)}</ul>;
}
