// Monastic chant. Each tuple is a pitch in semitones from D3, held for
// the given number of pulses. Breath marks and phrase length govern the
// accents. There is deliberately no drum clock or synth accompaniment.
const vigil=[
  [[0,6],[1,3],[3,4],[1,3]],
  [[0,7],[-2,3],[0,6]],
  [[3,4],[5,2],[7,7],[5,3]],
  [[3,3],[1,3],[0,9]],
  [[7,6],[8,2],[7,5],[5,3]],
  [[3,5],[1,4],[0,4],[-2,3]],
  [[-5,4],[-2,3],[0,4],[1,5]],
  [[0,14]],
];
const vigilReply=[
  [[-5,5],[-2,4],[0,7]],
  [[-2,3],[0,3],[1,5],[0,5]],
  [[5,7],[3,3],[1,6]],
  [[0,5],[-2,3],[-5,7]],
  [[0,3],[3,3],[5,7],[7,3]],
  [[8,3],[7,2],[5,5],[3,6]],
  [[1,5],[0,3],[-2,3],[1,5]],
  [[0,9],[-12,6]],
];
const antiphon=[
  [[7,5],[8,3],[10,6],[8,2]],
  [[7,6],[5,4],[3,6]],
  [[10,5],[12,3],[14,5],[12,3]],
  [[10,6],[7,3],[8,6]],
  [[5,5],[7,3],[8,4],[12,4]],
  [[10,7],[8,3],[7,6]],
  [[5,5],[3,3],[2,5],[3,3]],
  [[2,5],[0,10]],
];
const response=[
  [[3,9],[5,4],[7,3]],
  [[8,4],[7,5],[5,3],[3,4]],
  [[0,6],[2,2],[3,5],[5,3]],
  [[7,6],[10,3],[8,6]],
  [[12,4],[10,4],[8,4],[7,4]],
  [[5,6],[7,2],[8,5],[5,3]],
  [[3,3],[2,2],[0,6],[-2,5]],
  [[0,15]],
];
// Two less metrical verses for each ensemble. A long reciting tone
// gives way to a cluster of short syllables just before the breath.
const psalm=[
  [[3,8],[1,3],[0,5]],
  [[1,3],[3,3],[1,2],[0,7]],
  [[-2,5],[0,3],[1,5],[0,3]],
  [[-5,7],[-2,3],[0,4]],
  [[3,5],[5,2],[3,2],[1,6]],
  [[0,3],[1,2],[3,2],[5,8]],
  [[3,6],[1,3],[0,2],[-2,4]],
  [[0,12]],
];
const litany=[
  [[0,3],[3,4],[5,4],[7,5]],
  [[8,4],[7,2],[5,2],[3,7]],
  [[5,4],[7,3],[8,3],[10,6]],
  [[8,5],[7,2],[5,7]],
  [[7,7],[5,3],[3,6]],
  [[1,5],[3,3],[5,2],[3,5]],
  [[0,4],[-2,3],[0,3],[1,6]],
  [[0,9],[-5,2],[0,4]],
];
const watch=[
  [[0,8],[2,3],[3,5]],
  [[5,5],[3,3],[2,7]],
  [[3,8],[7,3],[10,5]],
  [[12,6],[10,3],[7,6]],
  [[8,7],[7,3],[5,6]],
  [[3,4],[2,4],[0,7]],
  [[-2,4],[0,3],[2,4],[3,5]],
  [[2,9],[0,5]],
];
const requiem=[
  [[12,5],[10,2],[8,4],[7,5]],
  [[5,5],[7,2],[8,2],[10,6]],
  [[7,3],[10,3],[12,5],[14,5]],
  [[15,5],[14,2],[12,7]],
  [[10,6],[8,4],[7,6]],
  [[5,4],[8,5],[7,2],[5,4]],
  [[3,4],[5,3],[3,4],[2,5]],
  [[0,13]],
];
const chant=[vigil,vigilReply,antiphon,response,psalm,litany,watch,requiem];
const verses=[
  [0,1,4,5,0,4,1,5,0,1,5,4,1,4,0,5],
  [2,3,6,7,3,2,7,6,2,6,3,7,6,3,2,7],
];
// Low foundation and a moving answering part. The fifth is deliberately
// left open at cadences. The two choirs trade places across the nave.
const ground=[
  [0,0, 3,0, 0,-2,-5,0],
  [-5,0, 1,-5, 0,1,-2,0],
  [0,3,-2,1, -4,-2,-5,0],
  [3,-4,0,-5, -4,-5,-7,0],
  [0,0,-2,-5, 1,0,-2,0],
  [0,-4,1,-7, 0,1,-5,0],
  [0,-2,3,0, 1,0,-5,0],
  [0,-4,-2,3, -4,-7,-5,0],
];
const answers=[
  [7,5, 10,7, 7,5,2,7],
  [2,7,8,2,7,8,5,7],
  [3,7,5,8,3,5,2,7],
  [7,3,3,2,3,2,0,7],
  [7,7,5,2,8,7,5,7],
  [7,3,8,0,7,8,2,7],
  [7,5,10,7,8,7,2,7],
  [7,3,5,10,3,0,2,7],
];
const syllables=[
  ['voxSa','voxA','voxNo','voxO','voxRe','voxLi','voxA','voxO'],
  ['voxLu','voxO','voxRe','voxA','voxNo','voxRe','voxO','voxHum'],
  ['voxNo','voxRe','voxLi','voxA','voxO','voxSa','voxA','voxLu'],
];
const stanzas=[0,1,0,2,1,3,2,1,0,3,1,2,3,2,0,3];

