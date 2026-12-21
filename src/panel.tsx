import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Collapsible,
  Heading,
  IconButton,
  Input,
  Link,
  plugin,
  read,
  Select,
  Row,
  Separator,
  set,
  settings,
  Slider,
  Stack,
  Switch,
  Text,
  update,
  type PanelContext
} from 'orca'
import type { Day, Interval, State } from './protocol'
import { clockIn, dateIn, dayStatus, duration, localDate, parseHm, wallToEpoch, worked, type DayStatus } from './schedule'

const state = atom<State | null>(null)
const busy = atom(false)
const showSettings = atom(false)
const month = atom(localDate(Date.now()).slice(0, 7))
const days = atom<Day[] | null>(null)
const calendarError = atom<string | null>(null)
const login = atom('')
const password = atom('')
const draft = atom({ autoEnabled: false, startTime: '09:00', workNorm: '08:30', spreadMinutes: 10, scheduleZone: 'local' })
const WPLAN_URL = 'https://wplan.office.lan/ru-RU/personal-data'
const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
const saved = atom<string | null>(null)
const now = atom(Date.now())

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const STATUS: Record<DayStatus, { label: string; short: string; tone: 'success' | 'neutral' | 'danger' | 'warning'; box: 'success' | 'none' | 'danger' | 'warning' }> = {
  work: { label: 'working day', short: 'work', tone: 'success', box: 'success' },
  off: { label: 'weekend', short: 'off', tone: 'neutral', box: 'none' },
  holiday: { label: 'holiday', short: 'hol', tone: 'danger', box: 'danger' },
  dayoff: { label: 'day off', short: 'dayoff', tone: 'danger', box: 'danger' },
  absence: { label: 'absence', short: 'abs', tone: 'warning', box: 'warning' }
}

// wplan names absences in Russian; the calendar speaks English. First match wins.
const REASONS: [RegExp, string, string][] = [
  [/без сохранения|за свой счет|за свой счёт/i, 'unpaid leave', 'unpaid'],
  [/декрет|по уходу/i, 'parental leave', 'parent'],
  [/больнич|болезн/i, 'sick leave', 'sick'],
  [/командиров/i, 'business trip', 'trip'],
  [/отгул|day off/i, 'day off', 'dayoff'],
  [/учеб|учёб/i, 'study leave', 'study'],
  [/удален|удалён|дистанц/i, 'remote', 'remote'],
  [/отпуск|vacation/i, 'vacation', 'vacation']
]

/** Every mark the calendar can show: day statuses and absence reasons, each short form once. */
const LEGEND: [string, string, (typeof STATUS)[DayStatus]['tone']][] = [
  ...Object.values(STATUS).map((s) => [s.short, s.label, s.tone] as [string, string, (typeof STATUS)[DayStatus]['tone']]),
  ...REASONS.map(([, label, short]) => [short, label, STATUS.absence.tone] as [string, string, (typeof STATUS)[DayStatus]['tone']])
].filter(([short], i, all) => all.findIndex(([s]) => s === short) === i)

/** English [label, short] for a wplan absence reason. */
function reasonEn(reason: string): [string, string] {
  const hit = REASONS.find(([re]) => re.test(reason))
  return hit ? [hit[1], hit[2]] : ['absence', 'abs']
}

function shiftMonth(value: string, by: number): string {
  const [y, m] = value.split('-').map(Number)
  return localDate(new Date(y, m - 1 + by, 1).getTime()).slice(0, 7)
}

function hm(at: number): string {
  return new Date(at).toTimeString().slice(0, 5)
}

function clock(value: string | null): string {
  const t = value ? /T(\d{2}:\d{2})/.exec(value) : null
  return t ? t[1] : ''
}

async function run(work: () => Promise<State>): Promise<void> {
  set(busy, true)
  try {
    set(state, await work())
  } finally {
    set(busy, false)
  }
}

async function loadCalendar(value: string): Promise<void> {
  set(month, value)
  set(days, null)
  set(calendarError, null)
  try {
    set(days, (await plugin.request('wplan.calendar', { month: value }, { timeoutMs: 60_000 })).days)
  } catch (e) {
    set(calendarError, e instanceof Error ? e.message : String(e))
  }
}

async function loadSettings(): Promise<void> {
  const s = await settings.get()
  set(draft, {
    autoEnabled: s.autoEnabled === true,
    startTime: String(s.startTime ?? '09:00'),
    workNorm: String(s.workNorm ?? '08:30'),
    spreadMinutes: Number(s.spreadMinutes ?? 10),
    scheduleZone: s.scheduleZone === 'wplan' ? 'wplan' : 'local'
  })
  set(login, String(s.login ?? ''))
}

