// Чтение сессии и почты аккаунта у сервисов. Сеть и cookie — снаружи (`createReader({ cookies, fetch })`): фон даёт
// настоящие, тесты — подставные.
//
// ⚠️⚠️ Сессию НЕ храним: ни в памяти между вызовами, ни в хранилище расширения — читаем в момент нажатия и
// сразу отдаём. В памяти минуту живут только «вошёл / не вошёл» у сервиса со страницей сессии, почта под маской и
// название тарифа — чтобы окно открывалось сразу, а не ждало сеть на каждое открытие.
// ⚠️ Запросы идут только на сайты сервисов из таблицы (`services.js`) — своего сервера у расширения нет.
// ⚠️ «Не вошли» и «не смогли прочитать» — РАЗНОЕ: сервис не ответил (нет связи, защита сайта вернула не ту
// страницу) — это «не знаем» (`signedIn: null`, код `unavailable`), а не «выйдите и войдите». Иначе вошедшему
// человеку кнопка говорила бы «Войти в ChatGPT», и он ходил бы по кругу.
;(function (root) {
  'use strict'

  const S = root.AstrumServices || require('./services.js')
  const P = root.AstrumProtocol || require('./protocol.js')

  /** Сколько помним почту под маской, тариф и «вошёл / не вошёл». Вошли или вышли — фон зовёт `forget` раньше срока. */
  const ACCOUNT_TTL_MS = 60 * 1000

  /** Сколько ждём страницу аккаунта Google: дольше — «не ответила» (человек видит «не получилось», а не вечное «Читаем…»). */
  const PAGE_TIMEOUT_MS = 12 * 1000

  const OUT = { state: 'out' }
  const UNKNOWN = { state: 'unknown' }
  /** Об аккаунте ничего не узнали. */
  const NOBODY = Object.freeze({ account: null, plan: null })

  function createReader(deps) {
    const cookies = deps.cookies
    const fetchFn = deps.fetch
    const now = deps.now || Date.now
    /** Версия расширения — она едет в пакет Gemini (`exporter_version`); окну, которое сессию не собирает, не нужна. */
    const version = typeof deps.version === 'string' ? deps.version : ''
    const pageTimeoutMs = Number.isFinite(deps.pageTimeoutMs) ? deps.pageTimeoutMs : PAGE_TIMEOUT_MS
    /** Что браузер сообщает о себе: `{ data: navigator.userAgentData, platform: navigator.platform, languages: navigator.languages }`
     *  (у Firefox `data` нет). */
    const userAgent = deps.userAgent && typeof deps.userAgent === 'object' ? deps.userAgent : {}
    /** service → { at, account, plan } — только почта под маской и название тарифа. */
    const accounts = new Map()
    /** service → { at, signedIn } — только у сервиса со СТРАНИЦЕЙ сессии (у cookie чтение и так мгновенное). */
    const known = new Map()
    /** service → обещание «что известно об аккаунте»: два окна подряд не шлют два запроса. */
    const reading = new Map()
    /** service → { at, list } — маски почты вошедших аккаунтов в порядке браузера (только Gemini); полных адресов не держим. */
    const accountLists = new Map()
    /** service → обещание «читаем список аккаунтов»: два вопроса подряд не шлют два набора запросов к Google. */
    const listing = new Map()

    const fresh = (entry) => Boolean(entry) && now() - entry.at < ACCOUNT_TTL_MS

    async function fetchJson(url) {
      try {
        const res = await fetchFn(url, { credentials: 'include', cache: 'no-store', headers: { accept: 'application/json' } })
        if (!res || !res.ok) return null
        const text = (await res.text()).trim()
        return { text, parsed: JSON.parse(text) }
      } catch {
        return null
      }
    }

    /**
     * Страница Google с почтой аккаунта (`gemini.google.com/app`, запасная — `myaccount.google.com/?authuser=0`; обе
     * отдают HTML): `{ text }` — прочитали, `{ login: true }` — Google увёл на другой адрес (страница входа: cookie
     * лежат, а вход уже не действует), `null` — не ответила (сеть, не 2xx — например, 429 —, дольше `pageTimeoutMs`).
     * ⚠️ «Увёл на другой адрес» — это «не вошли», а не «не смогли прочитать»: иначе человек с протухшим входом ходил бы
     * по кругу «Передать — не получилось». Сверяем адрес ответа с адресом запроса (после всех переходов).
     */
    async function fetchPage(url) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null
      const timer = ctl ? setTimeout(() => ctl.abort(), pageTimeoutMs) : null
      try {
        const init = { credentials: 'include', cache: 'no-store', redirect: 'follow' }
        if (ctl) init.signal = ctl.signal
        const res = await fetchFn(url, init)
        if (!res) return null
        if (typeof res.url === 'string' && res.url && new URL(res.url).origin !== new URL(url).origin) return { login: true }
        if (!res.ok) return null
        return { text: await res.text() }
      } catch {
        return null
      } finally {
        if (timer) clearTimeout(timer)
      }
    }

    /**
     * Почта аккаунта со страницы (`spec.account.read` разбирает HTML) или `null`; увели на вход — `{ login: true }`.
     * ⚠️⚠️ Адреса — по очереди, а не разом: основной (`url`), и только если он не ответил или почты на нём нет — запасной
     * (`fallbackUrl`). Ответ 429 профиля Google (18.12.2026) оставил человека без Gemini на каждом нажатии; лишний запрос
     * к Google — это и есть повод для такого отказа, поэтому второй адрес спрашиваем лишь в нужде. Увели на вход с
     * ПЕРВОГО адреса — «не вошли» сразу, запасной не спрашиваем: вход у Google один на оба.
     */
    async function readPageEmail(spec) {
      const urls = [spec.account.url]
      if (spec.account.fallbackUrl) urls.push(spec.account.fallbackUrl)
      for (const url of urls) {
        const page = await fetchPage(url)
        if (!page) continue
        if (page.login) return { login: true }
        const email = typeof spec.account.read === 'function' ? spec.account.read(page.text) : null
        if (email) return { email }
      }
      return { email: null }
    }

    /**
     * Почта аккаунта с номером `index` в браузере — страницей Gemini именно этого аккаунта (`/u/<N>/app`, у основного — `/app`).
     * `{ email }` — прочитали, `{ email: null }` — страница ответила, почты на ней нет, `{ login: true }` — Google увёл на вход,
     * `null` — не ответила. Каждый адрес — один запрос, запасных нет: этот путь только по просьбе человека.
     */
    async function readAccountEmail(spec, index) {
      const url = S.googleAccountUrl(index)
      if (!url) return null
      const page = await fetchPage(url)
      if (!page) return null
      if (page.login) return { login: true }
      return { email: typeof spec.account.read === 'function' ? spec.account.read(page.text) : null }
    }

    /**
     * Вошедшие в браузере аккаунты Google (Gemini): `{ ok: true, list }` — маски почты в порядке браузера (первая — основной
     * аккаунт), иначе `{ ok: false, code }`. Читаем страницы Gemini по одной: `/app`, `/u/1/app`, … — пока очередная даёт ещё
     * не виденную почту (Google на несуществующий номер отвечает основным аккаунтом или страницей выбора — это конец списка).
     * Только по просьбе страницы заказа (человек открыл выбор аккаунта), не чаще раза в минуту; не больше `ACCOUNTS_MAX`.
     * ⚠️ Сбой на любом шаге после первого — список короче, а не отказ: первый аккаунт уже известен, а выбирать из того, что
     * прочли, лучше, чем остаться без выбора. Полные адреса не запоминаем — только маски.
     */
    async function accountList(service) {
      if (!P.wantsAccounts(service)) return { ok: false, code: 'unknown_service' }
      const spec = S.SERVICES[service]
      if (!spec || !spec.account || spec.account.type !== 'account-page') return { ok: false, code: 'unknown_service' }
      const cached = accountLists.get(service)
      if (cached && fresh(cached)) return { ok: true, list: cached.list.slice() }
      if (listing.has(service)) return listing.get(service)
      const work = (async () => {
        // Cookie входа — локально, без сети: нет их — Google не спрашиваем вовсе (выбирать не из чего).
        const session = await readSession(service)
        if (session.state !== 'in') return { ok: false, code: session.state === 'out' ? 'signed_out' : 'unavailable' }
        const seen = new Set()
        const list = []
        for (let index = 0; index < P.ACCOUNTS_MAX; index++) {
          const read = await readAccountEmail(spec, index)
          if (!read) break
          if (read.login) {
            if (index === 0) {
              markSignedOut(service)
              return { ok: false, code: 'signed_out' }
            }
            break
          }
          const email = read.email
          if (!email || seen.has(email.toLowerCase())) break
          seen.add(email.toLowerCase())
          list.push(email)
        }
        if (!list.length) return { ok: false, code: 'unavailable' }
        // Полные адреса живут только до этой строки: в память и наружу идут маски, попарно различимые (`maskDistinct`).
        const masks = P.maskDistinct(list)
        accountLists.set(service, { at: now(), list: masks })
        return { ok: true, list: masks.slice() }
      })()
      listing.set(service, work)
      try {
        return await work
      } finally {
        listing.delete(service)
      }
    }

    /**
     * Cookie входа лежат, а сервис отправил на страницу входа (протухший или отозванный вход): на минуту помним «не вошли» —
     * окно предложит «Войти», а не будет звать передать то, что не передастся. Вошёл заново — фон зовёт `forget`.
     */
    function markSignedOut(service) {
      accounts.delete(service)
      known.set(service, { at: now(), signedIn: false })
    }

    /**
     * Запомнить, что узнали об аккаунте: почту под маской и тариф. Не узнали ничего — не запоминаем: попробуем в
     * следующий раз.
     */
    function keepAbout(service, email, planBody) {
      const about = { account: P.maskEmail(email), plan: S.planOf(service, planBody) }
      if (about.account || about.plan) accounts.set(service, { at: now(), account: about.account, plan: about.plan })
      return about
    }

    /**
     * Сессия сервиса сейчас: `{ state: 'in', value, parsed? }` — вошли; `{ state: 'out' }` — точно не вошли;
     * `{ state: 'unknown' }` — прочитать не вышло. У `cookies-all` в удачном ответе ещё и `list` — весь нормализованный
     * набор cookie домена; его `session` (ниже) подставит в финальный пакет вместе с почтой аккаунта.
     */
    async function readSession(service) {
      const spec = S.SERVICES[service]
      if (!spec) return UNKNOWN
      if (spec.session.type === 'cookies-all') {
        let list
        try {
          list = await cookies.getAll({ domain: spec.session.domain })
        } catch {
          return UNKNOWN
        }
        const bare = String(spec.session.domain || '').toLowerCase()
        // Берём только cookie этого домена: Chrome возвращает поддомены тоже — они идут в пакет вместе с ним.
        const scoped = (list || []).filter((c) => {
          if (!c || typeof c.value !== 'string') return false
          const d = String(c.domain || '').replace(/^\./, '').toLowerCase()
          return d === bare || d.endsWith('.' + bare)
        })
        if (!scoped.length) return OUT
        const signedIn = S.signedInByCookies(service, scoped)
        if (signedIn === false) return OUT
        if (signedIn !== true) return UNKNOWN
        return { state: 'in', list: scoped }
      }
      if (spec.session.type === 'cookie') {
        let cookie = null
        try {
          cookie = await cookies.get({ url: spec.session.url, name: spec.session.name })
        } catch {
          return UNKNOWN
        }
        const value = cookie && typeof cookie.value === 'string' ? cookie.value.trim() : ''
        if (!value) return OUT
        // Сессия на месте, а сервис отметил выход (cookie-отметка с известным значением) — не вошли: такая сессия
        // уже не работает. Отметку прочитать не вышло или её нет — судим по самой сессии.
        const mark = spec.session.signedOut
        if (mark) {
          try {
            const flag = await cookies.get({ url: spec.session.url, name: mark.name })
            if (flag && typeof flag.value === 'string' && flag.value.trim() === mark.value) return OUT
          } catch {
            /* отметка не прочиталась — остаёмся при сессии */
          }
        }
        return { state: 'in', value }
      }
      // Страница сессии: вошедшему — JSON с признаком входа, невошедшему — JSON без него. Всё прочее (сбой сети,
      // не JSON, отказ) — «не знаем».
      const page = await fetchJson(spec.session.url)
      if (!page || !page.parsed || typeof page.parsed !== 'object') {
        known.delete(service)
        return UNKNOWN
      }
      const signedIn = Boolean(page.parsed[spec.session.signedInField])
      known.set(service, { at: now(), signedIn })
      if (!signedIn) {
        accounts.delete(service)
        return OUT
      }
      // Почта и тариф лежат в той же странице — запоминаем сразу: окну не придётся читать страницу второй раз.
      if (spec.account && spec.account.type === 'session') keepAbout(service, P.dig(page.parsed, spec.account.path), page.parsed)
      return { state: 'in', value: page.text, parsed: page.parsed }
    }

    /**
     * Что известно об аккаунте: `{ account, plan }` — почта под маской и название тарифа (каждое может быть `null`).
     * `session` — уже прочитанная сессия (если есть). У сервиса со страницей сессии всё лежит в ней; у остальных —
     * запросы по адресам из таблицы, разом, каждый адрес один раз.
     */
    async function readAbout(service, session) {
      const spec = S.SERVICES[service]
      if (!spec || (!spec.account && !spec.plan)) return NOBODY
      const cached = accounts.get(service)
      if (fresh(cached)) return { account: cached.account, plan: cached.plan }
      if (reading.has(service)) return reading.get(service)
      const job = (async () => {
        if (spec.account && spec.account.type === 'session') {
          const found = session && session.parsed ? session : await readSession(service)
          return found.state === 'in' ? keepAbout(service, P.dig(found.parsed, spec.account.path), found.parsed) : NOBODY
        }
        // Google: почта — страницей Gemini, запасная — профиль (HTML, `WIZ_global_data.oPEP7c`), JSON-ручки нет.
        if (spec.account && spec.account.type === 'account-page') {
          const found = await readPageEmail(spec)
          if (found.login) {
            markSignedOut(service)
            return NOBODY
          }
          return keepAbout(service, found.email, null)
        }
        const urls = []
        for (const part of [spec.account, spec.plan]) if (part && part.url && !urls.includes(part.url)) urls.push(part.url)
        const bodies = {}
        await Promise.all(
          urls.map(async (url) => {
            const body = await fetchJson(url)
            bodies[url] = body ? body.parsed : null
          })
        )
        const email = spec.account ? P.dig(bodies[spec.account.url], spec.account.path) : null
        return keepAbout(service, email, spec.plan ? bodies[spec.plan.url] : null)
      })()
      reading.set(service, job)
      try {
        return await job
      } finally {
        reading.delete(service)
      }
    }

    /**
     * Для кнопки и подписи: вошёл ли человек (`true` / `false` / `null` — не знаем), под какой почтой и на каком
     * тарифе. Значение сессии наружу не выходит. `opts.account === false` — почту и тариф не отдавать (странице заказа
     * они не нужны).
     */
    async function status(service, opts) {
      const withAccount = !opts || opts.account !== false
      let signedIn
      let session = null
      const remembered = known.get(service)
      if (fresh(remembered)) {
        signedIn = remembered.signedIn
      } else {
        session = await readSession(service)
        signedIn = session.state === 'in' ? true : session.state === 'out' ? false : null
        if (session.state === 'out') accounts.delete(service)
      }
      if (signedIn !== true) return { signedIn, account: null, plan: null }
      // Странице заказа почта не нужна — за ней и не ходим: лишний запрос к сервису без нажатия человека ни к чему.
      if (!withAccount) return { signedIn: true, account: null, plan: null }
      const about = await readAbout(service, session)
      // Пока читали почту, страница аккаунта могла отправить на вход (`markSignedOut`) — тогда cookie есть, а входа нет.
      const after = known.get(service)
      if (after && after.signedIn === false && fresh(after)) return { signedIn: false, account: null, plan: null }
      return { signedIn: true, account: about.account, plan: about.plan }
    }

    /**
     * Быстрый взгляд БЕЗ сети — чтобы окно сразу нарисовало верное состояние: вошёл ли человек (по cookie), почта и
     * тариф, если они уже в памяти. `final` — уточнять нечего: полный ответ (`status`) окну можно не ждать.
     * У сервиса со страницей сессии вход угадываем по наличию cookie сессии — проверит и поправит `status`.
     */
    async function peek(service) {
      const spec = S.SERVICES[service]
      if (!spec) return { signedIn: null, account: null, plan: null, final: true }
      const cached = accounts.get(service)
      const about = fresh(cached) ? { account: cached.account, plan: cached.plan } : NOBODY
      /** Об аккаунте уточнять нечего: о нём уже помним либо сервис о нём и не рассказывает. */
      const told = fresh(cached) || (!spec.account && !spec.plan)
      if (spec.session.type === 'cookie') {
        const session = await readSession(service)
        const signedIn = session.state === 'in' ? true : session.state === 'out' ? false : null
        if (session.state === 'out') accounts.delete(service)
        return { signedIn, account: signedIn ? about.account : null, plan: signedIn ? about.plan : null, final: signedIn !== true || told }
      }
      // У пачки cookie (Gemini) быстрый взгляд ходит только за cookie: ни за почтой (страница Google), ни за
      // тарифом. «Вошли» решают имена входа Google — те же, что у `serviceOfCookie`: все из `loginNames` (SID, HSID,
      // APISID). Нет хотя бы одного — не вошли, и помнить об аккаунте уже нечего. Исключение — минута после того, как
      // страница аккаунта отправила на вход (`markSignedOut`): cookie есть, а вход не действует.
      if (spec.session.type === 'cookies-all') {
        const remembered = known.get(service)
        if (fresh(remembered) && remembered.signedIn === false) return { signedIn: false, account: null, plan: null, final: true }
        let list
        try {
          list = await cookies.getAll({ domain: spec.session.domain })
        } catch {
          return { signedIn: null, account: null, plan: null, final: !spec.account && !spec.plan }
        }
        const signedIn = S.signedInByCookies(service, list || [])
        if (signedIn === false) accounts.delete(service)
        return { signedIn, account: signedIn === true ? about.account : null, plan: signedIn === true ? about.plan : null, final: signedIn !== true || told }
      }
      const remembered = known.get(service)
      if (fresh(remembered)) {
        const signedIn = remembered.signedIn
        return { signedIn, account: signedIn ? about.account : null, plan: signedIn ? about.plan : null, final: !signedIn || told }
      }
      let guess = null
      try {
        const all = await cookies.getAll({ url: spec.session.url })
        guess = (all || []).some((c) => c && String(c.name || '').includes(spec.session.watch) && c.value)
      } catch {
        guess = null
      }
      return { signedIn: guess, account: null, plan: null, final: false }
    }

    /**
     * Почта аккаунта под маской (или `null`) — вслед за переданной сессией, странице заказа (`router.js`). Тариф ей не
     * отдаём: он только для окна расширения.
     */
    async function account(service) {
      return (await readAbout(service, null)).account
    }

    /**
     * Сама сессия — только по нажатию человека (сверку делает вызывающий, `protocol.js`). Всегда читается заново.
     * У `cookies-all` (Gemini) сюда же собирается финальный пакет: cookies, который прочитал `readSession`, плюс полная
     * почта аккаунта со страницы Google (её читаем ТОЛЬКО по нажатию: окну и странице заказа полная почта не нужна, у
     * них она под маской). Без почты пакет не примут — отдаём `unavailable`.
     * ⚠️⚠️ Почту читаем ОДИН раз на нажатие: её маска остаётся в памяти (`keepAbout`), и следом идущий `account` (почта
     * под маской странице заказа) берёт её оттуда, а не идёт за страницей второй раз — лишние запросы к Google кончались
     * ответом 429 (18.12.2026).
     */
    async function session(service, opts) {
      const found = await readSession(service)
      if (found.state !== 'in') return { ok: false, code: found.state === 'out' ? 'signed_out' : 'unavailable' }
      const spec = S.SERVICES[service]
      if (spec && spec.session.type === 'cookies-all') {
        let email = null
        // ⚠️⚠️ Выбран другой аккаунт (`opts.account`, Gemini): cookie те же (вход общий), а почту читаем у ЭТОГО аккаунта и сверяем
        // с маской, которую видела страница: список и нажатие могли разойтись (вышли из аккаунта, добавили другой) — тогда отказ
        // `account_changed`, а не пакет на чужую почту. Пакет — от НЕЁ, не от основного.
        const asked = P.wantsAccounts(service) && opts && opts.account !== undefined && opts.account !== null
        const chosen = asked ? P.accountOk(opts.account) : null
        // ⚠️ Название есть, а негодное — отказ: молча отдать основной аккаунт вместо выбранного хуже, чем не отдать ничего.
        if (asked && !chosen) return { ok: false, code: 'bad_account' }
        if (chosen && spec.account && spec.account.type === 'account-page') {
          const read = await readAccountEmail(spec, chosen.index)
          if (!read) return { ok: false, code: 'unavailable' }
          // ⚠️ Google увёл со страницы ВЫБРАННОГО аккаунта — его в браузере уже нет (вышли из него, пока страница ждала нажатия).
          // Это не «вход не действует»: основной аккаунт на месте, и сервис вышедшим не помечаем.
          // ⚠️ Список в памяти уже неверен (аккаунты изменились): сбрасываем, иначе свежий список вдогонку взял бы старый.
          const changed = () => {
            accountLists.delete(service)
            return { ok: false, code: 'account_changed' }
          }
          if (read.login) return changed()
          if (!read.email) return { ok: false, code: 'unavailable' }
          if (!P.maskMatches(read.email, chosen.mask)) return changed()
          email = read.email
        } else if (spec.account && spec.account.type === 'account-page') {
          const read = await readPageEmail(spec)
          // Google увёл на страницу входа — вход не действует: окно предложит «Войти», а не «попробуйте ещё раз».
          if (read.login) {
            markSignedOut(service)
            return { ok: false, code: 'signed_out' }
          }
          email = read.email
        }
        const payload = email ? S.googleExport(email, found.list, { nowSec: now() / 1000, version }) : null
        if (!payload) return { ok: false, code: 'unavailable' }
        // В памяти — только маска (`keepAbout`), полный адрес остаётся лишь в самом пакете.
        keepAbout(service, email, null)
        return { ok: true, value: JSON.stringify(payload) }
      }
      // Кнопка «Скопировать» в окне расширения у Claude (`opts.copy`): собирает однострочную команду `cURL` со всеми
      // сопутствующими cookie входа и привязки сессии на `claude.ai`, чтобы ручная вставка работала на странице заказа.
      if (opts && opts.copy === true && service === 'claude') {
        const value = await claudeCurlForClipboard(found.value)
        return value ? { ok: true, value } : { ok: false, code: 'unavailable' }
      }
      // ⚠️ Сведения о браузере (Claude, ChatGPT, Grok, Higgsfield — `services.profileOf`) — лишь когда страница о них попросила
      // (`opts.profile`, решает `router.js`); сессию они не задерживают и не роняют: не прочитались — отдаём одну сессию.
      if (opts && opts.profile === true && S.profileOf(service)) {
        const profile = await clientProfile(service)
        if (profile) return { ok: true, value: found.value, profile }
      }
      return { ok: true, value: found.value }
    }

    /** Все cookie `claude.ai` одним вызовом `cookies.getAll` (или поштучно по таблице, если `getAll` недоступен). */
    async function readClaudeCookies(url) {
      if (typeof cookies.getAll === 'function') {
        try {
          const all = await cookies.getAll({ url })
          if (Array.isArray(all)) return all
        } catch {
          /* переходим к чтению по именам */
        }
      }
      const fallback = []
      for (const name of Object.keys(S.CLAUDE_PROFILE_COOKIES)) {
        try {
          const c = await cookies.get({ url, name })
          if (c) fallback.push(c)
        } catch {
          /* пропускаем недоступную cookie */
        }
      }
      return fallback
    }

    /** Команда `cURL` для буфера обмена («Скопировать» у Claude в окне расширения). */
    async function claudeCurlForClipboard(sessionKey) {
      const list = await readClaudeCookies(S.CLAUDE_PROFILE_URL)
      const data = userAgent.data
      const platform = S.clientPlatform(data && data.platform, userAgent.platform)
      const languages = S.clientLanguages(userAgent.languages)
      let hints = null
      if (data && typeof data.getHighEntropyValues === 'function') {
        try {
          hints = S.uaHints(await data.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'uaFullVersion', 'fullVersionList']))
        } catch {
          hints = null
        }
      }
      return S.buildClaudeCurl({ sessionKey, cookies: list, platform, languages, hints })
    }

    /**
     * Сведения о вашем браузере для сервиса (`services.js`, «Сведения о браузере»): cookie, которые его сайт ставит сам, система, языки
     * браузера и — только где сайт сам их просит (`hints`, Claude) — подробности о системе и версии. `null` — ничего не нашли. Не хранится:
     * читается в момент нажатия.
     * ⚠️ Каждое значение cookie проходит `profileCookieValue` (только знаки, допустимые в cookie); значения не проверенного вида не берём.
     */
    async function clientProfile(service) {
      const spec = S.profileOf(service)
      if (!spec) return null
      const profile = {}
      try {
        if (service === 'claude') {
          const all = await readClaudeCookies(spec.url)
          const byName = new Map()
          for (const c of all) {
            if (!c || typeof c.name !== 'string') continue
            const val = S.profileCookieValue(c.value)
            if (!val) continue
            if (c.name === 'ajs_anonymous_id' && byName.has('ajs_anonymous_id') && String(byName.get('ajs_anonymous_id')).startsWith('claudeai.') && !val.startsWith('claudeai.')) {
              continue
            }
            byName.set(c.name, val)
          }
          for (const [name, field] of Object.entries(spec.cookies)) {
            const value = byName.get(name)
            if (value) profile[field] = value
          }
          const jar = S.claudeCookieJar(all)
          if (jar) profile.cookie_jar = jar
        } else {
          for (const [name, field] of Object.entries(spec.cookies)) {
            let cookie = null
            try {
              cookie = await cookies.get({ url: spec.url, name })
            } catch {
              cookie = null
            }
            const value = S.profileCookieValue(cookie && cookie.value)
            if (value) profile[field] = value
          }
        }
        const data = userAgent.data
        const platform = S.clientPlatform(data && data.platform, userAgent.platform)
        if (platform) profile.platform = platform
        const languages = S.clientLanguages(userAgent.languages)
        if (languages) profile.languages = languages
        if (spec.hints && data && typeof data.getHighEntropyValues === 'function') {
          try {
            Object.assign(profile, S.uaHints(await data.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'uaFullVersion', 'fullVersionList'])))
          } catch {
            /* браузер не отдал подробности — остаются cookie и система */
          }
        }
      } catch {
        return null
      }
      return Object.keys(profile).length ? profile : null
    }

    /**
     * Разогреть перед нажатием (курсор подошёл к кнопке передачи): у сервиса со страницей сессии — прочитать её
     * заранее, чтобы связь с сайтом уже стояла и само нажатие ждало меньше. ⚠️ Прочитанное НЕ оставляем: по нажатию
     * страница читается заново (сессию не храним). У cookie греть нечего — чтение мгновенное.
     * ⚠️⚠️ У Gemini (`cookies-all`) греть НЕЛЬЗЯ: страница с почтой — почти 900 КБ у Google, и каждый лишний запрос к нему
     * — повод для ответа 429, из-за которого 18.12.2026 нажатие не читало сессию. Первая сборка грела профиль Google на
     * каждое наведение (раз в двадцать секунд) и ещё раз читала его по нажатию; теперь почта читается один раз, по нажатию.
     */
    async function warm(service) {
      const spec = S.SERVICES[service]
      if (!spec) return
      if (spec.session.type === 'page') await readSession(service)
    }

    /** Вошли или вышли — всё, что помнили про сервис, читаем заново. */
    function forget(service) {
      if (service) {
        accounts.delete(service)
        known.delete(service)
        accountLists.delete(service)
      } else {
        accounts.clear()
        known.clear()
        accountLists.clear()
      }
    }

    return { status, peek, account, accountList, session, warm, forget }
  }

  const api = { createReader, ACCOUNT_TTL_MS }
  root.AstrumReader = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : self)
