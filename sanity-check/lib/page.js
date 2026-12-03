import { cell } from './sanity.js'

const BANDS = [['0-7', '0–7 days'], ['7-14', '7–14 days'], ['14-21', '14–21 days'], ['21-30', '21–30 days']]
const PAST = [['1-7', '1–7'], ['8-14', '8–14'], ['15-21', '15–21'], ['22-30', '22–30'], ['31-40', '31–40']]

function esc(value) {
  return String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]))
}

function longDate(iso) {
  const [year, month, day] = iso.split('-').map(Number)
  const formatted = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day, 12)))
  return formatted.replace(',', '')
}

function clock(iso) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(iso)).map((part) => [part.type, part.value]))
  const minute = parts.minute === '00' ? '' : `:${parts.minute}`
  return `${parts.hour}${minute}${parts.dayPeriod.replace(/\s/g, '').toLowerCase()}`
}

function stamp(iso) {
  return `${clock(iso)} UK, ${longDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)))} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric' }).format(new Date(iso))}`
}

function pastCell(group, kind) {
  const [num, den] = group[kind]
  if (!den && !group.all) return 'none'
  if (!den && kind === 'm') return 'none messaged'
  if (!den) return 'none'
  return cell(num, den)
}

function bandLine(report) {
  const ahead = []
  const behind = []
  for (const [key, label] of BANDS) {
    const messaged = report.table[key].m
    const hold = report.table[key].h
    if (!messaged[1] || !hold[1]) continue
    const side = messaged[0] / messaged[1] >= hold[0] / hold[1] ? ahead : behind
    side.push(label.replace(' days', ''))
  }
  const bits = []
  if (ahead.length) bits.push(`${ahead.join(' and ')} ${ahead.length === 1 ? 'is' : 'are'} ahead of the hold-out`)
  if (behind.length) bits.push(`${behind.join(' and ')} ${behind.length === 1 ? 'is' : 'are'} still behind`)
  return bits.join('. ')
}

function sendsSentence(report) {
  if (!report.sends.length) return 'No 0–14 messages have gone out.'
  const peak = Math.max(...report.sends.map((row) => row.count))
  const main = report.sends.filter((row) => row.count === peak)
  const also = report.sends.filter((row) => row.count >= peak * 0.5 && row.count !== peak)
  const named = (row) => `${longDate(row.day)} (${row.count})`
  const mainly = main.map(named).join(' and ')
  const extra = also.length ? `, with ${also.map((row) => `${row.count} more on ${longDate(row.day)}`).join(' and ')}` : ''
  const ages = main.map((row) => `the ${longDate(row.day)} sends have had about ${report.hel >= row.day ? Math.max(0, daysBetween(report.hel, row.day)) : 0} days`).join(' and ')
  return `The 0–14 messages went out mainly on ${mainly}${extra}. By this sync ${ages}.`
}

function daysBetween(later, earlier) {
  return Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86400000)
}

