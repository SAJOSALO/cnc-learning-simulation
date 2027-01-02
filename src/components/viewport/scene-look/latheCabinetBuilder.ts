import * as THREE from 'three';
import type { LatheMountGeometry } from '@/engine/kinematics/latheRigDimensions';
import type { IndustrialTextureSet } from './industrialTextures';

export interface LatheCabinetHandle {
  readonly root: THREE.Group;
  updateMount(mount: LatheMountGeometry): void;
  setCabinetVisible(visible: boolean): void;
  setDoorOpen(open: boolean): void;
  setCutawayMode(cutaway: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

/**
 * Builds the TAICNC CK6136-inspired exterior CNC lathe cabinet (Reference Photo 2):
 * - Matte charcoal pedestal base grounded at `cabinetFloorY = -360` with forklift cutouts,
 *   side louvers, and crisp nameplate badge.
 * - White/light-gray industrial upper sheet-metal housing with angled left CNC control console
 *   (CanvasTexture LCD/keypad + 3D E-stop mushroom + 3D mode selector knob).
 * - Sliding matte-charcoal safety door with 4×3 gridded polycarbonate window.
 * - Clean cutaway separation (`frontCutawayGroup`) so `Corte` / `Frontal` / `Superior` views
 *   auto-reveal the unobstructed brushed-stainless interior chamber (Reference Photo 1).
 */
export function createLatheCabinet(textures: IndustrialTextureSet): LatheCabinetHandle {
  const root = new THREE.Group();
  root.name = 'lathe-cabinet';

  // Parts kept visible in cutaway (back/side structural shell only when cabinet is ON)
  const shellBackGroup = new THREE.Group();
  shellBackGroup.name = 'cabinet-shell-back';
  root.add(shellBackGroup);

  // Parts auto-hidden in Corte / Frontal / Superior cutaway views
  const frontCutawayGroup = new THREE.Group();
  frontCutawayGroup.name = 'cabinet-front-cutaway';
  root.add(frontCutawayGroup);

  const whiteSheetMat = new THREE.MeshStandardMaterial({
    color: '#e8edf3',
    roughness: 0.36,
    metalness: 0.14,
  });
  const charcoalMat = new THREE.MeshStandardMaterial({
    color: '#1e242d',
    roughness: 0.56,
    metalness: 0.38,
  });
  const louverMat = new THREE.MeshStandardMaterial({
    color: '#12171e',
    roughness: 0.65,
    metalness: 0.32,
  });
  const trimSteelMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.28,
    metalness: 0.85,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const controlFaceMat = new THREE.MeshStandardMaterial({
    map: textures.cncControlPanelMap,
    roughness: 0.38,
    metalness: 0.18,
  });
  const nameplateMat = new THREE.MeshStandardMaterial({
    map: textures.nameplateMap,
    roughness: 0.32,
    metalness: 0.22,
  });
  const estopRedMat = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    roughness: 0.3,
    metalness: 0.15,
  });
  const estopYellowMat = new THREE.MeshStandardMaterial({
    color: '#facc15',
    roughness: 0.4,
    metalness: 0.08,
  });
  const badgeDarkMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.45,
    metalness: 0.35,
  });
  const haasRedMat = new THREE.MeshStandardMaterial({
    color: '#c81e24',
    roughness: 0.34,
    metalness: 0.18,
  });

  // --- Shared dynamic dimensions rebuilt in updateMount ---
  let doorClosedX = -10;
  let doorOpenX = 240;
  let currentDoorX = doorOpenX;
  let targetDoorX = doorOpenX;
  const slidingDoorGroup = new THREE.Group();
  slidingDoorGroup.name = 'cabinet-sliding-door';

  const clearGeometries = (grp: THREE.Object3D) => {
    const geos = new Set<THREE.BufferGeometry>();
    grp.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        if (!geos.has(child.geometry)) {
          geos.add(child.geometry);
          child.geometry.dispose();
        }
      }
    });
  };

  const rebuild = (mount: LatheMountGeometry) => {
    clearGeometries(shellBackGroup);
    shellBackGroup.clear();
    clearGeometries(frontCutawayGroup);
    frontCutawayGroup.clear();
    clearGeometries(slidingDoorGroup);
    slidingDoorGroup.clear();

    const leftX = mount.headstockBackZ - 140; // ample width for CNC control console
    const rightX = mount.chamberRightZ + 76;
    const totalW = rightX - leftX;
    const centerX = (leftX + rightX) / 2;

    const floorY = mount.cabinetFloorY; // -360
    const waistY = -134;
    const pedH = waistY - floorY; // 226
    const pedCenterY = (floorY + waistY) / 2;
    const backZ = mount.chamberBackZ - 30; // -415 (fully encloses slant-bed monolith!)
    const frontZ = 156;
    const depthZ = frontZ - backZ;
    const centerZ = (frontZ + backZ) / 2;
    const topY = mount.chamberTopY + 18; // 318

    // 1. Matte charcoal pedestal base (grounded on floorY = -360 with forklift cutouts)
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(totalW, pedH, depthZ), charcoalMat);
    pedestal.position.set(centerX, pedCenterY, centerZ);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    frontCutawayGroup.add(pedestal);

    // Pedestal dark foot pads & subtle bottom shadow cutouts
    for (const fx of [leftX + 95, leftX + 275, rightX - 95]) {
      const cutout = new THREE.Mesh(new THREE.BoxGeometry(44, 30, 8), louverMat);
      cutout.position.set(fx, floorY + 18, frontZ - 2);
      frontCutawayGroup.add(cutout);
    }
    const bottomGap = new THREE.Mesh(new THREE.BoxGeometry(220, 26, 8), louverMat);
    bottomGap.position.set(centerX + 20, floorY + 13, frontZ - 2);
    frontCutawayGroup.add(bottomGap);

    // Haas-style nameplate (left) & louver panel (right)
    const nameplate = new THREE.Mesh(new THREE.PlaneGeometry(196, 48), nameplateMat);
    nameplate.position.set(leftX + 136, waistY - 56, frontZ + 1.2);
    frontCutawayGroup.add(nameplate);

    const louverBox = new THREE.Mesh(new THREE.BoxGeometry(164, 92, 6), louverMat);
    louverBox.position.set(rightX - 180, waistY - 118, frontZ + 0.5);
    frontCutawayGroup.add(louverBox);
    for (let i = 0; i < 6; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(134, 4, 8), charcoalMat);
      slat.position.set(rightX - 180, waistY - 88 - i * 12, frontZ + 1.5);
      frontCutawayGroup.add(slat);
    }

    const modelTag = new THREE.Mesh(new THREE.BoxGeometry(128, 24, 4), trimSteelMat);
    modelTag.position.set(rightX - 118, waistY - 50, frontZ + 1.0);
    frontCutawayGroup.add(modelTag);
    const modelInset = new THREE.Mesh(new THREE.BoxGeometry(120, 18, 4.5), badgeDarkMat);
    modelInset.position.set(rightX - 118, waistY - 50, frontZ + 1.2);
    frontCutawayGroup.add(modelInset);

    // 2. White/light-gray upper back & roof shell enclosing full chamber
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(totalW, topY - waistY, 24), whiteSheetMat);
    backWall.position.set(centerX, (topY + waistY) / 2, backZ + 12);
    backWall.receiveShadow = true;
    shellBackGroup.add(backWall);

    // Roof enclosure deck over machining bay (auto-hidden in cutaway so Top view sees straight in!)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(totalW, 18, depthZ - 12), whiteSheetMat);
    roof.position.set(centerX, topY - 9, centerZ);
    roof.castShadow = true;
    frontCutawayGroup.add(roof);

    // White upper-left solid box wrapping the headstock
    const consoleRightX = mount.headstockFrontZ - 6;
    const consoleW = consoleRightX - leftX;
    const consoleCenterX = (leftX + consoleRightX) / 2;
    const consoleBody = new THREE.Mesh(new THREE.BoxGeometry(consoleW, topY - waistY, depthZ - 24), whiteSheetMat);
    consoleBody.position.set(consoleCenterX, (topY + waistY) / 2, centerZ - 12);
    consoleBody.castShadow = true;
    consoleBody.receiveShadow = true;
    frontCutawayGroup.add(consoleBody);

    // Signature Haas red vertical accent stripe beside CNC console
    const consoleStripe = new THREE.Mesh(new THREE.BoxGeometry(10, topY - waistY - 24, 6), haasRedMat);
    consoleStripe.position.set(consoleRightX - 8, (topY + waistY) / 2, frontZ - 20);
    frontCutawayGroup.add(consoleStripe);

    // Angled left Haas NGC-inspired control console face
    const panelW = Math.min(216, consoleW - 44);
    const panelH = 216;
    const panelGroup = new THREE.Group();
    panelGroup.position.set(consoleCenterX - 6, 48, frontZ - 12);
    panelGroup.rotation.x = -0.16;

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(panelW + 14, panelH + 14, 18), charcoalMat);
    panelGroup.add(bezel);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), controlFaceMat);
    face.position.set(0, 0, 9.6);
    panelGroup.add(face);

    // 3D red E-stop mushroom button
    const eStopCollar = new THREE.Mesh(new THREE.CylinderGeometry(14, 15, 6, 18), estopYellowMat);
    eStopCollar.rotation.x = Math.PI / 2;
    eStopCollar.position.set(-panelW * 0.32, -panelH * 0.27, 11);
    panelGroup.add(eStopCollar);
    const eStopCap = new THREE.Mesh(new THREE.CylinderGeometry(12, 8, 12, 18), estopRedMat);
    eStopCap.rotation.x = Math.PI / 2;
    eStopCap.position.set(-panelW * 0.32, -panelH * 0.27, 17);
    panelGroup.add(eStopCap);

    // 3D MPG manual pulse generator jog handwheel
    const mpgRim = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 6, 24), trimSteelMat);
    mpgRim.rotation.x = Math.PI / 2;
    mpgRim.position.set(panelW * 0.25, -panelH * 0.27, 13);
    panelGroup.add(mpgRim);
    const mpgCenter = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 7, 18), charcoalMat);
    mpgCenter.rotation.x = Math.PI / 2;
    mpgCenter.position.set(panelW * 0.25, -panelH * 0.27, 14.5);
    panelGroup.add(mpgCenter);
    const mpgCrank = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 10, 12), trimSteelMat);
    mpgCrank.rotation.x = Math.PI / 2;
    mpgCrank.position.set(panelW * 0.25 + 9, -panelH * 0.27 + 6, 19);
    panelGroup.add(mpgCrank);

    frontCutawayGroup.add(panelGroup);

    // Upper header fascia beam spanning machining bay + Haas red stripe
    const bayLeftX = consoleRightX;
    const bayRightX = mount.chamberRightZ + 12;
    const header = new THREE.Mesh(new THREE.BoxGeometry(rightX - bayLeftX, 66, 72), whiteSheetMat);
    header.position.set((bayLeftX + rightX) / 2, topY - 33, frontZ - 36);
    header.castShadow = true;
    frontCutawayGroup.add(header);

    const headerStripe = new THREE.Mesh(new THREE.BoxGeometry(rightX - bayLeftX, 11, 4), haasRedMat);
    headerStripe.position.set((bayLeftX + rightX) / 2, topY - 54, frontZ + 1.5);
    frontCutawayGroup.add(headerStripe);

    // Lower front splash apron lip along bottom edge of bay window
    const apron = new THREE.Mesh(new THREE.BoxGeometry(rightX - bayLeftX, 42, 22), whiteSheetMat);
    apron.position.set((bayLeftX + rightX) / 2, waistY + 21, frontZ - 11);
    apron.receiveShadow = true;
    frontCutawayGroup.add(apron);

    // Right end pillar framing the tailstock side access opening
    const rightCol = new THREE.Mesh(new THREE.BoxGeometry(64, topY - waistY, depthZ - 24), whiteSheetMat);
    rightCol.position.set(rightX - 32, (topY + waistY) / 2, centerZ - 12);
    rightCol.castShadow = true;
    frontCutawayGroup.add(rightCol);

    // Upper-front door guide rail
    const doorRail = new THREE.Mesh(new THREE.BoxGeometry(rightX - bayLeftX, 8, 10), trimSteelMat);
    doorRail.position.set((bayLeftX + rightX) / 2, topY - 66, frontZ + 4);
    frontCutawayGroup.add(doorRail);

    // 3. Two-leaf telescoping charcoal safety door (100% bay width when closed, stacked right when open)
    const baySpan = bayRightX - bayLeftX;
    const leafW = Math.max(220, baySpan * 0.52);
    const doorH = topY - 66 - (waistY + 42) - 4;
    const doorCenterY = (topY - 66 + waistY + 42) / 2;

    const buildDoorLeaf = (withHandle: boolean): THREE.Group => {
      const leaf = new THREE.Group();
      const winW = leafW * 0.72;
      const winH = doorH * 0.52;
      const winY = doorH * 0.12;
      const frameThick = (leafW - winW) / 2;
      const topBarH = (doorH - winH) / 2 - winY;
      const botBarH = doorH - winH - topBarH;

      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(leafW, Math.max(24, topBarH), 12), charcoalMat);
      topFrame.position.set(0, doorH / 2 - Math.max(24, topBarH) / 2, 0);
      const botFrame = new THREE.Mesh(new THREE.BoxGeometry(leafW, Math.max(58, botBarH), 12), charcoalMat);
      botFrame.position.set(0, -doorH / 2 + Math.max(58, botBarH) / 2, 0);
      const leftFrame = new THREE.Mesh(new THREE.BoxGeometry(frameThick, doorH, 12), charcoalMat);
      leftFrame.position.set(-leafW / 2 + frameThick / 2, 0, 0);
      const rightFrame = new THREE.Mesh(new THREE.BoxGeometry(frameThick, doorH, 12), charcoalMat);
      rightFrame.position.set(leafW / 2 - frameThick / 2, 0, 0);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), glassMat);
      pane.position.set(0, winY, 1);

      for (let c = 1; c < 3; c++) {
        const gx = -winW / 2 + (c * winW) / 3;
        const vBar = new THREE.Mesh(new THREE.BoxGeometry(3.5, winH, 3), trimSteelMat);
        vBar.position.set(gx, winY, 3.5);
        leaf.add(vBar);
      }
      for (let r = 1; r < 3; r++) {
        const gy = winY - winH / 2 + (r * winH) / 3;
        const hBar = new THREE.Mesh(new THREE.BoxGeometry(winW, 3.5, 3), trimSteelMat);
        hBar.position.set(0, gy, 3.5);
        leaf.add(hBar);
      }
      if (withHandle) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(38, 6, 8), trimSteelMat);
        handle.position.set(-leafW * 0.28, -doorH * 0.18, 8);
        leaf.add(handle);
      }
      leaf.add(topFrame, botFrame, leftFrame, rightFrame, pane);
      return leaf;
    };

    const rightLeaf = buildDoorLeaf(false);
    rightLeaf.position.set(bayRightX - leafW * 0.48, doorCenterY, frontZ + 2);
    frontCutawayGroup.add(rightLeaf);

    doorClosedX = bayLeftX + leafW * 0.49;
    doorOpenX = bayRightX - leafW * 0.44;
    const targetIsOpen = targetDoorX > (doorClosedX + doorOpenX) / 2;
    targetDoorX = targetIsOpen ? doorOpenX : doorClosedX;
    currentDoorX = targetDoorX;

    slidingDoorGroup.add(buildDoorLeaf(true));
    slidingDoorGroup.position.set(currentDoorX, doorCenterY, frontZ + 12);
    frontCutawayGroup.add(slidingDoorGroup);
  };

  let cabinetVisible = true;
  let cutawayActive = false;

  const syncVisibility = () => {
    root.visible = cabinetVisible;
    frontCutawayGroup.visible = cabinetVisible && !cutawayActive;
    shellBackGroup.visible = cabinetVisible;
  };

  return {
    root,
    updateMount(mount) {
      rebuild(mount);
      syncVisibility();
    },
    setCabinetVisible(visible) {
      cabinetVisible = visible;
      syncVisibility();
    },
    setDoorOpen(open) {
      targetDoorX = open ? doorOpenX : doorClosedX;
    },
    setCutawayMode(cutaway) {
      cutawayActive = cutaway;
      syncVisibility();
    },
    update(dt) {
      const diff = targetDoorX - currentDoorX;
      if (Math.abs(diff) > 0.1) {
        currentDoorX += diff * Math.min(1, dt * 6.5);
        slidingDoorGroup.position.x = currentDoorX;
      }
    },
    dispose() {
      clearGeometries(root);
      whiteSheetMat.dispose();
      charcoalMat.dispose();
      louverMat.dispose();
      trimSteelMat.dispose();
      glassMat.dispose();
      controlFaceMat.dispose();
      nameplateMat.dispose();
      estopRedMat.dispose();
      estopYellowMat.dispose();
      badgeDarkMat.dispose();
      haasRedMat.dispose();
    },
  };
}
