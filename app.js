import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://oaypbtsibijtakcmevqv.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_6LYfD1GhWHN44w0OVgKN-g_Em0yY3Gc';
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => (v ? new Intl.NumberFormat('fr-FR').format(v) + ' €' : 'Prix sur demande');

setText('year', String(new Date().getFullYear()));

let user = null;
let properties = [];
let currentProp = null;
let currentSceneIdx = 0;
let tool = 'pan';
let visitorMode = false;
let selectedHsId = null;
let draggingHsId = null;

// Three.js (r128 global)
const THREE = window.THREE;
let renderer, scene3d, camera, sphere, currentTexture = null, raf = null;
let lon = 0, lat = 0, isDown = false, moved = false, px = 0, py = 0;

function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

function icons() {
  if (window.lucide) window.lucide.createIcons();
}

function normalizeAngle(deg) {
  let a = ((Number(deg) || 0) % 360 + 360) % 360;
  if (a > 180) a -= 360;
  return Math.round(a);
}

function normalizeScenes(raw) {
  return (Array.isArray(raw) ? raw : []).map((s, i) => ({
    id: s.id || crypto.randomUUID(),
    name: s.name || `Pièce ${i + 1}`,
    url: s.url,
    isStart: Boolean(s.isStart || i === 0),
    hotspots: (Array.isArray(s.hotspots) ? s.hotspots : []).map((h) => ({
      ...h,
      arrowYaw: normalizeAngle(h.arrowYaw ?? 0)
    }))
  }));
}

async function loadProperties() {
  const { data, error } = await sb.from('properties').select('*').order('created_at', { ascending: false });
  if (error) return toast(error.message);
  properties = (data || []).map((p) => ({ ...p, scenes: normalizeScenes(p.scenes) }));
  renderDashboard();
}

function renderDashboard() {
  const visible = user ? properties : properties.filter((p) => p.published);
  setText('prop-count', `${visible.length} bien${visible.length > 1 ? 's' : ''}`);
  $('properties-grid').innerHTML = visible.length
    ? visible.map((p) => `
      <article class="bg-white border border-[#d8e6ec] rounded-2xl overflow-hidden shadow-sm flex flex-col">
        <div class="h-44 bg-[#e6eff3] relative overflow-hidden">
          ${p.cover_url ? `<img src="${esc(p.cover_url)}" class="w-full h-full object-cover" alt="" />` : ''}
          <span class="absolute top-3 left-3 bg-white/95 text-[10px] font-bold px-2.5 py-1 rounded-lg">${p.scenes.length} pièce(s)</span>
          ${user ? `<span class="absolute top-3 right-3 text-[10px] font-bold px-2.5 py-1 rounded-lg ${p.published ? 'bg-emerald-600 text-white' : 'bg-[#0d2a38] text-white'}">${p.published ? 'Publié' : 'Brouillon'}</span>` : ''}
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between gap-4">
          <div>
            <h3 class="font-bold text-base">${esc(p.title)}</h3>
            <p class="text-xs text-[#4a6a78]">${esc(p.city)} · ${p.area ? p.area + ' m²' : ''}</p>
            <p class="text-sm font-bold text-brand mt-2">${money(p.price)}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button data-open="${p.id}" data-visitor="${user ? '0' : '1'}" class="flex-1 py-2 px-3 rounded-xl bg-[#0d2a38] text-white text-xs font-semibold">${user ? 'Ouvrir Studio' : 'Visiter 360°'}</button>
            ${user ? `
              <button data-pub="${p.id}" class="py-2 px-3 rounded-xl border border-[#d8e6ec] text-xs font-semibold">${p.published ? 'Dépublier' : 'Publier'}</button>
              <button data-del="${p.id}" class="py-2 px-3 rounded-xl border border-red-200 text-red-600 text-xs font-semibold">Suppr.</button>
            ` : ''}
          </div>
        </div>
      </article>
    `).join('')
    : '<div class="col-span-full bg-white border border-[#d8e6ec] rounded-2xl p-10 text-center text-sm text-[#4a6a78]">Aucune visite disponible.</div>';

  document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openStudio(b.dataset.open, b.dataset.visitor === '1')));
  document.querySelectorAll('[data-pub]').forEach((b) => (b.onclick = async () => {
    const p = properties.find((x) => x.id === b.dataset.pub);
    const { error } = await sb.from('properties').update({ published: !p.published }).eq('id', p.id);
    if (error) return toast(error.message);
    toast(p.published ? 'Dépublié.' : 'Publié.');
    loadProperties();
  }));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Supprimer ce bien ?')) return;
    const { error } = await sb.from('properties').delete().eq('id', b.dataset.del);
    if (error) return toast(error.message);
    toast('Bien supprimé.');
    loadProperties();
  }));
  icons();
}

