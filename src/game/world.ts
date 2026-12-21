// Builds the static arena: renderer, sky, light, ground, cover, props and the post-processing chain.
import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import skyAsset from "@/assets/game/kloofendal_48d_partly_cloudy_puresky_2k.hdr.asset.json";
import sandD from "@/assets/game/gravelly_sand_diff_1k.jpg.asset.json";
import sandN from "@/assets/game/gravelly_sand_nor_gl_1k.jpg.asset.json";
import sandR from "@/assets/game/gravelly_sand_rough_1k.jpg.asset.json";
import concD from "@/assets/game/concrete_wall_008_diff_1k.jpg.asset.json";
import concN from "@/assets/game/concrete_wall_008_nor_gl_1k.jpg.asset.json";
import concR from "@/assets/game/concrete_wall_008_rough_1k.jpg.asset.json";
import metalD from "@/assets/game/rusty_metal_02_diff_1k.jpg.asset.json";
import metalN from "@/assets/game/rusty_metal_02_nor_gl_1k.jpg.asset.json";
import metalR from "@/assets/game/rusty_metal_02_rough_1k.jpg.asset.json";
import { HALF, MAP, WALLS, type Box, type BoxKind } from "./config";

const FOG = 0xb7c3cf;
const SUN_OFFSET = new THREE.Vector3(38, 60, 26);
const CONTAINER_COLORS = [0x2f7f86, 0xa8452e, 0xc79a2b, 0x34507c, 0x6b7a3a];
const CRATE_COLORS = [0x6f7b4a, 0x7d8456, 0x5d6a3f];

export interface World {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  sun: THREE.DirectionalLight;
  dust: THREE.Points;
  resize(): void;
  focus(x: number, z: number): void;
  dispose(): void;
}

function boxGeometry(b: Box, tile: number, color: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(b.w, b.h, b.d);
  const uv = g.getAttribute("uv");
  // face order: +x, -x, +y, -y, +z, -z; four vertices each
  const dims: Array<[number, number]> = [[b.d, b.h], [b.d, b.h], [b.w, b.d], [b.w, b.d], [b.w, b.h], [b.w, b.h]];
  for (let f = 0; f < 6; f++) {
    const dim = dims[f];
    if (!dim) continue;
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dim[0]) / tile, (uv.getY(i) * dim[1]) / tile);
    }
  }
  const n = g.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.translate(b.x, b.h / 2, b.z);
  return g;
}

