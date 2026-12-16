import * as THREE from 'three';

// One camera-facing ribbon batch. A pigmented centre prevents bright shots
// from disappearing on the reflective deck. The edges add light in HDR.
const vertexShader = `
  attribute vec4 tail, tip, properties;
  varying vec2 point;
  varying vec4 shape;
  varying float lengthW;
  void main() {
    vec3 path = tip.xyz-tail.xyz;
    vec3 p = mix(tail.xyz, tip.xyz, uv.y);
    vec3 edge = cross(path, cameraPosition - p);
    float inv = inversesqrt(max(dot(edge,edge),.00001));
    p += edge * inv * position.x * tail.w;
    gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
    point = vec2(position.x, uv.y);
    shape = properties;
    lengthW = length(path);
  }`;

const fragmentShader = `
  varying vec2 point;
  varying vec4 shape;
  varying float lengthW;
  uniform float time;
  void main() {
    float kind = shape.x;
    float strength = shape.y;
    float power = shape.z;
    float seed = shape.w;
    float u = point.x, v = point.y, x = abs(u);
    float distanceW = v * lengthW;
    float fade = smoothstep(0.,.035,v) * (1.-smoothstep(.967,1.,v));
    float shell, core, aura;
    vec3 tint;
    if (kind < 2.5) {
      // Pulse capsules, hot flecks and the shorter scatter fragments.
      bool pulse = kind < .5;
      bool rotary = kind > .5 && kind < 1.5;
      float taper = pulse ? .23 + smoothstep(.1,.64,v)*.45 : .16+.52*v;
      float edge = x/(taper+.025);
      float head = 1.-smoothstep(.76,1.,v);
      shell = (1.-smoothstep(.41,.9,edge)) * smoothstep(.013,.42,v)*head;
      core = (1.-smoothstep(.045,.305,edge)) * smoothstep(.28,.72,v)*head;
      aura = max(0.,1.-x) * (1.-abs(.5-v)*1.86) * .36;
      if (pulse) {
        tint = vec3(.004,1.27,2.41);
        shell += .6 * (1.-smoothstep(.04,.12,abs(x-.42))) * (1.-smoothstep(.018,.063,abs(v-.38)));
        aura += power*.18 * (1.-x);
      } else if (rotary) {
        tint = vec3(2.76,.97,.018);
      } else {
        tint = vec3(2.92,.32,.006);
        shell += .23 * (1.-smoothstep(.14,.44,x)) * v;
      }
    } else if (kind < 4.5) {
      bool rail = kind < 3.5;
      float helix = sin(distanceW*.109 - time*19. + seed);
      float flow = .5+.5*cos(distanceW*.063 - time*27. + seed);
      float spread = rail ? .16+.11*strength : .138+.037*flow;
      float wire = abs(u - helix*(rail?.56:.31));
      float strand = (1.-smoothstep(.006,.072,wire)) * (.38+.58*flow);
      shell = ((1.-smoothstep(.045,spread,x)) + strand) * fade;
      core = (1.-smoothstep(.025,spread*.45,x)) * fade;
      aura = pow(max(0.,1.-x),2.) * (.37+.16*flow) * fade;
      tint = rail ? vec3(1.16,.049,3.28) : vec3(.002,2.35,.53);
      if(rail){
        float crossing = abs(fract(distanceW/120.+.21-time*.88)-.5);
        shell += (1.-smoothstep(.005,.024,crossing)) * max(0.,1.-x) * strength;
        core *= strength;
      } else {
        core *= .61+power*.53;
        aura *= .66+power*.58;
      }
    } else if (kind < 5.5) {
      // Hot crimson wake with intermittent compression diamonds.
      float shock = .5+.5*sin(distanceW*.27 - time*51. + seed);
      float radius = .12+.54*v+.098*shock;
      shell = (1.-smoothstep(radius*.12,radius,x))*v;
      core = (1.-smoothstep(.01,radius*.37,x))*v*v*(.51+.81*shock);
      aura = pow(1.-x,1.62)*v*.57;
      tint = mix(vec3(2.53,.015,.054),vec3(3.54,.75,.061),v*v);
    } else {
      // A segmented pilot line converges during rail charge.
      float phase = fract(distanceW*.029 + time*2.);
      float dash = smoothstep(.12,.18,phase) * (1.-smoothstep(.58,.69,phase));
      shell = (1.-smoothstep(.07,.36,x))*mix(dash,1.,power)*fade;
      core = power * shell * .16;
      aura = max(0.,.14-.15*x)*fade;
      tint = vec3(1.42,.13,2.85);
    }
    float a = clamp(shell*.86*strength,0.,.96);
    vec3 c = (tint * (shell*.85 + aura) + vec3(.83,.93,1.)*core*1.37)*strength;
    gl_FragColor = vec4(c,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const LIMIT = 1056;
export class EnergyBatch {
  constructor(scene, time) {
    const plane = new THREE.PlaneGeometry(2,2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(plane.index);
    geometry.setAttribute('position',plane.attributes.position);
    geometry.setAttribute('uv',plane.attributes.uv);
    const make = name => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 4),4);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name,attr);
      return attr;
    };
    this.a = make('tail');
    this.b = make('tip');
    this.c = make('properties');
    const material = new THREE.ShaderMaterial({
      uniforms: { time }, vertexShader, fragmentShader, side: THREE.DoubleSide,
      transparent: true, premultipliedAlpha: true, depthWrite: false,
    });
    material.forceSinglePass = true;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.count = 0;
    scene.add(this.mesh);
  }
  add(kind, x1, y1, h1, x2, y2, h2, width, strength, power = 0, seed = 0) {
    if (this.count >= LIMIT || strength < .016) return;
    const i = this.count++;
    this.a.setXYZW(i, x1-320, h1, y1, width);
    this.b.setXYZW(i, x2-320, h2, y2, 0);
    this.c.setXYZW(i, kind, strength, power, seed);
  }
  upload() {
    this.mesh.visible = !!this.count;
    this.mesh.geometry.instanceCount = this.count;
    if (!this.count) return;
    for (const attr of [this.a, this.b, this.c]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * 4);
      attr.needsUpdate = true;
    }
  }
}
