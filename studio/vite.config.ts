import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import tokens from '../src/design/tokens.json' with { type: 'json' };

/** Turns the studio section of tokens.json into the custom properties styles.css uses. */
function designTokens(): Plugin {
  const id = 'virtual:tokens.css';
  return {
    name: 'clipforge-tokens',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load: (source) => {
      if (source !== `\0${id}`) return undefined;
      const lines = Object.entries(tokens.studio).flatMap(([group, values]) =>
        Object.entries(values).map(([name, value]) => `  --${group}-${name}: ${value};`),
      );
      return `:root {\n${lines.join('\n')}\n}\n`;
    },
  };
}

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  root: page('.'),
  plugins: [react(), designTokens()],
  build: {
    outDir: page('../dist/studio-app'),
    emptyOutDir: true,
    rolldownOptions: { input: [page('index.html'), page('kit.html')] },
  },
  server: {
    host: '127.0.0.1',
    // `npm run studio:dev` expects a studio server on its default port.
    proxy: Object.fromEntries(['/api', '/media', '/fonts'].map((path) => [path, 'http://127.0.0.1:4400'])),
  },
});
