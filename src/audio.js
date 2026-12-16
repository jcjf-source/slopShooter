import { Mixer, glide } from './mixer.js';
import { Score, TRACKS, trackForWave } from './score.js';

const clamp = (a, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, a));
const interval = n => 2 ** (n / 12);

export class AudioFX extends Mixer {
  constructor() {
    super();
    this.score = new Score(this);
    this.trackOverride = null;
    this.runs = 0;
    this.previewIndex = -1;
    this.previewBoss = false;
    this.wind = [];
    this.sustain = null;
    this.motor = '';
    this.density = new Map();
    this.lastPulse = -1;
    this.jetStart = 0;
    this.rolling = '';
  }

  // The jukebox gets a separate transport so a preview can never seek or
  // change the sector of a paused run. The clock is idle outside the jukebox.
  previewTrack(index, boss = false) {
    this.stopPreview();
    if (!Number.isInteger(index) || !TRACKS[index] || this.scene === 'playing' || this.scene === 'draft') return false;
    this.unlock();
    if (!this.active || this.solo || !this.musicOn || !this.mix.score) return false;
    this.previewIndex = index;
    this.previewBoss = !!boss;
    this.applyLevels();
    this.preview = new Score(this);
    this.tickPreview();
    this.previewTimer = setInterval(() => this.tickPreview(), 55);
    return true;
  }

  tickPreview() {
    this.preview?.update({ world: this.previewIndex, boss: this.previewBoss });
  }

  stopPreview() {
    if (this.previewIndex < 0) return;
    clearInterval(this.previewTimer);
    this.preview = null;
    this.previewIndex = -1;
    this.previewBoss = false;
    for (const voice of this.voices.music) this.release(voice, .04);
    this.applyLevels();
  }

  setScene(scene) {
    if (scene === this.scene) return;
    this.stopPreview();
    const from = this.scene;
    this.scene = scene;
    if (scene !== 'playing') {
      this.stopWeapon();
      this.wind.forEach(v => this.release(v, .12));
      this.wind.length = 0;
      for (const key of ['world','danger'])
        for (const v of this.voices[key]) this.release(v, .048);
      if (scene!=='draft') for (const v of this.voices.alert) this.release(v,.043);
    }
    if (scene === 'playing' && from !== 'paused' && from !== 'draft') {
      this.score.reset(this.runs++);
      this.last.clear();
    }
    if (scene !== 'draft' && scene !== 'playing') {
      for (const v of this.voices.music) this.release(v, .05);
    }
    this.applyLevels();
  }

  updateMusic(dt, playing, overdrive, boss, opts = {}) {
    this.setScene(playing ? 'playing' : opts.draft ? 'draft' : 'paused');
    if (!this.active) return;
    const world = TRACKS[this.trackOverride] ? this.trackOverride :
      opts.horde && opts.wave ? trackForWave(opts.wave) : opts.world;
    this.score.update({ ...opts, world, overdrive, boss });
    if (playing && !this.solo) this.ambience(opts.world ?? Math.floor(((opts.wave||1)-1)/10)%7);
  }

  ambience(world) {
    if (!this.samples.has('wind') || (this.wind.length && world === this.sectorSound)) return;
    for (const v of this.wind) this.release(v,.55);
    this.wind.length = 0;
    this.sectorSound = world;
    // Two unsynchronised beds, with the texture and playback rate of the sector.
    // Fade in, including when the tab resumes on a phone.
    const air = ['wind','rain','rain','kiln','void','kiln','wind'][world] || 'wind';
    const pitch = [1,1.03,.659,.925,1,.716,1.41][world] || 1;
    for (const pan of [-.76,.76]) {
      const v = this.voice(air,0,{loop:true,pitch:pitch*(pan<0?1:.935),pan,offset:pan>0?1.2:0});
      if(!v)continue;
      this.wind.push(v);
      glide(v.amp.gain,air==='void'?.048:.069,this.now,.38);
    }
  }

