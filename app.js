import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://oaypbtsibijtakcmevqv.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_6LYfD1GhWHN44w0OVgKN-g_Em0yY3Gc';
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => (v ? new Intl.NumberFormat('fr-FR').format(v) + ' €' : 'Prix sur demande');

let user = null;
let properties = [];
let currentProp = null;
let currentSceneIdx = 0;
let editorTool = 'pan';
let visitorMode = false;

// États Hotspots
let pendingHotspotCoords = null;
let pendingModalArrowYaw = 0;
let selectedHotspotId = null;
let isRepositioningHotspot = false;
let draggingHotspotId = null;
let didDragHotspot = false;
let dragHotspotStartX = 0;
let dragHotspotStartY = 0;

// Three.js (r128 global)
const THREE = window.THREE;
let renderer3D = null, scene3D = null, camera3D = null, sphereMesh = null, raf = null;
let lon = 0, lat = 0, targetFov = 65;
let isPointerDown = false, pointerDownX = 0, pointerDownY = 0, onPointerDownLon = 0, onPointerDownLat = 0, didDrag = false;

function showToast(msg) {
  const c = $('toast-container');
  if (!c) return;
  const t = document.createElement('div');
  t.className = 'toast-anim bg-[#0d2a38] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-2xl mb-2';
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

function icons() {
  if (window.lucide) window.lucide.createIcons();
}

function normalizeAngle(deg) {
  let a = ((Number(deg) || 0) % 360 + 360) % 360;
  if (a > 180) a -= 360;
  return Math.round(a);
}

function canEdit() {
  return Boolean(user) && !visitorMode;
}

function getActiveScene() {
  return currentProp?.scenes?.[currentSceneIdx] || null;
}

function getSceneName(sceneId) {
  return currentProp?.scenes?.find((s) => s.id === sceneId)?.name || 'Pièce';
}

function normalizeScenes(raw) {
  const list = (Array.isArray(raw) ? raw : []).map((s, i) => ({
    id: s.id || crypto.randomUUID(),
    name: s.name || `Pièce ${i + 1}`,
    url: s.url,
    isStart: Boolean(s.isStart || i === 0),
    hotspots: (Array.isArray(s.hotspots) ? s.hotspots : []).map((h) => ({
      ...h,
      arrowYaw: normalizeAngle(h.arrowYaw ?? 0)
    }))
  }));
  list.forEach((s) => {
    s.hotspots.forEach((h) => {
      if (h.type === 'nav' && h.targetSceneId) {
        const target = list.find((t) => t.id === h.targetSceneId);
        if (target) h.label = target.name;
      }
    });
  });
  return list;
}

async function loadProperties() {
  const { data, error } = await sb.from('properties').select('*').order('created_at', { ascending: false });
  if (error) return showToast(error.message);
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
    if (error) return showToast(error.message);
    showToast(p.published ? 'Dépublié.' : 'Publié.');
    loadProperties();
  }));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Supprimer ce bien ?')) return;
    const { error } = await sb.from('properties').delete().eq('id', b.dataset.del);
    if (error) return showToast(error.message);
    showToast('Bien supprimé.');
    loadProperties();
  }));
  icons();
}

// ==========================================
// THREE.JS VIEWER
// ==========================================
function initThreeJS() {
  const container = $('viewer-canvas-container');
  if (!container) return;
  if (renderer3D) {
    cancelAnimationFrame(raf);
    renderer3D.dispose();
    renderer3D = null;
  }
  container.innerHTML = '';

  scene3D = new THREE.Scene();
  camera3D = new THREE.PerspectiveCamera(65, container.clientWidth / container.clientHeight || 2, 1, 1100);
  camera3D.target = new THREE.Vector3(0, 0, 0);

  const geometry = new THREE.SphereGeometry(500, 60, 40);
  geometry.scale(-1, 1, 1);
  sphereMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  scene3D.add(sphereMesh);

  renderer3D = new THREE.WebGLRenderer({ antialias: true });
  renderer3D.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer3D.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer3D.domElement);

  const dom = renderer3D.domElement;
  dom.addEventListener('pointerdown', onViewerPointerDown);
  dom.addEventListener('wheel', onViewerWheel, { passive: false });
  animate3D();
}

