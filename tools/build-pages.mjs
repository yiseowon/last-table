import {copyFile, mkdir, rm, writeFile} from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const output = new URL('dist/pages/', root)
const assets = new Map([
  ['public/index.html', 'index.html'],
  ['public/style.css', 'style.css'],
  ['public/app.js', 'app.js'],
  ['public/scene.js', 'scene.js'],
  ['node_modules/three/build/three.module.js', 'vendor/three.module.js'],
  ['node_modules/three/build/three.core.js', 'vendor/three.core.js'],
  ['node_modules/three/LICENSE', 'vendor/THREE-LICENSE.txt'],
])

await rm(output, {recursive: true, force: true})
await mkdir(new URL('vendor/', output), {recursive: true})
for (const [source, target] of assets) {
  await copyFile(new URL(source, root), new URL(target, output))
}
await writeFile(new URL('.nojekyll', output), '')
console.log('GitHub Pages files written to dist/pages')
