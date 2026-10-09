import test from 'node:test'
import assert from 'node:assert/strict'
import { corsImageUrl, mirroredUrl } from './cloudinary'
import type { CloudinaryRef } from '@/lib/blocks/schema'

const HOST = 'https://img.unknowniitians.com'
const sheet: CloudinaryRef = {
  public_id: 'qp/ds/maths-2/quiz-2/2024-12-01/set-QDD2/sheet-1',
  version: 1790261810,
  format: 'png',
  delivery: 'original',
  cloud: 'e1khw0hs',
}
const oldSite: CloudinaryRef = {
  public_id: 'praxis/question_images/abc',
  version: 1789400878,
  format: 'png',
  cloud: 'f98fwprh',
}

test('a copied figure is addressed by the same path Cloudinary serves it from, under the image host', () => {
  assert.equal(mirroredUrl(sheet, HOST, 'eh7rsp8a', false), `${HOST}/e1khw0hs/v1790261810/qp/ds/maths-2/quiz-2/2024-12-01/set-QDD2/sheet-1.png`)
  assert.equal(mirroredUrl(oldSite, HOST, 'eh7rsp8a', false), `${HOST}/f98fwprh/v1789400878/praxis/question_images/abc.png`)
})

test('with no image host set, nothing is redirected (the switch is off)', () => {
  assert.equal(mirroredUrl(sheet, '', 'eh7rsp8a', false), null)
})

test('a cloud that has not been copied stays on Cloudinary, including the site default cloud and anything new', () => {
  assert.equal(mirroredUrl({ ...sheet, cloud: 'eh7rsp8a' }, HOST, 'eh7rsp8a', false), null)
  assert.equal(mirroredUrl({ ...sheet, cloud: undefined }, HOST, 'eh7rsp8a', false), null)
  assert.equal(mirroredUrl({ ...sheet, cloud: 'someoneelse' }, HOST, 'eh7rsp8a', false), null)
  // a figure with no cloud of its own uses the site's default; if that default were a copied cloud it would be redirected
  assert.equal(mirroredUrl({ ...sheet, cloud: undefined }, HOST, 'e1khw0hs', false), `${HOST}/e1khw0hs/v1790261810/qp/ds/maths-2/quiz-2/2024-12-01/set-QDD2/sheet-1.png`)
})

test('a figure without a version or a format is never guessed at', () => {
  assert.equal(mirroredUrl({ ...sheet, version: undefined }, HOST, 'eh7rsp8a', false), null)
  assert.equal(mirroredUrl({ ...sheet, format: undefined }, HOST, 'eh7rsp8a', false), null)
})

test('when Cloudinary is resizing, only originals are served from the copy (the copy holds the file as uploaded)', () => {
  assert.equal(mirroredUrl(oldSite, HOST, 'eh7rsp8a', true), null)
  assert.notEqual(mirroredUrl(sheet, HOST, 'eh7rsp8a', true), null)
})

test('a figure read back into a canvas is loaded from the image host under its own address, so a cached copy without CORS is not reused', () => {
  const r2 = `${HOST}/f98fwprh/v1789400878/praxis/question_images/abc.png`
  assert.equal(corsImageUrl(r2, HOST), `${r2}?cors=1`)
  assert.equal(corsImageUrl(`${r2}?x=1`, HOST), `${r2}?x=1&cors=1`)
})

test('Cloudinary addresses (which always carry the CORS header) and the switch-off case are left alone', () => {
  const cld = 'https://res.cloudinary.com/e1khw0hs/image/upload/v1790261810/qp/ds/sheet-1.png'
  assert.equal(corsImageUrl(cld, HOST), cld)
  assert.equal(corsImageUrl(`${HOST}/e1khw0hs/v1/x.png`, ''), `${HOST}/e1khw0hs/v1/x.png`)
  // a host that merely starts with the same letters is not the image host
  assert.equal(corsImageUrl(`${HOST}.evil.example/x.png`, HOST), `${HOST}.evil.example/x.png`)
})
