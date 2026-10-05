/** What the browser gets for one test case of a programming question. */
export interface CodeTest {
  position: number
  hidden: boolean
  stdin: string
  /** Visible tests only, and null on a test that keeps only a digest of the answer. */
  expected: string | null
  /** SHA-256 of the normalised expected output (or, for SQL, of the expected rows). */
  expectedHash: string
  /** A test's own dataset (SQL and python-pg), working-folder files and program arguments. */
  setupSql: string | null
  files: Record<string, string> | null
  argv: string[] | null
  /** Files the program must write. Their contents are judged after its printed output. */
  outputFiles: string[] | null
}

/** python-pg: Python talking to the question's database. java runs on our server, the rest in the browser. */
export type CodeLanguage = 'python' | 'sql' | 'python-pg' | 'c' | 'shell' | 'java'

/** How to run one programming question, as the browser sees it. */
export interface CodeSpec {
  questionId: string
  /** The question's name, as the list beside the paper shows it. */
  title: string
  language: CodeLanguage
  starterCode: string | null
  harness: string | null
  /** The question's database (the test's own setup wins when it has one). */
  setupSql: string | null
  databaseKey: string | null
  databaseLabel: string | null
  /** The database's tables and columns, for the schema list beside a SQL question. */
  tables: { name: string; columns: { name: string; type: string; pk?: boolean; fk?: string | null }[] }[]
  ordered: boolean
  inputLabels: string[] | null
  section: string | null
  timeLimitMs: number
  tests: CodeTest[]
}

/** The result of checking code against one test. */
export interface TestOutcome {
  position: number
  hidden: boolean
  passed: boolean
  /** Shown for visible tests only; a hidden test reports just pass or fail. */
  stdin: string | null
  expected: string | null
  got: string | null
  stderr: string
  timedOut?: boolean
}

export interface CheckResult {
  passed: number
  total: number
  outcomes: TestOutcome[]
}

/** An OPPE paper's section, with its rule ("Solve any one": bestOf 1) and note. */
export interface CodeSection {
  name: string
  /** How many of its questions count; null when all of them do. */
  bestOf: number | null
  note: string | null
}
