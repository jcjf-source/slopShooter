import assert from 'node:assert/strict';
import { withBrowser } from './harness.mjs';
import { WEAPONS } from '../src/data.js';

// Full UI test in isolated Chromium profiles. Advance the game's RAF explicitly
// in the interaction suite so software WebGL speed never changes an input window.
// The last test uses an unmodified clock and the real continuous render loop.
const reports=[];
async function load(browser,origin,width,height,dpr=0,manual=true){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr||1,
    isMobile:!!dpr,hasTouch:!!dpr});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>reports.push(e.message+' '+e.stack));
  page.on('console',msg=>{if(msg.type()==='error')reports.push(msg.text());});
  page.on('response',r=>{if(!r.ok()&&r.status()!==304)reports.push(r.status()+' '+r.url());});
  page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin+'/'))reports.push('External asset '+r.url());});
  if(manual)await page.addInitScript(()=>{
    const original=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.name!=='frame')return original(fn);
      window.simFrame=fn;
      return 0;
    };
    let time=performance.now();
    window.simulate=(frames=1)=>{
      for(let i=0;i<frames;i++)window.simFrame(time+=33.333);
      game.ui.updateHud(game,true);
    };
  });
  await page.goto(origin,{waitUntil:'networkidle'});
  await page.waitForSelector('#boot',{state:'detached'});
  assert.equal(await page.locator('#menu').evaluate(el=>el.inert),false);
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>!!window.game?.renderer.supported),true,JSON.stringify(reports));
  return page;
}

