import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { teacherPageGate } from '@/lib/supabase/server'
import { CLAIM_HOURS, EXPLANATION_MAX_BYTES, RECORDING_MAX_MS, RECORDING_WARN_MS, ROUTES, SKETCH_MAX_BYTES } from '@/lib/teach/contracts'
import { Breadcrumb } from '@/components/site/Page'
import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import type { Block } from '@/lib/blocks/schema'
import { ArrowsClockwise, Microphone, Monitor, PencilSimple, ShieldCheck, Timer } from '@/components/ui/icons'
import { Chapter, DoDont, Figure, Key, Label, Legend, Note, Shot, Steps } from '@/components/teach/help/parts'
import { STEP_ART } from '@/components/teach/help/steps-art'

export const metadata: Metadata = { title: 'How it works' }

const WARN_MINUTES = Math.round(RECORDING_WARN_MS / 60_000)
const MAX_MINUTES = Math.round(RECORDING_MAX_MS / 60_000)
const EXPLANATION_KB = Math.round(EXPLANATION_MAX_BYTES / 1000)
const SKETCH_KB = Math.round(SKETCH_MAX_BYTES / 1000)

const CHAPTERS = [
  { id: 'start', title: 'The big picture' },
  { id: 'pick', title: 'Pick a question' },
  { id: 'studio', title: 'Your studio' },
  { id: 'board', title: 'The board' },
  { id: 'record', title: 'Record a video' },
  { id: 'write', title: 'Write the explanation' },
  { id: 'send', title: 'Save and send' },
  { id: 'know', title: 'Good to know' },
  { id: 'tips', title: 'Recording well' },
  { id: 'trouble', title: 'If something goes wrong' },
] as const

/** What students see for a few small blocks, drawn by the site's own renderer. */
const EXAMPLE_TEXT: Block[] = [{ type: 'text', md: 'The loop adds **every** number, so the sum is $6 + 10 + 3 + 9 = 28$.' }]
const EXAMPLE_MATH: Block[] = [{ type: 'math', latex: '\\frac{n(n+1)}{2}' }]
const EXAMPLE_CODE: Block[] = [{ type: 'code', language: 'python', source: 'values = [3, 5, 2, 8]\nprint(sum(values))' }]

/**
 * The teachers' guide: how a question becomes a published explanation, in short plain sentences.
 * Every picture of a screen is a screenshot of the real desk or studio, on a real question
 * (public/art/teach-help, markers in src/components/teach/help/shots.ts): when a screen changes,
 * retake its screenshot and change the words here with it. The six steps at the top are
 * illustrations (src/components/teach/help/steps-art.tsx).
 */
