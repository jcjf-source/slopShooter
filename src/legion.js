import * as THREE from 'three';

// Small, rigid pieces share one geometry and one material per silhouette.
// The fourth colour channel masks team paint. The joint index describes a
// limb, so hundreds of walkers can march without individual skeletons.
const iron=[.046,.063,.085,0],carbon=[.016,.021,.028,0],edge=[.38,.43,.5,0];
const paint=[.85,.76,.7,1],red=[.72,.102,.017,0],shell=[.27,.32,.37,.18];
const ceramic=[.94,.99,1,.87],brass=[.8,.42,.095,0],orange=[1,.185,.018,0];
const ice=[.025,1.65,3.5,0],ember=[4,.175,.012,0],violet=[2,.08,4.3,0];
const v=p=>new THREE.Vector3(...p);
const side=(s,x,y,z)=>[s*x,y,z];

export class Forge {
  constructor(){
    this.pos=[];
    this.col=[];
    this.nodes=[];
    this.part=0;
  }
  triangle(a,b,c,color) {
    this.pos.push(...a,...b,...c);
    this.col.push(...color,...color,...color);
    this.nodes.push(this.part,this.part,this.part);
  }
  quad(a,b,c,d,col){
    this.triangle(a,b,c,col);this.triangle(a,c,d,col);
  }
  skin(lower,upper,col,caps=true) {
    const n=lower.length;
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      this.quad(lower[i],lower[j],upper[j],upper[i],col);
    }
    if(caps)for(let i=1;i<n-1;i++){
      this.triangle(lower[0],lower[i+1],lower[i],col);
      this.triangle(upper[0],upper[i],upper[i+1],col);
    }
  }
  // Tapered plate with clipped corners, dimensioned in model units.
  plate(x,y,z,w,h,d,col,taper=.84,slope=0,dz=0) {
    const ring=(cx,cy,cz,r)=>{
      const a=w*r*.5,b=d*r*.5;
      return [[-.62,1],[.62,1],[1,.54],[1,-.54],[.62,-1],[-.62,-1],[-1,-.54],[-1,.54]]
        .map(([u,t])=>[cx+u*a,cy,cz+t*b]);
    };
    this.skin(ring(x,y-h*.5,z,1),ring(x+slope,y+h*.5,z+dz,taper),col);
  }
  // A limb or fin between two joints. Winding follows the segment axis.
  span(a,b,w,end,col,sides=5){
    const axis=v(b).sub(v(a)).normalize();
    const u=axis.clone().cross(new THREE.Vector3(0,Math.abs(axis.y)>.9?0:1,Math.abs(axis.y)>.9?1:0)).normalize();
    const q=axis.clone().cross(u);
    const ring=(p,r)=>Array.from({length:sides},(_,i)=>{
      const rad=(i+.5)*2*Math.PI/sides;
      return v(p).addScaledVector(u,Math.cos(rad)*r).addScaledVector(q,Math.sin(rad)*r).toArray();
    });
    this.skin(ring(a,w),ring(b,end),col);
  }
  // Bevelled crest, armour flap or glass inset facing the player.
  face(path,z,depth,col,shrink=.77) {
    const pts=path.map(([x,y])=>[x,y,z]);
    let area=0;
    for(let i=0;i<pts.length;i++){
      const [x,y]=pts[i],[a,b]=pts[(i+1)%pts.length];
      area+=x*b-y*a;
    }
    if((area<0)!==(depth<0))pts.reverse();
    const mid=pts.reduce(([u,t],[x,y])=>[u+x/pts.length,t+y/pts.length],[0,0]);
    const bevel=pts.map(([x,y])=>[mid[0]+(x-mid[0])*shrink,mid[1]+(y-mid[1])*shrink,z+depth]);
    this.skin(pts,bevel,col);
  }
  mesh() {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.col,4));
    geo.setAttribute('joint',new THREE.Float32BufferAttribute(this.nodes,1));
    geo.computeVertexNormals();
    return geo;
  }
}

