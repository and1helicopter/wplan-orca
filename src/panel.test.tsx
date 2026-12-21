import { assert, mockHost, mount, test } from 'orca/testing'
import type { State } from './protocol'
import { localDate } from './schedule'
import * as panel from './panel'

const base: State = {
  login: 'ivanov',
  user: 'Ivanov Ivan',
  button: { isVisible: true, isStart: true },
  auto: true,
  plan: { inAt: new Date(2026, 11, 14, 9, 3).getTime(), outAt: new Date(2026, 11, 14, 18, 7).getTime() },
  workday: true,
  intervals: [],
  timeZone: 'Asia/Tbilisi',
  planZone: null,
  error: null,
  log: []
}

const month = localDate(Date.now()).slice(0, 7)

test('checks in from the button', async () => {
  let marked: boolean | null = null
  const host = mockHost({
    requests: {
      'wplan.state': () => base,
      'wplan.mark': ({ isStart }) => {
        marked = isStart
        return { ...base, button: { isVisible: true, isStart: false } }
      },
      'wplan.calendar': () => ({ days: [] })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /^today in 09:03, out ~18:07 \(/ }))
  await view.press({ text: 'Check in' })
  assert.equal(marked, true)
  assert.ok(view.find({ text: 'Check out' }))
  assert.ok(view.find({ text: 'open site' }))
  await view.toggle({ label: 'Auto marks' })
  assert.equal(host.data().settings.autoEnabled, false)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('calendar shows every day of the month with its status', async () => {
  const host = mockHost({
    requests: {
      'wplan.state': () => base,
      'wplan.calendar': () => ({
        days: [
          { date: `${month}-01`, isHoliday: false, isAbsence: false, startTime: `${month}-01T09:01:00`, endTime: `${month}-01T18:05:00` },
          { date: `${month}-02`, isHoliday: true, isAbsence: false, startTime: null, endTime: null },
          { date: `${month}-03`, isHoliday: false, isAbsence: true, reason: 'Отпуск', startTime: null, endTime: null },
          { date: `${month}-04`, isHoliday: false, isAbsence: true, reason: 'Отпуск', startTime: null, endTime: null }
        ]
      })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '09:01' }))
  assert.ok(view.find({ text: '18:05' }))
  assert.ok(view.find({ text: 'hol' }))
  assert.ok(view.find({ text: '2: holiday' }))
  assert.ok(view.find({ text: '3-4: vacation' }))
  assert.equal(view.findAll({ text: 'vacation' }).length, 3)
  assert.ok(view.find({ text: 'sick - sick leave' }))
  assert.ok(view.findAll({ text: 'off' }).length > 0)
  assert.ok(view.find({ text: '28' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('settings menu saves auto marks and times', async () => {
  const host = mockHost({ requests: { 'wplan.state': () => base, 'wplan.calendar': () => ({ days: [] }) } })
  const view = await mount(panel, { host })
  await view.press({ label: 'Settings' })
  await view.toggle({ label: 'Auto check-in and check-out on working days' })
  await view.select({ label: 'Times below are on the clock of' }, 'wplan')
  await view.type({ label: 'Check-in time, HH:MM, Asia/Tbilisi' }, '10:00', { replace: true })
  assert.ok(view.find({ text: /^10:00 Asia\/Tbilisi = \d\d:\d\d / }))
  await view.press({ text: 'Save' })
  assert.equal(host.data().settings.autoEnabled, true)
  assert.equal(host.data().settings.startTime, '10:00')
  assert.equal(host.data().settings.scheduleZone, 'wplan')
  assert.ok(view.find({ text: 'Expected end of day: 18:30 - 18:50, Asia/Tbilisi' }))
  await view.type({ label: 'Work norm, HH:MM' }, '0:00', { replace: true })
  assert.ok(view.find({ text: 'Work norm: use HH:MM, more than 00:00' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('without a session shows the login form', async () => {
  let sent: unknown = null
  const host = mockHost({
    settings: { login: 'ivanov' },
    requests: {
      'wplan.state': () => ({ ...base, user: null, button: null, error: 'Not logged in' }),
      'wplan.login': (input) => {
        sent = input
        return { ...base, user: null, error: 'INVALID_USER_OR_PASSWORD' }
      }
    }
  })
  const view = await mount(panel, { host })
  await view.type({ label: 'Password' }, 'p')
  await view.press({ text: 'Log in' })
  assert.deepEqual(sent, { login: 'ivanov', password: 'p' })
  assert.ok(view.find({ text: 'INVALID_USER_OR_PASSWORD' }))
  await view.unmount()
})

test('shows a running timer for an open interval and closed time otherwise', async () => {
  const day = localDate(Date.now())
  const open = { ...base, timeZone: null, intervals: [{ start: `${day}T09:00:00`, end: `${day}T10:30:00` }, { start: `${day}T11:00:00`, end: null }] }
  const view = await mount(panel, { host: mockHost({ requests: { 'wplan.state': () => open, 'wplan.calendar': () => ({ days: [] }) } }) })
  assert.ok(view.find({ text: /^Worked today: / }))
  await view.unmount()

  const closed = { ...base, timeZone: null, intervals: [{ start: `${day}T09:00:00`, end: `${day}T17:45:00` }] }
  const view2 = await mount(panel, { host: mockHost({ requests: { 'wplan.state': () => closed, 'wplan.calendar': () => ({ days: [] }) } }) })
  assert.ok(view2.find({ text: 'Worked today: 8h 45m' }))
  assert.ok(view2.find({ text: '17:45' }))
  await view2.unmount()
})

test('shows the local and the wplan clock', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'wplan.state': () => base, 'wplan.calendar': () => ({ days: [] }) } }) })
  assert.ok(view.find({ text: ' Asia/Tbilisi' }))
  assert.ok(view.find({ text: 'Local ' }) || view.find({ text: /Local/ }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
