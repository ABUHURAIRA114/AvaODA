import { expect } from "chai";
import { ethers } from "hardhat";
import { Transaction } from "ethers";

describe("Rlp", function () {
  it("matches ethers Transaction.unsignedHash across 12 diverse EIP-1559 vectors", async function () {
    const Harness = await ethers.getContractFactory("RlpHarness");
    const harness = await Harness.deploy();
    await harness.waitForDeployment();

    const addrA = "0x1111111111111111111111111111111111111111";
    const addrB = "0x9999999999999999999999999999999999999999";

    const vectors = [
      // 1. Zero nonce, zero value, empty data
      { chainId: 43113, nonce: 0, maxPriorityFeePerGas: 1_000_000_000n, maxFeePerGas: 25_000_000_000n, gasLimit: 21000, to: addrA, value: 0n, data: "0x" },
      // 2. Small nonce < 0x80, small value < 0x80
      { chainId: 1, nonce: 1, maxPriorityFeePerGas: 1n, maxFeePerGas: 2n, gasLimit: 21000, to: addrA, value: 127n, data: "0x" },
      // 3. Value == 0x80 (boundary for single-byte RLP)
      { chainId: 43113, nonce: 128, maxPriorityFeePerGas: 100n, maxFeePerGas: 200n, gasLimit: 21000, to: addrB, value: 128n, data: "0x" },
      // 4. Single byte data < 0x80
      { chainId: 84532, nonce: 5, maxPriorityFeePerGas: 1_500_000_000n, maxFeePerGas: 30_000_000_000n, gasLimit: 50000, to: addrA, value: 10n ** 15n, data: "0x42" },
      // 5. Single byte data >= 0x80
      { chainId: 84532, nonce: 6, maxPriorityFeePerGas: 1_500_000_000n, maxFeePerGas: 30_000_000_000n, gasLimit: 50000, to: addrA, value: 10n ** 15n, data: "0x80" },
      // 6. Standard ERC20 transfer calldata (68 bytes -> >55 bytes string prefix!)
      { chainId: 43113, nonce: 42, maxPriorityFeePerGas: 2_000_000_000n, maxFeePerGas: 50_000_000_000n, gasLimit: 120000, to: addrB, value: 0n, data: "0xa9059cbb00000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000de0b6b3a7640000" },
      // 7. Data == exactly 55 bytes
      { chainId: 31338, nonce: 255, maxPriorityFeePerGas: 0n, maxFeePerGas: 1_000_000_000n, gasLimit: 100000, to: addrA, value: 12345678901234567890n, data: "0x" + "ab".repeat(55) },
      // 8. Data == 56 bytes (long string RLP prefix 0xb8)
      { chainId: 31338, nonce: 256, maxPriorityFeePerGas: 12345n, maxFeePerGas: 99999999999n, gasLimit: 150000, to: addrB, value: 10n ** 18n, data: "0x" + "cd".repeat(56) },
      // 9. Large data 300 bytes (> 255 bytes -> 2-byte length prefix 0xb9)
      { chainId: 43113, nonce: 1000, maxPriorityFeePerGas: 5_000_000_000n, maxFeePerGas: 100_000_000_000n, gasLimit: 300000, to: addrA, value: 0n, data: "0x" + "ef".repeat(300) },
      // 10. Max-like large value (uint256 near 10^36)
      { chainId: 84532, nonce: 999999, maxPriorityFeePerGas: 10n ** 10n, maxFeePerGas: 5n * 10n ** 11n, gasLimit: 500000, to: addrB, value: 123456789012345678901234567890123456n, data: "0xdeadbeef" },
      // 11. Zero priority fee, zero maxFee
      { chainId: 31337, nonce: 0, maxPriorityFeePerGas: 0n, maxFeePerGas: 0n, gasLimit: 21000, to: addrA, value: 1n, data: "0x00" },
      // 12. 1024-byte max allowed payload
      { chainId: 43113, nonce: 77, maxPriorityFeePerGas: 2_000_000_000n, maxFeePerGas: 40_000_000_000n, gasLimit: 450000, to: addrB, value: 5000000000000000n, data: "0x" + "12".repeat(1024) },
    ];

    for (let i = 0; i < vectors.length; i++) {
      const v = vectors[i];
      const encoded: string = await harness.encodeEip1559Unsigned(
        v.chainId,
        v.nonce,
        v.maxPriorityFeePerGas,
        v.maxFeePerGas,
        v.gasLimit,
        v.to,
        v.value,
        v.data
      );
      const solHash = ethers.keccak256(encoded);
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
      expect(encoded, `Raw RLP mismatch at vector ${i}`).to.equal(ethTx.unsignedSerialized);
      expect(solHash, `Hash mismatch at vector ${i}`).to.equal(ethTx.unsignedHash);
    }
  });
});
