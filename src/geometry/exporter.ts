import JSZip from 'jszip';
import { MeshBuffers } from './manifoldEngine';
import { computePlateArrangement } from './plateLayout';
import { HandKind, ProjectConfig } from '../models/config';

function meshToBinarySTL(mesh: MeshBuffers, offsetZ = 0): Uint8Array {
  const triCount = Math.floor(mesh.indices.length / 3);
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  let off = 84;
  const p = mesh.positions;
  const idx = mesh.indices;
  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;

    const ax = p[i0], ay = p[i0 + 1], az = p[i0 + 2] + offsetZ;
    const bx = p[i1], by = p[i1 + 1], bz = p[i1 + 2] + offsetZ;
    const cx = p[i2], cy = p[i2 + 1], cz = p[i2 + 2] + offsetZ;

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
  hands?: Partial<Record<HandKind, MeshBuffers>>
): Promise<Blob> {
  const zip = new JSZip();
  if (quads.length === 1) {
    zip.file('Piatto_Unico.stl', meshToBinarySTL(quads[0], -quads[0].boundsMin[2]));
  } else {
    quads.forEach((q, i) =>
      zip.file(`Quadrante_0${i + 1}.stl`, meshToBinarySTL(q, -q.boundsMin[2]))
    );
  }
  for (const [h, m] of Object.entries(numbers)) {
    const pad = h.padStart(2, '0');
    zip.file(`Numero_${pad}.stl`, meshToBinarySTL(m, -m.boundsMin[2]));
  }
  for (const [h, tm] of Object.entries(ticks)) {
    const pad = h.padStart(2, '0');
    zip.file(`Tacchetta_${pad}.stl`, meshToBinarySTL(tm, -tm.boundsMin[2]));
  }
  if (hands) {
    for (const [k, hm] of Object.entries(hands)) {
      if (!hm) continue;
      zip.file(`${HAND_FILE_NAMES[k as HandKind]}.stl`, meshToBinarySTL(hm, -hm.boundsMin[2]));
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
  colorIndex: number
): string {
  const cx = 0.5 * (mesh.boundsMin[0] + mesh.boundsMax[0]);
  const cy = 0.5 * (mesh.boundsMin[1] + mesh.boundsMax[1]);
  const minZ = mesh.boundsMin[2];

  const verts: string[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const vx = mesh.positions[i] - cx;
    const vy = mesh.positions[i + 1] - cy;
    const vz = mesh.positions[i + 2] - minZ;
    verts.push(
      `<vertex x="${vx.toFixed(4)}" y="${vy.toFixed(4)}" z="${vz.toFixed(4)}"/>`
    );
  }
  const tris: string[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    tris.push(
      `<triangle v1="${mesh.indices[i]}" v2="${mesh.indices[i + 1]}" v3="${mesh.indices[i + 2]}"/>`
    );
  }
  return `<object id="${id}" name="${name}" type="model" pid="1" pindex="${colorIndex}"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`;
}

export async function export3mfBlob(
  quads: MeshBuffers[],
  numbers: Record<number, MeshBuffers>,
  ticks: Record<number, MeshBuffers>,
  cfg: ProjectConfig,
  hands?: Partial<Record<HandKind, MeshBuffers>>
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

  // Measure actual bounding sizes for plate packing
  const actualSizes: Record<string, { w: number; h: number }> = {};
  quads.forEach((q, i) => {
    actualSizes[`plate-${i + 1}`] = {
      w: Math.max(1, q.boundsMax[0] - q.boundsMin[0]),
      h: Math.max(1, q.boundsMax[1] - q.boundsMin[1]),
    };
  });
  for (const [h, m] of Object.entries(numbers)) {
    actualSizes[`num-${h}`] = {
      w: Math.max(1, m.boundsMax[0] - m.boundsMin[0]),
      h: Math.max(1, m.boundsMax[1] - m.boundsMin[1]),
    };
  }
  for (const [h, tm] of Object.entries(ticks)) {
    actualSizes[`tick-${h}`] = {
      w: Math.max(1, tm.boundsMax[0] - tm.boundsMin[0]),
      h: Math.max(1, tm.boundsMax[1] - tm.boundsMin[1]),
    };
  }
  if (hands) {
    for (const [k, hm] of Object.entries(hands)) {
      if (!hm) continue;
      actualSizes[`hand-${k}`] = {
        w: Math.max(1, hm.boundsMax[0] - hm.boundsMin[0]),
        h: Math.max(1, hm.boundsMax[1] - hm.boundsMin[1]),
      };
    }
  }

  const arrangement = computePlateArrangement(cfg, 8, 10, actualSizes);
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
  const plateAssignments: { plateId: number; objectIds: number[]; colorHex: string }[] = [];
  let nextId = 1;
  const plateGapX = 35;

  const lookupMesh = (kind: string, id: string): { mesh?: MeshBuffers; name: string } => {
    if (kind === 'plate') {
      const idx = Number(id.split('-')[1]) - 1;
      const name = quads.length === 1 ? 'Piatto_Unico' : `Quadrante_0${idx + 1}`;
      return { mesh: quads[idx], name };
    }
    if (kind === 'number') {
      const h = Number(id.split('-')[1]);
      return { mesh: numbers[h], name: `Numero_${String(h).padStart(2, '0')}` };
    }
    if (kind === 'tick') {
      const h = Number(id.split('-')[1]);
      return { mesh: ticks[h], name: `Tacchetta_${String(h).padStart(2, '0')}` };
    }
    const hk = id.split('-')[1] as HandKind;
    return { mesh: hands?.[hk], name: HAND_FILE_NAMES[hk] ?? id };
  };

  arrangement.plates.forEach((pl, pIdx) => {
    const plateOriginX = pIdx * (pl.bedX + plateGapX);
    const objIds: number[] = [];

    for (const it of pl.items) {
      const { mesh, name } = lookupMesh(it.kind, it.id);
      if (!mesh || mesh.positions.length === 0) continue;

      const id = nextId++;
      const cIdx = getColorIndex(it.colorHex);
      objects.push(build3mfObjectXml(id, name, mesh, cIdx));

      // Place centered at (x + w/2, y + h/2) on its plate, offset by plateOriginX
      const tx = plateOriginX + it.x + it.w * 0.5;
      const ty = it.y + it.h * 0.5;
      // 3MF 3x4 row-major affine matrix: rotate 90° Z if packed rotated
      const transform = it.rotated
        ? `0 1 0 -1 0 0 0 0 1 ${tx.toFixed(4)} ${ty.toFixed(4)} 0`
        : `1 0 0 0 1 0 0 0 1 ${tx.toFixed(4)} ${ty.toFixed(4)} 0`;
      items.push(`<item objectid="${id}" transform="${transform}"/>`);

      modelSettingsObjects.push(
        `<object id="${id}"><metadata key="name" value="${name}"/><metadata key="extruder" value="${cIdx + 1}"/></object>`
      );
      objIds.push(id);
    }

    if (objIds.length > 0) {
      plateAssignments.push({ plateId: pIdx + 1, objectIds: objIds, colorHex: pl.colorHex });
    }
  });

  const colorGroupXml =
    colorList.length > 0
      ? `<m:colorgroup id="1">${colorList.map((c) => `<m:color color="${c}"/>`).join('')}</m:colorgroup>`
      : '';

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources>${colorGroupXml}${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  zip.file('3D/3dmodel.model', modelXml);

  // Bambu / Orca / Anycubic Slicer plate & filament metadata
  const platesXml = plateAssignments
    .map(
      (pa) =>
        `<plate><metadata key="plater_id" value="${pa.plateId}"/><metadata key="plater_name" value="Plate ${pa.plateId} (${pa.colorHex})"/>${pa.objectIds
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