function verdict(report) {
  if (!report.checkDay) return 'The figure to read is the uplift.'
  const when = longDate(report.checkDay)
  if (report.beforeVerdict) {
    const where = bandLine(report)
    const from = longDate(new Date(Date.parse(`${report.checkDay}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10))
    return `The figure to read is still the uplift. Seven days after ${from} is ${when}. Until then, a messaged band still behind the hold-out is the short exposure.${where ? ` On this table, ${where}.` : ''}`
  }
  const messaged = report.early.m
  const hold = report.early.h
  const behind = messaged[1] && hold[1] && messaged[0] / messaged[1] < hold[0] / hold[1]
  if (behind) return `Seven days have passed since the main 0–14 sends (${when} was that mark). Messaged people at 0–14 are still behind the hold-out. That is a real gap.`
  return `Seven days have passed since the main 0–14 sends (${when} was that mark). Messaged people at 0–14 are not behind the hold-out.`
}

function moves(report) {
  return BANDS.map(([key, label]) => {
    const points = report.moves[key]
    return points == null ? null : `${label.replace(' days', '')} by about ${points}`
  }).filter(Boolean).join(', ')
}

function rows(pairs) {
  return pairs.map(([label, value]) => `<tr><td>${esc(label)}</td><td>${esc(value)}</td></tr>`).join('')
}

export function renderPage(report) {
  const sign = (value) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`
  const refreshed = stamp(new Date().toISOString())
  const bookingRows = report.bookings.length
    ? report.bookings.map((row) => `<tr><td>${esc(stamp(row.at))}</td><td>${esc(row.band ? row.band.replace('-', '–') + ' days' : '—')}</td><td>${row.messaged ? 'Messaged' : 'Not messaged'}</td><td>${row.left ? 'Also left the list' : 'Still a chat booking'}</td></tr>`).join('')
    : '<tr><td colspan="4">No confirmed chat bookings yet.</td></tr>'
  const syncNote = report.ok ? '' : ' The latest lead sync did not finish cleanly, so treat this copy carefully.'
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>K1 sanity check</title>
  <style>
    :root { color-scheme: light; }
    body { margin: 0; font: 16px/1.45 ui-sans-serif, system-ui, sans-serif; color: #18181b; background: #fafafa; }
    main { max-width: 920px; margin: 0 auto; padding: 28px 18px 64px; }
    h1 { font-size: 28px; letter-spacing: -0.03em; margin: 0 0 6px; }
    h2 { font-size: 18px; margin: 28px 0 8px; }
    p { margin: 8px 0; }
    .muted { color: #52525b; }
    .uplifts { display: grid; gap: 12px; margin: 18px 0; }
    .uplift { background: #fff; border: 1px solid #e4e4e7; border-radius: 12px; padding: 14px 16px; }
    .uplift strong { display: block; font-size: 28px; letter-spacing: -0.03em; }
    .wrap { overflow-x: auto; background: #fff; border: 1px solid #e4e4e7; border-radius: 12px; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #f4f4f5; white-space: nowrap; }
    th { font-size: 13px; color: #3f3f46; font-weight: 600; }
    tr:last-child td { border-bottom: 0; }
    button { height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid #d4d4d8; background: #fff; font: inherit; cursor: pointer; }
  </style>
</head>
<body>
<main>
  <h1>K1 sanity check</h1>
  <p class="muted">Reload this page to read it again. It is separate from the station dashboard. Times are UK.${esc(syncNote)}</p>
  <p><button type="button" onclick="location.reload()">Reload</button></p>

  <div class="uplifts">
    <div class="uplift"><span>Projection uplift</span><strong>${esc(sign(report.projection))} points</strong><span>Us ${report.us.toFixed(1)}%, published natural ${report.published}%.</span></div>
    <div class="uplift"><span>Clean uplift</span><strong>${esc(sign(report.cleanUplift))} points</strong><span>Cleaned natural ${report.cleaned.toFixed(1)}%, us ${report.us.toFixed(1)}%.</span></div>
  </div>

  <p>As of the lead sync at ${esc(stamp(report.asof))}. ${report.already} people who left in the published series had already been messaged. ${esc(verdict(report))}</p>

  <h2>Overall return, 0–30 days out when first seen</h2>
  <div class="wrap"><table>
    <thead><tr><th></th><th>Returned</th></tr></thead>
    <tbody>
      ${rows([['Messaged', cell(...report.overall.m)], ['Assigned', cell(...report.overall.a)], ['Hold-out', cell(...report.overall.h)]])}
    </tbody>
  </table></div>
  <p>Assigned is everyone in the band who is not hold-out, whether or not a message reached them. A leave before any message still counts there. Messaged is only the people a message reached.</p>

  <h2>By band at first seen</h2>
  <div class="wrap"><table>
    <thead><tr><th>Band</th><th>Messaged</th><th>Assigned</th><th>Hold-out</th></tr></thead>
    <tbody>
      ${BANDS.map(([key, label]) => `<tr><td>${label}</td><td>${esc(cell(...report.table[key].m))}</td><td>${esc(cell(...report.table[key].a))}</td><td>${esc(cell(...report.table[key].h))}</td></tr>`).join('')}
    </tbody>
  </table></div>

  <p>The hold-out has been countable since 4:11am UK on Tuesday 25 November, ${report.holdout.days} days ${report.holdout.hours} hours. ${esc(sendsSentence(report))} One hold-out return moves ${esc(moves(report))} points. ${report.mostlyMessaged ? 'In each of these bands most people have been messaged, and the ones still unmessaged are mostly people who booked before a message reached them.' : ''}</p>

  <h2>Past due, up to 40 days after the due date</h2>
  <p>This stays out of the published 69%.</p>
  <div class="wrap"><table>
    <thead><tr><th>Days past the due date</th><th>Messaged</th><th>Hold-out</th></tr></thead>
    <tbody>
      ${PAST.map(([key, label]) => `<tr><td>${label}</td><td>${esc(pastCell(report.past[key], 'm'))}</td><td>${esc(pastCell(report.past[key], 'h'))}</td></tr>`).join('')}
    </tbody>
  </table></div>
  <p>Overall in that 40-day window: messaged ${esc(cell(...report.pastAll.m))}, hold-out ${esc(cell(...report.pastAll.h))}.</p>

  <h2>Chat bookings</h2>
  <p>${report.bookings.length} confirmed chat ${report.bookings.length === 1 ? 'booking' : 'bookings'}. ${report.bookedLeft} of them also later left the list. A cancelled booking is left out.</p>
  <div class="wrap"><table>
    <thead><tr><th>When</th><th>Band at first seen</th><th></th><th></th></tr></thead>
    <tbody>${bookingRows}</tbody>
  </table></div>
  <p class="muted">This page was built at ${esc(refreshed)}.</p>
</main>
</body>
</html>`
}

export function renderError() {
  return `<!doctype html><html lang="en"><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>K1 sanity check</title><body style="font: 16px/1.45 ui-sans-serif, system-ui, sans-serif; padding: 28px"><h1>K1 sanity check</h1><p>The figures could not be loaded. Reload to try again.</p><p><button onclick="location.reload()">Reload</button></p></body></html>`
}
