{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
let store = null, DATA = null, S = null, canEdit = false, dl = null;
let draft = null;
const TONIGHT_KEY = 'poker-tonight';
let tonight = [];
try { tonight = JSON.parse(localStorage.getItem(TONIGHT_KEY)) || []; } catch (e) {}

/* ---------- formatting ---------- */
const money = (v, sign) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  const a = '£' + Math.abs(v).toFixed(2);
  if (v < 0) return '−' + a;
  return sign && v > 0 ? '+' + a : a;
};
const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
const pct = v => v === null || v === undefined ? '–' : Math.round(v * 100) + '%';
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dateLong = n => n.undated ? 'Before May 2023' : parseD(n.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dateShort = n => n.undated ? 'Early 2023' : parseD(n.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
const nm = id => esc((S.players[id] || { name: id }).name);
const plink = id => `<a class="pl" href="#player-${esc(id)}">${nm(id)}</a>`;
const pips = (p, k = 5) => '<span class="pips" aria-label="Last ' + k + ' nights">' + p.results.slice(-k).map(r =>
  `<i class="pip ${!r.chips ? 'b' : r.result >= 0 ? 'u' : 'd'}" title="${esc(dateShort(r))}: ${esc(money(r.result, 1))}${!r.chips ? ' (bust)' : ''}"></i>`).join('') + '</span>';
// each player gets their own chip colour, the same everywhere
// chip colours: deep, muted card-room tones. Players can be given one in Admin; otherwise they get the next in line
const PAL = [
  ['oxblood', 'Oxblood', '#7d1d24', '#f4ecdc'], ['navy', 'Navy', '#1f3157', '#f4ecdc'], ['racing', 'Racing green', '#1e4a35', '#f4ecdc'], ['brass', 'Brass', '#b08d3c', '#20180a'],
  ['plum', 'Plum', '#55304f', '#f4ecdc'], ['charcoal', 'Charcoal', '#2b2d2f', '#f4ecdc'], ['copper', 'Copper', '#a5582f', '#fbf3e4'], ['petrol', 'Petrol', '#1f5560', '#f4ecdc'],
  ['rosewood', 'Rosewood', '#8c4a5a', '#fbf3e4'], ['bone', 'Bone', '#e8dfcb', '#2a2418'], ['tobacco', 'Tobacco', '#6b4a2e', '#f4ecdc'], ['olive', 'Olive', '#5c6236', '#f4ecdc'],
  ['slate', 'Slate', '#4d5f74', '#f4ecdc'], ['claret', 'Claret', '#5e1b33', '#f4ecdc'], ['sage', 'Sage', '#8a9a7b', '#1b2216'], ['ink', 'Midnight', '#141c2c', '#e8dfcb']
];
const AUTO = 12; // the first twelve go out automatically, in the order players joined
const colourOf = id => {
  const raw = DATA && DATA.players.find(x => x.id === id), set = raw && PAL.find(c => c[0] === raw.colour);
  if (set) return set;
  const k = Object.keys(S.players).indexOf(id); return PAL[(k < 0 ? 0 : k) % AUTO];
};
const initials = n => String(n).split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const av = (id, size = '') => { const p = S.players[id], [, , bg, fg] = colourOf(id);
  return `<span class="av ${size}" style="--c:${bg};--f:${fg}" aria-hidden="true">${esc(initials(p ? p.name : id))}</span>`; };
const who = id => `<span class="who">${av(id)}${plink(id)}</span>`;
const mp = v => `<span class="mp ${cls(v)}">${money(v, 1)}</span>`;
const medal = i => i < 3 ? `<span class="medal m${i + 1}">${i + 1}</span>` : String(i + 1);
const countTo = v => `<span data-count="${v}">${money(v)}</span>`;
function countUp() { // money figures tick up from zero when a page opens
  const els = document.querySelectorAll('[data-count]');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  els.forEach(el => {
    const to = +el.dataset.count, t0 = performance.now(), dur = 900;
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = money(to * e); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    el.textContent = money(0); requestAnimationFrame(step);
  });
}
function podium(rows, show) { // top three on blocks, 2-1-3
  const top = rows.slice(0, 3); if (top.length < 2) return '';
  const order = top.length === 3 ? [1, 0, 2] : [1, 0];
  return `<div class="podium">${order.map(i => { const r = top[i];
    return `<a class="pod pos${i + 1}" href="#player-${esc(r.p)}">${av(r.p, 'lg')}<span class="pn">${nm(r.p)}</span><span class="pv">${show(r.v)}</span><span class="step">${i + 1}</span></a>`; }).join('')}</div>`;
}
const daysTo = s => Math.round((parseD(s) - new Date(new Date().toDateString())) / 864e5);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2600);
}
function ask(text, yesLabel = 'Confirm') {
  const d = $('#confirm'); $('#confirm-text').textContent = text; $('#confirm-yes').textContent = yesLabel;
  return new Promise(res => {
    d.onclose = () => res(d.returnValue === 'yes');
    d.querySelector('form').onsubmit = e => { e.preventDefault(); d.close(e.submitter ? e.submitter.value : 'no'); };
    d.returnValue = ''; d.showModal();
  });
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); toast('Copied — paste it in the group chat'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.rows = 8; ta.readOnly = true;
    btn.insertAdjacentElement('afterend', ta); ta.select(); toast('Select the text and copy it');
  }
}

/* ---------- charts (drawn at real pixel size) ---------- */
let draws = [];
const chartRO = new ResizeObserver(entries => { for (const en of entries) { const d = draws.find(x => x.el === en.target); if (d) d.fn(); } });
function onDraw(el, fn) { if (!el) return; draws.push({ el, fn }); chartRO.observe(el); fn(); }

function drawStacks(svg) {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const anim = !svg.dataset.drawn; svg.dataset.drawn = 1;
  let ps = Object.values(S.players).filter(p => p.games).sort((a, b) => b.balance - a.balance);
  if (W < 520) ps = ps.slice(0, 7);
  const n = ps.length, col = W / n, rx = Math.min(col * 0.36, 38), ry = rx * 0.32;
  const unit = 5, maxB = Math.max(...ps.map(p => p.balance), unit);
  const top = 44, bottom = H - 34;
  const t = Math.min(11, (bottom - top - ry * 2) / (maxB / unit));
  let out = '';
  ps.forEach((p, i) => {
    const cx = col * i + col / 2, chips = Math.max(0, p.balance / unit), [, , c, ink] = colourOf(p.id), sh = `color-mix(in srgb,${c} 72%,#000)`, edge = `color-mix(in srgb,${ink} 75%,${c})`;
    let g = `<ellipse cx="${cx}" cy="${bottom + 3}" rx="${rx * 1.15}" ry="${ry * 1.1}" fill="rgba(0,0,0,.28)"/>`;
    const full = Math.ceil(chips);
    for (let k = 0; k < full; k++) {
      const y = bottom - k * t, h = k === full - 1 && chips % 1 ? Math.max(2, t * (chips % 1)) : t;
      g += `<rect x="${cx - rx}" y="${y - h}" width="${rx * 2}" height="${h}" style="fill:${sh}"/><ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" style="fill:${sh}"/>`;
      g += `<path d="M${cx - rx} ${y - h} A${rx} ${ry} 0 0 0 ${cx + rx} ${y - h}" fill="none" stroke="rgba(255,255,255,.18)"/>`;
    }
    const ty = bottom - chips * t;
    if (chips > 0) g += `<ellipse cx="${cx}" cy="${ty}" rx="${rx}" ry="${ry}" style="fill:${c}"/><ellipse cx="${cx}" cy="${ty}" rx="${rx * 0.72}" ry="${ry * 0.72}" fill="none" style="stroke:${edge}" stroke-width="${Math.max(1.5, rx / 9)}" stroke-dasharray="${rx / 4} ${rx / 5}"/><ellipse cx="${cx}" cy="${ty}" rx="${rx * 0.42}" ry="${ry * 0.42}" fill="rgba(255,255,255,.12)"/>`;
    else g += `<ellipse cx="${cx}" cy="${bottom}" rx="${rx}" ry="${ry}" fill="none" stroke="rgba(255,255,255,.4)" stroke-dasharray="4 4"/>`;
    g += `<text class="amt" x="${cx}" y="${ty - ry - 8}" text-anchor="middle">£${Math.round(p.balance)}</text>`;
    g += `<text class="nm" x="${cx}" y="${H - 10}" text-anchor="middle">${esc(p.name)}</text>`;
    out += `<a${anim ? ` class="in" style="--d:${i * 70}ms"` : ''} href="#player-${esc(p.id)}" aria-label="${esc(p.name)}: ${esc(money(p.balance))}">${g}</a>`;
  });
  svg.innerHTML = out;
}