  // Player sound is close and mostly centred. World hits can track far
  // across the stereo field without moving the player's sonic centre.
  gun(name, gain, pan, pitch = 1, delay = 0, jitter = .036) {
    return this.voice(name, gain, { group: 'weapon', pitch, pan, delay, jitter });
  }
  shoot(id, { cycle = .4, gap = .07, pan = 0, spin = 0, od = false, focus = 0, mod = null } = {}) {
    if (!this.active || !this.mix.weapons) return;
    const p = pan * .43;
    const force = (od ? 1.065 : 1)*(mod?.pitch||1);
    const tune=mod?.id;
    switch (id) {
      case 'rifle': {
        // Print all three on the audio clock, even on a dropped video frame.
        const g = .445 * clamp(Math.sqrt(cycle / .29), .58, 1);
        if(tune==='double') {
          this.gun('pulse',g*1.29,p-.17,.94*force);
          this.gun('pulse',g*1.24,p+.17,1.07*force,gap);
          this.gun('pulseCrown',g*.72,p,force,gap);
          break;
        }
        this.gun('pulse', g, p - .105, .94 * force);
        this.gun('pulse', g * .93, p + .105, 1.025 * force, gap);
        this.gun('pulse', g * 1.08, p, 1.09 * force, gap * 2);
        if(tune==='echo'){
          this.gun('pulse',g*1.09,p-.14,.93*force,gap*3);
          this.gun('pulseCrown',g*.53,p+.22,.8*force,gap*3);
        }else this.gun('pulseCrown', g * .48, p, force, gap * 2);
        break;
      }
      case 'machinegun': {
        const speed = .87 + .18 * spin;
        // Retain room for the underlying motor at the highest cadences.
        const body = .55 * clamp(Math.sqrt(cycle / .096), .63, 1);
        this.gun('rotor', body*(tune==='furnace'?.82+spin*.2:1), p + this.random() * .18 - .09, speed * force, 0, .076);
        break;
      }
      case 'shotgun':
        if (tune==='lance') {
          this.gun('lance',.84,p,1.23*force);
          this.gun('plate',.17,p-.24,1.65,Math.min(.32,cycle*.47));
        } else {
          this.gun('scatter', tune==='quake'?.72:.82, p, .93 * force);
          if(tune==='quake')this.gun('thunder',.421,p-.17,1.09,.038);
          this.gun('ratchet', .365, p + .21, clamp(.46 / cycle, .92, 1.91), Math.min(.37, cycle * .42));
        }
        this.duck(.59, .075, .22, true);
        this.duck(.74, .062, .24);
        break;
      case 'sniper':
        this.gun('rail', tune==='nova'?.74:.85, p, .978 * force);
        if(tune==='nova')this.gun('thunder',.48,p+.15,1.29,.059);
        if(tune==='snap')this.gun('glass',.165,p-.27,1.78,.016);
        this.duck(.5, .09, .215, true);
        this.duck(.7, .073, .27);
        break;
      case 'rocket': {
        const g = .66 * clamp(Math.sqrt(cycle / .54), .65, 1);
        if(tune==='comet'){
          for(let i=0;i<3;i++)this.gun('comet',g*.91,p+(i-1)*.32,(.746+i*.085)*force,gap*i);
        }else if(tune==='meteor'){
          this.gun('pod',g*1.21,p,force);
          this.gun('thunder',g*.71,p-.11,.87,.012);
        }else {
          this.gun('pod', g, p - .3, .93 * force);
          this.gun('pod', g, p + .3, 1.077 * force, gap);
        }
        this.duck(.67, .095, .21, true);
        break;
      }
      case 'laser':
        // Focus adds a restrained glass overtone. The beam itself is one
        // continuous voice, regardless of how many damage ticks it deals.
        if (focus > .9 && this.allowed('harmonic', .55)) {
          this.gun('shield', .125, p + .21, 1.35 * force);
        }
        break;
    }
  }

