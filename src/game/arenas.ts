import * as THREE from 'three';
import { mat } from './characters';

export interface PropSpawn { kind: string; pos: [number, number, number]; rotY?: number; }
export interface ArenaDef {
  id: string; name: string; blurb: string; killY: number; sky: number; fog: number;
  groundHalf: number; // approx radius of main platform
  spawnPoints: [number, number, number][];
  props: PropSpawn[];
  hazards: { x: number; z: number; r: number; kind: 'hot' | 'ice' | 'bouncy' }[];
}

export const ARENAS: ArenaDef[] = [
  { id: 'construction', name: 'CRANE CHAOS', blurb: 'Rooftop construction. Mind the edge.', killY: -9, sky: 0x87ceeb, fog: 0xbfd9e8, groundHalf: 13,
    spawnPoints: [[-8, 1.2, -6], [8, 1.2, -6], [-8, 1.2, 6], [8, 1.2, 6], [0, 1.2, -9], [0, 1.2, 9], [-10, 1.2, 0], [10, 1.2, 0]],
    props: [
      { kind: 'hammer', pos: [0, 1.2, 0] }, { kind: 'pan', pos: [-5, 1.2, 3] }, { kind: 'cone', pos: [5, 1.2, -3] },
      { kind: 'can', pos: [6, 1.2, 4] }, { kind: 'plank', pos: [-3, 1.2, -5] }, { kind: 'bat', pos: [3, 1.2, 5] },
      { kind: 'crate', pos: [-9, 1.2, -3] }, { kind: 'crate', pos: [9, 1.2, 3] }, { kind: 'barrel', pos: [0, 1.2, -8] }, { kind: 'barrel', pos: [-6, 1.2, 8] },
    ], hazards: [] },
  { id: 'supermarket', name: 'AISLE OF PAIN', blurb: 'Cleanup on aisle EVERYONE.', killY: -7, sky: 0xd8ecff, fog: 0xe8f2ff, groundHalf: 14,
    spawnPoints: [[-10, 1.2, -8], [10, 1.2, -8], [-10, 1.2, 8], [10, 1.2, 8], [0, 1.2, -10], [0, 1.2, 10], [-11, 1.2, 0], [11, 1.2, 0]],
    props: [
      { kind: 'cart', pos: [0, 1.2, 0] }, { kind: 'chicken', pos: [-4, 1.2, 4] }, { kind: 'lid', pos: [4, 1.2, -4] },
      { kind: 'cone', pos: [6, 1.2, 6] }, { kind: 'pan', pos: [-7, 1.2, -4] }, { kind: 'crate', pos: [8, 1.2, 0] },
      { kind: 'crate', pos: [-8, 1.2, 0] }, { kind: 'barrel', pos: [0, 1.2, 9] },
    ], hazards: [{ x: 0, z: 0, r: 3.2, kind: 'ice' }] },
  { id: 'kitchen', name: 'GIANT KITCHEN', blurb: 'You are appetizers now.', killY: -8, sky: 0xffe8c9, fog: 0xffe0b8, groundHalf: 12,
    spawnPoints: [[-7, 1.2, -5], [7, 1.2, -5], [-7, 1.2, 5], [7, 1.2, 5], [0, 1.2, -8], [0, 1.2, 8], [-9, 1.2, 0], [9, 1.2, 0]],
    props: [
      { kind: 'pan', pos: [0, 1.2, 0] }, { kind: 'chicken', pos: [-4, 1.2, -3] }, { kind: 'lid', pos: [4, 1.2, 3] },
      { kind: 'hammer', pos: [5, 1.2, -5] }, { kind: 'crate', pos: [-8, 1.2, 4] }, { kind: 'barrel', pos: [8, 1.2, -2] },
    ], hazards: [{ x: -6, z: 0, r: 3.4, kind: 'hot' }] },
  { id: 'pirate', name: 'PIRATE PLANK', blurb: 'Walk the plank, landlubbers.', killY: -9, sky: 0x8fd3f4, fog: 0xcfe8f5, groundHalf: 11,
    spawnPoints: [[-6, 1.2, -4], [6, 1.2, -4], [-6, 1.2, 4], [6, 1.2, 4], [0, 1.2, -6], [0, 1.2, 6], [-8, 1.2, 0], [8, 1.2, 0]],
    props: [
      { kind: 'plank', pos: [0, 1.2, 0] }, { kind: 'bat', pos: [-4, 1.2, 3] }, { kind: 'lid', pos: [4, 1.2, -3] },
      { kind: 'cone', pos: [5, 1.2, 4] }, { kind: 'barrel', pos: [-7, 1.2, -2] }, { kind: 'barrel', pos: [7, 1.2, 2] }, { kind: 'crate', pos: [0, 1.2, 5] },
    ], hazards: [{ x: 0, z: 0, r: 2.6, kind: 'bouncy' }] },
  { id: 'skyscraper', name: 'SKY-HIGH SHOWDOWN', blurb: 'One gust from the group chat.', killY: -10, sky: 0x6fb7ff, fog: 0xbcd9f5, groundHalf: 9,
    spawnPoints: [[-5, 1.2, -4], [5, 1.2, -4], [-5, 1.2, 4], [5, 1.2, 4], [0, 1.2, -6], [0, 1.2, 6], [-6, 1.2, 0], [6, 1.2, 0]],
    props: [
      { kind: 'hammer', pos: [0, 1.2, 0] }, { kind: 'chicken', pos: [-3, 1.2, 4] }, { kind: 'lid', pos: [3, 1.2, -4] },
      { kind: 'can', pos: [4, 1.2, 3] }, { kind: 'crate', pos: [-5, 1.2, -3] },
    ], hazards: [] },
  { id: 'toyshop', name: 'TOY ROOM TANTRUM', blurb: 'Bedtime is cancelled.', killY: -8, sky: 0xd9c9ff, fog: 0xe2d8ff, groundHalf: 13,
    spawnPoints: [[-9, 1.2, -7], [9, 1.2, -7], [-9, 1.2, 7], [9, 1.2, 7], [0, 1.2, -9], [0, 1.2, 9], [-10, 1.2, 0], [10, 1.2, 0]],
    props: [
      { kind: 'chicken', pos: [0, 1.2, 0] }, { kind: 'cone', pos: [-5, 1.2, 5] }, { kind: 'hammer', pos: [5, 1.2, -5] },
      { kind: 'pan', pos: [6, 1.2, 5] }, { kind: 'crate', pos: [-8, 1.2, -5] }, { kind: 'crate', pos: [8, 1.2, 5] }, { kind: 'barrel', pos: [0, 1.2, -7] },
    ], hazards: [{ x: 0, z: 6, r: 3, kind: 'bouncy' }] },
];

