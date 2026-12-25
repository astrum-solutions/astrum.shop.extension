// Фон: кому отвечает и что отдаёт.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { ACTIVATE_SITE, ATTEMPT_PATH, EXT_ID, ORDER_PATH, SITE } from './_harness.mjs'

const require = createRequire(import.meta.url)
const { createRouter, ACCOUNT_AFTER_MS } = require('../src/router.js')

const POPUP = `chrome-extension://${EXT_ID}/popup.html`
const ourTab = (over = {}) => ({ id: EXT_ID, tab: { id: 7 }, frameId: 0, url: `${SITE}/order/4bb3d68b`, ...over })
const ourPopup = { id: EXT_ID, url: POPUP }

function make({ origins = [SITE], clock = { t: 1_000_000 }, signedOut = false, confirm } = {}) {
  const asked = []
  const reader = {
    account: async (service) => {
      asked.push(['account', service])
      return 'alex•••@example.com'
    },
    // ⚠️ Чтение здесь отдаёт почту и тариф ВСЕГДА, о чём бы его ни просили: что странице они не уходят, решает фон.
    status: async (service, opts) => {
      asked.push(['status', service, opts && opts.account === false ? 'без почты' : 'с почтой'])
      return { signedIn: true, account: 'alex•••@example.com', plan: 'Max' }
    },
    // Список аккаунтов Gemini: только маски (полных адресов у чтения для страницы нет).
    accountList: async (service) => {
      asked.push(['accountList', service])
      return { ok: true, list: ['alex•••@example.com', 'work•••@example.com'] }
    },
    session: async (service, opts) => {
      asked.push([
        'session',
        service,
        ...(opts && opts.profile ? ['с профилем'] : []),
        ...(opts && opts.copy ? ['для буфера'] : []),
        ...(opts && opts.account ? [JSON.stringify(opts.account)] : []),
      ])
      // ⚠️ Чтение здесь отдаёт профиль всякий раз, как о нём спросили: что окну он не уходит никогда, решает фон.
      if (signedOut) return { ok: false, code: 'signed_out' }
      return { ok: true, value: 'SECRET-' + service, ...(opts && opts.profile ? { profile: { device_id: 'DEVICE-' + service } } : {}) }
    },
    warm: async (service) => {
      asked.push(['warm', service])
      return { value: 'SECRET-' + service } // что бы чтение ни вернуло, наружу это не выходит
    },
  }
  return { router: createRouter({ reader, selfId: EXT_ID, origins, popupUrl: POPUP, now: () => clock.t, confirm }), asked, clock }
}

test('своему скрипту на странице заказа фон отдаёт сессию', async () => {
  const { router } = make()
  assert.deepEqual(await router.handle({ type: 'session', service: 'claude' }, ourTab()), { ok: true, value: 'SECRET-claude' })
})

test('чужому сайту фон не отвечает и сессию даже не читает', async () => {
  const { router, asked } = make()
  for (const sender of [
    ourTab({ url: 'https://evil.example/order/1' }),
    ourTab({ url: 'https://astrum.shop.evil.example/' }),
    ourTab({ id: 'another-extension' }),
    ourTab({ frameId: 2 }),
    { id: EXT_ID, url: `chrome-extension://${EXT_ID}/other.html` },
    undefined,
  ]) {
    assert.equal(await router.handle({ type: 'session', service: 'claude' }, sender), undefined)
    assert.equal(await router.handle({ type: 'status', services: ['claude'] }, sender), undefined)
  }
  assert.deepEqual(asked, [])
})

test('сервис — только из таблицы', async () => {
  const { router, asked } = make()
  assert.deepEqual(await router.handle({ type: 'session', service: 'gmail' }, ourTab()), { ok: false, code: 'unknown_service' })
  assert.deepEqual(await router.handle({ type: 'session' }, ourTab()), { ok: false, code: 'unknown_service' })
  assert.deepEqual(await router.handle({ type: 'status', services: ['claude', 'gmail', 7] }, ourPopup), {
    services: { claude: { signedIn: true, account: 'alex•••@example.com', plan: 'Max' } },
  })
  assert.deepEqual(asked, [['status', 'claude', 'с почтой']])
})

