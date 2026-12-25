# Карточка расширения в Chrome Web Store

Что вписано в кабинете разработчика магазина — поле за полем.

⚠️ Магазин сверяет три вещи: что написано здесь (и в кабинете), что написано в [PRIVACY.md](../PRIVACY.md) и что
расширение делает на самом деле. Расхождение магазин считает нарушением своих правил о данных. Поменялось расширение —
новый сервис, новый доступ, что-то стало храниться или уходить иначе — правятся этот файл, `PRIVACY.md` и ответы в
кабинете, одним заходом. Что `PRIVACY.md` и эта карточка называют все сайты и доступы манифеста, а также адрес вкладки (право `activeTab`),
сторожит `tests/build.test.mjs`.

Архив для магазина: `node pack.mjs chrome --zip` → `dist/chrome-<версия>.zip` (сначала прогоняются тесты).

---

## 1. Описание в магазине (Store listing)

| Поле | Что вписать |
| --- | --- |
| Название | из манифеста: `astrum.shop` |
| Краткое описание | из манифеста: «Передаёт сессию Claude, ChatGPT, Grok, Higgsfield, Gemini в заказ astrum.shop; поможет пройти проверку личности Claude.» |
| Язык | русский |
| Категория | Инструменты (Tools) |
| Значок 128×128 | из архива (`icons/icon-128.png`) |
| Снимки 1280×800 | `screens/screen-1.png` … `screen-6.png`, в этом порядке |
| Малая промо-плитка 440×280 | `screens/promo-440x280.png` |
| Большая промо-плитка 1400×560 (по желанию) | `screens/promo-1400x560.png` |
| Проморолик | не нужен |
| Сайт (Homepage URL) | https://github.com/astrum-solutions/astrum.shop.extension |
| Поддержка (Support URL) | https://astrum.shop |
| Контент для взрослых | нет |

### Подробное описание

⚠️ Магазин считает ключевые слова: первая подача 1.3.0 отклонена 15.12.2026 («Спам и размещение в магазине», «Yellow
Argon») — описание называло шесть сайтов списком. Правило магазина: сайтов и брендов перечнем — не больше пяти, одно
слово — меньше пяти раз (считая формы). Поэтому адресов сайтов в описании нет (полный список — в `PRIVACY.md` по
ссылке), нейросети названы один раз, дальше — «нейросеть», «сервис»; шестой сервис в перечень не дописывать — перечень
тогда убрать, названия оставить снимкам. Сторожит `tests/build.test.mjs`.

```text
Расширение для покупателей магазина astrum.shop. В один клик передаёт в ваш заказ сессию нейросети, подписку на которую вы оплатили: Claude, ChatGPT, Grok, Higgsfield или Gemini. А на странице проверки личности Claude предлагает пройти её за вас.

ЗАЧЕМ
Подписка с активацией на вашем аккаунте включается по сессии — входу, который вы уже выполнили. Пароль для этого не нужен и никуда не передаётся. Искать cookie в настройках браузера тоже не придётся.

КАК ЭТО РАБОТАЕТ
1. Откройте свой заказ на сайте магазина.
2. Войдите в нужную нейросеть в этом же браузере, если ещё не вошли.
3. Нажмите «Передать сессию» — на странице или в окне расширения.
4. Нажмите «Включить».

В окне видно, куда вы уже вошли, под какой почтой и на каком тарифе. Кнопка «Скопировать» кладёт данные в буфер обмена, если их нужно вставить вручную. У Gemini её нет: вход в Google целиком в буфер не кладётся, он уходит прямо в заказ.

ПРОВЕРКА ЛИЧНОСТИ
Нажмите значок расширения на странице, где Claude просит пройти проверку, — окно предложит услугу магазина: пройти её за вас. Кнопка «Пройти за меня» откроет оформление в новой вкладке. Для этого читается лишь адрес вкладки, где нажат значок: содержимое страницы не читается и не меняется, адрес не сохраняется и никуда не уходит.

ЧТО С ДАННЫМИ
• Данные уходят только по вашему нажатию — и только в ваш заказ.
• Ничего не хранится и не отправляется другим сайтам; своего сервера нет.
• Работает только на сайтах этих нейросетей и магазина. Историю посещений, пароли и другие сайты не видит — кроме адреса вкладки, где вы нажали значок.
• У Gemini берётся только вход в аккаунт Google: переписка, файлы, календарь и другие сервисы Google не читаются.
• Если в браузере несколько аккаунтов Google, нужный выбираете из списка: показываются только скрытые адреса почты, ничего не хранится.
• Сторонней рекламы и счётчиков нет.
• Сессия нужна, чтобы включить подписку; после активации она удаляется.

Код открыт. Что именно видно и куда уходит — по пунктам: https://github.com/astrum-solutions/astrum.shop.extension/blob/main/PRIVACY.md

Это расширение astrum.shop, а не продукт компаний-разработчиков этих нейросетей.
```

