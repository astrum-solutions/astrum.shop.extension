// Окно подтверждения входа Google: что фон открывает, откуда принимает адрес возврата и когда молчит.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EXT_ID, fakeEvent, load, plain, settle } from './_harness.mjs'

const GOOGLE_URL = 'https://accounts.google.com/embedded/setup/v2/safarivc?ltmpl=mail&as=' + 'x'.repeat(2300)
const APP_BACK = 'com.google.sso.532713016892-ev29m8tv9gejefcvvv1o3coj5bhkc1ar:/authCallback'
const SECRET = APP_BACK + '?login=code&code=4%2F0AbCdEf-SECRET'
const OPENER = 11
const WINDOW_ID = 77
const POPUP_TAB = 501
const OTHER_TAB = 999
const NOW = 1_000_000

const rawTask = (over = {}) => ({ id: 'AUTH-1', url: GOOGLE_URL, back: APP_BACK + '?login=code', until: NOW + 120_000, ...over })

/**
 * Подставной браузер и окно подтверждения в нём. `calls` — порядок вызовов браузера, `notified` — что фон сказал вкладкам,
 * `logs` — журнал для разбора, `events` — события браузера (`live()` — сколько слушателей подключено прямо сейчас).
 */
function mount({ create, scripting = true, webRequest = true, webNavigation = false } = {}) {
  const calls = []
  const notified = []
  const logs = []
  const timers = []
  const clock = { t: NOW }
  const events = {
    reqRedirect: fakeEvent(),
    reqHeaders: fakeEvent(),
    tabUpdated: fakeEvent(),
    tabRemoved: fakeEvent(),
    winRemoved: fakeEvent(),
    message: fakeEvent(),
    navStart: fakeEvent(),
    navError: fakeEvent(),
  }
  const api = {
    runtime: { id: EXT_ID, onMessage: events.message },
    tabs: { onUpdated: events.tabUpdated, onRemoved: events.tabRemoved },
    windows: {
      create: async (options) => {
        calls.push(['windows.create', plain(options)])
        if (create) return create(options)
        return { id: WINDOW_ID, tabs: [{ id: POPUP_TAB }] }
      },
      remove: async (id) => calls.push(['windows.remove', id]),
      update: async (id, props) => calls.push(['windows.update', id, plain(props)]),
      onRemoved: events.winRemoved,
    },
  }
  if (scripting) {
    api.scripting = {
      registerContentScripts: async (list) => calls.push(['scripting.register', plain(list)]),
      unregisterContentScripts: async (filter) => calls.push(['scripting.unregister', plain(filter)]),
    }
  }
  if (webRequest) api.webRequest = { onBeforeRedirect: events.reqRedirect, onHeadersReceived: events.reqHeaders }
  if (webNavigation) api.webNavigation = { onBeforeNavigate: events.navStart, onErrorOccurred: events.navError }
  const world = { URL, console, setTimeout, clearTimeout, Date }
  world.globalThis = world
  load(world, ['protocol.js', 'confirm.js'])
  const confirm = world.AstrumConfirm.createConfirm({
    api,
    notify: (tabId, message) => notified.push({ tabId, message: plain(message) }),
    log: (kind, shape) => logs.push([kind, shape]),
    now: () => clock.t,
    setTimeout: (fn, ms) => timers.push({ fn, ms, live: true }),
    clearTimeout: (id) => {
      const timer = timers[id - 1]
      if (timer) timer.live = false
    },
  })
  const live = () => Object.values(events).reduce((sum, event) => sum + event.listeners.length, 0)
  return { confirm, api, calls, notified, logs, events, timers, clock, live, runTimers: () => timers.filter((t) => t.live).forEach((t) => t.fn()) }
}

const sentFrom = (tabId, url) => ({ id: EXT_ID, tab: { id: tabId }, url })
/** Ответ окна — обычным объектом: у объектов из области расширения свой `Object`. */
const start = async (m, task, opener = OPENER) => plain(await m.confirm.start(opener, task))
const open = async (m, task = rawTask()) => {
  const answer = await start(m, task)
  assert.deepEqual(answer, { ok: true })
  return answer
}

