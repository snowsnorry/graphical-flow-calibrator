import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, renameSync, rmdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = file => readFileSync(file, 'utf8');
const manifest = JSON.parse(read('src/manifest.json'));
const { id, version } = manifest;
if (version !== JSON.parse(read('package.json')).version) throw Error('Package and plugin versions differ.');
const out = 'dist/' + id;
mkdirSync(out, { recursive: true });

// These modules only use single-line named imports and exported functions.
// Keep the browser code in one module so the plugin needs just two files.
function inline(path) {
  const source = read(path).replace(/^import \{[^}]+\} from '\.\/\w+\.js';$/gm, '')
    .replace(/^export function /gm, 'function ');
  if (/^(import|export) /m.test(source) || /<\/script/i.test(source)) throw Error('Cannot inline ' + path);
  return source;
}
const common = ['calibration', 'api', 'chart', 'interval', 'range', 'recorded', 'window', 'app'].map(name => inline('src/' + name + '.js')).join('\n');
const template = read('src/index.html').replace('/* styles */', () => read('src/style.css'));
const page = init => template.replace('/* scripts */', () => common + '\n' + init);
const html = page('start(window.fetch.bind(window));');
// Keep the full license with the installed code even on two-file plugin hosts.
const plugin = '/* SPDX-License-Identifier: GPL-3.0-only\n' + read('LICENSE') + '*/\n' +
  'var METADATA = ' + JSON.stringify({ id, version }) + ';\n' +
  'var PAGE = ' + JSON.stringify(html) + ';\n' + read('src/plugin.js');
writeFileSync(out + '/manifest.json', read('src/manifest.json'));
writeFileSync(out + '/plugin.js', plugin);
writeFileSync('dist/demo.html', page(inline('scripts/demo.js') + '\nstart(simulation(), true);'));
const tmp = mkdtempSync('dist/build-');
const name = 'graphical-flow-calibrator-' + version + '.zip';
execFileSync('zip', ['-qX', tmp.slice(5) + '/' + name, id + '/manifest.json', id + '/plugin.js'], { cwd: 'dist' });
renameSync(tmp + '/' + name, 'dist/' + name);
rmdirSync(tmp);
console.log('Built dist/' + name + ' and dist/demo.html');