function onViewerResize() {
  const container = $('viewer-canvas-container');
  if (!container || !camera3D || !renderer3D) return;
  const w = container.clientWidth, h = container.clientHeight;
  if (w === 0 || h === 0) return;
  camera3D.aspect = w / h;
  camera3D.updateProjectionMatrix();
  renderer3D.setSize(w, h);
}

function onViewerPointerDown(e) {
  isPointerDown = true;
  didDrag = false;
  pointerDownX = e.clientX;
  pointerDownY = e.clientY;
  onPointerDownLon = lon;
  onPointerDownLat = lat;
}

window.addEventListener('pointermove', (e) => {
  // 1) Déplacement d'un hotspot (glisser-déposer)
  if (draggingHotspotId && canEdit()) {
    if (Math.abs(e.clientX - dragHotspotStartX) > 4 || Math.abs(e.clientY - dragHotspotStartY) > 4) {
      didDragHotspot = true;
    }
    if (didDragHotspot) {
      const coords = getSphericalCoordsFromClient(e.clientX, e.clientY);
      const hs = getActiveScene()?.hotspots.find((h) => h.id === draggingHotspotId);
      if (coords && hs) { hs.yaw = coords.yaw; hs.pitch = coords.pitch; }
    }
    return;
  }
  // 2) Rotation de la caméra 360°
  if (!isPointerDown) return;
  if (Math.abs(e.clientX - pointerDownX) > 4 || Math.abs(e.clientY - pointerDownY) > 4) didDrag = true;
  lon = (pointerDownX - e.clientX) * 0.16 + onPointerDownLon;
  lat = (e.clientY - pointerDownY) * 0.16 + onPointerDownLat;
});

window.addEventListener('pointerup', (e) => {
  // Fin du drag hotspot
  if (draggingHotspotId) {
    document.querySelector(`[data-hsid="${draggingHotspotId}"]`)?.classList.remove('dragging');
    if (didDragHotspot) showToast('Hotspot déplacé (pensez à enregistrer)');
    draggingHotspotId = null;
    return;
  }
  if (!isPointerDown) return;
  isPointerDown = false;

  // Vérifie que le clic est bien sur le canvas 3D
  const clickedCanvas = renderer3D && e.target === renderer3D.domElement;

  // Clic en mode Repositionnement
  if (!didDrag && clickedCanvas && canEdit() && isRepositioningHotspot && selectedHotspotId) {
    const coords = getSphericalCoordsFromClient(e.clientX, e.clientY);
    const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
    if (coords && hs) { hs.yaw = coords.yaw; hs.pitch = coords.pitch; showToast('Position mise à jour'); }
    stopRepositionMode();
    return;
  }

  // Clic en mode Placement (+ Flèche / + Info)
  if (!didDrag && clickedCanvas && canEdit() && (editorTool === 'nav' || editorTool === 'info')) {
    const coords = getSphericalCoordsFromClient(e.clientX, e.clientY);
    if (coords) openCreateHotspotModal(coords.yaw, coords.pitch);
  }
});

window.addEventListener('resize', onViewerResize);

function onViewerWheel(e) {
  e.preventDefault();
  targetFov = THREE.MathUtils.clamp(targetFov + e.deltaY * 0.04, 40, 85);
}

function getSphericalCoordsFromClient(clientX, clientY) {
  const container = $('viewer-canvas-container');
  if (!container || !camera3D || !sphereMesh) return null;
  const rect = container.getBoundingClientRect();
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera3D);
  const hits = raycaster.intersectObject(sphereMesh);
  if (!hits.length) return null;
  const pt = hits[0].point.clone().normalize();
  return {
    pitch: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(pt.y, -1, 1))),
    yaw: THREE.MathUtils.radToDeg(Math.atan2(pt.z, pt.x))
  };
}

