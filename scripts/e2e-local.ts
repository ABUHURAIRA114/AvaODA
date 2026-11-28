/**
 * e2e-local.ts
 * Automated end-to-end test of the full AvaTransfer pipeline on two local Hardhat nodes.
 *
 * Prerequisites: local nodes running (host :8545, dest :8546), SodaSigner deployed,
 *                .env written by local-deploy.ts.
 *
 * Tests:
 * 1. EOA transfer: request -> signer signs -> finalize -> relayer broadcasts -> dest balance changed
 * 2. VaultDemo: deploy vault, pay allowed recipient, refused pay to wrong recipient
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  Contract,
  ContractFactory,
  JsonRpcProvider,
  NonceManager,
  SigningKey,
  Transaction,
  Wallet,
  formatEther,
  parseEther,
  toBeHex,
} from "ethers";
import {
  N,
  assembleSigned,
  buildUnsignedTx,
  deriveAddress,
  derivedPrivateKey,
  tweak,
} from "../sdk/src/index.js";
import { loadAbi, loadDeployment, loadVaultBytecode } from "../sdk/src/node.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(rootDir, ".env") });

const PASS = "\x1b[32mPASS\x1b[0m";
const FAIL = "\x1b[31mFAIL\x1b[0m";
let failures = 0;

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`  ${FAIL}: ${msg}`);
    failures++;
  } else {
    console.log(`  ${PASS}: ${msg}`);
  }
}

async function main() {
  console.log("=== AvaTransfer E2E Local Test ===\n");

  const groupSk = process.env.GROUP_SK!;
  const signerGasKey = process.env.SIGNER_GAS_KEY!;
  const sponsorKey = process.env.SPONSOR_KEY!;
  const deployerKey = process.env.DEPLOYER_KEY!;

  if (!groupSk || !signerGasKey || !sponsorKey || !deployerKey) {
    throw new Error("Missing environment variables. Run local-deploy.ts first.");
  }

  const hostProvider = new JsonRpcProvider("http://127.0.0.1:8545");
  const destProvider = new JsonRpcProvider("http://127.0.0.1:8546");
  const deployment = loadDeployment("local");
  const sodaAbi = loadAbi("SodaSigner");
  const vaultAbi = loadAbi("VaultDemo");
  const vaultBytecode = loadVaultBytecode();

  const deployer = new Wallet(deployerKey, hostProvider);
  const deployerSigner = new NonceManager(deployer);
  const signerGas = new Wallet(signerGasKey, hostProvider);
  const sponsor = new Wallet(sponsorKey, destProvider);

  const soda = new Contract(deployment.sodaSigner, sodaAbi as any, deployerSigner);
  const hostChainId = Number((await hostProvider.getNetwork()).chainId);
  const destChainId = 31338;

  // ----- Test 1: EOA transfer via derived address -----
  console.log("--- Test 1: EOA Transfer via Derived Address ---");

  const pathHex = "0x" + "00".repeat(32);
  const recipient = Wallet.createRandom().address;

  // Derive address
  const t = tweak(hostChainId, deployment.sodaSigner, deployer.address, pathHex);
  const derivedAddr = deriveAddress(groupSk, t);
  const onChainDerived = await soda.deriveAddress(deployer.address, pathHex);
  assert(
    derivedAddr.toLowerCase() === onChainDerived.toLowerCase(),
    `Derived address matches on-chain: ${derivedAddr}`
  );

  // Fund derived address on destination
  const fundAmount = parseEther("0.05");
  const fundTx = await sponsor.sendTransaction({ to: derivedAddr, value: fundAmount });
  await fundTx.wait();
  console.log(`  Funded derived ${derivedAddr} with ${formatEther(fundAmount)} on dest`);

  // Request signature
  const transferValue = parseEther("0.002");
  const gasLimit = 21000n;
  const maxFeePerGas = parseEther("0").valueOf() + 25000000000n;
  const maxPriorityFeePerGas = parseEther("0").valueOf() + 1000000000n;

  const requestTx = await soda.requestSignature(
    pathHex,
    {
      destChainId,
      to: recipient,
      value: transferValue,
      data: "0x",
      gasLimit,
      maxFeePerGas,
      maxPriorityFeePerGas,
    },
    300,
    { value: parseEther("0.001") }
  );
  const requestReceipt = await requestTx.wait();
  const reqEvent = requestReceipt!.logs
    .map((l: any) => { try { return soda.interface.parseLog(l); } catch { return null; } })
    .find((p: any) => p?.name === "SigRequested");

  const requestId = reqEvent!.args.id;
  const storedTxHash = reqEvent!.args.txHash;
  console.log(`  Request #${requestId} created, txHash: ${storedTxHash}`);

  // Verify unsigned tx hash matches SDK rebuild
  const { hash: rebuiltHash } = buildUnsignedTx({
    chainId: destChainId,
    nonce: Number(reqEvent!.args.nonce),
    maxPriorityFeePerGas,
    maxFeePerGas,
    gasLimit,
    to: recipient,
    value: transferValue,
    data: "0x",
  });
  assert(rebuiltHash === storedTxHash, "SDK-rebuilt txHash matches on-chain stored hash");

  // Sign with derived private key
  const dsk = derivedPrivateKey(groupSk, t);
  const sig = new SigningKey(dsk).sign(storedTxHash);

  // Finalize on host
  const finalizeTx = await new Contract(deployment.sodaSigner, sodaAbi as any, signerGas)
    .finalizeSignature(requestId, sig.v, sig.r, sig.s);
  const finalizeReceipt = await finalizeTx.wait();
  console.log(`  Finalized in tx: ${finalizeReceipt!.hash}`);

  const req = await soda.getRequest(requestId);
  assert(Number(req.status) === 2, "Request status is Completed (2)");

  // Assemble signed tx and broadcast on destination
  const signedRaw = assembleSigned(
    {
      chainId: destChainId,
      nonce: Number(reqEvent!.args.nonce),
      maxPriorityFeePerGas,
      maxFeePerGas,
      gasLimit,
      to: recipient,
      value: transferValue,
      data: "0x",
    },
    sig.yParity,
    sig.r,
    sig.s
  );

  const parsedTx = Transaction.from(signedRaw);
  assert(
    parsedTx.from!.toLowerCase() === derivedAddr.toLowerCase(),
    `Signed tx from == derived: ${parsedTx.from}`
  );

  const balBefore = await destProvider.getBalance(recipient);
  const sent = await destProvider.broadcastTransaction(signedRaw);
  const sentReceipt = await sent.wait();
  if (!sentReceipt || sentReceipt.status !== 1) {
    throw new Error("Destination transfer transaction failed.");
  }
  const balAfter = await destProvider.getBalance(recipient, sentReceipt.blockNumber);
  assert(
    balAfter - balBefore === transferValue,
    `Recipient balance increased by ${formatEther(transferValue)}`
  );
  console.log(`  Dest tx confirmed: ${sent.hash}`);

  // ----- Test 2: VaultDemo -----
  console.log("\n--- Test 2: VaultDemo ---");
  const allowedRecipient = Wallet.createRandom().address;
  const attackerRecipient = Wallet.createRandom().address;

  const VaultFactory = new ContractFactory(vaultAbi as any, vaultBytecode, deployerSigner);
  const vault = await VaultFactory.deploy(
    deployment.sodaSigner,
    deployer.address,
    allowedRecipient,
    parseEther("0.005"),
    30 // cooldown seconds
  );
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  console.log(`  VaultDemo deployed at: ${vaultAddr}`);

  // Fund vault for fees
  await (await deployerSigner.sendTransaction({ to: vaultAddr, value: parseEther("0.01") })).wait();

  const vaultContract = new Contract(vaultAddr, vaultAbi as any, deployerSigner);

  // Vault derived address differs from deployer's derived address
  const vaultDerived = await vaultContract.vaultAddress(pathHex);
  assert(
    vaultDerived.toLowerCase() !== onChainDerived.toLowerCase(),
    `Vault derived (${vaultDerived}) != deployer derived (${onChainDerived})`
  );

  // 2a: Pay to allowed recipient succeeds
  const payTx = await vaultContract.pay(
    allowedRecipient,
    parseEther("0.001"),
    destChainId,
    gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas
  );
  const payReceipt = await payTx.wait();
  const vaultPayEvent = payReceipt!.logs
    .map((l: any) => { try { return vaultContract.interface.parseLog(l); } catch { return null; } })
    .find((p: any) => p?.name === "VaultPayRequested");
  assert(!!vaultPayEvent, "VaultPayRequested event emitted for allowed recipient");
  console.log(`  VaultPayRequested #${vaultPayEvent!.args.requestId} to ${allowedRecipient}`);

  // 2b: Pay to wrong recipient reverts with "recipient not allowed"
  let revertReason = "";
  try {
    await vaultContract.pay.staticCall(
      attackerRecipient,
      parseEther("0.001"),
      destChainId,
      gasLimit,
      maxFeePerGas,
      maxPriorityFeePerGas
    );
  } catch (err: any) {
    revertReason = err.reason || err.message || "";
  }
  assert(
    revertReason.includes("recipient not allowed"),
    `Wrong recipient reverts with "recipient not allowed" (got: "${revertReason}")`
  );

  // Summary
  console.log(`\n=== E2E Results: ${failures === 0 ? PASS : FAIL} (${failures} failures) ===`);
  process.exit(failures > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