### Снимки

Снимки собраны из настоящего окна расширения и настоящей страницы заказа. Аккаунт на них выдуманный
(`alex•••@gmail.com`), ответы сервисов подставлены, заказ пробный.

| Файл | Подпись на снимке | Что показано |
| --- | --- | --- |
| `screen-1.png` | Сессия в заказ — одним нажатием | окно расширения над заказом: «готова», «Передать сессию» |
| `screen-2.png` | Кнопка — прямо на странице заказа | шаг на странице заказа: «Передать сессию Claude» |
| `screen-3.png` | Остаётся нажать «Включить» | страница заказа после передачи |
| `screen-4.png` | Видно, чей аккаунт передаёте | список сервисов: почта под маской, тариф, «Скопировать», «Войти» |
| `screen-5.png` | Как это устроено — на одном экране | окно «Как это устроено» |
| `screen-6.png` | Пройдём проверку Claude за вас | окно на странице проверки личности Claude: «Пройти за меня» |

Меняется окно расширения или шаг на странице заказа — снимки переснять: магазин ждёт на них настоящий вид. (В версии 1.2.0
пересняты 4 и 5 — в них изменились подпись под списком и карточка «Видит …» — и добавлен 6.)

⚠️ **Магазин держит максимум ПЯТЬ снимков** (кабинет отказывает шестому: «Добавлено максимально допустимое количество скриншотов»;
выяснилось 18.11.2026 при загрузке 1.2.0). В 1.2.0 идут 1, 2, 4, 5 и 6; снимок 3 (страница заказа после передачи — это
сайт, а не расширение) в кабинет НЕ грузится и из него убирается. Шестой кадр в будущем — только вместо одного из старых.

---

## 2. Конфиденциальность (Privacy practices)

⚠️ Каждое поле этой вкладки в кабинете — не длиннее 1 000 знаков (счётчик под полем; при подаче 1.4.2 обоснование `cookies` в него
не влезло). Сторожит `tests/build.test.mjs`.

Ответы — по-английски: их читают проверяющие.

### Единственное назначение (Single purpose)

```text
The extension is a companion for customers of astrum.shop, which activates AI subscriptions (Claude, ChatGPT, Grok, Higgsfield, Gemini) on their accounts. Only on the user's click it: 1) passes their sign-in session into their order on astrum.shop or activate.astrum.shop to activate the subscription (Gemini: Google sign-in cookies; Claude Copy: cURL with claude.ai sign-in cookies); 2) on Claude's verification page (portal.anthropic.com/verify) offers the store's verification service; 3) for Gemini, opens Google's sign-in confirmation window and returns its redirect address. For Claude, ChatGPT, Grok and Higgsfield, when the store's order page asks for it, it also passes the OS, browser languages and service device/session cookies; for Claude also the system and its version, architecture and bitness, device model, full browser version and brand names. Nothing is stored. Source: github.com/astrum-solutions/astrum.shop.extension
```

### Обоснование доступа `activeTab`

```text
Used only when the user clicks the extension's toolbar icon. The popup reads the address (tab.url) of the tab it was opened on — and nothing else about that tab: not the title, not the page contents, and no other tabs — to find out whether it is Claude's identity-verification page (https://portal.anthropic.com/verify). If it is, the popup offers the store's service of completing that verification and a button that opens the page for ordering that service on the store's website in a new tab; for any other page the address is ignored. The address is not stored and is not sent anywhere. activeTab is used instead of a host permission for portal.anthropic.com, so the extension has no standing access to that site. activeTab is never used to inject scripts; the scripting calls are only those described below.
```

### Обоснование доступа `cookies`

