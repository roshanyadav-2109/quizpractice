'use client'

import { useCallback } from 'react'
import { PG_BRIDGE_JS, PSYCOPG2_PY } from '@/lib/code/pg-bridge'
import { useWorkerRunner, type RunResult } from '@/lib/code/worker-runner'

/**
 * In-browser Python via Pyodide, run inside a Web Worker created from a Blob so
 * it is independent of the bundler. Init (the ~10 MB Pyodide download) is a
 * separate, un-timed step from execution: `run()` awaits readiness first and
 * only then applies the per-run timeout to the actual execution, so a slow
 * download is never mistaken for an infinite loop. A failed init disposes the
 * worker so the next call retries with a fresh one.
 *
 * A question can also ask for a database (its `setup_sql`), input files and
 * command-line arguments. Postgres then loads too — lazily, so a plain Python
 * question never pays for it — and the program runs against it through the
 * `psycopg2` in lib/runtime/pg-bridge.ts. None of that is specific to any
 * question: whatever the run is given, it provides.
 */
const PYODIDE_VERSION = '0.26.4'
// Pinned: an address without a version serves whatever the package's newest release is, which would then run
// on this site for every student. 0.5.8 is what this loaded when it was written.
const PGLITE_URL = 'https://cdn.jsdelivr.net/npm/@electric-sql/pglite@0.5.8/dist/index.js'

const WORKER_SRC = `
${PG_BRIDGE_JS}

const PSYCOPG2_SRC = ${JSON.stringify(PSYCOPG2_PY)};

let ready = null;
let pglite = null;   // the PGlite module, fetched once and kept

async function ensure() {
  if (ready) return ready;
  ready = (async () => {
    const { loadPyodide } = await import('https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/pyodide.mjs');
    self.pyodide = await loadPyodide();
    self.pyodide.registerJsModule('_oppe_bridge', { exec: (sql) => self.__pgExec(sql) });
    self.pyodide.globals.set('_oppe_psycopg2_src', PSYCOPG2_SRC);
    await self.pyodide.runPythonAsync(\`
import sys, io, os, json, contextlib, traceback, types

# A program is written for a real server, so give it the environment one would
# have. The values are placeholders: there is a single database here, the one
# the question created, and psycopg2.connect ignores what it is handed.
os.environ.setdefault('PGUSER', 'postgres')
os.environ.setdefault('PGPASSWORD', 'postgres')
os.environ.setdefault('PGHOST', 'localhost')
os.environ.setdefault('PGPORT', '5432')

import _oppe_bridge
_psycopg2 = types.ModuleType('psycopg2')
# Registered before the source runs: _install looks itself up by __name__, and
# the submodules it creates hang off this same object.
sys.modules['psycopg2'] = _psycopg2
exec(_oppe_psycopg2_src, _psycopg2.__dict__)
_psycopg2._install(lambda sql: _oppe_bridge.exec(sql))

def _oppe_run(user_code, input_str, files_json, argv_json, outputs_json):
    import tempfile, shutil
    files = json.loads(files_json or '{}')
    argv = json.loads(argv_json or '[]')
    outputs = json.loads(outputs_json or '[]')
    # Every run in a fresh folder: the test's files go in (subfolders too), nothing is left
    # behind for the next run, and the files the test asks for are read back at the end.
    home = os.getcwd()
    work = tempfile.mkdtemp()
    os.chdir(work)
    for name, content in files.items():
        try:
            folder = os.path.dirname(name)
            if folder:
                os.makedirs(folder, exist_ok=True)
            with open(name, 'w', encoding='utf-8') as fh:
                fh.write(content)
        except OSError:
            pass

    out, err = io.StringIO(), io.StringIO()
    old_stdin, old_argv = sys.stdin, sys.argv
    sys.stdin = io.StringIO(input_str)
    sys.argv = ['main.py'] + [str(a) for a in argv]
    ok = True
    written = {}
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            exec(user_code, {"__name__": "__main__"})
    except SystemExit:
        pass
    except BaseException:
        ok = False
        traceback.print_exc(file=err)
    finally:
        sys.stdin, sys.argv = old_stdin, old_argv
        os.chdir(work)
        for name in outputs:
            try:
                with open(name, encoding='utf-8') as fh:
                    written[name] = fh.read()
            except OSError:
                written[name] = None
        os.chdir(home)
        shutil.rmtree(work, ignore_errors=True)
    return [ok, out.getvalue(), err.getvalue(), json.dumps(written)]
\`);
  })();
  return ready;
}

/**
 * Fresh database per run, so nothing a program writes survives into the next: a clone of a master copy
 * that is built once per dataset and never runs a program (a clone takes a fraction of the time a rebuild does).
 */
const masters = new Map();
async function attachDatabase(setupSql) {
  if (self.__pgDb) {
    try { await self.__pgDb.close(); } catch (e) { /* already gone */ }
    self.__pgDb = null;
  }
  if (!setupSql) return;
  if (!pglite) pglite = await import(${JSON.stringify(PGLITE_URL)});
  let master = masters.get(setupSql);
  if (!master) {
    master = new pglite.PGlite();
    await master.waitReady;
    await master.exec(setupSql);
    masters.set(setupSql, master);
  }
  self.__pgDb = await master.clone();
}

self.onmessage = async (e) => {
  const { id, type, code, stdin, setupSql, files, argv, outputFiles } = e.data;
  if (type === 'init') {
    try { await ensure(); self.postMessage({ id, type: 'ready' }); }
    catch (err) { ready = null; self.postMessage({ id, type: 'error', error: String(err) }); }
    return;
  }
  if (type === 'run') {
    try {
      await ensure();
      await attachDatabase(setupSql);
      const fn = self.pyodide.globals.get('_oppe_run');
      const res = fn(
        code,
        stdin || '',
        JSON.stringify(files || {}),
        JSON.stringify(argv || []),
        JSON.stringify(outputFiles || []),
      );
      const arr = res.toJs();
      res.destroy();
      fn.destroy();
      self.postMessage({ id, type: 'result', ok: arr[0], stdout: arr[1], stderr: arr[2], files: JSON.parse(arr[3]) });
    } catch (err) {
      self.postMessage({ id, type: 'result', ok: false, stdout: '', stderr: String(err) });
    }
  }
};
`

/** Everything a run needs beyond the code and stdin. All optional. */
export interface RunContext {
  /** SQL that builds the question's database. Postgres loads only if set. */
  setupSql?: string | null
  /** Files placed in the working directory, e.g. { "number.txt": "3", "data/a.csv": "..." }. */
  files?: Record<string, string>
  /** Arguments after the program name, so argv[0] here is sys.argv[1]. */
  argv?: string[]
  /** Files to read back after the run, for questions where the program writes a file. */
  outputFiles?: string[]
}

export type { RunResult }

export function usePythonRunner(runTimeoutMs = 15000) {
  const { status, load, run } = useWorkerRunner({ source: WORKER_SRC, name: 'Python', timeoutMs: runTimeoutMs })
  return {
    status,
    load,
    run: useCallback(
      (code: string, stdin: string, context: RunContext = {}): Promise<RunResult> =>
        run({ code, stdin, setupSql: context.setupSql ?? null, files: context.files ?? {}, argv: context.argv ?? [], outputFiles: context.outputFiles ?? [] }),
      [run],
    ),
  }
}