test('почта и тариф аккаунта — только своему окну, странице заказа — «вошли / не вошли»', async () => {
  const { router, asked } = make()
  assert.deepEqual(await router.handle({ type: 'status', services: ['claude'] }, ourTab()), {
    services: { claude: { signedIn: true, account: null, plan: null } },
  })
  // Просьба «дай с почтой» от страницы ничего не меняет: решает, кто спрашивает, а не что он просит.
  assert.deepEqual(await router.handle({ type: 'status', services: ['claude'], account: true }, ourTab()), {
    services: { claude: { signedIn: true, account: null, plan: null } },
  })
  assert.deepEqual(await router.handle({ type: 'status', services: ['claude'] }, ourPopup), {
    services: { claude: { signedIn: true, account: 'alex•••@example.com', plan: 'Max' } },
  })
  // Для страницы чтение и не просят ходить за почтой: лишний запрос к сервису без нажатия человека ни к чему.
  assert.deepEqual(asked.map((a) => a[2]), ['без почты', 'без почты', 'с почтой'])
})

test('почту аккаунта страница получает только вслед за сессией — этого сервиса, этой вкладке и недолго', async () => {
  const { router, asked, clock } = make()
  const NONE = { account: null }
  // До нажатия: сессию вкладке не отдавали — почты нет, и сервис даже не спрашивали.
  assert.deepEqual(await router.handle({ type: 'account', service: 'claude' }, ourTab()), NONE)
  assert.deepEqual(asked, [])
  // Нажали: сессия ушла вкладке 7 — теперь ей можно назвать, чей это аккаунт.
  await router.handle({ type: 'session', service: 'claude' }, ourTab())
  assert.deepEqual(await router.handle({ type: 'account', service: 'claude' }, ourTab()), { account: 'alex•••@example.com' })
  // Другой сервис, другая вкладка, незнакомый сервис — нет.
  assert.deepEqual(await router.handle({ type: 'account', service: 'chatgpt' }, ourTab()), NONE)
  assert.deepEqual(await router.handle({ type: 'account', service: 'claude' }, ourTab({ tab: { id: 8 } })), NONE)
  assert.deepEqual(await router.handle({ type: 'account', service: 'gmail' }, ourTab()), NONE)
  // Прошло время — окно закрылось.
  clock.t += ACCOUNT_AFTER_MS + 1
  assert.deepEqual(await router.handle({ type: 'account', service: 'claude' }, ourTab()), NONE)
  // Своему окну — всегда; чужому сайту — тишина.
  assert.deepEqual(await router.handle({ type: 'account', service: 'grok' }, ourPopup), { account: 'alex•••@example.com' })
  assert.equal(await router.handle({ type: 'account', service: 'claude' }, ourTab({ url: 'https://evil.example/' })), undefined)
})

test('сессию не отдали (вышли из сервиса) — и почту странице не называем', async () => {
  const { router } = make({ signedOut: true })
  await router.handle({ type: 'session', service: 'claude' }, ourTab())
  assert.deepEqual(await router.handle({ type: 'account', service: 'claude' }, ourTab()), { account: null })
})

test('окно спрашивает о всех сервисах разом, а не по очереди', async () => {
  const order = []
  const gates = {}
  const reader = {
    status: (service) =>
      new Promise((resolve) => {
        order.push('start ' + service)
        gates[service] = () => resolve({ signedIn: true, account: null })
      }),
    session: async () => ({ ok: false, code: 'signed_out' }),
  }
  const router = createRouter({ reader, selfId: EXT_ID, origins: [SITE], popupUrl: POPUP })
  const pending = router.handle({ type: 'status', services: ['claude', 'chatgpt', 'grok'] }, ourPopup)
  await new Promise((resolve) => setImmediate(resolve))
  // Все три чтения начались, хотя ни одно ещё не ответило.
  assert.deepEqual(order, ['start claude', 'start chatgpt', 'start grok'])
  gates.grok()
  gates.chatgpt()
  gates.claude()
  assert.deepEqual(Object.keys((await pending).services), ['claude', 'chatgpt', 'grok'])
})

test('статус значения сессии не содержит', async () => {
  const { router } = make()
  const answer = await router.handle({ type: 'status', services: ['claude', 'chatgpt', 'grok'] }, ourPopup)
  assert.equal(JSON.stringify(answer).includes('SECRET'), false)
})

test('сборка «только Скопировать»: странице — тишина, своему окну — сессия для буфера', async () => {
  const { router, asked } = make({ origins: [] })
  assert.equal(await router.handle({ type: 'session', service: 'claude' }, ourTab()), undefined)
  assert.equal(await router.handle({ type: 'status', services: ['claude'] }, ourTab()), undefined)
  assert.deepEqual(asked, [])
  assert.deepEqual(await router.handle({ type: 'session', service: 'grok' }, ourPopup), { ok: true, value: 'SECRET-grok' })
})