test('открывает окно проверки на адресе из задания; скрипт окна подключает ДО открытия, слушатели — после', async () => {
  const m = mount()
  await open(m)
  const names = m.calls.map(([name]) => name)
  assert.deepEqual(names, ['scripting.unregister', 'scripting.unregister', 'scripting.register', 'windows.create'])
  const created = m.calls.find(([name]) => name === 'windows.create')[1]
  assert.equal(created.url, GOOGLE_URL)
  assert.equal(created.type, 'popup')
  // Скрипт окна — только страницы Google, с начала загрузки: страница, уводящая на адрес приложения сразу при открытии,
  // иначе успевает раньше скрипта.
  const [registered] = m.calls.find(([name]) => name === 'scripting.register')[1]
  assert.deepEqual(registered.matches, ['https://*.google.com/*'])
  assert.deepEqual(registered.js, ['watch.js'])
  assert.equal(registered.runAt, 'document_start')
  assert.equal(registered.allFrames, true)
  assert.equal(registered.persistAcrossSessions, false)
  // Слушатели на время проверки подключены; вне проверки их нет.
  assert.ok(m.live() >= 6)
  assert.equal(m.confirm.alive(OPENER), true)
  assert.equal(m.confirm.alive(OTHER_TAB), false)
})

test('вне проверки слушателей браузера нет вовсе — ни ответов страниц Google, ни их заголовков', async () => {
  const m = mount()
  assert.equal(m.live(), 0)
  await open(m)
  assert.ok(m.live() > 0)
  m.events.reqRedirect.fire({ tabId: POPUP_TAB, redirectUrl: SECRET })
  assert.equal(m.live(), 0)
  assert.equal(m.confirm.alive(OPENER), false)
})

test('задание не наше — окно не открывается и браузер не трогается', async () => {
  for (const bad of [
    { url: 'https://evil.example/embedded/setup/v2/safarivc' },
    { url: 'https://accounts.google.com/signin/v2/identifier' },
    { back: 'com.evil.app:/authCallback' },
    { id: '' },
    null,
  ]) {
    const m = mount()
    const answer = await start(m, bad === null ? null : rawTask(bad))
    assert.deepEqual(answer, { ok: false, code: 'bad_task' })
    assert.deepEqual(m.calls.filter(([name]) => name !== 'scripting.unregister'), [], JSON.stringify(bad))
    assert.equal(m.live(), 0)
  }
  // Вкладки нет (задание пришло не от вкладки) — тоже отказ.
  const m = mount()
  assert.deepEqual(await start(m, rawTask(), null), { ok: false, code: 'bad_task' })
  assert.equal(m.calls.some(([name]) => name === 'windows.create'), false)
})

// Четыре пути, какими адрес возврата доходит до фона: каждый — своя проверка.
const CHANNELS = {
  'ответ-перенаправление (адрес в ответе)': (m, tabId, url) => m.events.reqRedirect.fire({ tabId, redirectUrl: url }),
  'заголовок Location ответа': (m, tabId, url) => m.events.reqHeaders.fire({ tabId, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }, { name: 'LOCATION', value: url }] }),
  'адрес вкладки окна': (m, tabId, url) => m.events.tabUpdated.fire(tabId, { url }),
  'скрипт окна (переход самой страницы)': (m, tabId, url, sender = sentFrom(tabId, 'https://accounts.google.com/embedded/setup/v2/safarivc')) =>
    m.events.message.fire({ type: 'confirm-nav', url }, sender),
}

for (const [name, send] of Object.entries(CHANNELS)) {
  test(`возврат Google виден по пути «${name}»: окно закрывается, странице уходит ровно этот адрес, один раз`, async () => {
    const m = mount()
    await open(m)
    // Чужая вкладка и чужой адрес приложения возврата не дают.
    send(m, OTHER_TAB, SECRET)
    send(m, POPUP_TAB, 'com.google.sso.other-client:/authCallback?code=1')
    send(m, POPUP_TAB, APP_BACK + 'X?code=1')
    send(m, POPUP_TAB, 'https://accounts.google.com/CheckCookie?continue=1')
    assert.deepEqual(m.notified, [])
    send(m, POPUP_TAB, SECRET)
    assert.deepEqual(m.notified, [{ tabId: OPENER, message: { type: 'confirm-result', task: 'AUTH-1', ok: true, callback: SECRET } }])
    assert.ok(m.calls.some(([n, id]) => n === 'windows.remove' && id === WINDOW_ID), 'окно не закрыто')
    assert.equal(m.live(), 0, 'слушатели остались')
    // Скрипт окна снят.
    assert.equal(m.calls.filter(([n]) => n === 'scripting.unregister').length >= 3, true)
    // Повтор того же адреса (второй путь о том же возврате) ничего не добавляет.
    send(m, POPUP_TAB, SECRET)
    assert.equal(m.notified.length, 1)
    // Срок окна после удачи не срабатывает.
    m.runTimers()
    assert.equal(m.notified.length, 1)
  })
}

