import { assert, test } from 'orca/testing'
import { alignPlan, clockIn, due, duration, fitsDay, isWorkday, parseHm, planDay, recheckAt, wallToEpoch, worked } from './schedule'

const NOON = new Date(2026, 11, 14, 12, 0, 0).getTime()
const at = (h: number, m: number) => new Date(2026, 11, 14, h, m, 0).getTime()

test('parses HH:MM and refuses garbage', () => {
  assert.equal(parseHm('09:05'), 545)
  assert.equal(parseHm('24:00'), null)
  assert.equal(parseHm('9-00'), null)
})

test('plans marks inside the spread', () => {
  const low = planDay(NOON, '09:00', '08:30', 10, null, () => 0)
  const high = planDay(NOON, '09:00', '08:30', 10, null, () => 0.999999)
  assert.equal(low?.inAt, at(9, 0))
  assert.equal(low?.outAt, at(17, 30))
  assert.ok(high!.inAt <= at(9, 10) && high!.inAt > at(9, 9))
  assert.ok(high!.outAt <= at(17, 50) && high!.outAt > at(17, 48))
  assert.equal(planDay(NOON, '09:00', '00:00', 10, null), null)
})

test('rechecks after the rest of the norm plus a delay', () => {
  const H = 3600_000
  assert.equal(recheckAt(at(17, 30), 8.5 * H, 510, 10), null)
  assert.equal(recheckAt(at(17, 30), 8 * H, 510, 10, () => 0), at(18, 1))
  assert.ok(recheckAt(at(17, 30), 8 * H, 510, 10, () => 0.999999)! <= at(18, 11))
})

test('a day started by hand counts the norm from the real start', () => {
  const plan = planDay(NOON, '09:00', '08:30', 10, null, () => 0)!
  const open = [{ start: '2026-12-14T10:28:00', end: null }]
  const a = alignPlan(plan, open, null, NOON, 510, 10, () => 0)
  assert.equal(a.inAt, at(10, 28))
  assert.equal(a.outAt, at(18, 59))
  assert.equal(alignPlan(a, open, null, at(13, 0), 510, 10, () => 0.5), a)
  assert.equal(alignPlan(plan, [], null, NOON, 510, 10), plan)
})

test('a missed check-in stays due, check-out follows it', () => {
  const plan = planDay(NOON, '09:00', '09:00', 0, null)!
  const none = { date: plan.date, in: false, out: false, failures: 0 }
  assert.equal(due(at(8, 59), plan, none), null)
  assert.equal(due(at(9, 0), plan, none), 'in')
  assert.equal(due(at(12, 0), plan, { ...none, in: true }), null)
  assert.equal(due(at(23, 0), plan, none), 'in')
  assert.equal(due(at(18, 1), plan, { ...none, in: true }), 'out')
  assert.equal(due(at(18, 1), plan, { ...none, in: true, out: true }), null)
})

test('a working day is a listed day with no holiday and no absence', () => {
  const day = { date: '2026-12-14', isHoliday: false, isAbsence: false, startTime: null, endTime: null }
  assert.equal(isWorkday(day), true)
  assert.equal(isWorkday({ ...day, isHoliday: true }), false)
  assert.equal(isWorkday({ ...day, isAbsence: true }), false)
  assert.equal(isWorkday(undefined), false)
})

test('sums closed intervals and finds the running one', () => {
  const w = worked(
    [
      { start: '2026-12-14T09:00:00', end: '2026-12-14T12:30:00' },
      { start: '2026-12-14T13:00:00', end: null }
    ],
    null
  )
  assert.equal(duration(w.closedMs), '3h 30m')
  assert.equal(w.openSince, new Date('2026-12-14T13:00:00').getTime())
})

test('reads wplan wall-clock times in the wplan zone', () => {
  assert.equal(wallToEpoch('2026-12-14T09:00:00', 'Asia/Tbilisi'), Date.UTC(2026, 11, 14, 5, 0, 0))
  assert.equal(wallToEpoch('2026-07-01T09:00:00', 'Europe/Berlin'), Date.UTC(2026, 6, 1, 7, 0, 0))
  assert.equal(wallToEpoch('2026-12-14T09:00:00', 'Europe/Berlin'), Date.UTC(2026, 11, 14, 8, 0, 0))
  assert.equal(clockIn(Date.UTC(2026, 11, 14, 5, 7), 'Asia/Tbilisi'), '09:07')
})

test('plans in the wplan zone when asked', () => {
  const plan = planDay(Date.UTC(2026, 11, 14, 8, 0), '09:00', '09:00', 0, 'Asia/Tbilisi')!
  assert.equal(plan.date, '2026-12-14')
  assert.equal(plan.inAt, Date.UTC(2026, 11, 14, 5, 0))
  assert.equal(plan.outAt, Date.UTC(2026, 11, 14, 14, 0))
})

test('a day fits only when the norm and the spread end before midnight', () => {
  assert.equal(fitsDay(at(15, 18), 510, 10, null), true)
  assert.equal(fitsDay(at(15, 19), 510, 10, null), false)
  assert.equal(fitsDay(Date.UTC(2026, 11, 14, 12, 0), 510, 10, 'Asia/Tbilisi'), false)
})
