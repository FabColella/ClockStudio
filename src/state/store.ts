import { AssemblyOutput } from '../geometry/manifoldEngine';
import { tr } from '../i18n/translator';
import {
  defaultProjectConfig,
  ProjectConfig,
  projectConfigFromRaw,
} from '../models/config';
import type { WorkerResponse } from '../workers/geometryWorker';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  decodeProjectFromUrlToken,
  loadAllCustomFontsFromDb,
  loadConfigFromStorage,
  saveConfigToStorage,
  saveCustomFontToDb,
} from './persistence';

export type GeometrySnapshot = AssemblyOutput;

export class AppStore {
  config: ProjectConfig = defaultProjectConfig();
  selectedHour = 12;
  selectedHours = new Set<number>([12]);
  selectedTickHour = 12;
  selectedTickHours = new Set<number>([12]);
  activeFocus: 'number' | 'tick' | 'track' = 'number';
  showQuadrant = true;
  explodeFactor = 0.0;
  snapEnabled = false;
  guidesVisible = false;
  wallPreviewMode: 'off' | 'plaster' | 'slate' | 'oak' | 'sage' = 'off';
  fontCache = new Map<string, ArrayBuffer>();
  availableFonts: string[] = [];
  customFontNames = new Set<string>();
  lastGeometry: GeometrySnapshot | null = null;

  private sentWorkerFonts = new Set<string>();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private worker: Worker | null = null;
  private generation = 0;
  private debounceTimer: number | null = null;

  private configListeners = new Set<() => void>();
  private selectionListeners = new Set<(h: number) => void>();
  private tickSelectionListeners = new Set<(h: number) => void>();
  private geometryListeners = new Set<(geo: GeometrySnapshot) => void>();
  private busyListeners = new Set<(busy: boolean, msg: string) => void>();
  private statusListeners = new Set<(msg: string) => void>();
  private fontsLoadedListeners = new Set<() => void>();
  private liveTransformListeners = new Set<() => void>();
  private focusListeners = new Set<(mode: 'number' | 'tick' | 'track') => void>();

  constructor() {
    if (typeof Worker !== 'undefined') {
      this.worker = new Worker(
        new URL('../workers/geometryWorker.ts', import.meta.url),
        { type: 'module' }
      );
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const res = ev.data;
        if (res.generationId !== this.generation) return;
        if (res.error) {
          this.emitBusy(false, `Error: ${res.error}`);
          return;
        }
        const { generationId, error, ...geo } = res;
        void generationId;
        void error;
        this.lastGeometry = geo;
        this.emitBusy(false, tr('editor.ready'));
        this.geometryListeners.forEach((cb) => cb(this.lastGeometry!));
      };
    }