test('ответы страниц Google из чужих вкладок расширение даже не разбирает — заголовки читаются только у вкладки окна', async () => {
  const m = mount()
  await open(m)
  let touched = 0
  const foreign = { tabId: OTHER_TAB, get responseHeaders() { touched++; return [{ name: 'Location', value: SECRET }] }, redirectUrl: SECRET }
  m.events.reqHeaders.fire(foreign)
  m.events.reqRedirect.fire(foreign)
  assert.equal(touched, 0, 'заголовки чужой вкладки прочитаны')
  assert.deepEqual(m.notified, [])
  assert.deepEqual(m.logs, [], 'чужая вкладка попала в журнал')
  // Свои заголовки читаются — это и есть слежение за окном.
  const own = { tabId: POPUP_TAB, get responseHeaders() { touched++; return [{ name: 'Content-Type', value: 'text/html' }] } }
  m.events.reqHeaders.fire(own)
  assert.equal(touched, 1)
})

test('скрипт окна слышен только от своего расширения и только из вкладки окна', async () => {
  const m = mount()
  await open(m)
  const hostile = [
    { id: 'another-extension', tab: { id: POPUP_TAB }, url: 'https://accounts.google.com/' },
    { id: EXT_ID, url: 'https://accounts.google.com/' }, // не из вкладки
    undefined,
    { id: EXT_ID, tab: { id: OTHER_TAB }, url: 'https://accounts.google.com/' },
  ]
  for (const sender of hostile) m.events.message.fire({ type: 'confirm-nav', url: SECRET }, sender)
  // Сообщения не того вида и без адреса — тоже тишина.
  m.events.message.fire({ type: 'confirm-nav' }, sentFrom(POPUP_TAB, 'https://accounts.google.com/'))
  m.events.message.fire({ type: 'confirm-nav', url: 42 }, sentFrom(POPUP_TAB, 'https://accounts.google.com/'))
  m.events.message.fire({ type: 'session', url: SECRET }, sentFrom(POPUP_TAB, 'https://accounts.google.com/'))
  assert.deepEqual(m.notified, [])
  m.events.message.fire({ type: 'confirm-nav', url: SECRET }, sentFrom(POPUP_TAB, 'https://accounts.google.com/'))
  assert.equal(m.notified.length, 1)
})

test('человек закрыл окно проверки — странице «closed», слушатели сняты; чужое окно ничего не значит', async () => {
  const m = mount()
  await open(m)
  m.events.winRemoved.fire(WINDOW_ID + 1)
  assert.deepEqual(m.notified, [])
  m.events.winRemoved.fire(WINDOW_ID)
  assert.deepEqual(m.notified, [{ tabId: OPENER, message: { type: 'confirm-result', task: 'AUTH-1', ok: false, code: 'closed' } }])
  assert.equal(m.live(), 0)
  // Окно уже закрыто человеком — повторно браузеру закрыть его не поручаем.
  assert.equal(m.calls.some(([n]) => n === 'windows.remove'), false)
})

test('срок вышел — окно закрывается, странице «timeout»; срок берётся из задания', async () => {
  const m = mount()
  await open(m, rawTask({ until: NOW + 90_000 }))
  assert.equal(m.timers.length, 1)
  assert.equal(m.timers[0].ms, 90_000)
  m.runTimers()
  assert.deepEqual(m.notified, [{ tabId: OPENER, message: { type: 'confirm-result', task: 'AUTH-1', ok: false, code: 'timeout' } }])
  assert.ok(m.calls.some(([n, id]) => n === 'windows.remove' && id === WINDOW_ID))
  assert.equal(m.live(), 0)
})

