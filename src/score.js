import { TRACKS } from './repertoire.js';
import { electronic } from './electronic.js';
import { organ } from './organ.js';
import { sing } from './choir.js';
export { TRACKS, trackForWave } from './repertoire.js';

// Only transport and mixing are shared. A boss changes the arrangement in
// the selected ensemble, so a pinned chant remains a chant throughout play.
const players={synth:electronic,organ,choir:sing};
const starts=[0,2,7,14];
const roots={
  bass:33,motor:33,grind:33,acid:45,squelch:45,brass:38,stab:50,
  signal:60,claw:38,saw:69,strings:62,pluck:62,toll:62,razor:50,crystal:62,descent:38,
  voxLow:40,voxHum:45,voxO:50,voxA:51,voxNo:50,voxRe:52,voxSa:53,voxLu:54,
  voxLi:55,voxHigh:62,voxAir:64,pedal:33,foundation:50,reed:60,mixture:62,celeste:65,
};
const ready={synth:'kick',choir:'voxLow',organ:'pedal'};

export class Score {
  constructor(mixer){
    this.m=mixer;
    this.reset();
  }
  reset(take=0){
    this.take=take;
    this.step=this.due=this.bossBar=0;
    this.wave=1;
    this.world=this.style=undefined;
    this.bpm=TRACKS[0].bpm;
    this.boss=this.titan=false;
  }
  update(state){
    const m=this.m;
    if(!m.active||m.solo||!m.musicOn||!m.mix.score)return;
    if(state.wave)this.wave=state.wave;
    if(state.world!==undefined)this.world=state.world;
    const now=m.now;
    const style=(this.world??Math.floor((this.wave-1)/10))%TRACKS.length;
    if(!m.samples.has(ready[TRACKS[style].family]))return;
    if(this.style!==style && this.due<now)this.step=0;
    // Resume from the next unscheduled subdivision after tab suspension.
    if(!this.due||this.due<now-.055)this.due=now+.018;
    while(this.due<now+.175){
      this.s=this.step%16;
      if(!this.s)this.beginBar(state,style);
      this.at=this.due+(this.s%2?(this.song.shuffle||0)*this.unit:0);
      players[this.song.family](this,state);
      this.due+=this.unit;
      this.step=(this.step+1)%2048;
    }
  }
  beginBar(state,style){
    this.entering=style!==this.style;
    if(this.entering){
      if(this.style!==undefined)this.m.endPhrase?.(this.due);
      this.style=style;
      this.song=TRACKS[style];
      this.bpm=this.song.bpm;
      this.unit=15/this.bpm;
      this.m.syncEcho(this.bpm,this.due);
      this.step=128*starts[this.take%starts.length];
    }
    this.bar=Math.floor(this.step/16);
    this.section=Math.floor(this.bar/8);
    this.bossBar=state.boss&&this.boss&&!this.entering?(this.bossBar+1)%16:0;
    this.boss=!!state.boss;
    this.titan=this.boss||!!state.hasColossus;
    this.measure=this.boss?this.bossBar%8:this.bar%8;
  }
  hit(name,level,pan=0,pitch=1,send=false,delay=0,duration=0){
    this.m.voice(name,level,{at:this.at,group:'music',pan,pitch,delay,send,duration});
  }
  tone(name,midi,level,duration,pan=0,send=false,delay=0,tail=.032){
    const pitch=2**((midi+this.song.key-roots[name])/12);
    this.m.voice(name,level,{at:this.at,group:'music',pulse:true,pitch,duration,pan,send,delay,tail});
  }
}