```text
1) To show whether the user is signed in to claude.ai, chatgpt.com, grok.com, higgsfield.ai or Google (google.com, for Gemini). 2) To read the session of claude.ai (sessionKey and its session-binding cookies, e.g. __Host-sessionBinding), grok.com (sso) and higgsfield.ai (__client), and assemble the Gemini session from Google sign-in cookies, only on click («Передать сессию» — Pass, «Скопировать» — Copy; Claude Copy formats a cURL with claude.ai sign-in cookies; the Gemini session is never copied). 3) On the same click, when the store's order page asks for it, to pass service browser cookies — claude.ai: first-party session-binding cookies and anthropic-device-id, activitySessionId, ajs_anonymous_id, routingHint, lastActiveOrg, sessionKeyLC, sessionKeyV3LC (analytics skipped); chatgpt.com: oai-did; grok.com: grok_device_id — to the order page (never given to the popup, not stored). cookies.onChanged only refreshes signed-in state.
```

### Обоснование доступа `declarativeNetRequestWithHostAccess`

```text
Used only while a Google sign-in confirmation window, opened by the user's click on the store's order page (Gemini activation), is open — at most fifteen minutes. Google's embedded sign-in page (accounts.google.com/embedded/setup/v2/safarivc) returns HTTP 400 to non-Apple desktop User-Agents (Windows, Linux). updateSessionRules installs one temporary modifyHeaders session rule scoped strictly to that popup tab (tabIds) and google.com: it sets an iOS Safari User-Agent and strips desktop Chrome Client-Hints and account-consistency headers so the page opens, and removes the rule as soon as the window closes. Other tabs and cookies are never touched, nothing is blocked or redirected.
```

### Обоснование доступа `scripting`

```text
1) In runtime.onInstalled (install and update): injects the bundled content script (protocol.js, content.js) into the store's own tabs (astrum.shop, activate.astrum.shop) that are already open, so the order page works without a reload. 2) Only while a Google sign-in confirmation window, opened by the user's click, is open (at most fifteen minutes): registerContentScripts attaches the bundled watch.js to google.com pages, unregisterContentScripts removes it. watch.js reports only the non-http(s) app-scheme addresses the page is about to navigate to and reads nothing else. No remote code is executed.
```

### Обоснование доступа `webRequest`

```text
Used only while a Google sign-in confirmation window is open: it is opened by the user's click on a button of the store's order page (Gemini activation) and lives at most fifteen minutes. The listeners are observation-only (no webRequestBlocking; nothing is blocked or changed): onBeforeRedirect and onHeadersReceived on https://*.google.com/* look for ONE thing — the redirect to Google's app address (com.google.sso.<client>:/authCallback…) that ends the verification. Only the redirect address of requests in that window's own tab is looked at; everything else is ignored at once, nothing is stored or sent, and the address goes only to the order page that opened the window. The extension has no webNavigation, tabs or history permission.
```

### Обоснование доступа к сайтам (Host permissions)

```text
claude.ai, chatgpt.com, grok.com, higgsfield.ai and google.com (Gemini) are the services the store activates. It asks them for the user's own e-mail and plan (shown masked) and reads ChatGPT's session from its endpoint on click. On google.com it reads only the user's sign-in cookies and the Gemini page gemini.google.com for the account e-mail: the selected one or, when the user opens the account choice, each signed-in account (up to six), shown masked (fallback: myaccount.google.com). On click it opens Google's sign-in verification window and watches its redirects (webRequest). Gmail, Drive and other Google services are not read. astrum.shop and activate.astrum.shop are the store's own sites: the content script runs only there, on an order or key page, and on click puts the session into the order form. *.google.com is requested for http:// and https://: sign-in cookies without the Secure flag (SID, HSID, APISID) reach an extension only with http://. Requests go only over https://.
```

### Удалённый код (Remote code)

«Нет, я не использую удалённый код» (No, I am not using remote code).

### Какие данные обрабатывает расширение (Data usage)

Отмечены три пункта:

