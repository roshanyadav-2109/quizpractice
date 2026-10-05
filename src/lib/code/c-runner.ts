'use client'

import { useCallback } from 'react'
import { useWorkerRunner, type RunResult } from '@/lib/code/worker-runner'
import type { RunContext } from '@/lib/code/python-runner'

/**
 * C in the browser: the real Clang, built for WebAssembly (YoWASP), compiles the program to a
 * WASI module, which then runs against the test's input, files and arguments.
 *
 * Clang is about 20 MB compressed, fetched once from jsDelivr and kept by the browser's cache.
 * A program is compiled once and run for every test; editing it compiles again.
 */
const CLANG_URL = 'https://cdn.jsdelivr.net/npm/@yowasp/clang@22.0.0-git20542-10/gen/bundle.js'
const WASI_URL = 'https://cdn.jsdelivr.net/npm/@bjorn3/browser_wasi_shim@0.4.2/dist/index.js'
/** Output past this is cut off, so a runaway print loop cannot take the tab's memory. */
const MAX_OUTPUT = 1 << 20

const WORKER_SRC = `
let clang = null, wasi = null;
let compiled = { code: null, module: null, error: null };

async function ensure() {
  if (clang) return;
  [clang, wasi] = await Promise.all([import('${CLANG_URL}'), import('${WASI_URL}')]);
  // A first, tiny compile pulls in the compiler and its headers now rather than on the first run.
  await clang.runClang(['clang', 'warm.c', '-o', 'warm.wasm'], { 'warm.c': 'int main(void) { return 0; }' });
}

async function compile(code) {
  if (compiled.code === code) return compiled;
  let log = '';
  const decoder = new TextDecoder();
  try {
    const out = await clang.runClang(
      ['clang', '-std=gnu11', '-O1', '-Wall', 'main.c', '-o', 'main.wasm', '-lm'],
      { 'main.c': code },
      { stderr: (bytes) => { if (bytes) log += decoder.decode(bytes, { stream: true }); } },
    );
    compiled = { code, module: await WebAssembly.compile(out['main.wasm']), error: null };
  } catch (err) {
    compiled = { code, module: null, error: log.trim() || String(err) };
  }
  return compiled;
}

function collector() {
  const chunks = []; let size = 0; let cut = false;
  return {
    write(bytes) {
      if (size >= ${MAX_OUTPUT}) { cut = true; return; }
      chunks.push(bytes.slice(0, ${MAX_OUTPUT} - size)); size += bytes.length;
    },
    text() {
      const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; }
      return new TextDecoder().decode(all) + (cut ? '\\n[output cut off]' : '');
    },
  };
}

// The test's files as a folder tree ("data/a.txt" makes a data folder), the program's working folder.
function tree(files) {
  const { File, Directory } = wasi;
  const enc = new TextEncoder();
  const root = new Map();
  for (const [path, text] of Object.entries(files || {})) {
    const parts = path.split('/').filter((p) => p && p !== '.' && p !== '..');
    let here = root;
    for (const part of parts.slice(0, -1)) {
      if (!here.has(part)) here.set(part, new Directory(new Map()));
      here = here.get(part).contents;
    }
    if (parts.length) here.set(parts[parts.length - 1], new File(enc.encode(text)));
  }
  return root;
}

// A file the program wrote, by path, or null if it did not write one.
function readBack(root, path) {
  let node = { contents: root };
  for (const part of path.split('/').filter(Boolean)) {
    node = node.contents && node.contents.get(part);
    if (!node) return null;
  }
  return node.data ? new TextDecoder().decode(node.data) : null;
}

async function run(module, stdin, files, argv, outputFiles) {
  const { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } = wasi;
  const enc = new TextEncoder();
  const out = collector(), err = collector();
  const dir = tree(files);
  const fds = [
    new OpenFile(new File(enc.encode(stdin || ''))),
    new ConsoleStdout((b) => out.write(b)),
    new ConsoleStdout((b) => err.write(b)),
    new PreopenDirectory('.', dir),
  ];
  const w = new WASI(['main', ...(argv || [])], [], fds);
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: w.wasiImport });
  let status = 0, crash = '';
  try { status = w.start(instance); }
  catch (e) {
    // exit() inside the program surfaces as an exception carrying its code.
    if (e && typeof e.code === 'number') status = e.code;
    else crash = String(e && e.message ? e.message : e);
  }
  let stderr = err.text();
  if (crash) stderr += (stderr ? '\\n' : '') + 'Runtime error: ' + crash.replace(/^RuntimeError: /, '');
  else if (status !== 0) stderr += (stderr ? '\\n' : '') + 'Program exited with status ' + status;
  const written = {};
  for (const name of outputFiles || []) written[name] = readBack(dir, name);
  return { ok: !crash && status === 0, stdout: out.text(), stderr, files: written };
}

self.onmessage = async (e) => {
  const { id, type, code, stdin, files, argv, outputFiles } = e.data;
  if (type === 'init') {
    try { await ensure(); self.postMessage({ id, type: 'ready' }); }
    catch (err) { clang = null; self.postMessage({ id, type: 'error', error: String(err) }); }
    return;
  }
  if (type === 'run') {
    try {
      await ensure();
      const c = await compile(code);
      if (!c.module) { self.postMessage({ id, type: 'result', ok: false, stdout: '', stderr: c.error }); return; }
      const r = await run(c.module, stdin, files, argv, outputFiles);
      self.postMessage({ id, type: 'result', ...r });
    } catch (err) {
      self.postMessage({ id, type: 'result', ok: false, stdout: '', stderr: String(err) });
    }
  }
};
`

export function useCRunner(runTimeoutMs = 15000) {
  const { status, load, run } = useWorkerRunner({ source: WORKER_SRC, name: 'C', timeoutMs: runTimeoutMs })
  return {
    status,
    load,
    run: useCallback(
      (code: string, stdin: string, context: RunContext = {}): Promise<RunResult> =>
        run({ code, stdin, files: context.files ?? {}, argv: context.argv ?? [], outputFiles: context.outputFiles ?? [] }),
      [run],
    ),
  }
}
