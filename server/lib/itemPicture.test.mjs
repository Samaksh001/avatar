import assert from 'node:assert';
import { ruleFor, mediaDiffers, pickMedia } from './itemPicture.mjs';

const rules = [{ re: '\\bsq\\b', p: 'S' }, { re: '\\brd\\b', p: 'R' }];
assert.equal(ruleFor(rules, '75610 RIPPLE PANEL 10W SQ 3K').p, 'S');
assert.equal(ruleFor(rules, '75610 RIPPLE PANEL 10W RD 3K').p, 'R');
assert.equal(ruleFor(rules, '75610 RIPPLE PANEL 10W'), null);
assert.equal(ruleFor([{ re: '(' }, { p: 'A' }], 'x').p, 'A', 'a bad pattern matches nothing');
assert.equal(ruleFor(undefined, 'x'), null);

const says = (stated, name, want) => assert.deepEqual(mediaDiffers(stated, name), want, name);
says(null, 'anything 12w', {});
says({ w: ['8'] }, 'Panel 8w 6k Round Zeus', {});
says({ w: ['8'] }, 'Panel 12w 6k Round Zeus', { size: '8W' });
says({ w: ['12', '18'] }, 'Led Deep Recessed B.B. 6w 3k', { size: '12W and 18W' });
says({ w: ['8', '15'] }, 'Led Panel 8w/10w Handi 6k', {});
says({ w: ['3+3'] }, 'Led Panel 3+3w Tri Color', {});
says({ w: ['0.5'] }, 'Led Bulb 0.5w (Jugnoo) 3K', {});
says({ range: [3, 50] }, 'Cob Dazzle 18w 6000k', {});
says({ range: [3, 50] }, 'Cob Dazzle 100w', { size: '3W to 50W' });
says({ l: ['25'] }, '95085 Water Heater Kiya Plus 15ltr Avatar', { size: '25 litre' });
says({ l: ['25'] }, 'Water Heater Iconic Metal 25Ltr. Avatar', {});
says({ way: ['6'] }, '8 WAY MCB D/D AVATAR Venus', { size: '6 way' });
says({ way: ['6'] }, '6/8 WAY MCB BOX W.LINE', {});
says({ way: ['8'] }, '8W DD', {});
says({ way: ['8'] }, '6W DD', { size: '8 way' });
says({ a: ['10'] }, 'Led Strip Choke 3A QC Series', { size: '10A' });
says({ k: ['3000'] }, 'Led Shine 9w 6k', { light: '3000K' });
says({ k: ['3000', '4000', '6500'] }, 'Led Shine 9w 6500k', {});
says({ k: ['3000'] }, 'Led Shine 9w Blue', { light: 'white' });
says({ k: ['3000', '4000', '6500'] }, '3watt Chota Bheem Pink', { light: 'white' });
says({ k: ['3000', '4000', '6500'] }, 'Track 20W 3IN1', {});
says({ k: ['3000'] }, 'Hammer Tri Color', { light: '3000K' });
says({ k: ['3000'] }, 'Led Shine 9w', {});
says({ w: ['9'] }, 'Led Shine 9w Blue', {});

const look = { src: 'a.mp4', poster: null, seconds: 10 };
const l = {
  codes: { 95085: 'K', 85001: 'P', 75591: 'B' },
  products: { K: { look, model: 'k.glb', says: { l: ['25'] }, photos: ['k.webp'] }, P: { photos: ['p.webp'] }, B: { look, says: { w: ['55'] } }, X: { model: 'x.glb' } },
  items: { 75319: [{ re: 'black', p: 'B', m: '3d' }, { re: 'white' }] },
  similar: { 85018: [{ p: 'X', s: 'the 8 module box' }], 85001: [{ p: 'X' }], 95085: [{ p: 'X' }], 75591: [], 75319: [{ re: 'white', p: 'X' }], 1: [{ p: 'gone' }] },
};
const shows = (code, name, want) => assert.deepEqual(pickMedia(l, code, name), want, `${code} ${name}`);
shows('95085', 'Kiya Plus 25ltr', { look, model: 'k.glb', photos: ['k.webp'], mayDiffer: false });
shows('95085', 'Kiya Plus 15ltr', { look, model: 'k.glb', photos: ['k.webp'], mayDiffer: true, size: '25 litre' });
shows('85018', '4*3 3M Amaze', { model: 'x.glb', size: 'the 8 module box' });
shows('85001', 'only photos of its own', { model: 'x.glb', photos: ['p.webp'], mayDiffer: false });
shows('75591', '55W Batten 6K', { look });
shows('75591', '10W COB 6K', null);
shows('75319', 'Nebula Black 55w', { look });
shows('75319', 'Nebula White', { model: 'x.glb' });
shows('75319', 'neither', null);
shows('1', 'a model that is gone', null);
shows('2', 'nothing known', null);
assert.equal(pickMedia(null, '1', 'x'), null);
assert.ok(pickMedia({ codes: l.codes, products: l.products }, '95085', 'Kiya Plus 15ltr'), 'an older list without items or similar');
console.log('itemPicture: ok');
