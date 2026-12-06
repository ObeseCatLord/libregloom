// Wall sconces with flickering point lights. A few of the lights cast shadows
// (point-light shadows cost six renders each); the rest only light.
import * as T from 'three';

const bracketMaterial = new T.MeshStandardMaterial({ color: '#2a2420', metalness: .6, roughness: .5 });
const flameMaterial = new T.MeshStandardMaterial({ color: '#ffb347', emissive: '#ff8a1a', emissiveIntensity: 3, transparent: true, opacity: .9 });
const coreMaterial = new T.MeshBasicMaterial({ color: '#fff2c0' });
const haloTexture = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,210,140,1)'); r.addColorStop(.35, 'rgba(255,140,40,.45)'); r.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
})();
const haloMaterial = new T.SpriteMaterial({ map: haloTexture, blending: T.AdditiveBlending, depthWrite: false, transparent: true });

interface Torch { light: T.PointLight; flame: T.Mesh; halo: T.Sprite; base: T.Vector3; phase: number; strength: number }

export class Torchlight {
  readonly group = new T.Group();
  private readonly torches: Torch[] = [];

  /** `at` is where the flame burns; `toward` is a point on the floor it faces. */
  add(at: T.Vector3, toward: T.Vector3, castShadow: boolean, strength = 1) {
    const sconce = new T.Group();
    sconce.position.copy(at);
    sconce.lookAt(toward.x, at.y, toward.z);
    const arm = new T.Mesh(new T.BoxGeometry(.06, .06, .32), bracketMaterial);
    arm.position.set(0, -.14, -.12);
    const cup = new T.Mesh(new T.CylinderGeometry(.09, .05, .12, 8), bracketMaterial);
    cup.position.y = -.08;
    const stick = new T.Mesh(new T.CylinderGeometry(.035, .03, .22, 6), new T.MeshStandardMaterial({ color: '#5a3a22' }));
    stick.position.y = -.18;
    const flame = new T.Mesh(new T.ConeGeometry(.11, .38, 8), flameMaterial);
    flame.position.y = .12;
    const core = new T.Mesh(new T.SphereGeometry(.045, 8, 6), coreMaterial);
    core.position.y = .02;
    const halo = new T.Sprite(haloMaterial);
    halo.scale.setScalar(.9);
    halo.position.y = .1;
    sconce.add(arm, cup, stick, flame, core, halo);
    this.group.add(sconce);

    const light = new T.PointLight('#ffa050', 14 * strength, 9, 1.5);
    const base = at.clone().add(toward.clone().sub(at).setY(0).normalize().multiplyScalar(.22));
    light.position.copy(base);
    if (castShadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -.004;
      light.shadow.radius = 3;
      light.shadow.camera.near = .1;
      light.shadow.camera.far = 8;
    }
    this.group.add(light);
    this.torches.push({ light, flame, halo, base, phase: Math.random() * 100, strength });
  }

  clear() {
    this.group.traverse(o => { if (o instanceof T.Mesh) o.geometry.dispose(); });
    for (const t of this.torches) t.light.dispose();
    this.group.clear();
    this.torches.length = 0;
  }

  /** Flicker: layered sines read as fire without per-frame randomness. */
  update(seconds: number) {
    for (const t of this.torches) {
      const s = seconds * 1.0 + t.phase;
      const n = Math.sin(s * 7.3) * .5 + Math.sin(s * 13.1 + 1.7) * .3 + Math.sin(s * 23.7 + .4) * .2;
      t.light.intensity = 14 * t.strength * (.82 + .18 * n);
      t.light.position.set(t.base.x + Math.sin(s * 5.1) * .03, t.base.y + n * .02, t.base.z + Math.cos(s * 4.3) * .03);
      t.flame.scale.set(1 + n * .08, 1 + n * .22, 1 + n * .08);
      t.flame.rotation.y = s * 2;
      t.halo.scale.setScalar(.85 + n * .12);
    }
  }
}
