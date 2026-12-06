import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium, devices } from 'playwright';

const current = resolve('dist');
const baseline = resolve(process.argv[2]);
const output = resolve('docs/screenshots');
await mkdir(output, { recursive:true });
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.webmanifest':'application/manifest+json', '.png':'image/png',
  '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.gz':'application/gzip', '.wasm':'application/wasm',
};
const server = createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost');
  const match = url.pathname.match(/^\/(update|capture|photo)\/(.*)$/);
  const root = match?.[1] === 'update' ? updateRoot : current;
  const path = resolve(root, match?.[2] || 'index.html');
  if (!match || !path.startsWith(root + sep)) { res.writeHead(404).end(); return; }
  try {
    const bytes = await readFile(path);
    res.writeHead(200, { 'Content-Type':types[extname(path)] ?? 'application/octet-stream', 'Cache-Control':'no-store' }).end(bytes);
  } catch { res.writeHead(404).end(); }
});
let updateRoot = baseline;
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
const nav = (page, name) => page.getByRole('navigation',{name:'Разделы'}).getByRole('link',{name,exact:true}).click();
const start = page => page.getByRole('button',{name:'Начать тренировку',exact:true}).click();
const day = offset => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(6,0,0,0); return d; };
const dayKey = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const press = { exercise_id:'bench_press', sets:3, reps:'5–6', target_weight:55, rest_sec:120 };
const rower = { exercise_id:'rower', duration_min:10, target:'10 минут',
  log_fields:['duration_min','distance_m','pace_500m','watts','stroke_rate_spm','kcal'] };
const treadmill = { exercise_id:'treadmill', duration_min:24, target:'24 минуты',
  log_fields:['duration_min','distance_km','avg_speed_kmh','avg_incline_pct','kcal'] };
const photoPlan = { id:'qa-cardio',date:dayKey(day(0)),title:'Проверка кардио',
  type:'cardio',duration_min:35,warmup:[],rules:[],exercises:[treadmill,rower] };

function session(id, offset, kind, weight, reps, distance, pace) {
  const finished = +day(offset), plan = { id, date:dayKey(day(offset)),
    title: kind === 'strength' ? 'Силовая · грудь и спина' : 'Кардио · дорожка и гребля', type:kind,
    duration_min:55,warmup:[],rules:[],exercises:kind === 'strength' ? [press] : [treadmill,rower] };
  const logs = kind === 'strength'
    ? [{ sets:Array.from({length:3}, () => ({weight:String(weight),reps:String(reps),done:true})), cardio:{},done:false }]
    : [{ sets:[], cardio:{distance_km:String(distance),avg_speed_kmh:'9.0',duration_min:'23:23'},done:true },
      { sets:[], cardio:{distance_m:'2316',pace_500m:pace,duration_min:'10:10',watts:'170',stroke_rate_spm:'25'},done:true }];
  return { id,plan,started:finished-55*60_000,finished,note:'',restUntil:null,
    blocks:logs.map(log => ({...log,note:'',detected:[],photos:[]})) };
}

const history = [
  session('qa-strength-a',-19,'strength',50,5),
  session('qa-cardio-a',-16,'cardio',0,0,3.2,'2:23'),
  session('qa-strength-b',-14,'strength',52.5,5),
  session('qa-strength-c',-8,'strength',55,6),
  session('qa-cardio-b',-6,'cardio',0,0,3.48,'2:12'),
  session('qa-strength-d',-4,'strength',57.5,6),
  session('qa-strength-e',0,'strength',60,6),
];
const backup = entries => Buffer.from(JSON.stringify({version:1,sessions:entries}));
async function importRows(page, entries) {
  await nav(page,'Настройки');
  await page.locator('input#import').setInputFiles({name:'qa.json',mimeType:'application/json',buffer:backup(entries)});
  await page.getByText(`Импортировано записей: ${entries.length}`, {exact:true}).waitFor();
}
const waitWorker = page => page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
async function screenshot(page, screen, theme, width, directory = output, fullPage = true) {
  await page.evaluate(() => scrollTo(0,0));
  assert.equal(await page.evaluate(() => innerWidth),width);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches), theme === 'dark');
  const captureStyle = directory === output || !fullPage ? undefined : '.shell { position: relative; } nav { position: absolute; }';
  await page.screenshot({path:resolve(directory,`${screen}-${theme}-${width}.png`),fullPage,animations:'disabled',style:captureStyle});
}

