// The panel <-> worker contract: src/panel.tsx and src/worker.ts both read it.
export {}

/** A day of personalReportDays: wplan lists only days with a work norm, days off are absent. */
export interface Day {
  date: string
  isHoliday: boolean
  isAbsence: boolean
  /** Personal day off (isPersonalHoliday), apart from calendar holidays. */
  isDayOff?: boolean
  /** Absence reason name from wplan, such as a vacation or sick leave. */
  reason?: string | null
  startTime: string | null
  endTime: string | null
}

export interface LogEntry {
  at: number
  text: string
  tone: 'neutral' | 'success' | 'danger'
}

/** A work interval of today in wplan wall-clock time; `end` is null while it runs. */
export interface Interval {
  start: string
  end: string | null
}

export interface State {
  login: string
  user: string | null
  button: { isVisible: boolean; isStart: boolean } | null
  auto: boolean
  plan: { inAt: number; outAt: number } | null
  /** Zone of the auto mark times; null is the machine's zone. */
  planZone: string | null
  workday: boolean | null
  intervals: Interval[]
  /** IANA zone set in wplan; its wall-clock times are in this zone. */
  timeZone: string | null
  error: string | null
  log: LogEntry[]
}

declare module 'orca' {
  interface PluginRequests {
    'wplan.state': { output: State }
    'wplan.login': { input: { login: string; password: string }; output: State }
    'wplan.mark': { input: { isStart: boolean }; output: State }
    'wplan.calendar': { input: { month: string }; output: { days: Day[] } }
  }
  interface PluginPanelEvents {
    'wplan.changed': State
  }
}
