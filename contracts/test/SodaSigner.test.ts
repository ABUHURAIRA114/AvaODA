import { expect } from "chai";
import { ethers } from "hardhat";
import { SigningKey, Transaction, Wallet, randomBytes, toBeHex } from "ethers";
import {
  N,
  deriveAddress as sdkDeriveAddress,
  derivedPrivateKey,
  tweak,
} from "../../sdk/src/derive";

describe("SodaSigner", function () {
  const FEE = ethers.parseEther("0.001");
  const DEST_CHAIN = 43113n;
  const MAX_GAS = 500000n;
  const MAX_FEE_CAP = ethers.parseUnits("500", "gwei");

  function makeGroupKey() {
    while (true) {
      const val = BigInt("0x" + Buffer.from(randomBytes(32)).toString("hex"));
      if (val > 0n && val < N) {
        const skHex = toBeHex(val, 32);
        const sk = new SigningKey(skHex);
        const comp = sk.compressedPublicKey;
        const parity = comp.startsWith("0x02") ? 0 : 1;
        const px = "0x" + comp.slice(4);
        return { groupSk: skHex, px, parity };
      }
    }
  }

  async function deploySoda() {
    const [deployer, user, other] = await ethers.getSigners();
    const { groupSk, px, parity } = makeGroupKey();
    const Soda = await ethers.getContractFactory("SodaSigner");
    const soda = await Soda.deploy(px, parity, FEE);
    await soda.waitForDeployment();
    await soda.setChain(DEST_CHAIN, true, MAX_GAS, MAX_FEE_CAP);
    const sodaAddr = await soda.getAddress();
    const network = await ethers.provider.getNetwork();
    return { soda, sodaAddr, hostChainId: network.chainId, groupSk, px, parity, deployer, user, other };
  }

  it("matches SDK deriveAddress across random owners and paths", async function () {
    const { soda, sodaAddr, hostChainId, groupSk } = await deploySoda();

    for (let i = 0; i < 15; i++) {
      const owner = Wallet.createRandom().address;
      const pathHex = toBeHex(BigInt("0x" + Buffer.from(randomBytes(32)).toString("hex")), 32);
      const onChainAddr = await soda.deriveAddress(owner, pathHex);
      const t = tweak(hostChainId, sodaAddr, owner, pathHex);
      const offChainAddr = sdkDeriveAddress(groupSk, t);
      expect(onChainAddr).to.equal(offChainAddr);
    }
  });

  it("executes happy path: request -> sign -> finalize -> signed tx recovers from == derived", async function () {
    const { soda, sodaAddr, hostChainId, groupSk, user, other } = await deploySoda();
    const pathHex = ethers.ZeroHash;

    const params = {
      destChainId: DEST_CHAIN,
      to: other.address,
      value: ethers.parseEther("0.002"),
      data: "0x1234",
      gasLimit: 25000n,
      maxFeePerGas: ethers.parseUnits("25", "gwei"),
      maxPriorityFeePerGas: ethers.parseUnits("1", "gwei"),
    };

    const tx = await soda.connect(user).requestSignature(pathHex, params, 300, { value: FEE });
    const receipt = await tx.wait();

    const parsed = receipt!.logs
      .map((l) => {
        try {
          return soda.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((p) => p?.name === "SigRequested");

    expect(parsed).to.not.be.undefined;
    const id = parsed!.args.id;
    const derived = parsed!.args.derived;
    const txHash = parsed!.args.txHash;
    const nonce = parsed!.args.nonce;
    expect(nonce).to.equal(0n);

    // Nonce incremented on-chain
    expect(await soda.nonces(derived, DEST_CHAIN)).to.equal(1n);

    // Sign with derived private key
    const t = tweak(hostChainId, sodaAddr, user.address, pathHex);
    const dsk = derivedPrivateKey(groupSk, t);
    const sig = new SigningKey(dsk).sign(txHash);

    // Anyone (e.g. `other`) can call finalizeSignature
    await expect(soda.connect(other).finalizeSignature(id, sig.v, sig.r, sig.s))
      .to.emit(soda, "SigCompleted")
      .withArgs(id, derived, sig.yParity, sig.r, sig.s);

    const req = await soda.getRequest(id);
    expect(req.status).to.equal(2n); // Completed

    // Assemble EIP-1559 signed tx and verify recovered `from` == derived
    const signedTx = Transaction.from({
      type: 2,
      chainId: Number(DEST_CHAIN),
      nonce: Number(nonce),
      maxPriorityFeePerGas: params.maxPriorityFeePerGas,
      maxFeePerGas: params.maxFeePerGas,
      gasLimit: params.gasLimit,
      to: params.to,
      value: params.value,
      data: params.data,
      accessList: [],
      signature: {
        r: sig.r,
        s: sig.s,
        yParity: sig.yParity,
      },
    });
    expect(signedTx.from).to.equal(derived);
    expect(signedTx.unsignedHash).to.equal(txHash);
  });

  it("enforces all request and finalize rejection cases", async function () {
    const { soda, sodaAddr, hostChainId, groupSk, user, other } = await deploySoda();
    const pathHex = ethers.ZeroHash;

    const validParams = {
      destChainId: DEST_CHAIN,
      to: other.address,
      value: ethers.parseEther("0.001"),
      data: "0x",
      gasLimit: 21000n,
      maxFeePerGas: ethers.parseUnits("25", "gwei"),
      maxPriorityFeePerGas: ethers.parseUnits("1", "gwei"),
    };

    // Request rejections
    await expect(
      soda.connect(user).requestSignature(pathHex, validParams, 300, { value: FEE - 1n })
    ).to.be.revertedWith("insufficient fee");

    await expect(
      soda.connect(user).requestSignature(pathHex, { ...validParams, destChainId: 999999n }, 300, { value: FEE })
    ).to.be.revertedWith("chain not allowed");

    await expect(
      soda.connect(user).requestSignature(pathHex, { ...validParams, gasLimit: MAX_GAS + 1n }, 300, { value: FEE })
    ).to.be.revertedWith("gasLimit out of bounds");

    await expect(
      soda.connect(user).requestSignature(pathHex, { ...validParams, maxFeePerGas: MAX_FEE_CAP + 1n }, 300, { value: FEE })
    ).to.be.revertedWith("maxFeePerGas over cap");

    await expect(
      soda.connect(user).requestSignature(
        pathHex,
        { ...validParams, maxFeePerGas: 100n, maxPriorityFeePerGas: 101n },
        300,
        { value: FEE }
      )
    ).to.be.revertedWith("priorityFee > maxFee");

    await expect(
      soda.connect(user).requestSignature(pathHex, { ...validParams, to: ethers.ZeroAddress }, 300, { value: FEE })
    ).to.be.revertedWith("zero recipient");

    await expect(
      soda.connect(user).requestSignature(pathHex, { ...validParams, data: "0x" + "aa".repeat(1025) }, 300, { value: FEE })
    ).to.be.revertedWith("data too long");

    await expect(
      soda.connect(user).requestSignature(pathHex, validParams, 59, { value: FEE })
    ).to.be.revertedWith("ttl out of range");

    await expect(
      soda.connect(user).requestSignature(pathHex, validParams, 3601, { value: FEE })
    ).to.be.revertedWith("ttl out of range");

    // Create a valid request for finalize rejections
    await soda.connect(user).requestSignature(pathHex, validParams, 120, { value: FEE });
    const req = await soda.getRequest(1);

    const t = tweak(hostChainId, sodaAddr, user.address, pathHex);
    const dsk = derivedPrivateKey(groupSk, t);
    const goodSig = new SigningKey(dsk).sign(req.txHash);

    // Wrong key
    const wrongSk = new SigningKey(Wallet.createRandom().privateKey);
    const wrongKeySig = wrongSk.sign(req.txHash);
    await expect(
      soda.finalizeSignature(1, wrongKeySig.v, wrongKeySig.r, wrongKeySig.s)
    ).to.be.revertedWith("signer mismatch");

    // Different hash
    const otherHashSig = new SigningKey(dsk).sign(ethers.id("wrong-message"));
    await expect(
      soda.finalizeSignature(1, otherHashSig.v, otherHashSig.r, otherHashSig.s)
    ).to.be.revertedWith("signer mismatch");

    // High-s (malleated s' = N - s, flipped v)
    const highS = toBeHex(N - BigInt(goodSig.s), 32);
    const flippedV = goodSig.v === 27 ? 28 : 27;
    await expect(
      soda.finalizeSignature(1, flippedV, goodSig.r, highS)
    ).to.be.revertedWith("high-s signature");

    // Invalid v
    await expect(
      soda.finalizeSignature(1, 29, goodSig.r, goodSig.s)
    ).to.be.revertedWith("invalid v");

    // Valid finalize succeeds, double finalize reverts
    await soda.finalizeSignature(1, goodSig.v, goodSig.r, goodSig.s);
    await expect(
      soda.finalizeSignature(1, goodSig.v, goodSig.r, goodSig.s)
    ).to.be.revertedWith("request not pending");

    // Finalize after expiry reverts
    await soda.connect(user).requestSignature(pathHex, validParams, 60, { value: FEE });
    const req2 = await soda.getRequest(2);
    const sig2 = new SigningKey(dsk).sign(req2.txHash);
    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);
    await expect(
      soda.finalizeSignature(2, sig2.v, sig2.r, sig2.s)
    ).to.be.revertedWith("request expired");
  });

  it("handles reclaimFee, withdrawFees lockedFees protection, and resyncNonce", async function () {
    const { soda, sodaAddr, hostChainId, groupSk, deployer, user, other } = await deploySoda();
    const pathHex = ethers.ZeroHash;

    const validParams = {
      destChainId: DEST_CHAIN,
      to: other.address,
      value: ethers.parseEther("0.001"),
      data: "0x",
      gasLimit: 21000n,
      maxFeePerGas: ethers.parseUnits("25", "gwei"),
      maxPriorityFeePerGas: ethers.parseUnits("1", "gwei"),
    };

    // Request 1: stays pending -> locked
    await soda.connect(user).requestSignature(pathHex, validParams, 60, { value: FEE });
    // Request 2: gets completed -> withdrawable
    await soda.connect(user).requestSignature(pathHex, validParams, 120, { value: FEE });
    const req2 = await soda.getRequest(2);
    const dsk = derivedPrivateKey(groupSk, tweak(hostChainId, sodaAddr, user.address, pathHex));
    const sig2 = new SigningKey(dsk).sign(req2.txHash);
    await soda.finalizeSignature(2, sig2.v, sig2.r, sig2.s);

    // Cannot reclaim before expiry
    await expect(soda.connect(user).reclaimFee(1)).to.be.revertedWith("not expired yet");

    // Admin withdrawFees only pulls completed fee (1 * FEE), leaving pending FEE locked
    const contractBalBefore = await ethers.provider.getBalance(sodaAddr);
    expect(contractBalBefore).to.equal(FEE * 2n);
    const balOtherBefore = await ethers.provider.getBalance(other.address);
    await soda.connect(deployer).withdrawFees(other.address);
    const balOtherAfter = await ethers.provider.getBalance(other.address);
    expect(balOtherAfter - balOtherBefore).to.equal(FEE);
    expect(await ethers.provider.getBalance(sodaAddr)).to.equal(FEE);

    // Nothing left to withdraw
    await expect(soda.connect(deployer).withdrawFees(other.address)).to.be.revertedWith("no withdrawable fees");

    // Advance past expiry of request 1
    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);

    // Non-owner cannot reclaim
    await expect(soda.connect(other).reclaimFee(1)).to.be.revertedWith("not request owner");

    // Owner reclaims
    await expect(soda.connect(user).reclaimFee(1))
      .to.emit(soda, "FeeReclaimed")
      .withArgs(1, user.address, FEE);
    expect(await ethers.provider.getBalance(sodaAddr)).to.equal(0n);

    // No double reclaim
    await expect(soda.connect(user).reclaimFee(1)).to.be.revertedWith("request not pending");

    // resyncNonce only affects caller's own derived address
    const userDerived = await soda.deriveAddress(user.address, pathHex);
    const otherDerived = await soda.deriveAddress(other.address, pathHex);
    await soda.connect(other).resyncNonce(pathHex, DEST_CHAIN, 99);
    expect(await soda.nonces(otherDerived, DEST_CHAIN)).to.equal(99n);
    expect(await soda.nonces(userDerived, DEST_CHAIN)).to.equal(2n);
  });

  it("rolls the nonce back when reclaiming the latest expired request", async function () {
    const { soda, user, other } = await deploySoda();
    const pathHex = ethers.ZeroHash;

    await soda.connect(user).requestSignature(
      pathHex,
      {
        destChainId: DEST_CHAIN,
        to: other.address,
        value: ethers.parseEther("0.001"),
        data: "0x",
        gasLimit: 21000n,
        maxFeePerGas: ethers.parseUnits("25", "gwei"),
        maxPriorityFeePerGas: ethers.parseUnits("1", "gwei"),
      },
      60,
      { value: FEE }
    );

    const derived = await soda.deriveAddress(user.address, pathHex);
    expect(await soda.nonces(derived, DEST_CHAIN)).to.equal(1n);

    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);
    await soda.connect(user).reclaimFee(1);

    expect(await soda.nonces(derived, DEST_CHAIN)).to.equal(0n);
  });
});
