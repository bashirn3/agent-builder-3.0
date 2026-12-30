// The sanity-check report. Aggregate figures only: no phones, plates, or names.

const ANCHOR = new Date('2026-11-25T04:11:58Z')
const FREEZE = '2026-11-24'
const DEAD_MIN = '2026-11-20'
const PUBLISHED = 69
const WIDTHS = [['21-30', 10], ['14-21', 7], ['7-14', 7], ['0-7', 7]]
const BAND_ORDER = ['0-7', '7-14', '14-21', '21-30']
const PAST = [['1-7', 1, 7], ['8-14', 8, 14], ['15-21', 15, 21], ['22-30', 22, 30], ['31-40', 31, 40]]
const PROJECT = 'wuejgskyjzuffqsgvunp'

const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000)
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

function parseTs(value) {
  if (!value) return null
  const stamp = new Date(String(value).replace(' ', 'T').replace(/\+00$/, 'Z'))
  return Number.isNaN(stamp.getTime()) ? null : stamp
}

const helsinkiFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit' })

function helsinkiDay(date) {
  return helsinkiFormat.format(date)
}

const dayStarts = new Map()

function helsinkiStart(day) {
  if (!dayStarts.has(day)) {
    const guess = Date.parse(`${day}T00:00:00Z`) - 2 * 3600000
    dayStarts.set(day, helsinkiDay(new Date(guess - 1)) === day ? guess - 3600000 : guess)
  }
  return dayStarts.get(day)
}

function bandOf(days) {
  if (days < 0) return 'overdue'
  if (days < 7) return '0-7'
  if (days < 14) return '7-14'
  if (days < 21) return '14-21'
  if (days < 31) return '21-30'
  return '31+'
}

function oneDecimal(value) {
  return (Math.round(value * 10) / 10).toFixed(1)
}

function rate(num, den) {
  if (!den) return null
  return Number(oneDecimal((num / den) * 100))
}

export function cell(num, den) {
  if (!den) return 'none'
  return `${num} of ${den} (${oneDecimal((num / den) * 100)}%)`
}

function naturalMember(row) {
  if (!row.firstSeen || row.firstSeen > FREEZE) return false
  if (!row.deadline || row.deadline < DEAD_MIN) return false
  if (dayDiff(row.deadline, FREEZE) >= 31) return false
  const sentBefore = row.sentAt && row.sentAt < ANCHOR
  return row.holdout || !sentBefore
}

// Observed time runs from `from` to `to`, stops at the end of the deadline day, and each Helsinki day
// counts in the band for that day's days-to-deadline. A leave counts only on or before the deadline day.
function observe(deadline, from, to, leftAt) {
  const stop = Math.min(to.getTime(), helsinkiStart(addDays(deadline, 1)))
  const spans = []
  let at = from.getTime()
  let day = helsinkiDay(from)
  while (at < stop) {
    const next = Math.min(stop, helsinkiStart(addDays(day, 1)))
    spans.push([bandOf(dayDiff(deadline, day)), (next - at) / 86400000])
    at = next
    day = addDays(day, 1)
  }
  const leftDay = leftAt ? helsinkiDay(leftAt) : null
  const left = leftDay && leftDay <= deadline ? bandOf(dayDiff(deadline, leftDay)) : null
  return { spans, left }
}

const WATCH_FROM = new Date(ANCHOR.getTime() - 86400000)

function naturalExposure(row, asof) {
  if (row.leftAt && row.leftAt < ANCHOR) {
    const leftDay = helsinkiDay(row.leftAt)
    if (leftDay > row.deadline) return { spans: [], left: null }
    const band = bandOf(dayDiff(row.deadline, leftDay))
    return { spans: [[band, 1]], left: band }
  }
  const leftBy = Boolean(row.leftAt && row.leftAt <= asof)
  return observe(row.deadline, WATCH_FROM, leftBy ? row.leftAt : asof, leftBy ? row.leftAt : null)
}

function usMember(row) {
  if (row.holdout || !row.sentAt || !row.firstSeen || !row.deadline) return false
  return dayDiff(row.deadline, row.firstSeen) < 31
}

function usExposure(row, asof) {
  const leftBy = Boolean(row.leftAt && row.leftAt > row.sentAt && row.leftAt <= asof)
  return observe(row.deadline, row.sentAt, leftBy ? row.leftAt : asof, leftBy ? row.leftAt : null)
}

function cleanedExposure(row, asof) {
  if (row.sentAt && row.sentAt >= ANCHOR) {
    if (row.leftAt && row.leftAt <= row.sentAt) return naturalExposure(row, asof)
    return observe(row.deadline, WATCH_FROM, row.sentAt < asof ? row.sentAt : asof, null)
  }
  return naturalExposure(row, asof)
}

