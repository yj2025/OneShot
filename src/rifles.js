// 소총 두 종(2026-12-05 사용자 지시 'AK47, FN-SCAR 두 종류 리서치해서 추가'): 조사는 docs/rifle-research.md.
//  화면 이름은 SPEC('실존 브랜드 이름은 쓰지 않는다')에 따라 새로 지었다. R47 소총 = AKM 계열(7.62×39), H17 전투소총 = SCAR-H 계열(7.62×51)
//  좌표는 C5 카빈(weapons.js buildRifle)과 같다: 원점 = 권총손잡이 윗부분(오른손), −z가 총구, 총열 축 높이 0.072, 개머리판 끝 z 0.304.
//  손과 팔의 자세(weapons.js POSES, BUTT)를 세 총이 함께 쓰므로 손잡이와 개머리판 끝은 같은 자리에 두고, 총의 길이와 덮개·탄창의 생김새가 다르다
import * as THREE from 'three';
import { bcMaterial } from './materials.js';
import { part, cylPart, profilePart, wearTexture, MICRO, pocketBox, pocketLiner } from './parts.js';
import { buildScope } from './scope.js';
import { buildIronSights } from './ironsight.js';
import { rbox as gripBox } from './hands.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PHYS = { envMapIntensity: 1, specularIntensity: 1 };

