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
