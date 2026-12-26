import JSZip from 'jszip';
import { HandKind, PrinterConfig, ProjectConfig, shouldFlipItemFaceDown } from '../models/config';
import { buildCalibrationCouponMeshes } from './analysisEngine';
import { AssemblyOutput, MeshBuffers } from './manifoldEngine';
import { computePlateArrangement } from './plateLayout';

function meshToBinarySTL(mesh: MeshBuffers, flipFaceDown = false): Uint8Array {
  const triCount = Math.floor(mesh.indices.length / 3);
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  let off = 84;
  const p = mesh.positions;
  const idx = mesh.indices;
  const minZ = mesh.boundsMin[2];
  const maxZ = mesh.boundsMax[2];

  const xform = (i3: number): [number, number, number] => {
    const x = p[i3];
    const y = p[i3 + 1];
    const z = p[i3 + 2];
    if (flipFaceDown) {
      return [x, -y, maxZ - z];
    }
    return [x, y, z - minZ];
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    // Flip winding stays CCW under 180° X rotation (y -> -y, z -> -z => det = +1)
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;

    const [ax, ay, az] = xform(i0);
    const [bx, by, bz] = xform(i1);
    const [cx, cy, cz] = xform(i2);

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    view.setFloat32(off, nx, true);
    view.setFloat32(off + 4, ny, true);
    view.setFloat32(off + 8, nz, true);

    view.setFloat32(off + 12, ax, true);
    view.setFloat32(off + 16, ay, true);
    view.setFloat32(off + 20, az, true);

    view.setFloat32(off + 24, bx, true);
    view.setFloat32(off + 28, by, true);
    view.setFloat32(off + 32, bz, true);

    view.setFloat32(off + 36, cx, true);
    view.setFloat32(off + 40, cy, true);
    view.setFloat32(off + 44, cz, true);

    view.setUint16(off + 48, 0, true);
    off += 50;
  }
  return new Uint8Array(buf);
}

const HAND_FILE_NAMES: Record<HandKind, string> = {
  hour: 'Lancetta_Ore',
  minute: 'Lancetta_Minuti',
  second: 'Lancetta_Secondi',
};

export async function exportStlZipBlob(
  quads: MeshBuffers[],
  numbers: Record<number, MeshBuffers>,
  ticks: Record<number, MeshBuffers>,
  hands?: Partial<Record<HandKind, MeshBuffers>>,
  extra?: Partial<AssemblyOutput>,
  faceDownPei: boolean | PrinterConfig = false
): Promise<Blob> {
  const shouldFlip = (kind: string): boolean => {
    if (typeof faceDownPei === 'boolean') {
      if (kind === 'cap') return true;
      if (kind === 'hand' || kind === 'bowtie') return false;
      return faceDownPei;
    }
    return shouldFlipItemFaceDown(faceDownPei, kind);
  };
  const zip = new JSZip();
  if (quads.length === 1) {
    zip.file('Piatto_Unico.stl', meshToBinarySTL(quads[0], shouldFlip('plate')));
  } else {
    quads.forEach((q, i) =>
      zip.file(`Quadrante_0${i + 1}.stl`, meshToBinarySTL(q, shouldFlip('plate')))
    );
  }
  extra?.plateAccents?.forEach((a, i) => {
    zip.file(`Rilievo_Colore2_0${i + 1}.stl`, meshToBinarySTL(a, shouldFlip('plate_accent')));
  });
  extra?.bowtieKeys?.forEach((k, i) => {
    const pad = String(i + 1).padStart(2, '0');
    zip.file(`Chiavetta_Bowtie_${pad}.stl`, meshToBinarySTL(k, shouldFlip('bowtie')));
  });
  if (extra?.bezel && extra.bezel.positions.length > 0) {
    zip.file('Ghiera_Bezel.stl', meshToBinarySTL(extra.bezel, shouldFlip('bezel')));
  }
  if (extra?.centerCap && extra.centerCap.positions.length > 0) {
    zip.file('Copridado_Centro.stl', meshToBinarySTL(extra.centerCap, shouldFlip('cap')));
  }
  for (const [h, m] of Object.entries(numbers)) {
    const pad = h.padStart(2, '0');
    zip.file(`Numero_${pad}.stl`, meshToBinarySTL(m, shouldFlip('number')));
  }
  for (const [h, tm] of Object.entries(ticks)) {
    const pad = h.padStart(2, '0');
    zip.file(`Tacchetta_${pad}.stl`, meshToBinarySTL(tm, shouldFlip('tick')));
  }
  if (extra?.minuteTrack && extra.minuteTrack.positions.length > 0) {
    zip.file('Traccia_60_Minuti.stl', meshToBinarySTL(extra.minuteTrack, shouldFlip('track')));
  }
  if (extra?.decor?.text1 && extra.decor.text1.positions.length > 0) {
    zip.file('Decor_Testo_1.stl', meshToBinarySTL(extra.decor.text1, shouldFlip('decor')));
  }
  if (extra?.decor?.text2 && extra.decor.text2.positions.length > 0) {
    zip.file('Decor_Testo_2.stl', meshToBinarySTL(extra.decor.text2, shouldFlip('decor')));
  }
  if (extra?.decor?.svg && extra.decor.svg.positions.length > 0) {
    zip.file('Decor_Emblema_SVG.stl', meshToBinarySTL(extra.decor.svg, shouldFlip('decor')));
  }
  if (hands) {
    for (const [k, hm] of Object.entries(hands)) {
      if (!hm) continue;
      zip.file(`${HAND_FILE_NAMES[k as HandKind]}.stl`, meshToBinarySTL(hm, shouldFlip('hand')));
    }
  }
  return zip.generateAsync({ type: 'blob' });
}

