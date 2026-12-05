# MEDIATOK

Каталог эдитов по манге, аниме, визуальным новеллам, кино и играм. Нашёл монтаж по «Берсерку» — открой фандом, посмотри другие версии и сохрани понравившиеся в коллекцию.

[Открыть MEDIATOK](https://mediatok.svyatye.workers.dev/) · [Все фандомы](https://mediatok.svyatye.workers.dev/worlds) · [Новеллы «Святые Рабы»](https://svyatye-raby.svyatye.workers.dev/)

В подборке 6 086 эдитов из TikTok, Instagram Reels и YouTube. Каталог можно фильтровать по фандому и площадке. У каждого эдита есть ссылка на оригинал. Если TikTok или Reels не отдаёт миниатюру, карточка пробует взять кадр из самого ролика. Если видеопоток недоступен, появляется подписанная обложка фандома или категории.

В полноэкранной ленте справа находятся лайк, комментарии и закладка. В обсуждении TikTok видны публичные текстовые комментарии с именами авторов. Пометка «Из архива TikTok» обозначает сохранённую подборку. Ссылка под ней ведёт к оригиналу с актуальной веткой. Собственные заметки, лайки и закладки хранятся на устройстве.

## Новый плеер

Для TikTok и Reels при открытии одного активного ролика приложение запрашивает `GET /api/media/{provider}/{id}`. Сервер читает только фиксированный публичный адрес этой публикации без авторизации, cookies и приватных API. Парсер проверяет точный ID, формат, разрешённый CDN, автора и срок действия. Временные адреса не записываются в каталог, localStorage или service worker. Серверный кэш ограничен 256 записями и максимум двумя минутами.

Если исходный поток доступен браузеру, он воспроизводится в HTML video с панелью Mediatok: пауза, звук, перемотка, скорость, полный экран, история и автопереход по реальным событиям видео. Кадр помещается целиком без обрезки краёв; панели и логотипы встроенного плеера не загружаются. Надписи, уже нарисованные внутри самого видео, этот способ не редактирует. Автор и ссылка на оригинал остаются под роликом.

Если адрес получить не удалось, файл отказал в загрузке либо завис, адаптер один раз включает официальный плеер. Это не бесконечный повтор. TikTok запускается нажатием на центральную кнопку Play; после настоящего onPlayerReady доступны кнопки Mediatok: пауза, звук, перемотка, время и полный экран. Официальная нижняя панель отключена документированными параметрами. Верхняя служебная полоса и правая колонка лайков, комментариев, репостов и счётчиков скрыты кадрированием iframe: сверху 72 CSS-пикселя, справа 4% ширины окна плюс 48 CSS-пикселей. Это подрезает верх и правый край самого кадра. Обрезка сохраняется при autohide исходных панелей и в полном экране оболочки Mediatok. Прямые видео, Instagram и YouTube это правило не затрагивает. Во время подтверждённой API-паузы рекомендации TikTok закрывает собственный экран паузы с постером и кнопкой продолжения. Надписи внутри самого видео не стираются. Instagram в резерве сохраняет интерфейс площадки. Доступность и сроки адресов определяются исходной площадкой. У TikTok стандартный проверочный GET прямого адреса возвращал 403; возможность собственного воспроизведения нельзя объявлять универсальной. Один публичный Instagram MP4 подтвердился ответом 206 и валидным заголовком файла. Production подтвердил канонический CDN scontent.cdninstagram.com наряду с региональными scontent-*.cdninstagram.com; разрешены только эти формы. Это не проверка всего каталога.

| Режим | Управление Mediatok |
| --- | --- |
| Прямой TikTok/Reels, локальное видео | Пауза, звук, время, перемотка, скорость, полный экран |
| YouTube | Собственная панель через официальный API |
| Резерв TikTok | После первого Play — пауза, звук, время, перемотка и полный экран Mediatok через официальный API; история и автопереход по реальным событиям |
| Резерв Instagram | Кнопки внутри официального виджета |

TikTok может сообщить onPlayerReady только после реального нажатия Play. Этот поздний ответ включает управление Mediatok без перезагрузки iframe и сброса позиции. До подтверждения API центральная кнопка исходного плеера остаётся доступной. При первом подтверждении готовности один раз применяется текущая настройка звука Mediatok, затем индикатор сверяется с реальными onMute/onVolumeChange. Таймер и просмотренное не имитируются. При смене ролика запрос и старый плеер отменяются; устаревший ответ не может подменить следующее видео. Скрытая вкладка и модальные окна останавливают проигрывание. Локальные загрузки сохраняются в IndexedDB, а профиль, лайки, история, коллекции и настройки — в прежнем localStorage этого браузера. Смена архитектуры не переносит и не удаляет личные данные.

## Источники TikTok и атрибуция

Предыдущее расширение добавило 16 957 TikTok:16 793 из [DataSocial](https://huggingface.co/datasets/datasocial/tiktok-5.6B-videos), revision `a466d03349b4afa490ac8906c8b5d17f6006abc0`, и 164 из [EinzzCookie](https://huggingface.co/datasets/EinzzCookie/tiktok-videos-users-info), revision `68899264e287bef0fffe389e683fdb1043b2a03f`. DataSocial объявляет [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); подборка личная и некоммерческая. EinzzCookie объявляет MIT. Происхождение, лицензии, хэши и фрагменты исходных строк сохранены, воспроизведение импорта описано в `scripts/ingestion/REPRODUCING.md`.

Архивные записи имеют `metadataVerified:false`, `playbackVerified:false`: соответствие исторической строке не подтверждает сегодняшнюю доступность видео. DataSocial не сообщает автора: `channel` и `channelUrl` остаются `null`, имя не выдумывается. Адрес `@_/video/ID` — ссылка по идентификатору. Если публичный серверный ответ сообщает настоящего автора, плеер показывает его при текущем просмотре, не переписывая историческое свидетельство в каталоге.

Полные записи находятся в 19 чанках `public/sources/videos-*.json`, каждый до 1000 записей и 5 МиБ. Манифест хранит SHA256, размер и число записей. Чанки не загружаются в ленте. Рабочий каталог: 14,430,528 байт; локально рассчитанный gzip: 2,041,400 байт. Видеофайлы не копируются на сервер Mediatok.

## Интерфейс и производительность

Компактный блок просмотра объединяет видео, действия, переключение и соседнюю очередь. Есть фильтры площадки, фандома, длительности, категории и поиска, четыре подборки настроения, кинорежим, сохранения, подписки на авторов, личные комментарии, свои видео до 80 МБ, галерея и моды. Каталог выводит по 24 карточки. Имена и отсутствующие сведения не заменяются фиктивными цифрами. Для старых архивных роликов без настоящего превью показывается помеченная обложка фандома.

Общая и личная медиатеки объединяются по площадке и ID. Лайки, история и коллекции переносятся на каноническую запись без удаления старых неизвестных ID. Профиль сохраняется в этом браузере; общей серверной базы пользователей и публичной загрузки личных файлов нет.

## Файлы и проверки

- `public/index.html`, `public/*.css`, `public/app.js` — существующий интерфейс и маршруты по hash.
- `public/media-player.js` — нативное воспроизведение, платформенные адаптеры и одноразовый резерв.
- `public/providers.js`, `public/media-library.js` — проверка ссылок, идентичность и личные данные.
- `lib/public-media-resolver.mjs` — ограниченное чтение публичного HTML и строгие парсеры.
- `lib/media-api.mjs`, `worker/index.ts` — серверная точка, короткий кэш, ограничение параллельных запросов и оболочка сайта.
- `public/catalog.json`, `public/sources.json`, `public/sources/` — каталог и происхождение.
- `scripts/merge-catalog.py` — проверяемый импорт с дедупликацией и сохранением атрибуции.
- `tests/` — парсеры, допустимые адреса, сроки, отмена, лимиты, реальная готовность native-адаптера и одноразовый переход к резерву.
- `docs/history-through-v7.md` — прежние изменения и результаты старых проверок.

```bash
node --test tests/public-media-resolver.test.mjs tests/media-api.test.mjs tests/frontend-player.test.mjs
node node_modules/typescript/bin/tsc --noEmit
```

Импорт заранее проверенных записей:

```bash
python scripts/merge-catalog.py --incoming /absolute/path/videos.json --thumbs instagram=/absolute/path/thumbs --write
```

## Сборка и публикация

Требуется Node 22.13+ и зафиксированные зависимости `package-lock.json`. Используйте установщик и сборщик из навыка Sites; поддерживаемый managed-preview запускается через `sites-preview start /workspace/sites/kent-wave`. Не останавливайте предпросмотр другого проекта. `npm run build` создаёт `dist/server/wrangler.json`, Worker и `dist/client/`; сгенерированный `dist` не хранится как исходный код. `.openai/hosting.json` привязан к существующему сайту, аудитория не меняется.

Service worker `mediatok-shell-v8.3.1` кэширует только перечисленные статические файлы оболочки. API, range-запросы и медиапотоки в его кэш не попадают. Исходный код сначала фиксируется и отправляется в репозиторий Sites; архив сборки обязан соответствовать этому commit, затем версия сохраняется и публикуется.

Официальные документы: [TikTok Embed Player](https://developers.tiktok.com/docs/en/embed-player), [Instagram oEmbed](https://developers.facebook.com/documentation/instagram-platform/oembed), [YouTube IFrame API](https://developers.google.com/youtube/iframe_api_reference).

### Rotating homepage recommendations

Homepage preference applies measured archive popularity, not a live platform chart. The separate `public/recommendation-metrics.json` file contains the original public views, likes, comment counts and shares from 16,793 exact video IDs in the [DataSocial archive](https://huggingface.co/datasets/datasocial/tiktok-5.6B-videos) (CC BY-NC 4.0; historical snapshots from September–October 2026, not current counters). Only those counters and their measurement dates were extracted and joined to the catalog; they are not shown as live figures. Rebuild that file with `python scripts/ingestion/recommendation_metrics.py` using the ingestion dependencies and HTTPS byte-range support. The script checks the exact ID at every previously audited source row and refuses partial output.

Popularity targets 70% of the selection when enough measured candidates exist. Up to 20% can come from uploads with verified platform publication dates within 30 days; any unfilled slots fall back to discovery. Out-of-catalog or unknown counters are not assumed to be zero, and personal local likes do not become global counts. The list changes on opening, refreshing, or using the recommendations button; external video URLs and the site's saved data remain separate.