function compound(rows, member, exposure, asof) {
  const buckets = Object.fromEntries(WIDTHS.map(([name]) => [name, { leavers: 0, days: 0 }]))
  for (const row of rows) {
    if (!member(row)) continue
    const { spans, left } = exposure(row, asof)
    for (const [band, days] of spans) if (buckets[band]) buckets[band].days += days
    if (left && buckets[left]) buckets[left].leavers += 1
  }
  let survival = 1
  const steps = []
  for (const [name, width] of WIDTHS) {
    const bucket = buckets[name]
    const hazard = bucket.days ? bucket.leavers / bucket.days : 0
    survival *= (1 - hazard) ** width
    steps.push({ band: name, leavers: bucket.leavers, cum: Number(oneDecimal((1 - survival) * 100)) })
  }
  return { total: Number(oneDecimal((1 - survival) * 100)), steps }
}

function bump(cell, hit) {
  cell[1] += 1
  if (hit) cell[0] += 1
}

function emptyCells() {
  return { m: [0, 0], a: [0, 0], h: [0, 0], waiting: 0 }
}

export function buildReport(sync, leadRows, sendRows, outreachRows = []) {
  const asof = parseTs(sync.last_ok_at)
  if (!asof) throw new Error('missing_sync')
  const hel = helsinkiDay(asof)
  const rows = leadRows.map((raw) => {
    const leftOn = raw.left_on ? String(raw.left_on).slice(0, 10) : null
    let leftAt = parseTs(raw.left_at)
    if (!leftAt && leftOn) leftAt = parseTs(`${leftOn}T21:59:59Z`)
    return {
      firstSeen: raw.first_seen ? String(raw.first_seen).slice(0, 10) : null,
      deadline: raw.deadline ? String(raw.deadline).slice(0, 10) : null,
      holdout: Boolean(raw.holdout),
      leftOn,
      sentAt: parseTs(raw.sent_at),
      leftAt,
      bookedAt: parseTs(raw.booked_at),
    }
  })

  const chatBooked = (row) => Boolean(row.bookedAt && row.bookedAt <= asof)
  const us = compound(rows, usMember, usExposure, asof)
  const cleaned = compound(rows, naturalMember, cleanedExposure, asof)
  const already = rows.filter((row) => naturalMember(row) && row.leftAt && row.leftAt <= asof && row.sentAt).length

  const table = Object.fromEntries(['overdue', ...BAND_ORDER, '31+'].map((band) => [band, emptyCells()]))
  for (const row of rows) {
    if (!row.firstSeen || !row.deadline) continue
    const band = bandOf(dayDiff(row.deadline, row.firstSeen))
    const back = Boolean(row.leftOn) || (!row.holdout && chatBooked(row))
    const messaged = Boolean(row.sentAt) && !row.holdout
    const hold = row.holdout && !row.sentAt
    if (messaged) bump(table[band].m, back)
    else if (hold) bump(table[band].h, back)
    if (!row.holdout) bump(table[band].a, back)
    if (!row.holdout && !row.sentAt) table[band].waiting += 1
  }

  const overall = { m: [0, 0], a: [0, 0], h: [0, 0] }
  const early = { m: [0, 0], h: [0, 0] }
  for (const band of BAND_ORDER) {
    for (const key of ['m', 'a', 'h']) {
      overall[key][0] += table[band][key][0]
      overall[key][1] += table[band][key][1]
    }
  }
  for (const band of ['0-7', '7-14']) {
    early.m[0] += table[band].m[0]
    early.m[1] += table[band].m[1]
    early.h[0] += table[band].h[0]
    early.h[1] += table[band].h[1]
  }

  const past = Object.fromEntries(PAST.map(([name]) => [name, { a: [0, 0], h: [0, 0], all: 0 }]))
  const pastAll = { a: [0, 0], h: [0, 0], all: 0 }
  for (const row of rows) {
    if (!row.deadline) continue
    const pastDays = dayDiff(hel, row.deadline)
    if (pastDays < 1 || pastDays > 40) continue
    pastAll.all += 1
    const slot = PAST.find(([, lo, hi]) => pastDays >= lo && pastDays <= hi)
    if (!slot) continue
    const bucket = past[slot[0]]
    bucket.all += 1
    const back = Boolean(row.leftOn) || (!row.holdout && chatBooked(row))
    if (!row.holdout) bump(bucket.a, back), bump(pastAll.a, back)
    else if (row.holdout && !row.sentAt) bump(bucket.h, back), bump(pastAll.h, back)
  }

  const sends = sendRows
    .map((row) => ({ day: String(row.day), count: Number(row.messages) }))
    .sort((a, b) => a.day.localeCompare(b.day))
  const peak = sends.reduce((max, row) => Math.max(max, row.count), 0)
  const mainDays = sends.filter((row) => row.count === peak)
  const checkDay = mainDays.length ? addDays(mainDays[mainDays.length - 1].day, 7) : null

  const booked = rows.filter((row) => !row.holdout && row.sentAt && (row.leftOn || chatBooked(row))).length
  const firstSendDay = rows.reduce((min, row) => {
    if (!usMember(row)) return min
    const d = helsinkiDay(row.sentAt)
    return !min || d < min ? d : min
  }, null)
  const minDay = addDays(FREEZE, 1)
  const startDay = firstSendDay && firstSendDay <= hel ? (firstSendDay < minDay ? minDay : firstSendDay) : addDays(hel, -6)
  const spanDays = Math.max(0, dayDiff(hel, startDay))
  const series = []
  for (let offset = spanDays; offset >= 0; offset -= 1) {
    const day = addDays(hel, -offset)
    const at = offset === 0 ? asof : new Date(`${day}T21:59:59Z`)
    const u = offset === 0 ? us.total : compound(rows, (row) => usMember(row) && row.sentAt <= at, usExposure, at).total
    const c = offset === 0 ? cleaned.total : compound(rows, naturalMember, cleanedExposure, at).total
    const b = offset === 0 ? booked : rows.filter((row) => !row.holdout && row.sentAt && row.sentAt <= at && ((row.leftAt && row.leftAt <= at) || (row.bookedAt && row.bookedAt <= at))).length
    series.push({ day, us: u, cleaned: c, booked: b })
  }

  const bookings = rows
    .filter((row) => row.bookedAt && row.bookedAt <= asof)
    .sort((a, b) => b.bookedAt - a.bookedAt)
    .map((row) => ({
      at: row.bookedAt.toISOString(),
      band: row.firstSeen && row.deadline ? bandOf(dayDiff(row.deadline, row.firstSeen)) : null,
      messaged: Boolean(row.sentAt) && !row.holdout,
      left: Boolean(row.leftOn),
    }))

  return {
    ok: sync.ok === true,
    asof: asof.toISOString(),
    hel,
    us: us.total,
    cleaned: cleaned.total,
    published: PUBLISHED,
    projection: Number(oneDecimal(us.total - PUBLISHED)),
    cleanUplift: Number(oneDecimal(us.total - cleaned.total)),
    already,
    table,
    overall,
    early,
    past,
    pastAll,
    sends,
    outreach_days: outreachRows.map((row) => ({ day: String(row.day), delivered: Number(row.delivered), reminded: Number(row.reminded) })),
    checkDay,
    beforeVerdict: checkDay ? hel < checkDay : true,
    mostlyMessaged: BAND_ORDER.every((band) => table[band].m[1] > table[band].waiting),
    moves: Object.fromEntries(BAND_ORDER.map((band) => [band, table[band].h[1] ? Math.round(100 / table[band].h[1]) : null])),
    holdout: { days: Math.floor((asof - ANCHOR) / 86400000), hours: Math.floor(((asof - ANCHOR) / 3600000) % 24) },
    bookings,
    bookedLeft: bookings.filter((row) => row.left).length,
    booked,
    bookedChat: bookings.length,
    series,
  }
}

