// @ts-ignore — package ships a .d.ts referencing an internal, unpublished type package; shape verified at runtime
import indiaMapRaw from '@svg-maps/india';

export interface SvgMapLocation { id: string; name: string; path: string }
export interface SvgMap { label: string; viewBox: string; locations: SvgMapLocation[] }
export const indiaMap = indiaMapRaw as SvgMap;

export const norm = (s: string) => s.toLowerCase().trim();

const FX_A = 20.741539124402387, FX_B = -1409.2796136148202;
const FY_A = -23.105688024135063, FY_B = 868.7370437750793;

export function projectLatLng(lat: number, lng: number): [number, number] {
  return [FX_A * lng + FX_B, FY_A * lat + FY_B];
}

export function pathBBox(d: string): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let x = 0, y = 0, sx = 0, sy = 0, first = true;
  const re = /([mMlLz])([^mMlLz]*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(d))) {
    const cmd = match[1];
    if (cmd === 'z') { x = sx; y = sy; continue; }
    const nums = match[2].trim();
    const pairs = nums.length ? nums.split(/\s+/).map((p) => p.split(',').map(Number)) : [];
    pairs.forEach(([dx, dy], i) => {
      if (cmd === 'm' || cmd === 'l') {
        if (cmd === 'm' && i === 0 && first) { x = dx; y = dy; } else { x += dx; y += dy; }
      } else {
        x = dx; y = dy;
      }
      if (cmd === 'm' && i === 0) { sx = x; sy = y; }
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    });
    first = false;
  }
  return [minX, minY, maxX, maxY];
}

export function stateRings(name: string): [number, number][][] {
  const loc = indiaMap.locations.find((l) => norm(l.name) === norm(name));
  if (!loc) return [];
  const rings: [number, number][][] = [];
  let ring: [number, number][] = [];
  let x = 0, y = 0, first = true;
  const re = /([mMlLz])([^mMlLz]*)/g;
  let match: RegExpExecArray | null;
  const toLatLng = (px: number, py: number): [number, number] => [(py - FY_B) / FY_A, (px - FX_B) / FX_A];
  while ((match = re.exec(loc.path))) {
    const cmd = match[1];
    if (cmd === 'z') { if (ring.length > 2) rings.push(ring); ring = []; continue; }
    const nums = match[2].trim();
    const pairs = nums.length ? nums.split(/\s+/).map((p) => p.split(',').map(Number)) : [];
    pairs.forEach(([dx, dy], i) => {
      if (cmd === 'm' || cmd === 'l') { if (cmd === 'm' && i === 0 && first) { x = dx; y = dy; } else { x += dx; y += dy; } } else { x = dx; y = dy; }
      if ((cmd === 'm' || cmd === 'M') && i === 0 && ring.length > 2) { rings.push(ring); ring = []; }
      ring.push(toLatLng(x, y));
    });
    first = false;
  }
  if (ring.length > 2) rings.push(ring);
  return rings;
}
export const stateNames = () => indiaMap.locations.map((l) => l.name);

export function unionBBox(boxes: [number, number, number, number][]): [number, number, number, number] | null {
  if (!boxes.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x0, y0, x1, y1] of boxes) {
    minX = Math.min(minX, x0); minY = Math.min(minY, y0);
    maxX = Math.max(maxX, x1); maxY = Math.max(maxY, y1);
  }
  return [minX, minY, maxX, maxY];
}
