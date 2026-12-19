// Скрипт окна проверки Google: говорит фону, на какие адреса приложения окно собирается перейти.
//
// Зачем. В конце проверки Google возвращает человека на адрес своего приложения (`com.google.sso.<клиент>:/authCallback?…`).
// Если это не перенаправление сервера, а переход самой страницы, сети расширение его не видит, а браузер адрес и не открывает
// (у него своя схема). Страница о таком переходе знает заранее — событие `navigate` (Navigation API) приходит ДО перехода.
// Скрипт ловит его и отдаёт адрес фону (`confirm.js`), который сверяет его с заданием.
//
// Что он делает — и только это: слушает переходы, отправляет фону адреса, у которых схема не `http(s)` (адреса самих страниц
// Google фон и так видит у вкладки своего окна), ничего не читает со страницы и не меняет в ней.
// ⚠️ Подключается только в окно проверки, которое открыло само расширение, и только пока оно открыто (`confirm.js`).
;(function (root) {
  'use strict'

  const api = root.chrome || root.browser
  if (!api || !api.runtime || root.__astrumConfirmWatch) return
  root.__astrumConfirmWatch = true

  function say(url) {
    try {
      const sent = api.runtime.sendMessage({ type: 'confirm-nav', url: String(url).slice(0, 8192) })
      if (sent && typeof sent.catch === 'function') sent.catch(() => undefined)
    } catch {
      /* фон не отвечает: расширение обновили при открытом окне */
    }
  }

  const navigation = root.navigation
  if (navigation && typeof navigation.addEventListener === 'function') {
    navigation.addEventListener('navigate', (event) => {
      const url = event && event.destination && event.destination.url
      if (typeof url === 'string' && !/^https?:/i.test(url)) say(url)
    })
  }
})(globalThis)
