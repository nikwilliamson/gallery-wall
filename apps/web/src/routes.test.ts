import { describe, expect, it } from 'vitest';
import { parseRoute } from './routes';

describe('parseRoute', () => {
  it('maps hashes to routes', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/debug')).toEqual({ name: 'debug' });
    expect(parseRoute('#debug')).toEqual({ name: 'debug' });
    expect(parseRoute('#/frames')).toEqual({ name: 'frames' });
    expect(parseRoute('#/objects')).toEqual({ name: 'objects' });
    expect(parseRoute('#/s/abc123')).toEqual({ name: 'share', payload: 'abc123' });
  });

  it('sends unknown routes to the planner', () => {
    expect(parseRoute('#/nope')).toEqual({ name: 'home' });
    expect(parseRoute('#/debug/extra')).toEqual({ name: 'home' });
    expect(parseRoute('#/frames/x')).toEqual({ name: 'home' });
    expect(parseRoute('#/s')).toEqual({ name: 'home' });
    expect(parseRoute('#anchor')).toEqual({ name: 'home' });
  });

  it('keeps everything after #/s/ as the share payload', () => {
    expect(parseRoute('#/s/a/b?c')).toEqual({ name: 'share', payload: 'a/b?c' });
    expect(parseRoute('#/s/')).toEqual({ name: 'share', payload: '' });
  });
});