function part(c,name,n,level,count,pan,delay=0,breath=0){
  const duration=count*c.unit+.157-breath;
  c.tone(name,50+n,level*1.09,duration,pan,'nave',delay,.201);
}

export function sing(c,state){
  const {s,measure:m,style,boss}=c;
  const high=style===6;
  const verse=boss?3:stanzas[c.section];
  const book=verses[Number(high)];
  const harmony=book[boss?(c.bossBar<8?0:3):c.section];
  const reply=harmony%2;
  const line=chant[harmony][m];
  const bass=ground[harmony][m], fifth=answers[harmony][m];
  const full=!state.draft&&(verse>=2||state.overdrive||c.titan);
  const lean=!high&&!full&&(verse===0||harmony===4);
  const side=(high?m%4<2:!reply)?-1:1;
  const step=(m+verse)%3;
  if(!s){
    // Stagger sustained vowels slightly. Longer pedal tones carry the
    // spaces between the closing consonants and the next intake of breath.
    part(c,'voxLow',bass-12,high?.249:.308,16.2,side*.12,.007);
    if((!lean && harmony!==6) || m%4===3)
      part(c,'voxHum',bass-5,full?.224:.171,15.9,-.62*side,.042);
    if(high || full)
      part(c,'voxO',fifth-12,high?.188:.14,15.1,.55*side,.063);
    if(high && boss && !(m%4))c.tone('toll',50+bass,.124,4,.31,'hall');
  }
  if(state.draft)return;
  let start=0;
  for(let i=0;i<line.length;i++){
    const [n,hold]=line[i];
    if(start===s){
      const end=i===line.length-1;
      const vowel=syllables[step][(i+m*3+(reply?2:0))%8];
      const voice=n<-3?'voxHum':n>9?(i%2?'voxAir':'voxHigh'):
        hold>=9?(m%2?'voxO':'voxA'):vowel;
      const breath=end && m%2?.14:0;
      const delay=i===0?.018:(i+m)%2?.066:.028;
      // Unison with a bass octave in Vespers, a separate upper choir
      // following the solo line in Tenebrae.
      part(c,voice,n,high?.318:.382,hold,side*.32,delay,breath);
      if(!lean || (harmony!==4 && m>=2))
        part(c,n>5?'voxHum':'voxLow',n-12,high?.172:.23,hold,-side*.39,delay+.024,breath);
      if((high&&!reply || full) && n>=-2)
        part(c,i%2?'voxHigh':'voxAir',n+(n>5?.081:11.948),full?.191:.142,hold,-side*.72,delay+.046,breath);
      if(!high && verse===3 && !i && m%2===0)
        part(c,n>2?'voxHigh':'voxNo',n+7,.141,hold,.7*side,.084);
      break;
    }
    start+=hold;
  }
  if(s===(high?8:9) && (high||full)){
    part(c,m%2?'voxRe':'voxLu',fifth,.194,16-s,-side*.66,.023,m%2?.115:0);
  }
}
