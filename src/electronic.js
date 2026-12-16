import { CHORDS, TRACKS } from './repertoire.js';

const attacks=TRACKS.slice(0,3).map(track=>track.patterns.map(s=>s.replaceAll(' ','')));
const degrees={r:0,b:1,t:3,d:-2,x:6,f:7,u:12};
const arp=[1,3,2,3,1,2,3,2];
const chase=[[0,6,8,14],[0,3,8,10],[0,6,8,14],[0,3,8,11,14]];
const broken=[[0,3,6,10],[0,6,9,11],[0,3,8,10,14],[0,7,9,14]];
const night=[[0,6,11],[0,3,10,14],[0,6,10],[0,7,10,14]];
const floor=[0,4,8,12];
const parts={A:'bars',B:'counter',C:'bridge',D:'finale'};
const forms=[
  // A statement, an answer and a rhythm break before the hook returns.
  'ABcDAbCDacDBaBCD',
  'ABaCBcDAbCABcDAB',
  'ABdCAbDAcBdCABCD',
];
function kit(c,beats,level,low=false){
  const {s,at,m}=c;
  if(!beats.includes(s))return;
  const down=s%8===0;
  c.hit(low?'kick':'piston',level*(down?1:.85),0,low?.95:1);
  m.pump(Math.max(at,m.now),4*c.unit,down?.43:.57);
}
function bass(c,root,pattern,amp){
  const code=pattern[c.s];
  if(degrees[code]===undefined)return;
  let hold=1;
  while(pattern[c.s+hold]==='-')hold++;
  c.tone(c.song.bass,root+degrees[code],amp*(c.s%4?.86:1),(hold-.06)*c.unit,0,false,0,.026);
}
function accents(c,hush){
  const {s,measure:m}=c;
  if(!m&&!s&&!hush)c.hit('splash',.073,-.35,.82);
  if(m===7&&!s)c.hit('inlet',.126,.22,c.bpm/120);
  if(m%4===3 && (s===11||s===14||s===15))
    c.hit('drum',s===15?.19:.137,(s-13)*.22,s===11?1.38:s===14?1.13:.87,false,0,.36);
}
function blackCurrent(c,line,chord,root,b,pattern,hush,high){
  const {measure:m,s,unit:u}=c;
  kit(c,hush?[0,10]:high?floor:chase[m%4],hush?.271:.442);
  if(!hush){
    if(s%8===4){
      c.hit('snare',.297,.04,.93,false,.009);
      c.hit('clap',s===4?.077:.116,-.14,.8,false,.023);
    }
    if(s%4===2)c.hit(s===14?'openHat':'hat',.118,s<8?-.48:.46,s===6?.92:.8);
    if((s===3 || s===11) && high)c.hit('hat',.064,-.33,1.03,false,.008);
  }
  bass(c,root,pattern,high?.378:hush?.279:.354);
  if(s===0 && !(m%2))c.tone('descent',root,.168,13.7*u,-.41,'hall');
  if(!hush && (s===3||s===10 || (high&&s===14))){
    // A second, heavily clipped manual answers the bass between kicks.
    c.tone('claw',root+12,.181,1.64*u,s===3?-.52:.53);
  }
  for(let j=1;j<line.length;j++){
    const [at,n,gate]=line[j];
    if(at!==s)continue;
    c.tone(b?'razor':'signal',50+n,hush?.206:.242,gate*u,-.29,true,.012,.072);
    if(!hush)c.tone(b?'saw':'signal',62+n+.074,.145,gate*u,.63,'hall',.026,.064);
  }
  if((b||high||m>=2) && !(s%2) && (m%4!==3||s<10))
    c.tone('pluck',62+chord[arp[s/2]],.112,1.65*u,s%4?-.58:.61,true,.015);
}
function nightFerry(c,line,chord,root,b,pattern,hush,high){
  const {measure:m,s,unit:u}=c;
  kit(c,hush?[0]:night[m%4],hush?.27:.438,true);
  if(!hush&&s===8){
    c.hit('rim',.384,.13,.907,'hall',.018);
    c.hit('snare',.164,-.15,.829,false,.021);
  }
  if(s===6||s===14){
    c.hit('drum',s===6?.179:.153,s===6?-.48:.45,s===6?1.13:.83,'hall');
    c.hit('shake',.084,.39,.79,false,.011);
  }
  bass(c,root,pattern,.343);
  // Alternating high glass notes over a slow moving bass and two chords.
  if(!s||s===8)c.tone('strings',62+chord[s?2:1],.162,8.53*u,s?.72:-.72,'hall');
  for(let j=1;j<line.length;j++){
    const [at,n,gate]=line[j];
    if(s!==at)continue;
    c.tone(b?'saw':'crystal',62+n,.247,gate*u,m%2?.31:-.31,true,.012,.09);
    c.tone('strings',50+n,.208,(gate+.68)*u,m%2?-.56:.56,'hall',.046,.143);
  }
  if((high||b) && s%4===2)
    c.tone('stab',50+chord[s<8?2:3],.144,2.15*u,s<8?-.38:.59,true,.013);
  if(m===0&&!s)c.tone('descent',root,.162,15*u,-.29,'hall');
}
function caustic(c,line,chord,root,b,pattern,hush,high){
  const {measure:m,s,unit:u}=c;
  kit(c,hush?[0,10]:broken[m%4],.426);
  if(!hush && s%8===4){
    c.hit('snare',.282,.09,1.052,false,.006);
    c.hit('drum',.177,-.1,1.49,false,.009,.196);
  }
  if(!hush && !(s%2))c.hit(s===14?'openHat':'hat',s%4?.096:.058,s<8?-.36:.37,.93);
  if(s===3||s===11)c.hit('anvil',high?.142:.099,s===3?-.51:.49,.627,'hall');
  bass(c,root,pattern,.329);
  for(let j=1;j<line.length;j++){
    const [at,n,gate]=line[j];
    if(s!==at)continue;
    c.tone('claw',38+n,.292,gate*u,-.39,false,0,.029);
    if(!hush)c.tone('claw',(n>9?38:50)+n-.106,.161,gate*u,.68,false,.018,.028);
    c.tone(b?'acid':'squelch',50+n,.208,gate*u,.14,true,.023);
  }
  if((high || b || m%2) && (s%2===0 || s===15)){
    const n=chord[arp[Math.floor(s/2)]]-12;
    c.tone(s%4===2?'squelch':'acid',50+n,.181,1.26*u,s%4?-.37:.5,true);
  }
  if(!s && (high||m===0))c.tone('brass',root,.214,7.2*u,.27,'hall');
}