function yawPitchToVec3(yawDeg, pitchDeg, radius = 480) {
  const phi = THREE.MathUtils.degToRad(90 - pitchDeg);
  const theta = THREE.MathUtils.degToRad(yawDeg);
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function animate3D() {
  raf = requestAnimationFrame(animate3D);
  if (!camera3D || !renderer3D) return;
  lat = Math.max(-85, Math.min(85, lat));
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon);
  camera3D.target.set(
    500 * Math.sin(phi) * Math.cos(theta),
    500 * Math.cos(phi),
    500 * Math.sin(phi) * Math.sin(theta)
  );
  camera3D.lookAt(camera3D.target);
  if (Math.abs(camera3D.fov - targetFov) > 0.1) {
    camera3D.fov += (targetFov - camera3D.fov) * 0.15;
    camera3D.updateProjectionMatrix();
  }
  renderer3D.render(scene3D, camera3D);
  updateProjectedHotspots();
}

// ==========================================
// HOTSPOTS (SVG flèche + cache DOM + 4 axes)
// ==========================================
function updateProjectedHotspots() {
  const layer = $('hotspots-layer');
  const container = $('viewer-canvas-container');
  const activeScene = getActiveScene();
  if (!layer || !container || !camera3D || !activeScene) return;

  const width = container.clientWidth, height = container.clientHeight;
  const ids = new Set(activeScene.hotspots.map((h) => h.id));
  Array.from(layer.children).forEach((el) => { if (!ids.has(el.dataset.hsid)) el.remove(); });

  activeScene.hotspots.forEach((hs) => {
    let el = layer.querySelector(`[data-hsid="${hs.id}"]`);
    const labelText = hs.type === 'nav' ? getSceneName(hs.targetSceneId) : (hs.title || hs.label || 'Info');
    const angle = normalizeAngle(hs.arrowYaw ?? 0);

    if (!el || el.dataset.hstype !== hs.type) {
      if (el) el.remove();
      el = document.createElement('button');
      el.type = 'button';
      el.dataset.hsid = hs.id;
      el.dataset.hstype = hs.type;
      el.className = 'hotspot-pin flex flex-col items-center gap-1';
      el.innerHTML = hs.type === 'nav'
        ? `<div class="hotspot-icon w-11 h-11 rounded-full bg-emerald-500 text-white border-2 border-white shadow-xl flex items-center justify-center hotspot-pulse"><svg class="hs-arrow-glyph w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${angle}deg)"><path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path></svg></div><span class="hotspot-label px-2.5 py-0.5 rounded-full bg-[#0d2a38]/85 text-white text-[11px] font-medium whitespace-nowrap">${esc(labelText)}</span>`
        : `<div class="hotspot-icon w-9 h-9 rounded-full bg-sky-500/90 text-white border-2 border-white shadow-xl flex items-center justify-center font-bold">i</div><span class="hotspot-label px-2.5 py-0.5 rounded-full bg-[#0d2a38]/85 text-sky-200 text-[11px] font-medium whitespace-nowrap">${esc(labelText)}</span>`;

      el.onpointerdown = (e) => {
        if (!canEdit()) return;
        e.stopPropagation();
        draggingHotspotId = hs.id;
        didDragHotspot = false;
        dragHotspotStartX = e.clientX;
        dragHotspotStartY = e.clientY;
        el.classList.add('dragging');
        selectHotspot(hs.id);
      };
      el.onclick = (e) => {
        e.stopPropagation();
        if (didDragHotspot) { didDragHotspot = false; return; }
        if (canEdit()) {
          selectHotspot(hs.id);
        } else if (hs.type === 'nav' && hs.targetSceneId) {
          const idx = currentProp.scenes.findIndex((s) => s.id === hs.targetSceneId);
          if (idx >= 0) loadScene(idx);
        } else if (hs.type === 'info') {
          setText('info-title', hs.title || hs.label || 'Information');
          setText('info-desc', hs.description || '');
          $('modal-info').classList.remove('hidden');
        }
      };
      layer.appendChild(el);
    } else {
      const span = el.querySelector('.hotspot-label');
      if (span && span.textContent !== labelText) span.textContent = labelText;
      const glyph = el.querySelector('.hs-arrow-glyph');
      if (glyph) glyph.style.transform = `rotate(${angle}deg)`;
    }

    el.classList.toggle('selected', canEdit() && hs.id === selectedHotspotId);
    const projected = yawPitchToVec3(hs.yaw, hs.pitch).clone().project(camera3D);
    if (projected.z < 1) {
      el.style.display = 'flex';
      el.style.left = `${(projected.x * 0.5 + 0.5) * width}px`;
      el.style.top = `${(-projected.y * 0.5 + 0.5) * height}px`;
    } else {
      el.style.display = 'none';
    }
  });
}

