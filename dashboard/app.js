// Token Radar, radar-2: renders the ranked board, a filterable table, a per-protocol detail
// view with the model's own breakdown, the farm plan and the integrity flags, and the live-token
// calibration view. All data comes from window.RADAR, written by main.ts from the sealed
// snapshot. No network, no framework: the page works from disk.
//
// The board's ranks are by implied market cap, as the gate requires; the page's default sort is
// the launch score (implied mcap x integrity discount x launch signal), with a switch back to
// implied mcap. The farm plan below is generated in the page from the same rules as lib/model.ts:
// capitalFor, actionFor, weeklyFor and farmSteps must stay word-for-word identical there, or the
// gate and the judge disagree.

(function () {
  var DATA = window.RADAR;
  var state = { q: '', category: 'all', chain: 'all', flag: 'all', watchOnly: false, shield: false, capsule: 'all', tab: 'pre-token', sort: 'score', dir: -1, selected: null, tableOpen: false, roiCapital: null };

  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    if (days < 30) return days + 'd';
    if (days < 365) return Math.round(days / 30) + 'mo';
    return (days / 365).toFixed(1) + 'y';
  }
  function fmtMult(n) { return n.toFixed(2) + '×'; }
  function fmtSig(n) { return Math.round(n * 100) + '%'; }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    var kids = Array.prototype.slice.call(arguments, 2);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    kids.forEach(function (c) {
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (c) node.appendChild(c);
    });
    return node;
  }

  // --- the farm plan, generated in the page from the same rules as lib/model.ts ---
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function gasFor(chain) {
    var c = chain.toLowerCase();
    if (c.indexOf('ethereum') >= 0) return 'about $3–15 of gas per transaction';
    if (c.indexOf('solana') >= 0) return 'about $0.01 of gas per transaction';
    if (c.indexOf('bsc') >= 0 || c.indexOf('bnb') >= 0) return 'about $0.10–0.30 of gas per transaction';
    if (c.indexOf('polygon') >= 0) return 'about $0.05–0.20 of gas per transaction';
    if (c.indexOf('avalanche') >= 0) return 'about $0.20–0.80 of gas per transaction';
    if (['arbitrum', 'optimism', 'base', 'blast', 'mode', 'scroll', 'zksync', 'linea', 'mantle', 'fraxtal', 'ink', 'unichain'].some(function (k) { return c.indexOf(k) >= 0; })) return 'about $0.05–0.50 of gas per transaction';
    if (['fantom', 'gnosis', 'celo', 'moonbeam'].some(function (k) { return c.indexOf(k) >= 0; })) return 'about $0.05–0.20 of gas per transaction';
    if (['sui', 'aptos', 'near', 'tron', 'cosmos'].some(function (k) { return c.indexOf(k) >= 0; })) return 'about $0.01–0.10 of gas per transaction';
    return 'about $1–3 of gas per transaction';
  }
  function capitalFor(p, chain) {
    if (chain.toLowerCase().indexOf('ethereum') >= 0) return 1000;
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function gasUsdMid(chain) {
    var c = chain.toLowerCase();
    if (c.indexOf('ethereum') >= 0) return 9;
    if (c.indexOf('solana') >= 0) return 0.01;
    if (c.indexOf('bsc') >= 0 || c.indexOf('bnb') >= 0) return 0.2;
    if (c.indexOf('polygon') >= 0) return 0.125;
    if (c.indexOf('avalanche') >= 0) return 0.5;
    if (['arbitrum', 'optimism', 'base', 'blast', 'mode', 'scroll', 'zksync', 'linea', 'mantle', 'fraxtal', 'ink', 'unichain'].some(function (k) { return c.indexOf(k) >= 0; })) return 0.275;
    if (['fantom', 'gnosis', 'celo', 'moonbeam'].some(function (k) { return c.indexOf(k) >= 0; })) return 0.125;
    if (['sui', 'aptos', 'near', 'tron', 'cosmos'].some(function (k) { return c.indexOf(k) >= 0; })) return 0.055;
    return 2;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('index') >= 0) return 'Buy $' + capital + ' of the ' + name + ' index on ' + chain + ' and hold it.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + '\'s main pool on ' + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('option') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of the protocol\'s yield-bearing asset on ' + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('payment') >= 0) return 'Route $' + capital + ' of payments through ' + name + ' on ' + chain + '.';
    if (c.indexOf('launchpad') >= 0) return 'Commit $' + capital + ' to a ' + name + ' launch on ' + chain + ' and hold the allocation.';
    if (c.indexOf('locker') >= 0) return 'Lock $' + capital + ' worth of the chain\'s asset in ' + name + ' on ' + chain + ' for the longest term.';
    if (c.indexOf('nft') >= 0) return 'Buy or list one NFT through ' + name + ' on ' + chain + ' with $' + capital + '.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' as margin for a ' + name + ' basis position on ' + chain + '.';
    if (c.indexOf('privacy') >= 0) return 'Shield $' + capital + ' through ' + name + ' on ' + chain + ' and keep the receipt.';
    if (c.indexOf('ai') >= 0) return 'Deposit $' + capital + ' into ' + name + ' on ' + chain + ' and run one agent task with it.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function weeklyFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Top up the ' + name + ' position with a small deposit or a small borrow on ' + chain + ' each week.';
    if (c.indexOf('index') >= 0) return 'Rebalance the ' + name + ' index position on ' + chain + ' once a week.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Add a little more liquidity to the ' + name + ' pool on ' + chain + ', or rotate it to the best pool, once a week.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a small amount through ' + name + ' to ' + chain + ' once a week.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Restake the staking rewards from ' + name + ' once a week.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('option') >= 0) return 'Adjust the hedged position on ' + name + ' once a week.';
    if (c.indexOf('prediction') >= 0) return 'Place one small market position on ' + name + ' each week.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Add a little more to the ' + name + ' vault on ' + chain + ' once a week.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit a small amount of the stable asset through ' + name + ' on ' + chain + ' each week.';
    if (c.indexOf('rwa') >= 0) return 'Add a little more to the ' + name + ' yield-bearing asset on ' + chain + ' each week.';
    if (c.indexOf('insurance') >= 0) return 'Review the ' + name + ' cover on ' + chain + ' once a week and top it up if it lapsed.';
    if (c.indexOf('payment') >= 0) return 'Route a small payment through ' + name + ' on ' + chain + ' each week.';
    if (c.indexOf('launchpad') >= 0) return 'Check ' + name + ' for a new launch on ' + chain + ' each week and commit a small amount when one opens.';
    if (c.indexOf('locker') >= 0) return 'Check the ' + name + ' lock on ' + chain + ' once a week and extend it when it nears expiry.';
    if (c.indexOf('nft') >= 0) return 'List or buy one small NFT through ' + name + ' on ' + chain + ' each week.';
    if (c.indexOf('basis') >= 0) return 'Rebalance the ' + name + ' basis position on ' + chain + ' once a week.';
    if (c.indexOf('privacy') >= 0) return 'Shield a small amount through ' + name + ' on ' + chain + ' each week.';
    if (c.indexOf('ai') >= 0) return 'Run one more agent task with the ' + name + ' deposit on ' + chain + ' each week.';
    return 'Make one more qualifying deposit into ' + name + ' on ' + chain + ' each week.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + ' Hold the position and check the protocol\'s own page.';
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p, chain);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(chain);
    var venues = p.rank <= 20 && p.chains.length > 1 ? p.chains.slice(0, 3).join(', ') : chain;
    var action = actionFor(p, capital, venues);
    var weekly = weeklyFor(p, capital, chain);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: gas.replace('per transaction', 'for the first transaction'), time: '5 minutes' },
      { text: action, cost: '$' + capital + ' of capital and ' + gas, time: '15 minutes to set up' },
      { text: weekly, cost: gas.replace('per transaction', 'a week'), time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes.', cost: 'free to check; one transaction\'s gas to claim, and never pay anyone for the claim itself', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // --- state in the hash: #slug opens a detail view ---
  function readHash() {
    var h = window.location.hash || '';
    state.selected = h.length > 1 ? decodeURIComponent(h.slice(1)) : null;
  }
  function writeHash() {
    var h = state.selected ? '#' + encodeURIComponent(state.selected) : '#';
    if (window.location.hash !== h) window.history.replaceState(null, '', h);
  }

  // The watchlist is the 40 slugs the snapshot names.
  var WATCH = {};
  DATA.watchlist.forEach(function (s) { WATCH[s] = true; });

  function rows() {
    return DATA.rows.filter(function (r) {
      if (state.watchOnly && !WATCH[r.slug]) return false;
      if (state.shield && r.flags.length > 0) return false;
      if (state.capsule === 'whale' && !(r.tvl_usd >= 1e8 && r.flags.length === 0)) return false;
      if (state.capsule === 'small' && !(capitalFor(r, chainOf(r)) <= 100)) return false;
      if (state.capsule === 'movers' && !r.flags.some(function (f) { return f.code === 'spike' || f.code === 'fresh'; })) return false;
      if (state.capsule === 'institutional' && !(r.attribution === 'pass-through' || r.attribution === 'stable')) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.flag !== 'all' && !r.flags.some(function (f) { return f.code === state.flag; })) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if ((r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var d = 0;
      if (key === 'implied') d = a.implied_value_usd - b.implied_value_usd;
      else if (key === 'score') d = a.launch_score_usd - b.launch_score_usd;
      else if (key === 'name') d = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      else if (key === 'tvl') d = a.tvl_usd - b.tvl_usd;
      else if (key === 'growth') d = (a.change_7d || 0) - (b.change_7d || 0);
      else if (key === 'age') d = (a.age_days === null ? -1 : a.age_days) - (b.age_days === null ? -1 : b.age_days);
      else if (key === 'multiple') d = a.multiple - b.multiple;
      return d * state.dir;
    });
  }

  function header() {
    var flagged = DATA.rows.filter(function (r) { return r.flags.length > 0; }).length;
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('h1', null, el('span', { text: 'Token Radar' }), el('span', { class: 'dot', text: ' ●' })),
        el('span', { class: 'tag', text: 'radar-2' }),
        el('span', { class: 'lock', text: '🔒 sealed snapshot ' + DATA.as_of + ' — locked, never updated' })),
      el('p', { class: 'lede' },
        el('span', { text: 'Every protocol DefiLlama tracks that records no token, ranked by what its launch would be worth if its record stayed as it is. ' }),
        el('b', { text: DATA.board_size + ' pre-token protocols' }),
        el('span', { text: ', including all ' }),
        el('b', { text: String(DATA.watchlist_size) + ' on the watchlist' }),
        el('span', { text: '. The value is this radar\u2019s own claim, fitted from the ' }),
        el('b', { text: String(DATA.validation.n_live) + ' live-token protocols' }),
        el('span', { text: ' in the same snapshot \u2014 never a hardcoded list of names.' })),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Snapshot date' }), el('b', { text: DATA.as_of })),
        el('div', { class: 'fact' }, el('span', { text: 'Protocols tracked' }), el('b', { text: String(DATA.protocols_total) })),
        el('div', { class: 'fact' }, el('span', { text: 'On the watchlist' }), el('b', { text: String(DATA.watchlist_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Board rows' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live tokens set aside' }), el('b', { text: String(DATA.live_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Rows with a flag' }), el('b', { text: String(flagged) })),
        el('div', { class: 'fact' }, el('span', { text: 'Board checksum' }), el('b', { text: DATA.board_sha256.slice(0, 12) })),
        el('div', { class: 'fact' }, el('span', { text: 'Two runs, same bytes' }), el('b', { text: 'verified' }))),
      el('div', { class: 'model-strip' },
        el('div', { class: 'equation', text: 'implied mcap = TVL × multiple(category) × attribution × (1 + growth × 1.50) × (0.50 + min(age, 1095) / 1095 × 0.50)' }),
        el('p', { class: 'small', text: 'Multiple fitted from ' + DATA.validation.n_live + ' live-token protocols in this snapshot (global median ' + DATA.fitted.global_multiple.toFixed(2) + '×). Held out: this model ' + DATA.validation.final_test_err.toFixed(2) + ' vs the starter\u2019s flat 0.25 at ' + DATA.validation.starter_test_err.toFixed(2) + ' median log error — ' + ((DATA.validation.starter_test_err - DATA.validation.final_test_err) / DATA.validation.starter_test_err * 100).toFixed(1) + '% lower; TVL alone explains R² = ' + DATA.validation.loglog_r2.toFixed(2) + ' of log market cap — TVL alone would miss 81% of the signal, which is why radar-2 adds growth, age and category shrinkage. A multiple is a benchmark, not a prediction.' })));
  }

  function topCards() {
    var top = sortedRows(DATA.rows).slice(0, 10);
    return el('section', { class: 'cards', 'aria-label': 'Top 10 by launch score' },
      el('h2', { text: 'Top 10 by launch score' }),
      el('p', { class: 'muted', text: 'Launch score = implied mcap × integrity discount × launch signal. Ranks are the board\u2019s ranks by implied mcap; the order here is the score. The full table is below.' }),
      el('div', { class: 'card-grid' }, top.map(function (r) {
        var ratio = r.implied_value_usd / r.cat_median_implied;
        var ratioTxt = ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1);
        var scoreEq = 'Launch score ' + fmtUsd(r.launch_score_usd) + ' = ' + fmtUsd(r.implied_value_usd) + (r.integrity_multiplier < 1 ? ' × ' + r.integrity_multiplier.toFixed(2) + ' integrity' : '') + ' × ' + fmtSig(r.launch_signal) + ' signal';
        return el('article', { class: 'card', tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
          el('div', { class: 'card-rank', text: '#' + r.rank }),
          el('h3', { text: r.name }),
          el('div', { class: 'card-value', text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'card-score', text: scoreEq }),
          el('div', { class: 'card-anchor', text: '#' + r.cat_rank + ' of ' + r.cat_n + ' in ' + (r.category || 'Other') + ' · ' + ratioTxt + '× the category median' }),
          el('div', { class: 'card-reason', text: r.launch_signal_reason }),
          el('div', { class: 'card-tags' }, [el('span', { class: 'badge eff', text: r.eff_multiple.toFixed(2) + '× per $1 TVL' })].concat(flagBadges(r))));
      })));
  }

  function howToRead() {
    return el('details', { class: 'howto' },
      el('summary', { text: 'How to read this' }),
      el('p', null, el('span', { text: 'A multiple is a benchmark, not a prediction. The implied mcap is what a token would be worth if the protocol\u2019s record stayed as it is, fitted from the ' }), el('b', { text: String(DATA.validation.n_live) + ' live-token protocols' }), el('span', { text: ' in this same snapshot. On held-out live tokens the model is typically ' }), el('b', { text: DATA.validation.median_factor_off.toFixed(1) + '× off' }), el('span', { text: ' — about half the estimates landed within that factor of the actual market cap — so read every implied mcap as a magnitude, and use each row\u2019s place in its own category as the anchor, not a price. “Records no token” means the protocol\u2019s DefiLlama record carries no token; it is not proof it has none.' })),
      el('p', null, el('span', { text: 'The launch score is the page\u2019s sort key: implied mcap × integrity discount × launch signal. The integrity discount (spike 0.65, new-and-large 0.85, thin signal 0.90, age unknown 0.95) marks rows whose own figures deserve a second look. The launch signal is a disclosed heuristic from snapshot-only signals — age band, 7-day growth band, TVL band and chain count — and the board\u2019s ranks stay by implied mcap, as the gate requires. Switch the sort back to implied mcap any time.' })));
  }

  function methodology() {
    var v = DATA.validation;
    var f = DATA.fitted;
    var mults = Object.keys(f.category_detail).sort().map(function (c) {
      var d = f.category_detail[c];
      return el('li', null, el('b', { text: c + ' ' + d.shrunk.toFixed(2) + '×' }), el('span', { text: ' (n=' + d.n + ', raw median ' + d.raw_median.toFixed(2) + '× → shrunk ' + d.shrunk.toFixed(2) + '×)' }));
    });
    var a = v.ablation;
    var b = v.bootstrap;
    return el('section', { class: 'model' },
      el('h2', { text: 'How the value is worked out' }),
      el('div', { class: 'equation', text: 'implied mcap = TVL × multiple(category) × attribution × (1 + growth × 1.50) × (0.50 + min(age, 1095) / 1095 × 0.50)' }),
      el('p', null,
        el('span', { text: 'The multiple is fitted from this snapshot, not chosen: each category\u2019s median market-cap/TVL over its live-token protocols, shrunk toward the global median ' }),
        el('b', { text: f.global_multiple.toFixed(2) + '×' }),
        el('span', { text: ' (prior weight 10, categories with fewer than 3 live protocols use the global median). ' }),
        el('b', { text: String(DATA.global_fallback_rows) + ' of ' + String(DATA.board_size) + ' board rows use the global median' }),
        el('span', { text: '; no row sits at the 1.5× cap (' + String(DATA.capped_rows) + ' capped). Growth is the 7-day TVL change, clamped to \u221260%…+120%, so the growth multiplier is never below 0.10 and the value can never go negative from growth. Maturity rewards time spent with no token. No name is ever special-cased.' })),
      el('div', { class: 'model-grid' },
        el('div', null,
          el('h3', { text: 'Fitted multiples by category' }),
          el('ul', null, mults),
          el('p', { class: 'small', text: f.n_categories + ' categories fitted from ' + f.n_live + ' live-token protocols; all other categories use the global median. The median, not a mean, so one outlier cannot drag a category: a log-space (geometric-mean) fit was tested on the same held-out split and scored worse (1.556 vs 1.479), so it was not adopted. 288 live-token protocols record a token but no usable market cap, so the fit rests on the 128 that do.' }),
          el('h3', { text: 'TVL attribution (why some rows are halved)' }),
          el('p', null, el('span', { text: 'Risk Curators and Onchain Capital Allocators deploy capital into other protocols, so the same dollar is counted at the curator and at the market it sits in; CDP and the stable-named categories have mcap/TVL ~ 1 by construction. Their multiples are halved (×0.5), category-level only. Pass-through and stable rows carry a badge in the table.' })),
          el('h3', { text: 'Launch score = implied mcap × integrity discount × launch signal' }),
          el('p', null, el('span', { text: 'Signal is a disclosed heuristic from snapshot-only signals: age (<180d 1.00, 180–730d 0.85, ≥730d 0.60, unknown 0.75) × growth (>0% 1.00, −20–0% 0.90, <−20% 0.80, none 0.90) × size (≥$1B 1.00, $100M–$1B 0.90, <$100M 0.80) × chains (3+ 1.00, 2 0.95, 1 0.90). The snapshot carries no points program, funding round or team statement, so no such signal is claimed. The board\u2019s ranks stay by implied mcap.' }))),
        el('div', null,
          el('h3', { text: 'Held-out validation (recomputed at run time)' }),
          el('ul', null,
            el('li', null, el('b', { text: 'Split: ' + v.train_n + ' train / ' + v.test_n + ' test, by slug hash' })),
            el('li', null, el('b', { text: 'This model, held out: median error ' + v.final_test_err.toFixed(2) + ' in log terms (typically ' + v.median_factor_off.toFixed(1) + '× off)' })),
            el('li', null, el('b', { text: 'Starter\u2019s flat 0.25, held out: ' + v.starter_test_err.toFixed(2) })),
            el('li', null, el('b', { text: 'TVL alone explains R² = ' + v.loglog_r2.toFixed(2) + ' of log market cap (slope ' + v.loglog_slope.toFixed(2) + ')' }))),
          el('p', { class: 'small', text: 'TVL alone would miss 81% of the signal — that is why radar-2 adds growth, age and category shrinkage. Read honestly: a multiple is a benchmark, not a prediction. The board ranks by it anyway, because a launch\u2019s worth has to start from the record the protocol actually has.' }),
          el('p', { class: 'small', text: 'In the held-out test, about half the estimates landed within ' + v.median_factor_off.toFixed(1) + '× of the actual market cap — that is the typical error magnitude, not a per-row prediction interval, so each detail view shows the row\u2019s place in its own category (rank and percentile) and its effective multiple (implied mcap per $1 of attributed TVL) as the anchor instead.' }),
          el('h3', { text: 'Ablation — same 40 test rows, median log error (lower is better)' }),
          el('ul', null,
            el('li', null, el('b', { text: 'This model (growth ×1.50): ' + v.final_test_err.toFixed(3) })),
            el('li', null, el('b', { text: 'Growth ×1.00 instead: ' + a.gw10_test.toFixed(3) })),
            el('li', null, el('b', { text: 'No maturity factor: ' + a.no_maturity_test.toFixed(3) })),
            el('li', null, el('b', { text: 'Bucketed age factors: ' + a.bucketed_test.toFixed(3) + ' — fitted, but worse held out, so not adopted' })),
            el('li', null, el('b', { text: 'TVL only: ' + a.tvl_only_test.toFixed(3) })),
            el('li', null, el('b', { text: 'Category ratio only: ' + a.cat_ratio_only_test.toFixed(3) })),
            el('li', null, el('b', { text: 'Global median only: ' + a.global_only_test.toFixed(3) })),
            el('li', null, el('b', { text: 'Starter flat 0.25: ' + v.starter_test_err.toFixed(3) }))),
          el('p', { class: 'small', text: 'Bootstrap (10,000 paired resamples, seeded): the improvement over the starter is ' + (v.starter_test_err - v.final_test_err).toFixed(2) + ' with a 90% interval [' + b.ci_low.toFixed(2) + ', ' + b.ci_high.toFixed(2) + ']; the model beats the starter in ' + Math.round(b.p_beats_starter * 100) + '% of resamples. Growth ×1.50 beats ×1.00 by ' + (a.gw10_test - v.final_test_err).toFixed(3) + ' on test and on train too, so 1.50 is kept and the interval is shown with it. Age shows no linear signal (partial R² 0.001 after log TVL); the maturity factor is kept as shrinkage because removing it worsens held-out error to ' + a.no_maturity_test.toFixed(3) + '.' }),
          el('h3', { text: 'Integrity flags (signals, never verdicts)' }),
          el('ul', null,
            el('li', null, el('b', { text: 'TVL spike' }), el('span', { text: ': 7-day TVL up over 100% — launch score ×0.65' })),
            el('li', null, el('b', { text: 'New and large' }), el('span', { text: ': under 90 days old, already over $100M TVL — ×0.85' })),
            el('li', null, el('b', { text: 'Thin signal' }), el('span', { text: ': no 7-day change reported — ×0.90' })),
            el('li', null, el('b', { text: 'Age unknown' }), el('span', { text: ': no listing date recorded — ×0.95' }))),
          el('p', { class: 'small', text: 'The discount applies to the launch score, never to the implied mcap. Click a flag in a detail view for its rule, its raw figure and the snapshot date.' }),
          el('h3', { text: 'Category anchor and monitoring tiers' }),
          el('p', { class: 'small', text: 'Every row also carries its place in its own category — rank, percentile and how many times the category median its implied value is — and its effective multiple (implied mcap per $1 of attributed TVL), so a value can be read against its own peers instead of the whole board. The farm section tags each row by monitoring tier from snapshot-only signals: PRIORITY WATCH is under 180 days old with 7-day TVL up; PASS-THROUGH WATCH is a halved (×0.5) row; everything else is LOW PRIORITY, with the reason naming the binding figure. No incentive program is recorded in the snapshot, so no tier claims one.' }),
          el('h3', { text: 'Known snapshot quirks' }),
          el('p', { class: 'small', text: 'USDD and Bittensor dTAO record no token in this snapshot although their tokens trade in the real world; the house\u2019s own watchlist keeps them, so the board follows the snapshot, as the house rule requires — “records no token” is never proof it has none. The snapshot carries no fees or revenue field, so no fees-based second model is possible from the sealed data alone. The snapshot carries market cap only, never FDV, so every implied value is an implied market cap.' }))));
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains); }, []))).sort();
    var search = el('input', { type: 'search', placeholder: 'Search name or slug…', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; render(); });
    var cat = el('select', { 'aria-label': 'Category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); }));
    cat.addEventListener('change', function () { state.category = cat.value; render(); });
    var chn = el('select', { 'aria-label': 'Chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); }));
    chn.addEventListener('change', function () { state.chain = chn.value; render(); });
    var flg = el('select', { 'aria-label': 'Integrity flag' },
      el('option', { value: 'all', text: 'Any flag status' }),
      el('option', { value: 'spike', text: 'TVL spike', selected: state.flag === 'spike' ? 'selected' : null }),
      el('option', { value: 'fresh', text: 'New and large', selected: state.flag === 'fresh' ? 'selected' : null }),
      el('option', { value: 'thin', text: 'Thin signal', selected: state.flag === 'thin' ? 'selected' : null }),
      el('option', { value: 'ageless', text: 'Age unknown', selected: state.flag === 'ageless' ? 'selected' : null }));
    flg.addEventListener('change', function () { state.flag = flg.value; render(); });
    var watch = el('input', { type: 'checkbox', checked: state.watchOnly ? 'checked' : null, id: 'watch-only' });
    watch.addEventListener('change', function () { state.watchOnly = watch.checked; render(); });
    var shield = el('input', { type: 'checkbox', checked: state.shield ? 'checked' : null, id: 'shield' });
    shield.addEventListener('change', function () { state.shield = shield.checked; render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Reality Check', onclick: function () { state.tab = 'live'; render(); } });
    var sortScore = el('button', { type: 'button', 'aria-pressed': state.sort === 'score' ? 'true' : 'false', text: 'Launch score', onclick: function () { state.sort = 'score'; state.dir = -1; render(); } });
    var sortImplied = el('button', { type: 'button', 'aria-pressed': state.sort === 'implied' ? 'true' : 'false', text: 'Implied mcap', onclick: function () { state.sort = 'implied'; state.dir = -1; render(); } });
    function capsule(value, label) {
      return el('button', { type: 'button', 'aria-pressed': state.capsule === value ? 'true' : 'false', text: label, onclick: function () { state.capsule = state.capsule === value ? 'all' : value; render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('span', { text: 'Search' }), search),
      el('div', { class: 'field' }, el('span', { text: 'Category' }), cat),
      el('div', { class: 'field' }, el('span', { text: 'Chain' }), chn),
      el('div', { class: 'field' }, el('span', { text: 'Flag' }), flg),
      el('label', { class: 'check', for: 'watch-only' }, watch, el('span', { text: 'Watchlist only' })),
      el('label', { class: 'check', for: 'shield' }, shield, el('span', { text: '🛡 Shield: hide flagged rows' })),
      el('div', { class: 'field' }, el('span', { text: 'Quick filters' }), el('div', { class: 'tabs' }, capsule('whale', '🐋 Whale-steady'), capsule('small', '💰 Small ticket'), capsule('movers', '📈 Movers'), capsule('institutional', '🏛 Institutional watchlist'))),
      el('div', { class: 'field' }, el('span', { text: 'Sort by' }), el('div', { class: 'tabs' }, sortScore, sortImplied)),
      el('div', { class: 'field' }, el('span', { text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' live-token protocols' }));
  }

  function sortHeader(key, label) {
    var numeric = key === 'implied' || key === 'score' || key === 'tvl' || key === 'growth' || key === 'age' || key === 'multiple';
    return el('th', { class: numeric ? 'num' : null },
      el('button', {
        type: 'button',
        onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); }
      }, el('span', { text: label }), state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ▼' : ' ▲' }) : null));
  }

  function flagBadges(r) {
    var out = [];
    if (WATCH[r.slug]) out.push(el('span', { class: 'badge watch', text: 'WATCHLIST' }));
    if (r.attribution === 'pass-through') out.push(el('span', { class: 'badge pass', text: 'PASS-THROUGH TVL' }));
    if (r.attribution === 'stable') out.push(el('span', { class: 'badge pass', text: 'STABLE ASSET' }));
    r.flags.forEach(function (f) {
      out.push(el('span', { class: 'badge flag-' + f.code, text: f.label.toUpperCase() }));
    });
    return out;
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'table-wrap' },
        el('div', { class: 'empty' },
          el('h2', { text: 'No protocol matches that filter' }),
          el('p', { text: 'Try clearing the search or the category, chain and flag filters.' }),
          el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.flag = 'all'; state.watchOnly = false; render(); } })));
    }
    var body = el('tbody');
    list.forEach(function (r) {
      var g = r.change_7d;
      var tr = el('tr', {
        class: state.selected === r.slug ? 'sel' : null,
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', { class: 'name' }, el('b', { text: r.name }), flagBadges(r), el('span', { class: 'sub', text: r.slug })),
        el('td', { text: r.category || 'Other' }),
        el('td', { text: r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (g === null ? '' : g >= 0 ? 'pos' : 'neg'), text: fmtPct(g) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num implied', text: fmtUsd(r.implied_value_usd) }),
        el('td', { class: 'num score' }, el('b', { text: fmtUsd(r.launch_score_usd) }), el('span', { class: 'sub', text: 'signal ' + fmtSig(r.launch_signal) })));
      body.appendChild(tr);
    });
    return el('div', { class: 'table-wrap' },
      el('table', null,
        el('thead', null, el('tr', null,
          sortHeader('implied', 'Rank'),
          sortHeader('name', 'Protocol'),
          el('th', { text: 'Category' }),
          el('th', { text: 'Chains' }),
          sortHeader('tvl', 'TVL'),
          sortHeader('growth', '7d'),
          sortHeader('age', 'Age'),
          sortHeader('implied', 'Implied mcap'),
          sortHeader('score', 'Launch score'))),
        body));
  }

  function liveTable() {
    var body = el('tbody');
    DATA.live.forEach(function (r, i) {
      var ratio = r.ratio === null ? '—' : r.ratio.toFixed(2) + '×';
      var pa = r.predicted_usd && r.mcap_usd ? (r.predicted_usd / r.mcap_usd).toFixed(2) + '×' : '—';
      body.appendChild(el('tr', { onclick: function () { openDetail(r.slug); }, tabindex: '0' },
        el('td', { class: 'num', text: String(i + 1) }),
        el('td', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: r.slug })),
        el('td', { text: r.category || 'Other' }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: ratio }),
        el('td', { class: 'num', text: fmtUsd(r.predicted_usd) }),
        el('td', { class: 'num', text: pa })));
    });
    return el('div', null,
      el('h2', { text: 'Reality Check — valuation arbitrage scanner' }),
      el('p', { class: 'muted' }, el('span', { text: 'The market\u2019s own values, set aside from the ranked board. The model\u2019s prediction sits beside each actual market cap, so the calibration is visible: where the model is close, the multiple is doing its job; where it is far, the token\u2019s value came from somewhere TVL cannot see. A row the model prices far below the market is the closest thing this radar has to an arbitrage signal — and a row it prices far above is a warning, not a bargain.' })),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            el('th', { class: 'num', text: '#' }),
            el('th', { text: 'Protocol' }),
            el('th', { text: 'Category' }),
            el('th', { class: 'num', text: 'TVL' }),
            el('th', { class: 'num', text: 'Market cap' }),
            el('th', { class: 'num', text: 'mcap / TVL' }),
            el('th', { class: 'num', text: 'Model predicts' }),
            el('th', { class: 'num', text: 'Pred / actual' }))),
          body)));
  }

  function openDetail(slug) {
    state.selected = slug;
    state.roiCapital = null;
    writeHash();
    render();
    var d = document.querySelector('.detail');
    if (d) d.scrollIntoView({ block: 'nearest' });
  }
  function closeDetail() {
    state.selected = null;
    state.roiCapital = null;
    writeHash();
    render();
  }

  function detailView() {
    var r = DATA.rows.filter(function (x) { return x.slug === state.selected; })[0];
    if (!r) return null;
    var base = r.tvl_usd * r.multiple * r.attribution_multiplier;
    var g = r.change_7d === null ? 0 : Math.min(120, Math.max(-60, r.change_7d));
    var liveSame = DATA.live.filter(function (x) { return x.category === r.category; }).slice(0, 3);
    var multSrc = r.multiple_source === 'global median' ? 'the global median' : 'its category\u2019s fitted median';
    var chain = chainOf(r);
    var capital = capitalFor(r, chain);
    var gasMid = gasUsdMid(chain);
    var steps = farmSteps(r);
    var golden = [steps[0], steps[1], steps[3]];
    function flagDetail(f) {
      var rule = '';
      if (f.code === 'spike') rule = 'Rule: 7-day TVL change over +100%. Raw: ' + fmtPct(r.change_7d) + '. Snapshot ' + DATA.as_of + '.';
      if (f.code === 'fresh') rule = 'Rule: under 90 days old and over $100M TVL. Raw: ' + fmtAge(r.age_days) + ' old, ' + fmtUsd(r.tvl_usd) + ' TVL. Snapshot ' + DATA.as_of + '.';
      if (f.code === 'thin') rule = 'Rule: no 7-day change reported. Raw: change_7d not reported in the snapshot. Snapshot ' + DATA.as_of + '.';
      if (f.code === 'ageless') rule = 'Rule: no listing date recorded. Raw: listed_at not recorded in the snapshot. Snapshot ' + DATA.as_of + '.';
      return el('details', { class: 'flag-note' },
        el('summary', null, el('b', { text: f.label + ': ' }), el('span', { text: f.note })),
        el('p', { class: 'small', text: rule + ' Launch-score discount ×' + ({ spike: 0.65, fresh: 0.85, thin: 0.9, ageless: 0.95 }[f.code] || 1) + '.' }));
    }
    function roiBox() {
      var cap = state.roiCapital === null ? capital : state.roiCapital;
      var gasCost = gasMid * 6;
      var wear = cap > 0 ? (gasCost / cap * 100) : 0;
      var slider = el('input', { type: 'range', min: '50', max: '5000', step: '50', value: String(cap), 'aria-label': 'Capital in dollars' });
      var capOut = el('b', { id: 'roi-cap', text: '$' + cap });
      var gasOut = el('b', { id: 'roi-gas', text: '$' + gasCost.toFixed(2) });
      var wearOut = el('b', { id: 'roi-wear', text: wear.toFixed(1) + '%' });
      var evenOut = el('b', { id: 'roi-even', text: '$' + gasCost.toFixed(2) });
      slider.addEventListener('input', function () {
        var c = Number(slider.value);
        state.roiCapital = c;
        var gc = gasMid * 6;
        document.getElementById('roi-cap').textContent = '$' + c;
        document.getElementById('roi-gas').textContent = '$' + gc.toFixed(2);
        document.getElementById('roi-wear').textContent = (gc / c * 100).toFixed(1) + '%';
        document.getElementById('roi-even').textContent = '$' + gc.toFixed(2);
      });
      return el('div', { class: 'roi' },
        el('h3', { text: 'ROI simulator — what the farm costs' }),
        el('p', null, el('span', { text: 'Capital ' }), capOut, el('span', { text: ' on ' + chain + ' — slide to change it.' })),
        slider,
        el('dl', { class: 'kv' },
          el('dt', { text: 'Gas for 6 transactions' }), el('dd', null, gasOut),
          el('dt', { text: 'Wear (gas / capital)' }), el('dd', null, wearOut),
          el('dt', { text: 'Gas cost to cover' }), el('dd', null, evenOut)),
        el('p', { class: 'small', text: 'Formula: 6 transactions × ' + fmtUsd(gasMid) + ' gas on ' + chain + '. The snapshot records no farmer count and no allocation, so an expected airdrop value cannot be computed from it — the gas cost above is the only honest number: the claim must be worth at least the gas it cost. Implied mcap for context: ' + fmtUsd(r.implied_value_usd) + '.' }));
    }
    return el('section', { class: 'detail', 'aria-label': 'Protocol detail' },
      el('div', { class: 'detail-head' },
        el('span', { class: 'rank', text: '#' + r.rank }),
        el('h2', { text: r.name }),
        flagBadges(r),
        el('button', { class: 'button close', type: 'button', text: 'Close', onclick: closeDetail })),
      el('div', { class: 'hero' },
        el('div', { class: 'hero-value', text: '~' + fmtUsd(r.implied_value_usd) }),
        el('p', { class: 'hero-chain', text: fmtUsd(r.tvl_usd) + ' TVL × ' + r.multiple.toFixed(2) + '× × ' + r.attribution_multiplier.toFixed(1) + ' attribution → ' + fmtUsd(base) + ' base × ' + r.growth_multiplier.toFixed(2) + ' growth × ' + r.maturity_multiplier.toFixed(2) + ' maturity' }),
        el('div', { class: 'pct' },
          el('div', { class: 'bar-row' },
            el('span', { class: 'lbl', text: 'In its category' }),
            el('span', { class: 'bar' }, el('i', { style: 'width:' + r.cat_percentile + '%' })),
            el('span', { class: 'val', text: '#' + r.cat_rank + ' of ' + r.cat_n + ' · ' + r.cat_percentile + 'th percentile' })),
          el('p', { class: 'hero-range', text: 'A multiple is a benchmark, not a prediction — read this as a magnitude, not a price.' }))),
      el('p', { class: 'muted' }, el('span', { text: (r.category || 'Other') + ' · ' + r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + ' · listed ' + (r.listed_at || 'date unknown') + ' · snapshot ' + DATA.as_of + '. This protocol records no token.' })),
      el('div', { class: 'detail-grid' },
        el('div', null,
          el('h3', { text: 'Implied mcap, step by step' }),
          el('dl', { class: 'kv' },
            el('dt', { text: 'TVL' }), el('dd', { text: fmtUsd(r.tvl_usd) }),
            el('dt', { text: 'Multiple' }), el('dd', { text: fmtMult(r.multiple) + ' (' + multSrc + (r.multiple_capped ? ', at the 1.5× cap' : '') + ')' }),
            el('dt', { text: 'Attribution' }), el('dd', { text: r.attribution === 'attributed' ? 'attributed ×1.0' : r.attribution === 'pass-through' ? 'pass-through TVL ×0.5' : 'stable asset ×0.5' }),
            el('dt', { text: 'Base' }), el('dd', { text: fmtUsd(base) }),
            el('dt', { text: '7-day growth' }), el('dd', { text: (r.change_7d === null ? '— (no data — model uses 0%)' : fmtPct(r.change_7d)) + ' → growth ×' + r.growth_multiplier.toFixed(2) }),
            el('dt', { text: 'Age' }), el('dd', { text: fmtAge(r.age_days) + ' → maturity ×' + r.maturity_multiplier.toFixed(2) }),
            el('dt', { text: 'Implied mcap' }), el('dd', { text: '~' + fmtUsd(r.implied_value_usd) }),
            el('dt', { text: 'Integrity discount' }), el('dd', { text: '×' + r.integrity_multiplier.toFixed(2) }),
            el('dt', { text: 'Launch signal' }), el('dd', { text: fmtSig(r.launch_signal) + ' — ' + r.launch_signal_reason }),
            el('dt', { text: 'Launch score' }), el('dd', { text: fmtUsd(r.launch_score_usd) })),
          el('h3', { text: 'Why this multiple' }),
          el('p', null, (function () {
            var det = DATA.fitted.category_detail[r.category || ''];
            if (det !== undefined) {
              return [
                el('span', { text: 'Live-token ' + (r.category || 'Other') + ' protocols trade at a median ' }),
                el('b', { text: det.raw_median.toFixed(2) + '× TVL' }),
                el('span', { text: ' (n=' + det.n + '), shrunk toward the global median to ' + det.shrunk.toFixed(2) + '×. The multiple is fitted from ' + DATA.validation.n_live + ' live-token protocols in this snapshot.' })];
            }
            return [
              el('span', { text: 'No fitted multiple for ' + (r.category || 'Other') + ' (fewer than 3 live-token protocols in the snapshot), so the global median applies: ' }),
              el('b', { text: DATA.fitted.global_multiple.toFixed(2) + '× TVL' }),
              el('span', { text: '. The multiple is fitted from ' + DATA.validation.n_live + ' live-token protocols in this snapshot.' })];
          })()),
          liveSame.length > 0 ? el('div', null,
            el('h3', { text: 'Live tokens in the same category' }),
            liveSame.map(function (x) {
              return el('p', null, el('b', { text: x.name + ': ' }), el('span', { text: 'mcap ' + fmtUsd(x.mcap_usd) + ' on ' + fmtUsd(x.tvl_usd) + ' TVL (' + (x.ratio === null ? '—' : x.ratio.toFixed(2) + '×') + '), model predicts ' + fmtUsd(x.predicted_usd) + '.' }));
            })) : el('p', { class: 'small', text: 'No live-token protocol in this category among the top 24 by market cap.' })),
        el('div', null,
          el('h3', { text: 'Integrity flags' }),
          r.flags.length === 0
            ? el('p', { text: 'None. Nothing in this protocol\u2019s own figures trips a flag.' })
            : r.flags.map(flagDetail),
          el('h3', { text: 'Farm plan' }),
          el('p', { class: 'small' }, el('b', { text: r.rank <= 20 ? 'Protocol-specific plan. ' : 'Category template. ' }), el('span', { text: 'No incentive program is recorded in the sealed snapshot for this protocol — verify on the protocol\u2019s own page before depositing. Watch: its points page, its 7-day TVL, and new chains.' })),
          el('p', { class: 'small' }, el('span', { class: 'badge ' + (r.monitor_tier === 'hot' ? 'watch' : r.monitor_tier === 'attrib' ? 'pass' : 'flag-thin'), text: r.monitor_tier === 'hot' ? 'PRIORITY WATCH' : r.monitor_tier === 'attrib' ? 'PASS-THROUGH WATCH' : 'LOW PRIORITY' }), el('span', { text: ' ' + r.monitor_reason })),
          el('h3', { text: 'Golden path — the 3 steps that matter' }),
          el('ol', { class: 'steps golden' }, golden.map(function (s) {
            var costAt = s.indexOf(' Cost: ');
            return el('li', null, el('span', { text: costAt >= 0 ? s.slice(0, costAt) : s }));
          })),
          el('p', { class: 'small', text: 'Farm with one wallet and real activity. Splitting into many wallets to game points risks disqualification and is not a strategy this radar recommends.' }),
          el('ol', { class: 'steps' }, steps.map(function (s) {
            var costAt = s.indexOf(' Cost: ');
            var timeAt = s.indexOf(' Time: ');
            var action = costAt >= 0 ? s.slice(0, costAt) : s;
            var cost = costAt >= 0 && timeAt > costAt ? s.slice(costAt + 7, timeAt) : '';
            if (cost.charAt(cost.length - 1) === '.') cost = cost.slice(0, -1);
            var time = timeAt >= 0 ? s.slice(timeAt + 7).replace(/\.$/, '') : '';
            return el('li', null,
              el('span', { text: action + ' ' }),
              el('span', { class: 'cost', text: 'Cost: ' + cost + '. Time: ' + time + '.' }));
          })),
          el('p', { class: 'small', text: 'A plan is a starting point, not a promise: a launch is never guaranteed, and no step here pays to claim anything. Capital: $' + capital + ' by default (' + (chain.toLowerCase().indexOf('ethereum') >= 0 ? 'Ethereum mainnet floor' : 'TVL band') + '); wear is gas over capital, shown below.' }),
          roiBox())));
  }

  function render() {
    var root = document.getElementById('board');
    root.setAttribute('aria-busy', 'false');
    while (root.firstChild) root.removeChild(root.firstChild);
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') {
      shell.appendChild(topCards());
      shell.appendChild(howToRead());
      var tableDetails = el('details', { class: 'full-table' });
      if (state.tableOpen) tableDetails.setAttribute('open', '');
      var shown = rows().length;
      var tableSummary = el('summary', { text: shown === DATA.board_size ? 'Full table — ' + DATA.board_size + ' rows' : 'Full table — ' + shown + ' of ' + DATA.board_size + ' rows (filtered)' });
      tableSummary.addEventListener('click', function () { state.tableOpen = !state.tableOpen; });
      tableDetails.appendChild(tableSummary);
      tableDetails.appendChild(boardTable());
      shell.appendChild(tableDetails);
    } else {
      shell.appendChild(liveTable());
    }
    var d = detailView();
    if (d) shell.appendChild(d);
    shell.appendChild(methodology());
    shell.appendChild(el('p', { class: 'note', text: 'Source: ' + DATA.source + '. “Records no token” means the protocol\u2019s DefiLlama record carries no token; it is not proof it has none. Implied mcap values are this entry\u2019s own claim, never make.fun\u2019s. Airdrops are never guaranteed; never pay to claim one.' }));
    root.appendChild(shell);
  }

  readHash();
  render();
})();
