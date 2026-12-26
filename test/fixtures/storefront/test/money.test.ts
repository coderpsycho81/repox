import { parsePrice } from '../src/shared/money';

console.assert(parsePrice('1.50') === 150);
