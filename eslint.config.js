import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'Libros/**', 'coverage/**', 'playwright-report/**', 'test-results/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Strict headless boundary: src/engine and src/data must stay pure TS
    files: ['src/engine/**/*.{ts,tsx}', 'src/data/**/*.{ts,tsx}'],
    rules: {
      'react-refresh/only-export-components': 'off',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'Frontera headless: src/engine y src/data no pueden importar react.' },
            { name: 'react-dom', message: 'Frontera headless: src/engine y src/data no pueden importar react-dom.' },
            { name: 'three', message: 'Frontera headless: src/engine y src/data no pueden importar three.' },
            { name: 'lucide-react', message: 'Frontera headless: prohibido importar iconos UI.' },
            { name: 'katex', message: 'Frontera headless: KaTeX pertenece solo a la capa UI.' },
          ],
          patterns: [
            { group: ['react/*', 'react-dom/*', 'three/*', '@react-three/*'], message: 'Frontera headless: prohibido importar librerías de UI o 3D.' },
            { group: ['@/app/*', '@/components/*', '@/features/*', '@/workers/*', '**/app/*', '**/components/*', '**/features/*', '**/workers/*'], message: 'Frontera headless: src/engine y src/data no pueden depender de la capa UI ni del Worker.' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'Frontera headless: prohibido usar APIs del DOM (window).' },
        { name: 'document', message: 'Frontera headless: prohibido usar APIs del DOM (document).' },
        { name: 'HTMLElement', message: 'Frontera headless: prohibido usar APIs del DOM (HTMLElement).' },
        { name: 'HTMLCanvasElement', message: 'Frontera headless: prohibido usar APIs del DOM (HTMLCanvasElement).' },
        { name: 'navigator', message: 'Frontera headless: prohibido usar navigator en el núcleo puro.' },
        { name: 'localStorage', message: 'Frontera headless: prohibido usar localStorage en el núcleo puro.' },
        { name: 'indexedDB', message: 'Frontera headless: prohibido usar indexedDB en el núcleo puro.' },
        { name: 'requestAnimationFrame', message: 'Frontera headless: prohibido usar requestAnimationFrame en el núcleo puro.' },
      ],
    },
  },
);
