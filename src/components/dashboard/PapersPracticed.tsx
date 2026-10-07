import Link from "next/link";
import type { MyAttempt } from "@/lib/queries";
import { formatSession, formatShortDate } from "@/lib/format";
import { buttonClass } from "@/components/ui/primitives";

/** How many papers show before "Show all". */
const FIRST = 8;

interface PaperRow {
  setId: string;
  subject: string;
  exam: string;
  session: string | null;
  setCode: string;
  attempts: { id: string; pct: number | null; at: string | null }[];
  best: { id: string; pct: number | null };
  lastAt: string | null;
}

/**
 * Every paper the student has practised, once each, newest first: the best
 * score as a ring that fills on load, every score they have had on it, and
 * the way back in — the best result, or another go.
 */
export function PapersPracticed({ attempts }: { attempts: MyAttempt[] }) {
  const bySet = new Map<string, PaperRow>();
  for (const attempt of attempts) {
    const pct = attempt.max_score
      ? Math.round(
          (Number(attempt.score ?? 0) / Number(attempt.max_score)) * 100,
        )
      : null;
    const row =
      bySet.get(attempt.set_id) ??
      ({
        setId: attempt.set_id,
        subject: attempt.subject_name,
        exam: attempt.exam_type_name,
        session: attempt.session_date,
        setCode: attempt.set_code,
        attempts: [],
        best: { id: attempt.id, pct },
        lastAt: attempt.submitted_at,
      } satisfies PaperRow);
    row.attempts.push({ id: attempt.id, pct, at: attempt.submitted_at });
    if ((pct ?? -1) > (row.best.pct ?? -1)) row.best = { id: attempt.id, pct };
    bySet.set(attempt.set_id, row);
  }
  const papers = [...bySet.values()];

  return (
    <div>
      <ul className="flex flex-col">
        {papers.slice(0, FIRST).map((paper) => (
          <Row key={paper.setId} paper={paper} />
        ))}
      </ul>
      {papers.length > FIRST ? (
        <details className="group">
          <summary className="mt-4 cursor-pointer list-none text-ui text-accent hover:underline group-open:hidden">
            Show all {papers.length} papers
          </summary>
          <ul className="flex flex-col">
            {papers.slice(FIRST).map((paper) => (
              <Row key={paper.setId} paper={paper} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function Row({ paper }: { paper: PaperRow }) {
  // Oldest first, so the scores read as progress.
  const scores = [...paper.attempts].reverse();
  const times = paper.attempts.length;
  return (
    <li className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 border-b border-rule py-4 last:border-b-0 md:grid-cols-[3.5rem_minmax(0,1.3fr)_minmax(0,1.4fr)_auto]">
      <ScoreRing pct={paper.best.pct} />

      <div className="min-w-0">
        <p className="break-words text-ui font-medium text-ink">{paper.subject}</p>
        <p className="mt-0.5 break-words text-meta font-light text-ink-faint">
          {paper.exam}, {formatSession(paper.session)}, Set {paper.setCode}
        </p>
      </div>

      <div className="col-span-2 min-w-0 md:col-span-1">
        <p className="text-meta text-ink-muted">
          Attempted {times === 1 ? "once" : `${times} times`}
          {paper.lastAt ? `, last on ${formatShortDate(paper.lastAt)}` : ""}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {scores.map((score) => {
            const best = score.id === paper.best.id;
            return (
              <Link
                key={score.id}
                href={`/result/${score.id}`}
                title={
                  score.at ? `Sat ${formatShortDate(score.at)}` : undefined
                }
                className={`rounded-[6px] border px-2 py-0.5 text-meta tabular-nums transition-colors ${
                  best
                    ? "border-accent bg-accent-soft font-medium text-accent"
                    : "border-rule text-ink-muted hover:border-rule-strong hover:text-ink"
                }`}
              >
                {score.pct === null ? "—" : `${score.pct}%`}
                {best && times > 1 ? (
                  <span className="ml-1 font-normal">best</span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </div>

      <div className="col-span-2 flex gap-2 md:col-span-1">
        <Link
          href={`/result/${paper.best.id}`}
          className={buttonClass("outline", "sm")}
        >
          Result
        </Link>
        <Link
          href={`/paper/${paper.setId}`}
          className={buttonClass("primary", "sm")}
        >
          Re-attempt
        </Link>
      </div>
    </li>
  );
}

/** The best score as a ring that fills when the page loads. */
function ScoreRing({ pct }: { pct: number | null }) {
  const radius = 23;
  const circumference = 2 * Math.PI * radius;
  const value = Math.max(0, Math.min(100, pct ?? 0));
  const offset = circumference * (1 - value / 100);
  const color =
    pct === null
      ? "var(--rule-strong)"
      : value >= 75
        ? "var(--correct)"
        : value >= 40
          ? "var(--accent)"
          : "var(--incorrect)";
  return (
    <svg
      viewBox="0 0 56 56"
      className="size-14"
      role="img"
      aria-label={pct === null ? "Not marked" : `Best score ${pct}%`}
    >
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        stroke="var(--surface-2)"
        strokeWidth="5"
      />
      {value > 0 ? (
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 28 28)"
        >
          <animate
            attributeName="stroke-dashoffset"
            from={circumference}
            to={offset}
            dur="0.9s"
            fill="freeze"
            calcMode="spline"
            keySplines="0.2 0.8 0.2 1"
            keyTimes="0;1"
          />
        </circle>
      ) : null}
      <text
        x="28"
        y="32"
        textAnchor="middle"
        className="fill-ink text-[11px] font-semibold tabular-nums"
      >
        {pct === null ? "—" : `${pct}%`}
      </text>
    </svg>
  );
}