function legs(f,detail,human=false){
  for(const s of [-1,1]) {
    f.part=s;
    const ankle=side(s,.145,.071,-.022),knee=side(s,.154,.24,.045), hip=side(s,.092,.41,0);
    f.span(hip,knee,.106,.071,iron,5);
    f.span(knee,ankle,.09,.066,carbon,5);
    f.plate(s*.15,.042,.023,.146,.085,.252,carbon,.81);
    if(detail){
      f.plate(s*.15,.142,.006,.147,.155,.153,human?ceramic:shell,1.26,0,.028);
      f.plate(s*.15,.235,.099,.144,.1,.115,human?paint:edge,.73);
      f.plate(s*.126,.34,-.01,.165,.16,.194,paint,1.16,-s*.018);
      f.plate(s*.145,.115,-.093,.099,.04,.026,human?ice:carbon);
    }
  }
  f.part=0;
}

export function trooper() {
  const f=new Forge();
  legs(f,true,true);
  f.plate(0,.464,0,.365,.151,.239,iron);
  f.plate(0,.608,-.01,.296,.235,.254,ceramic,1.45);
  f.plate(0,.746,0,.38,.065,.276,carbon);
  f.plate(0,.795,.006,.244,.085,.235,orange,1.31);
  // Layered crown, cheek guards, recessed optical band.
  f.plate(0,.868,.007,.296,.154,.267,carbon,.94);
  f.plate(0,.953,-.023,.323,.115,.276,ceramic,.76);
  f.plate(0,.902,-.139,.268,.045,.045,ice,.84);
  f.plate(0,.858,.13,.173,.034,.025,ice,.95);
  f.plate(0,.986,-.03,.081,.05,.215,orange,.82);
  f.plate(0,.615,.144,.251,.231,.146,iron,.93);
  f.plate(0,.636,.202,.173,.136,.052,orange);
  f.plate(0,.644,.227,.095,.038,.016,ice);
  for(const s of [-1,1]){
    f.plate(s*.151,.866,.021,.059,.106,.107,iron);
    f.plate(s*.104,.49,.113,.116,.087,.084,shell);
    f.plate(s*.154,.597,.105,.078,.177,.086,carbon,1.15);
    f.plate(s*.154,.608,.154,.046,.11,.026,ice);
    f.span(side(s,.194,.689,0),side(s,.255,.501,.018),.09,.074,carbon);
    f.span(side(s,.246,.531,.025),side(s,.204,.448,-.15),.095,.071,ceramic);
    f.plate(s*.258,.648,0,.196,.16,.25,orange,.86,-s*.032);
    f.plate(s*.252,.716,.004,.177,.066,.236,ceramic,.66,-s*.022);
    f.plate(s*.218,.444,-.165,.121,.122,.143,iron);
    f.plate(s*.181,.454,.01,.112,.115,.216,shell);
  }
  // A three-piece scarf trails behind the squad leader.
  f.part=3;
  f.span([-.095,.778,.045],[-.232,.757,.185],.048,.051,red,4);
  f.span([-.232,.757,.185],[-.352,.704,.267],.051,.043,red,4);
  f.span([-.352,.704,.267],[-.496,.73,.36],.043,.003,red,4);
  return f.mesh();
}

function horns(f,s,high,trim){
  const a=side(s,.092,.916,.051),b=side(s,.174,.994,.012);
  f.span(a,b,.056,.038,trim);
  f.span(b,side(s,.18,high,-.086),.041,.002,trim);
}

function faceplate(f,lens,large=false) {
  f.plate(0,.823,.042,.294,.196,.256,carbon,.96);
  f.plate(0,.94,.025,.326,.112,.285,shell,.64);
  for(const s of [-1,1]){
    f.face([[0,.91],[s*.164,.958],[s*.121,.888],[s*.025,.854]],.158,.035,paint);
    f.face([[s*.016,.838],[s*.132,.896],[s*.08,.828],[s*.023,.806]],.171,.019,lens);
    if(large){
      f.face([[s*.044,.808],[s*.154,.869],[s*.107,.739],[s*.061,.704]],.155,.043,shell);
      f.span(side(s,.109,.833,.166),side(s,.064,.708,.19),.018,.003,edge);
    }
  }
  f.face([[-.049,.841],[0,.897],[.049,.841],[0,.718]],.169,.067,iron);
}

