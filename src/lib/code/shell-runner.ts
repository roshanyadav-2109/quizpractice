'use client'

import { useCallback } from 'react'
import { useWorkerRunner, type RunResult } from '@/lib/code/worker-runner'
import type { RunContext } from '@/lib/code/python-runner'

/**
 * Bash in the browser: just-bash, a bash interpreter with the usual tools (awk, sed, grep, sort,
 * cut, tr, find, ...) over an in-memory filesystem, plus bc, gawk and GNU-like ls, stat, ps, kill and
 * others (scripts/oppe/shell-extras.mjs, shell-os.mjs). Each run gets a fresh filesystem holding the
 * test's files and the script, which runs as `bash main.sh <arguments>` in /home/user.
 *
 * The library is bundled into public/runtimes by scripts/oppe/build-shell-runtime.mjs (its npm
 * build needs a bundler, and jsDelivr cannot bundle it).
 */
export const SHELL_RUNTIME_PATH = '/runtimes/just-bash-3.6.0.js'

const WORKER_SRC = `
let Bash = null, extraCommands = [];

self.onmessage = async (e) => {
  const { id, type, url, code, stdin, files, argv, outputFiles } = e.data;
  if (type === 'init') {
    try { ({ Bash, extraCommands } = await import(url)); self.postMessage({ id, type: 'ready' }); }
    catch (err) { self.postMessage({ id, type: 'error', error: String(err) }); }
    return;
  }
  if (type === 'run') {
    try {
      const home = '/home/user';
      const fs = { [home + '/main.sh']: code };
      for (const [name, text] of Object.entries(files || {})) fs[home + '/' + name.replace(/^[/]+/, '')] = text;
      const bash = new Bash({ files: fs, cwd: home, env: { HOME: home, USER: 'user' }, customCommands: extraCommands });
      const quote = (s) => "'" + String(s).replace(/'/g, "'\\\\''") + "'";
      const r = await bash.exec(['bash', 'main.sh', ...(argv || []).map(quote)].join(' '), { stdin: stdin || '' });
      let stderr = r.stderr || '';
      if (r.exitCode) stderr += (stderr && !stderr.endsWith('\\n') ? '\\n' : '') + 'Script exited with status ' + r.exitCode;
      const written = {};
      for (const name of outputFiles || []) {
        try { written[name] = await bash.fs.readFile(home + '/' + name); } catch { written[name] = null; }
      }
      self.postMessage({ id, type: 'result', ok: r.exitCode === 0, stdout: r.stdout, stderr, files: written });
    } catch (err) {
      self.postMessage({ id, type: 'result', ok: false, stdout: '', stderr: String(err) });
    }
  }
};
`

export function useShellRunner(runTimeoutMs = 15000) {
  const init = useCallback(() => ({ url: new URL(SHELL_RUNTIME_PATH, window.location.origin).href }), [])
  const { status, load, run } = useWorkerRunner({ source: WORKER_SRC, name: 'shell', timeoutMs: runTimeoutMs, init })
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
