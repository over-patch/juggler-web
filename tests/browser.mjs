import { test, before, after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium, webkit, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { machineLabel, machines, pages, tableModelLabel } from '../src/data/machines.ts';
const site = 'https://juggler.overpatch.dev';
let browser, server;
before(async () => {
  const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
  server = await engine.launchServer();
  console.log(engine.name(), server.process().pid, new Date().toISOString());
  browser = await engine.connect(server.wsEndpoint());
});
after(async () => {
  await browser?.close();
  await server?.close();
});
async function open(t, options = {}) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    ...options,
  });
  const errors = [],
    requests = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // Serve only the built files. Even the analytics test cannot contact a live endpoint.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== site) {
      requests.push(url.href);
      return route.abort();
    }
    const path = 'dist' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '');
    if (path.endsWith('.html')) {
      const html = await readFile(path, 'utf8');
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    }
    return route.fulfill({ path });
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  return { page, requests };
}
test('全ページで横スクロールがなく、必要な画像が表示できる', async (t) => {
  const { page } = await open(t, { isMobile: false });
  for (const path of [...pages, '/404.html']) {
    await page.goto(site + path);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images, (img) => {
          img.loading = 'eager';
          return img.decode();
        }),
      );
    });
    for (const width of [320, 360, 390, 430, 768, 801, 1024, 1360]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 0, path + ' width ' + width + ' overflow ' + overflow);
    }
  }
});
test('アプリのポリシーと規約はJavaScriptなしでフッターから読める', async (t) => {
  const { page, requests } = await open(t, { javaScriptEnabled: false });
  await page.goto(site + '/');
  await page.locator('footer a[href="/privacy/"]').click();
  const article = page.locator('article');
  await expect(article.locator('h1')).toHaveText('プライバシーポリシー');
  await expect(article.locator('h2')).toHaveCount(7);
  await expect(article).toContainText('2027年01月01日');
  await expect(article).not.toContainText('ハナハナ');
  await expect(article).toContainText('モバイルアプリケーション「ジャグラー設定推測 - overslot」');
  await expect(article).not.toContainText(
    '直接的な個人情報（氏名、メールアドレス、住所など）を収集することはありません',
  );
  await article.getByRole('link', { name: '第1.4項' }).click();
  await expect(article.getByRole('heading', { name: '1.4 お問い合わせと不具合報告' })).toBeInViewport();
  await expect(article).toContainText('返信用メールアドレスの入力は任意です');
  await expect(article).toContainText('端末名には個人名が含まれる場合があります');
  await expect(article.getByRole('link', { name: 'support@overpatch.dev' })).toHaveAttribute(
    'href',
    'mailto:support@overpatch.dev',
  );
  await page.locator('footer a[href="/terms/"]').click();
  await expect(article.locator('h1')).toHaveText('利用規約');
  await expect(article.locator('h2')).toHaveText('アプリ利用許諾契約書（エンドユーザー向け）');
  await expect(article.locator('h3')).toHaveCount(8);
  await expect(article.locator('h3').last()).toContainText('準拠法および裁判管轄');
  await expect(article).toContainText('2027年01月01日');
  await expect(article).toContainText('モバイルアプリケーション「ジャグラー設定推測 - overslot」');
  await expect(article.locator('a[href="/privacy/"]')).toHaveText('プライバシーポリシー');
  await expect(article.locator('h3').nth(3)).toHaveText('第4条　外部サービスの利用');
  await expect(article.locator('a[href^="https://"]')).toHaveCount(0);
  await expect(article).not.toContainText(/解約|Proプラン|音声カウント|バックアップ/);
  assert.deepEqual(requests, []);
});

async function choose(page, slug) {
  await page.click('#machine');
  await page.click('.machine-list a[data-slug="' + slug + '"]');
}
test('各機種のリンク・選択状態・6設定の確率表が一致し、機種名が収まる', async (t) => {
  const { page } = await open(t, { isMobile: false });
  await page.goto(site + '/');
  await expect(page.locator('.machine-list [aria-current]')).toHaveText('マイジャグラーⅥ・Ⅴ');
  const pickerStyle = () =>
    page.locator('#machine').evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.backgroundColor, style.borderColor, style.color];
    });
  const defaultStyle = await pickerStyle();
  for (const machine of machines) {
    const { slug, odds } = machine;
    const model = machineLabel(machine);
    await choose(page, slug);
    await page.waitForURL(site + '/' + slug + '/');
    await expect(page.locator('.machine-list [aria-current="page"]')).toHaveText(model);
    assert.deepEqual(await pickerStyle(), defaultStyle, model);
    await expect(page.locator('#machine span')).toHaveText(model);
    await expect(page.locator('h1')).toHaveText(model + ' 設定判別');
    await expect(page.locator('.reference table caption .reference-model')).toHaveText(
      tableModelLabel(machine),
    );
    await expect(page.locator('.odds td:not(.likelihood)')).toHaveText(
      odds.flatMap((row) => row.map((n, i) => '1/' + n.toFixed(i === 3 ? 2 : 1))),
    );
    for (const width of [320, 390, 801, 1001, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        await page.evaluate(() => {
          const name = document.querySelector('#machine span');
          const label = document.querySelector('.reference .mobile-label');
          const tableModel = document.querySelector('.reference-model');
          const modelFits =
            tableModel.offsetHeight <= parseFloat(getComputedStyle(tableModel).lineHeight) + 1;
          const title = document.querySelector('h1');
          const titleFits = title.offsetHeight <= parseFloat(getComputedStyle(title).lineHeight) + 1;
          return (
            modelFits &&
            titleFits &&
            name.scrollWidth <= name.clientWidth + 1 &&
            label.getClientRects().length <= 1
          );
        }),
        model + ' ' + width,
      );
    }
  }
});

test('全カウンターで数字だけを受け付け、貼り付け、IME確定、削除、復元に対応する', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/neo-im-juggler-ex/');
  await page.check('#with-grape');
  const fields = page.locator('input[inputmode=numeric]');
  await expect(fields).toHaveCount(5);
  for (const field of await fields.all()) {
    await field.fill('１２');
    await expect(field).toHaveValue('12');
    await field.selectText();
    await page.keyboard.type('a-+.,e!');
    await expect(field).toHaveValue('12');
    await page.keyboard.insertText('1.5');
    await expect(field).toHaveValue('12');
    await field.selectText();
    await page.keyboard.press('Backspace');
    await expect(field).toHaveValue('0');
    await field.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent('compositionstart'));
      el.value = 'あ';
      el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
      el.dispatchEvent(new CompositionEvent('compositionend'));
    });
    await expect(field).toHaveValue('0');
    await field.fill('０');
  }
  await page.fill('#games', '４，０００');
  await expect(page.locator('#games')).toHaveValue('4000');
  await page.fill('#BIG', '１６');
  await page.fill('#REG', '１２');
  await page.fill('#grape', '６８０');
  await page.goto(site + '/');
  await expect(page.locator('#games')).toHaveValue('4000');
  await expect(page.locator('.machine-list [aria-current]')).toHaveText('ネオアイム・アイムEX');
  await expect(page.locator('.reference-model')).toHaveText('ネオアイムジャグラーEX・アイムジャグラーEX');
  await expect(page.locator('.odds td:not(.likelihood)').nth(3)).toHaveText('1/6.02');
  await expect(page.locator('.range').last()).toHaveText(/^1\/6\.02〜/);
  await expect(page.locator('.output[data-ready="true"] .stats')).toBeVisible();
});