  equip(id, quick, pan) {
    // A common latch followed by a short timbre unique to the arriving kit.
    // Route via the weapon bus so solo and channel volume stay consistent.
    const [name,pitch] = {
      rifle:['pulseCrown',1.69], shotgun:['ratchet',1.26],
      machinegun:['ratchet',.71], sniper:['glass',1.48],
      rocket:['plate',.79], laser:['shield',1.39],
    }[id];
    const side=pan*.4;
    this.gun('tap',.28,-side,.71,0,.057);
    this.gun(name,quick?.33:.246,side,pitch,quick?0:.049);
    if(quick) {
      this.gun('arc',.25,side,1.24);
      this.notes('ping',[7,12],.27,.043,.056,'weapon');
      this.duck(.65,.093,.128);
    }
  }
  charge(seconds, pan, mod) {
    if (!this.active || !this.mix.weapons) return;
    this.release(this.spool, .02);
    this.spool = this.gun('spool', mod?.id==='nova'?.4:.35, pan * .36, clamp(.238 / seconds, .54, 2.58), 0, 0);
  }
  stopWeapon(tail = false) {
    for (const voice of this.voices.weapon) this.release(voice, voice===this.sustain ? .083 : .029);
    if (tail && this.sustain) this.gun('cutOut', this.motor === 'laser' ? .245 : .149,
      .057, this.motor === 'laser' ? 1.04 : .64);
    this.spool = this.sustain = null;
    this.locked=false;
    this.motor = this.rolling = '';
    if(this.edge)glide(this.edge.gain,0,this.now,.12);
    if(this.scoreSpace)glide(this.scoreSpace.gain,0,this.now,.12);
    if(this.weaponTrim)glide(this.weaponTrim.gain,1,this.now,.12);
  }
  drive(id, firing, amount, pan, od = false, mod = null) {
    const name = id === 'laser' ? 'prism' : id === 'machinegun' ? 'turbine' : '';
    const active = this.active && this.mix.weapons && firing;
    if (this.motor && (!active || id !== this.motor)) this.stopWeapon(!!this.active);
    if (!active) {
      if (this.rolling) {
        glide(this.edge.gain,0,this.now,.24);
        glide(this.scoreSpace.gain,0,this.now,.17);
        glide(this.weaponTrim.gain,1,this.now,.17);
        this.rolling='';
      }
      return;
    }
    const t = this.now;
    const sustained = id === 'rifle' || id === 'machinegun' || id === 'laser';
    const music = this.musicOn && !this.solo && this.samples.has('kick');
    // Leave the initial attack intact. Ease back long volleys so the bass
    // harmonics and snare stay audible even with the small-speaker low cut.
    const space = sustained && music ? Math.min(1, this.mix.score / 66) : 0;
    glide(this.scoreSpace.gain, -4.85 * space, t, .33);
    glide(this.weaponTrim.gain, 1 - (this.mix.smallSpeakers ? .23 : .17) * space, t, space ? .88 : .12);
    if (this.rolling!==id) {
      this.rolling=id;
      this.jetStart=t;
      // Ease the top end of prolonged volleys to make long sessions less harsh.
      glide(this.edge.gain,id==='machinegun'?-2.8:id==='laser'?-2.3:-1.65,t,4.8);
    }
    if (!name) return;
    if (!this.sustain) {
      this.sustain = this.voice(name, 0, { group: 'weapon', loop: true, pan: pan * .4 });
      if (!this.sustain) return;
      this.motor = id;
      this.lastPulse = -1;
      if (id === 'laser') {
        this.gun('cutIn', .52, pan * .41,mod?.pitch||1);
        if(mod?.id==='fork')this.gun('glass',.19,-pan*.44,1.33,.058);
      }
      else this.gun('ratchet', .23, pan * .32, 1.46);
    }
    if (t < this.lastPulse + .034) return;
    this.lastPulse = t;
    const v = this.sustain, a = clamp(amount);
    if(a<.72)this.locked=false;
    if(!this.locked && a>=.99 && mod?.id!=='fork'){
      this.locked=true;
      if(this.allowed('phaseLock',1.45))this.gun('phaseLock',.24,pan*.31,id==='laser'?1.21:.78);
    }
    const elapsed=t-this.jetStart;
    const modulation=Math.sin(elapsed*2.031)+.55*Math.sin(elapsed*3.721);
    const speed = (id === 'laser' ? .883 + a * .22 + modulation*.011 : .54 + a * .74) * (od ? 1.085 : 1);
    const gain = id === 'laser' ? .36 + .078 * a - clamp((elapsed-2)/4)*.081 : .11 + .107 * a;
    glide(v.amp.gain, gain, t, .068);
    glide(v.source.playbackRate, speed*(mod?.pitch||1), t, .097);
    glide(v.panner.pan, pan * .45 + modulation*(mod?.id==='fork'?.21:id==='laser'?.09:.032), t, .072);
  }