function initViewer() {
  const host = $('viewer-canvas-container');
  if (renderer) { cancelAnimationFrame(raf); renderer.dispose(); }
  host.innerHTML = '';

  scene3d = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(65, host.clientWidth / host.clientHeight, 0.1, 1200);
  camera.position.set(0, 0, 0.1);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  host.appendChild(renderer.domElement);

  const geo = new THREE.SphereGeometry(500, 64, 48);
  geo.scale(-1, 1, 1);
  sphere = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  scene3d.add(sphere);

  const el = renderer.domElement;
  el.onpointerdown = (e) => { isDown = true; moved = false; px = e.clientX; py = e.clientY; el.setPointerCapture(e.pointerId); };
  el.onpointermove = (e) => {
    if (draggingHsId && !visitorMode && user) {
      const yp = raycast(e);
      if (yp) {
        const hs = currentProp.scenes[currentSceneIdx].hotspots.find((h) => h.id === draggingHsId);
        if (hs) { hs.yaw = yp.yaw; hs.pitch = yp.pitch; }
      }
      return;
    }
    if (!isDown) return;
    const dx = e.clientX - px, dy = e.clientY - py;
    if (Math.hypot(dx, dy) > 4) moved = true;
    lon -= dx * 0.18;
    lat = Math.max(-85, Math.min(85, lat + dy * 0.18));
    px = e.clientX; py = e.clientY;
  };
  el.onpointerup = (e) => {
    if (draggingHsId) { draggingHsId = null; isDown = false; return; }
    if (!isDown) return;
    isDown = false;
    if (!moved && !visitorMode && user && (tool === 'nav' || tool === 'info')) {
      const yp = raycast(e);
      if (!yp) return;
      createHotspotAt(yp, tool);
      setTool('pan');
    }
  };
  el.onwheel = (e) => {
    camera.fov = Math.max(35, Math.min(100, camera.fov + e.deltaY * 0.03));
    camera.updateProjectionMatrix();
  };

  window.onresize = () => {
    if (!renderer) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
  };

  const loop = () => {
    raf = requestAnimationFrame(loop);
    const phi = THREE.MathUtils.degToRad(90 - lat);
    const theta = THREE.MathUtils.degToRad(lon);
    camera.lookAt(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
    renderer.render(scene3d, camera);
    renderHotspots();
  };
  loop();
}

function raycast(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(sphere)[0];
  if (!hit) return null;
  const v = hit.point.clone().normalize();
  return {
    pitch: 90 - THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(v.y, -1, 1))),
    yaw: THREE.MathUtils.radToDeg(Math.atan2(v.z, v.x))
  };
}

