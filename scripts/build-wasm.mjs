import fs from 'node:fs/promises';
import path from 'node:path';
import wabtFactory from 'wabt';

const wabt = await wabtFactory();
const watPath = path.resolve('public/feed-ranker.wat');
const wasmPath = path.resolve('public/feed-ranker.wasm');
const source = await fs.readFile(watPath, 'utf8');
const module = wabt.parseWat(watPath, source);
module.resolveNames();
module.validate();
const { buffer } = module.toBinary({ canonicalize_lebs: true, write_debug_names: false });
await fs.writeFile(wasmPath, Buffer.from(buffer));
module.destroy();
console.log(`Built ${path.relative(process.cwd(), wasmPath)}`);