function draftError(): string | null {
  const d = read(draft)
  const s = parseHm(d.startTime)
  if (s === null) return 'Check-in time: use HH:MM'
  if (!parseHm(d.workNorm)) return 'Work norm: use HH:MM, more than 00:00'
  return null
}

async function saveSettings(): Promise<void> {
  const d = read(draft)
  await settings.set('autoEnabled', d.autoEnabled)
  await settings.set('startTime', d.startTime.trim())
  await settings.set('workNorm', d.workNorm.trim())
  await settings.set('spreadMinutes', d.spreadMinutes)
  await settings.set('scheduleZone', d.scheduleZone)
  set(saved, `Saved at ${hm(Date.now())}`)
  await run(() => plugin.request('wplan.state', undefined, { timeoutMs: 60_000 }))
}

export function setup(ctx: PanelContext): void {
  // Clocks show minutes, so a tick every 15 s keeps them current.
  const clockTimer = setInterval(() => set(now, Date.now()), 15_000)
  ctx.signal.addEventListener('abort', () => clearInterval(clockTimer))
  ctx.subscriptions.push(plugin.on('wplan.changed', (s) => set(state, s)))
  void loadSettings()
  void run(() => plugin.request('wplan.state', undefined, { timeoutMs: 60_000 })).then(() => {
    if (read(state)?.user) void loadCalendar(read(month))
  })
}

function LoginForm() {
  return (
    <Stack gap="sm">
      <Input label="office.lan login" value={read(login)} onChange={(v) => set(login, v)} />
      <Input label="Password" type="password" value={read(password)} onChange={(v) => set(password, v)} />
      <Row>
        <Button
          disabled={read(busy) || !read(login) || !read(password)}
          onPress={async () => {
            await run(() => plugin.request('wplan.login', { login: read(login), password: read(password) }, { timeoutMs: 60_000 }))
            set(password, '')
            if (read(state)?.user) void loadCalendar(read(month))
          }}
        >
          Log in
        </Button>
      </Row>
    </Stack>
  )
}

