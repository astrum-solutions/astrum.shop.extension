// Окно подтверждения входа Google: открывает окно проверки по заданию страницы заказа и ловит, куда Google вернул человека.
//
// Зачем. Сервис включения иногда просит подтвердить вход в аккаунт Google (новое устройство, «это вы?»). Проверка идёт
// на странице Google, а в конце Google «возвращает» человека на адрес приложения (`com.google.sso.<клиент>:/authCallback?…`):
// у такого адреса своя схема, браузер его не открывает, и страница сайта увидеть его не может — окно, которое она открыла,
// ей не принадлежит. Этот адрес и нужен сервису. Видит его только код внутри браузера — расширение.
//
// Что делает расширение — и только это:
//  • по настоящему нажатию на кнопку страницы заказа открывает окно по ПРОВЕРЕННОМУ заданию (`protocol.confirmTaskOf`:
//    страница проверки Google, адрес возврата — приложение Google, срок);
//  • следит за ответами и переходами ЭТОГО окна и ищет в них адрес возврата, названный в задании (`protocol.callbackOf`);
//  • нашло — закрывает окно и отдаёт адрес странице заказа, которая нажала кнопку; не нашло — окно закрыли или срок вышел —
//    отвечает странице причиной. Пароль, коды и содержимое страниц Google оно не читает и не хранит: смотрит только адреса.
//
// ⚠️⚠️ Адрес возврата — одноразовый код входа в аккаунт человека. Он уходит ТОЛЬКО странице, которая открыла окно, и
// только событием документа (`content.js`); в журнал расширения не попадает (в журнале — лишь схема, хост и путь без
// запроса). Окно одно за раз: второе задание закрывает первое.
// ⚠️⚠️ Все слушатели браузера подключены ТОЛЬКО пока окно проверки открыто (`attach` / `detach`): вне проверки расширение
// не получает ни ответов страниц Google, ни их заголовков — это же заявлено в политике конфиденциальности (п. 2.6).
// ⚠️ Как Google возвращает человека — ответом сервера (перенаправление) или переходом самой страницы, — браузеру видно по-
// разному, поэтому адрес ищем несколькими путями; первый же подошедший и есть возврат (проверено в настоящем Chrome на
// подставной странице: семь способов возврата — все ловятся без права `webNavigation`):
//   1. ответы сети (`webRequest`: `onBeforeRedirect`, заголовок `Location`) — перенаправление сервера;
//   2. адрес вкладки окна (`tabs.onUpdated`) — переходы по обычным страницам Google;
//   3. скрипт окна (`watch.js`, событие `navigate` страницы) — переход самой страницы на адрес приложения; подключается к
//      страницам Google на время проверки С НАЧАЛА загрузки (`scripting.registerContentScripts`, `document_start`): страница,
//      которая уводит на адрес приложения сразу при открытии, иначе успевает раньше скрипта (так терялся возврат через
//      промежуточную страницу Google);
//   4. переходы браузера (`webNavigation`) — только если право есть: в магазинной сборке его НЕТ (предупреждение при установке
//      «Чтение истории»), оно бывает лишь в диагностической (`pack.mjs --diag`) — по ней видно, какой путь сработал на деле.
// ⚠️ Служебный поток браузера засыпает через полминуты тишины и забывает окно: пока человек проходит проверку, страница
// заказа раз в двадцать секунд спрашивает «окно живо?» (`alive`), и этим же поток не даёт уснуть.
;(function (root) {
  'use strict'

  const P = root.AstrumProtocol || require('./protocol.js')

  /** Размер окна проверки: узкое, как у страницы Google на телефоне. */
  const WINDOW = { width: 520, height: 780 }
  /** Сколько последних адресов (только схема, хост и путь) помним в журнале для разбора. */
  const SEEN_MAX = 40
  /** За чем следим в сети и куда подключаем скрипт окна: страницы Google. */
  const WATCH_URLS = ['https://*.google.com/*']
  const WATCH_ID = 'astrum-confirm-watch'
  /** Временное правило заголовков только для вкладки окна проверки (`safarivc` отвечает 400 настольным браузерам не от Apple). */
  const HEADER_RULE_ID = 1
  const DESKTOP_HEADERS = [
    'sec-ch-ua',
    'sec-ch-ua-arch',
    'sec-ch-ua-bitness',
    'sec-ch-ua-form-factors',
    'sec-ch-ua-full-version',
    'sec-ch-ua-full-version-list',
    'sec-ch-ua-mobile',
    'sec-ch-ua-model',
    'sec-ch-ua-platform',
    'sec-ch-ua-platform-version',
    'sec-ch-ua-wow64',
    'x-chrome-id-consistency-request',
    'x-chrome-connected',
  ]
  const RULE_TYPES = [
    'main_frame',
    'sub_frame',
    'stylesheet',
    'script',
    'image',
    'font',
    'object',
    'xmlhttprequest',
    'ping',
    'csp_report',
    'media',
    'websocket',
    'other',
  ]

  /** Адрес без запроса и фрагмента — для журнала: в запросе одноразовый код. */
  function shapeOf(url) {
    if (typeof url !== 'string') return ''
    try {
      const parsed = new URL(url)
      return parsed.protocol + '//' + parsed.host + parsed.pathname
    } catch {
      return url.split(/[?#]/)[0].slice(0, 120)
    }
  }

  /**
   * `deps`: `api` — `chrome`/`browser`; `notify(tabId, message)` — сказать вкладке (результат); `log(kind, shape)` — журнал
   * для разбора (по умолчанию молчит); `now`, `setTimeout`, `clearTimeout` — подмена для тестов.
   */
  function createConfirm(deps) {
    const { api, notify } = deps
    const log = deps.log || (() => undefined)
    const now = deps.now || Date.now
    const setTimer = deps.setTimeout || setTimeout
    const clearTimer = deps.clearTimeout || clearTimeout

    /** Окно, которое открыто сейчас: `{ task, opener, windowId, tabId, timer, seen }`. */
    let flow = null
    /** Подключённые слушатели: `[событие, обработчик]` — чтобы отключить ровно их. */
    const hooks = []

    function listen(event, handler, ...extra) {
      if (!event || typeof event.addListener !== 'function') return
      event.addListener(handler, ...extra)
      hooks.push([event, handler])
    }

    function detach() {
      for (const [event, handler] of hooks.splice(0)) {
        try {
          event.removeListener(handler)
        } catch {
          /* уже отключён */
        }
      }
    }

    /**
     * Подключить скрипт окна (`watch.js`) к страницам Google с начала их загрузки — пока идёт проверка. Нельзя — идём без него:
     * остальные пути (сеть, адрес вкладки) работают сами. Прежняя запись (поток засыпал посреди проверки) снимается первой.
     */
    async function watchOn() {
      if (!api.scripting || typeof api.scripting.registerContentScripts !== 'function') return
      try {
        await api.scripting.unregisterContentScripts({ ids: [WATCH_ID] })
      } catch {
        /* записи не было */
      }
      try {
        await api.scripting.registerContentScripts([
          { id: WATCH_ID, matches: WATCH_URLS, js: ['watch.js'], runAt: 'document_start', allFrames: true, persistAcrossSessions: false },
        ])
      } catch {
        /* не вышло — остальные пути остаются */
      }
    }

    function watchOff() {
      if (!api.scripting || typeof api.scripting.unregisterContentScripts !== 'function') return
      try {
        const done = api.scripting.unregisterContentScripts({ ids: [WATCH_ID] })
        if (done && typeof done.catch === 'function') done.catch(() => undefined)
      } catch {
        /* нечего снимать */
      }
    }

    /**
     * Включить временное правило заголовков ТОЛЬКО для вкладки окна проверки (`tabIds: [tabId]`): встроенную страницу
     * `accounts.google.com/embedded/setup/v2/safarivc` Google открывает лишь с мобильным `User-Agent` iOS, а настольным
     * браузерам на Windows и Linux отвечает ошибкой 400. Чужие вкладки правило не затрагивает и снимается при закрытии окна.
     */
    async function headersOn(tabId, agent) {
      if (!agent || typeof tabId !== 'number') return false
      if (!api.declarativeNetRequest || typeof api.declarativeNetRequest.updateSessionRules !== 'function') return false
      const requestHeaders = [
        { header: 'user-agent', operation: 'set', value: agent },
        ...DESKTOP_HEADERS.map((header) => ({ header, operation: 'remove' })),
      ]
      try {
        await api.declarativeNetRequest.updateSessionRules({
          removeRuleIds: [HEADER_RULE_ID],
          addRules: [
            {
              id: HEADER_RULE_ID,
              priority: 1,
              action: { type: 'modifyHeaders', requestHeaders },
              condition: { tabIds: [tabId], requestDomains: ['google.com'], resourceTypes: RULE_TYPES },
            },
          ],
        })
        return true
      } catch {
        return false
      }
    }

    function headersOff() {
      if (!api.declarativeNetRequest || typeof api.declarativeNetRequest.updateSessionRules !== 'function') return
      try {
        const done = api.declarativeNetRequest.updateSessionRules({ removeRuleIds: [HEADER_RULE_ID] })
        if (done && typeof done.catch === 'function') done.catch(() => undefined)
      } catch {
        /* нечего снимать */
      }
    }

    // Поток засыпает и просыпается заново: записи прежней проверки, если остались, больше никому не нужны.
    watchOff()
    headersOff()

    /** Закрыть окно и сказать вкладке-хозяину итог. Второй раз на тот же поток не срабатывает. */
    function finish(result, quiet) {
      const current = flow
      if (!current) return
      flow = null
      clearTimer(current.timer)
      detach()
      watchOff()
      headersOff()
      if (current.windowId !== null) {
        try {
          const closing = api.windows.remove(current.windowId)
          if (closing && typeof closing.catch === 'function') closing.catch(() => undefined)
        } catch {
          /* окно уже закрыто */
        }
      }
      if (!quiet) {
        try {
          notify(current.opener, Object.assign({ type: 'confirm-result', task: current.task.id }, result))
        } catch {
          /* вкладку закрыли — говорить некому */
        }
      }
    }

    function remember(kind, url) {
      if (!flow) return
      const shape = shapeOf(url)
      flow.seen.push(kind + ' ' + shape)
      if (flow.seen.length > SEEN_MAX) flow.seen.shift()
      log(kind, shape)
    }

    /** Подошёл ли адрес под возврат; только события вкладки ЭТОГО окна. */
    function look(kind, tabId, url) {
      if (!flow || tabId !== flow.tabId || typeof url !== 'string') return
      remember(kind, url)
      const callback = P.callbackOf(url, flow.task)
      if (callback) finish({ ok: true, callback }, false)
    }

    /** Подключить слушатели браузера на время проверки. */
    function attach() {
      // 1. Ответ-перенаправление Google на адрес приложения: адрес — в `redirectUrl` и в заголовке `Location`. Только
      // наблюдение: ни блокировки, ни правки запросов; из ответа берём один адрес и только у вкладки своего окна.
      listen(api.webRequest && api.webRequest.onBeforeRedirect, (d) => look('redirect', d && d.tabId, d && d.redirectUrl), { urls: WATCH_URLS })
      listen(
        api.webRequest && api.webRequest.onHeadersReceived,
        (d) => {
          if (!flow || !d || d.tabId !== flow.tabId) return
          const found = (d.responseHeaders || []).find((h) => h && String(h.name).toLowerCase() === 'location')
          if (found && found.value) look('location', d.tabId, found.value)
        },
        { urls: WATCH_URLS },
        ['responseHeaders']
      )
      // 2. Адрес вкладки окна.
      listen(api.tabs && api.tabs.onUpdated, (tabId, change) => {
        if (change && typeof change.url === 'string') look('tab', tabId, change.url)
      })
      // 3. Адрес приложения, о котором сказал скрипт окна (`watch.js`): только от своего скрипта в ЭТОМ окне.
      listen(api.runtime && api.runtime.onMessage, (message, sender) => {
        if (!flow || !message || message.type !== 'confirm-nav' || typeof message.url !== 'string') return undefined
        if (!sender || sender.id !== api.runtime.id || !sender.tab) return undefined
        look('page', sender.tab.id, message.url)
        return undefined
      })
      // 4. Переходы браузера — только у диагностической сборки (права `webNavigation` в магазинной нет).
      listen(api.webNavigation && api.webNavigation.onBeforeNavigate, (d) => d && d.frameId === 0 && look('nav:start', d.tabId, d.url))
      listen(api.webNavigation && api.webNavigation.onErrorOccurred, (d) => d && d.frameId === 0 && look('nav:error', d.tabId, d.url))
      // Окно закрыли, не дойдя до возврата.
      listen(api.windows && api.windows.onRemoved, (windowId) => {
        if (flow && flow.windowId !== null && windowId === flow.windowId) {
          flow.windowId = null
          finish({ ok: false, code: 'closed' }, false)
        }
      })
      // Страницу заказа закрыли — окно проверки больше никому не нужно, говорить некому.
      listen(api.tabs && api.tabs.onRemoved, (tabId) => {
        if (flow && tabId === flow.opener) finish(null, true)
      })
    }

    /**
     * Открыть окно по заданию страницы (`raw` — `{ id, url, back, until }`) для вкладки `opener`.
     * -> `{ ok: true }` или `{ ok: false, code }`: `bad_task` — задание не наше (чужая страница, чужой адрес возврата),
     * `unavailable` — браузер окно не открыл.
     */
    async function start(opener, raw) {
      const task = P.confirmTaskOf(raw, now())
      if (!task || typeof opener !== 'number') return { ok: false, code: 'bad_task' }
      if (flow) {
        // То же задание с той же страницы — просто поднимаем окно; иное — старое закрываем.
        if (flow.task.id === task.id && flow.opener === opener && flow.windowId !== null) {
          try {
            await api.windows.update(flow.windowId, { focused: true })
          } catch {
            /* окно закрылось — слушатель его уже убрал */
          }
          return { ok: true, again: true }
        }
        finish({ ok: false, code: 'replaced' }, false)
      }
      await watchOn()
      const agent = P.confirmAgentOf(task.url)
      const rewriteTab = Boolean(
        agent &&
          api.declarativeNetRequest &&
          typeof api.declarativeNetRequest.updateSessionRules === 'function' &&
          api.tabs &&
          typeof api.tabs.update === 'function'
      )
      let created
      try {
        created = await api.windows.create({
          url: rewriteTab ? 'about:blank' : task.url,
          type: 'popup',
          width: WINDOW.width,
          height: WINDOW.height,
          focused: true,
        })
      } catch {
        watchOff()
        return { ok: false, code: 'unavailable' }
      }
      const tab = created && Array.isArray(created.tabs) ? created.tabs[0] : null
      if (!created || typeof created.id !== 'number' || !tab || typeof tab.id !== 'number') {
        if (created && typeof created.id === 'number') {
          try {
            await api.windows.remove(created.id)
          } catch {
            /* уже нет */
          }
        }
        watchOff()
        return { ok: false, code: 'unavailable' }
      }
      flow = {
        task,
        opener,
        windowId: created.id,
        tabId: tab.id,
        seen: [],
        timer: setTimer(() => finish({ ok: false, code: 'timeout' }, false), Math.max(1000, task.until - now())),
      }
      attach()
      if (rewriteTab) {
        await headersOn(tab.id, agent)
        // Если окно успели закрыть, пока ставилось правило, переход уже не нужен.
        if (!flow || flow.tabId !== tab.id) {
          headersOff()
          return { ok: false, code: 'unavailable' }
        }
        try {
          await api.tabs.update(tab.id, { url: task.url })
        } catch {
          finish(null, true)
          return { ok: false, code: 'unavailable' }
        }
      }
      return { ok: true }
    }

    /** Окно этой вкладки ещё живо: страница спрашивает раз в двадцать секунд (и так держит служебный поток живым). */
    function alive(opener) {
      return Boolean(flow) && flow.opener === opener
    }

    /** Адреса, которые видели в окне (схема, хост, путь): для разбора, когда возврат не поймали. */
    function seen() {
      return flow ? flow.seen.slice() : []
    }

    return { start, alive, seen, finish }
  }

  const api = { createConfirm, shapeOf, WINDOW, WATCH_ID, WATCH_URLS, HEADER_RULE_ID, DESKTOP_HEADERS }
  root.AstrumConfirm = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : self)
