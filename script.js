import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';

/* ---------- Content. rotY: turn a model 180° (Math.PI) if one ever faces backwards. ---------- */
const CARS = {
  Ferrari:     {n:'LaFerrari', y:2013, t:'Hybrid fire from Maranello.',      s:'6.3 L V12 + electric · about 963 hp · over 350 km/h', file:['models/laferrari-part1.bin','models/laferrari-part2.bin'], bytes:26992068, rotY:0},
  Lamborghini: {n:'Veneno',    y:2013, t:'A road car shaped like a jet.',    s:'6.5 L V12 · about 740 hp · about 355 km/h',            file:'models/veneno.glb', bytes:14318604, rotY:0},
  McLaren:     {n:'P1',        y:2013, t:'Hybrid power, track-bred.',        s:'3.8 L twin-turbo V8 + electric · about 903 hp · about 350 km/h', file:'models/p1.glb', bytes:12189328, rotY:0}
};
const LEN = 4.6;                      // every car is scaled to this length (scene units)
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = id => document.getElementById(id);
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const smooth = t => t*t*(3-2*t);

/* ---------- Renderer, scene, post-processing ---------- */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060606);
scene.fog = new THREE.FogExp2(0x060606, 0.045);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 1.1);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------- Showroom: floor, neon tubes, lights ---------- */
const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64),
  new THREE.MeshStandardMaterial({color:0x0d0d0d, roughness:0.45, metalness:0.5}));
floor.rotation.x = -Math.PI/2; floor.receiveShadow = true; scene.add(floor);

const tubeMat = new THREE.MeshBasicMaterial({color:new THREE.Color(3,3,3), toneMapped:false, fog:false});
const tubes = [[7.5,-3,9,-0.2],[6,-1,10,0.1],[6.5,2.5,6,1.0],[8.5,3.5,5,-0.55]].map(([y,z,len,a]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, len), tubeMat);
  m.position.set(-10, y, z); m.rotation.x = a; scene.add(m); return m;
});
const spot = new THREE.SpotLight(0xffffff, 170, 40, 0.5, 0.7, 1.6);
spot.position.set(-6, 9, -5); spot.target.position.set(0, 0, 0);
spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0004;
scene.add(spot, spot.target);
const amber = new THREE.PointLight(0xc28a4a, 20, 22, 1.6); amber.position.set(2, 0.4, 7); scene.add(amber);
const rim = new THREE.DirectionalLight(0xffffff, 0.5); rim.position.set(-5, 4, -6); scene.add(rim);
const headlights = [-0.6, 0.6].map(x => {
  const l = new THREE.SpotLight(0xfff1d0, 0, 18, 0.5, 0.6, 1.5);
  l.position.set(x, 0.55, LEN/2 - 0.3); l.target.position.set(x, 0, 9); scene.add(l, l.target); return l;
});

/* ---------- State ---------- */
const loader = new GLTFLoader();
const cache = {};                     // brand -> {car, hm}
let brand = 'Ferrari', cur = null, cloth = null, phase = 'loading', t0 = 0, flicker = 0, token = 0;
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, {enabled:false, enableDamping:true, enablePan:false, enableZoom:false, minPolarAngle:0.85, maxPolarAngle:Math.PI/2 - 0.03});
const target = new THREE.Vector3(0, 0.72, 0);
let aspectK = 1;
const camStart = new THREE.Vector3();
const poseA = new THREE.Vector3(7.2, 1.7, 5.2), poseB = new THREE.Vector3(8.8, 1.15, 1.2);