async function expectEmptyEstimate(page) {
  await expect(page.locator('.stats')).toBeVisible();
  await expect(page.locator('.gauge strong')).toHaveText('—');
  await expect(page.locator('.gauge .fill')).toBeHidden();
  await expect(page.locator('.pie circle.empty-pie')).toBeVisible();
  await expect(page.locator('.pie > g:visible, .distribution .high, .rates [data-level]')).toHaveCount(0);
  await expect(page.locator('.percentage')).toHaveText(Array(6).fill('—'));
  await expect(page.locator('.rates .actual, .rates .level')).toHaveText(Array(8).fill('—'));
}

test('スマホでは入力途中・推測・消去でグラフと下の表が動かない', async (t) => {
  const { page } = await open(t);
  const layout = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.gauge, .pie, .distribution, .rates, .reference table, .app-info')].map(
        (el) => {
          const { top, height } = el.getBoundingClientRect();
          return [top + scrollY, height];
        },
      ),
    );
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(site + '/');
    await page.evaluate(() => document.fonts.ready);
    await expectEmptyEstimate(page);
    await expect(page.locator('.range').first()).toHaveText('1/273.1〜1/229.1');
    await expect(page.locator('#result-title')).toHaveText('設定推測');
    await expect(page.locator('.output a[href="#calculator"]')).toHaveCount(0);
    const initial = await layout();
    await page.fill('#games', '4000');
    await page.fill('#BIG', '16');
    await expect(page.locator('.actual').nth(1)).toHaveText('未出現');
    assert.deepEqual(await layout(), initial);
    await page.fill('#REG', '12');
    await expect(page.locator('.pie circle.empty-pie')).toBeHidden();
    await expect(page.locator('.gauge strong')).toHaveText('3.2');
    assert.deepEqual(await layout(), initial);
    await page.fill('#REG', '');
    await expect(page.locator('#REG')).toHaveValue('0');
    await expect(page.locator('.actual').nth(1)).toHaveText('未出現');
    assert.deepEqual(await layout(), initial);
    await page.check('#with-grape');
    const withGrape = await layout();
    await page.fill('#REG', '12');
    assert.deepEqual(await layout(), withGrape);
    await page.fill('#grape', '680');
    assert.deepEqual(await layout(), withGrape);
    await page.tap('.reset');
    await page.tap('#reset-confirm');
    await expectEmptyEstimate(page);
    assert.deepEqual(await layout(), withGrape);
  }
});

test('初回は全項目が0で全角入力と機種別のページ移動に対応する', async (t) => {
  const { page, requests } = await open(t);
  await page.goto(site + '/');
  await page.locator('#games').tap();
  await page.locator('h1').tap();
  await expect(page.locator('#games')).toHaveValue('0');
  await expectEmptyEstimate(page);
  await expect(page.locator('.reset')).toBeDisabled();
  await page.locator('#games').tap();
  await page.keyboard.type('4000');
  await expect(page.locator('#games')).toHaveValue('4000');
  await expect(page.locator('#BIG')).toHaveValue('0');
  await expect(page.locator('.actual')).toHaveText(['未出現', '未出現', '未出現', '未計測']);
  await page.keyboard.press('Enter');
  await expect(page.locator('#BIG')).toBeFocused();
  await page.fill('#BIG', '１６');
  await page.fill('#REG', '１２');
  await expect(page.locator('#REG')).toBeFocused();
  await expect(page.locator('#calculator button[type=submit]')).toHaveCount(0);
  await expect(page.locator('.output[data-ready="true"] .stats')).toBeVisible();
  await expect(page.locator('.actual')).toHaveText(['1/250.0', '1/333.3', '1/142.9', '未計測']);
  await expect(page.locator('.high .percentage')).toHaveText('21.4%');
  await expect(page.locator('.gauge strong')).toHaveText('3.2');
  await expect(page.locator('.pie > g:nth-child(3) text:last-child')).toHaveText('21.4%');
  await expect(page.locator('.rates .level')).toHaveText(['設定4〜5', '設定3〜4', '設定3〜4', '—']);
  await expect(page.locator('.bench [data-store], .bench a[href="#features"]')).toHaveCount(0);
  await choose(page, 'funky-juggler-2');
  await page.click('#reset-confirm');
  await page.waitForURL(site + '/funky-juggler-2/');
  await expect(page.locator('#games')).toHaveValue('0');
  await page.fill('#games', '4000');
  await page.fill('#BIG', '16');
  await page.fill('#REG', '12');

  await expect(page.locator('.output[data-ready="true"] .stats')).toBeVisible();
  await expect(page.locator('.reference .odds td:not(.likelihood)').first()).toHaveText('1/266.4');
  await expect(page.locator('.high .percentage')).toHaveText('20.4%');
  assert.equal(page.url(), site + '/funky-juggler-2/');
  assert.deepEqual(requests, []);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [1, 0]);
});
test('機種ごとにURLが変わり、ぶどうの有無で推測の配置が変わらない', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  await choose(page, 'funky-juggler-2');
  await page.waitForURL(site + '/funky-juggler-2/');
  await expect(page.locator('h1')).toContainText('ファンキー');
  await choose(page, 'my-juggler-6');
  await page.waitForURL(site + '/my-juggler-6/');
  await expect(page.locator('.reference-model')).toHaveText('マイジャグラーⅥ・マイジャグラーⅤ');
  await page.fill('#games', '4000');
  await page.fill('#BIG', '16');
  await page.fill('#REG', '12');
  await page.evaluate(() => document.fonts.ready);
  const layout = () =>
    page.evaluate(() => {
      const origin = document.querySelector('.output').getBoundingClientRect().top;
      return [...document.querySelectorAll('.charts, .distribution, .rates td, .reference table')].map(
        (el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return [x, y - origin, width, height];
        },
      );
    });
  const before = await layout();
  await page.check('#with-grape');
  await expect(page.locator('.actual').last()).toHaveText('未出現');
  await expect(page.locator('body')).not.toContainText('ぶどう0回で推測中');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await page.fill('#grape', '680');
  assert.deepEqual(await layout(), before);
  await page.check('#bonus-only');
  assert.deepEqual(await layout(), before);
  await expect(page.locator('.app-info')).not.toHaveAttribute('open', '');
  await expect(page.locator('#guide')).toHaveCount(0);
  await expect(page.locator('#grape')).toHaveValue('680');
  assert.equal(new URL(page.url()).pathname, '/my-juggler-6/');
});

