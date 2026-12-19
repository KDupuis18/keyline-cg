/* Reads vMix title packages (.gtzip zip, or loose .gtxml/.xaml with images beside it). */
'use strict';
const fs = require('fs');
const path = require('path');

const IMG_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
/* GT packages store images as extension-less files named by GUID, so recognise them by their first bytes. */
function sniffImage(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && b.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 2 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return null;
}
/* GT's document.xml is UTF-16; other XML may be UTF-8 with or without a BOM. */
function decodeText(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le', 2);
  if (b[0] === 0xfe && b[1] === 0xff) { const c = Buffer.from(b.subarray(2)); c.swap16(); return c.toString('utf16le'); }
  if (b.length > 3 && b[1] === 0 && b[3] === 0 && b[0] !== 0) return b.toString('utf16le'); // UTF-16LE without BOM
  return b.toString('utf8').replace(/^\uFEFF/, '');
}
async function readTitlePackage(file) {
  const name = path.basename(file).replace(/\.[^.]+$/, '');
  const buf = fs.readFileSync(file);
  const entries = [];
  if (buf[0] === 0x50 && buf[1] === 0x4b) { // zip (.gtzip)
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(buf);
    for (const [p, f] of Object.entries(zip.files)) {
      if (f.dir) continue;
      const ext = path.extname(p).toLowerCase();
      const b = await f.async('nodebuffer');
      const mime = IMG_EXT[ext] || sniffImage(b);
      if (mime) entries.push({ path: p, dataUri: `data:${mime};base64,` + b.toString('base64') });
      else if (/\.(gtxml|xaml|xml|json|txt)$/i.test(p)) entries.push({ path: p, text: decodeText(b) });
    }
  } else {
    entries.push({ path: path.basename(file), text: decodeText(buf) });
    // loose XAML titles reference images next to the file
    const dir = path.dirname(file);
    try {
      for (const f of fs.readdirSync(dir)) {
        const ext = path.extname(f).toLowerCase();
        if (IMG_EXT[ext] && fs.statSync(path.join(dir, f)).size < 15e6) entries.push({ path: f, dataUri: `data:${IMG_EXT[ext]};base64,` + fs.readFileSync(path.join(dir, f)).toString('base64') });
      }
    } catch (e) { /* folder not readable */ }
  }
  return { name, file, entries };
}

module.exports = { readTitlePackage };
