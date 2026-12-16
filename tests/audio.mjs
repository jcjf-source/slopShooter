// Schedule the live buses, dynamics, stereo room, score and samples in Blink.
// Use --write for stereo WAVs in .qa. No audio device or OS volume changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { banks } from '../assets/audio/cues.js';
import { TRACKS } from '../src/score.js';
import { withBrowser } from './harness.mjs';
import './score.mjs';

const write = process.argv.includes('--write');
const sampleRate = 44100;
const modes = ['solo', 'combat', 'mute', 'score', 'live', 'phone', 'switch', 'mod1', 'mod2', 'tour', 'overdrive', 'segue', 'crossing', 'chapters'];
// Optional long renders, e.g. node tests/audio.mjs track0 boss4 --bars=16 --write
const songs = TRACKS.flatMap((_,i)=>['track'+i, 'boss'+i, 'phone'+i]);
const requested = process.argv.filter(id => modes.includes(id) || songs.includes(id) || ['opening','mobile','sampler'].includes(id));
const bars = Number(process.argv.find(s=>s.startsWith('--bars='))?.slice(7) ?? '16');
assert.ok(Number.isInteger(bars) && bars > 0 && bars <= 128, 'Expected --bars between 1 and 128');

async function render({ mode, sampleRate, write, song, bars }) {
  const { AudioFX } = await import('/src/audio.js');
  const { TRACKS } = await import('/src/score.js');
  const { Game } = await import('/src/game.js');
  const { tickWeapon } = await import('/src/arsenal.js');
  const { randomStream } = await import('/src/operations.js');
  const { VOICE_LIMITS } = await import('/src/mixer.js');
  const original=Math.random;
  Math.random=randomStream('rendered mix');
  // This is a fresh test-only browser origin. Keep the opening and live
  // renders independent of achievements earned by earlier test modes.
  localStorage.removeItem('squadSurgeV2');
  // A short, bar-aligned audition of every sector. Let the first boss's
  // eighth bar resolve to a final downbeat, then leave room for the hall.
  const sampler = mode === 'sampler';
  let end = 0;
  const playlist = [...TRACKS,TRACKS[0]].map((track,i)=>{
    const boss = i === TRACKS.length;
    const start = end;
    end += (boss || i===4 ? 8 : 4) * 240 / track.bpm;
    return { title:track.title, world:boss ? 0 : i, boss, start, end };
  });
  const duration = sampler ? end + 3.5 : song ? bars * 240 / song.bpm :
    { chapters:42, crossing:9, overdrive:36, mute: 5, tour: 42, score: 26, switch: 3 }[mode] || 18;
  const offline = new OfflineAudioContext(2, duration * sampleRate, sampleRate);
  let now = 0;
  const rejected=[], gantry=[];
  class Print extends AudioFX {
    unlock() {} // Offline rendering has no audio device to resume.
    voice(name,level,opts) {
      if(!this.samples.has(name))throw Error('Unknown audio cue '+name);
      const v=super.voice(name,level,opts);
      if(!v && opts?.group==='weapon' && this.active && this.mix.weapons)rejected.push(name);
      if(!v && opts?.group==='music')rejected.push(name);
      if(name==='gantry' && v?.panner)gantry.push(v.panner.pan.value);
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
  audio.setMix({smallSpeakers:mode.startsWith('phone') || mode==='mobile'});
  if (mode==='segue' || mode==='tour') audio.setMix({effects:0});
  const items = ['rifle', 'machinegun', 'shotgun', 'sniper', 'rocket', 'laser'];
  const fps = ['phone','mobile','segue','chapters'].includes(mode)?30:60;
  const mock=new Proxy({}, {get:()=>()=>{}});
  const renderer={supported:true, setBiome(){}, updateCamera(){}, scroll:0,overdrive:0,chromatic:0,bossDanger:0};
  const game=new Game(renderer,mock,audio,mock);
  const axis={x:0,y:0}, input={axis:()=>axis,touch:{active:false},pointer:{}};
  game.autoDraft=game.autoAim=game.autoRecruit=true;
  const opening = mode==='opening' || mode==='mobile';
  if(mode==='live' || opening || mode==='crossing')game.startRun();
  if(mode==='crossing')game.startWave(3);
  let index=-1;
  let cancelled=0, dangerCount=0;
  const checkPools=()=>{
    for(const [k,v] of Object.entries(audio.voices)){
      peaks[k]=Math.max(peaks[k]||0,v.length);
      if(v.length>VOICE_LIMITS[k])throw Error('Voice overflow '+k);
    }
  };
  const peaks = {};
  const scheduled = performance.now();
  let rendering, renderedMs = 0;
  for (let i = 0; i < duration * fps; i++) {
    now = i / fps;
    // A full four-minute arrangement would otherwise activate thousands of
    // not-yet-audible sources at once. Pause the offline clock between batches,
    // leaving headroom for the scheduler, as in the live game.
    if ((song || sampler) && i && i % (fps * 4) === 0) {
      const start = performance.now();
      const paused = offline.suspend(now - .25);
      if (!rendering) rendering = offline.startRendering();
      else await offline.resume();
      await paused;
      renderedMs += performance.now() - start;
    }
    if (sampler) {
      const next = playlist.find(row=>row.end > now+.25) ?? playlist.at(-1);
      if (now<end-.1) audio.score.update(next);
      checkPools();
      continue;
    }
    if (song) {
      audio.score.update({world:Number(mode.at(-1)),boss:mode.startsWith('boss')});
      checkPools();
      continue;
    }
    if (mode === 'segue') {
      // A live sector transition, a draft, pause, switch previews, stop
      // the tail, then resume pinned to a different track from the sector.
      if (i===180) audio.setScene('paused');
      if (i===189) audio.previewTrack(4);
      if (i===246) audio.previewTrack(6,true);
      if (i===297) audio.previewTrack(2);
      if (i===299) audio.previewTrack(5);
      if (i===301) audio.previewTrack(3);
      if (i===303) audio.previewTrack(0);
      if (i===360) audio.stopPreview();
      if (i===378) audio.trackOverride=1;
      if (i===456) audio.setMusic(false);
      if (i===480) audio.setMusic(true);
      if (i<180 || i>=378) {
        const draft=i>=135&&i<156;
        audio.updateMusic(1/fps,!draft,false,false,{world:i<54?0:3,draft});
      } else audio.tickPreview();
      if (i===166 && audio.score.style!==3) throw Error('Missed sector change');
      if (i===350 && (audio.previewIndex!==0 || audio.score.style!==3)) throw Error('Preview changed a paused run');
      if (i===382 && (audio.score.style!==1 || audio.sectorSound!==3)) throw Error('Pinned music changed the ambience');
      checkPools();
      continue;
    }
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
    if(mode==='chapters'){
      // Compress three sector openings into one mobile run. Keep ambient
      // effects on the real sector and fire into each new arrangement.
      const chapter=Math.floor(now/6);
      const wave=[1,5,8,11,15,18,21][chapter];
      const world=Math.floor((wave-1)/10);
      const boss=wave%5===0, firing=now%6>=3;
      audio.updateMusic(1/fps,true,boss&&firing,boss,{world,horde:true,wave,bossPhase:firing?2:1});
      if(now%6===4 && (audio.score.style!==[0,3,4,1,5,6,2][chapter] || audio.sectorSound!==world))
        throw Error('Wrong score or ambience at wave '+wave);
      audio.drive('rifle',firing,.8,.1);
      if(firing && i%5===0) audio.shoot('rifle',{gap:5/fps,od:boss});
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
      if (i===7*fps) audio.bossWarn();
      audio.updateMusic(1/fps,true,now>=12&&now<16,now>=7&&now<14,
        {wave:5,bossPhase:now>=9&&now<14?2:0});
      checkPools();
      continue;
    }
    if(mode==='crossing'){
      // Clear both waves on cue and let the real checkpoint logic trigger
      // the moving belt, the return to a single lane and the boss downbeat.
      if(i===fps || i===5*fps)game.enemies.length=game.spawnQueue.length=game.gates.length=0;
      if(i===2*fps)game.run.goTo='right';
      game.update(1/fps,input);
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
    if(mode==='live'||opening){
      if(!opening && n!==index){index=n;game.equipWeapon(id);}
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
  const started = performance.now();
  if (rendering) await offline.resume();
  const data = await (rendering || offline.startRendering());
  const speed = {
    scheduleMs:Math.round(started-scheduled-renderedMs),
    renderMs:Math.round(performance.now()-started+renderedMs),
    seconds:Math.round(duration),
  };
  const left = data.getChannelData(0), right = data.getChannelData(1);
  const level = value => Math.round(200 * Math.log10(Math.max(1e-7, value))) / 10;
  function analyse(from, to) {
    const start = Math.floor(from * sampleRate), end = Math.floor(to * sampleRate);
    let peak = 0, mid = 0, side = 0, l = 0, r = 0, gap = 0, quiet = 0;
    for (let i = start; i < end; i++) {
      const a = left[i], b = right[i];
      peak = Math.max(peak, Math.abs(a), Math.abs(b));
      mid += ((a + b) * .5) ** 2;
      side += ((a - b) * .5) ** 2;
      l += a * a;
      r += b * b;
      quiet = Math.abs(a)+Math.abs(b) < .002 ? quiet+1 : 0;
      gap = Math.max(gap,quiet);
    }
    const rms = n => level(Math.sqrt(n / (end - start)));
    return { peak: level(peak), mono: rms(mid), stereo: rms(side), left: rms(l), right: rms(r), gapMs:Math.round(1000*gap/sampleRate) };
  }
  const sections = sampler ? playlist.map(p=>({title:p.title, start:p.start.toFixed(2),...analyse(p.start,p.end)}))
    : mode==='segue' ?
    [[0,6],[6.13,6.28],[6.3,12],[12.13,12.58],[12.6,15.2],[15.35,15.99],[16,18]].map(([a,b])=>analyse(a,b))
    : song ? Array.from({length:Math.ceil(bars/4)},(_,i)=>({
    bar:1+i*4,...analyse(i*960/song.bpm, Math.min(duration,(i+1)*960/song.bpm))
  })) : mode==='overdrive'?
    Array.from({length:18},(_,i)=>({id:items[i%6],variant:Math.floor(i/6),...analyse(i*2,i*2+2)})) : mode === 'tour' || mode === 'chapters' ?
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
  return { rejected,gantry,samples: audio.samples.size, total: analyse(0, duration), sections, peaks, cancelled, dangerCount, speed };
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
    const song=songs.includes(mode)?TRACKS[Number(mode.at(-1))]:null;
    const stats = await page.evaluate(render, { mode, write, sampleRate, song, bars });
    console.log(mode, stats.total, stats.peaks);
    if (write) {
      console.log('Offline', stats.speed);
      console.table(stats.sections);
      exportWave(mode, Buffer.from(await page.evaluate(() => window.mix), 'base64'));
    }
    assert.equal(stats.samples,Object.values(banks).flatMap(b=>Object.keys(b.cues)).length,'Missing or duplicate sound cues');
    assert.deepEqual(stats.rejected,[],'Dropped weapon or music cues in '+mode+' · '+stats.rejected.slice(0,6));
    assert.ok(stats.total.peak < -.2 && stats.total.peak > -30, 'Peak level out of range');
    assert.ok(stats.total.stereo > -66, 'Missing stereo image');
    if (mode==='tour' || mode==='chapters') {
      for (const sector of stats.sections) assert.ok(sector.mono>-41,'No score at sector '+sector.world);
    }
    if (mode==='crossing') {
      assert.equal(stats.gantry.length,2,'One bridge movement per change');
      assert.ok(stats.gantry[0]>.5 && Math.abs(stats.gantry[1])<.05,'Bridge movement follows the belt');
    }
    if (song || mode==='tour' || mode==='chapters' || mode==='crossing') assert.ok(stats.total.gapMs<150, 'Gap in '+mode);
    if (mode==='sampler') for (const part of stats.sections) assert.ok(part.gapMs < 150, 'Gap in '+part.title);
    if (mode==='segue') {
      stats.sections.forEach((part,i)=>{
        if(i%2) assert.ok(part.peak < -70,'Tail leak after fade');
        else assert.ok(part.mono>-34 && part.gapMs < 200,'Silent gap in section '+i);
      });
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
