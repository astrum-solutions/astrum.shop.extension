// Скрипт страницы заказа: когда он кладёт сессию в страницу, а когда молчит.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACTIVATE_SITE, ATTEMPT_PATH, EXT_ID, ORDER_ID, ORDER_NO, SITE, manifestOf, mountContent, plain, settle } from './_harness.mjs'

const SESSION = 'sk-ant-sid01-' + 'B'.repeat(40)
/** Номер версии — из манифеста: его поднимают перед каждой подачей в магазин, тесты за ним не переписываются. */
const VERSION = manifestOf().version

/** Фон, который вошёл в Claude. */
const signedIn = (message) => {
  if (message.type === 'status') return { services: { claude: { signedIn: true, account: 'alex•••@example.com' } } }
  if (message.type === 'session') return { ok: true, value: SESSION }
  if (message.type === 'account') return { account: 'alex•••@example.com' }
  return null
}

const ofType = (page, type) => page.posted.filter((p) => p.data.type === type)

test('страница узнаёт о расширении сразу и получает ответ на рассказ о заказе', async () => {
  const page = mountContent({ background: signedIn })
  assert.equal(ofType(page, 'ready').length, 1)
  // Отметка на корне страницы — по ней окно заказа рисует шаг расширения с первого кадра.
  assert.ok(page.marker().startsWith(VERSION + '/'))
  page.hello({ wants: 'claude', stage: 'need', order: { no: '4BB3D68B', title: 'Claude Max 5x', plan: 'Max 5x' } })
  // «Я здесь» — сразу, не дожидаясь фона: у ChatGPT ответ фона — это запрос в сеть.
  assert.equal(ofType(page, 'here').length, 1)
  assert.equal(ofType(page, 'state').length, 0)
  await settle()
  const state = ofType(page, 'state')[0].data
  assert.deepEqual(plain(state), { astrum: 'astrum-ext', type: 'state', version: VERSION, service: 'claude', signedIn: true })
  // Сообщения уходят только своей странице, а не «всем окнам».
  assert.ok(page.posted.every((p) => p.targetOrigin === SITE))
  // В ответе о состоянии нет ни сессии (её отдаёт только нажатие), ни почты аккаунта (она — только окну расширения).
  assert.equal(JSON.stringify(page.posted).includes(SESSION), false)
  assert.equal(JSON.stringify(page.posted).includes('example.com'), false)
})

test('сервис не ответил — странице «не знаем», а не «не вошли»', async () => {
  const page = mountContent({ background: () => ({ services: { claude: { signedIn: null, account: null } } }) })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  assert.equal(ofType(page, 'state')[0].data.signedIn, null)
})

test('пока фон отвечал, заказ ушёл с экрана — запоздалый ответ странице не нужен', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  page.hello({ wants: null })
  await settle()
  assert.equal(ofType(page, 'state').length, 0)
  assert.equal(ofType(page, 'here').length, 2)
})

test('настоящее нажатие на кнопку передачи кладёт сессию в страницу', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.click({ service: 'claude' })
  await settle()
  assert.deepEqual(plain(page.delivered), [{ service: 'claude', value: SESSION }])
  // Сессия идёт своим событием документа, а не сообщением окна: его слышат все, кто слушает `message`.
  assert.equal(JSON.stringify(page.posted).includes(SESSION), false)
})

test('вслед за сессией страница узнаёт, чей это аккаунт; до нажатия — нет', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  // До нажатия почту у фона даже не спрашиваем.
  assert.equal(page.sent.some((m) => m.type === 'account'), false)
  assert.equal(ofType(page, 'account').length, 0)
  page.click({ service: 'claude' })
  await settle()
  assert.deepEqual(plain(ofType(page, 'account')[0].data), { astrum: 'astrum-ext', type: 'account', service: 'claude', account: 'alex•••@example.com' })
  // Сессия ушла раньше почты и своим событием.
  assert.deepEqual(page.sent.map((m) => m.type).filter((t) => t !== 'status'), ['session', 'account'])
})

test('почту не узнали — странице так и говорим (ей не нужно ждать); сессию не отдали — о почте ни слова', async () => {
  for (const answer of [{ account: null }, { account: '' }, { account: 7 }, null]) {
    const noMail = mountContent({ background: (m) => (m.type === 'session' ? { ok: true, value: SESSION } : m.type === 'account' ? answer : { services: {} }) })
    noMail.hello({ wants: 'claude', stage: 'need' })
    noMail.click({ service: 'claude' })
    await settle()
    assert.equal(noMail.delivered.length, 1)
    // Страница держит на месте почты заготовку — «не узнали» снимает её сразу, а не по истечении ожидания.
    assert.deepEqual(plain(ofType(noMail, 'account').map((p) => p.data)), [{ astrum: 'astrum-ext', type: 'account', service: 'claude', account: null }])
  }
  const out = mountContent({ background: (m) => (m.type === 'session' ? { ok: false, code: 'signed_out' } : { account: 'alex•••@example.com' }) })
  out.hello({ wants: 'claude', stage: 'need' })
  out.click({ service: 'claude' })
  await settle()
  assert.equal(out.sent.some((m) => m.type === 'account'), false)
  assert.equal(ofType(out, 'account').length, 0)
})

