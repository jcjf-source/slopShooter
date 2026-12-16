import { TRACKS } from './score.js';
import { SECTORS } from './routes.js';
import { BIOMES } from './utils.js';
import { icon } from './icons.js';

const number=i=>String(i+1).padStart(2,'0');
const art=i=>'./assets/textures/'+SECTORS[i].art+'.webp';

// The preview uses the same synth, score and mix as combat. No audio clock,
// analyser or UI animation runs when the panel is closed.
export class Jukebox {
  constructor(g) {
    this.g=g;
    this.index=0;
    this.boss=false;
  }

  open() {
    this.index=this.g.audio.trackOverride??(this.g.state==='paused'?this.g.audio.score.style??this.g.run.world:0);
    this.boss=false;
    this.error='';
  }

  close() {
    this.g.audio.stopPreview();
    this.disconnect();
  }

  disconnect() {
    if(!this.analyser)return;
    cancelAnimationFrame(this.frame);
    this.g.audio.musicLevel.disconnect(this.analyser);
    this.analyser=null;
  }

  spectrum(canvas) {
    this.disconnect();
    const a=this.g.audio;
    if(!canvas||a.previewIndex<0||this.g.reducedMotion)return;
    const node=this.analyser=a.ctx.createAnalyser();
    node.fftSize=2048;
    node.minDecibels=-87;
    node.maxDecibels=-23;
    node.smoothingTimeConstant=.74;
    a.musicLevel.connect(node);
    const bins=new Uint8Array(node.frequencyBinCount);
    const ctx=canvas.getContext('2d');
    let last=-100;
    const draw=time=>{
      if(!canvas.isConnected || a.previewIndex<0){this.disconnect();return;}
      this.frame=requestAnimationFrame(draw);
      if(time-last<40)return;
      last=time;
      node.getByteFrequencyData(bins);
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle=BIOMES[this.index].accent;
      let start=1;
      for(let i=0;i<48;i++){
        const end=Math.max(start+1,Math.floor(2**(1+i*.18)));
        let v=0;
        for(let j=start;j<end;j++)v=Math.max(v,bins[j]);
        const h=Math.round(2+v/255*54);
        ctx.fillRect(i*8,56-h,5,h);
        start=end;
      }
    };
    this.frame=requestAnimationFrame(draw);
  }

  handle(action,hangar) {
    const a=this.g.audio;
    this.error='';
    if(action==='pin') {
      const pin=a.trackOverride===this.index ? null : this.index;
      hangar.toggle('scoreTrack',pin);
      return;
    }
    if(action==='version')this.boss=!this.boss;
    if(action==='play' || action==='version') {
      if(action==='play' && a.previewIndex>=0){this.close();return;}
    } else {
      const index=Number(action);
      if(!Number.isInteger(index)||!TRACKS[index])return;
      if(a.previewIndex===index){this.close();return;}
      this.index=index;
    }
    if(!a.previewTrack(this.index,this.boss)){
      this.error=!a.ctx?'Web Audio unavailable':a.solo?'Turn off Solo in the range':'Check mute and music volume in Settings';
    }
  }

  view() {
    const a=this.g.audio, i=this.index, track=TRACKS[i];
    const live=a.previewIndex===i;
    const pinned=a.trackOverride===i;
    const status=this.error || (live?'Now playing':'Preview')+'  /  '+(this.boss?'Boss':'Horde');
    return `<div class="jukebox" style="--tint:${BIOMES[i].accent}">
      <div class="album">
        <div class="cover" style="--cover:url('${art(i)}')">
          <div class="audioStatus" role="status">${status}</div>
          <canvas id="spectrum" width="384" height="56" aria-hidden="true"></canvas>
          <small>${number(i)} &nbsp; / &nbsp; ${track.genre}</small>
          <strong>${track.title}</strong>
        </div>
        <div class="listen">
          <button data-music="play" aria-label="${live?'Stop preview':'Play preview'}">${icon(live?'pause':'play')}</button>
          <button data-music="version" aria-pressed="${this.boss}">${icon('skull')} Boss mix</button>
          <button data-music="pin" aria-pressed="${pinned}">${icon(pinned?'check':'music')} ${pinned?'Pinned':'Pin in game'}</button>
        </div>
        <p>${a.trackOverride==null?'Horde changes tracks on waves 5 and 8 of each sector. Pin one to keep it.':
          TRACKS[a.trackOverride].title+' plays throughout the run.'}</p>
      </div>
      <div class="setList">${TRACKS.map((t,j)=>`
        <button data-music="${j}" aria-pressed="${j===a.previewIndex}" class="${i===j?'current':''}">
          <span>${number(j)}</span><img alt="" src="${art(j)}">
          <span><b>${t.title}</b><small>${t.genre}</small></span>
          <small>${t.bpm} BPM</small>
          ${icon(j===a.previewIndex?'pause':j===a.trackOverride?'check':'play')}
        </button>`).join('')}
      </div>
    </div>`;
  }
}
