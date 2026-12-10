import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      // Permite "const { chaveQueNaoQuero, ...resto } = objeto;" sem acusar
      // a chave descartada como variável não usada — é o jeito padrão em JS
      // de remover uma propriedade de um objeto, não um esquecimento.
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
])
