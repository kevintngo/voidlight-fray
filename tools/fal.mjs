// fal client: images (GPT Image 2.6 Sunburst), image-to-3D (Tripo H3.1), uploads, and a spend log.
// Adapted from AnyScene's generate/fal.mjs.
//
// The key is read from FAL_KEY / FAL_API_KEY, or from a .env file in this folder or the one above it. It is never printed.
//
//   node tools/fal.mjs image  --out art/refs/thrall --prompt "..." [--variant sunburst] [--size square_hd] [--quality high]
//                             [--refs url,url] [--transparent] [--n 1]
//   node tools/fal.mjs 3d     --ref art/refs/thrall.json --out art/gen/thrall [--face-limit 60000] [--standard]
//   node tools/fal.mjs upload --file path
//   node tools/fal.mjs run    --endpoint a/b --input '{"k":1}' --out file.json [--est 0.2]
//   node tools/fal.mjs spend
//
// Every paid call appends {time, endpoint, est_usd, request_id} to art/spend.jsonl. A call that already has its output
// on disk is skipped unless --force is given, so a batch can be re-run safely.

import { appendFile, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '..');
const SPEND_LOG = join(REPO, 'art', 'spend.jsonl');
const TOTAL_CAP = 200; // dollars; a guard against runaway loops, not a budget

