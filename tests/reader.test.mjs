// Чтение сессии и почты: откуда берём, что отдаём, чего не храним.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { manifestOf, visibleCookies } from './_harness.mjs'

const require = createRequire(import.meta.url)
const { createReader, ACCOUNT_TTL_MS } = require('../src/reader.js')

const S = require('../src/services.js')
const P = require('../src/protocol.js')

const SESSION_KEY = 'sk-ant-sid01-' + 'A'.repeat(40)
const CHATGPT_PAGE = JSON.stringify({ user: { id: 'user-1', email: 'alexander@example.com' }, accessToken: 'eyJ.x.y', expires: '2026-12-01' })

/**
 * Подставной браузер: `jar` — cookie по «адрес|имя», `pages` — ответы сайтов по адресу.
 * `jar.google` — cookie домена google.com; браузер отдаёт из них только те, что разрешает `manifest` (по умолчанию —
 * настоящий манифест Chrome): схема адреса cookie берётся из пометки Secure (`_harness.visibleCookies`).
 * `redirects` — адрес → куда его уводит сайт (`res.url` ответа), `hang` — адреса, что не отвечают, пока не оборвут запрос.
 */
function world({ jar = {}, pages = {}, clock = { t: 1_000_000 }, manifest = manifestOf('chrome'), redirects = {}, hang = [], failing = {}, version = '1.2.0', pageTimeoutMs, userAgent } = {}) {
  const calls = { cookies: [], fetch: [] }
  const reader = createReader({
    now: () => clock.t,
    version,
    pageTimeoutMs,
    userAgent,
    cookies: {
      get: async (query) => {
        calls.cookies.push(query)
        if (jar.broken) throw new Error('cookies unavailable')
        // Cookie с путём (`paths`: «сайт|имя» → путь) браузер отдаёт только адресам под этим путём.
        const asked = new URL(query.url)
        const scoped = (jar.paths || {})[`${asked.origin}|${query.name}`]
        if (scoped) {
          const fits = asked.pathname === scoped.path || asked.pathname.startsWith(scoped.path + '/')
          return fits ? { name: query.name, value: scoped.value } : null
        }
        const value = jar[`${query.url}|${query.name}`] ?? jar[`${asked.origin}|${query.name}`]
        return value === undefined ? null : { name: query.name, value }
      },
      // Все cookie сайта — так окно смотрит, есть ли вообще cookie сессии у сервиса со страницей сессии.
      getAll: async (query) => {
        calls.cookies.push(query)
        if (jar.broken) throw new Error('cookies unavailable')
        // Запрос по домену (Gemini — `{ domain: 'google.com' }`): берём пачку `jar.google`, если она есть, и
        // возвращаем cookie своего и поддоменов, как это делает настоящий `cookies.getAll({ domain })` Chrome.
        if (query.domain && !query.url) {
          const bare = String(query.domain).replace(/^\./, '').toLowerCase()
          const list = Array.isArray(jar.google) ? jar.google : []
          const inDomain = list.filter((c) => {
            const d = String(c.domain || '').replace(/^\./, '').toLowerCase()
            return d === bare || d.endsWith('.' + bare)
          })
          return visibleCookies(manifest, inDomain).map((c) => ({ ...c }))
        }
        // Браузер отдаёт cookie, которые ушли бы на этот адрес, — подставной сверяет сайт адреса.
        const site = new URL(query.url).origin
        return Object.entries(jar)
          .filter(([key]) => typeof key === 'string' && key.startsWith(site + '|'))
          .map(([key, value]) => ({ name: key.slice(site.length + 1), value }))
      },
    },
    fetch: async (url, init) => {
      calls.fetch.push({ url, init })
      if (hang.includes(url)) {
        // Сайт молчит: ответа нет, пока запрос не оборвут (как настоящий `fetch` с `signal`).
        return new Promise((_, reject) => {
          const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          if (init && init.signal) init.signal.aborted ? abort() : init.signal.addEventListener('abort', abort)
        })
      }
      const body = pages[url]
      // `url` ответа — адрес ПОСЛЕ всех переходов, как у настоящего Response.
      const final = redirects[url] || url
      if (failing[url]) return { ok: false, status: failing[url], url: final, text: async () => '' }
      if (body === undefined) return { ok: false, url: final, text: async () => '' }
      return { ok: true, url: final, text: async () => body }
    },
  })
  return { reader, calls, jar, pages, clock }
}

test('Claude: сессия — cookie sessionKey на claude.ai, почта — с /api/account под маской', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY },
    pages: { 'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com', full_name: 'A' }) },
  })
  assert.deepEqual(await w.reader.session('claude'), { ok: true, value: SESSION_KEY })
  assert.deepEqual(w.calls.cookies[0], { url: 'https://claude.ai', name: 'sessionKey' })
  assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: 'alex•••@example.com', plan: null })
})

const GROK_PAGE = JSON.stringify({ status: 'authenticated', session: { sessionId: 's-1', userId: 'u-1', email: 'alexander@example.com', givenName: 'A' } })

test('Grok: сессия — cookie sso на grok.com, почта — со страницы сессии под маской', async () => {
  const w = world({ jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def' }, pages: { 'https://grok.com/api/auth/session': GROK_PAGE } })
  assert.deepEqual(await w.reader.session('grok'), { ok: true, value: 'eyJ0eXAi.abc.def' })
  assert.deepEqual(w.calls.cookies[0], { url: 'https://grok.com', name: 'sso' })
  // Сама сессия — cookie: ради неё в сеть не ходим.
  assert.equal(w.calls.fetch.length, 0)
  assert.deepEqual(await w.reader.status('grok'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  // Почта — со страницы сессии, тариф — со страницы тарифа: два запроса, оба на grok.com, каждый один раз.
  assert.deepEqual(w.calls.fetch.map((c) => c.url).sort(), ['https://grok.com/api/auth/session', 'https://grok.com/rest/plan/profile'])
  // Страница сессии ответила «не вошли» или не тем — показываем без почты.
  const none = world({ jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def' }, pages: { 'https://grok.com/api/auth/session': '{"status":"unauthenticated"}' } })
  assert.deepEqual(await none.reader.status('grok'), { signedIn: true, account: null, plan: null })
})

const HF_CLIENT = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6ImNsaWVudF90ZXN0In0.c2lnbmF0dXJl'
const HF_PAGE = JSON.stringify({ response: { sessions: [{ status: 'active', user: { email_addresses: [{ email_address: 'alexander@example.com' }] } }] }, client: null })

test('Higgsfield: сессия — cookie __client на higgsfield.ai, почта — из ответа о текущем входе под маской', async () => {
  const w = world({
    // Как в настоящем браузере: сессия лежит под путём `/_clerk`, отметка входа — на весь сайт.
    jar: { paths: { 'https://higgsfield.ai|__client': { path: '/_clerk', value: HF_CLIENT } }, 'https://higgsfield.ai|__client_uat': '1794398200' },
    pages: { 'https://higgsfield.ai/_clerk/v1/client': HF_PAGE },
  })
  assert.deepEqual(await w.reader.session('higgsfield'), { ok: true, value: HF_CLIENT })
  assert.deepEqual(w.calls.cookies[0], { url: 'https://higgsfield.ai/_clerk/v1/client', name: '__client' })
  assert.deepEqual(await w.reader.status('higgsfield'), { signedIn: true, account: 'alex•••@example.com', plan: null })
})

test('Higgsfield: сессия осталась в браузере, а сервис отметил выход — «не вошли», и отдавать нечего', async () => {
  // Cookie сессии переживает выход из аккаунта: без отметки выхода окно показало бы «вошли» и передало бы в заказ
  // сессию, которая уже не работает.
  const out = world({ jar: { paths: { 'https://higgsfield.ai|__client': { path: '/_clerk', value: HF_CLIENT } }, 'https://higgsfield.ai|__client_uat': '0' } })
  assert.deepEqual(await out.reader.status('higgsfield'), { signedIn: false, account: null, plan: null })
  assert.equal((await out.reader.peek('higgsfield')).signedIn, false)
  assert.equal((await out.reader.session('higgsfield')).ok, false)
  assert.equal(out.calls.fetch.length, 0)
  // Отметки нет вовсе — судим по самой сессии.
  const bare = world({ jar: { paths: { 'https://higgsfield.ai|__client': { path: '/_clerk', value: HF_CLIENT } } } })
  assert.equal((await bare.reader.peek('higgsfield')).signedIn, true)
  // У остальных сервисов отметки выхода нет — лишних чтений cookie у них не появилось.
  const claude = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY } })
  await claude.reader.peek('claude')
  assert.deepEqual(claude.calls.cookies, [{ url: 'https://claude.ai', name: 'sessionKey' }])
})

test('ChatGPT: сессия — текст страницы сессии целиком, почта из неё же без второго запроса', async () => {
  const w = world({ pages: { 'https://chatgpt.com/api/auth/session': CHATGPT_PAGE + '\n' } })
  assert.deepEqual(await w.reader.session('chatgpt'), { ok: true, value: CHATGPT_PAGE })
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  assert.ok(w.calls.fetch.every((c) => c.url === 'https://chatgpt.com/api/auth/session'))
  // Запрос идёт с cookie сайта — иначе страница сессии ответит «не вошли».
  assert.equal(w.calls.fetch[0].init.credentials, 'include')
})

test('не вошли — сессии нет, и это не ошибка', async () => {
  const w = world({ pages: { 'https://chatgpt.com/api/auth/session': '{"WARNING_BANNER":"не делитесь этим"}' } })
  assert.deepEqual(await w.reader.session('claude'), { ok: false, code: 'signed_out' })
  assert.deepEqual(await w.reader.status('claude'), { signedIn: false, account: null, plan: null })
  assert.deepEqual(await w.reader.session('chatgpt'), { ok: false, code: 'signed_out' })
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: false, account: null, plan: null })
  assert.deepEqual(await w.reader.status('grok'), { signedIn: false, account: null, plan: null })
})

test('сервис не ответил — это «не знаем», а не «не вошли»', async () => {
  // Вошедшему человеку нельзя говорить «Войти в ChatGPT» из-за того, что сайт вернул страницу проверки или упал.
  for (const pages of [
    { 'https://chatgpt.com/api/auth/session': '<html>Just a moment…</html>' }, // не JSON
    { 'https://chatgpt.com/api/auth/session': '"строка"' }, // JSON, но не объект
    {}, // отказ (не 2xx)
  ]) {
    const w = world({ pages })
    assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: null, account: null, plan: null })
    assert.deepEqual(await w.reader.session('chatgpt'), { ok: false, code: 'unavailable' })
  }
  const offline = world()
  offline.reader = createReader({
    cookies: { get: async () => null },
    fetch: async () => {
      throw new TypeError('Failed to fetch')
    },
  })
  assert.deepEqual(await offline.reader.status('chatgpt'), { signedIn: null, account: null, plan: null })
  // Браузер не дал прочитать cookie — тоже «не знаем».
  const broken = world({ jar: { broken: true } })
  assert.deepEqual(await broken.reader.status('claude'), { signedIn: null, account: null, plan: null })
  assert.deepEqual(await broken.reader.session('claude'), { ok: false, code: 'unavailable' })
  // Незнакомый сервис до чтения не доходит (его отсекает фон) — и здесь сессии не будет.
  assert.deepEqual(await broken.reader.session('gmail'), { ok: false, code: 'unavailable' })
})

