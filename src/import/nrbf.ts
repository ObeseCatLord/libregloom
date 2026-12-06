// Reader for the .NET BinaryFormatter stream format (MS-NRBF).
// Digital stores its levels (.lvldat) and campaign saves (.dat) this way.
// The output is plain data: each class instance becomes { $type, ...members },
// with List<T>, Dictionary<K,V>, HashSet<T> and enums flattened.

export type NrbfValue =
  | null | boolean | number | bigint | string
  | NrbfValue[]
  | NrbfObject;
export interface NrbfObject { $type: string; [member: string]: NrbfValue }

const Rec = {
  Header: 0, ClassWithId: 1, SystemClassWithMembers: 2, ClassWithMembers: 3,
  SystemClassWithMembersAndTypes: 4, ClassWithMembersAndTypes: 5, ObjectString: 6,
  BinaryArray: 7, MemberPrimitiveTyped: 8, MemberReference: 9, ObjectNull: 10,
  MessageEnd: 11, Library: 12, NullMultiple256: 13, NullMultiple: 14,
  ArraySinglePrimitive: 15, ArraySingleObject: 16, ArraySingleString: 17,
} as const;
type BType = number;
const BType = { Primitive: 0, String: 1, Object: 2, SystemClass: 3, Class: 4, ObjectArray: 5, StringArray: 6, PrimitiveArray: 7 } as const;

interface ClassMeta { name: string; members: string[]; types: BType[] | null; prims: (number | null)[] }

class Ref { id: number; constructor(id: number) { this.id = id; } }
class Nulls { count: number; constructor(count: number) { this.count = count; } }
type Raw = NrbfValue | Ref | Nulls | RawObject | RawArray;
class RawObject { type: string; fields = new Map<string, Raw>(); constructor(type: string) { this.type = type; } }
class RawArray { items: Raw[]; constructor(items: Raw[] = []) { this.items = items; } }

export class NrbfError extends Error {}

export function parseNrbf(bytes: Uint8Array): NrbfValue {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder('utf-8', { fatal: false });
  let pos = 0;
  const classes = new Map<number, ClassMeta>();
  const objects = new Map<number, Raw>();
  let rootId = -1;

  const need = (n: number) => { if (pos + n > bytes.length) throw new NrbfError(`Truncated stream at ${pos}.`); };
  const u8 = () => { need(1); return bytes[pos++]; };
  const i32 = () => { need(4); const v = view.getInt32(pos, true); pos += 4; return v; };
  const varint = () => {
    let result = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const b = u8();
      result |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return result;
    }
    throw new NrbfError('Bad string length.');
  };
  const str = () => { const n = varint(); need(n); const s = utf8.decode(bytes.subarray(pos, pos + n)); pos += n; return s; };

  function primitive(type: number): NrbfValue {
    switch (type) {
      case 1: return u8() !== 0;
      case 2: return u8();
      case 3: { // UTF-8 char
        const lead = bytes[pos];
        const n = lead < 0x80 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
        need(n); const s = utf8.decode(bytes.subarray(pos, pos + n)); pos += n; return s;
      }
      case 5: return str(); // Decimal as text
      case 6: { need(8); const v = view.getFloat64(pos, true); pos += 8; return v; }
      case 7: { need(2); const v = view.getInt16(pos, true); pos += 2; return v; }
      case 8: return i32();
      case 9: case 12: case 13: { need(8); const v = view.getBigInt64(pos, true); pos += 8; return small(v); }
      case 10: { need(1); return view.getInt8(pos++); }
      case 11: { need(4); const v = view.getFloat32(pos, true); pos += 4; return v; }
      case 14: { need(2); const v = view.getUint16(pos, true); pos += 2; return v; }
      case 15: { need(4); const v = view.getUint32(pos, true); pos += 4; return v; }
      case 16: { need(8); const v = view.getBigUint64(pos, true); pos += 8; return small(v); }
      case 17: return null;
      case 18: return str();
      default: throw new NrbfError(`Unknown primitive type ${type} at ${pos}.`);
    }
  }
  const small = (v: bigint): number | bigint => (v >= -(2n ** 53n) && v <= 2n ** 53n ? Number(v) : v);

  function classInfo(): { id: number; meta: ClassMeta } {
    const id = i32();
    const name = str();
    const count = i32();
    if (count < 0 || count > 10000) throw new NrbfError(`Bad member count ${count}.`);
    const members = Array.from({ length: count }, str);
    return { id, meta: { name, members, types: null, prims: [] } };
  }
  function memberTypes(meta: ClassMeta) {
    const types = meta.members.map(() => u8());
    meta.types = types;
    meta.prims = types.map(t => {
      switch (t) {
        case BType.Primitive: case BType.PrimitiveArray: return u8();
        case BType.SystemClass: str(); return null;
        case BType.Class: str(); i32(); return null;
        default: return null;
      }
    });
  }
  function instance(id: number, meta: ClassMeta): RawObject {
    const obj = new RawObject(meta.name);
    objects.set(id, obj);
    meta.members.forEach((member, i) => {
      const t = meta.types?.[i];
      obj.fields.set(member, t === BType.Primitive ? primitive(meta.prims[i]!) : record());
    });
    return obj;
  }
  function elements(id: number, length: number): RawArray {
    const arr = new RawArray();
    objects.set(id, arr);
    while (arr.items.length < length) {
      const item = record();
      if (item instanceof Nulls) for (let k = 0; k < item.count; k++) arr.items.push(null);
      else arr.items.push(item);
    }
    if (arr.items.length > length) throw new NrbfError('Array overrun.');
    return arr;
  }

  function record(): Raw {
    const type = u8();
    switch (type) {
      case Rec.ClassWithId: {
        const id = i32();
        const meta = classes.get(i32());
        if (!meta) throw new NrbfError('Unknown class metadata reference.');
        return instance(id, meta);
      }
      case Rec.SystemClassWithMembers: case Rec.ClassWithMembers: {
        const { id, meta } = classInfo();
        if (type === Rec.ClassWithMembers) i32();
        classes.set(id, meta);
        if (meta.members.length) throw new NrbfError(`Untyped members in ${meta.name} are unsupported.`);
        return instance(id, meta);
      }
      case Rec.SystemClassWithMembersAndTypes: case Rec.ClassWithMembersAndTypes: {
        const { id, meta } = classInfo();
        memberTypes(meta);
        if (type === Rec.ClassWithMembersAndTypes) i32();
        classes.set(id, meta);
        return instance(id, meta);
      }
      case Rec.ObjectString: { const id = i32(); const s = str(); objects.set(id, s); return s; }
      case Rec.BinaryArray: {
        const id = i32();
        const arrayType = u8();
        const rank = i32();
        const lengths = Array.from({ length: rank }, i32);
        if (arrayType >= 3) for (let k = 0; k < rank; k++) i32();
        const itemType = u8();
        let prim: number | null = null;
        if (itemType === BType.Primitive || itemType === BType.PrimitiveArray) prim = u8();
        else if (itemType === BType.SystemClass) str();
        else if (itemType === BType.Class) { str(); i32(); }
        const total = lengths.reduce((a, b) => a * b, 1);
        if (total < 0 || total > 50_000_000) throw new NrbfError('Bad array size.');
        if (itemType === BType.Primitive) {
          const arr = new RawArray(Array.from({ length: total }, () => primitive(prim!)));
          objects.set(id, arr);
          return arr;
        }
        return elements(id, total);
      }
      case Rec.MemberPrimitiveTyped: return primitive(u8());
      case Rec.MemberReference: return new Ref(i32());
      case Rec.ObjectNull: return null;
      case Rec.Library: i32(); str(); return record();
      case Rec.NullMultiple256: return new Nulls(u8());
      case Rec.NullMultiple: return new Nulls(i32());
      case Rec.ArraySinglePrimitive: {
        const id = i32(); const length = i32(); const prim = u8();
        if (length < 0 || length > 50_000_000) throw new NrbfError('Bad array size.');
        let arr: RawArray;
        if (prim === 2) { // byte[] stays compact
          need(length);
          arr = new RawArray(Array.from(bytes.subarray(pos, pos + length)));
          pos += length;
        } else arr = new RawArray(Array.from({ length }, () => primitive(prim)));
        objects.set(id, arr);
        return arr;
      }
      case Rec.ArraySingleObject: case Rec.ArraySingleString: { const id = i32(); return elements(id, i32()); }
      default: throw new NrbfError(`Unsupported record type ${type} at ${pos - 1}.`);
    }
  }

  if (u8() !== Rec.Header) throw new NrbfError('Not a BinaryFormatter stream.');
  rootId = i32(); i32(); i32(); i32();
  for (;;) {
    if (bytes[pos] === Rec.MessageEnd) break;
    const r = record();
    if (r instanceof Ref || r instanceof Nulls) throw new NrbfError('Unexpected top-level record.');
  }
  return resolve(objects, rootId);
}

