import { z } from 'zod';
import { query } from '../db/client.js';
import { formatPrice } from '#shared/money';
import type { Order } from '../db/types.js';

const Limit = z.number().int().positive();

export async function listOrders(limit: number): Promise<string[]> {
  const orders: Order[] = await query('select total from orders limit $1', [Limit.parse(limit)]);
  return orders.map((order) => formatPrice(order.total));
}
