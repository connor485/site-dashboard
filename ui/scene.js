// The hologram: one ring per site, one blade per day, a gold beam on any day that brought a lead.
import { AdditiveBlending, BufferAttribute, BufferGeometry, BoxGeometry, CircleGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry, EdgesGeometry, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry, PerspectiveCamera, Points, Raycaster, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderer, DoubleSide } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const BG = '#050b18', ICE = new Color('#7fdcff'), GOLD = new Color('#ffcf6b');
const GAP = Math.PI * .34, SPAN = Math.PI * 2 - GAP, TILT = .6, DIST = 15, PEAK = 1.75;
const radius = k => 2.15 + k * .88;
const at = (r, a, y = 0) => new Vector3(-r * Math.sin(a), y, r * Math.cos(a));
const glow = (opacity, color = ICE) => ({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false });
const shader = o => new ShaderMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, ...o });

export function createScene({ canvas, anchor, still, onHover, onPick, onFrame }) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new Scene(), deck = new Group(), camera = new PerspectiveCamera(30, 1, .1, 60);
  camera.position.set(0, Math.sin(TILT) * DIST, Math.cos(TILT) * DIST); camera.lookAt(0, 0, 0);
  scene.add(deck); scene.background = new Color(BG);
  const composer = new EffectComposer(gl), bloom = new UnrealBloomPass(new Vector2(1, 1), .34, .5, .3);
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());

  const time = { value: 0 }, voice = { value: 0 }, boot = { value: still ? 1 : 0 };

  // Core
  const core = new Group(); core.position.y = .55; scene.add(core);
  const N = 3400, p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const y = 1 - 2 * (i + .5) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963; p.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); }
  const dust = new BufferGeometry(); dust.setAttribute('position', new BufferAttribute(p, 3));
  const size = { value: 1 };
  const shell = new Points(dust, shader({ uniforms: { time, voice, boot, size, c: { value: ICE } },
    vertexShader: `uniform float time,voice,boot,size; varying float v;
      void main(){ vec3 q=position; float w=sin(q.x*4.+time*.9)*sin(q.y*5.-time*.7)*sin(q.z*4.+time*.5);
      float n=.98+w*(.09+voice*.34)+(1.-boot)*2.4; vec4 m=modelViewMatrix*vec4(q*n*1.02,1.);
      vec3 nn=normalize(normalMatrix*q); v=(pow(max(0.,1.-abs(nn.z)),1.6)*.95+.05+max(w,0.)*.35)*boot;
      gl_Position=projectionMatrix*m; gl_PointSize=size*(1.5+w*1.2+voice); }`,
    fragmentShader: `uniform vec3 c; varying float v; void main(){ float d=length(gl_PointCoord-.5); if(d>.5)discard; gl_FragColor=vec4(c,v*(1.-d*2.)*1.15); }` }));
  core.add(shell);
  core.add(new Mesh(new SphereGeometry(.94, 48, 32), shader({ uniforms: { voice, boot, c: { value: new Color('#1c8fd6') } },
    vertexShader: `varying vec3 n; void main(){ n=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 c; uniform float voice,boot; varying vec3 n; void main(){ float f=pow(max(0.,1.-abs(n.z)),2.6); gl_FragColor=vec4(c,(f*.85+voice*.12)*boot); }` })));
  const cage = new LineSegments(new EdgesGeometry(new IcosahedronGeometry(1.2, 1)), new LineBasicMaterial(glow(.1))); core.add(cage);

  // Arc helper: flat curved strips used for the gyros, the floor and the dial
  const arc = (r, w, a0, a1, o, color) => {
    const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) * 28)), v = [], ix = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; v.push(...at(r - w / 2, a), ...at(r + w / 2, a)); if (i < n) { const j = i * 2; ix.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); } }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3)); g.setIndex(ix);
    return new Mesh(g, new MeshBasicMaterial({ ...glow(o, color), side: DoubleSide }));
  };
  const gyros = [[1.36, .3, 1.1], [1.48, 1.2, -.4], [1.6, -.7, .25]].map(([r, x, z], i) => {
    const g = new Group(); g.add(arc(r, .018, 0, 2.2 + i * .7, .75), arc(r, .05, 3.6, 4.1 + i * .3, .5), arc(r, .008, 0, 6.283, .28)); g.rotation.set(x, 0, z); core.add(g); return g;
  });

  // Dial around the outside
  const dial = new Group(); deck.add(dial);
  let rings = [], R = 4.6, days = 30, chosen = '', hover = null, grown = 0, growFrom = 0;
  const sweep = new Mesh(new CircleGeometry(1, 96), shader({ side: DoubleSide, uniforms: { time, boot, c: { value: ICE } },
    vertexShader: `varying vec2 q; void main(){ q=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float time,boot; uniform vec3 c; varying vec2 q; void main(){ float r=length(q); float a=fract((atan(q.y,q.x)+time*.35)/6.28318); gl_FragColor=vec4(c,(pow(a,7.)*.13+smoothstep(1.,0.,r)*.02)*smoothstep(.36,.5,r)*boot); }` }));
  sweep.rotation.x = -Math.PI / 2; sweep.position.y = -.02; deck.add(sweep);

  const spark = new Float32Array(420 * 3); for (let i = 0; i < 420; i++) { const a = Math.random() * 6.283, r = 1.8 + Math.random() * 7; spark.set([Math.cos(a) * r, -1 + Math.random() * 5.5, Math.sin(a) * r], i * 3); }
  const sg = new BufferGeometry(); sg.setAttribute('position', new BufferAttribute(spark, 3));
  scene.add(new Points(sg, shader({ uniforms: { time, size, boot, c: { value: ICE } },
    vertexShader: `uniform float time,size,boot; varying float v; void main(){ vec3 q=position; q.y=mod(q.y+1.+time*.07,5.5)-1.; v=(.25+.25*sin(time*.8+q.x*9.))*boot; gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.); gl_PointSize=size*1.5; }`,
    fragmentShader: `uniform vec3 c; varying float v; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(c,v*max(0.,1.-d*2.)); }` })));

  const angle = i => GAP / 2 + SPAN * (i + .5) / days;
  const drop = g => { deck.remove(g); g.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); };

  function setData(sites, scale, period) {
    rings.forEach(r => drop(r.group)); dial.clear(); days = period; hover = null;
    const all = Math.max(1, ...sites.flatMap(s => s.series.map(d => d.real)));
    rings = sites.map((s, k) => {
      const r = radius(k), group = new Group(), c = new Color(s.color.dark), max = scale === 'each' ? Math.max(1, ...s.series.map(d => d.real)) : all;
      const h = s.series.map(d => d.real ? .1 + d.real / max * PEAK : .035);
      const u = { time, boot, grow: { value: 0 }, focus: { value: 0 }, hot: { value: -1 }, c: { value: c }, r: { value: r }, span: { value: SPAN / days * (days > 40 ? .7 : .8) } };
      if (s.hasData) {
        const box = new BoxGeometry(1, 1, 1, days > 40 ? 2 : days > 10 ? 5 : 18, 1, 1).translate(0, .5, 0), g = new InstancedBufferGeometry();
        g.index = box.index; g.attributes.position = box.attributes.position; g.instanceCount = days;
        g.setAttribute('info', new InstancedBufferAttribute(new Float32Array(h.flatMap((v, i) => [angle(i), v, i])), 3));
        const m = new Mesh(g, shader({ uniforms: u,
          vertexShader: `attribute vec3 info; uniform float r,span,grow; varying float y,i,h,e;
            void main(){ float k=clamp(grow*1.9-info.z/${days}.*.9,0.,1.); k=1.-pow(1.-k,3.); h=info.y*k; y=position.y; i=info.z; e=abs(position.z)*2.;
            float a=info.x-position.x*span, q=r+position.z*.3; gl_Position=projectionMatrix*modelViewMatrix*vec4(-q*sin(a),y*h,q*cos(a),1.); }`,
          fragmentShader: `uniform vec3 c; uniform float focus,hot,time; varying float y,i,h,e;
            void main(){ float top=smoothstep(h-.05,h,y*h); float a=.05+.3*pow(max(y,0.),1.8)+top*.34; float on=1.-step(.5,abs(i-hot));
            a*=mix(.34,1.,focus)*(.94+.06*sin(y*h*46.-time*2.)); vec3 k=mix(c,vec3(1.),top*.1*focus+on*.4); gl_FragColor=vec4(k,a+on*.35); }` }));
        m.frustumCulled = false; group.add(m);
      }
      const line = s.hasData ? [arc(r - .24, .012, GAP / 2, GAP / 2 + SPAN, .5, c), arc(r + .24, .012, GAP / 2, GAP / 2 + SPAN, .3, c)]
        : Array.from({ length: 48 }, (_, i) => arc(r, .02, GAP / 2 + SPAN * i / 48, GAP / 2 + SPAN * (i + .45) / 48, .55, c));
      group.add(...line);
      const hits = s.series.map((d, i) => [d.leads, i]).filter(x => x[0]);
      if (hits.length) {
        const o = new Object3D(), beam = new InstancedMesh(new CylinderGeometry(.014, .03, 1, 8, 1, true).translate(0, .5, 0), new MeshBasicMaterial(glow(.75, GOLD)), hits.length), gem = new InstancedMesh(new OctahedronGeometry(.1), new MeshBasicMaterial({ color: GOLD }), hits.length);
        hits.forEach(([, i], j) => { const b = h[i] + .75; o.position.copy(at(r, angle(i))); o.scale.set(1, b, 1); o.updateMatrix(); beam.setMatrixAt(j, o.matrix); o.position.y = b + .08; o.scale.set(1, 1.5, 1); o.updateMatrix(); gem.setMatrixAt(j, o.matrix); });
        beam.frustumCulled = gem.frustumCulled = false; group.add(beam, gem);
      }
      deck.add(group);
      return { id: s.id, r, h, u, group, line, hasData: s.hasData, lift: 0 };
    });
    R = radius(sites.length - 1) + .62; sweep.scale.setScalar(R);
    dial.add(arc(R, .012, 0, 6.283, .55), arc(R + .2, .06, 0, .9, .38), arc(R + .2, .06, 2.1, 3.6, .22), arc(R + .2, .06, 4.4, 4.9, .38), arc(R + .32, .008, 0, 6.283, .2));
    const t = []; for (let i = 0; i < 180; i++) { const a = i / 180 * 6.283, l = i % 15 ? .06 : .15; t.push(...at(R + .02, a), ...at(R + .02 + l, a)); }
    const tg = new BufferGeometry(); tg.setAttribute('position', new BufferAttribute(new Float32Array(t), 3)); dial.add(new LineSegments(tg, new LineBasicMaterial(glow(.5))));
    grown = still ? 1 : 0; growFrom = 0; layout(); select(chosen);
  }
  function select(id) { chosen = id; if (still) { rings.forEach(settle); draw(); } }
  const settle = r => { r.u.focus.value = r.id === chosen ? 1 : 0; r.lift = r.id === chosen ? 1 : 0; r.group.position.y = r.lift * .12; };

  let W = 1, H = 1;
  function layout() {
    W = canvas.clientWidth; H = canvas.clientHeight; if (!W || !H) return;
    const dpr = Math.min(devicePixelRatio, 2) * (W * H > 2.2e6 ? .75 : 1), c = canvas.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    gl.setPixelRatio(dpr); gl.setSize(W, H, false); composer.setPixelRatio(dpr); composer.setSize(W, H); size.value = dpr * Math.max(1, a.width / 520);
    const ppu = Math.min(a.width / (R * 2 + .9), a.height / (R * 1.13 + 2.7));
    camera.aspect = W / H; camera.fov = 2 * Math.atan(H / (2 * DIST * ppu)) * 180 / Math.PI;
    camera.setViewOffset(W, H, W / 2 - (a.left - c.left + a.width / 2), H / 2 - (a.top - c.top + a.height * .53), W, H);
    camera.updateProjectionMatrix(); draw();
  }
  const v = new Vector3();
  const screen = (x, y, z, local) => { v.set(x, y, z); if (local) deck.localToWorld(v); v.project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
  function places() {
    deck.updateMatrixWorld();
    const p = a => { const q = at(R + .3, a); return screen(q.x, 0, q.z, true); };
    return { core: screen(0, .55, 0), first: p(GAP / 2 - .02), last: p(-GAP / 2 + .02), sites: rings.map(r => ({ id: r.id, at: screen(0, r.group.position.y, r.r, true) })) };
  }

  // Which blade is under the pointer: walk down the ray and test each height.
  const ray = new Raycaster(), ndc = new Vector2();
  function find(e) {
    const b = canvas.getBoundingClientRect(); ndc.set((e.clientX - b.left) / W * 2 - 1, 1 - (e.clientY - b.top) / H * 2); ray.setFromCamera(ndc, camera);
    const { origin: o, direction: d } = ray.ray;
    for (let y = PEAK + .3; y >= 0; y -= .04) {
      v.copy(d).multiplyScalar((y - o.y) / d.y).add(o); deck.worldToLocal(v);
      const r = Math.hypot(v.x, v.z), k = rings.find(k => Math.abs(k.r - r) < .24); if (!k) continue;
      const a = (Math.atan2(-v.x, v.z) + Math.PI * 2) % (Math.PI * 2), i = Math.floor((a - GAP / 2) / SPAN * days);
      if (i >= 0 && i < days && (k.hasData ? y <= Math.max(k.h[i], .06) + .04 : y < .05)) return { ring: k, i };
    }
    return null;
  }

  let yaw = 0, spin = 0, drag = null, px = 0, py = 0, moved = 0;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, yaw }; moved = 0; spin = 0; });
  addEventListener('pointerup', e => { if (!drag) return; drag = null; if (moved < 6 && e.target === canvas) { const f = find(e); if (f) onPick(f.ring.id); } });
  addEventListener('pointercancel', () => { drag = null; });
  addEventListener('pointermove', e => {
    px = e.clientX / innerWidth - .5; py = e.clientY / innerHeight - .5;
    if (drag) { const n = drag.yaw + (e.clientX - drag.x) * .006; spin = n - yaw; yaw = n; moved = Math.max(moved, Math.abs(e.clientX - drag.x)); if (still) { pose(0); draw(); } }
    const f = e.target === canvas && moved < 6 | !drag ? find(e) : null;
    if (f?.ring !== hover?.ring || f?.i !== hover?.i) { rings.forEach(r => { r.u.hot.value = r === f?.ring ? f.i : -1; }); hover = f; canvas.style.cursor = f ? 'pointer' : 'grab'; if (still) draw(); }
    onHover(f && { id: f.ring.id, i: f.i }, e);
  });

  function pose(t) {
    deck.rotation.y = yaw + (still ? 0 : Math.sin(t * .22) * .13 + px * .16);
    deck.rotation.x = still ? 0 : py * .07;
  }
  let last = 0, clock = 0, seen = true, speaking = false, kick = 0, id = 0;
  function draw() {
    rings.forEach(r => { r.u.grow.value = grown; });
    composer.render(); onFrame(places());
  }
  function tick(now) {
    id = requestAnimationFrame(tick); const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    if (!seen || document.hidden) return;
    clock += dt; time.value = clock; const ease = 1 - Math.exp(-dt * 5);
    boot.value = Math.min(1, boot.value + (1.0001 - boot.value) * (1 - Math.exp(-dt * 2.2)));
    growFrom += dt; grown = Math.min(1, Math.max(0, growFrom - .25) / 1.7);
    kick *= Math.exp(-dt * 7); voice.value += ((speaking ? .22 + .14 * Math.sin(clock * 9) + kick : 0) - voice.value) * (1 - Math.exp(-dt * 12));
    if (!drag) { yaw += spin; spin *= Math.exp(-dt * 3); if (Math.abs(spin) < 2e-4) yaw *= Math.exp(-dt * .25); }
    rings.forEach(r => { const f = r.id === chosen ? 1 : 0; r.u.focus.value += (f - r.u.focus.value) * ease; r.lift += (f - r.lift) * ease; r.group.position.y = r.lift * .12; });
    core.rotation.y = clock * .16; cage.rotation.x = clock * .1; gyros.forEach((g, i) => { g.rotation.y = clock * (.35 - i * .27); g.rotation.x += dt * (.12 - i * .07); });
    pose(clock); draw();
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(canvas);
  new ResizeObserver(layout).observe(canvas); new ResizeObserver(layout).observe(anchor);
  canvas.addEventListener('webglcontextlost', () => { cancelAnimationFrame(id); document.body.dataset.scene = 'off'; });
  if (!still) id = requestAnimationFrame(tick);
  return { setData, select, speak: on => { speaking = on; }, beat: () => { kick = .4; }, reset: () => { yaw = 0; spin = 0; } };
}
