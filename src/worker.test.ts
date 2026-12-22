import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { localDate } from './schedule'
import type { HttpRequest } from './wplan'
import * as main from './worker'

function wplan(sent: string[]) {
  return async (req: HttpRequest) => {
    const op = req.body ? (JSON.parse(req.body).operationName as string) : `${req.method} ${req.path}`
    sent.push(op)
    const data: Record<string, unknown> = {
      GetCurrentUser: { currentUser: { _id: '1', fio: 'Ivanov Ivan', login: 'ivanov' } },
      StartOrFinishButtonState: { startOrFinishDayButtonState: { isVisible: true, isStart: false } },
      StartOrFinishDay: { startOrFinishDay: true },
      Login: { jwtLogin: { _id: '1', fio: 'Ivanov Ivan', login: 'ivanov' } },
      WorkerStartInfo: { workerStartInfo: { workerId: 1, timeZoneIanaName: 'Asia/Tbilisi' } },
      PersonalIntervalsForDate: { personalIntervalsForDate: { intervals: [{ id: 1, startTime: '2026-12-14T09:00:00', endTime: null }] } }
    }
    return { status: 200, setCookies: [], body: JSON.stringify({ data: data[op] ?? null }) }
  }
}

const settings = { login: 'ivanov', autoEnabled: false, startTime: '09:00', workNorm: '08:30', spreadMinutes: 10 }

test('check-out command marks, logs and returns a line', async () => {
  const sent: string[] = []
  main.useTransport(wplan(sent))
  const host = mockHost({ settings, secrets: { password: 'p' } })
  const worker = await mountWorker(main, { host, commands: ['wplan.checkIn', 'wplan.checkOut', 'wplan.status'] })
  const line = await worker.command('wplan.checkOut')
  assert.match(String(line), /checked out/)
  assert.ok(sent.includes('StartOrFinishDay'))
  const log = host.data().storage.log as { text: string }[]
  assert.match(log[0].text, /Manual check-out/)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('state shows the user and the button', async () => {
  main.useTransport(wplan([]))
  const host = mockHost({ settings, secrets: { password: 'p' } })
  const worker = await mountWorker(main, { host })
  const state = await worker.request('wplan.state')
  assert.equal(state.user, 'Ivanov Ivan')
  assert.deepEqual(state.button, { isVisible: true, isStart: false })
  assert.deepEqual(state.intervals, [{ start: '2026-12-14T09:00:00', end: null }])
  assert.equal(state.timeZone, 'Asia/Tbilisi')
  assert.equal(await worker.command('wplan.status'), 'wplan: auto off')
  await worker.deactivate()
})

test('login stores the login in settings and the password in secrets', async () => {
  main.useTransport(wplan([]))
  const host = mockHost({ settings: { ...settings, login: '' } })
  const worker = await mountWorker(main, { host })
  const state = await worker.request('wplan.login', { login: ' ivanov ', password: 'secret' })
  assert.equal(state.user, 'Ivanov Ivan')
  assert.equal(host.data().settings.login, 'ivanov')
  assert.equal(host.data().secrets.password, 'secret')
  await worker.deactivate()
})

test('a manual check-in with auto on counts the norm from that moment', async () => {
  const base = wplan([])
  const nowWall = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tbilisi', dateStyle: 'short', timeStyle: 'medium' }).format(Date.now()).replace(' ', 'T')
  main.useTransport(async (req) => {
    if (req.body && JSON.parse(req.body).operationName === 'PersonalIntervalsForDate')
      return { status: 200, setCookies: [], body: JSON.stringify({ data: { personalIntervalsForDate: { intervals: [{ id: 1, startTime: nowWall, endTime: null }] } } }) }
    return base(req)
  })
  const host = mockHost({ settings: { ...settings, autoEnabled: true, startTime: '00:00', spreadMinutes: 0 }, secrets: { password: 'p' } })
  const worker = await mountWorker(main, { host, commands: ['wplan.checkIn', 'wplan.checkOut', 'wplan.status'] })
  await worker.command('wplan.checkIn')
  const outAt = (host.data().storage.plan as { outAt: number }).outAt
  assert.ok(Math.abs(outAt - (Date.now() + 8.5 * 3600_000 + 60_000)) < 5_000, String(new Date(outAt)))
  await worker.deactivate()
})

/** Runs the tick of activation with the start and the norm already behind, and returns what it did. */
async function lateStart(day: { listed: boolean; intervals?: object[]; offline?: boolean; norm?: string }) {
  const sent: string[] = []
  const base = wplan(sent)
  const reply = (data: object) => ({ status: 200, setCookies: [], body: JSON.stringify({ data }) })
  main.useTransport(async (req) => {
    if (day.offline) throw new Error('unreachable')
    const op = req.body ? (JSON.parse(req.body).operationName as string) : ''
    const date = localDate(Date.now())
    if (op === 'PersonalReportDays') return reply({ personalReportDays: { data: day.listed ? [{ date }] : [] } })
    if (op === 'PersonalIntervalsForDate') return reply({ personalIntervalsForDate: { intervals: day.intervals ?? [] } })
    if (op === 'StartOrFinishButtonState') return reply({ startOrFinishDayButtonState: { isVisible: true, isStart: true } })
    return base(req)
  })
  const host = mockHost({ settings: { ...settings, autoEnabled: true, startTime: '00:00', workNorm: day.norm ?? '00:01', spreadMinutes: 0 }, secrets: { password: 'p' } })
  const worker = await mountWorker(main, { host })
  for (let i = 0; i < 200 && !host.data().storage.log; i++) await new Promise((r) => setTimeout(r, 10))
  await worker.deactivate()
  const { log, done } = host.data().storage as { log: { text: string }[]; done?: { in: boolean; failures: number } }
  return { marked: sent.includes('StartOrFinishDay'), log: log.map((l) => l.text).join('\n'), done }
}

test('a missed start is caught up on a working day, even after the check-out time', async () => {
  const r = await lateStart({ listed: true })
  assert.ok(r.marked)
  assert.match(r.log, /Auto check-in at/)
})

test('no auto start on a day that is not working', async () => {
  const r = await lateStart({ listed: false })
  assert.ok(!r.marked)
  assert.match(r.log, /Not a working day/)
})

test('no auto start over a day already worked', async () => {
  const r = await lateStart({ listed: true, intervals: [{ id: 1, startTime: '2026-12-14T09:00:00', endTime: '2026-12-14T18:00:00' }] })
  assert.ok(!r.marked)
  assert.match(r.log, /already started/)
})

test('no auto start when the norm cannot end before midnight', async () => {
  const r = await lateStart({ listed: true, norm: '23:59' })
  assert.ok(!r.marked)
  assert.match(r.log, /too late/)
})

test('no network does not use up the attempts', async () => {
  const r = await lateStart({ listed: true, offline: true })
  assert.match(r.log, /waits for wplan/)
  assert.ok(!r.done?.in && !r.done?.failures)
})