// ⚠️⚠️ У Gemini нет «Скопировать». Окну сессия нужна только для буфера обмена (в форму заказа её кладёт скрипт страницы),
// а в буфер лёг бы весь вход в Google, вставить который некуда. Фон не отдаёт окну такую сессию даже по просьбе в обход
// кнопки; странице заказа — как у всех.
// Тест краснеет, если убрать `canCopy` из ветки `session` (окно получает SECRET-gemini) или отказывать и странице
// (передача Gemini в заказ перестаёт работать).
test('Gemini: своему окну сессию для буфера не отдаём, странице заказа — как у остальных', async () => {
  const { router, asked } = make()
  assert.deepEqual(await router.handle({ type: 'session', service: 'gemini' }, ourPopup), { ok: false, code: 'not_copyable' })
  // Чтение у сервиса даже не начиналось.
  assert.deepEqual(asked, [])
  // Положительный контроль: окну сессию другого сервиса — отдаём, тест смотрит не в пустоту.
  assert.deepEqual(await router.handle({ type: 'session', service: 'claude' }, ourPopup), { ok: true, value: 'SECRET-claude' })
  // Странице заказа — Gemini, как всем: передача в заказ — единственный путь этой сессии.
  assert.deepEqual(await router.handle({ type: 'session', service: 'gemini' }, ourTab()), { ok: true, value: 'SECRET-gemini' })
  assert.deepEqual(asked, [['session', 'claude', 'для буфера'], ['session', 'gemini']])
})

test('сборка «только Скопировать»: Gemini не копируется и там — окну отказ, а странице тишина, как у всех', async () => {
  const { router, asked } = make({ origins: [] })
  assert.deepEqual(await router.handle({ type: 'session', service: 'gemini' }, ourPopup), { ok: false, code: 'not_copyable' })
  assert.equal(await router.handle({ type: 'session', service: 'gemini' }, ourTab()), undefined)
  assert.deepEqual(asked, [])
})

test('разогрев перед нажатием: фон будит связь с сервисом и не отдаёт ничего, кроме «принято»', async () => {
  const { router, asked } = make()
  assert.deepEqual(await router.handle({ type: 'warm', service: 'chatgpt' }, ourTab()), { ok: true })
  assert.deepEqual(await router.handle({ type: 'warm', service: 'gmail' }, ourTab()), { ok: false })
  assert.deepEqual(asked, [['warm', 'chatgpt']])
  // Чужому — тишина, как на любое сообщение.
  assert.equal(await router.handle({ type: 'warm', service: 'chatgpt' }, ourTab({ url: 'https://evil.example/' })), undefined)
  assert.equal(asked.length, 1)
})

test('незнакомое сообщение остаётся без ответа', async () => {
  const { router } = make()
  assert.equal(await router.handle({ type: 'dump-everything' }, ourTab()), undefined)
  assert.equal(await router.handle(null, ourTab()), undefined)
})

test('сведения о браузере: странице — у четырёх сервисов и только по её просьбе, у Gemini — нет, окну — никогда', async () => {
  const { router, asked } = make()
  // Просьба страницы про Claude: профиль едет вместе с сессией.
  assert.deepEqual(await router.handle({ type: 'session', service: 'claude', profile: true }, ourTab()), {
    ok: true,
    value: 'SECRET-claude',
    profile: { device_id: 'DEVICE-claude' },
  })
  // Не просила — читать профиль не просим вовсе.
  assert.deepEqual(await router.handle({ type: 'session', service: 'claude' }, ourTab()), { ok: true, value: 'SECRET-claude' })
  assert.deepEqual(await router.handle({ type: 'session', service: 'claude', profile: 'yes' }, ourTab()), { ok: true, value: 'SECRET-claude' })
  // ChatGPT, Grok и Higgsfield — так же, по просьбе страницы.
  for (const service of ['chatgpt', 'grok', 'higgsfield']) {
    assert.deepEqual(await router.handle({ type: 'session', service, profile: true }, ourTab()), {
      ok: true,
      value: 'SECRET-' + service,
      profile: { device_id: 'DEVICE-' + service },
    })
  }
  // Gemini — профиль не просим, даже если страница настаивает: у его сессии сведений о браузере нет.
  assert.deepEqual(await router.handle({ type: 'session', service: 'gemini', profile: true }, ourTab()), { ok: true, value: 'SECRET-gemini' })
  // Своё окно — только сессия: «Скопировать» кладёт в буфер одну её.
  assert.deepEqual(await router.handle({ type: 'session', service: 'claude', profile: true }, ourPopup), { ok: true, value: 'SECRET-claude' })
  assert.deepEqual(await router.handle({ type: 'session', service: 'chatgpt', profile: true }, ourPopup), { ok: true, value: 'SECRET-chatgpt' })
  assert.deepEqual(
    asked.filter((a) => a[0] === 'session'),
    [
      ['session', 'claude', 'с профилем'], ['session', 'claude'], ['session', 'claude'],
      ['session', 'chatgpt', 'с профилем'], ['session', 'grok', 'с профилем'], ['session', 'higgsfield', 'с профилем'],
      ['session', 'gemini'], ['session', 'claude', 'для буфера'], ['session', 'chatgpt', 'для буфера'],
    ]
  )
})