function normalizeHex(hex: string): string {
  const clean = hex.trim().replace('#', '').toUpperCase();
  if (clean.length === 6) return `#${clean}FF`;
  if (clean.length === 8) return `#${clean}`;
  return '#1A1A1AFF';
}

function build3mfObjectXml(
  id: number,
  name: string,
  mesh: MeshBuffers,
  colorIndex: number,
  opts?: { keepWorldCoords?: boolean; flipFaceDown?: boolean; worldTopZ?: number }
): string {
  const keepWorld = Boolean(opts?.keepWorldCoords);
  const flip = Boolean(opts?.flipFaceDown);
  const cx = keepWorld ? 0 : 0.5 * (mesh.boundsMin[0] + mesh.boundsMax[0]);
  const cy = keepWorld ? 0 : 0.5 * (mesh.boundsMin[1] + mesh.boundsMax[1]);
  const minZ = mesh.boundsMin[2];
  const topZ = opts?.worldTopZ ?? mesh.boundsMax[2];

  const verts: string[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const vx = mesh.positions[i] - cx;
    const rawY = mesh.positions[i + 1] - cy;
    const rawZ = mesh.positions[i + 2];
    const vy = flip ? -rawY : rawY;
    const vz = flip ? topZ - rawZ : keepWorld ? rawZ : rawZ - minZ;
    verts.push(`<vertex x="${vx.toFixed(4)}" y="${vy.toFixed(4)}" z="${vz.toFixed(4)}"/>`);
  }
  const tris: string[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    tris.push(
      `<triangle v1="${mesh.indices[i]}" v2="${mesh.indices[i + 1]}" v3="${mesh.indices[i + 2]}"/>`
    );
  }
  return `<object id="${id}" name="${name}" type="model" pid="1" pindex="${colorIndex}"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`;
}

function collectActualMeshesAndSizes(
  quads: MeshBuffers[],
  numbers: Record<number, MeshBuffers>,
  ticks: Record<number, MeshBuffers>,
  hands?: Partial<Record<HandKind, MeshBuffers>>,
  extra?: Partial<AssemblyOutput>
): { actualSizes: Record<string, { w: number; h: number }>; actualMeshes: Record<string, MeshBuffers> } {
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

  quads.forEach((q, i) => reg(`plate-${i + 1}`, q));
  extra?.plateAccents?.forEach((a, i) => reg(`accent-${i + 1}`, a));
  extra?.bowtieKeys?.forEach((k, i) => reg(`bowtie-${i + 1}`, k));
  reg('bezel-1', extra?.bezel);
  reg('cap-1', extra?.centerCap);
  reg('track-1', extra?.minuteTrack);
  for (const [h, m] of Object.entries(numbers)) reg(`num-${h}`, m);
  for (const [h, tm] of Object.entries(ticks)) reg(`tick-${h}`, tm);
  if (extra?.decor) {
    for (const dk of ['text1', 'text2', 'svg'] as const) {
      reg(`decor-${dk}`, extra.decor[dk]);
    }
  }
  if (hands) {
    for (const [k, hm] of Object.entries(hands)) reg(`hand-${k}`, hm);
  }
  return { actualSizes, actualMeshes };
}