function drawLine(svg, pts, opts = {}) {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W || !pts.length) return;
  const pad = { l: W < 520 ? 34 : 46, r: 10, t: 14, b: opts.spark ? 4 : 26 };
  const ys = pts.map(p => p.y).concat([0]);
  let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 10) hi = lo + 10;
  const X = i => pad.l + (pts.length < 2 ? 0 : i * (W - pad.l - pad.r) / (pts.length - 1));
  const Y = v => pad.t + (hi - v) * (H - pad.t - pad.b) / (hi - lo);
  let s = '';
  if (!opts.spark) {
    const step = Math.max(5, Math.ceil((hi - lo) / 4 / 5) * 5);
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step)
      s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">£${v}</text>`;
    // x axis: a label at the first night of each half-year ("Jan 24", "Jul 24"), or each year on a narrow screen; thinned out where they would crowd
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const ticks = by => {
      const out = []; let last = '';
      pts.forEach((p, i) => {
        if (!p.label) return;
        const y = +p.label.slice(0, 4), m = +p.label.slice(5, 7), half = m <= 6 ? 0 : 1;
        const key = by === 'half' ? y + '-' + half : String(y);
        if (key !== last) { last = key; out.push({ i, t: by === 'half' ? MON[out.length ? half * 6 : m - 1] + ' ' + String(y).slice(2) : String(y) }); }
      });
      return out;
    };
    // skip a label that would sit too close to the one before it (a half-year with only a night or two in it)
    const thin = (list, min) => { let px = -1e9; return list.filter(t => X(t.i) - px >= min && (px = X(t.i), true)); };
    const half = ticks('half');
    let tk = thin(half, 54);
    if (half.length - tk.length > 1) { const yr = thin(ticks('year'), 40); if (yr.length >= 2) tk = yr; }
    for (const t of tk) {
      const x = Math.min(W - pad.r - 18, Math.max(pad.l + 18, X(t.i)));
      s += `<line x1="${X(t.i)}" x2="${X(t.i)}" y1="${H - pad.b}" y2="${H - pad.b + 5}" stroke="var(--mute)"/><text x="${x}" y="${H - 6}" text-anchor="middle">${esc(t.t)}</text>`;
    }
  } else s += `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/>`;
  s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--mute)" stroke-dasharray="3 4"/>`;
  const d = pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join('');
  s += `<path d="${d}" fill="none" stroke="var(--felt)" stroke-width="${opts.spark ? 2 : 2.5}" stroke-linejoin="round" style="stroke:light-dark(var(--felt),#6fdc9f)"/>`;
  if (!opts.spark) pts.forEach((p, i) => {
    if (p.dot) s += `<circle cx="${X(i)}" cy="${Y(p.y)}" r="${W < 520 ? 3 : 4}" fill="var(--${p.dot})"${p.dot === 'gold' ? ' stroke="#8a6a12" stroke-width="1"' : ''}><title>${esc(p.tip || '')}</title></circle>`;
  });
  svg.innerHTML = s;
}

/* ---------- views ---------- */
function latest() { return S.nights[S.nights.length - 1]; }