test('сведения о браузере: даже если чтение само вернуло профиль, окну он не достаётся', async () => {
  const leaky = createRouter({
    reader: { session: async () => ({ ok: true, value: 'S', profile: { device_id: 'LEAK' } }) },
    selfId: EXT_ID,
    origins: [SITE],
    popupUrl: POPUP,
  })
  assert.deepEqual(await leaky.handle({ type: 'session', service: 'claude', profile: true }, ourPopup), { ok: true, value: 'S' })
  assert.deepEqual(await leaky.handle({ type: 'session', service: 'claude' }, ourTab()), { ok: true, value: 'S' })
})

// ───── Подтверждение входа Google ─────
//
// Окно проверки Google открывает фон по просьбе скрипта страницы заказа. Просьбу принимает только страница ЗАКАЗА (или
// попытки активации на своём поддомене) — не любая страница сайта и не окно расширения: у них заказа нет.
const orderTab = (over = {}) => ({ id: EXT_ID, tab: { id: 7 }, frameId: 0, url: `${SITE}${ORDER_PATH}`, ...over })
const TASK = { id: 'AUTH-1', url: 'https://accounts.google.com/embedded/setup/v2/safarivc?x=1', back: 'com.google.sso.c:/authCallback', until: 9 }

function withConfirm(opts = {}) {
  const started = []
  const pinged = []
  const confirm = {
    start: async (tabId, task) => (started.push([tabId, task]), { ok: true }),
    alive: (tabId) => (pinged.push(tabId), tabId === 7),
  }
  return { ...make({ confirm, origins: [SITE, ACTIVATE_SITE], ...opts }), started, pinged }
}

test('окно подтверждения входа: просьбу страницы заказа фон передаёт окну подтверждения — вкладка и задание как есть', async () => {
  const { router, started } = withConfirm()
  assert.deepEqual(await router.handle({ type: 'confirm', task: TASK }, orderTab()), { ok: true })
  assert.deepEqual(started, [[7, TASK]])
  // Страница попытки активации по ключу на поддомене — такой же заказ.
  assert.deepEqual(await router.handle({ type: 'confirm', task: TASK }, orderTab({ url: ACTIVATE_SITE + ATTEMPT_PATH })), { ok: true })
  assert.equal(started.length, 2)
})

test('окно подтверждения входа: не со страницы заказа, не от окна расширения, не от чужого — окно не открывается', async () => {
  const { router, started } = withConfirm()
  // Страница сайта, но не заказ: главная, чекаут, страница заказа без номера, чужой поддомен, путь попытки на витрине.
  for (const url of [`${SITE}/`, `${SITE}/checkout`, `${SITE}/order/continue`, `${SITE}/a/4bb3d68b-0000-4000-8000-000000000000`, `${ACTIVATE_SITE}/`]) {
    assert.deepEqual(await router.handle({ type: 'confirm', task: TASK }, orderTab({ url })), { ok: false, code: 'unavailable' }, url)
  }
  // Своё окно: заказа у него нет — и когда оно открыто вкладкой (у такого отправителя есть вкладка, но он всё равно окно).
  assert.deepEqual(await router.handle({ type: 'confirm', task: TASK }, ourPopup), { ok: false, code: 'unavailable' })
  assert.deepEqual(await router.handle({ type: 'confirm', task: TASK }, { id: EXT_ID, url: POPUP, tab: { id: 3 }, frameId: 0 }), { ok: false, code: 'unavailable' })
  // Без вкладки (сообщение не из вкладки) страницей не считается: фон не отвечает вовсе.
  assert.equal(await router.handle({ type: 'confirm', task: TASK }, orderTab({ tab: undefined })), undefined)
  // Чужие: фон им не отвечает вовсе.
  for (const sender of [orderTab({ url: 'https://evil.example/order/4bb3d68b-0000-4000-8000-000000000000' }), orderTab({ id: 'another-extension' }), orderTab({ frameId: 2 }), undefined]) {
    assert.equal(await router.handle({ type: 'confirm', task: TASK }, sender), undefined)
  }
  assert.deepEqual(started, [])
})