/* ---------- Loading and normalising a model ---------- */
async function fetchBytes(url, onBytes) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' returned ' + r.status);
  const rd = r.body.getReader(), chunks = []; let n = 0;
  for (;;) { const {done, value} = await rd.read(); if (done) break; chunks.push(value); n += value.length; onBytes(value.length); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
async function loadCar(name) {                    // a model may be one file or several parts that join into one .glb
  if (cache[name]) return cache[name];
  const cfg = CARS[name], parts = [].concat(cfg.file); let got = 0;
  const bufs = [];
  for (const u of parts) bufs.push(await fetchBytes(u, k => { got += k; if (name === brand) $('cta').textContent = 'Loading ' + Math.min(99, Math.round(got / cfg.bytes * 100)) + '%'; }));
  const all = new Uint8Array(bufs.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of bufs) { all.set(b, o); o += b.length; }
  const gltf = await new Promise((res, rej) => loader.parse(all.buffer, '', res, rej));
  const root = gltf.scene;
  root.rotation.y = cfg.rotY;
  root.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  root.scale.setScalar(LEN / Math.max(size.x, size.z));
  root.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  root.position.set(-c.x, -box.min.y, -c.z);
  const car = new THREE.Group(); car.add(root);
  car.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  car.updateMatrixWorld(true);
  return (cache[name] = {car, hm:null});
}

/* ---------- Dust sheet: height map of the car from above, then a draped cloth ---------- */
function heightMap(car) {
  const box = new THREE.Box3().setFromObject(car), N = 128;
  const W = box.max.x - box.min.x, D = box.max.z - box.min.z, top = box.max.y + 1, far = box.max.y + 2;
  const cam = new THREE.OrthographicCamera(-W/2, W/2, D/2, -D/2, 0.01, far);
  cam.position.set((box.min.x + box.max.x)/2, top, (box.min.z + box.max.z)/2);
  cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z);
  const rt = new THREE.WebGLRenderTarget(N, N, {type:THREE.UnsignedByteType});
  const hidden = [floor, ...tubes].map(o => [o, o.visible]);
  hidden.forEach(([o]) => o.visible = false);
  const bg = scene.background, fog = scene.fog;
  scene.background = null; scene.fog = null;
  scene.overrideMaterial = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking, toneMapped:false});
  renderer.setClearColor(0xffffff, 1);
  renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
  renderer.setRenderTarget(null);
  const px = new Uint8Array(N*N*4); renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
  scene.overrideMaterial = null; scene.background = bg; scene.fog = fog;
  hidden.forEach(([o, v]) => o.visible = v); rt.dispose();
  let h = new Float32Array(N*N);
  for (let i = 0; i < N*N; i++) {
    const d = (px[i*4+3]/255 + px[i*4+2]/65280 + px[i*4+1]/16711680 + px[i*4]/4278190080) * 255/256;  // RGBA depth: alpha is the most significant byte
    h[i] = clamp(top - (0.01 + d*(far - 0.01)), 0, 99);
  }
  const filt = (src, r, useMax) => {              // separable max/box filter
    const a = new Float32Array(N*N), b = new Float32Array(N*N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = useMax ? 0 : 0, n = 0;
      for (let k = -r; k <= r; k++) { const s = src[y*N + clamp(x+k, 0, N-1)]; v = useMax ? Math.max(v, s) : v + s; n++; } a[y*N+x] = useMax ? v : v/n; }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0, n = 0;
      for (let k = -r; k <= r; k++) { const s = a[clamp(y+k, 0, N-1)*N + x]; v = useMax ? Math.max(v, s) : v + s; n++; } b[y*N+x] = useMax ? v : v/n; }
    return b;
  };
  h = filt(h, 7, true); h = filt(h, 6, false); h = filt(h, 6, false);
  return {h, N, box, W, D};
}
function buildCloth(entry) {
  const hm = entry.hm || (entry.hm = heightMap(entry.car));
  const {h, N, box, W, D} = hm, pad = 1.0, S = 110;
  const geo = new THREE.PlaneGeometry(W + pad*2, D + pad*2, S, S); geo.rotateX(-Math.PI/2);
  const cx = (box.min.x + box.max.x)/2, cz = (box.min.z + box.max.z)/2, p = geo.attributes.position;
  const at = (x, z) => {                          // bilinear sample with soft falloff outside the footprint
    const u = clamp((x - box.min.x)/W*N - 0.5, 0, N-1.001), v = clamp((box.max.z - z)/D*N - 0.5, 0, N-1.001);
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const val = (h[j*N+i]*(1-fu) + h[j*N+i+1]*fu)*(1-fv) + (h[(j+1)*N+i]*(1-fu) + h[(j+1)*N+i+1]*fu)*fv;
    const out = Math.hypot(Math.max(0, Math.abs(x-cx) - W/2), Math.max(0, Math.abs(z-cz) - D/2));
    return val * (1 - smooth(clamp(out/pad, 0, 1)));
  };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + cx, z = p.getZ(i) + cz, hh = at(x, z);
    const fold = hh > 0.05 ? 0.025*Math.sin(x*8 + z*3)*Math.sin(z*6 - x*2) : 0;
    p.setXYZ(i, x, Math.max(0.012, hh + 0.025 + fold), z);
  }
  const mat = new THREE.MeshStandardMaterial({color:0x9d988e, roughness:0.97, side:THREE.DoubleSide, transparent:true});
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
  m.userData.base = p.array.slice(); m.userData.zr = [box.min.z - pad, box.max.z + pad];
  m.geometry.computeVertexNormals();
  return m;
}
function peel(m, prog) {                          // pull the sheet off, front first, toward the rear
  const p = m.geometry.attributes.position, b = m.userData.base, [z0, z1] = m.userData.zr;
  for (let i = 0; i < p.count; i++) {
    const x = b[i*3], y = b[i*3+1], z = b[i*3+2], zn = (z - z0)/(z1 - z0);
    const t = clamp((prog - (1 - zn)*0.45)/0.55, 0, 1), e = smooth(t);
    p.setXYZ(i, x + e*1.6, y + Math.sin(e*Math.PI)*(1.2 + y*1.5) + e*2.2, z - e*8);
  }
  p.needsUpdate = true; m.geometry.computeVertexNormals();
  m.material.opacity = 1 - smooth(clamp((prog - 0.8)/0.2, 0, 1));
}