// 셸락 칠한 목재: 길이 방향 결(가는 어두운 줄과 넓은 색 띠), 옹이 자국, 손때로 닳은 밝은 자리. 텍스처 한 장 = 25 cm(repeat 4/m)
function woodTexture(base, seed) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = base; x.fillRect(0, 0, S, S);
  let a = seed * 9301 + 49297; const r = () => ((a = (a * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 26; i++) { const y = r() * S, h = 4 + r() * 22, d = r() < 0.5; x.fillStyle = d ? `rgba(40,18,6,${0.08 + r() * 0.12})` : `rgba(200,120,60,${0.05 + r() * 0.08})`; x.fillRect(0, y, S, h); }
  x.lineWidth = 0.8;
  for (let i = 0; i < 140; i++) {
    let y = r() * S; const amp = 1 + r() * 3, f = 0.01 + r() * 0.03, ph = r() * 6.28;
    x.strokeStyle = `rgba(30,12,4,${0.15 + r() * 0.25})`; x.beginPath(); x.moveTo(0, y);
    for (let px = 0; px <= S; px += 8) x.lineTo(px, y + Math.sin(px * f + ph) * amp);
    x.stroke();
  }
  for (let i = 0; i < 3; i++) { const cx = r() * S, cy = r() * S; x.fillStyle = 'rgba(35,14,5,0.35)'; x.beginPath(); x.ellipse(cx, cy, 6 + r() * 6, 2 + r() * 2, 0, 0, 7); x.fill(); }
  x.fillStyle = 'rgba(220,170,110,0.10)';
  for (let i = 0; i < 30; i++) { x.beginPath(); x.ellipse(r() * S, r() * S, 6 + r() * 18, 3 + r() * 6, 0, 0, 7); x.fill(); }
  x.strokeStyle = 'rgba(235,200,150,0.25)'; x.lineWidth = 0.6;
  for (let i = 0; i < 60; i++) { const px = r() * S, py = r() * S, l = 3 + r() * 14, an = r() * 6.28; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(an) * l, py + Math.sin(an) * l); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(4, 4);
  return t;
}
// 두 소총의 재질(불러올 때 한 번). 목재 반사율은 셸락 칠한 자작(주황 갈색) 약 6~10%, 모래색(FDE) 아노다이징·폴리머 약 15%
export function rifleMaterials(M) {
  const ALU = [0.88, 0.89, 0.9];
  const R = {
    wood: bcMaterial({ map: woodTexture('#7a4524', 23), roughness: 0.45, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { polish: 0.5, micro: MICRO.wood }, body: true }),
    bakelite: bcMaterial({ map: wearTexture('#5a2c16', 29, { scratch: 'rgba(150,90,60,0.3)', stain: 'rgba(60,50,40,0.10)' }), roughness: 0.5, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { polish: 0.5, micro: MICRO.polymer }, body: true }),
    fde: bcMaterial({ map: wearTexture('#7d6a4f', 31, { scratch: 'rgba(200,190,170,0.35)', stain: 'rgba(60,50,40,0.10)' }), roughness: 0.55, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { bare: ALU, polish: 0.45, micro: MICRO.steel }, body: true }),
    fdePoly: bcMaterial({ map: wearTexture('#73624a', 37, { scratch: 'rgba(170,160,140,0.3)', stain: 'rgba(60,50,40,0.10)' }), roughness: 0.6, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { polish: 0.5, micro: MICRO.polymer }, body: true }),
  };
  for (const k in R) R[k].name = k;
  return R;
}

// R47 소총의 조준기: 접선식 가늠자(리시버 앞, U자 홈)와 귀 달린 가늠쇠. 조준선은 총열 축 위 48.5 mm, 조준 반경 378 mm(조사)
//  눈(eyeZ)은 개머리판 빗 위, 가늠자 뒤 28 cm다(실제 AKM: 가늠자가 개머리판 끝에서 약 44 cm 앞, 뺨은 끝에서 10~15 cm 앞)
const AKS = { rearZ: -0.115, frontZ: -0.493, axisY: 0.072 + 0.0485, boreY: 0.072, zero: 100, eyeZ: 0.165 };
AKS.postY = AKS.axisY - (AKS.axisY - AKS.boreY) * (AKS.rearZ - AKS.frontZ) / AKS.zero;
function buildAkSights(M) {
  const g = new THREE.Group(); g.name = 'iron';
  const S = AKS;
  // 가늠자 받침(리시버 앞 덮개 위)과 잎: 받침 앞에 돌쩌귀, 잎은 뒤로 뻗어 끝에 U자 홈
  part(g, M.steel, [0.03, 0.014, 0.05], [0, 0.103, -0.163]);
  part(g, M.steel, [0.026, 0.006, 0.07], [0, S.axisY - 0.006, S.rearZ - 0.03], [-0.04, 0, 0]);
  part(g, M.worn, [0.03, 0.008, 0.008], [0, S.axisY - 0.005, -0.15]);                     // 거리 고리(눈금 집게)
  for (const s of [-1, 1]) part(g, M.steel, [0.009, 0.012, 0.004], [s * 0.0085, S.axisY - 0.003, S.rearZ]);   // 홈의 두 어깨
  // 가늠쇠 받침(총열에 끼운 덩어리)과 귀, 기둥
  part(g, M.steel, [0.026, 0.03, 0.03], [0, 0.083, S.frontZ + 0.002]);
  for (const s of [-1, 1]) part(g, M.steel, [0.004, 0.03, 0.016], [s * 0.011, 0.108, S.frontZ]);
  cylPart(g, M.steel, 0.0016, S.postY - 0.096, [0, (S.postY + 0.096) / 2, S.frontZ], 'y', 8);
  const rear = V(0, S.axisY, S.rearZ), post = V(0, S.postY, S.frontZ);
  const eye = V(0, S.axisY, S.eyeZ);
  return { group: g, rear, post, eye };
}

export function buildAK(M, RM) {
  const g = new THREE.Group();
  // 리시버(찍어 낸 강판): 덮개(골 진 윗면), 옆면 리벳과 탄피 배출구, 뒤 고정쇠
  //  밑면에 탄창 자리(폭 29 mm, 길이 66 mm, 깊이 31 mm)가 뚫려 있다. 탄창을 빼면 그 안이 그늘져 보인다(2026-12-06 사용자 지적, 사진: 탄창을 뺀 실제 AK의 탄창 자리)
  const WELL = { hx: 0.0145, z0: -0.132, z1: -0.066 };
  pocketBox(g, M.steel, [0.046, 0.058, 0.27], [0, 0.06, -0.07], { ...WELL, depth: 0.031 });
  pocketLiner(g, M.cavity, 0, WELL.hx, WELL.z0, WELL.z1, 0.031, 0.062);
  part(g, M.steel, [0.044, 0.02, 0.22], [0, 0.096, -0.04]);                  // 덮개
  for (let i = 0; i < 4; i++) part(g, M.steel, [0.046, 0.004, 0.012], [0, 0.104, -0.13 + i * 0.022]);   // 덮개의 골
  cylPart(g, M.worn, 0.004, 0.012, [0, 0.096, 0.075]);                        // 복좌 용수철 누름 단추
  part(g, M.polymer, [0.002, 0.016, 0.06], [0.0235, 0.082, -0.07]);           // 탄피 배출구(오른쪽)
  for (const [z, y] of [[0.02, 0.04], [-0.01, 0.04], [-0.14, 0.04], [-0.17, 0.045], [0.04, 0.07]]) for (const s of [-1, 1]) cylPart(g, M.worn, 0.0025, 0.003, [s * 0.0235, y, z], 'x', 8);
  part(g, M.steel, [0.03, 0.05, 0.03], [0, 0.065, 0.07]);                     // 뒤 고정쇠(개머리판 물림)
  // 조정간: 오른쪽의 긴 강판 레버(뒤가 돌쩌귀, 앞으로 뻗음). 장전 손잡이: 노리쇠 뭉치 앞 오른쪽
  part(g, M.worn, [0.003, 0.012, 0.13], [0.026, 0.074, -0.03], [0.05, 0, 0]);
  part(g, M.worn, [0.006, 0.02, 0.012], [0.027, 0.066, -0.095]);
  cylPart(g, M.worn, 0.0065, 0.024, [0.035, 0.088, -0.12], 'x', 10);
  // 탄창 멈치(방아쇠울 앞 주걱), 방아쇠울, 방아쇠
  part(g, M.steel, [0.018, 0.022, 0.004], [0, 0.012, -0.066], [-0.2, 0, 0]);
  part(g, M.steel, [0.012, 0.006, 0.07], [0, -0.012, -0.03]);
  part(g, M.steel, [0.004, 0.022, 0.006], [0, 0.004, -0.018], [0.3, 0, 0]);
  // 권총손잡이(갈색 수지)
  part(g, RM.bakelite, [0.03, 0.1, 0.042], [0, -0.035, 0.03], [-0.28, 0, 0]);
  // 덮개: 아래 목재 덮개(손가락 홈), 위 목재 덮개(가스관을 감쌈), 앞뒤 고정 띠
  part(g, RM.wood, [0.048, 0.044, 0.185], [0, 0.068, -0.282]);
  for (const s of [-1, 1]) for (const y of [0.058, 0.072]) part(g, RM.wood, [0.004, 0.004, 0.15], [s * 0.0235, y, -0.282]);
  part(g, RM.wood, [0.036, 0.03, 0.17], [0, 0.101, -0.275]);
  part(g, M.steel, [0.052, 0.05, 0.012], [0, 0.07, -0.186]);
  part(g, M.steel, [0.05, 0.046, 0.01], [0, 0.07, -0.38]);
  // 총열, 가스관, 가스 블록(대검 고리), 꽂을대, 비스듬한 보정기
  cylPart(g, M.steel, 0.0095, 0.36, [0, 0.072, -0.36]);
  cylPart(g, M.steel, 0.0105, 0.05, [0, 0.099, -0.395]);
  part(g, M.steel, [0.03, 0.06, 0.03], [0, 0.083, -0.415]);
  part(g, M.steel, [0.014, 0.012, 0.02], [0, 0.048, -0.415]);
  cylPart(g, M.worn, 0.003, 0.15, [0, 0.055, -0.455]);
  cylPart(g, M.steel, 0.0118, 0.038, [0, 0.072, -0.529], 'z', 12);
  part(g, M.polymer, [0.014, 0.006, 0.02], [0.003, 0.081, -0.536], [0.25, 0, -0.5]);   // 보정기 윗면의 비스듬한 깎임
  // 개머리판(곧은 목재)과 철판 개머리판 덮개
  profilePart(g, RM.wood, [[0.06, 0.094], [0.296, 0.084], [0.296, -0.034], [0.18, -0.004], [0.11, 0.022], [0.06, 0.04]], 0.04, 0, 0.004);
  part(g, M.steel, [0.042, 0.12, 0.012], [0, 0.025, 0.299]);
  const sights = buildAkSights(M);
  g.add(sights.group);
  // 탄창: 30발, 크게 휜 바나나 모양(아래로 갈수록 앞으로), 옆 보강 골
  const mag = new THREE.Group();
  part(mag, RM.bakelite, [0.026, 0.08, 0.06], [0, -0.04, 0], [0.16, 0, 0]);
  part(mag, RM.bakelite, [0.026, 0.07, 0.058], [0, -0.108, -0.022], [0.38, 0, 0]);
  part(mag, RM.bakelite, [0.026, 0.06, 0.056], [0, -0.165, -0.058], [0.6, 0, 0]);
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) part(mag, RM.bakelite, [0.004, 0.05, 0.008], [s * 0.0135, -0.05 - i * 0.06, -0.008 - i * 0.024], [0.2 + i * 0.22, 0, 0]);
  part(mag, M.steel, [0.028, 0.012, 0.06], [0, -0.198, -0.083], [0.62, 0, 0]);
  part(mag, M.steel, [0.022, 0.012, 0.055], [0, -0.0015, 0.006]);   // 급탄 입술(수평인 탄창 윗면)
  mag.position.set(0, 0.034, -0.105);
  g.add(mag);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.072, -0.548); g.add(muzzle);
  const ejection = new THREE.Object3D(); ejection.position.set(0.026, 0.084, -0.07); g.add(ejection);
  const hg = gripBox([0, 0.074, -0.282], [0.048, 0.06, 0.185], [0, 0, 0], 0.008);
  return { name: 'R47', group: g, mag, muzzle, ejection, scope: null, iron: sights, eyePoint: sights.eye.clone(), magPos: mag.position.clone(),
    charge: V(0.04, 0.095, -0.115),
    // 덮개 아랫면 높이와 폭·길이(검사 (무3)): 받침손 손바닥 가운데가 그 밑에 온다
    hg: { y0: 0.046, halfX: 0.026, z0: -0.375, z1: -0.19 },
    grip: rifleGrip(hg, V(-0.022, 0.044, -0.245), V(-0.022, 0.044, -0.32)) };
}