test('странице заказа почта не нужна — за ней и не ходим', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY },
    pages: { 'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com' }) },
  })
  assert.deepEqual(await w.reader.status('claude', { account: false }), { signedIn: true, account: null, plan: null })
  assert.equal(w.calls.fetch.length, 0)
  // Окну — с почтой; и запомненную почту странице всё равно не отдаём.
  assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  assert.deepEqual(await w.reader.status('claude', { account: false }), { signedIn: true, account: null, plan: null })
})

test('сессию не храним: вышли из сервиса — отдать уже нечего', async () => {
  const w = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY } })
  assert.equal((await w.reader.session('claude')).ok, true)
  delete w.jar['https://claude.ai|sessionKey']
  assert.deepEqual(await w.reader.session('claude'), { ok: false, code: 'signed_out' })
  assert.deepEqual(await w.reader.status('claude'), { signedIn: false, account: null, plan: null })
})

test('почту помним минуту и забываем по сигналу «вошли / вышли»', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY },
    pages: { 'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com' }) },
  })
  await w.reader.status('claude')
  await w.reader.status('claude')
  assert.equal(w.calls.fetch.length, 1)
  w.clock.t += ACCOUNT_TTL_MS + 1
  await w.reader.status('claude')
  assert.equal(w.calls.fetch.length, 2)
  // Вошли под другой почтой: фон зовёт `forget`, и окно не покажет прежнюю.
  w.pages['https://claude.ai/api/account'] = JSON.stringify({ email_address: 'second@example.org' })
  w.reader.forget('claude')
  assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: 'sec•••@example.org', plan: null })
})

test('почта не прочиталась — показываем без неё и пробуем снова', async () => {
  const w = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY } })
  assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: null, plan: null })
  w.pages['https://claude.ai/api/account'] = JSON.stringify({ email_address: 'alexander@example.com' })
  assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: 'alex•••@example.com', plan: null })
})

// ── Быстрый взгляд для окна: первый кадр верный, сеть не ждём ──

test('быстрый взгляд: вошёл ли человек — по cookie, без единого запроса в сеть', async () => {
  const w = world({
    jar: {
      'https://claude.ai|sessionKey': SESSION_KEY,
      'https://chatgpt.com|__Secure-next-auth.session-token.0': 'eyJ.part0',
      'https://chatgpt.com|oai-did': 'device',
    },
    pages: { 'https://chatgpt.com/api/auth/session': CHATGPT_PAGE },
  })
  // Claude: cookie есть — вошёл; почту ещё надо дочитать (`final: false`).
  assert.deepEqual(await w.reader.peek('claude'), { signedIn: true, account: null, plan: null, final: false })
  // Grok: cookie нет — не вошёл, уточнять нечего.
  assert.deepEqual(await w.reader.peek('grok'), { signedIn: false, account: null, plan: null, final: true })
  // ChatGPT: по cookie сессии — «похоже, вошёл»; правду скажет полный ответ.
  assert.deepEqual(await w.reader.peek('chatgpt'), { signedIn: true, account: null, plan: null, final: false })
  assert.equal(w.calls.fetch.length, 0)
  // Значение сессии во взгляд не попадает.
  assert.equal(JSON.stringify([await w.reader.peek('claude'), await w.reader.peek('chatgpt')]).includes(SESSION_KEY), false)
})

test('быстрый взгляд: cookie сессии нет — «не вошёл»; чужие cookie сайта не в счёт', async () => {
  const w = world({ jar: { 'https://chatgpt.com|oai-did': 'device', 'https://chatgpt.com|cf_clearance': 'x' } })
  assert.deepEqual(await w.reader.peek('chatgpt'), { signedIn: false, account: null, plan: null, final: false })
  assert.deepEqual(await w.reader.peek('claude'), { signedIn: false, account: null, plan: null, final: true })
  // Cookie прочитать не дали — «не знаем», окно дождётся полного ответа.
  const broken = world({ jar: { broken: true } })
  assert.deepEqual(await broken.reader.peek('chatgpt'), { signedIn: null, account: null, plan: null, final: false })
  assert.deepEqual(await broken.reader.peek('claude'), { signedIn: null, account: null, plan: null, final: true })
  assert.deepEqual(await broken.reader.peek('gmail'), { signedIn: null, account: null, plan: null, final: true })
})

test('быстрый взгляд после полного ответа — сразу с почтой и без уточнений', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY, 'https://grok.com|sso': 'eyJ0eXAi.a.b' },
    pages: {
      'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com' }),
      'https://chatgpt.com/api/auth/session': CHATGPT_PAGE,
    },
  })
  await w.reader.status('claude')
  await w.reader.status('chatgpt')
  const fetched = w.calls.fetch.length
  assert.deepEqual(await w.reader.peek('claude'), { signedIn: true, account: 'alex•••@example.com', plan: null, final: true })
  assert.deepEqual(await w.reader.peek('chatgpt'), { signedIn: true, account: 'alex•••@example.com', plan: null, final: true })
  // Почту Grok ещё не читали — взгляд говорит «вошёл», а почту окно дочитает.
  assert.deepEqual(await w.reader.peek('grok'), { signedIn: true, account: null, plan: null, final: false })
  assert.equal(w.calls.fetch.length, fetched)
})

test('почта отдельно от сессии: её спрашивают вслед за переданной сессией', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY },
    pages: { 'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com' }) },
  })
  assert.equal(await w.reader.account('claude'), 'alex•••@example.com')
  // Значения сессии в ответе нет; незнакомый сервис и сервис без входа — без почты.
  assert.equal(String(await w.reader.account('claude')).includes(SESSION_KEY), false)
  assert.equal(await w.reader.account('gmail'), null)
  assert.equal(await w.reader.account('chatgpt'), null)
})

test('ChatGPT: «вошёл / не вошёл» помним минуту, а саму сессию каждый раз читаем заново', async () => {
  const w = world({ pages: { 'https://chatgpt.com/api/auth/session': CHATGPT_PAGE } })
  const sessionCalls = () => w.calls.fetch.filter((c) => c.url === 'https://chatgpt.com/api/auth/session').length
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  assert.deepEqual(await w.reader.status('chatgpt', { account: false }), { signedIn: true, account: null, plan: null })
  assert.equal(sessionCalls(), 1)
  // Нажатие — всегда свежая страница сессии: то, что помним, — только «да / нет» и почта под маской.
  assert.deepEqual(await w.reader.session('chatgpt'), { ok: true, value: CHATGPT_PAGE })
  assert.deepEqual(await w.reader.session('chatgpt'), { ok: true, value: CHATGPT_PAGE })
  assert.equal(sessionCalls(), 3)
  // Вышли: фон зовёт `forget` по перемене cookie — следующий вопрос идёт к сервису.
  w.pages['https://chatgpt.com/api/auth/session'] = '{}'
  w.reader.forget('chatgpt')
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: false, account: null, plan: null })
  assert.equal(sessionCalls(), 4)
  // Срок памяти вышел — тоже спрашиваем заново.
  w.pages['https://chatgpt.com/api/auth/session'] = CHATGPT_PAGE
  w.clock.t += ACCOUNT_TTL_MS + 1
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  assert.equal(sessionCalls(), 5)
})

test('ChatGPT: нажатие, на котором оказалось «не вошли», поправляет и то, что помнили', async () => {
  const w = world({ pages: { 'https://chatgpt.com/api/auth/session': CHATGPT_PAGE } })
  assert.equal((await w.reader.status('chatgpt')).signedIn, true)
  w.pages['https://chatgpt.com/api/auth/session'] = '{}'
  assert.deepEqual(await w.reader.session('chatgpt'), { ok: false, code: 'signed_out' })
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: false, account: null, plan: null })
})

test('«не знаем» не запоминаем: сервис ожил — следующий вопрос это увидит', async () => {
  const w = world({ pages: {} })
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: null, account: null, plan: null })
  w.pages['https://chatgpt.com/api/auth/session'] = CHATGPT_PAGE
  assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: true, account: 'alex•••@example.com', plan: null })
})

test('два окна подряд не шлют два запроса за одной почтой', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY },
    pages: { 'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com' }) },
  })
  const both = await Promise.all([w.reader.status('claude'), w.reader.status('claude')])
  assert.deepEqual(both, [
    { signedIn: true, account: 'alex•••@example.com', plan: null },
    { signedIn: true, account: 'alex•••@example.com', plan: null },
  ])
  assert.equal(w.calls.fetch.length, 1)
})

// ── Тариф аккаунта: названием самого сервиса и только по тому, что замерено ──

/** Ответ `claude.ai/api/account` — по форме настоящих ответов сервиса (почта и организация с тарифом). */
const claudeAccount = (capabilities, tier, extra = {}) =>
  JSON.stringify({ email_address: 'alexander@example.com', memberships: [{ organization: { capabilities, rate_limit_tier: tier, billing_type: 'stripe_subscription', ...extra }, role: 'admin' }] })
/** Ответ `grok.com/rest/plan/profile` — по форме замера 10.11.2026: код тарифа и прежнее имя для показа рядом. */
const grokProfile = (plan, display = 'SuperGrok') => JSON.stringify({ profile: { dominantPlan: plan, plans: [plan], surfaceNames: { SURFACE_DISPLAY: display, SURFACE_KAFKA: 'SUBSCRIPTION_TIER_GROK_PRO' }, capabilityAvailability: { 'subscription.paid': true } } })