function syncModalAxisUi(deg) {
  pendingModalArrowYaw = normalizeAngle(deg);
  document.querySelectorAll('.modal-axis-btn').forEach((btn) => {
    const active = Number(btn.dataset.modalAxis) === pendingModalArrowYaw;
    btn.classList.toggle('bg-[#0d2a38]', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white', !active);
    btn.classList.toggle('text-[#0d2a38]', !active);
  });
}

function openCreateHotspotModal(yaw, pitch) {
  pendingHotspotCoords = { yaw, pitch };
  const isNav = editorTool === 'nav';
  setText('modal-hotspot-title', isNav ? 'Ajouter une flèche' : 'Ajouter un point d’info');
  $('hotspot-nav-fields').classList.toggle('hidden', !isNav);
  $('hotspot-info-fields').classList.toggle('hidden', isNav);

  if (isNav) {
    const others = currentProp.scenes.filter((_, i) => i !== currentSceneIdx);
    if (!others.length) {
      showToast('Ajoutez au moins 2 pièces pour relier une flèche.');
      setEditorTool('pan');
      return;
    }
    const sel = $('hs-target-scene');
    sel.innerHTML = others.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    $('hs-nav-label').value = others[0].name;
    sel.onchange = () => { $('hs-nav-label').value = getSceneName(sel.value); };
    syncModalAxisUi(0);
  } else {
    $('hs-info-title').value = '';
    $('hs-info-desc').value = '';
  }
  $('modal-hotspot').classList.remove('hidden');
}

function confirmCreateHotspot(e) {
  e.preventDefault();
  const scene = getActiveScene();
  if (!canEdit() || !scene || !pendingHotspotCoords) return;

  const id = 'hs-' + Date.now();
  if (editorTool === 'nav') {
    const targetId = $('hs-target-scene').value;
    const targetName = getSceneName(targetId);
    scene.hotspots.push({
      id,
      type: 'nav',
      targetSceneId: targetId,
      label: targetName,
      arrowYaw: pendingModalArrowYaw,
      yaw: pendingHotspotCoords.yaw,
      pitch: pendingHotspotCoords.pitch
    });
  } else {
    const title = $('hs-info-title').value.trim() || 'Info';
    scene.hotspots.push({
      id,
      type: 'info',
      title,
      label: title,
      description: $('hs-info-desc').value.trim(),
      arrowYaw: 0,
      yaw: pendingHotspotCoords.yaw,
      pitch: pendingHotspotCoords.pitch
    });
  }
  pendingHotspotCoords = null;
  $('modal-hotspot').classList.add('hidden');
  selectHotspot(id);
  renderScenesSidebar();
  setEditorTool('pan');
}

function selectHotspot(id) {
  selectedHotspotId = id;
  renderHotspotsList();
  renderHotspotInspector();
}

function deselectHotspot() {
  selectedHotspotId = null;
  stopRepositionMode();
  renderHotspotsList();
  renderHotspotInspector();
}

function syncArrowUi(deg) {
  const norm = normalizeAngle(deg);
  $('insp-arrow').value = String(norm);
  setText('insp-arrow-val', `${norm}°`);
  document.querySelectorAll('.arrow-axis-btn').forEach((btn) => {
    const active = Number(btn.dataset.arrowAxis) === norm;
    btn.classList.toggle('bg-[#0d2a38]', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white', !active);
  });
}

function renderHotspotInspector() {
  const panel = $('inspector');
  const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
  if (!panel || !hs || !canEdit()) {
    panel?.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  const isNav = hs.type === 'nav';
  $('insp-type').value = hs.type;
  $('insp-nav-wrap').classList.toggle('hidden', !isNav);
  $('insp-info-wrap').classList.toggle('hidden', isNav);

  if (isNav) {
    const others = currentProp.scenes.filter((_, i) => i !== currentSceneIdx);
    const pool = others.length ? others : currentProp.scenes;
    const sel = $('insp-target');
    sel.innerHTML = pool.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    sel.value = hs.targetSceneId || pool[0]?.id || '';
    hs.targetSceneId = sel.value;
    hs.label = getSceneName(hs.targetSceneId);
    $('insp-label').value = hs.label;
    syncArrowUi(hs.arrowYaw ?? 0);
  } else {
    $('insp-title').value = hs.title || hs.label || '';
    $('insp-desc').value = hs.description || '';
  }
}

function renderHotspotsList() {
  const list = getActiveScene()?.hotspots || [];
  setText('hotspot-count', String(list.length));
  $('hotspots-list').innerHTML = list.length
    ? list.map((hs) => {
        const title = hs.type === 'nav' ? `↗ ${normalizeAngle(hs.arrowYaw ?? 0)}° · ${getSceneName(hs.targetSceneId)}` : `ⓘ ${hs.title || hs.label || 'Info'}`;
        return `
          <div data-hs="${hs.id}" class="p-2.5 rounded-xl border cursor-pointer flex items-center justify-between ${hs.id === selectedHotspotId ? 'bg-[#e6f1f5] border-[#5da2b5] font-semibold' : 'bg-[#f4f8fa] border-[#d8e6ec]'}">
            <span class="text-xs truncate">${esc(title)}</span>
            <button type="button" data-hsdel="${hs.id}" class="text-red-500 text-xs ml-2">✕</button>
          </div>
        `;
      }).join('')
    : '<div class="p-4 text-center text-xs text-[#4a6a78]">Aucun hotspot.</div>';

  document.querySelectorAll('[data-hs]').forEach((el) => (el.onclick = () => selectHotspot(el.dataset.hs)));
  document.querySelectorAll('[data-hsdel]').forEach((btn) => (btn.onclick = (e) => {
    e.stopPropagation();
    deleteHotspot(btn.dataset.hsdel);
  }));
}

function deleteHotspot(id) {
  const scene = getActiveScene();
  if (!canEdit() || !scene) return;
  scene.hotspots = scene.hotspots.filter((h) => h.id !== id);
  if (selectedHotspotId === id) deselectHotspot();
  else { renderHotspotsList(); renderScenesSidebar(); }
}

function startRepositionMode() {
  if (!canEdit() || !selectedHotspotId) return;
  setEditorTool('pan');
  isRepositioningHotspot = true;
  $('viewer-canvas-container').classList.add('repositioning-hotspot');
  $('placement-banner').classList.remove('hidden');
  setText('placement-text', 'Cliquez sur la vue 360° pour déplacer ce hotspot');
}

function stopRepositionMode() {
  isRepositioningHotspot = false;
  $('viewer-canvas-container')?.classList.remove('repositioning-hotspot');
  if (editorTool === 'pan') $('placement-banner')?.classList.add('hidden');
}

// ==========================================
// SCÈNES & MODES
// ==========================================
function loadScene(idx) {
  currentSceneIdx = Math.max(0, Math.min(idx, currentProp.scenes.length - 1));
  const sc = getActiveScene();
  if (!sc) return;
  selectedHotspotId = null;
  stopRepositionMode();
  setText('studio-scene-label', sc.name);
  $('hotspots-layer').innerHTML = '';

  new THREE.TextureLoader().load(sc.url, (tex) => {
    tex.minFilter = THREE.LinearFilter;
    if (sphereMesh.material.map) sphereMesh.material.map.dispose();
    sphereMesh.material.map = tex;
    sphereMesh.material.needsUpdate = true;
  });

  renderScenesSidebar();
  renderHotspotsList();
  renderHotspotInspector();
  renderVisitorThumbs();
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
        <button type="button" data-star="${i}" title="Départ" class="text-xs ${s.isStart ? 'text-brand' : 'text-[#94a3b8]'}">★</button>
        <button type="button" data-ren="${i}" title="Renommer" class="text-xs text-[#4a6a78]">✎</button>
        <button type="button" data-scdel="${i}" title="Supprimer" class="text-xs text-[#4a6a78] hover:text-red-600">×</button>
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
    const scene = currentProp.scenes[idx];
    const name = prompt('Nom de la pièce :', scene.name);
    if (name?.trim()) {
      scene.name = name.trim();
      currentProp.scenes.forEach((s) => {
        s.hotspots.forEach((h) => {
          if (h.type === 'nav' && h.targetSceneId === scene.id) h.label = scene.name;
        });
      });
      if (idx === currentSceneIdx) setText('studio-scene-label', scene.name);
      renderScenesSidebar();
      renderHotspotsList();
      renderHotspotInspector();
      renderVisitorThumbs();
    }
  }));
  document.querySelectorAll('[data-scdel]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const idx = Number(b.dataset.scdel);
    const removedId = currentProp.scenes[idx].id;
    currentProp.scenes.splice(idx, 1);
    currentProp.scenes.forEach((s) => {
      s.hotspots = s.hotspots.filter((h) => h.targetSceneId !== removedId);
    });
    if (currentProp.scenes.length) loadScene(0);
    else { $('hotspots-layer').innerHTML = ''; renderScenesSidebar(); renderHotspotsList(); }
  }));
}