function findKey() {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  if (process.env.FAL_API_KEY) return process.env.FAL_API_KEY;
  for (const f of [join(REPO, '.env'), join(REPO, '..', '.env')]) {
    if (!existsSync(f)) continue;
    const m = readFileSync(f, 'utf8').match(/^\s*FAL(?:_API)?_KEY\s*=\s*["']?([^\s"']+)/m);
    if (m) return m[1];
  }
  return undefined;
}
const KEY = findKey();

export const EST = { image: 0.25, tripo: 0.6, tripoStd: 0.3 };

async function readSpend() {
  if (!existsSync(SPEND_LOG)) return [];
  return (await readFile(SPEND_LOG, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
async function logSpend(row) {
  await mkdir(dirname(SPEND_LOG), { recursive: true });
  await appendFile(SPEND_LOG, JSON.stringify({ time: new Date().toISOString(), ...row }) + '\n');
}

async function call(url, init = {}) {
  if (!KEY) throw new Error('no fal key: set FAL_KEY or put FAL_API_KEY in a .env file');
  const res = await fetch(url, { ...init, headers: { authorization: `Key ${KEY}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new Error(`fal ${res.status} ${url.replace(/\?.*/, '')}: ${text.slice(0, 600)}`);
  return body;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Queue a request, wait for it, return the result. `pending` is a file that lets a killed run resume without paying twice. */
export async function run(endpoint, input, { est = 0, meta = {}, timeoutMin = 40, pending = null } = {}) {
  const t0 = Date.now();
  let job = null;
  if (pending && existsSync(pending)) {
    try { job = JSON.parse(await readFile(pending, 'utf8')); console.log(`resuming ${endpoint} ${job.request_id}`); } catch { job = null; }
  }
  if (!job) {
    const spent = (await readSpend()).reduce((s, r) => s + (r.est_usd || 0), 0);
    if (spent + est > TOTAL_CAP) throw new Error(`spend guard: $${spent.toFixed(2)} logged, cap is $${TOTAL_CAP}`);
    job = await call(`https://queue.fal.run/${endpoint}`, { method: 'POST', body: JSON.stringify(input) });
    await logSpend({ endpoint, est_usd: est, request_id: job.request_id, ...meta });
    if (pending) { await mkdir(dirname(pending), { recursive: true }); await writeFile(pending, JSON.stringify(job)); }
    console.log(`queued ${endpoint} ${job.request_id}`);
  }
  const statusUrl = job.status_url, responseUrl = job.response_url;
  for (;;) {
    if ((Date.now() - t0) / 60000 > timeoutMin) throw new Error(`timeout ${endpoint} ${job.request_id}`);
    let st;
    try { st = await call(statusUrl); } catch (e) { console.log(`status retry: ${String(e).slice(0, 120)}`); await sleep(4000); continue; }
    if (st.status === 'COMPLETED') break;
    if (st.status === 'FAILED' || st.status === 'ERROR') { if (pending) await unlink(pending).catch(() => {}); throw new Error(`failed ${endpoint}: ${JSON.stringify(st).slice(0, 500)}`); }
    await sleep(3000);
  }
  let result;
  try { result = await call(responseUrl); } catch (e) { if (pending) await unlink(pending).catch(() => {}); throw e; }
  if (pending) await unlink(pending).catch(() => {});
  const seconds = (Date.now() - t0) / 1000;
  console.log(`done ${endpoint} in ${seconds.toFixed(0)} s`);
  return { result, request_id: job.request_id, seconds };
}

export async function download(url, out) {
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download ${res.status}`);
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, Buffer.from(await res.arrayBuffer()));
      return out;
    } catch (e) { if (i === 3) throw e; await sleep(2000); }
  }
}

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.fbx': 'application/octet-stream', '.obj': 'text/plain', '.zip': 'application/zip' };

/** Upload a local file to fal storage and return its URL. */
export async function upload(file) {
  const ext = file.slice(file.lastIndexOf('.')).toLowerCase();
  const content_type = TYPES[ext] || 'application/octet-stream';
  const init = await call('https://rest.alpha.fal.ai/storage/upload/initiate', { method: 'POST', body: JSON.stringify({ file_name: basename(file), content_type }) });
  const put = await fetch(init.upload_url, { method: 'PUT', headers: { 'content-type': content_type }, body: await readFile(file) });
  if (!put.ok) throw new Error(`upload ${put.status}`);
  return init.file_url;
}

/** Generate reference images. Returns the saved manifest ({files:[{file,url}]}). */
export async function image({ out, prompt, variant = 'sunburst', size = 'square_hd', quality = 'high', refs = null, transparent = false, n = 1, force = false }) {
  out = resolve(REPO, out);
  if (!force && existsSync(`${out}.json`) && existsSync(`${out}_0.png`)) { console.log(`exists ${basename(out)} (skipped)`); return JSON.parse(await readFile(`${out}.json`, 'utf8')); }
  const edit = refs && refs.length;
  const endpoint = `openai/gpt-image-2.6/${variant}/${edit ? 'edit' : 'text-to-image'}`;
  let image_size = size;
  if (/^\d+x\d+$/.test(size)) { const [w, h] = size.split('x').map(Number); image_size = { width: w, height: h }; }
  const input = { prompt, image_size, quality, num_images: n, output_format: 'png' };
  if (edit) input.image_urls = refs;
  if (transparent) input.background = 'transparent';
  const { result, request_id, seconds } = await run(endpoint, input, { est: EST.image * n, meta: { kind: 'image', out: basename(out) }, pending: `${out}.pending.json` });
  const files = [];
  for (const [i, img] of (result.images ?? []).entries()) {
    const f = `${out}_${i}.png`;
    await download(img.url, f);
    files.push({ file: f, url: img.url, width: img.width, height: img.height });
  }
  const manifest = { endpoint, request_id, seconds, input, files };
  await writeFile(`${out}.json`, JSON.stringify(manifest, null, 2));
  console.log(`saved ${files.map((f) => basename(f.file)).join(', ')}`);
  return manifest;
}

/** Image to 3D with Tripo H3.1. `ref` is an image manifest path or an image URL. Saves <out>/model.glb. */
export async function model3d({ ref, out, faceLimit = null, standard = false, force = false, pick = 0 }) {
  out = resolve(REPO, out);
  if (!force && existsSync(join(out, 'model.glb'))) { console.log(`exists ${basename(out)}/model.glb (skipped)`); return JSON.parse(await readFile(join(out, 'result.json'), 'utf8')); }
  const image_url = /^https?:/.test(ref) ? ref : JSON.parse(await readFile(resolve(REPO, ref), 'utf8')).files[pick].url;
  const endpoint = 'tripo3d/h3.1/image-to-3d';
  const input = standard
    ? { image_url, pbr: true, texture: true, texture_quality: 'standard', geometry_quality: 'standard' }
    : { image_url, pbr: true, texture: true, texture_quality: 'detailed', geometry_quality: 'detailed' };
  if (faceLimit) input.face_limit = Number(faceLimit);
  const { result, request_id, seconds } = await run(endpoint, input, { est: standard ? EST.tripoStd : EST.tripo, meta: { kind: '3d', out: basename(out) }, pending: join(out, 'pending.json') });
  await mkdir(out, { recursive: true });
  const glb = result?.model_urls?.pbr_model?.url || result?.model_mesh?.url || JSON.stringify(result).match(/https:\/\/[^"]+?\.glb[^"]*/)?.[0];
  if (!glb) throw new Error('no GLB in response: ' + JSON.stringify(result).slice(0, 500));
  const record = { endpoint, request_id, seconds, input, result, glb };
  await writeFile(join(out, 'result.json'), JSON.stringify(record, null, 2));
  await download(glb, join(out, 'model.glb'));
  console.log(`saved ${basename(out)}/model.glb (${seconds.toFixed(0)} s)`);
  return record;
}

async function cmdSpend() {
  const rows = await readSpend();
  const by = {};
  for (const r of rows) by[r.endpoint] = (by[r.endpoint] ?? 0) + (r.est_usd || 0);
  for (const [k, v] of Object.entries(by)) console.log(`${v.toFixed(2).padStart(8)}  ${k}`);
  console.log(`${rows.reduce((s, r) => s + (r.est_usd || 0), 0).toFixed(2).padStart(8)}  total (estimated), ${rows.length} calls`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals, values: a } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' }, prompt: { type: 'string' }, variant: { type: 'string', default: 'sunburst' },
      size: { type: 'string', default: 'square_hd' }, quality: { type: 'string', default: 'high' }, n: { type: 'string', default: '1' },
      refs: { type: 'string' }, transparent: { type: 'boolean' }, ref: { type: 'string' }, 'face-limit': { type: 'string' },
      standard: { type: 'boolean' }, force: { type: 'boolean' }, file: { type: 'string' },
      endpoint: { type: 'string' }, input: { type: 'string' }, est: { type: 'string', default: '0' },
    },
  });
  const cmd = positionals[0];
  const need = (k) => { if (!a[k]) throw new Error(`--${k} is required`); return a[k]; };
  try {
    if (cmd === 'image') await image({ out: need('out'), prompt: need('prompt'), variant: a.variant, size: a.size, quality: a.quality, refs: a.refs ? a.refs.split(',') : null, transparent: a.transparent, n: +a.n, force: a.force });
    else if (cmd === '3d') await model3d({ ref: need('ref'), out: need('out'), faceLimit: a['face-limit'], standard: a.standard, force: a.force });
    else if (cmd === 'upload') console.log(await upload(resolve(need('file'))));
    else if (cmd === 'run') {
      const { result } = await run(need('endpoint'), JSON.parse(a.input || '{}'), { est: +a.est, meta: { kind: 'run' } });
      if (a.out) { await mkdir(dirname(resolve(REPO, a.out)), { recursive: true }); await writeFile(resolve(REPO, a.out), JSON.stringify(result, null, 2)); }
      else console.log(JSON.stringify(result, null, 2).slice(0, 4000));
    } else if (cmd === 'spend') await cmdSpend();
    else { console.log('commands: image, 3d, upload, run, spend'); process.exit(1); }
  } catch (e) { console.error(String(e?.message || e)); process.exit(1); }
}