test('страницу заказа закрыли — окно проверки закрывается молча: говорить некому', async () => {
  const m = mount()
  await open(m)
  m.events.tabRemoved.fire(OTHER_TAB)
  assert.equal(m.confirm.alive(OPENER), true)
  m.events.tabRemoved.fire(OPENER)
  assert.deepEqual(m.notified, [])
  assert.ok(m.calls.some(([n, id]) => n === 'windows.remove' && id === WINDOW_ID))
  assert.equal(m.live(), 0)
})

test('окно одно: то же задание — окно поднимается, другое — прежнее закрывается и странице прежнего «replaced»', async () => {
  const m = mount()
  await open(m)
  assert.deepEqual(await start(m, rawTask()), { ok: true, again: true })
  assert.equal(m.calls.filter(([n]) => n === 'windows.create').length, 1)
  assert.deepEqual(m.calls.find(([n]) => n === 'windows.update'), ['windows.update', WINDOW_ID, { focused: true }])
  assert.deepEqual(m.notified, [])
  // Другое задание — прежнему «replaced», новое открыто.
  assert.deepEqual(await start(m, rawTask({ id: 'AUTH-2' })), { ok: true })
  assert.deepEqual(m.notified, [{ tabId: OPENER, message: { type: 'confirm-result', task: 'AUTH-1', ok: false, code: 'replaced' } }])
  assert.equal(m.calls.filter(([n]) => n === 'windows.create').length, 2)
  assert.equal(m.confirm.alive(OPENER), true)
})

test('браузер окно не открыл — «unavailable», скрипт окна и слушатели не остаются', async () => {
  for (const create of [
    async () => {
      throw new Error('no window')
    },
    async () => ({ id: WINDOW_ID, tabs: [] }),
    async () => ({ tabs: [{ id: POPUP_TAB }] }),
    async () => null,
  ]) {
    const m = mount({ create })
    assert.deepEqual(await start(m, rawTask()), { ok: false, code: 'unavailable' })
    assert.equal(m.live(), 0)
    assert.equal(m.confirm.alive(OPENER), false)
    // После отказа скрипт окна снят, а не оставлен на всех страницах Google.
    const last = m.calls.filter(([n]) => n === 'scripting.register' || n === 'scripting.unregister').at(-1)
    assert.equal(last[0], 'scripting.unregister')
  }
})

test('в журнал уходят только схема, сайт и путь: ни запроса, ни одноразового кода', async () => {
  const m = mount()
  await open(m)
  m.events.tabUpdated.fire(POPUP_TAB, { url: GOOGLE_URL })
  m.events.reqRedirect.fire({ tabId: POPUP_TAB, redirectUrl: SECRET })
  const text = JSON.stringify(m.logs)
  assert.ok(m.logs.length >= 2)
  assert.equal(text.includes('SECRET'), false)
  assert.equal(text.includes('code='), false)
  assert.equal(text.includes('ltmpl'), false)
  assert.equal(text.includes('xxxx'), false)
  assert.ok(text.includes('accounts.google.com/embedded/setup/v2/safarivc'))
  // После возврата журнал разбора проверки закрыт вместе с окном.
  assert.deepEqual(plain(m.confirm.seen()), [])
})

test('сборка без части прав: нет скриптов, сети или переходов — остальные пути работают', async () => {
  // Нет `scripting` (запасная сборка, Firefox без него): окно открывается, адрес ловится по адресу вкладки.
  const a = mount({ scripting: false })
  await open(a)
  a.events.tabUpdated.fire(POPUP_TAB, { url: SECRET })
  assert.equal(a.notified.length, 1)
  // Нет `webRequest` — адрес приходит от скрипта окна.
  const b = mount({ webRequest: false })
  await open(b)
  CHANNELS['скрипт окна (переход самой страницы)'](b, POPUP_TAB, SECRET)
  assert.equal(b.notified.length, 1)
  // Диагностическая сборка с `webNavigation`: ошибка перехода на адрес приложения — тоже возврат.
  const c = mount({ webNavigation: true })
  await open(c)
  c.events.navError.fire({ tabId: POPUP_TAB, frameId: 3, url: SECRET }) // вложенный кадр — не он
  assert.equal(c.notified.length, 0)
  c.events.navError.fire({ tabId: POPUP_TAB, frameId: 0, url: SECRET })
  assert.equal(c.notified.length, 1)
})