export function invader(heavy=false) {
  const f=new Forge();
  legs(f,heavy);
  f.plate(0,.498,0,.32,.224,.238,iron,1.2);
  f.plate(0,.658,-.018,.369,.195,.265,paint,1.35);
  f.face([[-.206,.739],[.206,.739],[0,.455]],.123,.071,shell);
  f.face([[-.096,.671],[.096,.671],[0,.524]],.193,.012,ember);
  faceplate(f,ember,heavy);
  for(const s of [-1,1]){
    f.part=s*2;
    f.span(side(s,.214,.669,0),side(s,.366,.465,.02),.116,.085,carbon);
    f.span(side(s,.376,.483,.028),side(s,.329,.24,.164),.099,.054,shell);
    f.span(side(s,.329,.28,.13),side(s,.301,.16,.3),.075,.003,edge,4);
    f.plate(s*.31,.723,-.018,.265,.163,.299,paint,.68,s*.06);
    f.span(side(s,.31,.749,-.075),side(s,.524,.998,-.182),.107,.003,shell,4);
    if(heavy){
      f.plate(s*.394,.406,.098,.209,.156,.234,paint,1.32);
      f.span(side(s,.313,.66,.13),side(s,.491,.75,.051),.026,.028,ember);
      f.span(side(s,.373,.66,-.08),side(s,.64,.834,-.2),.114,.002,iron);
    }
    f.part=0;
    if(heavy)horns(f,s,1.113,edge);
  }
  return f.mesh();
}

