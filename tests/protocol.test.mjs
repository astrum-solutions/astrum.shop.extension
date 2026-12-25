// Правила «кому и когда можно отдать сессию» и то, что окно показывает.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { ATTEMPT_PATH, EXT_ID, ORDER_ID, ORDER_NO, ORDER_PATH, SITE } from './_harness.mjs'

const require = createRequire(import.meta.url)
const P = require('../src/protocol.js')

const POPUP = `chrome-extension://${EXT_ID}/popup.html`
const ORIGINS = [SITE]
const ourTab = (over = {}) => ({ id: EXT_ID, tab: { id: 7 }, frameId: 0, url: `${SITE}/order/4bb3d68b`, ...over })

test('фон отвечает своему скрипту на странице нашего сайта и своему окну', () => {
  assert.equal(P.mayServe(ourTab(), EXT_ID, ORIGINS, POPUP), true)
  assert.equal(P.mayServe({ id: EXT_ID, url: POPUP }, EXT_ID, ORIGINS, POPUP), true)
  assert.equal(P.mayServe({ id: EXT_ID, url: POPUP + '?x=1' }, EXT_ID, ORIGINS, POPUP), true)
})

test('чужому сайту, чужому расширению и вложенному кадру фон не отвечает', () => {
  assert.equal(P.mayServe(ourTab({ url: 'https://evil.example/order/1' }), EXT_ID, ORIGINS, POPUP), false)
  // Похожий адрес — не наш: сверяем адрес целиком, а не началом строки.
  assert.equal(P.mayServe(ourTab({ url: 'https://astrum.shop.evil.example/order/1' }), EXT_ID, ORIGINS, POPUP), false)
  assert.equal(P.mayServe(ourTab({ url: 'http://astrum.shop/order/1' }), EXT_ID, ORIGINS, POPUP), false)
  assert.equal(P.mayServe(ourTab({ id: 'someoneelse' }), EXT_ID, ORIGINS, POPUP), false)
  assert.equal(P.mayServe(ourTab({ frameId: 3 }), EXT_ID, ORIGINS, POPUP), false)
  assert.equal(P.mayServe(ourTab({ url: 'not a url' }), EXT_ID, ORIGINS, POPUP), false)
  assert.equal(P.mayServe({ id: EXT_ID, url: `chrome-extension://${EXT_ID}/other.html` }, EXT_ID, ORIGINS, POPUP), false)
  assert.equal(P.mayServe(null, EXT_ID, ORIGINS, POPUP), false)
})

// Поддомен активации по ключу — наш сайт из манифеста: его скрипту фон отвечает, но тоже только в верхнем кадре. Окно
// магазина-партнёра на его сайте — вложенный кадр, и в нём сессии нет (`frameId` не 0).
test('поддомен активации — наш сайт из манифеста, и тоже только верхний кадр', () => {
  const origins = P.originsOf(['https://astrum.shop/*', 'https://activate.astrum.shop/*'])
  assert.deepEqual(origins, ['https://astrum.shop', 'https://activate.astrum.shop'])
  const attemptTab = ourTab({ url: `https://activate.astrum.shop${ATTEMPT_PATH}` })
  assert.equal(P.senderKind(attemptTab, EXT_ID, origins, POPUP), 'page')
  assert.equal(P.senderKind({ ...attemptTab, frameId: 2 }, EXT_ID, origins, POPUP), null)
  assert.equal(P.senderKind(ourTab({ url: `https://activate.astrum.shop.evil.example${ATTEMPT_PATH}` }), EXT_ID, origins, POPUP), null)
  assert.equal(P.senderKind(ourTab({ url: `https://evilactivate.astrum.shop${ATTEMPT_PATH}` }), EXT_ID, origins, POPUP), null)
  assert.equal(P.senderKind(ourTab({ url: `http://activate.astrum.shop${ATTEMPT_PATH}` }), EXT_ID, origins, POPUP), null)
})

test('фон различает, кто спрашивает: своё окно или скрипт страницы', () => {
  assert.equal(P.senderKind(ourTab(), EXT_ID, ORIGINS, POPUP), 'page')
  assert.equal(P.senderKind({ id: EXT_ID, url: POPUP }, EXT_ID, ORIGINS, POPUP), 'popup')
  // Окно, открытое вкладкой, — всё равно окно: адрес расширения странице сайта не достанется.
  assert.equal(P.senderKind({ id: EXT_ID, url: POPUP, tab: { id: 3 }, frameId: 0 }, EXT_ID, ORIGINS, POPUP), 'popup')
  assert.equal(P.senderKind(ourTab({ url: 'https://evil.example/' }), EXT_ID, ORIGINS, POPUP), null)
})

test('сборка «только Скопировать» странице не отвечает вовсе', () => {
  assert.equal(P.mayServe(ourTab(), EXT_ID, [], POPUP), false)
  assert.equal(P.mayServe({ id: EXT_ID, url: POPUP }, EXT_ID, [], POPUP), true)
})

const clickOn = (service, trusted = true) => ({
  isTrusted: trusted,
  target: { closest: (selector) => (selector === '[data-astrum-handoff]' ? { getAttribute: () => service } : null) },
})

test('передачу запускает только настоящее нажатие человека на кнопку передачи', () => {
  assert.equal(P.handoffTarget(clickOn('claude')), 'claude')
  assert.equal(P.handoffTarget(clickOn('grok')), 'grok')
  // Gemini — равноправный сервис: кнопка передачи на нашей странице заказа запускает отдачу его сессии.
  assert.equal(P.handoffTarget(clickOn('gemini')), 'gemini')
  // Нажатие, созданное скриптом страницы: `isTrusted` у него нет — сессию не отдаём.
  assert.equal(P.handoffTarget(clickOn('claude', false)), null)
  assert.equal(P.handoffTarget({ target: clickOn('claude').target }), null)
  // Нажатие мимо кнопки и кнопка с незнакомым сервисом.
  assert.equal(P.handoffTarget({ isTrusted: true, target: { closest: () => null } }), null)
  assert.equal(P.handoffTarget(clickOn('gmail')), null)
  assert.equal(P.handoffTarget(null), null)
})

test('отдаём сессию только того сервиса, который ждёт заказ, и только пока он её ждёт', () => {
  assert.equal(P.mayHandoff('claude', 'claude', 'need'), true)
  assert.equal(P.mayHandoff('chatgpt', 'claude', 'need'), false)
  assert.equal(P.mayHandoff('claude', null, 'need'), false)
  assert.equal(P.mayHandoff('gmail', 'gmail', 'need'), false)
  // Сессия уже в форме заказа или идёт включение — второй раз класть её некуда.
  assert.equal(P.mayHandoff('claude', 'claude', 'have'), false)
  assert.equal(P.mayHandoff('claude', 'claude', 'running'), false)
  assert.equal(P.mayHandoff('claude', 'claude', null), false)
  assert.equal(P.mayHandoff('claude', 'claude'), false)
})