function yawPitchToVec(yaw, pitch) {
  const phi = THREE.MathUtils.degToRad(90 - pitch);
  const theta = THREE.MathUtils.degToRad(yaw);
  return new THREE.Vector3(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
}

function loadScene(idx) {
  currentSceneIdx = Math.max(0, Math.min(idx, currentProp.scenes.length - 1));
  const sc = currentProp.scenes[currentSceneIdx];
  if (!sc) return;
  setText('studio-scene-label', sc.name);
  selectedHsId = null;
  syncInspector();
  new THREE.TextureLoader().load(sc.url, (tex) => {
    if (currentTexture) currentTexture.dispose();
    currentTexture = tex;
    sphere.material.map = tex;
    sphere.material.needsUpdate = true;
  });
  renderScenesSidebar();
  renderHotspotsList();
  renderVisitorThumbs();
}

function renderHotspots() {
  const layer = $('hotspots-layer');
  const sc = currentProp?.scenes?.[currentSceneIdx];
  if (!layer || !renderer || !camera || !sc) return;
  const w = layer.clientWidth, h = layer.clientHeight;
  layer.innerHTML = '';

  (sc.hotspots || []).forEach((hs) => {
    const p = yawPitchToVec(hs.yaw, hs.pitch).project(camera);
    if (p.z > 1) return;
    const x = (p.x * 0.5 + 0.5) * w;
    const y = (-p.y * 0.5 + 0.5) * h;
    const angle = normalizeAngle(hs.arrowYaw ?? 0);
    const glyph = hs.type === 'nav'
      ? `<span style="display:inline-block;transform:rotate(${angle}deg);line-height:1;">↑</span>`
      : 'i';

    const pin = document.createElement('div');
    pin.className = `hs-pin ${hs.type} ${hs.id === selectedHsId ? 'selected' : ''}`;
    pin.style.left = `${x}px`;
    pin.style.top = `${y}px`;
    pin.innerHTML = `
      <div class="hs-circle">${glyph}</div>
      <div class="hs-label">${esc(hs.label || (hs.type === 'nav' ? 'Pièce' : 'Info'))}</div>
    `;

    pin.onpointerdown = (e) => {
      e.stopPropagation();
      if (visitorMode || !user) return;
      selectedHsId = hs.id;
      syncInspector();
      renderHotspotsList();
      draggingHsId = hs.id;
    };

    pin.onclick = (e) => {
      e.stopPropagation();
      if (!visitorMode && user) return;
      if (hs.type === 'nav' && hs.targetSceneId) {
        const idx = currentProp.scenes.findIndex((s) => s.id === hs.targetSceneId);
        if (idx >= 0) loadScene(idx);
      } else if (hs.type === 'info') {
        setText('info-title', hs.label || 'Information');
        setText('info-desc', hs.description || '');
        $('modal-info').classList.remove('hidden');
      }
    };
    layer.appendChild(pin);
  });
}

function createHotspotAt(yp, type) {
  const sc = currentProp.scenes[currentSceneIdx];
  const next = currentProp.scenes[(currentSceneIdx + 1) % currentProp.scenes.length];
  const hs = {
    id: crypto.randomUUID(),
    type,
    yaw: yp.yaw,
    pitch: yp.pitch,
    arrowYaw: 0,
    label: type === 'nav' ? `Vers ${next?.name || 'Pièce'}` : 'Point info',
    targetSceneId: next?.id || '',
    description: ''
  };
  sc.hotspots.push(hs);
  selectedHsId = hs.id;
  syncInspector();
  renderHotspotsList();
  renderScenesSidebar();
}

function syncArrowUi(angle) {
  const norm = normalizeAngle(angle);
  $('insp-arrow').value = String(norm);
  setText('insp-arrow-val', `${norm}°`);
  document.querySelectorAll('.arrow-axis-btn').forEach((btn) => {
    const active = Number(btn.dataset.arrowAxis) === norm;
    btn.classList.toggle('bg-[#0d2a38]', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white', !active);
  });
}

function syncInspector() {
  const sc = currentProp?.scenes?.[currentSceneIdx];
  const hs = sc?.hotspots?.find((h) => h.id === selectedHsId);
  if (!hs || visitorMode || !user) { $('inspector').classList.add('hidden'); return; }
  $('inspector').classList.remove('hidden');
  const isNav = hs.type === 'nav';
  $('insp-type').value = hs.type;
  $('insp-label').value = hs.label || '';
  $('insp-desc').value = hs.description || '';
  $('insp-nav-wrap').classList.toggle('hidden', !isNav);
  $('insp-arrow-wrap').classList.toggle('hidden', !isNav);
  $('insp-desc-wrap').classList.toggle('hidden', isNav);
  const sel = $('insp-target');
  sel.innerHTML = currentProp.scenes.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  sel.value = hs.targetSceneId || '';
  syncArrowUi(hs.arrowYaw ?? 0);
}

function renderHotspotsList() {
  const sc = currentProp?.scenes?.[currentSceneIdx];
  const list = sc?.hotspots || [];
  setText('hotspot-count', String(list.length));
  $('hotspots-list').innerHTML = list.map((hs) => `
    <div data-hs="${hs.id}" class="px-3 py-2 rounded-xl border text-xs flex items-center justify-between cursor-pointer ${hs.id === selectedHsId ? 'bg-[#e6f1f5] border-[#5da2b5] font-semibold' : 'bg-[#f4f8fa] border-[#d8e6ec]'}">
      <span class="truncate">${hs.type === 'nav' ? '↗ ' : 'ⓘ '}${esc(hs.label || 'Hotspot')}</span>
      <button data-hsdel="${hs.id}" class="text-[#4a6a78] hover:text-red-600 ml-2">×</button>
    </div>
  `).join('');
  document.querySelectorAll('[data-hs]').forEach((el) => (el.onclick = () => { selectedHsId = el.dataset.hs; syncInspector(); renderHotspotsList(); }));
  document.querySelectorAll('[data-hsdel]').forEach((btn) => (btn.onclick = (e) => {
    e.stopPropagation();
    sc.hotspots = sc.hotspots.filter((h) => h.id !== btn.dataset.hsdel);
    if (selectedHsId === btn.dataset.hsdel) selectedHsId = null;
    syncInspector(); renderHotspotsList(); renderScenesSidebar();
  }));
}

function renderScenesSidebar() {
  setText('scene-count', String(currentProp.scenes.length));
  $('scenes-list').innerHTML = currentProp.scenes.map((s, i) => `
    <div data-sc="${i}" class="p-2 rounded-xl border cursor-pointer flex items-center gap-2.5 ${i === currentSceneIdx ? 'bg-[#e6f1f5] border-[#5da2b5]' : 'bg-white border-[#d8e6ec]'}">
      <img src="${esc(s.url)}" class="w-12 h-10 rounded-lg object-cover shrink-0 bg-[#0d2a38]" alt="" />
      <div class="min-w-0 flex-1">
        <div class="text-xs font-bold truncate">${esc(s.name)}</div>
        <div class="text-[10px] text-[#4a6a78]">${s.hotspots.length} hotspot(s)${s.isStart ? ' · Départ' : ''}</div>
      </div>
      ${user ? `
        <button data-star="${i}" title="Départ" class="text-xs ${s.isStart ? 'text-brand' : 'text-[#94a3b8]'}">★</button>
        <button data-ren="${i}" title="Renommer" class="text-xs text-[#4a6a78]">✎</button>
        <button data-scdel="${i}" title="Supprimer" class="text-xs text-[#4a6a78] hover:text-red-600">×</button>
      ` : ''}
    </div>
  `).join('');
  document.querySelectorAll('[data-sc]').forEach((el) => (el.onclick = () => loadScene(Number(el.dataset.sc))));
  document.querySelectorAll('[data-star]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const idx = Number(b.dataset.star);
    currentProp.scenes.forEach((s, i) => (s.isStart = i === idx));
    const chosen = currentProp.scenes[idx];
    currentProp.scenes = [chosen, ...currentProp.scenes.filter((_, i) => i !== idx)];
    loadScene(0);
  }));
  document.querySelectorAll('[data-ren]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const idx = Number(b.dataset.ren);
    const name = prompt('Nom de la pièce :', currentProp.scenes[idx].name);
    if (name?.trim()) { currentProp.scenes[idx].name = name.trim(); renderScenesSidebar(); }
  }));
  document.querySelectorAll('[data-scdel]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const idx = Number(b.dataset.scdel);
    currentProp.scenes.splice(idx, 1);
    loadScene(0);
  }));
}

