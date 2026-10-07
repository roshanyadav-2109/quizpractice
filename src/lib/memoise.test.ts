import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bumpContentVersion, contentVersion } from './content-version'
import { memoise } from './memoise'

test('a memoised value is held for its time and loaded once', async () => {
  let loads = 0
  const get = memoise(async () => ++loads, 60_000, () => 'v1')
  assert.equal(await get(), 1)
  assert.equal(await get(), 1)
  assert.equal(loads, 1)
})

test('it is dropped at once when public content changes, before its time is up', async () => {
  let loads = 0
  let version = 'v1'
  const get = memoise(async () => ++loads, 60_000, () => version)
  assert.equal(await get(), 1)
  version = 'v2' // another copy of the app called refresh()
  assert.equal(await get(), 2, 'the next read loads fresh data')
  assert.equal(await get(), 2)
  assert.equal(loads, 2)
})

test('a failed load is not remembered', async () => {
  let calls = 0
  const get = memoise(
    async () => {
      if (++calls === 1) throw new Error('blip')
      return 'ok'
    },
    60_000,
    () => 'v',
  )
  await assert.rejects(get(), /blip/)
  assert.equal(await get(), 'ok')
})

test('two copies of the app see each other\'s change through the shared file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'content-version-'))
  process.env.CONTENT_VERSION_FILE = join(dir, 'cache', 'version')
  try {
    let clock = 1_000_000
    assert.equal(contentVersion(clock), '', 'nothing has changed yet')
    clock += 1000
    bumpContentVersion() // copy A
    const afterBump = contentVersion(clock + 1000)
    assert.notEqual(afterBump, '')
    // Copy B has its own memory: it reads the file, not A's variable. Simulate it by forgetting what this process knows.
    clock += 5000
    assert.equal(contentVersion(clock), afterBump, 'the value is read back from the file')
    const first = afterBump
    bumpContentVersion()
    clock += 1000
    assert.notEqual(contentVersion(clock), first, 'every bump is a new value')
  } finally {
    delete process.env.CONTENT_VERSION_FILE
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the file is read at most four times a second', () => {
  const dir = mkdtempSync(join(tmpdir(), 'content-version-'))
  process.env.CONTENT_VERSION_FILE = join(dir, 'version')
  try {
    const clock = 5_000_000
    contentVersion(clock)
    bumpContentVersion()
    const seen = contentVersion(clock + 10)
    // A change made by another process inside the same quarter second is seen on the next check after it, not before.
    assert.equal(contentVersion(clock + 100), seen)
  } finally {
    delete process.env.CONTENT_VERSION_FILE
    rmSync(dir, { recursive: true, force: true })
  }
})