export function buildScar(M, RM) {
  const g = new THREE.Group();
  // 통짜 알루미늄 상부(뒤 리시버 + 앞 덮개)와 긴 윗면 레일. 레일 윗면 0.12(C5와 같은 높이라 4배 조준경과 가늠자를 그대로 단다)
  part(g, RM.fde, [0.054, 0.05, 0.25], [0, 0.086, -0.05]);
  part(g, RM.fde, [0.058, 0.078, 0.37], [0, 0.074, -0.35]);
  part(g, RM.fde, [0.024, 0.006, 0.6], [0, 0.11, -0.23]);
  for (let i = 0; i < 27; i++) part(g, RM.fde, [0.022, 0.008, 0.012], [0, 0.116, 0.066 - i * 0.022]);
  // 앞 덮개의 옆·아래 짧은 레일과 길쭉한 구멍
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) part(g, RM.fde, [0.008, 0.016, 0.012], [s * 0.032, 0.074, -0.4 - i * 0.022]);
    for (let i = 0; i < 3; i++) part(g, M.polymer, [0.003, 0.014, 0.04], [s * 0.0292, 0.06, -0.22 - i * 0.055]);
  }
  for (let i = 0; i < 6; i++) part(g, RM.fde, [0.016, 0.008, 0.012], [0, 0.031, -0.4 - i * 0.022]);
  // 장전 손잡이(왼쪽 앞, 접힌 손잡이), 탄피 배출구(오른쪽)
  part(g, M.worn, [0.02, 0.012, 0.016], [-0.039, 0.09, -0.125]);
  cylPart(g, M.worn, 0.004, 0.018, [-0.034, 0.09, -0.125], 'x', 8);
  part(g, M.polymer, [0.002, 0.02, 0.07], [0.0275, 0.082, -0.03]);
  // 폴리머 하부: 넓게 벌어진 탄창 삽입구, 양쪽 탄창 멈치 단추, 노리쇠 멈치, 조정간
  //  탄창 자리(폭 29 mm, 길이 79 mm)가 입구 밑(높이 −12 mm)에서 하부 리시버 안 45 mm까지 이어진다(2026-12-06, C5와 같은 까닭)
  const WELL = { hx: 0.0145, z0: -0.137, z1: -0.058 };
  pocketBox(g, RM.fdePoly, [0.05, 0.06, 0.25], [0, 0.034, -0.05], { ...WELL, depth: 0.041 });
  pocketBox(g, RM.fdePoly, [0.058, 0.04, 0.097], [0, 0.008, -0.0985], { ...WELL, depth: 0.04 });
  pocketLiner(g, M.cavity, 0, WELL.hx, WELL.z0, WELL.z1, -0.012, 0.045);
  for (const s of [-1, 1]) {
    cylPart(g, M.worn, 0.006, 0.004, [s * 0.03, 0.016, -0.065], 'x', 10);
    part(g, M.worn, [0.004, 0.012, 0.022], [s * 0.026, 0.044, 0.015]);   // 조정간
  }
  part(g, M.worn, [0.005, 0.016, 0.028], [-0.028, 0.03, -0.04]);           // 노리쇠 멈치(왼쪽, 크다)
  part(g, RM.fdePoly, [0.012, 0.008, 0.06], [0, -0.008, -0.03]);           // 방아쇠울
  part(g, M.steel, [0.004, 0.022, 0.006], [0, 0.002, -0.022], [0.3, 0, 0]);
  part(g, RM.fdePoly, [0.032, 0.105, 0.046], [0, -0.035, 0.035], [-0.32, 0, 0]);   // 권총손잡이
  // 총열(굵은 7.62), 소염기(홈)
  cylPart(g, M.steel, 0.0105, 0.12, [0, 0.072, -0.595]);
  cylPart(g, M.steel, 0.0135, 0.055, [0, 0.072, -0.6725], 'z', 10);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; part(g, M.polymer, [0.004, 0.004, 0.03], [Math.cos(a) * 0.0128, 0.072 + Math.sin(a) * 0.0128, -0.682], [0, 0, a]); }
  // 옆으로 접히는 개머리판: 돌쩌귀 덩어리, 뼈대(위 막대 + 비스듬한 아래 막대), 뺨 받침, 검은 고무 개머리판 덮개
  part(g, RM.fdePoly, [0.05, 0.075, 0.03], [0, 0.07, 0.09]);
  profilePart(g, RM.fdePoly, [[0.1, 0.105], [0.29, 0.1], [0.29, -0.032], [0.255, -0.032], [0.12, 0.03], [0.1, 0.04]], 0.04, 0, 0.004,
    [[[0.14, 0.072], [0.25, 0.07], [0.25, 0.0], [0.15, 0.042]]]);
  part(g, RM.fdePoly, [0.044, 0.02, 0.1], [0, 0.112, 0.215]);
  part(g, M.polymer, [0.046, 0.14, 0.018], [0, 0.034, 0.296]);
  const scope = buildScope(M); g.add(scope.group);
  const iron = buildIronSights(M); iron.group.visible = false; g.add(iron.group);
  // 탄창: 20발 강철, 거의 곧다
  const mag = new THREE.Group();
  part(mag, M.steel, [0.026, 0.1, 0.07], [0, -0.05, 0], [0.06, 0, 0]);
  part(mag, M.steel, [0.026, 0.05, 0.068], [0, -0.122, -0.008], [0.14, 0, 0]);
  for (const s of [-1, 1]) part(mag, M.worn, [0.003, 0.12, 0.012], [s * 0.0135, -0.08, 0.02], [0.08, 0, 0]);
  part(mag, M.polymer, [0.03, 0.014, 0.076], [0, -0.152, -0.013], [0.14, 0, 0]);
  mag.position.set(0, 0.0, -0.1);
  g.add(mag);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.072, -0.7); g.add(muzzle);
  const ejection = new THREE.Object3D(); ejection.position.set(0.03, 0.084, -0.03); g.add(ejection);
  const hg = gripBox([0, 0.074, -0.35], [0.058, 0.078, 0.37], [0, 0, 0], 0.012);
  return { name: 'H17', group: g, mag, muzzle, ejection, scope, iron, eyePoint: null, magPos: mag.position.clone(),
    charge: V(-0.04, 0.095, -0.125),
    hg: { y0: 0.035, halfX: 0.029, z0: -0.535, z1: -0.165 },
    grip: rifleGrip(hg, V(-0.024, 0.034, -0.245), V(-0.024, 0.034, -0.33)) };
}