  // Hits are clustered in time, with distinct routes for the first contact,
  // critical break and low-frequency explosion. Crowds never consume a voice
  // needed for firing, health warnings or the score.
  // Preserve the first impact. Attenuate only that family of sounds when
  // events pile up, then let it recover continuously in quieter passages.
  headroom(family, seconds = .5, aggression = .57) {
    const now = this.now;
    const old = this.density.get(family);
    const load = old ? old.load * Math.exp((old.time - now) / seconds) : 0;
    this.density.set(family, { load: load + 1, time: now });
    return 1 / (1 + aggression * load);
  }
  hit(crit = 0, tag = 'normal', pan = 0, depth = 0) {
    if (!this.allowed('hit', .079)) return;
    const name = tag === 'armor_res' ? 'plate' : tag === 'armor_pierce' ? 'glass'
      : tag.startsWith('shield') ? 'shield' : 'impact';
    const volume = tag === 'meatshot' ? .41 : name === 'shield' ? .173 : .25;
    const g = (1 - clamp(depth) * .48) * this.headroom('contact', .35, .22);
    this.voice(name, volume * g, { pan, pitch: tag === 'meatshot' ? .71 : 1, jitter: .16 });
    if (crit && this.allowed('crit', .205)) {
      this.voice('glass', .19 * g, { pitch: 1.07 + Math.min(crit, 3) * .111, pan, jitter: .08 });
    }
  }
  explode(big = false, pan = 0, depth = 0) {
    if (!this.allowed(big ? 'boom' : 'blast', big ? .293 : .158)) return;
    const g = this.headroom('explosion', .59, .76);
    this.voice('blast', (big ? .507 : .333) * g * (1 - .48 * clamp(depth)),
      { pitch: big ? .81 : 1.14, jitter: .113, pan });
    if (big && g > .54) this.duck(.72, .083, .21);
  }
  ricochet() {
    if (this.allowed('bounce', .34)) this.voice('deflect', .12 * this.headroom('bounce', .57, .4), { pan: this.random() * 1.37 - .685, jitter: .22 });
  }
  clusterPop() {
    if (this.allowed('cluster', .124)) this.voice('blast', .158 * this.headroom('explosion', .59, .76), { pitch: 1.73, pan: this.random() - .5, jitter: .143 });
  }
  chainZap() {
    if (this.allowed('zap', .158)) this.voice('arc', .153 * this.headroom('arc', .38, .36), { pitch: .94, jitter: .19, pan: this.random() - .5 });
  }
  missileLaunch() {
    if (this.allowed('micro', .34)) this.voice('pod', .26, { pitch: 1.39, jitter: .08, pan: -.31 });
  }
  vortex() {
    if (this.allowed('vortex', .72)) this.voice('rush', .305, { pitch: .684, pan: .19 });
  }
  kill(combo) {
    // Let the hit do most of the work. Announce milestones, not each kill.
    if (combo < 15 || ![15, 40, 80, 150, 250, 500].includes(combo) && combo % 1000) return;
    if (this.allowed('combo', 2)) this.notes('ping', [0, 7, 14], .125, .048, 0, 'world');
  }
  coin() {
    if (this.allowed('coin', .294)) this.voice('ping', .103, { pitch: this.random() > .5 ? 1.5 : 2, pan: .23 });
  }

