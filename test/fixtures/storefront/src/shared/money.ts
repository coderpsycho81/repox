import pad from 'left-pad';
import memoize from 'lodash.memoize';

export const formatPrice = memoize((cents: number): string => pad((cents / 100).toFixed(2), 10));
export const parsePrice = (text: string): number => Math.round(Number(text) * 100);
