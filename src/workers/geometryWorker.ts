import { AssemblyOutput, computeAssembly, MeshBuffers } from '../geometry/manifoldEngine';
import { ProjectConfig } from '../models/config';

export interface WorkerRequest {
  generationId: number;
  config: ProjectConfig;
  fontBuffers: Record<string, ArrayBuffer>;
  skipBooleans?: boolean;
}

export interface WorkerResponse extends AssemblyOutput {
  generationId: number;
  error?: string;
}

const workerFontStore: Record<string, ArrayBuffer> = {};

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { generationId, config, fontBuffers, skipBooleans } = ev.data;
  try {
    if (fontBuffers) {
      for (const [k, v] of Object.entries(fontBuffers)) {
        if (v && v.byteLength > 0) {
          workerFontStore[k] = v;
        }
      }
    }
    const res = await computeAssembly(config, workerFontStore, Boolean(skipBooleans));
    const transfers: Transferable[] = [];
    const pushBuf = (b?: MeshBuffers) => {
      if (b) transfers.push(b.positions.buffer, b.indices.buffer);
    };
    for (const q of res.quads) pushBuf(q);
    res.plateAccents?.forEach(pushBuf);
    res.bowtieKeys?.forEach(pushBuf);
    pushBuf(res.bezel);
    pushBuf(res.centerCap);
    pushBuf(res.minuteTrack);
    for (const n of Object.values(res.numbers)) pushBuf(n);
    for (const t of Object.values(res.ticks)) pushBuf(t);
    for (const h of Object.values(res.hands)) pushBuf(h);
    if (res.decor) {
      for (const d of Object.values(res.decor)) pushBuf(d);
    }

    (self as unknown as Worker).postMessage(
      { generationId, ...res } satisfies WorkerResponse,
      transfers
    );
  } catch (err: any) {
    (self as unknown as Worker).postMessage({
      generationId,
      quads: [],
      numbers: {},
      ticks: {},
      hands: {},
      error: String(err?.message ?? err),
    } satisfies WorkerResponse);
  }
};
