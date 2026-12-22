import { randomBytes, randomUUID } from 'node:crypto'
import { request } from 'node:https'
import * as tls from 'node:tls'
import type { Day, Interval } from './protocol'
import { localDate } from './schedule'

export const ORIGIN = 'https://wplan.office.lan'
const GRAPHQL = '/ru-RU/api/graphql'
const PAGE = `${ORIGIN}/ru-RU/personal-data`
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
const OFFILAN_SOURCE = 1

/** YYYY-MM-DD of a wplan date; a time with a zone is read on this machine's calendar. */
function dayOf(value: string): string {
  return /(Z|[+-]\d\d:?\d\d)$/.test(value) ? localDate(new Date(value).getTime()) : value.slice(0, 10)
}

export interface HttpRequest {
  method: 'GET' | 'POST'
  path: string
  headers: Record<string, string>
  body?: string
}

export interface HttpResponse {
  status: number
  setCookies: string[]
  body: string
}

export type Transport = (req: HttpRequest) => Promise<HttpResponse>
export type Cookies = Record<string, string>

export class WplanError extends Error {
  constructor(
    message: string,
    readonly auth = false
  ) {
    super(message)
  }
}

/** The request got no answer: no network or VPN. */
export class OfflineError extends Error {}

export interface Session {
  cookies: Cookies
  saveCookies(cookies: Cookies): Promise<void>
  credentials(): Promise<{ login: string; password: string } | null>
}

// wplan.office.lan is signed by the corporate CA, which only the Windows store trusts.
function trustedCas(): string[] | undefined {
  const get = (tls as { getCACertificates?: (kind: string) => string[] }).getCACertificates
  return get ? [...get('default'), ...get('system')] : undefined
}

const UNREACHABLE = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', 'ENETUNREACH'])

export const httpsTransport: Transport = (req) =>
  new Promise((resolve, reject) => {
    const r = request(
      `${ORIGIN}${req.path}`,
      { method: req.method, headers: req.headers, ca: trustedCas(), timeout: 30_000 },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            setCookies: res.headers['set-cookie'] ?? [],
            body: Buffer.concat(chunks).toString('utf8')
          })
        )
      }
    )
    r.on('timeout', () => r.destroy(new Error('wplan did not answer in 30 s')))
    r.on('error', (e: Error & { code?: string }) =>
      reject(UNREACHABLE.has(e.code ?? '') ? new Error('wplan.office.lan is unreachable: check the VPN or office network') : e)
    )
    if (req.body !== undefined) r.write(req.body)
    r.end()
  })

function traceparent(): string {
  return `00-${randomUUID().replace(/-/g, '')}-${randomBytes(8).toString('hex')}-01`
}

interface GqlError {
  message?: string
  extensions?: { exception?: { response?: { errorCode?: number; statusCode?: number } }; response?: { statusCode?: number } }
}

const INVALID_TOKEN = 16

function isAuthError(e: GqlError): boolean {
  return (
    e.message === 'INVALID_TOKEN' ||
    e.extensions?.exception?.response?.errorCode === INVALID_TOKEN ||
    e.extensions?.exception?.response?.statusCode === 401 ||
    e.extensions?.response?.statusCode === 401
  )
}

export class WplanClient {
  private cookies: Cookies

  constructor(
    private readonly session: Session,
    private readonly transport: Transport = httpsTransport
  ) {
    this.cookies = { NEXT_LOCALE: 'ru-RU', ...session.cookies }
  }

