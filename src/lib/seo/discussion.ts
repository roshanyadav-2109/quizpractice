import 'server-only'
import { publicClient } from '@/lib/supabase/public'

/**
 * The discussion under a paper's open questions, read for the paper page itself, so search engines read what
 * students wrote about them. Only the questions anyone may see (the paper's first ones): what is said about a question
 * behind the sign-in stays there. The same rows every visitor's browser may already read (0003: live comments are
 * public), so the page stays one copy for everyone.
 */

export interface PageComment {
  id: string
  questionId: string
  parentId: string | null
  name: string
  body: string
  createdAt: string
}

/** Live comments on these questions, oldest first; empty if anything goes wrong — the page never depends on them. */
export async function openDiscussion(questionIds: string[]): Promise<Map<string, PageComment[]>> {
  const out = new Map<string, PageComment[]>()
  if (questionIds.length === 0) return out
  try {
    const { data, error } = await publicClient
      .from('discussions')
      .select('id, question_id, parent_id, body, created_at, profiles(display_name)')
      .in('question_id', questionIds)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(200)
    if (error || !data) return out
    for (const row of data as unknown as {
      id: string
      question_id: string
      parent_id: string | null
      body: string
      created_at: string
      profiles: { display_name: string | null } | { display_name: string | null }[] | null
    }[]) {
      const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
      const list = out.get(row.question_id) ?? []
      list.push({
        id: row.id,
        questionId: row.question_id,
        parentId: row.parent_id,
        name: profile?.display_name?.trim() || 'Student',
        body: row.body,
        createdAt: row.created_at,
      })
      out.set(row.question_id, list)
    }
  } catch {
    return new Map()
  }
  return out
}
