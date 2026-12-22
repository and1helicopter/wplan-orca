import type { Day, Interval } from './protocol'

export interface Plan {
  date: string
  key: string
  inAt: number
  outAt: number
}

export interface Done {
  date: string
  in: boolean
  out: boolean
  failures: number
}

const MINUTE = 60_000

export function localDate(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function parseHm(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim())
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null
  return Number(m[1]) * 60 + Number(m[2])
}

export type DayStatus = 'work' | 'off' | 'holiday' | 'dayoff' | 'absence'

export function dayStatus(day: Day | undefined): DayStatus {
  if (!day) return 'off'
  if (day.isAbsence) return 'absence'
  if (day.isDayOff) return 'dayoff'
  return day.isHoliday ? 'holiday' : 'work'
}

export function isWorkday(day: Day | undefined): boolean {
  return dayStatus(day) === 'work'
}

/** Calendar date of `at` in `zone` (the machine's zone when null), YYYY-MM-DD. */
export function dateIn(at: number, zone: string | null): string {
  return zone ? new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at) : localDate(at)
}

/** Today's random check-in at `start` (HH:MM on the clock of `zone`) and the first check-out attempt after `norm` (HH:MM). */
export function planDay(now: number, start: string, norm: string, spread: number, zone: string | null, random = Math.random): Plan | null {
  const s = parseHm(start)
  const n = parseHm(norm)
  if (s === null || !n) return null
  const date = dateIn(now, zone)
  const jitter = () => Math.floor(random() * (spread * MINUTE + 1))
  const inAt = wallToEpoch(`${date}T${start.trim().padStart(5, '0')}:00`, zone) + jitter()
  return { date, key: `${start}|${norm}|${spread}|${zone ?? 'local'}`, inAt, outAt: inAt + n * MINUTE + jitter() }
}

/** Next check-out attempt when the norm is not worked yet, null when it is; a human-like delay of 1..spread+1 minutes. */
export function recheckAt(now: number, workedMs: number, normMinutes: number, spread: number, random = Math.random): number | null {
  const left = normMinutes * MINUTE - workedMs
  return left <= 0 ? null : now + left + MINUTE + Math.floor(random() * (spread * MINUTE + 1))
}

/** Whether a day started at `now` reaches its latest check-out attempt before midnight in `zone`. */
export function fitsDay(now: number, normMinutes: number, spread: number, zone: string | null): boolean {
  return dateIn(now + (normMinutes + spread + 1) * MINUTE, zone) === dateIn(now, zone)
}

/** The plan moved onto the real day in wplan: check-in at the first interval, check-out once the norm is worked. */
export function alignPlan(plan: Plan, intervals: Interval[], zone: string | null, now: number, normMinutes: number, spread: number, random = Math.random): Plan {
  if (intervals.length === 0) return plan
  const inAt = Math.min(...intervals.map((i) => wallToEpoch(i.start, zone)))
  const w = worked(intervals, zone)
  if (w.openSince === null) return inAt === plan.inAt ? plan : { ...plan, inAt }
  const earliest = now + normMinutes * MINUTE - (w.closedMs + now - w.openSince)
  // Keep an already aligned time so a refresh does not reroll the delay.
  if (inAt === plan.inAt && plan.outAt >= earliest && plan.outAt <= earliest + (spread + 1) * MINUTE) return plan
  return { ...plan, inAt, outAt: Math.max(earliest, now) + MINUTE + Math.floor(random() * (spread * MINUTE + 1)) }
}

/** Which mark is due now; a missed check-in is caught up at any time of its day, before any check-out. */
export function due(now: number, plan: Plan, done: Done): 'in' | 'out' | null {
  if (now >= plan.inAt && !done.in) return 'in'
  return now >= plan.outAt && !done.out ? 'out' : null
}

/** Wall-clock time of `at` in `zone` as HH:MM; the machine's zone when `zone` is null. */
export function clockIn(at: number, zone: string | null): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone ?? undefined }).format(at)
}

function zoneOffsetMs(at: number, zone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at)
      .map((x) => [x.type, x.value])
  )
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000
}

/** Epoch ms of a wplan wall-clock time such as `2026-12-14T09:00:00` in `zone`. */
export function wallToEpoch(wall: string, zone: string | null): number {
  if (!zone) return new Date(wall).getTime()
  const guess = new Date(`${wall.slice(0, 19)}Z`).getTime()
  return guess - zoneOffsetMs(guess - zoneOffsetMs(guess, zone), zone)
}

/** Closed work time and the start of the running interval, if any. */
export function worked(intervals: Interval[], zone: string | null): { closedMs: number; openSince: number | null } {
  let closedMs = 0
  let openSince: number | null = null
  for (const i of intervals) {
    const start = wallToEpoch(i.start, zone)
    if (i.end) closedMs += wallToEpoch(i.end, zone) - start
    else openSince = start
  }
  return { closedMs, openSince }
}

export function duration(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}
