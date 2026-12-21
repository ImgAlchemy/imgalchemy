import type { Bytes } from './bytes.ts';
import type { MetadataKind, MetadataChoice } from './types.ts';

/**
 * XMP is XML any software can extend. Like EXIF, it is never copied: the well-known properties
 * below are read and written to a new packet. Places (city, GPS…) are in their own list, so they
 * are only kept with the location checkbox.
 */
const PROPERTIES: Record<MetadataKind, readonly string[]> = {
  date: ['xmp:CreateDate', 'photoshop:DateCreated', 'exif:DateTimeOriginal'],
  camera: ['tiff:Make', 'tiff:Model', 'aux:Lens', 'xmp:CreatorTool'],
  text: [
    'dc:title',
    'dc:description',
    'dc:creator',
    'dc:rights',
    'dc:subject',
    'xmp:Rating',
    'xmp:Label',
    'photoshop:Headline',
    'photoshop:Credit',
    'xmpRights:Marked',
    'xmpRights:WebStatement',
    'xmpRights:UsageTerms',
  ],
  location: [
    'exif:GPSLatitude',
    'exif:GPSLongitude',
    'exif:GPSAltitude',
    'exif:GPSAltitudeRef',
    'photoshop:City',
    'photoshop:State',
    'photoshop:Country',
    'Iptc4xmpCore:Location',
    'Iptc4xmpCore:CountryCode',
  ],
};

const NAMESPACES: Record<string, string> = {
  xmp: 'http://ns.adobe.com/xap/1.0/',
  photoshop: 'http://ns.adobe.com/photoshop/1.0/',
  exif: 'http://ns.adobe.com/exif/1.0/',
  tiff: 'http://ns.adobe.com/tiff/1.0/',
  aux: 'http://ns.adobe.com/exif/1.0/aux/',
  dc: 'http://purl.org/dc/elements/1.1/',
  xmpRights: 'http://ns.adobe.com/xap/1.0/rights/',
  Iptc4xmpCore: 'http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/',
};

const MAX_XMP_BYTES = 1024 * 1024;
const MAX_ITEMS = 200;
const MAX_TEXT = 4000;

/** Text already escaped for XML, with nothing but the standard entities. */
const isSafeText = (text: string) =>
  text.length > 0 &&
  text.length <= MAX_TEXT &&
  !text.includes('<') &&
  !/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-f]{1,6});)/i.test(text);

/** The property as XML to write, or null when the packet doesn't have it. */
function readProperty(xml: string, name: string): string | null {
  const attribute = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(xml);
  const simple = (attribute?.[1] ?? attribute?.[2])?.trim();
  if (simple !== undefined) return isSafeText(simple) ? simple : null;

  const open = new RegExp(`<${name}(?:\\s[^>]*)?>`).exec(xml);
  if (!open || open[0].endsWith('/>')) return null;
  const start = open.index + open[0].length;
  const end = xml.indexOf(`</${name}>`, start);
  if (end === -1) return null;
  const body = xml.slice(start, end).trim();
  if (isSafeText(body)) return body;

  const container = /^<rdf:(Alt|Bag|Seq)\b/.exec(body)?.[1];
  if (!container) return null;
  const items: string[] = [];
  for (const [, attributes = '', text = ''] of body.matchAll(/<rdf:li([^>]*)>([^<]*)<\/rdf:li>/g)) {
    if (!isSafeText(text.trim()) || items.length >= MAX_ITEMS) continue;
    const lang = /xml:lang\s*=\s*["']([\w-]{1,35})["']/.exec(attributes)?.[1];
    items.push(`<rdf:li${lang ? ` xml:lang="${lang}"` : ''}>${text.trim()}</rdf:li>`);
  }
  return items.length > 0 ? `<rdf:${container}>${items.join('')}</rdf:${container}>` : null;
}

/** A new XMP packet with only what was asked for; null when nothing is left. */
export function selectXmp(
  packet: Bytes,
  choice: MetadataChoice,
): { bytes: Bytes; kept: Set<MetadataKind> } | null {
  if (packet.length > MAX_XMP_BYTES) return null;
  const xml = new TextDecoder().decode(packet);
  const kinds: MetadataKind[] =
    choice.keep === 'date'
      ? ['date']
      : ['date', 'camera', 'text', ...(choice.location ? (['location'] as const) : [])];
  const kept = new Set<MetadataKind>();
  const prefixes = new Set<string>();
  let body = '';
  for (const kind of kinds) {
    for (const name of PROPERTIES[kind]) {
      const value = readProperty(xml, name);
      if (value === null) continue;
      kept.add(kind);
      prefixes.add(name.split(':')[0] ?? '');
      body += `<${name}>${value}</${name}>`;
    }
  }
  if (kept.size === 0) return null;
  const xmlns = [...prefixes].map((p) => ` xmlns:${p}="${NAMESPACES[p]}"`).join('');
  const out =
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    `<rdf:Description rdf:about=""${xmlns}>${body}</rdf:Description>` +
    '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
  return { bytes: new TextEncoder().encode(out), kept };
}
