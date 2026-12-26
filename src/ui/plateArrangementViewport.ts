import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MeshBuffers } from '../geometry/manifoldEngine';
import { computePlateArrangement } from '../geometry/plateLayout';
import { shouldFlipItemFaceDown } from '../models/config';
import { AppStore } from '../state/store';
import { getPalette, onThemeChange } from '../theme/themeManager';

function buffersToGeometry(buf: MeshBuffers): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  const nonIdx = geo.toNonIndexed();
  geo.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
}

export class PlateArrangementViewport {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private rootGroup = new THREE.Group();

  constructor(private container: HTMLElement) {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.scene.background = new THREE.Color(getPalette().glBgHex);
    this.camera = new THREE.PerspectiveCamera(35, w / h, 5, 8000);
    this.camera.position.set(0, -450, 520);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    const amb = new THREE.AmbientLight(0xffffff, 0.8);
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.85);
    dir1.position.set(300, 400, 600);
    const dir2 = new THREE.DirectionalLight(0xdbeafe, 0.35);
    dir2.position.set(-300, -250, 350);
    this.scene.add(amb, dir1, dir2, this.rootGroup);

    onThemeChange((pal) => {
      this.scene.background = new THREE.Color(pal.glBgHex);
    });

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.animate();
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.render(this.scene, this.camera);
  }

  update(store: AppStore): { plateCount: number; itemCount: number; unplaced: string[] } {
    this.rootGroup.clear();
    const geoSnap = store.lastGeometry;
    const actualSizes: Record<string, { w: number; h: number }> = {};
    const actualMeshes: Record<string, MeshBuffers> = {};
    const reg = (id: string, m?: MeshBuffers) => {
      if (!m || m.positions.length === 0) return;
      actualMeshes[id] = m;
      actualSizes[id] = {
        w: Math.max(1, m.boundsMax[0] - m.boundsMin[0]),
        h: Math.max(1, m.boundsMax[1] - m.boundsMin[1]),
      };
    };

    if (geoSnap) {
      geoSnap.quads.forEach((q, i) => reg(`plate-${i + 1}`, q));
      geoSnap.plateAccents?.forEach((a, i) => reg(`accent-${i + 1}`, a));
      geoSnap.bowtieKeys?.forEach((k, i) => reg(`bowtie-${i + 1}`, k));
      reg('bezel-1', geoSnap.bezel);
      reg('cap-1', geoSnap.centerCap);
      reg('track-1', geoSnap.minuteTrack);
      for (const [h, n] of Object.entries(geoSnap.numbers)) reg(`num-${h}`, n);
      for (const [h, t] of Object.entries(geoSnap.ticks)) reg(`tick-${h}`, t);
      if (geoSnap.decor) {
        for (const dk of ['text1', 'text2', 'svg'] as const) {
          reg(`decor-${dk}`, geoSnap.decor[dk]);
        }
      }
      for (const [k, hm] of Object.entries(geoSnap.hands ?? {})) reg(`hand-${k}`, hm);
    }

    const cfg = store.config;
    const arr = computePlateArrangement(
      cfg,
      cfg.printer.part_gap_mm,
      10,
      actualSizes,
      actualMeshes
    );
    const gapBetweenPlates = 35;
    const faceDown = Boolean(cfg.printer.face_down_pei);
    const isAmsInplace = cfg.printer.export_mode === 'ams_inplace';

    const cols = Math.max(1, Math.ceil(Math.sqrt(arr.plates.length)));
    let totalW = 0;
    let totalH = 0;
    let itemCount = 0;

    let amsEmbeddedRendered = false;

    arr.plates.forEach((pl, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const originX = col * (pl.bedX + gapBetweenPlates);
      const originY = -row * (pl.bedY + gapBetweenPlates);
      totalW = Math.max(totalW, originX + pl.bedX);
      totalH = Math.max(totalH, Math.abs(originY) + pl.bedY);

      // Build plate slab (textured PEI golden-amber tint when any part on this plate is face-down)
      const plateHasFaceDown = pl.items.some((it) => shouldFlipItemFaceDown(cfg.printer, it.kind));
      const bedGeo = new THREE.BoxGeometry(pl.bedX, pl.bedY, 2);
      const bedMat = new THREE.MeshStandardMaterial({
        color: plateHasFaceDown ? 0xd4b475 : 0xcbd5e1,
        roughness: 0.78,
        metalness: 0.14,
      });
      const bedMesh = new THREE.Mesh(bedGeo, bedMat);
      bedMesh.position.set(originX + pl.bedX * 0.5, originY - pl.bedY * 0.5, -1.2);
      this.rootGroup.add(bedMesh);

      const grid = new THREE.GridHelper(Math.max(pl.bedX, pl.bedY), 10, 0x64748b, 0x94a3b8);
      grid.rotation.x = Math.PI * 0.5;
      grid.position.set(originX + pl.bedX * 0.5, originY - pl.bedY * 0.5, 0.05);
      grid.scale.set(
        pl.bedX / Math.max(pl.bedX, pl.bedY),
        1,
        pl.bedY / Math.max(pl.bedX, pl.bedY)
      );
      this.rootGroup.add(grid);

      if (!geoSnap) return;

      for (const it of pl.items) {
        itemCount++;
        const buf = actualMeshes[it.id];
        if (!buf || buf.positions.length === 0) continue;

        const g = buffersToGeometry(buf);
        g.computeBoundingBox();
        const bb = g.boundingBox!;
        const cx = 0.5 * (bb.min.x + bb.max.x);
        const cy = 0.5 * (bb.min.y + bb.max.y);
        const flipItem = shouldFlipItemFaceDown(cfg.printer, it.kind);

        if (flipItem) {
          g.translate(-cx, -cy, -bb.max.z);
          g.rotateX(Math.PI);
        } else {
          g.translate(-cx, -cy, -bb.min.z);
        }

        const rotDeg = it.rotationDeg ?? (it.rotated ? 90 : 0);
        const group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(it.colorHex),
          roughness: 0.42,
          metalness: 0.06,
        });
        group.add(new THREE.Mesh(g, mat));

        // In AMS In-Place mode, render embedded numbers/ticks/accents attached to the plate quadrant!
        if (isAmsInplace && it.kind === 'plate') {
          const addAligned = (subBuf: MeshBuffers | undefined, colorHex: string, wx = 0, wy = 0, wz = 0) => {
            if (!subBuf || subBuf.positions.length === 0) return;
            const mcx = 0.5 * (subBuf.boundsMin[0] + subBuf.boundsMax[0]) + wx;
            const mcy = 0.5 * (subBuf.boundsMin[1] + subBuf.boundsMax[1]) + wy;
            if (
              geoSnap.quads.length > 1 &&
              (mcx < bb.min.x - 2 || mcx > bb.max.x + 2 || mcy < bb.min.y - 2 || mcy > bb.max.y + 2)
            ) {
              return;
            }
            const sg = buffersToGeometry(subBuf);
            sg.translate(wx - cx, wy - cy, wz - (flipItem ? bb.max.z : bb.min.z));
            if (flipItem) sg.rotateX(Math.PI);
            group.add(
              new THREE.Mesh(
                sg,
                new THREE.MeshStandardMaterial({
                  color: new THREE.Color(colorHex),
                  roughness: 0.38,
                })
              )
            );
          };

          const pIdx = Number(it.id.split('-')[1]) - 1;
          addAligned(geoSnap.plateAccents?.[pIdx], cfg.plate.secondary_color_hex);
          for (const [hStr, nb] of Object.entries(geoSnap.numbers)) {
            const h = Number(hStr);
            const nc = cfg.numbers[h];
            if (nc?.visible) addAligned(nb, nc.color_hex, nc.x, nc.y, nc.z_offset);
          }
          for (const [hStr, tb] of Object.entries(geoSnap.ticks)) {
            const tc = cfg.ticks[Number(hStr)];
            if (tc?.visible) addAligned(tb, tc.color_hex);
          }
          if (!amsEmbeddedRendered) {
            if (cfg.minute_track?.visible) addAligned(geoSnap.minuteTrack, cfg.minute_track.color_hex);
            if (cfg.plate.bezel?.visible) addAligned(geoSnap.bezel, cfg.plate.bezel.color_hex);
            for (const dk of ['text1', 'text2', 'svg'] as const) {
              if (cfg.decor?.[dk]?.visible) addAligned(geoSnap.decor?.[dk], cfg.decor[dk].color_hex);
            }
            amsEmbeddedRendered = true;
          }
        }

        group.rotation.z = (rotDeg * Math.PI) / 180;
        group.position.set(
          originX + it.centerX,
          originY - pl.bedY + it.centerY,
          0.1
        );
        this.rootGroup.add(group);
      }
    });

    if (arr.plates.length > 0) {
      const centerX = totalW * 0.5;
      const centerY = -totalH * 0.5;
      this.controls.target.set(centerX, centerY, 0);
      const dist = Math.max(totalW, totalH) * 1.35 + 150;
      this.camera.position.set(centerX, centerY - dist * 0.45, dist);
      this.controls.update();
    }

    return { plateCount: arr.plates.length, itemCount, unplaced: arr.unplaced };
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}