test('тариф Claude — из того же ответа, что почта: второго запроса нет', async () => {
  const cases = [
    [['chat', 'claude_max'], 'default_claude_max_20x', 'Ultra'],
    [['chat', 'claude_max'], 'default_claude_max_5x', 'Max'],
    [['chat', 'claude_pro'], 'default_claude_ai', 'Pro'],
    [['chat'], 'default_claude_ai', 'Free'],
    // Max, а уровень не понять (тир незнакомый) и рабочее пространство — «не знаем»: чипа нет, тариф не выдумываем.
    [['chat', 'claude_max'], 'default_claude_max_50x', null],
    [['chat', 'raven'], 'default_raven', null],
  ]
  for (const [capabilities, tier, plan] of cases) {
    const w = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY }, pages: { 'https://claude.ai/api/account': claudeAccount(capabilities, tier) } })
    assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: 'alex•••@example.com', plan }, String(plan))
    assert.deepEqual(w.calls.fetch.map((c) => c.url), ['https://claude.ai/api/account'])
  }
})

test('тариф Claude: организация API рядом не мешает, а непонятая организация с чатом — «не знаем»', () => {
  const body = (...orgs) => ({ memberships: orgs.map((organization) => ({ organization })) })
  const max = { capabilities: ['chat', 'claude_max'], rate_limit_tier: 'default_claude_max_5x' }
  const free = { capabilities: ['chat'], rate_limit_tier: 'default_claude_ai' }
  const api = { capabilities: ['api'], rate_limit_tier: 'auto_api_evaluation', billing_type: 'prepaid' }
  const team = { capabilities: ['chat', 'raven'], raven_type: 'team' }
  assert.equal(S.planOf('claude', body(api, max)), 'Max')
  assert.equal(S.planOf('claude', body(free, max)), 'Max')
  // Личный бесплатный и рабочее пространство: «Free» было бы неправдой — человек может работать в пространстве.
  assert.equal(S.planOf('claude', body(free, team)), null)
  assert.equal(S.planOf('claude', body(api)), null)
  assert.equal(S.planOf('claude', body()), null)
  assert.equal(S.planOf('claude', { email_address: 'a@example.com' }), null)
  assert.equal(S.planOf('claude', null), null)
})

test('тариф ChatGPT — из страницы сессии, кодом сервиса; незнакомый код — «не знаем»', async () => {
  const page = (planType) => JSON.stringify({ user: { email: 'alexander@example.com' }, account: { id: 'acc-1', planType }, accessToken: 'eyJ.x.y' })
  for (const [code, plan] of [['free', 'Free'], ['go', 'Go'], ['plus', 'Plus'], ['prolite', 'Pro Lite'], ['pro', 'Pro'], ['promax', 'Pro Max'], ['team', 'Team'], ['PLUS', 'Plus'], ['ultra-new', null], [7, null]]) {
    const w = world({ pages: { 'https://chatgpt.com/api/auth/session': page(code) } })
    assert.deepEqual(await w.reader.status('chatgpt'), { signedIn: true, account: 'alex•••@example.com', plan }, String(code))
    // Одна страница на всё: и «вошёл», и почта, и тариф.
    assert.equal(w.calls.fetch.length, 1)
  }
})

test('тариф Grok — именем со страницы тарифов (Plus, Premium, Super, Ultra), а не прежним «SuperGrok» из ответа', async () => {
  // Коды — из реестра тарифов Grok, имена — с grok.com/plans (сверено 10.11.2026): «SuperGrok» из ответа сервиса на
  // странице тарифов не значится, человек такого тарифа не узнает.
  const cases = [
    ['free', 'Free'],
    ['supergrok.lite', 'Plus'],
    ['supergrok', 'Premium'],
    ['supergrok.plus', 'Super'],
    ['supergrok.heavy', 'Ultra'],
    ['x.basic', 'X Basic'],
    ['x.premium.standard', 'X Premium'],
    ['x.premium', 'X Premium+'],
    // Незнакомый код, не строка, имя свойства объекта — «не знаем»: прежнее имя из ответа за тариф не выдаём.
    ['supergrok.mega', null],
    ['', null],
    [7, null],
    ['constructor', null],
    ['__proto__', null],
  ]
  for (const [code, plan] of cases) {
    const w = world({
      jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def' },
      pages: { 'https://grok.com/api/auth/session': GROK_PAGE, 'https://grok.com/rest/plan/profile': grokProfile(code) },
    })
    assert.deepEqual(await w.reader.status('grok'), { signedIn: true, account: 'alex•••@example.com', plan }, JSON.stringify(code))
  }
  // Страница тарифа не ответила — почта остаётся; страница сессии не ответила — остаётся тариф.
  const noPlan = world({ jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def' }, pages: { 'https://grok.com/api/auth/session': GROK_PAGE } })
  assert.deepEqual(await noPlan.reader.status('grok'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  const noMail = world({ jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def' }, pages: { 'https://grok.com/rest/plan/profile': grokProfile('supergrok') } })
  assert.deepEqual(await noMail.reader.status('grok'), { signedIn: true, account: null, plan: 'Premium' })
})

test('тариф помним вместе с почтой: быстрый взгляд отдаёт его без сети; странице заказа он не идёт', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY },
    pages: { 'https://claude.ai/api/account': claudeAccount(['chat', 'claude_max'], 'default_claude_max_5x') },
  })
  // Странице заказа — только «вошли / не вошли»: ни почты, ни тарифа, и запроса за ними нет.
  assert.deepEqual(await w.reader.status('claude', { account: false }), { signedIn: true, account: null, plan: null })
  assert.equal(w.calls.fetch.length, 0)
  assert.deepEqual(await w.reader.peek('claude'), { signedIn: true, account: null, plan: null, final: false })
  assert.deepEqual(await w.reader.status('claude'), { signedIn: true, account: 'alex•••@example.com', plan: 'Max' })
  assert.deepEqual(await w.reader.peek('claude'), { signedIn: true, account: 'alex•••@example.com', plan: 'Max', final: true })
  assert.deepEqual(await w.reader.status('claude', { account: false }), { signedIn: true, account: null, plan: null })
  // Вслед за сессией странице называем почту — и только её: строкой, без тарифа.
  assert.equal(await w.reader.account('claude'), 'alex•••@example.com')
  assert.equal(w.calls.fetch.length, 1)
  // Вышли — тарифа и почты прежнего аккаунта во взгляде нет.
  delete w.jar['https://claude.ai|sessionKey']
  assert.deepEqual(await w.reader.peek('claude'), { signedIn: false, account: null, plan: null, final: true })
})

test('название тарифа — короткая подпись, а не данные', () => {
  for (const good of ['Free', 'Pro Lite', 'X Premium+', 'SuperGrok Heavy', 'Max', 'Плюс']) assert.equal(S.planLabel(good), good)
  assert.equal(S.planLabel('  Plus  '), 'Plus')
  for (const bad of ['', ' ', '<b>Plus</b>', 'Plus\nPro', 'x'.repeat(25), '+Plus', null, undefined, 5, {}]) assert.equal(S.planLabel(bad), null, JSON.stringify(bad))
  // Читалка тарифа упала на странной форме ответа — тарифа нет, окно не падает.
  assert.equal(S.planOf('grok', { profile: 'строка' }), null)
  assert.equal(S.planOf('grok', { dominantPlan: 'supergrok.heavy' }), 'Ultra')
  assert.equal(S.planOf('chatgpt', { account: null }), null)
  assert.equal(S.planOf('gmail', { account: { planType: 'plus' } }), null)
})

test('разогрев: у ChatGPT страница сессии читается заранее, но сессия не остаётся — по нажатию читаем заново', async () => {
  const w = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY }, pages: { 'https://chatgpt.com/api/auth/session': CHATGPT_PAGE } })
  assert.equal(await w.reader.warm('chatgpt'), undefined)
  assert.equal(w.calls.fetch.length, 1)
  // Нажатие после разогрева — свежая страница сессии, а не запомненная.
  assert.deepEqual(await w.reader.session('chatgpt'), { ok: true, value: CHATGPT_PAGE })
  assert.equal(w.calls.fetch.length, 2)
  // У cookie греть нечего: ни запроса, ни чтения cookie.
  const before = w.calls.cookies.length
  assert.equal(await w.reader.warm('claude'), undefined)
  assert.equal(await w.reader.warm('gmail'), undefined)
  assert.equal(w.calls.fetch.length, 2)
  assert.equal(w.calls.cookies.length, before)
})

// ── Gemini: сессия — весь набор cookie google.com, почта — со страницы Gemini (запасная — профиль Google) ──

const FAR = 2_000_000_000
/**
 * Набор входа Google как он лежит у человека. ⚠️ SID, HSID и APISID — БЕЗ пометки Secure (так их ставит Google): браузер
 * отдаёт такие cookie расширению только при доступе по `http://*.google.com/*` (`_harness.visibleCookies`). Ставить им
 * `secure: true` нельзя — тесты перестанут сторожить манифест.
 */
const GOOGLE_LOGIN_COOKIES = [
  { name: 'SID', value: 'SID-value', domain: '.google.com', path: '/', secure: false, httpOnly: false, session: false, expirationDate: FAR },
  { name: 'HSID', value: 'HSID-value', domain: '.google.com', path: '/', secure: false, httpOnly: true, session: false, expirationDate: FAR },
  { name: 'APISID', value: 'APISID-value', domain: '.google.com', path: '/', secure: false, httpOnly: false, session: false, expirationDate: FAR },
  { name: 'SSID', value: 'SSID-value', domain: '.google.com', path: '/', secure: true, httpOnly: true, session: false, expirationDate: FAR },
  { name: 'SAPISID', value: 'SAPISID-value', domain: '.google.com', path: '/', secure: true, httpOnly: false, session: false, expirationDate: FAR, sameSite: 'no_restriction' },
  { name: '__Secure-1PSID', value: '1PSID-value', domain: '.google.com', path: '/', secure: true, httpOnly: true, session: false, expirationDate: FAR, sameSite: 'no_restriction' },
  { name: '__Secure-3PSID', value: '3PSID-value', domain: '.google.com', path: '/', secure: true, httpOnly: true, session: false, expirationDate: FAR, sameSite: 'lax' },
  // Сессионная cookie (без срока) — в пакет идёт с `expires: -1`.
  { name: 'NID', value: 'NID-value', domain: '.google.com', path: '/', secure: true, httpOnly: true, session: true, sameSite: 'strict' },
  // Cookie поддомена — тоже в пакете.
  { name: 'LSID', value: 'LSID-value', domain: 'accounts.google.com', path: '/', secure: true, httpOnly: true, session: false, expirationDate: FAR },
]
const LOGIN_NAMES = ['SID', 'HSID', 'APISID']
/** Почту первой берём со страницы САМОГО Gemini; профиль Google — запасной (на живом аккаунте он отвечал 429, 18.12.2026). */
const GEMINI_PAGE_URL = 'https://gemini.google.com/app'
const MYACCOUNT_URL = 'https://myaccount.google.com/?authuser=0'
const GOOGLE_HTML_OK = `<html><script>window.WIZ_global_data = {"oPEP7c":"alexander@example.com","dhtmlc":"true"};</script></html>`
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0)