function renderVisitorThumbs() {
  $('visitor-thumbs').innerHTML = currentProp.scenes.map((s, i) => `
    <button data-vsc="${i}" class="px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${i === currentSceneIdx ? 'bg-brand text-white' : 'bg-[#f0f5f7] text-[#0d2a38]'}">${esc(s.name)}</button>
  `).join('');
  document.querySelectorAll('[data-vsc]').forEach((b) => (b.onclick = () => loadScene(Number(b.dataset.vsc))));
}

function setVisitorMode(enabled) {
  const isAdmin = Boolean(user);
  visitorMode = enabled || !isAdmin;

  $('sidebar-left').classList.toggle('hidden', visitorMode);
  $('sidebar-right').classList.toggle('hidden', visitorMode);
  $('editor-tools').classList.toggle('hidden', visitorMode);
  $('btn-save-studio').classList.toggle('hidden', visitorMode);
  $('btn-toggle-visitor').classList.toggle('hidden', visitorMode || !isAdmin);

  $('visitor-hud').classList.toggle('hidden', !visitorMode);
  $('visitor-thumbs').classList.toggle('hidden', !visitorMode);
  $('btn-exit-visitor').classList.toggle('hidden', !isAdmin);

  setText('visitor-title', currentProp.title);
  setText('visitor-price', money(currentProp.price));
  setText('visitor-meta', `${currentProp.area ? currentProp.area + ' m² · ' : ''}${currentProp.city}`);
  setTool('pan');
  syncInspector();

  $('studio-view').classList.toggle('visitor-2-1', visitorMode);
  if (renderer && camera) {
    const host = $('viewer-canvas-container');
    requestAnimationFrame(() => {
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
    });
  }
}