function viewTable() {
  const ps = Object.values(S.players).filter(p => p.games).sort((a, b) => b.balance - a.balance);
  if (!ps.length) return emptyState();
  const lead = ps[0], last = latest(), ng = Stats.nextGame(DATA.settings, S.nights, new Date());
  const gap = ps[1] ? ps[0].balance - ps[1].balance : 0;
  const rows = ps.map((p, i) => {
    const e = last.entries.find(x => x.p === p.id);
    return `<tr class="link" data-go="player-${esc(p.id)}"><td class="rk">${medal(i)}</td><td>${who(p.id)}</td>
      <td class="num"><b class="big">${money(p.balance)}</b></td>
      <td class="num">${e ? mp(e.result) : '<span class="small">sat out</span>'}</td>
      <td class="hide-sm">${pips(p)}</td><td class="num hide-sm">${p.games}</td></tr>`;
  }).join('');
  const B = S.bank;
  app.innerHTML = `
  <section class="band felt"><div class="wrap hero">
    <p class="kicker">${esc(money(B.pot))} in the tin · ${ps.length} players · ${S.nights.length} nights</p>
    <h1>${nm(lead.id)} leads the bank with ${countTo(lead.balance)}${gap ? `, ${money(gap)} clear of ${nm(ps[1].id)}` : ''}</h1>
    ${ng ? `<p class="lede">Next game ${esc(dateLong({ date: ng.date }))}${daysTo(ng.date) >= 0 ? ` — ${daysTo(ng.date) === 0 ? 'tonight' : daysTo(ng.date) === 1 ? 'tomorrow' : 'in ' + daysTo(ng.date) + ' days'}` : ''}. <a href="#tonight">See who's in form</a></p>` : ''}
    ${reviewYear() ? `<a class="yrpill" href="#year-${reviewYear()}">🏆 ${reviewYear()}: the year in review</a>` : ''}
    <div class="fig stacks" style="min-height:clamp(240px,34vw,340px)"><svg id="stacks" role="img" aria-label="Each player's bank shown as a stack of chips; one chip is £5"></svg></div>
    <p class="small">One chip = £5. Tap a stack for that player.</p>
  </div></section>
  <section class="band"><div class="wrap grid2">
    <div class="card" data-share="Standings · ${esc(todayLong())}">${snapBtn()}<h2>Standings</h2>
      <table><thead><tr><th class="rk">#</th><th>Player</th><th class="num">Bank</th><th class="num">Last night</th><th class="hide-sm">Last 5</th><th class="num hide-sm">Nights</th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <div style="display:grid;gap:24px">
      ${recapCard(last)}
      ${recordsCard()}
    </div>
  </div></section>`;
  onDraw($('#stacks'), () => drawStacks($('#stacks')));
}

function recordsCard() {
  const nightOf = id => S.nights.find(n => n.id === id);
  const val = r => r.fmt === 'money' ? `<span class="${cls(r.v)}">${money(r.v, 1)}</span>`
    : r.fmt === 'chips' ? `${r.v.toLocaleString('en-GB')} chips`
    : r.fmt === 'nights-up' ? `${r.v} up in a row`
    : r.fmt === 'busts' ? `${r.v} busts`
    : r.fmt === 'nights' ? `${r.v} nights`
    : r.fmt === 'players' ? `${r.v} players`
    : `${r.v} nights`;
  const rows = Stats.records(S).map(r => {
    let who = r.who.map(plink).join(', ');
    if (r.k === 'Fullest table') {
      const last = nightOf(r.nights[r.nights.length - 1]);
      who = r.nights.length > 1 ? `${r.nights.length} times, last <a href="#night-${esc(last.id)}">${esc(dateShort(last))}</a>` : `<a href="#night-${esc(last.id)}">${esc(dateShort(last))}</a>`;
    } else if (r.night) who += ` <a class="small" href="#night-${esc(r.night)}">${esc(dateShort(nightOf(r.night)))}</a>`;
    return `<tr><td class="small">${esc(r.k)}</td><td>${who}</td><td class="num"><b>${val(r)}</b></td></tr>`;
  }).join('');
  return `<div class="card" data-share="All-time records">${snapBtn()}<h3>Records</h3><table class="recs"><tbody>${rows}</tbody></table>
    <p class="small" style="margin:10px 0 0">Break one and it's flagged in that night's awards.</p></div>`;
}

function awardList(id) {
  return '<ul class="awards">' + Stats.awards(S, id).map(a => {
    const t = a.k === 'Wooden spoon' || a.k === 'Busted out' ? 'red' : a.k === 'New record' || a.k === 'Top of the table' ? 'gold' : '';
    return `<li><span class="tag ${t}">${esc(a.k)}</span><span><b>${a.names.join(', ')}</b> ${esc(a.why)}</span></li>`;
  }).join('') + '</ul>';
}
function recapCard(n) {
  const max = Math.max(...n.entries.map(e => Math.abs(e.result)), 1);
  return `<div class="card" data-share="${esc(dateLong(n))}">${snapBtn()}<h3><a href="#night-${esc(n.id)}">Last night · ${esc(dateLong(n))}</a></h3>
    ${awardList(n.id)}
    <table style="margin-top:12px"><tbody>${n.ranked.map(e => `<tr><td>${who(e.p)}</td><td style="width:36%">${bar(e.result, max)}</td><td class="num">${mp(e.result)}</td></tr>`).join('')}</tbody></table>
    <p class="noshot" style="margin:12px 0 0"><a href="#night-${esc(n.id)}">Full recap</a></p></div>`;
}
function bar(v, max) {
  const w = Math.min(50, Math.abs(v) / max * 50);
  return `<div class="bar" aria-hidden="true"><i class="${v >= 0 ? 'u' : 'd'}" style="${v >= 0 ? 'left:50%' : 'right:50%'};width:${w}%"></i></div>`;
}

// talking points: an icon for each kind, and player names in bold
const STORY_ICONS = [[/for the first time/, '🪑'], [/finished up .* running/, '🔥'], [/finished down .* running/, '🥶'], [/busted out .* in a row/, '💥'],
  [/hasn't topped|first night win/, '🎯'], [/is back after/, '👋'], [/behind .* in the bank/, '💰'], [/needs new money/, '💸'], [/rivalry/i, '⚔️']];
const storyIcon = t => (STORY_ICONS.find(([re]) => re.test(t)) || [, '♠'])[1];
function boldNames(t) {
  const names = Object.values(S.players).map(p => esc(p.name)).sort((x, y) => y.length - x.length);
  if (!names.length) return esc(t);
  const re = new RegExp('(' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\w])', 'g');
  return esc(t).replace(re, '<b>$1</b>');
}
function viewTonight() {
  const ng = Stats.nextGame(DATA.settings, S.nights, new Date());
  const ps = Object.values(S.players).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
  tonight = tonight.filter(id => S.players[id]);
  const sel = tonight;
  const stories = sel.length >= 2 ? Stats.storylines(S, sel) : [];
  const tape = sel.map(id => S.players[id]).sort((a, b) => b.balance - a.balance);
  let matrix = '';
  if (sel.length >= 2) {
    matrix = `<div class="card" data-share="Next game · ${ng ? esc(dateLong({ date: ng.date })) : ''}">${snapBtn()}<h3>Head to head</h3><p class="small">Row player's record against column player on nights they both played (who finished further up).</p><div class="scroll"><table><thead><tr><th></th>${tape.map(p => `<th class="num">${esc(p.name)}</th>`).join('')}</tr></thead><tbody>` +
      tape.map(a => `<tr><th>${esc(a.name)}</th>${tape.map(b => {
        if (a === b) return '<td class="num small">–</td>';
        const h = Stats.headToHead(S, a.id, b.id);
        return `<td class="num ${h.met ? cls(h.aw - h.bw) : ''}">${h.met ? h.aw + '–' + h.bw : '<span class="small">never met</span>'}</td>`;
      }).join('')}</tr>`).join('') + '</tbody></table></div></div>';
  }
  app.innerHTML = `
  <section class="band felt"><div class="wrap hero">
    <p class="kicker">Next game</p>
    <h1>${ng ? esc(dateLong({ date: ng.date })) : 'No date set'}${ng && daysTo(ng.date) >= 0 ? ` · ${daysTo(ng.date) === 0 ? 'tonight' : daysTo(ng.date) + (daysTo(ng.date) === 1 ? ' day' : ' days') + ' to go'}` : ''}</h1>
    ${ng && ng.off.length ? `<p class="lede"><b>${ng.off.map(d => esc(dateShort({ date: d }))).join(' and ')} ${ng.off.length > 1 ? 'are' : 'is'} off.</b> Not enough players.</p>` : ''}
    <p class="lede">${ng && !ng.set ? 'Third Wednesday of the month. Unless we have too many slugs.' : 'Date set by the organiser.'}</p>
    ${canEdit && ng ? `<div class="row-btns">
      <label style="color:#cfe6d8">Set a different date<input type="date" id="ng-date" value="${esc(ng.date)}"></label>
      <button class="btn" style="background:var(--chip);align-self:end" id="ng-skip" type="button">Skip this one</button>
      ${ng.off.length ? `<button class="btn ghost" style="color:#fff;border-color:#ffffff55;align-self:end" id="ng-unskip" type="button">Bring back ${esc(dateShort({ date: ng.off[ng.off.length - 1] }))}</button>` : ''}
      ${ng.set ? `<button class="btn ghost" style="color:#fff;border-color:#ffffff55;align-self:end" id="ng-clear" type="button">Back to third Wednesday</button>` : ''}
    </div>` : ''}
  </div></section>
  <section class="band"><div class="wrap" style="display:grid;gap:24px">
    <div><h2>Who's coming?</h2><p class="small">Pick the players to see their form, rivalries and talking points.${canEdit ? ' The same list fills in the results form afterwards.' : ''}</p>
      <div class="toggles" id="who">${ps.map(p => `<button type="button" class="toggle" data-id="${esc(p.id)}" aria-pressed="${sel.includes(p.id)}">${esc(p.name)}</button>`).join('')}</div></div>
    ${sel.length < 2 ? '<p class="empty">Pick at least two players.</p>' : `
    <div class="grid2">
      <div class="card" data-share="Next game · ${ng ? esc(dateLong({ date: ng.date })) : ''}">${snapBtn()}<h3>Talking points</h3>${stories.length ? `<ul class="stories">${stories.map(t => `<li><span class="si" aria-hidden="true">${storyIcon(t)}</span><span>${boldNames(t)}</span></li>`).join('')}</ul>` : '<p class="small">Nothing spicy. Yet.</p>'}
        <div class="row-btns" style="margin-top:14px"><button class="btn" id="copy-preview" type="button">Copy preview for the group chat</button></div></div>
      <div class="card" data-share="Next game · ${ng ? esc(dateLong({ date: ng.date })) : ''}">${snapBtn()}<h3>Tale of the tape</h3><table><thead><tr><th>Player</th><th class="num">Bank</th><th class="hide-sm">Last 5</th><th class="num">Topped</th><th class="num">Up rate</th></tr></thead><tbody>
        ${tape.map(p => `<tr><td>${plink(p.id)}</td><td class="num">${money(p.balance)}</td><td class="hide-sm">${pips(p)}</td><td class="num">${p.nightWins}</td><td class="num">${pct(p.upRate)}</td></tr>`).join('')}
      </tbody></table></div>
    </div>${matrix}`}
  </div></section>`;
  $('#who').onclick = e => {
    const b = e.target.closest('.toggle'); if (!b) return;
    const id = b.dataset.id;
    tonight = tonight.includes(id) ? tonight.filter(x => x !== id) : tonight.concat([id]);
    try { localStorage.setItem(TONIGHT_KEY, JSON.stringify(tonight)); } catch (er) {}
    const y = scrollY; viewTonight(); scrollTo(0, y);
  };
  const cp = $('#copy-preview');
  if (cp) cp.onclick = () => {
    const lines = [`Poker — ${ng ? dateLong({ date: ng.date }) : 'next game'}`, '', 'In the bank:', ...tape.map(p => `${p.name}: ${money(p.balance)}`), '', ...stories.map(s => '• ' + s)];
    copy(lines.join('\n'), cp);
  };
  const nd = $('#ng-date');
  if (nd) {
    const today = Stats.ymd(new Date());
    const live = list => (list || []).filter(d => d >= today); // forget skips that have passed
    nd.onchange = async () => {
      if (!nd.value) return;
      await saveSettings({ ...DATA.settings, nextGame: nd.value, skipped: live(DATA.settings.skipped).filter(d => d !== nd.value) });
      toast('Next game date saved');
    };
    $('#ng-skip').onclick = async () => {
      const [y, m] = ng.date.split('-').map(Number);
      const third = Stats.ymd(Stats.thirdWednesday(y, m - 1)); // a moved game: its month's usual date is off too
      const add = ng.set && third >= today && third !== ng.date ? [ng.date, third] : [ng.date];
      await saveSettings({ ...DATA.settings, nextGame: null, skipped: live(DATA.settings.skipped).concat(add) });
      toast(`${dateShort({ date: ng.date })} is off`);
    };
    const un = $('#ng-unskip');
    if (un) un.onclick = async () => {
      const d = ng.off[ng.off.length - 1], [y, m] = d.split('-').map(Number);
      const third = Stats.ymd(Stats.thirdWednesday(y, m - 1)) === d;
      await saveSettings({ ...DATA.settings, nextGame: third ? null : d, skipped: live(DATA.settings.skipped).filter(x => x !== d) });
      toast(`${dateShort({ date: d })} is back on`);
    };
    const cl = $('#ng-clear');
    if (cl) cl.onclick = async () => { await saveSettings({ ...DATA.settings, nextGame: null }); toast('Back to the third Wednesday'); };
  }
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mini = n => { // one bar per player, best to worst, drawn to fill the box
  const W = 64, H = 40, mid = H / 2, k = n.ranked.length, w = W / k;
  const scale = Math.max(10, ...n.entries.map(e => Math.abs(e.result)));
  const bars = n.ranked.map((e, i) => {
    const h = Math.max(2, Math.abs(e.result) / scale * (mid - 1));
    return `<rect x="${(i * w + w * 0.14).toFixed(1)}" y="${(e.result >= 0 ? mid - h : mid).toFixed(1)}" width="${(w * 0.72).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" class="${e.result >= 0 ? 'bu' : 'bd'}"/>`;
  }).join('');
  return `<svg class="nb" viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="bz"/>${bars}</svg>`;
};
const nightCard = n => {
  const top = n.ranked[0], big = n.entries.reduce((a, e) => e.chips > a.chips ? e : a, n.entries[0]);
  const busts = n.entries.filter(e => !e.chips).length, d = n.undated ? null : parseD(n.date);
  return `<a class="nc" href="#night-${esc(n.id)}" aria-label="${esc(dateLong(n))}">
    <span class="nd"><span>${d ? MON[d.getMonth()] : 'Early'}</span><b>${d ? d.getDate() : '?'}</b></span>
    <span class="nm"><span class="nh">${nm(top.p)} topped it, <span class="up" style="white-space:nowrap">${money(top.result, 1)}</span></span>
      <span class="ns">${n.entries.length} players · ${busts ? busts + ' bust' + (busts > 1 ? 's' : '') : 'no busts'} · biggest stack ${nm(big.p)}, ${big.chips.toLocaleString('en-GB')}</span></span>
    ${mini(n)}
    <svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg>
  </a>`;
};
function viewNights() {
  const ns = [...S.nights].reverse();
  const groups = [];
  for (const n of ns) {
    const key = n.undated ? 'Before the sheet' : n.date.slice(0, 4);
    const g = groups[groups.length - 1];
    if (g && g.key === key) g.list.push(n); else groups.push({ key, list: [n] });
  }
  app.innerHTML = `<section class="band felt"><div class="wrap"><h1 style="margin:0">${S.nights.length} nights at the table</h1></div></section>
  <section class="band"><div class="wrap">${groups.map(g => `
    <h2 class="yr">${esc(g.key)} <span>· ${g.list.length} night${g.list.length > 1 ? 's' : ''}</span>${/^\d{4}$/.test(g.key) ? `<a class="yrlink" href="#year-${g.key}">Year in review →</a>` : ''}</h2>
    <div class="nlist">${g.list.map(nightCard).join('')}</div>`).join('')}
  </div></section>`;
}

