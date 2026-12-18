import * as THREE from 'three';

export interface CharParts {
  group: THREE.Group; body: THREE.Group; head: THREE.Group; torso: THREE.Mesh;
  armL: THREE.Group; armR: THREE.Group; legL: THREE.Group; legR: THREE.Group;
  foreL: THREE.Group; foreR: THREE.Group; shinL: THREE.Group; shinR: THREE.Group;
  hat: THREE.Group | null; crownGlow?: THREE.Mesh;
}
const geoCache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key)!;
}
export function isSharedGeometry(g: THREE.BufferGeometry) {
  for (const v of geoCache.values()) if (v === g) return true;
  return false;
}
export function mat(color: number, rough = 0.65, metal = 0.05) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}
export const PALETTE = [0xe63b2e, 0x2e7de6, 0x35c759, 0xffc400, 0xb44ae0, 0xff7ac8, 0x00c2c7, 0xff8a3d, 0x6b4ae0, 0x2ee6a8];
export const PALETTE_CSS = ['#e63b2e', '#2e7de6', '#35c759', '#ffc400', '#b44ae0', '#ff7ac8', '#00c2c7', '#ff8a3d', '#6b4ae0', '#2ee6a8'];

function limb(r: number, len: number, color: number, shoeColor?: number) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo(`limb-${r}-${len}`, () => new THREE.CapsuleGeometry(r, len, 4, 10)), mat(color, 0.7));
  m.position.y = -len / 2 - r * 0.4; m.castShadow = true; g.add(m);
  if (shoeColor !== undefined) {
    const shoe = new THREE.Mesh(geo('shoe', () => new THREE.SphereGeometry(0.13, 10, 8)), mat(shoeColor, 0.5));
    shoe.scale.set(1, 0.7, 1.5); shoe.position.set(0, -len - r * 0.5, 0.06); shoe.castShadow = true; g.add(shoe);
  }
  return g;
}

