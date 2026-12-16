// Front selection uses visible targets and formation depths. Stick with the
// current lane until a new threat is meaningfully closer or the bank clears.
export function patrol(g) {
  const weight=[-1200,-1200];
  for(const e of g.enemies) {
    const i=e.x<320?0:1;
    const priority=(e.def.specialist?168:e.def.colossus?86:0)+(e.def.ranged||e.def.sniperRange?90:0);
    weight[i]=Math.max(weight[i],e.y+priority);
  }
  const f=g.run.fronts;
  const chosen=f.guard??f.first;
  const other=1-chosen;
  f.guard=weight[other]>weight[chosen]+125||weight[chosen]===-1200&&weight[other]>-1200 ? other : chosen;
  return f.guard?492:148;
}