test('打ち始めはぶどうモードだけで直接入力し、開始と現在の差を反映する', async (t) => {
  const { page } = await open(t, { viewport: { width: 320, height: 640 } });
  await page.goto(site + '/');
  await expect(page.locator('#start-games')).toBeHidden();
  await page.check('#with-grape');
  await expect(page.locator('#edit-start, #from-zero, #start-BIG, #start-REG')).toHaveCount(0);
  await expect(page.locator('#start-data input')).toHaveCount(1);
  await page.fill('#games', '5200');
  await page.fill('#BIG', '19');
  await page.fill('#REG', '24');
  await page.keyboard.press('Enter');
  await expect(page.locator('#start-games')).toBeFocused();
  await page.fill('#start-games', '２０００');
  await page.keyboard.press('Enter');
  await expect(page.locator('#grape')).toBeFocused();
  await page.fill('#grape', '540');
  await expect(page.locator('#counted-games')).toHaveText('3,200G分');
  await expect(page.locator('.actual').last()).toHaveText('1/5.93');
  await expect(page.locator('.gauge strong')).toHaveText('4.7');
  await page.check('#bonus-only');
  await expect(page.locator('#start-games')).toBeHidden();
  await expect(page.locator('.actual').last()).toHaveText('未計測');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('2000');
  await page.fill('#start-games', '5200');
  await expect(page.locator('#warning')).toContainText('超えています');
  await page.fill('#grape', '0');
  await expect(page.locator('.actual').last()).toHaveText('未計測');
  await page.tap('[data-count=games]');
  await expect(page.locator('#counted-games')).toHaveText('100G分');
  await expect(page.locator('.actual').last()).toHaveText('未出現');
});

test('旧形式の開始値を引き継ぎ、0Gからを選んでいた場合は以前の開始値を使わない', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  for (const fromZero of [false, true]) {
    await page.evaluate(
      (fromZero) =>
        localStorage.setItem(
          'overslot-juggler-input-v1',
          JSON.stringify({
            machine: 'my-juggler-6',
            current: ['5200', '19', '24'],
            start: ['2,000', '8', '5'],
            grape: '540',
            withGrape: true,
            fromZero,
            startOpen: false,
          }),
        ),
      fromZero,
    );
    await page.reload();
    await expect(page.locator('#start-games')).toHaveValue(fromZero ? '0' : '2000');
    await expect(page.locator('.actual').last()).toHaveText(fromZero ? '1/9.63' : '1/5.93');
  }
});

test('初期の0Gからは入力扱いせず、途中からの指定は再読み込み後も保持する', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await expect(page.locator('.reset')).toBeDisabled();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await choose(page, 'funky-juggler-2');
  await page.waitForURL(site + '/funky-juggler-2/');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await page.fill('#start-games', '1200');
  await page.reload();
  await expect(page.locator('#start-games')).toHaveValue('1200');
  await page.click('.reset');
  await page.click('#reset-confirm');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await expect(page.locator('#start-data')).toBeVisible();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
});

test('全欄の初期値・削除後は実際の0で、総ゲーム数だけで推測できる', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  const fields = page.locator('input[inputmode=numeric]');
  await expect(fields).toHaveCount(5);
  for (const field of await fields.all()) {
    await expect(field).toHaveValue('0');
    await expect(field).not.toHaveAttribute('placeholder');
  }
  await expect(page.locator('#warning')).toBeEmpty();
  await expectEmptyEstimate(page);
  await page.tap('[data-count=games]');
  await expect(page.locator('#games')).toHaveValue('100');
  await expect(page.locator('.actual')).toHaveText(['未出現', '未出現', '未出現', '未計測']);
  await expect(page.locator('.gauge strong')).not.toHaveText('—');
  await page.tap('#undo-count');
  await expect(page.locator('#games')).toHaveValue('0');
  await expect(page.locator('#warning')).toBeEmpty();
  await expect(page.locator('.reset')).toBeDisabled();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await page.tap('#games');
  await page.keyboard.type('00500');
  await expect(page.locator('#games')).toHaveValue('500');
  await page.tap('#REG');
  await page.keyboard.type('3');
  await expect(page.locator('.actual').nth(1)).toHaveText('1/166.7');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#REG')).toHaveValue('0');
  await expect(page.locator('.actual').nth(1)).toHaveText('未出現');
  await page.check('#with-grape');
  await expect(page.locator('.actual').last()).toHaveText('未出現');
  await page.check('#bonus-only');
  await expect(page.locator('.actual').last()).toHaveText('未計測');
  await page.fill('#games', '');
  await expectEmptyEstimate(page);
  await expect(page.locator('#warning')).toBeEmpty();
  await expect(page.locator('.reset')).toBeDisabled();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
});

test('旧版のボーナス空欄は0で復元し、未計測のぶどうを0回と誤認しない', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  await page.evaluate(() =>
    localStorage.setItem(
      'overslot-juggler-input-v1',
      JSON.stringify({
        machine: 'my-juggler-6',
        current: ['4000', '', '16'],
        startGames: '2000',
        grape: '',
        withGrape: true,
      }),
    ),
  );
  await page.reload();
  await expect(page.locator('#BIG')).toHaveValue('0');
  await expect(page.locator('#bonus-only')).toBeChecked();
  await expect(page.locator('.actual')).toHaveText(['未出現', '1/250.0', '1/250.0', '未計測']);
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('2000');
});

test('機種の追加時にも選択欄は1行で、アプリ案内は機能とストアリンクだけを表示する', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  const picker = page.locator('#machine');
  const before = await picker.boundingBox();
  await picker.click();
  await expect(page.locator('.machine-list a')).toHaveText(machines.map(machineLabel));
  await page.keyboard.press('Escape');
  await expect(page.locator('.machine-list')).toBeHidden();

  assert.deepEqual(await picker.boundingBox(), before);
  await expect(page.locator('#features')).toBeHidden();
  await expect(page.locator('#download')).toBeHidden();
  await page.click('.app-info > summary');
  await expect(page.locator('.app-info table, .app-info details')).toHaveCount(0);
  await expect(page.locator('.app-info [data-demo]')).toHaveText([
    'カウンター機能',
    '音声カウント',
    '遊戯履歴',
    '実践レポート',
    'シミュレータ',
  ]);
  await page.getByRole('button', { name: '実践レポート' }).tap();
  await expect(page.locator('#demo-report img')).toBeVisible();
  await expect(page.locator('#demo-report img')).toHaveAttribute('src', '/images/report.webp');
  await expect(page.locator('#demo-report p')).toContainText('推定設定');
  await expect(page.locator('[data-store=apple]')).toHaveCount(1);
  await expect(page.locator('footer')).toContainText('© overpatch');
});

