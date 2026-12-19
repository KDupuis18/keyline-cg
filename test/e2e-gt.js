/* vMix GT import end-to-end: reads test/fixtures/sample-gt.gtzip (an original title in the real GT package
   format), converts it in the running app, renders it and drives it like an operator would.
   Run: xvfb-run -a node test/e2e-gt.js   (rebuild the fixture with node test/fixtures/make-gt-fixture.js) */
'use strict';
const { _electron: electron } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('  ✔ ' + name); } catch (e) { fail++; console.log('  ✘ ' + name + '\n    ' + String(e.stack || e).split('\n').slice(0, 4).join('\n    ')); } }
const tcp = txt => new Promise((res, rej) => { const s = net.connect(7788, '127.0.0.1', () => { s.end(txt); setTimeout(res, 300); }); s.on('error', rej); });

(async () => {
  fs.rmSync(path.join(os.homedir(), '.config', 'Keyline CG Studio'), { recursive: true, force: true });
  const pkg = await require('../src/titlepkg').readTitlePackage(path.join(__dirname, 'fixtures', 'sample-gt.gtzip'));
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'] });
  const errors = [];
  const win = await app.firstWindow();
  win.on('pageerror', e => errors.push(e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await win.waitForFunction(() => window.__kl);

  console.log('GT package reading');
  await test('UTF-16 document.xml and extension-less GUID images are recognised', () => {
    assert.match(pkg.entries.find(e => e.path === 'document.xml').text, /^<\?xml/);
    assert.strictEqual(pkg.entries.filter(e => e.dataUri && e.dataUri.startsWith('data:image/png')).length, 6);
  });
  const r = await win.evaluate(pkg => {
    const out = GTImport.convert(pkg);
    out.scenes.forEach(s => __kl.P.scenes.push(s));
    const view = s => ({ name: s.name, layer: s.layer, tl: s.tl, objs: Object.fromEntries(s.objects.map(o => [o.name, { type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, vis: o.visible, alpha: o.alpha, pub: o.published, mask: o.mask ? s.objects.find(m => m.id === o.mask)?.name : null, rot: o.rotation, onChange: o.onChange || null, keys: Object.keys(o.keys || {}).sort(), p: o.p }])) });
    return { warnings: out.warnings, scenes: out.scenes.map(view) };
  }, pkg);
  const [main, page] = r.scenes;
  const O = main.objs;

  console.log('Conversion');
  await test('main scene plus a separate scene for the hidden Page1 layer', () => {
    assert.strictEqual(r.scenes.length, 2);
    assert.strictEqual(main.name, 'SAMPLE-GT'); assert.strictEqual(page.name, 'SAMPLE-GT · PAGE1'); assert.strictEqual(page.layer, 11);
    assert.ok(!('Batter' in O)); assert.ok('Batter' in page.objs);
  });
  await test('nested layer coordinates become absolute', () => {
    assert.deepStrictEqual([O.HomeScore.x, O.HomeScore.y, O.HomeScore.w, O.HomeScore.h], [230, 90, 90, 100]);
    assert.deepStrictEqual([page.objs.Batter.x, page.objs.Batter.y], [120, 905]);
  });
  await test('gradient fills, bitmap fills, rotation, opacity, visibility', () => {
    const bar = page.objs.BarBg.p; assert.strictEqual(bar.fill, '#203060'); assert.strictEqual(bar.fill2, '#101830'); assert.strictEqual(bar.angle, 180); assert.strictEqual(bar.radius, 6);
    assert.strictEqual(O.Plate.type, 'image', 'bitmap-filled rectangle becomes an image');
    assert.match(O.Plate.p.src, /^data:image\/png/);
    assert.strictEqual(O.Diamond.rot, 45);
    assert.strictEqual(O['Bottom Arrow'].vis, false); assert.strictEqual(O['Bottom Arrow'].alpha, 50);
  });
  await test('text: font, size, weight, colour, alignment, outline; size from box when FontSize is missing', () => {
    const p = O.HomeScore.p;
    assert.deepStrictEqual([p.font, p.size, p.weight, p.color, p.align, p.valign, p.strokeW, p.strokeColor], ['Barlow Condensed', 70, 700, '#ffcc00', 'center', 'center', 1, '#000000'], JSON.stringify([p.font, p.size, p.weight, p.color, p.align, p.valign, p.strokeW, p.strokeColor]));
    assert.strictEqual(O['Outs#'].p.size, 32.8);
    assert.strictEqual(O.Label.p.squeeze, false, 'AutoSize=Width does not squeeze');
  });
  await test('DataFlags: Hidden labels are not published, other text and images are', () => {
    assert.strictEqual(O.Label.pub, false); assert.strictEqual(O.HomeScore.pub, true); assert.strictEqual(O['First Base'].pub, true); assert.strictEqual(O['Team Logo'].pub, true);
  });
  await test('masks and shadow effects', () => {
    assert.strictEqual(O['Team Logo'].mask, 'Plate');
    const p = O['Team Logo'].p; assert.deepStrictEqual([p.shadowOn, p.shadowBlur, p.shadowDist, p.shadowAngle], [true, 6, 5, 37]);
  });
  await test('image sequence only for images a storyboard plays (3 frames), duplicates elsewhere stay images', () => {
    assert.strictEqual(O.Wipe.type, 'sequence'); assert.strictEqual(O.Wipe.p.frames.length, 3); assert.deepStrictEqual(O.Wipe.keys, ['seq']);
    assert.strictEqual(O.Plate.type, 'image');
  });
  await test('storyboards: centre reveal on a layer animates a mask box; reveal and fade on objects', () => {
    assert.deepStrictEqual(O['Bug (layer)'].keys, ['w', 'x']); assert.strictEqual(O['Bug (layer)'].vis, false);
    assert.strictEqual(O.HomeScore.mask, 'Bug (layer)', 'layer children are clipped by the layer box');
    assert.strictEqual(O['Team Logo'].mask, 'Plate'); assert.strictEqual(O.Plate.mask, 'Bug (layer)', 'masks chain up to the layer');
    assert.deepStrictEqual(O.Sponsor.keys, ['alpha', 'clipR']);
    assert.deepStrictEqual(main.tl, { fps: 30, pause: 45, end: 90 });
    assert.deepStrictEqual(page.objs.Batter.keys, ['y']); assert.deepStrictEqual(page.objs['Bar (layer)'].keys, ['h']);
  });
  await test('data-change storyboards become cross-fades', () => { assert.strictEqual(O.HomeScore.onChange, 'fade'); assert.strictEqual(O['First Base'].onChange, 'fade'); });
  await test('no warnings beyond the page note', () => assert.deepStrictEqual(r.warnings.filter(w => !/imported as its own scene/.test(w)), []));

  console.log('Rendering and operation');
  await test('renders: hidden before the reveal, fully drawn at the pause point, gone after the end', async () => {
    const vis = await win.evaluate(() => {
      const sc = __kl.P.scenes.find(s => s.name === 'SAMPLE-GT');
      const st = document.createElement('div'); st.className = 'stage'; st.style.cssText = 'position:fixed;left:0;top:0;z-index:9999'; document.body.append(st);
      const p = new KL.Player(st, sc, {});
      const scoreClip = f => { p.seek(f); return document.querySelector(`.stage .go[data-id="${sc.objects.find(o => o.name === 'HomeScore').id}"]`).style.clipPath; };
      const seq = f => { p.seek(f); return document.querySelector(`.stage .go[data-id="${sc.objects.find(o => o.name === 'Wipe').id}"] img`).src; };
      const r = { c0: scoreClip(0), c45: scoreClip(45), c90: scoreClip(90), s0: seq(0), s15: seq(15), s30: seq(30) };
      st.remove(); return r;
    });
    // at frame 0 the layer box has zero width, so the score is fully clipped; at the pause it is uncovered
    // left + right inset >= the score's 90 px width means it is fully hidden
    // Chromium shortens inset() like CSS margins: 1–4 values (top right bottom left)
    const lr = s => { if (!s) return 0; const m = s.match(/inset\(([^)]*)\)/); if (!m) throw new Error('clip ' + s); const v = m[1].trim().split(/\s+/).map(parseFloat); const [t, r, b, l] = [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]]; void t; void b; return r + l; };
    assert.ok(lr(vis.c0) >= 90, vis.c0); assert.strictEqual(lr(vis.c45), 0, vis.c45); assert.ok(lr(vis.c90) >= 90, vis.c90);
    assert.notStrictEqual(vis.s0, vis.s15); assert.notStrictEqual(vis.s15, vis.s30);
  });
  await win.keyboard.press('F4'); await sleep(300);
  const take = await win.evaluate(() => { const sc = __kl.P.scenes.find(s => s.name === 'SAMPLE-GT'); __kl.ui.selTake = null; __kl.act.addTakeCur && 0; const t = { id: 'gt1', num: 2001, sceneId: sc.id, name: 'Scorebug', layer: 10, channel: 1, transition: 'cut', dur: 0, data: {} }; __kl.P.takes.push(t); return t.num; });
  await test('vMix-style field names over RossTalk: .Text, .Source and .Visible', async () => {
    await tcp(`SEQI ${take}\r\n`); await sleep(400);
    await tcp(`SETDATA ${take}:HomeScore.Text:07\r\nSETDATA ${take}:First Base.Visible:false\r\nSETDATA ${take}:Bottom Arrow.Visible:true\r\n`); await sleep(700);
    const st = await win.evaluate(() => { const L = __kl.programs[1].layers[10]; const names = new Set([...L.el.querySelectorAll('.go')].map(e => __kl.P.scenes.find(s => s.name === 'SAMPLE-GT').objects.find(o => o.id === e.dataset.id)?.name)); return { score: [...L.el.querySelectorAll('.go-text')].map(e => e.textContent), first: names.has('First Base'), arrow: names.has('Bottom Arrow') }; });
    assert.ok(st.score.includes('07'), st.score.join()); assert.strictEqual(st.first, false); assert.strictEqual(st.arrow, true);
  });
  await test('score change on air cross-fades (old value fades out over the new one)', async () => {
    const r2 = await win.evaluate(async n => { __kl.handleControl(`SETDATA ${n}:HomeScore.Text:08`); await new Promise(r => setTimeout(r, 80)); const L = __kl.programs[1].layers[10].el; const mid = [...L.querySelectorAll('.go-text')].map(e => e.textContent); await new Promise(r => setTimeout(r, 600)); return { mid, after: [...L.querySelectorAll('.go-text')].map(e => e.textContent) }; }, take);
    assert.ok(r2.mid.includes('07') && r2.mid.includes('08'), 'both values during the fade: ' + r2.mid.join());
    assert.ok(!r2.after.includes('07') && r2.after.includes('08'), r2.after.join());
  });
  await test('Template Data: Show checkbox and +/− counter buttons', async () => {
    await win.evaluate(() => { __kl.ui.selTake = 'gt1'; __kl.ui.tiTab = 'data'; document.querySelector('#rundown tr[data-id="gt1"] td')?.click(); });
    await sleep(300);
    const row = win.locator('#tiBody .k', { hasText: 'HomeScore' });
    assert.strictEqual(await row.count(), 1);
    const plus = win.locator('#tiBody .krow').filter({ has: win.locator('button[title="Add 1"]') }).first().locator('button[title="Add 1"]');
    assert.strictEqual(await win.locator('#tiBody .krow input.in').first().inputValue(), '08');
    await plus.click(); await sleep(200); await plus.click(); await sleep(200);
    assert.strictEqual(await win.evaluate(() => { const sc = __kl.P.scenes.find(s => s.name === 'SAMPLE-GT'); return __kl.P.takes.find(t => t.id === 'gt1').data[sc.objects.find(o => o.name === 'HomeScore').id].text; }), '10');
    const fb = win.locator('#tiBody .k', { hasText: 'First Base' }).locator('input[type=checkbox]');
    assert.strictEqual(await fb.isChecked(), false);
    await fb.check(); await sleep(400);
    assert.strictEqual(await win.evaluate(() => [...__kl.programs[1].layers[10].el.querySelectorAll('.go-img')].length >= 3), true);
  });
  await test('no renderer errors', () => assert.deepStrictEqual(errors, []));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
