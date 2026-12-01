// Builds from src/:
//   dist/teinte-artifact.html  page body for a claude.ai artifact (the host adds <!doctype>/<head>)
//   dist/teinte.html           complete standalone page to open or host anywhere (exports .cube directly)
//   dist/pwa/                  installable app (manifest, offline service worker, icons) for any HTTPS host
//   dist/teinte-pwa.zip        the same folder zipped, ready to upload
//   docs/                      copy of dist/pwa, the site GitHub Pages serves (branch main, folder /docs)
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, rmSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const root = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(root, 'src', p), 'utf8');
const guard = (name, text) => {
  if (/<\/script/i.test(text)) throw new Error(`${name} contains "</script"`);
  return text;
};

const body = read('template.html')
  .replace('/*__STYLE__*/', () => read('style.css'))
  .replace('/*__ENGINE__*/', () => guard('engine.js', read('engine.js')))
  .replace('/*__SCENES__*/', () => guard('scenes.js', read('scenes.js')))
  .replace('/*__APP__*/', () => guard('app.js', read('app.js')));

const page = (extraHead, extraBody) => `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0c0d11">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Teinte">
${extraHead}</head>
<body>
${body}
${extraBody}</body>
</html>
`;
// Apple Log example photos: separate files for the artifact and the app, embedded in the single-file page
const sampleFiles = readdirSync(join(root, 'src', 'samples')).filter((f) => f.endsWith('.jpg')).sort();
const embedded = {};
for (const f of sampleFiles) {
  embedded[f.replace(/\.jpg$/, '')] = 'data:image/jpeg;base64,' + readFileSync(join(root, 'src', 'samples', f)).toString('base64');
}
const samplesScript = '<script>window.TEINTE_SAMPLES = ' + JSON.stringify(embedded) + ';</script>\n';
const standalone = page('', '').replace('<script>', samplesScript + '<script>');
const pwaHtml = page(
  '<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n<link rel="icon" type="image/png" href="icons/favicon-64.png">\n',
  "<script>\nif ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {\n  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });\n}\n</script>\n"
);

const dist = join(root, 'dist');
mkdirSync(join(dist, 'samples'), { recursive: true });
writeFileSync(join(dist, 'teinte-artifact.html'), body);
writeFileSync(join(dist, 'teinte.html'), standalone);
for (const f of sampleFiles) copyFileSync(join(root, 'src', 'samples', f), join(dist, 'samples', f));

// installable app
const pwaDir = join(dist, 'pwa');
rmSync(pwaDir, { recursive: true, force: true });
mkdirSync(join(pwaDir, 'icons'), { recursive: true });
mkdirSync(join(pwaDir, 'samples'), { recursive: true });
for (const f of sampleFiles) copyFileSync(join(root, 'src', 'samples', f), join(pwaDir, 'samples', f));
const build = createHash('sha256').update(pwaHtml).digest('hex').slice(0, 10);
writeFileSync(join(pwaDir, 'index.html'), pwaHtml);
writeFileSync(join(pwaDir, 'sw.js'), read('pwa/sw.js').replace('__BUILD__', build));
copyFileSync(join(root, 'src', 'pwa', 'manifest.webmanifest'), join(pwaDir, 'manifest.webmanifest'));
writeFileSync(join(pwaDir, '.nojekyll'), '');
const icons = readdirSync(join(root, 'src', 'pwa', 'icons')).filter((f) => f.endsWith('.png'));
for (const f of icons) copyFileSync(join(root, 'src', 'pwa', 'icons', f), join(pwaDir, 'icons', f));

// zip of the app folder (uses the engine's own zip writer)
const E = createRequire(import.meta.url)('./src/engine.js');
const files = [
  { name: 'index.html', data: pwaHtml },
  { name: 'sw.js', data: readFileSync(join(pwaDir, 'sw.js')) },
  { name: 'manifest.webmanifest', data: readFileSync(join(pwaDir, 'manifest.webmanifest')) },
  { name: '.nojekyll', data: '' },
  ...icons.map((f) => ({ name: 'icons/' + f, data: new Uint8Array(readFileSync(join(pwaDir, 'icons', f))) })),
  ...sampleFiles.map((f) => ({ name: 'samples/' + f, data: new Uint8Array(readFileSync(join(pwaDir, 'samples', f))) })),
].map((f) => ({ name: f.name, data: typeof f.data === 'string' ? f.data : new Uint8Array(f.data) }));
const zip = await E.makeZip(files);
writeFileSync(join(dist, 'teinte-pwa.zip'), zip);

// the site GitHub Pages serves
const docs = join(root, 'docs');
rmSync(docs, { recursive: true, force: true });
cpSync(pwaDir, docs, { recursive: true });
console.log(`built: artifact ${(body.length / 1024).toFixed(0)} KB, standalone ${(standalone.length / 1024).toFixed(0)} KB, pwa build ${build} (zip ${(zip.length / 1024).toFixed(0)} KB)`);
