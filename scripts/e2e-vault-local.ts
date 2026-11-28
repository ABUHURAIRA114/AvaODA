import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  Contract,
  ContractFactory,
  JsonRpcProvider,
  NonceManager,
  Wallet,
  ZeroHash,
  parseEther,
} from "ethers";
import { quoteGas } from "../sdk/src/index.js";
import { loadAbi, loadDeployment, loadVaultBytecode } from "../sdk/src/node.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(rootDir, ".env") });

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  const deployerKey = process.env.DEPLOYER_KEY;
  const sponsorKey = process.env.SPONSOR_KEY;
  if (!deployerKey || !sponsorKey) {
    throw new Error("DEPLOYER_KEY and SPONSOR_KEY must be configured by local:up.");
  }

  const hostProvider = new JsonRpcProvider("http://127.0.0.1:8545");
  const destProvider = new JsonRpcProvider("http://127.0.0.1:8546");
  const [hostNetwork, destNetwork] = await Promise.all([
    hostProvider.getNetwork(),
    destProvider.getNetwork(),
  ]);
  assert(Number(hostNetwork.chainId) === 31337, "Host RPC is not local chain 31337.");
  assert(Number(destNetwork.chainId) === 31338, "Destination RPC is not local chain 31338.");

  const relayerUrl = process.env.VITE_RELAYER_URL || "http://127.0.0.1:8787";
  const healthResponse = await fetch(`${relayerUrl}/health`);
  assert(healthResponse.ok, "Local relayer health endpoint is unavailable.");
  const health = await healthResponse.json() as { ok?: boolean; hostChainId?: number };
  assert(health.ok && health.hostChainId === 31337, "Relayer is not connected to local host chain 31337.");

  const deployment = loadDeployment("local");
  const sodaAbi = loadAbi("SodaSigner");
  const vaultAbi = loadAbi("VaultDemo");
  const soda = new Contract(deployment.sodaSigner, sodaAbi as any, hostProvider);
  const deployerWallet = new Wallet(deployerKey, hostProvider);
  const deployer = new NonceManager(deployerWallet);
  const sponsor = new Wallet(sponsorKey, destProvider);
  const recipient = Wallet.createRandom().address;
  const fee = BigInt(await soda.fee());

  const factory = new ContractFactory(vaultAbi as any, loadVaultBytecode(), deployer);
  console.log("Deploying local VaultDemo...");
  const vault = await factory.deploy(
    deployment.sodaSigner,
    deployerWallet.address,
    recipient,
    parseEther("0.005"),
    30
  );
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log(`Funding vault ${vaultAddress} and its derived address...`);
  await (await deployer.sendTransaction({ to: vaultAddress, value: fee * 2n })).wait();

  const derivedAddress = await vault.vaultAddress(ZeroHash);
  await (await sponsor.sendTransaction({
    to: derivedAddress,
    value: parseEther("0.01"),
  })).wait();

  const { maxFeePerGas, maxPriorityFeePerGas } = await quoteGas(destProvider);
  const amount = parseEther("0.001");
  const gasLimit = 21000n;
  const nextIdBeforeReject = BigInt(await soda.nextId());
  let rejectedBeforeSignature = false;
  try {
    await vault.pay.staticCall(
      Wallet.createRandom().address,
      amount,
      31338,
      gasLimit,
      maxFeePerGas,
      maxPriorityFeePerGas
    );
  } catch (error) {
    rejectedBeforeSignature = String(error).includes("recipient not allowed");
  }
  assert(rejectedBeforeSignature, "Wrong recipient was not rejected with 'recipient not allowed'.");
  assert(BigInt(await soda.nextId()) === nextIdBeforeReject, "Rejected recipient created a signature request.");

  console.log("Requesting allowed vault payment; waiting for signer and relayer...");
  const payTx = await vault.pay(
    recipient,
    amount,
    31338,
    gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas
  );
  const payReceipt = await payTx.wait();
  assert(payReceipt?.status === 1, "Vault pay request failed on the host chain.");
  const payEvent = payReceipt.logs
    .map((log: any) => {
      try { return vault.interface.parseLog(log); } catch { return null; }
    })
    .find((event: any) => event?.name === "VaultPayRequested");
  assert(payEvent, "VaultPayRequested event was not emitted.");
  const requestId = BigInt(payEvent.args.requestId).toString();
  const request = await soda.getRequest(requestId);
  assert(request.owner.toLowerCase() === vaultAddress.toLowerCase(), "Request owner is not the vault contract.");
  assert(request.derived.toLowerCase() === derivedAddress.toLowerCase(), "Request derived address is not the vault's.");

  let tracked: any;
  for (let attempt = 0; attempt < 90; attempt++) {
    const response = await fetch(`${relayerUrl}/requests/${requestId}`);
    if (response.ok) {
      tracked = await response.json();
      if (tracked.status === "confirmed") break;
      if (tracked.status === "error" || tracked.status === "nonce_mismatch" || tracked.status === "topup_capped") {
        throw new Error(`Local relayer marked vault request ${tracked.status}: ${tracked.error || "no details"}`);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert(tracked?.status === "confirmed", `Vault request ${requestId} did not confirm through signer and relayer.`);

  const [destinationTx, destinationReceipt, completedRequest] = await Promise.all([
    destProvider.getTransaction(tracked.destTxHash),
    destProvider.getTransactionReceipt(tracked.destTxHash),
    soda.getRequest(requestId),
  ]);
  assert(destinationTx, "Destination transaction was not found.");
  assert(destinationReceipt?.status === 1, "Destination transaction did not succeed.");
  assert(destinationTx.from.toLowerCase() === derivedAddress.toLowerCase(), "Destination sender is not the vault-derived address.");
  assert(destinationTx.to?.toLowerCase() === recipient.toLowerCase(), "Destination recipient differs from the allowed recipient.");
  assert(destinationTx.value === amount, "Destination amount differs from the requested amount.");
  assert(Number(completedRequest.status) === 2, "SodaSigner did not mark the vault request completed.");
  assert(
    await destProvider.getBalance(recipient, destinationReceipt.blockNumber) === amount,
    "Allowed recipient did not receive the requested amount."
  );

  console.log("PASS: wrong recipient rejected before request creation");
  console.log("PASS: vault request signed, verified, broadcast, and confirmed");
  console.log(`Vault: ${vaultAddress}`);
  console.log(`Derived sender: ${derivedAddress}`);
  console.log(`Allowed recipient: ${recipient}`);
  console.log(`Request: #${requestId}`);
  console.log(`Destination tx: ${tracked.destTxHash}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