  // Damage and boss warnings retain a dedicated voice budget during rewards.
  signal(name, volume, pitch = 1, delay = 0, pan = 0) {
    return this.notify(name,volume,pitch,delay,pan,'danger');
  }
  notify(name, volume, pitch = 1, delay = 0, pan = 0, group = 'alert') {
    return this.voice(name, volume, { pitch, delay, pan, group });
  }
  notes(name, steps, level, gap, delay = 0, group = 'alert') {
    for (let i = 0; i < steps.length; i++) {
      this.notify(name, level * (1 - i * .054), interval(steps[i]), delay + gap * i, (i % 2 ? .18 : -.18), group);
    }
  }
  gatePump(progress = .5) {
    if (!this.allowed('gate', .103)) return;
    this.voice('tap', .169, { pitch: .73 + .82 * clamp(progress), pan: .48 });
  }
  gateTick(tier) {
    if (this.allowed('tick', .19)) this.notes('ping', [0, 4, 7, 12].slice(0, 2 + (tier > 2)), .171, .047);
  }
  gateRarityUp(rank) {
    if (this.allowed('rarity', .34)) this.notes('chime', rank < 3 ? [0, 7] : [0, 7, 12], .215, .059);
  }
  gateClaim(rank = -1) {
    if (!this.allowed('claim', .145)) return;
    this.notify('ratchet', .25, 1.12);
    this.notes('chime', rank < 0 ? [-5, 2] : rank >= 3 ? [-12, -5, 2, 7, 14] : [-5, 0, 7], .245, .064);
    this.duck(.72, .076, .3);
  }
  armorBreak(stage = 1) {
    if (!this.allowed('break', .19)) return;
    this.notify('glass', .416, .79 + Math.min(3, stage) * .12);
    this.notify('plate', .37, .65, .029);
  }
  colossusSalvoWarn() {
    if (!this.allowed('salvo', .84)) return;
    this.warnMix(.36);
    this.signal('alarm', .322, 1.92);
    this.signal('alarm', .29, 1.92, .221);
  }
  bellkeeper(pan = 0) {
    if (!this.allowed('bellkeeper', .45)) return;
    this.warnMix(.36);
    this.duck(.61, .29, .26);
    this.signal('toll', .394, .749, 0, pan);
  }
  overdriveReady() {
    if (this.allowed('ready', 3)) this.notes('chime', [-5, 7, 14], .26, .082);
  }
  bridge(opening) {
    const v=this.voice('gantry',.235,{pan:opening?.64:.01});
    if(v?.panner)glide(v.panner.pan,opening?0:.64,v.start+.15,.99);
  }
  flank(phase,pan){
    if(phase==='open'){
      this.signal('rush',.33,.73,0,pan);
      this.signal('rift',.475,1,.035,pan);
      this.warnMix(.47);
      this.duck(.67,.37,.21);
    } else if(phase==='arrive'){
      this.warnMix(.19);
      this.signal('blast',.4,.83,0,pan);
      this.signal('arc',.21,.65,.027,pan);
    } else {
      this.notes('chime',[0,4,7,14],.23,.054);
      this.notify('lift',.22,1.3,0,pan);
    }
  }
  fieldWarn(world,pan) {
    if(!this.allowed('field',.84))return;
    this.warnMix(.38);
    const pitch=[1,1.16,.93,1.26,.78,.86,1.42][world]||1;
    this.signal('alarm',.295,pitch,0,pan);
    this.signal('alarm',.245,pitch*1.25,.207,pan);
    if(world===4)this.signal('cutOut',.21,.54,.085,pan);
  }
  fieldStrike(world) {
    if(!this.allowed('strike',.44))return;
    this.signal(world===3||world===2?'thunder':'arc',.268,world===6?1.42:.81);
  }
  threat(attack, pan = 0) {
    if (!['sweepLaser','meteor','charge','blinkSlash','pylons','slam'].includes(attack) ||
        !this.allowed('threat',1.14)) return;
    this.warnMix(.28);
    if (attack === 'pylons') {
      this.signal('shield', .315, .72, 0, pan);
      this.notes('ping', [-5,0,7], .14, .064);
    } else if (attack === 'sweepLaser') {
      this.signal('spool', .28, .73, 0, pan);
      this.notify('arc', .22, .59, .21, -pan);
    } else {
      this.signal('alarm', .207, 1.57, 0, pan);
      this.notify('plate', .23, .81, .138, pan);
    }
  }
  deflect() {
    this.signal('glass', .39, 1.38, 0, -.29);
    this.signal('pulseCrown', .41, .81, .038, .31);
    this.notes('chime', [0,7,12], .231, .049, .081);
    this.duck(.56, .105, .188);
  }
  dash(pan = 0) {
    this.signal('rush', .539, 1.12, 0, pan * .58);
    this.notify('tap', .28, .51, .009, -pan * .47);
  }
  overdrive() {
    this.notify('lift', .676, 1.24);
    this.notify('blast', .371, .91, .402);
    this.notes('chime', [-12, 0, 7, 12], .218, .046, .38);
    this.duck(.38, .36, .31);
  }
  levelUp() {
    if (this.allowed('level', .69)) this.notes('ping', [-5, 0, 7], .187, .074);
  }
  bossWarn() {
    this.signal('alarm', .578, .85);
    this.signal('alarm', .55, .79, .49);
    this.signal('alarm', .49, .66, .98);
    this.duck(.41, .46, .8);
  }
  bossPhase() {
    if (!this.allowed('phase', .51)) return;
    this.signal('alarm', .47, .65);
    this.notify('lift', .38, 1.33);
    this.duck(.54, .255, .43);
  }
  hurt() {
    if (!this.allowed('hurt', .239)) return;
    this.signal('hurt', .58);
    this.duck(.48, .124, .183);
  }
  heartbeat(intensity) {
    if (this.allowed('heart', .95 - .41 * intensity)) this.signal('heart', .29 + intensity * .17);
  }
  merge() {
    if (!this.allowed('merge', .295)) return;
    this.notify('ratchet', .256, 1.56);
    this.notes('ping', [-12, -5], .206, .069);
  }
  warp() { this.notify('lift', .579, .81); }
  powerUp() {
    if (this.allowed('up', .427)) this.notes('ping', [0, 7, 12, 19], .17, .059);
  }
  achievement() {
    if (!this.allowed('award', .74)) return;
    this.notify('rush', .25, .812);
    this.notes('chime', [-12, -5, 0, 4, 7, 12], .267, .083, .079, 'ui');
  }
  gameOver() {
    this.notify('hurt', .47, .637);
    this.notes('chime', [0, -5, -9, -12, -17], .275, .207, .176, 'ui');
  }
  draftOpen(cards = 3, synergy = false) {
    if (!this.allowed('draft', .22)) return;
    for (let i = 0; i < Math.min(4, cards); i++) this.notify('tap', .19, .65 + .29 * i, i * .054, i * .27 - .36, 'ui');
    if (synergy) this.notes('chime', [0, 7], .19, .054, .15, 'ui');
  }
  draftPick() { this.notes('ping', [-5, 7], .275, .05, 0, 'ui'); }
  uiClick() { if (this.allowed('click', .044)) this.notify('tap', .246, 1.08, 0, 0, 'ui'); }
  uiBuy() { this.notes('ping', [2, 9], .197, .066, 0, 'ui'); }
  ascend() {
    this.notify('lift', .47, .85, 0, 0, 'ui');
    this.notes('chime', [-12, -5, 0, 7, 12, 19], .277, .093, .42, 'ui');
  }
}