- **Personally identifiable information** — адрес почты аккаунта (показывается в окне под маской);
- **Authentication information** — сессия сервиса (уходит в заказ по нажатию; у Claude при «Скопировать» копируется командой cURL со служебными cookie входа claude.ai) и, по просьбе страницы заказа, сведения о браузере: у Claude, ChatGPT, Grok и Higgsfield — система и языки браузера, номер устройства сервиса (у ChatGPT — cookie oai-did, у Grok — grok_device_id); у Claude ещё служебные cookie входа и привязки сессии claude.ai с идентификаторами устройства и сеанса, система и её версия, архитектура и разрядность процессора, модель устройства, полная версия браузера и список его названий с версиями (уходят вместе с сессией, не хранятся);
- **Web history** — адрес вкладки, на которой нажали значок (читается в момент нажатия, чтобы узнать страницу проверки
  личности Claude; не сохраняется и не передаётся) и адреса в окне подтверждения входа Google (пока оно открыто, только
  чтобы поймать адрес возврата; не сохраняются, странице заказа уходит только он сам). Правила магазина относят к данным о посещениях и адреса, с
  которыми браузер имеет дело, и требуют раскрывать их, даже если они обрабатываются только на устройстве; в кабинете
  пункт может называться иначе («web browsing activity») — смысл тот же.

Не отмечены: Health, Financial and payment, Personal communications, Location, User activity, Website content.

Три подтверждения отмечены все: данные не продаются и не передаются третьим лицам вне разрешённых случаев; не
используются для целей, не связанных с единственным назначением; не используются для оценки платёжеспособности.

Передача сессии техническому исполнителю активации — разрешённый случай («необходимо для единственного назначения»);
она названа в `PRIVACY.md`, п. 5.1.

### Политика конфиденциальности (Privacy policy URL)

https://github.com/astrum-solutions/astrum.shop.extension/blob/main/PRIVACY.md

---

## 3. Распространение (Distribution)

Регионы — все. Видимость — «не в поиске» (по ссылке со страницы заказа) или «для всех»; проверку магазин проводит
одинаковую в обоих случаях.

---

## 4. Инструкции для проверки (Test instructions)

Последний абзац — только если для проверяющих заведён пробный заказ: вместо `<ссылка>` — его адрес. Абзац про страницу
активации по ключу — с 1.4.0.

```text
Without an order: click the extension icon. The popup lists Claude, ChatGPT, Grok, Higgsfield and Gemini and shows whether you are signed in to each of them in this browser (Gemini follows your Google sign-in on google.com). For a signed-in Claude, ChatGPT, Grok or Higgsfield, «Скопировать» (Copy) puts the session on the clipboard (for Claude — as a cURL command to claude.ai with its sign-in cookies, ready for manual paste into an order); Gemini has no copy button (its session goes only to the order page, never to the clipboard); for a service you are not signed in to, «Войти» (Sign in) opens its sign-in page.

On Claude's identity-verification page (version 1.2.0 and later): open https://portal.anthropic.com/verify in a tab and click the extension icon. The popup shows «Claude просит проверку личности» with the button «Пройти за меня» (Do it for me), which opens https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal in a new tab. The window appears only for that exact address (portal.anthropic.com, path /verify or /verify/…); on any other page the popup is the list above. The extension reads only the address of the tab you clicked on (the activeTab permission) and nothing happens until you press the button.

Key activation page (version 1.4.0 and later): activate.astrum.shop is the store's own page where a customer activates a subscription bought as a key from another shop. The content script runs there as well, but listens only on the page of a started activation, activate.astrum.shop/a/<id> (it opens only with a real key), and only in the top-level tab, never inside a frame on another site. There it behaves exactly like the order page: the session is passed only when the user clicks «Передать сессию» (Pass the session). On the key entry page (https://activate.astrum.shop) the extension takes no action.

Google sign-in confirmation (version 1.5.0 and later): when activating Gemini the service may ask to confirm the sign-in to the user's Google account. The store's order page then shows a button, and on a real click the extension opens Google's verification window (accounts.google.com/embedded/setup/…) and, when Google redirects back to its app address, gives that address to the order page and closes the window. This needs a live Gemini order waiting for the confirmation, so it cannot be shown without one; nothing in the extension types or clicks anything in the Google window.

With an order (a demo order, nothing is charged): <ссылка>. Sign in to claude.ai in the same browser, open the link and click «Передать сессию Claude» (Pass the Claude session). The session is placed into the order form and the tile shows the masked account e-mail. You do not need to press «Включить» (Activate).
```

---

## 5. Перед подачей новой версии

