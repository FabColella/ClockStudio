import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { analyzeClockPrintability } from '../geometry/analysisEngine';
import { MeshBuffers } from '../geometry/manifoldEngine';
import { tr } from '../i18n/translator';
import { AppStore, GeometrySnapshot } from '../state/store';
import { getPalette, onThemeChange } from '../theme/themeManager';

export type EditorTabId = 'numbers' | 'plate' | 'hands' | 'decor' | 'analysis';

const WALL_COLORS: Record<'plaster' | 'slate' | 'oak' | 'sage', { hex: number; rough: number }> = {
  plaster: { hex: 0xf4f2ec, rough: 0.92 },
  slate: { hex: 0x222731, rough: 0.85 },
  oak: { hex: 0xb5895a, rough: 0.72 },
  sage: { hex: 0xc5d1c3, rough: 0.88 },
};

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
  private bezelGroup = new THREE.Group();
  private capGroup = new THREE.Group();
  private numGroup = new THREE.Group();
  private tickGroup = new THREE.Group();
  private trackGroup = new THREE.Group();
  private decorGroup = new THREE.Group();
  private handGroup = new THREE.Group();
  private thinHighlightGroup = new THREE.Group();
  private snapGuideGroup = new THREE.Group();
  private cadGuidesGroup = new THREE.Group();
  private wallMesh: THREE.Mesh;
  private ledHaloLight: THREE.PointLight;
  private gridHelper: THREE.GridHelper;

  private numMeshes = new Map<number, THREE.Mesh>();
  private tickMeshes = new Map<number, THREE.Mesh>();
  private handMeshes = new Map<'hour' | 'minute' | 'second', THREE.Mesh>();
  private decorMeshes = new Map<'text1' | 'text2' | 'svg', THREE.Mesh>();
  private bezelMesh: THREE.Mesh | null = null;
  private capMesh: THREE.Mesh | null = null;
  private trackMesh: THREE.Mesh | null = null;

  private activeTab: EditorTabId = 'numbers';
  private activePlateSub: 'plate' | 'bezel' | 'cap' = 'plate';
  private activeHandKind: 'hour' | 'minute' | 'second' = 'minute';
  private activeDecorSub: 'text1' | 'text2' | 'svg' = 'text1';
  private enableTabDimming: boolean;
  private interactive: boolean;
  private plateFrontZ = 12;

  public onPartTabJump?: (tab: EditorTabId, sub?: string) => void;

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
  private pendingHit: {
    hour?: number;
    kind: 'number' | 'tick' | 'plate' | 'bezel' | 'cap' | 'hand' | 'decor' | 'track';
    sub?: string;
    multi: boolean;
    x: number;
    y: number;
  } | null = null;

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
    this.camera = new THREE.PerspectiveCamera(35, w / h, 5, 5500);
    this.camera.position.set(0, 0, this.getFitDistance());

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
          sum += texture2D(tBlurH, vUv + vec2(2.0 * uTexel.y)).r * 0.12;
          sum += texture2D(tBlurH, vUv + vec2(3.0 * uTexel.y)).r * 0.09;
          sum += texture2D(tBlurH, vUv + vec2(4.0 * uTexel.y)).r * 0.05;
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

    const amb = new THREE.AmbientLight(0xffffff, 0.72);
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.92);
    dir1.position.set(280, 420, 620);
    dir1.castShadow = true;
    dir1.shadow.mapSize.set(2048, 2048);
    dir1.shadow.camera.near = 100;
    dir1.shadow.camera.far = 1600;
    const sc = 460;
    dir1.shadow.camera.left = -sc;
    dir1.shadow.camera.right = sc;
    dir1.shadow.camera.top = sc;
    dir1.shadow.camera.bottom = -sc;
    dir1.shadow.bias = -0.0005;

    const dir2 = new THREE.DirectionalLight(0xdbeafe, 0.34);
    dir2.position.set(-300, -250, 350);

    this.ledHaloLight = new THREE.PointLight(0xffb457, 0, 520, 1.3);
    this.ledHaloLight.position.set(0, 0, -2);

    this.wallMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 1800),
      new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.9, metalness: 0.02 })
    );
    this.wallMesh.position.z = -5;
    this.wallMesh.receiveShadow = true;
    this.wallMesh.visible = false;

    this.scene.add(amb, dir1, dir2, this.ledHaloLight, this.wallMesh);

    this.gridHelper = new THREE.GridHelper(600, 30, 0x64748b, 0x94a3b8);
    this.gridHelper.rotation.x = Math.PI * 0.5;
    this.gridHelper.position.z = -0.05;
    const gMat = this.gridHelper.material as THREE.Material;
    gMat.transparent = true;
    gMat.opacity = 0.35;

    this.scene.add(
      this.gridHelper,
      this.quadGroup,
      this.bezelGroup,
      this.capGroup,
      this.trackGroup,
      this.decorGroup,
      this.numGroup,
      this.tickGroup,
      this.handGroup,
      this.thinHighlightGroup,
      this.snapGuideGroup,
      this.cadGuidesGroup
    );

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
    this.store.onLiveTransform(() => {
      this.syncWallAndHalo();
      this.refreshCadGuides();
      this.applyExplode();
    });

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);

    this.bindPointerEvents();
    this.animate();
  }

  private makeFilamentMaterial(hex: string): THREE.MeshStandardMaterial {
    const norm = hex.trim().toUpperCase();
    const swatch = this.store.config.printer.available_colors.find(
      (c) => c.hex.toUpperCase() === norm
    );
    const finish = swatch?.finish || 'satin';
    const roughness =
      finish === 'matte' ? 0.62 : finish === 'silk' ? 0.24 : finish === 'metallic' ? 0.18 : 0.38;
    const metalness =
      finish === 'matte' ? 0.03 : finish === 'silk' ? 0.28 : finish === 'metallic' ? 0.55 : 0.08;
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex),
      roughness,
      metalness,
    });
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

  setActiveEditorTab(tab: EditorTabId): void {
    this.activeTab = tab;
    this.applyTabOpacity();
    this.refreshThinHighlights();
    this.updateSelectionBoxes();
  }

  setActivePlateSub(sub: 'plate' | 'bezel' | 'cap'): void {
    this.activePlateSub = sub;
    this.applyTabOpacity();
    this.updateSelectionBoxes();
  }

  setActiveHandKind(kind: 'hour' | 'minute' | 'second'): void {
    this.activeHandKind = kind;
    this.updateSelectionBoxes();
  }

  setActiveDecorSub(sub: 'text1' | 'text2' | 'svg'): void {
    this.activeDecorSub = sub;
    this.applyTabOpacity();
    this.updateSelectionBoxes();
  }

  syncWallAndHalo(): void {
    const mode = this.store.wallPreviewMode;
    if (mode === 'off') {
      this.wallMesh.visible = false;
      this.ledHaloLight.intensity = 0;
      return;
    }
    const preset = WALL_COLORS[mode];
    const mat = this.wallMesh.material as THREE.MeshStandardMaterial;
    mat.color.setHex(preset.hex);
    mat.roughness = preset.rough;
    const standoff = this.store.config.plate.wall_standoffs
      ? Math.max(2, this.store.config.plate.standoff_height_mm)
      : 1.5;
    this.wallMesh.position.z = -standoff - 0.5;
    this.wallMesh.visible = true;
    this.ledHaloLight.position.z = -standoff * 0.4;
    this.ledHaloLight.intensity = this.store.config.plate.led_channel ? 380 : 0;
  }

  capturePngDataUrl(): string {
    const prevW = this.container.clientWidth;
    const prevH = this.container.clientHeight;
    this.renderer.setSize(prevW * 2, prevH * 2, false);
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.renderer.setSize(prevW, prevH);
    return url;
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
    if (!this.enableTabDimming || this.activeTab === 'analysis') {
      [
        this.quadGroup,
        this.bezelGroup,
        this.capGroup,
        this.numGroup,
        this.tickGroup,
        this.trackGroup,
        this.decorGroup,
        this.handGroup,
      ].forEach((g) => setGroupOpacity(g, 1));
      return;
    }
    const dim = 0.32;
    const isNumTab = this.activeTab === 'numbers';
    const isPlateTab = this.activeTab === 'plate';
    const focus = this.store.activeFocus;

    setGroupOpacity(this.quadGroup, isPlateTab && this.activePlateSub === 'plate' ? 1 : dim);
    setGroupOpacity(this.bezelGroup, isPlateTab && this.activePlateSub === 'bezel' ? 1 : dim);
    setGroupOpacity(this.capGroup, isPlateTab && this.activePlateSub === 'cap' ? 1 : dim);
    setGroupOpacity(this.handGroup, this.activeTab === 'hands' ? 1 : dim);
    setGroupOpacity(this.decorGroup, this.activeTab === 'decor' ? 1 : dim);
    setGroupOpacity(this.numGroup, isNumTab && focus === 'number' ? 1 : dim);
    setGroupOpacity(this.tickGroup, isNumTab && focus === 'tick' ? 1 : dim);
    setGroupOpacity(this.trackGroup, isNumTab && focus === 'track' ? 1 : dim);
  }

  setGridVisible(vis: boolean): void {
    this.gridHelper.visible = vis;
  }

  setTabDimmingEnabled(enabled: boolean): void {
    this.enableTabDimming = enabled;
    this.applyTabOpacity();
  }

  private getFitDistance(): number {
    const aspect = Math.max(1, this.store.config.plate.aspect_ratio || 1);
    return Math.max(820, this.store.config.plate.diameter_mm * aspect * 2.65);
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

  refreshThinHighlights(): void {
    this.thinHighlightGroup.clear();
    if (!this.store.config.thin_wall.enabled) return;
    const report = analyzeClockPrintability(this.store.config, this.store.lastGeometry);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.42,
      depthTest: false,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xdc2626 });
    for (const z of report.thinZones) {
      const box = new THREE.BoxGeometry(Math.max(4, z.w), Math.max(4, z.h), Math.max(1.5, z.d));
      const m = new THREE.Mesh(box, mat);
      m.position.set(z.x, z.y, z.z);
      m.renderOrder = 5;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), edgeMat);
      edges.position.copy(m.position);
      this.thinHighlightGroup.add(m, edges);
    }
  }

  refreshCadGuides(): void {
    this.cadGuidesGroup.clear();
    if (!this.store.guidesVisible) return;
    const cfg = this.store.config;
    const z = this.plateFrontZ + 0.6;

    // 1. Rear Movement Housing Footprint Box (amber outline)
    const mType = cfg.plate.movement_type || 'standard_56';
    const mw = 56 + 2 * cfg.clearance_mm;
    const mh = (mType === 'radio_70' ? 70 : mType === 'pendulum' ? 110 : 56) + 2 * cfg.clearance_mm;
    const my = mType === 'pendulum' ? -18 : 0;
    const hw = mw * 0.5;
    const hh = mh * 0.5;
    const boxPts = [
      new THREE.Vector3(-hw, my - hh, z),
      new THREE.Vector3(hw, my - hh, z),
      new THREE.Vector3(hw, my + hh, z),
      new THREE.Vector3(-hw, my + hh, z),
      new THREE.Vector3(-hw, my - hh, z),
    ];
    const mechMat = new THREE.LineDashedMaterial({
      color: 0xd97706,
      dashSize: 5,
      gapSize: 3,
      depthTest: false,
    });
    const mechLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(boxPts), mechMat);
    mechLine.computeLineDistances();
    mechLine.renderOrder = 6;
    this.cadGuidesGroup.add(mechLine);

    // 2. Hand Tip Sweep Circles (Hour, Minute, Second)
    const addCircle = (radius: number, colorHex: number) => {
      if (radius <= 5) return;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (2 * Math.PI * i) / 96;
        pts.push(new THREE.Vector3(radius * Math.cos(a), radius * Math.sin(a), z));
      }
      const cMat = new THREE.LineDashedMaterial({
        color: colorHex,
        dashSize: 4,
        gapSize: 4,
        transparent: true,
        opacity: 0.75,
        depthTest: false,
      });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cMat);
      line.computeLineDistances();
      line.renderOrder = 6;
      this.cadGuidesGroup.add(line);
    };

    if (cfg.hands.hour.visible) addCircle(cfg.hands.hour.length_mm, 0x3b82f6);
    if (cfg.hands.minute.visible) addCircle(cfg.hands.minute.length_mm, 0x10b981);
    if (cfg.hands.second.visible) addCircle(cfg.hands.second.length_mm, 0xef4444);
  }

  updateGeometry(geo: GeometrySnapshot): void {
    this.quadGroup.clear();
    this.bezelGroup.clear();
    this.capGroup.clear();
    this.numGroup.clear();
    this.tickGroup.clear();
    this.trackGroup.clear();
    this.decorGroup.clear();
    this.handGroup.clear();
    this.numMeshes.clear();
    this.tickMeshes.clear();
    this.handMeshes.clear();
    this.decorMeshes.clear();
    this.bezelMesh = null;
    this.capMesh = null;
    this.trackMesh = null;

    const cfg = this.store.config;
    const qMat = this.makeFilamentMaterial(cfg.quadrant_color);
    let maxFrontZ = cfg.plate.thickness_mm;

    geo.quads.forEach((qBuf, idx) => {
      maxFrontZ = Math.max(maxFrontZ, qBuf.boundsMax[2]);
      const m = new THREE.Mesh(buffersToGeometry(qBuf), qMat.clone());
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.kind = 'plate';
      m.userData.quadIdx = idx;
      this.quadGroup.add(m);
    });

    if (geo.plateAccents?.length) {
      const accMat = this.makeFilamentMaterial(cfg.plate.secondary_color_hex);
      geo.plateAccents.forEach((aBuf, idx) => {
        maxFrontZ = Math.max(maxFrontZ, aBuf.boundsMax[2]);
        const am = new THREE.Mesh(buffersToGeometry(aBuf), accMat.clone());
        am.castShadow = true;
        am.receiveShadow = true;
        am.userData.kind = 'plate';
        am.userData.isAccent = true;
        am.userData.quadIdx = idx;
        this.quadGroup.add(am);
      });
    }

    if (geo.bowtieKeys?.length) {
      const keyMat = this.makeFilamentMaterial(cfg.quadrant_color);
      geo.bowtieKeys.forEach((kBuf, idx) => {
        const km = new THREE.Mesh(buffersToGeometry(kBuf), keyMat.clone());
        km.userData.kind = 'plate';
        km.userData.isBowtie = true;
        km.userData.bowtieIdx = idx;
        km.visible = this.store.explodeFactor > 0.02;
        this.quadGroup.add(km);
      });
    }

    this.plateFrontZ = maxFrontZ;

    if (cfg.plate.bezel?.visible && geo.bezel && geo.bezel.positions.length > 0) {
      const bm = new THREE.Mesh(
        buffersToGeometry(geo.bezel),
        this.makeFilamentMaterial(cfg.plate.bezel.color_hex)
      );
      bm.castShadow = true;
      bm.receiveShadow = true;
      bm.userData.kind = 'bezel';
      this.bezelGroup.add(bm);
      this.bezelMesh = bm;
    }

    if (cfg.minute_track?.visible && geo.minuteTrack && geo.minuteTrack.positions.length > 0) {
      const trm = new THREE.Mesh(
        buffersToGeometry(geo.minuteTrack),
        this.makeFilamentMaterial(cfg.minute_track.color_hex)
      );
      trm.castShadow = true;
      trm.receiveShadow = true;
      trm.userData.kind = 'track';
      this.trackGroup.add(trm);
      this.trackMesh = trm;
    }

    for (const dk of ['text1', 'text2', 'svg'] as const) {
      const dc = cfg.decor?.[dk];
      const dbuf = geo.decor?.[dk];
      if (!dc?.visible || !dbuf || dbuf.positions.length === 0) continue;
      const dm = new THREE.Mesh(
        buffersToGeometry(dbuf),
        this.makeFilamentMaterial(dc.color_hex)
      );
      dm.castShadow = true;
      dm.receiveShadow = true;
      dm.userData.kind = 'decor';
      dm.userData.sub = dk;
      this.decorGroup.add(dm);
      this.decorMeshes.set(dk, dm);
    }

    for (const [hStr, nBuf] of Object.entries(geo.numbers)) {
      const h = Number(hStr);
      const nc = cfg.numbers[h];
      if (!nc?.visible) continue;
      const mat = this.makeFilamentMaterial(nc.color_hex);
      const m = new THREE.Mesh(buffersToGeometry(nBuf), mat);
      m.position.set(nc.x, nc.y, nc.z_offset);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.hour = h;
      m.userData.kind = 'number';
      this.numGroup.add(m);
      this.numMeshes.set(h, m);
    }

    for (const [hStr, tBuf] of Object.entries(geo.ticks)) {
      const h = Number(hStr);
      const tc = cfg.ticks[h];
      if (!tc?.visible) continue;
      const mat = this.makeFilamentMaterial(tc.color_hex);
      const tm = new THREE.Mesh(buffersToGeometry(tBuf), mat);
      tm.castShadow = true;
      tm.receiveShadow = true;
      tm.userData.hour = h;
      tm.userData.kind = 'tick';
      this.tickGroup.add(tm);
      this.tickMeshes.set(h, tm);
    }

    const hands = geo.hands ?? {};
    const hAngleDeg = 90 - ((cfg.hands.preview_hour % 12) + (cfg.hands.preview_minute % 60) / 60) * 30;
    const mAngleDeg = 90 - ((cfg.hands.preview_minute % 60) + (cfg.hands.preview_second % 60) / 60) * 6;
    const sAngleDeg = 90 - (cfg.hands.preview_second % 60) * 6;
    const stack: Array<{ key: 'hour' | 'minute' | 'second'; z: number; angleDeg: number }> = [
      { key: 'hour', z: maxFrontZ + 3.0, angleDeg: hAngleDeg },
      { key: 'minute', z: maxFrontZ + 6.5, angleDeg: mAngleDeg },
      { key: 'second', z: maxFrontZ + 10.0, angleDeg: sAngleDeg },
    ];
    for (const s of stack) {
      const hBuf = hands[s.key];
      const hc = cfg.hands[s.key];
      if (!hBuf || !hc?.visible || hBuf.positions.length === 0) continue;
      const mat = this.makeFilamentMaterial(hc.color_hex);
      const hm = new THREE.Mesh(buffersToGeometry(hBuf), mat);
      hm.position.set(0, 0, s.z);
      hm.rotation.z = (s.angleDeg * Math.PI) / 180;
      hm.castShadow = true;
      hm.userData.kind = 'hand';
      hm.userData.sub = s.key;
      this.handGroup.add(hm);
      this.handMeshes.set(s.key, hm);
    }

    if (cfg.plate.center_cap?.visible && geo.centerCap && geo.centerCap.positions.length > 0) {
      const capZ = cfg.hands.second.visible ? maxFrontZ + 12.2 : maxFrontZ + 9.2;
      const cm = new THREE.Mesh(
        buffersToGeometry(geo.centerCap),
        this.makeFilamentMaterial(cfg.plate.center_cap.color_hex)
      );
      cm.position.set(0, 0, capZ);
      cm.castShadow = true;
      cm.userData.kind = 'cap';
      this.capGroup.add(cm);
      this.capMesh = cm;
    }

    this.syncWallAndHalo();
    this.refreshThinHighlights();
    this.refreshCadGuides();
    this.applyExplode();
    this.applyTabOpacity();
    this.updateSelectionBoxes();
  }

  updateSelectionBoxes(): void {
    this.maskScene.clear();
    const zero = new THREE.Color(0x000000);
    const clearGroupEmissive = (grp: THREE.Group) => {
      grp.children.forEach((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (mat?.emissive) {
            mat.emissive.copy(zero);
            mat.emissiveIntensity = 0;
          }
        }
      });
    };
    [
      this.quadGroup,
      this.bezelGroup,
      this.capGroup,
      this.numGroup,
      this.tickGroup,
      this.trackGroup,
      this.decorGroup,
      this.handGroup,
    ].forEach(clearGroupEmissive);

    if (!this.interactive || this.activeTab === 'analysis') return;

    const accentColor = new THREE.Color(getPalette().accent);
    this.blurVCompositeMat.uniforms.uColor.value.copy(accentColor);

    const glowMesh = (m: THREE.Mesh | null | undefined, parentOffset?: THREE.Vector3) => {
      if (!m || !m.visible) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat?.emissive) {
        mat.emissive.copy(accentColor);
        mat.emissiveIntensity = 0.14;
      }
      const clone = new THREE.Mesh(m.geometry, this.maskMat);
      clone.position.copy(m.position);
      if (parentOffset) clone.position.add(parentOffset);
      clone.rotation.copy(m.rotation);
      clone.scale.copy(m.scale);
      this.maskScene.add(clone);
    };

    if (this.activeTab === 'numbers') {
      if (this.store.activeFocus === 'number') {
        for (const h of this.store.selectedHours) glowMesh(this.numMeshes.get(h));
      } else if (this.store.activeFocus === 'tick') {
        for (const h of this.store.selectedTickHours) {
          glowMesh(this.tickMeshes.get(h), this.tickGroup.position);
        }
      } else {
        glowMesh(this.trackMesh, this.trackGroup.position);
      }
    } else if (this.activeTab === 'plate') {
      if (this.activePlateSub === 'bezel') {
        glowMesh(this.bezelMesh, this.bezelGroup.position);
      } else if (this.activePlateSub === 'cap') {
        glowMesh(this.capMesh, this.capGroup.position);
      } else {
        this.quadGroup.children.forEach((obj) => glowMesh(obj as THREE.Mesh));
      }
    } else if (this.activeTab === 'hands') {
      glowMesh(this.handMeshes.get(this.activeHandKind), this.handGroup.position);
    } else if (this.activeTab === 'decor') {
      glowMesh(this.decorMeshes.get(this.activeDecorSub), this.decorGroup.position);
    }
  }

  applyExplode(): void {
    const exp = this.store.explodeFactor;
    this.quadGroup.visible = this.store.showQuadrant;

    const mainQuads = this.quadGroup.children.filter(
      (c) => !c.userData.isAccent && !c.userData.isBowtie
    ) as THREE.Mesh[];
    const quadOffsets = new Map<number, THREE.Vector3>();

    if (mainQuads.length > 1) {
      mainQuads.forEach((q, idx) => {
        q.geometry.computeBoundingBox();
        const c = new THREE.Vector3();
        q.geometry.boundingBox?.getCenter(c);
        const len = Math.hypot(c.x, c.y);
        const ox = len > 4 ? (exp * 45 * c.x) / len : 0;
        const oy = len > 4 ? (exp * 45 * c.y) / len : 0;
        const oz = -exp * 10;
        q.position.set(ox, oy, oz);
        quadOffsets.set(idx, new THREE.Vector3(ox, oy, oz));
      });
    } else if (mainQuads.length === 1) {
      mainQuads[0].position.set(0, 0, -exp * 10);
      quadOffsets.set(0, new THREE.Vector3(0, 0, -exp * 10));
    }

    this.quadGroup.children.forEach((obj) => {
      if (obj.userData.isAccent) {
        const base = quadOffsets.get(Number(obj.userData.quadIdx)) ?? new THREE.Vector3();
        obj.position.set(base.x, base.y, base.z + exp * 12);
      } else if (obj.userData.isBowtie) {
        const idx = Number(obj.userData.bowtieIdx) || 0;
        const ang = (idx * Math.PI * 0.5) + 0.35;
        obj.visible = exp > 0.02;
        obj.position.set(Math.cos(ang) * 75, Math.sin(ang) * 75, -exp * 42);
      }
    });

    this.bezelGroup.position.set(0, 0, exp * 22);
    this.trackGroup.position.set(0, 0, exp * 18);
    this.decorGroup.position.set(0, 0, exp * 26);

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
    this.handGroup.position.set(0, 0, exp * 38);
    this.capGroup.position.set(0, 0, exp * 54);

    this.updateSelectionBoxes();
  }

  private showSnapRing(radiusMm: number, angleRad: number): void {
    this.snapGuideGroup.clear();
    const z = this.plateFrontZ + 1.2;
    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (2 * Math.PI * i) / 96;
      ringPts.push(new THREE.Vector3(radiusMm * Math.cos(a), radiusMm * Math.sin(a), z));
    }
    const accent = new THREE.Color(getPalette().accent);
    const ringMat = new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.65 });
    const ringLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), ringMat);
    const rayPts = [
      new THREE.Vector3(0, 0, z),
      new THREE.Vector3((radiusMm + 22) * Math.cos(angleRad), (radiusMm + 22) * Math.sin(angleRad), z),
    ];
    const rayLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(rayPts), ringMat);
    this.snapGuideGroup.add(ringLine, rayLine);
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

      // Prioritize numbers and ticks first
      const primaryTargets = [...this.numMeshes.values(), ...this.tickMeshes.values()];
      const hits = this.raycaster.intersectObjects(primaryTargets, false);
      if (hits.length > 0) {
        const selectedHit = hits.find((hit) =>
          this.store.selectedHours.has(Number(hit.object.userData.hour))
        );

        if (selectedHit && !(ev.ctrlKey || ev.metaKey) && this.activeTab === 'numbers') {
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
        return;
      }

      // Secondary targets: Hands, Decor, Center Cap, Bezel, Track, Plate
      const otherTargets: THREE.Object3D[] = [
        ...this.handMeshes.values(),
        ...this.decorMeshes.values(),
      ];
      if (this.capMesh) otherTargets.push(this.capMesh);
      if (this.bezelMesh) otherTargets.push(this.bezelMesh);
      if (this.trackMesh) otherTargets.push(this.trackMesh);
      otherTargets.push(...this.quadGroup.children);

      const otherHits = this.raycaster.intersectObjects(otherTargets, false);
      if (otherHits.length > 0) {
        const ud = otherHits[0].object.userData;
        this.pendingHit = {
          kind: ud.kind || 'plate',
          sub: ud.sub,
          multi: false,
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
          this.snapGuideGroup.clear();
          const rawDelta = (ev.clientX - this.modAnchorX) * 0.5;
          const deltaDeg = this.store.snapEnabled
            ? Math.round(rawDelta / 15) * 15
            : Math.round(rawDelta);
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
          this.snapGuideGroup.clear();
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
          this.snapGuideGroup.clear();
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

          let guideR = 0;
          let guideAng = 0;
          for (const [sh, start] of this.dragStartCoords.entries()) {
            const nc = this.store.config.numbers[sh];
            if (!nc) continue;
            let nx = start.x + dx;
            let ny = start.y + dy;
            if (this.store.snapEnabled) {
              const rRaw = Math.hypot(nx, ny);
              const rSnap = Math.round(rRaw / 5) * 5;
              const angRaw = Math.atan2(ny, nx);
              const stepRad = (15 * Math.PI) / 180;
              const angSnap = Math.round(angRaw / stepRad) * stepRad;
              if (Math.abs(angRaw - angSnap) * rRaw < 9) {
                nx = rSnap * Math.cos(angSnap);
                ny = rSnap * Math.sin(angSnap);
                guideAng = angSnap;
              } else {
                nx = rSnap * Math.cos(angRaw);
                ny = rSnap * Math.sin(angRaw);
                guideAng = angRaw;
              }
              guideR = rSnap;
            }
            nc.x = Math.round(nx * 10) / 10;
            nc.y = Math.round(ny * 10) / 10;
            const m = this.numMeshes.get(sh);
            if (m) m.position.set(nc.x, nc.y, nc.z_offset + this.store.explodeFactor * 35);
          }
          if (this.store.snapEnabled && guideR > 0) {
            this.showSnapRing(guideR, guideAng);
          } else {
            this.snapGuideGroup.clear();
          }
        }
        this.updateSelectionBoxes();
        this.store.emitConfigChanged();
        this.updateDragHud(ev.clientX, ev.clientY);
      }
    });

    window.addEventListener('pointerup', (ev) => {
      this.dragHud.style.display = 'none';
      this.snapGuideGroup.clear();
      if (this.pendingHit) {
        const dist = Math.hypot(ev.clientX - this.pendingHit.x, ev.clientY - this.pendingHit.y);
        const hit = this.pendingHit;
        this.pendingHit = null;
        if (dist < 5) {
          if ((hit.kind === 'number' || hit.kind === 'tick') && hit.hour) {
            this.onPartTabJump?.('numbers', hit.kind === 'tick' ? 'tick' : 'num');
            this.store.setActiveFocus(hit.kind);
            this.store.selectHour(hit.hour, hit.multi);
            this.store.selectTickHour(hit.hour, hit.multi);
          } else if (hit.kind === 'track') {
            this.onPartTabJump?.('numbers', 'track');
            this.store.setActiveFocus('track');
          } else if (hit.kind === 'hand') {
            this.onPartTabJump?.('hands', hit.sub);
          } else if (hit.kind === 'decor') {
            this.onPartTabJump?.('decor', hit.sub);
          } else if (hit.kind === 'bezel' || hit.kind === 'cap' || hit.kind === 'plate') {
            this.onPartTabJump?.('plate', hit.kind);
          }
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
      const r = Math.hypot(nc.x, nc.y).toFixed(1);
      this.dragHud.innerHTML = `
        <div class="hud-label">↔ ↕ ${tr('hud.move_xy')} (R=${r})</div>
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