function renderVisitorThumbs() {
  $('visitor-thumbs').innerHTML = currentProp.scenes.map((s, i) => `
    <button type="button" data-vsc="${i}" class="relative shrink-0 rounded-xl overflow-hidden border-2 ${i === currentSceneIdx ? 'border-brand' : 'border-transparent opacity-75'}">
      <img src="${esc(s.url)}" class="w-20 h-12 object-cover" alt="" />
      <span class="absolute inset-x-0 bottom-0 bg-black/70 text-white text-[9px] px-1 truncate">${esc(s.name)}</span>
    </button>
  `).join('');
  document.querySelectorAll('[data-vsc]').forEach((b) => (b.onclick = () => loadScene(Number(b.dataset.vsc))));
}

function setVisitorMode(enabled) {
  const isAdmin = Boolean(user);
  visitorMode = enabled || !isAdmin;
  setEditorTool('pan');
  stopRepositionMode();
  if (visitorMode) deselectHotspot();

  $('editor-topbar').classList.toggle('hidden', visitorMode);
  $('sidebar-left').classList.toggle('hidden', visitorMode);
  $('sidebar-right').classList.toggle('hidden', visitorMode);
  $('viewer-controls-hud').classList.toggle('hidden', visitorMode);

  $('visitor-hud').classList.toggle('hidden', !visitorMode);
  $('visitor-thumbs').classList.toggle('hidden', !visitorMode);
  $('btn-exit-visitor').classList.toggle('hidden', !isAdmin);

  setText('visitor-title', currentProp.title);
  setText('visitor-price', money(currentProp.price));
  setText('visitor-meta', `${currentProp.area ? currentProp.area + ' m² · ' : ''}${currentProp.city}`);

  $('studio-view').classList.toggle('visitor-2-1', visitorMode);
  requestAnimationFrame(onViewerResize);
}

