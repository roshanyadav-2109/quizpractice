import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { runSqlAnswer, type SqlDb } from './sql-exec'

async function fresh(): Promise<SqlDb> {
  const db = new PGlite()
  await db.exec("create table orders (id int primary key, item text, qty int); insert into orders values (1, 'pen', 2), (2, 'book', 1), (3, 'bag', 5);")
  return db as unknown as SqlDb
}
const rows = async (db: SqlDb) => (await db.query('select id, item, qty from orders order by id', [], { rowMode: 'array' })).rows

test('a single SELECT gives its rows, with or without a trailing semicolon', async () => {
  const db = await fresh()
  for (const q of ['select item from orders where qty > 1 order by id', 'select item from orders where qty > 1 order by id;  ']) {
    assert.deepEqual(await runSqlAnswer(db, q, null), { columns: ['item'], rows: [['pen'], ['bag']] })
  }
})

test('several statements: the last one that returns rows is graded', async () => {
  const db = await fresh()
  const r = await runSqlAnswer(db, "update orders set qty = qty + 1 where item = 'pen'; select qty from orders where item = 'pen'", null)
  assert.deepEqual(r, { columns: ['qty'], rows: [[3]] })
})

test('a check query grades what the answer did to the data', async () => {
  const db = await fresh()
  const check = 'select id, item, qty from orders order by id'
  const right = await runSqlAnswer(db, 'delete from orders where qty < 2', check)
  assert.deepEqual(right.rows, [[1, 'pen', 2], [3, 'bag', 5]])
  const wrong = await runSqlAnswer(db, 'delete from orders where qty > 2', check)
  assert.notDeepEqual(wrong.rows, right.rows)
  const insert = await runSqlAnswer(db, "insert into orders values (4, 'ink', 7)", check)
  assert.equal(insert.rows.length, 4)
})

test('nothing an answer does survives: every run starts from the same data', async () => {
  const db = await fresh()
  const before = await rows(db)
  await runSqlAnswer(db, 'update orders set qty = 0; delete from orders where id = 1; drop table orders', null)
  assert.deepEqual(await rows(db), before)
})

test('transaction commands are refused, so a COMMIT cannot keep changes', async () => {
  const db = await fresh()
  const before = await rows(db)
  for (const q of ["insert into orders values (9, 'x', 1); commit", 'begin; delete from orders; rollback', 'START TRANSACTION; select 1']) {
    const r = await runSqlAnswer(db, q, null)
    assert.match(r.error ?? '', /BEGIN, COMMIT and ROLLBACK/)
  }
  assert.deepEqual(await rows(db), before)
})

test('the words inside a string or a comment are not commands', async () => {
  const db = await fresh()
  const r = await runSqlAnswer(db, "-- commit the answer\nselect 'commit' as word, 'begin' as other", null)
  assert.deepEqual(r, { columns: ['word', 'other'], rows: [['commit', 'begin']] })
})

test('an error is reported, and statements that return nothing give no rows', async () => {
  const db = await fresh()
  assert.match((await runSqlAnswer(db, 'select * from nowhere', null)).error ?? '', /nowhere/)
  assert.deepEqual(await runSqlAnswer(db, "update orders set qty = 1 where item = 'pen'", null), { columns: [], rows: [] })
})
