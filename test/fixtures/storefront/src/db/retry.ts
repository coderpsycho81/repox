import { describe } from './client.js';

export async function retry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    console.warn(`Retrying ${describe()}`);
    return run();
  }
}
