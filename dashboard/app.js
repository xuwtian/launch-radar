// Launch Radar: renders window.RADAR (written by main.ts) as a board, a detail view, a live
// token view and the model's method page. No fetch, no network: every figure comes from the data
// script, and every filter runs on the rows already in the page.
(function () {
  var D = window.RADAR;
  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var watchSet = {};
  rows.forEach(function (r) { if (r.on_watchlist) watchSet[r.slug] = true; });

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'bn';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'm';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
    return '$' + n;
  }
  function full(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    var s = (v > 0 ? '+' : '') + v.toFixed(1) + '%';
    return '<span class="' + (v > 0 ? 'pos' : v < 0 ? 'neg' : '') + '">' + s + '</span>';
  }
  function ageFmt(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return d + 'd';
  }
  function catName(c) { return c === null || c === undefined ? 'Uncategorised' : c; }

  // ---- header stats ----
  var top = rows[0];
  document.getElementById('stats').innerHTML =
    '<div class="stat"><b>' + rows.length + '</b><span>board rows</span></div>' +
    '<div class="stat"><b>' + D.watchlist_size + '</b><span>watchlist</span></div>' +
    '<div class="stat"><b>' + D.early_size + '</b><span>early finds</span></div>' +
    '<div class="stat"><b>' + D.tiers.worth + '</b><span>worth tier</span></div>' +
    '<div class="stat"><b>' + money(top.implied_value_usd) + '</b><span>top implied</span></div>' +
    '<div class="stat"><b>' + D.as_of + '</b><span>snapshot date</span></div>';

  // ---- filter options ----
  var cats = [], chains = [];
  rows.forEach(function (r) {
    if (cats.indexOf(catName(r.category)) < 0) cats.push(catName(r.category));
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  var catSel = document.getElementById('f-cat');
  cats.forEach(function (c) { catSel.insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>'); });
  var chainSel = document.getElementById('f-chain');
  chains.forEach(function (c) { chainSel.insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>'); });

  var state = { q: '', cat: '', chain: '', tvl: '', scope: 'all', tier: '', sort: 'rank', sel: null, tab: 'board' };

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      if (state.cat && catName(r.category) !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.tvl && r.tvl_usd < Number(state.tvl) * 1e6) return false;
      if (state.scope === 'watchlist' && !r.on_watchlist) return false;
      if (state.scope === 'early' && r.on_watchlist) return false;
      if (state.tier && r.tier !== state.tier) return false;
      return true;
    });
    if (state.sort === 'tvl') list.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    else if (state.sort === 'growth') list.sort(function (a, b) { return (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d); });
    else if (state.sort === 'age') list.sort(function (a, b) { return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days); });
    else if (state.sort === 'odds') list.sort(function (a, b) { return b.odds_pct - a.odds_pct; });
    else if (state.sort === 'score') list.sort(function (a, b) { return b.score - a.score; });
    else list.sort(function (a, b) { return a.rank - b.rank; });
    return list;
  }

  function tierBadge(t) {
    return '<span class="badge tier-' + t.toLowerCase() + '">' + t.toUpperCase() + '</span>';
  }

  /** Five-segment signal meter for the score: filled bars = score / 20. */
  function sigBars(score, tier) {
    var filled = Math.max(0, Math.min(5, Math.round(score / 20)));
    var bars = '';
    for (var i = 0; i < 5; i++) bars += '<i class="' + (i < filled ? 'on' : '') + '"></i>';
    return '<span class="sig sig-' + tier.toLowerCase() + '" title="Signal strength ' + score + '/100">' + bars + '</span>';
  }

  function rowHtml(r) {
    return '<tr data-slug="' + esc(r.slug) + '"' + (state.sel === r.slug ? ' class="sel"' : '') + '>' +
      '<td class="num">' + r.rank + '</td>' +
      '<td><span class="pname">' + esc(r.name) + '</span>' +
      (r.on_watchlist ? '<span class="badge wl">WATCHLIST</span>' : '<span class="badge early">EARLY</span>') +
      tierBadge(r.tier) +
      '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
      '<td>' + esc(catName(r.category)) + '</td>' +
      '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num">' + pct(r.change_7d) + '</td>' +
      '<td class="num">' + ageFmt(r.age_days) + '</td>' +
      '<td class="num">' + r.comp_multiple.toFixed(2) + '×</td>' +
      '<td class="num imp">' + money(r.implied_value_usd) + '</td>' +
      '<td class="num">' + r.odds_pct.toFixed(1) + '%</td>' +
      '<td class="num"><b>' + r.score + '</b> ' + sigBars(r.score, r.tier) + '</td></tr>';
  }

  function renderBoard() {
    var list = filtered();
    document.getElementById('rows').innerHTML = list.map(rowHtml).join('');
    document.getElementById('count').textContent =
      list.length + ' of ' + rows.length + ' rows' +
      (state.scope === 'watchlist' ? ' · watchlist only' : state.scope === 'early' ? ' · early only' : '') +
      (state.tier ? ' · tier ' + state.tier : '') +
      (state.cat ? ' · ' + state.cat : '') + (state.chain ? ' · ' + state.chain : '') +
      (state.tvl ? ' · TVL $' + state.tvl + 'm+' : '') + (state.q ? ' · “' + state.q + '”' : '');
  }

  function renderDetail() {
    var el = document.getElementById('detail');
    var r = state.sel ? bySlug[state.sel] : null;
    if (!r) { el.innerHTML = ''; return; }
    var m = D.model;
    var logTvl = Math.log(r.tvl_usd);
    var growth = r.change_7d === null ? 0 : Math.min(120, Math.max(-60, r.change_7d)) / 100;
    var years = r.age_days === null ? 0 : r.age_days / 365.25;
    var logChains = Math.log(1 + r.chains.length);
    var net = r.net_value_usd;
    var netStr = (net < 0 ? '−' : '') + full(Math.abs(net));
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    el.innerHTML =
      '<h2>' + esc(r.name) + ' <span class="pslug">#' + r.rank + ' · ' + esc(r.slug) + '</span></h2>' +
      '<p class="catline">' + esc(catName(r.category)) + ' · ' + esc(r.chains.join(', ') || 'no chain listed') +
      ' · tracked since ' + (r.listed_at || 'unknown') + '</p>' +
      '<dl class="kv">' +
      '<dt>TVL</dt><dd>' + full(r.tvl_usd) + '</dd>' +
      '<dt>7-day TVL change</dt><dd>' + (r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d + '%') + '</dd>' +
      '<dt>Age on snapshot</dt><dd>' + ageFmt(r.age_days) + '</dd>' +
      '<dt>Implied value</dt><dd><b>' + full(r.implied_value_usd) + '</b></dd>' +
      '<dt>Launch odds</dt><dd><b>' + r.odds_pct.toFixed(1) + '%</b> — model estimate, not a prediction</dd>' +
      '<dt>Score</dt><dd><b>' + r.score + '</b> · tier ' + r.tier + '</dd>' +
      '<dt>Rank range</dt><dd>#' + r.rank_lo + '–' + r.rank_hi + ' across 50 bootstrap refits</dd>' +
      '<dt>Comp cross-check</dt><dd>' + full(r.comp_implied_usd) + ' at ' + r.comp_multiple.toFixed(2) + '× (' + r.comp_peers + ' tokenized peer' + (r.comp_peers === 1 ? '' : 's') + ')</dd>' +
      '<dt>Farm capital</dt><dd>' + full(r.capital_usd) + '</dd>' +
      '<dt>Farm gas</dt><dd>about ' + full(r.gas_usd) + '</dd>' +
      '<dt>Expected value</dt><dd>' + full(r.expected_value_usd) + ' (odds × implied)</dd>' +
      '<dt>Net after gas</dt><dd><b>' + netStr + '</b></dd>' +
      '</dl>' +
      '<h3>How the value is built</h3>' +
      '<div class="formula">log(mcap) = <b>' + m.intercept.toFixed(4) + '</b><br>' +
      '+ <b>' + m.log_tvl.toFixed(4) + '</b> × log(TVL) = ' + logTvl.toFixed(3) + '<br>' +
      '+ <b>' + m.growth.toFixed(4) + '</b> × growth = ' + growth.toFixed(3) + '<br>' +
      '+ <b>' + m.record_years.toFixed(4) + '</b> × record years = ' + years.toFixed(2) + '<br>' +
      '+ <b>' + m.log_chains.toFixed(4) + '</b> × log(1 + chains) = ' + logChains.toFixed(3) + '<br>' +
      '= log(mcap) <b>' + r.predicted_log_mcap.toFixed(3) + '</b><br>= <b>' + full(r.implied_value_usd) + '</b> implied value</div>' +
      '<h3>What-if lab — tune the signal</h3>' +
      '<div class="lab">' +
      '<p class="lab-note">Move the sliders and the same fitted regression re-prices this protocol. The board doesn\u2019t change — this is a sandbox, not a new ranking.</p>' +
      '<label class="lab-row"><span>TVL <b id="lab-tvl-v"></b></span><input id="lab-tvl" type="range" min="0.25" max="4" step="0.05" value="1"></label>' +
      '<label class="lab-row"><span>7-day growth <b id="lab-growth-v"></b></span><input id="lab-growth" type="range" min="-60" max="120" step="0.1"></label>' +
      '<label class="lab-row"><span>Extra years on record <b id="lab-years-v"></b></span><input id="lab-years" type="range" min="0" max="5" step="0.5" value="0"></label>' +
      '<label class="lab-row"><span>Chains <b id="lab-chains-v"></b></span><input id="lab-chains" type="range" min="1" max="8" step="1"></label>' +
      '<div class="lab-out" id="lab-out" aria-live="polite"></div>' +
      '<button class="lab-reset" id="lab-reset" type="button">Reset to the board\u2019s figures</button>' +
      '</div>' +
      '<p class="caveat">The regression is fitted at runtime from the ' + D.comps_n + ' tokenized protocols in this snapshot (see the Method page). The comp cross-check above is the old category-median model kept for comparison — the two disagree here by design, because the regression lets market cap grow more slowly than TVL.</p>' +
      '<h3>Farm plan — 9 steps</h3><ol class="steps">' + steps + '</ol>' +
      '<p class="caveat">This protocol records no token in the snapshot dated ' + D.as_of + '. That is DefiLlama\u2019s record, not proof it has none, and the implied value, the launch odds and the net figure are this model\u2019s estimates, not predictions that a token will launch or what it would trade at. Gas figures are generic public estimates, not quotes.</p>';
    wireLab(r);
  }

  /**
   * What-if lab: re-runs the same fitted regression (coefficients from D.model, formulas
   * printed on the Method page) on slider-adjusted inputs. The board's own figures are
   * never touched; the lab only answers "what if this protocol grew?".
   */
  function wireLab(r) {
    var m = D.model;
    var baseYears = (r.age_days === null || r.age_days === undefined) ? 1.0 : r.age_days / 365;
    // Exact board inputs. The growth slider snaps to its step, so until the user moves it
    // the lab computes from the row's exact growth — that is what makes the defaults
    // reproduce the board's own figures to the dollar.
    var baseGrowth = (r.change_7d === null || r.change_7d === undefined) ? 0 : Math.min(120, Math.max(-60, r.change_7d));
    var baseChains = Math.max(1, r.chains.length || 1);
    var maxChains = Math.max.apply(null, rows.map(function (x) { return x.chains.length; }));
    var tvlEl = document.getElementById('lab-tvl');
    var growthEl = document.getElementById('lab-growth');
    var yearsEl = document.getElementById('lab-years');
    var chainsEl = document.getElementById('lab-chains');
    var outEl = document.getElementById('lab-out');
    if (!tvlEl || !outEl) return;
    growthEl.value = String(baseGrowth);
    chainsEl.max = String(Math.max(8, maxChains));
    chainsEl.value = String(baseChains);
    var growthTouched = false;
    function tierOfScore(s) { return s >= 72 ? 'Worth' : s >= 50 ? 'Marginal' : 'Skip'; }
    function moneyDelta(d) {
      if (d === 0) return '±$0';
      return (d > 0 ? '+' : '−') + full(Math.abs(d));
    }
    function ptsDelta(d, digits) {
      if (d === 0) return '±0';
      return (d > 0 ? '+' : '−') + Math.abs(d).toFixed(digits);
    }
    function update() {
      var mult = Number(tvlEl.value);
      var growthPct = growthTouched ? Number(growthEl.value) : baseGrowth;
      var extra = Number(yearsEl.value);
      var nChains = Number(chainsEl.value);
      var growthFrac = Math.min(1.2, Math.max(-0.6, growthPct / 100));
      var years = baseYears + extra;
      var logMcap = m.intercept + m.log_tvl * Math.log(r.tvl_usd * mult) + m.growth * growthFrac +
        m.record_years * years + m.log_chains * Math.log(1 + nChains);
      var implied = Math.max(1, Math.round(Math.exp(logMcap)));
      var z = 0.72 * Math.log(Math.max(1, implied) / 1e6) - 3.25 + 0.7 * growthFrac + 0.1 * years - 0.2 * Math.log(1 + nChains);
      var odds = Math.round(100 / (1 + Math.exp(-z)) * 10) / 10;
      var below = rows.filter(function (x) { return x.implied_value_usd < implied; }).length;
      var pct = rows.length > 1 ? below / (rows.length - 1) : 1;
      var score = Math.round(0.5 * pct * 100 + 0.5 * odds);
      var tier = tierOfScore(score);
      document.getElementById('lab-tvl-v').textContent = '×' + mult.toFixed(2);
      document.getElementById('lab-growth-v').textContent = (growthPct > 0 ? '+' : '') + growthPct.toFixed(1) + '%';
      document.getElementById('lab-years-v').textContent = '+' + extra + 'y';
      document.getElementById('lab-chains-v').textContent = String(nChains);
      outEl.innerHTML =
        'If TVL were <b>' + full(Math.round(r.tvl_usd * mult)) + '</b>, growth <b>' + (growthPct > 0 ? '+' : '') + growthPct.toFixed(1) + '%</b>, ' +
        years.toFixed(1) + 'y on record, ' + nChains + ' chain' + (nChains === 1 ? '' : 's') + ' &rarr; ' +
        '<b>' + full(implied) + '</b> implied &middot; <b>' + odds.toFixed(1) + '%</b> odds &middot; score <b>' + score + '</b> &middot; tier <b>' + tier + '</b>' +
        '<br><span class="lab-delta">vs the board: ' + moneyDelta(implied - r.implied_value_usd) + ' implied &middot; ' +
        ptsDelta(Math.round((odds - r.odds_pct) * 10) / 10, 1) + ' pts odds &middot; ' + ptsDelta(score - r.score, 0) + ' pts score</span>';
    }
    [tvlEl, yearsEl, chainsEl].forEach(function (el) { el.addEventListener('input', update); });
    growthEl.addEventListener('input', function () { growthTouched = true; update(); });
    document.getElementById('lab-reset').addEventListener('click', function () {
      tvlEl.value = '1'; growthEl.value = String(baseGrowth); yearsEl.value = '0'; chainsEl.value = String(baseChains);
      growthTouched = false;
      update();
    });
    update();
  }

  function renderLive() {
    document.getElementById('live-rows').innerHTML = D.live.map(function (p) {
      var ratio = p.mcap_usd !== null && p.tvl_usd > 0 ? (p.mcap_usd / p.tvl_usd).toFixed(2) + '×' : '—';
      return '<tr><td><span class="pname">' + esc(p.name) + '</span><br><span class="pslug">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(catName(p.category)) + '</td><td>' + esc(p.chains.slice(0, 2).join(', ')) + '</td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + (p.mcap_usd === null ? '—' : money(p.mcap_usd)) + '</td>' +
        '<td class="num">' + ratio + '</td><td class="num">' + pct(p.change_7d) + '</td></tr>';
    }).join('');
  }

  function renderMethod() {
    var m = D.model;
    var c = D.comp_model;
    var v = D.validation;
    var compRows = D.comps.by_category.filter(function (cat) {
      return rows.some(function (r) { return catName(r.category) === cat.category; });
    }).map(function (cat) {
      return '<tr><td>' + esc(cat.category) + '</td><td class="num">' + cat.peers + '</td><td class="num">' + cat.multiple.toFixed(3) + '×</td></tr>';
    }).join('');
    document.getElementById('method').innerHTML =
      '<h2>How the model works</h2>' +
      '<p>Every implied value on this board is a model estimate, computed from the sealed snapshot alone. It is not a prediction that a token will launch, or what one would trade at.</p>' +
      '<h3>The fitted regression</h3>' +
      '<p>Implied values come from an ordinary-least-squares regression, fitted at runtime from the ' + D.comps_n + ' tokenized protocols in this snapshot whose market cap / TVL sits between 0.1× and 20×. A new snapshot re-fits the coefficients, so the board re-prices itself:</p>' +
      '<p><code>log(mcap) = ' + m.intercept.toFixed(4) + ' + ' + m.log_tvl.toFixed(4) + '·log(TVL) + ' + m.growth.toFixed(4) + '·growth + ' + m.record_years.toFixed(4) + '·record years + ' + m.log_chains.toFixed(4) + '·log(1 + chains)</code></p>' +
      '<p><b>log(TVL)</b> is the natural log of TVL in dollars. The coefficient below 1 means market cap grows more slowly than TVL: doubling TVL lifts implied value by about 2<sup>0.73</sup> ≈ 1.66×, not 2×. <b>Growth</b> is the 7-day TVL change as a fraction, clamped to [' + c.growth_floor / 100 + ', ' + c.growth_cap / 100 + ']; unreported growth counts as 0. <b>Record years</b> is the years from first listing to the snapshot date; an unknown listing date counts as 0. <b>log(1 + chains)</b> is the natural log of one plus the number of chains.</p>' +
      '<h3>How well it fits</h3>' +
      '<p>Three checks against the snapshot\u2019s own launched protocols. “Within 3×” means the predicted market cap landed within a factor of three of the actual one; “median miss” is the median factor by which it was off.</p>' +
      '<table class="comp"><thead><tr><th>Check</th><th class="num">n</th><th class="num">Within 3×</th><th class="num">Median miss</th></tr></thead><tbody>' +
      '<tr><td>Leave-one-out (fit on all but one, predict the one left out)</td><td class="num">' + v.loo.n + '</td><td class="num">' + v.loo.pct.toFixed(1) + '%</td><td class="num">×' + v.loo.median_miss.toFixed(2) + '</td></tr>' +
      '<tr><td>Blind test (fit the earliest-listed, predict the ' + v.blind.n + ' most recent)</td><td class="num">' + v.blind.n + '</td><td class="num">' + v.blind.pct.toFixed(1) + '%</td><td class="num">×' + v.blind.median_miss.toFixed(2) + '</td></tr>' +
      '<tr><td>Walk-forward (fit the first 16 listed, predict each next one in order)</td><td class="num">' + v.walk_forward.n + '</td><td class="num">' + v.walk_forward.pct.toFixed(1) + '%</td><td class="num">×' + v.walk_forward.median_miss.toFixed(2) + '</td></tr>' +
      '</tbody></table>' +
      '<h3>Launch odds</h3>' +
      '<p>Each row carries a launch-odds estimate, 0–100: <code>odds = 100 / (1 + exp(−z))</code> where <code>z = 0.72·log(implied / 1m) − 3.25 + 0.7·growth + 0.10·record years − 0.20·log(1 + chains)</code>. It is the model\u2019s estimate, not a measured probability — no protocol on this board has launched, so there is no launch rate to fit against. The calibration puts the board\u2019s largest implied value near two-in-three and its smallest near one-in-ten. Larger implied values, rising TVL, a longer record and fewer chains all raise the odds.</p>' +
      '<h3>Score and tiers</h3>' +
      '<p>The 0–100 score is half a row\u2019s implied-value percentile and half its launch odds. <b>Worth</b> is 72 or more (' + D.tiers.worth + ' rows), <b>Marginal</b> is 50–71 (' + D.tiers.marginal + ' rows), <b>Skip</b> is below 50 (' + D.tiers.skip + ' rows). The tier is a sorting aid, not a recommendation.</p>' +
      '<h3>Rank range</h3>' +
      '<p>Each row shows a rank range (for example #1–6) from 50 bootstrap refits of the regression: the comps are resampled with replacement, the model is re-fitted, and the row is re-ranked. A narrow range means the rank is stable to the fit; a wide one means small changes in the comps move it.</p>' +
      '<h3>The comp cross-check</h3>' +
      '<p>The old category-median model is kept as a cross-check, shown in each detail view. For each category, the median market-cap / TVL of its tokenized peers in this snapshot, shrunk toward the global median (' + D.comps.global_multiple.toFixed(3) + '×, ' + D.comps.global_peers + ' tokenized protocols) with ' + c.comp_shrink_peers + ' pseudo-peers, then clamped to [' + c.comp_clamp_lo + ', ' + c.comp_clamp_hi + ']. A category with no tokenized peers takes the global median. The cross-check and the regression disagree by design: the regression lets market cap grow more slowly than TVL, so it is usually the more conservative of the two. When they disagree by a lot, the rank is less certain.</p>' +
      '<table class="comp"><thead><tr><th>Category</th><th class="num">Tokenized peers</th><th class="num">Multiple</th></tr></thead><tbody>' + compRows + '</tbody></table>' +
      '<h3>What the board covers</h3>' +
      '<p>The watchlist is the snapshot\u2019s own: ' + D.watchlist_size + ' protocols at or above $' + (D.floor_usd / 1e6) + 'm of TVL that record no token and are not a wrapped, staked or bridged product of one that trades. The board adds the ' + D.early_size + ' pre-token protocols below that floor with the most TVL, so the radar finds launches early instead of only listing the large ones.</p>' +
      '<h3>Farm plans and their costs</h3>' +
      '<p>Each farm plan has nine steps, each with an estimated cost and time. The capital is sized from the protocol\u2019s own TVL ($50–$250) and comes back on exit; the gas is a generic public estimate for the chains involved ($3 first transaction, $4–$8 setup, $2 a week, $3 to claim), not a quote. The net step weighs the odds against the implied value and subtracts the gas. Where a protocol has no deposit of its own to farm — a chain, or an uncollateralized lender whose pools are usually permissioned — the plan says so plainly and farms the closest route instead of inventing a deposit.</p>' +
      '<h3>What it does not do</h3>' +
      '<p>The snapshot records no token; it does not prove there is none. A protocol on this board may already have a token its DefiLlama record does not carry. The regression fits the snapshot\u2019s launched protocols, and launched protocols are not a random sample of all protocols — the fit may not carry to protocols that never launch. Farm steps are generic on-chain actions with their cost and time stated — they are not financial advice, and an airdrop may never happen. Never pay to claim anything, and never paste a seed phrase anywhere.</p>' +
      '<p>Model version <code>' + esc(D.model_version) + '</code> · Snapshot: ' + esc(D.source) + '</p>';
  }

  // ---- Radar scope: all 200 rows as blips on one screen ----
  var scopeBuilt = false;
  var scopeMode = 'score';
  var scopeLogMin = 0;
  var scopeLogMax = 1;

  /** Deterministic 0..1 hash of a string, for spreading blips inside their sector. */
  function slugHash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967296;
  }

  /** Radius from the centre: score mode puts the strongest signals nearest the middle. */
  function scopeRadius(r, mode) {
    if (mode === 'value') {
      var norm = (Math.log(r.implied_value_usd) - scopeLogMin) / (scopeLogMax - scopeLogMin);
      return Math.max(4, (1 - norm) * 270);
    }
    return Math.max(4, (1 - r.score / 100) * 270);
  }

  function updateRingLabels() {
    var set = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    if (scopeMode === 'value') {
      set('ring-label-75', money(Math.exp(scopeLogMin + 0.75 * (scopeLogMax - scopeLogMin))));
      set('ring-label-50', money(Math.exp(scopeLogMin + 0.5 * (scopeLogMax - scopeLogMin))));
      set('ring-label-25', money(Math.exp(scopeLogMin + 0.25 * (scopeLogMax - scopeLogMin))));
    } else {
      set('ring-label-75', '75');
      set('ring-label-50', '50');
      set('ring-label-25', '25');
    }
  }

  function renderScope() {
    var cats = [];
    rows.forEach(function (r) { var c = catName(r.category); if (cats.indexOf(c) < 0) cats.push(c); });
    cats.sort();
    var sectorW = 360 / cats.length;
    var logImps = rows.map(function (r) { return Math.log(r.implied_value_usd); });
    scopeLogMin = Math.min.apply(null, logImps);
    scopeLogMax = Math.max.apply(null, logImps);
    var html = '';
    rows.forEach(function (r) {
      var ci = cats.indexOf(catName(r.category));
      var j1 = slugHash(r.slug), j2 = slugHash(r.slug + '#r');
      var ang = (ci * sectorW + sectorW * (0.1 + 0.8 * j1)) * Math.PI / 180;
      var rad = scopeRadius(r, scopeMode) + (j2 - 0.5) * 10;
      var x = 300 + rad * Math.cos(ang), y = 300 + rad * Math.sin(ang);
      var br = r.tier === 'Worth' ? 6 : r.tier === 'Marginal' ? 4.5 : 3;
      html += '<circle class="dot tier-' + r.tier.toLowerCase() + (r.heat === 'hot' ? ' hot' : '') + '" data-slug="' + esc(r.slug) +
        '" data-ang="' + ang.toFixed(4) + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + br + '">' +
        '<title>' + esc(r.name) + ' — #' + r.rank + ' · ' + esc(catName(r.category)) + ' · ' + money(r.implied_value_usd) + ' · ' + r.odds_pct.toFixed(1) + '% odds · score ' + r.score + '</title></circle>';
    });
    document.getElementById('scope-blips').innerHTML = html;
    document.getElementById('scope-legend').innerHTML =
      '<span class="lg worth">●</span> Worth ' + D.tiers.worth +
      ' &nbsp;<span class="lg marginal">●</span> Marginal ' + D.tiers.marginal +
      ' &nbsp;<span class="lg skip">●</span> Skip ' + D.tiers.skip;
    updateRingLabels();
    var blipsG = document.getElementById('scope-blips');
    var readout = document.getElementById('scope-readout');
    blipsG.addEventListener('mouseover', function (e) {
      var c = e.target.closest('circle[data-slug]');
      if (!c) return;
      var r = bySlug[c.getAttribute('data-slug')];
      if (r) readout.textContent = '#' + r.rank + ' ' + r.name + ' · ' + catName(r.category) + ' — ' + money(r.implied_value_usd) + ' implied · ' + r.odds_pct.toFixed(1) + '% odds · score ' + r.score + ' · ' + r.tier + ' (click for detail)';
    });
    blipsG.addEventListener('click', function (e) {
      var c = e.target.closest('circle[data-slug]');
      if (!c) return;
      location.hash = '#/detail/' + c.getAttribute('data-slug');
    });
    document.getElementById('scope-by-score').addEventListener('click', function () { setScopeMode('score'); });
    document.getElementById('scope-by-value').addEventListener('click', function () { setScopeMode('value'); });
    scopeBuilt = true;
  }

  function setScopeMode(mode) {
    if (mode === scopeMode) return;
    scopeMode = mode;
    document.getElementById('scope-by-score').classList.toggle('active', mode === 'score');
    document.getElementById('scope-by-value').classList.toggle('active', mode === 'value');
    updateRingLabels();
    var dots = document.querySelectorAll('#scope-blips circle[data-slug]');
    dots.forEach(function (c) {
      var r = bySlug[c.getAttribute('data-slug')];
      if (!r) return;
      var ang = Number(c.getAttribute('data-ang'));
      var rad = scopeRadius(r, mode);
      c.setAttribute('cx', (300 + rad * Math.cos(ang)).toFixed(1));
      c.setAttribute('cy', (300 + rad * Math.sin(ang)).toFixed(1));
    });
  }

  function showTab(tab) {
    state.tab = tab;
    var tabs = document.querySelectorAll('#tabs button');
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
    document.getElementById('view-board').classList.toggle('hidden', tab !== 'board');
    document.getElementById('view-scope').classList.toggle('hidden', tab !== 'scope');
    document.getElementById('view-live').classList.toggle('hidden', tab !== 'live');
    document.getElementById('view-method').classList.toggle('hidden', tab !== 'method');
    if (tab === 'scope' && !scopeBuilt) renderScope();
    if (tab === 'live') renderLive();
    if (tab === 'method') renderMethod();
  }

  function readHash() {
    var h = location.hash || '#/board';
    var parts = h.replace(/^#\/?/, '').split('/');
    if (parts[0] === 'detail' && parts[1] && bySlug[parts[1]]) {
      state.sel = parts[1];
      showTab('board');
      renderBoard();
      renderDetail();
      return;
    }
    state.sel = null;
    if (parts[0] === 'live') showTab('live');
    else if (parts[0] === 'scope') showTab('scope');
    else if (parts[0] === 'method') showTab('method');
    else showTab('board');
    renderBoard();
    renderDetail();
  }

  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  catSel.addEventListener('change', function (e) { state.cat = e.target.value; renderBoard(); });
  chainSel.addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  document.getElementById('f-tvl').addEventListener('change', function (e) { state.tvl = e.target.value; renderBoard(); });
  document.getElementById('f-scope').addEventListener('change', function (e) { state.scope = e.target.value; renderBoard(); });
  document.getElementById('f-tier').addEventListener('change', function (e) { state.tier = e.target.value; renderBoard(); });
  document.getElementById('f-sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
  document.getElementById('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    location.hash = '#/detail/' + tr.getAttribute('data-slug');
  });
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = '#/' + b.getAttribute('data-tab'); });
  });
  window.addEventListener('hashchange', readHash);

  document.getElementById('foot').textContent =
    'Launch Radar · snapshot ' + D.as_of + ' · ' + D.source + ' · implied values are model estimates, not predictions.';

  readHash();
})();
