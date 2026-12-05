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

const inlineColour =
  '/(?:bg|text|border|ring|fill|stroke|outline)-(?:white|black)\\b|\\[(?:oklch|rgb|rgba|hsl|hsla|color-mix)\\(/';
const inlineColourMessage = 'Use a colour token class (bg-popover, text-foreground…), not white, black or an arbitrary colour function.';

const selectedLook = '/bg-primary\\/\\d/';
const selectedLookMessage = 'Use SELECTED_ROW, SELECTED_CARD, CHOSEN, LAST_USED, PRESSED or Segmented from src/ui.';

const restrict = (...rules) => [
  'error',
  ...rules.flatMap(([pattern, message]) => [
    { selector: `Literal[value=${pattern}]`, message },
    { selector: `TemplateElement[value.raw=${pattern}]`, message },
  ]),
];

const rawRule = [rawColour, rawColourMessage];
const inlineRule = [inlineColour, inlineColourMessage];
const selectedRule = [selectedLook, selectedLookMessage];

export default tseslint.config(
  { ignores: ['.claude/**', '**/dist/**', '**/dist-*/**', '**/coverage/**', '**/node_modules/**', '**/playwright-report/**', '**/test-results/**', 'items/frame-scraper/**'] },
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
    // The selected, pressed and segmented looks live in src/ui, so only they may spell them out.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/debug/**', 'apps/web/src/ui/**', 'apps/web/src/components/ui/**'],
    rules: { 'no-restricted-syntax': restrict(rawRule, inlineRule, selectedRule) },
  },
  {
    files: ['apps/web/src/ui/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': restrict(rawRule, inlineRule) },
  },
  {
    // shadcn primitives legitimately use color-mix against tokens.
    files: ['apps/web/src/components/ui/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': restrict(rawRule) },
  },
);
