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

Ответы — по-английски: их читают проверяющие.

### Единственное назначение (Single purpose)

```text
The extension is a companion for customers of the astrum.shop store, which activates AI subscriptions (Claude, ChatGPT, Grok, Higgsfield, Gemini) on the customer's own account. It does two things, both only on the user's click. 1) It passes the sign-in session of the customer's own account into their own order on astrum.shop (or, when another shop sold the customer the subscription as a key, into the activation page of that key on activate.astrum.shop, the store's own subdomain); the store uses the session only to activate the subscription the customer has paid for. For Gemini the session is the set of cookies of the customer's own sign-in to Google (google.com): Google has no single cookie that by itself carries the sign-in, and the provider needs the whole set. 2) On Claude's identity-verification page (https://portal.anthropic.com/verify) its window offers the store's service of completing that verification for the customer, with a button that opens the page for ordering that service on the store's website in a new tab. For Claude, when the store's identity-check window asks for it, the extension also passes with the session details of the user's own browser (a few claude.ai cookies that identify the browser — anthropic-device-id, activitySessionId, ajs_anonymous_id, routingHint, lastActiveOrg, sessionKeyLC, sessionKeyV3LC — and what the browser reports to sites: the operating system and its version, the processor architecture and bitness, the device model, the full browser version and the list of its brand names with versions), so that the store's requests to the user's account carry the same details as the user's own. Apart from the sign-in data of those five services, nothing is read from the content of any site, nothing is stored, and the extension sends nothing to any server: the session goes only to the user's own order page and only when the user clicks «Передать сессию» (Pass the session) or «Скопировать» (Copy), and that page is opened only when the user clicks «Пройти за меня» (Do it for me). The source code is open: https://github.com/astrum-solutions/astrum.shop.extension
```

### Обоснование доступа `activeTab`

```text
Used only when the user clicks the extension's toolbar icon. The popup reads the address (tab.url) of the tab it was opened on — and nothing else about that tab: not the title, not the page contents, and no other tabs — to find out whether it is Claude's identity-verification page (https://portal.anthropic.com/verify). If it is, the popup offers the store's service of completing that verification and a button that opens the page for ordering that service on the store's website in a new tab; for any other page the address is ignored. The address is not stored and is not sent anywhere. activeTab is used instead of a host permission for portal.anthropic.com, so the extension has no standing access to that site. activeTab is never used to inject scripts: the only chrome.scripting call is the one described below, and it targets the store's own tabs (astrum.shop, activate.astrum.shop) only.
```

### Обоснование доступа `cookies`

```text
1) To know whether the user is signed in to claude.ai, chatgpt.com, grok.com, higgsfield.ai or Google (google.com, for Gemini), so that the popup and the order page show the right state and the right button. 2) To read the session cookie of claude.ai (sessionKey), grok.com (sso) and higgsfield.ai (__client), and to assemble the Gemini session from the set of the user's own sign-in cookies for Google (google.com), at the moment the user clicks «Передать сессию» (Pass the session) or «Скопировать» (Copy); the Gemini session is never copied, only passed to the order page. 3) For Claude only, at the same click and only when the store's order page asks for it (the identity-check window), to read seven more claude.ai cookies that identify the user's own browser (anthropic-device-id, activitySessionId, ajs_anonymous_id, routingHint, lastActiveOrg, sessionKeyLC, sessionKeyV3LC) and pass them to the order page together with the session; they are never given to the popup or put on the clipboard, and are not stored. cookies.onChanged is used only to refresh the signed-in state when the user signs in or out. Cookies of any other site are not accessible to the extension.
```

### Обоснование доступа `scripting`

```text
Used only in runtime.onInstalled (install and update) to inject the extension's own bundled content script (protocol.js, content.js) into the store's own tabs (astrum.shop, activate.astrum.shop) that are already open, so that the order page the user came from starts working without a reload. No remote code is executed and no other sites are scripted.
```

### Обоснование доступа к сайтам (Host permissions)

