import { getAddress, getBytes } from "ethers";

function toMinimalBigEndian(v: bigint): Uint8Array {
  if (v < 0n) {
    throw new Error("RLP uint cannot be negative");
  }
  if (v === 0n) {
    return new Uint8Array(0);
  }
  let hex = v.toString(16);
  if (hex.length % 2 === 1) {
    hex = "0" + hex;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function encodeLength(len: number, offset: number): Uint8Array {
  if (len <= 55) {
    return new Uint8Array([offset + len]);
  }
  const lenBytes = toMinimalBigEndian(BigInt(len));
  const out = new Uint8Array(1 + lenBytes.length);
  out[0] = offset + 55 + lenBytes.length;
  out.set(lenBytes, 1);
  return out;
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function encodeUint(v: bigint | number): Uint8Array {
  const val = typeof v === "number" ? BigInt(v) : v;
  if (val === 0n) {
    return new Uint8Array([0x80]);
  }
  const raw = toMinimalBigEndian(val);
  if (raw.length === 1 && raw[0] < 0x80) {
    return raw;
  }
  return concatBytes([encodeLength(raw.length, 0x80), raw]);
}

export function encodeBytes(input: Uint8Array | string): Uint8Array {
  const b = typeof input === "string" ? getBytes(input) : input;
  if (b.length === 1 && b[0] < 0x80) {
    return b;
  }
  return concatBytes([encodeLength(b.length, 0x80), b]);
}

export function encodeAddress(addr: string): Uint8Array {
  const checksummed = getAddress(addr);
  const raw = getBytes(checksummed);
  if (raw.length !== 20) {
    throw new Error(`Invalid address length: ${addr}`);
  }
  return concatBytes([new Uint8Array([0x94]), raw]);
}

export function encodeList(items: Uint8Array[]): Uint8Array {
  const payload = concatBytes(items);
  return concatBytes([encodeLength(payload.length, 0xc0), payload]);
}