function setEditorTool(next) {
  editorTool = next;
  document.querySelectorAll('.tool-btn').forEach((b) => {
    const active = b.dataset.tool === next;
    b.className = `tool-btn px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${active ? 'bg-[#0d2a38] text-white' : 'text-[#4a6a78] hover:text-[#0d2a38]'}`;
  });
  $('viewer-canvas-container').classList.toggle('placing-hotspot', next !== 'pan');
  $('placement-banner').classList.toggle('hidden', next === 'pan');
  if (next !== 'pan') {
    $('placement-banner-dot').className = `w-2.5 h-2.5 rounded-full ${next === 'nav' ? 'bg-emerald-500' : 'bg-sky-500'} animate-pulse`;
    setText('placement-text', next === 'nav' ? 'Cliquez sur la vue 360° pour placer une flèche' : 'Cliquez sur la vue 360° pour placer un point d’info');
  }
}

async function openStudio(id, forceVisitor = false) {
  currentProp = properties.find((p) => p.id === id);
  if (!currentProp) return;
  setText('studio-title', currentProp.title);
  $('dashboard-view').classList.add('hidden');
  $('studio-view').classList.remove('hidden');
  $('studio-view').classList.add('flex');
  initThreeJS();
  setVisitorMode(forceVisitor || !user);
  if (currentProp.scenes.length) loadScene(0);
  icons();
}

