import { Forge } from './legion.js';

// The same silhouettes appear in the range, on gates and in each trooper's
// hand. All facets, inlays and moving elements share one instanced draw.
const voidBlack = [.009,.013,.021,0], frame = [.036,.051,.068,0], grey = [.14,.18,.21,0];
const nickel = [.51,.57,.58,0], white = [.86,.87,.8,0], brass = [.87,.39,.045,0];
const finishes = {
  rifle: [[.012,.29,.41,0], [.015,2.56,4.75,0]],
  machinegun: [[.95,.52,.024,0], [4.45,2.41,.071,0]],
  shotgun: [[.95,.139,.025,0], [4.64,.622,.018,0]],
  sniper: [[.283,.105,.53,0], [2.64,.221,4.72,0]],
  rocket: [[.68,.018,.063,0], [4.72,.033,.31,0]],
  laser: [[.016,.39,.179,0], [.08,3.77,1.51,0]],
};

export function kitModel(id, inspect = false) {
  const f = new Forge();
  const [paint, light] = finishes[id];
  const sides = inspect ? 16 : 8;
  const cylinder = (a,b,r,col,y = 0,z = 0,r2 = r) => f.span([a,y,z],[b,y,z],r,r2,col,sides);
  const plate = (...args) => f.plate(...args);
  const bevel = (path,z,d,color) => f.face(path,z,d,color,.86);
  const marks = (x, y, z, n, step, col) => {
    for (let i = 0; i < n; i++) plate(x + i*step,y,z,step*.52,.093,.013,col,.85,.032);
  };

  // Dense dark spine, segmented grip and bright serial slashes. Lean the
  // profile and shift its mass differently for every firing rhythm.
  const rear = id === 'sniper' ? -.86 : id === 'shotgun' ? -.75 : -.67;
  const wide = id === 'rocket' || id === 'machinegun';
  plate(-.183,-.028,0,.76,.197,wide?.296:.21,frame,.93,.031);
  plate(-.237,-.205,0,.17,.237,.116,voidBlack,.78,.076);
  plate(-.275,-.31,0,.164,.058,.151,grey,.91);
  plate(-.023,-.119,0,.239,.058,.114,brass,.8,-.046);
  plate((rear-.29)/2,.013,0,-rear-.203,.184,.171,grey,.87,.067);
  plate(rear+.014,-.028,0,.108,.293,.212,voidBlack,.94,.028);
  plate(rear+.056,.083,0,.153,.096,.219,paint,.87,.017);
  plate(-.301,.078,0,.411,.114,.247,white,.84,-.042);
  for (const s of [-1,1]) {
    plate(-.32,.02,s*.13,.241,.091,.022,frame,.94);
    plate(-.314,.029,s*.144,.17,.032,.015,light,.87,.022);
  }
  if (inspect) {
    for (let i = 0; i < 4; i++) plate(-.258+i*.009,-.264+i*.037,0,.166,.012,.123,grey,.97,.002);
    for (const s of [-1,1]) {
      marks(rear+.079,-.02,s*.089,3,.038,frame);
      for (const x of [-.43,-.214]) f.span([x,.03,s*.136],[x,.03,s*.153],.015,.013,nickel,8);
      plate(-.34,.164,s*.081,.22,.039,.047,frame,.8);
    }
  }

  if (id === 'rifle') {
    // A fork of white ceramic around a pulsing turquoise lattice.
    plate(.082,.026,0,.656,.222,.234,frame,.91);
    cylinder(.229,.756,.069,grey);
    cylinder(.429,.745,.076,light);
    cylinder(.66,.801,.101,voidBlack);
    cylinder(.761,.805,.084,light);
    for (const s of [-1,1]) {
      const path = [[-.219,-.05],[.045,-.112],[.317,-.074],[.612,.019],[.586,.118],[.036,.163],[-.127,.093]];
      bevel(path,s*.103,s*.034,white);
      bevel([[-.16,.021],[.031,-.069],[.185,-.052],[.102,.096],[-.077,.105]],s*.139,s*.013,paint);
      plate(.4,.035,s*.142,.323,.042,.025,light,.86,.024);
      marks(.214,.085,s*.147,3,.052,frame);
    }
    plate(.12,.148,0,.28,.085,.144,grey,.76);
    plate(.032,.209,0,.168,.071,.119,voidBlack,.87,.035);
    plate(.016,.214,0,.139,.047,.128,light,.7);
    plate(.219,-.143,0,.164,.167,.143,frame,.78,-.034);
    plate(.227,-.181,0,.158,.048,.159,paint,.95);
    f.part = 8;
    for (let i = 0; i < 3; i++) cylinder(.464+.067*i,.49+.067*i,.096,frame);
  } else if (id === 'machinegun') {
    // Broad asymmetric counterweight and a five-lobed gold turbine.
    cylinder(-.189,.258,.226,voidBlack);
    cylinder(-.121,.116,.231,paint);
    cylinder(.086,.194,.235,grey);
    cylinder(.145,.177,.242,light);
    plate(-.071,.176,0,.442,.173,.29,frame,.81);
    plate(-.077,.229,0,.328,.073,.247,paint,.74,.025);
    for (const s of [-1,1]) {
      f.span([-.093,-.088,s*.107],[-.093,-.088,s*.278],.167,.159,grey,sides);
      f.span([-.093,-.088,s*.262],[-.093,-.088,s*.298],.142,.128,paint,sides);
      f.span([-.093,-.088,s*.296],[-.093,-.088,s*.31],.097,.085,voidBlack,sides);
      f.span([-.093,-.088,s*.307],[-.093,-.088,s*.32],.042,.036,light,sides);
      marks(-.158,.125,s*.202,4,.051,frame);
    }
    f.part = 7;
    cylinder(.23,.783,.052,light);
    cylinder(.288,.328,.182,grey);
    cylinder(.566,.674,.19,frame);
    cylinder(.585,.622,.194,paint);
    for (let i = 0; i < 5; i++) {
      const y = Math.sin(i*1.257)*.113, z = Math.cos(i*1.257)*.113;
      cylinder(.221,.804,.054,grey,y,z);
      cylinder(.724,.805,.059,voidBlack,y,z);
      cylinder(.775,.791,.06,light,y,z);
      cylinder(.805,.81,.029,brass,y,z);
    }
  } else if (id === 'shotgun') {
    // Paired orange vanes, a stepped nose and a cycling sled.
    plate(.051,.008,0,.794,.254,.35,frame,.89);
    for (const s of [-1,1]) {
      const z = s*.116;
      cylinder(.121,.748,.118,grey,.025,z);
      cylinder(.453,.745,.128,voidBlack,.025,z);
      cylinder(.621,.654,.135,light,.025,z);
      cylinder(.693,.779,.142,paint,.025,z);
      cylinder(.779,.79,.099,frame,.025,z);
      cylinder(.791,.798,.062,light,.025,z);
      bevel([[-.309,.095],[-.111,-.087],[.203,-.022],[.438,.118],[.13,.197],[-.16,.164]],s*.169,s*.026,paint);
      marks(-.068,.072,s*.204,4,.063,voidBlack);
      plate(-.154,.081,s*.196,.112,.064,.021,white,.78,-.02);
    }
    plate(.011,.158,0,.618,.066,.292,paint,.85,-.041);
    plate(.296,.142,0,.17,.063,.186,grey,.74,.028);
    f.part = 8;
    plate(.314,-.13,0,.405,.173,.365,frame,.86,.064);
    plate(.305,-.151,0,.269,.096,.385,grey,.96);
    for (const s of [-1,1]) marks(.205,-.15,.199*s,4,.057,brass);
  } else if (id === 'sniper') {
    // Long split banks expose a fine suspended violet filament.
    cylinder(.049,.986,.027,light);
    plate(-.11,.079,0,.681,.169,.195,white,.83,.083);
    plate(-.103,-.145,0,.166,.167,.145,grey,.88,-.059);
    cylinder(-.396,.158,.062,voidBlack,.212);
    cylinder(-.414,-.29,.081,grey,.212);
    cylinder(.084,.202,.089,paint,.212);
    cylinder(.2,.213,.063,light,.212);
    plate(-.089,.172,0,.213,.053,.114,frame,.83);
    for (const s of [-1,1]) {
      const z = s*.076;
      plate(.496,.01,z,.927,.118,.079,grey,.9);
      plate(.622,.062,z,.734,.056,.081,white,.83,.039);
      plate(.544,.015,z*1.51,.706,.031,.012,light,.96,.022);
      plate(.053,.012,z*1.35,.478,.157,.054,paint,.9,.053);
      marks(.019,.019,z*1.76,3,.049,light);
      f.part = 8;
      for(let i = 0; i < 4; i++) plate(.289+i*.083,.004,z,.049,.184,.104,frame,.91,.022);
      plate(.915,.009,z,.161,.153,.121,paint,.67,.032);
      f.part = 0;
    }
    plate(.038,.157,0,.167,.046,.141,paint);
  } else if (id === 'rocket') {
    // Four recessed crimson cells in a bulky stack. White fins at the back
    // retain a readable silhouette from the top-down combat camera.
    plate(.027,.009,0,.93,.44,.535,voidBlack,.86);
    plate(-.082,.224,0,.727,.141,.441,paint,.72,.021);
    plate(-.056,.291,0,.417,.053,.154,frame,.79);
    for (const s of [-1,1]) {
      plate(-.226,.065,s*.243,.436,.331,.096,paint,.96,.042);
      plate(-.226,.095,s*.288,.241,.138,.041,white,.76,.01);
      marks(-.302,.11,s*.316,3,.064,frame);
      plate(-.319,.241,s*.197,.232,.193,.044,white,.63,-.073);
      for (const y of [-.112,.151]) {
        cylinder(.277,.584,.153,grey,y,s*.15);
        cylinder(.454,.612,.155,paint,y,s*.15);
        cylinder(.591,.659,.143,frame,y,s*.15);
        cylinder(.639,.685,.104,voidBlack,y,s*.15);
        cylinder(.644,.666,.145,light,y,s*.15);
        cylinder(.677,.736,.079,brass,y,s*.15,.019);
      }
    }
    for(let i = 0; i < 3; i++) plate(-.18+i*.108,.321,0,.064,.024,.098,light,.75);
  } else {
    // A luminous lens suspended between three petals. The lens assembly
    // rotates independently of the body as focus builds.
    cylinder(-.231,.136,.186,grey);
    cylinder(-.162,.017,.213,white);
    cylinder(-.012,.124,.218,paint);
    cylinder(.098,.145,.21,light);
    plate(-.101,-.086,0,.393,.165,.173,paint,.91);
    for(const s of [-1,1]) {
      plate(-.064,.151,.095*s,.207,.108,.083,white,.69,.048);
      marks(-.11,.016,.218*s,3,.053,frame);
    }
    f.part = 9;
    cylinder(.127,.376,.071,light,0,0,.151);
    cylinder(.376,.684,.151,light,0,0,.023);
    for(let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2/3;
      const ray = (x,r) => [x,r*Math.cos(a),r*Math.sin(a)];
      f.span(ray(.051,.138),ray(.348,.233),.107,.076,white,6);
      f.span(ray(.294,.221),ray(.61,.158),.091,.055,paint,6);
      f.span(ray(.59,.163),ray(.824,.081),.066,.018,white,6);
      f.span(ray(.385,.284),ray(.55,.247),.025,.016,light,5);
    }
  }
  return f.mesh();
}