/** Start plus norm (plus `extra` minutes) as HH:MM. */
function endOfDay(start: string, norm: string, extra = 0): string {
  const m = ((parseHm(start) ?? 0) + (parseHm(norm) ?? 0) + extra) % (24 * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "09:00 Asia/Tbilisi = 06:00 Europe/Budapest" for today, or null when the time is not valid. */
function converted(time: string, from: string | null, to: string | null): string | null {
  if (parseHm(time) === null || from === to) return null
  const at = wallToEpoch(`${dateIn(Date.now(), from)}T${time.trim().padStart(5, '0')}:00`, from)
  return `${time.trim()} ${from ?? LOCAL_ZONE} = ${clockIn(at, to)} ${to ?? LOCAL_ZONE}`
}

function SettingsMenu() {
  const d = read(draft)
  const error = draftError()
  const wplanZone = read(state)?.timeZone ?? null
  const from = d.scheduleZone === 'wplan' ? wplanZone : null
  const to = d.scheduleZone === 'wplan' ? null : wplanZone
  const zoneName = from ?? LOCAL_ZONE
  return (
    <Box padding="sm" radius="md" border background="card">
      <Stack gap="md">
        <Text weight="semibold">Settings</Text>
        <Switch label="Auto check-in and check-out on working days" checked={d.autoEnabled} onChange={(v) => set(draft, { ...d, autoEnabled: v })} />
        <Select
          label="Times below are on the clock of"
          value={d.scheduleZone}
          options={[
            { value: 'local', label: `This computer (${LOCAL_ZONE})` },
            { value: 'wplan', label: `wplan (${wplanZone ?? 'zone unknown'})`, disabled: !wplanZone }
          ]}
          onChange={(v) => set(draft, { ...d, scheduleZone: v })}
        />
        <Input label={`Check-in time, HH:MM, ${zoneName}`} value={d.startTime} invalid={parseHm(d.startTime) === null} onChange={(v) => set(draft, { ...d, startTime: v })} />
        {converted(d.startTime, from, to) ? <Text muted size="xs">{converted(d.startTime, from, to)}</Text> : null}
        <Input label="Work norm, HH:MM" value={d.workNorm} invalid={!parseHm(d.workNorm)} onChange={(v) => set(draft, { ...d, workNorm: v })} />
        {error ? null : <Text muted size="xs">{`Expected end of day: ${endOfDay(d.startTime, d.workNorm)} - ${endOfDay(d.startTime, d.workNorm, d.spreadMinutes * 2)}, ${zoneName}`}</Text>}
        <Slider label="Spread, minutes" min={0} max={60} step={1} showValue value={d.spreadMinutes} onChange={(v) => set(draft, { ...d, spreadMinutes: v })} />
        <Text muted size="xs">
          Check-in lands at a random moment within the spread after the set time. Check-out is tried after the norm plus a random delay; if wplan shows the norm is not worked yet, it waits the rest plus a delay. Works while Orca is open.
        </Text>
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <Row gap="sm">
          <Button disabled={error !== null || read(busy)} onPress={saveSettings}>
            Save
          </Button>
          {read(saved) ? (
            <Text muted size="sm">
              {read(saved)}
            </Text>
          ) : null}
        </Row>
        <Collapsible title="Account">
          <LoginForm />
        </Collapsible>
      </Stack>
    </Box>
  )
}

/** Closed time plus the running interval up to the panel clock; no wplan request. */
function workedMs(intervals: Interval[], zone: string | null): number {
  const w = worked(intervals, zone)
  return w.closedMs + (w.openSince === null ? 0 : Math.max(0, read(now) - w.openSince))
}

function Worked({ intervals, zone }: { intervals: Interval[]; zone: string | null }) {
  return <Text>{`Worked today: ${duration(workedMs(intervals, zone))}`}</Text>
}

function Clocks({ zone }: { zone: string | null }) {
  const at = read(now)
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <Row gap="md" wrap>
      <Text size="sm">
        {'Local '}
        <Text size="sm" weight="semibold">
          {clockIn(at, null)}
        </Text>
        <Text size="xs" muted>{` ${local}`}</Text>
      </Text>
      <Text size="sm">
        {'wplan '}
        <Text size="sm" weight="semibold">
          {zone ? clockIn(at, zone) : '--:--'}
        </Text>
        <Text size="xs" muted>{` ${zone ?? 'zone unknown'}`}</Text>
      </Text>
    </Row>
  )
}

function Mark({ s }: { s: State }) {
  return (
    <Stack gap="sm">
      <Text weight="semibold">{s.user}</Text>
      {s.button?.isVisible ? (
        <Row>
          <Button
            tone={s.button.isStart ? 'success' : 'warning'}
            icon={s.button.isStart ? 'play' : 'stop'}
            disabled={read(busy)}
            onPress={() => run(() => plugin.request('wplan.mark', { isStart: s.button?.isStart ?? true }))}
          >
            {s.button.isStart ? 'Check in' : 'Check out'}
          </Button>
        </Row>
      ) : (
        <Text muted>wplan shows no check-in button now</Text>
      )}
      <Worked intervals={s.intervals} zone={s.timeZone} />
      <Row gap="sm">
        <Switch
          label="Auto marks"
          checked={s.auto}
          disabled={read(busy)}
          onChange={async (v) => {
            await settings.set('autoEnabled', v)
            set(draft, { ...read(draft), autoEnabled: v })
            await run(() => plugin.request('wplan.state', undefined, { timeoutMs: 60_000 }))
          }}
        />
        {s.auto && s.plan ? (
          <Text muted size="sm">
            {s.workday === false
              ? 'not a working day'
              : `today in ${clockIn(s.plan.inAt, s.planZone)}, out ~${clockIn(s.plan.outAt, s.planZone)} (${s.planZone ?? LOCAL_ZONE})`}
          </Text>
        ) : null}
      </Row>
    </Stack>
  )
}

function Cell({ day, date, today, zone }: { day: Day | undefined; date: string; today: Interval[] | null; zone: string | null }) {
  const status = STATUS[dayStatus(day)]
  const start = clock(today?.[0]?.start ?? day?.startTime ?? null)
  const end = clock(today ? (today[today.length - 1]?.end ?? null) : (day?.endTime ?? null))
  const w = today ? worked(today, zone) : null
  return (
    <Box width="14%" padding="xs" radius="sm" background={status.box} border={date === localDate(Date.now()) ? 'accent' : true}>
      <Stack gap="none">
        <Text size="sm" weight={date === localDate(Date.now()) ? 'semibold' : 'regular'}>
          {String(Number(date.slice(8, 10)))}
        </Text>
        <Text size="xs" muted={!start}>
          {start || (day?.reason ? reasonEn(day.reason)[1] : status.short)}
        </Text>
        {today && w && w.openSince !== null ? (
          <Text size="xs" tone="success">
            {duration(workedMs(today, zone))}
          </Text>
        ) : (
          <Text size="xs">{end || ' '}</Text>
        )}
      </Stack>
    </Box>
  )
}

/** "22-26: vacation" for each run of listed non-working days with the same label. */
function offRanges(list: Day[]): string[] {
  const out: { from: string; to: string; label: string }[] = []
  for (const d of list) {
    const status = dayStatus(d)
    if (status === 'work' || status === 'off') continue
    const label = d.reason ? reasonEn(d.reason)[0] : STATUS[status].label
    const last = out[out.length - 1]
    const prev = new Date(`${d.date}T12:00:00`)
    prev.setDate(prev.getDate() - 1)
    if (last && last.label === label && last.to === localDate(prev.getTime())) last.to = d.date
    else out.push({ from: d.date, to: d.date, label })
  }
  const day = (iso: string) => String(Number(iso.slice(8, 10)))
  return out.map((r) => `${day(r.from)}${r.from === r.to ? '' : `-${day(r.to)}`}: ${r.label}`)
}

function Calendar() {
  const list = read(days)
  const intervals = read(state)?.intervals ?? []
  const value = read(month)
  const [y, m] = value.split('-').map(Number)
  const todayIso = localDate(Date.now())
  const byDate = new Map((list ?? []).map((d) => [d.date, d]))
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const last = new Date(y, m, 0).getDate()
  const dates: (string | null)[] = [...Array<null>(offset).fill(null)]
  for (let d = 1; d <= last; d++) dates.push(`${value}-${String(d).padStart(2, '0')}`)
  while (dates.length % 7 !== 0) dates.push(null)
  const weeks = Array.from({ length: dates.length / 7 }, (_, i) => dates.slice(i * 7, i * 7 + 7))
  const todayStatus = value === todayIso.slice(0, 7) && list ? STATUS[dayStatus(byDate.get(todayIso))] : null
  return (
    <Stack gap="sm">
      <Row justify="between">
        <IconButton icon="collapse" label="Previous month" onPress={() => loadCalendar(shiftMonth(value, -1))} />
        <Text weight="semibold">{`${MONTHS[m - 1]} ${y}`}</Text>
        <IconButton icon="expand" label="Next month" onPress={() => loadCalendar(shiftMonth(value, 1))} />
      </Row>
      {read(calendarError) ? <Callout tone="danger">{read(calendarError)}</Callout> : null}
      {list === null && !read(calendarError) ? <Text muted>Loading...</Text> : null}
      {list !== null ? (
        <Stack gap="xs">
          <Row gap="xs">
            {WEEKDAYS.map((w) => (
              <Box width="14%">
                <Text muted size="xs">
                  {w}
                </Text>
              </Box>
            ))}
          </Row>
          {weeks.map((week) => (
            <Row gap="xs">
              {week.map((date) => (date ? <Cell day={byDate.get(date)} date={date} today={date === todayIso && intervals.length > 0 ? intervals : null} zone={read(state)?.timeZone ?? null} /> : <Box width="14%" />))}
            </Row>
          ))}
          <Row gap="xs" wrap>
            {LEGEND.map(([short, label, tone]) => (
              <Badge tone={tone}>{short === label ? label : `${short} - ${label}`}</Badge>
            ))}
          </Row>
          {todayStatus ? <Text size="sm">{`Today: ${todayStatus.label}`}</Text> : null}
          {offRanges(list).map((r) => (
            <Text size="sm">{r}</Text>
          ))}
        </Stack>
      ) : null}
    </Stack>
  )
}

export default function Panel() {
  const s = read(state)
  if (!s) return <Text muted>Loading...</Text>
  return (
    <Stack gap="md">
      <Row justify="between">
        <Row gap="sm">
          <Heading>wplan</Heading>
          <Link href={WPLAN_URL}>open site</Link>
        </Row>
        <Row gap="xs">
          <IconButton icon="refresh" label="Refresh" disabled={read(busy)} onPress={() => run(() => plugin.request('wplan.state'))} />
          <IconButton icon="settings" label="Settings" variant={read(showSettings) ? 'solid' : 'ghost'} onPress={() => update(showSettings, (v) => !v)} />
        </Row>
      </Row>
      {s.error ? <Callout tone="danger">{s.error}</Callout> : null}
      {read(showSettings) ? <SettingsMenu /> : null}
      {s.user ? null : <LoginForm />}
      <Clocks zone={s.timeZone} />
      {s.user ? <Mark s={s} /> : null}
      {s.user ? <Separator /> : null}
      {s.user ? <Calendar /> : null}
      {s.log.length > 0 ? (
        <Collapsible title="Log">
          <Stack gap="xs">
            {s.log.slice(0, 20).map((e) => (
              <Text size="xs" tone={e.tone === 'neutral' ? undefined : e.tone}>
                {`${new Date(e.at).toLocaleString('ru-RU')}  ${e.text}`}
              </Text>
            ))}
          </Stack>
        </Collapsible>
      ) : null}
    </Stack>
  )
}