// ==========================================
// ÉVÉNEMENTS UI
// ==========================================
$('btn-back-dashboard').onclick = () => {
  if (raf) cancelAnimationFrame(raf);
  $('studio-view').classList.remove('visitor-2-1');
  $('studio-view').classList.add('hidden');
  $('studio-view').classList.remove('flex');
  $('dashboard-view').classList.remove('hidden');
  loadProperties();
};

document.querySelectorAll('.tool-btn').forEach((b) => (b.onclick = () => { if (canEdit()) setEditorTool(b.dataset.tool); }));
$('btn-cancel-placement').onclick = () => { stopRepositionMode(); setEditorTool('pan'); };
$('btn-toggle-visitor').onclick = () => setVisitorMode(true);
$('btn-visitor-back-menu').onclick = () => $('btn-back-dashboard').click();
$('btn-exit-visitor').onclick = () => {
  if (!user) return showToast('Connexion admin requise.');
  setVisitorMode(false);
};
$('btn-zoom-in').onclick = () => { targetFov = THREE.MathUtils.clamp(targetFov - 6, 40, 85); };
$('btn-zoom-out').onclick = () => { targetFov = THREE.MathUtils.clamp(targetFov + 6, 40, 85); };
$('btn-reset-cam').onclick = () => { lon = 0; lat = 0; targetFov = 65; };
$('btn-close-info').onclick = () => $('modal-info').classList.add('hidden');

$('btn-close-insp').onclick = deselectHotspot;
$('btn-move-hs').onclick = startRepositionMode;
$('btn-del-hs').onclick = () => { if (selectedHotspotId) deleteHotspot(selectedHotspotId); };

// Modale création hotspot
$('form-hotspot').onsubmit = confirmCreateHotspot;
$('btn-cancel-hs-modal').onclick = () => { $('modal-hotspot').classList.add('hidden'); pendingHotspotCoords = null; };
$('btn-close-hs-modal').onclick = () => { $('modal-hotspot').classList.add('hidden'); pendingHotspotCoords = null; };
document.querySelectorAll('.modal-axis-btn').forEach((b) => (b.onclick = () => syncModalAxisUi(Number(b.dataset.modalAxis))));

