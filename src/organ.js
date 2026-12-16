// A score for two manuals and pedals. All pitches are semitones above
// D3. Each chord is [pedal, tenor, alto, soprano], with neighbouring
// chords voiced for contrary motion and suspensions.
const toccata=[
  [-12,0,7,15],[-12,1,8,17],[-14,-2,5,15],[-17,-1,7,14],
  [-16,3,8,12],[-19,5,10,14],[-17,2,7,12],[-17,-1,7,11],
];
const fugato=[
  [-9,3,7,12],[-14,5,10,14],[-11,1,8,13],[-12,3,7,15],
  [-7,5,10,17],[-16,3,8,20],[-17,2,7,19],[-12,0,7,15],
];
const march=[
  [-12,0,7,15],[-16,3,8,12],[-19,-2,5,14],[-17,-1,7,19],
  [-9,3,7,15],[-14,-2,5,17],[-11,1,8,13],[-17,2,7,14],
];
const glory=[
  [-12,3,7,19],[-14,5,10,22],[-16,3,8,20],[-19,5,10,17],
  [-17,2,7,19],[-16,3,8,20],[-17,-1,7,14],[-12,4,7,12],
];
// Independent upper lines. The toccata weaves a restless broken chord
// around its top note. The procession answers in broad dotted phrases.
const subject=[
  [19,15,14,12],[20,17,13,12],[17,15,14,10],[19,14,11,7],
  [15,20,19,15],[17,14,10,12],[14,19,17,14],[11,14,19,23],
];
const answer=[
  [12,15,19,22],[17,14,10,14],[13,17,20,17],[19,15,14,12],
  [22,17,14,17],[20,24,22,20],[19,17,14,11],[12,19,15,12],
];
const chorale=[
  [[0,19,7],[7,17,1],[8,15,5],[13,14,3]],
  [[0,15,10],[10,12,3],[13,8,3]],
  [[0,10,6],[6,12,2],[8,14,4],[12,17,4]],
  [[0,19,9],[9,14,3],[12,11,4]],
  [[0,12,6],[6,15,2],[8,19,7]],
  [[0,17,7],[7,15,1],[8,14,5],[13,10,3]],
  [[0,13,4],[4,17,4],[8,20,6],[14,17,2]],
  [[0,19,7],[7,17,1],[8,14,4],[12,11,4]],
];
const crown=[
  [[0,24,10],[10,22,2],[12,19,4]],
  [[0,22,6],[6,24,2],[8,26,8]],
  [[0,27,5],[5,26,2],[7,24,5],[12,20,4]],
  [[0,22,7],[7,20,1],[8,17,8]],
  [[0,19,5],[5,23,3],[8,26,5],[13,23,3]],
  [[0,24,6],[6,19,2],[8,20,7]],
  [[0,19,5],[5,17,3],[8,14,5],[13,11,3]],
  [[0,12,8],[8,16,3],[11,19,5]],
];
// A descending passacaglia breaks the continuous runs. Its bass is
// answered by the upper manual in the second half of the movement.
const ground=[
  [-12,0,3,7],[-14,-2,5,14],[-16,0,8,15],[-17,-1,7,14],
  [-19,-2,5,17],[-16,3,8,12],[-17,2,7,12],[-17,-1,7,11],
];
const variation=[
  [15,14,12,7],[10,14,17,14],[12,15,20,15],[19,14,11,7],
  [10,14,17,22],[20,15,12,8],[14,12,9,7],[11,12,14,19],
];
const peal=[
  [-12,3,7,19],[-9,3,10,15],[-16,0,8,12],[-11,5,8,13],
  [-14,2,5,17],[-19,5,10,14],[-17,-1,7,11],[-12,4,7,16],
];
const fanfare=[
  [24,19,15,12],[22,19,15,19],[20,15,12,15],[25,20,17,13],
  [26,22,17,22],[24,22,17,14],[19,23,26,23],[24,19,16,12],
];
// The procession moves from sparse, nearly unison phrases into a
// high, dotted call over a rising pedal line and a plagal cadence.
const lament=[
  [-12,0,3,12],[-17,0,7,12],[-16,0,3,8],[-14,-2,5,10],
  [-9,3,7,15],[-11,1,8,13],[-19,-2,5,14],[-17,-1,7,11],
];
const elegy=[
  [[0,12,11],[11,10,2],[13,7,3]],
  [[0,7,7],[7,9,2],[9,12,7]],
  [[0,15,11],[11,12,5]],
  [[0,10,7],[7,5,3],[10,2,6]],
  [[0,3,9],[9,7,7]],
  [[0,8,10],[10,13,6]],
  [[0,14,6],[6,10,2],[8,5,8]],
  [[0,7,6],[6,11,9]],
];
const arch=[
  [-12,0,7,15],[-10,2,7,11],[-9,3,7,15],[-7,5,10,17],
  [-5,7,11,19],[-4,8,12,15],[-7,5,10,14],[-12,4,7,16],
];
const anthem=[
  [[0,19,5],[5,15,1],[6,19,3],[9,24,7]],
  [[0,23,6],[6,19,2],[8,14,8]],
  [[0,15,5],[5,19,1],[6,22,4],[10,27,6]],
  [[0,26,5],[5,24,1],[6,22,4],[10,17,6]],
  [[0,19,5],[5,23,1],[6,26,3],[9,23,7]],
  [[0,24,5],[5,20,1],[6,15,4],[10,12,6]],
  [[0,17,6],[6,14,2],[8,10,3],[11,14,5]],
  [[0,12,6],[6,16,2],[8,19,3],[11,24,5]],
];
const toccataBook=[[toccata,subject],[fugato,answer],[ground,variation],[peal,fanfare]];
const processionBook=[[march,chorale],[glory,crown],[lament,elegy],[arch,anthem]];
const movement=[0,1,2,0,3,2,1,3,2,0,1,3,0,2,1,3];
const registration=[3,2,3,0,2,1,3,2,0,1,2,3,1,0,2,3];