export function buildCharacter(color: number, hatId: string, skinTone = 0x2a2320): CharParts {
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);
  const suitMat = mat(color, 0.55);
  const darkMat = mat(0x24262b, 0.6);
  const skinMat = mat(skinTone, 0.55);

  // Torso — chunky capsule hoodie body
  const torso = new THREE.Mesh(geo('torso', () => new THREE.CapsuleGeometry(0.34, 0.42, 6, 14)), suitMat);
  torso.position.y = 0.95; torso.castShadow = true; body.add(torso);
  const belly = new THREE.Mesh(geo('belly', () => new THREE.SphereGeometry(0.33, 14, 10)), suitMat);
  belly.scale.set(1, 0.85, 0.95); belly.position.y = 0.78; belly.castShadow = true; body.add(belly);
  // zipper stripe
  const zip = new THREE.Mesh(geo('zip', () => new THREE.BoxGeometry(0.07, 0.5, 0.03)), mat(0xf2f2f2, 0.4, 0.3));
  zip.position.set(0, 0.95, 0.335); body.add(zip);
  // hips / pants
  const hips = new THREE.Mesh(geo('hips', () => new THREE.CapsuleGeometry(0.3, 0.18, 4, 12)), darkMat);
  hips.position.y = 0.52; hips.castShadow = true; body.add(hips);

  // Head — dark hood/mask with angry eyes (matches reference art)
  const head = new THREE.Group(); head.position.y = 1.48; body.add(head);
  const skull = new THREE.Mesh(geo('head', () => new THREE.SphereGeometry(0.30, 18, 14)), skinMat);
  skull.castShadow = true; head.add(skull);
  const hood = new THREE.Mesh(geo('hood', () => new THREE.SphereGeometry(0.325, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)), suitMat);
  hood.position.y = 0.03; hood.rotation.x = -0.25; head.add(hood);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(geo('eye', () => new THREE.SphereGeometry(0.075, 10, 8)), eyeMat);
    eye.scale.set(1.25, 0.55, 0.4); eye.position.set(s * 0.12, 0.05, 0.27); eye.rotation.z = s * -0.45; head.add(eye);
  }
  const mouth = new THREE.Mesh(geo('mouth', () => new THREE.BoxGeometry(0.16, 0.035, 0.02)), mat(0x111111, 0.5));
  mouth.position.set(0, -0.13, 0.285); mouth.rotation.z = 0.08; head.add(mouth);

  // Arms: shoulder pivot -> upper, elbow fore group -> fist
  function arm(side: number) {
    const shoulder = new THREE.Group(); shoulder.position.set(side * 0.38, 1.22, 0); body.add(shoulder);
    const upper = limb(0.11, 0.26, color); shoulder.add(upper);
    const fore = new THREE.Group(); fore.position.y = -0.38; upper.add(fore);
    const fm = limb(0.095, 0.22, skinTone); fore.add(fm);
    const fist = new THREE.Mesh(geo('fist', () => new THREE.SphereGeometry(0.11, 10, 8)), mat(0xc9976b, 0.6));
    fist.position.y = -0.36; fist.castShadow = true; fore.add(fist);
    (fore as any).__fist = fist;
    return { shoulder, fore, fistMesh: fist };
  }
  const aL = arm(-1), aR = arm(1);

  // Legs
  function leg(side: number) {
    const hip = new THREE.Group(); hip.position.set(side * 0.16, 0.5, 0); body.add(hip);
    const thigh = limb(0.13, 0.24, 0x2e3138); hip.add(thigh);
    const shin = new THREE.Group(); shin.position.y = -0.36; thigh.add(shin);
    const sm = limb(0.11, 0.2, 0x2e3138, 0xf2f2f2); shin.add(sm);
    return { hip, shin };
  }
  const lL = leg(-1), lR = leg(1);

  // Hats / unlockable cosmetics
  let hat: THREE.Group | null = null;
  if (hatId !== 'none') {
    hat = new THREE.Group(); hat.position.y = 0.24; head.add(hat);
    if (hatId === 'crown') {
      const gold = mat(0xffc400, 0.3, 0.85);
      const band = new THREE.Mesh(geo('crownband', () => new THREE.CylinderGeometry(0.27, 0.29, 0.18, 12, 1, true)), gold);
      band.castShadow = true; hat.add(band);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(geo('spike', () => new THREE.ConeGeometry(0.07, 0.2, 6)), gold);
        spike.position.set(Math.cos(a) * 0.24, 0.17, Math.sin(a) * 0.24); hat.add(spike);
        if (i === 0) { const gem = new THREE.Mesh(geo('gem', () => new THREE.SphereGeometry(0.06, 8, 8)), mat(0xff3355, 0.2, 0.4)); gem.position.set(0, 0.02, 0.29); hat.add(gem); }
      }
    } else if (hatId === 'cap') {
      const capMat = mat(0x222222, 0.7);
      const dome = new THREE.Mesh(geo('capdome', () => new THREE.SphereGeometry(0.31, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)), capMat);
      hat.add(dome);
      const brim = new THREE.Mesh(geo('capbrim', () => new THREE.CylinderGeometry(0.26, 0.26, 0.03, 14, 1, false, -0.6, 1.2)), capMat);
      brim.position.set(0, 0.02, 0.12); hat.add(brim);
    } else if (hatId === 'cone') {
      const cone = new THREE.Mesh(geo('partycone', () => new THREE.ConeGeometry(0.24, 0.5, 12)), mat(0xff6a00, 0.5));
      cone.position.y = 0.18; cone.castShadow = true; hat.add(cone);
      const stripe = new THREE.Mesh(geo('conestripe', () => new THREE.CylinderGeometry(0.16, 0.19, 0.1, 12)), mat(0xffffff, 0.5));
      stripe.position.y = 0.12; hat.add(stripe);
    } else if (hatId === 'halo') {
      const halo = new THREE.Mesh(geo('halo', () => new THREE.TorusGeometry(0.2, 0.035, 8, 20)), new THREE.MeshStandardMaterial({ color: 0xffe97a, emissive: 0xffcc33, emissiveIntensity: 0.9, roughness: 0.3 }));
      halo.rotation.x = Math.PI / 2; halo.position.y = 0.38; hat.add(halo);
    } else if (hatId === 'mohawk') {
      for (let i = 0; i < 5; i++) {
        const fin = new THREE.Mesh(geo('mohawkfin', () => new THREE.BoxGeometry(0.05, 0.22, 0.1)), mat(0xff2e88, 0.4));
        fin.position.set(0, 0.3, -0.2 + i * 0.1); fin.rotation.x = (i - 2) * 0.12; hat.add(fin);
      }
    } else if (hatId === 'horns') {
      const hm = mat(0xf5ead6, 0.4);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(geo('horn', () => new THREE.ConeGeometry(0.08, 0.32, 8)), hm);
        horn.position.set(s * 0.22, 0.22, 0); horn.rotation.z = s * -0.5; hat.add(horn);
      }
    } else if (hatId === 'party') {
      const c = new THREE.Mesh(geo('partyhat', () => new THREE.ConeGeometry(0.2, 0.42, 12)), mat(0x7a3cff, 0.5));
      c.position.y = 0.2; hat.add(c);
      const pom = new THREE.Mesh(geo('pom', () => new THREE.SphereGeometry(0.09, 10, 8)), mat(0xffd23f, 0.6));
      pom.position.y = 0.42; hat.add(pom);
    }
  }
  return { group, body, head, torso, armL: aL.shoulder, armR: aR.shoulder, legL: lL.hip, legR: lR.hip, foreL: aL.fore, foreR: aR.fore, shinL: lL.shin, shinR: lR.shin, hat };
}

