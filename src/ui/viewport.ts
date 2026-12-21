import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MeshBuffers } from '../geometry/manifoldEngine';
import { tr } from '../i18n/translator';
import { AppStore, GeometrySnapshot } from '../state/store';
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

export class ClockViewport {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;

  private quadGroup = new THREE.Group();
  private numGroup = new THREE.Group();
  private tickGroup = new THREE.Group();
  private handGroup = new THREE.Group();
  private selectionGroup = new THREE.Group();
  private gridHelper: THREE.GridHelper;

  private numMeshes = new Map<number, THREE.Mesh>();
  private tickMeshes = new Map<number, THREE.Mesh>();
  private handMeshes = new Map<'hour' | 'minute' | 'second', THREE.Mesh>();
  private activeTab: 'numbers' | 'plate' | 'hands' = 'numbers';
  private activeHandKind: 'hour' | 'minute' | 'second' = 'minute';
  private enableTabDimming: boolean;
  private interactive: boolean;

  // Screen-space Gaussian silhouette glow pipeline
  private maskScene = new THREE.Scene();
  private maskMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    depthTest: false,
    depthWrite: false,
  });
  private rtMask: THREE.WebGLRenderTarget;
  private rtBlurH: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private blurHMat: THREE.ShaderMaterial;
  private blurVCompositeMat: THREE.ShaderMaterial;
  private postQuad: THREE.Mesh;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private isDraggingGroup = false;
  private dragMoved = false;
  private dragMode: 'move' | 'rotate' | 'thickness' | 'z_offset' = 'move';
  private modAnchorX = 0;
  private modAnchorY = 0;
  private dragStartWorld = new THREE.Vector3();
  private dragStartCoords = new Map<number, { x: number; y: number }>();
  private dragStartAngles = new Map<number, number>();
  private dragStartInitialAngles = new Map<number, number>();
  private dragStartThick = new Map<number, number>();
  private dragStartInitialThick = new Map<number, number>();
  private dragStartZ = new Map<number, number>();
  private dragStartSnapshot = '';
  private dragHud: HTMLDivElement;
  private lastClientX = 0;
  private lastClientY = 0;
  private lastWorldPt = new THREE.Vector3();
  private bgClickStart: { x: number; y: number } | null = null;
  private pendingHit: { hour: number; kind: 'number' | 'tick'; multi: boolean; x: number; y: number } | null = null;

  constructor(
    private container: HTMLElement,
    private store: AppStore,
    enableTabDimming = true,
    interactive = true
  ) {
    this.enableTabDimming = enableTabDimming;
    this.interactive = interactive;
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.scene.background = new THREE.Color(getPalette().glBgHex);
    this.camera = new THREE.PerspectiveCamera(35, w / h, 5, 5000);
    this.camera.position.set(0, 0, this.getFitDistance());

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.dragHud = document.createElement('div');
    this.dragHud.className = 'viewport-drag-hud';
    container.appendChild(this.dragHud);

    const dpr = Math.min(window.devicePixelRatio, 2);
    const fw = Math.max(1, Math.floor(w * dpr));
    const fh = Math.max(1, Math.floor(h * dpr));
    const rw = Math.max(1, Math.floor(w * 0.5));
    const rh = Math.max(1, Math.floor(h * 0.5));
    this.rtMask = new THREE.WebGLRenderTarget(fw, fh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: 4,
    });
    this.rtBlurH = new THREE.WebGLRenderTarget(rw, rh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    const quadVert = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;
    this.blurHMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: this.rtMask.texture },
        uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
      },
      vertexShader: quadVert,
      fragmentShader: `
        uniform sampler2D tInput;
        uniform vec2 uTexel;
        varying vec2 vUv;
        void main() {
          float sum = 0.0;
          sum += texture2D(tInput, vUv - vec2(4.0 * uTexel.x, 0.0)).r * 0.05;
          sum += texture2D(tInput, vUv - vec2(3.0 * uTexel.x, 0.0)).r * 0.09;
          sum += texture2D(tInput, vUv - vec2(2.0 * uTexel.x, 0.0)).r * 0.12;
          sum += texture2D(tInput, vUv - vec2(1.0 * uTexel.x, 0.0)).r * 0.15;
          sum += texture2D(tInput, vUv).r * 0.18;
          sum += texture2D(tInput, vUv + vec2(1.0 * uTexel.x, 0.0)).r * 0.15;
          sum += texture2D(tInput, vUv + vec2(2.0 * uTexel.x, 0.0)).r * 0.12;
          sum += texture2D(tInput, vUv + vec2(3.0 * uTexel.x, 0.0)).r * 0.09;
          sum += texture2D(tInput, vUv + vec2(4.0 * uTexel.x, 0.0)).r * 0.05;
          gl_FragColor = vec4(sum, sum, sum, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.blurVCompositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tBlurH: { value: this.rtBlurH.texture },
        tMask: { value: this.rtMask.texture },
        uTexel: { value: new THREE.Vector2(1 / rw, 1 / rh) },
        uColor: { value: new THREE.Color(getPalette().accent) },
      },
      vertexShader: quadVert,
      fragmentShader: `
        uniform sampler2D tBlurH;
        uniform sampler2D tMask;
        uniform vec2 uTexel;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float sum = 0.0;
          sum += texture2D(tBlurH, vUv - vec2(0.0, 4.0 * uTexel.y)).r * 0.05;
          sum += texture2D(tBlurH, vUv - vec2(0.0, 3.0 * uTexel.y)).r * 0.09;
          sum += texture2D(tBlurH, vUv - vec2(0.0, 2.0 * uTexel.y)).r * 0.12;
          sum += texture2D(tBlurH, vUv - vec2(0.0, 1.0 * uTexel.y)).r * 0.15;
          sum += texture2D(tBlurH, vUv).r * 0.18;
          sum += texture2D(tBlurH, vUv + vec2(0.0, 1.0 * uTexel.y)).r * 0.15;
          sum += texture2D(tBlurH, vUv + vec2(0.0, 2.0 * uTexel.y)).r * 0.12;
          sum += texture2D(tBlurH, vUv + vec2(0.0, 3.0 * uTexel.y)).r * 0.09;
          sum += texture2D(tBlurH, vUv + vec2(0.0, 4.0 * uTexel.y)).r * 0.05;
          float mask = texture2D(tMask, vUv).r;
          float alpha = clamp((sum - mask) * 2.4, 0.0, 1.0);
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    this.postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurHMat);
    this.postScene.add(this.postQuad);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    const amb = new THREE.AmbientLight(0xffffff, 0.75);
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.85);
    dir1.position.set(300, 400, 600);
    const dir2 = new THREE.DirectionalLight(0xdbeafe, 0.35);
    dir2.position.set(-300, -250, 350);
    this.scene.add(amb, dir1, dir2);

    this.gridHelper = new THREE.GridHelper(600, 30, 0x64748b, 0x94a3b8);
    this.gridHelper.rotation.x = Math.PI * 0.5;
    this.gridHelper.position.z = -0.05;
    const gMat = this.gridHelper.material as THREE.Material;
    gMat.transparent = true;
    gMat.opacity = 0.35;

    this.scene.add(this.gridHelper, this.quadGroup, this.numGroup, this.tickGroup, this.handGroup, this.selectionGroup);

    onThemeChange((pal) => {
      this.scene.background = new THREE.Color(pal.glBgHex);
      this.updateSelectionBoxes();
    });
    this.store.onSelectionChange(() => this.updateSelectionBoxes());
    this.store.onTickSelectionChange(() => this.updateSelectionBoxes());
    this.store.onFocusChange(() => {
      this.applyTabOpacity();
      this.updateSelectionBoxes();
    });
    this.store.onLiveTransform(() => this.applyExplode());

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);

    this.bindPointerEvents();
    this.animate();
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const dpr = Math.min(window.devicePixelRatio, 2);
    const fw = Math.max(1, Math.floor(w * dpr));
    const fh = Math.max(1, Math.floor(h * dpr));
    const rw = Math.max(1, Math.floor(w * 0.5));
    const rh = Math.max(1, Math.floor(h * 0.5));
    this.rtMask.setSize(fw, fh);
    this.rtBlurH.setSize(rw, rh);
    this.blurHMat.uniforms.uTexel.value.set(1 / rw, 1 / rh);
    this.blurVCompositeMat.uniforms.uTexel.value.set(1 / rw, 1 / rh);
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
  }

  setActiveEditorTab(tab: 'numbers' | 'plate' | 'hands'): void {
    this.activeTab = tab;
    this.applyTabOpacity();
    this.updateSelectionBoxes();
  }

  setActiveHandKind(kind: 'hour' | 'minute' | 'second'): void {
    this.activeHandKind = kind;
    this.updateSelectionBoxes();
  }

  private applyTabOpacity(): void {
    const setGroupOpacity = (group: THREE.Group, op: number) => {
      const isTrans = op < 0.99;
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (mat && typeof mat.opacity === 'number') {
            mat.transparent = isTrans;
            mat.opacity = op;
            mat.depthWrite = !isTrans;
            obj.renderOrder = isTrans ? 1 : 0;
            mat.needsUpdate = true;
          }
        }
      });
    };
    if (!this.enableTabDimming) {
      setGroupOpacity(this.quadGroup, 1);
      setGroupOpacity(this.numGroup, 1);
      setGroupOpacity(this.tickGroup, 1);
      setGroupOpacity(this.handGroup, 1);
      return;
    }
    const dim = 0.32;
    const isNumTab = this.activeTab === 'numbers';
    const focusTick = this.store.activeFocus === 'tick';
    setGroupOpacity(this.quadGroup, this.activeTab === 'plate' ? 1 : dim);
    setGroupOpacity(this.handGroup, this.activeTab === 'hands' ? 1 : dim);
    setGroupOpacity(this.numGroup, isNumTab && !focusTick ? 1 : dim);
    setGroupOpacity(this.tickGroup, isNumTab && focusTick ? 1 : dim);
  }

  setGridVisible(vis: boolean): void {
    this.gridHelper.visible = vis;
  }

  setTabDimmingEnabled(enabled: boolean): void {
    this.enableTabDimming = enabled;
    this.applyTabOpacity();
  }

  private getFitDistance(): number {
    return Math.max(820, this.store.config.plate.diameter_mm * 2.65);
  }

  setCameraPreset(preset: 'front' | 'back' | 'iso' | 'reset'): void {
    const d = this.getFitDistance();
    this.controls.target.set(0, 0, 0);
    if (preset === 'front' || preset === 'reset') {
      this.camera.position.set(0, 0, d);
    } else if (preset === 'back') {
      this.camera.position.set(0, 0, -d);
    } else if (preset === 'iso') {
      this.camera.position.set(d * 0.52, -d * 0.45, d * 0.82);
    }
    this.controls.update();
  }

  updateGeometry(geo: GeometrySnapshot): void {
    this.quadGroup.clear();
    this.numGroup.clear();
    this.tickGroup.clear();
    this.handGroup.clear();
    this.numMeshes.clear();
    this.tickMeshes.clear();
    this.handMeshes.clear();

    const cfg = this.store.config;
    const qMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.quadrant_color),
      roughness: 0.45,
      metalness: 0.05,
    });

    geo.quads.forEach((qBuf) => {
      const m = new THREE.Mesh(buffersToGeometry(qBuf), qMat);
      this.quadGroup.add(m);
    });

    for (const [hStr, nBuf] of Object.entries(geo.numbers)) {
      const h = Number(hStr);
      const nc = cfg.numbers[h];
      if (!nc?.visible) continue;
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(nc.color_hex),
        roughness: 0.38,
        metalness: 0.08,
      });
      const m = new THREE.Mesh(buffersToGeometry(nBuf), mat);
      m.position.set(nc.x, nc.y, nc.z_offset);
      m.userData.hour = h;
      m.userData.kind = 'number';
      this.numGroup.add(m);
      this.numMeshes.set(h, m);
    }

    for (const [hStr, tBuf] of Object.entries(geo.ticks)) {
      const h = Number(hStr);
      const tc = cfg.ticks[h];
      if (!tc?.visible) continue;
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(tc.color_hex),
        roughness: 0.4,
      });
      const tm = new THREE.Mesh(buffersToGeometry(tBuf), mat);
      tm.userData.hour = h;
      tm.userData.kind = 'tick';
      this.tickGroup.add(tm);
      this.tickMeshes.set(h, tm);
    }

    const plateFrontZ =
      cfg.plate.thickness_mm +
      (cfg.plate.style === 'rim' || cfg.plate.custom_bump_formula_enabled
        ? Math.max(0, cfg.plate.style_depth_mm)
        : 0);
    const hands = geo.hands ?? {};
    const hAngleDeg = 90 - ((cfg.hands.preview_hour % 12) + (cfg.hands.preview_minute % 60) / 60) * 30;
    const mAngleDeg = 90 - ((cfg.hands.preview_minute % 60) + (cfg.hands.preview_second % 60) / 60) * 6;
    const sAngleDeg = 90 - (cfg.hands.preview_second % 60) * 6;
    const stack: Array<{ key: 'hour' | 'minute' | 'second'; z: number; angleDeg: number }> = [
      { key: 'hour', z: plateFrontZ + 3.0, angleDeg: hAngleDeg },
      { key: 'minute', z: plateFrontZ + 6.5, angleDeg: mAngleDeg },
      { key: 'second', z: plateFrontZ + 10.0, angleDeg: sAngleDeg },
    ];
    for (const s of stack) {
      const hBuf = hands[s.key];
      const hc = cfg.hands[s.key];
      if (!hBuf || !hc?.visible || hBuf.positions.length === 0) continue;
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hc.color_hex),
        roughness: 0.35,
        metalness: 0.12,
      });
      const hm = new THREE.Mesh(buffersToGeometry(hBuf), mat);
      hm.position.set(0, 0, s.z);
      hm.rotation.z = (s.angleDeg * Math.PI) / 180;
      this.handGroup.add(hm);
      this.handMeshes.set(s.key, hm);
    }

    this.applyExplode();
    this.applyTabOpacity();
    this.updateSelectionBoxes();
  }

  updateSelectionBoxes(): void {
    this.maskScene.clear();
    if (!this.interactive) {
      this.numMeshes.forEach((m) => {
        (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0;
      });
      this.tickMeshes.forEach((tm) => {
        (tm.material as THREE.MeshStandardMaterial).emissiveIntensity = 0;
      });
      return;
    }
    const accentColor = new THREE.Color(getPalette().accent);
    this.blurVCompositeMat.uniforms.uColor.value.copy(accentColor);

    const zero = new THREE.Color(0x000000);
    this.numMeshes.forEach((m) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.emissive.copy(zero);
      mat.emissiveIntensity = 0;
    });
    this.tickMeshes.forEach((tm) => {
      const mat = tm.material as THREE.MeshStandardMaterial;
      mat.emissive.copy(zero);
      mat.emissiveIntensity = 0;
    });
    this.quadGroup.children.forEach((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
        mat.emissive.copy(zero);
        mat.emissiveIntensity = 0;
      }
    });
    this.handMeshes.forEach((hm) => {
      const mat = hm.material as THREE.MeshStandardMaterial;
      mat.emissive.copy(zero);
      mat.emissiveIntensity = 0;
    });

    if (this.activeTab === 'numbers') {
      const focusNum = this.store.activeFocus === 'number';
      if (focusNum) {
        for (const h of this.store.selectedHours) {
          const m = this.numMeshes.get(h);
          if (m) {
            const mat = m.material as THREE.MeshStandardMaterial;
            mat.emissive.copy(accentColor);
            mat.emissiveIntensity = 0.14;
            const clone = new THREE.Mesh(m.geometry, this.maskMat);
            clone.position.copy(m.position);
            clone.rotation.copy(m.rotation);
            clone.scale.copy(m.scale);
            this.maskScene.add(clone);
          }
        }
      } else {
        for (const h of this.store.selectedTickHours) {
          const tm = this.tickMeshes.get(h);
          if (tm) {
            const mat = tm.material as THREE.MeshStandardMaterial;
            mat.emissive.copy(accentColor);
            mat.emissiveIntensity = 0.14;
            const clone = new THREE.Mesh(tm.geometry, this.maskMat);
            clone.position.copy(tm.position);
            clone.position.z += this.tickGroup.position.z;
            this.maskScene.add(clone);
          }
        }
      }
    } else if (this.activeTab === 'plate') {
      this.quadGroup.children.forEach((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.emissive.copy(accentColor);
        mat.emissiveIntensity = 0.14;
        const clone = new THREE.Mesh(m.geometry, this.maskMat);
        clone.position.copy(m.position);
        clone.rotation.copy(m.rotation);
        clone.scale.copy(m.scale);
        this.maskScene.add(clone);
      });
    } else if (this.activeTab === 'hands') {
      const hm = this.handMeshes.get(this.activeHandKind);
      if (hm) {
        const mat = hm.material as THREE.MeshStandardMaterial;
        mat.emissive.copy(accentColor);
        mat.emissiveIntensity = 0.14;
        const clone = new THREE.Mesh(hm.geometry, this.maskMat);
        clone.position.copy(hm.position).add(this.handGroup.position);
        clone.rotation.copy(hm.rotation);
        clone.scale.copy(hm.scale);
        this.maskScene.add(clone);
      }
    }
  }

  applyExplode(): void {
    const exp = this.store.explodeFactor;
    this.quadGroup.visible = this.store.showQuadrant;

    const quads = this.quadGroup.children as THREE.Mesh[];
    if (quads.length > 1) {
      quads.forEach((q) => {
        q.geometry.computeBoundingBox();
        const c = new THREE.Vector3();
        q.geometry.boundingBox?.getCenter(c);
        const len = Math.hypot(c.x, c.y) || 1;
        q.position.set((exp * 45 * c.x) / len, (exp * 45 * c.y) / len, -exp * 10);
      });
    } else if (quads.length === 1) {
      quads[0].position.set(0, 0, -exp * 10);
    }

    this.numMeshes.forEach((m, h) => {
      const nc = this.store.config.numbers[h];
      if (!nc) return;
      const len = Math.hypot(nc.x, nc.y) || 1;
      const rx = (nc.x / len) * exp * 55;
      const ry = (nc.y / len) * exp * 55;
      const rz = nc.z_offset + exp * (55 + (h % 2) * 18);
      m.position.set(nc.x + rx, nc.y + ry, rz);
    });

    this.tickMeshes.forEach((tm, h) => {
      const rad = ((90 - h * 30) * Math.PI) / 180;
      tm.position.set(Math.cos(rad) * exp * 35, Math.sin(rad) * exp * 35, exp * 28);
    });
    this.tickGroup.position.set(0, 0, 0);

    const cfg = this.store.config;
    const hAngleDeg = 90 - ((cfg.hands.preview_hour % 12) + (cfg.hands.preview_minute % 60) / 60) * 30;
    const mAngleDeg = 90 - ((cfg.hands.preview_minute % 60) + (cfg.hands.preview_second % 60) / 60) * 6;
    const sAngleDeg = 90 - (cfg.hands.preview_second % 60) * 6;
    const hMesh = this.handMeshes.get('hour');
    const mMesh = this.handMeshes.get('minute');
    const sMesh = this.handMeshes.get('second');
    if (hMesh) hMesh.rotation.z = (hAngleDeg * Math.PI) / 180;
    if (mMesh) mMesh.rotation.z = (mAngleDeg * Math.PI) / 180;
    if (sMesh) sMesh.rotation.z = (sAngleDeg * Math.PI) / 180;
    this.handGroup.position.set(0, 0, exp * 25);

    this.updateSelectionBoxes();
  }

  private bindPointerEvents(): void {
    if (!this.interactive) return;
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const targets = [...this.numMeshes.values(), ...this.tickMeshes.values()];
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const selectedHit = hits.find((hit) =>
          this.store.selectedHours.has(Number(hit.object.userData.hour))
        );

        if (selectedHit && !(ev.ctrlKey || ev.metaKey)) {
          // Already selected: immediately start group drag for all selected hours
          if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragStartWorld)) {
            this.isDraggingGroup = true;
            this.dragMoved = false;
            this.dragMode = 'move';
            this.lastClientX = ev.clientX;
            this.lastClientY = ev.clientY;
            this.lastWorldPt.copy(this.dragStartWorld);
            this.dragStartSnapshot = JSON.stringify(this.store.config);
            this.controls.enabled = false;
            this.dragStartCoords.clear();
            this.dragStartAngles.clear();
            this.dragStartInitialAngles.clear();
            this.dragStartThick.clear();
            this.dragStartInitialThick.clear();
            this.dragStartZ.clear();
            for (const sh of this.store.selectedHours) {
              const nc = this.store.config.numbers[sh];
              if (nc) {
                this.dragStartCoords.set(sh, { x: nc.x, y: nc.y });
                this.dragStartAngles.set(sh, nc.angle_deg);
                this.dragStartInitialAngles.set(sh, nc.angle_deg);
                this.dragStartThick.set(sh, nc.thickness);
                this.dragStartInitialThick.set(sh, nc.thickness);
                this.dragStartZ.set(sh, nc.z_offset);
              }
            }
          }
          return;
        }

        const h = Number(hits[0].object.userData.hour);
        const kind = (hits[0].object.userData.kind as 'number' | 'tick') || 'number';
        this.pendingHit = {
          hour: h,
          kind,
          multi: ev.ctrlKey || ev.metaKey,
          x: ev.clientX,
          y: ev.clientY,
        };
      } else {
        this.bgClickStart = { x: ev.clientX, y: ev.clientY };
      }
    });

    dom.addEventListener('pointermove', (ev) => {
      if (!this.isDraggingGroup) return;
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const pt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, pt)) {
        this.lastClientX = ev.clientX;
        this.lastClientY = ev.clientY;
        this.lastWorldPt.copy(pt);
        const wantMode: 'move' | 'rotate' | 'thickness' | 'z_offset' =
          ev.ctrlKey || ev.metaKey
            ? 'rotate'
            : ev.shiftKey
              ? 'thickness'
              : ev.altKey
                ? 'z_offset'
                : 'move';
        this.switchDragMode(wantMode);

              if (this.dragMode === 'rotate') {
                const deltaDeg = Math.round((ev.clientX - this.modAnchorX) * 0.5);
                if (Math.abs(deltaDeg) > 0) this.dragMoved = true;
                for (const [sh, startDeg] of this.dragStartAngles.entries()) {
                  const nc = this.store.config.numbers[sh];
                  if (!nc) continue;
                  let nextDeg = startDeg + deltaDeg;
                  if (nextDeg > 180) nextDeg -= 360;
                  if (nextDeg < -180) nextDeg += 360;
                  nc.angle_deg = nextDeg;
                  const m = this.numMeshes.get(sh);
                  const initDeg = this.dragStartInitialAngles.get(sh) ?? startDeg;
                  if (m) m.rotation.z = ((nextDeg - initDeg) * Math.PI) / 180;
                }
              } else if (this.dragMode === 'thickness') {
                const deltaT = Math.round((ev.clientX - this.modAnchorX) * 0.15 * 2) / 2;
                if (Math.abs(deltaT) > 0) this.dragMoved = true;
                for (const [sh, startT] of this.dragStartThick.entries()) {
                  const nc = this.store.config.numbers[sh];
                  if (!nc) continue;
                  const nextT = Math.max(1, Math.min(30, startT + deltaT));
                  nc.thickness = nextT;
                  const m = this.numMeshes.get(sh);
                  const initT = this.dragStartInitialThick.get(sh) || startT || 1;
                  if (m) m.scale.z = nextT / initT;
                }
              } else if (this.dragMode === 'z_offset') {
                const deltaZ = Math.round((ev.clientX - this.modAnchorX) * 0.2 * 2) / 2;
                if (Math.abs(deltaZ) > 0) this.dragMoved = true;
                for (const [sh, startZ] of this.dragStartZ.entries()) {
                  const nc = this.store.config.numbers[sh];
                  if (!nc) continue;
                  const nextZ = Math.max(-20, Math.min(30, startZ + deltaZ));
                  nc.z_offset = nextZ;
                  const m = this.numMeshes.get(sh);
                  if (m) m.position.z = nextZ + this.store.explodeFactor * 35;
                }
              } else {
                const dx = pt.x - this.dragStartWorld.x;
                const dy = pt.y - this.dragStartWorld.y;
                if (Math.hypot(dx, dy) > 0.2) this.dragMoved = true;

                for (const [sh, start] of this.dragStartCoords.entries()) {
                  const nc = this.store.config.numbers[sh];
                  if (!nc) continue;
                  nc.x = Math.round((start.x + dx) * 10) / 10;
                  nc.y = Math.round((start.y + dy) * 10) / 10;
                  const m = this.numMeshes.get(sh);
                  if (m) m.position.set(nc.x, nc.y, nc.z_offset + this.store.explodeFactor * 35);
                }
              }
              this.updateSelectionBoxes();
              this.store.emitConfigChanged();
              this.updateDragHud(ev.clientX, ev.clientY);
            }
          });

    window.addEventListener('pointerup', (ev) => {
      this.dragHud.style.display = 'none';
      if (this.pendingHit) {
        const dist = Math.hypot(ev.clientX - this.pendingHit.x, ev.clientY - this.pendingHit.y);
        const hit = this.pendingHit;
        this.pendingHit = null;
        if (dist < 5) {
          this.store.setActiveFocus(hit.kind);
          this.store.selectHour(hit.hour, hit.multi);
          this.store.selectTickHour(hit.hour, hit.multi);
        }
      }
      if (this.bgClickStart) {
        const dist = Math.hypot(ev.clientX - this.bgClickStart.x, ev.clientY - this.bgClickStart.y);
        this.bgClickStart = null;
        if (dist < 5) {
          this.store.clearSelection();
        }
      }
      if (this.isDraggingGroup) {
        this.isDraggingGroup = false;
        this.controls.enabled = true;
        if (this.dragMoved) {
          this.store.pushUndoSnapshot(this.dragStartSnapshot);
          this.store.emitConfigChanged();
          this.store.requestRebuild(false);
        }
      }
    });

    const onModifierKey = (ev: KeyboardEvent) => {
      if (!this.isDraggingGroup) return;
      const wantMode: 'move' | 'rotate' | 'thickness' | 'z_offset' =
        ev.ctrlKey || ev.metaKey
          ? 'rotate'
          : ev.shiftKey
            ? 'thickness'
            : ev.altKey
              ? 'z_offset'
              : 'move';
      this.switchDragMode(wantMode);
    };
    window.addEventListener('keydown', onModifierKey);
    window.addEventListener('keyup', onModifierKey);
  }

  private switchDragMode(wantMode: 'move' | 'rotate' | 'thickness' | 'z_offset'): void {
    if (wantMode === this.dragMode) return;
    this.dragMode = wantMode;
    this.modAnchorX = this.lastClientX;
    this.modAnchorY = this.lastClientY;
    this.dragStartWorld.copy(this.lastWorldPt);
    for (const sh of this.store.selectedHours) {
      const nc = this.store.config.numbers[sh];
      if (!nc) continue;
      this.dragStartCoords.set(sh, { x: nc.x, y: nc.y });
      this.dragStartAngles.set(sh, nc.angle_deg);
      this.dragStartThick.set(sh, nc.thickness);
      this.dragStartZ.set(sh, nc.z_offset);
    }
    this.updateDragHud(this.lastClientX, this.lastClientY);
  }

  private updateDragHud(clientX: number, clientY: number): void {
    const rect = this.container.getBoundingClientRect();
    this.dragHud.style.left = `${clientX - rect.left}px`;
    this.dragHud.style.top = `${clientY - rect.top + 22}px`;
    this.dragHud.style.display = 'block';

    const nc = this.store.config.numbers[this.store.selectedHour];
    if (!nc) return;

    if (this.dragMode === 'rotate') {
      const pct = ((nc.angle_deg + 180) / 360) * 100;
      this.dragHud.innerHTML = `
        <div class="hud-row"><span>← ${tr('hud.rotation')}</span><span class="hud-val">${nc.angle_deg}° →</span></div>
        <div class="hud-track-h"><div class="hud-thumb" style="left:${pct}%;top:50%"></div></div>
      `;
    } else if (this.dragMode === 'thickness') {
      const pct = ((nc.thickness - 1) / 29) * 100;
      this.dragHud.innerHTML = `
        <div class="hud-row"><span>← ${tr('hud.thickness')}</span><span class="hud-val">${nc.thickness.toFixed(1)} mm →</span></div>
        <div class="hud-track-h"><div class="hud-thumb" style="left:${pct}%;top:50%"></div></div>
      `;
    } else if (this.dragMode === 'z_offset') {
      const pct = ((nc.z_offset + 20) / 50) * 100;
      this.dragHud.innerHTML = `
        <div class="hud-row"><span>← ${tr('hud.z_offset')}</span><span class="hud-val">${nc.z_offset.toFixed(1)} mm →</span></div>
        <div class="hud-track-h"><div class="hud-thumb" style="left:${pct}%;top:50%"></div></div>
      `;
    } else {
      this.dragHud.innerHTML = `
        <div class="hud-label">↔ ↕ ${tr('hud.move_xy')}</div>
        <div class="hud-val" style="text-align:center">X: ${nc.x.toFixed(1)} • Y: ${nc.y.toFixed(1)}</div>
      `;
    }
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.controls.update();

    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    if (this.maskScene.children.length > 0) {
      this.renderer.setRenderTarget(this.rtMask);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear();
      this.renderer.render(this.maskScene, this.camera);

      this.postQuad.material = this.blurHMat;
      this.renderer.setRenderTarget(this.rtBlurH);
      this.renderer.clear();
      this.renderer.render(this.postScene, this.postCam);

      this.postQuad.material = this.blurVCompositeMat;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.postScene, this.postCam);
    }
  };
}
