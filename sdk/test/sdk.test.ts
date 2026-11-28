import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SigningKey, Transaction, Wallet, randomBytes, toBeHex } from "ethers";
import {
  N,
  deriveAddress,
  deriveFromPublic,
  derivedPrivateKey,
  tweak,
} from "../src/derive.js";
import { assembleSigned, buildTxParamsFromEvent, buildUnsignedTx } from "../src/tx.js";
import { CHAINS, getChainById, getDestinationChains } from "../src/chains.js";

describe("@avasoda/sdk", () => {
  it("loads chains registry", () => {
    assert.ok(CHAINS.length >= 4);
    assert.equal(getChainById(43113)?.key, "fuji");
    assert.equal(getChainById(84532)?.key, "base-sepolia");
    assert.equal(getChainById(31338)?.key, "local-dest");
    assert.ok(getDestinationChains().every((c) => !c.hostOnly));
  });

  it("matches deriveAddress and deriveFromPublic", () => {
    const groupSk = toBeHex(0x123456789abcdef123456789abcdef123456789abcdef123456789abcdef1234n, 32);
    const sk = new SigningKey(groupSk);
    const parity = sk.compressedPublicKey.startsWith("0x02") ? 0 : 1;
    const px = "0x" + sk.compressedPublicKey.slice(4);
    const t = tweak(43113, Wallet.createRandom().address, Wallet.createRandom().address, "0x0");
    assert.equal(deriveFromPublic(px, parity, t), deriveAddress(groupSk, t));
  });

  it("matches ethers Transaction byte-for-byte for unsigned and signed EIP-1559 txs", () => {
    const wallet = Wallet.createRandom();
    const vectors = [
      {
        chainId: 43113,
        nonce: 0,
        maxPriorityFeePerGas: 1_000_000_000n,
        maxFeePerGas: 25_000_000_000n,
        gasLimit: 21000n,
        to: "0x1111111111111111111111111111111111111111",
        value: 0n,
        data: "0x",
      },
      {
        chainId: 84532,
        nonce: 17,
        maxPriorityFeePerGas: 1_500_000_000n,
        maxFeePerGas: 40_000_000_000n,
        gasLimit: 120000n,
        to: "0x9999999999999999999999999999999999999999",
        value: 5_000_000_000_000_000n,
        data: "0x" + "ab".repeat(80), // > 55 bytes payload
      },
    ];

    for (const v of vectors) {
      const { raw, hash } = buildUnsignedTx(v);
      const ethTx = Transaction.from({
        type: 2,
        chainId: v.chainId,
        nonce: v.nonce,
        maxPriorityFeePerGas: v.maxPriorityFeePerGas,
        maxFeePerGas: v.maxFeePerGas,
        gasLimit: v.gasLimit,
        to: v.to,
        value: v.value,
        data: v.data,
        accessList: [],
      });

      assert.equal(raw, ethTx.unsignedSerialized);
      assert.equal(hash, ethTx.unsignedHash);

      const sig = new SigningKey(wallet.privateKey).sign(hash);
      const signedRaw = assembleSigned(v, sig.yParity, sig.r, sig.s);

      const ethSigned = Transaction.from({
        type: 2,
        chainId: v.chainId,
        nonce: v.nonce,
        maxPriorityFeePerGas: v.maxPriorityFeePerGas,
        maxFeePerGas: v.maxFeePerGas,
        gasLimit: v.gasLimit,
        to: v.to,
        value: v.value,
        data: v.data,
        accessList: [],
        signature: {
          r: sig.r,
          s: sig.s,
          yParity: sig.yParity,
        },
      });

      assert.equal(signedRaw, ethSigned.serialized);
      assert.equal(Transaction.from(signedRaw).from, wallet.address);

      // Verify buildTxParamsFromEvent
      const rebuilt = buildTxParamsFromEvent({
        destChainId: v.chainId,
        nonce: v.nonce,
        to: v.to,
        value: v.value,
        data: v.data,
        gasLimit: v.gasLimit,
        maxFeePerGas: v.maxFeePerGas,
        maxPriorityFeePerGas: v.maxPriorityFeePerGas,
        txHash: hash,
      });
      assert.equal(rebuilt.chainId, v.chainId);
    }
  });

  it("rejects tampered event args in buildTxParamsFromEvent", () => {
    const params = {
      chainId: 43113,
      nonce: 0,
      maxPriorityFeePerGas: 1n,
      maxFeePerGas: 2n,
      gasLimit: 21000n,
      to: "0x1111111111111111111111111111111111111111",
      value: 100n,
      data: "0x",
    };
    const { hash } = buildUnsignedTx(params);
    assert.throws(() =>
      buildTxParamsFromEvent({
        destChainId: params.chainId,
        nonce: params.nonce,
        to: params.to,
        value: 999n, // tampered!
        data: params.data,
        gasLimit: params.gasLimit,
        maxFeePerGas: params.maxFeePerGas,
        maxPriorityFeePerGas: params.maxPriorityFeePerGas,
        txHash: hash,
      })
    );
  });
});