test('страница заказа — по адресу: заказ и его номер расширение читает само', () => {
  assert.equal(P.orderIdOf(ORDER_PATH), ORDER_ID)
  assert.equal(P.orderIdOf('/order/5BCC256C-3E9F-5002-AEC0-7A79364FBA47'), '5bcc256c-3e9f-5002-aec0-7a79364fba47')
  assert.equal(P.orderIdOf(ORDER_PATH + '/'), ORDER_ID)
  // Главная (с примером «Как это работает»), каталог, список заказов, оформление, кабинет, админка — не заказ.
  for (const path of ['/', '/product/claude-pro', '/orders', '/checkout', '/order/continue', '/account', `/admin/orders/${ORDER_ID}`]) {
    assert.equal(P.orderIdOf(path), null, path)
  }
  // Похожее на заказ, но не он: короткий номер, лишний хвост, чужой путь перед ним.
  assert.equal(P.orderIdOf('/order/4bb3d68b'), null)
  assert.equal(P.orderIdOf(ORDER_PATH + '/x'), null)
  assert.equal(P.orderIdOf('/x' + ORDER_PATH), null)
  assert.equal(P.orderIdOf(undefined), null)
  assert.equal(P.orderIdOf({ toString: () => ORDER_PATH }), null)
  // Номер — каким его видит покупатель на странице заказа.
  assert.equal(P.orderNoOf(ORDER_ID), ORDER_NO)
  assert.equal(P.orderNoOf('5bcc256c-3e9f-5002-aec0-7a79364fba47'), '5BCC256C')
  assert.equal(P.orderNoOf(null), '')
})

// Поддомен активации по ключу (подписку продал другой магазин ключом): страница попытки — `/a/<id>`, и только на нём.
// Путь чужого хоста не в счёт: `/order/<id>` на поддомене и `/a/<id>` на сайте магазина — не заказ.
test('страница попытки активации по ключу — `/a/<id>` и только на поддомене активации', () => {
  const ACTIVATE = 'activate.astrum.shop'
  const SITE_HOST = 'astrum.shop'
  assert.equal(P.isActivationHost(ACTIVATE), true)
  assert.equal(P.isActivationHost('ACTIVATE.astrum.shop'), true)
  assert.equal(P.isActivationHost('activate.localhost'), true)
  for (const host of [SITE_HOST, 'localhost', 'notactivate.astrum.shop', 'activateastrum.shop', '', null, undefined, 7]) {
    assert.equal(P.isActivationHost(host), false, String(host))
  }
  assert.equal(P.orderIdOf(ATTEMPT_PATH, ACTIVATE), ORDER_ID)
  assert.equal(P.orderIdOf(`/a/${ORDER_ID.toUpperCase()}/`, ACTIVATE), ORDER_ID)
  assert.equal(P.orderIdOf(ORDER_PATH, SITE_HOST), ORDER_ID)
  // Хост не назван — сайт магазина.
  assert.equal(P.orderIdOf(ATTEMPT_PATH), null)
  // Путь чужого хоста.
  assert.equal(P.orderIdOf(ORDER_PATH, ACTIVATE), null)
  assert.equal(P.orderIdOf(ATTEMPT_PATH, SITE_HOST), null)
  // Поле для ключа, окно на сайте другого магазина, демо, внутренний адрес карточки — не заказ.
  for (const path of ['/', '/embed', '/demo', '/demo/embed', `/activate/a/${ORDER_ID}`, `/a/${ORDER_ID}/embed`, '/a/4bb3d68b', `/x/a/${ORDER_ID}`]) {
    assert.equal(P.orderIdOf(path, ACTIVATE), null, path)
  }
  const hello = { wants: 'gemini', stage: 'need', order: { id: ORDER_ID, title: 'Gemini Pro', plan: 'Pro', eta: '' } }
  assert.deepEqual(P.heard(hello, ATTEMPT_PATH, ACTIVATE), {
    id: ORDER_ID,
    wants: 'gemini',
    stage: 'need',
    order: { no: ORDER_NO, title: 'Gemini Pro', plan: 'Pro', eta: '' },
    profile: false,
  })
  assert.equal(P.heard(hello, '/', ACTIVATE), P.NO_ORDER)
  assert.equal(P.heard(hello, '/embed', ACTIVATE), P.NO_ORDER)
  assert.equal(P.heard(hello, ORDER_PATH, ACTIVATE), P.NO_ORDER)
  assert.equal(P.heard(hello, ATTEMPT_PATH, SITE_HOST), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, order: { ...hello.order, id: '5bcc256c-3e9f-5002-aec0-7a79364fba47' } }, ATTEMPT_PATH, ACTIVATE), P.NO_ORDER)
})

