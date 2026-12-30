// A small game with the habits real ones have: it reads the clock, keeps a
// timer in case frames stop, takes the keys a note is typed with, locks the
// mouse and opens a pause menu when it loses it.
import * as THREE from 'three';

export const TUNING = { speed: 3, jump: 6, gravity: 18, lamps: 5 };
const renderer = new THREE.WebGLRenderer({ antialias: true });
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
scene.background = new THREE.Color('#26364a');
scene.add(new THREE.HemisphereLight('#ffffff', '#445566', 3));
const box = (name, w, h, d, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color })); m.name = name; return m; };

const ground = box('ground', 40, 0.4, 8, '#8fa3b0'); ground.position.y = -0.2; scene.add(ground);
const hero = new THREE.Group(); hero.name = 'hero'; scene.add(hero);
const coat = box('coat', 0.8, 1.2, 0.5, '#3a7d44'); coat.position.y = 0.6; hero.add(coat);
const head = box('head', 0.5, 0.5, 0.5, '#e8c9a0'); head.position.y = 1.45; hero.add(head);
const wall = box('', 1.6, 1.6, 0.6, '#9c3d2c'); wall.position.set(-3, 0.8, -1); scene.add(wall);
const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshStandardMaterial({ color: '#ffcc55' }), TUNING.lamps); lamps.name = 'lamp';
for (let i = 0; i < TUNING.lamps; i++) lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(2 + i * 1.5, 1, 0)); scene.add(lamps);

const h = { x: 0, y: 0, vy: 0 }, keys = {}; let playing = true, menus = 0, steps = 0, typed = '';
addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey) return; keys[e.code] = true; typed += e.key; e.preventDefault(); if (e.code === 'Space' && h.y === 0) h.vy = TUNING.jump; }, true);
addEventListener('keyup', (e) => { keys[e.code] = false; });
renderer.domElement.addEventListener('mousedown', () => renderer.domElement.requestPointerLock?.()?.catch?.(() => {}));
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { playing = false; menus++; } else playing = true; });
addEventListener('blur', () => { playing = false; });
function size() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', size); size();

function step(dt) {
  steps++; if (!playing) return;
  h.x += ((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0)) * TUNING.speed * dt;
  h.vy -= TUNING.gravity * dt; h.y = Math.max(0, h.y + h.vy * dt); if (h.y === 0) h.vy = 0;
  hero.position.set(h.x, h.y, 0); camera.position.set(h.x, 2.2, 8); camera.lookAt(h.x, 1, 0);
}
let last = performance.now(), lastFrame = Date.now();
(function loop() { requestAnimationFrame(loop); const now = performance.now(); step(Math.min(0.5, (now - last) / 1000)); last = now; lastFrame = Date.now(); renderer.render(scene, camera); })();
setInterval(() => { if (Date.now() - lastFrame > 200) step(0.1); }, 100);

window.game = { h, TUNING, get steps() { return steps; }, get menus() { return menus; }, get typed() { return typed; } };
window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, game: {
  state: () => ({ hero: { x: h.x, y: h.y, vy: h.vy, speed: TUNING.speed, jump: TUNING.jump }, lamps: TUNING.lamps }),
  restore: (s) => { Object.assign(h, { x: s.hero.x, y: s.hero.y, vy: 0 }); step(0); },
} };
