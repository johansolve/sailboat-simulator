// Builds the page into dist/: node tools/build.js [boat folder], default is the one in package.json
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const folder = process.argv[2] || JSON.parse(readFileSync('package.json', 'utf8')).imports['#boat/*'].split('/')[2];
const dir = resolve('boats', folder);
const swap = {
    name: 'boat',
    setup(b) { b.onResolve({ filter: /^#boat\// }, a => ({ path: resolve(dir, a.path.slice(6)) })); }
};
// address of the relay for the phone remote, without it the remote is left out
const relay = (process.env.RELAY || (existsSync('relay.url') ? readFileSync('relay.url', 'utf8') : '')).trim().replace(/\/$/, '');
const hash = f => createHash('sha256').update(readFileSync('dist/' + f)).digest('hex').slice(0, 10);

async function run() {
    const boat = (await import(pathToFileURL(resolve(dir, 'boat.js')))).default;
    await build({ entryPoints: { app: 'src/main.js', lang: 'src/lang.js', ...relay && { remote: 'src/remote.js' } }, define: { RELAY: JSON.stringify(relay) }, bundle: true, minify: true, format: 'iife', loader: { '.glb': 'binary' }, plugins: [swap], outdir: 'dist' });
    if (!relay) { for (const f of ['remote.html', 'remote.css', 'remote.js']) { rmSync('dist/' + f, { force: true }); } }
    const styles = ['style.css', ...relay ? ['remote.css'] : []], pages = ['index.html', ...relay ? ['remote.html'] : []];
    for (const f of styles) { writeFileSync('dist/' + f, readFileSync(f)); }
    // for the home screen
    writeFileSync('dist/icon.png', readFileSync(resolve(dir, 'icon.png')));
    writeFileSync('dist/manifest.json', JSON.stringify({
        start_url: './', name: `${boat.name} simulator`, short_name: boat.name, display: 'standalone', background_color: '#0b1014', theme_color: '#0b1014',
        icons: ['any', 'maskable'].map(purpose => ({ src: `icon.png?v=${hash('icon.png')}`, sizes: '512x512', type: 'image/png', purpose }))
    }));
    // content hash on the links, so browsers fetch changed files
    const title = boat.name.replace(/[&<]/g, c => ({ '&': '&amp;', '<': '&lt;' })[c]);
    for (const page of pages) {
        writeFileSync('dist/' + page, readFileSync(page, 'utf8').replace('{{boat}}', () => title)
            .replace(/(href|src)="(style\.css|remote\.css|lang\.js|app\.js|remote\.js|manifest\.json|icon\.png)"/g, (m, attr, f) => `${attr}="${f}?v=${hash(f)}"`));
    }
    console.log(`${boat.name}: dist/ ready${relay ? ', phone remote over ' + relay : ', no phone remote'}`);
}

if (['boat.js', 'boat.glb', 'icon.png'].every(f => existsSync(resolve(dir, f)))) {
    run();
} else {
    console.error(`boats/${folder}/ needs boat.js, boat.glb and icon.png`);
    process.exitCode = 1;
}