export default async function TeachHelpPage() {
  await teacherPageGate(ROUTES.teachHelp)

  return (
    <>
      <Breadcrumb crumbs={[{ label: 'Dashboard', href: ROUTES.teachHome }, { label: 'How it works' }]} />
      <header className="border-b border-rule pb-5">
        <h1 className="text-[1.625rem] leading-tight font-medium tracking-[-0.01em] text-ink">How it works</h1>
        <p className="mt-1 max-w-3xl text-ui text-ink-muted">
          Everything you need to explain a question: how to pick one, use the board, record a video, write the solution and send it
          to students. Every picture of a screen is the real studio, on a real question.
        </p>
        <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-1.5">
          {CHAPTERS.map((chapter, index) => (
            <a
              key={chapter.id}
              href={`#${chapter.id}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-surface px-3 py-1 text-meta text-ink hover:border-desk hover:text-desk"
            >
              <span className="text-micro text-ink-faint tabular-nums">{index + 1}</span>
              {chapter.title}
            </a>
          ))}
        </nav>
      </header>

      {/* ----------------------------------------------------------------- 1. The big picture */}
      <Chapter id="start" n={1} title="The big picture" intro="Six steps take a question from the queue to every student who sees it.">
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          <BigStep n={1} title="Pick a question">
            Press <Label>Explain</Label> on a question in your queue.
          </BigStep>
          <BigStep n={2} title="Read it">
            The question and its correct answer are on the left of the studio.
          </BigStep>
          <BigStep n={3} title="Work it out on the board">
            Write and draw on the board, like a classroom whiteboard.
          </BigStep>
          <BigStep n={4} title="Record a video">
            Talk it through while you write. Upload it with one button.
          </BigStep>
          <BigStep n={5} title="Write the explanation">
            Add words, maths, code, tables and pages from your board.
          </BigStep>
          <BigStep n={6} title="Send it">
            Submit for review. Once approved, students see it on every copy of the question.
          </BigStep>
        </ol>
        <Note tone="tip" title="You can do steps 3 to 5 in any order">
          The video and the written explanation are separate: each is sent with its own button, in any order, and one never waits for the
          other. Both together help students the most.
        </Note>
      </Chapter>

      {/* ------------------------------------------------------------------ 2. Pick a question */}
      <Chapter id="pick" n={2} title="Pick a question" intro="Your dashboard and each subject's queue show what is left to explain.">
        <Figure picture={<Shot name="desk" alt="The teaching dashboard: papers done and left, the activity calendar, Up next and In progress." eager />} wide>
          <Legend
            items={[
              {
                title: 'Continue',
                body: (
                  <>
                    <Label>Continue</Label> opens the next question for you: first anything you started, then anything sent back to you, then a
                    new one nobody else is working on.
                  </>
                ),
              },
              {
                title: 'Up next',
                body: 'The next questions waiting in one of your subjects. The buttons above the list switch subject; See all opens its queue.',
              },
              {
                title: 'In progress',
                body: (
                  <>
                    Your drafts, and anything a reviewer sent back, with the reviewer&rsquo;s note. The red bar at the top (
                    <Label>1 needs changes</Label>) takes you there.
                  </>
                ),
              },
            ]}
          />
        </Figure>

        <Figure picture={<Shot name="queue" alt="A subject's queue: the Show list, the filters, and questions with their badges and Explain buttons." />} wide>
          <Legend
            items={[
              {
                title: 'Show',
                body: (
                  <>
                    Choose what to see: <Label>To do</Label> (not started), <Label>Needs video</Label>, <Label>Needs changes</Label> (sent back to
                    you), <Label>In review</Label>, <Label>Published</Label>, <Label>My work</Label> or <Label>All</Label>. Below it,{' '}
                    <Label>Filter</Label> narrows the list by exam, year, term or paper, and <Label>Most repeated</Label> puts first the
                    questions asked in the most papers.
                  </>
                ),
              },
              {
                title: 'In 5 papers',
                body: 'The same question was asked in 5 papers. One explanation covers all of them, so these are the best ones to do first.',
              },
              {
                title: 'Someone is on it',
                body: (
                  <>
                    <Label>Ravi Kumar is on it</Label>: another teacher is working on this question now. Pick another one. A question whose
                    options are in a different order in some papers shows <Label>Options shuffled</Label> here too.
                  </>
                ),
              },
              {
                title: 'The button',
                body: (
                  <>
                    <Label>Explain</Label> starts a new one. <Label>Continue</Label> opens your unfinished work, <Label>Fix</Label> opens one
                    sent back to you, and <Label>Open</Label> shows one that is done. Clicking anywhere on the row works too.
                  </>
                ),
              },
            ]}
          />
        </Figure>
        <Note title={`The question is held for you for ${CLAIM_HOURS} hours`}>
          When you start working (you type, draw on the board, or set up recording), the question is kept for you for {CLAIM_HOURS} hours, and
          the time starts again while you keep working. Other teachers see &ldquo;your name is on it&rdquo; and the <Label>Continue</Label>{' '}
          button skips it for them. It is only a sign: nobody is locked out. Just opening a question does not hold it.
        </Note>
      </Chapter>

      {/* ------------------------------------------------------------------------ 3. Your studio */}
      <Chapter id="studio" n={3} title="Your studio" intro="One question at a time, with the question on the left and your work on the right.">
        <Figure picture={<Shot name="studio" alt="The studio: the question with its answer on the left, the Write tab on the right." />} wide>
          <Legend
            items={[
              { title: 'Back, and where you are', body: 'The arrow takes you back. Beside it: the subject, the exam, the date, the set and the question number.' },
              {
                title: 'Save state, Hide question, Help',
                body: (
                  <>
                    <Label>Not started</Label> changes to <Label>Unsaved changes</Label> when your writing is not saved yet, then to{' '}
                    <Label>Draft</Label> or <Label>In review</Label>. <Label>Hide question</Label> gives the board more room. The{' '}
                    <strong className="font-medium text-ink">?</strong> opens this guide in a new tab.
                  </>
                ),
              },
              { title: 'The question and its answer', body: 'Exactly as students see it, with the correct answer marked for you.' },
              {
                title: 'Report answer key',
                body: 'If the marked answer is wrong, tell the admins here. See “Good to know” below.',
              },
              {
                title: 'Copies',
                body: (
                  <>
                    <Label>Also shows on 4 copies</Label>: your explanation will also appear on these papers. Below it you may see{' '}
                    <Label>Other explanations of this question</Label> from other teachers.
                  </>
                ),
              },
              {
                title: 'Two tabs',
                body: (
                  <>
                    <Label>Write</Label> is for the video link and the written explanation. <Label>Board &amp; record</Label> is the whiteboard
                    and the recorder.
                  </>
                ),
              },
            ]}
          />
        </Figure>
        <Note tone="careful" title="Use a wide screen">
          The studio needs a screen at least 768 pixels wide: a laptop, a desktop, or an iPad turned sideways. On a phone it shows
          &ldquo;The studio needs a wider screen&rdquo;.
        </Note>
      </Chapter>

      {/* ------------------------------------------------------------------------- 4. The board */}
      <Chapter id="board" n={4} title="The board" intro="Open the Board & record tab. It works like a classroom whiteboard, with pages.">
        <Figure picture={<Shot name="toolbar" alt="The board's toolbar: tools, shapes, colours, sizes, paper, undo and redo." />} wide>
          <Legend
            items={[
              {
                title: 'Pen, Highlighter, Eraser, Laser pointer',
                body: (
                  <>
                    The <strong className="font-medium text-ink">pen</strong> writes. The <strong className="font-medium text-ink">highlighter</strong>{' '}
                    draws a see-through colour over things. The <strong className="font-medium text-ink">eraser</strong> rubs out a whole line when it
                    touches it. The <strong className="font-medium text-ink">laser pointer</strong> draws a red line that fades away: use it to point
                    while you talk. It shows in the video but is never kept.
                  </>
                ),
              },
              {
                title: 'Shapes',
                body: 'Line, Arrow, Rectangle or Ellipse. Press the small arrow beside the button to choose. Hold Shift for straight lines, squares and circles.',
              },
              { title: 'Colours', body: 'Six colours: black, blue, red, green, orange and purple for the pen and shapes. The highlighter has its own six: yellow, green, pink, blue, orange and purple. Keys 1 to 6 pick them.' },
              { title: 'Sizes', body: 'Fine, Medium or Bold. With the eraser, these change how big the eraser is.' },
              { title: 'Paper', body: 'Plain page, Squared page or Dotted page, for each page.' },
              {
                title: 'Undo, Redo, Clear page',
                body: 'Undo takes back your last line. Redo puts it back. Clear page wipes the page, and Undo can bring it all back.',
              },
            ]}
          />
        </Figure>

        <Figure picture={<Shot name="board" alt="The board with the question card on it, circled and highlighted, arrows and handwriting beside it, and the laser pointer." />} wide>
          <Legend
            items={[
              {
                title: 'The question on the board',
                body: 'Drag the pin (top right of the card) to move it, drag its bottom corner to make it bigger or smaller, or press the cross to take it off. These handles never show in the video.',
              },
              { title: 'Your writing', body: 'Write on the card, round it, anywhere. Here: coins=[] circled, an arrow to a note, a highlight, and the answer. The eraser never rubs out the card itself.' },
              { title: 'The laser pointer', body: 'Point at a line while you explain it. It fades by itself.' },
              {
                title: 'Pages',
                body: (
                  <>
                    Out of room? <Label>New page</Label> (the page with a plus, bottom right) adds a fresh page after this one, up to 50. The
                    arrows and the little pictures move between pages. <Label>Delete this page</Label> (the bin) asks first, and cannot be undone.
                  </>
                ),
              },
              {
                title: 'Question on board, Pin a question figure',
                body: (
                  <>
                    <Label>Question on board</Label> puts the question card on this page. <Label>Pin a question figure</Label> puts one of the
                    question&rsquo;s pictures on the board, so you can draw on it. A page holds up to 4.
                  </>
                ),
              },
              {
                title: 'Add this page, Full screen',
                body: (
                  <>
                    <Label>Add this page to the written explanation</Label> copies this page into your written explanation as notes (see chapter
                    6). <Label>Full screen</Label> gives the board the whole screen; press Esc to leave.
                  </>
                ),
              },
            ]}
          />
        </Figure>

        <div className="grid gap-4 lg:grid-cols-2">
          <Figure picture={<Shot name="card-menu" alt="The Question on board menu: the question as students see it, or with the answer marked." fit />} caption="Question on board: choose a version." />
          <Figure picture={<Shot name="shape-menu" alt="The shape menu: Line, Arrow, Rectangle and Ellipse." fit />} caption="The shape menu. Shift keeps a line straight and a box square." />
        </div>

        <Steps
          items={[
            <>
              Press <Label>Question on board</Label> and choose <Label>The question, as students see it</Label> (or <Label>With the answer marked</Label>).
            </>,
            'Drag it to where you want it. Make it bigger if the writing is small.',
            'Pick the pen and a colour. Underline, circle and write the working round it.',
            <>
              Need more room? Press <Label>New page</Label>, or <Key>N</Key> on the keyboard.
            </>,
          ]}
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <Note tone="tip" title="Pen or Apple Pencil works best">
            The board feels how hard you press. Once a pen has touched the board, your hand and fingers stop drawing, so you can rest your palm.
            To draw with a finger again, turn on <Label>Draw with finger</Label> in the toolbar. The pen&rsquo;s eraser end rubs out too.
          </Note>
          <Note tone="careful" title="Your board stays in this browser">
            The board saves itself in this browser on this computer, and comes back when you open the question again. It is not on other
            computers or other browsers. After a reload, Undo starts fresh.
          </Note>
        </div>

        <Shortcuts />
      </Chapter>

      {/* ---------------------------------------------------------------------- 5. Record a video */}
      <Chapter id="record" n={5} title="Record a video" intro="Talk through the question while you write on the board. The studio records it for you.">
        <Figure picture={<Shot name="rec-setup" alt="The recorder above the board, with the Set up recording button." />} wide>
          <Legend
            items={[
              {
                title: 'Set up recording',
                body: (
                  <>
                    Above the board, press <Label>Set up recording</Label>. The browser asks to use your microphone: press <Label>Allow</Label>.
                    If you pressed Block by mistake, see &ldquo;If something goes wrong&rdquo;.
                  </>
                ),
              },
            ]}
          />
        </Figure>

        <Figure picture={<Shot name="rec-ready" alt="The recorder, ready: microphone, level bar, Mute, Webcam, Show answer on video, Question card and Record." />} wide>
          <Legend
            items={[
              {
                title: 'Microphone and level',
                body: 'Pick your microphone. Speak: the green bar should move. If it does not move, the video will be silent. Mute stops sound for a moment.',
              },
              {
                title: 'What else is in the video',
                body: (
                  <>
                    <Label>Webcam</Label> adds a round picture of you in the corner (off unless you turn it on). <Label>Show answer on video</Label>{' '}
                    marks the answer on the question card in the video. <Label>Question card</Label> shows or hides the card; press <Key>Q</Key>{' '}
                    to fold it away and back while recording.
                  </>
                ),
              },
              { title: 'Record', body: 'Press the red Record button. A countdown of 3, 2, 1 gives you time to get ready.' },
            ]}
          />
        </Figure>

        <div className="grid gap-4 2xl:grid-cols-2">
          <Figure picture={<Shot name="rec-countdown" alt="The recorder counting down: Starting in 3, with Cancel." />} caption="The countdown. Cancel stops it before anything is recorded." />
          <Figure picture={<Shot name="rec-live" alt="The recorder while recording: REC 0:04, Pause and Stop." />} caption="While recording: the time, Pause and Stop." />
        </div>

        <Steps
          items={[
            <>
              Explain out loud while you write on the board, as in a class. Use the laser pointer to point.
            </>,
            <>
              Need a break? Press <Label>Pause</Label>, then <Label>Resume</Label>. The pause is not in the video.
            </>,
            <>
              When you are done, press <Label>Stop</Label>.
            </>,
          ]}
        />

        <Figure picture={<Shot name="video-frame" alt="A frame of the recorded video: the question card, the writing on the board, and the webcam circle." />} wide>
          <Legend
            items={[
              { title: 'The question card', body: 'As it sits on your board, with your writing over it.' },
              { title: 'The board', body: 'Everything you write and draw, and the laser pointer.' },
              { title: 'Your webcam', body: 'Only if you turned Webcam on.' },
            ]}
          />
          <p className="mt-3 text-meta leading-relaxed text-ink-muted">And your voice, from the microphone you picked.</p>
        </Figure>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
          <Figure picture={<Shot name="onair" alt="The small preview in the corner of the screen while recording, showing the video as it is being made." fit />} />
          <div className="flex flex-col gap-4">
            <Note tone="info" title="The preview shows exactly what is recorded">
              While you record, a small preview sits in the corner of the screen. What it shows is what goes in the video. Its buttons zoom
              and scroll the question card in the video, and <Label>Move</Label> puts the preview in another corner.
            </Note>
            <Note tone="info" title="Nothing else is recorded">
              Never the rest of your screen, your other tabs, or your notifications. Only the board, the card, your webcam and your voice.
            </Note>
            <Note tone="careful" title={`A take can be up to ${MAX_MINUTES} minutes`}>
              At {WARN_MINUTES} minutes the studio warns you, and at {MAX_MINUTES} minutes it stops by itself. 3 to 8 minutes is best. A long
              question? Record it as two videos.
            </Note>
          </div>
        </div>

        <Figure picture={<Shot name="review" alt="Review your take: the recorded video, with Re-record and Download." />} wide>
          <Legend
            items={[
              {
                title: 'Re-record',
                body: 'Watch your take first. Not happy? Re-record throws this take away (it asks first) so you can record again.',
              },
              { title: 'Download', body: 'Keeps a copy of the video file on your computer, if you want one. The file is named after the question.' },
            ]}
          />
        </Figure>

        <Figure picture={<Shot name="upload" alt="Upload to YouTube: title, description, visibility, the terms box and the Upload to YouTube button." />} wide>
          <Legend
            items={[
              { title: 'Title and description', body: 'Both are filled in for you, with a link to the paper. You can change them (the title up to 100 letters).' },
              {
                title: 'Visibility: keep Unlisted',
                body: 'Unlisted plays on Quiz Space but is not listed on the YouTube channel. Do not choose Private: students cannot watch a private video.',
              },
              { title: 'Tick the box', body: 'Agree to YouTube’s terms. The upload button works only after this.' },
              {
                title: 'Upload to YouTube',
                body: (
                  <>
                    Press it and keep the tab open. A bar shows how far it has got. When it says <Label>Uploaded to YouTube</Label>, the video is
                    attached to your explanation.
                  </>
                ),
              },
            ]}
          />
        </Figure>
        <div className="grid gap-4 lg:grid-cols-2">
          <Note tone="tip" title="The internet dropped? Nothing is lost">
            Your take is kept safe in this browser while you record. If the upload stops, press <Label>Carry on uploading</Label>. If you close
            the tab, the studio offers the take back next time: <Label>Review it</Label>. A take is kept for 7 days from when you recorded it.
          </Note>
          <Note tone="careful" title="Uploading is not sending">
            The video is now saved, but students see it only after you send it: <Label>Submit video for review</Label> in the Video box on
            the <Label>Write</Label> tab (chapter 7).
          </Note>
        </div>

        <Figure picture={<Shot name="link" alt="The Video box on the Write tab, with a YouTube link pasted and the Attach video button." />} wide>
          <Legend
            items={[
              {
                title: 'Already have a video on the channel?',
                body: (
                  <>
                    In the <Label>Write</Label> tab, paste its YouTube link in <Label>Video</Label>. It must be on the Unknown IITians channel, and
                    not Private.
                  </>
                ),
              },
              {
                title: 'Attach video',
                body: 'Press it to attach the video. Later, paste a new link and press Replace video, or press Remove. Removing does not delete the video from YouTube.',
              },
            ]}
          />
        </Figure>
      </Chapter>

      {/* ----------------------------------------------------------------- 6. Write the explanation */}
      <Chapter id="write" n={6} title="Write the explanation" intro="In the Write tab, build the explanation from blocks: words, maths, code, tables and board pages.">
        <Figure picture={<Shot name="editor" alt="The written explanation being built: a text block, a board drawing block and a code block, with the buttons that add blocks." />} wide>
          <Legend
            items={[
              {
                title: 'The size meter',
                body: `An explanation can be up to ${EXPLANATION_KB} kB. Board pages take the most room. The bar turns orange near the limit.`,
              },
              { title: 'A block', body: 'Each block has its own box. The arrows move it up or down; the bin deletes it.' },
              { title: 'Add a block', body: 'Text, Equation, Code, Table or Board page. Each one is added at the end.' },
            ]}
          />
        </Figure>

        <Figure picture={<Shot name="editor-preview" alt="How students see it: the explanation as students will read it, then Save draft and Submit for review." />}>
          <Legend
            items={[
              { title: 'How students see it', body: 'The explanation exactly as students will see it, as you type: the words, your board page with the question card under it, and the code.' },
              {
                title: 'Save draft, Submit for review',
                body: 'Your writing does not save by itself. Press Save draft often. Chapter 7 explains sending.',
              },
            ]}
          />
        </Figure>

        <div className="grid gap-4 lg:grid-cols-3">
          <BlockExample title="Text" type={<>Type: The loop adds **every** number, so the sum is $6 + 10 + 3 + 9 = 28$.</>} blocks={EXAMPLE_TEXT}>
            Put maths between dollar signs: <code className="font-mono">$x^2$</code>. Use <code className="font-mono">**bold**</code>,{' '}
            <code className="font-mono">*italic*</code> and <code className="font-mono">`code`</code>.
          </BlockExample>
          <BlockExample title="Equation" type={<>Type: \frac{'{n(n+1)}{2}'}</>} blocks={EXAMPLE_MATH}>
            A big equation on its own line, written in LaTeX. Without the dollar signs.
          </BlockExample>
          <BlockExample title="Code" type="Pick a language, then type the code." blocks={EXAMPLE_CODE}>
            Python, Java, C, C++, JavaScript, TypeScript, SQL, Bash, R or plain text. Tab adds 4 spaces.
          </BlockExample>
        </div>
        <Note title="Table">
          <Label>Table</Label> starts with 2 columns and 1 row. Use <Label>Add row</Label> and <Label>Add column</Label>. Table cells are plain
          text: no maths or bold inside a table.
        </Note>

        <Figure picture={<Shot name="board-page-dialog" alt="Add a board page to the explanation: the page, what the drawing shows, a caption, and Add to explanation." fit />}>
          <Legend
            items={[
              {
                title: 'Which page',
                body: (
                  <>
                    Press <Label>Board page</Label> (or <Label>Add this page to the written explanation</Label> above the board). Pick one page,
                    or <Label>All pages</Label>.
                  </>
                ),
              },
              {
                title: 'What the drawing shows',
                body: 'A sentence or two about the drawing, read aloud to students who cannot see it. It is filled in for you; make it say what you drew, as here.',
              },
              { title: 'Caption', body: 'A line under the drawing, if you want one.' },
              {
                title: 'Add to explanation',
                body: 'The page is added as notes, at the end. It stays sharp at any size. The question card is drawn under your writing, just as on the board.',
              },
            ]}
          />
        </Figure>
        <div className="grid gap-4 lg:grid-cols-2">
          <Note tone="tip" title="Board pages come along with a video">
            When the video of a recording is attached, the board pages you recorded are saved with the video by themselves, so students get
            your notes under it. They go into your written explanation only if you add them there.
          </Note>
          <Note tone="careful" title="Very full pages">
            One board page can be up to {SKETCH_KB} kB and 1,500 lines. A very full page is simplified slightly. If it is still too big, split
            the work over two pages.
          </Note>
        </div>
      </Chapter>

      {/* ------------------------------------------------------------------------ 7. Save and send */}
      <Chapter id="send" n={7} title="Save and send" intro="Save while you work. Send it when it is ready; a reviewer checks it before students see it.">
        <div className="flex flex-col gap-3 text-ui leading-relaxed text-ink">
          <p>
            <Label>Save draft</Label> keeps your work. Students cannot see a draft. The admins and the other teachers of the subject can (under
            &ldquo;Other explanations&rdquo;).
          </p>
          <p>
            <Label>Submit for review</Label> sends it to a reviewer. The reviewer either publishes it or sends it back with a note. Some trusted
            teachers see <Label>Publish</Label> instead: it goes live straight away.
          </p>
          <p>
            The video is sent on its own, from the Video box: <Label>Submit video for review</Label> (or <Label>Publish video</Label>). The box
            shows where the video stands. It does not matter whether a written explanation is there, or ready.
          </p>
        </div>
        <Figure picture={<Shot name="sent-back" alt="A sent-back explanation: the Rejected label and the reviewer's note above the blocks." />}>
          <Note tone="careful" title="Sent back to you">
            You see <Label>Needs changes</Label> on your dashboard. Press <Label>Fix</Label>: the studio opens with the reviewer&rsquo;s note at
            the top of your explanation. Change what it asks, then submit again.
          </Note>
        </Figure>
        <Figure picture={<Shot name="copies" alt="Also shows on 4 copies: the papers this explanation will also appear on." fit />}>
          <Note title="Students see it everywhere at once">
            When it is published it appears on every paper that has the same question with the same answer. The studio lists the other papers
            under the question (<Label>Also shows on 4 copies</Label>), and when you publish it counts them all, this one included:{' '}
            <Label>Published. It shows on 5 copies of the question.</Label>
          </Note>
        </Figure>
        <Note tone="careful" title="Changing a published explanation">
          If you change a published written explanation, press <Label>Submit changes for review</Label>. A new video in place of a published
          one goes back to review by itself. Until a reviewer approves the change, students do not see it.
        </Note>
      </Chapter>

      {/* --------------------------------------------------------------------------- 8. Good to know */}
      <Chapter id="know" n={8} title="Good to know" intro="A few things that make a big difference.">
        <Figure picture={<Shot name="shuffled" alt="The notice that options are shuffled on some copies of the question." fit />}>
          <Note tone="careful" title="Name an option by what it says">
            The same question can list its options in a different order in another paper. So never say or write &ldquo;option B&rdquo;: say
            &ldquo;the option 42&rdquo; or &ldquo;the option that uses a stack&rdquo;. The studio shows this notice when it is the case, and the
            card in the video leaves the letters out.
          </Note>
        </Figure>
        <Figure picture={<Shot name="report" alt="The answer key report form: a box to say what is wrong, and Send report." fit />}>
          <p className="mb-3 text-meta leading-relaxed text-ink-muted">
            Think the marked answer is wrong? Press <Label>Report answer key</Label>, under the question on the left.
          </p>
          <Legend
            items={[
              {
                title: 'Say what is right, and why',
                body: 'Name the right option by what it says, not its letter. At least 10 letters.',
              },
              { title: 'Send report', body: 'The admins check it against the official paper.' },
            ]}
          />
        </Figure>
        <Figure picture={<Shot name="reported" alt="The answer key is reported as wrong: submitting waits until an admin resolves it." fit />}>
          <Note tone="info" title="Until an admin checks it">
            You can still Save draft, but Submit waits until an admin has checked the answer. This is so students never get a wrong answer.
          </Note>
        </Figure>
        <div className="grid gap-4 lg:grid-cols-2">
          <Note title="Leaving the page">
            If you have unsaved writing, or a take is recording, the studio asks before you leave. Your board and your takes are kept in this
            browser; your writing is kept only when you press Save draft.
          </Note>
          <Note title="Someone else&rsquo;s explanation is published">
            Only one written explanation can be live for a question. If one is already published, the studio tells you and you cannot write a
            second one. The video is not affected: you can always record or attach one and submit it. Ask an admin if the written one needs
            changing.
          </Note>
        </div>
      </Chapter>

      {/* --------------------------------------------------------------------------- 9. Recording well */}
      <Chapter id="tips" n={9} title="Recording well" intro="Small things that make your videos easy to follow.">
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Tip icon={<Microphone size={20} aria-hidden="true" />} title="A quiet room, a good mic">
            A headset or a USB mic sounds much better than a laptop&rsquo;s own. Check that the level bar moves before you press Record.
          </Tip>
          <Tip icon={<PencilSimple size={20} aria-hidden="true" />} title="A pen, not a mouse">
            A pen tablet, or an iPad with Apple Pencil, writes neatly. A mouse makes shaky writing.
          </Tip>
          <Tip icon={<Monitor size={20} aria-hidden="true" />} title="A wide screen">
            A laptop, a desktop, or a tablet turned sideways. Use Full screen to get the most board.
          </Tip>
          <Tip icon={<ShieldCheck size={20} aria-hidden="true" />} title="Close what you don't need">
            Only the board, the question card, your webcam (if on) and your voice are recorded. Still, a quiet desk helps you focus.
          </Tip>
          <Tip icon={<Timer size={20} aria-hidden="true" />} title="Short and complete">
            3 to 8 minutes is best. Say what the question asks, work it out step by step, and end with the answer.
          </Tip>
          <Tip icon={<ArrowsClockwise size={20} aria-hidden="true" />} title="Watch it before you upload">
            Check the sound and that every step is clear. Re-record if something went wrong; it only takes a minute.
          </Tip>
        </ul>
        <DoDont
          dos={[
            'Read the question out first, then solve it.',
            'Write big and clear; use the colours to show what goes with what.',
            'Name options by what they say.',
            'Say the final answer clearly at the end.',
          ]}
          donts={[
            'Say “option B” or “the second one”.',
            'Choose Private on YouTube.',
            'Leave a take for more than 7 days without uploading it.',
            'Forget to press Save draft after writing.',
          ]}
        />
      </Chapter>

      {/* --------------------------------------------------------------------- 10. If something goes wrong */}
      <Chapter id="trouble" n={10} title="If something goes wrong" intro="The usual problems, and what to do.">
        <dl className="grid gap-3 lg:grid-cols-2">
          <Trouble q="The browser says it is not allowed to use the microphone">
            Press the icon at the left of the address bar, allow the microphone for this site, then press <Label>Set up recording</Label> again.
          </Trouble>
          <Trouble q="The level bar does not move">
            Pick another microphone in the list, check it is not muted, and that no other app (Zoom, Meet) is using it.
          </Trouble>
          <Trouble q="The microphone was unplugged while recording">
            The take pauses by itself. Plug it back in or pick another microphone, then press <Label>Resume</Label>.
          </Trouble>
          <Trouble q="The upload stopped">
            Check your internet, then press <Label>Carry on uploading</Label>. It carries on from where it stopped.
          </Trouble>
          <Trouble q="I closed the tab during a take">
            Open the question again. The studio says a take is kept in this browser: press <Label>Review it</Label>.
          </Trouble>
          <Trouble q="It says “Write the explanation before submitting”">
            Add at least one block before you press Submit. A video does not need one: it is sent from the Video box.
          </Trouble>
          <Trouble q="Submit is greyed out">
            Either nothing has changed since you last sent it, or the answer key is reported and waiting for an admin. Save draft still works.
          </Trouble>
          <Trouble q="“This explanation was just saved somewhere else”">
            You have the question open in another tab. Close the extra tab, reload the page, and try again.
          </Trouble>
          <Trouble q="My board is empty on another computer">
            The board is kept only in the browser you drew it in. Add its pages to the written explanation to keep them anywhere.
          </Trouble>
          <Trouble q="“The studio needs a wider screen”">
            Use a laptop or desktop, or turn your iPad sideways.
          </Trouble>
        </dl>
      </Chapter>
    </>
  )
}

/* -------------------------------------------------------------------------------- pieces */

function BigStep({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  const Picture = STEP_ART[n - 1]
  return (
    <li className="flex flex-col overflow-hidden rounded-[12px] border border-rule bg-surface">
      <div aria-hidden="true" className="h-32 border-b border-rule bg-desk-soft/60 px-4 py-2">
        <Picture />
      </div>
      <div className="p-4">
        <p className="flex items-center gap-2 text-ui text-ink">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-desk text-micro font-medium text-on-solid tabular-nums">{n}</span>
          {title}
        </p>
        <p className="mt-1.5 text-meta leading-relaxed text-ink-muted">{children}</p>
      </div>
    </li>
  )
}

/** One block type: what to type, and what students see (drawn by the site's own renderer). */
function BlockExample({ title, type, blocks, children }: { title: string; type: ReactNode; blocks: Block[]; children: ReactNode }) {
  return (
    <div className="flex flex-col rounded-[12px] border border-rule bg-surface p-4">
      <p className="text-ui font-medium text-ink">{title}</p>
      <p className="mt-1 text-meta leading-relaxed text-ink-muted">{children}</p>
      <p className="mt-3 rounded-[8px] bg-surface-2 px-3 py-2 font-mono text-[12px] break-words text-ink">{type}</p>
      <p className="mt-3 text-micro font-medium tracking-wide text-ink-faint uppercase">Students see</p>
      <div className="paper mt-1 rounded-[8px] border border-rule px-3 py-1 text-ink">
        <BlockRenderer blocks={blocks} context="solution" />
      </div>
    </div>
  )
}

function Tip({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="rounded-[12px] border border-rule bg-surface p-4">
      <span className="flex items-center gap-2.5 text-ui text-ink">
        <span className="text-desk">{icon}</span>
        {title}
      </span>
      <p className="mt-1.5 text-meta leading-relaxed text-ink-muted">{children}</p>
    </li>
  )
}

function Trouble({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div className="rounded-[12px] border border-rule bg-surface p-4">
      <dt className="text-ui font-medium text-ink">{q}</dt>
      <dd className="mt-1 text-meta leading-relaxed text-ink-muted">{children}</dd>
    </div>
  )
}

/** The board's keyboard shortcuts. */
function Shortcuts() {
  const rows: [ReactNode, string][] = [
    [<Key key="p">P</Key>, 'Pen'],
    [<Key key="h">H</Key>, 'Highlighter'],
    [<Key key="e">E</Key>, 'Eraser'],
    [<Key key="l">L</Key>, 'Laser pointer'],
    [<Key key="s">S</Key>, 'Next shape (hold Shift to keep it straight)'],
    [
      <>
        <Key>1</Key> – <Key>6</Key>
      </>,
      'Colours',
    ],
    [
      <>
        <Key>[</Key> <Key>]</Key>
      </>,
      'Smaller, bigger',
    ],
    [<Key key="n">N</Key>, 'New page'],
    [
      <>
        <Key>Page Up</Key> <Key>Page Down</Key>
      </>,
      'Previous page, next page',
    ],
    [
      <>
        <Key>Ctrl</Key> + <Key>Z</Key>
      </>,
      'Undo (Ctrl + Shift + Z to redo; Cmd on a Mac)',
    ],
    [<Key key="q">Q</Key>, 'Fold the question card away and back, while recording'],
    [<Key key="esc">Esc</Key>, 'Cancel the line you are drawing; leave full screen'],
  ]
  return (
    <div className="rounded-[12px] border border-rule bg-surface p-4">
      <p className="text-ui font-medium text-ink">Keyboard shortcuts</p>
      <p className="mt-0.5 text-meta text-ink-muted">They work while the board is on screen and you are not typing in a box.</p>
      <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(([keys, what], index) => (
          <div key={index} className="flex items-center gap-3">
            <dt className="flex min-w-[7.5rem] items-center gap-1 text-meta text-ink-faint">{keys}</dt>
            <dd className="text-meta text-ink">{what}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
