# Мои тренировки

Приложение для Chrome на Android. План тренировки, фактические подходы и веса, таймер отдыха, заметки, фото, справочник, история и отчёт для Claude. История хранится в IndexedDB на устройстве. Планы берутся из репозитория.

## Стартовый экран

Обложка ближайшей тренировки выбирается по типу плана. В `public/covers/` по два кадра на силовые и кардио. Кадры чередуются по календарным дням. В обложках используем эффект длинной выдержки и ракурсы с меньшим акцентом на лице. Кнопка запуска находится сразу под обложкой. Схема мышц доступна под итогами недели.

На обложках и иллюстрациях упражнений изображаем только мужчин.

## Экран тренировки

Упражнения в справочнике и опубликованном плане получили отдельные иллюстрации. Горизонтальная и вертикальная картинки помещаются целиком в плашку одной высоты. Схемы движения доступны в разделе «Техника и мышцы». Вес и повторения редактируются прямо в строке подхода.

## Этап 2

Обновлены светлая и тёмная темы, нижняя навигация и иконка приложения. На главной видны мышцы ближайшей тренировки и выполненные дни недели. В тренировке название и полоса прогресса остаются сверху, а таймер и отметки подходов доступны внизу.

В разделе **Прогресс**:

- Переключай период для всего экрана: **4 недели**, **3 месяца**, **Всё**. Карточки наверху показывают тренировки, тоннаж, нагрузку и активные калории из Mi Fitness.
- **Выводы** показывают рост рабочих весов, новые рекорды, серию тренировок и группы мышц, которым можно уделить время. На недельном графике можно выбрать столбик и посмотреть вклад силовых и кардио.
- Карточка силового упражнения открывает подробный график и последние подходы. В балансе мышц отображаются карта, ориентир 10–20 подходов, недобор и перебор. Один завершённый подход даёт 1 основной группе и 0,5 вторичной.
- **Рекорды** идут лентой с предыдущим и новым результатом. В кардио видны темп и мощность гребли, скорость и дистанция дорожки, пульсовые зоны по неделям.
- **Календарь** показывает последние 12 недель. Прокрути сетку по горизонтали и нажми на день с тренировкой, чтобы открыть отчёт.
- Прибавка к целевому весу рядом с упражнением по-прежнему зависит от достигнутых повторов и шага из настроек.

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

**Отчёт** — крупные итоги с изменением к прошлому разу, пульс и время в зонах, тренировочный эффект, нагрузка против средней за 4 недели, схема мышц с числом подходов, по каждому упражнению — столбики подходов с линией цели и прошлым лучшим подходом, у кардио — плитки с изменениями. В первом блоке доступны «Сохранить на Диск» и «Скопировать отчёт для Claude». Сам текст — под «Показать текст».

В отчёте кнопка «Сохранить на Диск» передаёт одну тренировку с фото, а в настройках «Сохранить копию на Диск» передаёт всю историю с учётом галочки «Включить фото». При первом сохранении выбери Google Диск в меню «Поделиться» и создай папку «Тренировки». Дальше Диск будет предлагать её сам. Если системное меню недоступно, приложение скачает файл. Такие файлы `.txt` можно импортировать в настройках вместе с обычными копиями `.json`. Вычисления — в `src/insights.ts`, тесты — `tests/insights.test.ts`.

![История](docs/screenshots/task-03/history-light-412.png)

## Прогресс · проверка задачи 4

[Макет и решения](docs/design/task-04/README.md). Снимки показывают экран целиком. Демо-историю можно пересобрать командой `node scripts/generate-progress-demo.mjs`.

| История | Светлая · 360 px | Светлая · 412 px | Тёмная · 360 px | Тёмная · 412 px |
| --- | --- | --- | --- | --- |
| 5 тренировок | [<img src="docs/screenshots/task-04/progress-real-light-360.png" alt="5 тренировок · Светлая · 360 px" width="128">](docs/screenshots/task-04/progress-real-light-360.png) | [<img src="docs/screenshots/task-04/progress-real-light-412.png" alt="5 тренировок · Светлая · 412 px" width="128">](docs/screenshots/task-04/progress-real-light-412.png) | [<img src="docs/screenshots/task-04/progress-real-dark-360.png" alt="5 тренировок · Тёмная · 360 px" width="128">](docs/screenshots/task-04/progress-real-dark-360.png) | [<img src="docs/screenshots/task-04/progress-real-dark-412.png" alt="5 тренировок · Тёмная · 412 px" width="128">](docs/screenshots/task-04/progress-real-dark-412.png) |
| Демо · 12 недель | [<img src="docs/screenshots/task-04/progress-demo-light-360.png" alt="Демо · 12 недель · Светлая · 360 px" width="128">](docs/screenshots/task-04/progress-demo-light-360.png) | [<img src="docs/screenshots/task-04/progress-demo-light-412.png" alt="Демо · 12 недель · Светлая · 412 px" width="128">](docs/screenshots/task-04/progress-demo-light-412.png) | [<img src="docs/screenshots/task-04/progress-demo-dark-360.png" alt="Демо · 12 недель · Тёмная · 360 px" width="128">](docs/screenshots/task-04/progress-demo-dark-360.png) | [<img src="docs/screenshots/task-04/progress-demo-dark-412.png" alt="Демо · 12 недель · Тёмная · 412 px" width="128">](docs/screenshots/task-04/progress-demo-dark-412.png) |

