// Что уходит в магазин: доступы, адреса и запасная сборка «только Скопировать».
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { ROOT, SRC, manifestOf } from './_harness.mjs'
import { buildManifest, preflight } from '../pack.mjs'

const require = createRequire(import.meta.url)
const S = require('../src/services.js')
const P = require('../src/protocol.js')

const SITE = 'https://astrum.shop/*'
/** Поддомен страницы активации по ключу: подписку продал другой магазин ключом, включаем её мы. */
const ACTIVATE = 'https://activate.astrum.shop/*'
const sources = readdirSync(SRC).filter((f) => f.endsWith('.js'))
const code = (file) => readFileSync(join(SRC, file), 'utf8')
/**
 * Код без комментариев: построчных и блочных.
 * ⚠️⚠️ Блочный комментарий — только с НАЧАЛА строки: открывающая пара «слэш-звёздочка» посреди строки (в строчном комментарии
 * про доступ `http://*.google.com` или в регулярном выражении) раньше принималась за начало блока и «съедала» код до ближайшего
 * закрытия блока — целый кусок таблицы сервисов Gemini выпадал из проверки адресов, и лишний сайт в нём прошёл бы
 * незамеченным (18.12.2026).
 */
const bare = (file) => code(file).replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/\/\/ .*$/gm, '')
const hostOf = (pattern) => new URL(pattern.replace(/\/\*$/, '/')).hostname

for (const target of ['chrome', 'firefox']) {
  test(`${target}: доступы — activeTab, cookie, сайты сервисов и наш сайт, ничего сверх`, () => {
    const manifest = manifestOf(target)
    // `activeTab` — единственное право для страницы проверки личности Claude: браузер выдаёт его на вкладку, где нажали
    // значок, без предупреждения при установке. Ни `tabs`, ни сайта Anthropic или Telegram в доступах нет и быть не должно.
    // `webRequest` (1.5.0) — только наблюдение за ответами в окне подтверждения входа Google (`confirm.js`): отдельного
    // предупреждения при установке у него нет. ⚠️ `webNavigation` («Чтение истории») в магазинной сборке НЕТ и быть не должно:
    // он бывает только в диагностической (`pack.mjs --diag`); без него возврат Google ловится всеми семью способами (живой прогон).
    assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'cookies', 'declarativeNetRequestWithHostAccess', 'scripting', 'webRequest'])
    assert.equal(manifest.permissions.includes('tabs'), false)
    assert.equal(manifest.permissions.includes('webNavigation'), false)
    assert.equal(manifest.optional_permissions, undefined)
    assert.equal(manifest.optional_host_permissions, undefined)
    assert.equal(manifest.host_permissions.some((h) => /anthropic|t\.me/.test(h)), false)
    // Сайты из таблицы сервисов и наш — ровно этот набор: лишний сайт — лишний доступ к чужим cookie.
    const wanted = new Set([SITE, ACTIVATE])
    for (const id of S.ORDER) {
      const spec = S.SERVICES[id]
      if (spec.session.type === 'cookies-all') {
        // У сервиса с пачкой cookie (Gemini) браузер фильтрует `cookies.getAll` по host_permissions, причём по СХЕМЕ
        // адреса cookie: cookie без пометки Secure (у Google это SID, HSID, APISID) он отдаёт только при доступе к
        // `http://…`, с пометкой — к `https://…`. Нужны оба, иначе пакет выходит без входа. Запросы расширения
        // при этом идут только по https (`reader.test.mjs`, «запросы уходят только на сайты сервисов»).
        wanted.add('http://*.' + spec.session.domain + '/*')
        wanted.add('https://*.' + spec.session.domain + '/*')
      } else {
        wanted.add('https://' + new URL(spec.session.url).hostname + '/*')
        if (spec.account && spec.account.url) wanted.add('https://' + new URL(spec.account.url).hostname + '/*')
      }
    }
    assert.deepEqual([...manifest.host_permissions].sort(), [...wanted].sort())
    // Wildcard хоста и адрес по `http://` допускаются только для сервисов `cookies-all` и только своего домена: лишнее —
    // лишний доступ ко всем поддоменам чужого сайта и к его небезопасным cookie.
    for (const h of manifest.host_permissions) {
      if (!h.startsWith('https://')) assert.ok(h.startsWith('http://*.'), `${h}: http — только wildcard cookies-all`)
      if (!h.includes('*.')) continue
      const bare = new URL(h).hostname.replace(/^\*\./, '')
      const okId = S.ORDER.some((id) => {
        const spec = S.SERVICES[id]
        return spec.session.type === 'cookies-all' && spec.session.domain === bare
      })
      assert.ok(okId, `${h}: wildcard не для cookies-all`)
    }
    // Скрипт страницы — только на наших сайтах: витрина и поддомен активации; только верхний кадр (вложенный — окно
    // магазина-партнёра на его сайте, там сессии не бывает).
    assert.deepEqual(manifest.content_scripts.map((cs) => cs.matches), [[SITE, ACTIVATE]])
    assert.equal(manifest.content_scripts.some((cs) => cs.all_frames || cs.match_origin_as_fallback || cs.match_about_blank), false)
    assert.equal(manifest.externally_connectable, undefined)
  })

  test(`${target}: локальный сайт попадает в доступы только в сборке для разработки`, () => {
    const prod = buildManifest(manifestOf(target))
    assert.equal(JSON.stringify(prod).includes('localhost'), false)
    const dev = buildManifest(manifestOf(target), { dev: true })
    for (const local of ['http://localhost:3000/*', 'http://activate.localhost:3000/*']) {
      assert.ok(dev.host_permissions.includes(local), local)
      assert.ok(dev.content_scripts[0].matches.includes(local), local)
    }
  })

  test(`${target}: «только Скопировать» — без скрипта страницы, без доступа к нашему сайту и без activeTab`, () => {
    const manifest = buildManifest(manifestOf(target), { copyOnly: true })
    assert.equal(manifest.content_scripts, undefined)
    assert.equal(manifest.host_permissions.includes(SITE), false)
    assert.equal(manifest.host_permissions.includes(ACTIVATE), false)
    assert.equal(JSON.stringify(manifest).includes('astrum.shop/*'), false)
    // Запасная сборка — самый узкий набор прав: окна для страницы проверки в ней нет (адрес вкладки не виден).
    assert.deepEqual(manifest.permissions, ['cookies'])
    assert.equal(manifest.permissions.includes('activeTab'), false)
    // Флаг разработки ей доступ к сайту не возвращает.
    assert.equal(JSON.stringify(buildManifest(manifestOf(target), { copyOnly: true, dev: true })).includes('localhost'), false)
  })
}