function translateNumberToWorld(mesh: MeshBuffers, x: number, y: number, z: number): MeshBuffers {
  const pos = mesh.positions.slice();
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] += x;
    pos[i + 1] += y;
    pos[i + 2] += z;
  }
  return {
    positions: pos,
    indices: mesh.indices,
    boundsMin: [mesh.boundsMin[0] + x, mesh.boundsMin[1] + y, mesh.boundsMin[2] + z],
    boundsMax: [mesh.boundsMax[0] + x, mesh.boundsMax[1] + y, mesh.boundsMax[2] + z],
  };
}

export async function export3mfBlob(
  quads: MeshBuffers[],
  numbers: Record<number, MeshBuffers>,
  ticks: Record<number, MeshBuffers>,
  cfg: ProjectConfig,
  hands?: Partial<Record<HandKind, MeshBuffers>>,
  extra?: Partial<AssemblyOutput>
): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
  );

  const { actualSizes, actualMeshes } = collectActualMeshesAndSizes(quads, numbers, ticks, hands, extra);
  const arrangement = computePlateArrangement(cfg, cfg.printer.part_gap_mm, 10, actualSizes, actualMeshes);
  const faceDown = shouldFlipItemFaceDown(cfg.printer, 'plate');
  const isAmsInplace = cfg.printer.export_mode === 'ams_inplace';

  const colorList: string[] = [];
  const colorMap = new Map<string, number>();
  const getColorIndex = (hex: string): number => {
    const norm = normalizeHex(hex);
    if (!colorMap.has(norm)) {
      colorMap.set(norm, colorList.length);
      colorList.push(norm);
    }
    return colorMap.get(norm)!;
  };

  const objects: string[] = [];
  const items: string[] = [];
  const modelSettingsObjects: string[] = [];
  const plateAssignments: { plateId: number; objectIds: number[]; colorHex: string; multi: boolean }[] = [];
  let nextId = 1;
  const plateGapX = 35;

  const lookupMesh = (kind: string, id: string): { mesh?: MeshBuffers; name: string; canFlipFaceDown: boolean } => {
    if (kind === 'plate') {
      const idx = Number(id.split('-')[1]) - 1;
      const name = quads.length === 1 ? 'Piatto_Unico' : `Quadrante_0${idx + 1}`;
      return { mesh: quads[idx], name, canFlipFaceDown: true };
    }
    if (kind === 'plate_accent') {
      const idx = Number(id.split('-')[1]) - 1;
      return { mesh: extra?.plateAccents?.[idx], name: `Rilievo_Colore2_0${idx + 1}`, canFlipFaceDown: true };
    }
    if (kind === 'bowtie') {
      const idx = Number(id.split('-')[1]) - 1;
      return { mesh: extra?.bowtieKeys?.[idx], name: `Chiavetta_Bowtie_${idx + 1}`, canFlipFaceDown: false };
    }
    if (kind === 'bezel') {
      return { mesh: extra?.bezel, name: 'Ghiera_Bezel', canFlipFaceDown: true };
    }
    if (kind === 'cap') {
      return { mesh: extra?.centerCap, name: 'Copridado_Centro', canFlipFaceDown: true };
    }
    if (kind === 'track') {
      return { mesh: extra?.minuteTrack, name: 'Traccia_60_Minuti', canFlipFaceDown: true };
    }
    if (kind === 'decor') {
      const dk = id.split('-')[1] as 'text1' | 'text2' | 'svg';
      return { mesh: extra?.decor?.[dk], name: `Decor_${dk.toUpperCase()}`, canFlipFaceDown: true };
    }
    if (kind === 'number') {
      const h = Number(id.split('-')[1]);
      return { mesh: numbers[h], name: `Numero_${String(h).padStart(2, '0')}`, canFlipFaceDown: true };
    }
    if (kind === 'tick') {
      const h = Number(id.split('-')[1]);
      return { mesh: ticks[h], name: `Tacchetta_${String(h).padStart(2, '0')}`, canFlipFaceDown: true };
    }
    const hk = id.split('-')[1] as HandKind;
    return { mesh: hands?.[hk], name: HAND_FILE_NAMES[hk] ?? id, canFlipFaceDown: false };
  };

  // Compute global top Z for AMS in-place assembly face-down flipping
  let assemblyTopZ = cfg.plate.thickness_mm;
  quads.forEach((q) => (assemblyTopZ = Math.max(assemblyTopZ, q.boundsMax[2])));
  for (const [hStr, nb] of Object.entries(numbers)) {
    const nc = cfg.numbers[Number(hStr)];
    if (nc?.visible) assemblyTopZ = Math.max(assemblyTopZ, nc.z_offset + nb.boundsMax[2]);
  }

  let amsInplaceEmbeddedAdded = false;

  arrangement.plates.forEach((pl, pIdx) => {
    const plateOriginX = pIdx * (pl.bedX + plateGapX);
    const objIds: number[] = [];

    for (const it of pl.items) {
      const { mesh, name } = lookupMesh(it.kind, it.id);
      if (!mesh || mesh.positions.length === 0) continue;

      const rad = ((it.rotationDeg || (it.rotated ? 90 : 0)) * Math.PI) / 180;
      const cosR = Number(Math.cos(rad).toFixed(6));
      const sinR = Number(Math.sin(rad).toFixed(6));
      const tx = plateOriginX + it.centerX;
      const ty = it.centerY;
      // 3MF 3x4 row-major affine matrix: [cosR sinR 0; -sinR cosR 0; 0 0 1; tx ty 0]
      const transform = `${cosR} ${sinR} 0 ${-sinR} ${cosR} 0 0 0 1 ${tx.toFixed(4)} ${ty.toFixed(4)} 0`;

      if (isAmsInplace && it.kind === 'plate' && (!amsInplaceEmbeddedAdded || quads.length > 1)) {
        // Build multi-extruder parent assembly positioning quadrant + overlapping inlays in-place
        const qCx = 0.5 * (mesh.boundsMin[0] + mesh.boundsMax[0]);
        const qCy = 0.5 * (mesh.boundsMin[1] + mesh.boundsMax[1]);
        const qMinZ = mesh.boundsMin[2];
        const subIds: Array<{ id: number; name: string; extruder: number }> = [];

        const shiftWorldMeshToQuadLocal = (wm: MeshBuffers): MeshBuffers => {
          const p = wm.positions.slice();
          for (let i = 0; i < p.length; i += 3) {
            p[i] -= qCx;
            p[i + 1] -= qCy;
            if (!faceDown) p[i + 2] -= qMinZ;
          }
          return {
            positions: p,
            indices: wm.indices,
            boundsMin: [wm.boundsMin[0] - qCx, wm.boundsMin[1] - qCy, wm.boundsMin[2] - (faceDown ? 0 : qMinZ)],
            boundsMax: [wm.boundsMax[0] - qCx, wm.boundsMax[1] - qCy, wm.boundsMax[2] - (faceDown ? 0 : qMinZ)],
          };
        };

        const overlapsQuadXY = (wm: MeshBuffers): boolean => {
          if (quads.length === 1) return true;
          const mx = 0.5 * (wm.boundsMin[0] + wm.boundsMax[0]);
          const my = 0.5 * (wm.boundsMin[1] + wm.boundsMax[1]);
          return (
            mx >= mesh.boundsMin[0] - 2 &&
            mx <= mesh.boundsMax[0] + 2 &&
            my >= mesh.boundsMin[1] - 2 &&
            my <= mesh.boundsMax[1] + 2
          );
        };

        const qPartId = nextId++;
        const qCIdx = getColorIndex(it.colorHex);
        objects.push(
          build3mfObjectXml(qPartId, name, shiftWorldMeshToQuadLocal(mesh), qCIdx, {
            keepWorldCoords: true,
            flipFaceDown: faceDown,
            worldTopZ: assemblyTopZ,
          })
        );
        subIds.push({ id: qPartId, name, extruder: qCIdx + 1 });

        const qIdx = Number(it.id.split('-')[1]) - 1;
        const accentBuf = extra?.plateAccents?.[qIdx];
        if (accentBuf && accentBuf.positions.length > 0) {
          const aid = nextId++;
          const acIdx = getColorIndex(cfg.plate.secondary_color_hex);
          objects.push(
            build3mfObjectXml(aid, `${name}_Accent`, shiftWorldMeshToQuadLocal(accentBuf), acIdx, {
              keepWorldCoords: true,
              flipFaceDown: faceDown,
              worldTopZ: assemblyTopZ,
            })
          );
          subIds.push({ id: aid, name: `${name}_Accent`, extruder: acIdx + 1 });
        }

        if (!amsInplaceEmbeddedAdded || quads.length > 1) {
          for (const [hStr, nb] of Object.entries(numbers)) {
            const h = Number(hStr);
            const nc = cfg.numbers[h];
            if (!nc?.visible) continue;
            const wm = translateNumberToWorld(nb, nc.x, nc.y, nc.z_offset);
            if (!overlapsQuadXY(wm)) continue;
            const nid = nextId++;
            const ncIdx = getColorIndex(nc.color_hex);
            objects.push(
              build3mfObjectXml(nid, `Numero_${String(h).padStart(2, '0')}`, shiftWorldMeshToQuadLocal(wm), ncIdx, {
                keepWorldCoords: true,
                flipFaceDown: faceDown,
                worldTopZ: assemblyTopZ,
              })
            );
            subIds.push({ id: nid, name: `Numero_${String(h).padStart(2, '0')}`, extruder: ncIdx + 1 });
          }

          for (const [hStr, tb] of Object.entries(ticks)) {
            const h = Number(hStr);
            const tc = cfg.ticks[h];
            if (!tc?.visible || !overlapsQuadXY(tb)) continue;
            const tid = nextId++;
            const tcIdx = getColorIndex(tc.color_hex);
            objects.push(
              build3mfObjectXml(tid, `Tacchetta_${String(h).padStart(2, '0')}`, shiftWorldMeshToQuadLocal(tb), tcIdx, {
                keepWorldCoords: true,
                flipFaceDown: faceDown,
                worldTopZ: assemblyTopZ,
              })
            );
            subIds.push({ id: tid, name: `Tacchetta_${String(h).padStart(2, '0')}`, extruder: tcIdx + 1 });
          }

          if (!amsInplaceEmbeddedAdded) {
            if (cfg.minute_track?.visible && extra?.minuteTrack) {
              const mid = nextId++;
              const mcIdx = getColorIndex(cfg.minute_track.color_hex);
              objects.push(
                build3mfObjectXml(mid, 'Traccia_60_Minuti', shiftWorldMeshToQuadLocal(extra.minuteTrack), mcIdx, {
                  keepWorldCoords: true,
                  flipFaceDown: faceDown,
                  worldTopZ: assemblyTopZ,
                })
              );
              subIds.push({ id: mid, name: 'Traccia_60_Minuti', extruder: mcIdx + 1 });
            }
            if (cfg.plate.bezel?.visible && extra?.bezel) {
              const bid = nextId++;
              const bcIdx = getColorIndex(cfg.plate.bezel.color_hex);
              objects.push(
                build3mfObjectXml(bid, 'Ghiera_Bezel', shiftWorldMeshToQuadLocal(extra.bezel), bcIdx, {
                  keepWorldCoords: true,
                  flipFaceDown: faceDown,
                  worldTopZ: assemblyTopZ,
                })
              );
              subIds.push({ id: bid, name: 'Ghiera_Bezel', extruder: bcIdx + 1 });
            }
            for (const dk of ['text1', 'text2', 'svg'] as const) {
              const dc = cfg.decor?.[dk];
              const dm = extra?.decor?.[dk];
              if (dc?.visible && dm) {
                const did = nextId++;
                const dcIdx = getColorIndex(dc.color_hex);
                objects.push(
                  build3mfObjectXml(did, `Decor_${dk}`, shiftWorldMeshToQuadLocal(dm), dcIdx, {
                    keepWorldCoords: true,
                    flipFaceDown: faceDown,
                    worldTopZ: assemblyTopZ,
                  })
                );
                subIds.push({ id: did, name: `Decor_${dk}`, extruder: dcIdx + 1 });
              }
            }
            amsInplaceEmbeddedAdded = true;
          }
        }

        const parentId = nextId++;
        const compsXml = subIds.map((s) => `<component objectid="${s.id}"/>`).join('');
        objects.push(
          `<object id="${parentId}" name="${name}_AMS_Assembly" type="model"><components>${compsXml}</components></object>`
        );
        items.push(`<item objectid="${parentId}" transform="${transform}"/>`);

        const partsMeta = subIds
          .map(
            (s) =>
              `<part id="${s.id}" subtype="normal_part"><metadata key="name" value="${s.name}"/><metadata key="extruder" value="${s.extruder}"/></part>`
          )
          .join('');
        modelSettingsObjects.push(
          `<object id="${parentId}"><metadata key="name" value="${name}_AMS_Assembly"/>${partsMeta}</object>`
        );
        objIds.push(parentId);
        continue;
      }

      const id = nextId++;
      const cIdx = getColorIndex(it.colorHex);
      objects.push(
        build3mfObjectXml(id, name, mesh, cIdx, {
          flipFaceDown: shouldFlipItemFaceDown(cfg.printer, it.kind),
        })
      );
      items.push(`<item objectid="${id}" transform="${transform}"/>`);
      modelSettingsObjects.push(
        `<object id="${id}"><metadata key="name" value="${name}"/><metadata key="extruder" value="${cIdx + 1}"/></object>`
      );
      objIds.push(id);
    }

    if (objIds.length > 0) {
      plateAssignments.push({
        plateId: pIdx + 1,
        objectIds: objIds,
        colorHex: pl.colorHex,
        multi: Boolean(pl.isMultiColor),
      });
    }
  });

  const colorGroupXml =
    colorList.length > 0
      ? `<m:colorgroup id="1">${colorList.map((c) => `<m:color color="${c}"/>`).join('')}</m:colorgroup>`
      : '';

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources>${colorGroupXml}${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  zip.file('3D/3dmodel.model', modelXml);

  const platesXml = plateAssignments
    .map(
      (pa) =>
        `<plate><metadata key="plater_id" value="${pa.plateId}"/><metadata key="plater_name" value="Plate ${pa.plateId} (${pa.multi ? 'AMS Multi-Color' : pa.colorHex})"/>${pa.objectIds
          .map(
            (oid) =>
              `<model_instance><metadata key="object_id" value="${oid}"/><metadata key="instance_id" value="0"/></model_instance>`
          )
          .join('')}</plate>`
    )
    .join('');

  const settingsXml = `<?xml version="1.0" encoding="UTF-8"?><config>${modelSettingsObjects.join('')}${platesXml}</config>`;
  zip.file('Metadata/model_settings.config', settingsXml);

  return zip.generateAsync({ type: 'blob' });
}

