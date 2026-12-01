import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

async function lint(filePath: string, code: string): Promise<string[]> {
  const eslint = new ESLint({ cwd: root });
  const [result] = await eslint.lintText(code, { filePath: `${root}${filePath}` });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

describe('package boundaries', () => {
  const code = "import { useState } from 'react';\nexport const x = useState;\n";

  it.each(['packages/geometry/src/x.ts', 'packages/layout/src/x.ts', 'apps/web/src/doc/x.ts'])(
    'rejects a React import in %s',
    async (path) => {
      expect(await lint(path, code)).toContain('no-restricted-imports');
    },
  );

  it('allows a React import in app UI code', async () => {
    expect(await lint('apps/web/src/debug/x.ts', code)).not.toContain('no-restricted-imports');
  });
});