test('диагностическая сборка (--diag) прибавляет право webNavigation и в магазин не идёт', () => {
  for (const target of ['chrome', 'firefox']) {
    const store = manifestOf(target)
    const diag = buildManifest(store, { diag: true })
    assert.deepEqual(diag.permissions, [...store.permissions, 'webNavigation'])
    assert.match(diag.name, /\(diag\)/)
    // Остальное — как в магазинной: ни сайтов, ни скриптов сверх.
    assert.deepEqual(diag.host_permissions, store.host_permissions)
    assert.deepEqual(diag.content_scripts, store.content_scripts)
    // Без флага её нет.
    assert.equal(buildManifest(store, {}).permissions.includes('webNavigation'), false)
    // «Только Скопировать» узкая сборка: ни сети, ни сайтов магазина.
    assert.deepEqual(buildManifest(store, { copyOnly: true }).permissions, ['cookies'])
  }
  // Архив для магазина — не из диагностической сборки, и тесты при этом даже не запускаются.
  let ran = false
  assert.throws(() => preflight({ diag: true, zip: true }, () => (ran = true)), /только без --diag/)
  assert.equal(ran, false)
  preflight({ diag: true }, () => (ran = true))
  assert.equal(ran, false)
})

test('архив для магазина: сначала тесты, красные — архива нет; без архива тесты не гоняются', () => {
  let ran = 0
  preflight({ zip: true }, () => (ran += 1))
  assert.equal(ran, 1)
  assert.throws(() => preflight({ zip: true }, () => { throw new Error('тесты красные') }), /тесты красные/)
  preflight({ zip: false }, () => (ran += 1))
  preflight({ dev: true }, () => (ran += 1))
  assert.equal(ran, 1)
  // Из сборки для разработки — отказ ещё до тестов.
  assert.throws(() => preflight({ zip: true, dev: true }, () => (ran += 1)), /только без --dev/)
  assert.equal(ran, 1)
})

test('архив для магазина из сборки для разработки не собирается', () => {
  // Отказ — до тестов и до записи файлов: локальный адрес в доступах — лишний вопрос модерации.
  const run = spawnSync(process.execPath, [join(ROOT, 'pack.mjs'), 'chrome', '--dev', '--zip'], { encoding: 'utf8' })
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /только без --dev/)
})