// Six guardians share an engine block, each with a distinct silhouette.
// All the smaller emissive strips and recessed facets live in one draw.
export function guardian(kind) {
  const f=new Forge();
  const wings=kind==='hive'||kind==='singularity';
  const crown=kind==='colossus'||kind==='singularity';
  const giant=kind==='siege';
  const blade=kind==='reaper';
  const mech=kind==='warmachine'||giant;
  const trim=crown?brass:blade?shell:edge;
  const lens=blade||kind==='hive'?violet:crown?[4,1,.04,0]:ember;
  const bright=kind==='singularity'?[5,.024,.04,0]:lens;
  legs(f,true);
  f.plate(0,.48,-.035,.361,.192,.31,carbon,1.21);
  for(let i=0;i<4;i++){
    f.plate(0,.42+i*.043,.084,.297+i*.018,.036,.176,iron,.83);
    f.plate(0,.446+i*.043,.153,.18+i*.009,.012,.049,i===1?bright:trim);
  }
  f.plate(0,.635,-.035,.416,.234,.368,paint,1.53);
  f.plate(0,.762,-.027,.674,.094,.33,shell,.85);
  f.plate(0,.815,-.065,.474,.046,.301,carbon,.71);
  for(const s of [-1,1]){
    const limb=(x,y,z)=>side(s,x,y,z);
    // Splayed hip tassets, plated chest and raised collar.
    f.face([[s*.091,.452],[s*.245,.489],[s*.304,.256],[s*.155,.276]],.101,.088,paint);
    f.face([[s*.129,.395],[s*.209,.419],[s*.247,.29],[s*.193,.315]],.196,.016,iron);
    f.plate(s*.208,.487,.038,.126,.096,.227,shell,1.24,s*.04);
    f.face([[s*.018,.728],[s*.34,.788],[s*.25,.594],[s*.079,.531]],.129,.115,shell);
    f.face([[s*.058,.698],[s*.307,.746],[s*.176,.628],[s*.12,.6]],.236,.035,paint);
    f.span(limb(.114,.687,.288),limb(.225,.709,.273),.013,.007,bright);
    f.span(limb(.16,.751,.012),limb(.295,.923,-.11),.127,.048,iron,6);
    f.plate(s*.228,.82,-.15,.17,.216,.105,paint,.53,s*.056,-.066);
    // Dense actuators beneath the two shoulder shells.
    f.part=s*2;
    f.span(limb(.24,.71,0),limb(.416,.671,-.016),.093,.155,carbon,8);
    f.span(limb(.37,.671,0),limb(.49,.442,-.044),.129,.083,iron,7);
    f.span(limb(.391,.651,.068),limb(.465,.411,.034),.039,.031,trim);
    f.plate(s*.395,.744,-.042,.326,.17,.351,iron,.95,s*.031,-.02);
    for(let k=0;k<3;k++){
      f.plate(s*(.457-k*.033),.614+k*.083,-.012,.258+k*.024,.095,.28+k*.04,
        k===1?trim:paint,.88,s*.018,-.027);
    }
    f.plate(s*.409,.87,-.066,.28,.06,.291,shell,.61);
    for(let i=0;i<3;i++)f.plate(s*(.37+i*.063),.735,.165,.038,.049,.018,bright,.7,s*.015);
    f.span(limb(.474,.79,-.044),limb(.706,.94,-.164),.122,.012,trim,5);
    if(!mech) {
      f.span(limb(.405,.848,-.12),limb(.55,1.062,-.233),.091,.003,iron);
      f.span(limb(.55,.649,.059),limb(.674,.539,.063),.073,.002,shell);
    }
    f.plate(s*.484,.438,-.016,.205,.151,.223,shell);
    f.span(limb(.495,.451,.008),limb(.433,.29,.187),.143,.123,carbon,7);
    f.plate(s*.461,.363,.092,.24,.145,.233,paint,1.18,s*.015,-.054);
    f.plate(s*.441,.274,.159,.243,.064,.23,trim);
    f.plate(s*.423,.229,.202,.192,.102,.179,iron);
    for(let j=-1;j<=1;j++){
      const x=.416+j*.061;
      f.span(limb(x,.244,.257),limb(x,.172,.294),.035,.029,shell);
      f.span(limb(x,.172,.294),limb(x-.021,.126,.295),.029,.003,trim);
    }
    if(mech){
      // Recessed hot emitter with three stacked bands.
      for(let k=0;k<3;k++){
        const z=.195+k*.073;
        f.span(limb(.48,.403,z),limb(.48,.403,z+.065),.145-k*.011,.137-k*.011,k===1?trim:iron,8);
      }
      f.span(limb(.48,.403,.406),limb(.48,.403,.429),.08,.084,carbon,8);
      f.span(limb(.48,.403,.43),limb(.48,.403,.437),.057,.05,bright,8);
      f.plate(s*.309,.903,-.17,.214,.38,.291,paint,.8,s*.035,-.056);
      for(let j=0;j<3;j++)f.plate(s*.343,1.05-j*.059,-.031,.112,.026,.033,j===2?bright:carbon);
    } else if(blade || kind==='behemoth'){
      f.span(limb(.59,.549,.182),limb(.636,.209,.406),.061,.046,iron);
      f.span(limb(.636,.209,.406),limb(.581,.083,.513),.046,.002,bright);
      f.span(limb(.589,.531,.19),limb(.583,.86,-.239),.065,.003,trim);
    }
    f.part=0;
    if(wings||blade){
      f.part=4*s;
      for(let k=0;k<(blade?3:5);k++){
        const h=1.264-k*.183;
        const tip=.767+Math.sin(k*.7)*.171;
        const mid=limb(.63,h*.65+.25,-.28);
        const outer=limb(tip,h,-.39);
        f.span(limb(.199,.71,-.168),mid,.108,.085,iron);
        f.span(mid,outer,.099,.003,k%2?paint:shell,4);
        f.span(limb(.62,h*.65+.228,-.214),limb(tip-.024,h-.001,-.354),.019,.001,bright);
      }
      f.part=0;
    }
    horns(f,s,blade?1.24:1.16,crown?trim:paint);
  }

  faceplate(f,bright,true);
  if(giant||mech){
    f.plate(0,.892,.216,.234,.102,.087,iron,.91);
    f.plate(0,.899,.261,.176,.035,.008,bright);
  }
  f.part=5;
  // Layered central reactor.
  for(let i=0;i<4;i++){
    const rad=.134-.027*i;
    const z=.245+i*.025;
    f.span([0,.632,z],[0,.632,z+.024],rad,rad*.86,[iron,trim,carbon,bright][i],8);
  }
  f.part=0;
  if(crown){
    f.part=6;
    const r=giant?.427:.46;
    const point=(angle,scale=1)=>[Math.cos(angle)*r*scale,.818+Math.sin(angle)*r*scale,-.31];
    for(let i=0;i<22;i++){
      const a=i/22*Math.PI*2,b=(i+.92)/22*Math.PI*2;
      f.span(point(a),point(b),.043,.043,brass,5);
      f.span(point(a,.89),point(b,.89),.014,.014,bright,4);
      if(i%2===0)f.span(point(a),point(a,1.292),.047,.003,trim,4);
    }
  }
  return f.mesh();
}
