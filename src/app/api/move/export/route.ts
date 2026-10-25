import { createServerClient } from '@supabase/ssr'
import { type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { SUPABASE_AUTH_COOKIE, supabaseAnonKey, supabaseServerUrl } from '@/lib/env'
import { MOVED_COOKIE, NEW_ORIGIN, OLD_ORIGIN, PRIVATE_PAGE_HEADERS, SITE_KEY_TEST, cookieLine, html, safePath } from '@/lib/domain-move'

/**
 * The old address's one-time handover page (docs/domain-move-quizspacee.md). Caddy sends a returning browser here, once,
 * instead of the plain 301, with the address it asked for in `to`.
 *
 * It posts to the new address's /api/move/import: the browser's saved site keys (read here, in the browser, on the old
 * address, the only place they can be read) and, for a signed-in visitor, a one-time sign-in for their account. That
 * sign-in is a NEW session made for the new address, not the old one's tokens: the old session keeps working in any old
 * tab still open, and nothing done on one address can sign the visitor out of the other.
 *
 * It marks the browser as moved (MOVED_COOKIE) first, so whatever happens next, the old address never shows this again.
 */
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const to = safePath(request.nextUrl.searchParams.get('to') ?? request.headers.get('x-move-to'))
  const onOldAddress = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '') === new URL(OLD_ORIGIN).host
  if (!onOldAddress) return Response.redirect(`${NEW_ORIGIN}${to}`, 301)

  // Who is signed in, checked against the project's signing keys (and refreshed here if it was about to expire, as the
  // old address's own pages would). The refreshed cookies go back with this page.
  const refreshed: { name: string; value: string; options: Record<string, unknown> }[] = []
  let signIn = ''
  try {
    const supabase = createServerClient(supabaseServerUrl(), supabaseAnonKey(), {
      cookieOptions: { name: SUPABASE_AUTH_COOKIE },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookies) => {
          for (const cookie of cookies) refreshed.push(cookie as (typeof refreshed)[number])
        },
      },
    })
    const { data } = await supabase.auth.getClaims()
    const userId = data?.claims?.sub
    if (userId) {
      // The account's email from Auth itself, not from the token, then a one-time sign-in code for it. Making the code
      // sends no email; it works once, expires on its own, and only /api/move/import on the new address uses it.
      const admin = createAdminClient()
      const { data: found } = await admin.auth.admin.getUserById(userId)
      const email = found?.user?.email
      if (email) {
        const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
        signIn = link?.properties?.hashed_token ?? ''
      }
    }
  } catch {
    // Signed out on the new address at worst: the visitor still lands on the right page with their saved work.
  }

  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Quiz Space has moved to quizspacee.com</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#fff;color:#0f172a}
@media(prefers-color-scheme:dark){body{background:#0b0f19;color:#e2e8f0}a{color:#93c5fd}}p{margin:0 16px;text-align:center}</style></head>
<body><p>Quiz Space has a new address: <a href="${html(NEW_ORIGIN + to)}">quizspacee.com</a>. Taking you there…</p>
<form id="move" method="post" action="${NEW_ORIGIN}/api/move/import" enctype="multipart/form-data" hidden>
<input type="hidden" name="to" value="${html(to)}"><input type="hidden" name="signIn" value="${html(signIn)}"><input type="hidden" name="saved" value="">
</form>
<script>(function(){var f=document.getElementById('move');try{var s={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);
if(k&&${SITE_KEY_TEST}.test(k))s[k]=localStorage.getItem(k)}f.elements.saved.value=JSON.stringify(s)}catch(e){}
f.submit()})();</script>
<noscript><p><a href="${html(NEW_ORIGIN + to)}">Continue to quizspacee.com</a></p></noscript>
</body></html>`

  const headers = new Headers(PRIVATE_PAGE_HEADERS)
  headers.append('Set-Cookie', `${MOVED_COOKIE}=1; Max-Age=31536000; Path=/; Secure; SameSite=Lax`)
  for (const { name, value, options } of refreshed) headers.append('Set-Cookie', cookieLine(name, value, options))
  return new Response(page, { status: 200, headers })
}
