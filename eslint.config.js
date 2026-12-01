import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const noUi = {
  patterns: [
    {
      group: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*'],
      message: 'This module must stay free of React and DOM dependencies.',
    },
  ],
};

export default tseslint.config(
  { ignores: ['.claude/**', '**/dist/**', '**/dist-*/**', '**/coverage/**', '**/node_modules/**', '**/playwright-report/**', '**/test-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Headless code: the two packages and the document model.
    files: ['packages/**/*.ts', 'apps/web/src/doc/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', noUi] },
  },
);
