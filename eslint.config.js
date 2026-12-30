import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'src/generated/**', '.local/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'env', message: 'Use config/env.ts.' },
      ],
    },
  },
  {
    files: ['src/config/env.ts', 'scripts/**', 'tests/**', 'prisma/**', 'prisma.config.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
  ...['tasks', 'users', 'health'].map((module) => ({
    files: [`src/modules/${module}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^\\.\\./(?:' +
                ['tasks', 'users', 'health'].filter((name) => name !== module).join('|') +
                ')/(?!index\\.js$)',
              message: 'Import other modules through index.js.',
            },
          ],
        },
      ],
    },
  })),
  {
    files: ['src/modules/**/*.service.ts', 'src/modules/**/*.repository.ts', 'src/shared/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'fastify',
                '@fastify/*',
                '@prisma/*',
                '**/generated/**',
                '**/platform/http/**',
              ],
            },
            {
              regex: '(?:\\.\\./|modules/)(?:tasks|users|health)/(?!index\\.js$)',
              message: 'Import module contracts through index.js.',
            },
          ],
        },
      ],
    },
  },
);