export async function loadReport(token) {
  const query = async (sql) => {
    const response = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'k1-sanity' },
      body: JSON.stringify({ query: sql }),
    })
    if (!response.ok) throw new Error('query_failed')
    return response.json()
  }
  const [settings, leads, sends, outreach] = await Promise.all([
    query("select value from k1_prod_settings where key = 'lead_sync'"),
    query(`
      with msgs as (
        select lead_id, min(sent_at) as sent_at
        from k1_prod_messages_out
        where env = 'live' and sent_at is not null and status in ('sent','delivered','read')
        group by lead_id
      ),
      lefts as (
        select lead_id, min(happened_at) as left_at
        from k1_prod_timing
        where env = 'live' and kind = 'left_list'
        group by lead_id
      ),
      books as (
        select lead_id, min(created_at) as booked_at
        from k1_prod_bookings
        where env = 'live' and status is distinct from 'cancelled'
        group by lead_id
      )
      select l.first_seen_on::text as first_seen, l.deadline::text as deadline, l.holdout,
             l.left_list_on::text as left_on, m.sent_at, t.left_at, b.booked_at
      from k1_prod_leads l
      left join msgs m on m.lead_id = l.id
      left join lefts t on t.lead_id = l.id
      left join books b on b.lead_id = l.id
      where l.env = 'live'
    `),
    query(`
      select to_char(m.sent_at at time zone 'Europe/Helsinki', 'YYYY-MM-DD') as day, count(*) as messages
      from k1_prod_messages_out m
      join k1_prod_leads l on l.id = m.lead_id
      where m.env = 'live' and l.env = 'live'
        and m.sent_at is not null and m.status in ('sent','delivered','read')
        and l.holdout is not true
        and l.first_seen_on is not null and l.deadline is not null
        and (l.deadline - l.first_seen_on) >= 0
        and (l.deadline - l.first_seen_on) < 14
      group by 1
    `),
    query(`
      select to_char(sent_at at time zone 'Europe/Helsinki', 'YYYY-MM-DD') as day,
             count(*) as delivered,
             count(*) filter (where step like 'reminder%') as reminded
      from k1_prod_messages_out
      where env = 'live' and sent_at is not null and status in ('sent','delivered','read')
      group by 1
      order by 1
    `),
  ])
  return buildReport(settings[0].value, leads, sends, outreach)
}
