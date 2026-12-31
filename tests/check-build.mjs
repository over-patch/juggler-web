import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { machineLabel, machines, pages as paths } from '../src/data/machines.ts';
const base = 'https://juggler.overpatch.dev';
const read = (path) => readFileSync('dist' + path, 'utf8');
// 日本語は端末の標準書体を使い、配信するフォントはカウンターの数字だけにする。
const fonts = readdirSync('dist/_astro').filter((file) => /\.(woff2?|ttf|otf)$/i.test(file));
assert.equal(fonts.length, 1);
assert.match(fonts[0], /^DSEG7Classic-Bold\..+\.woff2$/);
assert.equal(read('/CNAME').trim(), new URL(base).hostname);
const sitemap = read('/sitemap.xml');
assert.ok(read('/robots.txt').includes('Sitemap: ' + base + '/sitemap.xml'));
assert.deepEqual(
  [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]).sort(),
  paths.map((p) => base + p).sort(),
);
assert.ok(!existsSync('dist/audio-count/index.html'));
assert.ok(!existsSync('dist/privacy/web/index.html'));
const titles = new Set(),
  descriptions = new Set();
for (const path of [...paths, '/404.html']) {
  const html = read(path.endsWith('/') ? path + 'index.html' : path);
  const title = html.match(/<title>(.+?)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.ok(title && description && !titles.has(title) && !descriptions.has(description), path);
  assert.doesNotMatch(html, /入力例|href="\/audio-count\//);
  if (html.includes('id="calculator"')) {
    assert.doesNotMatch(html, /[0-9０-９]+機種/);
    assert.ok(html.includes('property="og:description" content="' + description + '"'));
    assert.ok(html.includes('property="og:url" content="' + base + path + '"'));
    if (path === '/') {
      assert.equal(title, 'ジャグラー設定判別ツール｜overslot');
      assert.match(description, /総ゲーム数・BB・RB.*ぶどう.*保存/);
      const structured = html.match(/<script type="application\/ld\+json">(.+?)<\/script>/s);
      const graph = JSON.parse(structured[1])['@graph'];
      const site = graph.find((entry) => entry['@type'] === 'WebSite');
      assert.equal(site.url, base + '/');
      assert.equal(site.name, 'overslot');
      const list = graph.find((entry) => entry['@type'] === 'ItemList');
      assert.deepEqual(
        list.itemListElement.map(({ name, position, url }) => [name, position, url]),
        machines.map((machine, i) => [machineLabel(machine), i + 1, base + '/' + machine.slug + '/']),
      );
      assert.deepEqual(graph.map((entry) => entry['@type']).sort(), ['ItemList', 'WebSite']);
    } else {
      const machine = machines.find((m) => path === '/' + m.slug + '/');
      const titleName = machine.group?.title ?? machine.name;
      assert.ok(title.startsWith(titleName + ' 設定判別ツール'));
      if (machine.group) {
        const caption = html.match(/<caption>(.*?)<\/caption>/s)?.[1];
        const fullNames =
          machine.slug === 'neo-im-juggler-ex'
            ? 'ネオアイムジャグラーEX・アイムジャグラーEX'
            : 'マイジャグラーⅥ・マイジャグラーⅤ';
        assert.ok(caption?.includes(fullNames), path + ' table caption');
        assert.ok(description.includes(machine.name + 'と' + machine.group.previous));
        assert.match(description, /共通の設定判別ツール/);
      }
      assert.ok(description.includes(machine.alias));
      const rates = description.match(/1\/\d+\.\d+/g);
      assert.ok(rates?.length, path);
      const table = html.match(/<tbody class="odds">(.+?)<\/tbody>/s)[1];
      for (const rate of rates) assert.ok(table.includes('>' + rate + '<'), path + ' ' + rate);
    }
    for (const { slug } of machines) {
      assert.ok(html.includes('href="/' + slug + '/"'), 'missing machine link on ' + path);
    }
  }
  const legal = path === '/privacy/' || path === '/terms/';
  assert.doesNotMatch(html, /手動カウント|音声カウントの対応機種|途中からぶどうを数えるとき|無料版とPro/);
  if (legal) {
    assert.match(html, /2027年01月01日/);
    assert.ok(description.includes('ジャグラー設定推測 - overslot'));
    assert.doesNotMatch(html, /ハナハナ|共通で適用|Loop Logic/);
    assert.doesNotMatch(html, /class="wrap app-info"|data-store=|over-patch.github.io/);
  } else assert.doesNotMatch(html, /利用条件|お問い合わせ|mailto:/);
  assert.match(html, /href="\/privacy\/">プライバシーポリシー/);
  assert.match(html, /href="\/terms\/">利用規約/);
  const header = html.match(/<header[^>]*>(.*?)<\/header>/s)?.[1];
  assert.ok(header?.includes('class="brand"'));
  assert.doesNotMatch(header, /<nav|<button|使い方|アプリ/);
  titles.add(title);
  descriptions.add(description);
  assert.ok(html.includes('property="og:title" content="' + title + '"'));
  assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
  if (path === '/404.html') assert.match(html, /name="robots" content="noindex"/);
  else assert.ok(html.includes('rel="canonical" href="' + base + path + '"'), path);
  for (const [, ref] of html.matchAll(/ (?:href|src)="([^"]+)"/g)) {
    const url = new URL(ref.replaceAll('&amp;', '&'), base + path);
    if (url.origin !== base) continue;
    const file = url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '');
    assert.ok(existsSync('dist' + file), path + ' → ' + ref);
    if (url.hash)
      assert.ok(
        read(file).includes('id="' + decodeURIComponent(url.hash.slice(1)) + '"'),
        path + ' → ' + ref,
      );
  }
  if (legal) continue;
  for (const store of ['apple', 'google']) {
    const links = [...html.matchAll(new RegExp('<a href="([^"]+)" data-store="' + store + '"', 'g'))];
    assert.equal(links.length, 1, path + ' → ' + store);
    for (const [, url] of links) {
      const href = url.replaceAll('&amp;', '&');
      const { origin, pathname, searchParams: q } = new URL(href);
      const svg = await QRCode.toString(href, { type: 'svg', margin: 4 });
      assert.ok(html.includes(svg.trim()), path + ' → ' + store + ' QR');
      if (store === 'apple') {
        assert.equal(origin + pathname, 'https://apps.apple.com/jp/app/id6744125011');
        if (q.has('pt')) assert.equal(q.get('ct'), 'juggler_web_v1');
      } else {
        assert.equal(origin + pathname, 'https://play.google.com/store/apps/details');
        assert.equal(q.get('id'), 'ch.overpatch.juggler');
        assert.equal(url, 'https://play.google.com/store/apps/details?id=ch.overpatch.juggler');
      }
    }
  }
}
console.log('静的HTML、サイトマップ、内部リンク、ストアURLを確認しました');
