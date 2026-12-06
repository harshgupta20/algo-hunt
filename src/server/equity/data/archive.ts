/**
 * Just enough of ZIP and XLSX to read the market-cap lists (NSE's daily PR zip, AMFI's half-year xlsx) with Node's
 * own zlib — no new dependency. ZIP: the central directory, stored or deflated entries (no ZIP64, no encryption).
 * XLSX: the first worksheet's cells as text (shared strings, inline strings and numbers; no formulas or dates).
 */
import { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The names of a zip's entries. */
export function zipNames(zip: Buffer): string[] {
  return entries(zip).map((e) => e.name);
}

/** One entry's bytes (the first whose name matches), or null when there is none. */
export function unzipEntry(zip: Buffer, match: string | RegExp): Buffer | null {
  const e = entries(zip).find((x) => (typeof match === 'string' ? x.name === match : match.test(x.name)));
  if (!e) return null;
  if (zip.readUInt32LE(e.offset) !== LOCAL) throw new Error(`zip: bad local header for ${e.name}`);
  const start = e.offset + 30 + zip.readUInt16LE(e.offset + 26) + zip.readUInt16LE(e.offset + 28);
  const data = zip.subarray(start, start + e.size);
  if (e.method === 0) return Buffer.from(data);
  if (e.method === 8) return inflateRawSync(data);
  throw new Error(`zip: ${e.name} uses compression method ${e.method}`);
}

function entries(zip: Buffer): Array<{ name: string; method: number; size: number; offset: number }> {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (zip.readUInt32LE(i) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip file');
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== CENTRAL) throw new Error('zip: bad central directory');
    const nameLen = zip.readUInt16LE(p + 28);
    out.push({
      name: zip.toString('utf8', p + 46, p + 46 + nameLen),
      method: zip.readUInt16LE(p + 10),
      size: zip.readUInt32LE(p + 20),
      offset: zip.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? m),
  );

/** All the text of an XML fragment's <t> elements (a shared string can be split into formatted runs). */
const textOf = (xml: string) => unescapeXml([...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));

/** Column index of a cell reference: "A7" → 0, "K7" → 10, "AA7" → 26. */
function column(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

/** The first worksheet of an xlsx as rows of cell text ('' for an empty cell). */
export function xlsxRows(xlsx: Buffer): string[][] {
  const shared = unzipEntry(xlsx, 'xl/sharedStrings.xml');
  const strings = shared ? [...shared.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!)) : [];
  const sheetName = zipNames(xlsx)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new Error('xlsx: no worksheet');
  const sheet = unzipEntry(xlsx, sheetName)!.toString('utf8');
  const rows: string[][] = [];
  for (const r of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]!;
      const ref = attrs.match(/\br="([A-Z]+)\d*"/)?.[1];
      const i = ref ? column(ref) : row.length;
      const body = c[2] ?? '';
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const v = body.match(/<v>([^<]*)<\/v>/)?.[1];
      const text = type === 's' && v !== undefined ? (strings[Number(v)] ?? '') : type === 'inlineStr' ? textOf(body) : v !== undefined ? unescapeXml(v) : '';
      while (row.length < i) row.push('');
      row[i] = text;
    }
    rows.push(row);
  }
  return rows;
}
