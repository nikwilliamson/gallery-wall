import { describe, expect, it } from 'vitest';
import { parseRoute } from './routes';

describe('parseRoute', () => {
  it('maps hashes to routes', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/debug')).toEqual({ name: 'debug' });
    expect(parseRoute('#/s/abc123')).toEqual({ name: 'share', payload: 'abc123' });
  });
});
