import {
  AbiCoder,
  Signature,
  SigningKey,
  computeAddress,
  isHexString,
  keccak256,
  recoverAddress,
  toBeHex,
  zeroPadValue,
} from "ethers";

/** secp256k1 curve order N */
export const N =
  0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const abiCoder = AbiCoder.defaultAbiCoder();

/**
 * Normalize a path value (e.g. "0x0", "0x", 32-byte hex) into a 0x-prefixed bytes32 hex string.
 */
export function normalizePath(path: string): string {
  if (!isHexString(path)) {
    throw new Error(`Invalid bytes32 path (expected 0x-prefixed hex): ${path}`);
  }
  const stripped = path.slice(2);
  if (stripped.length > 64) {
    throw new Error(`Path exceeds 32 bytes: ${path}`);
  }
  const evenHex = "0x" + (stripped.length % 2 === 1 ? "0" + stripped : stripped || "00");
  return zeroPadValue(evenHex, 32);
}

/**
 * Compute deterministic scalar tweak:
 * uint256(keccak256(abi.encode("SODA-AVAX-v1", hostChainId, sodaAddress, owner, path, "evm"))) mod N
 * Rejects a zero tweak.
 */
export function tweak(
  hostChainId: number | bigint,
  sodaAddress: string,
  owner: string,
  path: string
): bigint {
  const normPath = normalizePath(path);
  const encoded = abiCoder.encode(
    ["string", "uint256", "address", "address", "bytes32", "string"],
    ["SODA-AVAX-v1", BigInt(hostChainId), sodaAddress, owner, normPath, "evm"]
  );
  const t = BigInt(keccak256(encoded)) % N;
  if (t === 0n) {
    throw new Error("Derived tweak is zero (mod N)");
  }
  return t;
}

/**
 * Compute the derived private key: (groupSk + t) mod N.
 * Returns a 0x-prefixed 32-byte hex string.
 */
export function derivedPrivateKey(groupSk: bigint | string, t: bigint): string {
  const sk = typeof groupSk === "bigint" ? groupSk : BigInt(groupSk);
  if (sk <= 0n || sk >= N) {
    throw new Error("Invalid group private key");
  }
  const tn = t % N;
  if (tn === 0n) {
    throw new Error("Tweak cannot be zero mod N");
  }
  const derived = (sk + tn) % N;
  if (derived === 0n) {
    throw new Error("Derived private key is zero");
  }
  return toBeHex(derived, 32);
}

/**
 * Derive the Ethereum address from the group private key and tweak (off-chain truth).
 */
export function deriveAddress(groupSk: bigint | string, t: bigint): string {
  const dsk = derivedPrivateKey(groupSk, t);
  return computeAddress(new SigningKey(dsk).publicKey);
}

/**
 * Pure-JS mirror of the on-chain Solidity ecrecover trick (P + t*G).
 * Uses r = px, s = px, v = 27 + parity, h = (N - (t * px mod N)) mod N.
 */
export function deriveFromPublic(
  px: bigint | string,
  parity: number,
  t: bigint
): string {
  const pxBig = typeof px === "bigint" ? px : BigInt(px);
  if (pxBig <= 0n || pxBig >= N) {
    throw new Error("Invalid groupPx: must be 0 < px < N");
  }
  if (parity !== 0 && parity !== 1) {
    throw new Error(`Invalid parity: ${parity} (expected 0 or 1)`);
  }
  const th = t % N;
  if (th === 0n) {
    throw new Error("Invalid tweak: must be nonzero mod N");
  }
  const m = (th * pxBig) % N;
  const h = m === 0n ? 0n : N - m;
  const pxHex = toBeHex(pxBig, 32);
  const hHex = toBeHex(h, 32);

  // ethers v6 rejects non-canonical (high) s values when constructing a Signature,
  // but ecrecover doesn't enforce EIP-2: our trick uses s = px which may exceed N/2.
  // We use SigningKey.recoverPublicKey with a raw Signature that bypasses the s check.
  const HALF_N = N >> 1n;
  if (pxBig > HALF_N) {
    // px is "high-s" territory: canonicalize for ethers, then flip yParity to compensate.
    const sCanonical = N - pxBig;
    const sig = Signature.from({
      r: pxHex,
      s: toBeHex(sCanonical, 32),
      v: 27 + parity,
    });
    // Flipping s also flips the recovered point's y, so flip yParity
    const flipped = sig.yParity === 0 ? 1 : 0;
    const pubkey = SigningKey.recoverPublicKey(hHex, Signature.from({
      r: pxHex,
      s: toBeHex(sCanonical, 32),
      yParity: flipped,
    }));
    return computeAddress(pubkey);
  }

  // px <= N/2 -> already canonical
  return recoverAddress(hHex, {
    r: pxHex,
    s: pxHex,
    v: 27 + parity,
  });
}
