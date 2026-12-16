import { Game } from '../src/game.js';
import { randomStream } from '../src/operations.js';

export const noop = new Proxy({}, { get: () => () => {} });
export const stationary = {axis: () => ({x:0, y:0}), pointer:{}, touch:{active:false}};

export function memoryStore() {
  const items = new Map();
  return {
    getItem(key) { return items.get(key) ?? null; },
    setItem(key, value) { items.set(key, String(value)); },
    removeItem(key) { items.delete(key); },
    clear() { items.clear(); },
  };
}

export function fixture(seed='fixture',audio=noop) {
  Math.random=randomStream(seed);
  globalThis.localStorage=memoryStore();
  const renderer={supported:true,setBiome(){},updateCamera(){},scroll:0,overdrive:0,chromatic:0,bossDanger:0};
  return new Game(renderer,noop,audio,noop);
}