/* ---------- Showing a car, unveiling it ---------- */
function setText(kick, title, cls, tag, spec) {
  $('kick').textContent = kick; $('title').textContent = title; $('title').className = cls;
  $('tag').textContent = tag; $('spec').textContent = spec;
}
async function show(name, auto) {
  const my = ++token; brand = name; phase = 'loading';
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-pressed', b.textContent === name));
  $('stage').classList.remove('on'); $('hint').style.opacity = 1;
  setText('Rediscover', 'the Classics', 'cls', 'Three cars. One unveiling each.', 'Pick a marque at the top right.');
  $('year').textContent = CARS[name].y;
  const cta = $('cta'); cta.disabled = true; cta.textContent = cache[name] ? 'Pull off the cover' : 'Loading 0%';
  canvas.classList.add('swap'); await new Promise(r => setTimeout(r, 380));
  let entry; try { entry = await loadCar(name); } catch (e) { cta.textContent = 'Could not load ' + name + ': ' + String(e && e.message || e).slice(0, 80); console.error(e); return; }
  if (my !== token) return;
  if (cur) scene.remove(cur); if (cloth) { scene.remove(cloth); cloth.geometry.dispose(); }
  cur = entry.car; scene.add(cur); headlights.forEach(l => l.intensity = 0);
  cloth = buildCloth(entry); scene.add(cloth);
  controls.enabled = false; phase = 'covered'; t0 = performance.now();
  cta.disabled = false; cta.textContent = 'Pull off the cover'; canvas.classList.remove('swap');
  if (auto) setTimeout(() => { if (my === token) unveil(); }, 900);
  Object.keys(CARS).filter(n => !cache[n]).forEach(n => setTimeout(() => loadCar(n).catch(() => {}), 4000)); // warm the cache
}
function unveil() {
  if (phase !== 'covered') return;
  const c = CARS[brand]; camStart.copy(camera.position); phase = 'peeling'; t0 = performance.now(); flicker = REDUCED ? 0 : 0.9;
  $('stage').classList.add('on'); $('hint').style.opacity = 0;
  setText(brand, c.n, '', c.t, c.s);
}

/* ---------- Loop ---------- */
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
  camera.aspect = w/h; aspectK = camera.aspect < 1.1 ? 1.55 : 1; camera.updateProjectionMatrix();
}
const stage = $('stage'); addEventListener('resize', resize); resize();
const pos = new THREE.Vector3(); const tmp = new THREE.Vector3(); camera.position.copy(poseA);
renderer.setAnimationLoop(now => {
  const el = (now - t0)/1000;
  if (phase === 'covered' || phase === 'loading') {                       // idle: slow drift around the covered car
    pos.copy(poseA).multiplyScalar(aspectK); pos.x += Math.sin(el*0.4)*0.35; pos.z += Math.cos(el*0.3)*0.25;
    camera.position.lerp(pos, 0.08); camera.lookAt(target);
  } else if (phase === 'peeling') {
    const dur = REDUCED ? 0.01 : 2.4, prog = clamp(el/dur, 0, 1);
    peel(cloth, prog);
    const k = prog < 0.5 ? 4*prog**3 : 1 - Math.pow(-2*prog + 2, 3)/2;   // ease in-out cubic
    tmp.copy(poseB).multiplyScalar(aspectK); pos.copy(camStart).lerp(tmp, k); camera.position.copy(pos); camera.lookAt(target);
    headlights.forEach(l => l.intensity = 40*clamp((prog - 0.5)*2, 0, 1));
    if (prog >= 1) { scene.remove(cloth); phase = 'done'; controls.target.copy(target); controls.enabled = true; controls.update(); }
  } else controls.update();
  if (flicker > 0) { flicker -= 0.016; const on = Math.floor(flicker*14) % 3 !== 0 || flicker < 0.15; tubeMat.color.setScalar(on ? 3 : 0.2); } else tubeMat.color.setScalar(3);
  composer.render();
});

/* ---------- UI ---------- */
$('nav').innerHTML = Object.keys(CARS).map(b => `<button aria-pressed="${b === brand}">${b}</button>`).join('');
$('nav').onclick = e => { if (e.target.tagName === 'BUTTON' && e.target.textContent !== brand) show(e.target.textContent, true); };
$('cta').onclick = unveil;
canvas.addEventListener('click', unveil);
addEventListener('keydown', e => { if (e.key === 'Enter' && document.activeElement === document.body) unveil(); });
show('Ferrari', false);