test('エラーは該当欄のすぐ下に1件だけ表示し、訂正後は消える', async (t) => {
  const { page } = await open(t, { viewport: { width: 320, height: 560 } });
  await page.goto(site + '/');
  await page.check('#with-grape');
  await page.fill('#games', '0');
  await expect(page.locator('#warning')).toBeEmpty();
  await page.fill('#BIG', '1');
  await expect(page.locator('#warning')).toContainText('総ゲーム数');
  await page.fill('#games', '100000');
  const warning = page.locator('#warning');
  async function checkError(field, group) {
    await expect(page.locator('[aria-invalid=true]')).toHaveCount(1);
    await expect(page.locator(field)).toHaveAttribute('aria-describedby', 'warning');
    await expect(page.locator(group + ' + #warning')).toBeVisible();
    await expect(warning).not.toBeEmpty();
  }
  await checkError('#games', '#current-fields .counters');
  await expect(warning).toHaveText('総ゲーム数は99,999Gまでです。');
  await expect(warning).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#games')).toBeFocused();
  await page.fill('#games', '4000');
  await page.fill('#BIG', '1000');
  await checkError('#BIG', '#current-fields .counters');
  await expect(warning).toHaveText('BBは999回までです。');
  await page.fill('#BIG', '16');
  await page.fill('#REG', '12');
  await page.fill('#start-games', '4100');
  await checkError('#start-games', '#start-data');
  await page.fill('#start-games', '2000');
  // 開始前に全ボーナスがあった可能性があるので、計測区間いっぱいまでは許容する。
  await page.fill('#grape', '2000');
  await expect(warning).toBeEmpty();
  await page.fill('#grape', '2001');
  await checkError('#grape', '.grape-row');
  await page.fill('#grape', '340');
  await expect(warning).toBeEmpty();
  await expect(page.locator('[aria-describedby=warning]')).toHaveCount(0);
  await expect(page.locator('.output[data-ready="true"] .stats')).toBeVisible();
  await expect(page.locator('#games')).toHaveValue('4000');
  await expect(page.locator('#grape')).toHaveValue('340');
});

test('不正入力、上限と未出現、リセット、機種変更の確認', async (t) => {
  const { page } = await open(t, { viewport: { width: 320, height: 650 } });
  await page.goto(site + '/funky-juggler-2/');

  await page.fill('#games', '１');
  await page.fill('#BIG', '1');
  await page.fill('#REG', '1');
  await expect(page.locator('#warning')).toContainText('合計');
  await expect(page.locator('#REG')).toBeFocused();
  await expectEmptyEstimate(page);
  await page.fill('#games', '９９９９９');
  await page.fill('#REG', '０');
  await expect(page.locator('.actual')).toHaveText(['1/99999.0', '未出現', '1/99999.0', '未計測']);
  assert.ok(
    await page.locator('.actual').evaluateAll((dd) => dd.every((d) => d.scrollWidth <= d.clientWidth)),
  );
  await page.tap('.reset');
  await page.tap('#reset-confirm');
  await expect(page.locator('#games')).toHaveValue('0');

  await page.fill('#games', '99999');
  await page.fill('#BIG', '999');
  await page.fill('#REG', '999');
  assert.ok(
    await page
      .locator('.digits input')
      .evaluateAll((fields) => fields.every((f) => f.scrollWidth <= f.clientWidth + 1)),
  );
  await expect(page.locator('.distribution li')).toHaveCount(6);
  await expect(page.locator('.gauge strong')).toHaveText('6.0');
  await choose(page, 'my-juggler-6');
  await expect(page.locator('#reset-dialog')).toBeVisible();
  await page.tap('#reset-cancel');
  await expect(page.locator('#machine')).toHaveAttribute('data-machine', 'funky-juggler-2');
  await expect(page.locator('#games')).toHaveValue('99999');
  await choose(page, 'my-juggler-6');
  await page.tap('#reset-confirm');
  await page.waitForURL(site + '/my-juggler-6/');
  await expect(page.locator('#games')).toHaveValue('0');
});
test('ページ上端の背景とテーマ色はヘッダーに合わせ、本文の背景は画面下まで続く', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#282c2e');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 1200 });
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(40, 44, 46)');
    await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(40, 44, 46)');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(30, 33, 36)');
    assert.ok(await page.evaluate(() => document.body.getBoundingClientRect().bottom >= innerHeight));
  }
});
test('フッターは短いページで画面下端に揃い、長いページでは本文の後に続く', async (t) => {
  const { page } = await open(t, { isMobile: false });
  await page.goto(site + '/');
  await page.evaluate(() => document.fonts.ready);
  const positions = () =>
    page.evaluate(() => {
      const footer = document.querySelector('footer').getBoundingClientRect();
      const app = document.querySelector('.app-info').getBoundingClientRect();
      return { top: footer.top, bottom: footer.bottom, appBottom: app.bottom, height: innerHeight };
    });
  for (const [width, height] of [
    [1280, 1080],
    [390, 1800],
  ]) {
    await page.setViewportSize({ width, height });
    const box = await positions();
    assert.ok(Math.abs(box.bottom - height) < 1);
    assert.ok(box.top >= box.appBottom);
  }
  await page.setViewportSize({ width: 390, height: 760 });
  await page.locator('.app-info').evaluate((el) => {
    el.open = true;
  });
  const expanded = await positions();
  assert.ok(expanded.top > expanded.height);
  assert.ok(Math.abs(expanded.top - expanded.appBottom) < 1);
});

test('アプリ案内は名前と開閉アイコンだけを表示し、矢印は開閉時も右端の中央に揃う', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  const summary = page.locator('.app-info > summary');
  await expect(summary).toHaveText('overslot アプリ');
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const expanded of [false, true]) {
      const row = await summary.boundingBox();
      const arrow = await summary.locator('.icon path').boundingBox();
      assert.ok(Math.abs(arrow.y + arrow.height / 2 - row.y - row.height / 2) < 1);
      assert.ok(Math.abs(row.x + row.width - arrow.x - arrow.width) < 10);
      const transform = await summary.locator('.icon').evaluate((el) => getComputedStyle(el).transform);
      assert.equal(transform === 'none', !expanded);
      await summary.click();
    }
  }
});

test('ヘッダーはロゴのみ、アプリ案内からシミュレータとストアを確認できる', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  await expect(page.locator('header a')).toHaveCount(1);
  await expect(page.locator('header a')).toHaveAttribute('href', '/');
  await expect(page.locator('header button, header nav, .tool-title a')).toHaveCount(0);
  await expect(page.locator('.foot a')).toHaveText(['プライバシーポリシー', '利用規約']);
  await page.tap('.app-info > summary');
  await expect(page.locator('#download [data-store=apple]')).toBeVisible();
  await expect(page.locator('[data-store=google]')).toHaveAttribute(
    'href',
    'https://play.google.com/store/apps/details?id=ch.overpatch.juggler',
  );
  await expect(page.locator('[data-demo][aria-pressed=true]')).toHaveText('カウンター機能');
  await expect(page.locator('#screens > .demo-nav:first-child')).toBeVisible();
  await expect(page.locator('#demo-auto')).toContainText('ゲーム数は設定したペースで自動カウント');
  await expect(page.locator('#demo-auto')).toContainText('小役やボーナスはタップで記録');
  await expect(page.locator('#demo-auto')).toContainText('自分好みにカスタマイズ');
  await expect(page.locator('#demo-auto')).not.toContainText('簡易表示');
  await expect(page.locator('#demo-practice')).toBeHidden();
  await expect(page.locator('.demo-pane b')).toHaveText(['iOS専用']);
  await page.tap('[data-demo=practice]');
  await expect(page.locator('#demo-practice b')).toBeVisible();
  await expect(page.locator('#demo-practice img')).toBeVisible();
  await page.getByRole('button', { name: 'シミュレータ' }).tap();
  await expect(page.locator('#demo-simulator img')).toBeVisible();
  await expect(page.locator('#demo-simulator img')).toHaveAttribute('src', '/images/simulator.webp');
  await expect(page.locator('#demo-practice')).toBeHidden();

  await expect(page.locator('.code').first()).toBeHidden();
});
test('検索結果の抜粋から操作と未入力の推測値を除き、機種名と設定別確率を残す', async (t) => {
  const { page } = await open(t, { javaScriptEnabled: false });
  for (const machine of [undefined, ...machines]) {
    await page.goto(site + (machine ? '/' + machine.slug + '/' : '/'));
    const snippet = await page.locator('main').evaluate((main) => {
      const copy = main.cloneNode(true);
      copy
        .querySelectorAll('div[data-nosnippet], span[data-nosnippet], section[data-nosnippet]')
        .forEach((el) => el.remove());
      return copy.textContent;
    });
    assert.doesNotMatch(snippet, /—|リセット|キャンセル|戻す|\+1/);
    for (const entry of machines) assert.ok(snippet.includes(machineLabel(entry)));
    assert.ok(snippet.includes('設定別の確率'));
    for (const row of (machine ?? machines[0]).odds) {
      row.forEach((rate, i) => assert.ok(snippet.includes('1/' + rate.toFixed(i === 3 ? 2 : 1))));
    }
  }
});