## Упражнения · проверка задачи 5

[Макет и решения](docs/design/task-05/README.md). В справочнике 29 упражнений. Поиск по названию и оборудованию можно сочетать с фильтрами по типу и мышцам. На карточке есть техника, частые ошибки, подходящие замены и результаты из журнала. По дате результата можно открыть отчёт о тренировке.

| Экран | Светлая · 360 px | Светлая · 412 px | Тёмная · 360 px | Тёмная · 412 px |
| --- | --- | --- | --- | --- |
| Каталог | [<img src="docs/screenshots/task-05/catalogue-light-360.png" alt="Каталог · Светлая · 360 px" width="128">](docs/screenshots/task-05/catalogue-light-360.png) | [<img src="docs/screenshots/task-05/catalogue-light-412.png" alt="Каталог · Светлая · 412 px" width="128">](docs/screenshots/task-05/catalogue-light-412.png) | [<img src="docs/screenshots/task-05/catalogue-dark-360.png" alt="Каталог · Тёмная · 360 px" width="128">](docs/screenshots/task-05/catalogue-dark-360.png) | [<img src="docs/screenshots/task-05/catalogue-dark-412.png" alt="Каталог · Тёмная · 412 px" width="128">](docs/screenshots/task-05/catalogue-dark-412.png) |
| Фильтр «Спина» | [<img src="docs/screenshots/task-05/catalogue-back-light-360.png" alt="Фильтр «Спина» · Светлая · 360 px" width="128">](docs/screenshots/task-05/catalogue-back-light-360.png) | [<img src="docs/screenshots/task-05/catalogue-back-light-412.png" alt="Фильтр «Спина» · Светлая · 412 px" width="128">](docs/screenshots/task-05/catalogue-back-light-412.png) | [<img src="docs/screenshots/task-05/catalogue-back-dark-360.png" alt="Фильтр «Спина» · Тёмная · 360 px" width="128">](docs/screenshots/task-05/catalogue-back-dark-360.png) | [<img src="docs/screenshots/task-05/catalogue-back-dark-412.png" alt="Фильтр «Спина» · Тёмная · 412 px" width="128">](docs/screenshots/task-05/catalogue-back-dark-412.png) |
| Жим с историей | [<img src="docs/screenshots/task-05/exercise-bench-press-light-360.png" alt="Жим с историей · Светлая · 360 px" width="128">](docs/screenshots/task-05/exercise-bench-press-light-360.png) | [<img src="docs/screenshots/task-05/exercise-bench-press-light-412.png" alt="Жим с историей · Светлая · 412 px" width="128">](docs/screenshots/task-05/exercise-bench-press-light-412.png) | [<img src="docs/screenshots/task-05/exercise-bench-press-dark-360.png" alt="Жим с историей · Тёмная · 360 px" width="128">](docs/screenshots/task-05/exercise-bench-press-dark-360.png) | [<img src="docs/screenshots/task-05/exercise-bench-press-dark-412.png" alt="Жим с историей · Тёмная · 412 px" width="128">](docs/screenshots/task-05/exercise-bench-press-dark-412.png) |
| Тяга Т-грифа без истории | [<img src="docs/screenshots/task-05/exercise-t-bar-row-light-360.png" alt="Тяга Т-грифа без истории · Светлая · 360 px" width="128">](docs/screenshots/task-05/exercise-t-bar-row-light-360.png) | [<img src="docs/screenshots/task-05/exercise-t-bar-row-light-412.png" alt="Тяга Т-грифа без истории · Светлая · 412 px" width="128">](docs/screenshots/task-05/exercise-t-bar-row-light-412.png) | [<img src="docs/screenshots/task-05/exercise-t-bar-row-dark-360.png" alt="Тяга Т-грифа без истории · Тёмная · 360 px" width="128">](docs/screenshots/task-05/exercise-t-bar-row-dark-360.png) | [<img src="docs/screenshots/task-05/exercise-t-bar-row-dark-412.png" alt="Тяга Т-грифа без истории · Тёмная · 412 px" width="128">](docs/screenshots/task-05/exercise-t-bar-row-dark-412.png) |