test('рассказ о заказе расширение слушает только на странице заказа и только о заказе из её адреса', () => {
  const hello = { wants: 'chatgpt', stage: 'need', order: { id: ORDER_ID, no: 'FFFFFFFF', title: 'ChatGPT Plus', plan: 'Plus', eta: '' } }
  // Номер — по адресу, а не со слов страницы.
  const order = { no: ORDER_NO, title: 'ChatGPT Plus', plan: 'Plus', eta: '' }
  assert.deepEqual(P.heard(hello, ORDER_PATH), { id: ORDER_ID, wants: 'chatgpt', stage: 'need', order, profile: false })
  assert.deepEqual(P.heard({ ...hello, order: { ...hello.order, id: ORDER_ID.toUpperCase() } }, ORDER_PATH), { id: ORDER_ID, wants: 'chatgpt', stage: 'need', order, profile: false })
  // Так настоящая сессия однажды ушла в пример на главной (10.11.2026, до публикации): та же форма заказа, но страница — не заказ.
  assert.equal(P.heard(hello, '/'), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, order: { title: 'ChatGPT Plus', plan: 'Plus' } }, '/'), P.NO_ORDER)
  assert.equal(P.heard(hello, '/orders'), P.NO_ORDER)
  // Страница заказа, но рассказ — о другом заказе или без заказа вовсе: не слушаем.
  assert.equal(P.heard({ ...hello, order: { ...hello.order, id: '5bcc256c-3e9f-5002-aec0-7a79364fba47' } }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, order: { title: 'ChatGPT Plus' } }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, order: { ...hello.order, id: 7 } }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, order: null }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, order: ORDER_ID }, ORDER_PATH), P.NO_ORDER)
  // Незнакомый сервис, непонятный этап, «заказ ушёл с экрана», мусор — не заказ и на странице заказа.
  assert.equal(P.heard({ ...hello, wants: 'gmail' }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard({ ...hello, stage: 'paid' }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard({ wants: null, stage: null, order: null }, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard(null, ORDER_PATH), P.NO_ORDER)
  assert.equal(P.heard('chatgpt', ORDER_PATH), P.NO_ORDER)
  assert.deepEqual({ ...P.NO_ORDER }, { id: null, wants: null, stage: null, order: null, profile: false })
  // Подписей страница не дала — заказ всё равно заказ: номер у него есть.
  assert.deepEqual(P.heard({ wants: 'claude', stage: 'running', order: { id: ORDER_ID } }, ORDER_PATH), {
    id: ORDER_ID,
    wants: 'claude',
    stage: 'running',
    order: { no: ORDER_NO, title: '', plan: '', eta: '' },
    profile: false,
  })
})

test('адреса сайта берутся из манифеста', () => {
  assert.deepEqual(P.originsOf(['https://astrum.shop/*', 'http://localhost:3000/*']), ['https://astrum.shop', 'http://localhost:3000'])
  // Шаблон «все сайты» адресом не становится.
  assert.deepEqual(P.originsOf(['<all_urls>', 'https://*/*', '*://astrum.shop/*']), [])
  assert.deepEqual(P.originsOf(undefined), [])
})

test('о заказе страница рассказывает только короткими строками, номер — свой', () => {
  assert.deepEqual(P.cleanOrder({ no: 'FFFFFFFF', title: 'Claude Max 5x', plan: 'Max 5x', eta: 'Обычно 15–20 минут' }, ORDER_NO), {
    no: ORDER_NO,
    title: 'Claude Max 5x',
    plan: 'Max 5x',
    eta: 'Обычно 15–20 минут',
  })
  const long = P.cleanOrder({ title: 'a\nb' + 'c'.repeat(200), plan: 7, eta: 'e'.repeat(99) }, ORDER_NO)
  assert.equal(long.title.length, 60)
  assert.equal(long.title.includes('\n'), false)
  assert.equal(long.plan, '')
  assert.equal(long.eta.length, 60)
  // Подписей нет или они не объект — заказ остаётся заказом, с пустыми подписями.
  assert.deepEqual(P.cleanOrder(null, ORDER_NO), { no: ORDER_NO, title: '', plan: '', eta: '' })
  assert.deepEqual(P.cleanOrder('Claude', ORDER_NO), { no: ORDER_NO, title: '', plan: '', eta: '' })
  // Номера нет (страница — не заказ) — и заказа нет, что бы страница ни рассказала.
  assert.equal(P.cleanOrder({ no: '4BB3D68B', title: 'Claude Max 5x' }, null), null)
  assert.equal(P.cleanOrder({ no: '4BB3D68B', title: 'Claude Max 5x' }), null)
})

test('окно показывает заказ с вкладки перед глазами; иначе — тот, которому нужна сессия', () => {
  const order = (no) => ({ no, title: '', plan: '', eta: '' })
  const need = { tabId: 1, wants: 'claude', stage: 'need', active: false, order: order('AAAAAAAA') }
  const front = { tabId: 2, wants: 'grok', stage: 'need', active: true, order: order('BBBBBBBB') }
  const running = { tabId: 3, wants: 'chatgpt', stage: 'running', active: false, order: order('CCCCCCCC') }
  const have = { tabId: 4, wants: 'chatgpt', stage: 'have', active: true, order: order('DDDDDDDD') }
  assert.equal(P.pickOrder([need, front]), front)
  // Перед глазами заказ, в который сессию уже передали, а в другой вкладке её ждут: окно говорит про заказ перед
  // глазами («сессия в заказе»), а не зовёт «Передать сессию» в другую вкладку и не уводит с заказа.
  assert.equal(P.pickOrder([need, have]), have)
  assert.equal(P.pickOrder([have, need]), have)
  // Перед глазами не заказ: сначала тот, которому нужна сессия, потом любой.
  assert.equal(P.pickOrder([running, need]), need)
  assert.equal(P.pickOrder([running]), running)
  // Страница без заказа и ответ с незнакомым сервисом — не заказ: окно покажет список.
  assert.equal(P.pickOrder([{ tabId: 5, wants: null, stage: null, order: null }, { tabId: 6, wants: 'gmail', stage: 'need', order: order('EEEEEEEE') }, null]), null)
  // «Заказ» без номера — не заказ, даже с вкладки перед глазами (так в окно попал пример с главной).
  assert.equal(P.pickOrder([{ tabId: 7, wants: 'chatgpt', stage: 'need', active: true, order: order('') }]), null)
  assert.equal(P.pickOrder([{ tabId: 7, wants: 'chatgpt', stage: 'need', active: true, order: null }, running]), running)
  assert.equal(P.pickOrder([{ tabId: 7, wants: 'chatgpt', stage: 'need', active: true }]), null)
  assert.equal(P.pickOrder([]), null)
})

test('вид пропуска — по этапу заказа и по тому, вошёл ли человек', () => {
  assert.equal(P.passState('need', true), 'ready')
  assert.equal(P.passState('need', false), 'off')
  assert.equal(P.passState('have', false), 'have')
  assert.equal(P.passState('running', true), 'running')
})

test('пока читаем, вошёл ли человек, окно не говорит ни «готова», ни «не вошли»', () => {
  // Так окно раньше и «залипало»: на полсекунды показывало «не вошли» и «Войти», а потом — «готова».
  assert.equal(P.passState('need', null, true), 'wait')
  assert.equal(P.passState('need', undefined, true), 'wait')
  // Быстрый взгляд уже дал ответ — рисуем его сразу, полного ответа не ждём.
  assert.equal(P.passState('need', true, true), 'ready')
  assert.equal(P.passState('need', false, true), 'off')
  // Полный ответ пришёл, а вход так и неизвестен — как «не вошли»: кнопка ведёт войти.
  assert.equal(P.passState('need', null, false), 'off')
  // Сессия уже в заказе или идёт включение — читать вход незачем.
  assert.equal(P.passState('have', null, true), 'have')
  assert.equal(P.passState('running', null, true), 'running')
})

test('почта под маской — как на странице заказа', () => {
  // Так же маскирует почту сайт: половина имени, но не больше четырёх знаков и не меньше одного.
  assert.equal(P.maskEmail('alexander@example.com'), 'alex•••@example.com')
  // Длинное имя — на потолке: половина была бы восемь знаков, показываем четыре.
  assert.equal(P.maskEmail('alexander.petrov@example.com'), 'alex•••@example.com')
  assert.equal(P.maskEmail('demo123@astrum.test'), 'dem•••@astrum.test')
  assert.equal(P.maskEmail('ab@x.io'), 'a•••@x.io')
  assert.equal(P.maskEmail('a@x.io'), 'a•••@x.io')
  assert.equal(P.maskEmail('no-at-sign'), null)
  assert.equal(P.maskEmail(''), null)
  assert.equal(P.maskEmail(undefined), null)
})

// ───── Страница проверки личности Claude ─────
//
// Окно предлагает пройти проверку за человека, только если вкладка перед глазами — настоящая страница проверки. Адрес
// сверяется РАЗОБРАННЫМ, а не началом строки: двойники ниже «начинаются правильно».
const VERIFY = 'https://portal.anthropic.com/verify'
// Знак «собака» в адресах-двойниках собран из частей: в открытом коде строка вида `имя@хост` считалась бы почтой.
const AT = '@'

test('страница проверки узнаётся по разобранному адресу: https, хост ровно portal.anthropic.com, путь /verify или /verify/…', () => {
  for (const ok of [
    VERIFY,
    VERIFY + '/',
    VERIFY + '/identity',
    VERIFY + '/step/2?session=abc#top',
    VERIFY + '?next=%2F',
    // Порт по умолчанию браузер не пишет: тот же адрес.
    'https://portal.anthropic.com:443/verify',
    // Схему и хост браузер приводит к строчным.
    'HTTPS://Portal.Anthropic.com/verify',
  ]) {
    assert.equal(P.isVerifyPage(ok), true, ok)
  }
})

test('двойники и чужие адреса — не страница проверки: схема, хост, порт, логин, путь', () => {
  const doubles = [
    // схема
    'http://portal.anthropic.com/verify',
    'ftp://portal.anthropic.com/verify',
    'view-source:' + VERIFY,
    'blob:' + VERIFY,
    'data:text/html,' + VERIFY,
    'javascript:alert(1)',
    'about:blank',
    'chrome-extension://abcdefghijklmnopabcdefghijklmnop/verify',
    // хост: чужие, похожие и вложенные
    'https://portal.anthropic.com.evil.test/verify',
    'https://evilportal.anthropic.com/verify',
    'https://portal.anthropic.com.evil.test.example.org/verify',
    'https://sub.portal.anthropic.com/verify',
    'https://anthropic.com/verify',
    'https://console.anthropic.com/verify',
    'https://claude.ai/verify',
    'https://portal-anthropic.com/verify',
    'https://portal.anthropic.co/verify',
    // точка в конце хоста — другое имя
    'https://portal.anthropic.com./verify',
    // буква кириллицы вместо латинской
    'https://p\u043ertal.anthropic.com/verify',
    // полноширинная косая черта вместо обычной
    'https://portal.anthropic.com\uFF0Fverify',
    // чужой порт
    'https://portal.anthropic.com:8443/verify',
    'https://portal.anthropic.com:80/verify',
    // логин и пароль в адресе: настоящий хост — тот, что после знака «собака»
    `https://portal.anthropic.com${AT}example.org/verify`,
    `https://example.org${AT}portal.anthropic.com/verify`,
    `https://user:pass${AT}portal.anthropic.com/verify`,
    // пароль без логина — тоже логин в адресе
    `https://:pass${AT}portal.anthropic.com/verify`,
    `https://portal.anthropic.com:443${AT}example.org/verify`,
    // обратный слеш: браузер читает его как «/», другие разборщики — нет
    'https://portal.anthropic.com\\' + AT + 'example.org/verify',
    'https://portal.anthropic.com\\verify',
    'https://portal.anthropic.com/\\verify',
    'https://example.org\\' + AT + 'portal.anthropic.com/verify',
    // пробелы и управляющие знаки: браузер молча выбрасывает их из середины адреса
    ' ' + VERIFY,
    VERIFY + ' ',
    'https://portal.anthropic.com/ver\tify',
    'https://portal.anthropic.com/ver\nify',
    'https://por\ntal.anthropic.com/verify',
    VERIFY + '\u0000',
    VERIFY + '\u0085',
    // путь
    'https://portal.anthropic.com',
    'https://portal.anthropic.com/',
    'https://portal.anthropic.com/verifyx',
    'https://portal.anthropic.com/verify.html',
    'https://portal.anthropic.com/verify;x=1',
    'https://portal.anthropic.com/xverify',
    'https://portal.anthropic.com/api/verify',
    'https://portal.anthropic.com/VERIFY',
    'https://portal.anthropic.com/Verify',
    'https://portal.anthropic.com//verify',
    'https://portal.anthropic.com/%76erify',
    'https://portal.anthropic.com/verify%2Fx',
    'https://portal.anthropic.com/?next=/verify',
    'https://portal.anthropic.com/login#/verify',
    // адрес страницы проверки внутри чужого адреса
    'https://example.org/?u=' + encodeURIComponent(VERIFY),
    'https://example.org/' + VERIFY,
    // слишком длинная строка
    VERIFY + '?' + 'a'.repeat(9000),
    '',
  ]
  for (const url of doubles) assert.equal(P.isVerifyPage(url), false, JSON.stringify(url))
  // Не строки — не адрес, что бы у них ни лежало внутри.
  for (const value of [undefined, null, 42, true, {}, [VERIFY], { toString: () => VERIFY }, new URL(VERIFY)]) {
    assert.equal(P.isVerifyPage(value), false, String(value))
  }
})

test('вкладка перед глазами: только первая, и только номер и адрес — название и значок страницы не берём', () => {
  const tab = { id: 7, url: VERIFY, title: 'Подтверждение личности', favIconUrl: 'https://example.org/i.ico', pendingUrl: 'https://example.org/next' }
  assert.deepEqual(P.frontTabOf([tab]), { id: 7, url: VERIFY })
  // Ответ с несколькими вкладками: смотрим первую, чужих адресов не читаем.
  assert.deepEqual(P.frontTabOf([{ id: 1, url: 'https://example.org/' }, tab]), { id: 1, url: 'https://example.org/' })
  // Адреса нет (права на вкладку нет) или он не строка — «адреса не видно».
  assert.deepEqual(P.frontTabOf([{ id: 7 }]), { id: 7, url: null })
  assert.deepEqual(P.frontTabOf([{ id: 7, url: 42 }]), { id: 7, url: null })
  assert.deepEqual(P.frontTabOf([{ id: 'x', url: VERIFY }]), { id: null, url: VERIFY })
  for (const none of [[], null, undefined, 'tabs', {}, [null], ['x']]) assert.deepEqual(P.frontTabOf(none), { id: null, url: null })
})

test('порядок окон: заказ перед глазами, страница проверки перед глазами, заказ в другой вкладке, список', () => {
  const front = { tabId: 1, active: true, wants: 'claude', stage: 'need' }
  const other = { tabId: 2, active: false, wants: 'claude', stage: 'need' }
  // Заказ на вкладке перед глазами — пропуск, что бы ни говорил адрес.
  assert.equal(P.pickWindow(VERIFY, front), 'pass')
  assert.equal(P.pickWindow('https://astrum.shop/order/x', front), 'pass')
  assert.equal(P.pickWindow(null, front), 'pass')
  // Страница проверки перед глазами важнее заказа в соседней вкладке и списка.
  assert.equal(P.pickWindow(VERIFY, other), 'verify')
  assert.equal(P.pickWindow(VERIFY, null), 'verify')
  assert.equal(P.pickWindow(VERIFY + '/identity?x=1', undefined), 'verify')
  // Перед глазами другая страница: заказ в соседней вкладке — пропуск, иначе список.
  assert.equal(P.pickWindow('https://example.org/', other), 'pass')
  assert.equal(P.pickWindow('https://example.org/', null), 'list')
  assert.equal(P.pickWindow(null, null), 'list')
  assert.equal(P.pickWindow(undefined, undefined), 'list')
  // Двойник страницы проверки окна не меняет.
  assert.equal(P.pickWindow('https://portal.anthropic.com.evil.test/verify', null), 'list')
  assert.equal(P.pickWindow('https://portal.anthropic.com.evil.test/verify', other), 'pass')
})

// «Пройти за меня» ведёт на оформление услуги на сайте магазина: ссылка одна, и вся её суть видна из адреса — наш сайт,
// страница оформления, вид «на портале» выбран заранее. Ничего о вкладке, с которой пришли, в ней нет.
test('«Пройти за меня»: ссылка одна, ведёт на оформление на нашем сайте и сразу на вид «на портале»', () => {
  assert.equal(P.KYC_CHECKOUT_URL, 'https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal')
  const url = new URL(P.KYC_CHECKOUT_URL)
  // Наш сайт и только он: схема, хост, порт, без логина и пароля; путь — страница оформления, якоря нет.
  assert.equal(url.origin, SITE)
  assert.deepEqual([url.protocol, url.hostname, url.port, url.username, url.password, url.pathname, url.hash], ['https:', 'astrum.shop', '', '', '', '/checkout', ''])
  // Два параметра — товар и вид проверки; чужих нет: адрес вкладки, с которой пришли, в ссылку не попадает никогда.
  assert.deepEqual([...url.searchParams.entries()].sort(), [['kyc_mode', 'portal'], ['product', 'claude-identity-check']])
  assert.equal(P.KYC_CHECKOUT_URL.includes('anthropic'), false)
  assert.equal(P.VERIFY_HOST + P.VERIFY_PATH, 'portal.anthropic.com/verify')
})

// Бот магазина — только вход к услуге, а не её продолжение: из окна расширения в него не ведёт ничто.
test('ссылки на бота в общем языке расширения нет: ни имени константы, ни адреса среди значений', () => {
  assert.equal('KYC_BOT_URL' in P, false)
  const strings = Object.values(P).filter((value) => typeof value === 'string')
  // Положительный контроль: ссылка на оформление среди строк есть — перебор смотрит туда же, куда она положена.
  assert.ok(strings.includes(P.KYC_CHECKOUT_URL))
  for (const value of strings) assert.equal(/t\.me|telegram|astrumshopbot/i.test(value), false, value)
})

test('сведения о браузере страница просит явным `profile: true` — у Claude, ChatGPT, Grok и Higgsfield; у Gemini их нет', () => {
  const asks = (wants, profile) => P.heard({ wants, stage: 'need', order: { id: ORDER_ID, title: 'T', plan: 'P', eta: '' }, ...(profile === undefined ? {} : { profile }) }, ORDER_PATH)
  for (const wants of ['claude', 'chatgpt', 'grok', 'higgsfield']) {
    assert.equal(asks(wants, true).profile, true, wants)
    // Не просила или просила «как-нибудь» — не получает: подтягивать на «truthy» нельзя.
    for (const value of [undefined, false, 'true', 1, {}, null]) assert.equal(asks(wants, value).profile, false, `${wants} ${String(value)}`)
  }
  // У Gemini сведений о браузере нет вовсе: просьба страницы ничего не значит.
  assert.equal(asks('gemini', true).profile, false)
  assert.deepEqual(P.PROFILE_SERVICES, ['claude', 'chatgpt', 'grok', 'higgsfield'])
  // Рассказ не о заказе — не слушаем и просьбу: она не пережила бы NO_ORDER.
  assert.equal(P.heard({ wants: 'claude', stage: 'need', profile: true, order: { id: ORDER_ID } }, '/'), P.NO_ORDER)
  assert.equal(P.NO_ORDER.profile, false)
})

// ───── Подтверждение входа Google ─────
//
// Страница заказа сама называет задание окна (адрес проверки, адрес возврата, срок), поэтому расширение проверяет его жёстко:
// окно открывается только на странице проверки входа Google, возврат принимается только на адрес приложения Google из
// задания. Иначе любой скрипт на нашей странице открыл бы человеку чужую проверку и получил бы одноразовый код входа.
const NOW = 1_000_000
const GOOGLE_URL = 'https://accounts.google.com/embedded/setup/v2/safarivc?ltmpl=mail&as=' + 'x'.repeat(2300)
const APP_BACK = 'com.google.sso.532713016892-ev29m8tv9gejefcvvv1o3coj5bhkc1ar:/authCallback'
const rawTask = (over = {}) => ({ id: 'AUTH-1', url: GOOGLE_URL, back: APP_BACK + '?login=code', until: NOW + 120_000, ...over })

test('задание окна: страница проверки входа Google и адрес приложения Google — и ничего другого', () => {
  assert.deepEqual(P.confirmTaskOf(rawTask(), NOW), { id: 'AUTH-1', url: GOOGLE_URL, back: APP_BACK, until: NOW + 120_000 })
  // Хвост `#igresponse` длиннее 8 КБ (до 64 КБ) и пробел в параметре запроса (`device_name=My iPhone`) проходят, пробел кодируется в `%20`.
  const longWithSpace = 'https://accounts.google.com/embedded/setup/v2/safarivc?device_name=My iPhone#igresponse=' + 'A'.repeat(16_000)
  const acceptedLong = P.confirmTaskOf(rawTask({ url: longWithSpace }), NOW)
  assert.ok(acceptedLong && acceptedLong.url.includes('device_name=My%20iPhone') && acceptedLong.url.endsWith('A'.repeat(16_000)))
  // Адрес возврата — база без запроса: запрос в задании не нужен и в сравнение не идёт.
  assert.equal(P.confirmTaskOf(rawTask({ back: APP_BACK }), NOW).back, APP_BACK)
  for (const bad of [
    { url: 'https://evil.example/embedded/setup/v2/safarivc' },
    { url: 'https://accounts.google.com.evil.example/embedded/setup/v2/safarivc' },
    { url: 'https://evil-accounts.google.com/embedded/setup/v2/safarivc' },
    { url: 'https://accounts.google.com' + AT + 'evil.example/embedded/setup/v2/safarivc' },
    { url: 'https://user:pass' + AT + 'accounts.google.com/embedded/setup/v2/safarivc' },
    { url: 'https://accounts.google.com:8443/embedded/setup/v2/safarivc' },
    { url: 'http://accounts.google.com/embedded/setup/v2/safarivc' },
    { url: 'https://myaccount.google.com/embedded/setup/v2/safarivc' },
    { url: 'https://accounts.google.com/signin/v2/identifier' },
    { url: 'https://accounts.google.com/embedded/setupX/v2' },
    { url: 'https://accounts.google.com/embedded/setup/v2/safarivc x' },
    { url: 'https://accounts.google.com/embedded/setup/\\@evil.example/' },
    { url: 'https://accounts.google.com/embedded/setup/' + 'a'.repeat(70_000) },
    { url: 'javascript:alert(1)' },
    { url: '' },
    { url: null },
    { back: 'com.evil.app:/authCallback' },
    { back: 'com.google.sso.:/authCallback' },
    { back: 'com.google.sso.client:/other' },
    { back: 'com.google.sso.client:/authCallbackX' },
    { back: 'https://accounts.google.com/authCallback' },
    { back: '' },
    { back: undefined },
    { id: '' },
    { id: 'a b' },
    { id: 'x'.repeat(200) },
  ]) {
    assert.equal(P.confirmTaskOf(rawTask(bad), NOW), null, JSON.stringify(bad).slice(0, 80))
  }
  assert.equal(P.confirmTaskOf(null, NOW), null)
  assert.equal(P.confirmTaskOf('task', NOW), null)
})

test('срок окна: не короче полминуты, не длиннее пятнадцати минут, без срока — десять', () => {
  assert.equal(P.confirmTaskOf(rawTask({ until: 1 }), NOW).until, NOW + 30_000)
  assert.equal(P.confirmTaskOf(rawTask({ until: NOW + 9e12 }), NOW).until, NOW + 15 * 60_000)
  assert.equal(P.confirmTaskOf(rawTask({ until: undefined }), NOW).until, NOW + 10 * 60_000)
  assert.equal(P.confirmTaskOf(rawTask({ until: 'вчера' }), NOW).until, NOW + 10 * 60_000)
  assert.equal(P.confirmTaskOf(rawTask({ until: NOW + 90_000 }), NOW).until, NOW + 90_000)
})

test('возврат: только адрес приложения из задания — напрямую или через промежуточную страницу SafariVCRedirect с кодом', () => {
  const task = P.confirmTaskOf(rawTask(), NOW)
  const secret = APP_BACK + '?login=code&code=4%2F0AbCd'
  assert.equal(P.callbackOf(secret, task), secret)
  assert.equal(P.callbackOf(APP_BACK, task), APP_BACK)
  assert.equal(P.callbackOf(APP_BACK + '#code=1', task), APP_BACK + '#code=1')
  // Промежуточные страницы возврата Google (`SafariVCRedirect` и `CheckCookie → SafariVCRedirect`) с готовым кодом приложения.
  const safariRedirect = 'https://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent(secret)
  const checkCookie = 'https://accounts.google.com/CheckCookie?hl=ru&continue=' + encodeURIComponent(safariRedirect)
  assert.equal(P.callbackOf(safariRedirect, task), secret)
  assert.equal(P.callbackOf(checkCookie, task), secret)
  const altCode = APP_BACK + '?login=code&authorization_code=4%2F0Alt'
  assert.equal(P.callbackOf('https://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent(altCode), task), altCode)
  for (const bad of [
    APP_BACK + 'X?code=1', // другая страница приложения
    APP_BACK + '/more',
    APP_BACK.replace('532713016892', '1') + '?code=1', // другое приложение
    'com.google.sso.other:/authCallback?code=1',
    'https://accounts.google.com/CheckCookie?code=1',
    'https://accounts.google.com/CheckCookie?continue=1',
    'https://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent(APP_BACK + '?login=code'), // без одноразового кода
    'https://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent(secret + '&error=access_denied'),
    'https://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent('com.google.sso.other:/authCallback?code=1'),
    'http://accounts.google.com/SafariVCRedirect?redirect_uri=' + encodeURIComponent(secret),
    'https://evil.example/SafariVCRedirect?redirect_uri=' + encodeURIComponent(secret),
    'https://evil.example/?u=' + APP_BACK,
    ' ' + secret,
    secret + ' x',
    secret + '\n',
    secret + '\\evil',
    secret + 'a'.repeat(9000),
    '',
    null,
    42,
  ]) {
    assert.equal(P.callbackOf(bad, task), null, String(bad).slice(0, 80))
  }
  assert.equal(P.callbackOf(secret, null), null)
  assert.equal(P.callbackOf(secret, { back: null }), null)
})

test('заголовок iOS для окна проверки: только для встроенной страницы safarivc, с версией системы из ссылки', () => {
  assert.equal(
    P.confirmAgentOf('https://accounts.google.com/embedded/setup/v2/safarivc?ltmpl=mail&system_version=13.6&sfas=1'),
    'Mozilla/5.0 (iPhone; CPU iPhone OS 13_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'
  )
  assert.match(P.confirmAgentOf('https://accounts.google.com/embedded/setup/v2/safarivc?ltmpl=mail'), /CPU iPhone OS 18_5 like Mac OS X/)
  assert.match(P.confirmAgentOf('https://accounts.google.com/embedded/setup/v2/safarivc?system_version=bad!'), /CPU iPhone OS 18_5 like Mac OS X/)
  for (const none of [
    'https://accounts.google.com/embedded/setup/v3/identifier?system_version=13.6',
    'https://accounts.google.com/v3/signin/identifier?system_version=13.6',
    'https://evil.example/embedded/setup/v2/safarivc?system_version=13.6',
    'http://accounts.google.com/embedded/setup/v2/safarivc?system_version=13.6',
    '',
    null,
  ]) {
    assert.equal(P.confirmAgentOf(none), null, String(none))
  }
})

const confirmClick = (attrs = {}, trusted = true) => {
  const all = {
    'data-astrum-confirm': 'gemini',
    'data-astrum-confirm-id': 'AUTH-1',
    'data-astrum-confirm-url': GOOGLE_URL,
    'data-astrum-confirm-back': APP_BACK + '?login=code',
    'data-astrum-confirm-until': String(NOW + 120_000),
    ...attrs,
  }
  return {
    isTrusted: trusted,
    target: { closest: (selector) => (selector === '[data-astrum-confirm]' ? { getAttribute: (name) => (name in all ? all[name] : null) } : null) },
  }
}

test('кнопку подтверждения слышит только настоящее нажатие человека, а задание берётся из её атрибутов и проверяется', () => {
  assert.deepEqual(P.confirmTarget(confirmClick(), NOW), { service: 'gemini', task: P.confirmTaskOf(rawTask(), NOW) })
  // Нажатие, созданное скриптом страницы, — не нажатие человека.
  assert.equal(P.confirmTarget(confirmClick({}, false), NOW), null)
  assert.equal(P.confirmTarget({ target: confirmClick().target }, NOW), null)
  // Мимо кнопки и не тот сервис: подтверждение входа бывает только у Gemini.
  assert.equal(P.confirmTarget({ isTrusted: true, target: { closest: () => null } }, NOW), null)
  assert.equal(P.confirmTarget(confirmClick({ 'data-astrum-confirm': 'claude' }), NOW), null)
  assert.equal(P.confirmTarget(confirmClick({ 'data-astrum-confirm': 'gmail' }), NOW), null)
  // Задание не прошло проверку — кнопка ничего не открывает.
  assert.equal(P.confirmTarget(confirmClick({ 'data-astrum-confirm-url': 'https://evil.example/embedded/setup/' }), NOW), null)
  assert.equal(P.confirmTarget(confirmClick({ 'data-astrum-confirm-back': 'com.evil:/authCallback' }), NOW), null)
  assert.equal(P.confirmTarget(confirmClick({ 'data-astrum-confirm-id': null }), NOW), null)
  assert.equal(P.confirmTarget(null, NOW), null)
})

test('подтверждение входа — этап заказа «confirm»: окно показывает его отдельным видом, а открыть окно можно только в нём', () => {
  assert.ok(P.STAGES.includes('confirm'))
  assert.equal(P.stageOrNull('confirm'), 'confirm')
  assert.equal(P.mayConfirm('gemini', 'gemini', 'confirm'), true)
  // Не его этап, не его сервис, не сервис с подтверждением — окна нет.
  assert.equal(P.mayConfirm('gemini', 'gemini', 'need'), false)
  assert.equal(P.mayConfirm('gemini', 'gemini', 'running'), false)
  assert.equal(P.mayConfirm('gemini', 'claude', 'confirm'), false)
  assert.equal(P.mayConfirm('claude', 'claude', 'confirm'), false)
  assert.equal(P.mayConfirm('gemini', null, 'confirm'), false)
  // И наоборот: передача сессии на этом этапе не идёт.
  assert.equal(P.mayHandoff('gemini', 'gemini', 'confirm'), false)
  // Вид пропуска не зависит от входа в сервис.
  for (const signedIn of [true, false, null]) assert.equal(P.passState('confirm', signedIn, false), 'confirm')
  assert.equal(P.passState('confirm', null, true), 'confirm')
  // Страница рассказала о заказе на этом этапе — расширение его слышит.
  const heard = P.heard({ wants: 'gemini', stage: 'confirm', order: { id: ORDER_ID, title: 'Gemini Pro' } }, ORDER_PATH, 'astrum.shop')
  assert.equal(heard.stage, 'confirm')
  assert.equal(heard.wants, 'gemini')
})

// ───── Выбор аккаунта Google (Gemini): название выбранного аккаунта ─────

test('выбор аккаунта: название — номер и маска почты; основной аккаунт (номер 0) — это «ничего не выбрано»', () => {
  const mask = 'work•••@example.com'
  assert.deepEqual(P.accountOk({ index: 1, mask }), { index: 1, mask })
  assert.deepEqual(P.accountOk({ index: P.ACCOUNTS_MAX - 1, mask }), { index: P.ACCOUNTS_MAX - 1, mask })
  // Лишние поля дальше не идут: только номер и маска (полный адрес странице нечем назвать, а чужое поле — лишний канал).
  assert.deepEqual(P.accountOk({ index: 2, mask, email: 'work.scar@example.com' }), { index: 2, mask })
  const bad = [
    null, undefined, 'work', 7, [],
    { index: 0, mask },
    { index: P.ACCOUNTS_MAX, mask },
    { index: -1, mask },
    { index: 1.5, mask },
    { index: '1', mask },
    { index: NaN, mask },
    { index: Infinity, mask },
    { index: 1 },
    { index: 1, mask: '' },
    { index: 1, mask: 5 },
    { index: 1, mask: 'work.scar@example.com' },
    { index: 1, mask: 'work•••@example.com extra' },
    { index: 1, mask: 'wo@rk•••@example.com' },
    { index: 1, mask: 'workwork1•••@example.com' },
    { index: 1, mask: '•••@example.com' },
    { index: 1, mask: 'work•••@' },
  ]
  for (const value of bad) assert.equal(P.accountOk(value), null, JSON.stringify(value))
})

test('выбор аккаунта: любая маска, какую делает maskEmail, проходит — иначе у кого-то выбор молча не работал бы', () => {
  const emails = ['a@example.com', 'ab@example.com', 'work.scar@example.com', 'very.long.local.part+tag@example.org', 'x'.repeat(64) + '@example.com', 'u1@' + 'd'.repeat(60) + '.example.com', 'тест@пример.рф', 'a+b@example.com', 'Alexander@example.com']
  for (const email of emails) {
    const mask = P.maskEmail(email)
    assert.ok(P.accountOk({ index: 1, mask }), email + ' → ' + mask)
  }
})

test('выбор аккаунта: что выбрал покупатель, читается с обёртки кнопки; негодное — null (отказ), а не основной аккаунт', () => {
  const el = (attrs) => ({ getAttribute: (name) => (name in attrs ? attrs[name] : null) })
  const mask = 'work•••@example.com'
  assert.equal(P.accountChoiceOf(el({})), undefined)
  assert.equal(P.accountChoiceOf(null), undefined)
  assert.equal(P.accountChoiceOf({}), undefined)
  assert.deepEqual(P.accountChoiceOf(el({ [P.ACCOUNT_ATTR]: '2', [P.ACCOUNT_MASK_ATTR]: mask })), { index: 2, mask })
  // Атрибуты есть, но негодные, — человек просил ДРУГОЙ аккаунт: молча отдать основной нельзя.
  const bad = [
    { [P.ACCOUNT_ATTR]: '1' },
    { [P.ACCOUNT_MASK_ATTR]: mask },
    { [P.ACCOUNT_ATTR]: '0', [P.ACCOUNT_MASK_ATTR]: mask },
    { [P.ACCOUNT_ATTR]: 'x', [P.ACCOUNT_MASK_ATTR]: mask },
    { [P.ACCOUNT_ATTR]: '1.5', [P.ACCOUNT_MASK_ATTR]: mask },
    { [P.ACCOUNT_ATTR]: '', [P.ACCOUNT_MASK_ATTR]: mask },
    { [P.ACCOUNT_ATTR]: '99', [P.ACCOUNT_MASK_ATTR]: mask },
    { [P.ACCOUNT_ATTR]: '1', [P.ACCOUNT_MASK_ATTR]: 'work.scar@example.com' },
  ]
  for (const attrs of bad) assert.equal(P.accountChoiceOf(el(attrs)), null, JSON.stringify(attrs))
})

test('выбор аккаунта: имена атрибутов — те, что ставит страница (зеркало: protocol.js ↔ мост страницы заказа)', () => {
  assert.equal(P.ACCOUNT_ATTR, 'data-astrum-account')
  assert.equal(P.ACCOUNT_MASK_ATTR, 'data-astrum-account-mask')
})

test('выбор аккаунта — только у Gemini', () => {
  assert.equal(P.wantsAccounts('gemini'), true)
  for (const service of ['claude', 'chatgpt', 'grok', 'higgsfield', 'gmail', '', null, undefined]) assert.equal(P.wantsAccounts(service), false)
})

test('маски почт одного списка попарно различимы: у совпавших добавляется конец имени, у несовпавших маска обычная', () => {
  // Обычные маски разные — ничего не добавляем.
  assert.deepEqual(P.maskDistinct(['alexander@example.com', 'work.scar@example.com', 'third@example.org']), ['alex•••@example.com', 'work•••@example.com', 'th•••@example.org'])
  // Совпали (начало имени и адрес) — расходятся концом имени, по символу, пока не разойдутся.
  assert.deepEqual(P.maskDistinct(['ivan.petrov@example.com', 'ivan.worker@example.com']), ['ivan•••v@example.com', 'ivan•••r@example.com'])
  assert.deepEqual(P.maskDistinct(['work.scar@example.com', 'work.other@example.com']), ['work•••ar@example.com', 'work•••er@example.com'])
  assert.deepEqual(P.maskDistinct(['john.smith1@example.com', 'john.smith2@example.com', 'zed@example.com']), ['john•••1@example.com', 'john•••2@example.com', 'z•••@example.com'])
  // Один и тот же человек — один и тот же адрес в списке не бывает (читатель убирает повторы), но маска у одиночки обычная.
  assert.deepEqual(P.maskDistinct(['solo@example.com']), [P.maskEmail('solo@example.com')])
  assert.deepEqual(P.maskDistinct([]), [])
  // Свойство: для любого набора разных адресов маски разные, проходят `accountOk` и подходят именно своему адресу.
  const sets = [
    ['a@example.com', 'ab@example.com', 'abc@example.com', 'abcd@example.com', 'abcde@example.com', 'abcdef@example.com'],
    ['john.a.smith@example.com', 'john.b.smith@example.com', 'john.c.smith@example.com'],
    ['name+one@example.com', 'name+two@example.com', 'name+three@example.com'],
    ['ab@example.com', 'ac@example.com'],
  ]
  for (const emails of sets) {
    const masks = P.maskDistinct(emails)
    assert.equal(new Set(masks).size, emails.length, masks.join(' | '))
    masks.forEach((mask, n) => {
      assert.ok(P.accountOk({ index: 1, mask }), mask)
      emails.forEach((email, other) => {
        if (n === other) assert.equal(P.maskMatches(email, mask), true, `${mask} ~ ${email}`)
      })
    })
  }
})

test('сверка с маской: адрес тот же, имя начинается и кончается, как показано; чужое имя, чужой адрес и наложение — нет', () => {
  assert.equal(P.maskMatches('work.scar@example.com', 'work•••@example.com'), true)
  assert.equal(P.maskMatches('work.scar@example.com', 'work•••ar@example.com'), true)
  assert.equal(P.maskMatches('Work.Scar@example.com', 'work•••ar@example.com'), true, 'регистр не различает')
  assert.equal(P.maskMatches('work.scar@example.com', 'work•••er@example.com'), false, 'другой конец имени')
  assert.equal(P.maskMatches('work.scar@example.com', 'wor•••@example.com'), true, 'начало короче — тоже начало')
  assert.equal(P.maskMatches('someone@example.com', 'work•••@example.com'), false)
  assert.equal(P.maskMatches('work.scar@example.org', 'work•••@example.com'), false)
  assert.equal(P.maskMatches('abc@example.com', 'ab•••bc@example.com'), false, 'начало и конец не налезают друг на друга')
  assert.equal(P.maskMatches('abcd@example.com', 'ab•••cd@example.com'), true)
  for (const bad of [null, undefined, 5, '', 'noat', 'a@b@c', '@example.com']) {
    assert.equal(P.maskMatches(bad, 'work•••@example.com'), false, 'почта: ' + String(bad))
  }
  for (const bad of [null, undefined, 5, '', 'work.scar@example.com', 'noat', '•••@example.com', 'work•••@']) {
    assert.equal(P.maskMatches('work.scar@example.com', bad), false, 'маска: ' + String(bad))
  }
})

test('выбор аккаунта: ссылку на список аккаунтов нажимает человек — не скрипт страницы, не мимо обёртки, не у другого сервиса', () => {
  const click = ({ trusted = true, wrapper = 'gemini' } = {}) => ({
    isTrusted: trusted,
    target: { closest: (selector) => (wrapper !== null && selector === '[' + P.ACCOUNTS_ATTR + ']' ? { getAttribute: () => wrapper } : null) },
  })
  assert.equal(P.accountsTarget(click()), 'gemini')
  assert.equal(P.accountsTarget(click({ trusted: false })), null)
  assert.equal(P.accountsTarget({ ...click(), isTrusted: undefined }), null)
  assert.equal(P.accountsTarget(click({ wrapper: null })), null)
  for (const other of ['claude', 'chatgpt', 'nope', '']) assert.equal(P.accountsTarget(click({ wrapper: other })), null, other)
  assert.equal(P.accountsTarget(null), null)
  assert.equal(P.accountsTarget({ isTrusted: true }), null)
  assert.equal(P.accountsTarget({ isTrusted: true, target: {} }), null)
})

test('выбор аккаунта: имя атрибута ссылки на список — то, что ставит страница (зеркало: protocol.js ↔ мост страницы заказа)', () => {
  assert.equal(P.ACCOUNTS_ATTR, 'data-astrum-accounts')
})
