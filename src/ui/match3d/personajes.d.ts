import type { BufferGeometry } from 'three';
export const RAD: number;
export function clamp(x: number, a?: number, b?: number): number;
export function mix(a: number, b: number, t: number): number;
export function smooth(a: number, b: number, x: number): number;
export function track(ts: number[], vs: number[], period?: number): (t: number) => number;
export interface Estilo { hipsY: number; spineY: number; chestY: number; headY: number; shY: number; shX: number; up: number; fo: number; handC: number; hipX: number; hipJ: number; thigh: number; shin: number; ank: number; zu: number; stretch: number; clear: number; foot: number[]; chin: number; hh: number; torso: number[][]; armLen: number }
export const ESTILOS: Record<'bloques' | 'atleta' | 'muneco' | 'caricatura', Estilo>;
export interface Kit { a: string; b: string; c: string; d: string; n: string }
export interface Aspecto { piel: string; pelo: string; peinado: string; barba?: boolean; cinta?: boolean }
export function construir(sp: Estilo, deporte: 'futbol' | 'basket' | 'f1', kit: Kit, look: Aspecto, op?: { ligero?: boolean; manguito?: boolean }): { geo: BufferGeometry; tris: number };