    if (typeof fetch !== 'undefined' && typeof window !== 'undefined') {
      const saved = loadConfigFromStorage();
      if (saved) {
        this.config = projectConfigFromRaw(saved);
      }

      // Check URL hash (#clock=...) for shared clock designs
      if (window.location.hash.startsWith('#clock=')) {
        const tok = window.location.hash.slice('#clock='.length);
        decodeProjectFromUrlToken(tok).then((decoded) => {
          if (decoded) {
            this.loadRaw(decoded, false);
          }
        });
      }

      fetch('./fonts/index.json')
        .then((r) => (r.ok ? r.json() : []))
        .then((list: string[]) => {
          const custom = Array.from(this.customFontNames);
          this.availableFonts = [...custom, ...list.filter((f) => !this.customFontNames.has(f))];
          this.fontsLoadedListeners.forEach((cb) => cb());
        })
        .catch(() => {});

      loadAllCustomFontsFromDb().then((fonts) => {
        const names = Object.keys(fonts);
        if (names.length > 0) {
          for (const name of names) {
            this.fontCache.set(name, fonts[name]);
            this.customFontNames.add(name);
            this.sentWorkerFonts.delete(name);
            if (!this.availableFonts.includes(name)) {
              this.availableFonts.unshift(name);
            }
          }
          this.fontsLoadedListeners.forEach((cb) => cb());
          this.requestRebuild(true);
        }
      });

      const neededFonts = this.collectNeededFonts();
      Promise.all(Array.from(neededFonts).map((f) => this.ensureFontLoaded(f))).then(() => {
        this.requestRebuild(true);
      });
    }
  }

  private collectNeededFonts(): Set<string> {
    const needed = new Set<string>(['DejaVuSerif-Bold.ttf']);
    for (let h = 1; h <= 12; h++) {
      if (this.config.numbers[h]?.font_name) needed.add(this.config.numbers[h].font_name);
    }
    if (this.config.decor?.text1?.font_name) needed.add(this.config.decor.text1.font_name);
    if (this.config.decor?.text2?.font_name) needed.add(this.config.decor.text2.font_name);
    return needed;
  }

  onConfigChange(cb: () => void): () => void {
    this.configListeners.add(cb);
    return () => this.configListeners.delete(cb);
  }
  onSelectionChange(cb: (h: number) => void): () => void {
    this.selectionListeners.add(cb);
    return () => this.selectionListeners.delete(cb);
  }
  onTickSelectionChange(cb: (h: number) => void): () => void {
    this.tickSelectionListeners.add(cb);
    return () => this.tickSelectionListeners.delete(cb);
  }
  onGeometryReady(cb: (geo: GeometrySnapshot) => void): () => void {
    this.geometryListeners.add(cb);
    return () => this.geometryListeners.delete(cb);
  }
  onBusyChange(cb: (busy: boolean, msg: string) => void): () => void {
    this.busyListeners.add(cb);
    return () => this.busyListeners.delete(cb);
  }
  onStatus(cb: (msg: string) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }
  onFontsLoaded(cb: () => void): () => void {
    this.fontsLoadedListeners.add(cb);
    return () => this.fontsLoadedListeners.delete(cb);
  }
  onLiveTransform(cb: () => void): () => void {
    this.liveTransformListeners.add(cb);
    return () => this.liveTransformListeners.delete(cb);
  }
  onFocusChange(cb: (mode: 'number' | 'tick' | 'track') => void): () => void {
    this.focusListeners.add(cb);
    return () => this.focusListeners.delete(cb);
  }

  setActiveFocus(mode: 'number' | 'tick' | 'track'): void {
    if (this.activeFocus !== mode) {
      this.activeFocus = mode;
      this.focusListeners.forEach((cb) => cb(mode));
    }
  }

  emitLiveTransform(): void {
    this.liveTransformListeners.forEach((cb) => cb());
  }

  emitStatus(msg: string): void {
    this.statusListeners.forEach((cb) => cb(msg));
  }

  emitConfigChanged(): void {
    saveConfigToStorage(this.config);
    this.configListeners.forEach((cb) => cb());
  }

  private emitBusy(busy: boolean, msg: string): void {
    this.busyListeners.forEach((cb) => cb(busy, msg));
  }

  pushUndo(): void {
    this.pushUndoSnapshot(JSON.stringify(this.config));
  }

  pushUndoSnapshot(snapshotJson: string): void {
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === snapshotJson) {
      return;
    }
    this.undoStack.push(snapshotJson);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(JSON.stringify(this.config));
    this.config = projectConfigFromRaw(JSON.parse(prev));
    saveConfigToStorage(this.config);
    this.configListeners.forEach((cb) => cb());
    this.requestRebuild(true, false);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(JSON.stringify(this.config));
    this.config = projectConfigFromRaw(JSON.parse(next));
    saveConfigToStorage(this.config);
    this.configListeners.forEach((cb) => cb());
    this.requestRebuild(true, false);
  }

  exportProjectJson(): string {
    const custom_fonts: Record<string, string> = {};
    for (const name of this.customFontNames) {
      const buf = this.fontCache.get(name);
      if (buf) {
        custom_fonts[name] = arrayBufferToBase64(buf);
      }
    }
    const payload =
      Object.keys(custom_fonts).length > 0
        ? { ...this.config, custom_fonts }
        : this.config;
    return JSON.stringify(payload, null, 2);
  }

  loadRaw(raw: Record<string, any>, recordUndo = true): void {
    if (recordUndo) this.pushUndo();
    if (raw.custom_fonts && typeof raw.custom_fonts === 'object') {
      let added = false;
      for (const [name, b64] of Object.entries(raw.custom_fonts)) {
        if (typeof b64 === 'string' && b64.length > 0) {
          try {
            const buf = base64ToArrayBuffer(b64);
            this.fontCache.set(name, buf);
            this.customFontNames.add(name);
            this.sentWorkerFonts.delete(name);
            if (!this.availableFonts.includes(name)) {
              this.availableFonts.unshift(name);
            }
            void saveCustomFontToDb(name, buf.slice(0));
            added = true;
          } catch {
            // ignore invalid base64 font
          }
        }
      }
      if (added) {
        this.fontsLoadedListeners.forEach((cb) => cb());
      }
    }
    this.config = projectConfigFromRaw(raw);
    saveConfigToStorage(this.config);
    this.configListeners.forEach((cb) => cb());
    const neededFonts = this.collectNeededFonts();
    Promise.all(Array.from(neededFonts).map((f) => this.ensureFontLoaded(f))).then(() => {
      this.requestRebuild(true);
    });
  }

  resetDefaults(): void {
    this.pushUndo();
    this.config = defaultProjectConfig();
    saveConfigToStorage(this.config);
    this.configListeners.forEach((cb) => cb());
    this.requestRebuild(true);
  }

  selectHour(h: number, multi = false): void {
    if (h < 1 || h > 12) return;
    if (!multi) {
      this.selectedHours = new Set([h]);
      this.selectedHour = h;
    } else {
      if (this.selectedHours.has(h)) {
        this.selectedHours.delete(h);
        if (this.selectedHours.size > 0) {
          this.selectedHour = Array.from(this.selectedHours).pop()!;
        }
      } else {
        this.selectedHours.add(h);
        this.selectedHour = h;
      }
    }
    this.selectionListeners.forEach((cb) => cb(this.selectedHour));
  }

  clearSelection(): void {
    if (this.selectedHours.size === 0) return;
    this.selectedHours.clear();
    this.selectionListeners.forEach((cb) => cb(this.selectedHour));
  }

  setSelectedHours(hours: number[]): void {
    const valid = hours.filter((h) => h >= 1 && h <= 12);
    this.selectedHours = new Set(valid);
    if (valid.length > 0) this.selectedHour = valid[valid.length - 1];
    this.selectionListeners.forEach((cb) => cb(this.selectedHour));
  }

  selectTickHour(h: number, multi = false): void {
    if (h < 1 || h > 12) return;
    if (!multi) {
      this.selectedTickHours = new Set([h]);
      this.selectedTickHour = h;
    } else {
      if (this.selectedTickHours.has(h)) {
        this.selectedTickHours.delete(h);
        if (this.selectedTickHours.size > 0) {
          this.selectedTickHour = Array.from(this.selectedTickHours).pop()!;
        }
      } else {
        this.selectedTickHours.add(h);
        this.selectedTickHour = h;
      }
    }
    this.tickSelectionListeners.forEach((cb) => cb(this.selectedTickHour));
  }

  clearTickSelection(): void {
    if (this.selectedTickHours.size === 0) return;
    this.selectedTickHours.clear();
    this.tickSelectionListeners.forEach((cb) => cb(this.selectedTickHour));
  }

  setSelectedTickHours(hours: number[]): void {
    const valid = hours.filter((h) => h >= 1 && h <= 12);
    this.selectedTickHours = new Set(valid);
    if (valid.length > 0) this.selectedTickHour = valid[valid.length - 1];
    this.tickSelectionListeners.forEach((cb) => cb(this.selectedTickHour));
  }

  async ensureFontLoaded(name: string): Promise<void> {
    if (this.fontCache.has(name)) return;
    try {
      const r = await fetch(`./fonts/${name}`);
      if (r.ok) {
        const buf = await r.arrayBuffer();
        this.fontCache.set(name, buf);
        this.sentWorkerFonts.delete(name);
      }
    } catch {
      // ignore
    }
  }

  setFontBuffer(buf: ArrayBuffer, name: string, applyToNumbers = true): void {
    this.fontCache.set(name, buf);
    this.customFontNames.add(name);
    this.sentWorkerFonts.delete(name);
    void saveCustomFontToDb(name, buf.slice(0));
    if (!this.availableFonts.includes(name)) {
      this.availableFonts.unshift(name);
      this.fontsLoadedListeners.forEach((cb) => cb());
    }
    if (applyToNumbers) {
      this.selectedHours.forEach((h) => {
        this.config.numbers[h].font_name = name;
      });
    }
    saveConfigToStorage(this.config);
    this.requestRebuild(true);
  }

  requestRebuild(immediate = false, skipBooleans = false): void {
    saveConfigToStorage(this.config);
    this.generation += 1;
    const gen = this.generation;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    const launch = () => {
      if (!this.worker) return;
      this.emitBusy(true, tr(skipBooleans ? 'editor.busy_preview' : 'editor.busy_building'));
      const fontBuffers: Record<string, ArrayBuffer> = {};
      const transfers: Transferable[] = [];
      for (const [k, v] of this.fontCache.entries()) {
        if (this.sentWorkerFonts.has(k)) continue;
        const copy = v.slice(0);
        fontBuffers[k] = copy;
        transfers.push(copy);
        this.sentWorkerFonts.add(k);
      }
      this.worker.postMessage(
        {
          generationId: gen,
          config: JSON.parse(JSON.stringify(this.config)),
          fontBuffers,
          skipBooleans,
        },
        transfers
      );
    };
    if (immediate) launch();
    else this.debounceTimer = window.setTimeout(launch, skipBooleans ? 16 : 90);
  }
}