test('JS無効時も機種の公表値とストアリンクが読める', async (t) => {
  const { page } = await open(t, { javaScriptEnabled: false });
  await page.goto(site + '/my-juggler-6/');
  await expect(page.locator('noscript p')).toContainText('JavaScript');
  await expect(page.locator('.reference .odds tr')).toHaveCount(6);
  await page.click('.app-info > summary');
  await expect(page.locator('[data-store=google]').first()).toBeVisible();
  await choose(page, 'funky-juggler-2');
  await page.waitForURL(site + '/funky-juggler-2/');
});
test('計測の同意と拒否、通信失敗時の計算、イベントに入力値を含めない', async (t) => {
  const { page, requests } = await open(t, { isMobile: false, viewport: { width: 1360, height: 900 } });
  await page.goto(site + '/?from=social&hidden=SECRET');
  await expect(page.locator('.code').first()).toBeHidden();
  await page.click('.app-info > summary');
  await expect(page.locator('.code').first()).toBeVisible();
  if (!(await page.locator('#consent').count())) {
    assert.equal(await page.evaluate(() => typeof window.dataLayer), 'undefined');
    return;
  }
  assert.equal(await page.evaluate(() => typeof window.dataLayer), 'undefined');
  await page.click('[data-choice=no]');
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  await page.reload();
  await expect(page.locator('#consent')).toBeHidden();
  assert.deepEqual(requests, []);
  await page.click('.privacy-settings');
  await page.click('[data-choice=yes]');

  await page.fill('#games', '56789');
  await page.fill('#BIG', '544');
  await page.fill('#REG', '321');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await page.fill('#grape', '8687');
  await page.fill('#grape', '8688');
  await expect(page.locator('.mean strong')).toBeVisible();
  await expect(page.locator('.mean strong')).not.toHaveText('—');
  await page.waitForFunction(() => window.dataLayer.filter((e) => e[1] === 'estimate_complete').length >= 1);
  await page.click('.app-info > summary');
  await page.waitForFunction(() => window.dataLayer.some((e) => e[1] === 'app_info_open'));
  await page.click('.app-info > summary');
  await page.click('.app-info > summary');
  await page.fill('#grape', '8689');
  await page.click('[data-demo=report]');
  await page.evaluate(() => document.addEventListener('click', (e) => e.preventDefault(), { once: true }));
  await page.locator('[data-store=google]').first().click();
  const events = await page.evaluate(() =>
    window.dataLayer.map((entry) => Array.from(entry)).filter((e) => e[0] === 'event'),
  );
  assert.deepEqual(
    events.map((e) => e[1]),
    ['page_view', 'landing_view', 'estimate_complete', 'app_info_open', 'demo_view', 'store_click'],
  );
  assert.equal(events[2][2].input_mode, 'manual');
  assert.equal(events[3][2].preceding_action, 'manual');
  assert.equal(events[4][2].screen, 'report');
  for (const [, , fields] of events.slice(2)) {
    assert.equal(fields.route, 'home');
    assert.equal(fields.machine, 'my-juggler-6');
  }

  assert.equal(events.at(-1)[2].preceding_action, 'demo');
  assert.equal(events.at(-1)[2].machine, 'my-juggler-6');
  assert.doesNotMatch(JSON.stringify(events), /56789|544|321|8687|8688|8689|SECRET/);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].startsWith('https://www.googletagmanager.com/gtag/js?'));
});

test('検索から機種を選んで同意した場合も、入口を引き継ぎ同意後の再入力だけを数える', async (t) => {
  const { page, requests } = await open(t);
  await page.goto(site + '/?secret=SECRET', { referer: 'https://www.google.co.jp/search?q=PRIVATE' });
  if (!(await page.locator('#consent').count())) return;
  await choose(page, 'neo-im-juggler-ex');
  await page.waitForURL(site + '/neo-im-juggler-ex/');
  await page.fill('#games', '6789');
  await page.fill('#BIG', '23');
  await page.fill('#REG', '24');
  await page.waitForTimeout(700);
  assert.deepEqual(requests, []);
  assert.equal(await page.evaluate(() => typeof window.dataLayer), 'undefined');
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify(sessionStorage)),
    /PRIVATE|SECRET|https:|6789/,
  );
  await page.click('[data-choice=yes]');
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  const events = () =>
    page.evaluate(() => window.dataLayer.filter((e) => e[0] === 'event').map((e) => [e[1], e[2]]));
  await page.click('.app-info > summary');
  await expect
    .poll(async () => (await events()).map((e) => e[0]))
    .toEqual(['page_view', 'landing_view', 'app_info_open']);
  const [, [, entry], [, opened]] = await events();
  assert.equal(entry.source, 'search');
  assert.equal(entry.entry_route, 'home');
  assert.equal(entry.route, 'neo-im-juggler-ex');
  assert.equal(opened.preceding_action, 'unknown');
  await page.fill('#REG', '25');
  const estimates = async () => (await events()).filter((e) => e[0] === 'estimate_complete');
  await expect.poll(async () => (await estimates()).length).toBe(1);
  await page.fill('#REG', '26');
  await page.click('[data-demo=report]');
  await page.evaluate(() => document.addEventListener('click', (e) => e.preventDefault(), { once: true }));
  await page.locator('[data-store=google]').first().click();
  assert.equal((await estimates()).length, 1);
  assert.doesNotMatch(JSON.stringify(await events()), /SECRET|PRIVATE|6789/);
  await choose(page, 'funky-juggler-2');
  await page.click('#reset-confirm');
  await page.waitForURL(site + '/funky-juggler-2/');
  await expect.poll(async () => (await events()).map((e) => e[0])).toEqual(['page_view']);
});

