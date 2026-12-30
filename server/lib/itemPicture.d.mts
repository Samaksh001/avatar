export interface PictureRule { re?: string; p?: string; file?: string; m?: '3d' | 'none' }
export interface MediaSays { w?: string[]; range?: [number, number]; k?: string[]; l?: string[]; way?: string[]; a?: string[] }
export function ruleFor(rules: PictureRule[] | undefined | null, name: string): PictureRule | null;
export function mediaDiffers(says: MediaSays | undefined | null, name: string): { size?: string; light?: string };
export interface MediaFilm { src: string; poster: string | null; seconds: number }
export interface ProductFilms { look?: MediaFilm; detail?: MediaFilm; model?: string; says?: MediaSays; photos?: string[]; web?: 1; webHas?: string[] }
export interface SimilarRule { re?: string; p?: string; s?: string }
export interface MediaList { codes: Record<string, string>; products: Record<string, ProductFilms>; items?: Record<string, PictureRule[]>; similar?: Record<string, SimilarRule[]> }
export interface ItemMedia { look?: MediaFilm; detail?: MediaFilm; model?: string; photos?: string[]; mayDiffer?: boolean; size?: string; light?: string; web?: string; webHas?: string[] }
export function pickMedia(list: MediaList | null | undefined, code: string, name: string): ItemMedia | null;
