import { createServerClient } from '@supabase/ssr'
import { SUPABASE_AUTH_COOKIE, supabaseAnonKey, supabaseServerUrl } from '@/lib/env'
import { NEW_ORIGIN, OLD_ORIGIN, PRIVATE_PAGE_HEADERS, cookieLine, html, safePath, savedKeys, scriptJson } from '@/lib/domain-move'

/**
 * The new address's side of the handover (see /api/move/export and docs/domain-move-quizspacee.md): signs the visitor
 * in with the one-time code the old address made for them, puts their saved site keys into this address's storage
 * (never over a key already here), and goes on to the page they asked for.
 *
 * Only a form the old address's own page posted is accepted (the browser's Origin header says so; another site cannot
 * set it), so no other site can sign a visitor in to an account of its choosing here.
 */
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (request.headers.get('origin') !== OLD_ORIGIN) return Response.redirect(`${NEW_ORIGIN}/`, 303)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return Response.redirect(`${NEW_ORIGIN}/`, 303)
  }
  const to = safePath(form.get('to'))
  const saved = savedKeys(form.get('saved'))
  const code = String(form.get('signIn') ?? '')

  const cookies: { name: string; value: string; options: Record<string, unknown> }[] = []
  if (/^[A-Za-z0-9_-]{20,200}$/.test(code)) {
    try {
      const supabase = createServerClient(supabaseServerUrl(), supabaseAnonKey(), {
        cookieOptions: { name: SUPABASE_AUTH_COOKIE },
        cookies: {
          getAll: () => [],
          setAll: (list) => {
            for (const cookie of list) cookies.push(cookie as (typeof cookies)[number])
          },
        },
      })
      const { error } = await supabase.auth.verifyOtp({ type: 'email', token_hash: code })
      if (error) await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: code })
    } catch {
      // Signed out at worst; the saved work still comes across.
    }
  }

  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Quiz Space</title>
<style>body{margin:0;background:#fff}@media(prefers-color-scheme:dark){body{background:#0b0f19}}</style></head><body>
<script>(function(){var s=${scriptJson(saved)},to=${scriptJson(to)};try{for(var k in s){if(localStorage.getItem(k)===null)localStorage.setItem(k,s[k])}
var d=localStorage.getItem('qs_did');if(d&&/^[A-Za-z0-9_-]{8,80}$/.test(d))document.cookie='qs_did='+d+'; max-age=31536000; path=/; samesite=lax; secure'}catch(e){}
location.replace(to)})();</script>
<noscript><a href="${html(to)}">Continue</a></noscript></body></html>`

  const headers = new Headers(PRIVATE_PAGE_HEADERS)
  for (const { name, value, options } of cookies) headers.append('Set-Cookie', cookieLine(name, value, options))
  return new Response(page, { status: 200, headers })
}
