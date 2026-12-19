'use client'

/* Ported from the OPPE practice site's editor: a textarea over a highlighted layer. */

import * as React from 'react'
import { useLayoutEffect, useMemo, useRef } from 'react'

const INDENT = '    ' // 4 spaces

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/* Deliberately quiet: four muted colours, everything else stays ink. Enough to
 * tell structure from content at a glance without the editor turning into a
 * rainbow. */
// The colours are theme tokens (globals.css), so the editor follows light and dark.
const COMMENT = 'var(--code-comment)' // grey — comments recede
const KEYWORD = 'var(--code-keyword)' // green — def, return, if, for …
const BUILTIN = 'var(--code-builtin)' // the site blue — print, len, range …
const STRING = 'var(--code-string)' // muted amber — literals

const KEYWORDS = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
  'True',
  'False',
  'None',
])

const BUILTINS = new Set([
  'abs',
  'all',
  'any',
  'bool',
  'chr',
  'dict',
  'divmod',
  'enumerate',
  'filter',
  'float',
  'format',
  'frozenset',
  'input',
  'int',
  'isinstance',
  'len',
  'list',
  'map',
  'max',
  'min',
  'ord',
  'print',
  'range',
  'reversed',
  'round',
  'set',
  'sorted',
  'str',
  'sum',
  'tuple',
  'type',
  'zip',
])

/* Strings (triple-quoted first, so docstrings win), then comments, then words.
 * A half-typed string matches none of the string alternatives and falls through
 * to the single-character branch, so typing never garbles the line. */
const PY_TOKEN = /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|[A-Za-z_]\w*|[\s\S]/g

function paint(text: string, color: string | null): string {
  const safe = escapeHtml(text)
  return color ? `<span style="color:${color}">${safe}</span>` : safe
}

function highlightPython(code: string): string {
  let out = ''
  let m: RegExpExecArray | null
  PY_TOKEN.lastIndex = 0
  while ((m = PY_TOKEN.exec(code))) {
    const t = m[0]
    const head = t[0]
    let color: string | null = null
    if (head === '#') color = COMMENT
    else if (head === '"' || head === "'") color = STRING
    else if (/[A-Za-z_]/.test(head)) {
      if (KEYWORDS.has(t)) color = KEYWORD
      else if (BUILTINS.has(t)) color = BUILTIN
    }
    out += paint(t, color)
  }
  return out
}

/** SQL gets the same restraint: keywords green, strings amber, -- comments grey. */
const SQL_KEYWORDS = new Set(
  (
    'select from where group by order having join left right inner outer on as ' +
    'and or not in is null distinct limit offset insert into values update set ' +
    'delete create table primary key foreign references count sum avg min max ' +
    'case when then else end union all asc desc between like exists'
  ).split(' '),
)

const SQL_TOKEN = /--[^\n]*|'(?:''|[^'\n])*'|"(?:[^"\n])*"|[A-Za-z_]\w*|[\s\S]/g

function highlightSql(code: string): string {
  let out = ''
  let m: RegExpExecArray | null
  SQL_TOKEN.lastIndex = 0
  while ((m = SQL_TOKEN.exec(code))) {
    const t = m[0]
    const head = t[0]
    let color: string | null = null
    if (t.startsWith('--')) color = COMMENT
    else if (head === "'" || head === '"') color = STRING
    else if (/[A-Za-z_]/.test(head) && SQL_KEYWORDS.has(t.toLowerCase())) color = KEYWORD
    out += paint(t, color)
  }
  return out
}

/** C and Java share a shape: // and block comments, "strings" and 'c'haracters, #include lines. */
const C_KEYWORDS = new Set(
  (
    'auto break case char const continue default do double else enum extern float for goto if inline int long ' +
    'register return short signed sizeof static struct switch typedef union unsigned void volatile while bool ' +
    'abstract boolean byte catch class extends final finally implements import instanceof interface native new ' +
    'package private protected public super synchronized this throw throws transient try var record true false null NULL'
  ).split(' '),
)
const C_BUILTINS = new Set(
  'printf scanf puts gets fgets fopen fclose fprintf fscanf malloc calloc realloc free strlen strcpy strcmp strcat memset main String System Scanner Math Integer ArrayList HashMap List Map'.split(' '),
)
const C_TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|^[ \t]*#[^\n]*|[A-Za-z_]\w*|[\s\S]/gm

