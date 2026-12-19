// Скрипт на страницах нашего сайта: мост между страницей заказа и расширением.
//
// Страница говорит «этот заказ ждёт сессию Claude» → скрипт отвечает «расширение стоит, в Claude вошли» → человек
// нажимает кнопку передачи → скрипт читает сессию через фон и кладёт её в страницу. Дальше сессия идёт тем же
// путём, что вставленная руками: проверка формата и отправка — у формы заказа.
//
// ⚠️⚠️ Сессию кладём в страницу ТОЛЬКО по настоящему нажатию человека (`handoffTarget`, `isTrusted`) или
// по кнопке «Передать сессию» в окне расширения — и только того сервиса, которого ждёт заказ (`mayHandoff`).
// Сам скрипт страницы ничего не решает и ничего не помнит.
// ⚠️⚠️ Что перед нами страница заказа, решает не страница, а её адрес (`protocol.heard`, `current`): рассказ о
// «заказе» с любой другой страницы сайта не слушаем, и ушедшему со страницы заказу сессию не кладём. Страница заказа —
// `/order/<id>` на сайте магазина и `/a/<id>` (попытка активации по ключу) на поддомене активации.
// ⚠️ Общение со страницей — `window.postMessage` на свой же адрес: чужим окнам сообщение не уходит. Сама сессия —
// отдельным событием документа (`SESSION_EVENT`): сообщение окна слышат все его слушатели, а секрету это ни к чему.
// ⚠️ До нажатия странице — только «вошли / не вошли». Почта аккаунта (под маской) уходит ей лишь вслед за сессией
// (`router.js` сверяет, что сессию этой вкладке только что отдали).
// ⚠️⚠️ Подтверждение входа Google: окно проверки открывается ТОЛЬКО по настоящему нажатию (`confirmTarget`, `isTrusted`) на
// кнопку подтверждения и только пока заказ на странице в этапе «ждёт подтверждения» (`mayConfirm`); задание проверяет
// `protocol.confirmTaskOf` (страница проверки Google, адрес возврата — приложение Google). Адрес возврата — одноразовый
// код входа: странице он уходит событием документа (`CONFIRM_EVENT`), а не сообщением окна, и только тому заданию, которое
// эта страница сама открыла.
;(function (root) {
  'use strict'

  const api = root.browser || root.chrome
  const P = root.AstrumProtocol

  /**
   * Жив ли этот экземпляр. Расширение обновили или удалили при открытой странице — связь с фоном у старого скрипта
   * рвётся навсегда (`runtime.id` пропадает), а его слушатели остаются висеть на странице.
   */
  function alive() {
    try {
      return Boolean(api.runtime && api.runtime.id)
    } catch {
      return false
    }
  }

  // Подключили второй раз в ту же страницу (манифест и подключение после установки) — работает первый, пока он жив.
  const prev = root.__astrumExtContent
  if (prev && typeof prev.alive === 'function' && prev.alive()) return
  const me = { alive }
  root.__astrumExtContent = me

  const version = api.runtime.getManifest().version
  /**
   * Своя метка в отметке на странице. После обновления новая версия приходит в НОВУЮ область имён (переменных
   * старого скрипта она не видит) и ставит свою метку поверх — по ней старый скрипт понимает, что его сменили, и
   * уходит молча, а не объявляет странице «расширения больше нет».
   */
  const token = version + '/' + Math.random().toString(36).slice(2, 10)

  /** Что страница заказа рассказала о заказе (`protocol.heard`): сервис, который он ждёт, этап и подписи для окна. */
  let told = P.NO_ORDER

  /**
   * Заказ, о котором рассказала страница, — пока мы на ЕГО странице. Сайт меняет страницы без перезагрузки: ушли с
   * заказа — прежний рассказ больше не действует, даже если страница забыла об этом сказать.
   */
  function current() {
    return told.id && P.orderIdOf(window.location.pathname, window.location.hostname) === told.id ? told : P.NO_ORDER
  }

  function post(message) {
    window.postMessage(Object.assign({ astrum: P.MARK_EXT }, message), window.location.origin)
  }

  /** Отметка «расширение стоит» на корне страницы — по ней окно заказа рисует нужный шаг с первого кадра. */
  function mark() {
    const el = document.documentElement
    if (el) el.setAttribute(P.MARKER_ATTR, token)
    return Boolean(el)
  }

  /** Этот экземпляр умер: снимаем слушателей. Никто его не сменил (расширение удалили) — говорим странице. */
  function retire() {
    stopConfirming()
    window.removeEventListener('message', onPageMessage)
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('pointerover', onHover, true)
    if (root.__astrumExtContent === me) root.__astrumExtContent = null
    const el = document.documentElement
    if (!el || el.getAttribute(P.MARKER_ATTR) !== token) return
    el.removeAttribute(P.MARKER_ATTR)
    post({ type: 'gone' })
  }

  async function ask(message) {
    try {
      return await api.runtime.sendMessage(message)
    } catch {
      return null
    }
  }

  async function sendState() {
    const service = current().wants
    if (!service) return
    const answer = await ask({ type: 'status', services: [service] })
    const status = answer && answer.services ? answer.services[service] || null : null
    // Пока ждали фон, страница назвала другой сервис (или заказ ушёл с экрана) — прежний ответ ей не нужен.
    if (service !== current().wants) return
    post({ type: 'state', version, service, signedIn: status && typeof status.signedIn === 'boolean' ? status.signedIn : null })
  }

  /**
   * Сессия — странице: событием документа со своим именем, а не сообщением окна (его слышат все, кто слушает `message`).
   * `profile` — сведения о браузере (только если страница их просила и они у сервиса бывают): едут в том же событии, что сессия.
   */
  function deliver(service, value, profile) {
    const detail = profile && typeof profile === 'object' ? { service, value, profile } : { service, value }
    document.dispatchEvent(new CustomEvent(P.SESSION_EVENT, { detail: JSON.stringify(detail) }))
  }

  /** Заказ на этой странице ждёт сессию этого сервиса — прямо сейчас. */
  function waitsFor(service) {
    const now = current()
    return P.mayHandoff(service, now.wants, now.stage)
  }

  /**
   * Аккаунт, который покупатель выбрал в обёртке кнопки передачи этого сервиса (`protocol.accountChoiceOf`): `undefined` —
   * ничего не выбрано (основной), `{ index, mask }` — выбран другой, `null` — атрибуты негодные. Смотрим в момент передачи: и по
   * нажатию на странице, и по «Передать сессию» в окне расширения (там нажатия на странице нет).
   */
  function chosenAccount(service, clicked) {
    if (!P.wantsAccounts(service)) return undefined
    // По нажатию — обёртка, в которую попал человек; по просьбе окна расширения нажатия на странице нет — ищем обёртку сервиса.
    const el = clicked || document.querySelector('[' + P.HANDOFF_ATTR + '="' + service + '"]')
    return P.accountChoiceOf(el)
  }

  /** Передать: `{ ok: true }` или `{ ok: false, code }` — код окну расширения (странице отказ уходит сообщением). */
  async function handoff(service, clicked) {
    // Сразу — «беру»: страница знает, что нажатие услышано и сессия читается. Без этого слова она ждала бы вслепую
    // до двенадцати секунд — и когда читаем долго (ChatGPT), и когда нажатие не услышал никто (расширение обновили
    // при открытой странице): кнопка вставала и не двигалась.
    post({ type: 'taking', service })
    // ⚠️ Негодное название аккаунта — отказ, а не основной аккаунт (`bad_account`).
    const account = chosenAccount(service, clicked)
    if (account === null) {
      post({ type: 'fail', service, code: 'bad_account' })
      return { ok: false, code: 'bad_account' }
    }
    const answer = await ask({ type: 'session', service, profile: current().profile === true, ...(account ? { account } : {}) })
    if (!answer || !answer.ok) {
      const code = (answer && answer.code) || 'unavailable'
      post({ type: 'fail', service, code })
      // Аккаунты в браузере изменились: свежий список — вдогонку (нажатие было настоящим), и человек сразу выбирает заново.
      if (code === 'account_changed') void sendAccounts(service)
      return { ok: false, code }
    }
    // Пока читали сессию (у ChatGPT это запрос к его сайту), заказ ушёл с экрана — класть её уже некуда.
    if (!waitsFor(service)) return { ok: false, code: 'not_waiting' }
    deliver(service, answer.value, answer.profile)
    // Вслед за сессией — почта её аккаунта под маской: страница пишет «сессия получена · alex•••@gmail.com», и
    // человек видит, чей это аккаунт. Сессию ради почты не задерживаем: почта у части сервисов — запрос к сайту.
    // ⚠️ Отвечаем ВСЕГДА, и когда почту не узнали (`account: null`): страница держит на её месте заготовку и должна
    // знать, что ждать больше нечего.
    void ask({ type: 'account', service }).then((found) => {
      if (service !== current().wants) return
      post({ type: 'account', service, account: found && typeof found.account === 'string' && found.account ? found.account : null })
    })
    return { ok: true }
  }

  // ───── Подтверждение входа Google ─────

  /** Как часто спрашиваем фон «окно живо?» (и этим не даём служебному потоку уснуть): он засыпает через полминуты тишины. */
  const CONFIRM_PING_MS = 20 * 1000
  /** Окно, которое эта страница сейчас ждёт: `{ service, task, ping }`. */
  let confirming = null

  /** Заказ на этой странице ждёт подтверждения входа этого сервиса — прямо сейчас. */
  function waitsConfirm(service) {
    const now = current()
    return P.mayConfirm(service, now.wants, now.stage)
  }

  function stopConfirming() {
    if (confirming && confirming.ping) clearInterval(confirming.ping)
    confirming = null
  }

  /** Возврат Google — странице: событием документа со своим именем, как сессия (в нём одноразовый код входа). */
  function deliverConfirm(service, task, callback) {
    document.dispatchEvent(new CustomEvent(P.CONFIRM_EVENT, { detail: JSON.stringify({ service, task, callback }) }))
  }

  /** Окно не вышло или закрыто без возврата: странице — сообщением с причиной (секрета в нём нет). */
  function failConfirm(service, code) {
    stopConfirming()
    post({ type: 'confirm-fail', service, code })
  }

  /** Открыть окно проверки по заданию с кнопки. Ответ — окну расширения не нужен (кнопка только на странице). */
  async function confirmStart(service, task) {
    if (confirming && confirming.task.id === task.id) {
      // Нажали ту же кнопку ещё раз: окно уже открыто — фон просто поднимет его.
      void ask({ type: 'confirm', task })
      return
    }
    stopConfirming()
    confirming = { service, task, ping: null }
    // Сразу — «открываю»: страница знает, что нажатие услышано.
    post({ type: 'confirming', service })
    const answer = await ask({ type: 'confirm', task })
    if (!confirming || confirming.task.id !== task.id) return
    if (!answer || !answer.ok) {
      failConfirm(service, (answer && answer.code) || 'unavailable')
      return
    }
    // Пока окно открыто, раз в двадцать секунд спрашиваем, жив ли поток с окном: потерялся — честно говорим странице.
    confirming.ping = setInterval(async () => {
      if (!confirming || confirming.task.id !== task.id) return
      if (!alive()) {
        failConfirm(service, 'unavailable')
        return
      }
      const pong = await ask({ type: 'confirm-ping' })
      if (!confirming || confirming.task.id !== task.id) return
      if (!pong || pong.alive !== true) failConfirm(service, 'lost')
    }, CONFIRM_PING_MS)
  }

  /** Фон сообщает итог окна: `{ type: 'confirm-result', task, ok, callback | code }`. */
  function onConfirmResult(message) {
    const wait = confirming
    if (!wait || message.task !== wait.task.id) return
    const service = wait.service
    stopConfirming()
    // Страница за это время ушла со своего заказа или этап сменился — класть возврат уже некуда.
    if (!waitsConfirm(service)) return
    if (message.ok === true) {
      const callback = P.callbackOf(message.callback, wait.task)
      if (callback) {
        deliverConfirm(service, wait.task.id, callback)
        return
      }
      post({ type: 'confirm-fail', service, code: 'bad_return' })
      return
    }
    post({ type: 'confirm-fail', service, code: typeof message.code === 'string' ? message.code.slice(0, 24) : 'unavailable' })
  }

  /** Как часто будим фон по наведению на кнопку передачи. */
  const WARM_GAP_MS = 20 * 1000
  let warmedAt = 0

  /**
   * Курсор подошёл к кнопке передачи — будим фон и связь с сервисом заранее: фон между нажатиями спит, а у ChatGPT
   * сессия — запрос к его сайту. Сессию это не трогает: странице по наведению не уходит ничего.
   */
  function onHover(event) {
    const target = event && event.target
    const el = target && typeof target.closest === 'function' ? target.closest('[' + P.HANDOFF_ATTR + ']') : null
    const service = el ? P.serviceOrNull(el.getAttribute(P.HANDOFF_ATTR)) : null
    if (!service || !waitsFor(service) || !alive()) return
    const now = Date.now()
    if (now - warmedAt < WARM_GAP_MS) return
    warmedAt = now
    void ask({ type: 'warm', service })
  }

  /**
   * Человек нажал ссылку «Другой аккаунт Google» (настоящее нажатие внутри обёртки `data-astrum-accounts`): читаем список вошедших
   * аккаунтов и кладём странице их маски. Только пока заказ на странице ждёт сессию этого сервиса. Нет ответа — `list: null`.
   * ⚠️ Просьбы сообщением страницы здесь нет и быть не должно: список адресов отдаётся только по нажатию человека.
   */
  async function sendAccounts(rawService) {
    const service = P.serviceOrNull(rawService)
    if (!service || !P.wantsAccounts(service) || !waitsFor(service)) return
    const answer = await ask({ type: 'accounts', service })
    if (!waitsFor(service)) return
    const list = answer && answer.ok === true && Array.isArray(answer.list) ? answer.list.filter((mask) => typeof mask === 'string').slice(0, P.ACCOUNTS_MAX) : null
    post({ type: 'accounts', service, list })
  }

  function onPageMessage(event) {
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data
    if (!data || data.astrum !== P.MARK_PAGE || data.type !== 'hello') return
    if (!alive()) {
      retire()
      return
    }
    told = P.heard(data, window.location.pathname, window.location.hostname)
    // Этап сменился с «ждёт подтверждения» на другой — окно, которое ждали, больше не нужно: слушать его итог незачем.
    if (confirming && !waitsConfirm(confirming.service)) stopConfirming()
    mark() // страницу могли перерисовать с нуля — отметка на месте
    // Сразу — «я здесь»: чтобы понять, что расширение стоит, странице не нужно ждать сеть. Следом — вошли ли в сервис.
    // `heard` — принят ли рассказ о заказе: «нет» значит, что эту страницу расширение заказом не считает (версии
    // страницы и расширения разошлись), и кнопка передачи здесь не сработает — страница уйдёт на прежние шаги.
    // `accounts: true` — расширение умеет называть вошедшие в браузер аккаунты Google (выбор аккаунта): страница без этого слова не ждёт список.
    post({ type: 'here', version, heard: Boolean(told.wants), accounts: true })
    void sendState()
  }

  function onClick(event) {
    const asked = P.confirmTarget(event, Date.now())
    if (asked && waitsConfirm(asked.service)) {
      if (!alive()) {
        retire()
        return
      }
      void confirmStart(asked.service, asked.task)
      return
    }
    // Ссылка выбора аккаунта: «ждёт ли заказ сессию» решает сама отправка списка (она же зовётся вдогонку отказу).
    const listFor = P.accountsTarget(event)
    if (listFor) {
      if (!alive()) {
        retire()
        return
      }
      void sendAccounts(listFor)
      return
    }
    const service = P.handoffTarget(event)
    if (!service || !waitsFor(service)) return
    if (!alive()) {
      retire()
      return
    }
    const wrapper = event.target && typeof event.target.closest === 'function' ? event.target.closest('[' + P.HANDOFF_ATTR + ']') : null
    void handoff(service, wrapper)
  }

  window.addEventListener('message', onPageMessage)
  // Нажатие ловим на подъёме к документу раньше обработчиков страницы: кнопка может смениться, пока идёт запрос.
  document.addEventListener('click', onClick, true)
  document.addEventListener('pointerover', onHover, true)

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!sender || sender.id !== api.runtime.id || !message) return undefined
    if (message.type === 'order?') {
      const now = current()
      sendResponse({ wants: now.wants, stage: now.stage, order: now.order })
      return undefined
    }
    if (message.type === 'changed') {
      void sendState()
      return undefined
    }
    // Итог окна подтверждения входа — от фона (`confirm.js`).
    if (message.type === 'confirm-result') {
      onConfirmResult(message)
      return undefined
    }
    // «Передать сессию» в окне расширения: нажатие было там.
    if (message.type === 'handoff') {
      if (!waitsFor(message.service)) {
        sendResponse({ ok: false, code: 'not_waiting' })
        return undefined
      }
      handoff(message.service).then(sendResponse)
      return true
    }
    return undefined
  })

  // Скрипт стартует до разбора страницы (`document_start`): корня может ещё не быть — отметим, когда появится.
  if (!mark()) document.addEventListener('DOMContentLoaded', mark, { once: true })
  post({ type: 'ready', version })
})(typeof globalThis !== 'undefined' ? globalThis : self)
