import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Listening, type MusicReport, type Song } from './listening'

function setup() {
  let clock = 0
  const sent: { report: MusicReport; leaving: boolean }[] = []
  const listening = new Listening({
    now: () => clock,
    send: (report, leaving) => sent.push({ report, leaving }),
    page: () => '/practice/00000000-0000-4000-8000-000000000000?mode=learning',
  })
  const pass = (seconds: number) => {
    clock += seconds * 1000
  }
  return { listening, sent, pass }
}

const song = (video: string, more: Partial<Song> = {}): Song => ({
  video,
  title: `Song ${video}`,
  channel: 'A channel',
  source: 'station',
  station: 'lofi-study',
  query: null,
  ...more,
})

test('only the seconds a song actually sounds are counted', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa'))
  pass(60)
  listening.hold() // paused
  pass(300)
  listening.resume()
  pass(30)
  listening.hold() // buffering
  pass(5)
  listening.resume()
  pass(10)
  const report = listening.take()
  assert.equal(report?.plays.length, 1)
  assert.equal(report?.plays[0].seconds, 100)
  assert.equal(report?.plays[0].ago, 405)
  assert.equal(report?.plays[0].ended, null)
})

test('a play reported again keeps its key and only grows; once ended it is not reported again', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa'))
  pass(120)
  const first = listening.take()
  pass(60)
  listening.close('finished')
  const second = listening.take()
  assert.equal(first?.plays[0].key, second?.plays[0].key)
  assert.equal(first?.plays[0].seconds, 120)
  assert.equal(second?.plays[0].seconds, 180)
  assert.equal(second?.plays[0].ended, 'finished')
  pass(600)
  assert.equal(listening.take(), null)
})

test('a new song ends the one before it as finished; a skip is said when it is one', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa'))
  pass(200)
  listening.start(song('bbbbbbbbbbb'))
  pass(40)
  listening.close('skipped')
  listening.start(song('ccccccccccc'))
  pass(15)
  const plays = listening.take()?.plays ?? []
  assert.deepEqual(
    plays.map((play) => [play.video, play.seconds, play.ended]),
    [
      ['aaaaaaaaaaa', 200, 'finished'],
      ['bbbbbbbbbbb', 40, 'skipped'],
      ['ccccccccccc', 15, null],
    ],
  )
  assert.equal(new Set(plays.map((play) => play.key)).size, 3)
})

test('a song heard for less than 10 seconds is left out, unless it is still playing and grows past that', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa'))
  pass(4)
  listening.close('skipped')
  listening.start(song('bbbbbbbbbbb'))
  pass(5)
  assert.equal(listening.take(), null)
  pass(20)
  const plays = listening.take()?.plays ?? []
  assert.deepEqual(plays.map((play) => [play.video, play.seconds]), [['bbbbbbbbbbb', 25]])
})

test('a paused song with nothing new is not reported again; a playing one is', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa'))
  pass(30)
  listening.hold()
  assert.equal(listening.take()?.plays[0].seconds, 30)
  pass(300)
  assert.equal(listening.take(), null)
  listening.resume()
  pass(30)
  assert.equal(listening.take()?.plays[0].seconds, 60)
})

test('the title YouTube gives a moment later fills an empty one, and never replaces a known one', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa', { title: '', channel: '' }))
  listening.name('aaaaaaaaaaa', 'The real title', 'The channel')
  listening.name('aaaaaaaaaaa', 'Another title', 'Another channel')
  pass(20)
  const play = listening.take()?.plays[0]
  assert.equal(play?.title, 'The real title')
  assert.equal(play?.channel, 'The channel')
})

test('searches are kept once each, with how long ago they were typed, and sent with the plays', () => {
  const { listening, pass } = setup()
  listening.searched('  karan aujla ')
  listening.searched('karan aujla')
  pass(30)
  listening.searched('lofi')
  pass(10)
  const report = listening.take()
  assert.deepEqual(report?.searches, [
    { q: 'karan aujla', ago: 40 },
    { q: 'lofi', ago: 10 },
  ])
  assert.equal(report?.plays.length, 0)
  assert.equal(listening.take(), null)
})

test('report() sends only what is new, and a gap holds a report back without losing it', () => {
  const { listening, sent, pass } = setup()
  listening.report(false)
  assert.equal(sent.length, 0)
  listening.start(song('aaaaaaaaaaa'))
  pass(30)
  listening.report(true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].leaving, true)
  assert.equal(sent[0].report.page, '/practice/00000000-0000-4000-8000-000000000000?mode=learning')
  pass(20)
  listening.report(true, 60_000)
  assert.equal(sent.length, 1)
  pass(50)
  listening.report(true, 60_000)
  assert.equal(sent.length, 2)
  assert.equal(sent[1].report.plays[0].seconds, 100)
})

test('a report names the screen the song began on, not the page a link has already moved to', () => {
  let clock = 0
  let page = '/practice/11111111-1111-4111-8111-111111111111?mode=learning'
  const sent: MusicReport[] = []
  const listening = new Listening({ now: () => clock, send: (report) => sent.push(report), page: () => page })
  listening.start(song('aaaaaaaaaaa'))
  clock += 150_000
  // Leaving through a link: the address is the next page's before the player is taken down.
  page = '/pyq/maths-2/quiz-1/19-jul-2026'
  listening.close('left')
  listening.report(true)
  assert.equal(sent[0].page, '/practice/11111111-1111-4111-8111-111111111111?mode=learning')
  assert.equal(sent[0].plays[0].ended, 'left')

  // The next song, on another paper, names that one.
  page = '/practice/22222222-2222-4222-8222-222222222222'
  listening.start(song('bbbbbbbbbbb'))
  clock += 20_000
  page = '/'
  listening.report(true)
  assert.equal(sent[1].page, '/practice/22222222-2222-4222-8222-222222222222')

  // A search with no song yet names the screen it was typed on.
  const alone = new Listening({ now: () => clock, send: (report) => sent.push(report), page: () => page })
  page = '/mistakes/practice'
  alone.searched('lofi')
  page = '/dashboard'
  alone.report(true)
  assert.equal(sent[2].page, '/mistakes/practice')
})

test('long titles and searches are cut to size', () => {
  const { listening, pass } = setup()
  listening.start(song('aaaaaaaaaaa', { title: 'x'.repeat(500), channel: 'y'.repeat(500), source: 'search', station: null, query: 'q'.repeat(500) }))
  listening.searched('s'.repeat(500))
  pass(20)
  const report = listening.take()
  assert.equal(report?.plays[0].title.length, 200)
  assert.equal(report?.plays[0].channel.length, 120)
  assert.equal(report?.plays[0].query?.length, 120)
  assert.equal(report?.searches[0].q.length, 120)
})
