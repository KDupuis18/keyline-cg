/* vMix title import (GT Title Designer .gtzip/.gtxml and legacy WPF .xaml titles).
   The parser is tolerant: it walks the XML, accumulates container offsets, and maps
   text / image / shape elements onto Keyline objects. Named fields become published fields. */
(function () {
  'use strict';
  const W = 1920, H = 1080;

  const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', transparent: 'rgba(0,0,0,0)' };
  function color(v) {
    if (!v) return null;
    v = String(v).trim();
    if (/^#[0-9a-f]{8}$/i.test(v)) { // XAML #AARRGGBB
      const a = parseInt(v.slice(1, 3), 16) / 255;
      const r = parseInt(v.slice(3, 5), 16), g = parseInt(v.slice(5, 7), 16), b = parseInt(v.slice(7, 9), 16);
      return a >= 0.999 ? '#' + v.slice(3).toLowerCase() : `rgba(${r},${g},${b},${a.toFixed(3)})`;
    }
    if (/^#[0-9a-f]{6}$/i.test(v) || /^#[0-9a-f]{3}$/i.test(v)) return v.toLowerCase();
    if (/^\d+\s*,\s*\d+\s*,\s*\d+/.test(v)) { const p = v.split(',').map(s => +s.trim()); return p.length > 3 ? `rgba(${p[0]},${p[1]},${p[2]},${(p[3] > 1 ? p[3] / 255 : p[3])})` : `rgb(${p[0]},${p[1]},${p[2]})`; }
    return NAMED[v.toLowerCase()] || null;
  }
  const num = v => { if (v == null || v === '' || v === 'Auto' || v === 'NaN') return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
  const attr = (el, ...names) => {
    for (const n of names) {
      if (el.hasAttribute(n)) return el.getAttribute(n);
      const ln = n.toLowerCase();
      for (const a of el.attributes) if (a.name.toLowerCase() === ln || a.localName.toLowerCase() === ln) return a.value;
    }
    // property-element syntax: <TextBlock.Foreground>…</TextBlock.Foreground>
    for (const c of el.children) {
      const ln = c.localName.toLowerCase();
      for (const n of names) if (ln.endsWith('.' + n.toLowerCase())) {
        const brush = c.firstElementChild;
        if (brush) return brush.getAttribute('Color') || brush.getAttribute('ImageSource') || brush.textContent;
        return c.textContent;
      }
    }
    return null;
  };

  const TEXT_TAGS = /text|label|title|caption/;
  const IMAGE_TAGS = /image|picture|logo|media|video/;
  const SHAPE_TAGS = /^(rectangle|rect|border|shape|ellipse|colour|color|fill|solid|box|quad|background|path|polygon)$/;
  const SKIP_TAGS = /^(resources|storyboard|triggers|eventtrigger|beginstoryboard|animation|keyframe|doubleanimation|coloranimation|transform|rendertransform|layouttransform|effect|dropshadoweffect|gradientstop|lineargradientbrush|solidcolorbrush|imagebrush|style|setter|template|columndefinitions|rowdefinitions|columndefinition|rowdefinition|meta|metadata|settings|transitions)$/;

  function parseDoc(xmlText) {
    // the text is already decoded; a leftover encoding="utf-16" declaration would confuse the parser
    xmlText = String(xmlText).replace(/^\uFEFF/, '').replace(/^(<\?xml[^>]*?)\sencoding="[^"]*"/, '$1');
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const err = doc.querySelector('parsererror');
    if (err) throw new Error('The title XML could not be read: ' + err.textContent.split('\n')[0]);
    return doc;
  }

  function convert(pkg) {
    const gt = pkg.entries.find(e => e.text != null && /(^|\/)document\.xml$/i.test(e.path));
    if (gt && /<Composition[\s>]/.test(gt.text) && /<(Layer|TextBlock|Rectangle|Image)[\s>]/.test(gt.text)) return convertGT(pkg, gt);
    const r = convertGeneric(pkg);
    return Object.assign(r, { scenes: [r.scene] });
  }
  function convertGeneric(pkg) {
    const xmlEntries = pkg.entries.filter(e => e.text != null && /\.(gtxml|xaml|xml)$/i.test(e.path));
    if (!xmlEntries.length) throw new Error(`"${pkg.name}" contains no title XML (.gtxml / .xaml / .xml).`);
    xmlEntries.sort((a, b) => score(b) - score(a));
    const main = xmlEntries[0];
    const doc = parseDoc(main.text);
    const root = doc.documentElement;
    const images = pkg.entries.filter(e => e.dataUri);
    const findImage = src => {
      if (!src) return null;
      const base = String(src).split(/[\\/]/).pop().toLowerCase();
      const hit = images.find(i => i.path.split(/[\\/]/).pop().toLowerCase() === base);
      return hit ? hit.dataUri : null;
    };

    // design size
    let dw = num(attr(root, 'Width', 'CanvasWidth', 'ResolutionX', 'SizeX')), dh = num(attr(root, 'Height', 'CanvasHeight', 'ResolutionY', 'SizeY'));
    if (!dw || !dh) {
      const sized = [...root.querySelectorAll('*')].find(e => num(attr(e, 'Width')) >= 640 && num(attr(e, 'Height')) >= 360);
      dw = dw || (sized ? num(attr(sized, 'Width')) : W); dh = dh || (sized ? num(attr(sized, 'Height')) : H);
    }
    const k = Math.min(W / dw, H / dh);

    const objects = [], warnings = [];
    const used = new Set();
    const uniq = n => { let s = n, i = 2; while (used.has(s)) s = n + ' ' + i++; used.add(s); return s; };
    const uid = () => Math.random().toString(36).slice(2, 10);

    function walk(el, ox, oy, pw, ph, inheritedOpacity) {
      const tag = el.localName.toLowerCase();
      if (SKIP_TAGS.test(tag) || tag.includes('.')) return;
      const vis = attr(el, 'Visibility', 'Visible');
      if (vis && /^(hidden|collapsed|false)$/i.test(vis)) return;
      let x = num(attr(el, 'Canvas.Left', 'Left', 'X', 'PositionX', 'PosX')) || 0;
      let y = num(attr(el, 'Canvas.Top', 'Top', 'Y', 'PositionY', 'PosY')) || 0;
      const margin = attr(el, 'Margin');
      if (margin) { const m = margin.split(/[ ,]+/).map(num); if (m.length === 1) { x += m[0] || 0; y += m[0] || 0; } else { x += m[0] || 0; y += m[1] || 0; } }
      let w = num(attr(el, 'Width', 'SizeX', 'W')), h = num(attr(el, 'Height', 'SizeY', 'H'));
      const op = num(attr(el, 'Opacity', 'Alpha'));
      const opacity = (inheritedOpacity ?? 1) * (op == null ? 1 : (op > 1 ? op / 100 : op));
      const ax = ox + x, ay = oy + y;
      const name = (attr(el, 'Name', 'x:Name', 'Id', 'ID') || '').replace(/\.(Text|Source|Fill)$/i, '');
      const textVal = attr(el, 'Text', 'Content', 'Value', 'Caption');
      const srcVal = attr(el, 'Source', 'ImageSource', 'File', 'Path', 'Filename', 'Image');
      const fillVal = attr(el, 'Fill', 'Background', 'Color', 'Colour', 'FillColor');
      const isText = TEXT_TAGS.test(tag) || (textVal != null && !IMAGE_TAGS.test(tag) && el.children.length === 0);
      const isImage = !isText && (IMAGE_TAGS.test(tag) || (srcVal && /\.(png|jpe?g|gif|bmp|svg|webp)$/i.test(srcVal)));
      const isShape = !isText && !isImage && SHAPE_TAGS.test(tag) && el.children.length === 0;

      const box = (dfw, dfh) => ({ x: Math.round(ax * k), y: Math.round(ay * k), w: Math.max(4, Math.round((w ?? dfw) * k)), h: Math.max(4, Math.round((h ?? dfh) * k)) });
      if (isText) {
        const txt = textVal != null ? textVal : el.textContent.trim();
        const size = num(attr(el, 'FontSize', 'Size', 'TextSize')) || 48;
        const weightRaw = String(attr(el, 'FontWeight', 'Weight', 'Bold') || '');
        const weight = /bold|black|heavy|true/i.test(weightRaw) ? 700 : /semi|demi|medium/i.test(weightRaw) ? 600 : (num(weightRaw) || 400);
        const align = String(attr(el, 'TextAlignment', 'HorizontalAlignment', 'Alignment', 'Align') || 'left').toLowerCase();
        const fam = String(attr(el, 'FontFamily', 'Font') || 'Barlow Condensed').split(',')[0].replace(/#.*$/, '').trim();
        const b = box(Math.max(200, (pw ?? dw) - x), Math.max(size * 1.3, 20));
        objects.push({ id: uid(), name: uniq(name || 'Text'), type: 'text', ...b, alpha: Math.round(opacity * 100), visible: true, published: true,
          anim: { in: 'fade', delay: 0, dur: 400 },
          p: { text: txt, font: fam || 'Barlow Condensed', size: Math.round(size * k), weight, color: color(attr(el, 'Foreground', 'TextColor', 'Color', 'Fill')) || '#ffffff',
            align: align.includes('center') ? 'center' : align.includes('right') ? 'right' : 'left', upper: false, italic: /italic/i.test(attr(el, 'FontStyle') || ''), tracking: 0,
            shadow: /shadow/i.test(el.outerHTML), squeeze: true } });
        return;
      }
      if (isImage) {
        const data = findImage(srcVal);
        if (srcVal && !data) warnings.push(`Image "${srcVal}" was not inside the package; a placeholder was used.`);
        objects.push({ id: uid(), name: uniq(name || 'Image'), type: 'image', ...box(400, 300), alpha: Math.round(opacity * 100), visible: true, published: true,
          anim: { in: 'fade', delay: 0, dur: 400 }, p: { src: data || KL.SIL(), fit: /uniformtofill|fill|crop/i.test(attr(el, 'Stretch') || 'UniformToFill') ? 'cover' : 'contain' } });
        return;
      }
      if (isShape || (fillVal && color(fillVal) && w && h && !el.children.length)) {
        const c = color(fillVal) || '#444444';
        const radius = num(attr(el, 'RadiusX', 'CornerRadius', 'Radius')) || 0;
        objects.push({ id: uid(), name: uniq(name || (tag.charAt(0).toUpperCase() + tag.slice(1))), type: 'rect', ...box(pw ?? dw, ph ?? 40), alpha: Math.round(opacity * 100), visible: true, published: false,
          anim: { in: 'wipe', delay: 0, dur: 400 },
          p: { fill: c, fill2: '', angle: 180, radius: Math.round(radius * k), skew: 0, stroke: color(attr(el, 'Stroke', 'BorderBrush')) || '#ffffff', strokeW: Math.round((num(attr(el, 'StrokeThickness', 'BorderThickness')) || 0) * k) } });
        return;
      }
      // container: a Border/Grid with a background becomes a quad behind its children
      if (fillVal && color(fillVal) && w && h) {
        objects.push({ id: uid(), name: uniq((name || tag) + ' bg'), type: 'rect', ...box(w, h), alpha: Math.round(opacity * 100), visible: true, published: false,
          anim: { in: 'wipe', delay: 0, dur: 400 }, p: { fill: color(fillVal), fill2: '', angle: 180, radius: 0, skew: 0, stroke: '#ffffff', strokeW: 0 } });
      }
      for (const c of el.children) walk(c, ax, ay, w ?? pw, h ?? ph, opacity);
    }
    for (const c of root.children) walk(c, 0, 0, dw, dh, 1);
    if (!objects.length) throw new Error(`No text, image or shape elements were recognised in "${main.path}".`);
    // stagger the default fade so the result has a usable in/out right away
    objects.forEach((o, i) => { o.anim.delay = Math.min(600, i * 40); });
    const scene = { id: uid(), name: pkg.name.toUpperCase().slice(0, 40), category: 'GT', layer: 10, objects, tl: { fps: 30, pause: 30, end: 45 }, source: { kind: 'vmix', file: pkg.file, xml: main.path, design: `${dw}×${dh}` } };
    KL.presetTimeline(scene);
    return { scene, warnings };
  }
  function score(e) { const p = e.path.toLowerCase(); return (/\.gtxml$/.test(p) ? 30 : 0) + (/\.xaml$/.test(p) ? 20 : 0) + (/document|title|main/.test(p) ? 10 : 0) + Math.min(9, e.text.length / 5000); }

  /* ---------------- vMix GT Title Designer (.gtzip: document.xml + resources.xml + GUID-named images) ---------------- */
  const FPS = 30, DEF_DUR = 0.5;
  const nums = v => String(v || '').split(',').map(x => parseFloat(x) || 0);
  const EASE_MAP = { cubiceasinginout: 'inout', cubiceasingin: 'in', cubiceasingout: 'out', linear: 'linear', quadraticeasinginout: 'inout', quadraticeasingin: 'in', quadraticeasingout: 'out', sineeasinginout: 'inout' };
  function brushOf(el, prop) {
    // <X.Fill><Brush Type=… Color=…><Brush.Stops>…</Brush.Stops><Brush.Bitmap><Bitmap Source=…/></Brush.Bitmap></Brush></X.Fill>
    const holder = [...el.children].find(c => c.localName === el.localName + '.' + prop);
    const b = holder && [...holder.children].find(c => c.localName === 'Brush');
    if (!b) return null;
    const type = (b.getAttribute('Type') || 'Solid').toLowerCase();
    const stops = [...b.getElementsByTagName('GradientStop')].map(g => ({ pos: parseFloat(g.getAttribute('Position') || '0'), color: color(g.getAttribute('Color')) })).sort((a, z) => a.pos - z.pos);
    const bmp = b.getElementsByTagName('Bitmap')[0];
    const [sx, sy] = nums(b.getAttribute('StartPoint') || '0.5,0'), [ex, ey] = nums(b.getAttribute('EndPoint') || '0.5,1');
    return { type, color: color(b.getAttribute('Color')), stops, src: bmp ? bmp.getAttribute('Source') : null, angle: Math.round((Math.atan2(ex - sx, -(ey - sy)) * 180 / Math.PI + 360) % 360) };
  }
  const childList = (el, prop, tag) => { const h = [...el.children].find(c => c.localName === el.localName + '.' + prop); return h ? [...h.children].filter(c => !tag || c.localName === tag) : []; };

  function convertGT(pkg, docEntry) {
    const doc = parseDoc(docEntry.text), root = doc.documentElement;
    const warnings = [];
    const uid = () => Math.random().toString(36).slice(2, 10);
    // resources.xml maps the path a Bitmap refers to onto one GUID file (still image) or many (image sequence)
    const res = new Map();
    const resEntry = pkg.entries.find(e => e.text != null && /(^|\/)resources\.xml$/i.test(e.path));
    if (resEntry) for (const r of parseDoc(resEntry.text).getElementsByTagName('resource')) res.set(norm(r.getAttribute('filename')), [...r.getElementsByTagName('source')].map(x => x.getAttribute('guid')));
    const files = new Map(pkg.entries.filter(e => e.dataUri).map(e => [e.path.split(/[\\/]/).pop().toLowerCase(), e.dataUri]));
    function norm(p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); }
    function frames(src) {
      if (!src) return [];
      const guids = res.get(norm(src));
      if (guids && guids.length) return guids.map(g => files.get(String(g).toLowerCase())).filter(Boolean);
      const direct = files.get(norm(src).split('/').pop());
      return direct ? [direct] : [];
    }
    const W0 = parseFloat(root.getAttribute('Width')) || 1920, H0 = parseFloat(root.getAttribute('Height')) || 1080;
    const k = Math.min(1920 / W0, 1080 / H0);
    const objects = [], byName = new Map(), layers = new Map(); // name -> { box, children:[objects], el }
    const used = new Set();
    const uniq = n => { let s = n || 'Object', i = 2; while (used.has(s)) s = (n || 'Object') + ' ' + i++; used.add(s); return s; };
    const add = (o, gtName, layerName) => { o.name = uniq(gtName); objects.push(o); if (gtName) byName.set(gtName, o); if (layerName && layers.has(layerName)) layers.get(layerName).children.push(o); return o; };
    const base = (type, x, y, w, h, extra) => Object.assign({ id: uid(), type, x: Math.round(x), y: Math.round(y), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)), alpha: 100, visible: true, published: false, anim: { in: 'none', delay: 0, dur: 450 } }, extra);
    function decorate(o, el) {
      const op = el.getAttribute('Opacity'); if (op != null) o.alpha = Math.round(Math.max(0, Math.min(1, parseFloat(op))) * 100);
      if (/^false$/i.test(el.getAttribute('Visible') || '')) o.visible = false;
      const tr = childList(el, 'Transform', 'Transform')[0];
      if (tr && tr.getAttribute('Rotate')) { const [rx, ry, rz] = nums(tr.getAttribute('Rotate')).map(r => Math.round(r * 180 / Math.PI * 100) / 100); if (rz) o.rotation = rz; if (rx) o.rotX = rx; if (ry) o.rotY = ry; }
      const fx = childList(el, 'Effects', 'Effect').find(e => /shadow|glow/i.test(e.getAttribute('Type') || ''));
      if (fx) {
        const [dx, dy] = fx.getAttribute('Offset') ? nums(fx.getAttribute('Offset')) : [0, 0];
        const glow = /glow/i.test((fx.getAttribute('Type') || '') + (fx.getAttribute('Mode') || ''));
        Object.assign(o.p, { shadowOn: true, shadowColor: glow ? '#ffffff' : '#000000', shadowOpacity: 75, shadowBlur: Math.round((parseFloat(fx.getAttribute('BlurAmount')) || 4) * 2 * k), shadowDist: Math.round(Math.hypot(dx, dy) * k), shadowAngle: Math.round(Math.atan2(dy, dx) * 180 / Math.PI) });
      }
      const mk = childList(el, 'Mask', 'Mask')[0];
      if (mk) o._maskName = mk.getAttribute('Object');
      return o;
    }
    function walk(comp, ox, oy, sx, sy, layerName) {
      for (const el of comp.children) {
        const tag = el.localName, name = el.getAttribute('Name') || '';
        if (tag === 'Storyboard' || tag.includes('.')) continue;
        const [lx, ly] = nums(el.getAttribute('Location')), [dw, dh] = nums(el.getAttribute('Dimensions'));
        const x = ox + lx * sx, y = oy + ly * sy, w = dw * sx, h = dh * sy;
        if (tag === 'Layer') {
          const inner = (childList(el, 'Composition', 'Composition')[0]);
          const cw = inner ? parseFloat(inner.getAttribute('Width')) || dw : dw, ch = inner ? parseFloat(inner.getAttribute('Height')) || dh : dh;
          // invisible box that stands for the layer, so layer-wide reveals can mask its contents
          const box = base('rect', x, y, w, h, { visible: false, p: Object.assign({}, KL.DEF.rect, { fill: 'rgba(0,0,0,0)' }) });
          add(box, name + ' (layer)');
          layers.set(name, { box, children: [], el });
          if (inner) walk(inner, x, y, sx * (dw / cw || 1), sy * (dh / ch || 1), name);
          continue;
        }
        if (tag === 'TextBlock') {
          const fill = brushOf(el, 'Fill'), stroke = brushOf(el, 'Stroke');
          const st = parseFloat(el.getAttribute('StrokeThickness') || '0');
          const wt = String(el.getAttribute('FontWeight') || '');
          const al = String(el.getAttribute('TextAlign') || 'Left').toLowerCase(), va = String(el.getAttribute('VerticalAlign') || 'Top').toLowerCase();
          // DataFlags="Hidden" marks a fixed label the operator does not edit; without a FontSize the text fills its box
          const autoW = /width/i.test(el.getAttribute('AutoSize') || '');
          const fs = parseFloat(el.getAttribute('FontSize'));
          const o = base('text', x, y, autoW ? Math.max(w, 400 * sx) : w, h, { published: !/hidden/i.test(el.getAttribute('DataFlags') || ''), p: Object.assign({}, KL.DEF.text, {
            text: el.getAttribute('Text') || '', font: (el.getAttribute('FontFamily') || 'Barlow Condensed').split(',')[0].trim(), size: Math.round((fs ? fs * sy : h * 0.82) * 10) / 10,
            weight: /bold|black|heavy/i.test(wt) ? 700 : /semi|demi/i.test(wt) ? 600 : /medium/i.test(wt) ? 500 : /light/i.test(wt) ? 300 : (parseInt(wt, 10) || 400),
            stretch: /condensed/i.test(el.getAttribute('FontStretch') || '') ? 'condensed' : 'normal', color: (fill && (fill.color || (fill.stops[0] || {}).color)) || '#ffffff',
            align: al.includes('center') ? 'center' : al.includes('right') ? 'right' : 'left', valign: va.includes('center') ? 'center' : va.includes('bottom') ? 'bottom' : 'top',
            strokeW: st > 0 && stroke ? Math.round(st * sy * 100) / 100 : 0, strokeColor: (stroke && stroke.color) || '#000000', squeeze: !autoW }) });
          add(decorate(o, el), name, layerName); continue;
        }
        if (tag === 'Image' || tag === 'Rectangle' || tag === 'Ellipse') {
          const bmpEl = el.getElementsByTagName('Bitmap')[0];
          const fill = tag === 'Image' ? null : brushOf(el, 'Fill');
          const src = tag === 'Image' ? (bmpEl && bmpEl.getAttribute('Source')) : (fill && fill.type === 'bitmap' ? fill.src : null);
          if (src || tag === 'Image') {
            const fr = frames(src);
            if (src && !fr.length) warnings.push(`Image "${src}" for "${name}" was not in the package; a placeholder was used.`);
            const seq = fr.length > 1;
            const o = base(seq ? 'sequence' : 'image', x, y, w, h, { published: !seq && !/hidden/i.test(el.getAttribute('DataFlags') || ''), p: Object.assign({}, seq ? KL.DEF.sequence : KL.DEF.image, seq ? { frames: fr, fit: 'fill' } : { src: fr[0] || KL.SIL(), fit: tag === 'Image' ? 'contain' : 'fill' }) });
            add(decorate(o, el), name, layerName); continue;
          }
          const stroke = brushOf(el, 'Stroke'), st = parseFloat(el.getAttribute('StrokeThickness') || '0');
          const [rx] = nums(el.getAttribute('Radius'));
          const st0 = fill && fill.stops.length ? fill.stops[0].color : null, st1 = fill && fill.stops.length > 1 ? fill.stops[fill.stops.length - 1].color : '';
          const o = base('rect', x, y, w, h, { p: Object.assign({}, KL.DEF.rect, {
            fill: fill ? (fill.type === 'lineargradient' ? st0 || fill.color : fill.color) || 'rgba(0,0,0,0)' : 'rgba(0,0,0,0)', fill2: fill && fill.type === 'lineargradient' ? st1 || '' : '', angle: fill ? fill.angle : 180,
            radius: Math.round((rx || 0) * sx), shape: tag === 'Ellipse' ? 'ellipse' : 'rect', stroke: (stroke && stroke.color) || '#ffffff', strokeW: st > 0 ? Math.round(st * sx) : 0 }) });
          add(decorate(o, el), name, layerName); continue;
        }
        warnings.push(`"${tag}" elements are not supported yet; "${name || tag}" was skipped.`);
      }
    }
    walk(root, 0, 0, k, k, null);
    for (const o of objects) if (o._maskName) { const m = byName.get(o._maskName); if (m) o.mask = m.id; else warnings.push(`Mask "${o._maskName}" for "${o.name}" not found.`); delete o._maskName; }

    /* storyboards → keyframes */
    const boards = [...root.children].filter(c => c.localName === 'Storyboard').map(sb => ({
      type: sb.getAttribute('Type') || 'TransitionIn', data: sb.getAttribute('DataName') || '',
      anims: [...sb.getElementsByTagName('*')].filter(a => a.getAttribute('Object')).map(a => ({ kind: a.localName, obj: a.getAttribute('Object'), delay: parseFloat(a.getAttribute('Delay') || '0'), dur: parseFloat(a.getAttribute('Duration') || DEF_DUR), ease: EASE_MAP[String(a.getAttribute('Interpolation') || '').toLowerCase()] || 'inout', dir: String(a.getAttribute('Direction') || 'Left').toLowerCase(), axis: String(a.getAttribute('CenterAxis') || 'X').toLowerCase() }))
    }));
    const inB = boards.find(b => b.type === 'TransitionIn'), outB = boards.find(b => b.type === 'TransitionOut');
    // an image only plays as a sequence when a storyboard animates it as one; otherwise it shows its first frame
    const played = new Set(boards.flatMap(b => b.anims.filter(a => a.kind === 'ImageSequence').map(a => a.obj)));
    for (const [n, o] of byName) if (o.type === 'sequence' && !played.has(n)) { o.type = 'image'; o.published = true; o.p = Object.assign({}, KL.DEF.image, { src: o.p.frames[0], fit: o.p.fit, shadowOn: o.p.shadowOn, shadowColor: o.p.shadowColor, shadowOpacity: o.p.shadowOpacity, shadowBlur: o.p.shadowBlur, shadowDist: o.p.shadowDist, shadowAngle: o.p.shadowAngle }); }
    // "on data change" storyboards make the field cross-fade when its value changes
    for (const b of boards.filter(b => /^DataChange/i.test(b.type))) for (const a of b.anims) { const o = byName.get(a.obj); if (o) o.onChange = a.kind === 'Fade' ? 'fade' : 'flip'; }
    // layers hidden at the start and brought in by a page storyboard become their own scene (an overlay you take separately)
    const pages = boards.filter(b => /^Page\d+/i.test(b.type));
    const hidden = new Set((inB ? inB.anims : []).filter(a => a.kind === 'Hidden').map(a => a.obj));
    const pageLayers = new Map();
    for (const pg of pages) for (const a of pg.anims) if (hidden.has(a.obj) && layers.has(a.obj)) pageLayers.set(a.obj, pg);

    function targetsOf(name) {
      if (layers.has(name)) return { layer: layers.get(name), objs: layers.get(name).children };
      const o = byName.get(name); return o ? { layer: null, objs: [o] } : null;
    }
    function animate(a, phase, f0, f1, sceneObjs) {
      const t = targetsOf(a.obj); if (!t) { warnings.push(`Animation target "${a.obj}" not found.`); return; }
      const set = (o, p, from, to) => {
        o.keys = o.keys || {};
        const base0 = KL.valueAt(o, p, 0);
        if (phase === 'in') { KL.setKey(o, p, f0, from, a.ease); KL.setKey(o, p, f1, to, 'linear'); }
        else { KL.setKey(o, p, f0, to, a.ease); KL.setKey(o, p, f1, from, 'linear'); }
        void base0;
      };
      const objs = t.objs.filter(o => sceneObjs.includes(o));
      if (a.kind === 'Fade') objs.forEach(o => set(o, 'alpha', 0, o.alpha));
      else if (a.kind === 'Fly') {
        const box = t.layer ? t.layer.box : objs[0]; if (!box) return;
        const off = { top: -(box.y + box.h) - 20, bottom: 1080 - box.y + 20, left: -(box.x + box.w) - 20, right: 1920 - box.x + 20 }[a.dir] ?? -(box.x + box.w) - 20;
        const p = a.dir === 'top' || a.dir === 'bottom' ? 'y' : 'x';
        objs.forEach(o => set(o, p, o[p] + off, o[p]));
      } else if (a.kind === 'Reveal') {
        if (t.layer) {
          // grow the layer's mask box; every object in the layer is clipped by it
          const b = t.layer.box;
          if (!sceneObjs.includes(b)) sceneObjs.unshift(b);
          for (const o of objs) {
            if (!o.mask) o.mask = b.id;
            else { const m = sceneObjs.find(z => z.id === o.mask); if (m && !m.mask && m !== b) m.mask = b.id; }
          }
          if (a.dir === 'center') { if (a.axis === 'y') { set(b, 'y', b.y + b.h / 2, b.y); set(b, 'h', 0, b.h); } else { set(b, 'x', b.x + b.w / 2, b.x); set(b, 'w', 0, b.w); } }
          else if (a.dir === 'top') set(b, 'h', 0, b.h);
          else if (a.dir === 'bottom') { set(b, 'y', b.y + b.h, b.y); set(b, 'h', 0, b.h); }
          else if (a.dir === 'right') { set(b, 'x', b.x + b.w, b.x); set(b, 'w', 0, b.w); }
          else set(b, 'w', 0, b.w);
        } else objs.forEach(o => {
          if (a.dir === 'center') { if (a.axis === 'y') { set(o, 'clipT', 50, 0); set(o, 'clipB', 50, 0); } else { set(o, 'clipL', 50, 0); set(o, 'clipR', 50, 0); } }
          else if (a.dir === 'top') set(o, 'clipB', 100, 0);
          else if (a.dir === 'bottom') set(o, 'clipT', 100, 0);
          else if (a.dir === 'right') set(o, 'clipL', 100, 0);
          else set(o, 'clipR', 100, 0);
        });
      } else if (a.kind === 'ImageSequence') {
        objs.filter(o => o.type === 'sequence').forEach(o => {
          o.keys = o.keys || {};
          if (phase === 'in') { KL.setKey(o, 'seq', f0, 0, 'linear'); KL.setKey(o, 'seq', f1, 100, 'hold'); }
          else { KL.setKey(o, 'seq', f0, 0, 'linear'); KL.setKey(o, 'seq', f1, 100, 'hold'); }
        });
      } else if (a.kind === 'Zoom' || a.kind === 'Scale') objs.forEach(o => { set(o, 'scale', 0, 100); });
      else if (a.kind !== 'Hidden') warnings.push(`"${a.kind}" animation on "${a.obj}" is not supported yet; it was left static.`);
    }
    function build(sceneObjs, inAnims, outAnims) {
      const fr = s => Math.round(s * FPS);
      const pause = Math.max(1, ...inAnims.filter(a => a.kind !== 'Hidden').map(a => fr(a.delay + a.dur)));
      inAnims.forEach(a => { if (a.kind !== 'Hidden') animate(a, 'in', fr(a.delay), Math.max(fr(a.delay) + 1, fr(a.delay + a.dur)), sceneObjs); });
      let end = pause;
      outAnims.forEach(a => { const g0 = pause + fr(a.delay), g1 = Math.max(g0 + 1, pause + fr(a.delay + a.dur)); end = Math.max(end, g1); animate(a, 'out', g0, g1, sceneObjs); });
      return { fps: FPS, pause, end };
    }
    const inPage = o => [...pageLayers.keys()].some(L => layers.get(L).children.includes(o) || layers.get(L).box === o);
    const mainObjs = objects.filter(o => !inPage(o));
    const name = String(pkg.name || 'GT TITLE').replace(/^\d+-/, '').toUpperCase().slice(0, 40);
    const scenes = [];
    const scene = { id: uid(), name, category: 'GT', layer: 10, objects: mainObjs, tl: null, source: { kind: 'vmix', file: pkg.file, xml: docEntry.path, design: `${W0}×${H0}` } };
    scene.tl = build(mainObjs, (inB ? inB.anims : []).filter(a => !pageLayers.has(a.obj)), (outB ? outB.anims : []).filter(a => !pageLayers.has(a.obj)));
    scenes.push(scene);
    const byPage = new Map();
    for (const [L, pg] of pageLayers) { if (!byPage.has(pg)) byPage.set(pg, []); byPage.get(pg).push(L); }
    for (const [pg, Ls] of byPage) {
      const objs = objects.filter(o => Ls.some(L => layers.get(L).children.includes(o) || layers.get(L).box === o));
      const names = new Set(Ls.concat(objs.map(o => [...byName].find(([, v]) => v === o)?.[0]).filter(Boolean)));
      const ps = { id: uid(), name: `${name} · ${pg.type.toUpperCase()}`, category: 'GT', layer: 11, objects: objs, tl: null, source: scene.source };
      ps.tl = build(objs, pg.anims.filter(a => names.has(a.obj)), (outB ? outB.anims : []).filter(a => names.has(a.obj)));
      scenes.push(ps);
      warnings.push(`"${pg.type}" was imported as its own scene "${ps.name}" (layer 11): take it over the main graphic when you need it.`);
    }
    // drop layer boxes nothing refers to
    for (const sc of scenes) sc.objects = sc.objects.filter(o => !/\(layer\)$/.test(o.name) || sc.objects.some(x => x.mask === o.id));
    if (!objects.length) throw new Error('No objects were found in this GT title.');
    return { scene, scenes, warnings };
  }

  window.GTImport = { convert, color };
})();
