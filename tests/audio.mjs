// Schedule the live buses, dynamics, stereo room, score and samples in Blink.
// Use --write for stereo WAVs in .qa. No audio device or OS volume changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { banks } from '../assets/audio/cues.js';
import { withBrowser } from './harness.mjs';

const write = process.argv.includes('--write');
const sampleRate = 44100;
const modes = ['solo', 'combat', 'mute', 'score', 'live', 'phone', 'switch', 'mod1', 'mod2', 'tour', 'overdrive'];
const requested = process.argv.filter(id => modes.includes(id));

async function render({ mode, sampleRate, write }) {
  const { AudioFX } = await import('/src/audio.js');
  const { Game } = await import('/src/game.js');
  const { tickWeapon } = await import('/src/arsenal.js');
  const { randomStream } = await import('/src/operations.js');
  const { VOICE_LIMITS } = await import('/src/mixer.js');
  const original=Math.random;
  Math.random=randomStream('rendered mix');
  const duration = { overdrive:36, mute: 5, tour: 42, score: 26, switch: 3 }[mode] || 18;
  const offline = new OfflineAudioContext(2, duration * sampleRate, sampleRate);
  let now = 0;
  const rejected=[];
  class Print extends AudioFX {
    voice(name,level,opts) {
      if(!this.samples.has(name))throw Error('Unknown audio cue '+name);
      const v=super.voice(name,level,opts);
      if(!v && opts?.group==='weapon' && this.active && this.mix.weapons)rejected.push(name);
      return v;
    }
    get now() { return now; }
  }
  const audio = new Print();
  audio.connect(offline);
  await audio.ready;
  audio.setScene('playing');
  const solo=mode==='solo'||mode==='phone'||mode.startsWith('mod');
  audio.setMusic(!solo);
  audio.setSolo(solo);
  audio.setMix({smallSpeakers:mode==='phone'});
  const items = ['rifle', 'machinegun', 'shotgun', 'sniper', 'rocket', 'laser'];
  const fps = mode==='phone'?30:60;
  const mock=new Proxy({}, {get:()=>()=>{}});
  const renderer={supported:true, setBiome(){}, updateCamera(){}, scroll:0,overdrive:0,chromatic:0,bossDanger:0};
  const game=new Game(renderer,mock,audio,mock);
  const axis={x:0,y:0}, input={axis:()=>axis,touch:{active:false},pointer:{}};
  game.autoDraft=game.autoAim=game.autoRecruit=true;
  if(mode==='live')game.startRun();
  let index=-1;
  let cancelled=0, dangerCount=0;
  const checkPools=()=>{
    for(const [k,v] of Object.entries(audio.voices)){
      peaks[k]=Math.max(peaks[k]||0,v.length);
      if(v.length>VOICE_LIMITS[k])throw Error('Voice overflow '+k);
    }
  };
  const peaks = {};
  for (let i = 0; i < duration * fps; i++) {
    now = i / fps;
    if (mode === 'mute') {
      if (i === 54) audio.setMute(true);
      if (i === 94) audio.setMute(false);
      if (i === 133) audio.setScene('paused');
      if (i === 193) audio.setScene('playing');
      if (i === 238) audio.setVisible(false);
      if (audio.scene !== 'playing' || !audio.active) continue;
      audio.updateMusic(1 / fps, true, false, false);
      audio.drive('laser', true, .9, .25);
      continue;
    }
    const n = Math.floor(now / 3), id=items[n];
    if (mode==='switch') {
      if(i%15===0 && i<fps){
        audio.shoot('rocket',{gap:.163});
        audio.stopWeapon();
        cancelled+=Number(!audio.voices.weapon.some(v=>v.start>now && v.end>now));
      }
      if(i===63){
        audio.gateClaim(5);
        audio.gateRarityUp(4);
        audio.levelUp();
        audio.bossWarn();
        dangerCount=audio.voices.danger.length;
      }
      checkPools();
      continue;
    }
    if(mode==='tour'){
      const world=Math.floor(now/6);
      audio.updateMusic(1/fps,true,false,false,{world,wave:world*10+1});
      if(i%fps===0 && now%6===4 && audio.score.style!==world)throw Error('Missed score transition '+world);
      checkPools();
      continue;
    }
    if (mode==='score') {
      audio.updateMusic(1/fps,true,now>=12&&now<16,now>=7&&now<14,
        {wave:5,bossPhase:now>=9&&now<14?2:0});
      checkPools();
      continue;
    }
    if(mode==='overdrive'){
      const k=Math.floor(now/2);
      if(k!==index){
        if(!game.range)game.startRange(items[0]);
        game.range.id=items[k%6];
        game.range.variant=Math.floor(k/6);
        game.range.grade=4;
        game.range.size=2;
        game.range.setup(game);
        game.stats.fireRate=24;
        game.overdrive=4;
        game.powers.rapid=4;
        index=k;
      }
      game.update(1/fps,input);
      if(i===146)audio.flank('open',-.71);
      if(i===287)audio.flank('arrive',-.71);
      if(i===376)audio.flank('clear',-.71);
      checkPools();
      continue;
    }
    if(mode==='live'){
      if(n!==index){index=n;game.equipWeapon(id);}
      if(game.odCharge>=100 && i>8*fps) game.triggerOverdrive();
      if(i===354)game.triggerDash({x:-1,y:0});
      axis.x=Math.sin(now*2)*.29;
      game.update(1/fps,input);
      checkPools();
      continue;
    }

    // The same triggers, charge times, motor automation, hit code and
    // follow-through as the playable range. Leave room to hear the tails.
    if(index!==n){
      if(game.range)game.range.choose(game,id);
      else game.startRange(id);
      if(mode.startsWith('mod')) {
        game.range.variant=Number(mode.at(-1));
        game.range.setup(game);
      }
      index=n;
    }
    const a=now-n*3;
    if(a>.045 && a<2.43) {
      if(mode==='combat' && now>12 && now<16)game.overdrive=.2;
      game.update(1/fps,input);
    } else {
      if(a>2.43){
        game.enemies.length=game.gates.length=0;
        tickWeapon(game,1/fps);
      }
      audio.updateMusic(1/fps,true,false,false);
    }
    if (mode === 'combat') {
      // Simultaneous mass hits, critical breaks, pickups, blasts, alerts.
      for (let j = 0; j < 75; j++) {
        audio.hit((i + j) % 7, ['normal', 'shield_melt', 'armor_res', 'swarm_shred'][i % 4], .57 * Math.cos(now * 5), .29);
        audio.coin();
        audio.kill(i * 75 + j + 1);
        audio.chainZap();
        audio.explode(j % 7 === 0, Math.sin(now * 4) * .65);
        audio.ricochet();
        audio.clusterPop();
      }
      if (i === 150) audio.gateClaim(4);
      if (i === 265) audio.dash(1);
      if (i === 419) audio.bossWarn();
      if (i === 544) audio.hurt();
      if (i === 630) audio.overdriveReady();
      if (i === 720) audio.overdrive();
      if (i === 890) audio.levelUp();
    }
    checkPools();
  }
  Math.random=original;
  const data = await offline.startRendering();
  const left = data.getChannelData(0), right = data.getChannelData(1);
  const level = value => Math.round(200 * Math.log10(Math.max(1e-7, value))) / 10;
  function analyse(from, to) {
    const start = Math.floor(from * sampleRate), end = Math.floor(to * sampleRate);
    let peak = 0, mid = 0, side = 0, l = 0, r = 0;
    for (let i = start; i < end; i++) {
      const a = left[i], b = right[i];
      peak = Math.max(peak, Math.abs(a), Math.abs(b));
      mid += ((a + b) * .5) ** 2;
      side += ((a - b) * .5) ** 2;
      l += a * a;
      r += b * b;
    }
    const rms = n => level(Math.sqrt(n / (end - start)));
    return { peak: level(peak), mono: rms(mid), stereo: rms(side), left: rms(l), right: rms(r) };
  }
  const sections = mode==='overdrive'?
    Array.from({length:18},(_,i)=>({id:items[i%6],variant:Math.floor(i/6),...analyse(i*2,i*2+2)})) : mode === 'tour' ?
    Array.from({length:7},(_,world)=>({world,...analyse(world*6+2,world*6+6)})) : mode === 'mute'
    ? [[1.1, 1.5], [2.95, 3.15], [4.22, 4.93]].map(([x, y]) => analyse(x, y))
    : items.slice(0,Math.floor(duration/3)).map((id, i) => ({ id, ...analyse(i * 3, i * 3 + 2.5) }));
  if (write) {
    const bytes = new Uint8Array(left.length * 4);
    const pcm = new Int16Array(bytes.buffer);
    for (let i = 0; i < left.length; i++) {
      pcm[i * 2] = Math.round(left[i] * 32767);
      pcm[i * 2 + 1] = Math.round(right[i] * 32767);
    }
    const base64 = [];
    for (let i = 0; i < bytes.length; i += 24000) base64.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24000))));
    window.mix = base64.join('');
  }
  return { rejected,samples: audio.samples.size, total: analyse(0, duration), sections, peaks, cancelled, dangerCount };
}

