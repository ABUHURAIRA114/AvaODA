/**
 * Runs a complete request through the signer and relayer services.
 * The services must be running and configured for the selected network.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  Contract,
  JsonRpcProvider,
  Transaction,
  Wallet,
  formatEther,
  parseEther,
} from "ethers";
import type { Log, LogDescription } from "ethers";
import {
  assembleSigned,
  buildTxParamsFromEvent,
  getChainById,
  getExplorerTxUrl,
  quoteGas,
} from "../sdk/src/index.js";
import { loadAbi, loadDeployment } from "../sdk/src/node.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const envFile =
  process.env.ENV_FILE ||
  (fs.existsSync(path.join(rootDir, ".env.local"))
    ? ".env.local"
    : fs.existsSync(path.join(rootDir, ".env"))
      ? ".env"
      : ".env.fuji");
dotenv.config({ path: path.join(rootDir, envFile) });

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const networkMode = process.env.NETWORK_MODE || "local";
  const deployerKey = process.env.DEPLOYER_KEY;
  if (!deployerKey) throw new Error("DEPLOYER_KEY must be set in the selected environment file.");

  const deployment = loadDeployment(networkMode);
  const sodaAbi = loadAbi("SodaSigner");
  const hostRpc = process.env.HOST_RPC_URL || "http://127.0.0.1:8545";
  const hostProvider = new JsonRpcProvider(hostRpc);
  const hostChainId = Number((await hostProvider.getNetwork()).chainId);
  const destChainId = networkMode === "fuji" ? 43113 : 31338;
  const destChain = getChainById(destChainId);
  const destRpc =
    destChainId === 31338
      ? process.env.LOCAL_DEST_RPC_URL || "http://127.0.0.1:8546"
      : process.env.FUJI_RPC_URL || destChain?.rpc || hostRpc;
  if (!destChain) throw new Error(`Destination chain ${destChainId} is not configured.`);

  const deployer = new Wallet(deployerKey, hostProvider);
  const destProvider = new JsonRpcProvider(destRpc);
  const soda = new Contract(deployment.sodaSigner, sodaAbi, deployer);
  const relayerUrl = (process.env.VITE_RELAYER_URL || `http://127.0.0.1:${process.env.PORT || "8787"}`)
    .replace(/\/$/, "");
  const healthResponse = await fetch(`${relayerUrl}/health`);
  if (!healthResponse.ok) {
    throw new Error(`Relayer health check failed with HTTP ${healthResponse.status}.`);
  }
  const health = await healthResponse.json() as { ok?: boolean; hostChainId?: number };
  if (!health.ok || health.hostChainId !== hostChainId) {
    throw new Error(`Relayer is not healthy for host chain ${hostChainId}.`);
  }

  const pathHex = `0x${"00".repeat(32)}`;
  const recipient = Wallet.createRandom().address;
  const derivedAddr: string = await soda.deriveAddress(deployer.address, pathHex);
  const gas = await quoteGas(destProvider);
  const transferValue = parseEther("0.001");
  const fee: bigint = await soda.fee();

  console.log("=== AvaTransfer Demo Simulation ===");
  console.log(`Network:    ${networkMode} (host ${hostChainId}, dest ${destChainId})`);
  console.log(`Owner:      ${deployer.address}`);
  console.log(`Derived:    ${derivedAddr}`);

  const requestTx = await soda.requestSignature(
    pathHex,
    {
      destChainId,
      to: recipient,
      value: transferValue,
      data: "0x",
      gasLimit: 21000,
      maxFeePerGas: gas.maxFeePerGas,
      maxPriorityFeePerGas: gas.maxPriorityFeePerGas,
    },
    900,
    { value: fee }
  );
  const receipt = await requestTx.wait();
  if (!receipt) throw new Error("Request transaction was not mined.");
  const requestEvent = receipt.logs
    .map((log: Log) => {
      try {
        return soda.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event: LogDescription | null) => event?.name === "SigRequested");
  if (!requestEvent) throw new Error("SigRequested event was not emitted.");

  const requestId = requestEvent.args.id.toString();
  console.log(`Requested:  #${requestId} (${getExplorerTxUrl(hostChainId, receipt.hash) || receipt.hash})`);

  const deadline = Date.now() + 180_000;
  let signatureVerified = false;
  let broadcastSeen = false;
  let lastStatus = "requested";
  let confirmedData: any = null;

  while (Date.now() < deadline) {
    const response = await fetch(`${relayerUrl}/requests/${requestId}`);
    const data = await response.json() as any;
    if (!response.ok) {
      throw new Error(data.error || `Request status returned HTTP ${response.status}.`);
    }

    lastStatus = data.status;
    if (["error", "expired", "nonce_mismatch", "topup_capped", "reclaimed"].includes(data.status)) {
      throw new Error(`Request #${requestId} reached ${data.status}: ${data.error || "no additional detail"}`);
    }

    if (data.signature && !signatureVerified) {
      const txParams = buildTxParamsFromEvent({
        destChainId: data.destChainId,
        nonce: data.nonce,
        to: data.to,
        value: BigInt(data.value),
        data: data.data,
        gasLimit: BigInt(data.gasLimit),
        maxFeePerGas: BigInt(data.maxFeePerGas),
        maxPriorityFeePerGas: BigInt(data.maxPriorityFeePerGas),
        txHash: data.txHash,
      });
      const signedRaw = assembleSigned(
        txParams,
        data.signature.yParity,
        data.signature.r,
        data.signature.s
      );
      const parsedTx = Transaction.from(signedRaw);
      if (
        parsedTx.from?.toLowerCase() !== derivedAddr.toLowerCase() ||
        parsedTx.unsignedHash.toLowerCase() !== String(data.txHash).toLowerCase()
      ) {
        throw new Error("Signed transaction verification failed: sender or unsigned hash mismatch.");
      }
      signatureVerified = true;
      console.log("Signed & verified: recovered sender matches the derived address.");
    }

    if (data.destTxHash && !broadcastSeen) {
      broadcastSeen = true;
      console.log(`Broadcast:   ${getExplorerTxUrl(destChainId, data.destTxHash) || data.destTxHash}`);
    }

    if (data.status === "confirmed") {
      confirmedData = data;
      break;
    }
    await delay(1000);
  }

  if (!confirmedData) {
    throw new Error(`Timed out waiting for confirmation; last request status was "${lastStatus}".`);
  }
  if (!signatureVerified || !broadcastSeen || !confirmedData.destTxHash) {
    throw new Error("Request confirmed without observing every expected lifecycle stage.");
  }

  const [destinationTx, destinationReceipt] = await Promise.all([
    destProvider.getTransaction(confirmedData.destTxHash),
    destProvider.getTransactionReceipt(confirmedData.destTxHash),
  ]);
  if (!destinationTx || !destinationReceipt) {
    throw new Error("Confirmed destination transaction could not be loaded.");
  }
  if (destinationTx.from?.toLowerCase() !== derivedAddr.toLowerCase()) {
    throw new Error(`Destination transaction sender ${destinationTx.from} does not match ${derivedAddr}.`);
  }

  console.log("Confirmed:  destination transaction mined.");
  console.log(`Tx from:    ${destinationTx.from} (matches derived address)`);
  console.log(`Value:      ${formatEther(destinationTx.value)} AVAX`);
  console.log("=== Demo Complete ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
