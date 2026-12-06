/* Token Launch Radar dashboard. Reads window.RADAR (data.js) and renders
   from it. No network, no fetch, no external resource. */
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) { document.body.textContent = 'No data found.'; return; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n == null) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
    return '$' + n;
  }
  function full(n) { return n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(n) {
    if (n == null) return '—';
    var s = (n > 0 ? '+' : '') + n.toFixed(1) + '%';
    return '<span class="' + (n < 0 ? 'neg' : 'pos') + '">' + s + '</span>';
  }
  function age(n) { return n == null ? 'unknown' : n + 'd'; }
  function chains(c) { return c && c.length ? c.slice(0, 3).join(', ') + (c.length > 3 ? ' +' + (c.length - 3) : '') : '—'; }
  function $(id) { return document.getElementById(id); }

  /* Overview */
  var total = R.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  var top = R.rows[0];
  var cards = [
    ['Protocols in snapshot', '758', 'as of ' + R.as_of],
    ['Ranked board', String(R.board_size), R.watchlist_size + ' watchlist + ' + (R.board_size - R.watchlist_size) + ' more'],
    ['Watchlist coverage', R.watchlist_size + ' / ' + R.watchlist_size, 'all ranked'],
    ['Live-token protocols', '158', 'token already trades'],
    ['Uncertain protocols', '258', 'symbol, no CoinGecko id'],
    ['Excluded protocols', '144', 'fail a written rule'],
    ['Total implied value', money(total), 'sum of 198 estimates'],
    ['Typical error', '×3.59', 'MedALE 1.277'],
  ];
  $('overview').innerHTML = cards.map(function (c) {
    return '<div class="card"><div class="k">' + c[0] + '</div><div class="v">' + c[1] + '</div><div class="s">' + c[2] + '</div></div>';
  }).join('');
  $('m-asof').textContent = R.as_of;

  /* Integrity self-check: recompute the board in the browser; failures are shown, never hidden. */
  (function () {
    var el = $('integrity'), m = R.model, f = [];
    var re = R.rows.map(function (r) { return Math.max(1, Math.round(Math.exp(m.log_intercept + m.log_slope * Math.log(r.tvl_usd)))); });
    var bad = R.rows.filter(function (r, j) { return re[j] !== r.implied_value_usd; }).length;
    if (bad) f.push(bad + ' values mismatch');
    var ord = R.rows.slice().sort(function (a, b) {
      return b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd
        || (a.age_days === null ? 1 : b.age_days === null ? -1 : a.age_days - b.age_days)
        || (a.slug < b.slug ? -1 : 1);
    });
    if (ord.some(function (r, j) { return r.slug !== R.rows[j].slug || r.rank !== j + 1; })) f.push('rank/order mismatch');
    var tb = 0, tr = 0;
    R.rows.forEach(function (r, j) { tb += r.implied_value_usd; tr += re[j]; });
    if (tb !== tr) f.push('totals mismatch');
    var ws = new Set(R.watchlist || []);
    if (ws.size !== 40 || R.rows.some(function (r) { return r.watchlist !== ws.has(r.slug); })) f.push('watchlist mismatch');
    var uni = R.universe || [], c = {};
    uni.forEach(function (u) { c[u.cls] = (c[u.cls] || 0) + 1; });
    var ok = uni.length === 758 && c.ranked === 198 && c.live === 158 && c.uncertain === 258 && c.excluded === 144
      && uni.every(function (u) { return u.cls !== 'ranked' || R.rows.some(function (r) { return r.slug === u.slug; }); })
      && R.uncertain.every(function (p) { return uni.some(function (u) { return u.slug === p.slug && u.cls === 'uncertain'; }); })
      && R.excluded.every(function (p) { return uni.some(function (u) { return u.slug === p.slug && u.cls === 'excluded'; }); });
    if (!ok) f.push('universe mismatch');
    el.textContent = f.length ? 'Integrity check FAILED: ' + f.join('; ') + '.'
      : 'Integrity check: 198/198 values recomputed · ranks verified · totals match · watchlist 40/40 · universe 758 accounted for';
    el.className = 'integrity ' + (f.length ? 'bad' : 'ok');
  })();

  /* Chart helpers: horizontal bars, donut, log-scale interval chart */
  var PALETTE = ['#0f7a5a', '#4a6fa5', '#b7791f', '#7c6aa8'];
  /* Shorten a label at a word boundary, never mid-word. */
  function shortLabel(s, w) {
    var max = Math.floor(w / 5.8);
    if (s.length <= max) return s;
    var c = s.slice(0, max - 1), i = c.lastIndexOf(' ');
    return (i > 4 ? c.slice(0, i) : c) + '…';
  }
  function hbars(el, items, fmt, opts) {
    var lw = (opts || {}).labelW || 112, bw = (opts || {}).barW || 150;
    var max = 0, i, d;
    for (i = 0; i < items.length; i++) if (items[i].value > max) max = items[i].value;
    var h = items.length * 22 + 8, s = '<svg viewBox="0 0 360 ' + h + '" width="100%" role="img">';
    for (i = 0; i < items.length; i++) {
      d = items[i];
      var y = 8 + i * 22, w = Math.max(1, d.value / max * bw);
      s += '<text x="0" y="' + (y + 11) + '" class="cl">' + esc(shortLabel(d.label, lw)) + '</text>'
        + '<rect x="' + lw + '" y="' + y + '" width="' + w.toFixed(1) + '" height="14" rx="2" fill="' + (d.color || PALETTE[0]) + '"/>'
        + '<text x="' + (lw + 6 + w) + '" y="' + (y + 11) + '" class="cv">' + (d.text || fmt(d.value)) + '</text>';
    }
    el.innerHTML = s + '</svg>';
  }
  function donut(el, parts) {
    var tot = 0, i, off = 0, s = '<svg viewBox="0 0 340 140" width="100%" role="img">';
    for (i = 0; i < parts.length; i++) tot += parts[i].value;
    for (i = 0; i < parts.length; i++) {
      var f = parts[i].value / tot;
      s += '<circle cx="70" cy="70" r="52" fill="none" stroke="' + PALETTE[i] + '" stroke-width="22" stroke-dasharray="' + (f * 326.7).toFixed(1) + ' 326.7" stroke-dashoffset="' + (-off * 326.7).toFixed(1) + '" transform="rotate(-90 70 70)"/>';
      off += f;
    }
    s += '<text x="70" y="67" text-anchor="middle" class="dn">' + tot + '</text><text x="70" y="83" text-anchor="middle" class="ds">protocols</text>';
    for (i = 0; i < parts.length; i++) {
      var y = 34 + i * 30;
      s += '<rect x="150" y="' + (y - 10) + '" width="12" height="12" fill="' + PALETTE[i] + '"/>'
        + '<text x="168" y="' + y + '" class="cl">' + esc(parts[i].label) + ' ' + parts[i].value + ' (' + (100 * parts[i].value / tot).toFixed(1) + '%)</text>';
    }
    el.innerHTML = s + '</svg>';
  }
  function ilog(el, r) {
    var m = R.model, iv = r.implied_value_usd;
    var bands = [['50%', m.pi50_low, m.pi50_high], ['80%', m.pi80_low, m.pi80_high], ['90%', m.pi90_low, m.pi90_high]];
    var lo = iv * m.pi90_low, hi = iv * m.pi90_high;
    var x = function (v) { return 50 + (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) * 250; };
    var s = '<svg viewBox="0 0 520 108" width="100%" role="img">';
    bands.forEach(function (b, i) {
      var y = 14 + i * 26, a = x(iv * b[1]), c = x(iv * b[2]);
      s += '<text x="0" y="' + (y + 11) + '" class="cl">' + b[0] + '</text>'
        + '<rect x="' + a.toFixed(1) + '" y="' + y + '" width="' + Math.max(1, c - a).toFixed(1) + '" height="14" rx="2" fill="' + PALETTE[i] + '"/>'
        + '<text x="306" y="' + (y + 11) + '" class="cv">' + money(iv * b[1]) + ' – ' + money(iv * b[2]) + '</text>';
    });
    s += '<line x1="' + x(iv).toFixed(1) + '" y1="8" x2="' + x(iv).toFixed(1) + '" y2="92" stroke="#333" stroke-width="1.5"/>'
      + '<text x="50" y="104" class="cv">' + money(lo) + '</text>'
      + '<text x="300" y="104" text-anchor="end" class="cv">' + money(hi) + '</text>'
      + '<text x="306" y="104" class="cv">implied ' + money(iv) + '</text>';
    el.innerHTML = s + '</svg>';
  }

  /* Universe chart + highlights */
  donut($('ch-universe'), [
    { label: 'Live-token', value: 158 },
    { label: 'Uncertain', value: 258 },
    { label: 'Pre-token', value: 342 },
  ]);
  $('u-text').textContent = '758 protocols in three mutually exclusive groups: 158 live-token (20.8%), 258 uncertain (34.0%), 342 pre-token (45.1%). The 40 watchlist protocols sit inside the pre-token group, not beside it — never double-counted.';
  (function () {
    var oldest = null, fastest = null;
    R.rows.forEach(function (r) {
      if (r.age_days != null && (!oldest || r.age_days > oldest.age_days)) oldest = r;
      if (r.change_7d != null && (!fastest || r.change_7d > fastest.change_7d)) fastest = r;
    });
    var bigTvl = R.rows[0];
    $('highlights').innerHTML = [
      'Rank 1: ' + top.name + ' — implied ' + full(top.implied_value_usd) + '.',
      'Largest TVL: ' + bigTvl.name + ' — ' + full(bigTvl.tvl_usd) + '.',
      'Oldest ranked protocol: ' + oldest.name + ' — ' + oldest.age_days + ' days.',
      'Fastest 7-day growth among ranked protocols: ' + fastest.name + ' — +' + fastest.change_7d.toFixed(1) + '%.',
      'Total modelled implied value of the board: ' + full(total) + '.',
    ].map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
  })();

  /* Charts */
  var topN = 10;
  function renderTop() {
    var list = R.rows.slice(0, topN).map(function (r) {
      return { label: r.rank + '. ' + r.name, value: r.implied_value_usd };
    });
    hbars($('ch-top'), list, money, { labelW: 170, barW: 120 });
    $('cap-top').textContent = 'Top ' + topN + ' of 198 by modelled implied value. Model estimates, not prices; the order is the TVL order.';
    $('top10').className = topN === 10 ? 'on' : '';
    $('top20').className = topN === 20 ? 'on' : '';
  }
  $('top10').addEventListener('click', function () { topN = 10; renderTop(); });
  $('top20').addEventListener('click', function () { topN = 20; renderTop(); });
  renderTop();
  (function () {
    var buckets = [['Under $10M', 0], ['$10M–$50M', 0], ['$50M–$100M', 0], ['$100M–$1B', 0], ['$1B or more', 0]];
    R.rows.forEach(function (r) {
      var t = r.tvl_usd;
      buckets[t < 1e7 ? 0 : t < 5e7 ? 1 : t < 1e8 ? 2 : t < 1e9 ? 3 : 4][1]++;
    });
    hbars($('ch-tvl'), buckets.map(function (b) { return { label: b[0], value: b[1] }; }), function (v) { return v + ' protocols'; });
    $('cap-tvl').textContent = 'Ranked TVL: ' + money(R.rows[R.rows.length - 1].tvl_usd) + ' to ' + money(R.rows[0].tvl_usd) + '. Most under $100M.';
  })();
  (function () {
    var byCat = {};
    R.rows.forEach(function (r) {
      var c = r.category || 'Unknown';
      byCat[c] = byCat[c] || { count: 0, tvl: 0 };
      byCat[c].count++;
      byCat[c].tvl += r.tvl_usd;
    });
    var list = Object.keys(byCat).map(function (k) { return { label: k, value: byCat[k].count, tvl: byCat[k].tvl }; })
      .sort(function (a, b) { return b.value - a.value; }).slice(0, 10);
    hbars($('ch-cat'), list, function (v) { return v + ' protocols'; });
    var top3 = list.slice(0, 3).map(function (d) { return d.label + ' ' + money(d.tvl) + ' TVL'; }).join(' · ');
    $('cap-cat').textContent = 'Top 10 categories by count. Largest by TVL: ' + top3 + '.';
  })();
  (function () {
    var byChain = {};
    R.rows.forEach(function (r) {
      var c = (r.chains && r.chains[0]) || 'Unknown';
      byChain[c] = (byChain[c] || 0) + 1;
    });
    var list = Object.keys(byChain).map(function (k) { return { label: k, value: byChain[k] }; })
      .sort(function (a, b) { return b.value - a.value; }).slice(0, 8);
    var other = R.rows.length - list.reduce(function (a, d) { return a + d.value; }, 0);
    if (other > 0) list.push({ label: 'Other chains', value: other });
    hbars($('ch-chain'), list, function (v) { return v + ' protocols'; });
    $('cap-chain').textContent = 'Counted by main chain; a protocol on several chains counts once, so bars sum to 198.';
  })();
  (function () {
    var items = [50, 100, 150].map(function (cap) {
      var gas = R.rows.filter(function (r) { return r.farm_capital_usd === cap; }).map(function (r) { return r.farm_gas_total_usd; });
      var lo = Math.min.apply(null, gas), hi = Math.max.apply(null, gas);
      var slo = Math.round(100 * lo / cap), shi = Math.round(100 * hi / cap);
      var gasText = lo === hi ? '$' + lo : '$' + lo + '–$' + hi;
      var shareText = slo === shi ? slo + '%' : slo + '–' + shi + '%';
      return { label: '$' + cap + ' capital', value: shi, text: 'gas ' + gasText + ' · ' + shareText };
    });
    items.push({ label: '$0 verif-first', value: 0, text: '$0 capital · $0 gas' });
    hbars($('ch-farm'), items, function (v) { return v + '%'; });
    $('cap-farm').textContent = 'Bars show the highest estimated gas share in each capital band. The $0 verification-first plan allocates no capital and no gas.';
  })();
  (function () {
    var ageKnown = R.rows.filter(function (r) { return r.age_days != null; }).length;
    var growthKnown = R.rows.filter(function (r) { return r.change_7d != null; }).length;
    var items = [
      { label: 'Age known', n: ageKnown, d: 198 },
      { label: 'Growth known', n: growthKnown, d: 198 },
      { label: 'Live mcap positive', n: R.validation.n, d: 158 },
      { label: 'Watchlist coverage', n: 40, d: 40 },
    ].map(function (q) {
      var p = 100 * q.n / q.d;
      return { label: q.label, value: p, text: q.n + ' of ' + q.d + ' (' + p.toFixed(1) + '%)' };
    });
    hbars($('ch-quality'), items, function (v) { return v.toFixed(1) + '%'; });
    $('cap-quality').textContent = 'Each bar is a percentage of its own denominator: age and growth of 198 ranked protocols, live market cap of 158 live-token protocols, watchlist coverage of the 40 required watchlist protocols. The watchlist is also 40 of the 198 ranked protocols (20.2% of the board). Parent protocol is not a snapshot field: 0 of 758 carry it.';
  })();
  (function () {
    var v = R.validation;
    hbars($('ch-valid'), [
      { label: 'Median ALE', value: v.med_ale },
      { label: 'Mean ALE', value: v.mean_ale },
      { label: 'P90 ALE', value: v.p90_ale },
    ], function (x) { return x.toFixed(3); });
    $('cap-valid').textContent = 'Absolute log error on live tokens (lower is better). MedAPE 0.850, bias −0.020, observed 80% interval coverage 0.800. Validation results, not a promise about pre-token protocols.';
  })();

  /* Filters */
  var catSel = $('f-cat');
  var chainSel = $('f-chain');
  var cats = [], chainSet = {};
  R.rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    (r.chains || []).forEach(function (c) { chainSet[c] = true; });
  });
  cats.sort().forEach(function (c) { catSel.add(new Option(c, c)); });
  Object.keys(chainSet).sort().forEach(function (c) { chainSel.add(new Option(c, c)); });

  var state = { q: '', cat: '', chain: '', tvl: '', age: '', growth: '', rank: '', watch: false, sort: 'rank' };
  var rowsEl = $('rows');
  var countEl = $('count');
  var cmp = [];

  function filtered() {
    var q = state.q.toLowerCase();
    return R.rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.tvl === 'b' && r.tvl_usd < 1e9) return false;
      if (state.tvl === 'm' && (r.tvl_usd < 1e8 || r.tvl_usd >= 1e9)) return false;
      if (state.tvl === 's' && r.tvl_usd >= 1e8) return false;
      if (state.age === 'u' && r.age_days != null) return false;
      if (state.age === 'y' && !(r.age_days != null && r.age_days < 180)) return false;
      if (state.age === 'm' && !(r.age_days != null && r.age_days >= 180 && r.age_days < 365)) return false;
      if (state.age === 'o' && !(r.age_days != null && r.age_days >= 365)) return false;
      if (state.growth === 'p' && !(r.change_7d != null && r.change_7d > 0)) return false;
      if (state.growth === 'n' && !(r.change_7d != null && r.change_7d < 0)) return false;
      if (state.rank === 't10' && r.rank > 10) return false;
      if (state.rank === 't50' && (r.rank <= 10 || r.rank > 50)) return false;
      if (state.rank === 't100' && (r.rank <= 50 || r.rank > 100)) return false;
      if (state.rank === 'rest' && r.rank <= 100) return false;
      if (state.watch && !r.watchlist) return false;
      return true;
    });
  }
  function sorted(list) {
    var k = state.sort;
    var arr = list.slice();
    if (k === 'rank') arr.sort(function (a, b) { return a.rank - b.rank; });
    if (k === 'tvl') arr.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    if (k === 'change') arr.sort(function (a, b) { return (b.change_7d || -1e9) - (a.change_7d || -1e9); });
    if (k === 'implied') arr.sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; });
    if (k === 'age') arr.sort(function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); });
    return arr;
  }
  function activeFilters() {
    var parts = [];
    if (state.q) parts.push('search "' + state.q + '"');
    if (state.cat) parts.push('category ' + state.cat);
    if (state.chain) parts.push('chain ' + state.chain);
    if (state.tvl) parts.push('TVL ' + ({ b: '$1B+', m: '$100M–$1B', s: 'under $100M' })[state.tvl]);
    if (state.age) parts.push('age ' + ({ u: 'unknown', y: 'under 180d', m: '180–364d', o: '365d+' })[state.age]);
    if (state.growth) parts.push('growth ' + (state.growth === 'p' ? 'positive' : 'negative'));
    if (state.rank) parts.push('rank ' + ({ t10: '1–10', t50: '11–50', t100: '51–100', rest: '101–198' })[state.rank]);
    if (state.watch) parts.push('watchlist only');
    return parts.length ? 'Active filters: ' + parts.join(' · ') + '.' : 'No filters active.';
  }
  function renderBoard() {
    var list = sorted(filtered());
    countEl.textContent = 'Showing ' + list.length + ' of ' + R.board_size + ' ranked protocols.';
    $('f-active').textContent = activeFilters();
    rowsEl.innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td>' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</td>' +
        '<td>' + esc(r.category || '—') + '</td><td>' + esc(chains(r.chains)) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + money(r.pi_low_usd) + ' – ' + money(r.pi_high_usd) + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td><input type="checkbox" class="cmp" data-slug="' + esc(r.slug) + '"' + (cmp.indexOf(r.slug) >= 0 ? ' checked' : '') + ' aria-label="Compare ' + esc(r.name) + '"></td></tr>';
    }).join('') || '<tr><td colspan="10">No protocols match. Reset the filters to see all 198.</td></tr>';
    $('cmp-go').disabled = cmp.length < 2;
  }
  function bind(id, ev, fn) { $(id).addEventListener(ev, fn); }
  bind('q', 'input', function (e) { state.q = e.target.value; renderBoard(); });
  bind('f-cat', 'change', function (e) { state.cat = e.target.value; renderBoard(); });
  bind('f-chain', 'change', function (e) { state.chain = e.target.value; renderBoard(); });
  bind('f-tvl', 'change', function (e) { state.tvl = e.target.value; renderBoard(); });
  bind('f-age', 'change', function (e) { state.age = e.target.value; renderBoard(); });
  bind('f-growth', 'change', function (e) { state.growth = e.target.value; renderBoard(); });
  bind('f-rank', 'change', function (e) { state.rank = e.target.value; renderBoard(); });
  bind('f-watch', 'change', function (e) { state.watch = e.target.checked; renderBoard(); });
  bind('sort', 'change', function (e) { state.sort = e.target.value; renderBoard(); });
  bind('f-reset', 'click', function () {
    state = { q: '', cat: '', chain: '', tvl: '', age: '', growth: '', rank: '', watch: false, sort: 'rank' };
    ['q', 'f-cat', 'f-chain', 'f-tvl', 'f-age', 'f-growth', 'f-rank', 'sort'].forEach(function (id) { $(id).value = id === 'sort' ? 'rank' : ''; });
    $('f-watch').checked = false;
    renderBoard();
  });
  document.querySelectorAll('#board th[data-k]').forEach(function (th) {
    th.addEventListener('click', function () {
      state.sort = th.getAttribute('data-k');
      $('sort').value = state.sort;
      renderBoard();
    });
  });
  rowsEl.addEventListener('click', function (e) {
    if (e.target.classList.contains('cmp')) return;
    var tr = e.target.closest('tr');
    if (tr && tr.getAttribute('data-slug')) openDetail(tr.getAttribute('data-slug'));
  });
  rowsEl.addEventListener('change', function (e) {
    if (!e.target.classList.contains('cmp')) return;
    var s = e.target.getAttribute('data-slug');
    if (e.target.checked) { if (cmp.length < 4 && cmp.indexOf(s) < 0) cmp.push(s); else e.target.checked = false; }
    else cmp = cmp.filter(function (x) { return x !== s; });
    renderBoard();
  });

  /* Detail view */
  var detail = $('detail');
  var current = null;
  function gasFor(cap, hold) {
    var weeks = Math.floor(hold / 7);
    return 3 + (cap >= 150 ? 8 : 4) + 2 + 2 * weeks;
  }
  function holdFor(a) { return a == null ? 30 : a < 180 ? 60 : a < 365 ? 45 : 30; }
  function openDetail(slug) {
    var r = null;
    R.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    current = r;
    $('d-name').innerHTML = esc(r.name) + ' <span class="note">rank ' + r.rank + ' of ' + R.board_size + (r.watchlist ? ' · watchlist' : '') + '</span>';
    $('d-sub').textContent = 'Snapshot fact: ' + r.name + ' records no token as of ' + R.as_of + '. Implied value is a model estimate, not a price.';
    $('d-facts').innerHTML =
      '<dt>Category</dt><dd>' + esc(r.category || '—') + '</dd>' +
      '<dt>Chains</dt><dd>' + esc((r.chains || []).join(', ') || '—') + '</dd>' +
      '<dt>TVL</dt><dd>' + full(r.tvl_usd) + '</dd>' +
      '<dt>7-day change</dt><dd>' + (r.change_7d == null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</dd>' +
      '<dt>Age</dt><dd>' + (r.age_days == null ? 'unknown' : r.age_days + ' days') + '</dd>';
    $('d-value').innerHTML =
      '<dt>Implied value</dt><dd><b>' + full(r.implied_value_usd) + '</b></dd>' +
      '<dt>80% interval</dt><dd>' + full(r.pi_low_usd) + ' – ' + full(r.pi_high_usd) + '</dd>' +
      '<dt>Formula</dt><dd>round(exp(6.9646 + 0.5223 × ln(TVL)))</dd>' +
      '<dt>TVL in formula</dt><dd>' + full(r.tvl_usd) + '</dd>';
    $('d-why').textContent = 'Why this rank: the implied value comes from TVL alone. Growth, age, category and chain count were tested and rejected by repeated nested validation, so they do not enter the formula — which is why the ranking order is the TVL order. The interval is an 80% empirical prediction interval (observed coverage 0.800), not a confidence interval. Typical error ×3.59.';
    ilog($('ch-interval'), r);
    $('cap-interval').textContent = 'Log scale. All three intervals share the same out-of-fold residuals; none is a guarantee.';
    var peers = r.peers || [];
    $('d-peers').innerHTML = peers.map(function (p) {
      var iv = Math.max(1, Math.round(Math.exp(R.model.log_intercept + R.model.log_slope * Math.log(p.tvl_usd))));
      return '<tr><td>' + esc(p.name) + '</td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + (p.mcap_usd / p.tvl_usd).toFixed(2) + '×</td><td class="num">' + money(iv) + '</td></tr>';
    }).join('') || '<tr><td colspan="5">No priced peer in this category.</td></tr>';
    $('cap-peers').textContent = peers.length
      ? 'Live-token protocols in the same category, nearest by TVL. Market caps are facts; the model column applies the formula.'
      : 'No live-token protocol in this category has a positive market cap.';
    $('d-farm').innerHTML = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('d-econ').textContent = 'Farm economics (illustrative estimate): capital $' + r.farm_capital_usd + ' · estimated total gas about $' + r.farm_gas_total_usd + ' · gas is about ' + r.farm_gas_share_pct + '% of the capital. Gas assumes ordinary gas levels ($2–$8 per transaction); the snapshot carries no gas data.';
    var calc = $('calc-cap');
    if (r.farm_capital_usd === 0) {
      calc.value = '';
      calc.disabled = true;
      $('calc-out').textContent = 'No capital is allocated for this verification-first plan, so there is no gas share to calculate.';
    } else {
      calc.disabled = false;
      calc.value = r.farm_capital_usd;
      calcOut();
    }
    detail.hidden = false;
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function calcOut() {
    if (!current || current.farm_capital_usd === 0) return;
    var cap = Number($('calc-cap').value);
    if (!(cap > 0)) { $('calc-out').textContent = 'Enter a capital above $0.'; return; }
    var hold = holdFor(current.age_days);
    var gas = gasFor(cap, hold);
    $('calc-out').textContent = 'At $' + cap + ' capital over a ' + hold + '-day hold: estimated gas about $' + gas + ' (estimate), about ' + Math.round(100 * gas / cap) + '% of capital. Illustrative cost share only.';
  }
  bind('calc-cap', 'input', calcOut);
  bind('d-close', 'click', function () { detail.hidden = true; });

  /* Watchlist, live, uncertain, excluded */
  var wsort = 'rank';
  function renderWatch() {
    var list = R.rows.filter(function (r) { return r.watchlist; });
    if (wsort === 'tvl') list.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    if (wsort === 'implied') list.sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; });
    $('watch-rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.category || '—') + '</td><td>' + esc(chains(r.chains)) + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num"><b>' + money(r.implied_value_usd) + '</b></td><td class="num">' + money(r.pi_low_usd) + ' – ' + money(r.pi_high_usd) + '</td></tr>';
    }).join('');
  }
  bind('w-sort', 'change', function (e) { wsort = e.target.value; renderWatch(); });
  $('watch-rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (tr) openDetail(tr.getAttribute('data-slug'));
  });
  renderWatch();
  $('live-rows').innerHTML = R.live.map(function (p) {
    return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category || '—') + '</td><td>' + esc(chains(p.chains)) + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + pct(p.change_7d) + '</td></tr>';
  }).join('');
  $('unc-rows').innerHTML = R.uncertain.map(function (p) {
    return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category || '—') + '</td><td>' + esc(chains(p.chains)) + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td><td>' + esc(p.symbol || '—') + '</td></tr>';
  }).join('');
  var excl = R.excluded_counts;
  var labels = { 'category:CEX': 'CEX', 'category:Liquid Staking': 'Liquid Staking', 'category:Bridge': 'Bridge', 'category:Canonical Bridge': 'Canonical Bridge', 'category:Liquid Restaking': 'Liquid Restaking', 'category:Restaked BTC': 'Restaked BTC', 'versioned': 'versioned name', 'wrapped-word': 'wrapped / staked word', 'exchange-prefix': 'exchange prefix' };
  $('excl').innerHTML = Object.keys(excl).sort().map(function (k) {
    return '<dt>' + esc(labels[k] || k) + '</dt><dd>' + excl[k] + '</dd>';
  }).join('') + '<dt>Total excluded (a protocol can carry more than one reason)</dt><dd>' + R.excluded_size + '</dd>';
  Object.keys(excl).sort().forEach(function (k) { $('x-reason').add(new Option(labels[k] || k, k)); });
  function renderExcl() {
    var reason = $('x-reason').value;
    var list = R.excluded.filter(function (p) { return !reason || p.reasons.indexOf(reason) >= 0; });
    $('excl-rows').innerHTML = list.map(function (p) {
      return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category || '—') + '</td><td>' + esc(chains(p.chains)) + '</td><td class="num">' + money(p.tvl_usd) + '</td><td>' + p.reasons.map(function (r) { return esc(labels[r] || r); }).join(', ') + '</td></tr>';
    }).join('') || '<tr><td colspan="5">No excluded protocol carries this reason.</td></tr>';
  }
  bind('x-reason', 'change', renderExcl);
  renderExcl();

  /* Farming intelligence summary */
  (function () {
    var vf = 0, gen = 0;
    R.rows.forEach(function (r) {
      if (r.farm_capital_usd === 0) vf++;
      else if (/^Deposit \$\d+ of USDC into/.test(r.farm_steps[1]) && !/cedefi|stable|insurance/i.test(r.category || '')) gen++;
    });
    var band = function (cap) { return R.rows.filter(function (r) { return r.farm_capital_usd === cap; }).length; };
    $('farm-lede').textContent = 'Six-step plans: ' + (R.rows.length - vf - gen) + ' category-derived, ' + gen + ' generic illustrative, ' + vf + ' verification-first. Capital: $50 ×' + band(50) + ', $100 ×' + band(100) + ', $150 ×' + band(150) + '. Estimated gas $17–$25 per plan.';
  })();

  /* Comparison */
  function renderCmp() {
    var list = cmp.map(function (s) { return R.rows.find(function (r) { return r.slug === s; }); }).filter(Boolean);
    if (list.length < 2) {
      $('cmp-rows').innerHTML = '<tr><td>Select two to four protocols to compare them here.</td></tr>';
      $('cmp-lede').textContent = 'Tick Compare on two to four board rows, then press Compare selected. Or open #compare=gauntlet,veda.';
      return;
    }
    var attrs = [
      ['Rank', function (r) { return r.rank; }],
      ['Category', function (r) { return r.category || '—'; }],
      ['Chains', function (r) { return chains(r.chains); }],
      ['TVL', function (r) { return full(r.tvl_usd); }],
      ['7-day change', function (r) { return r.change_7d == null ? 'not reported' : r.change_7d.toFixed(2) + '%'; }],
      ['Age', function (r) { return r.age_days == null ? 'unknown' : r.age_days + ' days'; }],
      ['Watchlist', function (r) { return r.watchlist ? 'yes' : 'no'; }],
      ['Implied value', function (r) { return full(r.implied_value_usd); }],
      ['80% interval', function (r) { return full(r.pi_low_usd) + ' – ' + full(r.pi_high_usd); }],
      ['Farm capital', function (r) { return '$' + r.farm_capital_usd; }],
      ['Estimated gas', function (r) { return '$' + r.farm_gas_total_usd + ' (estimate)'; }],
      ['Gas share', function (r) { return r.farm_gas_share_pct + '%'; }],
    ];
    $('cmp-rows').innerHTML = '<tr><th></th>' + list.map(function (r) { return '<th>' + esc(r.name) + '</th>'; }).join('') + '</tr>'
      + attrs.map(function (a) {
        return '<tr><td><b>' + a[0] + '</b></td>' + list.map(function (r) { return '<td>' + esc(String(a[1](r))) + '</td>'; }).join('') + '</tr>';
      }).join('');
    $('cmp-lede').textContent = 'Comparing ' + list.length + ' protocols. Implied values are model estimates; gas figures are illustrative estimates.';
  }
  bind('cmp-go', 'click', function () {
    renderCmp();
    $('cmp-sec').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  renderCmp();

  /* CSV export */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(list) {
    var head = ['rank', 'slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'age_days', 'implied_value_usd', 'pi_low_usd', 'pi_high_usd', 'watchlist', 'farm_capital_usd', 'farm_gas_total_usd', 'farm_gas_share_pct'];
    var lines = [head.join(',')];
    list.forEach(function (r) {
      lines.push([
        r.rank, r.slug, r.name, r.category, (r.chains || []).join(';'), r.tvl_usd,
        r.change_7d, r.age_days, r.implied_value_usd, r.pi_low_usd, r.pi_high_usd,
        r.watchlist ? 'yes' : 'no', r.farm_capital_usd, r.farm_gas_total_usd, r.farm_gas_share_pct,
      ].map(csvCell).join(','));
    });
    return lines.join('\n') + '\n';
  }
  function download(name, text) {
    var b = new Blob([text], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  bind('exp-all', 'click', function () { download('token-radar-board.csv', toCsv(R.rows)); });
  bind('exp-filt', 'click', function () { download('token-radar-filtered.csv', toCsv(sorted(filtered()))); });

  /* Hash routing (for screenshots and sharing) */
  function applyHash() {
    var h = location.hash || '';
    var m = h.match(/detail=([^&]+)/);
    if (m) { openDetail(decodeURIComponent(m[1])); return; }
    var cp = h.match(/compare=([^&]+)/);
    if (cp) {
      cmp = decodeURIComponent(cp[1]).split(',').map(function (s) { return s.trim(); })
        .filter(function (s) { return R.rows.some(function (r) { return r.slug === s; }); }).slice(0, 4);
      renderCmp();
      renderBoard();
      $('cmp-sec').scrollIntoView();
      return;
    }
    var c = h.match(/cat=([^&]+)/);
    if (c) {
      var cat = decodeURIComponent(c[1]);
      state.cat = cat;
      catSel.value = cat;
      renderBoard();
    }
  }

  renderBoard();
  applyHash();
})();
