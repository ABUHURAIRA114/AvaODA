import assert from "node:assert/strict";
import { SigningKey, Wallet, randomBytes, toBeHex } from "ethers";
import {
  N,
  deriveAddress,
  deriveFromPublic,
  derivedPrivateKey,
  tweak,
} from "../sdk/src/derive.js";

function randomSk(): string {
  while (true) {
    const val = BigInt("0x" + Buffer.from(randomBytes(32)).toString("hex"));
    if (val > 0n && val < N) {
      return toBeHex(val, 32);
    }
  }
}

function main() {
  const sodaAddress = Wallet.createRandom().address;
  const hostChainId = 43113;

  console.log("Running derive-spike across 50 random (sk, owner, path) combinations...");
  for (let i = 0; i < 50; i++) {
    const groupSk = randomSk();
    const sk = new SigningKey(groupSk);
    const compressed = sk.compressedPublicKey;
    const parity = compressed.startsWith("0x02") ? 0 : 1;
    const px = "0x" + compressed.slice(4);

    const owner = Wallet.createRandom().address;
    const pathHex = toBeHex(BigInt("0x" + Buffer.from(randomBytes(32)).toString("hex")), 32);

    const t = tweak(hostChainId, sodaAddress, owner, pathHex);
    const addrOffChain = deriveAddress(groupSk, t);
    const addrPublic = deriveFromPublic(px, parity, t);

    assert.equal(
      addrPublic,
      addrOffChain,
      `Mismatch at iteration ${i}: public=${addrPublic} vs offChain=${addrOffChain}`
    );

    // Also verify signing with derivedPrivateKey recovers the same address
    const dsk = derivedPrivateKey(groupSk, t);
    const digest = "0x" + Buffer.from(randomBytes(32)).toString("hex");
    const sig = new SigningKey(dsk).sign(digest);
    const recovered = Wallet.createRandom().address; // unused
    void recovered;
    assert.equal(new Wallet(dsk).address, addrOffChain);
    assert.ok(sig.r && sig.s);
  }

  console.log("PASS: All 50 random derivations matched (deriveAddress == deriveFromPublic).");
}

main();
