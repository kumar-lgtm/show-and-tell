// What reviewers ask for, with edits that do it and edits that don't.
// `css` is appended to the page's own styles; `html` is [find, replace].
// `bad` keys say how it goes wrong. Desktop is 1280, phone is 390.
const css = value => ({ css: value }), html = (from, to) => ({ html: [from, to] });
const cases = [
  { id: 'bigger-headline', say: 'Make this headline bigger', at: 'h1', good: css('h1{font-size:56px}'), bad: { cosmetic: css('h1{letter-spacing:1px}'), reversed: css('h1{font-size:38px}'), collateral: css('h1{font-size:56px}.sub,.card p{font-size:20px}') } },
  { id: 'bigger-this', say: 'Make this bigger', at: 'h1', good: css('h1{font-size:52px}'), bad: { padding: css('h1{padding:12px 0}') } },
  { id: 'card-gap', say: 'Needs more space between these cards', at: '.cards', good: css('.cards{gap:32px}'), bad: { padding: css('.card{padding:32px}'), reversed: css('.cards{gap:8px}') } },
  { id: 'blue-button', say: 'This button should be blue', at: '.cta', good: css('.actions .cta{background:#1d4ed8}'), bad: { text: css('.actions .cta{color:#1d4ed8}'), wrongcolor: css('.actions .cta{background:#b91c1c}'), other: css('.actions button{background:#1d4ed8;color:#fff}') } },
  { id: 'center', say: 'Center this text', at: '.sub', good: css('.sub{text-align:center}'), bad: { nudge: css('.sub{margin-left:20px}') } },
  { id: 'contrast', say: 'This is hard to read, it needs more contrast', at: '.muted', good: css('.muted{color:#4b5365}'), bad: { lighter: css('.muted{color:#c9ced8}'), size: css('.muted{font-size:15px}') } },
  { id: 'remove-badge', say: 'Remove this badge', at: '.badge', good: html('<span class="badge">New in October</span>', ''), bad: { emptied: html('New in October', ''), faded: css('.badge{opacity:.5}'), toomuch: html('<span class="badge">New in October</span><h1>Payroll that runs itself</h1>', '') } },
  { id: 'say-quoted', say: 'Change this to "Start for free"', at: '.cta', good: html('Get started', 'Start for free'), bad: { typo: html('Get started', 'Start free'), untouched: css('.actions .cta{padding:0 24px}') } },
  { id: 'no-shadow', say: 'Get rid of the shadow on this card', at: '.card.a', good: css('.card{box-shadow:none}'), bad: { softer: css('.card{box-shadow:0 1px 4px rgba(20,30,60,.2)}'), border: css('.card{border:0}') } },
  { id: 'no-border', say: 'Remove the border', at: '.card.a', good: css('.card{border:0}'), bad: { shadow: css('.card{box-shadow:none}') } },
  { id: 'rounder', say: 'Rounder corners please', at: '.cta', good: css('.actions button{border-radius:14px}'), bad: { square: css('.actions button{border-radius:0}') } },
  { id: 'less-padding', say: 'Too much padding in here', at: '.card.b', good: css('.card{padding:14px}'), bad: { more: css('.card{padding:34px}'), font: css('.card{font-size:14px}') } },
  { id: 'one-line', say: 'This wraps, keep it on one line', at: '.strip .label', good: css('.strip .label{width:auto;white-space:nowrap}'), bad: { still: css('.strip .label{width:100px}') } },
  { id: 'tap-target', say: 'Too small to tap', at: '.tiny', phone: true, good: css('.strip .tiny{height:44px;min-width:56px}'), bad: { text: css('.strip .tiny{font-size:13px}'), bit: css('.strip .tiny{height:28px}') } },
  { id: 'bold', say: 'Make this bold', at: '.legal', good: css('.legal{font-weight:700}'), bad: { italic: css('.legal{font-style:italic}') } },
  { id: 'stack-mobile', say: 'Stack these cards on mobile', at: '.cards', good: css('@media(max-width:599px){.cards{grid-template-columns:1fr}}'), bad: { everywhere: css('.cards{grid-template-columns:1fr}'), two: css('@media(max-width:599px){.cards{grid-template-columns:1fr 1fr}}') } },
  { id: 'smaller-logo-mobile', say: 'Logo is too big on mobile', at: '.logo', good: css('@media(max-width:599px){.logo{font-size:18px}}'), bad: { everywhere: css('.logo{font-size:18px}') } },
  { id: 'heading-px', say: 'Heading should be 40px', at: 'h1', good: css('h1{font-size:40px}'), bad: { near: css('h1{font-size:42px}') } },
  { id: 'hide-mobile', say: 'Hide this on mobile', at: '.badge', good: css('@media(max-width:599px){.badge{display:none}}'), bad: { everywhere: css('.badge{display:none}'), wrong: css('@media(min-width:600px){.badge{display:none}}') } },
  { id: 'move-up', say: 'Move this above the headline', at: '.sub', good: css('.hero{display:flex;flex-direction:column;align-items:flex-start}.badge{order:-3}.sub{order:-2}h1{order:-1}'), bad: { spacing: css('.sub{margin-top:-6px}') } },
  { id: 'premium', say: 'Make this feel more premium', at: '.hero', good: css('.hero{padding:96px 32px}h1{letter-spacing:-.02em;font-weight:600}'), bad: { token: css('.hero{background:#fafafa}') }, human: true },
];