test('нажатие услышано — странице сразу «беру», ещё до ответа сервиса', async () => {
  let release
  const page = mountContent({
    background: (m) => (m.type === 'session' ? new Promise((resolve) => (release = () => resolve({ ok: true, value: SESSION }))) : signedIn(m)),
  })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.click({ service: 'claude' })
  // «Беру» ушло в том же нажатии: сессия ещё читается (у ChatGPT это секунды), а страница уже не ждёт вслепую.
  assert.deepEqual(plain(ofType(page, 'taking').map((p) => p.data)), [{ astrum: 'astrum-ext', type: 'taking', service: 'claude' }])
  assert.equal(page.delivered.length, 0)
  release()
  await settle()
  assert.equal(page.delivered.length, 1)
  // Нажатие, которое не принято (скрипт страницы, чужой сервис, мимо кнопки), «беру» не даёт.
  page.hello({ wants: 'claude', stage: 'need' })
  page.click({ service: 'claude', trusted: false })
  page.click({ service: 'grok' })
  page.click({ onButton: false })
  await settle()
  assert.equal(ofType(page, 'taking').length, 1)
  // «Передать сессию» из окна расширения — страница тоже видит, что сессию читают.
  const fromPopup = page.fromExtension({ type: 'handoff', service: 'claude' })
  await settle()
  assert.equal(ofType(page, 'taking').length, 2)
  release()
  assert.deepEqual(plain(await fromPopup), { ok: true })
})

test('«я здесь» говорит, принят ли рассказ о заказе', async () => {
  const order = mountContent({ background: signedIn })
  order.hello({ wants: 'claude', stage: 'need' })
  assert.deepEqual(plain(ofType(order, 'here').at(-1).data), { astrum: 'astrum-ext', type: 'here', version: VERSION, heard: true, accounts: true })
  // Страница считает себя заказом, а расширение — нет (версии разошлись, адрес не тот): живо, но передавать не будет.
  const other = mountContent({ background: signedIn, path: '/checkout' })
  other.hello({ wants: 'claude', stage: 'need' })
  assert.deepEqual(plain(ofType(other, 'here').at(-1).data), { astrum: 'astrum-ext', type: 'here', version: VERSION, heard: false, accounts: true })
  const stranger = mountContent({ background: signedIn })
  stranger.hello({ wants: 'claude', stage: 'need', order: { id: '5bcc256c-3e9f-5002-aec0-7a79364fba47' } })
  assert.equal(ofType(stranger, 'here').at(-1).data.heard, false)
})

test('курсор подошёл к кнопке передачи — фон будим заранее, не чаще раза в 20 секунд и только у ждущего заказа', async () => {
  const clock = { t: 1_000_000 }
  const page = mountContent({ background: signedIn, clock })
  const warms = () => page.sent.filter((m) => m.type === 'warm')
  // Заказа на странице ещё нет — будить незачем.
  page.hover({ service: 'claude' })
  assert.equal(warms().length, 0)
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.hover({ onButton: false })
  page.hover({ service: 'grok' })
  assert.equal(warms().length, 0)
  page.hover({ service: 'claude' })
  page.hover({ service: 'claude' })
  assert.deepEqual(plain(warms()), [{ type: 'warm', service: 'claude' }])
  clock.t += 19_000
  page.hover({ service: 'claude' })
  assert.equal(warms().length, 1)
  clock.t += 2_000
  page.hover({ service: 'claude' })
  assert.equal(warms().length, 2)
  // По наведению странице не уходит ничего: ни сессии, ни «беру», ни почты.
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.equal(ofType(page, 'taking').length + ofType(page, 'account').length, 0)
  // Сессия уже в форме — греть нечего; не страница заказа — тем более.
  page.hello({ wants: 'claude', stage: 'have' })
  clock.t += 60_000
  page.hover({ service: 'claude' })
  assert.equal(warms().length, 2)
  const home = mountContent({ background: signedIn, path: '/', clock })
  home.hello({ wants: 'claude', stage: 'need' })
  home.hover({ service: 'claude' })
  assert.equal(home.sent.length, 0)
})

test('нажатие, созданное скриптом страницы, сессию не даёт', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.click({ service: 'claude', trusted: false })
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.equal(page.sent.some((m) => m.type === 'session'), false)
})

test('нажатие мимо кнопки и кнопка другого сервиса сессию не дают', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.click({ onButton: false })
  page.click({ service: 'chatgpt' })
  page.click({ service: 'gmail' })
  await settle()
  assert.equal(page.sent.some((m) => m.type === 'session'), false)
})

test('пока страница не рассказала о заказе, нажатие ничего не даёт', async () => {
  const page = mountContent({ background: signedIn })
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.sent.length, 0)
  // Заказ ушёл со страницы (сессию приняли, окно данных закрылось) — кнопка больше не работает.
  page.hello({ wants: 'claude', stage: 'need' })
  page.hello({ wants: null })
  await settle()
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.sent.some((m) => m.type === 'session'), false)
})

test('сообщения чужих окон и чужих скриптов скрипт не слушает', async () => {
  // ⚠️ Рассказ — полный, с заказом этой страницы: иначе его отсекла бы сверка заказа, а не сверка отправителя, и тест
  // ничего бы не сторожил (так и было час после правки 10.11.2026 — проверка «слушать чужое окно» ничего не ловила).
  const hello = { astrum: 'astrum-page', type: 'hello', wants: 'claude', stage: 'need', order: { id: ORDER_ID } }
  const page = mountContent({ background: signedIn })
  // Другое окно (вкладка-открыватель, вложенный кадр) и чужой адрес.
  page.rawMessage({ source: {}, data: hello })
  page.rawMessage({ origin: 'https://evil.example', data: hello })
  // Своё окно, но не наша метка.
  page.rawMessage({ data: { ...hello, astrum: undefined } })
  page.rawMessage({ data: { ...hello, astrum: 'astrum-ext' } })
  await settle()
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.sent.length, 0)
  // Тот же рассказ от своей страницы — слушаем: отказ выше — именно из-за отправителя.
  page.rawMessage({ data: hello })
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 1)
})

test('не вошли в сервис — странице приходит отказ, а не пустая сессия', async () => {
  const page = mountContent({
    background: (message) => (message.type === 'session' ? { ok: false, code: 'signed_out' } : { services: { claude: { signedIn: false, account: null } } }),
  })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.deepEqual(plain(ofType(page, 'fail')[0].data), { astrum: 'astrum-ext', type: 'fail', service: 'claude', code: 'signed_out' })
})

