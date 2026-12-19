/* Builds test/fixtures/sample-gt.gtzip: an original vMix GT-format title with the structures real GT
   packages use (UTF-16 document.xml, resources.xml, GUID-named images, image sequence, nested layers,
   masks, effects, rotation, in/out/page/data-change storyboards). Run: node test/fixtures/make-gt-fixture.js */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const JSZip = require('jszip');
function png(w, h, rgba) { // tiny solid-colour PNG, no dependencies
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.forEach((c, i) => { raw[y * (w * 4 + 1) + 1 + x * 4 + i] = c; });
  const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const G = { bg: '11111111-0000-4000-8000-000000000001', logo: '11111111-0000-4000-8000-000000000002', f1: '11111111-0000-4000-8000-000000000003', f2: '11111111-0000-4000-8000-000000000004', f3: '11111111-0000-4000-8000-000000000005', on: '11111111-0000-4000-8000-000000000006' };
const doc = `<?xml version="1.0" encoding="utf-16"?>
<Composition Width="1920" Height="1080">
  <Layer Name="Bar" Dimensions="800,60,0" Location="100,900,0">
    <Layer.Composition><Composition Width="800" Height="60">
      <Rectangle Name="BarBg" Dimensions="800,60,0" Location="0,0,0" Radius="6,6">
        <Rectangle.Fill><Brush Type="LinearGradient" StartPoint="0.5,0" EndPoint="0.5,1"><Brush.Stops><GradientStop Color="#FF203060" /><GradientStop Position="1" Color="#FF101830" /></Brush.Stops></Brush></Rectangle.Fill>
      </Rectangle>
      <TextBlock Name="Batter" Dimensions="400,50,0" Location="20,5,0" Text="1. Example" FontFamily="Barlow Condensed" FontSize="36" VerticalAlign="Center" DataFlags="ShowVisible"><TextBlock.Fill><Brush Color="#FFFFFFFF" /></TextBlock.Fill></TextBlock>
    </Composition></Layer.Composition>
  </Layer>
  <Layer Name="Bug" Dimensions="600,120,0" Location="100,80,0">
    <Layer.Composition><Composition Width="600" Height="120">
      <Rectangle Name="Plate" Dimensions="600,120,0" Location="0,0,0"><Rectangle.Fill><Brush Type="Bitmap"><Brush.Bitmap><Bitmap Source="aaaa\\Plate.png" /></Brush.Bitmap></Brush></Rectangle.Fill></Rectangle>
      <Image Name="Team Logo" Dimensions="100,100,0" Location="10,10,0"><Image.Bitmap><Bitmap Source="bbbb\\Logo.png" /></Image.Bitmap><Image.Mask><Mask Object="Plate" /></Image.Mask>
        <Image.Effects><Effect Type="Shadow" BlurAmount="3" Offset="4,3" Mode="Shadow" /></Image.Effects></Image>
      <TextBlock Name="HomeScore" Dimensions="90,100,0" Location="130,10,0" Text="00" FontFamily="Barlow Condensed" FontSize="70" FontWeight="Bold" TextAlign="Center" VerticalAlign="Center" StrokeThickness="1"><TextBlock.Fill><Brush Color="#FFFFCC00" /></TextBlock.Fill><TextBlock.Stroke><Brush Color="#FF000000" /></TextBlock.Stroke></TextBlock>
      <TextBlock Name="Outs#" Dimensions="30,40,0" Location="300,20,0" Text="0" FontFamily="Barlow Condensed" TextAlign="Center" VerticalAlign="Center" />
      <TextBlock Name="Label" Dimensions="60,30,0" Location="340,25,0" DataFlags="Hidden" Text="OUTS" FontFamily="Barlow Condensed" FontSize="28" AutoSize="Width" />
      <Rectangle Name="Diamond" Dimensions="24,24,0" Location="450,40,0"><Rectangle.Fill><Brush Color="#FFC8A040" /></Rectangle.Fill><Rectangle.Transform><Transform Rotate="0,0,0.7853982" /></Rectangle.Transform></Rectangle>
      <Image Name="First Base" Dimensions="40,24,0" Location="440,40,0" DataFlags="ShowVisible"><Image.Bitmap><Bitmap Source="cccc\\On.png" /></Image.Bitmap></Image>
      <Image Name="Bottom Arrow" Dimensions="20,14,0" Location="500,80,0" Visible="False" Opacity="0.5"><Image.Bitmap><Bitmap Source="cccc\\On.png" /></Image.Bitmap></Image>
    </Composition></Layer.Composition>
  </Layer>
  <Image Name="Wipe" Dimensions="1920,1080,0" Location="0,0,0"><Image.Bitmap><Bitmap Source="dddd\\Wipe00001.png" /></Image.Bitmap></Image>
  <Rectangle Name="Sponsor" Dimensions="200,60,0" Location="720,110,0"><Rectangle.Fill><Brush Color="#FFFFFFFF" /></Rectangle.Fill></Rectangle>
  <Storyboard><Storyboard.Animations>
    <Hidden Object="Bar" />
    <Reveal Object="Sponsor" Delay="1" Duration="0.5" Interpolation="CubicEasingInOut" />
    <ImageSequence Object="Wipe" Duration="1" />
    <Reveal Object="Bug" Duration="1" Interpolation="CubicEasingInOut" Direction="Center" CenterAxis="X" />
  </Storyboard.Animations></Storyboard>
  <Storyboard Type="TransitionOut"><Storyboard.Animations>
    <Reveal Object="Bar" Duration="0.5" Direction="Top" />
    <Fade Object="Sponsor" Duration="0.5" />
    <Reveal Object="Bug" Delay="0.5" Duration="1" Direction="Center" CenterAxis="X" />
  </Storyboard.Animations></Storyboard>
  <Storyboard Type="DataChangeIn" DataName="HomeScore.Text"><Storyboard.Animations><Fade Object="HomeScore" /></Storyboard.Animations></Storyboard>
  <Storyboard Type="DataChangeIn" DataName="First Base.Source"><Storyboard.Animations><Fade Object="First Base" /></Storyboard.Animations></Storyboard>
  <Storyboard Type="Page1"><Storyboard.Animations>
    <Reveal Object="Bar" Direction="Top" />
    <Fly Object="Batter" Direction="Top" />
  </Storyboard.Animations></Storyboard>
</Composition>`;
const res = `<resources><resource filename="aaaa\\Plate.png"><source guid="${G.bg}">aaaa\\Plate.png</source><source guid="${G.bg}">aaaa\\Plate.png</source></resource><resource filename="bbbb\\Logo.png"><source guid="${G.logo}">bbbb\\Logo.png</source></resource><resource filename="cccc\\On.png"><source guid="${G.on}">cccc\\On.png</source></resource><resource filename="dddd\\Wipe00001.png"><source guid="${G.f1}">dddd\\Wipe00001.png</source><source guid="${G.f2}">dddd\\Wipe00002.png</source><source guid="${G.f3}">dddd\\Wipe00003.png</source></resource></resources>`;
(async () => {
  const z = new JSZip();
  // real GT files label document.xml utf-16 and store it either way; use real UTF-16LE with a BOM here
  z.file('document.xml', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(doc, 'utf16le')]));
  z.file('resources.xml', res);
  z.file(G.bg, png(60, 12, [30, 34, 44, 255])); z.file(G.logo, png(10, 10, [220, 60, 40, 255])); z.file(G.on, png(8, 5, [250, 210, 60, 255]));
  z.file(G.f1, png(16, 9, [255, 0, 0, 255])); z.file(G.f2, png(16, 9, [0, 255, 0, 255])); z.file(G.f3, png(16, 9, [0, 0, 255, 0]));
  fs.writeFileSync(path.join(__dirname, 'sample-gt.gtzip'), await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log('wrote sample-gt.gtzip');
})();
