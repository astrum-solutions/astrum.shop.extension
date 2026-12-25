// Общий язык «страница заказа ↔ расширение» и правила, кому и когда можно отдать сессию.
//
// Классический скрипт без зависимостей: его грузят фон, скрипт страницы и окно (общая область имён), а тесты —
// через `require`. Здесь только чистые функции: сеть, cookie и DOM — у вызывающих.
//
// ⚠️⚠️ Сессия — это вход в аккаунт покупателя. Правила её выдачи живут ЗДЕСЬ и больше нигде:
//   • `mayServe` — фон отвечает только своему скрипту на странице нашего сайта и своему окну;
//   • `handoffTarget` — скрипт страницы просит сессию только по НАСТОЯЩЕМУ нажатию человека на кнопку передачи;
//   • сервис — только из таблицы и только тот, который ждёт заказ на этой странице (`mayHandoff`);
//   • `heard` — что это страница заказа, расширение решает САМО, по её адресу, а не со слов страницы.
// Ослабить любое из четырёх — и любой скрипт на странице (реклама, метрика, чужая вставка) тихо заберёт вход.
//
// Здесь же — единственное, что окно узнаёт о ЧУЖОЙ вкладке: страница проверки личности Claude (`isVerifyPage`,
// `frontTabOf`, `pickWindow`). Только адрес вкладки перед глазами и только в момент, когда нажали значок.
;(function (root) {
  'use strict'

  /** Метки сообщений `window.postMessage`: чьё оно. */
  const MARK_PAGE = 'astrum-page'
  const MARK_EXT = 'astrum-ext'

  /** Кнопка передачи на странице заказа: `data-astrum-handoff="claude"`. */
  const HANDOFF_ATTR = 'data-astrum-handoff'

  /**
   * Событие документа, которым скрипт расширения кладёт сессию в страницу: `detail` — строка JSON `{ service, value }`.
   * ⚠️ Сессия идёт НЕ через `window.postMessage`, как остальные сообщения: сообщение окна получает каждый, кто слушает
   * `message`, — счётчик метрики, скрипты других расширений; событие со своим именем слышит только тот, кто на него
   * подписался (страница заказа).
   */
  const SESSION_EVENT = 'astrum-session'

  /**
   * Отметка «расширение стоит» на корне страницы нашего сайта (`<html data-astrum-ext="0.1.0">`): её ставит скрипт
   * страницы при старте. По ней окно заказа с первого кадра рисует нужный шаг, не дожидаясь ответа на `hello`.
   */
  const MARKER_ATTR = 'data-astrum-ext'

  /**
   * Кнопка «Открыть окно Google» на странице заказа: `data-astrum-confirm="gemini"`, а само задание (что открыть и куда
   * Google вернёт человека) — в соседних атрибутах `…-id`, `…-url`, `…-back`, `…-until`. По настоящему нажатию на неё
   * скрипт расширения открывает окно проверки Google и ловит возврат (`confirm.js`).
   */
  const CONFIRM_ATTR = 'data-astrum-confirm'

  /**
   * Событие документа, которым скрипт расширения кладёт в страницу возврат Google (`detail` — строка JSON `{ service, task,
   * callback }`). ⚠️ Тоже не `window.postMessage`: в адресе возврата — одноразовый код входа, а сообщение окна слышит каждый,
   * кто слушает `message`.
   */
  const CONFIRM_EVENT = 'astrum-confirm'

  /** Сервисы, у которых бывает «подтвердите вход» в окне Google. */
  const CONFIRM_SERVICES = ['gemini']

  /**
   * Выбор аккаунта Google (Gemini, 1.5.0): в браузере вошли в несколько аккаунтов, а расширение берёт cookie всех (Google
   * хранит вход общими cookie) и называет почтой основной. Список вошедших аккаунтов расширение читает по НАСТОЯЩЕМУ нажатию на
   * ссылку внутри обёртки `data-astrum-accounts="gemini"` (`accountsTarget`) и кладёт в страницу сообщением `accounts` — только
   * маски почты. ⚠️ Просить список сообщением страница не может и не должна уметь: адреса всех аккаунтов браузера (в том числе
   * рабочих) любой скрипт на странице (метрика, чужой код) получал бы без единого нажатия — тот же принцип, что у сессии.
   * Выбранный называется в обёртке кнопки передачи: `data-astrum-account="<номер>"` и `data-astrum-account-mask="<маска>"`.
   * Номер — место аккаунта в списке (у основного его нет: основной — когда атрибутов нет).
   * ⚠️ Почту выбранного аккаунта расширение перечитывает САМО и сверяет с маской, которую видела страница, — аккаунты
   * могли смениться между списком и нажатием, а чужой аккаунт в пакете хуже отказа.
   */
  const ACCOUNTS_ATTR = 'data-astrum-accounts'
  const ACCOUNT_ATTR = 'data-astrum-account'
  const ACCOUNT_MASK_ATTR = 'data-astrum-account-mask'
  /** Сколько аккаунтов читаем и предлагаем: больше шести в браузере не бывает у покупателей, а каждый — запрос к Google. */
  const ACCOUNTS_MAX = 6
  /** Сервисы, у которых аккаунт можно выбрать. */
  const ACCOUNT_SERVICES = ['gemini']
  /**
   * Маска почты: начало имени, «•••», при нужде — конец имени, адрес (`work•••@gmail.com`, у двойников — `work•••ar@gmail.com`).
   * Её делают `maskEmail` и `maskDistinct`, а проверяет `accountOk`; сверяет с настоящей почтой `maskMatches`.
   */
  const MASK_RE = /^([^\s@•]{1,8})•••([^\s@•]{0,64})@([^\s@•]{1,253})$/

  const SERVICE_IDS = ['claude', 'chatgpt', 'grok', 'higgsfield', 'gemini']

  /**
   * Сервисы, у которых вместе с сессией бывают сведения о браузере (что именно читаем — `services.js`, `PROFILE`). У Gemini их нет:
   * его сессия уходит как есть. Страница получит их, только если сама попросила (`heard`: `profile`).
   */
  const PROFILE_SERVICES = ['claude', 'chatgpt', 'grok', 'higgsfield']

  /** Страница просит сведения о браузере вместе с сессией этого сервиса — и они у него бывают. Только явное `true`. */
  function wantsProfile(flag, service) {
    return flag === true && PROFILE_SERVICES.includes(service)
  }

  /** Этап заказа, как его называет страница: ждёт сессию · сессия уже в форме · активация идёт · ждёт подтверждения входа. */
  const STAGES = ['need', 'have', 'running', 'confirm']

  function serviceOrNull(value) {
    return typeof value === 'string' && SERVICE_IDS.includes(value) ? value : null
  }

  /** Адреса сайта из шаблонов манифеста: `https://astrum.shop/*` → `https://astrum.shop`. Список адресов — один, в
   *  манифесте: сборка для разработки добавляет туда локальный сайт, и здесь его повторять не нужно. */
  function originsOf(matches) {
    const out = []
    for (const pattern of matches || []) {
      const origin = String(pattern).replace(/\/\*$/, '')
      if (/^https?:\/\/[^/*]+$/.test(origin) && !out.includes(origin)) out.push(origin)
    }
    return out
  }

  /**
   * Кто прислал сообщение фону: `'popup'` — своё окно, `'page'` — свой скрипт на странице нашего сайта, `null` —
   * чужой, ему не отвечаем вовсе.
   * `sender` — как его отдаёт браузер (`runtime.onMessage`); `selfId` — id расширения; `origins` — адреса нашего
   * сайта; `popupUrl` — адрес своего окна. Скрипт страницы — только верхний кадр вкладки нашего сайта.
   */
  function senderKind(sender, selfId, origins, popupUrl) {
    if (!sender || typeof sender !== 'object' || sender.id !== selfId) return null
    const url = typeof sender.url === 'string' ? sender.url : ''
    // Своё окно. Его адрес — адрес расширения: странице сайта такой не достанется, и встроить окно в чужую страницу
    // нельзя (в `web_accessible_resources` его нет).
    if (typeof popupUrl === 'string' && popupUrl && url.split(/[?#]/)[0] === popupUrl) return 'popup'
    if (!sender.tab || sender.frameId !== 0) return null
    let origin
    try {
      origin = new URL(url).origin
    } catch {
      return null
    }
    return origins.includes(origin) ? 'page' : null
  }

  /** Можно ли отвечать отправителю сообщения. */
  function mayServe(sender, selfId, origins, popupUrl) {
    return senderKind(sender, selfId, origins, popupUrl) !== null
  }

  /**
   * Сервис, который человек попросил передать этим нажатием, или `null`.
   * ⚠️⚠️ `isTrusted` — главное здесь: у события, созданного скриптом страницы (`el.click()`, `dispatchEvent`), он
   * `false`, и подделать его нельзя. Без этой сверки странице достаточно было бы «нажать» кнопку самой.
   */
  function handoffTarget(event) {
    if (!event || event.isTrusted !== true) return null
    const target = event.target
    const el = target && typeof target.closest === 'function' ? target.closest('[' + HANDOFF_ATTR + ']') : null
    if (!el) return null
    return serviceOrNull(el.getAttribute(HANDOFF_ATTR))
  }

  /**
   * Можно ли передать: сервис назван кнопкой (или окном), это тот самый, которого ждёт заказ на странице, и заказ
   * её именно ЖДЁТ (`need`). Сессия уже в форме или идёт включение — второй раз класть её некуда и незачем.
   */
  function mayHandoff(service, wants, stage) {
    return serviceOrNull(service) !== null && service === wants && stage === 'need'
  }

  /** Аккаунт у этого сервиса выбирают (Gemini). */
  function wantsAccounts(service) {
    return ACCOUNT_SERVICES.includes(service)
  }

  /**
   * Выбранный аккаунт — как его называют: `{ index, mask }` (номер 1…`ACCOUNTS_MAX - 1`, маска почты). Не тот вид — `null`.
   * ⚠️ Основной аккаунт — это «ничего не выбрано»: номер 0 сюда не приходит.
   */
  function accountOk(value) {
    if (!value || typeof value !== 'object') return null
    const index = value.index
    if (!Number.isInteger(index) || index < 1 || index >= ACCOUNTS_MAX) return null
    if (typeof value.mask !== 'string' || !MASK_RE.test(value.mask)) return null
    return { index, mask: value.mask }
  }

  /**
   * Подходит ли настоящая почта под маску, которую видел покупатель: адрес тот же, имя начинается и кончается так, как
   * показано (без наложения начала на конец). Так сверяем выбранный аккаунт при нажатии: страница называет маску, а почту
   * расширение читает само. ⚠️ Это сверка с тем, ЧТО ВИДЕЛ человек: аккаунт, у которого видимая часть та же, неотличим.
   * Поэтому список показывает такие аккаунты по-разному (`maskDistinct`).
   */
  function maskMatches(email, mask) {
    if (typeof email !== 'string' || typeof mask !== 'string') return false
    const m = MASK_RE.exec(mask)
    const at = email.indexOf('@')
    if (!m || at <= 0 || email.indexOf('@', at + 1) !== -1) return false
    const local = email.slice(0, at).toLowerCase()
    const head = m[1].toLowerCase()
    const tail = m[2].toLowerCase()
    return email.slice(at + 1).toLowerCase() === m[3].toLowerCase() && local.length >= head.length + tail.length && local.startsWith(head) && local.endsWith(tail)
  }

  /**
   * Что выбрал покупатель в обёртке кнопки передачи: `undefined` — ничего (основной аккаунт), `{ index, mask }` — выбран
   * другой, `null` — атрибуты есть, но негодные. ⚠️ Негодное — не «основной»: человек просил другой аккаунт, и молча отдать
   * ему основной нельзя — вызывающий отказывает (`bad_account`).
   */
  function accountChoiceOf(el) {
    if (!el || typeof el.getAttribute !== 'function') return undefined
    const index = el.getAttribute(ACCOUNT_ATTR)
    const mask = el.getAttribute(ACCOUNT_MASK_ATTR)
    if (index === null && mask === null) return undefined
    if (index === null || mask === null || !/^[0-9]{1,2}$/.test(index)) return null
    return accountOk({ index: Number(index), mask })
  }

  /**
   * Сервис, у которого человек этим нажатием попросил список аккаунтов (ссылка «Другой аккаунт Google» внутри обёртки
   * `data-astrum-accounts`), или `null`. ⚠️⚠️ `isTrusted`, как у `handoffTarget`: событие, созданное скриптом страницы, подделать
   * нельзя, а список адресов — не для скриптов.
   */
  function accountsTarget(event) {
    if (!event || event.isTrusted !== true) return null
    const target = event.target
    const el = target && typeof target.closest === 'function' ? target.closest('[' + ACCOUNTS_ATTR + ']') : null
    if (!el) return null
    const service = serviceOrNull(el.getAttribute(ACCOUNTS_ATTR))
    return service && wantsAccounts(service) ? service : null
  }

  // ───── Подтверждение входа Google ─────
  //
  // Сервис включения иногда просит подтвердить вход в аккаунт Google: страница заказа получает от сервера задание —
  // адрес проверки Google и адрес, на который Google вернёт человека, — и показывает кнопку. По НАСТОЯЩЕМУ нажатию на неё
  // расширение открывает окно проверки, ловит возврат и кладёт его в страницу. Пароль, коды и страницы Google расширение
  // не читает: ему нужен только адрес, на который Google вернул человека.
  //
  // ⚠️⚠️ Страница называет задание САМА, поэтому расширение проверяет его жёстко (`confirmTaskOf`): окно открывается
  // только на странице проверки входа Google (`accounts.google.com/embedded/setup/…`), а возврат принимается только на
  // адрес приложения самого Google (`com.google.sso.<клиент>:/authCallback`) и только тот, что назван в задании. Иначе
  // любой скрипт на странице открыл бы человеку чужую проверку и получил бы одноразовый код входа его аккаунта.

  /** Адрес проверки: страница встроенной проверки Google. */
  const CONFIRM_HOST = 'accounts.google.com'
  const CONFIRM_PATH = '/embedded/setup/'
  const CONFIRM_OAUTH_PATHS = ['/o/oauth2/auth', '/o/oauth2/v2/auth']
  /** Потолок длины адреса окна проверки (в хвосте `#igresponse` передаётся подпись сессии проверки, которая бывает длиннее 8 КБ). */
  const CONFIRM_URL_MAX = 65536
  /** Адрес возврата — приложение Google (`com.google.sso.<клиент>:/authCallback`); у него своя схема, и браузер его не открывает. */
  const CONFIRM_BACK = /^com\.google\.sso\.[A-Za-z0-9._-]{1,200}:\/authCallback$/
  const CONFIRM_ID = /^[A-Za-z0-9._:-]{1,128}$/
  /** Сколько окно можно держать открытым: не меньше полминуты и не больше пятнадцати минут; без срока — десять. */
  const CONFIRM_MIN_MS = 30 * 1000
  const CONFIRM_MAX_MS = 15 * 60 * 1000
  const CONFIRM_DEFAULT_MS = 10 * 60 * 1000
  /** Адрес, в котором есть пробелы, управляющие знаки или обратный слеш, — не наш: разбор у браузера и других разборщиков расходится. */
  const BAD_URL_CHARS = /[\\\x00-\x20\x7f-\x9f]/
  /** Внутри параметров запроса окна допускается обычный пробел (`new URL` кодирует его в `%20`), но управляющие знаки и `\` запрещены везде. */
  const BAD_URL_CTRL = /[\\\x00-\x1f\x7f-\x9f]/

  /** Сервис просит подтвердить вход прямо сейчас: назван кнопкой, это тот, что ждёт заказ, и заказ именно в этом этапе. */
  function mayConfirm(service, wants, stage) {
    return CONFIRM_SERVICES.includes(service) && service === wants && stage === 'confirm'
  }

  /** База адреса возврата — без запроса и фрагмента; не адрес приложения Google — `null`. */
  function confirmBackOf(value) {
    if (typeof value !== 'string') return null
    const base = value.trim().split(/[?#]/)[0]
    return CONFIRM_BACK.test(base) ? base : null
  }

  /**
   * Задание окна — как его понимает расширение: `{ id, url, back, until }` или `null`.
   * `raw` — `{ id, url, back, until }` со слов страницы: `back` — адрес возврата Google (можно с запросом, берём базу),
   * `until` — до какого момента ждать возврат (миллисекунды эпохи; не названо — десять минут). `nowMs` — «сейчас».
   */
  function confirmTaskOf(raw, nowMs) {
    if (!raw || typeof raw !== 'object') return null
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!CONFIRM_ID.test(id)) return null
    const url = typeof raw.url === 'string' ? raw.url.trim() : ''
    const head = url.split(/[?#]/)[0]
    if (!url || BAD_URL_CTRL.test(url) || head.includes(' ') || head.includes('/.') || /%2e/i.test(head)) return null
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    if (parsed.href.length > CONFIRM_URL_MAX) return null
    const pathOk = parsed.pathname.startsWith(CONFIRM_PATH) || CONFIRM_OAUTH_PATHS.includes(parsed.pathname)
    const ok =
      parsed.protocol === 'https:' &&
      parsed.hostname === CONFIRM_HOST &&
      parsed.port === '' &&
      parsed.username === '' &&
      parsed.password === '' &&
      pathOk
    if (!ok) return null
    const back = confirmBackOf(raw.back)
    if (!back) return null
    const base = Number.isFinite(nowMs) ? nowMs : Date.now()
    const given = Number(raw.until)
    const wanted = Number.isFinite(given) && given > 0 ? given : base + CONFIRM_DEFAULT_MS
    const until = Math.min(Math.max(wanted, base + CONFIRM_MIN_MS), base + CONFIRM_MAX_MS)
    return { id, url: parsed.href, back, until }
  }

  /**
   * Заголовок `User-Agent` для встроенной страницы проверки Google (`safarivc`), или `null`, если адрес в подмене не нуждается.
   * Эту страницу (`accounts.google.com/embedded/setup/…/safarivc`) Google отдаёт только устройствам Apple, а браузерам на
   * Windows, Linux и Android отвечает ошибкой 400. Версия iOS берётся из параметра `system_version` самой ссылки, чтобы
   * заголовок запроса совпадал с параметрами сессии проверки.
   */
  function confirmAgentOf(url) {
    if (typeof url !== 'string' || !url || url.length > CONFIRM_URL_MAX || BAD_URL_CTRL.test(url) || url.split(/[?#]/)[0].includes(' ')) return null
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    const fits =
      parsed.protocol === 'https:' &&
      parsed.hostname === CONFIRM_HOST &&
      parsed.port === '' &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.pathname.startsWith(CONFIRM_PATH) &&
      parsed.pathname.endsWith('/safarivc')
    if (!fits) return null
    const rawVer = parsed.searchParams.get('system_version') || ''
    const ver = /^\d{1,2}(?:\.\d{1,2}){1,2}$/.test(rawVer) ? rawVer.replace(/\./g, '_') : '18_5'
    return 'Mozilla/5.0 (iPhone; CPU iPhone OS ' + ver + ' like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'
  }

  function directCallbackOf(candidate, back) {
    if (typeof candidate !== 'string' || typeof back !== 'string') return null
    if (candidate.length > URL_MAX || BAD_URL_CHARS.test(candidate)) return null
    if (!candidate.startsWith(back)) return null
    const rest = candidate.slice(back.length)
    return rest === '' || rest[0] === '?' || rest[0] === '#' ? candidate : null
  }

  /**
   * На пути `safarivc` Google иногда ведёт к адресу приложения через свои промежуточные страницы
   * (`https://accounts.google.com/CheckCookie?…&continue=…/SafariVCRedirect?redirect_uri=…` и `/SafariVCRedirect?redirect_uri=…`),
   * где готовый адрес приложения с одноразовым кодом (`code` / `authorization_code`) лежит в `redirect_uri`. Если браузер
   * останавливается на промежуточной странице без перехода на схему приложения, достаём адрес приложения оттуда — и дальше
   * проверяем тем же `directCallbackOf` против базы задания.
   */
  function handoffCallbackOf(candidate) {
    if (typeof candidate !== 'string' || !candidate.startsWith('https://')) return null
    let u
    try {
      u = new URL(candidate)
    } catch {
      return null
    }
    const cleanGoogle = (parsed) =>
      parsed.protocol === 'https:' && parsed.hostname === CONFIRM_HOST && parsed.port === '' && parsed.username === '' && parsed.password === '' && parsed.hash === ''
    if (!cleanGoogle(u)) return null
    if (u.pathname === '/CheckCookie') {
      const continues = u.searchParams.getAll('continue')
      if (continues.length !== 1 || !continues[0]) return null
      try {
        u = new URL(continues[0])
      } catch {
        return null
      }
      if (!cleanGoogle(u) || u.pathname !== '/SafariVCRedirect') return null
    }
    if (u.pathname !== '/SafariVCRedirect') return null
    const redirects = u.searchParams.getAll('redirect_uri')
    if (redirects.length !== 1 || !redirects[0] || BAD_URL_CHARS.test(redirects[0])) return null
    let inner
    try {
      inner = new URL(redirects[0])
    } catch {
      return null
    }
    if (inner.hash !== '' || inner.searchParams.has('error')) return null
    const codes = [...inner.searchParams.getAll('code'), ...inner.searchParams.getAll('authorization_code')].filter((c) => c && c.trim())
    return codes.length === 1 ? redirects[0] : null
  }

  /**
   * Адрес возврата Google, если `candidate` — он: начинается с базы из задания, дальше — только запрос или фрагмент
   * (напрямую или внутри промежуточной страницы возврата `SafariVCRedirect` самого Google с готовым одноразовым кодом).
   * ⚠️ Не «похожий»: `com.google.sso.чужой:/authCallback` и `…/authCallbackX` — другой адрес, их странице не отдаём.
   */
  function callbackOf(candidate, task) {
    if (typeof candidate !== 'string' || !task || typeof task.back !== 'string') return null
    if (candidate.length > CONFIRM_URL_MAX || BAD_URL_CTRL.test(candidate)) return null
    const direct = directCallbackOf(candidate, task.back)
    if (direct) return direct
    if (BAD_URL_CHARS.test(candidate)) return null
    const unwrapped = handoffCallbackOf(candidate)
    return unwrapped ? directCallbackOf(unwrapped, task.back) : null
  }

  /**
   * Что нажал человек: `{ service, task }` — или `null`. Только настоящее нажатие (`isTrusted`, как у передачи сессии) на
   * кнопку подтверждения; задание берём из её атрибутов и проверяем (`confirmTaskOf`). Нет задания — кнопка ничего не открывает.
   */
  function confirmTarget(event, nowMs) {
    if (!event || event.isTrusted !== true) return null
    const target = event.target
    const el = target && typeof target.closest === 'function' ? target.closest('[' + CONFIRM_ATTR + ']') : null
    if (!el) return null
    const service = serviceOrNull(el.getAttribute(CONFIRM_ATTR))
    if (!service || !CONFIRM_SERVICES.includes(service)) return null
    const task = confirmTaskOf(
      {
        id: el.getAttribute(CONFIRM_ATTR + '-id'),
        url: el.getAttribute(CONFIRM_ATTR + '-url'),
        back: el.getAttribute(CONFIRM_ATTR + '-back'),
        until: el.getAttribute(CONFIRM_ATTR + '-until'),
      },
      nowMs
    )
    return task ? { service, task } : null
  }

  const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'

  /** Адрес страницы заказа на сайте: `/order/<id заказа>`. */
  const ORDER_PATH = new RegExp('^/order/' + UUID + '/?$', 'i')

  /**
   * Поддомен страницы активации по ключу (`activate.astrum.shop`): подписку продал другой магазин ключом, а включает её
   * наш магазин. У каждой попытки активации своя страница — `/a/<id попытки>`; попытка — такой же заказ, и о заказе со
   * страниц этого поддомена расширение слушает только по этому адресу. Поле для ключа, окно на сайте другого магазина и
   * демо там же — не заказ.
   */
  const ACTIVATION_HOST_PREFIX = 'activate.'
  const ACTIVATION_PATH = new RegExp('^/a/' + UUID + '/?$', 'i')

  /** Хост страницы — поддомен активации (`activate.astrum.shop`). */
  function isActivationHost(hostname) {
    return typeof hostname === 'string' && hostname.toLowerCase().startsWith(ACTIVATION_HOST_PREFIX)
  }

  /**
   * Id заказа по адресу его страницы (строчными); не страница заказа — `null`. На сайте магазина — `/order/<id>`, на
   * поддомене активации — `/a/<id>`, и только там: путь другого хоста не в счёт. Хост не назван — сайт магазина.
   */
  function orderIdOf(pathname, hostname) {
    const path = isActivationHost(hostname) ? ACTIVATION_PATH : ORDER_PATH
    const found = typeof pathname === 'string' ? path.exec(pathname) : null
    return found ? found[1].toLowerCase() : null
  }

  /**
   * Номер заказа, каким его видит покупатель («№5BCC256C»): первые восемь знаков id заглавными.
   * ⚠️ Тот же номер показывает сайт на странице заказа — в окне расширения он обязан совпадать.
   */
  function orderNoOf(id) {
    return typeof id === 'string' ? id.replace(/-/g, '').slice(0, 8).toUpperCase() : ''
  }

  function stageOrNull(value) {
    return typeof value === 'string' && STAGES.includes(value) ? value : null
  }

  /** Подписи заказа для окна — только строки ограниченной длины: это текст, а не разметка. Номер — свой, по адресу. */
  function cleanOrder(order, no) {
    if (!no) return null
    const from = order && typeof order === 'object' ? order : {}
    const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '')
    return { no, title: text(from.title, 60), plan: text(from.plan, 40), eta: text(from.eta, 60) }
  }

  /** Заказа на странице нет: ни сервиса, ни этапа, ни подписей. */
  const NO_ORDER = Object.freeze({ id: null, wants: null, stage: null, order: null, profile: false })

  /**
   * Что страница рассказала о заказе (`hello`), — как это понимает расширение: `{ id, wants, stage, order, profile }`.
   *
   * ⚠️⚠️ Слушаем рассказ ТОЛЬКО на странице заказа (`/order/<id>`; на поддомене активации — `/a/<id>`, `orderIdOf`) и
   * только о заказе из её адреса: страница называет id заказа сама, и он обязан совпасть с адресом. Номер для окна
   * считаем по адресу. `hostname` — хост страницы, на которой работает скрипт расширения (его не подделать).
   * Со слов страницы «заказом» однажды стал пример «Как это работает» на главной (10.11.2026, до публикации): он
   * рисует ту же форму заказа, рассказал о «заказе» без номера, и «Передать сессию» в окне расширения положила
   * настоящую сессию в этот пример. Расширение обновляется через магазин за дни, страница сайта — за минуты: ошибку
   * страницы оно обязано пережить само.
   * Незнакомый сервис или этап — тоже не заказ: окну нечего показать, кнопке нечего передавать.
   */
  function heard(data, pathname, hostname) {
    const id = orderIdOf(pathname, hostname)
    const order = id && data && typeof data === 'object' && data.order && typeof data.order === 'object' ? data.order : null
    if (!order || typeof order.id !== 'string' || order.id.toLowerCase() !== id) return NO_ORDER
    const wants = serviceOrNull(data.wants)
    const stage = stageOrNull(data.stage)
    if (!wants || !stage) return NO_ORDER
    // `profile` — страница просит вместе с сессией ещё и сведения о браузере (`wantsProfile`: Claude, ChatGPT, Grok, Higgsfield; только явное
    // `true`): без просьбы передача сессии их не получает.
    return { id, wants, stage, order: cleanOrder(order, orderNoOf(id)), profile: wantsProfile(data.profile, wants) }
  }

  /**
   * Какой заказ показать в окне: `answers` — что ответили открытые вкладки сайта (`{ tabId, active, wants, stage,
   * order }`). Сначала — заказ с вкладки перед глазами, на ЛЮБОМ этапе: окно открыли над ним, про него и говорим
   * («сессия уже в заказе», «включаем»). Иначе — заказ, которому нужна сессия, потом любой. Нет заказа — `null`, и
   * окно показывает список сервисов (подписи «заказа нет» у него нет: появится заказ — окно сменится).
   * ⚠️ Раньше первым шёл заказ, ждущий сессию, с любой вкладки: человек передал сессию, открыл окно над тем же
   * заказом — а оно звало «Передать сессию» в другую вкладку и уводило туда.
   * ⚠️ Заказ — только с номером (его ставит `heard` по адресу страницы): ответ без номера — не заказ.
   */
  function pickOrder(answers) {
    const live = (answers || []).filter((a) => a && serviceOrNull(a.wants) && stageOrNull(a.stage) && a.order && typeof a.order.no === 'string' && a.order.no)
    return live.find((a) => a.active) || live.find((a) => a.stage === 'need') || live[0] || null
  }

  /**
   * Вид пропуска: `ready` — готова к передаче · `off` — не вошли · `have` — сессия в заказе, осталось нажать
   * «Включить» · `running` — активация идёт · `confirm` — нужно подтвердить вход в Google (кнопка на странице заказа) · `wait` — ещё читаем, вошёл ли человек (`reading`): ни «готова», ни «не
   * вошли» сказать нельзя, окно рисует заготовку. «Не знаем» после полного ответа — как «не вошли»: кнопка ведёт войти.
   */
  function passState(stage, signedIn, reading) {
    if (stage === 'confirm') return 'confirm'
    if (stage === 'running') return 'running'
    if (stage === 'have') return 'have'
    if (signedIn == null && reading) return 'wait'
    return signedIn ? 'ready' : 'off'
  }

  // ───── Страница проверки личности Claude ─────
  //
  // Вторая вещь, которую умеет окно: если нажали значок на странице проверки личности Claude, оно предлагает пройти её
  // за человека и по кнопке открывает оформление услуги на сайте магазина. Окну для этого нужен ТОЛЬКО адрес вкладки
  // перед глазами.
  // ⚠️⚠️ Права — одно: `activeTab`. Браузер даёт его на ту вкладку, где нажали значок, и только пока человек остаётся
  // на этой странице; доступа к сайту Anthropic у расширения нет и быть не должно. Окно читает у вкладки только адрес:
  // не хранит его, никуда не шлёт, содержимое страницы не читает и не меняет.

  /** Страница проверки: `https://portal.anthropic.com/verify` и всё под ней (`/verify/…`). */
  const VERIFY_HOST = 'portal.anthropic.com'
  const VERIFY_PATH = '/verify'
  /** Длиннее — не наш случай и не стоит разбора: настоящий адрес страницы проверки заведомо короче. */
  const URL_MAX = 8192

  /**
   * Куда ведёт «Пройти за меня»: оформление услуги на сайте магазина. Человек уже на странице проверки, поэтому вид
   * «на портале» выбран заранее (`kyc_mode=portal`); остальное — оплата и данные — на самом сайте. В адресе нет ни
   * адреса вкладки, с которой пришли, ни чего-либо о человеке. Ссылка одна — здесь.
   */
  const KYC_CHECKOUT_URL = 'https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal'

  /**
   * Где лежит открытый код расширения: туда ведёт «Открытый код ›» в окне «Как это устроено». Адрес стоит ЗДЕСЬ, а не в
   * `homepage_url` манифеста: у Chrome-сборки `homepage_url` — страница расширения в магазине, потому что по нему браузер ведёт
   * имя расширения в меню значка (правый щелчок), и оно, как у любого расширения из магазина, открывает магазин, а не код.
   */
  const REPO_URL = 'https://github.com/astrum-solutions/astrum.shop.extension'

  /**
   * Адрес вкладки — страница проверки личности Claude?
   *
   * ⚠️⚠️ Сверяем РАЗОБРАННЫЙ адрес, а не начало строки: `https://portal.anthropic.com.evil.test/verify` и
   * `https://evilportal.anthropic.com/verify` «начинаются правильно», как и адрес, где `portal.anthropic.com` стоит на
   * месте логина перед чужим хостом, — он ведёт на другой сайт.
   * Нужны все пять условий разом: схема `https`, хост ровно `portal.anthropic.com`, порт по умолчанию, в адресе нет
   * пользователя и пароля, путь — `/verify` или `/verify/…` (`/verifyx` и `/verify.html` — не наша страница).
   * Символы, по которым разбор у браузера и у других разборщиков расходится (обратный слеш — браузер читает его как «/»,
   * пробелы и управляющие знаки — молча выбрасывает из середины адреса), — отказ ещё до разбора.
   * Не строка или слишком длинная строка — тоже «нет». Окно в этом случае остаётся списком сервисов.
   */
  function isVerifyPage(url) {
    if (typeof url !== 'string' || url.length === 0 || url.length > URL_MAX) return false
    if (/[\\\x00-\x20\x7f-\x9f]/.test(url)) return false
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return false
    }
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === VERIFY_HOST &&
      parsed.port === '' &&
      parsed.username === '' &&
      parsed.password === '' &&
      (parsed.pathname === VERIFY_PATH || parsed.pathname.startsWith(VERIFY_PATH + '/'))
    )
  }

  /**
   * Вкладка перед глазами — по ответу `tabs.query({ active: true, lastFocusedWindow: true })`: ТОЛЬКО первая и только её
   * номер и адрес. Других вкладок окно не перебирает и чужих адресов не читает. Адрес — строка или `null`: без права на
   * вкладку (расширение открыли не нажатием на значок, нет права `activeTab`) браузер его не отдаёт.
   */
  function frontTabOf(tabs) {
    const tab = Array.isArray(tabs) ? tabs[0] : null
    if (!tab || typeof tab !== 'object') return { id: null, url: null }
    return { id: Number.isInteger(tab.id) ? tab.id : null, url: typeof tab.url === 'string' ? tab.url : null }
  }

  /**
   * Какое окно показать: `'pass'` — пропуск заказа · `'verify'` — предложение на странице проверки Claude · `'list'` —
   * список сервисов. `frontUrl` — адрес вкладки перед глазами, `picked` — ответ `pickOrder` (`active` у него — заказ на
   * вкладке перед глазами).
   * Порядок: заказ на вкладке перед глазами → страница проверки перед глазами → заказ в другой вкладке → список.
   * ⚠️ Страница проверки перед глазами важнее заказа в соседней вкладке: человек смотрит на неё, а не на заказ.
   */
  function pickWindow(frontUrl, picked) {
    if (picked && picked.active) return 'pass'
    if (isVerifyPage(frontUrl)) return 'verify'
    return picked ? 'pass' : 'list'
  }

  /** Почта под маской — так же её маскирует сайт на странице заказа. */
  function maskEmail(email) {
    if (typeof email !== 'string' || !email) return null
    const at = email.indexOf('@')
    if (at <= 0) return null
    const local = email.slice(0, at)
    const keep = Math.max(1, Math.min(4, Math.floor(local.length / 2)))
    return local.slice(0, keep) + '•••' + email.slice(at)
  }

  /**
   * Маски почт одного списка, попарно различимые: обычная маска (`maskEmail`), а у тех, у кого она совпала, — ещё и конец имени,
   * по символу за круг, пока не разойдутся (`ivan.petrov` и `ivan.worker` на одном домене иначе стали бы двумя одинаковыми строками).
   * ⚠️ Покупатель различает аккаунты ТОЛЬКО по этой подписи: две одинаковые строки — это выбор наугад.
   */
  function maskDistinct(emails) {
    const parts = emails.map((email) => {
      const at = typeof email === 'string' ? email.indexOf('@') : -1
      return at > 0 ? { local: email.slice(0, at), rest: email.slice(at) } : null
    })
    const keep = parts.map((part) => (part ? Math.max(1, Math.min(4, Math.floor(part.local.length / 2))) : 0))
    const tail = parts.map(() => 0)
    const build = (i) => {
      const part = parts[i]
      return part ? part.local.slice(0, keep[i]) + '•••' + (tail[i] ? part.local.slice(-tail[i]) : '') + part.rest : null
    }
    for (let round = 0; round <= 64; round++) {
      const masks = parts.map((_, i) => build(i))
      const groups = new Map()
      masks.forEach((mask, i) => {
        if (mask !== null) groups.set(mask, [...(groups.get(mask) || []), i])
      })
      let grew = false
      for (const members of groups.values()) {
        if (members.length < 2) continue
        for (const i of members) {
          if (keep[i] + tail[i] < parts[i].local.length) {
            tail[i] += 1
            grew = true
          }
        }
      }
      if (!grew) return masks
    }
    return parts.map((_, i) => build(i))
  }

  /** Значение по пути в разобранном JSON: `['user', 'email']`. */
  function dig(value, path) {
    let cur = value
    for (const key of path) {
      if (!cur || typeof cur !== 'object') return undefined
      cur = cur[key]
    }
    return cur
  }

  const api = {
    MARK_PAGE,
    MARK_EXT,
    HANDOFF_ATTR,
    MARKER_ATTR,
    SESSION_EVENT,
    SERVICE_IDS,
    PROFILE_SERVICES,
    wantsProfile,
    STAGES,
    serviceOrNull,
    stageOrNull,
    CONFIRM_ATTR,
    CONFIRM_EVENT,
    CONFIRM_SERVICES,
    CONFIRM_URL_MAX,
    ACCOUNTS_ATTR,
    ACCOUNT_ATTR,
    ACCOUNT_MASK_ATTR,
    ACCOUNTS_MAX,
    wantsAccounts,
    accountOk,
    accountsTarget,
    maskMatches,
    maskDistinct,
    accountChoiceOf,
    mayConfirm,
    confirmBackOf,
    confirmTaskOf,
    confirmAgentOf,
    callbackOf,
    confirmTarget,
    originsOf,
    senderKind,
    mayServe,
    handoffTarget,
    mayHandoff,
    isActivationHost,
    orderIdOf,
    orderNoOf,
    cleanOrder,
    NO_ORDER,
    heard,
    pickOrder,
    passState,
    VERIFY_HOST,
    VERIFY_PATH,
    KYC_CHECKOUT_URL,
    REPO_URL,
    isVerifyPage,
    frontTabOf,
    pickWindow,
    maskEmail,
    dig,
  }
  root.AstrumProtocol = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : self)
