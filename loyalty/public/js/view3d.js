import { WebGLRenderer, Scene, PMREMGenerator, DirectionalLight, PerspectiveCamera, Box3, Vector3, MathUtils, NeutralToneMapping, SRGBColorSpace,
  OrbitControls, GLTFLoader, DRACOLoader, RoomEnvironment } from './vendor/three3d.js';

const $ = (s) => document.querySelector(s);
const id = new URLSearchParams(location.search).get('id') || '';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

$('#back').onclick = () => { if (history.length > 1) history.back(); else location.href = '/me'; };

const canvas = $('#c');
let renderer;
try {
  renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch {
  fail('This phone cannot show 3D. The photos on the product page show it from every side.');
}
const scene = new Scene();
const camera = new PerspectiveCamera(30, 1, 0.001, 50);
let controls, key, model = null, leds = [], lit = false, radius = 0.1;

const draco = new DRACOLoader().setDecoderPath('/js/vendor/draco/');
draco.setDecoderConfig({ type: 'wasm' });
const loader = new GLTFLoader().setDRACOLoader(draco);

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = SRGBColorSpace;
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.9;
  key = new DirectionalLight(0xffffff, 1.4); key.position.set(-1, 1.2, 1.6); scene.add(key);
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.autoRotate = !still; controls.autoRotateSpeed = 1.2;
  controls.addEventListener('start', () => { $('#hint').classList.add('gone'); });
  setSpin(!still);
  addEventListener('resize', resize);
  resize();
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
  start();
}

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
  if (model) frame();
}

function frame(view = 'three') {
  const half = Math.tan(MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect);
  const d = (radius / half) * 1.08;
  const dir = { front: [0, 0.02, 1], three: [-0.55, 0.3, 1] }[view];
  const v = new Vector3(...dir).normalize().multiplyScalar(d);
  controls.target.set(0, 0, 0); camera.position.copy(v);
  camera.near = d / 100; camera.far = d * 20; camera.updateProjectionMatrix(); controls.update();
}

function setLight(on) {
  lit = on;
  const b = $('#light'); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); b.querySelector('span').textContent = on ? 'Switch off' : 'Switch on';
  for (const m of leds) m.emissiveIntensity = on ? m.userData.full * 2.6 : 0; // tone mapping flattens a 1:1 glow
  scene.environmentIntensity = on ? 0.55 : 0.9; if (key) key.intensity = on ? 0.7 : 1.4;
  document.body.classList.toggle('v3-lit', on);
}
function setSpin(on) {
  if (controls) controls.autoRotate = on;
  const b = $('#spin'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.querySelector('span').textContent = on ? 'Turning' : 'Turn';
}

async function show(m) {
  $('#busy').hidden = false;
  for (const b of document.querySelectorAll('#models button')) b.classList.toggle('on', b.dataset.m === m.id);
  try {
    const gltf = await loader.loadAsync(m.src);
    if (model) { scene.remove(model); model.traverse((o) => o.geometry?.dispose?.()); }
    model = gltf.scene; leds = [];
    const box = new Box3().setFromObject(model), c = box.getCenter(new Vector3());
    model.position.sub(c); radius = box.getSize(new Vector3()).length() / 2;
    model.traverse((o) => {
      if (!o.isMesh) return;
      for (const mat of [].concat(o.material)) {
        if (mat?.name?.startsWith('LED ')) { if (!mat.userData.full) mat.userData.full = mat.emissiveIntensity || 1; if (!leds.includes(mat)) leds.push(mat); }
      }
    });
    scene.add(model); setLight(lit && leds.length > 0); frame('three');
    $('#light').hidden = !leds.length;
    $('#busy').hidden = true;
  } catch {
    fail('The 3D model did not load. Check the internet and open it again.');
  }
}

async function start() {
  try {
    const r = await fetch(`/api/product/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
    const j = await r.json();
    if (!r.ok || !j.product) throw new Error(j.error || 'Not found');
    const p = j.product;
    $('#name').textContent = p.name; document.title = `${p.name} in 3D · %FIRM%`;
    $('#sub').textContent = [p.code ? `Code ${p.code}` : '', p.series].filter(Boolean).join(' · ');
    const models = p.models || [];
    if (!models.length) return fail('There is no 3D model of this product yet. The photos show it from every side.');
    if (models.length > 1) {
      const box = $('#models'); box.hidden = false;
      box.innerHTML = models.map((m, i) => `<button type="button" data-m="${m.id}"${i ? '' : ' class="on"'}></button>`).join('');
      box.querySelectorAll('button').forEach((b, i) => { b.textContent = models[i].name || `Model ${i + 1}`; b.onclick = () => show(models[i]); });
    }
    await show(models[0]);
  } catch {
    fail('This product could not be opened. Go back and try again.');
  }
}

function fail(text) {
  const b = $('#busy'); b.hidden = false; b.classList.add('v3-fail');
  b.innerHTML = '<span></span>'; b.querySelector('span').textContent = text;
}

$('#light').onclick = () => setLight(!lit);
$('#spin').onclick = () => setSpin(!controls?.autoRotate);
$('#front').onclick = () => { setSpin(false); if (model) frame('front'); };