1. `PRIVACY.md` и этот файл соответствуют тому, что расширение делает сейчас.
2. Архив собран командой `node pack.mjs chrome --zip` (тесты зелёные), номер версии новый.
3. Снимки соответствуют тому, как расширение выглядит сейчас.

### Что нового в 1.5.3 и что поменять в кабинете

Новое: встроенную страницу подтверждения входа Google (`accounts.google.com/embedded/setup/v2/safarivc`) Google отдаёт только устройствам Apple, а настольным браузерам на Windows и Linux отвечает ошибкой 400. Поэтому на время, пока открыто окно проверки Google, расширение включает временное сессионное правило заголовков (`declarativeNetRequest.updateSessionRules`, право `declarativeNetRequestWithHostAccess`) ТОЛЬКО для вкладки этого окна (`tabIds`): выставляет мобильный `User-Agent` iOS Safari и убирает заголовки настольного Chrome (`Sec-CH-UA*`, `X-Chrome-ID-Consistency-Request`, `X-Chrome-Connected`), а при закрытии окна правило сразу снимает. Заодно возврат на адрес приложения Google распознаётся и внутри промежуточных страниц `CheckCookie` → `SafariVCRedirect` самого Google.
Новое право — `declarativeNetRequestWithHostAccess`: при уже выданном доступе к `google.com` отдельного предупреждения при установке и обновлении у него нет — браузер обновляет расширение у поставивших, не отключая его. В кабинете добавить обоснование `declarativeNetRequestWithHostAccess` (раздел 2) и залить обновлённый `PRIVACY.md` (п. 2.6 и 6.1 на обоих языках).

### Что нового в 1.5.2 и что поменять в кабинете

Новое: из набора служебных cookie `claude.ai` и из копируемой команды `cURL` исключены сетевые cookie защиты края (`cf_clearance`, `__cf_bm`, `_cfuvid`, `__cflb`, `cf_chl_*`), привязанные к текущему сетевому соединению браузера.
Новых прав, сайтов и видов данных нет — в кабинете после опубликованной 1.5.1 менять тексты и политику не нужно, достаточно загрузить архив `chrome-1.5.2.zip`.

### Что нового в 1.5.1 и что поменять в кабинете

Новое: у Claude сайт сервиса привязал вход к сопутствующим служебным cookie на `claude.ai` (`__Host-sessionBinding`, `__Host-sessionBindingGrace`, `__Host-Http-ant_*` и др.) — одного значения `sessionKey` больше недостаточно. Поэтому:
1) по просьбе страницы заказа расширение читает и передаёт вместе с `sessionKey` набор служебных cookie входа и привязки сессии `claude.ai` (отбрасывая сторонние маркетинговые cookie вроде `_ga`, `_fbp`, `intercom-*` и флаги интерфейса боковой панели);
2) кнопка «Скопировать» в окне расширения у Claude теперь кладёт в буфер обмена готовую однострочную команду `cURL` к `claude.ai` с этими cookie и заголовками браузера — её сразу принимает форма ручной вставки на сайте магазина.
Новых прав и новых сайтов в манифесте нет (`cookies` и `https://claude.ai/*` уже есть) — при обновлении браузер не отключает расширение у поставивших. В кабинете обновить `Single purpose`, обоснование `cookies` и `Test instructions` (разделы 2 и 4), а также залить обновлённый `PRIVACY.md` (п. 2.1, 3.1 и 3.2 на обоих языках).

### Что нового в 1.5.0 и что поменять в кабинете

⚠️ На 19.12.2026 в магазине стоит 1.4.0 (версии 1.4.1 и 1.4.2 не подавались), поэтому из кабинета перевписывается всё, что менялось
в 1.4.1, 1.4.2 и 1.5.0 вместе: все шесть текстов раздела 2, виды данных, подробное описание (раздел 1) и инструкции (раздел 4).

