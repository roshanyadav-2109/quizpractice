/** A length of time in short words: 45 sec, 3 min 20 sec, 2 h 5 min, 3 days. A dash when there is none. */
export function duration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '–'
  const whole = Math.max(0, Math.round(seconds))
  if (whole < 60) return `${whole} sec`
  if (whole < 3600) return `${Math.floor(whole / 60)} min${whole % 60 ? ` ${whole % 60} sec` : ''}`
  if (whole < 86_400) return `${Math.floor(whole / 3600)} h${Math.floor((whole % 3600) / 60) ? ` ${Math.floor((whole % 3600) / 60)} min` : ''}`
  const days = Math.round(whole / 86_400)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

export function percent(part: number, whole: number): string {
  if (!whole) return '–'
  return (Math.round((1000 * part) / whole) / 10).toString()
}
