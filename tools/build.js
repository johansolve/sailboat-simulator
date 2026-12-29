// Builds the page into dist/: node tools/build.js [boat folder], default is the one in package.json
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const folder = process.argv[2] || JSON.parse(readFileSync('package.json', 'utf8')).imports['#boat/*'].split('/')[2];
const dir = resolve('boats', folder);
const swap = {
    name: 'boat',
    setup(b) { b.onResolve({ filter: /^#boat\// }, a => ({ path: resolve(dir, a.path.slice(6)) })); }
};
const hash = f => createHash('sha256').update(readFileSync('dist/' + f)).digest('hex').slice(0, 8);

async function run() {
    const boat = (await import(pathToFileURL(resolve(dir, 'boat.js')))).default;
    await build({ entryPoints: { app: 'src/main.js', lang: 'src/lang.js' }, bundle: true, minify: true, format: 'iife', loader: { '.glb': 'binary' }, plugins: [swap], outdir: 'dist' });
    writeFileSync('dist/style.css', readFileSync('style.css'));
    // content hash on the links, so browsers fetch changed files
    const title = boat.name.replace(/[&<]/g, c => ({ '&': '&amp;', '<': '&lt;' })[c]);
    writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replace('{{boat}}', () => title)
        .replace(/(href|src)="(style\.css|lang\.js|app\.js)"/g, (m, attr, f) => `${attr}="${f}?v=${hash(f)}"`));
    console.log(`${boat.name}: dist/ ready`);
}

if (existsSync(dir + '/boat.js') && existsSync(dir + '/boat.glb')) {
    run();
} else {
    console.error(`boats/${folder}/ needs boat.js and boat.glb`);
    process.exitCode = 1;
}
