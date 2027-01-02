import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

const bytes=(path:string)=>readFileSync(new URL('../'+path,import.meta.url));
const read=(path:string)=>bytes(path).toString('utf8');
const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
const png=(path:string,size:number)=>{
  const data=bytes(path);
  assert.equal(data.subarray(1,4).toString(),'PNG');
  assert.equal(data.readUInt32BE(16),size);assert.equal(data.readUInt32BE(20),size);
  return data;
};
test('Approved raster is identical across web, phone and trusted desktop startup',()=>{
  const source=png('public/brand/u1-icon-128.png',128);
  const uri='data:image/png;base64,'+source.toString('base64');
  assert.equal(createRequire(import.meta.url)('../electron/brand.cjs'),uri);
  assert.ok(read('public/u1-mark.svg').includes(uri));
  assert.ok(read('public/u1-logo.svg').includes(png('public/brand/u1-icon-256.png',256).toString('base64')));
  assert.ok(read('electron/main.cjs').includes('img-src data:'));
  assert.ok(read('src/components/U1Logo.tsx').includes('/brand/u1-icon-64.png'));
  for(const size of [16,32,64,128,256,512,1024])png(`public/brand/u1-icon-${size}.png`,size);
  assert.deepEqual(png('docs/branding/u1-au-avatar.png',512),png('public/brand/u1-icon-512.png',512));
  assert.deepEqual(png('mobile/android/app/src/main/res/drawable-nodpi/ic_u1.png',512),png('public/brand/u1-icon-512.png',512));
  const ios=png('mobile/ios/U1AICompanion/Assets.xcassets/AppIcon.appiconset/u1-icon-1024.png',1024);
  assert.equal(ios[25],2,'iOS icon must be opaque RGB');
  assert.deepEqual(png('mobile/ios/U1AICompanion/Assets.xcassets/U1Mark.imageset/u1-icon-128.png',128),source);
});
test('Native menu templates retain standard Retina dimensions and ICNS includes exact approved PNG',()=>{
  for(const [name,size] of [['menubarTemplate.png',18],['menubarTemplate@2x.png',36]] as const){
    const data=png('electron/'+name,size);assert.equal(data[25],6);
  }
  assert.equal(read('public/u1-monochrome.svg').match(/<path/g)?.length,2);
  const icns=bytes('AppIcon.icns');assert.equal(icns.subarray(0,4).toString(),'icns');
  assert.equal(icns.readUInt32BE(4),icns.length);
  const kinds:Record<string,number>={icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024,ic11:32,ic12:64,ic13:256,ic14:512};
  const seen=new Set<string>();
  for(let i=8;i<icns.length;){
    const kind=icns.subarray(i,i+4).toString();const len=icns.readUInt32BE(i+4);assert.ok(len>8&&i+len<=icns.length);
    assert.deepEqual(icns.subarray(i+8,i+len),png(`public/brand/u1-icon-${kinds[kind]}.png`,kinds[kind]));seen.add(kind);i+=len;
  }
  assert.equal(seen.size,Object.keys(kinds).length);
});
test('README has approved animation and static alternative, never a renamed image placeholder',()=>{
  const gif=bytes('docs/branding/u1-ai-banner.gif');
  assert.equal(gif.subarray(0,6).toString(),'GIF89a');assert.equal(gif.readUInt16LE(6),800);assert.equal(gif.readUInt16LE(8),400);
  assert.ok(read('scripts/build-community-brand.py').includes(hash(gif)));
  assert.ok(read('README.md').includes('prefers-reduced-motion: reduce'));
  assert.ok(read('README.md').includes('docs/branding/u1-ai-banner.png'));
});
test('The startup mark no longer overlays the usable app', () => {
  assert.ok(!read('src/main.tsx').includes('OpeningLogo'));
  assert.ok(!read('src/live.css').includes('.opening canvas'));
  assert.ok(read('src/live.css').includes('prefers-reduced-motion: reduce'));
});