test('同意前の入力から600ミリ秒以内に許可しても遡って推測完了を送らない', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/?from=app');
  if (!(await page.locator('#consent').count())) return;
  await page.fill('#games', '3000');
  await page.fill('#BIG', '10');
  await page.evaluate(() => {
    const reg = document.querySelector('#REG');
    reg.value = '12';
    reg.dispatchEvent(new Event('input'));
    document.querySelector('[data-choice=yes]').click();
  });
  await page.waitForTimeout(700);
  const actions = () =>
    page.evaluate(() => window.dataLayer.filter((e) => e[0] === 'event').map((e) => e[1]));
  assert.deepEqual(await actions(), ['page_view', 'landing_view']);
  await page.click('[data-count=REG]');
  await page.click('.app-info > summary');
  await expect.poll(actions).toEqual(['page_view', 'landing_view', 'estimate_complete', 'app_info_open']);
  await page.click('.reset');
  await page.click('#reset-confirm');
  await page.fill('#games', '4000');
  await page.fill('#BIG', '11');
  await page.fill('#REG', '9');
  await expect
    .poll(actions)
    .toEqual(['page_view', 'landing_view', 'estimate_complete', 'app_info_open', 'estimate_complete']);
});

test('アプリ案内の初回展開と推測完了は着地ページと復元した機種を区別する', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/funky-juggler-2/');
  const summary = page.locator('.app-info > summary');
  await page.fill('#games', '3456');
  await page.fill('#BIG', '14');
  await page.goto(site + '/');
  await expect(page.locator('#machine')).toHaveAttribute('data-machine', 'funky-juggler-2');
  await summary.tap();
  if (!(await page.locator('#consent').count())) {
    assert.equal(await page.evaluate(() => typeof window.dataLayer), 'undefined');
    return;
  }
  await page.click('[data-choice=yes]');
  const actions = () =>
    page.evaluate(() =>
      window.dataLayer
        .filter((e) => ['estimate_complete', 'app_info_open'].includes(e[1]))
        .map((e) => [e[1], e[2].route, e[2].machine, e[2].preceding_action ?? '']),
    );
  // 同意前から開いていた案内を閉じるだけでは計測しない。
  await summary.tap();
  assert.deepEqual(await actions(), []);
  await page.fill('#REG', '9');
  await summary.tap();
  await expect.poll(actions).toEqual([
    ['estimate_complete', 'home', 'funky-juggler-2', ''],
    ['app_info_open', 'home', 'funky-juggler-2', 'manual'],
  ]);
  await page.goto(site + '/funky-juggler-2/');
  await expect(page.locator('.gauge strong')).not.toHaveText('—');
  await summary.press('Enter');
  await expect.poll(actions).toEqual([['app_info_open', 'funky-juggler-2', 'funky-juggler-2', 'direct']]);
  await page.click('.privacy-settings');
  await Promise.all([page.waitForEvent('load'), page.click('[data-choice=no]')]);
  await summary.tap();
  assert.equal(await page.evaluate(() => typeof window.dataLayer), 'undefined');
});

test('ぶどうの追加・訂正・未計測への変更が自動で反映される', async (t) => {
  const { page, requests } = await open(t);
  await page.goto(site + '/');
  await expect(page.locator('#grape')).toBeHidden();
  await page.fill('#games', '4000');
  await page.fill('#BIG', '16');
  await page.fill('#REG', '12');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await expect(page.locator('.actual').last()).toHaveText('未出現');
  await expect(page.locator('#start-games')).toBeEnabled();
  await expect(page.locator('#counted-games')).toHaveText('4,000G分');
  await page.fill('#grape', '６８０');
  await expect(page.locator('#grape')).toBeFocused();
  await expect(page.locator('#games')).toHaveValue('4000');
  await expect(page.locator('.reference .odds tr').first().locator('td').last()).toHaveText('1/5.91');
  await expect(page.locator('.actual').last()).toHaveText('1/5.88');
  await expect(page.locator('.high .percentage')).toHaveText('22.8%');
  await page.fill('#grape', '0');
  await expect(page.locator('.actual').last()).toHaveText('未出現');
  await page.fill('#grape', '3973');
  await expectEmptyEstimate(page);
  await expect(page.locator('#warning')).toContainText('超えています');
  await page.fill('#grape', '');
  await expect(page.locator('.actual').last()).toHaveText('未出現');
  await page.check('#bonus-only');
  await expect(page.locator('.high .percentage')).toHaveText('21.4%');
  await expect(page.locator('.actual').last()).toHaveText('未計測');
  await page.fill('#games', '4000');
  await page.fill('#BIG', '16');
  await page.fill('#REG', '12');
  await page.check('#with-grape');
  await page.fill('#grape', '680');
  await choose(page, 'funky-juggler-2');
  await page.click('#reset-cancel');
  await expect(page.locator('#games')).toHaveValue('4000');
  await expect(page.locator('#grape')).toHaveValue('680');
  await expect(page.locator('.range').last()).toHaveText('1/5.91〜1/5.67');

  await page.fill('#REG', '');
  await expect(page.locator('.actual').nth(1)).toHaveText('未出現');
  await expect(page.locator('#warning')).toBeEmpty();
  await page.tap('.reset');
  await page.tap('#reset-confirm');
  await expect(page.locator('#grape')).toHaveValue('0');

  await expect(page.locator('#start-data')).toBeVisible();
  assert.deepEqual(requests, []);
});

