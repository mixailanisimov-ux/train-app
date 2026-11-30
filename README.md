# Мои тренировки

Приложение для Chrome на Android. План тренировки, фактические подходы и веса, таймер отдыха, заметки, фото, справочник, история и отчёт для Claude. История хранится в IndexedDB на устройстве. Планы берутся из репозитория.

## Экран тренировки

Упражнения в справочнике и опубликованном плане получили отдельные иллюстрации. Горизонтальная и вертикальная картинки помещаются целиком в плашку одной высоты. Схемы движения доступны в разделе «Техника и мышцы». Вес и повторения редактируются прямо в строке подхода.

## Этап 2

Обновлены светлая и тёмная темы, нижняя навигация и иконка приложения. На главной видны мышцы ближайшей тренировки и выполненные дни недели. В тренировке название и полоса прогресса остаются сверху, а таймер и отметки подходов доступны внизу.

В разделе **Прогресс**:

- Выбери упражнение и период, чтобы сравнить максимальный вес, расчётный максимум по формуле Эпли и тоннаж. Под графиками открываются отчёты последних тренировок.
- Переключай недели у схемы мышц. Завершённый подход даёт 1 подход основной группе и 0,5 вторичной. Кардио в недельную сумму силовых подходов не входит.
- Разверни упражнение в списке рекордов, чтобы увидеть значения и даты. Календарь открывает отчёт по дню фактического завершения. Если в день было несколько тренировок, сначала откроется список.
- Смотри темп гребли, скорость, дистанцию и мощность в блоке **Кардио**. Средняя мощность и показание с экрана выводятся отдельно. Для темпа меньшие значения расположены выше.
- Если все подходы в прошлый раз достигли верхней границы повторов, рядом с целевым весом появится прибавка для штанги или гантелей из настроек.

Существующие тренировки и их история используют прежние форматы и схему IndexedDB. Распознавание Matrix отдельно читает строку цифр дорожки и увеличенные поля мощности и частоты на гребном тренажёре.

## Этап 1

Собраны экраны плана, тренировки, истории, справочника и настроек. Добавлены восстановление незавершённой тренировки, резервные копии с фото или без них и service worker для офлайн-доступа. Стартовый план взят из примера в задании. Справочник включает 22 упражнения.

Для сборки с распознаванием Tesseract.js, модели русского и английского языков и WebAssembly попадают в статические файлы самого приложения. Service worker сохраняет использованные файлы распознавания после первой успешной обработки при наличии сети. Фото обрабатываются на телефоне. Распознанные значения помечаются для проверки.

Время паузы на Matrix Rower пропускается. Средний темп считается по дистанции и длительности. Для 2 316 м и 10:10 это 2:12 на 500 м. Показание 170 Вт в примере сохраняется как мощность с экрана. Отдельное поле средней мощности оставлено для источника, где это значение известно.

## Что сделать вручную

1. После подключения репозитория в GitHub открыть **Settings → Pages** и выбрать **Source → GitHub Actions**.
2. Дождаться зелёного запуска **Мои тренировки** во вкладке **Actions**. Адрес появится в окружении `github-pages`. Приложение доступно по [адресу GitHub Pages](https://mixailanisimov-ux.github.io/train-app/).
3. На Pixel открыть этот адрес в Chrome и выбрать **Установить приложение** или **Добавить на главный экран**.

## Как добавить тренировку

Добавить файл в `data/workouts/`, при необходимости обновить `data/exercises.json` и отправить изменения в `main`. GitHub Actions проверит данные и обновит приложение. Поля описаны в [data/SCHEMA.md](data/SCHEMA.md).

## Локальная проверка

Для полной сборки нужен Node.js 24. Команды – `npm install`, `npm test`, `npm run build`, `npm run preview`. Локальная проверка без загрузки пакетов – `node scripts/build-local.mjs`, затем `node --test tests/smoke.mjs`. Такой вариант собирает интерфейс и service worker. Распознавание доступно в нём при установленных пакетах Tesseract.

На первом запуске с сетью дождись загрузки плана. Для проверки офлайна закрой приложение во время тренировки, включи авиарежим, снова открой приложение и продолжи. Для проверки распознавания открой кардио-блок с нужными полями и выбери снимок Matrix.

## Проверка

GitHub Actions запускает `npm test`, `npm run build` и браузерную проверку в Chromium с профилем Pixel 7. Проверка поднимает предыдущую сборку на том же адресе, записывает подход, проверяет восстановление черновика, затем устанавливает обновление и проверяет историю и экран прогресса без сети. Распознавание проверяется на двух снимках Matrix из `tests/photos/` через интерфейс приложения.

## Скриншоты

В каждом столбце указан размер окна по ширине в CSS-пикселях. Для снимков используется тестовая история. Галерея показывает скриншоты опубликованной сборки.

| Экран | Светлая · 360 | Светлая · 412 | Тёмная · 360 | Тёмная · 412 |
| --- | --- | --- | --- | --- |
| Главная | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-light-360.png" alt="Главная, светлая тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-light-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-light-412.png" alt="Главная, светлая тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-light-412.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-dark-360.png" alt="Главная, тёмная тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-dark-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-dark-412.png" alt="Главная, тёмная тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/home-dark-412.png) |
| Тренировка | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-light-360.png" alt="Тренировка, светлая тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-light-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-light-412.png" alt="Тренировка, светлая тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-light-412.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-dark-360.png" alt="Тренировка, тёмная тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-dark-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-dark-412.png" alt="Тренировка, тёмная тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/workout-dark-412.png) |
| Отчёт | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-light-360.png" alt="Отчёт, светлая тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-light-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-light-412.png" alt="Отчёт, светлая тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-light-412.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-dark-360.png" alt="Отчёт, тёмная тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-dark-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-dark-412.png" alt="Отчёт, тёмная тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/report-dark-412.png) |
| Прогресс | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-light-360.png" alt="Прогресс, светлая тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-light-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-light-412.png" alt="Прогресс, светлая тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-light-412.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-dark-360.png" alt="Прогресс, тёмная тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-dark-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-dark-412.png" alt="Прогресс, тёмная тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/progress-dark-412.png) |
| Настройки | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-light-360.png" alt="Настройки, светлая тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-light-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-light-412.png" alt="Настройки, светлая тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-light-412.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-dark-360.png" alt="Настройки, тёмная тема, 360 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-dark-360.png) | [<img src="https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-dark-412.png" alt="Настройки, тёмная тема, 412 px" width="128">](https://mixailanisimov-ux.github.io/train-app/docs/screenshots/settings-dark-412.png) |

## История и отчёт (задача 3)

**История** — сверху неделя: столбики по дням (высота — нагрузка TL с браслета, цвет — силовая или кардио), число тренировок, нагрузка, тоннаж и калории; стрелками листаются прошлые недели. Ниже — лента по неделям с фильтром «Все / Силовые / Кардио». В карточке тренировки — главные цифры, полоса пульсовых зон, мышцы и сравнение с прошлой тренировкой того же типа (тоннаж у силовой, темп гребли, скорость или дистанция у кардио; ↑ — лучше).

**Отчёт** — крупные итоги с изменением к прошлому разу, пульс и время в зонах, тренировочный эффект, нагрузка против средней за 4 недели, схема мышц с числом подходов, по каждому упражнению — столбики подходов с линией цели и прошлым лучшим подходом, у кардио — плитки с изменениями. Кнопка «Скопировать отчёт для Claude» на виду, сам текст — под «Показать текст». Вычисления — в `src/insights.ts`, тесты — `tests/insights.test.ts`.

![История](docs/screenshots/task-03/history-light-412.png)