Новое: подтверждение входа Google при включении Gemini. Если сервис просит подтвердить вход, страница заказа показывает кнопку;
по настоящему нажатию на неё расширение открывает отдельное окно с проверкой входа Google (только адрес
`accounts.google.com/embedded/setup/…`), ловит адрес приложения Google, на который он возвращает человека, закрывает окно и
отдаёт адрес странице заказа. Пока окно открыто (не дольше пятнадцати минут), расширение видит адреса переходов в нём, адреса
перенаправлений в ответах страниц google.com и подключает к ним скрипт `watch.js`, который называет только адреса приложения,
на которые страница собирается перейти. Пароль, коды и содержимое страниц Google оно не читает и ничего не вводит.
Новое право — `webRequest` (только наблюдение, без блокировки): предупреждения при установке у него нет, обновление у
поставивших проходит без согласия. Права `webNavigation` и `tabs` не нужны и не запрашиваются (проверено живьём в Chrome for
Testing 148: все семь способов возврата — перенаправление сервера, переход страницы, ссылка, мета-обновление, форма и
промежуточная страница — ловятся без них).
В кабинете заново вписать: «единственное назначение», обоснования `activeTab`, `scripting`, доступа к сайтам и НОВОЕ обоснование
`webRequest` (раздел 2: все блоки в пределах 1 000 знаков), «Web history» в видах данных; в инструкции для проверки — абзац про
подтверждение входа Google (раздел 4); политика — обновлённый `PRIVACY.md` (новые п. 1.3, 2.6, 3.6, 4.4, изменены 2.4 и 6.1,
обе версии языков). Подробное описание (раздел 1) и снимки — без изменений. Если 1.4.2 ещё на проверке — отменить её и загрузить
архив 1.5.0 (в нём всё, что было в 1.4.2).

### Что нового в 1.4.2 и что поменять в кабинете

Новое: сведения о браузере (с 1.4.1 — только у Claude) расширение теперь может передать странице заказа и вместе с сессией
ChatGPT, Grok и Higgsfield: система (Windows или macOS), языки браузера (`navigator.languages`) и номер устройства, который
сервис сам ставит браузеру (ChatGPT — cookie `oai-did`, Grok — cookie `grok_device_id`; у Higgsfield такого номера нет). У
Claude к прежнему (семь cookie claude.ai и то, что браузер сообщает о себе: система и её версия, архитектура и разрядность
процессора, модель устройства, полная версия браузера и список его названий с версиями) добавились языки браузера. Подробности
о системе и браузере — только у Claude: остальные три сайта их у браузера не просят. У Gemini сведений о браузере нет. Как и
раньше — только по нажатию и только если страница заказа попросила, окну расширения и буферу обмена не отдаются, не хранятся.
Новых доступов нет: `cookies`, `https://chatgpt.com/*` и `https://grok.com/*` уже запрошены — предупреждения при обновлении не
будет, но проверку магазин проведёт заново.
Ещё в 1.4.2: почту аккаунта Google для Gemini расширение берёт со страницы самого Gemini (`gemini.google.com/app`), профиль
`myaccount.google.com` — только запасной, и к Google — один запрос на нажатие (профиль отвечал расширению 429).
В кабинете заново вписать: «единственное назначение», обоснования `cookies` и доступа к сайтам (раздел 2: сведения о браузере у
четырёх сервисов, почта Gemini со страницы Gemini; все три сокращены под лимит поля 1 000 знаков), виды данных (в
«Authentication information» — про четыре сервиса); политика — обновлённый `PRIVACY.md` (изменились п. 2.1, 3.2 и 6.1, обе
версии языков). Подробное описание (раздел 1) — абзац про сведения о браузере переписан; снимки — без изменений. Если 1.4.1
ещё на проверке — отменить её и загрузить архив 1.4.2 (в нём всё, что было в 1.4.1).

### Что нового в 1.4.1 и что поменять в кабинете

Новое: у Claude вместе с сессией расширение может передать странице заказа сведения о браузере — семь cookie claude.ai
(`anthropic-device-id`, `activitySessionId`, `ajs_anonymous_id`, `routingHint`, `lastActiveOrg`, `sessionKeyLC`,
`sessionKeyV3LC`) и то, что браузер сообщает о себе (`navigator.userAgentData`: система и её версия, архитектура и разрядность процессора, модель устройства, полная версия браузера и список его названий с версиями). Только по
нажатию, только если страница заказа попросила (окно «Пройдём за вас»), окну расширения и буферу обмена не отдаются, не
хранятся. Новых доступов нет: `cookies` и `https://claude.ai/*` уже запрошены — предупреждения о доступе при обновлении
не будет, но проверку магазин проведёт заново.
В кабинете заново вписать: «единственное назначение» и обоснование `cookies` (раздел 2, добавлены пункты про Claude), виды
данных (в «Authentication information» добавлено про сведения о браузере); политика — обновлённый `PRIVACY.md` (изменились
п. 2.1, 3.2, 4.1, 5.1 и 6.1, обе версии языков). Подробное описание и снимки — без изменений.