/* ---------- a year in review ---------- */
// the year to show off: this year in December, last year in January and February
function reviewYear() {
  const d = new Date(), m = d.getMonth(), y = m === 11 ? d.getFullYear() : m <= 1 ? d.getFullYear() - 1 : null;
  return y && S.nights.some(n => n.date.slice(0, 4) === String(y)) ? y : null;
}
function viewYear(y) {
  const Y = Stats.yearSummary(S, y);
  if (!Y) return notFound();
  const share = `${Y.year} in review`;
  const nightOf = id => S.nights.find(n => n.id === id);
  const on = id => { const n = nightOf(id); return n.undated ? 'an early night before the sheet' : esc(dateShort(n).replace(/ \d\d$/, '')); };
  const names = ids => ids.map(nm).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const C = Y.champion;
  const ng = Stats.nextGame(DATA.settings, S.nights, new Date());
  const sofar = ng && ng.date.slice(0, 4) === String(Y.year);

  // the year's awards: only the ones the data backs up
  const A = [];
  A.push(['gold', 'Champion', [C.p], `${money(C.net, 1)} over ${plural(C.games, 'night')}${Y.championAllUp ? `, and not one losing night` : `, topped ${plural(C.wins, 'night')}`}`]);
  if (Y.spoon) {
    const sp = Y.spoon;
    A.push(['red', 'Wooden spoon', [sp.p], `${money(sp.net)} over ${plural(sp.games, 'night')}${sp.busts >= 2 ? `, busted ${sp.busts} times` : ''}${Y.spoonShare >= 0.4 ? `. ${pct(Y.spoonShare)} of all the money lost this year was theirs` : ''}`]);
  }
  A.push(['gold', 'Biggest night', [Y.bestNight.p], `${money(Y.bestNight.result, 1)} on ${on(Y.bestNight.night)}, from ${Y.bestNight.chips.toLocaleString('en-GB')} chips`]);
  const dbl = {};
  for (const d of Y.doubles) (dbl[d.p] = dbl[d.p] || new Set()).add(d.a).add(d.b);
  for (const p in dbl) A.push(['', 'Back to back', [p], `topped ${[...dbl[p]].map(on).join(' and ').replace(/ and (?=.* and )/g, ', ')}`]);
  if (Y.riser) A.push(['', 'Most improved', [Y.riser.p], `from ${money(Y.riser.was, 1)} in ${Y.prevYear} to ${money(Y.riser.now, 1)}`]);
  if (Y.faller) A.push(['red', 'Biggest fall', [Y.faller.p], `from ${money(Y.faller.was, 1)} in ${Y.prevYear} to ${money(Y.faller.now, 1)}${Y.fallerAgain ? '. The biggest fall two years running' : ''}`]);
  if (Y.worstNight.result < 0) A.push(['red', 'Worst night', [Y.worstNight.p], `${money(Y.worstNight.result)} on ${on(Y.worstNight.night)}${!Y.worstNight.chips ? ', every chip gone' : ''}`]);
  if (Y.everPresent.length) A.push(['', 'Ever-present', Y.everPresent, `played all ${Y.count} nights`]);
  for (const d of Y.debuts) A.push(['', 'Debut', [d.p], d.result >= 0 ? `came in and finished ${money(d.result, 1)} on a first night` : 'first night at the table']);
  if (Y.neverUp.length) A.push(['red', 'Still waiting', Y.neverUp, 'no winning night all year']);
  const guests = Y.cameos.filter(p => !Y.debuts.some(d => d.p === p) && !Y.missing.some(m => m.p === p));
  if (guests.length) A.push(['', 'Guest appearance', guests, guests.length > 1 ? 'one night each' : 'one night only']);
  const awards = '<ul class="awards">' + A.map(([t, k, ids, why]) => `<li><span class="tag ${t}">${esc(k)}</span><span><b>${names(ids)}</b> ${esc(why)}</span></li>`).join('') + '</ul>';

  // regulars who went missing
  const yEnd = new Date(Math.min(Date.now(), new Date(Y.year, 11, 31)));
  const monthsSince = d => { const t = parseD(d); return (yEnd.getFullYear() - t.getFullYear()) * 12 + yEnd.getMonth() - t.getMonth() - (yEnd.getDate() < t.getDate() ? 1 : 0); };
  const mia = [...Y.missing].sort((a, b) => a.now - b.now || a.tradition - b.tradition || a.lastSeen.localeCompare(b.lastSeen)).map(m => {
    const name = S.players[m.p].name, prevY = Y.year - 1;
    let icon, line, bank = '';
    if (!m.now) {
      icon = '👀';
      const since = monthsSince(m.lastSeen);
      line = m.lastSeen.slice(0, 7) === `${prevY}-12` ? `Played the December game, then vanished.`
        : since >= 12 ? `Not seen for ${since} months.`
        : `Last seen ${dateShort({ date: m.lastSeen }).replace(/ \d\d$/, ' ' + m.lastSeen.slice(0, 4))}.`;
      if (m.lastYear >= 2) line += ` ${m.lastYear} nights in ${prevY}, none in ${Y.year}.`;
      if (m.bank > 0) { line += ` Still has ${money(m.bank)} in the bank.`; bank = money(m.bank); }
    } else if (m.tradition) { icon = '📅'; line = 'One night a year, as is tradition.'; }
    else { icon = '🚪'; line = m.lastYear ? `${m.lastYear} nights in ${prevY}, just the one in ${Y.year}.` : `${m.total} nights before ${Y.year}, just the one this year.`; }
    return { p: m.p, name, icon, line, bank };
  });
  const miaCard = mia.length ? `<div class="card" data-share="${esc(share)}">${snapBtn()}<h3>Missing in action</h3>
    <ul class="stories mia">${mia.map(m => `<li><span class="si" aria-hidden="true">${m.icon}</span><span>${av(m.p)}</span><span><b>${plink(m.p)}</b> ${esc(m.line.replace(/ Still has .*$/, ''))}</span>${m.bank ? `<span class="mp">${m.bank}</span>` : '<span></span>'}</li>`).join('')}</ul>
    ${Y.missingBank > 0 ? `<p style="margin:12px 0 0"><b>👀 ${money(Y.missingBank)}</b> sitting in the bank for players who never turned up in ${Y.year}.</p>` : ''}</div>` : '';

  // the calendar: what happened in each month
  const today = Stats.ymd(new Date()), skipped = DATA.settings.skipped || [];
  const months = MON.map((m, i) => {
    const key = `${Y.year}-${String(i + 1).padStart(2, '0')}`;
    const ns = Y.nights.filter(n => n.date.slice(0, 7) === key);
    if (ns.length) return `<a class="mo played" href="#night-${esc(ns[0].id)}" title="${esc(dateLong(ns[0]))}: ${esc(S.players[ns[0].ranked[0].p].name)} topped it"><span>${m}</span>${av(ns[0].ranked[0].p)}${ns.length > 1 ? `<i>×${ns.length}</i>` : ''}</a>`;
    if (skipped.some(d => d.slice(0, 7) === key)) return `<span class="mo off"><span>${m}</span><em>Off</em></span>`;
    if (key >= today.slice(0, 7)) return `<span class="mo later"><span>${m}</span><em>·</em></span>`; // this month's game may still be to come
    if (key < S.nights[0].date.slice(0, 7)) return `<span class="mo none"><span>${m}</span><em>–</em></span>`; // before the first game
    return `<span class="mo off"><span>${m}</span><em>Off</em></span>`;
  }).join('');
  const quiet = Y.quietest
    ? `<b>The quietest year yet.</b> ${plural(Y.count, 'night')}${Y.prevCount ? `, down from ${Y.prevCount} in ${Y.prevYear}` : ''}${Y.busiest && Y.busiest.year !== Y.prevYear ? `; ${Y.busiest.year} managed ${Y.busiest.count}` : ''}.`
    : `${plural(Y.count, 'night')}${Y.prevCount ? `, against ${Y.prevCount} in ${Y.prevYear}` : ''}.`;
  const gap = Y.gap && Y.gap.days >= 56 ? ` The longest wait was ${Math.round(Y.gap.days / 7)} weeks, ${on(Y.gap.from)} to ${on(Y.gap.to)}.` : '';

  // the year's table
  const max = Math.max(...Y.standings.map(t => Math.abs(t.net)), 1);
  const rows = Y.standings.map((t, i) => `<tr class="link" data-go="player-${esc(t.p)}"><td class="rk">${medal(i)}</td><td>${who(t.p)}</td>
    <td class="num">${t.up}–${t.games - t.up}</td><td class="hide-sm" style="width:26%">${bar(t.net, max)}</td><td class="num">${mp(t.net)}</td></tr>`).join('');
  const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;

  const years = [...new Set(S.nights.map(n => +n.date.slice(0, 4)))];
  const prev = years.includes(Y.year - 1) ? Y.year - 1 : null, next = years.includes(Y.year + 1) ? Y.year + 1 : null;
  app.innerHTML = `
  <section class="band felt"><div class="wrap phero">
    ${av(C.p, 'xxl')}
    <div class="hero">
      <p class="kicker">${Y.year} · the year in review${sofar ? ' so far' : ''}</p>
      <h1>${Y.championAllUp ? `${nm(C.p)} never had a losing night` : `${nm(C.p)} takes ${Y.year}`}</h1>
      <p class="lede">${nm(C.p)} finished the year ${countTo(C.net)} up${Y.spoon ? `, while ${nm(Y.spoon.p)} paid for a good chunk of it` : ''}.</p>
      <div class="row-btns">${prev ? `<a class="btn ghost" style="color:#fff;border-color:#ffffff55" href="#year-${prev}">← ${prev}</a>` : ''}${next ? `<a class="btn ghost" style="color:#fff;border-color:#ffffff55" href="#year-${next}">${next} →</a>` : ''}</div>
    </div>
  </div></section>
  <section class="band"><div class="wrap" style="display:grid;gap:24px">
    <div data-share="${esc(share)}" class="snapwrap">${snapBtn()}<div class="stat-grid yrstats">
      ${stat(Y.count, Y.count === 1 ? 'night' : 'nights')}${stat(money(Y.pot).replace('.00', ''), 'on the table')}${stat(Y.standings.length, 'players')}
      ${stat(Y.busts, Y.busts === 1 ? 'bust' : 'busts')}
    </div></div>
    <div class="grid2">
      <div style="display:grid;gap:24px"><div class="card" data-share="${esc(share)}">${snapBtn()}<h2>The awards</h2>${awards}
        <div class="row-btns" style="margin-top:14px"><button class="btn" id="copy-year" type="button">Copy the year for the group chat</button></div></div>
      ${miaCard}</div>
      <div style="display:grid;gap:24px">
        <div class="card" data-share="${esc(share)}">${snapBtn()}<h3>The calendar</h3><div class="months">${months}</div>
          <p style="margin:14px 0 0">${quiet}${gap}</p></div>
        <div class="card" data-share="${esc(share)}">${snapBtn()}<h3>The ${Y.year} table</h3>
          <table><thead><tr><th class="rk">#</th><th>Player</th><th class="num" title="Nights up–down">Up–down</th><th class="hide-sm"></th><th class="num">Net</th></tr></thead><tbody>${rows}</tbody></table>
          <p class="small" style="margin:10px 0 0">Winnings at the table in ${Y.year} only, not the bank.</p></div>
      </div>
    </div>
    <div><h2 class="yr">Night by night</h2><div class="nlist">${Y.nights.map(nightCard).join('')}</div></div>
  </div></section>`;

  $('#copy-year').onclick = e => {
    const plain = h => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const lines = [`The Bank — ${Y.year} in review${sofar ? ' so far' : ''}`, `${plural(Y.count, 'night')} · ${money(Y.pot)} on the table · ${Y.standings.length} players`, '',
      ...A.map(([, k, ids, why]) => `${k}: ${plain(names(ids))} — ${why}`), '',
      plain(quiet + gap), '',
      ...(mia.length ? ['Missing in action:', ...mia.map(m => `${m.icon} ${m.name}: ${m.line}`), ...(Y.missingBank > 0 ? [`👀 ${money(Y.missingBank)} sitting in the bank for players who never turned up.`] : []), ''] : []), `The ${Y.year} table:`, ...Y.standings.map((t, i) => `${i + 1}. ${S.players[t.p].name} ${money(t.net, 1)}`)];
    copy(lines.join('\n'), e.currentTarget);
  };
}