test('PCでは入力欄の隣で推測割合と確率を比較でき、打ち始めの値を保持する', async (t) => {
  const { page } = await open(t, {
    isMobile: false,
    hasTouch: false,
    viewport: { width: 1280, height: 800 },
  });
  await page.goto(site + '/');
  await page.evaluate(() => document.fonts.ready);
  const actual = page.locator('.comparison tr').first().locator('td');
  await expect(page.locator('.rates')).toBeHidden();
  await expect(actual.first()).toBeVisible();
  await page.fill('#games', '5200');
  await expect(actual).toHaveText(['未出現', '未出現', '未出現', '未計測']);
  await page.fill('#BIG', '19');
  await page.fill('#REG', '24');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await page.fill('#grape', '540');
  await expect(actual.last()).toHaveText('1/9.63');
  await page.fill('#start-games', '２０００');
  await expect(page.locator('#counted-games')).toHaveText('3,200G分');
  await expect(page.locator('.mean strong')).toHaveText('4.7');
  await expect(page.locator('.likelihood[data-high=true] b')).toHaveText('31.0%');
  await page.check('#bonus-only');
  await expect(page.locator('#grape')).toBeHidden();
  await expect(actual.last()).toHaveText('未計測');
  await page.check('#with-grape');
  await expect(page.locator('#grape')).toHaveValue('540');
  await expect(page.locator('#start-games')).toHaveValue('2000');
  await page.fill('#start-games', '');
  await expect(actual.last()).toHaveText('1/9.63');
  await page.fill('#start-games', '2000');
  await expect(page.locator('#start-games')).toHaveValue('2000');
  await expect(actual).toHaveText(['1/273.7', '1/216.7', '1/120.9', '1/5.93']);
  await expect(page.locator('.comparison .level')).toHaveText([
    '設定1未満',
    '設定6以上',
    '設定5〜6',
    '設定1未満',
  ]);
  for (const [width, height] of [
    [1280, 800],
    [1366, 768],
    [801, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#features')).toBeHidden();

    const positions = await page
      .locator('#current-fields input')
      .evaluateAll((fields) => fields.map((f) => f.getBoundingClientRect().top));
    assert.ok(Math.max(...positions) - Math.min(...positions) < 5, JSON.stringify(positions));
    const chart = await page.locator('#calculator').boundingBox();
    const table = await page.locator('.reference table').boundingBox();
    assert.ok(chart.x + chart.width < table.x && Math.abs(chart.y - table.y) < 50);
    assert.ok(Math.max(chart.y + chart.height, table.y + table.height) <= height);
  }
  await choose(page, 'funky-juggler-2');
  await page.click('#reset-confirm');
  await page.waitForURL(site + '/funky-juggler-2/');
  await page.fill('#games', '5200');
  await page.fill('#BIG', '19');
  await page.fill('#REG', '24');
  await expect(page.locator('.reference-model')).toHaveText('ファンキージャグラー2');
  await expect(page.locator('.odds td:not(.likelihood)').first()).toHaveText('1/266.4');
  await page.fill('#REG', '');
  await expect(actual.nth(1)).toHaveText('未出現');
  await page.fill('#games', '0');
  await expect(page.locator('.mean strong')).toHaveText('—');
  await expect(page.locator('.comparison td')).toHaveText(Array(8).fill('—'));
  await page.click('.reset');
  await page.click('#reset-confirm');
  await page.check('#bonus-only');
  await expect(actual.last()).toHaveText('—');
});

test('カウントは指定項目だけを増やし、連打を順に戻せる。加算で打ち始めは変わらない', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  const add = (id) => page.locator('[data-count=' + id + ']');
  const undo = page.locator('#undo-count');
  await expect(add('grape')).toBeHidden();
  await page.check('#with-grape');
  await expect(page.locator('#start-data')).toBeVisible();
  await page.fill('#games', '5200');
  await page.fill('#BIG', '19');
  await page.fill('#REG', '24');
  await page.fill('#start-games', '2000');
  await expect(page.locator('#start-games')).toHaveValue('2000');
  await page.fill('#grape', '538');
  const target = await add('grape').boundingBox();
  const row = await page.locator('.grape-row .grape').boundingBox();
  assert.ok(target.height >= 56 && target.width >= row.width - 1 && target.y >= row.y + row.height);
  await add('grape').tap();
  await add('grape').tap();
  await expect(page.locator('#grape')).toHaveValue('540');
  await expect(page.locator('.actual').last()).toHaveText('1/5.93');
  await add('BIG').tap();
  await add('REG').tap();
  await expect(page.locator('#BIG')).toHaveValue('20');
  await expect(page.locator('#REG')).toHaveValue('25');
  await expect(page.locator('#games')).toHaveValue('5200');
  await add('games').tap();
  await expect(page.locator('#games')).toHaveValue('5300');
  await expect(page.locator('#counted-games')).toHaveText('3,300G分');
  await expect(page.locator('#start-data')).toBeVisible();
  await expect(page.locator('#start-games')).toHaveValue('2000');
  for (let i = 0; i < 4; i++) await undo.tap();
  await expect(page.locator('#grape')).toHaveValue('539');
  await expect(page.locator('#BIG')).toHaveValue('19');
  await expect(page.locator('#REG')).toHaveValue('24');
  await expect(page.locator('#games')).toHaveValue('5200');
  await page.fill('#grape', '500');
  await expect(undo).toBeHidden();
  await add('grape').tap();
  await page.check('#bonus-only');
  await expect(undo).toBeHidden();
  await page.check('#with-grape');
  await expect(page.locator('#grape')).toHaveValue('501');
  await expect(page.locator('#start-data')).toBeVisible();
});

test('PCの加算は初期値0・上限・不正入力・リセットを扱い、キーボードでも使える', async (t) => {
  const { page } = await open(t, {
    viewport: { width: 1280, height: 800 },
    isMobile: false,
    hasTouch: false,
  });
  await page.goto(site + '/');
  const add = page.locator('[data-count=BIG]');
  await add.click();
  await expect(page.locator('#BIG')).toHaveValue('1');
  await page.click('.reset');
  await page.click('#reset-confirm');
  await expect(page.locator('#undo-count')).toBeHidden();
  await add.press('Enter');
  await expect(page.locator('#BIG')).toHaveValue('1');
  await page.click('#undo-count');
  await expect(page.locator('#BIG')).toHaveValue('0');
  const plus100 = page.getByRole('button', { name: '総ゲーム数を100増やす' });
  await expect(plus100).toHaveText('+100');
  await page.fill('#games', '99900');
  await expect(plus100).toBeDisabled();
  await page.fill('#games', '99899');
  await plus100.click();
  await expect(page.locator('#games')).toHaveValue('99999');
  await expect(plus100).toBeDisabled();
  await page.click('#undo-count');
  await expect(page.locator('#games')).toHaveValue('99899');
  await page.fill('#games', '9,999');
  await page.click('[data-count=games]');
  await expect(page.locator('#games')).toHaveValue('10099');
  await page.fill('#BIG', '998');
  await page.fill('#REG', '0');
  await add.click();
  await expect(add).toBeDisabled();
  await expect(page.locator('#BIG')).toHaveValue('999');
  await page.click('#undo-count');
  await expect(add).toBeEnabled();
  await page.fill('#BIG', '12x');
  await expect(page.locator('#BIG')).toHaveValue('998');
  await expect(add).toBeEnabled();
  await page.fill('#BIG', '10');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  await expect(page.locator('#start-data')).toBeVisible();
  await page.click('[data-count=grape]');
  await expect(page.locator('#grape')).toHaveValue('1');
  await expect(page.locator('.comparison tr').first().locator('td').last()).toHaveText('1/10099.00');
});

test('リセットは加算の取り消しから離し、キャンセル時は入力と履歴を保つ', async (t) => {
  const { page } = await open(t, { isMobile: false, hasTouch: false });
  await page.goto(site + '/');
  await page.check('#with-grape');
  await page.fill('#games', '5200');
  await page.fill('#BIG', '19');
  await page.fill('#REG', '24');
  await page.fill('#start-games', '2000');
  await page.fill('#grape', '539');
  await page.click('[data-count=games]');
  const undo = page.locator('#undo-count');
  const reset = page.locator('.reset');
  await expect(undo).toHaveText('100G戻す');
  await page.click('[data-count=grape]');
  await expect(undo).toHaveText('ぶどうを1回戻す');
  for (const width of [320, 390, 801, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const a = await reset.boundingBox(),
      b = await undo.boundingBox();
    assert.ok(a.height >= 44 && b.height >= 44 && b.y - (a.y + a.height) > 70);
    await reset.click();
    await expect(page.locator('#reset-cancel')).toBeFocused();
    await expect(page.locator('#reset-description')).toContainText('ぶどう');
    if (width === 320 || width === 1280) await page.keyboard.press('Escape');
    else await page.click('#reset-cancel');
    await expect(page.locator('#reset-dialog')).toBeHidden();
    await expect(page.locator('#grape')).toHaveValue('540');
    await expect(page.locator('#start-games')).toHaveValue('2000');
    await expect(page.locator('#games')).toHaveValue('5300');
  }
  await undo.click();
  await expect(page.locator('#grape')).toHaveValue('539');
  await expect(undo).toHaveText('100G戻す');
  await page.check('#bonus-only');
  await reset.click();
  await expect(page.locator('#reset-description')).toContainText('打ち始め');
  await page.click('#reset-confirm');
  await expect(page.locator('#games')).toBeFocused();
  await expect(undo).toBeHidden();
  await expect(page.locator('#bonus-only')).toBeChecked();
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  for (const field of await page.locator('#calculator input[inputmode=numeric]').all())
    await expect(field).toHaveValue('0');
  await expect(page.locator('.mean strong')).toHaveText('—');
});

test('直近の1件だけを復元し、計算・機種・打ち始め・0回を維持する', async (t) => {
  const { page, requests } = await open(t);
  await page.goto(site + '/');
  await expect(page.locator('#games')).toHaveValue('0');
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await choose(page, 'funky-juggler-2');
  await page.check('#with-grape');
  await page.fill('#games', '５１００');
  await page.fill('#BIG', '19');
  await page.reload();
  await expect(page.locator('#machine')).toHaveAttribute('data-machine', 'funky-juggler-2');
  await expect(page.locator('.reference .odds td:not(.likelihood)').first()).toHaveText('1/266.4');
  await expect(page.locator('.reference-model')).toHaveText('ファンキージャグラー2');
  await expect(page.locator('#games')).toHaveValue('5100');
  await expect(page.locator('#REG')).toHaveValue('0');
  await expect(page.locator('.actual').nth(1)).toHaveText('未出現');
  await expect(page.locator('#with-grape')).toBeChecked();
  await page.fill('#REG', '24');
  await page.fill('#start-games', '2000');
  await page.fill('#grape', '０');
  await page.reload();
  await expect(page.locator('#start-data')).toBeVisible();
  await expect(page.locator('.actual').last()).toHaveText('未出現');
  await page.fill('#grape', '539');
  await page.click('[data-count=games]');
  await page.click('[data-count=grape]');
  await page.click('[data-count=grape]');
  await page.click('#undo-count');
  const mean = await page.locator('.gauge strong').textContent();
  await page.reload();
  await expect(page.locator('#games')).toHaveValue('5200');
  await expect(page.locator('#grape')).toHaveValue('540');
  await expect(page.locator('#counted-games')).toHaveText('3,200G分');
  await expect(page.locator('#start-games')).toHaveValue('2000');
  await expect(page.locator('.actual').last()).toHaveText('1/5.93');
  await expect(page.locator('.gauge strong')).toHaveText(mean);
  await expect(page.locator('.restored-note')).toHaveText('前回の入力');
  await expect(page.locator('#undo-count')).toBeHidden();
  const stored = await page.evaluate(() => Object.values(localStorage));
  assert.equal(stored.length, 1);
  assert.deepEqual(JSON.parse(stored[0]), {
    machine: 'funky-juggler-2',
    current: ['5200', '19', '24'],
    startGames: '2000',
    grape: '540',
    withGrape: true,
  });
  await page.check('#bonus-only');
  await page.reload();
  await expect(page.locator('#bonus-only')).toBeChecked();
  await expect(page.locator('.actual').last()).toHaveText('未計測');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('2000');
  await page.fill('#start-games', '');
  await page.reload();
  await expect(page.locator('#start-games')).toHaveValue('0');
  await expect(page.locator('#counted-games')).toHaveText('5,200G分');
  await page.click('.reset');
  await page.click('#reset-cancel');
  await page.reload();
  await expect(page.locator('#grape')).toHaveValue('540');
  await page.click('.reset');
  await page.click('#reset-confirm');
  await page.reload();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await expect(page.locator('#games')).toHaveValue('0');
  assert.deepEqual(requests, []);
});

test('別機種のページ閲覧は保存内容を変えず、別機種の実入力で1件を置き換える', async (t) => {
  const { page } = await open(t, { isMobile: false, viewport: { width: 1280, height: 800 } });
  await page.goto(site + '/my-juggler-6/');
  await page.fill('#games', '4123');
  await page.fill('#BIG', '19');
  await page.fill('#REG', '13');
  await page.goto(site + '/funky-juggler-2/');
  await expect(page.locator('#games')).toHaveValue('0');

  await page.goto(site + '/');
  await expect(page.locator('#games')).toHaveValue('4123');
  await page.goto(site + '/funky-juggler-2/');
  await page.fill('#games', '3344');
  await page.fill('#BIG', '12');
  await page.fill('#REG', '11');
  await page.reload();
  await expect(page.locator('#games')).toHaveValue('3344');
  await expect(page.locator('.comparison tr').first().locator('td').first()).toHaveText('1/278.7');
  await page.goto(site + '/my-juggler-6/');
  await expect(page.locator('#games')).toHaveValue('0');
  await page.goto(site + '/');
  await expect(page.locator('#games')).toHaveValue('3344');
  await expect(page.locator('#machine')).toHaveAttribute('data-machine', 'funky-juggler-2');
  assert.equal(await page.evaluate(() => localStorage.length), 1);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /4123/);
});

test('保存データの破損やストレージ拒否でも推測できる', async (t) => {
  const { page } = await open(t);
  await page.goto(site + '/');
  await page.evaluate(() => localStorage.setItem('overslot-juggler-input-v1', '{bad'));
  await page.reload();
  await expect(page.locator('#games')).toHaveValue('0');
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    }),
  );
  await page.reload();
  await page.fill('#games', '4000');
  await page.fill('#BIG', '16');
  await page.fill('#REG', '12');
  await expect(page.locator('#storage-notice')).toContainText('保存できません');
  await expect(page.locator('.gauge strong')).toHaveText('3.2');
  await page.click('.reset');
  await page.click('#reset-confirm');
  await expect(page.locator('#games')).toHaveValue('0');
});

