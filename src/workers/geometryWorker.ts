import { computeAssembly, MeshBuffers } from '../geometry/manifoldEngine';
import { HandKind, ProjectConfig } from '../models/config';

export interface WorkerRequest {
  generationId: number;
  config: ProjectConfig;
  fontBuffers: Record<string, ArrayBuffer>;
  skipBooleans?: boolean;
}

export interface WorkerResponse {
  generationId: number;
  quads: MeshBuffers[];
  numbers: Record<number, MeshBuffers>;
  ticks: Record<number, MeshBuffers>;
  hands: Partial<Record<HandKind, MeshBuffers>>;
  error?: string;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { generationId, config, fontBuffers, skipBooleans } = ev.data;
  try {
    const res = await computeAssembly(config, fontBuffers, Boolean(skipBooleans));
    const transfers: Transferable[] = [];
    for (const q of res.quads) {
      transfers.push(q.positions.buffer, q.indices.buffer);
    }
    for (const n of Object.values(res.numbers)) {
      transfers.push(n.positions.buffer, n.indices.buffer);
    }
    for (const t of Object.values(res.ticks)) {
      transfers.push(t.positions.buffer, t.indices.buffer);
    }
    for (const h of Object.values(res.hands)) {
      if (h) transfers.push(h.positions.buffer, h.indices.buffer);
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
