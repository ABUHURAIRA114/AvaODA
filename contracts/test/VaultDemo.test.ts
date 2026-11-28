import { expect } from "chai";
import { ethers } from "hardhat";
import { SigningKey, randomBytes, toBeHex } from "ethers";
import { N } from "../../sdk/src/derive";

describe("VaultDemo", function () {
  const FEE = ethers.parseEther("0.001");
  const DEST_CHAIN = 43113n;
  const MAX_PER_REQUEST = ethers.parseEther("0.005");
  const COOLDOWN = 60n;

  function makeGroupPub() {
    while (true) {
      const val = BigInt("0x" + Buffer.from(randomBytes(32)).toString("hex"));
      if (val > 0n && val < N) {
        const sk = new SigningKey(toBeHex(val, 32));
        const comp = sk.compressedPublicKey;
        return {
          px: "0x" + comp.slice(4),
          parity: comp.startsWith("0x02") ? 0 : 1,
        };
      }
    }
  }

  it("enforces immutable recipient, per-request cap, cooldown, and owner-only rules", async function () {
    const [deployer, vaultOwner, allowedRecipient, attacker] = await ethers.getSigners();
    const { px, parity } = makeGroupPub();

    const Soda = await ethers.getContractFactory("SodaSigner");
    const soda = await Soda.deploy(px, parity, FEE);
    await soda.waitForDeployment();
    await soda.setChain(DEST_CHAIN, true, 500000n, ethers.parseUnits("500", "gwei"));

    const Vault = await ethers.getContractFactory("VaultDemo");
    const vault = await Vault.deploy(
      await soda.getAddress(),
      vaultOwner.address,
      allowedRecipient.address,
      MAX_PER_REQUEST,
      COOLDOWN
    );
    await vault.waitForDeployment();

    // Fund vault with AVAX for request fees
    await deployer.sendTransaction({
      to: await vault.getAddress(),
      value: ethers.parseEther("0.01"),
    });

    // Vault derived address differs from owner's own derived address
    const vaultDerived = await vault.vaultAddress(ethers.ZeroHash);
    const ownerDerived = await soda.deriveAddress(vaultOwner.address, ethers.ZeroHash);
    expect(vaultDerived).to.not.equal(ownerDerived);

    const gasLimit = 21000n;
    const maxFee = ethers.parseUnits("25", "gwei");
    const maxPrio = ethers.parseUnits("1", "gwei");

    // Non-owner cannot call pay
    await expect(
      vault.connect(attacker).pay(allowedRecipient.address, ethers.parseEther("0.001"), DEST_CHAIN, gasLimit, maxFee, maxPrio)
    ).to.be.reverted;

    // Wrong recipient reverts with "recipient not allowed"
    const nextIdBeforeRejectedPay = await soda.nextId();
    await expect(
      vault.connect(vaultOwner).pay(attacker.address, ethers.parseEther("0.001"), DEST_CHAIN, gasLimit, maxFee, maxPrio)
    ).to.be.revertedWith("recipient not allowed");
    expect(await soda.nextId()).to.equal(nextIdBeforeRejectedPay);

    // Over cap reverts with "over per-request cap"
    await expect(
      vault.connect(vaultOwner).pay(allowedRecipient.address, MAX_PER_REQUEST + 1n, DEST_CHAIN, gasLimit, maxFee, maxPrio)
    ).to.be.revertedWith("over per-request cap");

    // Valid pay succeeds and emits VaultPayRequested
    await expect(
      vault.connect(vaultOwner).pay(allowedRecipient.address, ethers.parseEther("0.002"), DEST_CHAIN, gasLimit, maxFee, maxPrio)
    )
      .to.emit(vault, "VaultPayRequested")
      .withArgs(1n, allowedRecipient.address, ethers.parseEther("0.002"));

    // Cooldown reverts immediately after
    await expect(
      vault.connect(vaultOwner).pay(allowedRecipient.address, ethers.parseEther("0.001"), DEST_CHAIN, gasLimit, maxFee, maxPrio)
    ).to.be.revertedWith("cooldown active");

    // After cooldown passes, another pay works
    await ethers.provider.send("evm_increaseTime", [Number(COOLDOWN) + 1]);
    await ethers.provider.send("evm_mine", []);
    await expect(
      vault.connect(vaultOwner).pay(allowedRecipient.address, ethers.parseEther("0.001"), DEST_CHAIN, gasLimit, maxFee, maxPrio)
    )
      .to.emit(vault, "VaultPayRequested")
      .withArgs(2n, allowedRecipient.address, ethers.parseEther("0.001"));
  });

  it("allows only the vault owner to reclaim an expired request through the vault", async function () {
    const [deployer, vaultOwner, allowedRecipient, attacker] = await ethers.getSigners();
    const { px, parity } = makeGroupPub();

    const Soda = await ethers.getContractFactory("SodaSigner");
    const soda = await Soda.deploy(px, parity, FEE);
    await soda.waitForDeployment();
    await soda.setChain(DEST_CHAIN, true, 500000n, ethers.parseUnits("500", "gwei"));

    const Vault = await ethers.getContractFactory("VaultDemo");
    const vault = await Vault.deploy(
      await soda.getAddress(),
      vaultOwner.address,
      allowedRecipient.address,
      MAX_PER_REQUEST,
      COOLDOWN
    );
    await vault.waitForDeployment();
    await deployer.sendTransaction({
      to: await vault.getAddress(),
      value: ethers.parseEther("0.01"),
    });

    await vault.connect(vaultOwner).getFunction("pay")(
      allowedRecipient.address,
      ethers.parseEther("0.001"),
      DEST_CHAIN,
      21000n,
      ethers.parseUnits("25", "gwei"),
      ethers.parseUnits("1", "gwei")
    );

    await expect(vault.connect(attacker).getFunction("reclaim")(1n)).to.be.reverted;
    await ethers.provider.send("evm_increaseTime", [901]);
    await ethers.provider.send("evm_mine", []);

    await expect(vault.connect(vaultOwner).getFunction("reclaim")(1n))
      .to.emit(soda, "FeeReclaimed")
      .withArgs(1n, await vault.getAddress(), FEE);
    expect((await soda.getRequest(1n)).status).to.equal(3);
    expect(await soda.lockedFees()).to.equal(0n);
  });
});
