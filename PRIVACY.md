# Расширение astrum.shop: какие данные оно видит

Последнее изменение: 25 декабря 2026 · [English version](#english-version)

**Коротко.** Расширение передаёт сессию Claude, ChatGPT, Grok, Higgsfield или Gemini в ваш заказ на [astrum.shop](https://astrum.shop) —
только по вашему нажатию. А если вы нажали его значок на странице проверки личности Claude, окно предлагает пройти её
за вас и по кнопке открывает страницу оформления этой услуги на сайте магазина. Если при включении Gemini нужно
подтвердить вход в Google, расширение по вашему нажатию открывает окно проверки Google и передаёт странице заказа адрес
возврата. Расширение ничего не хранит, своего сервера у него нет, сторонней рекламы и счётчиков в нём нет.

### 1. Зачем нужно расширение

1.1. Расширение astrum.shop для браузера передаёт сессию Claude, ChatGPT, Grok, Higgsfield или Gemini в ваш заказ на сайте astrum.shop — чтобы мы включили оплаченную подписку на вашем аккаунте. Если подписку вам продал другой магазин ключом, расширение передаёт сессию на страницу активации этого ключа на activate.astrum.shop — для неё это тот же заказ. Сессия — это уже выполненный вход в сервис. Пароль расширение не видит и не спрашивает.

1.2. Второе, что делает расширение: если вы нажали его значок на странице проверки личности Claude (https://portal.anthropic.com/verify), окно предлагает пройти эту проверку за вас — это услуга магазина astrum.shop — и по кнопке «Пройти за меня» открывает в новой вкладке страницу оформления этой услуги на сайте магазина. Других назначений у расширения нет. В нём нет сторонней рекламы, счётчиков посещений и стороннего кода; код из сети оно не загружает. Код расширения открыт и лежит в этом репозитории.

1.3. Третье, что делает расширение: если при включении Gemini сервис просит подтвердить вход в ваш аккаунт Google, страница заказа показывает кнопку, а расширение по вашему нажатию на неё открывает отдельное окно с проверкой входа Google и передаёт странице заказа адрес, на который Google вернул вас после проверки. В этом окне вы сами проходите проверку на странице Google — расширение ничего за вас не вводит и не нажимает.

### 2. Что расширение видит

2.1. Расширение работает только на сайтах claude.ai, chatgpt.com, grok.com, higgsfield.ai, google.com (для Gemini — вход в сервис живёт на google.com), astrum.shop и activate.astrum.shop (страница активации по ключу); единственное исключение — адрес вкладки, на которой вы нажали значок (п. 2.5). На сайтах сервисов оно видит только то, что относится к вашему входу:

- вошли ли вы в сервис в этом браузере;
- адрес электронной почты и тариф аккаунта — чтобы вы видели, сессию какого аккаунта передаёте. Почту расширение показывает и помнит только в скрытом виде, например alex•••@gmail.com;
- для Gemini, если вы вошли в несколько аккаунтов Google и открыли в заказе выбор аккаунта, — адреса электронной почты этих аккаунтов (не больше шести): расширение открывает страницу Gemini каждого из них по одному запросу, только чтобы узнать адрес. Странице заказа уходят лишь скрытые адреса, как alex•••@gmail.com, и только на время выбора; полные адреса, имена и содержимое страниц — нет, и ничего не сохраняется. Выбранный аккаунт расширение перед передачей само проверяет по настоящему адресу;
- саму сессию сервиса — когда вы нажали «Передать сессию» или «Скопировать». Для Gemini сессия — это набор файлов cookie вашего входа в Google: одного такого файла, которым бы передавался вход, у Google нет, и для включения подписки нужен весь набор. Для Claude при нажатии «Скопировать» сессия копируется в виде команды cURL к claude.ai с набором служебных cookie вашего входа и заголовками браузера — одного значения sessionKey при ручной вставке недостаточно, потому что claude.ai проверяет привязку сессии к сопутствующим cookie;
- в тот же момент, что и сессия, и только если страница заказа об этом попросила, — сведения о вашем браузере (для Claude, ChatGPT, Grok и Higgsfield; для Gemini — нет): операционную систему (Windows или macOS) и языки браузера в том порядке, в каком браузер сообщает их сайтам; номер устройства, который сервис сам ставит вашему браузеру (у ChatGPT — cookie oai-did, у Grok — cookie grok_device_id; у Higgsfield такого номера нет). Для Claude к ним добавляются сведения о вашем браузере и входе на claude.ai — служебные cookie входа и привязки сессии claude.ai (включая __Host-sessionBinding, __Host-sessionBindingGrace, __Host-Http-ant_*, а также идентификаторы устройства, сеанса и аналитики anthropic-device-id, activitySessionId, ajs_anonymous_id, подсказку маршрутизации и последнюю организацию routingHint, lastActiveOrg, отметки времени входа sessionKeyLC, sessionKeyV3LC; сторонние маркетинговые cookie вроде _ga, _fbp, intercom-* и настройки боковой панели отбрасываются), а также то, что браузер сам сообщает сайтам по просьбе claude.ai: операционную систему и её версию, архитектуру и разрядность процессора, модель устройства (у компьютеров обычно пустая), полную версию браузера и список его названий с версиями. Это не пароль и не содержимое аккаунта.

2.2. Чтобы узнать, вошли ли вы, а также почту и тариф, расширение обращается к самому сервису от вашего имени — так же, как это делает страница сервиса в вашем браузере. Это происходит, когда вы открываете окно расширения или страницу заказа, который ждёт сессию. Сама сессия при этом не сохраняется и никуда не передаётся — до вашего нажатия.

2.3. На странице заказа astrum.shop (и на странице активации по ключу activate.astrum.shop) расширение узнаёт, сессию какого сервиса ждёт заказ, а также номер и название заказа — чтобы показать их в своём окне.

2.4. Другие сайты и историю браузера расширение не видит — кроме адреса вкладки, на которой вы нажали значок (п. 2.5), и адресов окна подтверждения входа Google (п. 2.6). Пароли, платёжные данные, переписку и содержимое ваших аккаунтов оно не читает. Переписку в Gmail, файлы Google Drive, календарь и остальные сервисы Google — тоже не читает: со страниц google.com оно смотрит только набор ваших cookie входа в Google (чтобы собрать сессию Gemini) и страницу самого Gemini gemini.google.com (чтобы узнать, какая почта сейчас выбрана, а когда вы открыли выбор аккаунта — какие аккаунты вошли); если на ней адреса нет или она не открылась — страницу вашего профиля myaccount.google.com.

2.5. Когда вы нажимаете значок расширения, браузер даёт ему временный доступ к вкладке, на которой вы нажали (право «Активная вкладка», activeTab; при установке оно предупреждения не вызывает). Расширение читает у этой вкладки только адрес — чтобы узнать, не страница ли это проверки личности Claude (portal.anthropic.com/verify). Название и содержимое страницы оно не читает и не меняет, других вкладок не просматривает; если это другая страница, адрес просто игнорируется. Браузер отзывает этот доступ, когда вы уходите на другой сайт или закрываете вкладку.

2.6. Пока открыто окно подтверждения входа Google (п. 1.3), расширение следит за одним: на какой адрес приложения Google вернул вас после проверки (он начинается с com.google.sso. и содержит одноразовый код входа). Для этого оно видит адреса, на которые идут переходы в этом окне, и адреса перенаправлений в ответах страниц google.com (право «Наблюдение за сетью», webRequest: в нём расширение только наблюдает за ответами), на время проверки включает временное сессионное правило заголовков только для вкладки этого окна (право declarativeNetRequestWithHostAccess: для встроенной страницы проверки safarivc выставляется мобильный заголовок User-Agent iOS и убираются заголовки настольного Chrome, иначе на Windows и Linux Google отвечает этой странице ошибкой 400; при закрытии окна правило сразу снимается), а к страницам google.com подключает маленький скрипт, который сообщает только адреса приложения, на которые страница собирается перейти. Содержимое страниц, cookie и то, что вы вводите, расширение не читает. Окно открывается только на адрес проверки входа Google (accounts.google.com/embedded/setup/…) и только по вашему нажатию на кнопку на странице заказа; вкладки, которые вы открыли сами, расширение в этом не затрагивает.

### 3. Когда и куда уходит сессия

3.1. Только по вашему нажатию. «Передать сессию» кладёт сессию в форму вашего заказа на странице astrum.shop или activate.astrum.shop. «Скопировать» кладёт её в буфер обмена вашего компьютера (для Claude — в виде команды cURL к claude.ai со служебными cookie входа и заголовками браузера, готовой для ручной вставки в заказ); у Gemini «Скопировать» нет — её сессию расширение передаёт только в заказ. Без нажатия сессия никуда не уходит.

3.2. В заказ уходит сессия только того сервиса, которого этот заказ ждёт, и только на страницу этого заказа. Вместе с ней странице сообщается почта аккаунта в скрытом виде — чтобы вы видели, чей аккаунт указали. Для Claude, ChatGPT, Grok и Higgsfield, если страница об этом попросила, — и сведения о браузере из п. 2.1, тем же нажатием и в ту же страницу. Окну расширения отдельный пакет сведений о браузере не отдаётся никогда (у ChatGPT, Grok и Higgsfield в буфер обмена идёт только сама сессия, а у Claude при нажатии «Скопировать» сопутствующие cookie входа claude.ai и заголовки браузера входят в копируемую команду cURL).

3.3. Сайт не может сам запросить сессию у расширения: оно отвечает только на нажатие человека.

3.4. Другим сайтам, сервисам и людям расширение ничего не отправляет. Своего сервера у расширения нет.

3.5. Кнопка «Пройти за меня» открывает в новой вкладке страницу оформления услуги на сайте магазина (https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal) — обычную ссылку, как если бы вы открыли её сами. Адрес вашей вкладки и любые другие данные в неё не добавляются. Без вашего нажатия на кнопку ничего не открывается.

3.6. Адрес возврата Google (п. 2.6) уходит только странице заказа, на которой вы нажали кнопку, и только если он совпадает с заданием этого заказа; окно проверки при этом закрывается. Страница передаёт его магазину, чтобы сервис включения подтвердил вход, — как и сессию (п. 5.1). Другим сайтам, сервисам и людям расширение его не отправляет.

### 4. Что расширение хранит

4.1. Сессию и сведения о браузере (п. 2.1) расширение не хранит: читает их в момент нажатия и сразу отдаёт.

4.2. Не дольше минуты в памяти браузера остаются: вошли ли вы в сервис, почта в скрытом виде и название тарифа — чтобы окно расширения открывалось сразу. На диск расширение ничего не записывает и журналов не ведёт.

4.3. Адрес вкладки не сохраняется: окно держит его в памяти, пока открыто, и забывает при закрытии. На диск, в журналы и в сеть он не попадает.

4.4. Адрес возврата Google и адреса окна проверки (п. 2.6) расширение держит в памяти, пока окно проверки открыто — не дольше пятнадцати минут, — и забывает, когда окно закрылось. На диск они не записываются; в журнал расширения для разработчика попадают только адреса без запроса и без кода (схема, сайт и путь).

### 5. Что происходит с сессией в заказе

5.1. Сессия попадает в магазин, когда вы нажимаете «Включить» на странице заказа. Она используется только чтобы включить оплаченную подписку на вашем аккаунте: хранится в зашифрованном виде, передаётся техническому исполнителю активации в объёме, необходимом для её проведения, и автоматически удаляется после завершения или отмены активации, а если активация не завершена — через 30 дней без действий по ней. Сведения о браузере (п. 2.1) хранятся рядом с сессией в таком же зашифрованном виде и удаляются вместе с ней; магазин использует их только в запросах к вашему аккаунту при выполнении услуги — чтобы эти запросы шли с теми же сведениями о браузере, что и ваши. Для Claude служебные cookie входа из п. 2.1 — часть сессии: без них claude.ai её не принимает, поэтому, если иначе подписку не включить или не восстановить, исполнитель получает их вместе с сессией — на тех же условиях.

5.2. Для рекламы, аналитики, оценки платёжеспособности и любых других целей эти данные не используются. Мы их не продаём и не передаём никому, кроме случая из пункта 5.1.

5.3. Подробнее о данных для активации — пункт 2.8 Политики конфиденциальности магазина: https://astrum.shop/privacy.

### 6. Доступы расширения

6.1. Расширение просит у браузера только то, без чего не может работать:

- «Файлы cookie» (cookies) — узнать, вошли ли вы в сервис, и прочитать сессию Claude, Grok, Higgsfield и Gemini (для Gemini это набор cookie вашего входа в Google), а также cookie со сведениями о браузере (п. 2.1): у Claude — cookie claude.ai, у ChatGPT — oai-did, у Grok — grok_device_id;
- доступ к сайтам claude.ai, chatgpt.com, grok.com, higgsfield.ai и google.com — узнать почту и тариф аккаунта, прочитать сессию ChatGPT и собрать сессию Gemini (с google.com — только набор ваших cookie входа в Google, страницу Gemini gemini.google.com и, как запасную, страницу вашего профиля myaccount.google.com — за выбранной почтой). Для google.com доступ запрошен и по http://, и по https://: часть cookie входа Google (SID, HSID, APISID) не помечена как защищённая, а браузер отдаёт такие cookie расширению только при доступе по http://. Сами запросы расширение отправляет только по https://;
- доступ к сайтам astrum.shop и activate.astrum.shop и «Скрипты» (scripting) — связать расширение со страницей вашего заказа или активации по ключу, в том числе во вкладке, которая уже была открыта при установке, а также на время проверки входа Google подключить к страницам google.com скрипт из п. 2.6;
- «Наблюдение за сетью» (webRequest) — заметить в окне проверки входа Google ответ-перенаправление на адрес приложения (п. 2.6). В этом праве — только наблюдение: расширение ничего из ответов не сохраняет, а браузер не показывает при установке отдельного предупреждения;
- «Правила сетевых заголовков» (declarativeNetRequestWithHostAccess) — только пока открыто окно проверки входа Google и только для его вкладки выставить мобильный заголовок User-Agent iOS и убрать заголовки настольного Chrome, чтобы встроенная страница проверки Google (safarivc) открывалась на Windows и Linux без ошибки 400 (п. 2.6). При закрытии окна правило снимается, чужие вкладки не затрагиваются, отдельного предупреждения при установке у права нет;
- «Активная вкладка» (activeTab) — узнать адрес вкладки, на которой вы нажали значок расширения, и показать окно для страницы проверки личности Claude. Браузер выдаёт этот доступ только по вашему нажатию и только на эту вкладку; расширение не читает и не меняет содержимое страниц.

### 7. Как отозвать доступ

7.1. Отключите или удалите расширение в настройках браузера — после этого оно ничего не видит.

7.2. Чтобы переданная раньше сессия перестала действовать, выйдите из аккаунта сервиса и войдите снова.

### 8. Правила магазина расширений

8.1. Использование данных, полученных расширением, соответствует правилам Интернет-магазина Chrome об обращении с данными пользователей (Chrome Web Store User Data Policy), включая требования об ограниченном использовании (Limited Use).

### 9. Вопросы

9.1. Напишите нам в чат на сайте astrum.shop, в Telegram-бот магазина или в Issues этого репозитория.

---

## English version

**In short.** The extension passes your Claude, ChatGPT, Grok, Higgsfield or Gemini session into your order on
[astrum.shop](https://astrum.shop) — only when you click. And if you click its icon on Claude's identity-verification
page, its window offers to complete that verification for you and, on a button press, opens the page for ordering that
service on the store's website. If activating Gemini needs a Google sign-in confirmation, the extension — on your click —
opens Google's verification window and gives the order page the return address. The extension stores nothing, has no server of its own, and contains no third-party ads
or analytics.

### 1. What the extension is for

1.1. The astrum.shop browser extension passes your Claude, ChatGPT, Grok, Higgsfield or Gemini session into your order on astrum.shop, so that we can activate the subscription you paid for on your own account. If another shop sold you the subscription as a key, the extension passes the session to the activation page of that key on activate.astrum.shop — for the extension it is the same kind of order. A session is a sign-in you have already completed. The extension never sees or asks for your password.

1.2. The extension does one more thing: if you click its icon on Claude's identity-verification page (https://portal.anthropic.com/verify), its window offers to complete that verification for you — a service of the astrum.shop store — and, when you press «Пройти за меня» (Do it for me), opens the page for ordering that service on the store's website in a new tab. The extension has no other purpose. It contains no third-party ads, no analytics and no third-party code, and it does not load code from the network. Its source code is open and lives in this repository.

1.3. The extension does a third thing: if, while activating Gemini, the service asks you to confirm your sign-in to your Google account, the order page shows a button, and when you click it the extension opens a separate window with Google's sign-in verification and gives the order page the address Google sent you back to after the check. You complete the check yourself on Google's page — the extension types and clicks nothing for you.

### 2. What the extension reads

2.1. The extension works only on claude.ai, chatgpt.com, grok.com, higgsfield.ai, google.com (for Gemini — the sign-in to the service lives on google.com), astrum.shop and activate.astrum.shop (the page for activating a key); the only exception is the address of the tab on which you clicked its icon (clause 2.5). On the service sites it reads only what relates to your sign-in:

- whether you are signed in to the service in this browser;
- the e-mail address and plan of the account — so that you can see which account's session you are about to pass. The e-mail is shown and kept only in masked form, for example alex•••@gmail.com;
- for Gemini, if you are signed in to several Google accounts and open the account choice in your order, the e-mail addresses of those accounts (at most six): the extension opens the Gemini page of each of them with one request, only to learn the address. The order page receives only masked addresses such as alex•••@gmail.com, and only while you choose; full addresses, names and page contents are not passed, and nothing is stored. Before passing the session the extension itself checks the chosen account against its real address;
- the session itself — when you click «Передать сессию» (Pass the session) or «Скопировать» (Copy). For Gemini the session is the set of cookies of your sign-in to Google: Google has no single cookie that by itself carries the sign-in, and activating the subscription needs the whole set. For Claude, clicking «Скопировать» copies the session as a cURL command to claude.ai carrying your claude.ai sign-in and session-binding cookies and browser headers, because claude.ai binds a session to accompanying cookies and a bare sessionKey alone is not enough when pasted manually;
- at the same moment as the session and only if the order page asks for it, details of your browser (for Claude, ChatGPT, Grok and Higgsfield; not for Gemini): the operating system (Windows or macOS) and the browser languages in the order the browser reports them to websites; the device number the service itself gives your browser (for ChatGPT — the oai-did cookie, for Grok — the grok_device_id cookie; Higgsfield has no such number). For Claude they also include details of your browser and sign-in on claude.ai — first-party sign-in and session-binding cookies of claude.ai (including __Host-sessionBinding, __Host-sessionBindingGrace, __Host-Http-ant_*, as well as device, session and analytics identifiers anthropic-device-id, activitySessionId, ajs_anonymous_id, routingHint, lastActiveOrg, sign-in timestamps sessionKeyLC, sessionKeyV3LC; third-party marketing cookies such as _ga, _fbp, intercom-* and sidebar UI flags are excluded), and what the browser itself reports to websites when claude.ai asks for it: the operating system and its version, the processor architecture and bitness, the device model (usually empty on computers), the full browser version and the list of its brand names with versions. It is not a password and not the contents of the account.

2.2. To learn whether you are signed in, and your e-mail and plan, the extension sends requests to the service itself on your behalf — the same way the service's own page does in your browser. This happens when you open the extension window or the page of an order that is waiting for a session. The session is not saved and is not passed anywhere until you click.

2.3. On the astrum.shop order page (and on the key activation page on activate.astrum.shop) the extension learns which service's session the order is waiting for, and the order's number and title — to show them in its window.

2.4. The extension has no access to other websites or to your browsing history — except the address of the tab on which you clicked its icon (clause 2.5) and the addresses in the Google sign-in confirmation window (clause 2.6). It does not read passwords, payment details, conversations or the contents of your accounts. Your Gmail, Google Drive, Calendar and other Google services are not read either: from google.com pages it only reads the set of your sign-in cookies for Google (to assemble the Gemini session) and the Gemini page gemini.google.com (to learn which e-mail is currently selected, and, when you open the account choice, which accounts are signed in); if that page does not show an address or does not open, your profile page myaccount.google.com instead.

2.5. When you click the extension's icon, the browser gives it temporary access to the tab you clicked on (the «activeTab» permission; it shows no warning at install time). From that tab the extension reads only the address — to find out whether it is Claude's identity-verification page (portal.anthropic.com/verify). It does not read or change the page's title or contents and does not look at other tabs; if it is another page, the address is simply ignored. The browser revokes this access when you navigate to another site or close the tab.

2.6. While the Google sign-in confirmation window (clause 1.3) is open, the extension watches for one thing: the app address Google sends you back to after the check (it starts with com.google.sso. and carries a one-time sign-in code). To do that it sees the addresses navigated to in that window and the redirect addresses in the responses of google.com pages (the «Observe network» permission, webRequest: observation only), installs one temporary session header rule scoped solely to that window's tab (the declarativeNetRequestWithHostAccess permission: sets an iOS Safari User-Agent and strips desktop Chrome Client-Hints and account-consistency headers so Google's embedded safarivc page opens on Windows and Linux without error 400, and removes the rule as soon as the window closes), and for the duration of the check attaches a small script to google.com pages that reports only the app addresses the page is about to navigate to. Cookies, page contents and what you type in that window are never read. The window opens only on Google's sign-in verification address (accounts.google.com/embedded/setup/…) and only when you click the button on the order page; tabs you opened yourself are not touched.

### 3. When and where the session goes

3.1. Only when you click. «Передать сессию» puts the session into the form of your order on the astrum.shop or activate.astrum.shop page. «Скопировать» puts it on your computer's clipboard (for Claude — as a cURL command to claude.ai with its sign-in cookies and browser headers, ready for manual paste into an order); Gemini has no «Скопировать» — its session is passed only to the order. Without a click the session goes nowhere.

3.2. Only the session of the service your order is waiting for is passed, and only to the page of that order. Together with it the page receives the account e-mail in masked form — so that you can see whose account you provided. For Claude, ChatGPT, Grok and Higgsfield, if the page asks for it, it also receives the browser details from clause 2.1, with the same click and into the same page. The separate browser-details object is never given to the extension window (for ChatGPT, Grok and Higgsfield the clipboard gets only the session itself, while for Claude «Скопировать» includes claude.ai's sign-in cookies and browser headers inside the copied cURL command).

3.3. The website cannot request the session from the extension: the extension responds only to a click made by a person.

3.4. The extension sends nothing to any other website, service or person. The extension has no server of its own.

3.5. The «Пройти за меня» (Do it for me) button opens the page for ordering that service on the store's website (https://astrum.shop/checkout?product=claude-identity-check&kyc_mode=portal) in a new tab — a plain link, just as if you opened it yourself. The address of your tab and any other data are not added to it. Nothing is opened until you press the button.

3.6. The Google return address (clause 2.6) goes only to the order page on which you clicked the button, and only if it matches that order's task; the verification window is closed afterwards. The page passes it on to the store so that the activation service can confirm the sign-in — as with the session (clause 5.1). The extension sends it to no other website, service or person.

### 4. What the extension stores

4.1. The extension does not store the session or the browser details (clause 2.1): it reads them at the moment you click and hands them over immediately.

4.2. For no longer than one minute the browser's memory holds: whether you are signed in, the masked e-mail and the plan name — so that the extension window opens instantly. The extension writes nothing to disk and keeps no logs.

4.3. The tab address is not stored: the window keeps it in memory while it is open and forgets it when it closes. It reaches no disk, no logs and no network.

4.4. The Google return address and the verification window's addresses (clause 2.6) are kept in memory while the verification window is open — for at most fifteen minutes — and forgotten when it closes. They are not written to disk; the extension's developer log gets only addresses without the query and without the code (scheme, site and path).

### 5. What happens to the session in the order

5.1. The session reaches the shop when you click «Включить» (Activate) on the order page. It is used only to activate the subscription you paid for on your account: it is stored encrypted, passed to the technical provider that performs the activation to the extent necessary for it, and deleted automatically once the activation is completed or cancelled — or after 30 days without activity if it was never completed. The browser details (clause 2.1) are stored next to the session, encrypted the same way, and deleted with it; the store uses them only in its requests to your account, made while it performs the service, so that those requests carry the same browser details as your own. For Claude, the sign-in service cookies from clause 2.1 are part of the session: claude.ai does not accept it without them, so when the subscription cannot be activated or restored otherwise, the technical provider receives them together with the session, on the same terms.

5.2. This data is not used for advertising, analytics, creditworthiness assessment or any other purpose. We do not sell it and do not transfer it to anyone except as described in clause 5.1.

5.3. More about activation data: clause 2.8 of the store's Privacy Policy, https://astrum.shop/privacy.

### 6. Permissions

6.1. The extension asks the browser only for what it cannot work without:

- cookies — to learn whether you are signed in and to read the Claude, Grok, Higgsfield and Gemini session (for Gemini this is the set of cookies of your sign-in to Google), and the cookies with the browser details (clause 2.1): for Claude — the claude.ai cookies, for ChatGPT — oai-did, for Grok — grok_device_id;
- access to claude.ai, chatgpt.com, grok.com, higgsfield.ai and google.com — to learn the account e-mail and plan, read the ChatGPT session and assemble the Gemini session (on google.com — only the set of your sign-in cookies for Google, the Gemini page gemini.google.com and, as a fallback, your profile page myaccount.google.com — for the selected e-mail). Access to google.com is requested for both http:// and https:// addresses: some of Google's sign-in cookies (SID, HSID, APISID) are not marked Secure, and the browser hands such cookies to an extension only when it holds an http:// permission for that host. The extension itself sends requests only over https://;
- access to astrum.shop and activate.astrum.shop and scripting — to connect the extension to your order page or key activation page, including a tab that was already open when the extension was installed, and, for the duration of a Google sign-in check, to attach the script from clause 2.6 to google.com pages;
- webRequest («Observe network») — to notice, in the Google sign-in confirmation window, the redirect response to the app address (clause 2.6). Observation only: nothing from the responses is stored, and the browser shows no separate install warning for this permission;
- declarativeNetRequestWithHostAccess — only while the Google sign-in confirmation window is open and only for that window's tab, to set an iOS Safari User-Agent and strip desktop Chrome headers so Google's embedded safarivc verification page opens on Windows and Linux without error 400 (clause 2.6); the rule is removed when the window closes, other tabs are never touched, and no separate install warning is shown;
- activeTab — to learn the address of the tab on which you clicked the extension's icon and to show the window for Claude's identity-verification page. The browser grants this access only when you click and only for that tab; the extension does not read or change the contents of pages.

### 7. How to revoke access

7.1. Disable or remove the extension in your browser settings — after that it reads nothing.

7.2. To invalidate a session you passed earlier, sign out of the service account and sign in again.

### 8. Extension store rules

8.1. The use of information received by the extension adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

### 9. Questions

9.1. Write to us in the chat on astrum.shop, in the shop's Telegram bot, or in this repository's Issues.