/**
 * Что проверяет приём заказа в выгрузке Google (формат `google-cookie-export/v1`): вид, почта, число и вид cookie,
 * вход — все три cookie на `.google.com` по пути `/`. Возвращает список нарушений — пустой, если выгрузку примут.
 */
function intakeProblems(payload) {
  const out = []
  if (!payload || payload.format !== 'google-cookie-export/v1') out.push('format')
  if (!payload || payload.source !== 'google-cookie-exporter') out.push('source')
  if (!payload || !S.validEmail(payload.email)) out.push('email')
  if (!payload || typeof payload.exported_at !== 'string' || Number.isNaN(Date.parse(payload.exported_at))) out.push('exported_at')
  if (!payload || typeof payload.exporter_version !== 'string' || !payload.exporter_version) out.push('exporter_version')
  const cookies = payload && Array.isArray(payload.cookies) ? payload.cookies : []
  if (cookies.length < 1 || cookies.length > 1000) out.push('count')
  for (const c of cookies) {
    const host = String(c.domain || '').replace(/^\./, '').toLowerCase()
    const ok =
      typeof c.name === 'string' && typeof c.value === 'string' && (host === 'google.com' || host.endsWith('.google.com')) &&
      typeof c.path === 'string' && typeof c.secure === 'boolean' && typeof c.httpOnly === 'boolean' && typeof c.session === 'boolean' &&
      Number.isFinite(c.expires)
    if (!ok) out.push(`cookie:${c && c.name}`)
  }
  const have = new Set(cookies.filter((c) => c.domain === '.google.com' && c.path === '/' && c.value).map((c) => c.name))
  for (const name of LOGIN_NAMES) if (!have.has(name)) out.push(`login:${name}`)
  return out
}

test('Gemini: пакет — как его принимает заказ (google-cookie-export/v1): все поля, срок выгрузки, версия расширения', async () => {
  const jar = { google: [...GOOGLE_LOGIN_COOKIES, { name: 'OLD', value: 'old', domain: '.google.com', path: '/', secure: true, httpOnly: false, session: false, expirationDate: 1_700_000_000 }] }
  const w = world({ jar, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK }, clock: { t: NOW }, version: '1.2.0' })
  // Быстрый взгляд и состояние — без единого запроса в сеть.
  assert.equal((await w.reader.peek('gemini')).signedIn, true)
  assert.equal(w.calls.fetch.length, 0)
  const found = await w.reader.session('gemini')
  assert.equal(found.ok, true)
  const payload = JSON.parse(found.value)
  assert.deepEqual(intakeProblems(payload), [])
  assert.equal(payload.format, 'google-cookie-export/v1')
  assert.equal(payload.source, 'google-cookie-exporter')
  assert.equal(payload.email, 'alexander@example.com')
  assert.equal(payload.exported_at, '2026-12-15T12:00:00.000Z')
  assert.equal(payload.exporter_version, '1.2.0')
  // Просроченная cookie в пакет не идёт, остальные — все, включая поддомен.
  assert.deepEqual(payload.cookies.map((c) => c.name).sort(), GOOGLE_LOGIN_COOKIES.map((c) => c.name).sort())
  // Строго свои поля, как в выгрузке: ни `hostOnly`, ни `storeId`, ни `expirationDate` браузера.
  for (const c of payload.cookies) {
    assert.deepEqual(Object.keys(c).filter((k) => !['sameSite'].includes(k)).sort(), ['domain', 'expires', 'httpOnly', 'name', 'path', 'secure', 'session', 'value'])
  }
  const by = Object.fromEntries(payload.cookies.map((c) => [c.name, c]))
  // Без Secure и с ним — как лежат в браузере: пакет их различает.
  assert.equal(by.SID.secure, false)
  assert.equal(by.SSID.secure, true)
  assert.equal(by.HSID.httpOnly, true)
  // Сессионная — `expires: -1`, с `sameSite` в виде выгрузки (None / Lax / Strict), без — поля нет.
  assert.deepEqual([by.NID.session, by.NID.expires, by.NID.sameSite], [true, -1, 'Strict'])
  assert.equal(by.SAPISID.sameSite, 'None')
  assert.equal(by.__Secure_3PSID, undefined)
  assert.equal(by['__Secure-3PSID'].sameSite, 'Lax')
  assert.equal('sameSite' in by.SID, false)
  assert.deepEqual([by.SID.session, by.SID.expires], [false, FAR])
  // Порядок — по домену, пути и имени: так их ждёт приём заказа.
  const keys = payload.cookies.map((c) => `${c.domain}\n${c.path}\n${c.name}`)
  assert.deepEqual(keys, [...keys].sort((a, b) => a.localeCompare(b)))
  // К Google идёт ОДИН запрос — за почтой, на страницу самого Gemini (не на профиль: тот на живом аккаунте отвечал 429,
  // 18.12.2026), по https и с оборванной по таймеру защитой; `credentials: include`, иначе страница отдала бы «вошли без аккаунта».
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL])
  assert.equal(w.calls.fetch[0].init.credentials, 'include')
  assert.ok(w.calls.fetch[0].init.signal, 'у запроса за почтой есть таймер: без него он мог бы висеть вечно')
})

for (const target of ['chrome', 'firefox']) {
  test(`Gemini (${target}): вход видно только при ОБОИХ адресах Google в манифесте — cookie без Secure браузер отдаёт лишь по http://`, async () => {
    const manifest = manifestOf(target)
    const whole = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, manifest })
    assert.equal((await whole.reader.peek('gemini')).signedIn, true, 'настоящий манифест: SID, HSID, APISID видны')
    // Тот же набор при манифесте без `http://…`: SID, HSID, APISID браузер не отдаёт — «не вошли». Так выглядела бы ошибка:
    // человек вошёл в Google, а расширение говорит «Войти», и заказ отвергает пакет без входа.
    const withoutHttp = { ...manifest, host_permissions: manifest.host_permissions.filter((h) => !h.startsWith('http://')) }
    assert.notDeepEqual(withoutHttp.host_permissions, manifest.host_permissions, 'в манифесте есть http://-адрес Google')
    const broken = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, manifest: withoutHttp, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK } })
    assert.equal((await broken.reader.peek('gemini')).signedIn, false)
    assert.deepEqual(await broken.reader.session('gemini'), { ok: false, code: 'signed_out' })
    // И в обратную сторону: нет `https://…` — не видны cookie с Secure (SSID, SAPISID, __Secure-…), пакет вышел бы неполным.
    const withoutHttps = { ...manifest, host_permissions: manifest.host_permissions.filter((h) => !h.startsWith('https://*.google.com')) }
    const partial = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, manifest: withoutHttps, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK } })
    const names = JSON.parse((await partial.reader.session('gemini')).value).cookies.map((c) => c.name)
    assert.ok(names.includes('SID') && !names.includes('SSID') && !names.includes('__Secure-1PSID'), names.join())
  })
}

/**
 * Настоящий ответ `cookies.getAll({ domain: 'google.com' })` Chrome 147 (cookie выдуманные, браузер — настоящий):
 * `tests/fixtures/chrome-getall-google.json`. Тестовый мир выше собран по нашим догадкам о форме ответа — этот снимок
 * держит его честным: `sameSite` приходит словами `unspecified` / `no_restriction` / `lax` / `strict`, у cookie
 * поддомена `hostOnly: true` и домен без точки, у сессионной нет `expirationDate`, у каждой есть `storeId`.
 */
test('Gemini: настоящий ответ Chrome (снимок getAll) → пакет, который примет заказ', async () => {
  const real = JSON.parse(readFileSync(new URL('./fixtures/chrome-getall-google.json', import.meta.url), 'utf8'))
  assert.ok(real.length >= 10)
  // Снимок и вправду из браузера, а не наша выдумка: у каждой cookie есть то, чего мы сами не пишем.
  assert.ok(real.every((c) => typeof c.storeId === 'string' && typeof c.hostOnly === 'boolean'))
  assert.ok(real.some((c) => c.sameSite === 'unspecified') && real.some((c) => c.sameSite === 'no_restriction'))
  assert.ok(real.some((c) => c.session === true && !('expirationDate' in c)))
  const w = world({ jar: { google: real }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK }, clock: { t: 1_700_000_000_000 }, version: '1.2.0' })
  assert.equal((await w.reader.peek('gemini')).signedIn, true)
  const found = await w.reader.session('gemini')
  assert.equal(found.ok, true)
  const payload = JSON.parse(found.value)
  assert.deepEqual(intakeProblems(payload), [])
  // Все cookie снимка — в пакете, ни одной лишней.
  assert.deepEqual(payload.cookies.map((c) => c.name).sort(), real.map((c) => c.name).sort())
  const by = Object.fromEntries(payload.cookies.map((c) => [c.name, c]))
  // `unspecified` — без поля; остальное — словами выгрузки.
  assert.equal('sameSite' in by.SID, false)
  assert.equal(by['__Secure-3PSID'].sameSite, 'None')
  assert.equal(by['1P_JAR'].sameSite, 'Lax')
  assert.equal(by.COMPASS.sameSite, 'Strict')
  // Сессионная — без срока, остальные — со сроком браузера.
  assert.equal(by.NID.session, true)
  assert.equal(by.NID.expires, -1)
  assert.equal(by.SID.expires, real.find((c) => c.name === 'SID').expirationDate)
  // Домен — как у браузера: `.google.com` с точкой у общих cookie, без точки у cookie одного поддомена.
  assert.equal(by.SID.domain, '.google.com')
  assert.equal(by['__Host-GAPS'].domain, 'accounts.google.com')
})

test('Gemini: «вошли» — только если на `.google.com` по пути `/` есть ВСЕ три: SID, HSID, APISID, с непустым значением', async () => {
  const withoutOne = (name) => GOOGLE_LOGIN_COOKIES.filter((c) => c.name !== name)
  for (const name of LOGIN_NAMES) {
    const w = world({ jar: { google: withoutOne(name) }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK } })
    assert.deepEqual(await w.reader.peek('gemini'), { signedIn: false, account: null, plan: null, final: true }, `без ${name}`)
    assert.deepEqual(await w.reader.session('gemini'), { ok: false, code: 'signed_out' }, `без ${name}`)
    assert.equal(w.calls.fetch.length, 0, `без ${name} за почтой не ходим`)
  }
  // Имя на месте, но не то, что приём засчитает: другой хост, другой путь, пустое значение.
  const spoil = (change) => GOOGLE_LOGIN_COOKIES.map((c) => (c.name === 'HSID' ? { ...c, ...change } : c))
  for (const change of [{ domain: 'google.com' }, { domain: 'accounts.google.com' }, { path: '/accounts' }, { value: '' }]) {
    const w = world({ jar: { google: spoil(change) } })
    assert.equal((await w.reader.peek('gemini')).signedIn, false, JSON.stringify(change))
  }
  // Один лишь `__Secure-1PSID` (раньше хватало любого из трёх «входных» имён) входом не считается.
  const only = world({ jar: { google: GOOGLE_LOGIN_COOKIES.filter((c) => c.name === '__Secure-1PSID' || c.name === 'SID') } })
  assert.equal((await only.reader.peek('gemini')).signedIn, false)
})

