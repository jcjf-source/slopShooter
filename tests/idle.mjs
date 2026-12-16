// Sample unattended runs on a fresh save, with first-card picks and no input.
// Output the full distribution so a single lucky seed doesn't mask a trend.
import { fixture, stationary } from './fixture.mjs';

const random=Math.random;
const runs=+(process.argv[2]||16);
const hz=+(process.argv[3]||60);
const distribution={};
const first=+(process.argv[4]||0);
for(let i=first;i<first+runs;i++){
  const g=fixture('idle/'+i);
  g.startRun(1);
  g.squad.x=200;
  for(let j=0;j<240*hz && g.state!=='over';j++){
    if(g.state==='draft'){
      if(process.env.TRACE)console.log('draft',g.draftChoices[0]?.name);
      g.pickDraft(0);
    }
    if(process.env.TRACE && j%(hz*7)===0)console.log('time',j/hz,'wave',g.wave,'squad',g.squad.count,'shield',g.powers.shield.toFixed(1),'rapid',g.powers.rapid.toFixed(1),'boss',g.boss?'alive':'none','kills',g.kills);
    g.update(1/hz,stationary);
  }
  const key=g.state==='over'?g.wave:'survived';
  distribution[key]=(distribution[key]||0)+1;
  console.log(i,g.state,g.wave,g.kills,Math.round(g.time)+'s',g.run.gates,'gates',g.run.links,'links');
}
Math.random=random;
console.log('Distribution by final wave',distribution);
