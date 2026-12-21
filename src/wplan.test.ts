import { assert, test } from 'orca/testing'
import { WplanClient, type Cookies, type HttpRequest, type HttpResponse } from './wplan'

const invalidToken = JSON.stringify({ data: null, errors: [{ message: 'INVALID_TOKEN', extensions: { exception: { response: { errorCode: 16 } } } }] })

function stub(answers: ((req: HttpRequest) => HttpResponse)[]) {
  const sent: HttpRequest[] = []
  return {
    sent,
    transport: async (req: HttpRequest) => {
      sent.push(req)
      const next = answers.shift()
      if (!next) throw new Error(`unexpected ${req.method} ${req.path}`)
      return next(req)
    }
  }
}

const json = (data: unknown, setCookies: string[] = []) => () => ({ status: 200, setCookies, body: JSON.stringify({ data }) })

test('sends browser headers and the session cookie', async () => {
  const net = stub([json({ startOrFinishDayButtonState: { isVisible: true, isStart: true } })])
  const client = new WplanClient(
    { cookies: { 'connect.sid1': 'abc', 'XSRF-TOKEN': 'x1' }, saveCookies: async () => {}, credentials: async () => null },
    net.transport
  )
  assert.deepEqual(await client.buttonState(), { isVisible: true, isStart: true })
  const h = net.sent[0].headers
  assert.equal(net.sent[0].path, '/ru-RU/api/graphql')
  assert.match(h['User-Agent'], /Firefox/)
  assert.equal(h.Origin, 'https://wplan.office.lan')
  assert.equal(h['Content-Type'], 'application/json')
  assert.equal(h['X-Xsrf-Token'], 'x1')
  assert.match(h.Cookie, /connect\.sid1=abc/)
})

test('logs in again once on INVALID_TOKEN and keeps the new cookie', async () => {
  let saved: Cookies = {}
  const net = stub([
    () => ({ status: 200, setCookies: [], body: invalidToken }),
    () => ({ status: 200, setCookies: ['connect.sid1=new; Path=/; HttpOnly'], body: '<html>' }),
    json({ jwtLogin: { _id: '1', fio: 'Ivanov', login: 'ivanov' } }),
    json({ startOrFinishDay: true })
  ])
  const client = new WplanClient(
    { cookies: {}, saveCookies: async (c) => void (saved = c), credentials: async () => ({ login: 'ivanov', password: 'p' }) },
    net.transport
  )
  await client.mark(true)
  const login = JSON.parse(net.sent[2].body!)
  assert.equal(login.variables.username, 'ivanov@office.lan')
  assert.equal(login.variables.source, 1)
  assert.deepEqual(JSON.parse(net.sent[3].body!).variables, { isStart: true })
  assert.match(net.sent[3].headers.Cookie, /connect\.sid1=new/)
  assert.equal(saved['connect.sid1'], 'new')
})

test('without credentials an expired session is an auth error', async () => {
  const net = stub([() => ({ status: 200, setCookies: [], body: invalidToken })])
  const client = new WplanClient({ cookies: {}, saveCookies: async () => {}, credentials: async () => null }, net.transport)
  await assert.rejects(client.buttonState(), /Not logged in/)
})

test('days name absences, add vacation days wplan leaves out and tell a day off from a holiday', async () => {
  const day = { isHoliday: false, isHolidayByCalendar: false, isPersonalHoliday: false, isAbsence: false, startTime: null, endTime: null }
  const net = stub([
    json({
      personalReportDays: {
        data: [
          { ...day, date: '2026-12-21' },
          { ...day, date: '2026-12-29', isHoliday: true, isPersonalHoliday: true },
          { ...day, date: '2026-12-31', isHoliday: true, isHolidayByCalendar: true }
        ]
      }
    }),
    json({
      personalAbsences: {
        data: [
          { id: 1, startDate: '2026-12-22T00:00:00', endDate: '2026-12-24T00:00:00', reasonId: 3, reasonName: 'Отпуск' },
          { id: 2, startDate: '2026-11-01', endDate: '2026-11-02', reasonId: 3, reasonName: 'Отпуск' }
        ]
      }
    })
  ])
  const client = new WplanClient({ cookies: {}, saveCookies: async () => {}, credentials: async () => null }, net.transport)
  const days = await client.days('2026-12-01', '2026-12-31')
  assert.deepEqual(
    days.map((d) => [d.date, d.reason ?? null]),
    [['2026-12-21', null], ['2026-12-22', 'Отпуск'], ['2026-12-23', 'Отпуск'], ['2026-12-24', 'Отпуск'], ['2026-12-29', null], ['2026-12-31', null]]
  )
  assert.equal(days[1].isAbsence, true)
  assert.equal(days[4].isDayOff, true)
  assert.equal(days[5].isDayOff, false)
})
