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

  const groupPx = process.env.GROUP_PX;
  const groupParityRaw = process.env.GROUP_PARITY;

  if (!groupPx || groupParityRaw === undefined) {
    throw new Error(
      "GROUP_PX and GROUP_PARITY must be set in environment (run `npm run keygen` first)."
    );
  }
  const groupParity = Number(groupParityRaw);
  const initialFee = ethers.parseEther(process.env.INITIAL_FEE || "0.001");

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Deploying SodaSigner to network=${network.name} (chainId=${chainId})`);
  console.log(`Deployer: ${deployer.address} | Balance: ${ethers.formatEther(balance)} AVAX`);

  if (chainId === 43113 && balance < ethers.parseEther("0.1")) {
    throw new Error(
      `Fuji deployer balance is ${ethers.formatEther(balance)} AVAX; at least 0.1 AVAX is required before deployment.`
    );
  }

  const minRecommended = ethers.parseEther("0.05");
  if (balance < minRecommended) {
    console.warn(
      `WARNING: Deployer balance (${ethers.formatEther(balance)} AVAX) is below recommended 0.05 AVAX!`
    );
  }
  if (balance === 0n) {
    throw new Error("Deployer balance is 0; cannot send deployment transactions.");
  }

  let totalGasUsed = 0n;
  let totalGasCost = 0n;

  const trackReceipt = async (txPromise: Promise<any>, label: string) => {
    const tx = await txPromise;
    const receipt = await tx.wait();
    const gasUsed: bigint = receipt.gasUsed;
    const gasPrice: bigint = receipt.gasPrice ?? tx.gasPrice ?? 0n;
    const cost = gasUsed * gasPrice;
    totalGasUsed += gasUsed;
    totalGasCost += cost;
    console.log(`  ${label}: tx=${receipt.hash} gas=${gasUsed.toString()}`);
    return receipt;
  };

  const SodaSignerFactory = await ethers.getContractFactory("SodaSigner");
  const soda = await SodaSignerFactory.deploy(groupPx, groupParity, initialFee);
  const deployTx = soda.deploymentTransaction();
  if (!deployTx) throw new Error("Missing deployment transaction");
  const deployReceipt = await trackReceipt(Promise.resolve(deployTx), "Deploy SodaSigner");
  await soda.waitForDeployment();
  const sodaAddress = await soda.getAddress();

  const maxGasLimit = 500000n;
  const maxFeePerGasCap = ethers.parseUnits("500", "gwei");
  const allowedChains = chainId === 31337
    ? [43113, 84532, 31338]
    : [43113, 84532];

  for (const cid of allowedChains) {
    const balNow = await ethers.provider.getBalance(deployer.address);
    if (balNow < ethers.parseEther("0.005")) {
      console.warn(`WARNING: Low balance before setChain(${cid}): ${ethers.formatEther(balNow)} AVAX`);
    }
    await trackReceipt(
      soda.setChain(cid, true, maxGasLimit, maxFeePerGasCap),
      `setChain(${cid})`
    );
  }

  if (chainId === 43113) {
    const deployedGroupPx = await soda.groupPx();
    const deployedGroupParity = await soda.groupParity();
    const fujiConfig = await soda.chains(43113);
    if (
      deployedGroupPx !== BigInt(groupPx) ||
      deployedGroupParity !== BigInt(groupParity) ||
      !fujiConfig.allowed
    ) {
      throw new Error("Fuji deployment verification failed (group key or chain configuration mismatch).");
    }
  }

  // Export deployment metadata
  const rootDir = path.resolve(__dirname, "../..");
  const deploymentsDir = path.join(rootDir, "shared", "deployments");
  const abiDir = path.join(rootDir, "shared", "abi");
  const bytecodeDir = path.join(rootDir, "shared", "bytecode");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  fs.mkdirSync(abiDir, { recursive: true });
  fs.mkdirSync(bytecodeDir, { recursive: true });

  const deploymentData = {
    network: deployName,
    chainId,
    sodaSigner: sodaAddress,
    groupPx,
    groupParity,
    feeWei: initialFee.toString(),
    deployer: deployer.address,
    deployTxHash: deployReceipt.hash,
    deployBlock: deployReceipt.blockNumber,
    allowedChains,
    deployedAt: new Date().toISOString(),
  };

  const deployFile = path.join(deploymentsDir, `${deployName}.json`);
  fs.writeFileSync(deployFile, JSON.stringify(deploymentData, null, 2) + "\n");

  if (chainId === 43113) {
    const envFile = path.resolve(rootDir, ".env.fuji");
    const existingEnv = fs.readFileSync(envFile, "utf8");
    const envValues: Record<string, string> = {
      SODA_ADDRESS: sodaAddress,
      VITE_SODA_ADDRESS: sodaAddress,
      TOPUP_OWNERS: deployer.address,
    };
    const updatedEnv = existingEnv
      .split(/\r?\n/)
      .filter((line) => !Object.prototype.hasOwnProperty.call(envValues, line.split("=", 1)[0]))
      .concat(Object.entries(envValues).map(([key, value]) => `${key}=${value}`))
      .join("\n");
    fs.writeFileSync(envFile, `${updatedEnv.replace(/\n*$/, "")}\n`);
  }

  // Copy ABIs and VaultDemo bytecode for SDK / frontend / scripts
  const artifactsDir = path.resolve(__dirname, "../artifacts/contracts");
  const sodaArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "SodaSigner.sol/SodaSigner.json"), "utf8")
  );
  const vaultArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "VaultDemo.sol/VaultDemo.json"), "utf8")
  );

  fs.writeFileSync(
    path.join(abiDir, "SodaSigner.json"),
    JSON.stringify(sodaArtifact.abi, null, 2) + "\n"
  );
  fs.writeFileSync(
    path.join(abiDir, "VaultDemo.json"),
    JSON.stringify(vaultArtifact.abi, null, 2) + "\n"
  );
  fs.writeFileSync(
    path.join(bytecodeDir, "VaultDemo.json"),
    JSON.stringify({ bytecode: vaultArtifact.bytecode }, null, 2) + "\n"
  );

  console.log("\n=== Deployment Summary ===");
  console.log(`SodaSigner:   ${sodaAddress}`);
  console.log(`Deployment:   ${deployFile}`);
  console.log(`Total gas:    ${totalGasUsed.toString()}`);
  console.log(`Total cost:   ${ethers.formatEther(totalGasCost)} AVAX`);
  if (chainId === 43113) {
    console.log(`Snowtrace:    https://testnet.snowtrace.io/address/${sodaAddress}`);
    console.log(`Deploy Tx:    https://testnet.snowtrace.io/tx/${deployReceipt.hash}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