// 소총 세 종의 두 손 쥐는 자리(C5 카빈도 쓴다, weapons.js buildRifle). 손 방향과 오른손 자리는 같고, 받침손은 그 총 덮개(hg 상자)의 아랫면을
// 손바닥으로 받친다. palm: 낮춤·달리기·재장전 시작의 자리(덮개 뒤끝), firePalm: 견착·조준의 자리(앞쪽). 손 방향의 내력은 weapons.js buildRifle의 주석에 있다
export function rifleGrip(hg, palm, firePalm) {
  const pg = gripBox([0, -0.035, 0.035], [0.032, 0.105, 0.046], [-0.32, 0, 0], 0.007);
  const lower = gripBox([0, 0.034, -0.07], [0.05, 0.06, 0.28], [0, 0, 0], 0.004);
  const trig = gripBox([0, 0.0, -0.026], [0.06, 0.03, 0.012], [0.3, 0, 0], 0.003);
  return {
    R: { back: V(1, 0.3, 0.12), dir: V(0, -0.315, -0.949), palm: V(0.0178, -0.0075, 0.026), boxes: [pg],
      start: { f: [[0.1, -0.05, 0.1, 0.05], [0.1, 0, 0.1, 0.05], [0.1, 0.03, 0.1, 0.05], [0.1, 0.08, 0.1, 0.05]], t: [0.0, 0.25, 0.5, 0.1, 0.1] },
      per: { 0: { boxes: [trig], max: [0.95, 1.3, 0.9] }, 4: { boxes: [pg, lower] } } },
    L: { back: V(-0.65, -0.76, 0.0), dir: V(0.5, 0.1, -0.86), palm, boxes: [hg], reload: { back: V(-0.85, -0.38, 0.05), dir: V(0.62, -0.32, -0.6) },
      fire: { palm: firePalm },
      start: { f: [[0.15, -0.08, 0.9, 0.5], [0.15, -0.02, 0.9, 0.5], [0.15, 0.04, 0.9, 0.5], [0.15, 0.1, 0.9, 0.5]], t: [0.0, 0.2, 0.0, 0.0, 0.0] } },
  };
}
