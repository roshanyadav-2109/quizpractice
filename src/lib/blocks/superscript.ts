import type { Nodes, Parent, PhrasingContent, Root, RootContent } from 'mdast'

/**
 * Superscripts written as maths: "12$^{\text{th}}$", "A$^{\textit{T}}$", "e$^{-20}$". The papers' PDFs print them as raised
 * text; the importer first wrote them as "^(th)", and they are now stored as maths, so they are drawn raised (KaTeX).
 */

/** A maths span that is only a superscript: "$^{…}$", braces nested up to three deep. */
const SUPERSCRIPT_MATH = /\$\^\{((?:[^{}$]|\{(?:[^{}$]|\{[^{}$]*\})*\})*)\}\$/g

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', phi: 'φ', omega: 'ω',
}

/** The words of a superscript's LaTeX, as they read: "\textit{th}" is "th", "8\lambda^{2}" is "8λ^2". */
function superscriptWords(tex: string): string {
  return tex
    .replace(/\\(?:text|textit|textbf|textsf|textrm|mathbf|mathrm|boldsymbol)\s*\{/g, '{')
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\textasciicircum\{\}/g, '^')
    .replace(/\\textasciitilde\{\}/g, '~')
    .replace(/\\([a-z]+)\s?/g, (whole, name: string) => GREEK[name] ?? whole)
    .replace(/\\([{}$&#_%])/g, '$1')
    .replace(/\^\{([^{}]*)\}/g, '^$1')
    .replace(/[{}]/g, '')
}

/**
 * Text for titles, snippets and previews: a superscript written as maths reads as "^(th)", as these questions read before
 * their superscripts were drawn raised. Other maths is left as it is.
 */
export function superscriptsAsText(text: string): string {
  return text.replace(SUPERSCRIPT_MATH, (_, tex: string) => `^(${superscriptWords(tex)})`)
}

/** A short word in emphasis ("*A*", "**K**") that a superscript may be glued to. */
function wordOf(node: RootContent): string | null {
  const text = (n: RootContent): string =>
    'value' in n && typeof n.value === 'string' ? n.value : 'children' in n ? (n.children as RootContent[]).map(text).join('') : ''
  if (node.type !== 'emphasis' && node.type !== 'strong' && node.type !== 'delete') return null
  const word = text(node)
  return word && word.length <= 40 && !/\s/.test(word) ? word : null
}

function glue(children: PhrasingContent[]): PhrasingContent {
  // An emphasis renamed (as remarkUnderline does): mdast has no plain span, and hName is how a node chooses its element.
  return { type: 'emphasis', children, data: { hName: 'span', hProperties: { className: ['whitespace-nowrap'] } } } as PhrasingContent
}

/**
 * Keeps a superscript on its word's line. KaTeX draws maths as an inline block, and a line may break before one, so "12"
 * could end a line and its "th" open the next. The word just before a superscript-only maths ("$^{…}$") and the maths go
 * into a span that does not break; nothing else changes.
 */
export function remarkGlueSuperscripts() {
  return (tree: Root) => {
    visit(tree)
  }
}

function visit(node: Nodes) {
  if (!('children' in node)) return
  const parent = node as Parent
  for (const child of parent.children) visit(child as Nodes)
  const out: RootContent[] = []
  for (const child of parent.children) {
    const last = out[out.length - 1]
    if (child.type === 'inlineMath' && child.value.startsWith('^') && last) {
      if (last.type === 'text') {
        const word = /\S+$/.exec(last.value)
        if (word) {
          const head = last.value.slice(0, word.index)
          if (head) out[out.length - 1] = { ...last, value: head }
          else out.pop()
          out.push(glue([{ type: 'text', value: word[0] }, child]))
          continue
        }
      } else if (wordOf(last) !== null) {
        out.pop()
        out.push(glue([last as PhrasingContent, child]))
        continue
      }
    }
    out.push(child)
  }
  parent.children = out
}
