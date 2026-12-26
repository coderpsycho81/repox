import { Pool } from 'pg';
import { retry } from './retry.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.POOL_SIZE) });

export const query = <T>(text: string, values: unknown[]): Promise<T[]> => retry(() => pool.query(text, values).then((result) => result.rows as T[]));
export const describe = (): string => 'pool';
