import { cell } from './sanity.js'

const BANDS = [['0-7', '0–7 days'], ['7-14', '7–14 days'], ['14-21', '14–21 days'], ['21-30', '21–30 days']]
const PAST = [['1-7', '1–7'], ['8-14', '8–14'], ['15-21', '15–21'], ['22-30', '22–30'], ['31-40', '31–40']]

function esc(value) {
  return String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]))
}

export function longDate(iso) {
  const [year, month, day] = iso.split('-').map(Number)
  const formatted = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day, 12)))
  return formatted.replace(',', '')
}

function clock(iso, zone = 'Europe/London') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(iso)).map((part) => [part.type, part.value]))
  const minute = parts.minute === '00' ? '' : `:${parts.minute}`
  return `${parts.hour}${minute}${parts.dayPeriod.replace(/\s/g, '').toLowerCase()}`
}

function stamp(iso, zone = 'Europe/London', label = 'UK') {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
  const year = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric' }).format(new Date(iso))
  return `${clock(iso, zone)} ${label}, ${longDate(day)} ${year}`
}

const pct = (value) => `${value.toFixed(1)}%`
const plain = (group, kind) => (group[kind][1] ? cell(...group[kind]) : 'none')

function table(headers, rows) {
  return `<div class="wrap"><table>
    <thead><tr>${headers.map((label) => `<th>${esc(label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((value) => `<td>${esc(value)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`
}

export function renderPage(report) {
  const refreshed = stamp(new Date().toISOString())
  const syncNote = report.ok ? '' : '<p class="muted">The latest lead sync did not finish cleanly, so treat this copy carefully.</p>'
  const upcoming = BANDS.map(([key, label]) => [label, plain(report.table[key], 'a'), plain(report.table[key], 'h')])
  const past = PAST.map(([key, label]) => [label, plain(report.past[key], 'm'), plain(report.past[key], 'h')])
  const bookings = report.bookings.map((row) => [
    stamp(row.at),
    row.band ? `${row.band.replace('-', '–')} days` : '—',
    row.messaged ? 'Messaged' : 'Not messaged',
    row.left ? 'Also left the list' : 'Still a chat booking',
  ])
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>K1 sanity check</title>
  <style>
    :root { color-scheme: light; }
    body { margin: 0; font: 16px/1.45 ui-sans-serif, system-ui, sans-serif; color: #18181b; background: #fafafa; }
    main { max-width: 760px; margin: 0 auto; padding: 28px 18px 64px; }
    h1 { font-size: 28px; letter-spacing: -0.03em; margin: 0 0 6px; }
    h2 { font-size: 18px; margin: 28px 0 8px; }
    p { margin: 8px 0; }
    .lead { font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
    .muted { color: #52525b; }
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
  <h1>Sanity check</h1>
  <p class="lead">Cleaned natural ${esc(pct(report.cleaned))}, messaged group ${esc(pct(report.us))}</p>
  <p>As of the lead sync at ${esc(stamp(report.asof, 'Europe/Helsinki', 'FI'))}.</p>
  <p>${report.already} ${report.already === 1 ? 'person who left' : 'people who left'} in the published series had already been messaged.</p>
  ${syncNote}

  <h2>Upcoming, up to 30 days before due date</h2>
  ${table(['Days to inspection', 'Assigned', 'Hold-out'], upcoming)}

  <h2>Past due, up to 40 days after the due date</h2>
  ${table(['Days past the due date', 'Messaged', 'Hold-out'], past)}

  <h2>Chat bookings</h2>
  ${bookings.length ? table(['When', 'Band at first seen', 'Group', 'Status'], bookings) : '<p class="muted">No confirmed chat bookings yet.</p>'}

  <p class="muted">Last updated at ${esc(refreshed)}. <button type="button" onclick="location.reload()">Reload</button></p>
</main>
</body>
</html>`
}

export function renderError() {
  return `<!doctype html><html lang="en"><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>K1 sanity check</title><body style="font: 16px/1.45 ui-sans-serif, system-ui, sans-serif; padding: 28px"><h1>K1 sanity check</h1><p>The figures could not be loaded. Reload to try again.</p><p><button onclick="location.reload()">Reload</button></p></body></html>`
}
