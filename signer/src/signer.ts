import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  Contract,
  JsonRpcProvider,
  SigningKey,
  Wallet,
  formatEther,
  parseEther,
} from "ethers";
import {
  buildTxParamsFromEvent,
  deriveAddress,
  derivedPrivateKey,
  getChainById,
  getExplorerTxUrl,
  tweak,
} from "../../sdk/src/index.js";
import { loadAbi, loadDeployment } from "../../sdk/src/node.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");

dotenv.config({ path: path.join(rootDir, process.env.ENV_FILE || ".env") });

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  dim: "\x1b[2m",
};

interface SignerState {
  lastProcessedBlock: number;
  processedIds: Record<string, boolean>;
}

function loadState(stateFile: string, fallbackBlock: number): SignerState {
  if (fs.existsSync(stateFile)) {
    try {
      return JSON.parse(fs.readFileSync(stateFile, "utf8")) as SignerState;
    } catch {
      // ignore corrupted state and re-init
    }
  }
  return { lastProcessedBlock: fallbackBlock, processedIds: {} };
}

function saveState(stateFile: string, state: SignerState) {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");
}

async function withRetry<T>(fn: () => Promise<T>, label: string, retries = 3): Promise<T> {
  let delay = 1000;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`${C.yellow}[signer] Retry ${attempt}/${retries} (${label}): ${(err as Error).message}${C.reset}`);
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
  throw new Error("Unreachable");
}

