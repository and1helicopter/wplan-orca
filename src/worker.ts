import type { OrcaWorkerApi } from 'orca/worker'
import type { Day, Interval, LogEntry, State } from './protocol'
import { alignPlan, dateIn, due, fitsDay, isWorkday, localDate, parseHm, planDay, recheckAt, worked, type Done, type Plan } from './schedule'
import { httpsTransport, OfflineError, WplanClient, type Cookies, type Transport } from './wplan'

const TICK_MS = 60_000
const MAX_FAILURES = 3
const LOG_SIZE = 30

let transport: Transport = httpsTransport
let timers: ReturnType<typeof setInterval>[] = []

/** Tests swap the network for a stub. */
export function useTransport(t: Transport): void {
  transport = t
}

interface Settings {
  login: string
  autoEnabled: boolean
  startTime: string
  workNorm: string
  spreadMinutes: number
  scheduleZone: 'local' | 'wplan'
}

function hm(at: number): string {
  return new Date(at).toTimeString().slice(0, 5)
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export default function activate(orca: OrcaWorkerApi): void {
  let busy = false
  let waiting = ''

  const settings = async (): Promise<Settings> => {
    const s = await orca.settings.get()
    return {
      login: String(s.login ?? ''),
      autoEnabled: s.autoEnabled === true,
      startTime: String(s.startTime ?? '09:00'),
      workNorm: String(s.workNorm ?? '08:30'),
      spreadMinutes: Number(s.spreadMinutes ?? 10),
      scheduleZone: s.scheduleZone === 'wplan' ? 'wplan' : 'local'
    }
  }

  const makeClient = async (): Promise<WplanClient> => {
    const raw = await orca.secrets.get('cookies')
    return new WplanClient(
      {
        cookies: raw ? (JSON.parse(raw) as Cookies) : {},
        saveCookies: (c) => orca.secrets.set('cookies', JSON.stringify(c)),
        credentials: async () => {
          const login = (await settings()).login
          const password = await orca.secrets.get('password')
          return login && password ? { login, password } : null
        }
      },
      transport
    )
  }

  const log = async (text: string, tone: LogEntry['tone'] = 'neutral'): Promise<void> => {
    const prev = ((await orca.storage.get('log')) as LogEntry[] | null) ?? []
    await orca.storage.set('log', [{ at: Date.now(), text, tone }, ...prev].slice(0, LOG_SIZE) as never)
    orca.log(text)
  }

  const notify = (title: string, body: string) => orca.host.call('notifications.show', { title, body }).catch(() => undefined)

  const today = () => localDate(Date.now())

  const doneToday = async (): Promise<Done> => {
    const d = (await orca.storage.get('done')) as Done | null
    return d && d.date === today() ? d : { date: today(), in: false, out: false, failures: 0 }
  }

  const wplanZone = async (): Promise<string | null> => {
    const stored = (await orca.storage.get('timeZone')) as string | null
    if (stored) return stored
    const zone = await (await makeClient()).timeZone().catch(() => null)
    if (zone) await orca.storage.set('timeZone', zone)
    return zone
  }

  const planToday = async (s: Settings): Promise<Plan | null> => {
    const zone = s.scheduleZone === 'wplan' ? await wplanZone() : null
    if (s.scheduleZone === 'wplan' && !zone) return null
    const key = `${s.startTime}|${s.workNorm}|${s.spreadMinutes}|${zone ?? 'local'}`
    const stored = (await orca.storage.get('plan')) as Plan | null
    if (stored && stored.date === dateIn(Date.now(), zone) && stored.key === key) return stored
    const plan = planDay(Date.now(), s.startTime, s.workNorm, s.spreadMinutes, zone)
    await orca.storage.set('plan', plan as never)
    return plan
  }

  const workdayToday = async (client: WplanClient): Promise<boolean> => {
    const cached = (await orca.storage.get('workday')) as { date: string; value: boolean } | null
    if (cached && cached.date === today()) return cached.value
    const days = await client.days(today(), today())
    const value = isWorkday(days.find((d) => d.date === today()))
    await orca.storage.set('workday', { date: today(), value })
    return value
  }

  const status = async (): Promise<string> => {
    const s = await settings()
    if (!s.autoEnabled) return 'wplan: auto off'
    const plan = await planToday(s)
    if (!plan) return 'wplan: check the times in settings'
    const done = await doneToday()
    if (!done.in) return `wplan: in ${hm(plan.inAt)}`
    if (!done.out) return `wplan: out ~${hm(plan.outAt)}`
    return 'wplan: done for today'
  }

  const refreshStatusBar = async () => {
    const text = await status()
    await orca.host.call('statusBar.update', { id: 'next', text }).catch(() => undefined)
  }

  const state = async (): Promise<State> => {
    const s = await settings()
    const workday = (await orca.storage.get('workday')) as { date: string; value: boolean } | null
    const result: State = {
      login: s.login,
      user: null,
      button: null,
      auto: s.autoEnabled,
      plan: null,
      planZone: null,
      workday: workday && workday.date === today() ? workday.value : null,
      intervals: [],
      timeZone: null,
      error: null,
      log: ((await orca.storage.get('log')) as LogEntry[] | null) ?? []
    }
    try {
      const client = await makeClient()
      result.user = await client.currentUser()
      result.button = await client.buttonState()
      result.intervals = await client.intervals(today())
      result.timeZone = await wplanZone()
      const planned = s.autoEnabled ? await planToday(s) : null
      const plan = planned ? await syncPlan(s, planned, result.intervals) : null
      result.plan = plan ? { inAt: plan.inAt, outAt: plan.outAt } : null
      result.planZone = s.scheduleZone === 'wplan' ? result.timeZone : null
    } catch (e) {
      result.error = message(e)
    }
    return result
  }

  /** Counts the plan from the real start in wplan, so a day started by hand gets its check-out after the norm. */
  const syncPlan = async (s: Settings, plan: Plan, intervals: Interval[]): Promise<Plan> => {
    const next = alignPlan(plan, intervals, await wplanZone(), Date.now(), parseHm(s.workNorm) ?? 0, s.spreadMinutes)
    if (next !== plan) await orca.storage.set('plan', next as never)
    const done = await doneToday()
    if (intervals.length > 0 && !done.in) await orca.storage.set('done', { ...done, in: true })
    return next
  }

  /** Moves today's check-out attempt to when the norm is worked, counted from wplan's intervals. */
  const replanOut = async (client: WplanClient, s: Settings, plan: Plan): Promise<number | null> => {
    const w = worked(await client.intervals(today()), await wplanZone())
    const workedMs = w.closedMs + (w.openSince === null ? 0 : Date.now() - w.openSince)
    const next = w.openSince === null ? null : recheckAt(Date.now(), workedMs, parseHm(s.workNorm) ?? 0, s.spreadMinutes)
    if (next !== null) await orca.storage.set('plan', { ...plan, outAt: next })
    return next
  }

  const markNow = async (isStart: boolean, auto: boolean): Promise<void> => {
    const client = await makeClient()
    await client.mark(isStart)
    const s = await settings()
    const plan = isStart && s.autoEnabled ? await planToday(s) : null
    if (plan) await syncPlan(s, plan, await client.intervals(today())).catch(() => null)
    const done = await doneToday()
    await orca.storage.set('done', { ...done, [isStart ? 'in' : 'out']: true })
    const text = `${auto ? 'Auto' : 'Manual'} check-${isStart ? 'in' : 'out'} at ${hm(Date.now())}`
    await log(text, 'success')
    if (auto) await notify('wplan', text)
  }

  const tick = async (): Promise<void> => {
    if (busy) return
    busy = true
    try {
      const s = await settings()
      if (!s.autoEnabled) return
      const plan = await planToday(s)
      if (!plan) return
      const done = await doneToday()
      const action = due(Date.now(), plan, done)
      if (!action) return
      const client = await makeClient()
      try {
        if (!(await workdayToday(client))) {
          await orca.storage.set('done', { ...done, in: true, out: true })
          await log('Not a working day in wplan: no auto marks today')
          return
        }
        if (action === 'out') {
          const next = await replanOut(client, s, plan)
          if (next !== null) {
            await log(`Work norm not reached yet: next check-out attempt at ${hm(next)}`)
            return
          }
        }
        const button = await client.buttonState()
        const wantStart = action === 'in'
        // A finished day offers Start again, so any interval of today cancels the auto check-in.
        const intervals = wantStart ? await client.intervals(today()) : []
        if (intervals.length > 0 || !button.isVisible || button.isStart !== wantStart) {
          await orca.storage.set('done', { ...done, [action]: true })
          if (wantStart) await syncPlan(s, plan, intervals)
          await log(`Auto check-${action} skipped: wplan shows the day already ${wantStart || !button.isStart ? 'started' : 'not started'}`)
          return
        }
        const zone = s.scheduleZone === 'wplan' ? await wplanZone() : null
        if (wantStart && !fitsDay(Date.now(), parseHm(s.workNorm) ?? 0, s.spreadMinutes, zone)) {
          await orca.storage.set('done', { ...done, in: true, out: true })
          const text = 'Auto check-in skipped: too late to work the norm before midnight, check in by hand'
          await log(text, 'danger')
          await notify('wplan', text)
          return
        }
        await markNow(wantStart, true)
      } catch (e) {
        // No answer is not a failure: retry every tick until the network is back, report once.
        if (e instanceof OfflineError) {
          if (waiting !== `${today()} ${action}`) {
            waiting = `${today()} ${action}`
            await log(`Auto check-${action} waits for wplan: ${e.message}`, 'danger')
            await notify('wplan: waiting for the network', e.message)
          }
          return
        }
        const failures = done.failures + 1
        await orca.storage.set('done', { ...done, failures, [action]: failures >= MAX_FAILURES })
        await log(`Auto check-${action} failed (${failures}/${MAX_FAILURES}): ${message(e)}`, 'danger')
        if (failures === 1 || failures >= MAX_FAILURES) await notify('wplan: auto mark failed', message(e))
      }
      orca.panels.post('wplan.changed', await state())
    } finally {
      busy = false
      await refreshStatusBar()
    }
  }

  orca.panels.handle('wplan.state', () => state())

  orca.panels.handle('wplan.login', async ({ login, password }) => {
    await orca.settings.set('login', login.trim())
    await orca.secrets.set('password', password)
    await orca.secrets.delete('cookies')
    await orca.storage.delete('timeZone')
    try {
      await (await makeClient()).login()
      await log(`Logged in as ${login.trim()}`)
    } catch (e) {
      await log(`Login failed: ${message(e)}`, 'danger')
    }
    return state()
  })

  orca.panels.handle('wplan.mark', async ({ isStart }) => {
    try {
      await markNow(isStart, false)
    } catch (e) {
      await log(`Check-${isStart ? 'in' : 'out'} failed: ${message(e)}`, 'danger')
    }
    await refreshStatusBar()
    return state()
  })

  orca.panels.handle('wplan.calendar', async ({ month }) => {
    const [y, m] = month.split('-').map(Number)
    const last = new Date(y, m, 0).getDate()
    const days: Day[] = await (await makeClient()).days(`${month}-01`, `${month}-${String(last).padStart(2, '0')}`)
    return { days }
  })

  const command = (isStart: boolean) => async () => {
    try {
      await markNow(isStart, false)
      await refreshStatusBar()
      return `wplan: checked ${isStart ? 'in' : 'out'} at ${hm(Date.now())}`
    } catch (e) {
      return `wplan: check-${isStart ? 'in' : 'out'} failed: ${message(e)}`
    }
  }
  orca.commands.register('wplan.checkIn', command(true))
  orca.commands.register('wplan.checkOut', command(false))
  orca.commands.register('wplan.status', () => status())

  orca.settings.onDidChange(() => void refreshStatusBar())

  // tick() calls wplan only when a mark is due; the panel refreshes by its button.
  timers = [setInterval(() => void tick(), TICK_MS)]
  void tick()
}

export function deactivate(): void {
  timers.forEach(clearInterval)
  timers = []
}