test('окно расширения: «Передать сессию» работает только для сервиса, который ждёт заказ', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need', order: { no: 'FFFFFFFF', title: 'Claude Max 5x' } })
  await settle()
  // Номер заказа окну — по адресу страницы, а не со слов страницы.
  assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), {
    wants: 'claude',
    stage: 'need',
    order: { no: ORDER_NO, title: 'Claude Max 5x', plan: '', eta: '' },
  })
  assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'grok' })), { ok: false, code: 'not_waiting' })
  assert.equal(page.delivered.length, 0)
  assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'claude' })), { ok: true })
  assert.equal(page.delivered.length, 1)
  // То же сообщение от чужого расширения — без ответа и без сессии.
  assert.equal(await page.fromExtension({ type: 'handoff', service: 'claude' }, { id: 'another-extension' }), undefined)
  assert.equal(page.delivered.length, 1)
})

test('окно расширения узнаёт, почему передать не вышло', async () => {
  const out = mountContent({ background: (m) => (m.type === 'session' ? { ok: false, code: 'signed_out' } : { services: {} }) })
  out.hello({ wants: 'claude', stage: 'need' })
  assert.deepEqual(plain(await out.fromExtension({ type: 'handoff', service: 'claude' })), { ok: false, code: 'signed_out' })
  const down = mountContent({ background: (m) => (m.type === 'session' ? null : { services: {} }) })
  down.hello({ wants: 'claude', stage: 'need' })
  assert.deepEqual(plain(await down.fromExtension({ type: 'handoff', service: 'claude' })), { ok: false, code: 'unavailable' })
  assert.equal(out.delivered.length + down.delivered.length, 0)
})

// ───── Страница заказа — по адресу, а не со слов страницы ─────
// ⚠️⚠️ Случай 10.11.2026 (до публикации): пример «Как это работает» на главной рисует ту же форму заказа, рассказал
// расширению о «заказе», и «Передать сессию» в окне расширения положила настоящую сессию в пример и увела на главную.

for (const path of ['/', '/orders', '/checkout', '/order/continue', '/product/chatgpt-plus']) {
  test(`не страница заказа (${path}): рассказ о «заказе» не слушаем — ни нажатию, ни окну расширения сессии нет`, async () => {
    const page = mountContent({ background: signedIn, path })
    // Пример на главной заказа не называет вовсе; на всякий случай — и «заказ» с настоящим id отсюда тоже не слушаем.
    page.hello({ wants: 'claude', stage: 'need', order: { id: '', title: 'Claude Max 5x', plan: 'Max 5x' } })
    page.hello({ wants: 'claude', stage: 'need', order: { id: ORDER_ID, title: 'Claude Max 5x', plan: 'Max 5x' } })
    await settle()
    // Окну расширения показать нечего: заказа на этой странице нет.
    assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: null, stage: null, order: null })
    // «Передать сессию» из окна и настоящее нажатие на странице — без сессии.
    assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'claude' })), { ok: false, code: 'not_waiting' })
    page.click({ service: 'claude' })
    await settle()
    assert.equal(page.delivered.length, 0)
    // Фон о сессии даже не спрашивали — и о том, вошёл ли человек, тоже: странице без заказа это знать незачем.
    assert.equal(page.sent.length, 0)
    assert.equal(ofType(page, 'state').length, 0)
  })
}

test('страница заказа рассказала о ДРУГОМ заказе или не назвала его — не слушаем', async () => {
  for (const order of [{ id: '5bcc256c-3e9f-5002-aec0-7a79364fba47', title: 'Claude Max 5x' }, { id: undefined, title: 'Claude Max 5x' }, { id: '' }]) {
    const page = mountContent({ background: signedIn })
    page.hello({ wants: 'claude', stage: 'need', order })
    await settle()
    assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: null, stage: null, order: null })
    assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'claude' })), { ok: false, code: 'not_waiting' })
    page.click({ service: 'claude' })
    await settle()
    assert.equal(page.delivered.length, 0)
    assert.equal(page.sent.length, 0)
  }
  // Тот же рассказ с id из адреса — слушаем (проверка не вакуумная: отказ выше — именно из-за заказа).
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need', order: { id: ORDER_ID.toUpperCase(), title: 'Claude Max 5x' } })
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 1)
})

// Подписку продал другой магазин ключом — клиент включает её на поддомене активации, и попытка активации там — такой же
// заказ: страница `/a/<id попытки>`. Поле для ключа на главной поддомена, путь витрины на нём и путь попытки на витрине —
// не заказ (`protocol.orderIdOf`).
test('поддомен активации по ключу: на странице попытки `/a/<id>` сессия идёт по нажатию, на прочих его страницах — нет', async () => {
  const GOOGLE = JSON.stringify({ format: 'google-cookie-export/v1', cookies: [{ name: 'SID', value: 'x'.repeat(20) }] })
  const google = (message) => {
    if (message.type === 'status') return { services: { gemini: { signedIn: true, account: 'alex•••@gmail.com' } } }
    if (message.type === 'session') return message.service === 'gemini' ? { ok: true, value: GOOGLE } : { ok: false, code: 'signed_out' }
    if (message.type === 'account') return { account: 'alex•••@gmail.com' }
    return null
  }
  const hello = { wants: 'gemini', stage: 'need', order: { title: 'Gemini Pro', plan: 'Pro' } }
  for (const [origin, path] of [
    [ACTIVATE_SITE, '/'],
    [ACTIVATE_SITE, '/embed'],
    [ACTIVATE_SITE, `/order/${ORDER_ID}`],
    [SITE, ATTEMPT_PATH],
  ]) {
    const page = mountContent({ background: google, origin, path })
    page.hello(hello)
    await settle()
    assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: null, stage: null, order: null }, origin + path)
    page.click({ service: 'gemini' })
    await settle()
    assert.equal(page.delivered.length, 0, origin + path)
    assert.equal(page.sent.some((m) => m.type === 'session'), false, origin + path)
  }
  // Страница попытки: рассказ слушаем, сессия — по настоящему нажатию; сообщения — только своему адресу.
  const page = mountContent({ background: google, origin: ACTIVATE_SITE, path: ATTEMPT_PATH })
  page.hello(hello)
  await settle()
  assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: 'gemini', stage: 'need', order: { no: ORDER_NO, title: 'Gemini Pro', plan: 'Pro', eta: '' } })
  page.click({ service: 'gemini', trusted: false })
  await settle()
  assert.equal(page.delivered.length, 0)
  page.click({ service: 'gemini' })
  await settle()
  assert.deepEqual(plain(page.delivered), [{ service: 'gemini', value: GOOGLE }])
  assert.ok(page.posted.every((p) => p.targetOrigin === ACTIVATE_SITE))
})

