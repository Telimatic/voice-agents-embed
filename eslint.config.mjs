import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import importPlugin from 'eslint-plugin-import';
import prettierRecommended from 'eslint-plugin-prettier/recommended';

// React Compiler rules from eslint-plugin-react-hooks 7, turned off: this app does not use the
// React Compiler, and lint before Next.js 16 checked only rules-of-hooks and exhaustive-deps.
const reactCompilerRules = [
  'set-state-in-effect',
  'refs',
  'purity',
  'immutability',
  'static-components',
  'use-memo',
  'preserve-manual-memoization',
  'globals',
  'error-boundaries',
  'set-state-in-render',
  'config',
  'gating',
  'incompatible-library',
  'unsupported-syntax',
];

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  // Only the rules: eslint-config-next has the plugin already, and ESLint refuses a second one.
  { rules: importPlugin.flatConfigs.recommended.rules },
  prettierRecommended,
  { rules: Object.fromEntries(reactCompilerRules.map((rule) => [`react-hooks/${rule}`, 'off'])) },
];

export default eslintConfig;