interface Ctx { group: THREE.Group; addBox: (w: number, h: number, d: number, x: number, y: number, z: number, color: number, opts?: { fixed?: boolean; rotY?: number; rough?: number; dyn?: boolean; id?: string }) => THREE.Mesh; }

export function buildArenaVisual(def: ArenaDef, ctx: Ctx) {
  const { group, addBox } = ctx;
  const R = def.groundHalf;
  if (def.id === 'construction') {
    addBox(R * 2 + 2, 1, R * 2 + 2, 0, -0.5, 0, 0x8d9299, { rough: 0.9 });
    // hazard stripes border
    for (let x = -R; x <= R; x += 2) { addBox(1.2, 0.06, 0.5, x, 0.03, R + 0.6, 0xffc400); addBox(1.2, 0.06, 0.5, x, 0.03, -R - 0.6, 0xffc400); }
    // crane tower + jib
    addBox(1.2, 16, 1.2, -R - 4, 8, -R - 3, 0xd94f30);
    addBox(20, 1, 1, -R + 4, 15.5, -R - 3, 0xd94f30);
    addBox(0.3, 5, 0.3, -R + 4, 19, -R - 3, 0xd94f30);
    // scaffolding blocks
    addBox(4, 3, 1, -R + 2, 1.5, 3, 0xb08348); addBox(4, 3, 1, R - 2, 1.5, -3, 0xb08348);
    addBox(1, 2.2, 1, 6, 1.1, 7, 0x6b7280); addBox(1, 2.2, 1, -6, 1.1, -7, 0x6b7280);
    // distant skyline
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, d = R + 14 + (i % 5) * 4, h = 8 + (i * 7 % 18);
      addBox(4 + (i % 3) * 2, h, 4, Math.cos(a) * d, h / 2 - 4, Math.sin(a) * d, [0x9fb4c8, 0x8aa2ba, 0xb8c8d8][i % 3]);
    }
    // helipad marking
    const pad = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.7, 32), mat(0xffc400, 0.6));
    pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.03, 0); group.add(pad);
  } else if (def.id === 'supermarket') {
    addBox(R * 2 + 2, 1, R * 2 + 2, 0, -0.5, 0, 0xdfe6ee, { rough: 0.35 });
    for (let x = -R; x <= R; x += 2.4) for (let z = -R; z <= R; z += 2.4) addBox(2.2, 0.02, 2.2, x + ((z / 2.4) % 2 ? 1.2 : 0), 0.01, z, ((x + z) / 2.4 | 0) % 2 ? 0xcdd8e4 : 0xe8eef4);
    // shelf aisles
    const shelfCols = [0xe63b2e, 0x2e7de6, 0x35c759, 0xffc400];
    [[-6, -4, shelfCols[0]], [6, -4, shelfCols[1]], [-6, 4, shelfCols[2]], [6, 4, shelfCols[3]]].forEach(([x, z, c], i) => {
      addBox(1, 2.4, 7, x as number, 1.2, z as number, 0x9aa4ae);
      for (let s = 0; s < 6; s++) addBox(1.15, 0.5, 0.9, x as number, 0.6 + (s % 3) * 0.8, (z as number) - 3 + Math.floor(s / 3) * 4 + (i % 2), c as number);
    });
    addBox(5, 1.2, 2, 0, 0.6, R - 1, 0x3a86ff); // checkout counter
    const sign = addBox(10, 1.4, 0.4, 0, 4.2, -R - 1, 0xe63b2e); sign.name = 'shop-sign';
  } else if (def.id === 'kitchen') {
    addBox(R * 2 + 4, 1.4, R * 2 + 4, 0, -0.7, 0, 0xb08348, { rough: 0.7 }); // giant cutting board
    for (let i = -3; i <= 3; i++) addBox(R * 2, 0.04, 0.18, 0, 0.02, i * 3.4, 0x9a6f38);
    // plates & stove
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 2.8, 0.25, 28), mat(0xf5f7fa, 0.3)); plate.position.set(6, 0.12, 5); group.add(plate);
    addBox(5, 0.4, 5, -6, 0.2, 0, 0x22262c);
    const burner = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.15, 24), mat(0xff5a00, 0.4)); burner.position.set(-6, 0.48, 0); group.add(burner);
    // giant utensils backdrop
    const spoon = new THREE.Group(); const sm = new THREE.Mesh(new THREE.SphereGeometry(1.4, 14, 10), mat(0xc9d3dc, 0.3, 0.7)); sm.scale.set(1, 0.35, 1.4); spoon.add(sm);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 7, 10), mat(0x8a5a2b, 0.6)); sh.position.z = 4.5; sh.rotation.x = Math.PI / 2; spoon.add(sh);
    spoon.position.set(-R - 3, 3, -6); spoon.rotation.y = 0.7; group.add(spoon);
    const fridge = addBox(4, 8, 3, R + 3, 4, -4, 0xdfe8f0); fridge.name = 'fridge';
  } else if (def.id === 'pirate') {
    addBox(R * 2, 1, R + 4, 0, -0.5, 0, 0x8a5a2b, { rough: 0.8 });
    for (let x = -R; x <= R; x += 2) addBox(0.15, 0.05, R + 4, x, 0.03, 0, 0x74481f);
    // plank over side
    addBox(1.4, 0.18, 7, 0, 0.1, R + 5, 0xa06a35);
    // masts + sails
    for (const mz of [-4, 4]) {
      addBox(0.5, 11, 0.5, -R + 1, 5.5, mz, 0x6e4420);
      const sail = addBox(0.15, 4.2, 5.5, -R + 1.35, 7.5, mz, 0xf5ead6); sail.rotation.x = 0.08;
      const crow = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.7, 1, 10), mat(0x6e4420, 0.7)); crow.position.set(-R + 1, 10.2, mz); group.add(crow);
    }
    // cannons
    for (const cz of [-3, 3]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 2.4, 12), mat(0x2b2f36, 0.35, 0.8));
      barrel.rotation.z = Math.PI / 2.3; barrel.position.set(R - 0.5, 0.8, cz); group.add(barrel);
      addBox(1.4, 0.7, 1.2, R - 1.6, 0.35, cz, 0x6e4420);
    }
    // sea
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), mat(0x1b7fb8, 0.25, 0.1));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -3.2; group.add(sea);
  } else if (def.id === 'skyscraper') {
    addBox(R * 2 + 1, 1, R * 2 + 1, 0, -0.5, 0, 0x707882, { rough: 0.8 });
    addBox(R * 2 + 1, 0.25, R * 2 + 1, 0, -1.1, 0, 0x59616b);
    // AC units / vents
    addBox(2.6, 1.4, 2, -4, 0.7, -3, 0xaab4be); addBox(2.6, 1.4, 2, 4, 0.7, 3, 0xaab4be); addBox(1.8, 1, 1.8, 0, 0.5, -5, 0x8f99a3);
    // antenna
    addBox(0.25, 7, 0.25, -R + 2, 3.5, R - 2, 0xd94f30);
    // skyline below
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, d = R + 10 + (i % 4) * 5, h = 10 + (i * 11 % 22);
      addBox(5, h, 5, Math.cos(a) * d, -h / 2 + 2, Math.sin(a) * d, [0x8fa8bf, 0xa8bdd2, 0x7490ad][i % 3]);
    }
  } else {
    // toyshop
    addBox(R * 2 + 2, 1, R * 2 + 2, 0, -0.5, 0, 0x8a6fe0, { rough: 0.7 });
    const blockCols = [0xff5a5a, 0xffc400, 0x35c759, 0x2e7de6, 0xff7ac8];
    [[-8, -6, 0], [8, -6, 1], [-8, 6, 2], [8, 6, 3], [0, -9, 4]].forEach(([x, z, ci]) => {
      const b = addBox(2.6, 2.6, 2.6, x, 1.3, z, blockCols[ci]); b.rotation.y = ci * 0.4;
      addBox(2.8, 1.4, 1.4, x * 0.8, 0.7, z * 0.7, blockCols[(ci + 2) % 5]);
    });
    // giant teddy-ish spheres
    const ted = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), mat(0xc9976b, 0.8));
    ted.position.set(-R - 2, 2, 4); ted.castShadow = true; group.add(ted);
    const tedHead = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 10), mat(0xc9976b, 0.8));
    tedHead.position.set(-R - 2, 4.4, 4); group.add(tedHead);
  }
}