export async function exportCalibrationCoupon3mfBlob(cfg: ProjectConfig): Promise<Blob> {
  const { base, plug } = await buildCalibrationCouponMeshes(cfg);
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
  );

  const cBase = normalizeHex(cfg.quadrant_color);
  const cPlug = normalizeHex(cfg.numbers[12]?.color_hex || cfg.plate.secondary_color_hex || '#1A1A1A');
  const cx = cfg.printer.bed_x_mm * 0.5;
  const cy = cfg.printer.bed_y_mm * 0.5;

  const obj1 = build3mfObjectXml(1, 'Calibration_Base_Socket_Shafts', base, 0);
  const obj2 = build3mfObjectXml(2, 'Calibration_Plug_Dovetail_Inlay', plug, 1);
  const itemsXml =
    `<item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${(cx - 16).toFixed(2)} ${cy.toFixed(2)} 0"/>` +
    `<item objectid="2" transform="1 0 0 0 1 0 0 0 1 ${(cx + 22).toFixed(2)} ${cy.toFixed(2)} 0"/>`;

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources><m:colorgroup id="1"><m:color color="${cBase}"/><m:color color="${cPlug}"/></m:colorgroup>${obj1}${obj2}</resources><build>${itemsXml}</build></model>`;
  zip.file('3D/3dmodel.model', modelXml);

  const settingsXml = `<?xml version="1.0" encoding="UTF-8"?><config><object id="1"><metadata key="name" value="Calibration_Base_Socket_Shafts"/><metadata key="extruder" value="1"/></object><object id="2"><metadata key="name" value="Calibration_Plug_Dovetail_Inlay"/><metadata key="extruder" value="2"/></object><plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value="Fit Calibration Coupon"/><model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="0"/></model_instance><model_instance><metadata key="object_id" value="2"/><metadata key="instance_id" value="0"/></model_instance></plate></config>`;
  zip.file('Metadata/model_settings.config', settingsXml);

  return zip.generateAsync({ type: 'blob' });
}