test('Gemini: без cookie входа Google — «не вошли»; есть вход, но почты узнать нельзя — «не знаем, не отдаём»', async () => {
  // Нет cookie входа — сервис точно вылогинен.
  const noLogin = world({ jar: { google: [{ name: 'NID', value: 'x', domain: '.google.com', path: '/', secure: true, session: true }] } })
  assert.deepEqual(await noLogin.reader.peek('gemini'), { signedIn: false, account: null, plan: null, final: true })
  assert.deepEqual(await noLogin.reader.session('gemini'), { ok: false, code: 'signed_out' })
  // Есть вход, а на странице двух почт в одном HTML (на обеих страницах): `oPEP7c` не выбирается однозначно.
  const two = `<html><script>var a = {"oPEP7c":"one@example.com"}; var b = {"oPEP7c":"two@example.com"};</script></html>`
  const twoAccounts = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: two, [MYACCOUNT_URL]: two } })
  assert.deepEqual(await twoAccounts.reader.session('gemini'), { ok: false, code: 'unavailable' })
  // Страница почты не ответила — сессию не отдаём: в пакете почта обязательна.
  const noMail = world({ jar: { google: GOOGLE_LOGIN_COOKIES } })
  assert.deepEqual(await noMail.reader.session('gemini'), { ok: false, code: 'unavailable' })
  // Сайт ответил ошибкой (не вход) — «не знаем», а не «вышли»: в окне остаётся «Передать», пусть и с «попробуйте ещё раз».
  const broken = world({
    jar: { google: GOOGLE_LOGIN_COOKIES },
    pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK, [MYACCOUNT_URL]: GOOGLE_HTML_OK },
    failing: { [GEMINI_PAGE_URL]: 503, [MYACCOUNT_URL]: 503 },
  })
  assert.deepEqual(await broken.reader.session('gemini'), { ok: false, code: 'unavailable' })
  assert.equal((await broken.reader.peek('gemini')).signedIn, true)
})

test('Gemini: Google увёл со страницы аккаунта на вход (cookie лежат, вход не действует) — «не вошли», пока человек не войдёт заново', async () => {
  const LOGIN_PAGE = 'https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fgemini.google.com%2Fapp'
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: '<html>войдите</html>' }, redirects: { [GEMINI_PAGE_URL]: LOGIN_PAGE } })
  assert.equal((await w.reader.peek('gemini')).signedIn, true, 'по cookie ещё «вошёл»')
  assert.deepEqual(await w.reader.session('gemini'), { ok: false, code: 'signed_out' })
  // Окно после отказа спрашивает заново — и видит «не вошли» (кнопка «Войти»), а не «Передать» по кругу.
  assert.deepEqual(await w.reader.peek('gemini'), { signedIn: false, account: null, plan: null, final: true })
  assert.deepEqual(await w.reader.status('gemini'), { signedIn: false, account: null, plan: null })
  // Вошёл заново — фон зовёт `forget` по перемене cookie входа: снова решают cookie.
  w.reader.forget('gemini')
  assert.equal((await w.reader.peek('gemini')).signedIn, true)
  // Тот же уход на вход при чтении почты для окна (`status`): не «вошли без почты», а «не вошли».
  const second = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: '<html>войдите</html>' }, redirects: { [GEMINI_PAGE_URL]: LOGIN_PAGE } })
  assert.deepEqual(await second.reader.status('gemini'), { signedIn: false, account: null, plan: null })
  // Пройдёт минута — спрашиваем cookie заново (запомненное «не вошли» не вечное).
  second.clock.t += ACCOUNT_TTL_MS + 1
  assert.equal((await second.reader.peek('gemini')).signedIn, true)
})

test('Gemini: страница аккаунта не отвечает дольше срока — «не получилось», а не вечное «Читаем…»', async () => {
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, hang: [GEMINI_PAGE_URL, MYACCOUNT_URL], pageTimeoutMs: 20 })
  const started = Date.now()
  assert.deepEqual(await w.reader.session('gemini'), { ok: false, code: 'unavailable' })
  assert.ok(Date.now() - started < 2000, 'запрос оборван по таймеру')
  assert.equal((await w.reader.peek('gemini')).signedIn, true, 'зависшая страница — не «вышли»')
})

// ── Почта Gemini: страница Gemini — основной адрес, профиль Google — запасной ──
// Живой прогон 18.12.2026 (Chrome 159, настоящий аккаунт Google): на запрос расширения профиль отвечал 429, а страница
// Gemini — 200 с одной почтой в `oPEP7c`. Первая сборка (1.4.0) брала почту ТОЛЬКО с профиля, тесты же подставляли профилю
// «200 с почтой» — и зелёными сторожили то, чего в жизни нет.

/** Gemini открылась, а выбранного адреса в ней нет (например, Gemini недоступен в стране человека). */
const GEMINI_NO_EMAIL = `<html><script>window.WIZ_global_data = {"dhtmlc":"true"};</script></html>`
const MYACCOUNT_OK = `<html><script>window.WIZ_global_data = {"oPEP7c":"from.profile@example.com"};</script></html>`
const SIGN_IN = 'https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fgemini.google.com%2Fapp'

test('Gemini: профиль Google отвечает 429, а страница Gemini — 200: сессия читается одним запросом (случай 18.12.2026)', async () => {
  const w = world({
    jar: { google: GOOGLE_LOGIN_COOKIES },
    pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK, [MYACCOUNT_URL]: GOOGLE_HTML_OK },
    failing: { [MYACCOUNT_URL]: 429 },
  })
  const found = await w.reader.session('gemini')
  assert.equal(found.ok, true)
  assert.equal(JSON.parse(found.value).email, 'alexander@example.com')
  // Страница, с которой настоящий Chrome получил 429, не спрошена вовсе — ни первой, ни следом.
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL])
})

test('Gemini: страница Gemini не ответила (ошибка сайта, 429, тишина) — почта из профиля; порядок — сначала Gemini, потом профиль', async () => {
  const breaks = [{ failing: { [GEMINI_PAGE_URL]: 503 } }, { failing: { [GEMINI_PAGE_URL]: 429 } }, { hang: [GEMINI_PAGE_URL], pageTimeoutMs: 20 }]
  for (const broke of breaks) {
    const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK, [MYACCOUNT_URL]: MYACCOUNT_OK }, ...broke })
    const found = await w.reader.session('gemini')
    assert.equal(found.ok, true, JSON.stringify(broke))
    assert.equal(JSON.parse(found.value).email, 'from.profile@example.com')
    assert.deepEqual(w.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL, MYACCOUNT_URL])
  }
})

test('Gemini: страница Gemini открылась, а почты на ней нет — почта из профиля', async () => {
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GEMINI_NO_EMAIL, [MYACCOUNT_URL]: MYACCOUNT_OK } })
  const found = await w.reader.session('gemini')
  assert.equal(found.ok, true)
  assert.equal(JSON.parse(found.value).email, 'from.profile@example.com')
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL, MYACCOUNT_URL])
})

test('Gemini: почты нет ни на одной странице — «не получилось», каждая спрошена один раз, по кругу не ходим', async () => {
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GEMINI_NO_EMAIL, [MYACCOUNT_URL]: GEMINI_NO_EMAIL } })
  assert.deepEqual(await w.reader.session('gemini'), { ok: false, code: 'unavailable' })
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL, MYACCOUNT_URL])
  // Окно читает почту тем же порядком и тоже один раз на адрес.
  const popup = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GEMINI_NO_EMAIL, [MYACCOUNT_URL]: GEMINI_NO_EMAIL } })
  assert.deepEqual(await popup.reader.status('gemini'), { signedIn: true, account: null, plan: null })
  assert.deepEqual(popup.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL, MYACCOUNT_URL])
})

test('Gemini: Google увёл на вход со страницы Gemini — «не вошли» сразу, профиль не спрашиваем; со страницы профиля (у Gemini почты нет) — тоже «не вошли»', async () => {
  const first = world({
    jar: { google: GOOGLE_LOGIN_COOKIES },
    pages: { [GEMINI_PAGE_URL]: '<html>войдите</html>', [MYACCOUNT_URL]: MYACCOUNT_OK },
    redirects: { [GEMINI_PAGE_URL]: SIGN_IN },
  })
  assert.deepEqual(await first.reader.session('gemini'), { ok: false, code: 'signed_out' })
  assert.deepEqual(first.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL])
  const second = world({
    jar: { google: GOOGLE_LOGIN_COOKIES },
    pages: { [GEMINI_PAGE_URL]: GEMINI_NO_EMAIL, [MYACCOUNT_URL]: '<html>войдите</html>' },
    redirects: { [MYACCOUNT_URL]: SIGN_IN },
  })
  assert.deepEqual(await second.reader.session('gemini'), { ok: false, code: 'signed_out' })
  assert.deepEqual(second.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL, MYACCOUNT_URL])
})

test('Gemini: после сессии маска почты остаётся в памяти — страница заказа и окно не ходят за ней второй раз', async () => {
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK } })
  assert.equal((await w.reader.session('gemini')).ok, true)
  assert.equal(w.calls.fetch.length, 1)
  // Следом — то, что делает скрипт страницы после сессии («чья почта»), и то, что покажет окно.
  assert.equal(await w.reader.account('gemini'), 'alex•••@example.com')
  assert.deepEqual(await w.reader.status('gemini'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  assert.equal(w.calls.fetch.length, 1, 'вторая страница Google за то же нажатие — лишний запрос, а лишние запросы кончались 429')
  // Минута прошла — помним уже не маску, и окно спрашивает заново (один раз).
  w.clock.t += ACCOUNT_TTL_MS + 1
  assert.deepEqual(await w.reader.status('gemini'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  assert.equal(w.calls.fetch.length, 2)
})

test('Gemini: разогрев (наведение на кнопку) к Google не ходит — почта читается один раз, по нажатию', async () => {
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK } })
  assert.equal(await w.reader.warm('gemini'), undefined)
  assert.equal(w.calls.fetch.length, 0, 'наведение — не повод для запроса к Google: лишние запросы кончались ответом 429')
  const first = await w.reader.session('gemini')
  assert.equal(first.ok, true)
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [GEMINI_PAGE_URL])
})

