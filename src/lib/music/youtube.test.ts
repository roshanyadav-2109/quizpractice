import { test } from 'node:test'
import assert from 'node:assert/strict'
import { embedUrl, parseMusicLink } from './youtube'

test('the usual ways of pasting a video are understood', () => {
  const want = { kind: 'video', id: 'jfKfPfyJRdk' }
  assert.deepEqual(parseMusicLink('https://www.youtube.com/watch?v=jfKfPfyJRdk'), want)
  assert.deepEqual(parseMusicLink('https://youtu.be/jfKfPfyJRdk?si=abc'), want)
  assert.deepEqual(parseMusicLink('youtube.com/watch?v=jfKfPfyJRdk&t=30s'), want)
  assert.deepEqual(parseMusicLink('https://m.youtube.com/watch?v=jfKfPfyJRdk'), want)
  assert.deepEqual(parseMusicLink('https://music.youtube.com/watch?v=jfKfPfyJRdk'), want)
  assert.deepEqual(parseMusicLink('https://www.youtube.com/live/jfKfPfyJRdk'), want)
  assert.deepEqual(parseMusicLink('  https://www.youtube.com/embed/jfKfPfyJRdk  '), want)
})

test('a playlist, alone or with a video in it, is a playlist', () => {
  const list = 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI'
  assert.deepEqual(parseMusicLink(`https://www.youtube.com/playlist?list=${list}`), { kind: 'playlist', id: list })
  assert.deepEqual(parseMusicLink(`https://www.youtube.com/watch?v=jfKfPfyJRdk&list=${list}&index=3`), { kind: 'playlist', id: list })
  assert.deepEqual(parseMusicLink(`https://music.youtube.com/playlist?list=${list}`), { kind: 'playlist', id: list })
})

test('anything that is not a YouTube video or playlist is refused', () => {
  for (const text of [
    '',
    'hello',
    'https://example.com/watch?v=jfKfPfyJRdk',
    'https://youtube.com.evil.example/watch?v=jfKfPfyJRdk',
    'https://evil.example/https://youtube.com/watch?v=jfKfPfyJRdk',
    'javascript:alert(1)',
    'https://www.youtube.com/',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=jfKfPfyJRdk"onload="x',
    'https://www.youtube.com/playlist?list=a',
    'https://www.youtube.com/@somechannel',
    'x'.repeat(400),
  ]) {
    assert.equal(parseMusicLink(text), null, text.slice(0, 60))
  }
})

test('only a validated id ever reaches the player address', () => {
  assert.equal(
    embedUrl({ kind: 'video', id: 'jfKfPfyJRdk' }),
    'https://www.youtube-nocookie.com/embed/jfKfPfyJRdk?autoplay=1&rel=0&playsinline=1&modestbranding=1',
  )
  assert.equal(
    embedUrl({ kind: 'playlist', id: 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI' }),
    'https://www.youtube-nocookie.com/embed/videoseries?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI&autoplay=1&rel=0&playsinline=1&modestbranding=1',
  )
})