try {
  const roleWorkout = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  const rolePage = await roleWorkout.newPage();
  await rolePage.goto(base + '/capture/');
  await start(rolePage);
  const addMachine = async (label, role, machine) => {
    await rolePage.getByText(label, { exact: true }).click();
    await rolePage.locator(`[data-role="${role}"]`).getByRole('button', { name: machine, exact: true }).click();
  };
  await addMachine('+ Разминка на тренажёре', 'warmup', 'Гребля');
  const warmup = rolePage.locator('.block').filter({ has: rolePage.getByRole('heading', { name: 'Разминка · Гребной тренажёр', exact: true }) }).last();
  const duration = warmup.locator('[data-field="cardio"][data-index="duration_min"]');
  await duration.fill('5:12');
  await warmup.locator('[data-field="cardio"][data-index="distance_m"]').fill('1020');
  await rolePage.getByText('Сохранено', { exact: true }).waitFor();
  await rolePage.reload();
  await duration.waitFor();
  assert.equal(await duration.inputValue(), '5:12');
  assert.equal(await warmup.locator('[data-field="cardio"][data-index="distance_m"]').inputValue(), '1020');
  assert.equal(await warmup.locator('input[data-photo]').count(), 2);
  await addMachine('+ Заминка на тренажёре', 'cooldown', 'Дорожка');
  const cooldown = rolePage.locator('.block').last();
  await cooldown.getByRole('heading', { name: 'Заминка · Беговая дорожка', exact: true }).waitFor();
  await cooldown.locator('[data-field="cardio"][data-index="duration_min"]').fill('4:38');
  await rolePage.getByRole('button', { name: 'Завершить тренировку', exact: true }).click();
  const roleSection = rolePage.locator('section').filter({
    has: rolePage.getByRole('heading', { name: 'Разминка и заминка', exact: true }),
  });
  await roleSection.getByText('Разминка · Гребной тренажёр', { exact: true }).last().waitFor();
  assert.match(await roleSection.innerText(), /5:12.*1020/);
  assert.match(await roleSection.innerText(), /4:38/);
  await roleWorkout.close();

  const sharing = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  const sharePage = await sharing.newPage();
  await sharePage.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async data => {
      window.__shared = data.files.map(f => ({ name: f.name, type: f.type, size: f.size }));
    };
  });
  const sharePlan = { ...photoPlan, id: 'qa-share-session' };
  const sharePlanFile = 'workouts/qa-share-session.json';
  await sharePage.route('**/data/index.json', route => route.fulfill({ json: [{ file: sharePlanFile }] }));
  await sharePage.route('**/data/' + sharePlanFile, route => route.fulfill({ json: sharePlan }));
  await sharePage.goto(base + '/capture/');
  await start(sharePage);
  await sharePage.getByRole('button', { name: 'Завершить тренировку', exact: true }).click();
  const shareButton = sharePage.getByRole('button', { name: 'Сохранить на Диск', exact: true });
  await shareButton.waitFor();
  assert.ok((await shareButton.boundingBox()).y < sharePage.viewportSize().height);
  await shareButton.click();
  await sharePage.getByText('Файл передан', { exact: true }).waitFor();
  const shared = await sharePage.evaluate(() => window.__shared);
  assert.equal(shared.length, 1);
  assert.match(shared[0].name, /^trenirovka-\d{4}-\d{2}-\d{2}-qa-share-session\.txt$/);
  assert.equal(shared[0].type, 'text/plain');
  assert.ok(shared[0].size > 0);
  await sharePage.getByText(/^Сохранено на Диск · /).waitFor();
  await sharePage.reload();
  await sharePage.getByText(/^Сохранено на Диск · /).waitFor();
  await nav(sharePage, 'История');
  await sharePage.locator('.h-card').getByText('на Диске', { exact: true }).waitFor();
  await nav(sharePage, 'Настройки');
  await sharePage.locator('#backup-photos').uncheck();
  await sharePage.getByRole('button', { name: 'Сохранить копию на Диск', exact: true }).click();
  await sharePage.waitForFunction(() => window.__shared?.[0]?.name.startsWith('moi-trenirovki-'));
  const sharedBackup = await sharePage.evaluate(() => window.__shared);
  assert.equal(sharedBackup.length, 1);
  assert.match(sharedBackup[0].name, /^moi-trenirovki-\d{4}-\d{2}-\d{2}\.txt$/);
  assert.equal(sharedBackup[0].type, 'text/plain');
  assert.ok(sharedBackup[0].size > 0);
  await sharing.close();

  const fallback = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  const fallbackPage = await fallback.newPage();
  await fallbackPage.addInitScript(() => { navigator.canShare = undefined; });
  await fallbackPage.goto(base + '/capture/');
  const entry = history.at(-1);
  await importRows(fallbackPage, [entry]);
  await nav(fallbackPage, 'История');
  await fallbackPage.locator('.h-card').first().click();
  const waitingDownload = fallbackPage.waitForEvent('download');
  await fallbackPage.getByRole('button', { name: 'Сохранить на Диск', exact: true }).click();
  const downloaded = await waitingDownload;
  const day = dayKey(new Date(entry.finished));
  assert.equal(downloaded.suggestedFilename(), `trenirovka-${entry.id.startsWith(day) ? entry.id : `${day}-${entry.id}`}.txt`);
  assert.equal(JSON.parse(await readFile(await downloaded.path(), 'utf8')).sessions[0].id, entry.id);
  await fallbackPage.getByText('Файл скачан', { exact: true }).waitFor();
  assert.equal(await fallbackPage.getByText(/^Сохранено на Диск · /).count(), 0);
  await fallback.close();

  const task04 = resolve(output, 'task-04');
  await mkdir(task04, { recursive: true });
  const datasets = await Promise.all(['history-sample', 'progress-demo'].map(async file =>
    JSON.parse(await readFile(resolve('tests/fixtures', file + '.json'), 'utf8')).sessions));
  for (const [i, dataset] of datasets.entries()) {
    for (const theme of ['light', 'dark']) for (const width of [360, 412]) {
      const context = await browser.newContext({ ...devices['Pixel 7'], colorScheme: theme,
        viewport: { width, height: width === 360 ? 800 : 880 }, deviceScaleFactor: 1, timezoneId: 'Europe/Moscow' });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date('2026-12-06T15:00:00+03:00'));
      await page.goto(base + '/capture/#progress');
      await page.getByRole('heading', { name: 'Главное за период', exact: true }).waitFor();
      if (i === 0 && theme === 'light' && width === 360) {
        assert.equal(await page.locator('.progress-lift').count(), 0);
        assert.equal(await page.locator('.progress-weeks, .progress-heat-grid, .progress-pulse-weeks').count(), 0);
        await importRows(page, dataset.slice(0, 1));
        await nav(page, 'Прогресс');
        await page.locator('.progress-lift').first().waitFor();
        assert.equal(await page.locator('.progress-heat-day[href]').count(), 1);
        assert.equal(await page.locator('.progress-tile-note .delta').count(), 0);
      }
      await importRows(page, i === 0 && theme === 'light' && width === 360 ? dataset.slice(1) : dataset);
      await nav(page, 'Прогресс');
      if (i === 1) await page.getByRole('button', { name: '3 месяца', exact: true }).click();
      await page.locator('.progress-week-label').waitFor();
      assert.equal(await page.locator('.progress-heat-day').count(), 84);
      // Первые выполненные подходы ещё не рекорды.
      assert.equal(await page.locator('.progress-records li').count(), i === 0 ? 0 : 5);
      assert.ok(await page.locator('.progress-pulse-column .zone-bar').count() >= (i === 1 ? 10 : 3));
      const loadWeek = page.locator('[data-action="progress-select-week"]').nth(i === 1 ? 11 : 2);
      await loadWeek.click();
      assert.equal(await loadWeek.getAttribute('aria-pressed'), 'true');
      if (i === 0) await page.getByRole('button', { name: 'Назад · неделя', exact: true }).click();
      await page.locator('.progress-muscles .body-map').waitFor();
      assert.ok(await page.locator('.progress-muscles .muscle-row').count() <= 8);
      const allMuscles = page.getByRole('button', { name: 'Все мышцы', exact: true });
      await allMuscles.click();
      assert.ok(await page.locator('.progress-muscles .muscle-row').count() > 8);
      await page.getByRole('button', { name: 'Первые 8', exact: true }).click();
      const row = await page.locator('.progress-lift > summary').evaluateAll(cards =>
        cards.slice(0, 2).map(card => card.getBoundingClientRect().top));
      assert.equal(row[0], row[1]);
      const shortCard = page.locator('.progress-lift > summary').first();
      await shortCard.click();
      await page.locator('.progress-lift[open] .chart').waitFor();
      await shortCard.click();
      assert.ok(await page.locator('.progress-heat-day[href]').first().evaluate(cell => {
        const { width, height } = cell.getBoundingClientRect();
        return height >= 48 && width >= 48;
      }));
      await page.locator('#toast').waitFor({ state: 'hidden' });
      await screenshot(page, i ? 'progress-demo' : 'progress-real', theme, width, task04);
      await page.locator('.progress-heat-day[href]').last().click();
      await page.waitForURL(/#report\//);
      await context.close();
    }
  }
  console.log('Прогресс: 8 скриншотов, пустая история, одна тренировка, недельные графики, переход в отчёт');
  const task05 = resolve(output, 'task-05');
  await mkdir(task05, { recursive: true });
  const catalogueData = JSON.parse(await readFile(resolve('data/exercises.json'), 'utf8'));
  const loadImages = async (page, selector) => {
    const images = page.locator(selector);
    await images.first().waitFor();
    assert.ok(await images.evaluateAll(async nodes => {
      await Promise.all(nodes.map(image => { image.loading = 'eager'; return image.decode(); }));
      return nodes.every(image => image.naturalWidth > 0 && getComputedStyle(image).objectFit === 'contain');
    }));
  };

  for (const theme of ['light', 'dark']) for (const width of [360, 412]) {
    const context = await browser.newContext({ ...devices['Pixel 7'], colorScheme: theme,
      viewport: { width, height: width === 360 ? 920 : 940 }, deviceScaleFactor: 1, timezoneId: 'Europe/Moscow' });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date('2026-12-01T15:00:00+03:00'));
    await page.goto(base + '/capture/#exercises');
    await page.locator('.catalogue-card').first().waitFor();
    await importRows(page, datasets[0]);
    await nav(page, 'Упражнения');
    const cards = page.locator('#catalogue .catalogue-card');
    await cards.first().waitFor();
    assert.equal(await cards.count(), catalogueData.length);
    assert.ok(await page.locator('.catalogue-card[href="#exercise/bench_press"] .catalogue-planned').count());
    assert.match(await page.locator('.catalogue-card[href="#exercise/bench_press"] .catalogue-result').innerText(), /3 тренировки/);
    const groupButtons = page.getByRole('group', { name: 'Группа мышц' });
    const back = groupButtons.getByRole('button', { name: 'Спина', exact: true });
    const search = page.getByRole('searchbox', { name: 'Поиск' });
    await search.fill('жим штанги лежа');
    assert.equal(await cards.count(), 1);
    assert.match(await cards.first().innerText(), /Жим штанги лёжа/);
    await search.fill('пустое');
    await page.getByText('Упражнения не найдены.', { exact: true }).waitFor();
    await search.clear();
    assert.equal(await cards.count(), catalogueData.length);
    const area = page.locator('.catalogue-filter-map [data-id="back"] > path').first();
    // Статус чипа синхронен с нажатием на SVG-зону.
    await area.dispatchEvent('click');
    assert.equal(await back.getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('.catalogue-filter-map .muscle.on[data-id="back"]').count());
    await back.click();
    assert.equal(await back.getAttribute('aria-pressed'), 'false');
    const cardio = page.getByRole('button', { name: 'Кардио', exact: true });
    await cardio.click();
    assert.equal(await cards.count(), catalogueData.filter(ex => ex.kind === 'cardio').length);
    await cardio.click();
    assert.equal(await cards.count(), catalogueData.length);
    assert.ok(await back.evaluate(button => {
      const area = button.getBoundingClientRect();
      return area.width >= 48 && area.height >= 48;
    }));
    assert.equal(await page.locator('.catalogue-card[href="#exercise/seated_cable_row"] .catalogue-equip').innerText(), 'Блок');
    assert.ok(await page.locator('nav a span').evaluateAll(nodes => {
      const boxes = nodes.map(node => node.getBoundingClientRect());
      return boxes.slice(1).every((box, i) => box.left > boxes[i].right);
    }));
    await loadImages(page, '#catalogue .catalogue-card img');
    const cardLayout = await cards.first().evaluate(card => {
      const art = card.querySelector('.catalogue-art');
      const copy = card.querySelector('.catalogue-copy');
      const artBox = art.getBoundingClientRect();
      const cardBox = card.getBoundingClientRect();
      const copyBox = copy.getBoundingClientRect();
      return {
        fullWidth: artBox.left === cardBox.left && artBox.right === cardBox.right,
        split: artBox.bottom === copyBox.top && getComputedStyle(art).backgroundColor !== getComputedStyle(card).backgroundColor,
        fadedEdges: getComputedStyle(art.querySelector('img')).maskComposite.includes('intersect'),
      };
    });
    assert.deepEqual(cardLayout, { fullWidth: true, split: true, fadedEdges: true });
    await page.locator('#toast').waitFor({ state: 'hidden' });
    await screenshot(page, 'catalogue', theme, width, task05, false);

    await back.click();
    const filtered = await cards.evaluateAll(links => links.map(link => link.getAttribute('href').split('/').at(-1)));
    assert.ok(filtered.includes('t_bar_row') && !filtered.includes('bench_press'));
    await loadImages(page, '#catalogue .catalogue-card img');
    await screenshot(page, 'catalogue-back', theme, width, task05, false);
    await page.locator('.catalogue-card[href="#exercise/t_bar_row"]').click();
    await page.getByRole('heading', { name: 'Тяга Т-грифа с упором в грудь' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Мой результат', exact: true }).count(), 0);
    assert.ok(await page.locator('.catalogue-detail ol li').count() >= 3);
    await loadImages(page, '.catalogue-detail img');
    await screenshot(page, 'exercise-t-bar-row', theme, width, task05);

    await page.getByRole('link', { name: 'Все упражнения' }).click();
    await back.click();
    await page.locator('.catalogue-card[href="#exercise/bench_press"]').click();
    await page.getByRole('heading', { name: 'Мой результат', exact: true }).waitFor();
    assert.equal(await page.locator('.catalogue-recent .set-bars').count(), 3);
    await page.getByRole('heading', { name: 'Где в программах', exact: true }).waitFor();
    await loadImages(page, '.catalogue-detail img');
    await screenshot(page, 'exercise-bench-press', theme, width, task05);
    await page.locator('.catalogue-session').first().click();
    await page.waitForURL(/#report\//);
    await nav(page, 'Упражнения');
    await page.locator('.catalogue-card[href="#exercise/rower"]').click();
    await page.getByText('Темп на 500 м', { exact: true }).first().waitFor();
    assert.match(await page.locator('.catalogue-history .metric').first().innerText(), /2:12/);
    await context.close();
  }
  console.log('Справочник: 16 снимков, поиск, фильтры, история подходов, темп гребли и переход в отчёт');
  const cardioHome = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block',
    viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, colorScheme: 'dark', timezoneId: 'UTC' });
  const cardioPage = await cardioHome.newPage();
  const cardioFile = 'workouts/qa-cardio.json';
  await cardioPage.route('**/data/index.json', route => route.fulfill({ json: [{ file: cardioFile }] }));
  await cardioPage.route('**/data/' + cardioFile, route => route.fulfill({ json: photoPlan }));
  const firstDay = new Date('2026-12-03T12:00:00Z');
  const nextDay = new Date('2026-12-04T12:00:00Z');
  const cardioCover = cardioPage.locator('.lead-cover-cardio img');
  const readCardioCover = async date => {
    await cardioPage.clock.setFixedTime(date);
    await cardioPage.goto(base + '/capture/');
    await cardioCover.waitFor();
    assert.ok(await cardioCover.evaluate(async image => {
      await image.decode();
      return image.naturalWidth > 0;
    }));
    return cardioCover.getAttribute('src');
  };
  const firstCover = await readCardioCover(firstDay);
  await screenshot(cardioPage, 'home-cardio', 'dark', 360);
  assert.equal(await readCardioCover(firstDay), firstCover);
  const secondCover = await readCardioCover(nextDay);
  await screenshot(cardioPage, 'home-cardio-alt', 'dark', 360);
  const seenCovers = [firstCover, secondCover];
  for (const day of [5, 6, 7]) {
    seenCovers.push(await readCardioCover(new Date(`2026-12-0${day}T12:00:00Z`)));
  }
  assert.deepEqual(new Set(seenCovers), new Set([
    './covers/cardio.jpg', './covers/cardio-2.jpg', './covers/cardio-airbike.jpg',
    './covers/cardio-skierg.jpg', './covers/cardio-elliptical.jpg',
  ]));
  assert.equal(await readCardioCover(new Date('2026-12-08T12:00:00Z')), firstCover);
  await start(cardioPage);
  await cardioPage.locator('.block').first().waitFor();
  await cardioHome.close();

  const flow = await browser.newContext({...devices['Pixel 7'], viewport:{width:412,height:823}});
  const page = await flow.newPage();
  await page.goto(base + '/update/');
  await waitWorker(page);
  await importRows(page,history.slice(0,2));
  await nav(page,'План');
  await page.getByRole('button',{name:'Начать тренировку',exact:true}).waitFor();
  await start(page);
  const field = page.locator('input[data-field="weight"]').first();
  await field.fill('58,5');
  const marked = page.locator('button[data-action="set"][aria-pressed="true"]').first();
  await page.getByRole('button',{name:'Подход 1 выполнен',exact:true}).first().click();
  await marked.waitFor({timeout:5000});
  await page.getByText('Сохранено ✓',{exact:true}).waitFor();
  await page.reload();
  await field.waitFor();
  assert.equal(await field.inputValue(),'58,5');
  await nav(page,'План');
  await page.getByRole('button',{name:'Продолжить',exact:true}).waitFor();
  updateRoot = current;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
  await page.getByText('Доступно обновление. Установи его после тренировки.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Продолжить',exact:true}).click();
  assert.equal(await field.inputValue(),'58,5');
  await marked.waitFor({timeout:5000});
  const skip = page.getByRole('button',{name:'Пропустить',exact:true});
  if (await skip.isVisible()) await skip.click();
  await page.getByRole('button',{name:'Завершить тренировку',exact:true}).click();
  await page.getByRole('button',{name:'Обновить приложение',exact:true}).click();
  await page.getByRole('navigation').getByRole('link',{name:'Прогресс',exact:true}).waitFor();
  await nav(page,'История');
  await page.locator('.h-card').first().waitFor();
  assert.equal(await page.locator('.h-card').count(),3);
  await flow.setOffline(true);
  await page.reload();
  await page.locator('.h-card').first().waitFor();
  assert.equal(await page.locator('.h-card').count(),3);
  await nav(page,'Прогресс');
  await page.getByRole('heading',{name:'Прогресс',exact:true}).waitFor();
  const installation = await page.evaluate(async () => {
    const manifest = document.querySelector('link[rel="manifest"]').href;
    const { id, start_url, icons, theme_color, background_color } = await (await fetch(manifest)).json();
    const available = await Promise.all(icons.map(async icon =>
      (await fetch(new URL(icon.src, manifest))).headers.get('content-type')));
    return { id, start_url, icons, theme_color, background_color, available };
  });
  assert.equal(installation.id, './');
  assert.equal(installation.start_url, './');
  assert.equal(installation.theme_color, '#121310');
  assert.equal(installation.background_color, '#121310');
  assert.deepEqual(installation.icons.map(icon => icon.src), ['launcher-graphite-v3-192.png', 'launcher-graphite-v3-512.png']);
  assert.ok(installation.icons.some(icon => icon.purpose.split(' ').includes('maskable')));
  assert.ok(installation.available.every(type => type === 'image/png'));
  await flow.close();
  console.log('Chrome / Pixel 7: история этапа 1, обновление после тренировки, 3 записи и офлайн-статистика');

  const photos = await browser.newContext({...devices['Pixel 7']});
  const photo = await photos.newPage();
  const draft = {id:photoPlan.id,plan:photoPlan,started:Date.now(),finished:null,note:'',restUntil:null,
    blocks:photoPlan.exercises.map(() => ({sets:[],cardio:{},detected:[],done:false,note:'',photos:[]}))};
  await photo.goto(base + '/photo/');
  await importRows(photo,[draft]);
  await nav(photo,'План');
  await photo.getByRole('button',{name:'Продолжить',exact:true}).click();
  const photoFailures = [];
  let index = 0;
  for (const [file, expected] of [
    ['matrix-treadmill.jpg',{duration_min:'23:23',distance_km:'3.48',avg_speed_kmh:'9.0',avg_incline_pct:'0.9',kcal:'270'}],
    ['matrix-rower.jpg',{duration_min:'10:10',distance_m:'2316',pace_500m:'2:12',watts:'170',stroke_rate_spm:'25',kcal:'141'}],
  ]) {
    const block = photo.locator(`[data-block="${index++}"]`);
    await block.locator('input[data-photo]:not([capture])').setInputFiles(resolve('tests/photos',file));
    await block.getByText('Обрабатываю фото…', {exact:true}).waitFor({state:'hidden',timeout:120_000});
    const values = await block.locator('input[data-field="cardio"]').evaluateAll(inputs =>
      Object.fromEntries(inputs.map(input => [input.dataset.index,input.value])));
    console.log(file,values);
    for (const [key, value] of Object.entries(expected)) {
      try {
        if (value.includes(':')) assert.equal(values[key], value, file + ' · ' + key);
        else assert.equal(Number(values[key]), Number(value), file + ' · ' + key);
      } catch (error) { photoFailures.push(error); }
    }
  }
  await photos.close();

  for (const theme of ['light','dark']) for (const width of [360,412]) {
    const context = await browser.newContext({...devices['Pixel 7'],colorScheme:theme,
      viewport:{width,height:width === 360 ? 800 : 880},deviceScaleFactor:1});
    const page = await context.newPage();
    await page.goto(base + '/capture/');
    await importRows(page,history);
    const savedBackup = page.waitForEvent('download');
    await page.getByRole('button',{name:'Скачать копию',exact:true}).click();
    await savedBackup;
    await page.locator('#toast').waitFor({state:'hidden'});
    await nav(page,'План');
    await page.getByRole('button',{name:'Начать тренировку',exact:true}).waitFor();
    const pageColors = await page.evaluate(() => ({
      theme: [...document.querySelectorAll('meta[name="theme-color"]')].find(meta => !meta.media || matchMedia(meta.media).matches).content,
      page: getComputedStyle(document.documentElement).backgroundColor,
      nav: getComputedStyle(document.querySelector('nav')).backgroundColor,
    }));
    assert.equal(pageColors.theme, theme === 'dark' ? '#121310' : '#F9F9F5');
    assert.equal(pageColors.page, theme === 'dark' ? 'rgb(18, 19, 16)' : 'rgb(249, 249, 245)');
    assert.equal(pageColors.nav, pageColors.page);
    const lead = page.locator('.lead');
    const cover = lead.locator('img');
    // Обложка зависит от типа ближайшей тренировки, а он меняется каждую неделю.
    assert.match(await cover.getAttribute('src'), /\/covers\/(?:strength|cardio)[\w-]*\.jpg$/);
    assert.ok(await cover.evaluate(async image => {
      await image.decode();
      return image.naturalWidth > 0;
    }));
    assert.ok((await lead.getByRole('button', { name: 'Начать тренировку' }).boundingBox()).height >= 72);
    await screenshot(page,'home',theme,width);
    await start(page);
    const illustrations = page.locator('.block .exercise-media img');
    await illustrations.first().waitFor();
    const assets = await illustrations.evaluateAll(async images => {
      await Promise.all(images.map(image => { image.loading = 'eager'; return image.decode(); }));
      return images.map(image => ({
        source: new URL(image.currentSrc).pathname.split('/').at(-1),
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        cardHeight: image.parentElement.getBoundingClientRect().height,
        fit: getComputedStyle(image).objectFit,
      }));
    });
    assert.equal(assets.length, await page.locator('.block').count(), 'Every workout block has a dedicated illustration');
    // Не привязываемся к конкретному плану: в ближайшей тренировке может не быть жима.
    const portrait = assets.find(asset => asset.naturalHeight > asset.naturalWidth);
    const landscape = assets.find(asset => asset.naturalWidth > asset.naturalHeight);
    assert.ok(landscape, 'Plan has a landscape illustration');
    if (portrait) assert.equal(portrait.cardHeight, landscape.cardHeight);
    assert.ok(new Set(assets.map(asset => asset.cardHeight)).size === 1, 'All illustration cards share one height');
    assert.ok(landscape.cardHeight >= 228);
    assert.ok(assets.every(asset => asset.fit === 'contain'));
    await page.locator('input[data-field="weight"]').first().fill('62,5');
    await page.getByRole('button',{name:'Подход 1 выполнен',exact:true}).first().click();
    await page.getByRole('button',{name:'Пропустить',exact:true}).waitFor();
    await screenshot(page,'workout',theme,width);
    const portraitBlock = page.locator('.block', { has: page.locator('img[src$="seated_dumbbell_press.jpg"]') });
    if (theme === 'dark' && width === 360 && await portraitBlock.count()) {
      await portraitBlock.locator('.exercise-media').scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(output, 'workout-portrait-dark-360.png'), animations: 'disabled' });
    }
    await page.getByRole('button',{name:'Пропустить',exact:true}).click();
    await page.getByRole('button',{name:'Завершить тренировку',exact:true}).click();
    await page.getByRole('button',{name:'Скопировать отчёт для Claude',exact:true}).waitFor();
    await screenshot(page,'report',theme,width);
    await nav(page,'Прогресс');
    await page.getByRole('heading',{name:'Календарь',exact:true}).waitFor();
    await page.locator('.progress-lift > summary').first().click();
    await page.locator('.progress-lift[open] .chart').waitFor();
    await page.locator('.progress-records li').first().waitFor();
    await screenshot(page,'progress',theme,width);
    await page.getByRole('button',{name:'Всё',exact:true}).click();
    await page.getByRole('button',{name:'Назад · неделя',exact:true}).click();
    await page.getByRole('button',{name:'Вперёд · неделя',exact:true}).click();
    await page.getByRole('button',{name:'Показать все',exact:true}).click();
    assert.ok(await page.locator('.progress-records li').count() > 5);
    await nav(page,'Настройки');
    await page.getByRole('heading',{name:'Настройки',exact:true}).waitFor();
    await screenshot(page,'settings',theme,width);
    await context.close();
    console.log(`Снимки: ${theme}, ${width} px`);
  }
  if (photoFailures.length) throw new AggregateError(photoFailures, 'Распознавание снимков Matrix');
} finally {
  await browser.close();
  server.close();
}