test('значки и логотип из манифеста и окна лежат в сборке, окно подключает чтение cookie раньше себя', () => {
  for (const target of ['chrome', 'firefox']) {
    const manifest = manifestOf(target)
    for (const file of [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]) {
      assert.ok(readFileSync(join(SRC, file)).length > 300, `нет значка ${file}`)
    }
  }
  assert.ok(code('popup.js').includes('img/logo.svg'))
  assert.ok(readFileSync(join(SRC, 'img', 'logo.svg'), 'utf8').includes('<svg'))
  // Быстрый взгляд окно делает само (`reader.peek`): без `reader.js` перед `popup.js` оно упало бы на старте.
  const scripts = [...readFileSync(join(SRC, 'popup.html'), 'utf8').matchAll(/<script src="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(scripts, ['protocol.js', 'services.js', 'reader.js', 'popup.js'])
})

test('скрипт страницы стартует до разбора страницы — отметка стоит к первому кадру окна заказа', () => {
  for (const target of ['chrome', 'firefox']) assert.equal(manifestOf(target).content_scripts[0].run_at, 'document_start')
})

test('сессию не сохраняем: хранилищем расширения код не пользуется вовсе', () => {
  for (const file of sources) {
    assert.equal(/\bstorage\b/.test(code(file).replace(/\/\/.*$/gm, '')), false, `${file} обращается к хранилищу`)
    assert.equal(/localStorage|sessionStorage|indexedDB/.test(code(file)), false, `${file} пишет в хранилище страницы`)
  }
  for (const target of ['chrome', 'firefox']) assert.equal(manifestOf(target).permissions.includes('storage'), false)
})

test('адреса в коде — только сайты сервисов, наш, страница проверки личности Claude и открытый код', () => {
  const allowed = new Set(['astrum.shop', 'claude.ai', 'chatgpt.com', 'auth.openai.com', 'grok.com', 'higgsfield.ai', 'portal.anthropic.com', 'accounts.google.com', 'gemini.google.com', 'myaccount.google.com', 'github.com'])
  for (const file of sources) {
    const urls = bare(file).match(/https?:\/\/[a-z0-9.-]+/gi) || []
    for (const url of urls) assert.ok(allowed.has(new URL(url).hostname), `${file}: ${url}`)
  }
})

// Открытый код и меню значка (1.4.1): имя расширения в меню по правому щелчку браузер ведёт на `homepage_url` манифеста. У Chrome-сборки
// это страница в магазине, как у расширений из магазина; репозиторий — в окне «Открытый код ›», и его адрес один, в protocol.js.
test('адрес открытого кода назван в коде один раз — в protocol.js; окно берёт его оттуда, а не из манифеста', () => {
  assert.match(P.REPO_URL, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/)
  for (const file of sources) {
    const named = /github\.com/.test(bare(file))
    assert.equal(named, file === 'protocol.js', `${file}: ${named ? 'называет' : 'не называет'} репозиторий`)
  }
  // Окно не читает `homepage_url`: тот у Chrome-сборки — магазин, и «Открытый код ›» увёл бы туда же.
  assert.equal(/homepage_url/.test(bare('popup.js')), false, 'popup.js читает homepage_url')
  assert.ok(bare('popup.js').includes('P.REPO_URL'))
})

test('имя расширения в меню значка ведёт в магазин: homepage_url Chrome-сборки — страница расширения, тот же адрес, что в README', () => {
  const home = manifestOf('chrome').homepage_url
  assert.match(home, /^https:\/\/chromewebstore\.google\.com\/detail\/[\w-]+\/[a-p]{32}$/)
  // Один адрес на два места: README зовёт ставить расширение по этой ссылке; разойдутся — меню отправит не на ту страницу.
  assert.ok(readFileSync(join(ROOT, 'README.md'), 'utf8').includes(home), 'README называет другую страницу в магазине')
  // Firefox-сборка магазина Chrome не знает: её домашняя страница — репозиторий.
  assert.equal(manifestOf('firefox').homepage_url, P.REPO_URL)
})

test('страница проверки Claude и страница оформления названы в коде один раз — в protocol.js, остальной код берёт их оттуда', () => {
  for (const file of sources) {
    const named = /portal\.anthropic\.com|\/checkout|claude-identity-check|kyc_mode/.test(bare(file))
    assert.equal(named, file === 'protocol.js', `${file}: ${named ? 'называет' : 'не называет'} страницу проверки или оформления`)
  }
})

// Бот магазина — только вход к услуге: из окна расширения, из его описаний и из его политики на него не ведёт ничто.
// Адрес бота и его имя не называются нигде (общее слово «Telegram-бот магазина» в строке «Вопросы» политики — это связь с
// магазином, а не ссылка, и оно было задолго до окна проверки).
test('ссылок на бота магазина в расширении нет: ни в коде, ни в политике, ни в карточке, ни в README', () => {
  const docs = { 'PRIVACY.md': readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8'), 'README.md': readFileSync(join(ROOT, 'README.md'), 'utf8'), 'store/listing.md': readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8') }
  const texts = { ...Object.fromEntries(sources.map((file) => [`src/${file}`, code(file)])), ...docs }
  // Положительный контроль: в тех же текстах адрес страницы оформления есть — перебор смотрит туда, где ссылки лежат.
  assert.ok(texts['src/protocol.js'].includes(P.KYC_CHECKOUT_URL))
  for (const [where, text] of Object.entries(texts)) {
    assert.equal(/t\.me\b|astrumshopbot|start=kyc/i.test(text), false, `${where}: ссылка на бота магазина`)
  }
  // Окно не предлагает бота и словом: «Telegram», «в боте» и «бот» как слово — в коде окна не встречаются.
  assert.equal(/telegram|(?<![а-яё])бот(?:а|е|у|ом|ы)?(?![а-яё])/i.test(bare('popup.js')), false, 'popup.js: окно говорит про бота')
})

test('у каждого сервиса названо, где сессия и куда вести «Войти»', () => {
  assert.deepEqual(S.ORDER, Object.keys(S.SERVICES))
  // Слова, которыми страница заказа называет сервис расширению, — те же сервисы: иначе новый сервис есть в окне, а
  // страница заказа о нём не услышана.
  assert.deepEqual([...require('../src/protocol.js').SERVICE_IDS].sort(), [...S.ORDER].sort())
  assert.deepEqual(S.SERVICES.claude.session, { type: 'cookie', url: 'https://claude.ai', name: 'sessionKey' })
  assert.deepEqual(S.SERVICES.grok.session, { type: 'cookie', url: 'https://grok.com', name: 'sso' })
  // Сессию Higgsfield браузер отдаёт только адресам входа (`Path=/_clerk`): по корню сайта её не найти.
  assert.deepEqual(S.SERVICES.higgsfield.session, { type: 'cookie', url: 'https://higgsfield.ai/_clerk/v1/client', name: '__client', signedOut: { name: '__client_uat', value: '0' } })
  assert.equal(S.SERVICES.higgsfield.session.url, S.SERVICES.higgsfield.account.url)
  assert.equal(S.SERVICES.chatgpt.session.url, 'https://chatgpt.com/api/auth/session')
  for (const id of S.ORDER) {
    const spec = S.SERVICES[id]
    assert.ok(spec.title && spec.login.startsWith('https://') && spec.mark.d && spec.tint.length === 2, id)
    assert.ok(readdirSync(join(SRC, 'img')).includes(`${id}.jpg`), `нет фона ${id}`)
  }
})

test('перемену «вошёл / вышел» видим по cookie сессии, а не по любой cookie сайта', () => {
  assert.equal(S.serviceOfCookie('.claude.ai', 'sessionKey'), 'claude')
  assert.equal(S.serviceOfCookie('claude.ai', 'cf_clearance'), null)
  assert.equal(S.serviceOfCookie('.chatgpt.com', '__Secure-next-auth.session-token.0'), 'chatgpt')
  assert.equal(S.serviceOfCookie('.chatgpt.com', 'oai-sc'), null)
  assert.equal(S.serviceOfCookie('.grok.com', 'sso'), 'grok')
  assert.equal(S.serviceOfCookie('evilgrok.com', 'sso'), null)
  // У Higgsfield «вошёл / вышел» видно и по сессии, и по отметке выхода; соседний короткий токен — не сигнал.
  assert.equal(S.serviceOfCookie('higgsfield.ai', '__client'), 'higgsfield')
  assert.equal(S.serviceOfCookie('.higgsfield.ai', '__client_uat'), 'higgsfield')
  assert.equal(S.serviceOfCookie('higgsfield.ai', '__session'), null)
  assert.equal(S.serviceOfCookie('.claude.ai', '__client_uat'), null)
})

// ⚠️⚠️ `PRIVACY.md` стоит в карточке магазина расширений как политика конфиденциальности. Магазин сверяет три вещи:
// что написано в этом файле, что заявлено в кабинете разработчика и что расширение делает на самом деле; расхождение —
// нарушение его правил (расширение снимают). Добавили сервис или доступ в манифест, а файл не поправили — тест красный.
test('PRIVACY.md называет все сайты, доступы и сервисы расширения — по-русски и по-английски', () => {
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  assert.ok(cut > 0, 'в PRIVACY.md нет английской части')
  const texts = { ru: privacy.slice(0, cut), en: privacy.slice(cut) }
  const manifest = manifestOf('chrome')
  assert.deepEqual(manifestOf('firefox').host_permissions.map(hostOf).sort(), manifest.host_permissions.map(hostOf).sort())
  // В политике и карточке сайт называем людям: без wildcard ⇒ для сервисов `cookies-all` ждём домен.
  const sitesForText = (() => {
    const out = new Set()
    for (const h of manifest.host_permissions) out.add(hostOf(h).replace(/^\*\./, ''))
    return [...out]
  })()
  for (const [lang, text] of Object.entries(texts)) {
    for (const host of sitesForText) assert.ok(text.includes(host), `${lang}: сайт ${host} не назван`)
    for (const permission of manifest.permissions) assert.ok(text.includes(permission), `${lang}: доступ ${permission} не назван`)
    for (const id of S.ORDER) assert.ok(text.includes(S.SERVICES[id].title), `${lang}: сервис ${S.SERVICES[id].title} не назван`)
    // Заявление об ограниченном использовании данных магазин Chrome требует от каждого расширения — оно в обоих текстах.
    assert.ok(text.includes('Chrome Web Store User Data Policy') && text.includes('Limited Use'), `${lang}: нет заявления магазину`)
  }
  // Английский текст — двойник русского: те же пункты, в том же порядке.
  const clauses = (text) => [...text.matchAll(/^(\d\.\d)\. /gm)].map((m) => m[1])
  assert.deepEqual(clauses(texts.en), clauses(texts.ru))
  assert.ok(clauses(texts.ru).length >= 15)
  // «Ничего не хранит» — правда, пока хранилищем расширение не пользуется вовсе.
  for (const file of sources) assert.equal(/\bstorage\b/.test(code(file).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), false, `${file}: расширение обратилось к хранилищу`)
  // Открытый код: «Открытый код ›» ведёт в репозиторий — его адрес в protocol.js (тест выше про меню значка и открытый код).
  assert.match(P.REPO_URL, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/)
})

// ⚠️⚠️ Страницы Google, которые расширение запрашивает за почтой аккаунта (основная и запасная — `account` у Gemini в таблице
// сервисов), названы по хосту в политике (оба языка), карточке магазина и README. 18.12.2026 основная страница сменилась
// с профиля на страницу Gemini; код сменили бы, а тексты остались старыми — тест красный, а магазин такое расхождение снимает.
test('страницы Google, откуда берётся почта, названы в политике (по-русски и по-английски), карточке магазина и README', () => {
  const spec = S.SERVICES.gemini.account
  assert.ok(spec.url && spec.fallbackUrl, 'у Gemini нет основной или запасной страницы с почтой')
  const hosts = [spec.url, spec.fallbackUrl].map((u) => new URL(u).hostname)
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  assert.ok(cut > 0, 'в PRIVACY.md нет английской части')
  const texts = {
    'PRIVACY (ru)': privacy.slice(0, cut),
    'PRIVACY (en)': privacy.slice(cut),
    'карточка магазина': readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8'),
    README: readFileSync(join(ROOT, 'README.md'), 'utf8'),
  }
  for (const [where, text] of Object.entries(texts)) for (const host of hosts) assert.ok(text.includes(host), `${where}: страница ${host} не названа`)
})

// ───── Окно для страницы проверки личности Claude: что расширение видит у чужой вкладки ─────
//
// Право на неё — `activeTab` (адрес вкладки, на которой нажали значок). Всё, что расширение делает с адресом, заявлено в
// трёх местах: `PRIVACY.md`, карточка магазина (`store/listing.md`) и окно «Как это устроено» (`popup.js`). Магазин
// сверяет заявленное с поведением; расхождение — нарушение.
test('адрес вкладки и право activeTab заявлены одинаково: PRIVACY.md (оба языка), карточка магазина, окно «Как это устроено»', () => {
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  const ru = privacy.slice(0, cut)
  const en = privacy.slice(cut)
  const listing = readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8')
  const popup = code('popup.js')
  const manifest = manifestOf('chrome')

  // Право названо везде, и оно в манифесте.
  assert.ok(manifest.permissions.includes('activeTab'))
  for (const [where, text] of Object.entries({ ru, en, listing })) assert.ok(text.includes('activeTab'), `${where}: право activeTab не названо`)
  // Что читает: адрес вкладки — и не больше.
  assert.match(ru, /адрес вкладки/)
  assert.match(en, /address of the tab/)
  assert.match(listing, /address \(tab\.url\)/)
  assert.ok(popup.includes('адрес вкладки'), 'окно «Как это устроено» не называет адрес вкладки')
  // Чего не делает: не хранит, не шлёт, содержимое не читает и не меняет — в политике на обоих языках и в карточке.
  assert.match(ru, /Адрес вкладки не сохраняется/)
  assert.match(ru, /Название и содержимое страницы оно не читает и не меняет/)
  assert.match(en, /The tab address is not stored/)
  assert.match(en, /does not read or change the page's title or contents/)
  assert.match(listing, /The address is not stored and is not sent anywhere/)
  assert.match(popup, /не сохраняется/)
  // Страница проверки и страница оформления названы теми же адресами, что в коде (`protocol.js` — единственное место, где
  // они заданы): тем адресом, который открывает кнопка, целиком.
  const verifyAddress = P.VERIFY_HOST + P.VERIFY_PATH
  for (const [where, text] of Object.entries({ ru, en, listing })) {
    assert.ok(text.includes(verifyAddress), `${where}: страница проверки не названа`)
    assert.ok(text.includes(P.KYC_CHECKOUT_URL), `${where}: страница оформления не названа`)
  }
  // Раздел «Доступы» политики и обоснование права в карточке — отдельно: упоминание в другом месте их не заменяет.
  const between = (text, from, to) => text.slice(text.search(from), text.search(to))
  assert.ok(between(ru, /^### 6\./m, /^### 7\./m).includes('activeTab'), 'политика (ru): в разделе «Доступы» нет activeTab')
  assert.ok(between(en, /^### 6\./m, /^### 7\./m).includes('activeTab'), 'политика (en): в разделе «Permissions» нет activeTab')
  assert.ok(between(ru, /^### 2\./m, /^### 3\./m).includes('activeTab'), 'политика (ru): в разделе «Что видит» нет activeTab')
  assert.ok(between(en, /^### 2\./m, /^### 3\./m).includes('activeTab'), 'политика (en): в разделе «What the extension reads» нет activeTab')
  // «Как это устроено»: четвёртая карточка называет адрес вкладки (а список сервисов — в подписи внизу).
  assert.ok(between(popup, /const HOW = \[/, /function howView/).includes('адрес вкладки'), 'окно «Как это устроено»: нет адреса вкладки')
  // Каждое право и каждый сайт манифеста названы и в карточке (прежде сверялась только политика), а у права есть своё обоснование.
  for (const permission of manifest.permissions) assert.ok(listing.includes(`### Обоснование доступа \`${permission}\``), `карточка: нет обоснования права ${permission}`)
  // Карточка — для людей: wildcard-хост (`*.google.com`) называем голым доменом.
  const sitesForListing = new Set(manifest.host_permissions.map((h) => hostOf(h).replace(/^\*\./, '')))
  for (const host of sitesForListing) assert.ok(listing.includes(host), `карточка: сайт ${host} не назван`)
})

test('оба манифеста — одна версия и одно описание; описание помещается в 132 знака и называет обе вещи, что делает расширение', () => {
  const chrome = manifestOf('chrome')
  const firefox = manifestOf('firefox')
  assert.equal(firefox.version, chrome.version)
  assert.match(chrome.version, /^\d+\.\d+\.\d+$/)
  assert.equal(firefox.description, chrome.description)
  assert.ok(chrome.description.length <= 132, `описание ${chrome.description.length} знаков`)
  assert.match(chrome.description, /сессию/)
  assert.match(chrome.description, /проверку личности Claude/)
  // Краткое описание карточки — из манифеста.
  assert.ok(readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8').includes(chrome.description), 'в карточке не то краткое описание')
})

// Магазин отклоняет описание за «ключевые слова» («Спам и размещение в магазине», отказ Yellow Argon 15.12.2026: описание
// 1.3.0 называло шесть сайтов списком). Его правило: сайтов и брендов перечнем — не больше пяти, одно слово — меньше пяти
// раз. Поэтому адресов сайтов в описании нет (полный список — в PRIVACY.md по ссылке), перечень названий — не длиннее
// пяти, и ни одно слово (по первым пяти буквам; служебные не в счёт) не повторено пять раз. Ссылки не в счёт.
test('описание в магазине без «ключевых слов»: адресов сайтов нет, перечень — до пяти названий, слово — меньше пяти раз', () => {
  const listing = readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8')
  const heading = listing.indexOf('### Подробное описание')
  const start = listing.indexOf('```text\n', heading) + '```text\n'.length
  const text = listing.slice(start, listing.indexOf('\n```', start))
  assert.ok(heading > 0 && text.length > 1000, 'подробное описание не найдено')
  const prose = text.replace(/https?:\/\/\S+/g, '')
  const sites = new Set((prose.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ai|com|shop|io|net|org)\b/gi) || []).map((s) => s.toLowerCase()))
  assert.deepEqual([...sites], ['astrum.shop'], `в описании адреса сайтов: ${[...sites].join(', ')}`)
  for (const list of prose.match(/[A-Z][\w.-]*(?:,\s*[A-Z][\w.-]*)+(?:,?\s+(?:или|и|or|and)\s+[A-Z][\w.-]*)?/g) || []) {
    assert.ok(list.split(/,\s*|\s+(?:или|и|or|and)\s+/).length <= 5, `перечень длиннее пяти: ${list}`)
  }
  const SERVICE_WORDS = new Set(['тольк', 'котор', 'чтобы'])
  const stems = new Map()
  for (const word of prose.toLowerCase().match(/[a-zа-яё]{5,}/g)) {
    const stem = word.slice(0, 5)
    if (!SERVICE_WORDS.has(stem)) stems.set(stem, (stems.get(stem) || 0) + 1)
  }
  const repeated = [...stems].filter(([, n]) => n >= 5)
  assert.deepEqual(repeated, [], `слова повторены пять раз и больше: ${repeated.map(([stem, n]) => `${stem}… ${n}`).join(', ')}`)
})

test('у чужой вкладки расширение читает только адрес: два запроса к вкладкам, скрипты — на нашем сайте и в окне проверки Google', () => {
  const all = sources.map((file) => [file, bare(file)])
  const only = (file, pattern) => all.every(([name, text]) => pattern.test(text) === (name === file))
  // Окно спрашивает вкладки ровно двумя запросами: открытые вкладки нашего сайта и одну вкладку перед глазами.
  const asked = [...bare('popup.js').matchAll(/tabs\.query\(([^)]*)\)/g)].map((m) => m[1].replace(/\s+/g, ' ').trim())
  assert.deepEqual(asked.sort(), ['{ active: true, lastFocusedWindow: true }', '{ url: MATCHES }'].sort())
  // Фон и скрипт страницы вкладок других сайтов не перебирают: единственный запрос — только наш сайт.
  for (const file of ['background.js', 'content.js', 'router.js', 'reader.js', 'confirm.js', 'watch.js']) {
    const queries = [...bare(file).matchAll(/tabs\.query\(([^)]*)\)/g)].map((m) => m[1].replace(/\s+/g, ' ').trim())
    assert.ok(queries.every((q) => q === '{ url: MATCHES }'), `${file}: ${queries}`)
  }
  // Какие методы вкладок и окон вообще используются — закрытый список; остального (снимок вкладки, история, перебор окон)
  // нет. Окно подтверждения входа Google (1.5.0) прибавило события вкладок и окон — и только в `confirm.js`, где каждое
  // событие смотрит лишь вкладку своего окна (`tests/confirm.test.mjs`: чужие вкладки не дают ничего).
  const used = (api, files = all) => new Set(files.flatMap(([, text]) => [...text.matchAll(new RegExp(`\\b(?:api|chrome|browser)\\.${api}\\.(\\w+)`, 'g'))].map((m) => m[1])))
  assert.deepEqual([...used('tabs')].sort(), ['create', 'onRemoved', 'onUpdated', 'query', 'sendMessage', 'update'])
  assert.deepEqual([...used('windows')].sort(), ['create', 'onRemoved', 'remove', 'update'])
  for (const name of ['onRemoved', 'onUpdated']) assert.ok(only('confirm.js', new RegExp(`\\btabs\\.${name}\\b`)), `tabs.${name} — только в confirm.js`)
  for (const name of ['create', 'onRemoved', 'remove']) assert.ok(only('confirm.js', new RegExp(`\\bwindows\\.${name}\\b`)), `windows.${name} — только в confirm.js`)
  // `scripting`: у фона — `executeScript` файлами самого расширения в открытые вкладки нашего сайта; у окна подтверждения —
  // подключение `watch.js` к страницам Google на время проверки и снятие его. Больше нигде.
  assert.deepEqual([...used('scripting')].sort(), ['executeScript', 'registerContentScripts', 'unregisterContentScripts'])
  assert.ok(only('background.js', /\bscripting\.executeScript\b/), 'executeScript — только у фона')
  for (const name of ['registerContentScripts', 'unregisterContentScripts']) assert.ok(only('confirm.js', new RegExp(`\\bscripting\\.${name}\\b`)), `${name} — только в confirm.js`)
  const background = bare('background.js')
  assert.match(background, /for \(const tab of tabs\)[\s\S]{0,200}scripting\.executeScript\(\{ target: \{ tabId: tab\.id \}, files: CONTENT_FILES \}\)/)
  assert.match(background, /const tabs = await siteTabs\(\)/)
  const confirm = bare('confirm.js')
  assert.match(confirm, /const WATCH_URLS = \['https:\/\/\*\.google\.com\/\*'\]/, 'скрипт окна — только страницы Google')
  assert.match(confirm, /registerContentScripts\(\[\s*\{ id: WATCH_ID, matches: WATCH_URLS, js: \['watch\.js'\], runAt: 'document_start', allFrames: true, persistAcrossSessions: false \},\s*\]\)/)
  // Сеть: только наблюдение за ответами страниц Google (`webRequest`) и одно временное правило заголовков вкладки окна проверки
  // (`declarativeNetRequest.updateSessionRules`), оба — только в `confirm.js`.
  assert.deepEqual([...used('webRequest')].sort(), ['onBeforeRedirect', 'onHeadersReceived'])
  assert.ok(only('confirm.js', /\bwebRequest\b/), 'webRequest — только в confirm.js')
  assert.equal(/webRequestBlocking|['"]blocking['"]|extraHeaders|redirectUrl\s*[:=]/.test(confirm.replace(/d\.redirectUrl/g, '')), false, 'webRequest не блокирует и не перенаправляет')
  assert.match(confirm, /\{ urls: WATCH_URLS \}/)
  assert.deepEqual([...used('declarativeNetRequest')].sort(), ['updateSessionRules'])
  assert.ok(only('confirm.js', /\bdeclarativeNetRequest\b/), 'declarativeNetRequest — только в confirm.js')
  // Переходы браузера (`webNavigation`, «Чтение истории») — только у диагностической сборки и только в `confirm.js`: права в
  // манифесте нет, код обращается к ним лишь если право выдано.
  assert.deepEqual([...used('webNavigation')].sort(), ['onBeforeNavigate', 'onErrorOccurred'])
  assert.ok(only('confirm.js', /\bwebNavigation\b/), 'webNavigation — только в confirm.js')
  for (const target of ['chrome', 'firefox']) assert.equal(manifestOf(target).permissions.includes('webNavigation'), false, `${target}: webNavigation в магазинной сборке`)
  // Название страницы, значок и «адрес в ожидании» у вкладок не читаются нигде, историю расширение не трогает.
  for (const [file, text] of all) {
    assert.equal(/favIconUrl|pendingUrl|captureVisibleTab|\bhistory\./.test(text), false, `${file}: лишнее у вкладки`)
  }
})

test('окно открывает оформление на сайте только по нажатию и без адреса вкладки; адрес вкладки идёт одним путём — через protocol.js', () => {
  const popup = bare('popup.js')
  // «Пройти за меня» ведёт на ссылку из protocol.js — своей у окна нет.
  assert.match(popup, /kyc\(\) \{\s*api\.tabs\.create\(\{ url: P\.KYC_CHECKOUT_URL \}\)\s*window\.close\(\)\s*\}/)
  // Ссылка — на наш сайт из манифеста: тот же адрес, на котором работает скрипт страницы (а не любой другой).
  for (const target of ['chrome', 'firefox']) {
    assert.ok(manifestOf(target).content_scripts[0].matches.includes(new URL(P.KYC_CHECKOUT_URL).origin + '/*'), `${target}: ссылка ведёт не на наш сайт`)
  }
  // Ответ браузера о вкладке перед глазами сразу уходит в `frontTabOf` (оставляет номер и адрес, остальное — название,
  // значок — выбрасывает), а какое окно показать, решает одна `pickWindow`: ни разбора адреса, ни порядка окон в окне нет.
  assert.match(popup, /return P\.frontTabOf\(await api\.tabs\.query\(\{ active: true, lastFocusedWindow: true \}\)\)/)
  assert.match(popup, /P\.pickWindow\(VERIFY_ON \? \(await front\)\.url : null, pick\)/)
  assert.equal(/isVerifyPage|new URL\(/.test(popup), false, 'окно разбирает адрес само, мимо protocol.js')
  // Адрес вкладки (`.url` ответа) читается ровно в одном месте — там, где выбирается окно.
  assert.equal([...popup.matchAll(/\(await front\)\.url/g)].length, 1)
  assert.equal(/\bmodel\.\w*(?:url|from|front)\w*/i.test(popup), false, 'адрес вкладки лежит в состоянии окна')
  // Само окно ничего не открывает при показе: `tabs.create` — только внутри действий по нажатию.
  assert.equal([...popup.matchAll(/tabs\.create\(/g)].length, 5, 'сайт, «Мои заказы», открытый код, оформление услуги, вход в сервис — и всё')
})

// ───── Gemini без «Скопировать» и общие слова окна «Как это устроено» ─────
//
// У Gemini кнопки «Скопировать» нет (`copy: false` в таблице сервисов): в буфер лёг бы весь вход в Google целиком, а вставить
// его некуда. Что у остальных кнопка есть, а у Gemini нет, заявлено везде одинаково: политика на обоих языках, карточка
// магазина (описание и ответы проверяющим) и README. Магазин сверяет заявленное с поведением.
// Тест краснеет, если фраза пропала из любого из пяти мест или Gemini вернули `copy` (`S.canCopy`).
test('Gemini без «Скопировать»: политика (оба языка), карточка магазина и README говорят это одинаково', () => {
  assert.equal(S.canCopy('gemini'), false)
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  assert.ok(cut > 0)
  const ru = privacy.slice(0, cut)
  const en = privacy.slice(cut)
  const listing = readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8')
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
  assert.match(ru, /у Gemini «Скопировать» нет/)
  assert.match(en, /Gemini has no «Скопировать»/)
  assert.match(listing, /У Gemini её нет: вход в Google целиком в буфер не кладётся/)
  assert.match(listing, /Gemini has no copy button/)
  assert.match(listing, /the Gemini session is never copied/)
  assert.match(readme, /у Gemini его нет/)
  // Положительный контроль: у остальных «Скопировать» заявлено — оно не убрано отовсюду.
  for (const id of ['claude', 'chatgpt', 'grok', 'higgsfield']) assert.equal(S.canCopy(id), true, id)
  for (const [where, text] of Object.entries({ ru, en, listing, readme })) assert.ok(text.includes('Скопировать'), `${where}: «Скопировать» нигде не названо`)
})

// Слова окна «Как это устроено» — общие для всех сервисов: Gemini одним уточнением «аккаунт Google» (отдельной карточки
// нет), нижняя строка — теми же словами, что «Это безопасно?» на сайте. Политика говорит то же: п. 7.2 — «выйдите из
// аккаунта сервиса и войдите снова». Тест краснеет, если нижняя строка вернулась прежней («старая сессия перестанет работать»).
test('окно «Как это устроено»: слова общие для всех сервисов; нижняя строка — как «Это безопасно?» на сайте', () => {
  const popup = code('popup.js')
  assert.ok(popup.includes('Пароль мы не узнаём. Для Gemini это сессия вашего аккаунта Google.'))
  assert.ok(popup.includes('Если хотите, когда подписка включится, деактивируйте сессию: выйдите из аккаунта и войдите снова'))
  assert.equal(popup.includes('старая сессия перестанет работать'), false)
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  assert.match(privacy.slice(0, privacy.indexOf('## English version')), /выйдите из аккаунта сервиса и войдите снова/)
})

// ⚠️⚠️ Сведения о браузере Claude (cookie claude.ai с идентификаторами устройства и сеанса, система и версия браузера, 1.4.1) заявлены
// одинаково в четырёх местах: PRIVACY.md (оба языка), карточка магазина, окно «Как это устроено» и README. Магазин сверяет заявленное
// с тем, что расширение делает; расхождение — снятие расширения.
test('сведения о браузере Claude заявлены одинаково: PRIVACY.md (оба языка), карточка, окно «Как это устроено», README', () => {
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  const ru = privacy.slice(0, cut)
  const en = privacy.slice(cut)
  const listing = readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8')
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const popup = code('popup.js')
  // Каждое имя cookie, которое расширение читает у Claude, названо в политике по-русски и по-английски и в карточке магазина.
  for (const name of Object.keys(S.CLAUDE_PROFILE_COOKIES)) {
    for (const [where, text] of Object.entries({ ru, en, listing })) assert.ok(text.includes(name), `${where}: cookie ${name} не названо`)
  }
  assert.match(ru, /сведения о вашем браузере и входе на claude\.ai/)
  assert.match(en, /details of your browser and sign-in on claude\.ai/)
  assert.match(ru, /__Host-sessionBinding/)
  assert.match(en, /__Host-sessionBinding/)
  assert.match(listing, /__Host-sessionBinding/)
  assert.match(ru, /команды cURL к claude\.ai/)
  assert.match(en, /cURL command to claude\.ai/)
  assert.match(listing, /Claude Copy formats a cURL/)
  assert.match(ru, /только если страница заказа об этом попросила/)
  assert.match(en, /only if the order page asks for it/)
  assert.match(ru, /Окну расширения отдельный пакет сведений о браузере не отдаётся никогда/)
  assert.match(en, /separate browser-details object is never given to the extension window/)
  assert.match(listing, /never given to the popup/)
  assert.ok(popup.includes('сведения о браузере'), 'окно «Как это устроено»: сведения о браузере не названы')
  assert.ok(popup.includes('cURL'), 'окно «Как это устроено»: копирование cURL у Claude не названо')
  assert.ok(readme.replace(/\s+/g, ' ').includes('сведения о вашем браузере'), 'README: нет сведений о браузере')
  assert.match(readme, /details of your browser are passed with the session/)
  // Дата политики — не старше правки.
  assert.match(ru, /Последнее изменение: 25 декабря 2026/)
  // Версия манифеста у обоих — 1.5.3 (заголовок iOS для окна подтверждения входа Google `safarivc` на Windows и Linux).
  assert.equal(manifestOf('chrome').version, '1.5.3')
  assert.equal(manifestOf('firefox').version, '1.5.3')
})

// ⚠️⚠️ С 1.4.2 сведения о браузере бывают и у ChatGPT, Grok и Higgsfield (`services.PROFILE`): номер устройства сервиса (имя cookie — из таблицы),
// система и языки. Каждое имя cookie и сами сервисы названы в политике (оба языка), карточке и README; Gemini в этом списке не появляется.
// Краснеет, если таблица чтения прибавила сервис или cookie, а документы — нет (магазин сверяет заявленное с тем, что расширение делает).
test('сведения о браузере ChatGPT, Grok и Higgsfield заявлены одинаково: политика (оба языка), карточка, README, окно', () => {
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  const flat = (text) => text.replace(/\s+/g, ' ')
  const ru = flat(privacy.slice(0, cut))
  const en = flat(privacy.slice(cut))
  const listing = flat(readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8'))
  const readme = flat(readFileSync(join(ROOT, 'README.md'), 'utf8'))
  const popup = code('popup.js')
  for (const service of ['chatgpt', 'grok', 'higgsfield']) {
    for (const name of Object.keys(S.PROFILE[service].cookies)) {
      for (const [where, text] of Object.entries({ ru, en, listing, readme })) assert.ok(text.includes(name), `${where}: cookie ${name} (${service}) не названо`)
    }
  }
  assert.match(ru, /сведения о вашем браузере \(для Claude, ChatGPT, Grok и Higgsfield; для Gemini — нет\)/)
  assert.match(en, /details of your browser \(for Claude, ChatGPT, Grok and Higgsfield; not for Gemini\)/)
  assert.match(ru, /языки браузера/)
  assert.match(en, /browser languages/)
  assert.match(listing, /For Claude, ChatGPT, Grok and Higgsfield, when the store's order page asks for it/)
  assert.match(readme, /У Claude, ChatGPT, Grok и Higgsfield \(у Gemini — нет\)/)
  assert.ok(popup.includes('с сессией Claude, ChatGPT, Grok и Higgsfield — ещё сведения о браузере'), 'окно «Как это устроено»: сервисы не названы')
  // Подробности о системе — только у Claude: у остальных их не читаем, и в таблице они выключены.
  assert.deepEqual(Object.entries(S.PROFILE).filter(([, spec]) => spec.hints).map(([id]) => id), ['claude'])
})

test('что расширение читает у ChatGPT, Grok и Higgsfield сверх сессии — по одной cookie устройства на своём сайте, и только в доступах манифеста', () => {
  assert.deepEqual(S.PROFILE.chatgpt, { url: 'https://chatgpt.com', cookies: { 'oai-did': 'device_id' }, hints: false })
  assert.deepEqual(S.PROFILE.grok, { url: 'https://grok.com', cookies: { grok_device_id: 'device_id' }, hints: false })
  assert.deepEqual(S.PROFILE.higgsfield, { url: 'https://higgsfield.ai', cookies: {}, hints: false })
  for (const browser of ['chrome', 'firefox']) {
    const hosts = manifestOf(browser).host_permissions
    for (const spec of Object.values(S.PROFILE)) assert.ok(hosts.includes(`${spec.url}/*`), `${browser}: нет доступа к ${spec.url}`)
  }
  // Ни одного нового права ради этих сведений: `cookies` и сайты сервисов у расширения уже были.
  assert.deepEqual([...manifestOf('chrome').permissions].sort(), ['activeTab', 'cookies', 'declarativeNetRequestWithHostAccess', 'scripting', 'webRequest'])
})

// ⚠️ Подсказки браузера, которые расширение запрашивает (`getHighEntropyValues`), названы в политике, карточке и README СЛОВАМИ — каждая, а не «система и
// версия» вообще: разрядность, модель и версия системы читались, а названы не были. Список берётся из кода: прибавится новая подсказка — тест краснеет,
// пока её не назовут в документах (магазин сверяет заявленное с тем, что расширение делает).
test('каждая подсказка браузера, которую читает расширение, названа в политике (оба языка), карточке и README', () => {
  const asked = /getHighEntropyValues\(\[([^\]]+)\]\)/.exec(code('reader.js'))
  assert.ok(asked, 'в reader.js не нашёлся список подсказок getHighEntropyValues')
  const hints = asked[1].split(',').map((item) => item.trim().replace(/['"]/g, '')).filter(Boolean).sort()
  const WORDS = {
    architecture: { ru: /архитектур/, en: /architecture/ },
    bitness: { ru: /разрядност/, en: /bitness/ },
    model: { ru: /модел[ьи]/, en: /device model/ },
    platformVersion: { ru: /систем\S* и её верси/, en: /system and its version/ },
    uaFullVersion: { ru: /полн\S+ верси\S+ браузера/, en: /full browser version/ },
    fullVersionList: { ru: /список его названий/, en: /brand names/ },
  }
  assert.deepEqual(hints, Object.keys(WORDS).sort(), 'подсказки в коде и в таблице теста разошлись: назовите новую в политике, карточке и README')
  const privacy = readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8')
  const cut = privacy.indexOf('## English version')
  const ru = privacy.slice(0, cut)
  const en = privacy.slice(cut)
  const flat = (text) => text.replace(/\s+/g, ' ')
  const listingRaw = readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8')
  // Карточка называет это в трёх местах — проверяем КАЖДОЕ, а не «где-нибудь в файле»: описание (англ.), виды данных (рус.), «Что нового» (рус.).
  const newsFrom = listingRaw.indexOf('### Что нового в 1.4.2')
  const newsRest = newsFrom === -1 ? '' : listingRaw.slice(newsFrom + 3)
  const newsEnd = newsRest.search(/\n### /)
  const listingParts = {
    'описание (англ.)': { text: flat(listingRaw.split('\n').find((line) => line.startsWith('The extension is a companion')) || ''), lang: 'en' },
    'виды данных (рус.)': { text: flat(listingRaw.split('\n').find((line) => line.startsWith('- **Authentication information**')) || ''), lang: 'ru' },
    '«Что нового в 1.4.2» (рус.)': { text: flat(newsEnd === -1 ? newsRest : newsRest.slice(0, newsEnd)), lang: 'ru' },
  }
  for (const [where, part] of Object.entries(listingParts)) assert.ok(part.text, `карточка: не нашёлся раздел «${where}»`)
  const readme = flat(readFileSync(join(ROOT, 'README.md'), 'utf8'))
  for (const [hint, words] of Object.entries(WORDS)) {
    assert.match(ru, words.ru, `PRIVACY.md (рус.): «${hint}» не названа`)
    assert.match(en, words.en, `PRIVACY.md (англ.): «${hint}» не названа`)
    for (const [where, part] of Object.entries(listingParts)) assert.match(part.text, words[part.lang], `карточка, ${where}: «${hint}» не названа`)
    assert.match(readme, words.ru, `README (рус.): «${hint}» не названа`)
    assert.match(readme, words.en, `README (англ.): «${hint}» не названа`)
  }
  // Цель названа одинаково и просто: запросы магазина к вашему аккаунту идут с теми же сведениями о браузере, что и ваши.
  assert.match(ru, /только в запросах к вашему аккаунту/)
  assert.match(en, /only in its requests to your account/)
})

test('что расширение читает у Claude сверх сессии — ровно семь заявленных cookie, только на claude.ai и только в доступах манифеста', () => {
  assert.deepEqual(Object.keys(S.CLAUDE_PROFILE_COOKIES).sort(), [
    'activitySessionId', 'ajs_anonymous_id', 'anthropic-device-id', 'lastActiveOrg', 'routingHint', 'sessionKeyLC', 'sessionKeyV3LC',
  ])
  assert.equal(S.CLAUDE_PROFILE_URL, 'https://claude.ai')
  const hosts = manifestOf('chrome').host_permissions
  assert.ok(hosts.includes('https://claude.ai/*'))
  // Ни одного нового права и ни одного нового сайта ради этих сведений: `cookies` и `claude.ai` у расширения уже были.
  assert.deepEqual([...manifestOf('chrome').permissions].sort(), ['activeTab', 'cookies', 'declarativeNetRequestWithHostAccess', 'scripting', 'webRequest'])
})

// ⚠️ Поля вкладки «Privacy practices» кабинета магазина — не длиннее 1 000 знаков: длиннее кабинет не принимает (счётчик под полем; при подаче
// 1.4.2 обоснование cookies в 1 214 знаков в него не влезло). Тексты полей — блоки раздела 2 карточки. Краснеет, если новый пункт снова
// раздувает поле сверх лимита.
test('поля «Privacy practices» в карточке — не длиннее 1 000 знаков, как требует кабинет магазина', () => {
  const listing = readFileSync(join(ROOT, 'store', 'listing.md'), 'utf8')
  const from = listing.indexOf('## 2. Конфиденциальность')
  const to = listing.indexOf('## 3. ', from)
  assert.ok(from !== -1 && to !== -1, 'в карточке не нашёлся раздел 2')
  const fields = [...listing.slice(from, to).matchAll(/### ([^\n]+)\n+```text\n([\s\S]*?)\n```/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(
    fields.map(([name]) => name.split(' ')[0]),
    ['Единственное', 'Обоснование', 'Обоснование', 'Обоснование', 'Обоснование', 'Обоснование', 'Обоснование'],
    'поля раздела 2: назначение и шесть обоснований (activeTab, cookies, declarativeNetRequestWithHostAccess, scripting, webRequest, сайты)'
  )
  // Кабинет считает знаки так же, как `String.length` (кириллица и кавычки-ёлочки — по одному).
  for (const [name, text] of fields) assert.ok(text.length <= 1000, `${name}: ${text.length} знаков, кабинет примет не больше 1 000`)
})

