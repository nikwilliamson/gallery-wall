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

const rawColour =
  '/(?:bg|text|border|ring|fill|stroke|outline|from|to|via)-(?:neutral|gray|slate|zinc|stone|red|orange|amber|yellow|green|blue|indigo|violet|purple|pink|rose)-\\d{2,3}|\\[#[0-9a-fA-F]{3,8}\\]/';
const rawColourMessage = 'Use a colour token from styles/globals.css, not a palette class or hex value.';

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
  {
    // Colours live in styles/globals.css and canvas/theme.ts, not in class names.
    files: ['apps/web/src/**/*.tsx'],
    ignores: ['apps/web/src/debug/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=${rawColour}]`, message: rawColourMessage },
        { selector: `TemplateElement[value.raw=${rawColour}]`, message: rawColourMessage },
      ],
    },
  },
);