export function buildWeaponMesh(kind: string): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'pan') {
    const metal = mat(0x3a3f46, 0.35, 0.8);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.06, 20), metal); disc.castShadow = true; g.add(disc);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.4), mat(0x8a5a2b, 0.6)); handle.position.z = -0.38; g.add(handle);
  } else if (kind === 'hammer') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.75, 10), mat(0x9c6b34, 0.6)); handle.rotation.x = Math.PI / 2; g.add(handle);
    const headM = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.22), mat(0x5a6068, 0.35, 0.85)); headM.position.z = 0.38; headM.castShadow = true; g.add(headM);
  } else if (kind === 'chicken') {
    const yellow = mat(0xffd23f, 0.6);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), yellow); b.scale.set(1, 1.25, 0.85); b.castShadow = true; g.add(b);
    const headC = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), yellow); headC.position.set(0, 0.22, 0.05); g.add(headC);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 8), mat(0xff7a00, 0.5)); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.22, 0.18); g.add(beak);
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.12), mat(0xff3355, 0.5)); comb.position.set(0, 0.33, 0.03); g.add(comb);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 8), yellow); tail.position.set(0, 0.1, -0.16); tail.rotation.x = -0.9; g.add(tail);
  } else if (kind === 'cone') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 14), mat(0xff5a00, 0.55)); cone.castShadow = true; g.add(cone);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.12, 14), mat(0xffffff, 0.5)); stripe.position.y = 0.02; g.add(stripe);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), mat(0xcc4400, 0.6)); base.position.y = -0.28; g.add(base);
  } else if (kind === 'lid') {
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 20), mat(0xb9c0c8, 0.25, 0.9)); lid.castShadow = true; g.add(lid);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0x222222, 0.4)); knob.position.y = 0.06; g.add(knob);
  } else if (kind === 'plank') {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.3), mat(0xb08348, 0.7)); p.castShadow = true; g.add(p);
  } else if (kind === 'bat') {
    const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.85, 10), mat(0xe8c98a, 0.55)); bat.rotation.x = Math.PI / 2; bat.castShadow = true; g.add(bat);
  } else if (kind === 'cart') {
    const wire = mat(0xaeb6bf, 0.3, 0.8);
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.95), new THREE.MeshStandardMaterial({ color: 0xaeb6bf, roughness: 0.35, metalness: 0.7, wireframe: true }));
    basket.castShadow = true; g.add(basket);
    const solidBase = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.04, 0.9), wire); solidBase.position.y = -0.24; g.add(solidBase);
    for (const sx of [-0.28, 0.28]) for (const sz of [-0.38, 0.38]) {
      const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mat(0x222222, 0.5));
      wheel.position.set(sx, -0.36, sz); g.add(wheel);
    }
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), mat(0xe63b2e, 0.4));
    handle.rotation.z = Math.PI / 2; handle.position.set(0, 0.18, -0.55); g.add(handle);
  } else if (kind === 'can') {
    const canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.75, 16, 1, true), mat(0x8f979f, 0.3, 0.85));
    canBody.castShadow = true; g.add(canBody);
  }
  return g;
}