test('скрипт окна: сообщает только адреса не-http(s) и ничего не читает со страницы', async () => {
  const sent = []
  const listeners = []
  const world = {
    chrome: { runtime: { id: EXT_ID, sendMessage: (message) => (sent.push(message), Promise.resolve()) } },
    navigation: { addEventListener: (type, fn) => listeners.push([type, fn]) },
  }
  world.globalThis = world
  load(world, ['watch.js'])
  assert.deepEqual(listeners.map(([type]) => type), ['navigate'])
  const navigate = listeners[0][1]
  navigate({ destination: { url: 'https://accounts.google.com/CheckCookie?x=1' } })
  navigate({ destination: { url: 'http://accounts.google.com/' } })
  navigate({ destination: null })
  navigate({})
  assert.deepEqual(sent, [])
  navigate({ destination: { url: SECRET } })
  assert.deepEqual(plain(sent), [{ type: 'confirm-nav', url: SECRET }])
  //Подключение второй раз в ту же страницу не удваивает слушателей.
  load(world, ['watch.js'])
  assert.equal(listeners.length, 1)
  await settle()
})

test('для страницы safarivc сначала ставит правило iOS-заголовков только на вкладку окна, затем переводит её на адрес проверки и снимает правило при завершении', async () => {
  const safariUrl = 'https://accounts.google.com/embedded/setup/v2/safarivc?ltmpl=mail&system_version=13.6&as=' + 'x'.repeat(200)
  const rules = []
  const m = mount()
  m.api.tabs.update = async (tabId, props) => m.calls.push(['tabs.update', tabId, plain(props)])
  m.api.declarativeNetRequest = {
    updateSessionRules: async (spec) => {
      const clean = plain(spec)
      m.calls.push(['dnr.update', clean])
      if (Array.isArray(clean.removeRuleIds)) {
        for (const id of clean.removeRuleIds) {
          const i = rules.findIndex((r) => r.id === id)
          if (i !== -1) rules.splice(i, 1)
        }
      }
      if (Array.isArray(clean.addRules)) rules.push(...clean.addRules)
    },
  }

  await open(m, rawTask({ url: safariUrl }))

  // Окно открыто на about:blank, правило заголовков привязано ровно к его tabId ДО перехода на Google, затем вкладка ушла на safarivc.
  const createdIdx = m.calls.findIndex(([n]) => n === 'windows.create')
  const dnrIdx = m.calls.findIndex(([n, spec]) => n === 'dnr.update' && Array.isArray(spec.addRules))
  const navIdx = m.calls.findIndex(([n]) => n === 'tabs.update')
  assert.ok(createdIdx !== -1 && dnrIdx > createdIdx && navIdx > dnrIdx, m.calls.map(([n]) => n).join(' → '))
  assert.equal(m.calls[createdIdx][1].url, 'about:blank')
  assert.deepEqual(m.calls[navIdx], ['tabs.update', POPUP_TAB, { url: safariUrl }])
  assert.equal(rules.length, 1)
  assert.deepEqual(rules[0].condition.tabIds, [POPUP_TAB])
  assert.deepEqual(rules[0].condition.requestDomains, ['google.com'])
  assert.ok(rules[0].condition.resourceTypes.includes('main_frame'))
  const uaOp = rules[0].action.requestHeaders.find((h) => h.header === 'user-agent')
  assert.match(uaOp.value, /CPU iPhone OS 13_6 like Mac OS X/)
  const removed = rules[0].action.requestHeaders.filter((h) => h.operation === 'remove').map((h) => h.header)
  for (const h of ['sec-ch-ua', 'sec-ch-ua-platform', 'x-chrome-id-consistency-request', 'x-chrome-connected']) {
    assert.ok(removed.includes(h), h)
  }

  // Возврат через промежуточную страницу SafariVCRedirect закрывает окно, отдаёт странице адрес приложения и снимает правило заголовков.
  const handoff = 'https://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent(SECRET)
  m.events.tabUpdated.fire(POPUP_TAB, { url: handoff })
  assert.deepEqual(m.notified, [{ tabId: OPENER, message: { type: 'confirm-result', task: 'AUTH-1', ok: true, callback: SECRET } }])
  assert.deepEqual(rules, [], 'правило заголовков должно быть снято сразу при закрытии окна')
})
