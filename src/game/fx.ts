// Pooled visual effects: tracers, sparks, muzzle flashes, explosions. Everything is created up front
// so nothing compiles a shader in the middle of a firefight.
import * as THREE from "three";

interface Tracer { mesh: THREE.Mesh; life: number }
interface Blast { mesh: THREE.Mesh; life: number }
interface Flash { mesh: THREE.Mesh; life: number }

const SPARKS = 500;
const UP = new THREE.Vector3(0, 0, 1);

export class Fx {
  private tracers: Tracer[] = [];
  private blasts: Blast[] = [];
  private flashes: Flash[] = [];
  private tIdx = 0;
  private bIdx = 0;
  private fIdx = 0;
  private sparkPos = new Float32Array(SPARKS * 3);
  private sparkVel = new Float32Array(SPARKS * 3);
  private sparkLife = new Float32Array(SPARKS);
  private sIdx = 0;
  private sparks: THREE.Points;
  private light: THREE.PointLight;
  private lightLife = 0;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene) {
    const tGeo = new THREE.BoxGeometry(0.035, 0.035, 1);
    const tMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    tMat.color.setRGB(5, 3.2, 1);
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(tGeo, tMat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      this.tracers.push({ mesh, life: 0 });
    }
    const fGeo = new THREE.IcosahedronGeometry(0.16, 1);
    const fMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    fMat.color.setRGB(6, 3.5, 1.2);
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(fGeo, fMat);
      mesh.visible = false;
      scene.add(mesh);
      this.flashes.push({ mesh, life: 0 });
    }
    const bGeo = new THREE.IcosahedronGeometry(1, 2);
    for (let i = 0; i < 4; i++) {
      const bMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      bMat.color.setRGB(5, 2.4, 0.6);
      const mesh = new THREE.Mesh(bGeo, bMat);
      mesh.visible = false;
      scene.add(mesh);
      this.blasts.push({ mesh, life: 0 });
      this.disposables.push(bMat);
    }
    this.sparkPos.fill(-500);
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.BufferAttribute(this.sparkPos, 3));
    const sMat = new THREE.PointsMaterial({ size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    sMat.color.setRGB(4, 2.4, 0.8);
    this.sparks = new THREE.Points(sGeo, sMat);
    this.sparks.frustumCulled = false;
    scene.add(this.sparks);
    this.light = new THREE.PointLight(0xffb060, 0, 14, 2);
    scene.add(this.light);
    this.disposables.push(tGeo, tMat, fGeo, fMat, bGeo, sGeo, sMat);
  }

  /** Show every pooled effect in front of the camera for one frame so its shader compiles before play. */
  warm(on: boolean, at: THREE.Vector3): void {
    for (const t of this.tracers) { t.mesh.visible = on; t.mesh.position.copy(at); t.life = 0; }
    for (const f of this.flashes) { f.mesh.visible = on; f.mesh.position.copy(at); f.life = 0; }
    for (const b of this.blasts) { b.mesh.visible = on; b.mesh.position.copy(at); b.mesh.scale.setScalar(0.1); b.life = 0; }
    this.light.intensity = on ? 0.01 : 0;
    this.light.position.copy(at);
  }

  tracer(a: readonly [number, number, number], b: readonly [number, number, number]): void {
    const t = this.tracers[this.tIdx];
    this.tIdx = (this.tIdx + 1) % this.tracers.length;
    if (!t) return;
    this.a.set(a[0], a[1], a[2]);
    this.b.set(b[0], b[1], b[2]);
    const len = this.a.distanceTo(this.b);
    if (len < 0.5) return;
    t.mesh.position.copy(this.a).lerp(this.b, 0.5);
    t.mesh.quaternion.setFromUnitVectors(UP, this.b.sub(this.a).normalize());
    t.mesh.scale.set(1, 1, len);
    t.mesh.visible = true;
    t.life = 0.07;
  }

  muzzle(x: number, y: number, z: number): void {
    const f = this.flashes[this.fIdx];
    this.fIdx = (this.fIdx + 1) % this.flashes.length;
    if (!f) return;
    f.mesh.position.set(x, y, z);
    f.mesh.scale.setScalar(0.7 + Math.random() * 0.8);
    f.mesh.visible = true;
    f.life = 0.05;
    this.light.position.set(x, y, z);
    this.light.intensity = 30;
    this.lightLife = 0.06;
  }

  sparksAt(x: number, y: number, z: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const k = this.sIdx * 3;
      this.sIdx = (this.sIdx + 1) % SPARKS;
      this.sparkPos[k] = x;
      this.sparkPos[k + 1] = y;
      this.sparkPos[k + 2] = z;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI - Math.PI / 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.sparkVel[k] = Math.cos(th) * Math.cos(ph) * s;
      this.sparkVel[k + 1] = Math.abs(Math.sin(ph)) * s + 1;
      this.sparkVel[k + 2] = Math.sin(th) * Math.cos(ph) * s;
      this.sparkLife[k / 3] = 0.25 + Math.random() * 0.35;
    }
  }

  explode(x: number, y: number, z: number, radius: number): void {
    const b = this.blasts[this.bIdx];
    this.bIdx = (this.bIdx + 1) % this.blasts.length;
    if (b) {
      b.mesh.position.set(x, y, z);
      b.mesh.userData["radius"] = radius;
      b.mesh.visible = true;
      b.life = 0.45;
    }
    this.sparksAt(x, y + 0.2, z, 90, 14);
    this.light.position.set(x, y + 1, z);
    this.light.intensity = 220;
    this.lightLife = 0.3;
  }

  update(dt: number): void {
    for (const t of this.tracers) {
      if (!t.mesh.visible) continue;
      t.life -= dt;
      if (t.life <= 0) t.mesh.visible = false;
    }
    for (const f of this.flashes) {
      if (!f.mesh.visible) continue;
      f.life -= dt;
      if (f.life <= 0) f.mesh.visible = false;
    }
    for (const b of this.blasts) {
      if (!b.mesh.visible) continue;
      b.life -= dt;
      const k = 1 - Math.max(0, b.life) / 0.45;
      const r = (b.mesh.userData["radius"] as number | undefined) ?? 6;
      b.mesh.scale.setScalar(0.4 + r * 0.75 * Math.sqrt(k));
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * (1 - k);
      if (b.life <= 0) b.mesh.visible = false;
    }
    if (this.lightLife > 0) {
      this.lightLife -= dt;
      if (this.lightLife <= 0) this.light.intensity = 0;
      else this.light.intensity *= Math.exp(-14 * dt);
    }
    let dirty = false;
    for (let i = 0; i < SPARKS; i++) {
      const life = this.sparkLife[i] ?? 0;
      if (life <= 0) continue;
      dirty = true;
      const k = i * 3;
      const nl = life - dt;
      this.sparkLife[i] = nl;
      if (nl <= 0) {
        this.sparkPos[k + 1] = -500;
        continue;
      }
      this.sparkVel[k + 1] = (this.sparkVel[k + 1] ?? 0) - 16 * dt;
      this.sparkPos[k] = (this.sparkPos[k] ?? 0) + (this.sparkVel[k] ?? 0) * dt;
      this.sparkPos[k + 1] = Math.max(0.02, (this.sparkPos[k + 1] ?? 0) + (this.sparkVel[k + 1] ?? 0) * dt);
      this.sparkPos[k + 2] = (this.sparkPos[k + 2] ?? 0) + (this.sparkVel[k + 2] ?? 0) * dt;
    }
    if (dirty) (this.sparks.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
