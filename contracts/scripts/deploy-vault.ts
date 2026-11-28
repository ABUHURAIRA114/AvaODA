import fs from "node:fs";
import path from "node:path";
import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  if (chainId !== 31337 && chainId !== 43113) {
    throw new Error(`Unsupported deployment chainId ${chainId}; expected local 31337 or Fuji 43113.`);
  }
  const deployName = chainId === 43113 ? "fuji" : "local";

  const rootDir = path.resolve(__dirname, "../..");
  const deployFile = path.join(rootDir, "shared", "deployments", `${deployName}.json`);

  let sodaAddress = process.env.SODA_ADDRESS;
  if (!sodaAddress && fs.existsSync(deployFile)) {
    const data = JSON.parse(fs.readFileSync(deployFile, "utf8"));
    sodaAddress = data.sodaSigner;
  }
  if (!sodaAddress) {
    throw new Error("SodaSigner address not found. Deploy SodaSigner first or set SODA_ADDRESS.");
  }

  const allowedRecipient = process.env.VAULT_RECIPIENT || deployer.address;
  const maxPerRequest = ethers.parseEther(process.env.VAULT_MAX_PER_REQUEST || "0.005");
  const cooldown = BigInt(process.env.VAULT_COOLDOWN || "30");
  const fundAmount = ethers.parseEther(process.env.VAULT_FUND_AVAX || "0.01");

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Deploying VaultDemo on chainId=${chainId} with SodaSigner=${sodaAddress}`);
  console.log(`Deployer: ${deployer.address} | Balance: ${ethers.formatEther(balance)} AVAX`);
  if (balance < fundAmount + ethers.parseEther("0.01")) {
    console.warn(`WARNING: Deployer balance may be too low to deploy + fund vault.`);
  }

  const VaultFactory = await ethers.getContractFactory("VaultDemo");
  const vault = await VaultFactory.deploy(
    sodaAddress,
    deployer.address,
    allowedRecipient,
    maxPerRequest,
    cooldown
  );
  const deployReceipt = await vault.deploymentTransaction()!.wait();
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();

  let totalGasUsed = deployReceipt!.gasUsed;
  let totalCost = deployReceipt!.gasUsed * (deployReceipt!.gasPrice ?? 0n);

  if (fundAmount > 0n) {
    const fundTx = await deployer.sendTransaction({ to: vaultAddr, value: fundAmount });
    const fundReceipt = await fundTx.wait();
    totalGasUsed += fundReceipt!.gasUsed;
    totalCost += fundReceipt!.gasUsed * (fundReceipt!.gasPrice ?? 0n);
    console.log(`Funded vault with ${ethers.formatEther(fundAmount)} AVAX (tx=${fundReceipt!.hash})`);
  }

  const derivedAddr = await vault.vaultAddress(ethers.ZeroHash);
  console.log(`VaultDemo deployed at: ${vaultAddr}`);
  console.log(`Vault derived address: ${derivedAddr}`);
  console.log(`Allowed recipient:     ${allowedRecipient}`);
  console.log(`Total gas: ${totalGasUsed.toString()} | Total cost: ${ethers.formatEther(totalCost)} AVAX`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