test('Gemini: окну почта идёт под маской, а полный адрес — только в самой сессии', async () => {
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK } })
  assert.deepEqual(await w.reader.status('gemini'), { signedIn: true, account: 'alex•••@example.com', plan: null })
  // Полная почта из окна наружу не идёт.
  assert.equal(await w.reader.account('gemini'), 'alex•••@example.com')
  const session = await w.reader.session('gemini')
  const payload = JSON.parse(session.value)
  assert.equal(payload.email, 'alexander@example.com')
})

test('запросы уходят только на сайты сервисов', async () => {
  const w = world({
    jar: { 'https://claude.ai|sessionKey': SESSION_KEY, 'https://grok.com|sso': 'eyJ.a.b', google: GOOGLE_LOGIN_COOKIES },
    pages: {
      'https://claude.ai/api/account': JSON.stringify({ email_address: 'alexander@example.com' }),
      'https://chatgpt.com/api/auth/session': CHATGPT_PAGE,
      [GEMINI_PAGE_URL]: GOOGLE_HTML_OK,
    },
  })
  for (const id of ['claude', 'chatgpt', 'grok', 'gemini']) {
    await w.reader.status(id)
    await w.reader.session(id)
  }
  const hosts = new Set(w.calls.fetch.map((c) => new URL(c.url).hostname))
  // Профиль Google — запасной адрес: пока страница Gemini отвечает, к нему не ходим.
  assert.deepEqual([...hosts].sort(), ['chatgpt.com', 'claude.ai', 'gemini.google.com', 'grok.com'])
})

// ⚠️⚠️ Кто копируется в буфер (`copy: false` в таблице): только у Gemini «Скопировать» нет. Остальным она как была;
// неизвестное имя и служебные имена объекта — нет (`canCopy` не доверяет ключу, которого в таблице нет).
// Тест краснеет, если у Gemini снова нет `copy: false` или `canCopy` читает `SERVICES[service]` без проверки собственного
// свойства (красный на `__proto__`).
test('таблица сервисов: «Скопировать» есть у всех, кроме Gemini; чужим именам — нет', () => {
  for (const id of ['claude', 'chatgpt', 'grok', 'higgsfield']) assert.equal(S.canCopy(id), true, id)
  assert.equal(S.canCopy('gemini'), false)
  // Gemini — в таблице и в списке окна: нет не «такого сервиса», а именно копирования.
  assert.ok(S.SERVICES.gemini && S.ORDER.includes('gemini'))
  for (const name of ['nope', '', '__proto__', 'constructor', 'toString', undefined, null, 7]) assert.equal(S.canCopy(name), false, String(name))
})

// ───── Сведения о браузере (только Claude, только по просьбе страницы) ─────

const DEVICE = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'
const ACTIVITY = 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'
const ORG = '9f965939-ae1e-4888-bbfc-4971886c3a73'
const AJS = 'claudeai.v1.d4ee28b2-933f-41a4-90cd-26f1339d2f5d'
const HINT = 'sk-ant-rh-aHR0cHM9c2Vzc2lvbi1oaW50_-'
const CLAUDE_JAR = {
  'https://claude.ai|sessionKey': SESSION_KEY,
  'https://claude.ai|anthropic-device-id': DEVICE,
  'https://claude.ai|activitySessionId': ACTIVITY,
  'https://claude.ai|routingHint': HINT,
  'https://claude.ai|lastActiveOrg': ORG,
  'https://claude.ai|sessionKeyLC': '1791479568123',
  'https://claude.ai|sessionKeyV3LC': '1791479568123',
  'https://claude.ai|ajs_anonymous_id': AJS,
}
const HIGH = {
  architecture: 'x86',
  bitness: '64',
  model: '',
  platformVersion: '10.0.0',
  uaFullVersion: '152.0.7977.54',
  fullVersionList: [
    { brand: 'Chromium', version: '152.0.7977.54' },
    { brand: 'Not?A_Brand', version: '24.0.0.0' },
    { brand: 'Google Chrome', version: '152.0.7977.54' },
  ],
}
const chrome = (high = HIGH, platform = 'Windows') => ({ data: { platform, getHighEntropyValues: async () => high }, platform: 'Win32' })

test('сведения о браузере: только по просьбе страницы — иначе в ответе одна сессия', async () => {
  const w = world({ jar: CLAUDE_JAR, userAgent: chrome() })
  // Без просьбы — прежний ответ, ни одного нового запроса cookie.
  assert.deepEqual(await w.reader.session('claude'), { ok: true, value: SESSION_KEY })
  assert.deepEqual(await w.reader.session('claude', { profile: false }), { ok: true, value: SESSION_KEY })
  assert.deepEqual(w.calls.cookies.map((c) => c.name).filter((n) => n !== 'sessionKey'), [])
  const grok = world({ jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def', 'https://grok.com|grok_device_id': DEVICE }, userAgent: chrome() })
  assert.deepEqual(await grok.reader.session('grok'), { ok: true, value: 'eyJ0eXAi.abc.def' })
  // Номер устройства Grok без просьбы не читаем: только сама сессия.
  assert.deepEqual(grok.calls.cookies.map((c) => c.name), ['sso'])
})

// Языки браузера — как он сам их перечисляет (`navigator.languages`), строкой через запятую: сайты видят их в `Accept-Language`.
const LANGS = ['ru-RU', 'ru', 'en-US', 'en']
const chromeWithLangs = (languages = LANGS, platform = 'Windows') => ({ ...chrome(HIGH, platform), languages })

// ⚠️ ChatGPT, Grok и Higgsfield подробностей о системе у браузера не просят (в их записях — только три обычные подсказки): их и не берём,
// `getHighEntropyValues` у них не зовётся. Краснеет, если подробности Claude утекают в профиль другого сервиса или пропал номер устройства.
for (const [service, jar, own] of [
  ['chatgpt', { 'https://chatgpt.com|oai-did': DEVICE }, { device_id: DEVICE }],
  ['grok', { 'https://grok.com|sso': 'eyJ0eXAi.abc.def', 'https://grok.com|grok_device_id': DEVICE }, { device_id: DEVICE }],
  ['higgsfield', { 'https://higgsfield.ai/_clerk/v1/client|__client': 'clerk-client-token' }, {}],
]) {
  test(`сведения о браузере ${service}: номер устройства сервиса, система и языки — без подробностей Claude`, async () => {
    let high = 0
    const userAgent = { ...chromeWithLangs(), data: { platform: 'Windows', getHighEntropyValues: async () => (high++, HIGH) } }
    const w = world({ jar, pages: { 'https://chatgpt.com/api/auth/session': CHATGPT_PAGE }, userAgent })
    const answer = await w.reader.session(service, { profile: true })
    assert.equal(answer.ok, true)
    assert.deepEqual(answer.profile, { ...own, platform: 'Windows', languages: 'ru-RU,ru,en-US,en' })
    assert.equal(high, 0)
    // Cookie Claude у чужого сервиса не читаем: только сессия и свой номер устройства.
    assert.ok(w.calls.cookies.every((c) => !String(c.url || '').includes('claude.ai')))
  })
}

test('сведения о браузере: у Gemini их нет — даже по просьбе страницы ни одного лишнего чтения', async () => {
  const w = world({ jar: { google: [...GOOGLE_LOGIN_COOKIES] }, pages: { [GEMINI_PAGE_URL]: GOOGLE_HTML_OK }, clock: { t: NOW }, userAgent: chromeWithLangs() })
  const answer = await w.reader.session('gemini', { profile: true })
  assert.equal(answer.ok, true)
  assert.equal('profile' in answer, false)
  // Ни одной cookie по имени (`cookies.get`) — только весь набор Google, как без просьбы.
  assert.deepEqual(w.calls.cookies.filter((c) => c.name), [])
})

test('языки браузера: в его порядке, без повторов и странных тегов, не больше восьми', () => {
  assert.equal(S.clientLanguages(['ru-RU', 'ru', 'en-US', 'en']), 'ru-RU,ru,en-US,en')
  assert.equal(S.clientLanguages(['ru', 'ru', ' en ', 'x', 'en-US;q=0.9', 'zh-Hant-TW', '']), 'ru,en,zh-Hant-TW')
  assert.equal(S.clientLanguages(['a1', 'b2']), null)
  assert.equal(S.clientLanguages('ru-RU'), null)
  assert.equal(S.clientLanguages(Array.from({ length: 12 }, (_, i) => `l${String.fromCharCode(97 + i)}`)).split(',').length, 8)
})

test('сведения о браузере: список сервисов один — таблица чтения ровно та, что слушает скрипт страницы', () => {
  const P = require('../src/protocol.js')
  assert.deepEqual(Object.keys(S.PROFILE).sort(), [...P.PROFILE_SERVICES].sort())
  assert.equal(S.profileOf('gemini'), null)
  for (const name of ['__proto__', 'constructor', 'toString', '', undefined]) assert.equal(S.profileOf(name), null, String(name))
})

test('сведения о браузере: cookie claude.ai (включая привязку сессии), система и подсказки браузера — ровно в тех полях, что принимает сервер', async () => {
  const jar = {
    ...CLAUDE_JAR,
    'https://claude.ai|__Host-sessionBinding': 'bind_tok_123',
    'https://claude.ai|__Host-sessionBindingGrace': 'grace_tok_456',
    'https://claude.ai|__Host-Http-ant_t1': 't1_val_789',
    // Маркетинговые и интерфейсные cookie в cookie_jar не идут.
    'https://claude.ai|_ga': 'GA1.1.123.456',
    'https://claude.ai|_fbp': 'fb.1.123',
    'https://claude.ai|intercom-device-id-abc': 'ic-1',
    'https://claude.ai|anthropic-consent-preferences': '%7B%22analytics%22:true%7D',
    'https://claude.ai|user-sidebar-pinned': 'true',
  }
  const w = world({ jar, userAgent: chromeWithLangs() })
  const answer = await w.reader.session('claude', { profile: true })
  assert.equal(answer.ok, true)
  assert.equal(answer.value, SESSION_KEY)
  assert.equal(answer.profile.device_id, DEVICE)
  assert.equal(answer.profile.activity_session_id, ACTIVITY)
  assert.equal(answer.profile.routing_hint, HINT)
  assert.equal(answer.profile.last_active_org, ORG)
  assert.equal(answer.profile.session_key_lc, '1791479568123')
  assert.equal(answer.profile.session_key_v3_lc, '1791479568123')
  assert.equal(answer.profile.ajs_anonymous_id, AJS)
  assert.equal(answer.profile.platform, 'Windows')
  assert.equal(answer.profile.languages, 'ru-RU,ru,en-US,en')
  assert.equal(answer.profile.sec_ch_ua_arch, '"x86"')
  assert.equal(answer.profile.sec_ch_ua_bitness, '"64"')
  assert.equal(answer.profile.sec_ch_ua_model, '""')
  assert.equal(answer.profile.sec_ch_ua_platform_version, '"10.0.0"')
  assert.equal(answer.profile.sec_ch_ua_full_version, '"152.0.7977.54"')
  assert.equal(
    answer.profile.sec_ch_ua_full_version_list,
    '"Chromium";v="152.0.7977.54", "Not?A_Brand";v="24.0.0.0", "Google Chrome";v="152.0.7977.54"'
  )
  assert.ok(answer.profile.cookie_jar.includes('__Host-sessionBinding=bind_tok_123'))
  assert.ok(answer.profile.cookie_jar.includes('__Host-sessionBindingGrace=grace_tok_456'))
  assert.ok(answer.profile.cookie_jar.includes('__Host-Http-ant_t1=t1_val_789'))
  // Сам sessionKey не дублируется в cookie_jar, маркетинговых cookie там тоже нет.
  for (const excluded of ['sessionKey=', '_ga=', '_fbp=', 'intercom-', 'anthropic-consent-preferences', 'user-sidebar-pinned']) {
    assert.equal(answer.profile.cookie_jar.includes(excluded), false, excluded)
  }
  assert.ok(w.calls.cookies.every((c) => c.url === 'https://claude.ai'))
})

test('Claude «Скопировать» (copy: true): отдаёт однострочный cURL со всеми служебными cookie claude.ai и заголовками браузера', async () => {
  const jar = {
    ...CLAUDE_JAR,
    'https://claude.ai|__Host-sessionBinding': 'bind_tok_123',
    'https://claude.ai|_ga': 'GA1.1.123.456',
  }
  const w = world({ jar, userAgent: chromeWithLangs() })
  const copied = await w.reader.session('claude', { copy: true })
  assert.equal(copied.ok, true)
  assert.equal('profile' in copied, false)
  assert.equal(copied.value.includes('\n'), false)
  assert.match(copied.value, /^curl 'https:\/\/claude\.ai\/api\/organizations'/)
  assert.ok(copied.value.includes(`sessionKey=${SESSION_KEY}`))
  assert.ok(copied.value.includes('__Host-sessionBinding=bind_tok_123'))
  assert.ok(copied.value.includes(`anthropic-device-id=${DEVICE}`))
  assert.ok(copied.value.includes("'accept-language: ru-RU,ru,en-US,en'"))
  assert.ok(copied.value.includes('\'sec-ch-ua-platform: "Windows"\''))
  assert.equal(copied.value.includes('_ga='), false)

  // У других сервисов флаг `copy: true` формат не меняет.
  const grok = world({ jar: { 'https://grok.com|sso': 'eyJ0eXAi.abc.def' } })
  assert.deepEqual(await grok.reader.session('grok', { copy: true }), { ok: true, value: 'eyJ0eXAi.abc.def' })
})

test('сведения о браузере: значение не из допустимых знаков не берём, сбой чтения профиль не роняет, сессия цела', async () => {
  const dirty = { ...CLAUDE_JAR, 'https://claude.ai|routingHint': 'a b;c', 'https://claude.ai|lastActiveOrg': '"quoted"', 'https://claude.ai|sessionKeyLC': '' }
  const w = world({ jar: dirty, userAgent: chrome() })
  const answer = await w.reader.session('claude', { profile: true })
  assert.equal(answer.value, SESSION_KEY)
  assert.equal('routing_hint' in answer.profile, false)
  assert.equal('last_active_org' in answer.profile, false)
  assert.equal('session_key_lc' in answer.profile, false)
  assert.equal(answer.profile.device_id, DEVICE)

  // Браузер не отдал подробности — остаются cookie и система.
  const noHigh = world({ jar: CLAUDE_JAR, userAgent: { data: { platform: 'macOS', getHighEntropyValues: async () => { throw new Error('denied') } }, platform: 'MacIntel' } })
  const partial = await noHigh.reader.session('claude', { profile: true })
  assert.equal(partial.profile.platform, 'macOS')
  assert.equal(partial.profile.device_id, DEVICE)
  assert.equal('sec_ch_ua_arch' in partial.profile, false)

  // Нет ни cookie, ни сведений о браузере — отдаём одну сессию, профиля в ответе нет.
  const bare = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY }, userAgent: {} })
  assert.deepEqual(await bare.reader.session('claude', { profile: true }), { ok: true, value: SESSION_KEY })
})