test('表示幅を変えても配色と書体が共通で、最大桁数のカウンターが収まる', async (t) => {
  const { page } = await open(t, { isMobile: false, hasTouch: false });
  await page.goto(site + '/');
  await page.check('#with-grape');
  await expect(page.locator('#start-games')).toHaveValue('0');
  for (const [id, value] of [
    ['games', '99999'],
    ['BIG', '999'],
    ['REG', '999'],
    ['start-games', '10000'],
    ['grape', '12200'],
  ])
    await page.fill('#' + id, value);
  await page.locator('#grape').blur();
  await page.evaluate(() => document.fonts.ready);
  let baseline;
  for (const width of [390, 320, 768, 800, 801, 900, 1001, 1280, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    const result = await page.evaluate(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      return {
        theme: [
          'html',
          '.header',
          '#machine',
          '#current-fields .counters',
          '#games',
          '#BIG',
          '#REG',
          '#grape',
          '[data-count=games]',
          '[data-count=grape]',
        ].map((selector) => {
          const { backgroundColor, color, fontFamily } = style(selector);
          return [backgroundColor, color, fontFamily];
        }),
        clipped: [...document.querySelectorAll('#current-fields input,#start-games,#grape')]
          .filter((f) => f.scrollWidth > f.clientWidth + 1)
          .map((f) => f.id),
      };
    });
    baseline ??= result.theme;
    assert.deepEqual(result.theme, baseline, 'theme at ' + width);
    assert.deepEqual(result.clipped, [], 'digits at ' + width);
    await expect(page.locator('#games')).toHaveValue('99999');
    await expect(page.locator('#grape')).toHaveValue('12200');
  }
});