function setTool(next) {
  tool = next;
  document.querySelectorAll('.tool-btn').forEach((b) => {
    const active = b.dataset.tool === next;
    b.className = `tool-btn px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${active ? 'bg-[#0d2a38] text-white' : 'text-[#4a6a78]'}`;
  });
  $('viewer-canvas-container').classList.toggle('placing', next === 'nav' || next === 'info');
  $('placement-banner').classList.toggle('hidden', next !== 'nav' && next !== 'info');
  setText('placement-text', next === 'nav' ? 'Cliquez pour placer une flèche' : 'Cliquez pour placer un point info');
}

async function openStudio(id, forceVisitor = false) {
  currentProp = properties.find((p) => p.id === id);
  if (!currentProp) return;
  setText('studio-title', currentProp.title);
  $('dashboard-view').classList.add('hidden');
  $('studio-view').classList.remove('hidden');
  $('studio-view').classList.add('flex');
  initViewer();
  setVisitorMode(forceVisitor || !user);
  if (currentProp.scenes.length) loadScene(0);
  icons();
}

// Événements UI
$('btn-back-dashboard').onclick = () => {
  if (raf) cancelAnimationFrame(raf);
  $('studio-view').classList.remove('visitor-2-1');
  $('studio-view').classList.add('hidden');
  $('studio-view').classList.remove('flex');
  $('dashboard-view').classList.remove('hidden');
  loadProperties();
};
document.querySelectorAll('.tool-btn').forEach((b) => (b.onclick = () => { if (user && !visitorMode) setTool(b.dataset.tool); }));
$('btn-cancel-placement').onclick = () => setTool('pan');
$('btn-toggle-visitor').onclick = () => setVisitorMode(true);
$('btn-exit-visitor').onclick = () => {
  if (!user) return toast('Connexion admin requise.');
  setVisitorMode(false);
};
$('btn-zoom-in').onclick = () => { camera.fov = Math.max(35, camera.fov - 6); camera.updateProjectionMatrix(); };
$('btn-zoom-out').onclick = () => { camera.fov = Math.min(100, camera.fov + 6); camera.updateProjectionMatrix(); };
$('btn-reset-cam').onclick = () => { lon = 0; lat = 0; camera.fov = 65; camera.updateProjectionMatrix(); };
$('btn-close-info').onclick = () => $('modal-info').classList.add('hidden');
$('btn-close-insp').onclick = () => { selectedHsId = null; syncInspector(); renderHotspotsList(); };
$('btn-move-hs').onclick = () => { if (selectedHsId && user && !visitorMode) { draggingHsId = selectedHsId; toast('Glissez le pin sur la sphère.'); } };
$('btn-del-hs').onclick = () => {
  if (!user || visitorMode) return;
  const sc = currentProp.scenes[currentSceneIdx];
  sc.hotspots = sc.hotspots.filter((h) => h.id !== selectedHsId);
  selectedHsId = null; syncInspector(); renderHotspotsList(); renderScenesSidebar();
};

['insp-type', 'insp-target', 'insp-label', 'insp-desc'].forEach((id) => {
  $(id).oninput = $(id).onchange = () => {
    if (!user || visitorMode) return;
    const sc = currentProp.scenes[currentSceneIdx];
    const hs = sc?.hotspots?.find((h) => h.id === selectedHsId);
    if (!hs) return;
    hs.type = $('insp-type').value;
    hs.targetSceneId = $('insp-target').value;
    hs.label = $('insp-label').value;
    hs.description = $('insp-desc').value;
    const isNav = hs.type === 'nav';
    $('insp-nav-wrap').classList.toggle('hidden', !isNav);
    $('insp-arrow-wrap').classList.toggle('hidden', !isNav);
    $('insp-desc-wrap').classList.toggle('hidden', isNav);
    renderHotspotsList();
  };
});

function setSelectedArrowAngle(deg) {
  if (!user || visitorMode) return;
  const sc = currentProp.scenes[currentSceneIdx];
  const hs = sc?.hotspots?.find((h) => h.id === selectedHsId);
  if (!hs) return;
  hs.arrowYaw = normalizeAngle(deg);
  syncArrowUi(hs.arrowYaw);
}