test('сведения о браузере: Firefox без userAgentData — система по navigator.platform, Linux и неизвестное — без системы', async () => {
  const firefox = world({ jar: CLAUDE_JAR, userAgent: { platform: 'MacIntel' } })
  assert.equal((await firefox.reader.session('claude', { profile: true })).profile.platform, 'macOS')
  const linux = world({ jar: CLAUDE_JAR, userAgent: { data: { platform: 'Linux', getHighEntropyValues: async () => HIGH }, platform: 'Linux x86_64' } })
  assert.equal('platform' in (await linux.reader.session('claude', { profile: true })).profile, false)
})

// ───── Gemini: выбор аккаунта из списка вошедших в браузере ─────
// Cookie входа у Google общие на все аккаунты браузера; какой аккаунт «этот», решает адрес страницы: у основного — `/app`, у
// остальных — `/u/<N>/app`. Форму проверили вживую 19.12.2026: `/app/u/<N>` — 404, `/u/<N>/app` — маршрут Gemini (на него
// сервер отвечает переходом, как на знакомый). Первая сборка списка брала `/app/u/<N>` и молча не работала бы.

const geminiAt = (n) => (n === 0 ? GEMINI_PAGE_URL : `https://gemini.google.com/u/${n}/app`)
const geminiPage = (email) => `<html><script>window.WIZ_global_data = {"oPEP7c":"${email}","dhtmlc":"true"};</script></html>`
const ACCOUNTS = ['alexander@example.com', 'work.scar@example.com', 'third@example.org']
const MASKS = ['alex•••@example.com', 'work•••@example.com', 'th•••@example.org']
/** Браузер с тремя вошедшими аккаунтами; `/u/3/app` не отвечает — это конец списка. Страницы можно заменить. */
const accountsWorld = ({ pages = {}, ...rest } = {}) =>
  world({
    jar: { google: GOOGLE_LOGIN_COOKIES },
    pages: { ...Object.fromEntries(ACCOUNTS.map((email, n) => [geminiAt(n), geminiPage(email)])), ...pages },
    ...rest,
  })
const CHOSEN = { index: 1, mask: MASKS[1] }

test('Gemini: страница аккаунта по номеру — /app у основного, /u/N/app у остальных (/app/u/N — не маршрут, 404)', () => {
  assert.equal(S.googleAccountUrl(0), 'https://gemini.google.com/app')
  assert.equal(S.googleAccountUrl(1), 'https://gemini.google.com/u/1/app')
  assert.equal(S.googleAccountUrl(9), 'https://gemini.google.com/u/9/app')
  for (const bad of [-1, 10, 1.5, '1', null, undefined, NaN, '../x', {}]) assert.equal(S.googleAccountUrl(bad), null, String(bad))
})

test('Gemini, список аккаунтов: страницы по очереди — основной, /u/1/app, /u/2/app; наружу только маски; конец — страница без нового аккаунта', async () => {
  const w = accountsWorld()
  const got = await w.reader.accountList('gemini')
  assert.deepEqual(got, { ok: true, list: MASKS })
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [geminiAt(0), geminiAt(1), geminiAt(2), geminiAt(3)])
  // Полных адресов в ответе нет: дальше «Передать» зовёт только номер и маску.
  assert.equal(JSON.stringify(got).includes('work.scar'), false)
  assert.equal(JSON.stringify(got).includes('third@'), false)
})

test('Gemini, список: на несуществующий номер Google отвечает основным аккаунтом — это конец списка, а не второй аккаунт', async () => {
  const w = accountsWorld({ pages: { [geminiAt(1)]: geminiPage(ACCOUNTS[0]) }, redirects: { [geminiAt(1)]: geminiAt(0) } })
  assert.deepEqual(await w.reader.accountList('gemini'), { ok: true, list: [MASKS[0]] })
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [geminiAt(0), geminiAt(1)])
  // Тот же адрес другим регистром — тот же аккаунт.
  const caps = accountsWorld({ pages: { [geminiAt(0)]: geminiPage('Alexander@example.com'), [geminiAt(1)]: geminiPage('alexander@example.com') } })
  assert.equal((await caps.reader.accountList('gemini')).list.length, 1)
})

test('Gemini, список: Google увёл на вход с номера > 0 — конец списка и «вышли» не ставим; с основной страницы — «вышли»', async () => {
  const gone = accountsWorld({ pages: { [geminiAt(1)]: '<html>войдите</html>' }, redirects: { [geminiAt(1)]: SIGN_IN } })
  assert.deepEqual(await gone.reader.accountList('gemini'), { ok: true, list: [MASKS[0]] })
  assert.equal((await gone.reader.peek('gemini')).signedIn, true)
  const out = accountsWorld({ pages: { [geminiAt(0)]: '<html>войдите</html>' }, redirects: { [geminiAt(0)]: SIGN_IN } })
  assert.deepEqual(await out.reader.accountList('gemini'), { ok: false, code: 'signed_out' })
  assert.deepEqual(out.calls.fetch.map((c) => c.url), [geminiAt(0)])
  assert.equal((await out.reader.peek('gemini')).signedIn, false)
})

test('Gemini, список: cookie входа нет — «вышли» без единого запроса к Google', async () => {
  const w = world({ jar: {}, pages: { [geminiAt(0)]: geminiPage(ACCOUNTS[0]) } })
  assert.deepEqual(await w.reader.accountList('gemini'), { ok: false, code: 'signed_out' })
  assert.equal(w.calls.fetch.length, 0)
})

