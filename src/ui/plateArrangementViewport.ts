import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MeshBuffers } from '../geometry/manifoldEngine';
import { computePlateArrangement } from '../geometry/plateLayout';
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

  update(store: AppStore): { plateCount: number; unplaced: string[] } {
    this.rootGroup.clear();
    const geoSnap = store.lastGeometry;
    const actualSizes: Record<string, { w: number; h: number }> = {};
    if (geoSnap) {
      geoSnap.quads.forEach((q, i) => {
        actualSizes[`plate-${i + 1}`] = {
          w: Math.max(1, q.boundsMax[0] - q.boundsMin[0]),
          h: Math.max(1, q.boundsMax[1] - q.boundsMin[1]),
        };
      });
      for (const [h, n] of Object.entries(geoSnap.numbers)) {
        actualSizes[`num-${h}`] = {
          w: Math.max(1, n.boundsMax[0] - n.boundsMin[0]),
          h: Math.max(1, n.boundsMax[1] - n.boundsMin[1]),
        };
      }
      for (const [h, t] of Object.entries(geoSnap.ticks)) {
        actualSizes[`tick-${h}`] = {
          w: Math.max(1, t.boundsMax[0] - t.boundsMin[0]),
          h: Math.max(1, t.boundsMax[1] - t.boundsMin[1]),
        };
      }
      for (const [k, hm] of Object.entries(geoSnap.hands ?? {})) {
        if (!hm) continue;
        actualSizes[`hand-${k}`] = {
          w: Math.max(1, hm.boundsMax[0] - hm.boundsMin[0]),
          h: Math.max(1, hm.boundsMax[1] - hm.boundsMin[1]),
        };
      }
    }
    const arr = computePlateArrangement(store.config, 8, 10, actualSizes);
    const gapBetweenPlates = 35;

    const cols = Math.max(1, Math.ceil(Math.sqrt(arr.plates.length)));
    let totalW = 0;
    let totalH = 0;

    arr.plates.forEach((pl, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const originX = col * (pl.bedX + gapBetweenPlates);
      const originY = -row * (pl.bedY + gapBetweenPlates);
      totalW = Math.max(totalW, originX + pl.bedX);
      totalH = Math.max(totalH, Math.abs(originY) + pl.bedY);

      // Build plate slab
      const bedGeo = new THREE.BoxGeometry(pl.bedX, pl.bedY, 2);
      const bedMat = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.8,
        metalness: 0.1,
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
        let buf: MeshBuffers | undefined;
        if (it.kind === 'plate') {
          const pIdx = Number(it.id.split('-')[1]) - 1;
          buf = geoSnap.quads[pIdx];
        } else if (it.kind === 'number') {
          const h = Number(it.id.split('-')[1]);
          buf = geoSnap.numbers[h];
        } else if (it.kind === 'tick') {
          const h = Number(it.id.split('-')[1]);
          buf = geoSnap.ticks[h];
        } else if (it.kind === 'hand') {
          const k = it.id.split('-')[1] as 'hour' | 'minute' | 'second';
          buf = geoSnap.hands?.[k];
        }
        if (!buf || buf.positions.length === 0) continue;

        const g = buffersToGeometry(buf);
        g.computeBoundingBox();
        const bb = g.boundingBox!;
        const cx = 0.5 * (bb.min.x + bb.max.x);
        const cy = 0.5 * (bb.min.y + bb.max.y);
        const minZ = bb.min.z;
        g.translate(-cx, -cy, -minZ);

        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(it.colorHex),
          roughness: 0.42,
          metalness: 0.06,
        });
        const mesh = new THREE.Mesh(g, mat);
        if (it.rotated) {
          mesh.rotation.z = Math.PI * 0.5;
        }
        mesh.position.set(
          originX + it.x + it.w * 0.5,
          originY - (it.y + it.h * 0.5),
          0.1
        );
        this.rootGroup.add(mesh);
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

    return { plateCount: arr.plates.length, unplaced: arr.unplaced };
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}