  private headers(extra: Record<string, string>): Record<string, string> {
    return {
      'User-Agent': USER_AGENT,
      Accept: '*/*',
      'Accept-Language': 'ru-RU,ru;q=0.8,en-US;q=0.5,en;q=0.3',
      Cookie: Object.entries(this.cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
      ...extra
    }
  }

  private async send(req: HttpRequest): Promise<HttpResponse> {
    const res = await this.transport(req).catch((e: Error) => {
      throw new OfflineError(e.message)
    })
    if (res.setCookies.length > 0) {
      for (const line of res.setCookies) {
        const pair = line.split(';')[0]
        const eq = pair.indexOf('=')
        if (eq > 0) this.cookies[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim()
      }
      await this.session.saveCookies({ ...this.cookies })
    }
    return res
  }

  private async post(operationName: string, query: string, variables: object): Promise<unknown> {
    const body = JSON.stringify({ operationName, variables, query })
    const res = await this.send({
      method: 'POST',
      path: GRAPHQL,
      body,
      headers: this.headers({
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Referer: PAGE,
        'X-Xsrf-Token': this.cookies['XSRF-TOKEN'] ?? '',
        'X-Request-ID': randomUUID(),
        traceparent: traceparent(),
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin'
      })
    })
    if (res.status === 401) throw new WplanError('INVALID_TOKEN', true)
    let json: { data?: unknown; errors?: GqlError[] }
    try {
      json = JSON.parse(res.body)
    } catch {
      throw new WplanError(`wplan answered HTTP ${res.status}`)
    }
    const errors = json.errors ?? []
    if (errors.some(isAuthError)) throw new WplanError('INVALID_TOKEN', true)
    if (errors.length > 0) throw new WplanError(errors[0].message ?? 'wplan error')
    return json.data
  }

  private async call<T>(operationName: string, query: string, variables: object = {}): Promise<T> {
    try {
      return (await this.post(operationName, query, variables)) as T
    } catch (e) {
      if (!(e instanceof WplanError && e.auth)) throw e
      await this.login()
      return (await this.post(operationName, query, variables)) as T
    }
  }

  async login(): Promise<string> {
    const creds = await this.session.credentials()
    if (!creds) throw new WplanError('Not logged in: enter login and password in the panel settings.', true)
    // A browser opens the sign-in page first and gets its cookies there.
    await this.send({
      method: 'GET',
      path: '/ru-RU/sign-in',
      headers: this.headers({ Accept: 'text/html,application/xhtml+xml', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate' })
    })
    const data = (await this.post(
      'Login',
      'mutation Login($username: String!, $password: String!, $twoFactorCode: String, $accessToken2Fa: String, $code: String, $redirectUri: String, $source: Float) { jwtLogin(username: $username, password: $password, twoFactorCode: $twoFactorCode, accessToken2Fa: $accessToken2Fa, code: $code, redirectUri: $redirectUri, source: $source) { _id fio login } }',
      {
        username: `${creds.login.trim()}@office.lan`,
        password: creds.password,
        accessToken2Fa: '',
        twoFactorCode: '',
        code: '',
        redirectUri: '',
        source: OFFILAN_SOURCE
      }
    )) as { jwtLogin: { fio: string } | null }
    if (!data?.jwtLogin) throw new WplanError('Login failed', true)
    return data.jwtLogin.fio
  }

  async currentUser(): Promise<string> {
    const data = await this.call<{ currentUser: { fio: string } | null }>(
      'GetCurrentUser',
      'query GetCurrentUser { currentUser { _id fio login } }'
    )
    if (data.currentUser) return data.currentUser.fio
    return this.login()
  }

  async buttonState(): Promise<{ isVisible: boolean; isStart: boolean }> {
    const data = await this.call<{ startOrFinishDayButtonState: { isVisible: boolean; isStart: boolean } }>(
      'StartOrFinishButtonState',
      'query StartOrFinishButtonState { startOrFinishDayButtonState { isVisible isStart } }'
    )
    return data.startOrFinishDayButtonState
  }

  async mark(isStart: boolean): Promise<void> {
    await this.call(
      'StartOrFinishDay',
      'mutation StartOrFinishDay($isStart: Boolean!) { startOrFinishDay(isStart: $isStart) }',
      { isStart }
    )
  }

  async timeZone(): Promise<string | null> {
    const data = await this.call<{ workerStartInfo: { timeZoneIanaName: string | null } }>(
      'WorkerStartInfo',
      'query WorkerStartInfo { workerStartInfo { workerId timeZoneIanaName } }'
    )
    return data.workerStartInfo.timeZoneIanaName || null
  }

  async intervals(date: string): Promise<Interval[]> {
    const data = await this.call<{ personalIntervalsForDate: { intervals: { startTime: string; endTime: string | null }[] } }>(
      'PersonalIntervalsForDate',
      'query PersonalIntervalsForDate($date: String!) { personalIntervalsForDate(date: $date) { intervals { id startTime endTime } } }',
      { date }
    )
    return data.personalIntervalsForDate.intervals
      .map((i) => ({ start: i.startTime, end: i.endTime ?? null }))
      .sort((x, y) => x.start.localeCompare(y.start))
  }

  /** Absences (vacation, sick leave...) overlapping the range; empty when wplan refuses them. */
  async absences(startDate: string, endDate: string): Promise<{ start: string; end: string; reason: string }[]> {
    const data = await this.call<{ personalAbsences: { data: { startDate: string; endDate: string; reasonName: string | null }[] } }>(
      'PersonalAbsences',
      'query PersonalAbsences($pageSize: Float!, $currentPage: Float, $startDate: String, $endDate: String) { personalAbsences(pageSize: $pageSize, currentPage: $currentPage, startDate: $startDate, endDate: $endDate) { data { id startDate endDate reasonId reasonName } } }',
      { pageSize: 100, currentPage: 1, startDate, endDate }
    ).catch(() => ({ personalAbsences: { data: [] } }))
    return (data?.personalAbsences?.data ?? [])
      .map((a) => ({ start: dayOf(a.startDate), end: dayOf(a.endDate ?? a.startDate), reason: a.reasonName ?? 'absence' }))
      .filter((a) => a.start <= endDate && a.end >= startDate)
  }

  async days(startDate: string, endDate: string): Promise<Day[]> {
    const data = await this.call<{ personalReportDays: { data: (Day & Record<string, unknown>)[] } }>(
      'PersonalReportDays',
      'query PersonalReportDays($pageSize: Float!, $currentPage: Float, $startDate: String!, $endDate: String!, $orderBy: String) { personalReportDays(pageSize: $pageSize, currentPage: $currentPage, startDate: $startDate, endDate: $endDate, orderBy: $orderBy) { data { date isHoliday isHolidayByCalendar isPersonalHoliday isAbsence startTime endTime } } }',
      { pageSize: 62, currentPage: 1, startDate, endDate }
    )
    const absences = await this.absences(startDate, endDate)
    const reasonOf = (date: string) => absences.find((a) => a.start <= date && date <= a.end)?.reason ?? null
    const days: Day[] = data.personalReportDays.data.map((d) => ({
      date: String(d.date).slice(0, 10),
      isHoliday: Boolean(d.isHoliday || d.isHolidayByCalendar || d.isPersonalHoliday),
      isDayOff: Boolean(d.isPersonalHoliday && !d.isHolidayByCalendar),
      isAbsence: Boolean(d.isAbsence),
      reason: reasonOf(String(d.date).slice(0, 10)),
      startTime: d.startTime ?? null,
      endTime: d.endTime ?? null
    }))
    // wplan leaves vacation days out of the report (no work norm); add them so the calendar names them.
    for (const a of absences)
      for (let at = new Date(`${a.start}T12:00:00`); localDate(at.getTime()) <= a.end; at.setDate(at.getDate() + 1)) {
        const date = localDate(at.getTime())
        if (date >= startDate && date <= endDate && !days.some((d) => d.date === date))
          days.push({ date, isHoliday: false, isAbsence: true, reason: a.reason, startTime: null, endTime: null })
      }
    return days.sort((x, y) => x.date.localeCompare(y.date))
  }
}