// Inspecteur en direct
$('insp-type').onchange = () => {
  if (!canEdit()) return;
  const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
  if (!hs) return;
  hs.type = $('insp-type').value;
  if (hs.type === 'nav' && !hs.targetSceneId) {
    const first = currentProp.scenes.find((_, i) => i !== currentSceneIdx) || currentProp.scenes[0];
    hs.targetSceneId = first?.id || '';
  }
  if (hs.type === 'nav') hs.label = getSceneName(hs.targetSceneId);
  renderHotspotInspector();
  renderHotspotsList();
};

$('insp-target').onchange = () => {
  if (!canEdit()) return;
  const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
  if (!hs) return;
  hs.targetSceneId = $('insp-target').value;
  hs.label = getSceneName(hs.targetSceneId);
  $('insp-label').value = hs.label;
  renderHotspotsList();
};

$('insp-title').oninput = () => {
  if (!canEdit()) return;
  const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
  if (!hs) return;
  hs.title = $('insp-title').value;
  hs.label = hs.title;
  renderHotspotsList();
};

$('insp-desc').oninput = () => {
  if (!canEdit()) return;
  const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
  if (hs) hs.description = $('insp-desc').value;
};

function setSelectedArrowAngle(deg) {
  if (!canEdit()) return;
  const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
  if (!hs) return;
  hs.arrowYaw = normalizeAngle(deg);
  syncArrowUi(hs.arrowYaw);
  renderHotspotsList();
}

$('insp-arrow').oninput = () => setSelectedArrowAngle($('insp-arrow').value);
document.querySelectorAll('[data-arrow-axis]').forEach((b) => (b.onclick = () => setSelectedArrowAngle(Number(b.dataset.arrowAxis))));
document.querySelectorAll('[data-arrow-step]').forEach((b) => {
  b.onclick = () => {
    const hs = getActiveScene()?.hotspots.find((h) => h.id === selectedHotspotId);
    if (hs) setSelectedArrowAngle((hs.arrowYaw ?? 0) + Number(b.dataset.arrowStep));
  };
});

window.addEventListener('keydown', (e) => {
  if (!canEdit() || !selectedHotspotId || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteHotspot(selectedHotspotId); }
  if (e.key === 'Escape') deselectHotspot();
});

$('input-upload-scenes').onchange = async (e) => {
  if (!user || !currentProp) return;
  for (const f of [...e.target.files]) {
    const safe = f.name.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
    const path = `${user.id}/${crypto.randomUUID()}-${safe}`;
    const { error } = await sb.storage.from('panoramas').upload(path, f, { contentType: f.type });
    if (error) { showToast(error.message); continue; }
    const { data } = sb.storage.from('panoramas').getPublicUrl(path);
    currentProp.scenes.push({
      id: crypto.randomUUID(),
      name: f.name.replace(/\.[^.]+$/, ''),
      url: data.publicUrl,
      isStart: currentProp.scenes.length === 0,
      hotspots: []
    });
  }
  e.target.value = '';
  loadScene(currentProp.scenes.length - 1);
};

$('btn-save-studio').onclick = async () => {
  if (!user || !currentProp) return;
  const cover = currentProp.scenes[0]?.url || null;
  const { error } = await sb.from('properties').update({
    scenes: currentProp.scenes,
    cover_url: cover,
    updated_at: new Date().toISOString()
  }).eq('id', currentProp.id);
  showToast(error ? error.message : 'Visite et hotspots enregistrés.');
};

$('btn-share-tour').onclick = async () => {
  const u = `${location.origin}${location.pathname}?tour=${currentProp.id}`;
  await navigator.clipboard.writeText(u);
  showToast('Lien visite copié.');
};

// Auth & CRUD
$('btn-open-login').onclick = () => $('modal-login').classList.remove('hidden');
$('btn-cancel-login').onclick = () => $('modal-login').classList.add('hidden');
$('form-login').onsubmit = async (e) => {
  e.preventDefault();
  const { data, error } = await sb.auth.signInWithPassword({ email: $('login-email').value, password: $('login-password').value });
  if (error) return showToast(error.message);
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
  if (error) return showToast(error.message);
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
