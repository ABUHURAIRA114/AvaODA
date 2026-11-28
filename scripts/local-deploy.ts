/**
 * local-deploy.ts
 * Generates a local group key, deploys SodaSigner to the local host chain (31337:8545),
 * configures chains, funds operational wallets, and writes shared/deployments/local.json.
 * Uses Hardhat's default funded accounts (#0=deployer, #1=signerGas, #2=sponsor).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Contract,
  ContractFactory,
  JsonRpcProvider,
  SigningKey,
  Wallet,
  formatEther,
  parseEther,
  randomBytes,
  toBeHex,
} from "ethers";
import { N } from "../sdk/src/derive.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function generateValidKey(): string {
  while (true) {
    const val = BigInt("0x" + Buffer.from(randomBytes(32)).toString("hex"));
    if (val > 0n && val < N) return toBeHex(val, 32);
  }
}

async function main() {
  const hostRpc = "http://127.0.0.1:8545";
  const provider = new JsonRpcProvider(hostRpc);

  // Wait for node
  for (let i = 0; i < 20; i++) {
    try {
      await provider.getBlockNumber();
      break;
    } catch {
      if (i === 19) throw new Error("Host node not reachable at " + hostRpc);
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  const network = await provider.getNetwork();
  console.log(`Connected to host chain ${network.chainId}`);

  // Hardhat default accounts (from well-known mnemonic)
  const HH_KEYS = [
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
    "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  ];
  const deployer = new Wallet(HH_KEYS[0], provider);
  const signerGasWallet = new Wallet(HH_KEYS[1], provider);
  const sponsorWallet = new Wallet(HH_KEYS[2], provider);
  const demoUser = new Wallet(HH_KEYS[3], provider);

  // Generate group key
  const groupSk = generateValidKey();
  const sk = new SigningKey(groupSk);
  const compressed = sk.compressedPublicKey;
  const parity = compressed.startsWith("0x02") ? 0 : 1;
  const px = "0x" + compressed.slice(4);

  console.log(`Group PX:     ${px}`);
  console.log(`Group Parity: ${parity}`);
  console.log(`Deployer:     ${deployer.address}`);
  console.log(`Signer Gas:   ${signerGasWallet.address}`);
  console.log(`Sponsor:      ${sponsorWallet.address}`);
  console.log(`Demo User:    ${demoUser.address}`);

  // Load compiled artifacts
  const artifactsDir = path.join(rootDir, "contracts", "artifacts", "contracts");
  const sodaArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "SodaSigner.sol", "SodaSigner.json"), "utf8")
  );
  const vaultArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "VaultDemo.sol", "VaultDemo.json"), "utf8")
  );

  // Deploy SodaSigner
  const initialFee = parseEther("0.001");
  const SodaFactory = new ContractFactory(sodaArtifact.abi, sodaArtifact.bytecode, deployer);
  const soda = await SodaFactory.deploy(px, parity, initialFee);
  const deployTx = soda.deploymentTransaction()!;
  const deployReceipt = await deployTx.wait();
  await soda.waitForDeployment();
  const sodaAddress = await soda.getAddress();
  console.log(`SodaSigner deployed: ${sodaAddress} (block ${deployReceipt!.blockNumber})`);

  // Configure chains: local host (31337), Fuji (43113), Base Sepolia (84532), local dest (31338)
  const sodaContract = new Contract(sodaAddress, sodaArtifact.abi, deployer);
  const maxGasLimit = 500000n;
  const maxFeePerGasCap = parseEther("0").valueOf() + 500000000000n; // 500 gwei
  let nextNonce = deployTx.nonce + 1;
  for (const chainId of [43113, 84532, 31338, 31337]) {
    await (
      await sodaContract.setChain(
        chainId,
        true,
        maxGasLimit,
        maxFeePerGasCap,
        { nonce: nextNonce++ }
      )
    ).wait();
    console.log(`  Chain ${chainId} allowed`);
  }

  // Write deployment info
  const deploymentsDir = path.join(rootDir, "shared", "deployments");
  const abiDir = path.join(rootDir, "shared", "abi");
  const bytecodeDir = path.join(rootDir, "shared", "bytecode");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  fs.mkdirSync(abiDir, { recursive: true });
  fs.mkdirSync(bytecodeDir, { recursive: true });

  const deploymentData = {
    network: "local",
    chainId: Number(network.chainId),
    sodaSigner: sodaAddress,
    groupPx: px,
    groupParity: parity,
    feeWei: initialFee.toString(),
    deployer: deployer.address,
    deployTxHash: deployReceipt!.hash,
    deployBlock: deployReceipt!.blockNumber,
    allowedChains: [43113, 84532, 31338, 31337],
    deployedAt: new Date().toISOString(),
  };

  fs.writeFileSync(
    path.join(deploymentsDir, "local.json"),
    JSON.stringify(deploymentData, null, 2) + "\n"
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

  // Write local .env
  const envContent = [
    "# Generated for local development by local-deploy.ts",
    `GROUP_SK=${groupSk}`,
    `GROUP_PX=${px}`,
    `GROUP_PARITY=${parity}`,
    `DEPLOYER_KEY=${HH_KEYS[0]}`,
    `SIGNER_GAS_KEY=${HH_KEYS[1]}`,
    `SPONSOR_KEY=${HH_KEYS[2]}`,
    `SODA_ADDRESS=${sodaAddress}`,
    `HOST_RPC_URL=${hostRpc}`,
    "NETWORK_MODE=local",
    "MAX_VALUE_PER_REQUEST=0.05",
    "POLL_MS=1000",
    "DEMO_MAX_TOPUP=1",
    "DAILY_TOPUP_CAP=10",
    `TOPUP_OWNERS=${deployer.address}`,
    "PORT=8787",
    "LOCAL_DEST_RPC_URL=http://127.0.0.1:8546",
    "VITE_RELAYER_URL=http://127.0.0.1:8787",
    `VITE_HOST_RPC_URL=${hostRpc}`,
    "VITE_DEPLOYMENT_NETWORK=local",
    `VITE_SODA_ADDRESS=${sodaAddress}`,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(rootDir, ".env"), envContent);

  console.log("\nLocal deployment complete. Wrote shared/deployments/local.json and .env");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
