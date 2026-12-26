import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(process.cwd());
const HEADLESS_DIRS = [join(ROOT, 'src', 'engine'), join(ROOT, 'src', 'data')];

const FORBIDDEN_IMPORT_PATTERNS = [
  /from\s+['"]react(?:\/|['"])/,
  /from\s+['"]react-dom(?:\/|['"])/,
  /from\s+['"]three(?:\/|['"])/,
  /from\s+['"]@react-three\//,
  /from\s+['"]lucide-react['"]/,
  /from\s+['"]katex['"]/,
  /from\s+['"]@\/(?:app|components|features|workers)\//,
];

const FORBIDDEN_GLOBAL_PATTERNS = [
  /\bwindow\./,
  /\bdocument\./,
  /\bHTMLElement\b/,
  /\bHTMLCanvasElement\b/,
  /\blocalStorage\b/,
  /\bindexedDB\b/,
  /\brequestAnimationFrame\b/,
];

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe('Frontera headless estricta (src/engine y src/data)', () => {
  it('no importa React, Three.js, librerías UI ni usa APIs del DOM', () => {
    const violations: string[] = [];

    for (const dir of HEADLESS_DIRS) {
      const files = collectTsFiles(dir);
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const content = readFileSync(file, 'utf-8');
        // Strip single-line and block comments before checking globals
        const codeOnly = content
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');

        for (const pat of FORBIDDEN_IMPORT_PATTERNS) {
          if (pat.test(codeOnly)) {
            violations.push(`${file}: import prohibido (${pat})`);
          }
        }
        for (const pat of FORBIDDEN_GLOBAL_PATTERNS) {
          if (pat.test(codeOnly)) {
            violations.push(`${file}: global DOM prohibida (${pat})`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