test('сайт сменил страницу без перезагрузки: с главной на заказ — слушаем, с заказа — перестаём', async () => {
  const page = mountContent({ background: signedIn, path: '/' })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  assert.equal(page.sent.length, 0)
  // Открыли заказ: страница рассказала о нём уже с его адреса.
  page.go('/order/5bcc256c-3e9f-5002-aec0-7a79364fba47')
  page.hello({ wants: 'claude', stage: 'need', order: { title: 'Claude Max 5x' } })
  await settle()
  assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: 'claude', stage: 'need', order: { no: '5BCC256C', title: 'Claude Max 5x', plan: '', eta: '' } })
  // Ушли со страницы заказа, а страница об этом не сказала (не успела, сломалась) — прежний рассказ не действует.
  page.go('/orders')
  assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: null, stage: null, order: null })
  assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'claude' })), { ok: false, code: 'not_waiting' })
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.equal(page.sent.some((m) => m.type === 'session'), false)
  // Перешли на ДРУГОЙ заказ — рассказ о прежнем к нему не относится.
  page.go('/order/cfecee5e-14b1-56da-a4a4-bc4b59a42a36')
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 0)
})

test('пока читали сессию, заказ ушёл с экрана — сессию в страницу не кладём', async () => {
  let release
  const page = mountContent({
    background: (m) => (m.type === 'session' ? new Promise((resolve) => (release = () => resolve({ ok: true, value: SESSION }))) : signedIn(m)),
  })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  const answer = page.fromExtension({ type: 'handoff', service: 'claude' })
  await settle()
  page.go('/')
  release()
  assert.deepEqual(plain(await answer), { ok: false, code: 'not_waiting' })
  assert.equal(page.delivered.length, 0)
  // И почту аккаунта вслед не спрашиваем.
  assert.equal(page.sent.some((m) => m.type === 'account'), false)
})

test('пока узнавали почту аккаунта, заказ ушёл с экрана — почту странице не называем', async () => {
  for (const leave of [(page) => page.go('/orders'), (page) => page.hello({ wants: null })]) {
    let release
    const page = mountContent({
      background: (m) => (m.type === 'account' ? new Promise((resolve) => (release = () => resolve({ account: 'alex•••@example.com' }))) : signedIn(m)),
    })
    page.hello({ wants: 'claude', stage: 'need' })
    await settle()
    page.click({ service: 'claude' })
    await settle()
    assert.equal(page.delivered.length, 1)
    leave(page)
    release()
    await settle()
    assert.equal(ofType(page, 'account').length, 0)
  }
})

test('сессия уже в форме заказа или идёт включение — второй раз не кладём', async () => {
  for (const stage of ['have', 'running']) {
    const page = mountContent({ background: signedIn })
    page.hello({ wants: 'claude', stage })
    await settle()
    assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: 'claude', stage, order: { no: ORDER_NO, title: '', plan: '', eta: '' } })
    assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'claude' })), { ok: false, code: 'not_waiting' })
    page.click({ service: 'claude' })
    await settle()
    assert.equal(page.delivered.length, 0, stage)
    assert.equal(page.sent.some((m) => m.type === 'session'), false, stage)
  }
})

test('вошли или вышли — страница получает свежее состояние без перезагрузки', async () => {
  let inside = false
  const page = mountContent({
    background: (message) => (message.type === 'status' ? { services: { claude: { signedIn: inside, account: null } } } : null),
  })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  inside = true
  await page.fromExtension({ type: 'changed' })
  await settle()
  assert.deepEqual(
    ofType(page, 'state').map((p) => p.data.signedIn),
    [false, true]
  )
  // Отметку на странице держит живой скрипт.
  assert.ok(page.marker())
})

test('фон не ответил (сбой связи) — скрипт не падает, странице «не знаем»', async () => {
  const page = mountContent({
    background: () => {
      throw new Error('Could not establish connection.')
    },
  })
  page.hello({ wants: 'claude', stage: 'need' })
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.equal(ofType(page, 'state')[0].data.signedIn, null)
  assert.equal(ofType(page, 'fail')[0].data.code, 'unavailable')
  assert.equal(EXT_ID.length, 32)
})

test('скрипт подключили второй раз в ту же страницу — отвечает один', async () => {
  const page = mountContent({ background: signedIn })
  page.inject()
  assert.equal(ofType(page, 'ready').length, 1)
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  assert.equal(ofType(page, 'here').length, 1)
  assert.equal(ofType(page, 'state').length, 1)
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 1)
})

test('расширение удалили при открытой странице — скрипт говорит «меня нет» и больше ничего не делает', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.kill()
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  assert.equal(ofType(page, 'gone').length, 1)
  assert.equal(page.marker(), undefined)
  assert.equal(ofType(page, 'here').length, 1) // только от первого, живого рассказа
  // Слушатели сняты: ни нажатие, ни новый рассказ о заказе ничего не дают.
  page.click({ service: 'claude' })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.equal(ofType(page, 'fail').length, 0)
  assert.equal(ofType(page, 'gone').length, 1)
})