```text
claude.ai, chatgpt.com, grok.com, higgsfield.ai and google.com are the five services whose subscriptions the store activates (Gemini lives on google.com). The extension requests the user's own account e-mail and plan name from the service — they are shown to the user in the popup (the e-mail only in masked form) so that the user can see which account's session they are passing — and, for ChatGPT, reads the session from the service's session endpoint when the user clicks. On google.com the extension reads only the set of the user's own sign-in cookies for Google (to assemble the Gemini session) and the user's profile page myaccount.google.com (to learn which e-mail is currently selected); your Gmail, Drive, Calendar and other Google services are not read. astrum.shop and activate.astrum.shop are the store's own sites (activate.astrum.shop is the page where a subscription bought from another shop as a key is activated): the content script runs only there, listens only on an order page (astrum.shop/order/<id>) or a key activation page (activate.astrum.shop/a/<id>), tells the popup which order is open and which service's session it is waiting for, and puts the session into the order form when the user clicks. The google.com host is requested as a wildcard (*.google.com), for both http:// and https:// addresses: Google's sign-in cookies for the account are spread across subdomains, and Chrome's cookies API filters by the extension's host permissions — and by the cookie's scheme: cookies without the Secure flag (SID, HSID, APISID) are handed to an extension only when it holds an http:// permission for the host, those with it only for https://. The extension itself sends requests only over https://. No other wildcard hosts and no other sites are requested.
```

### Удалённый код (Remote code)

«Нет, я не использую удалённый код» (No, I am not using remote code).

### Какие данные обрабатывает расширение (Data usage)

Отмечены три пункта:

- **Personally identifiable information** — адрес почты аккаунта (показывается в окне под маской);
- **Authentication information** — сессия сервиса (уходит в заказ по нажатию) и, только у Claude и по просьбе страницы заказа, сведения о браузере (cookie claude.ai с идентификаторами устройства и сеанса, система и её версия, архитектура и разрядность процессора, модель устройства, полная версия браузера и список его названий с версиями; уходят вместе с сессией, не хранятся);
- **Web history** — адрес вкладки, на которой нажали значок (читается в момент нажатия, чтобы узнать страницу проверки
  личности Claude; не сохраняется и не передаётся). Правила магазина относят к данным о посещениях и адреса, с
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
Without an order: click the extension icon. The popup lists Claude, ChatGPT, Grok, Higgsfield and Gemini and shows whether you are signed in to each of them in this browser (Gemini follows your Google sign-in on google.com). For a signed-in Claude, ChatGPT, Grok or Higgsfield, «Скопировать» (Copy) puts the session on the clipboard; Gemini has no copy button (its session goes only to the order page, never to the clipboard); for a service you are not signed in to, «Войти» (Sign in) opens its sign-in page.

On Claude's identity-verification page (version 1.2.0 and later): open https://portal.anthropic.com/verify in a tab and click the extension icon. The popup shows «Claude просит проверку личности» with the button «Пройти за меня» (Do it for me), which opens https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal in a new tab. The window appears only for that exact address (portal.anthropic.com, path /verify or /verify/…); on any other page the popup is the list above. The extension reads only the address of the tab you clicked on (the activeTab permission) and nothing happens until you press the button.

Key activation page (version 1.4.0 and later): activate.astrum.shop is the store's own page where a customer activates a subscription bought as a key from another shop. The content script runs there as well, but listens only on the page of a started activation, activate.astrum.shop/a/<id> (it opens only with a real key), and only in the top-level tab, never inside a frame on another site. There it behaves exactly like the order page: the session is passed only when the user clicks «Передать сессию» (Pass the session). On the key entry page (https://activate.astrum.shop) the extension takes no action.

With an order (a demo order, nothing is charged): <ссылка>. Sign in to claude.ai in the same browser, open the link and click «Передать сессию Claude» (Pass the Claude session). The session is placed into the order form and the tile shows the masked account e-mail. You do not need to press «Включить» (Activate).
```

---

## 5. Перед подачей новой версии

1. `PRIVACY.md` и этот файл соответствуют тому, что расширение делает сейчас.
2. Архив собран командой `node pack.mjs chrome --zip` (тесты зелёные), номер версии новый.
3. Снимки соответствуют тому, как расширение выглядит сейчас.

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
