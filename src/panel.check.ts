// The worker cannot reach wplan in check; `working` stands in for it to show the timer and calendar.
import { defineCheck } from 'orca/testing'

const day = new Date().toISOString().slice(0, 10)
const month = day.slice(0, 7)

export default defineCheck({
  fresh: {},
  working: {
    requests: {
      'wplan.state': () => ({
        login: 'ivanov',
        user: 'Ivanov Ivan',
        button: { isVisible: true, isStart: false },
        auto: true,
        plan: { inAt: Date.now() - 4 * 3600_000, outAt: Date.now() + 4 * 3600_000 },
        workday: true,
        intervals: [{ start: `${day}T${new Date(Date.now() - 3 * 3600_000).toTimeString().slice(0, 8)}`, end: null }],
        timeZone: 'Asia/Tbilisi',
        planZone: null,
        error: null,
        log: []
      }),
      'wplan.calendar': () => ({
        days: [{ date: `${month}-01`, isHoliday: false, isAbsence: false, startTime: `${month}-01T10:26:20`, endTime: `${month}-01T19:01:59` }, { date: `${month}-02`, isHoliday: false, isAbsence: true, reason: 'Отпуск', startTime: null, endTime: null }]
      })
    }
  }
})
