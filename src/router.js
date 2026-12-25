// Разбор сообщений, приходящих в фон: кто спрашивает и что ему можно ответить. Чистая логика — фон только
// подключает её к браузеру, тесты зовут напрямую.
//
// ⚠️⚠️ Первым делом — `senderKind`: чужому отправителю не отвечаем вовсе (ни «нет», ни ошибки — как будто
// расширения нет). Сессию отдаём только по названию сервиса из таблицы; сверку «человек нажал» делает скрипт
// страницы (`content.js`) и окно — до фона добираются только они.
// ⚠️ Почта аккаунта (под маской) — своему окну всегда, странице заказа — ТОЛЬКО вслед за сессией, которую фон ей
// только что отдал по нажатию человека: «сессия получена · alex•••@gmail.com». До нажатия странице хватает
// «вошли / не вошли», и чего ей не нужно, ей не отдаём (на странице живут и чужие скрипты — метрика).
// Тариф аккаунта — только своему окну: странице он не уходит никогда.
;(function (root) {
  'use strict'

  const P = root.AstrumProtocol || require('./protocol.js')
  const S = root.AstrumServices || require('./services.js')

  /**
   * `reader` — `createReader(...)`; `selfId` — id расширения; `origins` — адреса нашего сайта (у сборки «только
   * Скопировать» — пусто: странице она не отвечает); `popupUrl` — адрес своего окна; `confirm` — окно подтверждения
   * входа Google (`confirm.js`; нет его — просьбы об окне получают отказ).
   */
  /** Сколько после переданной сессии странице можно спросить почту её аккаунта. */
  const ACCOUNT_AFTER_MS = 30 * 1000

  function createRouter(deps) {
    const { reader, selfId, origins, popupUrl, confirm } = deps
    const now = deps.now || Date.now
    /** вкладка → { service, at }: какой странице и чью сессию фон только что отдал. */
    const released = new Map()
    const tabOf = (sender) => (sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null)
    /** Страница заказа по адресу отправителя — тем же правилом, что у скрипта страницы (`protocol.orderIdOf`). */
    const onOrderPage = (sender) => {
      try {
        const url = new URL(sender.url)
        return P.orderIdOf(url.pathname, url.hostname) !== null
      } catch {
        return false
      }
    }

    /** Ответ отправителю или `undefined` — «не отвечать». */
    async function handle(message, sender) {
      const who = P.senderKind(sender, selfId, origins, popupUrl)
      if (!who) return undefined
      if (!message || typeof message !== 'object') return undefined

      if (message.type === 'status') {
        const ids = Array.isArray(message.services) ? message.services.map(P.serviceOrNull).filter(Boolean) : []
        const opts = { account: who === 'popup' }
        // Разом, а не по очереди: у ChatGPT это запрос в сеть, и список в окне ждал бы его перед каждой строкой.
        const found = await Promise.all(ids.map((id) => reader.status(id, opts)))
        const services = {}
        ids.forEach((id, i) => {
          const status = found[i] || {}
          // Странице — только «вошли / не вошли», что бы ни вернуло чтение: почту и тариф ей здесь не отдаём.
          services[id] = who === 'popup' ? status : { signedIn: typeof status.signedIn === 'boolean' ? status.signedIn : null, account: null, plan: null }
        })
        return { services }
      }

      if (message.type === 'session') {
        const service = P.serviceOrNull(message.service)
        if (!service) return { ok: false, code: 'unknown_service' }
        // ⚠️⚠️ Своему окну сессия нужна только для «Скопировать» (в форму заказа её кладёт скрипт страницы): у сервиса,
        // сессию которого в буфер не кладут (Gemini — весь вход в Google, вставить некуда), окну её не отдаём вовсе,
        // даже если «Скопировать» кто-то вызовет в обход кнопки. Странице заказа — как у всех (`who === 'page'`).
        if (who === 'popup' && !S.canCopy(service)) return { ok: false, code: 'not_copyable' }
        // ⚠️⚠️ Сведения о браузере (`profile`; Claude, ChatGPT, Grok, Higgsfield — `protocol.wantsProfile`) — лишь скрипту страницы и лишь если
        // страница о них попросила (`protocol.heard`: `profile`); своему окну — никогда: «Скопировать» кладёт в буфер одну сессию.
        const wantsProfile = who === 'page' && P.wantsProfile(message.profile, service)
        // ⚠️⚠️ Аккаунт, который выбрал покупатель (Gemini, `protocol.accountOk`): только странице заказа. Назван, но негодный — отказ, а не
        // основной аккаунт: человек просил другой, и молча передать ему основной нельзя.
        let account
        if (who === 'page' && P.wantsAccounts(service) && message.account !== undefined && message.account !== null) {
          account = P.accountOk(message.account)
          if (!account) return { ok: false, code: 'bad_account' }
        }
        const answer = await reader.session(service, {
          profile: wantsProfile,
          ...(who === 'popup' ? { copy: true } : {}),
          ...(account ? { account } : {}),
        })
        if (who === 'page' && tabOf(sender) !== null) {
          if (answer && answer.ok) released.set(tabOf(sender), { service, at: now() })
          else released.delete(tabOf(sender))
        }
        if (!wantsProfile && answer && 'profile' in answer) {
          const { profile: _dropped, ...rest } = answer
          return rest
        }
        return answer
      }

      // Список вошедших аккаунтов (маски почты) — странице заказа, которая ждёт сессию этого сервиса (проверяет скрипт страницы), по её
      // просьбе: человек открыл выбор аккаунта. Своему окну список не нужен. ⚠️ Только маски: полные адреса страница не получает.
      if (message.type === 'accounts') {
        const service = P.serviceOrNull(message.service)
        if (who !== 'page' || !service || !P.wantsAccounts(service) || tabOf(sender) === null || !onOrderPage(sender)) {
          return { ok: false, code: 'unavailable' }
        }
        return reader.accountList(service)
      }

      // Курсор подошёл к кнопке передачи — будим фон и связь с сервисом заранее. В ответе — ничего, кроме «принято».
      if (message.type === 'warm') {
        const service = P.serviceOrNull(message.service)
        if (!service) return { ok: false }
        await reader.warm(service)
        return { ok: true }
      }

      // Почта аккаунта под маской. Странице — только вслед за сессией ЭТОГО сервиса, отданной ЭТОЙ вкладке.
      if (message.type === 'account') {
        const service = P.serviceOrNull(message.service)
        if (!service) return { account: null }
        if (who === 'page') {
          const last = released.get(tabOf(sender))
          if (!last || last.service !== service || now() - last.at > ACCOUNT_AFTER_MS) return { account: null }
        }
        return { account: await reader.account(service) }
      }

      // Окно подтверждения входа Google: просит скрипт страницы заказа по настоящему нажатию (проверяет он), а фон ещё раз —
      // что отправитель страница заказа и что задание целое (`confirm.start` разбирает его правилами `protocol.confirmTaskOf`).
      // Своему окну такого окна не открываем: у него нет заказа.
      if (message.type === 'confirm') {
        if (who !== 'page' || !confirm || tabOf(sender) === null || !onOrderPage(sender)) return { ok: false, code: 'unavailable' }
        return confirm.start(tabOf(sender), message.task)
      }
      // «Окно ещё живо?» — раз в двадцать секунд, пока человек проходит проверку: ответ нужен странице, а вопрос не даёт
      // служебному потоку браузера уснуть и забыть окно.
      if (message.type === 'confirm-ping') {
        if (who !== 'page' || !confirm || tabOf(sender) === null) return { alive: false }
        return { alive: confirm.alive(tabOf(sender)) }
      }

      return undefined
    }

    return { handle }
  }

  const api = { createRouter, ACCOUNT_AFTER_MS }
  root.AstrumRouter = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : self)