test('Gemini, список: прочитанное держится минуту; два вопроса разом — один набор запросов; forget забывает; неудача не залипает', async () => {
  const w = accountsWorld()
  const [a, b] = await Promise.all([w.reader.accountList('gemini'), w.reader.accountList('gemini')])
  assert.deepEqual(a, b)
  const once = w.calls.fetch.length
  assert.equal(once, 4)
  await w.reader.accountList('gemini')
  assert.equal(w.calls.fetch.length, once, 'из памяти')
  w.clock.t += ACCOUNT_TTL_MS - 1
  await w.reader.accountList('gemini')
  assert.equal(w.calls.fetch.length, once, 'минута ещё не прошла')
  w.clock.t += 2
  await w.reader.accountList('gemini')
  assert.equal(w.calls.fetch.length, once * 2, 'минута прошла — заново')
  w.reader.forget('gemini')
  await w.reader.accountList('gemini')
  assert.equal(w.calls.fetch.length, once * 3, 'forget — заново')
  // Неудачу не запоминаем: следующая просьба спрашивает Google снова.
  const dead = accountsWorld({ failing: { [geminiAt(0)]: 503 } })
  assert.deepEqual(await dead.reader.accountList('gemini'), { ok: false, code: 'unavailable' })
  const before = dead.calls.fetch.length
  await dead.reader.accountList('gemini')
  assert.equal(dead.calls.fetch.length, before + 1)
})

test('Gemini, список: потолок — ACCOUNTS_MAX страниц, дальше не ходим', async () => {
  const many = Array.from({ length: 9 }, (_, n) => `user${n}@example.com`)
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: Object.fromEntries(many.map((email, n) => [geminiAt(n), geminiPage(email)])) })
  const got = await w.reader.accountList('gemini')
  assert.equal(got.list.length, P.ACCOUNTS_MAX)
  assert.equal(w.calls.fetch.length, P.ACCOUNTS_MAX)
})

test('Gemini, список: сбой на втором аккаунте — список короче, на первом или без почты — «не получилось»', async () => {
  const second = accountsWorld({ failing: { [geminiAt(1)]: 429 } })
  assert.deepEqual(await second.reader.accountList('gemini'), { ok: true, list: [MASKS[0]] })
  const first = accountsWorld({ failing: { [geminiAt(0)]: 503 } })
  assert.deepEqual(await first.reader.accountList('gemini'), { ok: false, code: 'unavailable' })
  const silent = accountsWorld({ hang: [geminiAt(0)], pageTimeoutMs: 20 })
  assert.deepEqual(await silent.reader.accountList('gemini'), { ok: false, code: 'unavailable' })
  const bare = accountsWorld({ pages: { [geminiAt(0)]: GEMINI_NO_EMAIL } })
  assert.deepEqual(await bare.reader.accountList('gemini'), { ok: false, code: 'unavailable' })
})

test('Gemini, список: у других сервисов выбора нет — отказ без единого запроса', async () => {
  const w = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY } })
  for (const service of ['claude', 'chatgpt', 'grok', 'higgsfield', 'nope', undefined]) {
    assert.deepEqual(await w.reader.accountList(service), { ok: false, code: 'unknown_service' }, String(service))
  }
  assert.equal(w.calls.fetch.length, 0)
})

test('Gemini, выбранный аккаунт: пакет — на почту ЭТОГО аккаунта (страница /u/N/app), cookie те же, один запрос на нажатие', async () => {
  const w = accountsWorld({ clock: { t: NOW } })
  const found = await w.reader.session('gemini', { account: CHOSEN })
  assert.equal(found.ok, true)
  const payload = JSON.parse(found.value)
  assert.equal(payload.email, ACCOUNTS[1])
  assert.deepEqual(intakeProblems(payload), [])
  // Cookie — все те же, что у основного аккаунта: Google хранит вход общими cookie.
  const main = await accountsWorld({ clock: { t: NOW } }).reader.session('gemini')
  assert.deepEqual(payload.cookies, JSON.parse(main.value).cookies)
  // Спрошена страница выбранного, а основная — нет (почту читаем один раз на нажатие).
  assert.deepEqual(w.calls.fetch.map((c) => c.url), [geminiAt(1)])
  // Вслед за сессией страница спросит почту: в памяти маска ВЫБРАННОГО, а не основного.
  assert.equal(await w.reader.account('gemini'), MASKS[1])
  assert.equal(w.calls.fetch.length, 1)
})

test('Gemini, выбранный аккаунт: на этом номере теперь другая почта — «аккаунты изменились» и пакета нет (чужой аккаунт хуже отказа)', async () => {
  // Другое имя, другой домен — сверка видимой части маски отказывает; пакета на чужую почту нет.
  for (const other of ['someone.else@example.com', 'work.scar@example.org', 'wor@example.com']) {
    const w = accountsWorld({ pages: { [geminiAt(1)]: geminiPage(other) } })
    assert.deepEqual(await w.reader.session('gemini', { account: CHOSEN }), { ok: false, code: 'account_changed' }, other)
  }
})

test('Gemini, список: аккаунты с одинаковой маской показаны по-разному (иначе в списке две одинаковые строки), и выбор такого проходит сверку', async () => {
  const twins = ['ivan.petrov@example.com', 'ivan.worker@example.com', 'john.smith1@example.com', 'john.smith2@example.com']
  const w = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: Object.fromEntries(twins.map((email, n) => [geminiAt(n), geminiPage(email)])) })
  const got = await w.reader.accountList('gemini')
  assert.equal(got.ok, true)
  assert.equal(new Set(got.list).size, twins.length, got.list.join(' | '))
  got.list.forEach((mask, n) => {
    assert.ok(P.accountOk({ index: 1, mask }), mask)
    twins.forEach((email, other) => assert.equal(P.maskMatches(email, mask), n === other, `${mask} ~ ${email}`))
  })
  // Выбор третьего: пакет — на его почту; а если на этом номере теперь его «двойник», сверка отказывает.
  const third = await w.reader.session('gemini', { account: { index: 2, mask: got.list[2] } })
  assert.equal(JSON.parse(third.value).email, twins[2])
  const swapped = world({ jar: { google: GOOGLE_LOGIN_COOKIES }, pages: { [geminiAt(2)]: geminiPage(twins[3]) } })
  assert.deepEqual(await swapped.reader.session('gemini', { account: { index: 2, mask: got.list[2] } }), { ok: false, code: 'account_changed' })
})

test('Gemini, выбранный аккаунт: Google увёл со страницы выбранного — «аккаунты изменились», а сервис остаётся «вошли»', async () => {
  const w = accountsWorld({ pages: { [geminiAt(1)]: '<html>войдите</html>' }, redirects: { [geminiAt(1)]: SIGN_IN } })
  assert.deepEqual(await w.reader.session('gemini', { account: CHOSEN }), { ok: false, code: 'account_changed' })
  assert.equal((await w.reader.peek('gemini')).signedIn, true)
  // Основной аккаунт после этого читается как прежде.
  assert.equal((await w.reader.session('gemini')).ok, true)
})

test('Gemini, выбранный аккаунт: страница не ответила или без почты — «не получилось», основной аккаунт не подставляется', async () => {
  const breaks = [{ failing: { [geminiAt(1)]: 503 } }, { hang: [geminiAt(1)], pageTimeoutMs: 20 }, { pages: { [geminiAt(1)]: GEMINI_NO_EMAIL } }]
  for (const broke of breaks) {
    const w = accountsWorld(broke)
    assert.deepEqual(await w.reader.session('gemini', { account: CHOSEN }), { ok: false, code: 'unavailable' }, JSON.stringify(broke))
    assert.equal(w.calls.fetch.some((c) => c.url === geminiAt(0)), false, 'основной не спрошен')
  }
})

test('Gemini, выбранный аккаунт: негодное название — отказ, а не основной аккаунт; «не выбран» — основной; у других сервисов название не читается', async () => {
  const w = accountsWorld()
  const bad = [{ index: 0, mask: MASKS[0] }, { index: 9, mask: MASKS[1] }, { index: 1, mask: 'work.scar@example.com' }, { index: '1', mask: MASKS[1] }, {}, 'x', 5]
  for (const account of bad) assert.deepEqual(await w.reader.session('gemini', { account }), { ok: false, code: 'bad_account' }, JSON.stringify(account))
  assert.equal(w.calls.fetch.length, 0)
  for (const opts of [undefined, {}, { account: undefined }, { account: null }]) {
    const main = accountsWorld()
    const found = await main.reader.session('gemini', opts)
    assert.equal(JSON.parse(found.value).email, ACCOUNTS[0], JSON.stringify(opts))
  }
  const claude = world({ jar: { 'https://claude.ai|sessionKey': SESSION_KEY } })
  assert.deepEqual(await claude.reader.session('claude', { account: CHOSEN }), { ok: true, value: SESSION_KEY })
  assert.equal(claude.calls.fetch.length, 0)
})

test('Gemini, выбранный аккаунт: аккаунты изменились — кэш списка сброшен, следующий список читается заново (вдогонку отказу нужен свежий)', async () => {
  const w = accountsWorld()
  assert.deepEqual((await w.reader.accountList('gemini')).list, MASKS)
  const cached = w.calls.fetch.length
  // На месте 1 теперь другой аккаунт (страница отвечает другой почтой): передача отказывает…
  w.pages[geminiAt(1)] = geminiPage('someone.else@example.com')
  assert.deepEqual(await w.reader.session('gemini', { account: CHOSEN }), { ok: false, code: 'account_changed' })
  const afterSession = w.calls.fetch.length
  // …и следующий список не берётся из памяти.
  const fresh = await w.reader.accountList('gemini')
  assert.ok(w.calls.fetch.length > afterSession, 'список прочитан заново')
  assert.equal(fresh.list[1], P.maskEmail('someone.else@example.com'))
  assert.ok(cached > 0)
})

test('Claude: cookie_jar и команда cURL не включают сетевые маркеры края Cloudflare (cf_clearance, __cf_bm, _cfuvid, cf_chl_*)', () => {
  const cookies = [
    { name: '__Host-sessionBinding', value: 'bind_tok_v1' },
    { name: '__Host-Http-ant_t1', value: 't1_tok_v1' },
    { name: 'cf_clearance', value: 'cf_tok_1' },
    { name: '__cf_bm', value: 'bm_tok_1' },
    { name: '_cfuvid', value: 'uv_tok_1' },
    { name: 'cf_chl_2', value: 'chl_tok_1' },
  ]
  const jar = S.claudeCookieJar(cookies)
  assert.ok(jar && jar.includes('__Host-sessionBinding=bind_tok_v1') && jar.includes('__Host-Http-ant_t1=t1_tok_v1'))
  const curl = S.buildClaudeCurl({ sessionKey: SESSION_KEY, cookies })
  assert.ok(curl && curl.includes('__Host-sessionBinding=bind_tok_v1'))
  for (const edge of ['cf_clearance', '__cf_bm', '_cfuvid', 'cf_chl_2']) {
    assert.equal(jar.includes(edge), false, edge)
    assert.equal(curl.includes(edge), false, edge)
  }
})