test('нажали кнопку, а расширение уже удалили — сессии нет, странице «меня нет»', async () => {
  const page = mountContent({ background: signedIn })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.kill()
  page.click({ service: 'claude' })
  await settle()
  assert.equal(page.delivered.length, 0)
  assert.equal(ofType(page, 'gone').length, 1)
})

for (const how of [{ newWorld: true }, { freshRuntime: true }]) {
  test(`расширение обновили при открытой странице — новая версия сменяет старую молча (${Object.keys(how)[0]})`, async () => {
    const page = mountContent({ background: signedIn })
    const old = page.marker()
    page.hello({ wants: 'claude', stage: 'need' })
    await settle()
    page.kill()
    page.inject(how)
    assert.ok(page.marker() && page.marker() !== old)
    page.hello({ wants: 'claude', stage: 'need' })
    await settle()
    // Старый скрипт ушёл без «меня нет» и отметку новой версии не снял.
    assert.equal(ofType(page, 'gone').length, 0)
    assert.ok(page.marker())
    assert.equal(ofType(page, 'here').length, 2)
    assert.equal(ofType(page, 'state').length, 2)
    page.click({ service: 'claude' })
    await settle()
    assert.equal(page.delivered.length, 1)
    // Окно расширения разговаривает с новой версией.
    assert.deepEqual(plain(await page.fromExtension({ type: 'order?' })), { wants: 'claude', stage: 'need', order: { no: ORDER_NO, title: '', plan: '', eta: '' } })
  })
}

// ───── Сведения о браузере: страница просит — расширение кладёт их в то же событие, что и сессию ─────