async function interact(browser,origin,width,height,dpr) {
  const page=await load(browser,origin,width,height,dpr);
  const touch=!!dpr, desktop=!touch;
  const get=async fn=>page.evaluate(fn);
  const act=async selector=>{
    const b=page.locator(selector);
    if(touch)await b.tap();
    else await b.click();
  };
  const state=async expected=>assert.equal(await get(()=>game.state),expected);
  const tick=(n=1)=>page.evaluate(n=>simulate(n),n);
  const checkVisible=async selectors=>{
    const issues=await page.evaluate(q=>q.flatMap(selector=>{
      const el=document.querySelector(selector);
      if(!el)return ['missing '+selector];
      const rect=el.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
      const hit=document.elementFromPoint(x,y);
      const problem=rect.left<-.5||rect.top<-.5||rect.bottom>innerHeight+.5||rect.right>innerWidth+.5||
        !el.contains(hit)||rect.height<30||rect.width<28;
      return problem?[{selector,rect:rect.toJSON(),hit:hit?.id||hit?.tagName}]:[];
    }),selectors);
    assert.deepEqual(issues,[],width+'x'+height+' inaccessible controls '+JSON.stringify(issues));
  };
  console.log(width+'×'+height+(touch?' touch':' keyboard'));
  await state('menu');
  await checkVisible(['#btnPlay','#btnMode','#btnLoadout','#btnRange','#btnShop1','#menuSettings']);
  await act('#btnRange');
  await state('playing');
  await page.waitForFunction(()=>game.audio.ctx?.state==='running');
  const samples=await get(async()=>{await game.audio.ready;return [...game.audio.samples.values()].flat().length;});
  assert.ok(samples>=50,'Decoded '+samples+' sounds');
  await tick(2);
  await checkVisible(['#rangeSolo','#rangeExit','#btnPause','#btnDash','#btnOverdrive',
    ...WEAPONS.map(w=>'[data-trial="'+w.id+'"]')]);
  await act('#rangeSolo');
  assert.equal(await get(()=>game.audio.solo && game.range.solo),true);
  for(const w of WEAPONS){
    await act('[data-trial="'+w.id+'"]');
    assert.equal(await get(()=>game.weaponId),w.id);
    assert.equal(await page.locator('#trialPro').textContent(),w.benefit);
    assert.equal(await page.locator('#trialCon').textContent(),w.cost);
    await get(()=>{
      const input={axis:()=>({x:0,y:0}),touch:{active:false},pointer:{}};
      for(let i=0;i<119;i++)game.update(1/60,input);
    });
    if(desktop||w.id==='laser')await tick();
    assert.ok(await get(()=>game.range.dps>0));
    assert.ok(await get(async()=>{const img=document.querySelector('#trialArt');await img.decode();return img.naturalWidth;}));
  }
  await checkVisible(['[data-trial="mod"]']);
  for (const name of ['Fork','Iris','Stock']){
    if (desktop) await page.keyboard.press('b');
    else await act('[data-trial=mod]');
    assert.equal(await page.locator('#trialMod').textContent(),name);
  }
  for(const k of ['target','size','grade','distance'])await act('[data-trial="'+k+'"]');
  assert.deepEqual(await get(()=>[game.range.target,game.squad.count,game.weaponRar,game.range.distance]),[1,1,2,0]);
  if(desktop){
    for(const key of ['1','q','c','v','f'])await page.keyboard.press(key);
    assert.deepEqual(await get(()=>[game.weaponId,game.range.target,game.range.distance,game.weaponRar,game.squad.count]),['rifle',2,1,3,48]);
  }
  await act('#btnPause');
  await state('paused');
  await act('#pauseSettings');
  await act('[data-opt=smallSpeakers]');
  for(const k of ['master','weapons','effects','score']){
    const v=await get(()=>game.audio.mix);
    const input=page.locator('[data-mix="'+k+'"]');
    await input.focus();
    await page.keyboard.press('ArrowLeft');
    const after=await get(()=>game.audio.mix);
    assert.deepEqual(after,{...v,[k]:v[k]-1});
  }
  assert.equal(await get(()=>JSON.parse(localStorage.getItem('slopDisplay')).smallSpeakers),true);
  await act('[data-opt=music]');
  assert.equal(await get(()=>game.audio.musicOn),false);
  await act('[data-defaults]');
  assert.deepEqual(await get(()=>[game.audio.musicOn,game.audio.mix.smallSpeakers,game.audio.mix.master]),[true,false,88]);
  await act('[data-val=eco]');
  await act('#btnCloseHangar');
  await act('#btnResume');
  await tick();
  await act('#rangeExit');
  await state('menu');
  assert.equal(await get(()=>game.audio.solo),false);
  assert.equal(await get(()=>localStorage.getItem('squadSurgeV2')),null,'The range wrote to career storage');
  console.log('  Sound unlock, six range kits, controls, mix and isolated progress ✓');

  await act('#menuSettings');
  await act('[data-page=music]');
  await checkVisible(['[data-music=play]','[data-music=version]','[data-music=pin]']);
  await act('[data-music="4"]');
  await act('[data-music=version]');
  await act('[data-music=pin]');
  assert.deepEqual(await get(()=>[game.audio.previewIndex,game.audio.previewBoss,game.audio.trackOverride,
    JSON.parse(localStorage.getItem('slopDisplay')).scoreTrack]),[4,true,4,4]);
  await act('[data-page=settings]');
  assert.equal(await get(()=>game.audio.previewIndex),-1);
  await act('[data-page=music]');
  await act('[data-music=pin]');
  assert.equal(await get(()=>game.audio.trackOverride),null);
  await act('[data-music=play]');
  assert.equal(await get(()=>game.audio.previewIndex),4);
  await act('#btnCloseHangar');
  assert.equal(await get(()=>game.audio.previewIndex),-1);
  const career=await get(()=>localStorage.getItem('squadSurgeV2'));
  await act('#btnCodex');
  await act('[data-page=threats]');
  assert.equal(await get(async()=>{
    const imgs=Array.from(document.querySelectorAll('.specimen img'));
    await Promise.all(imgs.map(img=>img.decode()));
    return imgs.filter(img=>img.naturalWidth===256).length;
  }),5);
  await checkVisible(['#hangarFooter [data-range]']);
  await act('#hangarFooter [data-range]');
  await tick(2);
  assert.deepEqual(await get(()=>[game.run.split,game.renderer.split,game.gates[0].cx]),[true,true,320]);
  // One instanced field and two armoured posts per prize. Charge travels
  // through the instance data, with no new material for a gate hit.
  assert.deepEqual(await get(()=>{
    const slot=game.gates[0].slot;
    slot.charge=slot.chargeReq*.5;
    simulate();
    const r=game.renderer, fields=r.fields;
    return [fields.isInstancedMesh,fields.count,r.meshes.gate_post.count,fields.geometry.attributes.state.getY(0)];
  }),[true,1,2,.5]);
  assert.equal(await page.locator('#trialTarget').textContent(),'Twin rifts');
  await checkVisible(['#frontL','#frontC','#frontR']);
  await get(()=>{game.squad.y=421;});
  for(const [id,key,x] of [['#frontR','l',531],['#frontC','k',320],['#frontL','j',109]]) {
    if(touch)await act(id);
    else await page.keyboard.press(key);
    const at=await get(()=>{
      const input={axis:()=>({x:0,y:0}),touch:{active:false},pointer:{}};
      for(let i=0;i<130;i++)game.update(1/60,input);
      game.ui.updateHud(game,true);
      return game.squad.x;
    });
    assert.equal(at,x);
    assert.equal(await page.locator(id).getAttribute('aria-pressed'),'true');
  }
  await act('[data-trial=target]');
  await tick();
  assert.equal(await get(()=>game.renderer.split),false);
  await act('#rangeExit');
  assert.equal(await get(()=>game.ui.hangar.page),'threats');
  await act('#btnCloseHangar');
  assert.equal(await get(()=>localStorage.getItem('squadSurgeV2')),career);
  console.log('  Soundtrack playback and pin, Codex portraits, twin range and deck reset ✓');

  await act('#btnLoadout');
  await act('[data-kit=laser]');
  await act('[data-page=reserve]');
  await act('[data-kit=shotgun]');
  await act('#hangarFooter [data-range]');
  assert.equal(await get(()=>game.weaponId),'shotgun');
  await act('#rangeExit');
  assert.equal(await get(()=>game.ui.hangar.page),'reserve');
  await act('[data-page=mods]');
  await act('[data-mod-kit=laser]');
  assert.equal(await page.locator('[data-mod="1"]').isDisabled(),true);
  await act('[data-range="2"]');
  assert.equal(await page.locator('#trialMod').textContent(),'Iris');
  await act('#rangeExit');
  assert.equal(await get(()=>game.ui.hangar.page),'mods');
  await get(()=>{game.save.archive.kits.laser.kills=2000;game.ui.hangar.draw();});
  await act('[data-mod="1"]');
  assert.equal(await get(()=>game.plan.mods.laser),1);
  await act('[data-page=heat]');
  await act('[data-heat=orbit]');
  await act('#btnCloseHangar');
  await act('#btnPlay');
  await tick(2);
  assert.deepEqual(await get(()=>[game.run.kit,game.reserveId,game.run.heat]),['laser','shotgun',2]);
  await checkVisible(['#btnPause','#btnDash','#btnRecruit','#btnSwap','#btnOverdrive','#btnAutoAim','#btnAutoDraft']);
  assert.equal(await get(()=>game.run.mods.laser),1);
  const before=await get(()=>game.squad.x);
  if(touch){
    const client=await page.context().newCDPSession(page);
    const send=(type,points)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    const x=Math.round(width*.35), y=Math.round(height*.56);
    await send('touchStart',[{x,y}]);
    await send('touchMove',[{x:x+54,y}]);
    await tick(4);
    await send('touchEnd',[]);
    await client.detach();
  }else{
    await page.keyboard.down('d');
    await tick(4);
    await page.keyboard.up('d');
  }
  assert.ok(await get(()=>game.squad.x)>before+2,'Movement via '+(touch?'drag':'keyboard'));
  await get(()=>{
    const s=game.squad;
    game.coins=200;game.odCharge=100;
    game.spawnEnemyBullet(s.x+51,s.y,0,0,1,[1,0,0]);
    game.ui.updateHud(game,true);
  });
  let stick, held;
  const action=async(key,selector)=>{
    if(!touch)return page.keyboard.press(key);
    if(!stick)return act(selector);
    const b=await page.locator(selector).boundingBox();
    const finger={id:2,x:b.x+b.width*.5,y:b.y+b.height*.5};
    await stick.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[held,finger]});
    await stick.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[finger]});
  };
  await action('f','#btnRecruit');
  if(touch){
    stick=await page.context().newCDPSession(page);
    const first={id:1,x:Math.round(width*.37),y:Math.round(height*.61)};
    held={...first,x:first.x-43};
    await stick.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[first]});
    await stick.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[held]});
  }
  assert.equal(await get(()=>game.recruits),1);
  await action('Space','#btnDash');
  assert.equal(await get(()=>game.run.dodges),1);
  assert.equal(await page.locator('#swapTxt').textContent(),'Quickdraw');
  await action('q','#btnSwap');
  assert.deepEqual(await get(()=>[game.weaponId,game.reserveId,game.run.quickdraws]),['shotgun','laser',1]);
  await action('e','#btnOverdrive');
  assert.ok(await get(()=>game.overdrive>0));
  await action('t','#btnAutoAim');
  assert.equal(await get(()=>game.autoAim),false);
  await action('g','#btnAutoDraft');
  assert.equal(await get(()=>game.autoDraft),true);
  if(stick){
    const aim={id:3,x:Math.round(width*.67),y:Math.round(height*.54)};
    await stick.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[held,aim]});
    aim.x+=28;aim.y-=41;
    await stick.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[held,aim]});
    await tick(4); // allow the Overdrive freeze-frame to finish
    assert.ok(await get(()=>game.manualStick && game.aim.y<game.squad.y && game.aim.x>game.squad.x));
    await action('t','#btnAutoAim');
    await tick();
    assert.ok(await get(()=>game.autoAim && game.manualStick));
    await stick.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await tick();
    assert.equal(await get(()=>game.manualStick),false);
    await stick.detach();
  }
  await tick();
  await get(()=>window.dispatchEvent(new Event('blur')));
  await state('paused');
  await act('#pauseSettings');
  await act('[data-val=balanced]');
  await act('[data-opt=reduced]');
  await act('#btnCloseHangar');
  await act('#btnResume');
  await tick();
  assert.equal(await get(()=>game.renderer.qualityLevel),1);
  if(desktop){
    await page.keyboard.press('Escape');
    await act('#pauseSettings');
    await act('[data-val=ultra]');
    await act('#btnCloseHangar');
    await act('#btnResume');
    await tick();
    assert.equal(await get(()=>game.renderer.qualityLevel),2);
  }
  // Drive the real HUD and scene through the first three-wave review.
  await get(()=>{
    game.enemies.length=0;
    game.startWave(2);game.startWave(3);
    game.spawnQueue.length=game.gates.length=0;
    game.squad.x=106;game.squad.y=683;
    game.hitstop=game.squad.dashTimer=0;
    window.advanceDeck=seconds=>{
      const input={axis:()=>({x:0,y:0}),touch:{active:false},pointer:{}};
      for(let j=0;j<Math.round(seconds*60);j++)game.update(1/60,input);
      game.ui.updateHud(game,true);
    };
    window.advanceDeck(.66);
  });
  await tick();
  await checkVisible(['#frontL','#frontC','#frontR','#btnPause']);
  const bridge=await get(()=>game.renderer.bridge);
  assert.ok(bridge>.3 && bridge<.65);
  assert.match(await page.locator('#fieldNote').textContent(),/Twin Rifts/);
  if(touch)await act('#frontR');else await page.keyboard.press('l');
  await get(()=>advanceDeck(.19));
  assert.ok(await get(()=>game.run.goTo==='right' && game.squad.x>128));
  const stopped=await get(()=>game.renderer.bridge);
  await act('#btnPause');
  await tick(3);
  assert.equal(await get(()=>game.renderer.bridge),stopped);
  await act('#btnResume');
  await get(()=>advanceDeck(.64));
  await tick();
  assert.deepEqual(await get(()=>[game.wave,game.run.goTo,game.renderer.bridge,
    game.renderer.world.uniforms.uRifts.value.x]),[4,'right',1,-211]);
  assert.equal(await page.locator('#banner.show').count(),0);
  await checkVisible(['#frontL','#frontC','#frontR','#btnPause']);
  assert.equal(await page.locator('#hAdapt').textContent(),'Threat 1/5');
  await act('#frontR');
  assert.equal(await get(()=>game.run.goTo),'right');
  await act('#btnPause');
  assert.match(await page.locator('#pauseObjective').textContent(),/Next review on wave 7/);
  await act('#pauseSettings');
  await act('[data-page=music]');
  await act('[data-music="1"]');
  assert.equal(await get(()=>game.audio.previewIndex),1);
  await act('#btnCloseHangar');
  await act('#btnResume');
  assert.equal(await get(()=>game.audio.previewIndex),-1);
  await get(()=>{game.autoDraft=false;game.wave=10;game._nextWave();});
  await state('route');
  await checkVisible(['[data-route="0"]','[data-route="1"]']);
  if(desktop)await page.keyboard.press('2');
  else await act('[data-route="1"]');
  await state('playing');
  assert.equal(await get(()=>game.run.route.dangerous),true);
  assert.deepEqual(await get(()=>[game.renderer.bridge,game.renderer.world.uniforms.uRifts.value.x]),[0,-140]);
  assert.equal(await get(()=>game.run.goTo),null);
  await get(()=>{game.kills=25;});
  await act('#btnPause');
  await act('#btnMenu1');
  await state('over');
  await act('#btnMenu2');
  assert.equal(await get(()=>game.save.kills),25);
  console.log('  Loadout, movement, recruitment, counters, swaps, Overdrive, pause and render paths ✓');

  await act('#btnMode');
  await act('[data-page=op]');
  for(const tier of [1,2])await act('[data-tier="'+tier+'"]');
  await act('[data-op=eclipse]');
  await act('[data-select]');
  await act('#btnPlay');
  await tick();
  assert.equal(await get(()=>game.run.mission.id),'eclipse.2');
  await get(()=>{
    const m=game.run.mission;
    game.startWave(m.waves);
    game.run[m.goal]=m.count;
    game.boss=null;
    game.spawnQueue.length=game.enemies.length=0;
    game._updateDirector(1/60);
  });
  await state('over');
  assert.equal(await get(()=>game.run.stars),3);
  assert.equal(await page.locator('.resultGoals .lit').count(),3);
  await checkVisible(['#btnMenu2','#btnRestart2']);
  assert.equal(await page.locator('#btnNextOp').isVisible(),false);
  await act('#btnMenu2');
  await act('#btnMode');
  await act('[data-tier="0"]');
  await act('[data-op=first]');
  await act('[data-select]');
  await act('#btnPlay');
  await get(()=>{
    const m=game.run.mission;
    game.startWave(m.waves);
    game.run[m.goal]=m.count;
    game.run.time=m.par+.28;
    game.boss=null;
    game.spawnQueue.length=game.enemies.length=0;
    game._updateDirector(1/60);
  });
  await state('over');
  assert.deepEqual(await get(()=>[...document.querySelectorAll('.resultGoals span')].map(s=>s.matches('.lit'))),
    [true,true,false]);
  await checkVisible(['#btnMenu2','#btnRestart2','#btnNextOp']);
  await act('#btnNextOp');
  assert.equal(await get(()=>game.ui.hangar.op),'runners');
  await act('#btnCloseHangar');
  assert.equal(await get(()=>game.run.mods.laser),undefined);
  await act('#btnDaily');
  await act('[data-select]');
  await act('#btnPlay');
  assert.equal(await get(()=>game.run.mode),'daily');
  await act('#btnPause');
  await act('#btnMenu1');
  await state('menu');
  await act('#btnShop1');
  for(const tab of ['tabAsc','tabAch','tabUp'])await act('#'+tab);
  await act('#btnShopBack');
  await act('#btnCodex');
  await act('[data-page=profile]');
  await act('#btnCloseHangar');
  await page.reload({waitUntil:'networkidle'});
  assert.equal(await get(()=>game.plan.mode),'daily');
  assert.equal(await get(()=>game.save.archive.ops['eclipse.2'].stars),3);
  assert.equal(await get(()=>game.autoDraft),true);
  assert.equal(await get(()=>game.renderer.qualityLevel),desktop?2:1);
  console.log('  Nightmare briefing, results, Daily, Armoury, Codex and reload ✓');
  assert.deepEqual(reports,[]);
  await page.close();
}

async function live(browser,origin){
  const page=await load(browser,origin,840,600,0,false);
  await page.locator('#btnPlay').click();
  await page.waitForFunction(()=>game.state==='playing' && game.renderer.renderer.info.render.frame>2 && game.time>.05);
  await page.keyboard.press('p');
  const frozen=await page.evaluate(()=>game.time);
  await page.waitForTimeout(180);
  assert.equal(await page.evaluate(()=>game.time),frozen);
  await page.keyboard.press('p');
  await page.waitForFunction(start=>game.time>start,frozen);
  await page.locator('#btnPause').click();
  assert.deepEqual(reports,[]);
  console.log('Live animation clock, input and pause/resume ✓');
  await page.close();
}

const only=process.argv[2];
await withBrowser(async(browser,origin)=>{
  for(const size of [[1365,768,0],[390,844,2],[667,375,2],[320,568,2]]){
    if(!only||only===String(size[0]))await interact(browser,origin,...size);
  }
  if(!only||only==='live')await live(browser,origin);
});