function viewNight(id) {
  const n = S.nights.find(x => x.id === id);
  if (!n) return notFound();
  const max = Math.max(...n.entries.map(e => Math.abs(e.result)), 1);
  const prev = S.nights[n.idx - 1], next = S.nights[n.idx + 1];
  const balAfter = pid => { const h = S.players[pid].history.find(x => x.night === n.id); return h ? h.bal : null; };
  const busts = n.entries.filter(e => !e.chips).length;
  const top = n.ranked[0];
  const ok = Math.abs(n.gap + n.unclaimed) < 0.005;
  app.innerHTML = `
  <section class="band felt"><div class="wrap hero">
    <p class="kicker">${esc(dateLong(n))}</p>
    <h1>${av(top.p, 'xl')} ${nm(top.p)} topped the night, ${money(top.result, 1)}</h1>
    <p class="lede">${n.entries.length} players · ${money(n.stakeTotal)} on the table · ${busts ? busts + ' busted out' : 'nobody busted'}</p>
    <div class="row-btns">${prev ? `<a class="btn ghost" style="color:#fff;border-color:#ffffff55" href="#night-${esc(prev.id)}">← ${esc(dateShort(prev))}</a>` : ''}${next ? `<a class="btn ghost" style="color:#fff;border-color:#ffffff55" href="#night-${esc(next.id)}">${esc(dateShort(next))} →</a>` : ''}</div>
  </div></section>
  <section class="band"><div class="wrap grid2">
    <div class="card" data-share="${esc(dateLong(n))}">${snapBtn()}<h2>Results</h2><div class="scroll"><table><thead><tr><th class="rk">#</th><th>Player</th><th class="num hide-sm">In</th><th class="num">Chips</th><th class="hide-sm"></th><th class="num">Result</th><th class="num">Bank after</th></tr></thead><tbody>
      ${n.ranked.map(e => `<tr><td class="rk">${medal(e.rank - 1)}</td><td>${plink(e.p)}</td><td class="num hide-sm">${money(e.stake)}</td><td class="num">${e.chips}</td><td class="hide-sm" style="width:22%">${bar(e.result, max)}</td><td class="num">${mp(e.result)}</td><td class="num">${money(balAfter(e.p))}${e.out ? `<div class="small">cashed out ${money(e.out)}</div>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="small">"In" is money brought forward from the bank plus any new buy-in. ${S.cpp} chips = £1.</p></div>
    <div style="display:grid;gap:24px">
      <div class="card" data-share="${esc(dateLong(n))}">${snapBtn()}<h3>Awards</h3>${awardList(n.id)}
        <div class="row-btns" style="margin-top:14px"><button class="btn" id="copy-recap" type="button">Copy recap for the group chat</button></div></div>
      <div class="card"><h3>Chip count</h3>
        <p class="check ${ok ? 'ok' : 'bad'}">${money(n.stakeTotal)} in, ${money(n.valueTotal)} of chips counted${n.unclaimed ? `; ${money(n.unclaimed)} held as unclaimed` : ''}. ${ok ? 'Balanced.' : 'Out by ' + money(n.gap + n.unclaimed) + '.'}</p>
        ${n.note ? `<p class="note">${esc(n.note)}</p>` : ''}</div>
      ${canEdit ? `<div class="row-btns"><a class="btn ghost" href="#enter-${esc(n.id)}">Edit this night</a><button class="btn ghost" id="del-night" type="button">Delete</button></div>` : ''}
    </div>
  </div></section>`;
  $('#copy-recap').onclick = e => {
    const lines = [`Poker recap — ${dateLong(n)}`, '', ...n.ranked.map(x => `${x.rank}. ${S.players[x.p].name} ${money(x.result, 1)}${!x.chips ? ' (bust)' : ''}`), '', ...Stats.awards(S, n.id).map(a => `${a.k}: ${a.names.join(', ')} — ${a.why}`)];
    copy(lines.join('\n'), e.currentTarget);
  };
  const del = $('#del-night');
  if (del) del.onclick = async () => {
    if (!(await ask(`Delete the night of ${dateLong(n)}? Everyone's balances will be recalculated without it.`, 'Delete night'))) return;
    try { await store.deleteNight(n.id); toast('Night deleted'); location.hash = 'nights'; } catch (er) { toast('Could not delete: ' + (er.message || er.code)); }
  };
}

function viewPlayers() {
  const ps = Object.values(S.players).filter(p => p.games).sort((a, b) => b.balance - a.balance);
  app.innerHTML = `<section class="band felt"><div class="wrap"><h1>The regulars</h1><p class="lede">Bank balance over every night they've been part of the game.</p></div></section>
  <section class="band"><div class="wrap grid3">${ps.map(p => `
    <a class="card" href="#player-${esc(p.id)}" style="text-decoration:none;display:grid;gap:6px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><h3 style="margin:0;display:flex;align-items:center;gap:10px">${av(p.id)}${esc(p.name)}</h3><b class="num" style="font-size:22px;font-stretch:75%">${money(p.balance)}</b></div>
      <div class="fig" style="min-height:56px"><svg class="spark" data-id="${esc(p.id)}" aria-hidden="true"></svg></div>
      <div style="display:flex;justify-content:space-between;gap:8px" class="small"><span>${p.games} nights · topped ${p.nightWins}</span>${pips(p)}</div>
    </a>`).join('')}</div></section>`;
  document.querySelectorAll('svg.spark').forEach(svg => {
    const p = S.players[svg.dataset.id];
    onDraw(svg, () => drawLine(svg, p.history.map(h => ({ y: h.bal })), { spark: true }));
  });
}

function viewPlayer(id) {
  const p = S.players[id];
  if (!p || !p.games) return notFound();
  const ranked = Object.values(S.players).filter(x => x.games).sort((a, b) => b.balance - a.balance);
  const others = ranked.filter(x => x.id !== id).map(o => ({ o, h: Stats.headToHead(S, id, o.id) })).filter(x => x.h.met).sort((a, b) => b.h.met - a.h.met);
  const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
  const st = p.streak.n >= 2 ? `${p.streak.n} ${p.streak.type === 'up' ? 'up' : 'down'} in a row` : '';
  const pos = ranked.indexOf(p);
  const badge = p.streak.n >= 2 ? `<span class="badge ${p.streak.type === 'up' ? 'hot' : 'cold'}">${p.streak.type === 'up' ? '🔥 On fire' : '🥶 Gone cold'} · ${esc(st)}</span>` : '';
  app.innerHTML = `
  <section class="band felt"><div class="wrap phero">
    ${av(p.id, 'xxl')}
    <div class="hero">
    <p class="kicker">${pos < 3 ? medal(pos) + ' ' : ''}${pos + 1}${['st', 'nd', 'rd'][pos] || 'th'} in the bank of ${ranked.length}</p>
    <h1>${esc(p.name)}: ${countTo(p.balance)} in the bank</h1>
    ${badge}
    <p class="lede">${p.earnings >= 0 ? 'Up' : 'Down'} ${money(Math.abs(p.earnings))} at the table over ${p.games} nights. Put in ${money(p.cash)}, taken out ${money(p.out)}.</p>
  </div></div></section>
  <section class="band"><div class="wrap" style="display:grid;gap:24px">
    <div data-share="${esc(p.name)}" class="snapwrap">${snapBtn()}<div class="stat-grid">
      ${stat(p.nightWins, 'nights topped')}${stat(pct(p.upRate), 'finished up')}${stat(p.busts, 'busted out')}
      ${stat(`<span class="up">${money(p.bestWin && p.bestWin.v, 1)}</span>`, 'biggest win')}${stat(`<span class="down">${money(p.worstLoss && p.worstLoss.v)}</span>`, 'worst night')}
      ${stat(p.bestChips, 'biggest chip finish')}${stat(`<span class="${cls(p.avg)}">${money(p.avg, 1)}</span>`, 'average night')}
      ${stat(p.form5 === null ? '–' : `<span class="${cls(p.form5)}">${money(p.form5, 1)}</span>`, 'form, last 5 (avg)')}${stat(p.longestUp, 'longest up streak')}
    </div></div>
    <div class="card" data-share="${esc(p.name)}">${snapBtn()}<h2>Bank over time</h2><div class="fig chart"><svg id="bal-chart" role="img" aria-label="${esc(p.name)}'s bank balance after each night"></svg></div>
      <p class="small">Dots mark nights played: <span class="up">up</span>, <span class="down">down</span> or <span class="outk">cashed out</span>. Flat stretches are nights sat out.</p></div>
    <div class="grid2">
      <div class="card" data-share="${esc(p.name)}" data-rows="10">${snapBtn()}<h2>Night by night</h2><div class="scroll"><table><thead><tr><th>Date</th><th class="num">Finish</th><th class="num">In</th><th class="num">Chips</th><th class="num">Result</th></tr></thead><tbody>
        ${[...p.results].reverse().map(r => `<tr class="link" data-go="night-${esc(r.night)}"><td><a href="#night-${esc(r.night)}">${esc(dateShort(r))}</a></td><td class="num">${r.rank} of ${r.field}</td><td class="num">${money(r.stake)}</td><td class="num">${r.chips}</td><td class="num">${mp(r.result)}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="card" data-share="${esc(p.name)}">${snapBtn()}<h2>Head to head</h2><p class="small">Nights they both played. <b>Record</b> is nights ${esc(p.name)} finished ahead–behind–level. <b>Net</b> is how much better ${esc(p.name)}'s results were than theirs on those nights; minus means worse.</p><table><thead><tr><th>Against</th><th class="num">Met</th><th class="num">Record</th><th class="num">Net</th></tr></thead><tbody>
        ${others.map(({ o, h }) => `<tr><td>${who(o.id)}</td><td class="num">${h.met}</td><td class="num ${cls(h.aw - h.bw)}">${h.aw}–${h.bw}${h.tie ? '–' + h.tie : ''}</td><td class="num ${cls(h.net)}">${money(h.net, 1)}</td></tr>`).join('')}
      </tbody></table></div>
    </div>
  </div></section>`;
  const svg = $('#bal-chart');
  const pts = p.history.map(h => {
    const r = p.results.find(x => x.night === h.night);
    const n = S.nights.find(x => x.id === h.night);
    return { y: h.bal, label: n.undated ? '' : n.date, dot: r ? (r.out ? 'gold' : r.result >= 0 ? 'up' : 'down') : null, // yellow: money taken out of the bank that night
      tip: r ? `${dateShort(n)}: ${money(r.result, 1)}${r.out ? `, cashed out ${money(r.out)}` : ''}, bank ${money(h.bal)}` : '' };
  });
  onDraw(svg, () => drawLine(svg, pts));
}

function viewBoards() {
  const fmt = (f, v) => f === 'money' ? money(v, 1) : f === 'pct' ? pct(v) : v;
  const bs = Stats.boards(S);
  const show = b => v => b.fmt === 'money' ? mp(v) : `<b>${esc(fmt(b.fmt, v))}</b>`;
  const short = t => t.replace(/ \(.*\)$/, '').replace('Form: last 5 nights', 'Form');
  const board = (b, k) => {
    const pod = podium(b.rows, show(b)), from = pod ? Math.min(3, b.rows.length) : 0;
    const line = (r, i) => `<tr><td class="rk">${i + 1}</td><td>${who(r.p)}</td><td class="num">${show(b)(r.v)}</td></tr>`;
    const rest = b.rows.slice(from), shown = rest.slice(0, 5), more = rest.slice(5);
    return `<div class="card board" id="board-${k}" data-share="${esc(b.title)}">${snapBtn()}<h3>${esc(b.title)}</h3>
      ${b.rows.length ? pod : '<p class="empty">Nobody qualifies yet</p>'}
      ${shown.length ? `<table class="brest"><tbody>${shown.map((r, i) => line(r, i + from)).join('')}</tbody></table>` : ''}
      ${more.length ? `<details><summary class="small">All ${b.rows.length}</summary><table class="brest"><tbody>${more.map((r, i) => line(r, i + from + 5)).join('')}</tbody></table></details>` : ''}
    </div>`;
  };
  app.innerHTML = `<section class="band felt"><div class="wrap"><h1>Leaderboards</h1>
    <div class="btabs">${bs.map((b, k) => `<button type="button" class="btab" data-b="${k}"${k ? '' : ' aria-current="true"'}>${esc(short(b.title))}</button>`).join('')}</div>
    </div></section>
  <section class="band"><div class="wrap"><div class="boards" id="boards">${bs.map(board).join('')}</div>
    <p class="small swipe">Swipe for more boards</p></div></section>`;
  const wrap = $('#boards'), tabs = [...document.querySelectorAll('.btab')];
  const mark = k => tabs.forEach((t, i) => { if (i === k) { t.setAttribute('aria-current', 'true'); t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else t.removeAttribute('aria-current'); });
  document.querySelector('.btabs').onclick = e => {
    const t = e.target.closest('.btab'); if (!t) return;
    const k = +t.dataset.b; mark(k);
    $('#board-' + k).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest', inline: 'start' });
  };
  wrap.onscroll = () => { // on a phone the boards slide sideways; keep the tab row in step
    if (wrap.scrollWidth <= wrap.clientWidth) return;
    clearTimeout(wrap.h); wrap.h = setTimeout(() => {
      const cards = [...wrap.children], x = wrap.scrollLeft + 8;
      let k = cards.findIndex(c => c.offsetLeft - wrap.offsetLeft + c.offsetWidth / 2 > x); if (k < 0) k = cards.length - 1;
      mark(k);
    }, 80);
  };
}

/* ---------- entering results (organiser only) ---------- */
function newDraft(editId) {
  if (editId) {
    const n = DATA.nights.find(x => x.id === editId);
    if (n) return { editing: n.id, date: n.date, undated: !!n.undated, note: n.note || '', absorb: !!n.unclaimed, rows: n.entries.map(e => ({ ...e, chips: String(e.chips) })) };
  }
  const ng = Stats.nextGame(DATA.settings, S.nights, new Date());
  const today = Stats.ymd(new Date());
  const date = ng && ng.date <= today ? ng.date : today;
  return { editing: null, date, note: '', absorb: false, rows: tonight.filter(id => S.players[id]).map(defaultRow) };
}
function defaultRow(id) {
  const b = (S.players[id] || { balance: 0 }).balance;
  const from = b >= 10 ? 10 : 0;
  return { p: id, from, cash: 10 - from, out: 0, chips: '' };
}
function before(d) { // balances before this night, ignoring the night being edited
  return Stats.compute({ ...DATA, nights: DATA.nights.filter(n => n.id !== d.editing && n.date < d.date) });
}
function viewEnter(editId) {
  if (!canEdit) { app.innerHTML = `<section class="band"><div class="wrap"><h1>Results are entered by the organiser</h1><p class="lede">This page is view-only for you.</p></div></section>`; return; }
  if (!draft || (editId || null) !== draft.editing) draft = newDraft(editId);
  const d = draft;
  const all = Object.values(S.players).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
  const inRows = new Set(d.rows.map(r => r.p));
  app.innerHTML = `
  <section class="band felt"><div class="wrap"><h1>${d.editing ? 'Edit ' + esc(dateLong(d)) : 'Enter a night'}</h1>
    <p class="lede">Put in what each player brought forward from the bank, any new cash, their final chips, and anything they cashed out. It won't save until the chips add up.</p></div></section>
  <section class="band"><div class="wrap" style="display:grid;gap:24px">
    <div class="card" style="display:grid;gap:16px">
      <label style="max-width:240px">Date<input type="date" id="e-date" value="${esc(d.date)}"></label>
      <div><p class="small" style="margin:0 0 6px">Who played</p><div class="toggles" id="e-who">${all.map(p => `<button type="button" class="toggle" data-id="${esc(p.id)}" aria-pressed="${inRows.has(p.id)}">${esc(p.name)}</button>`).join('')}</div></div>
      <div class="scroll entry-wrap"><table class="entry"><thead><tr><th>Player</th><th class="num">From bank £</th><th class="num">New cash £</th><th class="num">Final chips</th><th class="num">Cash out £</th><th class="num">Result</th><th></th></tr></thead><tbody id="e-rows"></tbody>
        <tfoot><tr><th>Total</th><th class="num" id="t-from"></th><th class="num" id="t-cash"></th><th class="num" id="t-chips"></th><th class="num" id="t-out"></th><th class="num" id="t-res"></th><th></th></tr></tfoot></table></div>
      <div id="e-check" class="check"></div>
      <label id="absorb-wrap" hidden style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:15px;font-weight:400"><input type="checkbox" id="e-absorb" style="width:22px;min-height:22px" ${d.absorb ? 'checked' : ''}> <span id="absorb-text"></span></label>
      <label>Note (optional)<textarea id="e-note" rows="2">${esc(d.note)}</textarea></label>
      <div class="row-btns"><button class="btn" id="e-save" type="button">Save night</button><button class="btn ghost" id="e-reset" type="button">Start again</button></div>
    </div>
  </div></section>`;
  renderRows();
  $('#e-date').onchange = e => { d.date = e.target.value; renderRows(); };
  $('#e-note').oninput = e => { d.note = e.target.value; };
  $('#e-absorb').onchange = e => { d.absorb = e.target.checked; check(); };
  $('#e-who').onclick = e => {
    const b = e.target.closest('.toggle'); if (!b) return;
    const id = b.dataset.id;
    if (d.rows.some(r => r.p === id)) d.rows = d.rows.filter(r => r.p !== id); else d.rows.push(defaultRow(id));
    b.setAttribute('aria-pressed', d.rows.some(r => r.p === id));
    renderRows();
  };
  $('#e-reset').onclick = () => { draft = null; viewEnter(editId); };
  $('#e-save').onclick = saveDraft;
}
function renderRows() {
  const d = draft, B = before(d);
  $('#e-rows').innerHTML = d.rows.map((r, i) => {
    const bal = (B.players[r.p] || { balance: 0 }).balance;
    return `<tr data-i="${i}"><td><b>${nm(r.p)}</b><div class="small">bank ${money(bal)}</div></td>
      <td><span class="ml">From bank £</span><input type="number" inputmode="decimal" step="0.01" min="0" data-k="from" value="${esc(r.from)}" aria-label="${nm(r.p)} from bank"><div class="warn" data-w></div></td>
      <td><span class="ml">New cash £</span><input type="number" inputmode="decimal" step="0.01" min="0" data-k="cash" value="${esc(r.cash)}" aria-label="${nm(r.p)} new cash"></td>
      <td><span class="ml">Final chips</span><input type="number" inputmode="numeric" step="1" min="0" data-k="chips" value="${esc(r.chips)}" aria-label="${nm(r.p)} final chips" placeholder="0"></td>
      <td><span class="ml">Cash out £</span><input type="number" inputmode="decimal" step="0.01" min="0" data-k="out" value="${esc(r.out)}" aria-label="${nm(r.p)} cash out"></td>
      <td class="num" data-res></td><td><button class="rm" type="button" aria-label="Remove ${nm(r.p)}">×</button></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="empty">Pick who played above.</td></tr>';
  $('#e-rows').oninput = e => {
    const tr = e.target.closest('tr'), k = e.target.dataset.k; if (!tr || !k) return;
    d.rows[+tr.dataset.i][k] = e.target.value; check();
  };
  $('#e-rows').onclick = e => {
    if (!e.target.closest('.rm')) return;
    const i = +e.target.closest('tr').dataset.i, id = d.rows[i].p;
    d.rows.splice(i, 1);
    const t = document.querySelector(`#e-who [data-id="${CSS.escape(id)}"]`); if (t) t.setAttribute('aria-pressed', 'false');
    renderRows();
  };
  check();
}
function check() {
  const d = draft, B = before(d), cpp = DATA.settings.chipsPerPound || 100;
  let tf = 0, tc = 0, tch = 0, to = 0, missing = 0;
  document.querySelectorAll('#e-rows tr[data-i]').forEach(tr => {
    const r = d.rows[+tr.dataset.i];
    const from = +r.from || 0, cash = +r.cash || 0, out = +r.out || 0, chips = r.chips === '' ? null : +r.chips;
    tf += from; tc += cash; to += out; if (chips === null) missing++; else tch += chips;
    const res = chips === null ? null : Stats.r2(chips / cpp - from - cash);
    const cell = tr.querySelector('[data-res]');
    cell.textContent = res === null ? '–' : money(res, 1); cell.className = 'num ' + (res === null ? '' : cls(res));
    const bal = (B.players[r.p] || { balance: 0 }).balance;
    tr.querySelector('[data-w]').textContent = from > bal + 0.005 ? `Only ${money(bal)} in the bank` : '';
  });
  const stake = Stats.r2(tf + tc), value = Stats.r2(tch / cpp), gap = Stats.r2(value - stake);
  $('#t-from').textContent = money(tf); $('#t-cash').textContent = money(tc); $('#t-chips').textContent = tch; $('#t-out').textContent = money(to);
  $('#t-res').textContent = money(gap, 1);
  const c = $('#e-check'), aw = $('#absorb-wrap'), save = $('#e-save');
  let ok = false, msg;
  if (d.rows.length < 2) msg = 'Add at least two players.';
  else if (missing) msg = `${missing} player${missing > 1 ? 's' : ''} still need a chip count.`;
  else if (Math.abs(gap) < 0.005) { ok = true; msg = `Balanced: ${money(stake)} in, ${tch} chips (${money(value)}) counted.`; }
  else if (gap > 0) msg = `${money(gap)} more chips than money went in. Recount, or check someone's buy-in.`;
  else { msg = `${money(-gap)} of chips missing: ${money(stake)} went in, ${money(value)} counted.`; ok = d.absorb; }
  aw.hidden = !(gap < -0.004 && !missing && d.rows.length >= 2);
  $('#absorb-text').textContent = `Can't find them? Save anyway and hold ${money(-gap)} as unclaimed in the kitty.`;
  c.className = 'check ' + (ok ? 'ok' : 'bad'); c.textContent = msg;
  if (!d.date) { ok = false; c.textContent = 'Pick a date.'; }
  save.disabled = !ok;
  return { ok, gap };
}
async function saveDraft() {
  const d = draft, { ok, gap } = check(); if (!ok) return;
  let id = d.editing || d.date;
  if (!d.editing) { let k = 2; while (DATA.nights.some(n => n.id === id)) id = d.date + '-' + k++; }
  const night = {
    id, date: d.date,
    entries: d.rows.map(r => ({ p: r.p, from: +r.from || 0, cash: +r.cash || 0, out: +r.out || 0, chips: Math.round(+r.chips || 0) }))
  };
  if (d.undated) night.undated = true;
  if (d.note.trim()) night.note = d.note.trim();
  if (gap < -0.004) night.unclaimed = Stats.r2(-gap);
  const btn = $('#e-save'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    await store.saveNight(night);
    if (!d.editing) { tonight = []; try { localStorage.removeItem(TONIGHT_KEY); } catch (e) {} }
    draft = null; toast('Night saved'); location.hash = 'night-' + id;
  } catch (e) { btn.disabled = false; btn.textContent = 'Save night'; toast('Could not save: ' + (e.message || e.code || e)); }
}

function viewAdmin() {
  if (!canEdit) { app.innerHTML = `<section class="band"><div class="wrap"><h1>Results are entered by the organiser</h1><p class="lede">This page is view-only for you.</p></div></section>`; return; }
  app.innerHTML = `<section class="band felt"><div class="wrap"><h1 style="margin:0">Admin</h1></div></section>
  <section class="band"><div class="wrap">${adminTools()}</div></section>`;
  bindAdminTools();
}
function adminTools() {
  const ps = [...DATA.players].sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="grid2">
    <div class="card"><h2>Players</h2><p class="small" style="margin:0 0 8px">Tap a chip to change that player's colour.</p><table class="padmin"><tbody>${ps.map(p => {
      const mine = colourOf(p.id)[0], taken = c => ps.some(o => o.id !== p.id && colourOf(o.id)[0] === c);
      return `<tr><td><div class="prow"><button type="button" class="avbtn" data-colfor="${esc(p.id)}" aria-expanded="false" aria-label="Colour for ${esc(p.name)}">${av(p.id, 'lg')}</button><input value="${esc(p.name)}" data-pid="${esc(p.id)}" aria-label="Name for ${esc(p.name)}"></div>
        <div class="swatches" id="sw-${esc(p.id)}" hidden>${PAL.map(c => `<button type="button" class="sw${c[0] === mine ? ' on' : ''}${taken(c[0]) ? ' taken' : ''}" data-pick="${c[0]}" data-p="${esc(p.id)}" style="--c:${c[2]};--f:${c[3]}" title="${c[1]}${taken(c[0]) ? ' (in use)' : ''}" aria-label="${c[1]}${taken(c[0]) ? ', in use' : ''}"${c[0] === mine ? ' aria-pressed="true"' : ''}></button>`).join('')}
          ${p.colour ? `<button type="button" class="btn ghost swreset" data-pick="" data-p="${esc(p.id)}">Reset</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table>
      <div class="row-btns" style="margin-top:12px"><input id="new-player" placeholder="New player's name" style="flex:1"><button class="btn" id="add-player" type="button">Add</button></div></div>
    <div class="card" style="display:grid;gap:14px"><h2>Settings and data</h2>
      <label style="max-width:240px">Chips per £1<input type="number" id="s-cpp" min="1" step="1" value="${esc(DATA.settings.chipsPerPound || 100)}"></label>
      <div><p class="small" style="margin:0 0 6px">Restore from a backup file. This replaces everything.</p><input type="file" id="restore" accept=".json,application/json"></div>
    </div></div>`;
}
function bindAdminTools() {
  document.querySelectorAll('[data-colfor]').forEach(b => b.onclick = () => {
    const sw = $('#sw-' + CSS.escape(b.dataset.colfor)), open = sw.hidden;
    sw.hidden = !open; b.setAttribute('aria-expanded', open);
  });
  document.querySelectorAll('[data-pick]').forEach(b => b.onclick = async () => {
    const p = DATA.players.find(x => x.id === b.dataset.p), q = { ...p };
    if (b.dataset.pick) q.colour = b.dataset.pick; else delete q.colour;
    try { await store.savePlayer(q); toast(b.dataset.pick ? `${p.name} is now ${PAL.find(c => c[0] === b.dataset.pick)[1]}` : `${p.name} is back to their usual colour`); }
    catch (e) { toast('Could not save: ' + (e.message || e.code)); }
  });
  document.querySelectorAll('[data-pid]').forEach(inp => inp.onchange = async () => {
    const name = inp.value.trim(); if (!name) return;
    const p = DATA.players.find(x => x.id === inp.dataset.pid);
    await store.savePlayer({ ...p, name }); toast('Renamed');
  });
  $('#add-player').onclick = async () => {
    const name = $('#new-player').value.trim(); if (!name) return;
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'player';
    const base = id; let k = 2; while (DATA.players.some(p => p.id === id)) id = base + '-' + k++;
    await store.savePlayer({ id, name }); toast(name + ' added');
  };
  $('#s-cpp').onchange = async e => { const v = Math.round(+e.target.value); if (v > 0) { await saveSettings({ ...DATA.settings, chipsPerPound: v }); toast('Saved'); } };
  $('#restore').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    let d; try { d = JSON.parse(await f.text()); } catch (er) { toast('That file is not a backup'); return; }
    if (!d || !Array.isArray(d.players) || !Array.isArray(d.nights) || !d.settings) { toast('That file is not a backup'); return; }
    if (!(await ask(`Replace everything with this backup (${d.nights.length} nights, ${d.players.length} players)?`, 'Replace'))) return;
    try { await store.replaceAll(d); toast('Backup restored'); } catch (er) { toast('Restore failed: ' + (er.message || er.code)); }
  };
}
async function saveSettings(s) {
  try { await store.saveSettings(s); } catch (e) { toast('Could not save: ' + (e.message || e.code)); }
}

function emptyState() {
  app.innerHTML = `<section class="band felt"><div class="wrap"><h1>No nights yet</h1>
    <p class="lede">${canEdit ? 'Load the history from the old spreadsheet, or enter the first night.' : 'The organiser hasn\'t entered any results yet.'}</p>
    ${canEdit ? `<div class="row-btns"><button class="btn ghost" style="color:#fff;border-color:#ffffff55" id="load-seed" type="button">Load the sheet history</button><a class="btn ghost" style="color:#fff;border-color:#ffffff55" href="#enter">Enter a night</a></div>` : ''}</div></section>`;
  const b = $('#load-seed');
  if (b) b.onclick = async () => {
    b.disabled = true; b.textContent = 'Loading…';
    try { const d = await (await fetch('seed.json')).json(); await store.replaceAll(d); toast('History loaded'); }
    catch (e) { b.disabled = false; b.textContent = 'Load the sheet history'; toast('Could not load: ' + (e.message || e.code)); }
  };
}
function notFound() { app.innerHTML = `<section class="band"><div class="wrap"><h1>Nothing here</h1><p><a href="#table">Back to the table</a></p></div></section>`; }

/* ---------- copy a section as an image ---------- */
const todayLong = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const snapBtn = () => `<button class="snap" type="button" data-snap aria-label="Copy as image" title="Copy as image"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>`;
let h2i = null, fontCSS = null;
const loadH2I = () => h2i || (h2i = new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
  s.onload = () => window.htmlToImage ? res(window.htmlToImage) : rej(new Error('Image tool missing'));
  s.onerror = () => { h2i = null; rej(new Error("Couldn't load the image tool. Check your connection.")); };
  document.head.appendChild(s);
}));
async function snapBlob(card) {
  const lib = await loadH2I();
  // a frame around a copy of the card: brand bar on top, date underneath
  const frame = document.createElement('div');
  frame.className = 'snapframe';
  frame.style.width = (card.offsetWidth + 32) + 'px';
  frame.innerHTML = `<div class="snaphead"><img src="icons/chip.svg" alt="" width="26" height="26"><b>The Bank</b><span></span></div>`;
  frame.querySelector('.snaphead span').textContent = card.dataset.share || '';
  const clone = card.cloneNode(true);
  clone.querySelectorAll('[data-snap], details, .row-btns, button, .btn, .noshot').forEach(x => x.remove()); // buttons don't belong in the picture
  clone.style.width = card.offsetWidth + 'px';
  clone.classList.remove('snapwrap'); // its room for the button isn't wanted in the picture
  const max = +card.dataset.rows;
  if (max) {
    const rows = [...clone.querySelectorAll('tbody tr')];
    if (rows.length > max) { rows.slice(max).forEach(r => r.remove()); clone.insertAdjacentHTML('beforeend', `<p class="small" style="margin:8px 0 0">Last ${max} of ${rows.length} nights</p>`); }
    clone.querySelectorAll('.scroll').forEach(x => { x.style.overflow = 'visible'; });
  }
  frame.appendChild(clone);
  frame.insertAdjacentHTML('beforeend', `<p class="snapfoot">${esc(todayLong())}</p>`);
  document.body.appendChild(frame);
  try {
    const opts = { pixelRatio: 2, backgroundColor: getComputedStyle(document.body).backgroundColor, style: { position: 'static', left: '0', top: '0' } }; // the frame sits off-screen; draw it as if it didn't
    if (fontCSS === null) { try { fontCSS = await lib.getFontEmbedCSS(frame); } catch (e) { fontCSS = ''; } }
    if (fontCSS) opts.fontEmbedCSS = fontCSS; else opts.skipFonts = true;
    if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) await lib.toBlob(frame, opts); // Safari draws a blank first pass
    const blob = await lib.toBlob(frame, opts);
    if (!blob) throw new Error('Image came out empty');
    return blob;
  } finally { frame.remove(); }
}
async function snap(btn) {
  const card = btn.closest('[data-share]');
  btn.disabled = true; btn.classList.add('busy');
  const blobP = snapBlob(card);
  const done = () => { btn.disabled = false; btn.classList.remove('busy'); };
  try {
    // the clipboard write has to start inside the tap, so it is given the image while it's still being made
    if (navigator.clipboard && window.ClipboardItem) {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP })]); toast('Image copied. Paste it in the chat.'); return; }
      catch (e) { /* this browser won't put images on the clipboard: share or save instead */ }
    }
    const blob = await blobP;
    const file = new File([blob], 'the-bank.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast("Couldn't share the image"); }
      return;
    }
    if (dl) { await dl('the-bank.png', blob); return; }
    toast("This browser can't copy images");
  } catch (e) { toast(e.message || "Couldn't make the image"); }
  finally { done(); }
}

/* ---------- routing ---------- */
function render() {
  if (!S) return;
  draws = []; chartRO.disconnect();
  const h = location.hash.slice(1) || 'table';
  const top = h.split('-')[0];
  document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href').slice(1) === top || ((top === 'night' || top === 'year') && a.getAttribute('href') === '#nights') || (top === 'player' && a.getAttribute('href') === '#players')));
  document.querySelectorAll('#nav a[aria-current]').forEach(a => a.setAttribute('aria-current', 'page'));
  if (!S.nights.length && top !== 'enter' && top !== 'admin') return emptyState();
  if (h === 'table') viewTable();
  else if (h === 'tonight') viewTonight();
  else if (h === 'nights') viewNights();
  else if (h.startsWith('night-')) viewNight(h.slice(6));
  else if (h === 'year' || h.startsWith('year-')) viewYear(h.slice(5) || reviewYear() || new Date().getFullYear());
  else if (h === 'players') viewPlayers();
  else if (h.startsWith('player-')) viewPlayer(h.slice(7));
  else if (h === 'boards') viewBoards();
  else if (h === 'enter') viewEnter(null);
  else if (h === 'admin') viewAdmin();
  else if (h.startsWith('enter-')) viewEnter(h.slice(6));
  else notFound();
  // animate only when a page is opened, not when the data quietly refreshes underneath it
  const fresh = h !== shownView; shownView = h;
  document.body.classList.toggle('fresh', fresh);
  if (fresh) countUp();
}
let shownView = null;
let lastHash = location.hash;
addEventListener('hashchange', () => {
  const changed = location.hash !== lastHash; lastHash = location.hash;
  render(); if (changed) scrollTo(0, 0);
});
app.addEventListener('click', e => {
  const sb = e.target.closest('[data-snap]');
  if (sb) { snap(sb); return; }
  const tr = e.target.closest('tr[data-go]');
  if (tr && !e.target.closest('a,button,input')) location.hash = tr.dataset.go;
});

function applyEdit() {
  canEdit = store.canEdit && !store.offlineAt;
  $('#nav-enter').hidden = !canEdit;
  $('#foot-note').textContent = store.offlineAt ? `Offline: showing results as of ${new Date(store.offlineAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
    : store.mode === 'local' ? 'Local copy: changes are saved in this browser only.' : canEdit ? 'Editing unlocked on this device.' : 'View only. Results are entered by the organiser.';
  const lb = $('#lock-btn');
  lb.hidden = !store.unlock;
  lb.textContent = canEdit ? 'Lock editing' : 'Organiser login';
  $('#admin-btn').hidden = !canEdit;
}
function setupLock() {
  if (!store.unlock) return;
  const d = $('#pin'), inp = $('#pin-input'), err = $('#pin-err');
  $('#lock-btn').onclick = () => {
    if (canEdit) { store.lock(); draft = null; applyEdit(); if (/^#(enter|admin)/.test(location.hash)) location.hash = 'table'; else render(); toast('Editing locked'); return; }
    err.textContent = ''; inp.value = ''; d.showModal(); inp.focus();
  };
  $('#pin-cancel').onclick = () => d.close();
  $('#pin-form').onsubmit = async e => {
    e.preventDefault();
    try { await store.unlock(inp.value); d.close(); applyEdit(); render(); toast('Editing unlocked'); }
    catch (er) { err.textContent = er.message; }
  };
}

async function boot() {
  const timer = setTimeout(() => { if (!S) app.innerHTML = '<section class="band felt"><div class="wrap"><h1>Can\'t reach the bank yet</h1><p class="lede">The results haven\'t loaded. Check your connection; this page will fill in when they arrive.</p></div></section>'; }, 10000);
  try { store = await Store.open(); }
  catch (e) { clearTimeout(timer); app.innerHTML = `<section class="band felt"><div class="wrap"><h1>The bank is closed</h1><p class="lede">${esc(e.message)}</p></div></section>`; return; }
  if (!store) { clearTimeout(timer); app.innerHTML = '<section class="band felt"><div class="wrap"><h1>Sign in to see the bank</h1><p class="lede">The results are stored with this page and need you to be signed in to Claude to read them.</p></div></section>'; return; }
  applyEdit();
  setupLock();
  store.onOnline = () => { applyEdit(); toast('Back online'); };
  if (store.offlineAt) toast("You're offline: showing the last results this phone saw");
  if (store.onError) store.onError(() => toast('Lost connection to the results; showing what loaded.'));
  store.subscribe(d => {
    clearTimeout(timer);
    DATA = d; S = Stats.compute(d);
    // don't wipe a half-typed results form when data arrives from elsewhere
    if (/^#enter/.test(location.hash) && draft && document.querySelector('#e-rows')) { check(); return; }
    const y = scrollY; render(); scrollTo(0, y);
  });
  dl = await Store.downloads();
  const stamp = Stats.ymd(new Date());
  const doDl = async (name, body, btn) => {
    if (!DATA) return;
    if (!dl) return copy(body, btn);
    try { await dl(name, body); } catch (e) { if (e && e.code !== 'declined') toast('Download not available here'); }
  };
  if (!dl) { $('#dl-csv').textContent = 'Copy results (CSV)'; $('#dl-json').textContent = 'Copy backup (JSON)'; }
  $('#dl-csv').onclick = e => doDl(`poker-results-${stamp}.csv`, Stats.toCSV(DATA), e.currentTarget);
  $('#dl-json').onclick = e => doDl(`poker-backup-${stamp}.json`, JSON.stringify(DATA, null, 1), e.currentTarget);
}
boot();

/* ---------- install as an app ---------- */
if ('serviceWorker' in navigator && !window.claude && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#install-btn').hidden = false; });
addEventListener('appinstalled', () => { $('#install-btn').hidden = true; toast('Installed. Find The Bank on your home screen.'); });
$('#install-btn').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice.catch(() => {});
  installEvt = null; $('#install-btn').hidden = true;
};
if (!standalone && !window.claude && /iphone|ipad|ipod/i.test(navigator.userAgent)) $('#ios-hint').hidden = false;
}