function resolve(objects: Map<number, Raw>, rootId: number): NrbfValue {
  const done = new Map<Raw, NrbfValue>();
  const active = new Set<Raw>();
  function go(raw: Raw): NrbfValue {
    if (raw instanceof Ref) {
      const target = objects.get(raw.id);
      if (target === undefined) throw new NrbfError(`Dangling reference ${raw.id}.`);
      return go(target);
    }
    if (raw instanceof Nulls) return null;
    if (!(raw instanceof RawObject) && !(raw instanceof RawArray)) return raw as NrbfValue;
    const cached = done.get(raw);
    if (cached !== undefined) return cached;
    if (active.has(raw)) return { $type: '$cycle' };
    active.add(raw);
    let out: NrbfValue;
    if (raw instanceof RawArray) out = raw.items.map(go);
    else out = simplify(raw, go);
    active.delete(raw);
    done.set(raw, out);
    return out;
  }
  const root = objects.get(rootId);
  if (root === undefined) throw new NrbfError('Missing root object.');
  return go(root);
}

const shortType = (name: string) => name.replace(/`\d+\[\[.*$/s, '').replace(/^.*\./, '');

function simplify(obj: RawObject, go: (raw: Raw) => NrbfValue): NrbfValue {
  const f = (k: string) => go(obj.fields.get(k) ?? null);
  const generic = obj.type.match(/^System\.Collections\.Generic\.(\w+)`/)?.[1];
  if (generic === 'List' && obj.fields.has('_items')) {
    const items = f('_items') as NrbfValue[] | null;
    return (items ?? []).slice(0, Number(f('_size')));
  }
  if (generic === 'Dictionary' || generic === 'SortedDictionary') {
    const pairs = (f('KeyValuePairs') ?? f('_set')) as NrbfValue[] | null;
    return (pairs ?? []).map(p => {
      const o = p as NrbfObject | null;
      return [o?.key ?? null, o?.value ?? null];
    });
  }
  if (generic === 'HashSet') return (f('Elements') as NrbfValue[] | null) ?? [];
  if (generic === 'KeyValuePair') return { $type: 'KeyValuePair', key: f('key'), value: f('value') };
  if (obj.fields.size === 1 && obj.fields.has('value__')) return f('value__'); // enum
  const out: NrbfObject = { $type: shortType(obj.type) };
  for (const key of obj.fields.keys()) {
    const clean = key.replace(/^<(.+)>k__BackingField$/, '$1');
    out[clean] = f(key);
  }
  return out;
}