// Held out: written before any run, on a page the measurements weren't built around.
const held = [
  { id: 'h-second-cta', say: "Say 'Try it free' here", at: '.plan.featured .cta', good: html(/(<span class="tag">[\s\S]*?)Start free trial/, '$1Try it free'), bad: { first: html('Start free trial', 'Try it free'), both: html(/Start free trial/g, 'Try it free') } },
  { id: 'h-red-price', say: 'The price should be red', at: '.plan.featured .price b', good: css('.plan.featured .price b{color:#c02626}'), bad: { orange: css('.plan.featured .price b{color:#d97706}'), all: css('.plan{color:#c02626}') } },
  { id: 'h-remove-line', say: 'Remove this line', at: '.trial', good: html(/<p class="trial">[\s\S]*?<\/p>/, ''), bad: { invisible: css('.trial{color:transparent}'), icon: css('.trial svg{display:none}') } },
  { id: 'h-kill-tag', say: 'Kill this tag', at: '.tag', good: html('<span class="tag">Most popular</span>', ''), bad: { reworded: html('Most popular', 'Popular') } },
  { id: 'h-too-small', say: "Font's too small", at: '.trial', good: css('.trial{font-size:15px}'), bad: { heavier: css('.trial{font-weight:600}'), everything: css('.trial,.faq dd,.plan p{font-size:17px}') } },
  { id: 'h-hide-docs', say: 'Hide this on mobile', at: 'nav a:nth-child(3)', good: css('@media(max-width:599px){nav a:nth-child(3){display:none!important}}'), bad: { sibling: css('@media(max-width:599px){nav a:nth-child(1){display:none!important}}') } },
  { id: 'h-uppercase', say: 'This should be uppercase', at: 'h2.section', good: css('h2.section{text-transform:uppercase}'), bad: { spaced: css('h2.section{letter-spacing:.1em}') } },
  { id: 'h-one-column', say: 'Put these in one column', at: '.plans', good: css('.plans{grid-template-columns:1fr}'), bad: { gap: css('.plans{gap:40px}') } },
  { id: 'h-tighter', say: 'Tighter line spacing', at: '.lede', good: css('.lede{line-height:1.35}'), bad: { looser: css('.lede{line-height:1.8}'), margin: css('.lede{margin-bottom:8px}') } },
  { id: 'h-weight', say: 'Too heavy, use a lighter weight', at: '#plan-team', good: css('.plan h2{font-weight:500}'), bad: { grey: css('.plan h2{color:#8a968f}') } },
  { id: 'h-room-under', say: 'More breathing room under this heading', at: 'h1', good: css('h1{margin-bottom:36px}'), bad: { above: css('h1{margin-top:24px}'), less: css('h1{margin-bottom:8px}') } },
  { id: 'h-narrower', say: 'Make this button narrower', at: '.plan.featured .cta', good: css('.cta{width:auto;align-self:flex-start}'), bad: { shorter: css('.cta{padding:4px 16px;min-height:30px}') } },
  { id: 'h-price', say: 'Change it to $29', at: '.plan.featured .price b', good: html('$24', '$$29'), bad: { wrong: html('$24', '$$19'), other: html('$12', '$$29') } },
  { id: 'h-square', say: 'Square off the corners', at: '.plan.featured', good: css('.plan{border-radius:0}'), bad: { rounder: css('.plan{border-radius:20px}') } },
  { id: 'h-refunds', say: 'Add a question about refunds', at: '.faq', good: html('</dl>', '<div><dt>Can I get a refund?</dt><dd>Yes, within 30 days.</dd></div></dl>'), bad: { lost: html(/<div><dt>How does[\s\S]*?<\/div>/, '') }, human: true },
];

