# Публикация

Игра: **https://woody07102003-spec.github.io/catch-me/** (после первого деплоя)

## Как устроено

| Что | Где |
|---|---|
| Репозиторий | `woody07102003-spec/catch-me` (публичный) |
| Хостинг | GitHub Pages, HTTPS принудительно |
| Сборка | GitHub Actions: `.github/workflows/pages.yml` (пакует репозиторий как есть) |
| Обновление | `git push` в `main` → Actions пересобирает и выкладывает |

Все пути относительные (`./`, `assets/…`) — проект живёт в подпапке `/catch-me/`.

## Как открыть на iPhone

1. Safari → `https://woody07102003-spec.github.io/catch-me/`
2. «Поделиться» → «На экран „Домой“» — иконка появится на домашнем экране,
   игра откроется без адресной строки (манифест: standalone, portrait, ``apple-touch-icon`` 180).

Встроенный браузер Telegram тоже откроет, но пункт «На экран „Домой“» есть только в Safari.

## Кеш и sw.js

`sw.js` — сеть в приоритете, запросы с `cache: 'reload'` (обходят 10-минутный HTTP-кеш
GitHub Pages), старая версия кеша удаляется на activate. При каждом заметном деплое поднимать
`VERSION` в `sw.js` (`catch-me-v1` → `v2` …). Если на телефоне осталась старая версия —
Safari → Настройки → Safari → Дополнения → Данные сайтов → удалить `*.github.io`, либо
переустановить иконку с домашнего экрана.

## Грабли

- Pages на новом репозитории включается `POST repos/<o>/<r>/pages -f build_type=workflow`
  (`PUT` отвечает 404, пока сайта нет); `--jq .status` → building → built за 20–60 с.
- `Found 0 artifact(s)` при живом артефакте — сбой GitHub: `gh run rerun <id>` целиком.
- «Живой» 200 ещё не значит «новая версия»: проверять символ в выложенном файле
  (`curl -s .../field.js | grep -c 'caughtAtNow'`).
- После деплоя на iPhone: Safari может показать старый бандл до 10 минут из-за max-age=600;
  `sw.js` с `cache:'reload'` снимает это начиная со второго запуска PWA.

## Проверено после деплоя (2026-12-20)

- `gh run watch 50641948652` → success;
- live URL + `index.html`, `field.html`, `lanes.html`, все `*.js`, `sw.js`, манифест,
  `assets/style.css`, `assets/icon-180.png` → **200**;
- в живом `field.js` есть `caughtAtNow` (5 вхождений), в `lanes_core.js` — `FLOWER_GAP` (3);
- в живом `index.html` — заголовок «Не догонишь!».
- После добавления фото друга (коммит «фото»): `assets/friend-photo.png` на Pages → 200,
  в живых `field.html`/`lanes.html` `__FRIEND_PHOTO = true`, `sw.js` VERSION `catch-me-v2`;
  локально Playwright: `spriteReady: true`, размер 209×512, экраны поимки с фото проверены скриншотом.
- Локально до деплоя: node-тесты 13 + 18 PASS; puppeteer-прогон (playwright-cli) на 390×844 —
  джойстик двигает девушку, свайп меняет полосу, поимка → тап → новый раунд, синтетический
  `resize` не гасит канвас, `__errbar` не появился, консоль 0 ошибок.