function pipe(c,stop,n,gain,steps,pan=0,delay=0){
  const pedal=stop==='pedal', time=steps*c.unit;
  const separation=pedal?.03:Math.min(.037,time*.11);
  c.tone(stop,50+n,gain,time-separation,pan,'nave',delay,pedal?.093:.042);
}

export function organ(c,state){
  const {s,measure:m,boss}=c;
  const fast=c.style===3;
  const theme=boss?(c.bossBar>=8?3:0):movement[c.section];
  const [harmony,melody]=(fast?toccataBook:processionBook)[theme];
  const [low,tenor,alto,top]=harmony[m];
  const stops=state.draft?0:boss||state.overdrive?3:registration[c.section];
  const full=stops===3 || c.titan;
  const sign=m%2?-1:1;
  const strength=state.draft?.65:full?1.03:stops?.97:.76;
  if(!s){
    pipe(c,'pedal',low,.354*strength,fast?10:12);
    if(full)pipe(c,'foundation',low+12,.124,7.4,-.13,.016);
    pipe(c,'foundation',tenor,.195*strength,15.98,-.38,.013);
    pipe(c,'foundation',alto,.156*strength,15.96,.47,.036);
    if(stops>=2)pipe(c,'mixture',top,.108,14.9,-.65,.025);
    if(full && !(m%2))pipe(c,'reed',tenor+12,.133,7.86,.32,.048);
  }
  if(state.draft)return;
  if(s===(fast?10:12)){
    const bass=fast && m%2===0?low+7:low;
    pipe(c,'pedal',bass,.25*strength,fast?5.65:3.69,.04);
    if(!fast)pipe(c,'reed',alto,.142,3.56,.59,.023);
  }
  if(fast){
    const part=melody[m];
    const beat=Math.floor(s/4),sub=s%4;
    const pivot=part[beat];
    if(!sub){
      pipe(c,stops===0?'celeste':'mixture',pivot,stops?.245:.194,3.64,.28);
      if(stops>=2)pipe(c,'reed',pivot-12,.139,3.74,-.41,.023);
      if((boss || theme===1) && beat%2===0)
        pipe(c,'foundation',beat===0?tenor:alto,.17,7.3,-.6,.026);
    }
    // The inner part alternates hands. Thin out at the end of each period
    // so that the pedal and cadence stand clear of the next entry.
    if(theme===2 && stops){
      if(sub===2)pipe(c,'celeste',part[3-beat]+(m<4?-12:0),.165,1.85,-.53,.016);
    }else if(stops && !(m===7&&s>10) && (full||sub||stops===2)){
      const n=sub===0?tenor:sub===1?alto+12:sub===2?tenor+12:alto;
      pipe(c,sub%2?'mixture':'foundation',n,sub===2?.204:.186,.94,sub%2?-.59:.48,.009);
    }
  }else{
    for(const [at,n,hold] of melody[m])if(s===at){
      pipe(c,stops?'reed':'celeste',n,.228,hold-.06,.17);
      if(stops>=2)pipe(c,'mixture',n-12,.198,hold-.16,-.53,.026);
      if(full)pipe(c,'mixture',n+.041,.147,hold-.11,.55,.018);
      if(full || hold>6)pipe(c,'celeste',n-.049,.108,hold+.13,.74,.033);
    }
    if((s===6||s===8) && stops>0){
      const close=s===8;
      pipe(c,'foundation',close?alto:tenor+7,close?.168:.126,close?6.2:1.93,-.53);
      if(full && close)pipe(c,'reed',top,.114,5.8,sign*.5,.017);
    }
    if(stops>=2 && (s===4||s===12)){
      pipe(c,'celeste',s===4?alto+12:top,.128,3.52,sign*.61);
    }
  }
}