Ещё в 1.4.1: имя расширения в меню значка (правый щелчок) открывает страницу расширения в магазине — так делают расширения из
магазина. Её адрес — `homepage_url` Chrome-манифеста; репозиторий остаётся по ссылке «Открытый код ›» в окне. В кабинете ничего
менять не нужно: поле «Сайт (Homepage URL)» карточки — по-прежнему репозиторий.

### Что нового в 1.4.0 и что поменять в кабинете

Новое: скрипт страницы работает и на поддомене активации `activate.astrum.shop` — там клиент включает подписку по ключу,
купленному у другого магазина. О заказе он слушает только на странице попытки активации `/a/<id>` и только в верхнем
окне; поле для ключа, демо и окно на сайте другого магазина — не заказ. Новый адрес в доступах —
`https://activate.astrum.shop/*`.
1.3.0 в магазине так и не вышла (опубликована 1.2.0), поэтому подаётся 1.4.0 вместо неё: если черновик 1.3.0 уже на
проверке — отменить его и загрузить архив 1.4.0. Тогда у поставивших 1.2.0 одно обновление и одно предупреждение о
доступе — google.com и activate.astrum.shop разом; браузер отключит расширение, пока они его не подтвердят (то же было
бы и у 1.3.0 из-за google.com). Проверку магазин проведёт заново.
В кабинете заново вписать: «единственное назначение», обоснования `activeTab`, `scripting` и доступа к сайтам (раздел 2);
политика — обновлённый `PRIVACY.md` (изменились п. 1.1, 2.1, 2.3, 3.1 и 6.1). Подробное описание — то, что переписано для
1.3.0 (раздел 1), снимки — без изменений; в инструкции для проверяющих — новый абзац про страницу активации по ключу
(раздел 4).

### Что нового в 1.3.0 и что поменять в кабинете

Новое: пятый сервис — Gemini. Его сессия — набор cookie входа в Google (google.com), её расширение передаёт только в заказ,
кнопки «Скопировать» у Gemini нет. Новые адреса в доступах — `http://*.google.com/*` и `https://*.google.com/*`: при
обновлении браузер покажет новое предупреждение о доступе и отключит расширение у тех, кто уже поставил, пока они не
подтвердят доступ. Проверку магазин проведёт заново.
В кабинете заново вписать: краткое и подробное описание (раздел 1), «единственное назначение», обоснования `cookies` и
доступа к сайтам, инструкции для проверяющих (раздел 2 и 4 — уже с Gemini); виды данных — без изменений; политика —
обновлённый `PRIVACY.md`. Снимки 1 и 4 показывают четыре сервиса из пяти: их можно оставить или переснять.
Первая подача отклонена 15.12.2026 за ключевые слова («Yellow Argon»): в описании было шесть сайтов списком. Описание
переписано (раздел 1, правило магазина — там же); в кабинете заменить подробное описание и отправить черновик снова —
архив тот же, остальные поля не меняются.

### Что нового в 1.2.0 и что поменять в кабинете

Новое: на странице проверки личности Claude окно предлагает пройти её за вас и по кнопке открывает страницу оформления
услуги на сайте магазина. Новое право — `activeTab` (адрес вкладки, на которой нажали значок): предупреждения при установке оно не
вызывает, поэтому браузер не должен отключать расширение у тех, кто уже поставил, — но проверку магазин проведёт заново.
В кабинете заново вписать: краткое описание (из манифеста), «единственное назначение», обоснование `activeTab`, виды
данных (добавлен Web history), снимок 6 (снимков максимум пять: старый 3 убрать, 4 и 5 заменить), инструкции для проверяющих; политика — обновлённый `PRIVACY.md` (в ней
изменились п. 1.2, 2.1, 2.4, 2.5, 3.5, 4.3 и 6.1).

Если магазин не пропустит версию с передачей — запасная сборка `node pack.mjs chrome --copy-only --zip` (только
«Скопировать»): у неё нет скрипта страницы и доступа к astrum.shop; описание и `PRIVACY.md` под неё сокращаются.
