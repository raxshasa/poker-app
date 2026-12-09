/* Stats engine: pure functions over {settings, players, nights}. No DOM.
   A night's entry: {p, from, cash, out, chips}
     from  = money brought forward from the player's balance onto the table
     cash  = new money bought in tonight
     out   = money taken out of the bank tonight
     chips = chips in front of them at the end
   stake  = from + cash; value = chips / chipsPerPound; result = value - stake
   balance = sum(cash) - sum(out) + sum(result)                              */
(function (root) {
  const r2 = x => Math.round(x * 100) / 100;
  const MIN_RATE_GAMES = 5;

  function thirdWednesday(y, m) { // m: 0-11
    const d = new Date(y, m, 1);
    const off = (3 - d.getDay() + 7) % 7;
    return new Date(y, m, 1 + off + 14);
  }
  function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function nextGame(settings, nights, today) {
    const t = ymd(today), skip = settings.skipped || [];
    const off = s => skip.filter(d => d >= t && d < s).sort(); // called-off dates before the game we land on
    if (settings.nextGame && settings.nextGame >= t && !skip.includes(settings.nextGame)) return { date: settings.nextGame, set: true, off: off(settings.nextGame) };
    const last = nights.length ? nights[nights.length - 1].date : '';
    for (let i = 0; i < 24; i++) {
      const s = ymd(thirdWednesday(today.getFullYear(), today.getMonth() + i));
      if (s >= t && s > last && !skip.includes(s)) return { date: s, set: false, off: off(s) };
    }
    return null;
  }

  function compute(data) {
    const cpp = data.settings.chipsPerPound || 100;
    const names = Object.fromEntries(data.players.map(p => [p.id, p.name]));
    const nights = [...data.nights].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const P = {};
    const blank = id => ({
      id, name: names[id] || id, games: 0, up: 0, down: 0, nightWins: 0, busts: 0,
      cash: 0, out: 0, earnings: 0, balance: 0, bestWin: null, worstLoss: null,
      bestChips: 0, results: [], history: [], podiums: 0
    });
    for (const p of data.players) P[p.id] = blank(p.id);

    const enriched = nights.map((n, ni) => {
      const entries = n.entries.map(e => {
        const stake = r2((+e.from || 0) + (+e.cash || 0));
        const value = r2((+e.chips || 0) / cpp);
        return { ...e, stake, value, result: r2(value - stake) };
      });
      const ranked = [...entries].sort((a, b) => b.result - a.result || b.chips - a.chips);
      ranked.forEach((e, i) => { e.rank = i + 1; });
      const stakeTotal = r2(entries.reduce((s, e) => s + e.stake, 0));
      const valueTotal = r2(entries.reduce((s, e) => s + e.value, 0));
      return {
        ...n, idx: ni, entries, ranked, stakeTotal, valueTotal,
        chipsTotal: entries.reduce((s, e) => s + (+e.chips || 0), 0),
        gap: r2(valueTotal - stakeTotal), unclaimed: +n.unclaimed || 0
      };
    });

    for (const n of enriched) {
      for (const e of n.entries) {
        const s = P[e.p] || (P[e.p] = blank(e.p));
        s.games++;
        s.cash += +e.cash || 0;
        s.out += +e.out || 0;
        s.earnings += e.result;
        if (e.result >= 0) s.up++; else s.down++;
        if (e.rank === 1) s.nightWins++;
        if (e.rank <= 3) s.podiums++;
        if (!e.chips) s.busts++;
        if (s.bestWin === null || e.result > s.bestWin.v) s.bestWin = { v: e.result, night: n.id };
        if (s.worstLoss === null || e.result < s.worstLoss.v) s.worstLoss = { v: e.result, night: n.id };
        if (e.chips > s.bestChips) s.bestChips = e.chips;
        s.results.push({ night: n.id, date: n.date, undated: n.undated, ...e, field: n.entries.length });
      }
      // balance snapshot for everyone after each night
      for (const id in P) {
        const s = P[id];
        const bal = r2(s.cash - s.out + s.earnings);
        if (s.games) s.history.push({ night: n.id, date: n.date, bal, played: n.entries.some(e => e.p === id) });
      }
    }

    for (const id in P) {
      const s = P[id];
      s.cash = r2(s.cash); s.out = r2(s.out); s.earnings = r2(s.earnings);
      s.balance = r2(s.cash - s.out + s.earnings);
      const res = s.results.map(x => x.result);
      const avg = a => a.length ? r2(a.reduce((x, y) => x + y, 0) / a.length) : null;
      s.avg = avg(res);
      s.upRate = s.games ? s.up / s.games : null;
      s.bustRate = s.games ? s.busts / s.games : null;
      s.form3 = s.games >= 3 ? avg(res.slice(-3)) : null;
      s.form5 = s.games >= 5 ? avg(res.slice(-5)) : null;
      s.form10 = s.games >= 10 ? avg(res.slice(-10)) : null;
      s.avgWin = avg(res.filter(x => x >= 0));
      s.avgLoss = avg(res.filter(x => x < 0));
      // streaks
      let cur = 0, curType = null, longestUp = 0, run = 0;
      for (const x of res) { if (x >= 0) { run++; longestUp = Math.max(longestUp, run); } else run = 0; }
      for (let i = res.length - 1; i >= 0; i--) {
        const t = res[i] >= 0 ? 'up' : 'down';
        if (curType === null) curType = t;
        if (t !== curType) break;
        cur++;
      }
      s.streak = { type: curType, n: cur };
      s.longestUp = longestUp;
      let bustRun = 0;
      for (let i = s.results.length - 1; i >= 0 && !s.results[i].chips; i--) bustRun++;
      s.bustRun = bustRun;
      let sinceWin = 0;
      for (let i = s.results.length - 1; i >= 0 && s.results[i].rank !== 1; i--) sinceWin++;
      s.sinceNightWin = sinceWin;
      const lastIdx = s.results.length ? enriched.findIndex(n => n.id === s.results[s.results.length - 1].night) : -1;
      s.nightsAway = lastIdx < 0 ? null : enriched.length - 1 - lastIdx;
      s.attendance = enriched.length ? s.games / enriched.length : 0;
    }

    const bank = {
      cashIn: r2(Object.values(P).reduce((a, s) => a + s.cash, 0)),
      cashOut: r2(Object.values(P).reduce((a, s) => a + s.out, 0)),
      players: r2(Object.values(P).reduce((a, s) => a + s.balance, 0)),
      unclaimed: r2(enriched.reduce((a, n) => a + n.unclaimed, 0))
    };
    bank.pot = r2(bank.cashIn - bank.cashOut);
    bank.unexplained = r2(bank.pot - bank.players - bank.unclaimed);
    return { players: P, nights: enriched, bank, cpp };
  }

  function headToHead(S, a, b) {
    let aw = 0, bw = 0, tie = 0, net = 0; const list = [];
    for (const n of S.nights) {
      const ea = n.entries.find(e => e.p === a), eb = n.entries.find(e => e.p === b);
      if (!ea || !eb) continue;
      if (ea.result > eb.result) aw++; else if (eb.result > ea.result) bw++; else tie++;
      net += ea.result - eb.result;
      list.push({ night: n.id, a: ea.result, b: eb.result });
    }
    return { aw, bw, tie, met: aw + bw + tie, net: r2(net), list };
  }

  /* Before a night: short storylines for the players coming. */
  function storylines(S, ids) {
    const out = [];
    const ps = ids.map(id => S.players[id]).filter(Boolean);
    const all = Object.values(S.players).filter(p => p.games).sort((a, b) => b.balance - a.balance);
    const name = p => p.name;
    for (const p of ps) {
      if (!p.games) { out.push({ w: 5, t: `${name(p)} sits down for the first time.` }); continue; }
      if (p.streak.type === 'up' && p.streak.n >= 3) out.push({ w: p.streak.n, t: `${name(p)} has finished up ${p.streak.n} nights running.` });
      if (p.streak.type === 'down' && p.streak.n >= 3 && p.bustRun < p.streak.n) out.push({ w: p.streak.n, t: `${name(p)} has finished down ${p.streak.n} nights running.` });
      if (p.bustRun >= 2) out.push({ w: 4 + p.bustRun, t: `${name(p)} has busted out ${p.bustRun} nights in a row.` });
      if (p.sinceNightWin >= 8 && p.nightWins) out.push({ w: 3, t: `${name(p)} hasn't topped a night in ${p.sinceNightWin} attempts.` });
      if (!p.nightWins && p.games >= 4) out.push({ w: 3, t: `${name(p)} is still waiting for a first night win after ${p.games} games.` });
      if (p.nightsAway >= 4) out.push({ w: 4, t: `${name(p)} is back after missing ${p.nightsAway} nights.` });
      const rank = all.indexOf(p);
      if (rank > 0) {
        const above = all[rank - 1];
        const gap = r2(above.balance - p.balance);
        if (gap > 0 && gap <= 15 && ids.includes(above.id)) out.push({ w: 6, t: `${name(p)} is £${gap.toFixed(2)} behind ${name(above)} in the bank, and both are playing.` });
      }
      if (p.balance < 10) out.push({ w: 2, t: `${name(p)} has £${p.balance.toFixed(2)} in the bank, so needs new money to sit down with a full stack.` });
    }
    // closest rivalry among those playing
    let best = null;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const h = headToHead(S, ids[i], ids[j]);
      if (h.met < 5) continue;
      const score = h.met - 3 * Math.abs(h.aw - h.bw);
      if (!best || score > best.score) best = { score, a: ids[i], b: ids[j], h };
    }
    if (best) {
      const A = S.players[best.a], B = S.players[best.b];
      out.push({ w: 5, t: `Closest rivalry at the table: ${A.name} ${best.h.aw}–${best.h.bw} ${B.name} over ${best.h.met} shared nights.` });
    }
    return out.sort((a, b) => b.w - a.w).map(x => x.t);
  }

  /* After a night: awards and any all-time records it set. */
  function awards(S, nightId) {
    const n = S.nights.find(x => x.id === nightId);
    if (!n) return [];
    const nm = id => (S.players[id] || { name: id }).name;
    const A = [];
    const top = n.ranked[0], last = n.ranked[n.ranked.length - 1];
    A.push({ k: 'Top of the table', who: top.p, v: top.result, why: `finished £${top.result.toFixed(2)} up` });
    if (n.ranked.length > 2) A.push({ k: 'Wooden spoon', who: last.p, v: last.result, why: `finished £${Math.abs(last.result).toFixed(2)} down` });
    for (const e of n.entries) if (e.stake && e.value >= 2 * e.stake) A.push({ k: 'Doubled up', who: e.p, why: `turned £${e.stake.toFixed(2)} into £${e.value.toFixed(2)}` });
    const busts = n.entries.filter(e => !e.chips);
    if (busts.length) A.push({ k: 'Busted out', who: busts.map(e => e.p), why: 'left with no chips' });
    const before = S.nights.slice(0, n.idx);
    const prevBestWin = Math.max(-Infinity, ...before.flatMap(x => x.entries.map(e => e.result)));
    const prevBestChips = Math.max(0, ...before.flatMap(x => x.entries.map(e => e.chips)));
    if (before.length > 3 && top.result > prevBestWin) A.push({ k: 'New record', who: top.p, why: `biggest single-night win ever (was £${prevBestWin.toFixed(2)})` });
    const big = n.entries.reduce((a, e) => e.chips > a.chips ? e : a, n.entries[0]);
    if (before.length > 3 && big.chips > prevBestChips) A.push({ k: 'New record', who: big.p, why: `biggest chip stack ever: ${big.chips} (was ${prevBestChips})` });
    for (const e of n.entries) {
      const p = S.players[e.p];
      const idx = p.results.findIndex(r => r.night === n.id);
      if (idx > 0 && e.rank === 1) {
        let dry = 0;
        for (let i = idx - 1; i >= 0 && p.results[i].rank !== 1; i--) dry++;
        if (dry >= 6) A.push({ k: 'Drought over', who: e.p, why: `first night win in ${dry} games` });
      }
      if (idx === 0) A.push({ k: 'Debut', who: e.p, why: e.result >= 0 ? 'finished up on a first night' : 'first night at the table' });
    }
    return A.map(a => ({ ...a, names: Array.isArray(a.who) ? a.who.map(nm) : [nm(a.who)] }));
  }

  /* Hall of fame: all-time single records, with who holds them (ties share). */
  function records(S) {
    const ps = Object.values(S.players).filter(p => p.games);
    const all = S.nights.flatMap(n => n.entries.map(e => ({ ...e, night: n.id })));
    if (!all.length) return [];
    const best = (list, val, lowest) => {
      const v = lowest ? Math.min(...list.map(val)) : Math.max(...list.map(val));
      return { v, hits: list.filter(x => val(x) === v) };
    };
    const one = (k, fmt, r, isNight) => ({
      k, fmt, v: r.v,
      who: [...new Set(r.hits.map(h => isNight ? h.p : h.id))],
      night: isNight && r.hits.length === 1 ? r.hits[0].night : null
    });
    const field = best(S.nights, n => n.entries.length);
    return [
      one('Biggest night', 'money', best(all, e => e.result), true),
      one('Tallest stack', 'chips', best(all, e => e.chips), true),
      one('Longest hot streak', 'nights-up', best(ps, p => p.longestUp)),
      one('Most nights topped', 'int', best(ps, p => p.nightWins)),
      one('Worst night', 'money', best(all, e => e.result, true), true),
      one('Most busts', 'busts', best(ps, p => p.busts)),
      one('Ever-present', 'nights', best(ps, p => p.games)),
      { k: 'Fullest table', fmt: 'players', v: field.v, who: [], night: field.hits.length === 1 ? field.hits[0].id : null, nights: field.hits.map(n => n.id) }
    ];
  }

  /* Leaderboards: [{key,title,fmt,rows:[{p,v}]}] */
  function boards(S) {
    const ps = Object.values(S.players).filter(p => p.games);
    const rated = ps.filter(p => p.games >= MIN_RATE_GAMES);
    const mk = (key, title, fmt, list, val, asc) => ({
      key, title, fmt,
      rows: list.map(p => ({ p: p.id, name: p.name, v: val(p) })).filter(r => r.v !== null && r.v !== undefined)
        .sort((a, b) => asc ? a.v - b.v : b.v - a.v)
    });
    return [
      mk('balance', 'In the bank', 'money', ps, p => p.balance),
      mk('earnings', 'All-time winnings', 'money', ps, p => p.earnings),
      mk('nightWins', 'Nights topped', 'int', ps, p => p.nightWins),
      mk('upRate', `Finish-up rate (${MIN_RATE_GAMES}+ nights)`, 'pct', rated, p => p.upRate),
      mk('form5', 'Form: last 5 nights', 'money', rated, p => p.form5),
      mk('avg', `Average night (${MIN_RATE_GAMES}+ nights)`, 'money', rated, p => p.avg),
      mk('bestWin', 'Biggest single win', 'money', ps, p => p.bestWin && p.bestWin.v),
      mk('bestChips', 'Biggest chip finish', 'int', ps, p => p.bestChips),
      mk('longestUp', 'Longest up streak', 'int', ps, p => p.longestUp),
      mk('games', 'Nights played', 'int', ps, p => p.games),
      mk('bustRate', `Bust rate (${MIN_RATE_GAMES}+ nights)`, 'pct', rated, p => p.bustRate)
    ];
  }

  /* A calendar year in one object: the year's own standings plus the storylines worth telling.
     Anything that doesn't say much (a tie for everyone, a one-night sample) is left null. */
  function yearSummary(S, year) {
    const y = String(year);
    const nights = S.nights.filter(n => n.date.slice(0, 4) === y);
    if (!nights.length) return null;
    const inYear = (yy, n) => n.date.slice(0, 4) === yy;
    const tally = yy => {
      const T = {};
      for (const n of S.nights) if (inYear(yy, n)) for (const e of n.entries) {
        const t = T[e.p] || (T[e.p] = { p: e.p, net: 0, games: 0, up: 0, wins: 0, busts: 0, results: [] });
        t.net += e.result; t.games++; if (e.result >= 0) t.up++; if (e.rank === 1) t.wins++; if (!e.chips) t.busts++;
        t.results.push({ night: n.id, date: n.date, result: e.result, rank: e.rank, field: n.entries.length });
      }
      for (const t of Object.values(T)) t.net = r2(t.net);
      return T;
    };
    const T = tally(y);
    const standings = Object.values(T).sort((a, b) => b.net - a.net || b.games - a.games);
    const N = nights.length;
    const all = nights.flatMap(n => n.entries.map(e => ({ ...e, night: n.id, date: n.date })));
    const champion = standings[0], spoon = standings[standings.length - 1];

    // how the year compares with the others (only years with a full calendar behind them count as "yet")
    const years = {};
    for (const n of S.nights) years[n.date.slice(0, 4)] = (years[n.date.slice(0, 4)] || 0) + 1;
    const others = Object.entries(years).filter(([k]) => k !== y);
    const busiest = others.sort((a, b) => b[1] - a[1])[0] || null;
    const quietest = others.length >= 2 && others.every(([, c]) => c > N);

    // the longest wait between two nights in the year
    const day = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    let gap = null;
    for (let i = 1; i < N; i++) {
      const d = Math.round((day(nights[i].date) - day(nights[i - 1].date)) / 864e5);
      if (!gap || d > gap.days) gap = { days: d, from: nights[i - 1].id, to: nights[i].id };
    }

    const losses = r2(standings.filter(t => t.net < 0).reduce((a, t) => a - t.net, 0));
    const bestNight = all.reduce((a, e) => e.result > a.result ? e : a, all[0]);
    const worstNight = all.reduce((a, e) => e.result < a.result ? e : a, all[0]);
    const bigStack = all.reduce((a, e) => e.chips > a.chips ? e : a, all[0]);

    // year on year, for players with a result in both
    const prevY = String(+y - 1), P = years[prevY] ? tally(prevY) : {};
    const moves = standings.filter(t => P[t.p]).map(t => ({ p: t.p, was: P[t.p].net, now: t.net, delta: r2(t.net - P[t.p].net) }));
    const riser = moves.length ? moves.reduce((a, m) => m.delta > a.delta ? m : a) : null;
    const faller = moves.length ? moves.reduce((a, m) => m.delta < a.delta ? m : a) : null;

    // topping back-to-back nights
    const doubles = [];
    for (let i = 1; i < N; i++) if (nights[i].ranked[0].p === nights[i - 1].ranked[0].p) doubles.push({ p: nights[i].ranked[0].p, a: nights[i - 1].id, b: nights[i].id });

    const firstNight = p => (S.players[p].results[0] || {}).night;

    // regulars who went missing: 2+ nights the year before, or 5+ in all, then none or one this year
    const end = y + '-12-31';
    const missing = [];
    for (const pl of Object.values(S.players)) {
      const before = pl.results.filter(r => r.date < y);
      if (!before.length) continue;
      const now = T[pl.id] ? T[pl.id].games : 0;
      if (now > 1) continue;
      const perYear = {};
      for (const r of before) perYear[r.date.slice(0, 4)] = (perYear[r.date.slice(0, 4)] || 0) + 1;
      const first = +before[0].date.slice(0, 4), counts = [];
      for (let k = first; k < +y; k++) counts.push(perYear[k] || 0);
      // once a year, every year: not missing, just keeping to their own schedule
      const tradition = now === 1 && counts.length >= 2 && counts.every(c => c >= 1 && c <= 2);
      const lastYear = perYear[prevY] || 0;
      if (lastYear < 2 && before.length < 5 && !tradition) continue;
      const snap = pl.history.filter(h => h.date <= end).pop();
      missing.push({
        p: pl.id, now, lastYear, total: before.length,
        lastSeen: before[before.length - 1].date,
        bank: snap ? snap.bal : 0, tradition
      });
    }
    missing.sort((a, b) => a.now - b.now || a.lastSeen.localeCompare(b.lastSeen));
    return {
      year: +y, nights, count: N,
      pot: r2(nights.reduce((a, n) => a + n.stakeTotal, 0)),
      avgField: r2(all.length / N),
      busts: all.filter(e => !e.chips).length,
      standings, champion, spoon: standings.length > 2 && spoon.net < 0 ? spoon : null,
      championAllUp: champion.up === champion.games && champion.games >= 3,
      spoonShare: losses && spoon.net < 0 ? spoon.net / -losses : 0, losses,
      everPresent: N >= 3 ? standings.filter(t => t.games === N).map(t => t.p) : [],
      cameos: standings.filter(t => t.games === 1).map(t => t.p),
      debuts: !years[prevY] ? [] : standings.filter(t => nights.some(n => n.id === firstNight(t.p))).map(t => ({ p: t.p, result: T[t.p].results[0].result })),
      bestNight, worstNight, bigStack, doubles, gap,
      neverUp: standings.filter(t => t.games >= 3 && t.up === 0).map(t => t.p),
      prevYear: years[prevY] ? +prevY : null, prevCount: years[prevY] || 0,
      busiest: busiest ? { year: +busiest[0], count: busiest[1] } : null, quietest,
      riser: riser && riser.delta > 0 ? riser : null, faller: faller && faller.delta < 0 ? faller : null,
      missing, missingBank: r2(missing.filter(m => !m.now).reduce((a, m) => a + m.bank, 0)),
      fallerAgain: !!(faller && faller.delta < 0 && years[prevY] && (yearSummary(S, prevY).faller || {}).p === faller.p)
    };
  }

  function toCSV(data) {
    const S = compute(data);
    const q = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    const lines = [['Date', 'Player', 'Brought forward', 'Buy in', 'Cash out', 'Final chips', 'Final value', 'Result', 'Rank', 'Note'].join(',')];
    for (const n of S.nights) for (const e of n.ranked)
      lines.push([n.undated ? 'Before 2023-05-26' : n.date, S.players[e.p].name, e.from, e.cash, e.out, e.chips, e.value.toFixed(2), e.result.toFixed(2), e.rank, n.note || ''].map(q).join(','));
    return lines.join('\n');
  }

  const api = { compute, headToHead, storylines, awards, boards, records, yearSummary, nextGame, thirdWednesday, ymd, toCSV, r2, MIN_RATE_GAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Stats = api;
})(typeof window !== 'undefined' ? window : globalThis);
