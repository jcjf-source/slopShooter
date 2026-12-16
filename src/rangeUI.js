import { activeMod } from './mods.js';
import { WEAPON_MAP, WEAPONS, RARITIES } from './data.js';
import { fmtNum } from './utils.js';
import { TARGETS } from './range.js';
import { icon } from './icons.js';

const $ = id => document.getElementById(id);

export function bindRange(g, ui) {
  const root = $('rangeUI');
  $('trialSelect').innerHTML = WEAPONS.map(({ id, name, color }, i) =>
    `<button data-trial="${id}" style="--c:${color}" title="${name} (${i+1})" aria-label="${name}">
      <img src="./assets/kits/${id}.webp" alt=""><span>${name}</span><kbd>${i+1}</kbd>
    </button>`).join('');
  $('btnRange').disabled = !g.renderer.supported;
  $('btnRange').onclick = () => g.startRange();
  $('rangeExit').onclick = () => exitRange(g,ui);
  $('rangeSolo').onclick = () => {
    if (g.audio.muted) ui.hangar.toggle('muted',false);
    g.range.solo = !g.range.solo;
    g.audio.setSolo(g.range.solo);
    $('rangeSolo').setAttribute('aria-pressed',String(g.range.solo));
  };
  root.addEventListener('click', e => {
    const target = e.target.closest('button[data-trial]');
    if (target && g.range && g.state === 'playing') g.range.choose(g, target.dataset.trial);
  });
}

export function exitRange(g, ui) {
  const page = g.range?.returnPage;
  g.leaveRange();
  if (page) ui.hangar.open(page);
}

export function rangeKey(g,key) {
  if (!g.range || g.state !== 'playing') return false;
  const item = /^Digit[1-6]$/.test(key) ? WEAPONS[+key.at(-1)-1].id :
    ({ KeyQ:'target', KeyC:'distance', KeyF:'size', KeyV:'grade', KeyB:'mod' })[key];
  if (!item) return false;
  g.range.choose(g,item);
  return true;
}

export function rangeState(g) {
  const r = g.range;
  document.body.classList.toggle('range', !!r);
  $('rangeUI').classList.toggle('hidden', !r || g.state !== 'playing');
  $('btnMenu1').textContent = r ? 'Exit range' : 'End run';
  $('btnRestart1').textContent = r ? 'Reset range' : 'Restart';
  if (!r) return;
  const w = WEAPON_MAP[g.weaponId];
  $('rangeUI').style.setProperty('--accent',w.color);
  $('rangeSolo').setAttribute('aria-pressed', String(r.solo));
  $('trialWeapon').textContent = w.name;
  $('trialArt').src = './assets/kits/' + w.id + '.webp';
  const mod=activeMod(g);
  $('trialPro').textContent = mod?.benefit||w.benefit;
  $('trialCon').textContent = mod?.cost||w.cost;
  $('trialMod').textContent = mod?.name||'Stock';
  $('rangeUI').classList.toggle('tuned',!!mod);
  $('trialTarget').textContent = TARGETS[r.target].name;
  $('trialDistance').textContent = r.distance ? 'Far' : 'Near';
  $('trialGrade').textContent = RARITIES[g.weaponRar].name;
  $('trialGrade').style.color = RARITIES[g.weaponRar].color;
  $('trialSize').textContent = g.squad.count;
  for (const btn of $('trialSelect').children) btn.setAttribute('aria-pressed',String(btn.dataset.trial === w.id));
}

export function rangeMeter(g, meter, ui) {
  ui.setText('trialDps', fmtNum(g.range.dps));
  ui.setText('trialAction', meter.label);
  $('trialFill').style.transform = 'scaleX(' + meter.value + ')';
}