test('окно подтверждения входа: без окна подтверждения (сборка «только Скопировать», запасной вариант) просьба получает отказ', async () => {
  const { router } = make()
  assert.deepEqual(await router.handle({ type: 'confirm', task: TASK }, orderTab()), { ok: false, code: 'unavailable' })
  assert.deepEqual(await router.handle({ type: 'confirm-ping' }, orderTab()), { alive: false })
  // Сборка «только Скопировать» странице не отвечает вовсе.
  const copyOnly = withConfirm({ origins: [] })
  assert.equal(await copyOnly.router.handle({ type: 'confirm', task: TASK }, orderTab()), undefined)
  assert.deepEqual(copyOnly.started, [])
})

test('окно подтверждения входа: «окно живо?» — только страница, и только про свою вкладку', async () => {
  const { router, pinged } = withConfirm()
  assert.deepEqual(await router.handle({ type: 'confirm-ping' }, orderTab()), { alive: true })
  assert.deepEqual(await router.handle({ type: 'confirm-ping' }, orderTab({ tab: { id: 8 } })), { alive: false })
  assert.deepEqual(await router.handle({ type: 'confirm-ping' }, ourPopup), { alive: false })
  assert.equal(await router.handle({ type: 'confirm-ping' }, orderTab({ id: 'another-extension' })), undefined)
  assert.deepEqual(pinged, [7, 8])
})

// ───── Выбор аккаунта Google (Gemini) ─────

const NEED_UNAVAILABLE = { ok: false, code: 'unavailable' }

test('список аккаунтов: странице заказа — то, что отдало чтение (маски); окну, не-заказу и чужому — нет, чтение не зовётся', async () => {
  const { router, asked } = make({ origins: [SITE, ACTIVATE_SITE] })
  const answer = { ok: true, list: ['alex•••@example.com', 'work•••@example.com'] }
  assert.deepEqual(await router.handle({ type: 'accounts', service: 'gemini' }, orderTab()), answer)
  // Страница попытки на поддомене активации — тоже заказ (как у окна подтверждения).
  assert.deepEqual(await router.handle({ type: 'accounts', service: 'gemini' }, orderTab({ url: ACTIVATE_SITE + ATTEMPT_PATH })), answer)
  assert.deepEqual(asked, [['accountList', 'gemini'], ['accountList', 'gemini']])
  asked.length = 0
  assert.deepEqual(await router.handle({ type: 'accounts', service: 'gemini' }, ourPopup), NEED_UNAVAILABLE)
  assert.deepEqual(await router.handle({ type: 'accounts', service: 'gemini' }, orderTab({ url: `${SITE}/catalog` })), NEED_UNAVAILABLE)
  assert.deepEqual(await router.handle({ type: 'accounts', service: 'gemini' }, orderTab({ tab: undefined })), undefined)
  assert.equal(await router.handle({ type: 'accounts', service: 'gemini' }, orderTab({ url: 'https://evil.example/order/1' })), undefined)
  for (const service of ['claude', 'chatgpt', 'gmail', undefined, 7]) {
    assert.deepEqual(await router.handle({ type: 'accounts', service }, orderTab()), NEED_UNAVAILABLE, String(service))
  }
  assert.deepEqual(asked, [])
})

test('сессия с выбранным аккаунтом: до чтения доходят номер и маска (лишнее срезано); негодное — отказ без чтения; у других сервисов не берём', async () => {
  const { router, asked } = make()
  const account = { index: 1, mask: 'work•••@example.com' }
  await router.handle({ type: 'session', service: 'gemini', account: { ...account, email: 'work.scar@example.com' } }, orderTab())
  assert.deepEqual(asked, [['session', 'gemini', JSON.stringify(account)]])
  asked.length = 0
  for (const bad of [{ index: 0, mask: account.mask }, { index: 9, mask: account.mask }, { index: 1, mask: 'work.scar@example.com' }, { index: '1', mask: account.mask }, {}, 'x', 5]) {
    assert.deepEqual(await router.handle({ type: 'session', service: 'gemini', account: bad }, orderTab()), { ok: false, code: 'bad_account' }, JSON.stringify(bad))
  }
  assert.deepEqual(asked, [])
  // Без названия (или с null) — основной аккаунт, чтение без `account`.
  for (const message of [{ type: 'session', service: 'gemini' }, { type: 'session', service: 'gemini', account: null }]) {
    await router.handle(message, orderTab())
  }
  assert.deepEqual(asked, [['session', 'gemini'], ['session', 'gemini']])
  asked.length = 0
  // Сервис без выбора аккаунта название не берёт.
  await router.handle({ type: 'session', service: 'claude', account }, orderTab())
  assert.deepEqual(asked, [['session', 'claude']])
})