function highlightC(code: string): string {
  let out = ''
  let m: RegExpExecArray | null
  C_TOKEN.lastIndex = 0
  while ((m = C_TOKEN.exec(code))) {
    const t = m[0]
    const head = t.trimStart()[0] ?? ''
    let color: string | null = null
    if (t.startsWith('//') || t.startsWith('/*')) color = COMMENT
    else if (head === '#') color = KEYWORD
    else if (head === '"' || head === "'") color = STRING
    else if (/[A-Za-z_]/.test(head)) {
      if (C_KEYWORDS.has(t)) color = KEYWORD
      else if (C_BUILTINS.has(t)) color = BUILTIN
    }
    out += paint(t, color)
  }
  return out
}

/** Bash: # comments (not $# or ${#x}), quoted strings, $variables, and the shell's own words. */
const SH_KEYWORDS = new Set('if then else elif fi for while until do done case esac in function select return break continue local export readonly declare'.split(' '))
const SH_BUILTINS = new Set('echo printf read cd test exit shift set unset source eval let awk sed grep cut sort uniq tr wc head tail cat find xargs'.split(' '))
const SH_TOKEN = /(?<![$\w{])#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\$\{[^}\n]*\}|\$[A-Za-z_]\w*|\$[0-9#?@*$!]|[A-Za-z_]\w*|[\s\S]/g

function highlightShell(code: string): string {
  let out = ''
  let m: RegExpExecArray | null
  SH_TOKEN.lastIndex = 0
  while ((m = SH_TOKEN.exec(code))) {
    const t = m[0]
    const head = t[0]
    let color: string | null = null
    if (head === '#') color = COMMENT
    else if (head === '"' || head === "'") color = STRING
    else if (head === '$') color = BUILTIN
    else if (/[A-Za-z_]/.test(head)) {
      if (SH_KEYWORDS.has(t)) color = KEYWORD
      else if (SH_BUILTINS.has(t)) color = BUILTIN
    }
    out += paint(t, color)
  }
  return out
}

export type EditorLanguage = 'python' | 'sql' | 'c-like' | 'shell'

function highlight(code: string, language: EditorLanguage): string {
  const body =
    language === 'sql' ? highlightSql(code) : language === 'c-like' ? highlightC(code) : language === 'shell' ? highlightShell(code) : highlightPython(code)
  // Trailing newline keeps the last line's height in sync with the textarea.
  return body + '\n'
}

const boxClass = 'px-4 py-3 font-mono [line-height:inherit] [tab-size:4]'

/**
 * Monospace code editor built on a textarea, with real editor behaviour:
 *  - Enter carries the current line's indentation, and adds one level after a
 *    line ending in `:` `(` `[` `{` (so Python blocks indent automatically).
 *  - Tab / Shift+Tab indent / dedent the cursor line or the whole selection.
 *  - Backspace inside leading whitespace deletes a full indent level.
 *  - Brackets and quotes close themselves, are typed over, and wrap a selection; Enter between brackets opens a block.
 *  - Ctrl+/ comments, Ctrl+] and Ctrl+[ indent, Alt+Up/Down move lines, Alt+Shift+Up/Down duplicate them,
 *    Ctrl+Shift+K deletes them, Home goes to the first letter; Ctrl+Z, Ctrl+Y and Ctrl+A are the browser's own.
 *  - Copy, cut, paste and drag-and-drop are off: the code is typed here.
 * A highlighted layer sits behind a transparent textarea for syntax colour.
 */
export function CodeEditor({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
  minRows = 10,
  fill = false,
  language = 'python',
  fontSize = 14,
  readOnly = false,
  lineNumbers = false,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  ariaLabel?: string
  className?: string
  minRows?: number
  /** Grow to fill the parent (parent must have a bounded height). */
  fill?: boolean
  /** Which highlighter to use. */
  language?: EditorLanguage
  /** Text size in pixels. */
  fontSize?: number
  /** The code can be read and selected but not changed (a submitted or revealed answer). */
  readOnly?: boolean
  /** A column of line numbers on the left. */
  lineNumbers?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const numbersRef = useRef<HTMLDivElement>(null)
  const preRef = useRef<HTMLPreElement>(null)
  // Selection to apply after a programmatic value change (controlled textarea).
  const pendingSelection = useRef<[number, number] | null>(null)
  // Escape was pressed: the next Tab leaves the box instead of indenting.
  const leaving = useRef(false)

  const html = useMemo(() => highlight(value, language), [value, language])

  useLayoutEffect(() => {
    if (pendingSelection.current && ref.current) {
      const [s, e] = pendingSelection.current
      ref.current.selectionStart = s
      ref.current.selectionEnd = e
      pendingSelection.current = null
    }
    // The coloured layer follows the box after every change (an undo or a paste can move it without a scroll event).
    syncScroll()
    // Chrome can scroll the caret into view after the controlled edit commits.
    const frame = requestAnimationFrame(syncScroll)
    return () => cancelAnimationFrame(frame)
  })

  const lineCount = value.split('\n').length
  // Width of the number column, in characters: the digits, and room around them.
  const gutter = String(lineCount).length + 3.5

  function syncScroll() {
    if (ref.current && preRef.current) {
      // Only the textarea owns scrollbars. A second scrollport would clamp earlier
      // on Windows because it has more usable space than the textarea.
      preRef.current.style.transform = `translate(${-ref.current.scrollLeft}px, ${-ref.current.scrollTop}px)`
      if (numbersRef.current) numbersRef.current.style.transform = `translateY(${-ref.current.scrollTop}px)`
    }
  }

  function apply(next: string, selStart: number, selEnd = selStart) {
    pendingSelection.current = [selStart, selEnd]
    onChange(next)
    // If the change was not taken (nothing was drawn again), the selection is not kept for some later, unrelated draw.
    window.setTimeout(() => {
      pendingSelection.current = null
    }, 0)
  }

  /**
   * Replaces `from..to` with `text` the way typing would, then puts the selection at `selStart..selEnd`. Done through the
   * browser's own edit command, so the caret is scrolled into view (a caret set from code is not: after Enter on the
   * last visible line it used to sit out of sight below the box), Ctrl+Z undoes it step by step, and the caret never
   * jumps to the end. Where the browser refuses the command, the value is set from code as before.
   */
  function edit(el: HTMLTextAreaElement, from: number, to: number, text: string, selStart: number, selEnd = selStart) {
    const wanted = value.slice(0, from) + text + value.slice(to)
    el.focus()
    el.setSelectionRange(from, to)
    let done = false
    try {
      done = text === '' ? from === to || document.execCommand('delete') : document.execCommand('insertText', false, text)
    } catch {
      done = false
    }
    if (done && el.value === wanted) {
      el.setSelectionRange(selStart, selEnd)
      syncScroll()
      return
    }
    apply(wanted, selStart, selEnd)
  }

  const lineStartOf = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // A word still being composed (a phone keyboard's suggestion, an input method): the keyboard owns the text until it
    // is done; changing it here doubled letters and threw the caret about.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (readOnly) return
    // Tab indents, so the keyboard could never leave the box: Escape, then Tab (or Shift+Tab), moves on.
    if (e.key === 'Escape') {
      leaving.current = true
      return
    }
    if (e.key === 'Tab' && leaving.current) {
      leaving.current = false
      return
    }
    if (e.key !== 'Shift') leaving.current = false
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd

    const mod = e.ctrlKey || e.metaKey
    const lineEndOf = (pos: number) => {
      const at = value.indexOf('\n', pos)
      return at < 0 ? value.length : at
    }
    // The whole lines the selection touches.
    const blockFrom = lineStartOf(value, start)
    const blockTo = lineEndOf(end > start && value[end - 1] === '\n' ? end - 1 : end)

    // Ctrl+/ — comment or uncomment the line or the selected lines
    if (mod && !e.shiftKey && !e.altKey && e.key === '/') {
      e.preventDefault()
      const mark = language === 'sql' ? '--' : language === 'c-like' ? '//' : '#'
      const lines = value.slice(blockFrom, blockTo).split('\n')
      const filled = lines.filter((line) => line.trim() !== '')
      const all = filled.length > 0 && filled.every((line) => line.trimStart().startsWith(mark))
      const depth = Math.min(...(filled.length ? filled : ['']).map((line) => line.length - line.trimStart().length))
      const out = lines
        .map((line) => {
          if (line.trim() === '') return line
          if (all) return line.replace(new RegExp(`^(\\s*)${mark.replace(/[/]/g, '\\/')} ?`), '$1')
          return line.slice(0, depth) + mark + ' ' + line.slice(depth)
        })
        .join('\n')
      // A caret stays where it was in its line; a selection covers the lines.
      const grew = out.length - (blockTo - blockFrom)
      if (start === end) edit(el, blockFrom, blockTo, out, Math.max(blockFrom, start + grew))
      else edit(el, blockFrom, blockTo, out, blockFrom, blockFrom + out.length)
      return
    }

    // Ctrl+] / Ctrl+[ — indent / dedent the lines
    if (mod && !e.altKey && (e.key === ']' || e.key === '[')) {
      e.preventDefault()
      const lines = value.slice(blockFrom, blockTo).split('\n')
      const out = lines.map((line) => (e.key === ']' ? INDENT + line : line.replace(/^( {1,4}|\t)/, ''))).join('\n')
      if (start === end) edit(el, blockFrom, blockTo, out, Math.max(blockFrom, start + out.length - (blockTo - blockFrom)))
      else edit(el, blockFrom, blockTo, out, blockFrom, blockFrom + out.length)
      return
    }

    // Alt+Shift+Down / Alt+Shift+Up — duplicate the lines below / above
    if (e.altKey && e.shiftKey && !mod && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const block = value.slice(blockFrom, blockTo)
      if (e.key === 'ArrowDown') edit(el, blockTo, blockTo, '\n' + block, start + block.length + 1, end + block.length + 1)
      else edit(el, blockFrom, blockFrom, block + '\n', start, end)
      return
    }

    // Alt+Down / Alt+Up — move the lines down / up
    if (e.altKey && !e.shiftKey && !mod && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const block = value.slice(blockFrom, blockTo)
      if (e.key === 'ArrowUp') {
        if (blockFrom === 0) return
        const prevFrom = lineStartOf(value, blockFrom - 1)
        const prev = value.slice(prevFrom, blockFrom - 1)
        edit(el, prevFrom, blockTo, block + '\n' + prev, start - prev.length - 1, end - prev.length - 1)
      } else {
        if (blockTo >= value.length) return
        const nextTo = lineEndOf(blockTo + 1)
        const next = value.slice(blockTo + 1, nextTo)
        edit(el, blockFrom, nextTo, next + '\n' + block, start + next.length + 1, end + next.length + 1)
      }
      return
    }

    // Ctrl+Shift+K — delete the lines
    if (mod && e.shiftKey && (e.key === 'K' || e.key === 'k')) {
      e.preventDefault()
      const to = blockTo < value.length ? blockTo + 1 : blockTo
      const from = blockTo < value.length ? blockFrom : Math.max(0, blockFrom - 1)
      edit(el, from, to, '', Math.min(from, value.length - (to - from)))
      return
    }

    // Home — the first letter of the line, then its very start
    if (e.key === 'Home' && !mod && !e.altKey) {
      const lead = (value.slice(blockFrom).match(/^[ \t]*/) || [''])[0].length
      const target = start === blockFrom + lead ? blockFrom : blockFrom + lead
      e.preventDefault()
      if (e.shiftKey) el.setSelectionRange(Math.min(target, end), Math.max(target, end), target < end ? 'backward' : 'forward')
      else el.setSelectionRange(target, target)
      return
    }

    // Brackets and quotes — the closing one is added, typed over, and a selection is wrapped
    const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" }
    if (!mod && !e.altKey && e.key.length === 1) {
      const after = value[start] ?? ''
      // Typing the closing one that is already there steps over it.
      if (start === end && (e.key === ')' || e.key === ']' || e.key === '}' || e.key === '"' || e.key === "'") && after === e.key) {
        e.preventDefault()
        el.setSelectionRange(start + 1, start + 1)
        return
      }
      const close = PAIRS[e.key]
      if (close) {
        if (start !== end) {
          e.preventDefault()
          edit(el, start, end, e.key + value.slice(start, end) + close, start + 1, end + 1)
          return
        }
        const quote = e.key === '"' || e.key === "'"
        const before = value[start - 1] ?? ''
        // Not inside a word (it's, don't), and only before a gap or a closing bracket.
        if ((!quote || !/\w/.test(before)) && (after === '' || /[\s)\]}:,;]/.test(after))) {
          e.preventDefault()
          edit(el, start, end, e.key + close, start + 1)
          return
        }
      }
    }

    // Backspace between an empty pair removes both
    if (e.key === 'Backspace' && start === end && start > 0 && PAIRS[value[start - 1]] === value[start] && value[start] !== undefined) {
      e.preventDefault()
      edit(el, start - 1, start + 1, '', start - 1)
      return
    }

    // Enter — auto-indent
    if (e.key === 'Enter') {
      e.preventDefault()
      const ls = lineStartOf(value, start)
      const lineToCursor = value.slice(ls, start)
      const indent = (lineToCursor.match(/^[ \t]*/) || [''])[0]
      const trimmedRight = lineToCursor.replace(/[ \t]+$/, '')
      const extra = /[:([{]$/.test(trimmedRight) ? INDENT : ''
      const insert = '\n' + indent + extra
      const closing = value[end] ?? ''
      if (extra && start === end && ((trimmedRight.endsWith('(') && closing === ')') || (trimmedRight.endsWith('[') && closing === ']') || (trimmedRight.endsWith('{') && closing === '}'))) {
        edit(el, start, end, insert + '\n' + indent, start + insert.length)
        return
      }
      edit(el, start, end, insert, start + insert.length)
      return
    }

    // Tab / Shift+Tab — indent / dedent (line or selection)
    if (e.key === 'Tab') {
      e.preventDefault()
      const blockStart = lineStartOf(value, start)
      const multiline = start !== end && value.slice(start, end).includes('\n')

      if (multiline || start !== end) {
        const block = value.slice(blockStart, end)
        const lines = block.split('\n')
        if (e.shiftKey) {
          const outLines = lines.map((l) => l.replace(/^( {1,4}|\t)/, ''))
          const removedFirst = lines[0].length - outLines[0].length
          const out = outLines.join('\n')
          edit(el, blockStart, end, out, Math.max(blockStart, start - removedFirst), blockStart + out.length)
        } else {
          const out = lines.map((l) => INDENT + l).join('\n')
          edit(el, blockStart, end, out, start + INDENT.length, blockStart + out.length)
        }
        return
      }

      if (e.shiftKey) {
        const lead = (value.slice(blockStart).match(/^( {1,4}|\t)/) || [''])[0]
        if (lead) edit(el, blockStart, blockStart + lead.length, '', Math.max(blockStart, start - lead.length))
      } else {
        edit(el, start, end, INDENT, start + INDENT.length)
      }
      return
    }

    // Backspace — delete a whole indent level when inside leading whitespace
    if (e.key === 'Backspace' && start === end) {
      const ls = lineStartOf(value, start)
      const before = value.slice(ls, start)
      if (before.length > 0 && /^ +$/.test(before)) {
        const removeLen = ((before.length - 1) % INDENT.length) + 1
        e.preventDefault()
        edit(el, start - removeLen, end, '', start - removeLen)
      }
    }
  }

  return (
    <div
      className={`relative overflow-hidden rounded-control bg-surface-2 font-mono ${fill ? 'h-full' : ''} ${className ?? ''}`}
      style={{ fontSize, lineHeight: `${Math.round(fontSize * 1.625)}px`, fontVariantLigatures: 'none' }}
    >
      {lineNumbers ? (
        <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden border-r border-rule text-right text-ink-faint select-none" style={{ width: `${gutter - 0.75}ch` }}>
          <div ref={numbersRef} className="font-mono whitespace-pre py-3 pr-2">
            {Array.from({ length: lineCount }, (_, i) => i + 1).join('\n')}
          </div>
        </div>
      ) : null}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" style={lineNumbers ? { clipPath: `inset(0 0 0 ${gutter - 0.75}ch)` } : undefined}>
      <pre
        ref={preRef}
        aria-hidden
        style={lineNumbers ? { paddingLeft: `${gutter}ch` } : undefined}
        className={`m-0 w-max whitespace-pre text-ink ${boxClass}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      </div>
      <textarea
        ref={ref}
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={syncScroll}
        onCopy={(e) => e.preventDefault()}
        onCut={(e) => e.preventDefault()}
        onPaste={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        placeholder={placeholder}
        aria-label={ariaLabel}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        data-gramm="false"
        rows={fill ? undefined : minRows}
        style={lineNumbers ? { paddingLeft: `${gutter}ch` } : undefined}
        wrap="off"
        className={`relative block w-full bg-transparent text-transparent caret-ink placeholder:text-ink-faint focus:outline-none ${boxClass} ${fill ? 'h-full resize-none' : 'resize-y'}`}
      />
    </div>
  )
}