const play=[blackCurrent,nightFerry,caustic];
export function electronic(c,state){
  const {s,measure:m,section,style,song,boss,unit}=c;
  const form=forms[style][section];
  const theme=boss?(c.bossBar<8?'D':'B'):form.toUpperCase();
  const b=theme==='B'||theme==='D';
  const high=boss||c.titan||state.overdrive||state.danger>.65||form==='D';
  const hush=!high&&form===form.toLowerCase();
  const shift=!boss&&[3,5,8,11,14].includes(section)?4:0;
  const line=song[parts[theme]][(m+shift)%8];
  const chord=CHORDS[line[0]];
  const root=38+chord[0]-(chord[0]>=5?12:0);
  const pattern=attacks[style][m%4===3?1:theme==='C'?2:theme==='D'?3:Number(b)];
  if(!s){
    const level=state.draft?.108:hush?.186:.132;
    c.tone('strings',50+chord[1],level,14.7*unit,-.68,'hall');
    c.tone('strings',50+chord[2],level,15*unit,.71,'hall',.025);
    if(high||hush)c.tone('strings',50+chord[3],.097,13.6*unit,.16,'hall',.046);
  }
  if(state.draft){
    if(!s||s===8)c.tone('motor',root,.162,7*unit);
    return;
  }
  accents(c,hush);
  play[style](c,line,chord,root,b,pattern,hush,high);
  if(boss && !(s%8)){
    c.tone('brass',root+(s?7:0),.192,6.5*unit,s?-.34:.33,'hall');
    if(c.bossBar%4===0&&!s)c.hit('anvil',.159,.35,.59,'hall');
  }
  if((state.overdrive || state.bossPhase>=2) && s%4===3)
    c.hit('shake',.087,s%8===3?-.61:.62,.86);
}