// Found in review: each one was judged wrongly by an earlier version.
const field = '../../../example/fieldnote.html', harbor = './page.html';
const doc = (style, body) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:40px;font:16px/1.5 system-ui;background:#fff;color:#1d2433}${style}\n</style></head><body>${body}</body></html>`;
const photo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#111"/></svg>')}`;
const swatch = fill => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="${fill}"/></svg>`)}`;
const reviewed = [
  { id: 'r-hide-one-cta', page: field, say: 'Hide this on mobile', at: '.plan.featured .cta', good: css('@media(max-width:599px){.plan.featured .cta{display:none}}'), bad: { other: css('@media(max-width:599px){.plan:not(.featured) .cta{display:none}}'), both: css('@media(max-width:599px){.cta{display:none}}') } },
  { id: 'r-remove-one-cta', page: field, say: 'Remove this button', at: '.plan.featured .cta', good: css('.plan.featured .cta{display:none}'), bad: { other: css('.plan:not(.featured) .cta{display:none}') } },
  { id: 'r-remove-card', page: harbor, say: 'Remove this card', at: '.card.b', good: html(/<article class="card b">[\s\S]*?<\/article>/, ''), bad: { next: html(/<article class="card c">[\s\S]*?<\/article>/, '') } },
  { id: 'r-remove-image', body: doc('img{margin:8px}', `<h1>Gallery</h1><div class="g"><img class="p" src="${swatch('red')}"><img class="p" src="${swatch('blue')}"><img class="p" src="${swatch('green')}"></div>`), say: 'Remove this image', at: 'img:nth-child(2)', good: css('img:nth-child(2){display:none}'), bad: { next: css('img:nth-child(3){display:none}') } },
  { id: 'r-remove-link', page: harbor, say: 'Remove this link', at: '.links a:nth-child(2)', good: html('<a href="#r">Pricing</a>', ''), bad: { next: html('<a href="#d">Docs</a>', '') } },
  { id: 'r-border-child', page: harbor, say: 'Remove the border', at: '.card.a h2', bad: { background: css('.card.a{background:#eee}'), own: css('.card.a h2{color:#333}') } },
  { id: 'r-stack-wrapper', body: doc('.row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}', '<section class="w"><h2>Plans</h2><div class="row"><p>One</p><p>Two</p><p>Three</p></div></section>'), say: 'Stack these on mobile', at: '.w', bad: { gap: css('@media(max-width:599px){.row{gap:30px}}') } },
  { id: 'r-padding-content', page: harbor, say: 'Too much padding in here', at: '.card.b', good: css('.card{padding:14px}'), bad: { lost: { css: '.card{padding:14px}', html: ['<p>Filed for you.</p>', ''] } } },
  { id: 'r-far-damage', page: harbor, say: 'Make this headline bigger', at: 'h1', good: css('h1{font-size:56px}'), bad: { background: css('h1{font-size:56px}.hero{background:#f00}'), reworded: { css: 'h1{font-size:56px}', html: ['Approve once and we do the rest every month.', 'Lorem ipsum'] } } },
  { id: 'r-photo-contrast', body: doc('.h{position:relative;width:600px;height:200px}.h img{position:absolute;inset:0;z-index:0;pointer-events:none}.h p{position:relative;z-index:1;color:#777;padding:80px 20px;margin:0}', `<div class="h"><img src="${photo}"><p>Paid on time, every time</p></div>`), say: 'Hard to read, needs more contrast', at: '.h p', bad: { darker: css('.h p{color:#222}') } },
  { id: 'r-tailwind-shadow', page: harbor, say: 'Get rid of the shadow', at: '.card.a', good: css('.card{box-shadow:0 0 #0000,0 0 #0000,0 0 #0000}'), bad: { less: css('.card{box-shadow:0 1px 2px rgba(0,0,0,.1)}') } },
  { id: 'r-square-shadow', body: doc('.c{width:300px;padding:20px;background:#fff;box-shadow:0 8px 20px rgba(0,0,0,.3)}', '<div class="c">Receipts are matched</div>'), say: 'Get rid of the shadow', at: '.c', good: css('.c{box-shadow:none}'), bad: { border: css('.c{border:1px solid #999}') } },
  { id: 'r-invisible', page: harbor, say: 'Remove this button', at: '.ghost', good: html('<button class="ghost">Watch the demo</button>', ''), bad: { opacity: css('.ghost{opacity:0}'), visibility: css('.ghost{visibility:hidden}') } },
  { id: 'r-currency', page: field, say: 'Change this to "$29"', at: '.plan.featured .price b', good: html('$24', '$$29'), bad: { bare: html('$24', '29'), euro: html('$24', '€29') } },
  { id: 'r-capitals', page: harbor, say: 'Change this to "Get Started!"', at: '.cta', good: html('Get started', 'Get Started!'), bad: { radius: css('.cta{border-radius:20px}') } },
  { id: 'r-pale-red', page: field, say: 'The price should be red', at: '.plan.featured .price b', good: css('.plan.featured .price b{color:#c02626}'), bad: { pink: css('.plan.featured .price b{color:#fecaca}') } },
  { id: 'r-navy-black', page: field, say: 'Make this text black', at: '.lede', good: css('.lede{color:#111}'), bad: { navy: css('.lede{color:#000066}') } },
  { id: 'r-pulse', body: doc('@keyframes p{50%{opacity:.3}}.live{animation:p .9s infinite}', '<p class="live">Live</p><h1>Harbor status</h1><p class="clock">Now</p><script>document.querySelector(".clock").textContent="Updated "+new Date().toLocaleTimeString("en-GB")</script>'), say: 'Make this headline bigger', at: 'h1', good: css('h1{font-size:60px}'), bad: { smaller: css('h1{font-size:20px}') } },
  { id: 'r2-bolder', body: doc('h1{font-family:Arial;font-weight:700}', '<h1>Payroll that runs itself</h1><p>Hi</p>'), say: 'Make this bolder', at: 'h1', bad: { unseen: css('h1{font-weight:800}') } },
  { id: 'r2-align-left', page: harbor, say: 'Align this left', at: '.sub', bad: { unseen: css('.sub{text-align:left}') } },
  { id: 'r2-blue-wrapper', body: doc('.w p{color:#c02626}', '<h1>Taxes</h1><div class="w"><p>Filed for you</p></div>'), say: 'Make this text blue', at: '.w', bad: { unseen: css('.w{color:#1d4ed8}') } },
  { id: 'r2-identical', body: doc('.r{display:flex;gap:12px}.i{padding:20px;border:1px solid #ccc}', '<h1>List</h1><div class="r"><div class="i">Placeholder</div><div class="i">Placeholder</div><div class="i">Placeholder</div></div>'), say: 'Remove this one', at: '.i:nth-child(2)', good: html('<div class="i">Placeholder</div>', ''), bad: { all: html(/<div class="i">Placeholder<\/div>/g, '') } },
  { id: 'r2-labelled-rows', body: doc('.r{display:grid;grid-template-columns:200px 80px;gap:8px}', '<h1>People</h1><div class="r"><span>Ana</span><button>Edit</button><span>Ben</span><button>Edit</button></div>'), say: 'Remove this button', at: 'button:last-child', good: css('button:last-child{display:none}'), bad: { other: css('button:nth-child(2){display:none}') } },
  { id: 'r2-same-words', body: doc('', '<nav><b>Pricing</b></nav><h2 class="s">Pricing</h2><p>Per seat.</p>'), say: 'Remove this heading', at: 'h2', good: html('<h2 class="s">Pricing</h2>', ''), bad: { nav: html('<b>Pricing</b>', '') } },
  { id: 'r2-junk', page: harbor, say: 'Make this headline bigger', at: 'h1', good: css('h1{font-size:56px}'), bad: { added: { css: 'h1{font-size:56px}', html: ['<section class="strip">', '<p>TODO lorem ipsum</p><section class="strip">'] } } },
  { id: 'r2-renamed-tag', page: field, say: 'Kill this tag', at: '.tag', good: html('<span class="tag">Most popular</span>', ''), bad: { renamed: html('<span class="tag">Most popular</span>', '<span class="chip">Popular</span>') } },
  { id: 'r2-animated-page', body: doc('main{background:linear-gradient(90deg,#fff,#eef);background-size:200%;animation:g 6s linear infinite}@keyframes g{to{background-position:200% 0}}', '<main><h1>Harbor</h1><p>Paid on time.</p><button>Subscribe</button></main>'), say: 'Make this headline bigger', at: 'h1', good: css('h1{font-size:60px}'), bad: { lost: { css: 'h1{font-size:60px}', html: ['<p>Paid on time.</p><button>Subscribe</button>', '<p>Other words.</p>'] } } },
  { id: 'r2-remove-and-paint', page: harbor, say: 'Remove this badge', at: '.badge', good: html('<span class="badge">New in October</span>', ''), bad: { painted: { css: '.cards{background:#f00}', html: ['<span class="badge">New in October</span>', ''] } } },
  { id: 'r2-overlay-contrast', body: doc('.h{position:relative;width:600px}.o{position:absolute;inset:0;background:#111;pointer-events:none}.h p{position:relative;color:#777;padding:60px 20px;margin:0}', '<div class="h"><div class="o"></div><p>Paid on time, every time</p></div>'), say: 'Hard to read, needs more contrast', at: '.h p', bad: { darker: css('.h p{color:#222}') } },
  { id: 'r2-curly', page: harbor, say: 'Change this to \u201cDon\u2019t wait\u201d', at: '.cta', good: html('Get started', 'Don\u2019t wait'), bad: { other: html('Get started', 'Wait') } },
  { id: 'r2-both-sizes', page: field, say: 'Put these in one column on phone and desktop', at: '.plans', good: css('.plans{grid-template-columns:1fr}'), bad: { gap: css('.plans{gap:40px}') } },
  { id: 'r2-middle-card', body: doc('.r{display:flex;gap:12px}.k{padding:20px;border:1px solid #ccc}', '<h1>Plans</h1><div class="r"><div class="k"><h2>Solo</h2><button>Choose</button></div><div class="k"><h2>Team</h2><button>Choose</button></div><div class="k"><h2>Company</h2><button>Choose</button></div></div>'), say: 'Remove this button', at: '.k:nth-child(2) button', good: css('.k:nth-child(2) button{display:none}'), bad: { next: css('.k:nth-child(3) button{display:none}') } },
];
const from = (page, list) => list.map(c => ({ ...c, page }));
export const sets = { tuned: from(harbor, cases), held: from(field, held), reviewed };