$('insp-arrow').oninput = () => setSelectedArrowAngle($('insp-arrow').value);
document.querySelectorAll('[data-arrow-axis]').forEach((b) => (b.onclick = () => setSelectedArrowAngle(Number(b.dataset.arrowAxis))));
document.querySelectorAll('[data-arrow-step]').forEach((b) => {
  b.onclick = () => {
    const sc = currentProp.scenes[currentSceneIdx];
    const hs = sc?.hotspots?.find((h) => h.id === selectedHsId);
    if (!hs) return;
    setSelectedArrowAngle((hs.arrowYaw ?? 0) + Number(b.dataset.arrowStep));
  };
});

window.onkeydown = (e) => {
  if (e.key === 'Delete' && selectedHsId && !visitorMode && user) $('btn-del-hs').click();
};

$('input-upload-scenes').onchange = async (e) => {
  if (!user || !currentProp) return;
  for (const f of [...e.target.files]) {
    const safe = f.name.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
    const path = `${user.id}/${crypto.randomUUID()}-${safe}`;
    const { error } = await sb.storage.from('panoramas').upload(path, f, { contentType: f.type });
    if (error) { toast(error.message); continue; }
    const { data } = sb.storage.from('panoramas').getPublicUrl(path);
    currentProp.scenes.push({ id: crypto.randomUUID(), name: f.name.replace(/\.[^.]+$/, ''), url: data.publicUrl, isStart: currentProp.scenes.length === 0, hotspots: [] });
  }
  e.target.value = '';
  loadScene(currentProp.scenes.length - 1);
};

$('btn-save-studio').onclick = async () => {
  if (!user || !currentProp) return;
  const cover = currentProp.scenes[0]?.url || null;
  const { error } = await sb.from('properties').update({ scenes: currentProp.scenes, cover_url: cover, updated_at: new Date().toISOString() }).eq('id', currentProp.id);
  toast(error ? error.message : 'Visite et hotspots enregistrés.');
};

$('btn-share-tour').onclick = async () => {
  const u = `${location.origin}${location.pathname}?tour=${currentProp.id}`;
  await navigator.clipboard.writeText(u);
  toast('Lien visite copié.');
};

// Auth & CRUD
$('btn-open-login').onclick = () => $('modal-login').classList.remove('hidden');
$('btn-cancel-login').onclick = () => $('modal-login').classList.add('hidden');
$('form-login').onsubmit = async (e) => {
  e.preventDefault();
  const { data, error } = await sb.auth.signInWithPassword({ email: $('login-email').value, password: $('login-password').value });
  if (error) return toast(error.message);
  user = data.user;
  $('modal-login').classList.add('hidden');
  syncAuthUi();
  loadProperties();
};
$('btn-logout').onclick = async () => { await sb.auth.signOut(); user = null; syncAuthUi(); loadProperties(); };
$('btn-new-property').onclick = () => $('modal-property').classList.remove('hidden');
$('btn-cancel-prop').onclick = () => $('modal-property').classList.add('hidden');
$('form-property').onsubmit = async (e) => {
  e.preventDefault();
  if (!user) return;
  const { data, error } = await sb.from('properties').insert({
    owner_id: user.id,
    title: $('prop-title').value.trim(),
    price: Number($('prop-price').value) || null,
    area: Number($('prop-area').value) || null,
    city: $('prop-city').value.trim(),
    description: $('prop-desc').value.trim(),
    scenes: [],
    published: false
  }).select().single();
  if (error) return toast(error.message);
  $('form-property').reset();
  $('modal-property').classList.add('hidden');
  await loadProperties();
  openStudio(data.id, false);
};

function syncAuthUi() {
  $('btn-open-login').classList.toggle('hidden', Boolean(user));
  $('btn-logout').classList.toggle('hidden', !user);
  $('btn-new-property').classList.toggle('hidden', !user);
  $('auth-status').classList.toggle('hidden', !user);
  setText('auth-status', user ? user.email : '');
}

const { data: sess } = await sb.auth.getSession();
user = sess.session?.user || null;
syncAuthUi();
await loadProperties();

const tourParam = new URLSearchParams(location.search).get('tour');
if (tourParam && properties.some((p) => p.id === tourParam)) {
  openStudio(tourParam, true);
}
