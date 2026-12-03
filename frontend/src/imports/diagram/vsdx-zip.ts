import { BoundedZip } from '../bounded-zip';
import { diagramImportLimits, diagramByteLimits } from './types';
import { decodeXmlBytes } from './input';
import { DEFAULT_IMPORT_LIMIT_BYTES } from '../limits';

const invalidZip = () => new Error('Invalid or unsupported Visio ZIP package.');

export class VisioPackage extends BoundedZip {
  private readonly cache = new Map<string, string>();

  constructor(bytes: Uint8Array, byteLimit = DEFAULT_IMPORT_LIMIT_BYTES) {
    super(bytes, {
      ...diagramByteLimits(byteLimit),
      label: 'Visio',
      entries: diagramImportLimits.entries,
    });
  }

  text(name: string) {
    const cached = this.cache.get(name);
    if (cached !== undefined) return cached;
    const text = decodeXmlBytes(this.read(name));
    this.cache.set(name, text);
    return text;
  }
}

/** OPC relationship targets can use ../ within the package; they never become URLs. */
export function resolveVisioPart(source: string, target: string) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    throw invalidZip();
  }
  if (
    !decoded ||
    /[\\\u0000-\u001f?#]/.test(decoded) ||
    decoded.startsWith('//') ||
    /^[a-z][a-z\d+.-]*:/i.test(decoded)
  )
    throw new Error('Visio relationships must point to parts inside the package.');
  const parts = decoded.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of decoded.split('/')) {
    if (part === '..') {
      if (!parts.length) throw new Error('Visio relationship escapes the package.');
      parts.pop();
    } else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

export function relationshipPart(source: string) {
  const slash = source.lastIndexOf('/');
  return `${source.slice(0, slash + 1)}_rels/${source.slice(slash + 1)}.rels`;
}