function exportWave(name, pcm) {
  const wav = Buffer.alloc(44);
  wav.write('RIFF');
  wav.writeUInt32LE(pcm.length + 36, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(pcm.length, 40);
  fs.mkdirSync('.qa', { recursive: true });
  fs.writeFileSync('.qa/' + name + '.wav', Buffer.concat([wav, pcm]));
}

await withBrowser(async (browser, origin) => {
  const page = await browser.newPage();
  page.on('console', msg => { if (msg.type() === 'warning') console.warn(msg.text()); });
  await page.route('**/__audio', route => route.fulfill({ contentType: 'text/html', body: '<title>Mix</title>' }));
  await page.goto(origin + '/__audio');
  for (const mode of requested.length ? requested : modes) {
    const stats = await page.evaluate(render, { mode, write, sampleRate });
    console.log(mode, stats.total, stats.peaks);
    if (write) {
      console.table(stats.sections);
      exportWave(mode, Buffer.from(await page.evaluate(() => window.mix), 'base64'));
    }
    assert.equal(stats.samples,Object.values(banks).flatMap(b=>Object.keys(b.cues)).length,'Missing or duplicate sound cues');
    assert.deepEqual(stats.rejected,[],'Dropped weapon cues in '+mode+' · '+stats.rejected.slice(0,6));
    assert.ok(stats.total.peak < -.2 && stats.total.peak > -30, 'Peak level out of range');
    assert.ok(stats.total.stereo > -66, 'Missing stereo image');
    if (mode==='tour') {
      for (const sector of stats.sections) assert.ok(sector.mono>-41,'No score at sector '+sector.world);
    }
    if (mode === 'mute') {
      for (const section of stats.sections) assert.ok(section.peak < -70, 'Leak after fade');
    }
    if (mode === 'solo' || mode==='phone' || mode.startsWith('mod')) {
      assert.equal(stats.peaks.world,0,'World effects allocated in Solo');
      assert.equal(stats.peaks.music,0,'Music allocated in Solo');
      for (const section of stats.sections) assert.ok(section.mono > -29, 'Missing ' + section.id);
      const values=stats.sections.map(x=>x.mono);
      assert.ok(Math.max(...values)-Math.min(...values)<6,'Large loudness jump across kits');
    }
    if(mode==='switch'){
      assert.equal(stats.cancelled,4,'Scheduled shots left on a previous kit');
      assert.equal(stats.dangerCount,3,'Missing warning while collecting rewards');
    }
  }
});