export async function buildWorld(container: HTMLElement, onProgress: (p: number) => void): Promise<World> {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = "block";
  container.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG);
  scene.fog = new THREE.Fog(FOG, 45, 190);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.15, 200);
  camera.rotation.order = "YXZ";

  const sun = new THREE.DirectionalLight(0xfff1dc, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.05;
  sun.shadow.bias = -0.0002;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 180 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);

  let done = 0;
  const total = 10;
  const tick = () => onProgress(++done / (total + 3));
  const tl = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const tex = async (url: string, srgb: boolean, rx: number, ry: number) => {
    const t = await tl.loadAsync(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = Math.min(8, maxAniso);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    tick();
    return t;
  };
  const [sky, gd, gn, gr, cd, cn, cr, md, mn, mr] = await Promise.all([
    new HDRLoader().loadAsync(skyAsset.url).then((t) => (tick(), t)),
    tex(sandD.url, true, 110, 110), tex(sandN.url, false, 110, 110), tex(sandR.url, false, 110, 110),
    tex(concD.url, true, 1, 1), tex(concN.url, false, 1, 1), tex(concR.url, false, 1, 1),
    tex(metalD.url, true, 1, 1), tex(metalN.url, false, 1, 1), tex(metalR.url, false, 1, 1),
  ]);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.environment = sky;
  scene.environmentIntensity = 0.5;
  scene.backgroundIntensity = 0.9;

  // Ground: one textured plane running out into the fog.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(440, 440),
    new THREE.MeshStandardMaterial({ map: gd, normalMap: gn, roughnessMap: gr, color: 0xd9cdb8 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Cover: one merged mesh per material.
  const mats: Record<BoxKind, THREE.MeshStandardMaterial> = {
    concrete: new THREE.MeshStandardMaterial({ map: cd, normalMap: cn, roughnessMap: cr, vertexColors: true }),
    container: new THREE.MeshStandardMaterial({ map: md, normalMap: mn, roughnessMap: mr, vertexColors: true, metalness: 0.35 }),
    crate: new THREE.MeshStandardMaterial({ map: md, normalMap: mn, roughnessMap: mr, vertexColors: true, metalness: 0.15 }),
  };
  const byKind: Record<BoxKind, THREE.BufferGeometry[]> = { concrete: [], container: [], crate: [] };
  const col = new THREE.Color();
  [...MAP, ...WALLS].forEach((b, i) => {
    if (b.kind === "container") col.setHex(CONTAINER_COLORS[i % CONTAINER_COLORS.length] ?? 0x2f7f86).multiplyScalar(1.5);
    else if (b.kind === "crate") col.setHex(CRATE_COLORS[i % CRATE_COLORS.length] ?? 0x6f7b4a).multiplyScalar(1.7);
    else col.setScalar(0.82 + ((i * 37) % 10) / 55);
    byKind[b.kind].push(boxGeometry(b, b.kind === "concrete" ? 3 : 2.4, col));
  });
  const disposables: Array<{ dispose(): void }> = [sky, gd, gn, gr, cd, cn, cr, md, mn, mr, ground.geometry, ground.material as THREE.Material];
  (Object.keys(byKind) as BoxKind[]).forEach((k) => {
    const merged = mergeGeometries(byKind[k]);
    byKind[k].forEach((g) => g.dispose());
    const m = new THREE.Mesh(merged, mats[k]);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    disposables.push(merged, mats[k]);
  });

  // Hazard stripes on top of the perimeter wall and the bunker roof edge (emissive so they glow slightly).
  const stripeCanvas = document.createElement("canvas");
  stripeCanvas.width = 128;
  stripeCanvas.height = 32;
  const sg = stripeCanvas.getContext("2d");
  if (sg) {
    sg.fillStyle = "#16181b";
    sg.fillRect(0, 0, 128, 32);
    sg.fillStyle = "#f2b01e";
    for (let i = -32; i < 160; i += 32) {
      sg.beginPath();
      sg.moveTo(i, 32); sg.lineTo(i + 16, 32); sg.lineTo(i + 32, 0); sg.lineTo(i + 16, 0);
      sg.fill();
    }
  }
  const stripeTex = new THREE.CanvasTexture(stripeCanvas);
  stripeTex.colorSpace = THREE.SRGBColorSpace;
  stripeTex.wrapS = THREE.RepeatWrapping;
  const stripeMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.7 });
  const stripeGeos: THREE.BufferGeometry[] = [];
  for (const w of WALLS) {
    const long = Math.max(w.w, w.d);
    const g = new THREE.BoxGeometry(w.w + 0.1, 0.35, w.d + 0.1);
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (long / 3));
    g.translate(w.x, w.h + 0.17, w.z);
    stripeGeos.push(g);
  }
  const stripes = new THREE.Mesh(mergeGeometries(stripeGeos), stripeMat);
  stripeGeos.forEach((g) => g.dispose());
  stripes.castShadow = true;
  scene.add(stripes);
  disposables.push(stripes.geometry, stripeMat, stripeTex);

  // Floodlight towers at the corners: emissive lamp heads that bloom.
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x33383d, roughness: 0.6, metalness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0c8, emissiveIntensity: 3 });
  const poleGeos: THREE.BufferGeometry[] = [];
  const lampGeos: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (HALF + 3);
      const pz = sz * (HALF + 3);
      const pole = new THREE.CylinderGeometry(0.22, 0.3, 14, 8);
      pole.translate(px, 7, pz);
      const head = new THREE.BoxGeometry(2.6, 0.5, 1.1);
      head.rotateY(Math.atan2(sx, sz));
      head.translate(px, 14.2, pz);
      poleGeos.push(pole, head);
      const lamp = new THREE.BoxGeometry(2.2, 0.12, 0.8);
      lamp.rotateY(Math.atan2(sx, sz));
      lamp.translate(px, 13.9, pz);
      lampGeos.push(lamp);
    }
  }
  const poles = new THREE.Mesh(mergeGeometries(poleGeos), poleMat);
  const lamps = new THREE.Mesh(mergeGeometries(lampGeos), lampMat);
  [...poleGeos, ...lampGeos].forEach((g) => g.dispose());
  poles.castShadow = true;
  scene.add(poles, lamps);
  disposables.push(poles.geometry, lamps.geometry, poleMat, lampMat);

  // Scattered stones: one instanced mesh.
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x9a8f7d, roughness: 0.95, flatShading: true });
  const ROCKS = 420;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < ROCKS; i++) {
    const s = 0.05 + rnd() * rnd() * 0.3;
    pos.set((rnd() - 0.5) * 2 * (HALF - 1), s * 0.3, (rnd() - 0.5) * 2 * (HALF - 1));
    e.set(rnd() * 6, rnd() * 6, rnd() * 6);
    scl.set(s, s * (0.5 + rnd() * 0.5), s);
    rocks.setMatrixAt(i, mtx.compose(pos, q.setFromEuler(e), scl));
  }
  rocks.castShadow = rocks.receiveShadow = true;
  scene.add(rocks);
  disposables.push(rockGeo, rockMat);

  // Drifting dust in the light.
  const DUST = 500;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) dustPos.set([(rnd() - 0.5) * 60, rnd() * 9, (rnd() - 0.5) * 60], i * 3);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xfff2d6, size: 0.06, transparent: true, opacity: 0.45, depthWrite: false });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);
  disposables.push(dustGeo, dustMat);

  // Post-processing: bloom on what is brighter than white, then tone mapping.
  const size = new THREE.Vector2(1, 1);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(size, 0.35, 0.5, 1);
  composer.addPass(bloom);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  composer.addPass(new OutputPass());

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

  const focus = (x: number, z: number) => {
    sun.position.set(x + SUN_OFFSET.x, SUN_OFFSET.y, z + SUN_OFFSET.z);
    sun.target.position.set(x, 0, z);
    sun.target.updateMatrixWorld();
    dust.position.set(x, 0, z);
  };
  focus(0, 0);

  return {
    renderer, scene, camera, composer, sun, dust, resize, focus,
    dispose() {
      disposables.forEach((d) => d.dispose());
      target.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
