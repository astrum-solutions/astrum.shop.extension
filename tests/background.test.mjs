// Фон после установки: к какой вкладке нашего сайта вернуть человека.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACTIVATE_SITE, ATTEMPT_PATH, EXT_ID, ORDER_PATH, SITE, fakeEvent, load, manifestOf, settle } from './_harness.mjs'

/** Фон в подставном браузере: открытые вкладки `tabs`; что фон сделал с вкладками и окнами — в `log`. */
function mountBackground(tabs) {
  const log = { focused: [], windows: [], injected: [] }
  const onInstalled = fakeEvent()
  const chrome = {
    runtime: {
      id: EXT_ID,
      getManifest: () => manifestOf(),
      getURL: (path) => `chrome-extension://${EXT_ID}/${path}`,
      onMessage: fakeEvent(),
      onInstalled,
    },
    cookies: { onChanged: fakeEvent(), getAll: async () => [], get: async () => null },
    tabs: {
      query: async () => tabs,
      update: async (id, props) => log.focused.push({ id, ...props }),
      sendMessage: async () => undefined,
    },
    windows: { update: async (id, props) => log.windows.push({ id, ...props }) },
    scripting: { executeScript: async ({ target }) => log.injected.push(target.tabId) },
  }
  const world = { chrome, URL, console, setTimeout, clearTimeout, fetch: async () => ({ ok: false }) }
  world.globalThis = world
  load(world, ['protocol.js', 'services.js', 'reader.js', 'confirm.js', 'router.js', 'background.js'])
  return { log, install: (reason = 'install') => onInstalled.fire({ reason }) }
}

const tab = (id, url, windowId = 1) => ({ id, windowId, url })

// Поставили расширение из магазина — человек возвращается к той вкладке, которая ждёт сессию: страница заказа на сайте
// магазина или страница попытки активации по ключу на поддомене активации (подписку продал другой магазин ключом). Что
// это она, фон решает по адресу — тем же правилом, что скрипт страницы (`protocol.orderIdOf`): путь чужого хоста, поле
// для ключа, главная и прочие страницы — не она.
test('после установки фон возвращает к вкладке заказа — и к странице активации по ключу на её поддомене', async () => {
  for (const [url, focus] of [
    [SITE + ORDER_PATH, true],
    [ACTIVATE_SITE + ATTEMPT_PATH, true],
    [ACTIVATE_SITE + '/', false],
    [ACTIVATE_SITE + ORDER_PATH, false],
    [SITE + ATTEMPT_PATH, false],
    [SITE + '/order/continue', false],
  ]) {
    const bg = mountBackground([tab(3, SITE + '/'), tab(5, url, 2)])
    bg.install()
    await settle()
    // Скрипт страницы подключён к обеим открытым вкладкам сайта — без перезагрузки.
    assert.deepEqual(bg.log.injected, [3, 5], url)
    assert.deepEqual(bg.log.focused, focus ? [{ id: 5, active: true }] : [], url)
    assert.deepEqual(bg.log.windows, focus ? [{ id: 2, focused: true }] : [], url)
  }
  // Обновление (а не установка) никуда не уводит: человек уже работал в своей вкладке.
  const update = mountBackground([tab(3, SITE + '/'), tab(5, ACTIVATE_SITE + ATTEMPT_PATH)])
  update.install('update')
  await settle()
  assert.deepEqual(update.log.injected, [3, 5])
  assert.deepEqual(update.log.focused, [])
})