const PROFILE = { device_id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', platform: 'Windows' }

test('сведения о браузере: просила страница — в фон уходит просьба, а ответ едет в том же событии, что сессия', async () => {
  const asked = []
  const page = mountContent({
    background: (message) => {
      if (message.type === 'session') {
        asked.push(message)
        return { ok: true, value: SESSION, ...(message.profile ? { profile: PROFILE } : {}) }
      }
      return signedIn(message)
    },
  })
  page.hello({ wants: 'claude', stage: 'need', profile: true })
  await settle()
  page.click({ service: 'claude' })
  await settle()
  assert.deepEqual(plain(asked), [{ type: 'session', service: 'claude', profile: true }])
  assert.deepEqual(plain(page.delivered), [{ service: 'claude', value: SESSION, profile: PROFILE }])
  // Профиль едет только событием документа, как сессия, — в сообщениях окна его нет.
  assert.equal(JSON.stringify(page.posted).includes(PROFILE.device_id), false)
})

test('сведения о браузере: страница не просила — в фон уходит `profile: false`, в событии одна сессия', async () => {
  const asked = []
  const page = mountContent({
    background: (message) => {
      if (message.type === 'session') {
        asked.push(message)
        // Как настоящий роутер: не просили — профиля в ответе нет.
        return { ok: true, value: SESSION }
      }
      return signedIn(message)
    },
  })
  page.hello({ wants: 'claude', stage: 'need' })
  await settle()
  page.click({ service: 'claude' })
  await settle()
  assert.deepEqual(plain(asked), [{ type: 'session', service: 'claude', profile: false }])
  assert.deepEqual(plain(page.delivered), [{ service: 'claude', value: SESSION }])
})

// Просьба страницы держится у Claude, ChatGPT, Grok и Higgsfield — и не держится у Gemini: его сессия уходит как есть. Краснеет, если
// скрипт страницы снова пропускает просьбу только у Claude или начинает нести её и Gemini.
for (const [service, carried] of [['chatgpt', true], ['grok', true], ['higgsfield', true], ['gemini', false]]) {
  test(`сведения о браузере: просьба страницы у ${service} — ${carried ? 'доходит до фона' : 'не доходит: у Gemini их нет'}`, async () => {
    const asked = []
    const page = mountContent({
      background: (message) => {
        if (message.type === 'session') asked.push(message)
        if (message.type === 'session') return { ok: true, value: `${service}-session` }
        if (message.type === 'status') return { services: { [service]: { signedIn: true } } }
        return null
      },
    })
    page.hello({ wants: service, stage: 'need', profile: true })
    await settle()
    page.click({ service })
    await settle()
    assert.deepEqual(plain(asked), [{ type: 'session', service, profile: carried }])
  })
}

// ───── Подтверждение входа Google ─────
//
// Gemini иногда просит подтвердить вход в аккаунт Google: страница заказа на этапе `confirm` показывает кнопку, а скрипт
// страницы по НАСТОЯЩЕМУ нажатию просит фон открыть окно проверки, потом кладёт возврат Google в страницу — событием
// документа, как сессию (в адресе возврата одноразовый код входа).
const APP_BACK = 'com.google.sso.client-1:/authCallback'
const RETURN_URL = APP_BACK + '?login=code&code=4%2F0A-SECRET'
const confirmBackground = (answers = {}) => (message) => {
  if (message.type === 'confirm') return answers.confirm ?? { ok: true }
  if (message.type === 'confirm-ping') return answers.ping ?? { alive: true }
  if (message.type === 'status') return { services: { gemini: { signedIn: true, account: 'alex•••@example.com' } } }
  return null
}
const waitingGemini = (page, stage = 'confirm') => page.hello({ wants: 'gemini', stage, order: { no: '4BB3D68B', title: 'Gemini Pro', plan: 'Pro' } })

test('подтверждение входа: настоящее нажатие на кнопку — фон получает проверенное задание, странице «открываю»', async () => {
  const page = mountContent({ background: confirmBackground() })
  waitingGemini(page)
  page.clickConfirm()
  await settle()
  const asked = page.sent.filter((m) => m.type === 'confirm')
  assert.equal(asked.length, 1)
  const task = plain(asked[0].task)
  assert.equal(task.id, 'AUTH-1')
  assert.equal(task.url, 'https://accounts.google.com/embedded/setup/v2/safarivc?ltmpl=mail&as=abc')
  assert.equal(task.back, APP_BACK, 'адрес возврата — база без запроса')
  assert.equal(ofType(page, 'confirming').length, 1)
  assert.deepEqual(plain(ofType(page, 'confirming')[0].data), { astrum: 'astrum-ext', type: 'confirming', service: 'gemini' })
})

test('подтверждение входа: нажатие скриптом страницы, мимо кнопки, не на том этапе или с чужим заданием окна не открывает', async () => {
  const page = mountContent({ background: confirmBackground() })
  waitingGemini(page)
  page.clickConfirm({ trusted: false })
  page.clickConfirm({ onButton: false })
  page.clickConfirm({ service: 'claude' })
  page.clickConfirm({ attrs: { 'data-astrum-confirm-url': 'https://evil.example/embedded/setup/v2/safarivc' } })
  page.clickConfirm({ attrs: { 'data-astrum-confirm-back': 'com.evil.app:/authCallback' } })
  await settle()
  assert.deepEqual(page.sent.filter((m) => m.type === 'confirm'), [])
  // Заказ ждёт не подтверждения, а сессию — кнопка подтверждения ничего не значит.
  for (const stage of ['need', 'have', 'running']) {
    const other = mountContent({ background: confirmBackground() })
    waitingGemini(other, stage)
    other.clickConfirm()
    await settle()
    assert.deepEqual(other.sent.filter((m) => m.type === 'confirm'), [], stage)
  }
  // Заказ другого сервиса — тоже нет.
  const claude = mountContent({ background: confirmBackground() })
  claude.hello({ wants: 'claude', stage: 'confirm', order: { no: '4BB3D68B', title: 'Claude Max 5x' } })
  claude.clickConfirm({ service: 'claude' })
  await settle()
  assert.deepEqual(claude.sent.filter((m) => m.type === 'confirm'), [])
  // Не страница заказа (главная): о заказе скрипт не слушает вовсе.
  const home = mountContent({ background: confirmBackground(), path: '/' })
  waitingGemini(home)
  home.clickConfirm()
  await settle()
  assert.deepEqual(home.sent.filter((m) => m.type === 'confirm'), [])
})

test('подтверждение входа: возврат Google кладётся в страницу событием документа, а не сообщением окна', async () => {
  const page = mountContent({ background: confirmBackground() })
  waitingGemini(page)
  page.clickConfirm()
  await settle()
  await page.fromExtension({ type: 'confirm-result', task: 'AUTH-1', ok: true, callback: RETURN_URL })
  await settle()
  assert.deepEqual(plain(page.confirmed), [{ service: 'gemini', task: 'AUTH-1', callback: RETURN_URL }])
  // В сообщения окна — которые слышит любой скрипт страницы — одноразовый код не попадает.
  assert.equal(JSON.stringify(page.posted).includes('SECRET'), false)
  // Опрос «окно живо?» после результата остановлен.
  assert.equal(page.intervals().length, 0)
})

test('подтверждение входа: чужой итог — не от расширения, не про это задание, с чужим адресом, после смены этапа — странице не уходит', async () => {
  const page = mountContent({ background: confirmBackground() })
  waitingGemini(page)
  page.clickConfirm()
  await settle()
  // Не от расширения.
  await page.fromExtension({ type: 'confirm-result', task: 'AUTH-1', ok: true, callback: RETURN_URL }, { id: 'another-extension' })
  // Про другое задание.
  await page.fromExtension({ type: 'confirm-result', task: 'AUTH-OTHER', ok: true, callback: RETURN_URL })
  assert.deepEqual(page.confirmed, [])
  // Адрес не из задания (чужое приложение или хвост другой страницы): страница получает отказ, но не адрес.
  await page.fromExtension({ type: 'confirm-result', task: 'AUTH-1', ok: true, callback: 'com.google.sso.other:/authCallback?code=1' })
  await settle()
  assert.deepEqual(page.confirmed, [])
  assert.equal(JSON.stringify(plain(ofType(page, 'confirm-fail').map((p) => p.data))), JSON.stringify([{ astrum: 'astrum-ext', type: 'confirm-fail', service: 'gemini', code: 'bad_return' }]))
  // Этап сменился, пока окно было открыто: класть возврат уже некуда.
  const later = mountContent({ background: confirmBackground() })
  waitingGemini(later)
  later.clickConfirm()
  await settle()
  waitingGemini(later, 'running')
  await later.fromExtension({ type: 'confirm-result', task: 'AUTH-1', ok: true, callback: RETURN_URL })
  assert.deepEqual(later.confirmed, [])
  // Страница ушла со своего заказа (сайт сменил страницу без перезагрузки).
  const away = mountContent({ background: confirmBackground() })
  waitingGemini(away)
  away.clickConfirm()
  await settle()
  away.go('/')
  await away.fromExtension({ type: 'confirm-result', task: 'AUTH-1', ok: true, callback: RETURN_URL })
  assert.deepEqual(away.confirmed, [])
})

test('подтверждение входа: окно закрыли или не открыли — странице «confirm-fail» с причиной, секрета в ней нет', async () => {
  const closed = mountContent({ background: confirmBackground() })
  waitingGemini(closed)
  closed.clickConfirm()
  await settle()
  await closed.fromExtension({ type: 'confirm-result', task: 'AUTH-1', ok: false, code: 'closed' })
  assert.deepEqual(plain(ofType(closed, 'confirm-fail').map((p) => p.data.code)), ['closed'])
  assert.deepEqual(closed.confirmed, [])
  // Фон окно не открыл — причина его.
  const refused = mountContent({ background: confirmBackground({ confirm: { ok: false, code: 'unavailable' } }) })
  waitingGemini(refused)
  refused.clickConfirm()
  await settle()
  assert.deepEqual(plain(ofType(refused, 'confirm-fail').map((p) => p.data.code)), ['unavailable'])
  // Фон не ответил совсем (его нет) — тоже «unavailable», а не вечное «открываю».
  const silent = mountContent({ background: () => null })
  waitingGemini(silent)
  silent.clickConfirm()
  await settle()
  assert.deepEqual(plain(ofType(silent, 'confirm-fail').map((p) => p.data.code)), ['unavailable'])
})

test('подтверждение входа: пока окно открыто, раз в двадцать секунд спрашиваем «окно живо?»; потерялось — странице «lost»', async () => {
  let alive = true
  const page = mountContent({ background: (m) => (m.type === 'confirm-ping' ? { alive } : confirmBackground()(m)) })
  waitingGemini(page)
  page.clickConfirm()
  await settle()
  assert.equal(page.intervals().length, 1)
  assert.equal(page.intervals()[0].ms, 20_000)
  await page.tick()
  assert.equal(page.sent.filter((m) => m.type === 'confirm-ping').length, 1)
  assert.deepEqual(ofType(page, 'confirm-fail'), [])
  alive = false
  await page.tick()
  assert.deepEqual(plain(ofType(page, 'confirm-fail').map((p) => p.data.code)), ['lost'])
  assert.equal(page.intervals().length, 0)
})

test('подтверждение входа: то же нажатие дважды не плодит окон — фон поднимает прежнее', async () => {
  const page = mountContent({ background: confirmBackground() })
  waitingGemini(page)
  page.clickConfirm()
  await settle()
  page.clickConfirm()
  await settle()
  assert.equal(page.sent.filter((m) => m.type === 'confirm').length, 2, 'фону уходят оба: он решает, что поднять')
  assert.equal(page.intervals().length, 1, 'опрос один')
  assert.equal(ofType(page, 'confirming').length, 1)
})

// ───── Выбор аккаунта Google (Gemini) ─────
// Страница просит список вошедших аккаунтов и называет выбранный в обёртке кнопки передачи: `data-astrum-account` (номер) и
// `data-astrum-account-mask` (маска). Скрипт страницы ничего не придумывает: список — от фона, название — к фону как есть.

const PICK_MASKS = ['alex•••@example.com', 'work•••@example.com']
const PICK_VALUE = JSON.stringify({ format: 'google-cookie-export/v1', cookies: [{ name: 'SID', value: 'x'.repeat(20) }] })
const pickBackground = (accounts = { ok: true, list: PICK_MASKS }) => (message) => {
  if (message.type === 'accounts') return accounts
  if (message.type === 'session') return { ok: true, value: PICK_VALUE }
  if (message.type === 'account') return { account: 'work•••@example.com' }
  return null
}
/** Человек нажал ссылку «Другой аккаунт Google»: настоящее нажатие внутри обёртки `data-astrum-accounts`. */
const askAccounts = async (page, over = {}) => {
  page.clickAccounts(over)
  await settle()
}
const WORK = { 'data-astrum-account': '1', 'data-astrum-account-mask': 'work•••@example.com' }
const sessionAsks = (page) => plain(page.sent.filter((m) => m.type === 'session'))

test('выбор аккаунта: настоящее нажатие на ссылку — скрипт спрашивает фон и отвечает странице только тем, что отдал фон', async () => {
  const page = mountContent({ background: pickBackground() })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  await askAccounts(page)
  assert.deepEqual(plain(page.sent.filter((m) => m.type === 'accounts')), [{ type: 'accounts', service: 'gemini' }])
  assert.deepEqual(plain(ofType(page, 'accounts').map((p) => p.data)), [{ astrum: 'astrum-ext', type: 'accounts', service: 'gemini', list: PICK_MASKS }])
  // Фон не прочитал список (отказ, пусто, мусор) — странице `null`: она позовёт запасной путь, а не будет ждать.
  for (const answer of [{ ok: false, code: 'unavailable' }, null, { ok: true }, { ok: true, list: 'x' }]) {
    const broken = mountContent({ background: pickBackground(answer) })
    broken.hello({ wants: 'gemini', stage: 'need' })
    await settle()
    await askAccounts(broken)
    assert.deepEqual(plain(ofType(broken, 'accounts').map((p) => p.data.list)), [null], JSON.stringify(answer))
  }
})

test('выбор аккаунта: в ответ уходят только строки, не больше потолка', async () => {
  const many = Array.from({ length: 12 }, (_, n) => `u${n}•••@example.com`)
  const page = mountContent({ background: pickBackground({ ok: true, list: ['ok•••@example.com', 5, null, { a: 1 }, ...many] }) })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  await askAccounts(page)
  const list = ofType(page, 'accounts')[0].data.list
  assert.equal(list.length, 6)
  assert.ok(list.every((mask) => typeof mask === 'string'))
  assert.equal(list[0], 'ok•••@example.com')
})

// ⚠️⚠️ Список адресов всех аккаунтов браузера отдаётся ТОЛЬКО по настоящему нажатию человека (как сессия): сообщением страницы
// просить его нельзя — иначе метрика или чужой скрипт на странице заказа читали бы адреса, в том числе рабочие, без единого нажатия.
// Вернуть слушателю сообщений ветку `accounts`, снять `isTrusted` или проверку обёртки — тест краснеет.
test('выбор аккаунта: не настоящее нажатие, нажатие мимо ссылки, другой сервис и просьба сообщением страницы — списка не просят и не отдают', async () => {
  const page = mountContent({ background: pickBackground() })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  await askAccounts(page, { trusted: false })
  await askAccounts(page, { onLink: false })
  await askAccounts(page, { service: 'claude' })
  await askAccounts(page, { service: 'nope' })
  page.rawMessage({ data: { astrum: 'astrum-page', type: 'accounts', service: 'gemini' } })
  page.rawMessage({ origin: 'https://evil.example', data: { astrum: 'astrum-page', type: 'accounts', service: 'gemini' } })
  await settle()
  assert.equal(page.sent.some((m) => m.type === 'accounts'), false)
  assert.deepEqual(ofType(page, 'accounts'), [])
})

test('выбор аккаунта: список — только пока заказ ждёт сессию Gemini; другому этапу и чужому заказу — ни запроса, ни ответа', async () => {
  const idle = [
    { wants: 'claude', stage: 'need' },
    { wants: 'gemini', stage: 'running' },
    { wants: 'gemini', stage: 'have' },
    { wants: null, stage: null, order: null },
  ]
  for (const hello of idle) {
    const page = mountContent({ background: pickBackground() })
    page.hello(hello)
    await settle()
    await askAccounts(page)
    assert.equal(page.sent.some((m) => m.type === 'accounts'), false, JSON.stringify(hello))
    assert.deepEqual(ofType(page, 'accounts'), [], JSON.stringify(hello))
  }
})

test('выбор аккаунта: заказ ушёл с экрана, пока список читался, — странице он не отправляется', async () => {
  let release
  const page = mountContent({ background: (m) => (m.type === 'accounts' ? new Promise((resolve) => (release = () => resolve({ ok: true, list: PICK_MASKS }))) : pickBackground()(m)) })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  await askAccounts(page)
  page.hello({ wants: null, stage: null, order: null })
  release()
  await settle()
  assert.deepEqual(ofType(page, 'accounts'), [])
})

test('выбор аккаунта: «аккаунты изменились» при передаче — странице отказ и СВЕЖИЙ список вдогонку, чтобы выбрать заново', async () => {
  const page = mountContent({
    background: (m) => {
      if (m.type === 'session') return { ok: false, code: 'account_changed' }
      return pickBackground()(m)
    },
  })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  page.click({ service: 'gemini', attrs: WORK })
  await settle()
  assert.deepEqual(plain(ofType(page, 'fail').map((p) => p.data.code)), ['account_changed'])
  assert.deepEqual(plain(ofType(page, 'accounts').map((p) => p.data.list)), [PICK_MASKS])
  assert.equal(page.delivered.length, 0)
  // Другой отказ — списка вдогонку нет: он нужен только когда выбор устарел.
  const other = mountContent({ background: (m) => (m.type === 'session' ? { ok: false, code: 'unavailable' } : pickBackground()(m)) })
  other.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  other.click({ service: 'gemini', attrs: WORK })
  await settle()
  assert.deepEqual(ofType(other, 'accounts'), [])
})

test('выбор аккаунта: нажатие с выбранным — фону уходят номер и маска; без выбора ключа `account` нет вовсе', async () => {
  const page = mountContent({ background: pickBackground() })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  page.click({ service: 'gemini', attrs: WORK })
  await settle()
  assert.deepEqual(sessionAsks(page), [{ type: 'session', service: 'gemini', profile: false, account: { index: 1, mask: 'work•••@example.com' } }])
  assert.equal(page.delivered.length, 1)
  // Без выбора — как прежде: основной аккаунт, и в просьбе названия нет.
  const plainPage = mountContent({ background: pickBackground() })
  plainPage.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  plainPage.click({ service: 'gemini' })
  await settle()
  assert.deepEqual(sessionAsks(plainPage), [{ type: 'session', service: 'gemini', profile: false }])
})

test('выбор аккаунта: негодное название на кнопке — отказ странице, фон сессию не читает; одного из двух атрибутов мало', async () => {
  const bad = [
    { 'data-astrum-account': '1' },
    { 'data-astrum-account-mask': 'work•••@example.com' },
    { 'data-astrum-account': '0', 'data-astrum-account-mask': 'work•••@example.com' },
    { 'data-astrum-account': 'x', 'data-astrum-account-mask': 'work•••@example.com' },
    { 'data-astrum-account': '1', 'data-astrum-account-mask': 'work.scar@example.com' },
  ]
  for (const attrs of bad) {
    const page = mountContent({ background: pickBackground() })
    page.hello({ wants: 'gemini', stage: 'need' })
    await settle()
    page.click({ service: 'gemini', attrs })
    await settle()
    assert.deepEqual(sessionAsks(page), [], JSON.stringify(attrs))
    assert.equal(page.delivered.length, 0, JSON.stringify(attrs))
    assert.deepEqual(plain(ofType(page, 'fail').map((p) => p.data.code)), ['bad_account'], JSON.stringify(attrs))
  }
})

test('выбор аккаунта: «Передать сессию» в окне расширения берёт выбор с кнопки страницы', async () => {
  const page = mountContent({ background: pickBackground() })
  page.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  page.wrap('gemini', WORK)
  assert.deepEqual(plain(await page.fromExtension({ type: 'handoff', service: 'gemini' })), { ok: true })
  assert.deepEqual(sessionAsks(page), [{ type: 'session', service: 'gemini', profile: false, account: { index: 1, mask: 'work•••@example.com' } }])
  // Кнопки нет или выбора нет — основной аккаунт.
  const bare = mountContent({ background: pickBackground() })
  bare.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  assert.deepEqual(plain(await bare.fromExtension({ type: 'handoff', service: 'gemini' })), { ok: true })
  bare.hello({ wants: 'gemini', stage: 'need' })
  bare.wrap('gemini', {})
  await bare.fromExtension({ type: 'handoff', service: 'gemini' })
  assert.deepEqual(sessionAsks(bare), [{ type: 'session', service: 'gemini', profile: false }, { type: 'session', service: 'gemini', profile: false }])
  // Негодное название на кнопке — отказ и из окна.
  const broken = mountContent({ background: pickBackground() })
  broken.hello({ wants: 'gemini', stage: 'need' })
  await settle()
  broken.wrap('gemini', { 'data-astrum-account': '1' })
  assert.deepEqual(plain(await broken.fromExtension({ type: 'handoff', service: 'gemini' })), { ok: false, code: 'bad_account' })
  assert.deepEqual(sessionAsks(broken), [])
})
