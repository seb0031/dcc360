import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const SUPABASE_URL = 'https://oaypbtsibijtakcmevqv.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_6LYfD1GhWHN44w0OVgKN-g_Em0yY3Gc';
const configured = SUPABASE_URL.startsWith('https://') && !SUPABASE_URL.includes('VOTRE_') && !SUPABASE_ANON_KEY.includes('VOTRE_');
const db = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = id => document.getElementById(id);
let currentUser = null, editingScenes = [], renderer, scene, camera, mesh, raf, currentTexture = null;
let activeProperty = null, activeScene = 0, isTourEditor = false, hsTool = 'pan', selectedHsId = null, draggingHsId = null;
let lon = 0, lat = 0, isPointerDown = false, pointerMoved = false, px = 0, py = 0;

$('year').textContent = new Date().getFullYear();

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}
function money(v) { return v ? new Intl.NumberFormat('fr-FR').format(v) + ' €' : 'Prix sur demande'; }
function esc(s = '') { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

$('adminOpen').onclick = () => { openModal('adminModal'); if (!configured) toast('Configurez Supabase en suivant le fichier README.'); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeModal(b.dataset.close));

$('loginForm').onsubmit = async e => {
  e.preventDefault();
  if (!db) { $('loginError').textContent = 'Configuration Supabase manquante.'; return; }
  const { data, error } = await db.auth.signInWithPassword({ email: $('loginEmail').value, password: $('loginPassword').value });
  if (error) { $('loginError').textContent = error.message; return; }
  currentUser = data.user;
  showDashboard();
};

$('logout').onclick = async () => {
  await db.auth.signOut();
  currentUser = null;
  $('dashboardView').classList.add('hidden');
  $('loginView').classList.remove('hidden');
};

async function restoreSession() {
  if (!db) return;
  const { data } = await db.auth.getSession();
  if (data.session) { currentUser = data.session.user; showDashboard(); }
}
restoreSession();

function showDashboard() {
  $('loginView').classList.add('hidden');
  $('dashboardView').classList.remove('hidden');
  loadAdmin();
}

async function getProperties(publishedOnly = false) {
  if (!db) return [];
  let q = db.from('properties').select('*').order('created_at', { ascending: false });
  if (publishedOnly) q = q.eq('published', true);
  const { data, error } = await q;
  if (error) { toast(error.message); return []; }
  return data || [];
}

async function loadPublic() {
  const items = await getProperties(true);
  $('listingCount').textContent = `${items.length} visite${items.length > 1 ? 's' : ''}`;
  $('propertyGrid').innerHTML = items.length
    ? items.map(p => `<article class="property-card" data-tour="${p.id}"><div class="property-image">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="">` : ''}<span class="tour-chip">VISITE 360°</span></div><div class="property-content"><h3>${esc(p.title)}</h3><p>${esc(p.city)} · ${p.area ? `${p.area} m²` : ''}</p><div class="property-meta"><b class="property-price">${money(p.price)}</b><span>Explorer ↗</span></div></div></article>`).join('')
    : '<div class="empty-state">Aucune visite virtuelle publiée pour le moment.</div>';
  document.querySelectorAll('[data-tour]').forEach(el => el.onclick = () => openTour(el.dataset.tour, false));
}

async function loadAdmin() {
  const items = await getProperties();
  $('adminList').innerHTML = items.length
    ? items.map(p => `<div class="admin-row"><div><b>${esc(p.title)}</b><small>${esc(p.city)} · ${(p.scenes || []).length} pièce(s) · ${p.published ? 'Publié' : 'Brouillon'}</small></div><div class="admin-actions"><button class="btn btn-outline" data-edit="${p.id}">Modifier</button><button class="btn btn-outline" data-hs="${p.id}">Hotspots 360°</button><button class="btn btn-outline" data-pub="${p.id}" data-state="${p.published}">${p.published ? 'Dépublier' : 'Publier'}</button><button class="btn btn-outline" data-del="${p.id}">Supprimer</button></div></div>`).join('')
    : '<p>Aucun bien enregistré.</p>';
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editProperty(b.dataset.edit));
  document.querySelectorAll('[data-hs]').forEach(b => b.onclick = () => { closeModal('adminModal'); openTour(b.dataset.hs, true); });
  document.querySelectorAll('[data-pub]').forEach(b => b.onclick = () => togglePublish(b.dataset.pub, b.dataset.state === 'true'));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deleteProperty(b.dataset.del));
}

$('newProperty').onclick = () => { resetEditor(); $('editor').classList.remove('hidden'); };
$('cancelEdit').onclick = () => $('editor').classList.add('hidden');

function resetEditor() {
  $('propertyForm').reset();
  $('propertyId').value = '';
  editingScenes = [];
  renderScenes();
  $('editorTitle').textContent = 'Nouveau bien';
  $('saveMessage').textContent = '';
}

async function editProperty(id) {
  const { data, error } = await db.from('properties').select('*').eq('id', id).single();
  if (error) return toast(error.message);
  $('propertyId').value = data.id;
  $('pTitle').value = data.title;
  $('pPrice').value = data.price || '';
  $('pCity').value = data.city;
  $('pArea').value = data.area || '';
  $('pDescription').value = data.description || '';
  editingScenes = (data.scenes || []).map(s => ({ ...s, hotspots: Array.isArray(s.hotspots) ? s.hotspots : [] }));
  renderScenes();
  $('editorTitle').textContent = 'Modifier le bien';
  $('editor').classList.remove('hidden');
}

$('panoramaFiles').onchange = async e => {
  const files = [...e.target.files];
  if (!files.length) return;
  for (const f of files) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { toast('Format non accepté : ' + f.name); continue; }
    if (f.size > 35 * 1024 * 1024) { toast('Image > 35 Mo : ' + f.name); continue; }
    const safe = f.name.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
    const path = `${currentUser.id}/${crypto.randomUUID()}-${safe}`;
    const { error } = await db.storage.from('panoramas').upload(path, f, { upsert: false, contentType: f.type });
    if (error) { toast('Échec import : ' + error.message); continue; }
    const { data } = db.storage.from('panoramas').getPublicUrl(path);
    editingScenes.push({ id: crypto.randomUUID(), name: f.name.replace(/\.[^.]+$/, ''), url: data.publicUrl, hotspots: [] });
  }
  renderScenes();
  e.target.value = '';
};

function renderScenes() {
  $('sceneList').innerHTML = editingScenes.map((s, i) => `<div class="scene-row"><img src="${esc(s.url)}" alt=""><span><b>${esc(s.name)}</b><br><small>Pièce ${i + 1} · ${(s.hotspots || []).length} hotspot(s)</small></span><button type="button" data-scene-name="${s.id}">Renommer</button><button type="button" data-scene-del="${s.id}">Retirer</button></div>`).join('') || '<p class="hint">Aucun panorama ajouté.</p>';
  document.querySelectorAll('[data-scene-del]').forEach(b => b.onclick = () => { editingScenes = editingScenes.filter(s => s.id !== b.dataset.sceneDel); renderScenes(); });
  document.querySelectorAll('[data-scene-name]').forEach(b => b.onclick = () => {
    const s = editingScenes.find(x => x.id === b.dataset.sceneName);
    const n = prompt('Nom de la pièce :', s.name);
    if (n?.trim()) { s.name = n.trim(); renderScenes(); }
  });
}

$('propertyForm').onsubmit = async e => {
  e.preventDefault();
  if (!db) return;
  const id = $('propertyId').value;
  const record = {
    title: $('pTitle').value.trim(),
    price: Number($('pPrice').value) || null,
    city: $('pCity').value.trim(),
    area: Number($('pArea').value) || null,
    description: $('pDescription').value.trim(),
    scenes: editingScenes,
    cover_url: editingScenes[0]?.url || null,
    updated_at: new Date().toISOString()
  };
  if (!record.scenes.length) return toast('Ajoutez au moins un panorama.');
  const res = id
    ? await db.from('properties').update(record).eq('id', id)
    : await db.from('properties').insert({ ...record, owner_id: currentUser.id });
  if (res.error) return toast(res.error.message);
  toast('Bien enregistré.');
  $('editor').classList.add('hidden');
  await loadAdmin();
  await loadPublic();
};

async function togglePublish(id, state) {
  const { error } = await db.from('properties').update({ published: !state }).eq('id', id);
  if (error) toast(error.message);
  else { toast(state ? 'Visite dépubliée.' : 'Visite publiée.'); loadAdmin(); loadPublic(); }
}

async function deleteProperty(id) {
  if (!confirm('Supprimer définitivement ce bien ?')) return;
  const { error } = await db.from('properties').delete().eq('id', id);
  if (error) toast(error.message);
  else { loadAdmin(); loadPublic(); }
}

// --- VISITE 360° + HOTSPOTS ---
function ensureHotspotUi() {
  if (!$('hotspotLayer')) {
    const layer = document.createElement('div');
    layer.id = 'hotspotLayer';
    layer.className = 'hotspot-layer';
    $('viewer').appendChild(layer);
  }
  if (!$('hsToolbar')) {
    const bar = document.createElement('div');
    bar.id = 'hsToolbar';
    bar.className = 'hs-toolbar hidden';
    bar.innerHTML = `
      <button type="button" data-hst="pan" class="active">Explorer</button>
      <button type="button" data-hst="nav">+ Flèche pièce</button>
      <button type="button" data-hst="info">+ Point info</button>
      <button type="button" id="hsEditSelected" disabled>Modifier</button>
      <button type="button" id="hsDelSelected" disabled>Supprimer</button>
      <button type="button" id="hsSaveTour" class="primary">Enregistrer visite</button>
    `;
    $('tourModal').insertBefore(bar, $('tourModal').querySelector('.tour-bottom'));
    bar.querySelectorAll('[data-hst]').forEach(btn => btn.onclick = () => setHsTool(btn.dataset.hst));
    $('hsEditSelected').onclick = editSelectedHotspot;
    $('hsDelSelected').onclick = deleteSelectedHotspot;
    $('hsSaveTour').onclick = saveTourHotspots;
  }
}

function setHsTool(t) {
  hsTool = t;
  document.querySelectorAll('#hsToolbar [data-hst]').forEach(b => b.classList.toggle('active', b.dataset.hst === t));
  $('viewer').classList.toggle('placing', t === 'nav' || t === 'info');
  if (t !== 'pan') toast(t === 'nav' ? 'Cliquez sur la pièce pour placer une flèche.' : 'Cliquez sur la pièce pour placer un point info.');
}

function syncHotspotButtons() {
  const hasSel = Boolean(selectedHsId);
  if ($('hsEditSelected')) $('hsEditSelected').disabled = !hasSel;
  if ($('hsDelSelected')) $('hsDelSelected').disabled = !hasSel;
}

function yawPitchToVec(yaw, pitch) {
  const phi = THREE.MathUtils.degToRad(90 - pitch);
  const theta = THREE.MathUtils.degToRad(yaw);
  return new THREE.Vector3(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
}

function vecToYawPitch(vec) {
  const v = vec.clone().normalize();
  return {
    pitch: 90 - THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(v.y, -1, 1))),
    yaw: THREE.MathUtils.radToDeg(Math.atan2(v.z, v.x))
  };
}

function renderHotspots() {
  const layer = $('hotspotLayer');
  if (!layer || !renderer || !camera || !activeProperty) return;
  const sc = activeProperty.scenes?.[activeScene];
  const list = sc?.hotspots || [];
  layer.innerHTML = '';
  const w = layer.clientWidth, h = layer.clientHeight;

  list.forEach(hs => {
    const p = yawPitchToVec(hs.yaw, hs.pitch).project(camera);
    if (p.z > 1) return;
    const x = (p.x * 0.5 + 0.5) * w;
    const y = (-p.y * 0.5 + 0.5) * h;

    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = `hs-pin ${hs.type} ${hs.id === selectedHsId ? 'selected' : ''}`;
    pin.style.left = `${x}px`;
    pin.style.top = `${y}px`;
    pin.textContent = hs.type === 'nav' ? `↗ ${hs.label || 'Pièce'}` : `ⓘ ${hs.label || 'Info'}`;

    pin.onpointerdown = e => {
      e.stopPropagation();
      selectedHsId = hs.id;
      syncHotspotButtons();
      if (isTourEditor && currentUser) draggingHsId = hs.id;
    };

    pin.onclick = e => {
      e.stopPropagation();
      if (draggingHsId) return;
      if (hs.type === 'nav' && hs.targetSceneId) {
        const idx = (activeProperty.scenes || []).findIndex(s => s.id === hs.targetSceneId);
        if (idx >= 0) selectScene(idx);
        else toast('Pièce cible introuvable.');
      } else if (hs.type === 'info') {
        $('tourInfo').textContent = `${hs.label || 'Information'} — ${hs.description || ''}`;
        $('tourInfo').classList.remove('hidden');
      }
    };
    layer.appendChild(pin);
  });
}

function editSelectedHotspot() {
  const sc = activeProperty?.scenes?.[activeScene];
  const hs = sc?.hotspots?.find(h => h.id === selectedHsId);
  if (!hs) return;
  const label = prompt('Libellé / Titre :', hs.label || '');
  if (label !== null && label.trim()) hs.label = label.trim();
  if (hs.type === 'nav') {
    const names = (activeProperty.scenes || []).map((s, i) => `${i + 1}: ${s.name}`).join('\n');
    const pick = prompt(`Numéro de la pièce cible :\n${names}`, String((activeProperty.scenes || []).findIndex(s => s.id === hs.targetSceneId) + 1));
    const idx = Number(pick) - 1;
    if (activeProperty.scenes?.[idx]) hs.targetSceneId = activeProperty.scenes[idx].id;
  } else {
    const desc = prompt('Description :', hs.description || '');
    if (desc !== null) hs.description = desc.trim();
  }
  renderHotspots();
}

function deleteSelectedHotspot() {
  const sc = activeProperty?.scenes?.[activeScene];
  if (!sc || !selectedHsId) return;
  sc.hotspots = (sc.hotspots || []).filter(h => h.id !== selectedHsId);
  selectedHsId = null;
  syncHotspotButtons();
  renderHotspots();
}

async function saveTourHotspots() {
  if (!db || !currentUser || !activeProperty) return toast('Connectez-vous en administrateur.');
  const { error } = await db.from('properties').update({
    scenes: activeProperty.scenes || [],
    updated_at: new Date().toISOString()
  }).eq('id', activeProperty.id);
  if (error) return toast(error.message);
  toast('Visite et hotspots enregistrés.');
  await loadAdmin();
}

function selectScene(idx) {
  activeScene = idx;
  selectedHsId = null;
  syncHotspotButtons();
  document.querySelectorAll('[data-scene]').forEach((b, i) => b.classList.toggle('active', i === idx));
  setTexture(activeProperty.scenes[idx].url);
}

async function openTour(id, editorMode = false) {
  const { data, error } = await db.from('properties').select('*').eq('id', id).single();
  if (error || !data) return toast('Visite introuvable.');
  activeProperty = { ...data, scenes: (data.scenes || []).map(s => ({ ...s, hotspots: Array.isArray(s.hotspots) ? s.hotspots : [] })) };
  if (!activeProperty.scenes.length) return toast('Aucun panorama sur ce bien.');

  isTourEditor = Boolean(editorMode && currentUser);
  activeScene = 0;
  selectedHsId = null;
  $('tourTitle').textContent = activeProperty.title;
  $('tourSubtitle').textContent = `${activeProperty.city} · ${money(activeProperty.price)}`;
  $('tourInfo').textContent = activeProperty.description || '';
  $('tourInfo').classList.toggle('hidden', !activeProperty.description);
  $('tourModal').classList.remove('hidden');

  ensureHotspotUi();
  $('hsToolbar').classList.toggle('hidden', !isTourEditor);
  setHsTool('pan');
  syncHotspotButtons();

  $('sceneButtons').innerHTML = activeProperty.scenes.map((s, i) => `<button data-scene="${i}" class="${i === 0 ? 'active' : ''}">${esc(s.name)}</button>`).join('');
  document.querySelectorAll('[data-scene]').forEach(b => b.onclick = () => selectScene(Number(b.dataset.scene)));
  initViewer(activeProperty.scenes[0].url);
}

function initViewer(url) {
  const host = $('viewer');
  if (renderer) { cancelAnimationFrame(raf); renderer.dispose(); }
  host.innerHTML = '<div id="viewerLoading">Chargement de la visite…</div>';
  ensureHotspotUi();

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, host.clientWidth / host.clientHeight, 0.1, 1100);
  camera.position.set(0, 0, 0.1);
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  host.appendChild(renderer.domElement);

  const geometry = new THREE.SphereGeometry(500, 60, 40);
  geometry.scale(-1, 1, 1);
  mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  scene.add(mesh);

  lon = 0; lat = 0;
  const el = renderer.domElement;

  const raycastSphere = e => {
    const rect = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(mesh)[0];
    return hit ? vecToYawPitch(hit.point) : null;
  };

  el.onpointerdown = e => {
    isPointerDown = true; pointerMoved = false; px = e.clientX; py = e.clientY;
    el.setPointerCapture(e.pointerId);
  };
  el.onpointermove = e => {
    if (draggingHsId && isTourEditor) {
      const yp = raycastSphere(e);
      if (yp) {
        const hs = activeProperty.scenes[activeScene].hotspots.find(h => h.id === draggingHsId);
        if (hs) { hs.yaw = yp.yaw; hs.pitch = yp.pitch; }
      }
      return;
    }
    if (!isPointerDown) return;
    const dx = e.clientX - px, dy = e.clientY - py;
    if (Math.hypot(dx, dy) > 4) pointerMoved = true;
    lon -= dx * 0.15;
    lat = Math.max(-85, Math.min(85, lat + dy * 0.15));
    px = e.clientX; py = e.clientY;
  };
  el.onpointerup = e => {
    if (draggingHsId) { draggingHsId = null; isPointerDown = false; return; }
    if (!isPointerDown) return;
    isPointerDown = false;
    if (!pointerMoved && isTourEditor && (hsTool === 'nav' || hsTool === 'info')) {
      const yp = raycastSphere(e);
      if (!yp) return;
      const sc = activeProperty.scenes[activeScene];
      sc.hotspots = sc.hotspots || [];
      const nextScene = activeProperty.scenes[(activeScene + 1) % activeProperty.scenes.length];
      const newHs = {
        id: crypto.randomUUID(),
        type: hsTool,
        yaw: yp.yaw,
        pitch: yp.pitch,
        label: hsTool === 'nav' ? (nextScene?.name || 'Pièce suivante') : 'Point info',
        targetSceneId: nextScene?.id || '',
        description: ''
      };
      sc.hotspots.push(newHs);
      selectedHsId = newHs.id;
      syncHotspotButtons();
      setHsTool('pan');
      editSelectedHotspot();
    }
  };
  el.onwheel = e => {
    camera.fov = Math.max(35, Math.min(100, camera.fov + e.deltaY * 0.03));
    camera.updateProjectionMatrix();
  };

  setTexture(url);
  const animate = () => {
    raf = requestAnimationFrame(animate);
    const phi = THREE.MathUtils.degToRad(90 - lat), theta = THREE.MathUtils.degToRad(lon);
    camera.lookAt(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
    renderer.render(scene, camera);
    renderHotspots();
  };
  animate();

  window.onresize = () => {
    if (!renderer) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
  };
}

function setTexture(url) {
  if ($('viewerLoading')) $('viewerLoading').classList.remove('hidden');
  new THREE.TextureLoader().load(url, t => {
    t.colorSpace = THREE.SRGBColorSpace;
    if (currentTexture) currentTexture.dispose();
    currentTexture = t;
    if (mesh) { mesh.material.map = t; mesh.material.needsUpdate = true; }
    if ($('viewerLoading')) $('viewerLoading').classList.add('hidden');
  }, undefined, () => {
    if ($('viewerLoading')) $('viewerLoading').textContent = 'Impossible de charger ce panorama.';
  });
}

$('closeTour').onclick = () => {
  $('tourModal').classList.add('hidden');
  if (raf) cancelAnimationFrame(raf);
  if (currentTexture) { currentTexture.dispose(); currentTexture = null; }
  if (renderer) { renderer.dispose(); renderer = null; }
};

$('shareTour').onclick = async () => {
  const u = location.origin + location.pathname + '?tour=' + activeProperty.id;
  if (navigator.share) { try { await navigator.share({ title: activeProperty.title, url: u }); } catch {} }
  else { await navigator.clipboard.writeText(u); toast('Lien copié.'); }
};

async function routeTour() {
  const id = new URLSearchParams(location.search).get('tour');
  if (id) openTour(id, false);
}
loadPublic().then(routeTour);
