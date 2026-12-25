# Расширение astrum.shop

Передаёт сессию Claude, ChatGPT, Grok, Higgsfield или Gemini в ваш заказ на [astrum.shop](https://astrum.shop) — одним нажатием, без
поиска cookie в настройках браузера. А на странице проверки личности Claude предлагает пройти её за вас.

[In English](#in-english) · [Что расширение видит](PRIVACY.md) · [Лицензия MIT](LICENSE)

![Окно расширения над заказом: сессия готова, кнопка «Передать сессию»](store/screens/screen-1.png)

## Зачем

[astrum.shop](https://astrum.shop) — подписки на ChatGPT, Claude, Grok, Higgsfield и Gemini с активацией на вашем аккаунте; оплата картой,
СБП или USDT. Чтобы включить оплаченную подписку, магазину нужна **сессия** — уже выполненный вход в сервис. Пароль
не нужен, и расширение его не видит. У Gemini сессия — это набор файлов cookie вашего входа в Google (`google.com`):
одного такого файла, которым бы передавался вход, у Google нет.

Без расширения сессию достают руками: инструменты разработчика, список cookie, скопировать, вставить. С расширением —
одна кнопка на странице заказа.

## Как это работает

1. Откройте свой заказ на astrum.shop.
2. Войдите в Claude, ChatGPT, Grok, Higgsfield или Gemini в этом же браузере — если ещё не вошли. У Gemini вход — через ваш Google-аккаунт (`google.com`).
3. Нажмите «Передать сессию» — на странице заказа или в окне расширения.
4. Нажмите «Включить» на странице заказа.

![Шаг на странице заказа: «Передать сессию Claude»](store/screens/screen-2.png)

Без открытого заказа окно показывает, в какие сервисы вы вошли в этом браузере, под какой почтой и на каком тарифе.
«Скопировать» кладёт сессию в буфер обмена (у Claude — в виде команды `cURL` со служебными cookie входа `claude.ai`, готовой для ручной вставки в заказ; у Gemini его нет — её сессию передают только в заказ).

![Список сервисов в окне расширения](store/screens/screen-4.png)

### Страница проверки личности Claude

Если нажать значок расширения на странице проверки личности Claude (`https://portal.anthropic.com/verify`), окно
предлагает пройти эту проверку за вас — это услуга магазина astrum.shop. Кнопка «Пройти за меня» открывает в новой
вкладке страницу оформления этой услуги на сайте магазина
(`https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal`). Больше ничего окно не делает: без вашего
нажатия на кнопку ничего не открывается, а страницу проверки расширение не читает и не меняет — оно смотрит только адрес
вкладки (см. «Доступы»).

![Окно расширения на странице проверки личности Claude](store/screens/screen-6.png)

## Что расширение делает с данными

- Сессия уходит **только по вашему нажатию** и только на страницу вашего заказа на astrum.shop (или на страницу активации ключа на activate.astrum.shop, если подписку вам продал другой магазин ключом). Сайт сам запросить её
  не может.
- У Claude, ChatGPT, Grok и Higgsfield (у Gemini — нет) и только если страница заказа об этом попросила, вместе с сессией уходят сведения
  о вашем браузере: система (Windows или macOS), языки браузера и номер устройства, который сервис сам ставит браузеру (у ChatGPT —
  cookie `oai-did`, у Grok — `grok_device_id`). У Claude — ещё служебные cookie входа и привязки сессии `claude.ai` (включая `__Host-sessionBinding`, идентификаторы устройства и сеанса, подсказку
  маршрутизации; маркетинговые cookie не берутся), система и её версия, архитектура и разрядность процессора, модель устройства, полная версия браузера и список его
  названий с версиями. Окну расширения отдельный пакет сведений о браузере не отдаётся (при нажатии «Скопировать» у Claude служебные cookie входа `claude.ai` и заголовки входят в копируемую команду `cURL`).
- Расширение **ничего не хранит** и ничего не отправляет другим сайтам. Своего сервера у него нет.
- Оно работает только на `claude.ai`, `chatgpt.com`, `grok.com`, `higgsfield.ai`, `google.com` (для Gemini — вход в сервис живёт на `google.com`), `astrum.shop` и `activate.astrum.shop`. Другие сайты, историю браузера и
  пароли не видит. Единственное исключение — адрес вкладки, на которой вы нажали значок: он нужен, чтобы узнать страницу
  проверки личности Claude, и не сохраняется и никуда не уходит.
- Переписку в Gmail, файлы Google Drive, календарь и другие сервисы Google не читает: с `google.com` оно смотрит
  только набор ваших cookie входа в Google (чтобы собрать сессию Gemini) и страницу самого Gemini `gemini.google.com`
  (чтобы узнать выбранную почту); если на ней адреса нет или она не открылась — страницу вашего профиля `myaccount.google.com`.
- Если в браузере вошли в несколько аккаунтов Google и в заказе открыт выбор аккаунта, расширение так же открывает страницы
  Gemini этих аккаунтов (не больше шести, по одному запросу) — только чтобы узнать их адреса. Странице заказа уходят лишь
  скрытые адреса вроде `alex•••@gmail.com`, и только на время выбора; полные адреса не передаются и не хранятся, а выбранный
  аккаунт расширение перед передачей проверяет по настоящему адресу само.
- В нём нет сторонней рекламы, счётчиков и кода, который загружается из сети.

По пунктам — в [PRIVACY.md](PRIVACY.md).

### Подтверждение входа Google (Gemini)

Если при включении Gemini сервис просит подтвердить вход в ваш аккаунт Google, страница заказа показывает кнопку «Открыть окно
Google». По вашему нажатию расширение открывает отдельное окно с проверкой Google, ловит адрес приложения Google, на который
вас вернули после проверки (он начинается с `com.google.sso.`), закрывает окно и передаёт этот адрес странице заказа — одной,
той, на которой вы нажали. Пароль, коды и страницы Google оно не читает и ничего в окне не вводит; пока окно закрыто, ответов
страниц Google оно не получает вовсе (подробно — [PRIVACY.md](PRIVACY.md), п. 2.6).

## Доступы

| Доступ | Зачем |
| --- | --- |
| `activeTab` | узнать адрес вкладки, на которой вы нажали значок, и показать окно для страницы проверки личности Claude. Браузер выдаёт этот доступ только по вашему нажатию и только на эту вкладку; содержимое страниц расширение не читает и не меняет |
| `cookies` | узнать, вошли ли вы в сервис, и прочитать сессию Claude, Grok, Higgsfield и Gemini (для Gemini — набор ваших cookie входа в Google, для Claude — `sessionKey` и служебные cookie привязки сессии `claude.ai`); а также cookie со сведениями о браузере: у Claude — служебные cookie `claude.ai`, у ChatGPT — `oai-did`, у Grok — `grok_device_id` |
| сайты `claude.ai`, `chatgpt.com`, `grok.com`, `higgsfield.ai` и `google.com` | узнать почту и тариф аккаунта, прочитать сессию ChatGPT и собрать сессию Gemini (с `google.com` — только cookie входа в Google, страницу Gemini `gemini.google.com` и, как запасную, страницу вашего профиля `myaccount.google.com` — за выбранной почтой). Доступ к `google.com` запрошен и по `http://`, и по `https://`: часть cookie входа в Google (`SID`, `HSID`, `APISID`) не помечена как защищённая, а браузер отдаёт такие cookie расширению только при доступе по `http://`. Сами запросы расширение отправляет только по `https://`. |
| `webRequest` | заметить в окне проверки входа Google ответ-перенаправление на адрес приложения; только наблюдение, запросы не блокируются и не меняются, предупреждения при установке у права нет |
| `declarativeNetRequestWithHostAccess` | только пока открыто окно проверки входа Google и только для его вкладки: выставить заголовок мобильного браузера iOS для встроенной страницы `safarivc` (настольным браузерам на Windows и Linux она отвечает ошибкой 400); чужие вкладки не затрагиваются, предупреждения при установке нет |
| сайты `astrum.shop`, `activate.astrum.shop` и `scripting` | связать расширение со страницей вашего заказа или активации ключа, в том числе во вкладке, открытой до установки |

## Проверьте сами

Весь код — в папке [`src/`](src): обычные скрипты без зависимостей и без сборщика, меньше двух тысяч строк. В
магазин расширений попадают эти же файлы как есть.

- Правила «кому и когда можно отдать сессию» и узнавание страницы проверки личности Claude — в одном файле,
  [`src/protocol.js`](src/protocol.js).
- Какие сервисы и что у них читается — [`src/services.js`](src/services.js).
- Тесты — `node --test tests/`: меньше секунды, браузер не нужен.
- Собрать самому и сравнить с установленным из магазина — `node pack.mjs chrome`, результат в `dist/chrome`.

## Установка

- **Из магазина Chrome** — [astrum.shop в Chrome Web Store](https://chromewebstore.google.com/detail/astrumshop/mkbglibcgjmogamkhpccipefpfjjjflj).
- **Из исходников:** `node pack.mjs chrome`, затем откройте `chrome://extensions`, включите «Режим разработчика» и
  нажмите «Загрузить распакованное» → папка `dist/chrome`. Проверено в Chrome; в других браузерах на Chromium должно
  работать так же.

## Сборки

| Команда | Что получится |
| --- | --- |
| `node pack.mjs chrome` | папка `dist/chrome` — её можно подключить как распакованное расширение |
| `node pack.mjs chrome --zip` | архив для Chrome Web Store; сначала прогоняются тесты, красные архив не дадут |
| `node pack.mjs firefox --zip` | архив для каталога Firefox |
| `node pack.mjs chrome --copy-only --zip` | версия без передачи в заказ и без окна для страницы проверки: только «Скопировать» в буфер обмена |
| `node pack.mjs chrome --diag` | сборка для проверки подтверждения входа Google: к правам магазинной прибавляет `webNavigation` и пишет в консоль служебного потока, каким путём пришёл возврат; в магазин не идёт, архив из неё не собирается |
| `node pack.mjs chrome --dev` | сборка для разработки: работает и с локальным сайтом на `localhost:3000` (поддомен активации — `activate.localhost:3000`) |

Нужен только Node.js 20 или новее. Номер версии — поле `version` в обоих `manifest.*.json`.

## Что где

| Файл | Что делает |
| --- | --- |
| `src/protocol.js` | общий язык со страницей заказа и правила «кому и когда можно отдать сессию» |
| `src/services.js` | таблица сервисов: где лежит сессия, куда вести «Войти», знак и цвета |
| `src/reader.js` | читает сессию, почту и тариф аккаунта у сервиса; ничего не хранит |
| `src/router.js` | разбирает сообщения фону: кто спрашивает и что ему ответить |
| `src/background.js` | фон: подключает всё это к браузеру |
| `src/confirm.js` | окно подтверждения входа Google: открывает окно по проверенному заданию страницы и ловит возврат |
| `src/watch.js` | скрипт окна проверки Google: сообщает фону адреса приложения, на которые страница собирается перейти |
| `src/content.js` | скрипт на страницах astrum.shop и activate.astrum.shop: мост между страницей заказа и фоном |
| `src/popup.*` | окно расширения |
| `tests/` | тесты на встроенном `node:test`, без зависимостей |
| `pack.mjs` | сборка |
| `store/` | карточка в магазине расширений: тексты и снимки |
| `art/` | значки расширения из знака Astrum |

## Лицензия

Код — под [лицензией MIT](LICENSE). Название и логотип astrum.shop лицензией не передаются. Шрифт Inter — под
лицензией SIL Open Font License ([`src/fonts/OFL.txt`](src/fonts/OFL.txt)).

Claude, ChatGPT, Grok, Higgsfield и Gemini — товарные знаки их владельцев. Расширение — часть магазина astrum.shop; оно не является
продуктом Anthropic, OpenAI, xAI или Google и не связано с ними.

## In English

The astrum.shop extension lets a customer of the [astrum.shop](https://astrum.shop) store pass the sign-in session of
their own Claude, ChatGPT, Grok, Higgsfield or Gemini account into their own order with one click, so the store can activate the
subscription they paid for on that account.

- The session is passed **only when you click**, and only to your order page on astrum.shop (or to the key activation page on activate.astrum.shop, if another shop sold you the subscription as a key). The site cannot request it.
- For Gemini the session is the set of cookies of your sign-in to Google (`google.com`): Google has no single cookie
  that by itself carries the sign-in. The extension does not read Gmail, Drive, Calendar or other Google services.
- If you are signed in to several Google accounts and open the account choice in your order, the extension likewise opens
  the Gemini pages of those accounts (at most six, one request each) — only to learn their addresses. The order page gets
  only masked addresses such as `alex•••@gmail.com`, and only while you choose; full addresses are not passed or stored,
  and the extension itself checks the chosen account against its real address before passing the session.
- If you click the icon on Claude's identity-verification page (`portal.anthropic.com/verify`), the window offers to
  complete that verification for you — a service of the store — and a button opens the page for ordering that service
  on the store's website. The extension only looks at the tab's address (the `activeTab` permission); it does not read
  or change the page.
- For Claude, ChatGPT, Grok and Higgsfield (not for Gemini), and only if the order page asks for it, details of your browser are passed with the session: the operating system (Windows or macOS), the browser languages and the device number the service itself gives the browser (for ChatGPT — the `oai-did` cookie, for Grok — `grok_device_id`). For Claude also first-party sign-in and session-binding cookies of `claude.ai` (including `__Host-sessionBinding`, device and session identifiers, and a routing hint; analytics cookies are skipped), and what the browser reports: the operating system and its version, the processor architecture and bitness, the device model, the full browser version and the list of its brand names with versions. The separate browser-details object is never given to the extension window (for Claude, clicking «Скопировать» copies a `cURL` command carrying `claude.ai`'s sign-in cookies and browser headers so manual paste works).
- For Gemini, if the service asks you to confirm your Google sign-in, the order page shows a button; on your click the extension opens a separate Google verification window, picks up the app address Google sends you back to, closes the window and hands that address to the one order page you clicked on. While that window is open, a temporary session header rule (`declarativeNetRequestWithHostAccess`, scoped solely to that window's tab) presents an iOS Safari `User-Agent` so Google's embedded `safarivc` verification page opens on Windows and Linux as well; it types nothing in that window and reads no page contents (the `webRequest` permission is observation only).
- The extension **stores nothing** and sends nothing to any other site. It has no server of its own.
- It works only on `claude.ai`, `chatgpt.com`, `grok.com`, `higgsfield.ai`, `google.com`, `astrum.shop` and `activate.astrum.shop` — the one
  exception is the address of the tab you clicked on. Access to `google.com` is requested for both `http://` and `https://` addresses: some of Google's sign-in cookies (`SID`, `HSID`, `APISID`) are not marked Secure, and the browser hands such cookies to an extension only when it holds an `http://` permission for that host. The extension itself sends requests only over `https://`.
- No third-party ads, no analytics, no remote code.

Details: [PRIVACY.md](PRIVACY.md#english-version). The code in [`src/`](src) is plain scripts with no dependencies and
no bundler — the same files go to the extension store. Run the tests with `node --test tests/`.

Licensed under [MIT](LICENSE). Claude, ChatGPT, Grok, Higgsfield and Gemini are trademarks of their respective owners; this extension is
not affiliated with Anthropic, OpenAI, xAI or Google.