async function main() {
  console.log(`${C.bold}${C.cyan}==================================================${C.reset}`);
  console.log(`${C.bold}${C.cyan}  AvaTransfer (AvaSODA) Signer Service${C.reset}`);
  console.log(`${C.yellow}  SINGLE-OPERATOR SIGNER (demo trust model)${C.reset}`);
  console.log(`${C.bold}${C.cyan}==================================================${C.reset}`);

  const groupSk = process.env.GROUP_SK;
  const signerGasKey = process.env.SIGNER_GAS_KEY;
  if (!groupSk || !signerGasKey) {
    throw new Error("GROUP_SK and SIGNER_GAS_KEY must be set in environment.");
  }

  const networkMode = process.env.NETWORK_MODE || "local";
  const hostRpcUrl = process.env.HOST_RPC_URL || "http://127.0.0.1:8545";
  const pollMs = Number(process.env.POLL_MS || "2000");
  const maxValueWei = parseEther(process.env.MAX_VALUE_PER_REQUEST || "0.05");

  const deployment = loadDeployment(networkMode);
  const sodaAddress = process.env.SODA_ADDRESS || deployment.sodaSigner;
  const sodaAbi = loadAbi("SodaSigner");

  const provider = new JsonRpcProvider(hostRpcUrl);
  const network = await provider.getNetwork();
  const hostChainId = Number(network.chainId);

  const gasWallet = new Wallet(signerGasKey, provider);
  const sodaRead = new Contract(sodaAddress, sodaAbi as any, provider);
  const sodaWrite = new Contract(sodaAddress, sodaAbi as any, gasWallet);

  const gasBal = await provider.getBalance(gasWallet.address);
  console.log(`Host Chain:   ${hostChainId} (${hostRpcUrl})`);
  console.log(`SodaSigner:   ${sodaAddress}`);
  console.log(`Signer Gas:   ${gasWallet.address} (balance: ${formatEther(gasBal)} AVAX)`);
  console.log(`Policy Max:   ${formatEther(maxValueWei)} native units/request`);
  if (gasBal < parseEther("0.01")) {
    console.warn(`${C.yellow}WARNING: SIGNER_GAS_KEY balance is low (< 0.01 AVAX)!${C.reset}`);
  }

  const stateFile =
    process.env.SIGNER_STATE_FILE ||
    path.join(rootDir, "signer", `state.${networkMode}.json`);
  const startBlock = Math.max(0, (deployment.deployBlock || 1) - 1);
  const state = loadState(stateFile, startBlock);

  const inFlight = new Set<string>();
  const retryQueue = new Map<string, any>();

  async function processRequestEvent(ev: any) {
    const args = ev.args;
    const idStr = args.id.toString();
    if (state.processedIds[idStr] || inFlight.has(idStr)) return;
    inFlight.add(idStr);

    try {
      const owner: string = args.owner;
      const derivedOnEvent: string = args.derived;
      const reqPath: string = args.path;
      const destChainId = Number(args.destChainId);
      const destInfo = getChainById(destChainId);
      const destLabel = destInfo ? destInfo.key : String(destChainId);

      console.log(
        `${C.cyan}Request #${idStr} from ${owner.slice(0, 10)}... -> dest ${destLabel}${C.reset}`
      );

      // Read authoritative on-chain request state
      const onChainReq = await withRetry(
        () => sodaRead.getRequest(args.id),
        `getRequest(${idStr})`
      );
      const status = Number(onChainReq.status);
      if (status !== 1) {
        console.log(`${C.dim}  Skipping #${idStr}: status=${status} (not Pending)${C.reset}`);
        state.processedIds[idStr] = true;
        saveState(stateFile, state);
        return;
      }

      const latestBlock = await withRetry(() => provider.getBlock("latest"), "getBlock");
      const nowSec = latestBlock ? Number(latestBlock.timestamp) : Math.floor(Date.now() / 1000);
      if (nowSec > Number(onChainReq.expiry)) {
        console.warn(`${C.yellow}  Refusing #${idStr}: request already expired${C.reset}`);
        state.processedIds[idStr] = true;
        saveState(stateFile, state);
        return;
      }

      // Verify RLP unsigned tx hash matches stored txHash
      const txParams = buildTxParamsFromEvent({
        destChainId: args.destChainId,
        nonce: args.nonce,
        to: args.to,
        value: args.value,
        data: args.data,
        gasLimit: args.gasLimit,
        maxFeePerGas: args.maxFeePerGas,
        maxPriorityFeePerGas: args.maxPriorityFeePerGas,
        txHash: onChainReq.txHash,
      });

      // Re-derive key and verify derived address matches on-chain derived
      const t = tweak(hostChainId, sodaAddress, owner, reqPath);
      const computedDerived = deriveAddress(groupSk, t);
      if (computedDerived.toLowerCase() !== String(onChainReq.derived).toLowerCase()) {
        console.error(
          `${C.red}  POLICY REFUSAL #${idStr}: derived address mismatch! expected=${computedDerived} onChain=${onChainReq.derived}${C.reset}`
        );
        return;
      }
      if (derivedOnEvent.toLowerCase() !== String(onChainReq.derived).toLowerCase()) {
        console.error(`${C.red}  POLICY REFUSAL #${idStr}: event vs state derived mismatch${C.reset}`);
        return;
      }

      // Policy checks: destination chain allowed + value <= MAX_VALUE_PER_REQUEST
      const chainCfg = await withRetry(() => sodaRead.chains(destChainId), "chains");
      if (!chainCfg.allowed) {
        console.error(`${C.red}  POLICY REFUSAL #${idStr}: destination chain ${destChainId} not allowed${C.reset}`);
        return;
      }
      if (txParams.value > maxValueWei) {
        console.error(
          `${C.red}  POLICY REFUSAL #${idStr}: value ${formatEther(txParams.value)} exceeds max ${formatEther(maxValueWei)}${C.reset}`
        );
        return;
      }

      console.log(`${C.green}  Derivation + hash verified${C.reset}`);

      // Sign stored txHash with derived private key (canonical low-s via ethers SigningKey)
      const dsk = derivedPrivateKey(groupSk, t);
      const sig = new SigningKey(dsk).sign(onChainReq.txHash);
      console.log(`${C.green}  Signed${C.reset}`);

      // Check gas wallet balance before sending finalize tx
      const balNow = await provider.getBalance(gasWallet.address);
      if (balNow < parseEther("0.002")) {
        console.warn(
          `${C.yellow}  WARNING: SIGNER_GAS_KEY balance very low (${formatEther(balNow)} AVAX)${C.reset}`
        );
      }

      const tx = await withRetry(
        () => sodaWrite.finalizeSignature(args.id, sig.v, sig.r, sig.s),
        `finalizeSignature(${idStr})`
      );
      const receipt = await tx.wait(1);
      const explorerUrl = getExplorerTxUrl(hostChainId, receipt.hash);
      console.log(
        `${C.bold}${C.green}  Finalized tx: ${explorerUrl || receipt.hash}${C.reset}`
      );

      state.processedIds[idStr] = true;
      saveState(stateFile, state);
    } catch (err) {
      console.error(`${C.red}  Error processing request #${idStr}: ${(err as Error).message}${C.reset}`);
      retryQueue.set(idStr, ev);
    } finally {
      inFlight.delete(idStr);
    }
  }

  async function pollOnce() {
    const latest = await provider.getBlockNumber();
    let from = state.lastProcessedBlock + 1;
    if (from > latest) return;

    const filter = sodaRead.filters.SigRequested();
    while (from <= latest) {
      const to = Math.min(from + 1999, latest);
      const logs = await withRetry(
        () => sodaRead.queryFilter(filter, from, to),
        `queryFilter(${from}-${to})`
      );
      for (const ev of logs) {
        await processRequestEvent(ev);
      }
      state.lastProcessedBlock = to;
      saveState(stateFile, state);
      from = to + 1;
    }
  }

  console.log(`Polling SigRequested from block ${state.lastProcessedBlock + 1} every ${pollMs}ms...`);

  while (true) {
    try {
      await pollOnce();
      for (const [id, ev] of [...retryQueue]) {
        if (state.processedIds[id]) {
          retryQueue.delete(id);
          continue;
        }
        await processRequestEvent(ev);
        if (state.processedIds[id]) retryQueue.delete(id);
      }
    } catch (err) {
      console.error(`${C.red}[signer] Poll loop error: ${(err as Error).message}${C.reset}`);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
