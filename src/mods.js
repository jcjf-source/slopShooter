// Optional mastery sidegrades. The range can audition every one. Scored
// operations always use the stock trigger, even with an upgraded career.
export const MODS = {
  rifle:[
    {id:'double',name:'Duet',benefit:'Two fast pulses. Tighter grouping, 35% faster cycles.',
      cost:'Less damage per burst. No extra pierce on the finisher.',
      rate:1.35,parts:[.44,.56],gap:.058,power:.77,width:.92,pitch:1.17},
    {id:'echo',name:'Echo',benefit:'Four pulses. The last two get +25% crit and pierce.',
      cost:'Longer burst and 20% slower cycles.',
      rate:.8,parts:[.2,.2,.27,.33],gap:.079,power:1.145,width:1.08,pitch:.88},
  ],
  machinegun:[
    {id:'gyro',name:'Gyro',benefit:'Fast start. Keep most of your spin through dashes and lane changes.',
      cost:'Lower maximum rate of fire.',
      spin:1.26, ramp:.69,width:.94,pitch:1.14},
    {id:'furnace',name:'Furnace',benefit:'At full spin, gain +23% damage and one extra pierce.',
      cost:'Weak start. Takes 2.65 seconds to reach full spin.',
      spin:1/2.65,ramp:1.06,width:1.2,pitch:.84},
  ],
  shotgun:[
    {id:'lance',name:'Lance',benefit:'Fire a single heavy bolt per stream. No falloff, +2 pierce.',
      cost:'Narrow aim. Lose close damage and ricochet bonuses.',
      rate:1.07,power:.96,speed:1.38,width:2,pitch:.77},
    {id:'quake',name:'Quake',benefit:'Two extra fragments, wider fan, +120% damage up close.',
      cost:'16% slower cycles. Distant hits deal 45% less damage.',
      rate:.84,width:1.08,power:.89,pitch:.88},
  ],
  sniper:[
    {id:'snap',name:'Snap',benefit:'Half the charge time and 45% faster cycles.',
      cost:'Each beam deals 33% less damage and loses two pierces.',
      rate:1.45,charge:.122,power:.67,width:.76,pitch:1.28},
    {id:'nova',name:'Nova',benefit:'A wide shockwave at the first impact. +17% beam damage.',
      cost:'Long windup and 30% slower cycles.',
      rate:.70,charge:.435,power:1.17,width:1.26,pitch:.75},
  ],
  rocket:[
    {id:'comet',name:'Comet',benefit:'Three fast launches per salvo. Quicker impacts.',
      cost:'Smaller blast radius and weaker individual hits.',
      count:3,gap:.097,speed:1.43,radius:.71,width:.81,power:1.06,pitch:1.28},
    {id:'meteor',name:'Meteor',benefit:'One heavy impact with a 55% larger blast radius.',
      cost:'Slow flight and longer recovery between launches.',
      count:1,speed:.79,radius:1.55,rate:.79,power:1.16,width:1.41,pitch:.68},
  ],
  laser:[
    {id:'fork',name:'Fork',benefit:'Three diverging beams. Always at full power, even when turning.',
      cost:'Less damage on a single target.',
      width:.77,pitch:1.21},
    {id:'iris',name:'Iris',benefit:'Sustain a precise line to build up to 2.4× power.',
      cost:'Weaker start and slower focus. Turning costs more charge.',
      width:.79,pitch:.79},
  ],
};

export function modFor(id,level){
  return MODS[id]?.[level-1]||null;
}

export function activeMod(g){
  const id=g.weaponId;
  return modFor(id,g.range?g.range.variant:g.run?.mods?.[id]);
}

export function beamPower(mod,focus){
  if(mod?.id==='fork')return 1.42;
  if(mod?.id==='iris')return .47+1.93*focus;
  return .68+1.02*focus;
}

export function pelletCount(g,w,mod){
  if(w.id==='laser' && mod?.id==='fork')return 3;
  if(w.id!=='shotgun')return w.pellets;
  if(mod?.id==='lance')return 1;
  return w.pellets + (g.weaponRar>=3?2:0) + (mod?.id==='quake'?2:0);
}

export const tuneColor=(i)=>i===2?'#ffbd75':i===1?'#9ef1ff':'#e1eff5';
