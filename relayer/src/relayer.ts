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
import {
  CHAINS,
  assembleSigned,
  buildTxParamsFromEvent,
  getExplorerTxUrl,
} from "../../sdk/src/index.js";
import { loadAbi, loadDeployment } from "../../sdk/src/node.js";
import { createApiServer } from "./api.js";
import { loadRelayerState, saveRelayerState, type TrackedRequest } from "./state.js";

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
};

async function withRetry<T>(fn: () => Promise<T>, label: string, retries = 3): Promise<T> {
  let delay = 1000;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`${C.yellow}[relayer] Retry ${attempt}/${retries} (${label}): ${(err as Error).message}${C.reset}`);
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
  throw new Error("Unreachable");
}

function getDestRpcUrl(chainId: number): string {
  if (chainId === 43113 && process.env.FUJI_RPC_URL) return process.env.FUJI_RPC_URL;
  if (chainId === 84532 && process.env.BASE_SEPOLIA_RPC_URL) return process.env.BASE_SEPOLIA_RPC_URL;
  if (chainId === 31338 && process.env.LOCAL_DEST_RPC_URL) return process.env.LOCAL_DEST_RPC_URL;
  const chain = CHAINS.find((c) => c.chainId === chainId);
  if (!chain) throw new Error(`Unknown destination chainId ${chainId}`);
  return chain.rpc;
}

async function main() {
  const sponsorKey = process.env.SPONSOR_KEY;
  if (!sponsorKey) {
    throw new Error("SPONSOR_KEY must be set in environment.");
  }

  const networkMode = process.env.NETWORK_MODE || "local";
  const hostRpcUrl = process.env.HOST_RPC_URL || "http://127.0.0.1:8545";
  const pollMs = Number(process.env.POLL_MS || "2000");
  const port = Number(process.env.PORT || "8787");
  const apiHost = process.env.API_HOST || "127.0.0.1";
  const demoMaxTopupWei = parseEther(process.env.DEMO_MAX_TOPUP || "0.01");
  const dailyTopupCapWei = parseEther(process.env.DAILY_TOPUP_CAP || "0.05");

  const deployment = loadDeployment(networkMode);
  const sodaAddress = process.env.SODA_ADDRESS || deployment.sodaSigner;
  const sodaAbi = loadAbi("SodaSigner");

  const hostProvider = new JsonRpcProvider(hostRpcUrl);
  const network = await hostProvider.getNetwork();
  const hostChainId = Number(network.chainId);
  const sodaRead = new Contract(sodaAddress, sodaAbi as any, hostProvider);

  const sponsorBaseWallet = new Wallet(sponsorKey);
  const destProviders = new Map<number, JsonRpcProvider>();
  const getDestProvider = (chainId: number): JsonRpcProvider => {
    let p = destProviders.get(chainId);
    if (!p) {
      p = new JsonRpcProvider(getDestRpcUrl(chainId));
      destProviders.set(chainId, p);
    }
    return p;
  };

  console.log(`${C.bold}${C.cyan}==================================================${C.reset}`);
  console.log(`${C.bold}${C.cyan}  AvaTransfer (AvaSODA) Relayer + API Service${C.reset}`);
  console.log(`${C.bold}${C.cyan}==================================================${C.reset}`);
  console.log(`Host Chain:   ${hostChainId} (${hostRpcUrl})`);
  console.log(`SodaSigner:   ${sodaAddress}`);
  console.log(`Sponsor:      ${sponsorBaseWallet.address}`);
  console.log(`Topup Limits: ${formatEther(demoMaxTopupWei)} max/tx | ${formatEther(dailyTopupCapWei)} daily/derived`);

  const stateFile =
    process.env.RELAYER_STATE_FILE ||
    path.join(rootDir, "relayer", `state.${networkMode}.json`);
  const startBlock = Math.max(0, (deployment.deployBlock || 1) - 1);
  const state = loadRelayerState(stateFile, startBlock);

  const app = createApiServer({
    hostProvider,
    hostChainId,
    sodaRead,
    deployment,
    sponsorAddress: sponsorBaseWallet.address,
    getState: () => state,
    fundLocalDerived:
      networkMode === "local" && hostChainId === 31337
        ? async (address) => {
            const sponsorWallet = sponsorBaseWallet.connect(getDestProvider(31338));
            const tx = await sponsorWallet.sendTransaction({
              to: address,
              value: parseEther("0.01"),
            });
            const receipt = await tx.wait(1);
            if (!receipt || receipt.status !== 1) {
              throw new Error("Local destination funding transaction failed.");
            }
            return tx.hash;
          }
        : undefined,
  });

  app.listen(port, apiHost, () => {
    console.log(`${C.green}API listening on http://${apiHost}:${port}${C.reset}`);
  });

  const inFlight = new Set<string>();

  async function recordRequestedEvent(ev: any) {
    const args = ev.args;
    const idStr = args.id.toString();
    if (state.requests[idStr]) return;

    const block = await withRetry(() => hostProvider.getBlock(ev.blockNumber), "getBlock");
    const ts = block ? Number(block.timestamp) * 1000 : Date.now();
    const onChainReq = await withRetry(() => sodaRead.getRequest(args.id), `getRequest(${idStr})`);

    state.requests[idStr] = {
      id: idStr,
      owner: args.owner,
      derived: args.derived,
      path: args.path,
      destChainId: Number(args.destChainId),
      nonce: Number(args.nonce),
      to: args.to,
      value: args.value.toString(),
      data: args.data,
      gasLimit: args.gasLimit.toString(),
      maxFeePerGas: args.maxFeePerGas.toString(),
      maxPriorityFeePerGas: args.maxPriorityFeePerGas.toString(),
      expiry: Number(args.expiry),
      txHash: args.txHash,
      fee: onChainReq.fee.toString(),
      requestTxHash: ev.transactionHash,
      status: "requested",
      timestamps: {
        requestedAt: ts,
      },
    };
    saveRelayerState(stateFile, state);
  }

  async function ensureRequestedLoaded(idBig: bigint): Promise<TrackedRequest | null> {
    const idStr = idBig.toString();
    if (state.requests[idStr]) return state.requests[idStr];

    const filter = sodaRead.filters.SigRequested(idBig);
    const latest = await hostProvider.getBlockNumber();
    let from = Math.max(0, (deployment.deployBlock || 1) - 1);
    while (from <= latest) {
      const to = Math.min(from + 1999, latest);
      const logs = await sodaRead.queryFilter(filter, from, to);
      if (logs.length > 0) {
        await recordRequestedEvent(logs[0]);
        return state.requests[idStr] ?? null;
      }
      from = to + 1;
    }
    return null;
  }

  async function processCompletedEvent(ev: any) {
    const args = ev.args;
    const idStr = args.id.toString();
    if (inFlight.has(idStr)) return;
    inFlight.add(idStr);

    try {
      const existing = await ensureRequestedLoaded(args.id);
      if (!existing) {
        console.error(`${C.red}[relayer] Missing SigRequested for #${idStr}${C.reset}`);
        return;
      }

      if (
        existing.status === "confirmed" ||
        existing.status === "topup_capped"
      ) {
        return;
      }

      // If already broadcast on a previous run, just wait for receipt
      const destProvider = getDestProvider(existing.destChainId);
      if (existing.status === "broadcast" && existing.destTxHash) {
        const receipt = await destProvider.getTransactionReceipt(existing.destTxHash);
        if (receipt) {
          existing.status = "confirmed";
          existing.timestamps.confirmedAt = Date.now();
          saveRelayerState(stateFile, state);
          console.log(`${C.green}[relayer] #${idStr} already confirmed (${existing.destTxHash})${C.reset}`);
          return;
        }
      }

      const block = await withRetry(() => hostProvider.getBlock(ev.blockNumber), "getBlock");
      const signedAt = block ? Number(block.timestamp) * 1000 : Date.now();

      existing.finalizeTxHash = ev.transactionHash;
      existing.signature = {
        yParity: Number(args.yParity),
        r: args.r,
        s: args.s,
      };
      if (!existing.timestamps.signedAt) {
        existing.timestamps.signedAt = signedAt;
      }
      if (existing.status === "requested") {
        existing.status = "signed";
      }
      existing.error = undefined;
      saveRelayerState(stateFile, state);

      // Verify on-chain request is Completed (status 2)
      const onChainReq = await withRetry(() => sodaRead.getRequest(args.id), `getRequest(${idStr})`);
      if (Number(onChainReq.status) !== 2) {
        console.warn(`${C.yellow}[relayer] #${idStr} not Completed on-chain (status=${onChainReq.status})${C.reset}`);
        return;
      }

      // Rebuild signed tx and verify recovered sender & hash
      const txParams = buildTxParamsFromEvent({
        destChainId: existing.destChainId,
        nonce: existing.nonce,
        to: existing.to,
        value: BigInt(existing.value),
        data: existing.data,
        gasLimit: BigInt(existing.gasLimit),
        maxFeePerGas: BigInt(existing.maxFeePerGas),
        maxPriorityFeePerGas: BigInt(existing.maxPriorityFeePerGas),
        txHash: onChainReq.txHash,
      });

      const signedRaw = assembleSigned(
        txParams,
        Number(args.yParity),
        args.r,
        args.s
      );

      const parsedTx = Transaction.from(signedRaw);
      if (
        !parsedTx.from ||
        parsedTx.from.toLowerCase() !== existing.derived.toLowerCase() ||
        parsedTx.unsignedHash.toLowerCase() !== String(onChainReq.txHash).toLowerCase()
      ) {
        existing.status = "error";
        existing.error = "Recovered sender or txHash mismatch";
        saveRelayerState(stateFile, state);
        console.error(`${C.red}[relayer] #${idStr} verification failed!${C.reset}`);
        return;
      }

      // Check destination nonce
      const pendingNonce = await withRetry(
        async () => Number(await destProvider.send("eth_getTransactionCount", [existing.derived, "pending"])),
        `getTransactionCount(${existing.derived})`
      );
      if (pendingNonce !== existing.nonce) {
        existing.status = "nonce_mismatch";
        existing.error = `Destination pending nonce is ${pendingNonce}, request nonce is ${existing.nonce}`;
        saveRelayerState(stateFile, state);
        console.warn(`${C.yellow}[relayer] #${idStr} nonce_mismatch (${existing.error})${C.reset}`);
        return;
      }

      // Compute required balance and top up if needed
      const required =
        BigInt(existing.value) +
        BigInt(existing.gasLimit) * BigInt(existing.maxFeePerGas);
      const derivedBal = await withRetry(
        () => destProvider.getBalance(existing.derived),
        `getBalance(${existing.derived})`
      );

      if (derivedBal < required) {
        const allow = (process.env.TOPUP_OWNERS || "")
          .toLowerCase()
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (!allow.includes(existing.owner.toLowerCase())) {
          existing.status = "error";
          existing.error = `Fund ${existing.derived} with ${formatEther(required)} first`;
          saveRelayerState(stateFile, state);
          return;
        }
        const shortfall = required - derivedBal;
        const today = new Date().toISOString().slice(0, 10);
        const dailyKey = `${existing.derived.toLowerCase()}:${today}`;
        const usedToday = BigInt(state.dailyTopups[dailyKey] || "0");

        if (shortfall > demoMaxTopupWei || usedToday + shortfall > dailyTopupCapWei) {
          existing.status = "topup_capped";
          existing.error = `Top-up ${formatEther(shortfall)} exceeds cap (per-tx=${formatEther(demoMaxTopupWei)}, dailyRemaining=${formatEther(dailyTopupCapWei > usedToday ? dailyTopupCapWei - usedToday : 0n)})`;
          saveRelayerState(stateFile, state);
          console.warn(`${C.yellow}[relayer] #${idStr} topup_capped: ${existing.error}${C.reset}`);
          return;
        }

        const sponsorWallet = sponsorBaseWallet.connect(destProvider);
        const sponsorBal = await destProvider.getBalance(sponsorWallet.address);
        if (sponsorBal < shortfall + parseEther("0.002")) {
          console.warn(
            `${C.yellow}[relayer] WARNING: SPONSOR_KEY balance low on chain ${existing.destChainId}: ${formatEther(sponsorBal)}${C.reset}`
          );
        }
        if (sponsorBal < shortfall) {
          existing.status = "error";
          existing.error = `Sponsor balance too low (${formatEther(sponsorBal)}) for shortfall ${formatEther(shortfall)}`;
          saveRelayerState(stateFile, state);
          return;
        }

        console.log(
          `${C.cyan}[relayer] #${idStr} topping up ${existing.derived} by ${formatEther(shortfall)} on chain ${existing.destChainId}${C.reset}`
        );
        const topupTx = await sponsorWallet.sendTransaction({
          to: existing.derived,
          value: shortfall,
        });
        await topupTx.wait(1);
        state.dailyTopups[dailyKey] = (usedToday + shortfall).toString();
      }

      existing.status = "funded";
      existing.timestamps.fundedAt = Date.now();
      saveRelayerState(stateFile, state);

      // Broadcast signed destination tx
      console.log(`${C.cyan}[relayer] #${idStr} broadcasting signed tx to chain ${existing.destChainId}...${C.reset}`);
      const sent = await destProvider.broadcastTransaction(signedRaw);
      existing.destTxHash = sent.hash;
      existing.status = "broadcast";
      existing.timestamps.broadcastAt = Date.now();
      saveRelayerState(stateFile, state);

      await sent.wait(1);
      existing.status = "confirmed";
      existing.timestamps.confirmedAt = Date.now();
      saveRelayerState(stateFile, state);

      const destLink = getExplorerTxUrl(existing.destChainId, sent.hash);
      console.log(
        `${C.bold}${C.green}[relayer] #${idStr} CONFIRMED on chain ${existing.destChainId}: ${destLink || sent.hash}${C.reset}`
      );
    } catch (err) {
      console.error(`${C.red}[relayer] Error handling #${idStr}: ${(err as Error).message}${C.reset}`);
    } finally {
      inFlight.delete(idStr);
    }
  }

  async function retryStuck() {
    for (const r of Object.values(state.requests)) {
      if (!r.signature) continue;
      const waitingForNonce = r.status === "nonce_mismatch";
      const waitingForFunding = r.status === "error" && r.error?.startsWith("Fund ");
      if (!["signed", "funded"].includes(r.status) && !waitingForNonce && !waitingForFunding) continue;
      if (!waitingForNonce && !waitingForFunding && (r.retries ?? 0) >= 5) continue;

      const destProvider = getDestProvider(r.destChainId);
      if (waitingForNonce) {
        const pendingNonce = Number(
          await withRetry(
            () => destProvider.send("eth_getTransactionCount", [r.derived, "pending"]),
            `getTransactionCount(${r.derived})`
          )
        );
        if (pendingNonce !== r.nonce) continue;
      }
      if (waitingForFunding) {
        const required = BigInt(r.value) + BigInt(r.gasLimit) * BigInt(r.maxFeePerGas);
        const balance = await withRetry(
          () => destProvider.getBalance(r.derived),
          `getBalance(${r.derived})`
        );
        if (balance < required) continue;
      }

      r.retries = (r.retries ?? 0) + 1;
      await processCompletedEvent({
        args: {
          id: BigInt(r.id),
          yParity: r.signature.yParity,
          r: r.signature.r,
          s: r.signature.s,
        },
        blockNumber: await hostProvider.getBlockNumber(),
        transactionHash: r.finalizeTxHash,
      });
    }
  }

  async function pollOnce() {
    const latest = await hostProvider.getBlockNumber();
    let from = state.lastProcessedBlock + 1;
    if (from > latest) return;

    const reqFilter = sodaRead.filters.SigRequested();
    const compFilter = sodaRead.filters.SigCompleted();

    while (from <= latest) {
      const to = Math.min(from + 1999, latest);
      const [reqLogs, compLogs] = await Promise.all([
        withRetry(() => sodaRead.queryFilter(reqFilter, from, to), `SigRequested(${from}-${to})`),
        withRetry(() => sodaRead.queryFilter(compFilter, from, to), `SigCompleted(${from}-${to})`),
      ]);
      for (const ev of reqLogs) {
        await recordRequestedEvent(ev);
      }
      for (const ev of compLogs) {
        await processCompletedEvent(ev);
      }
      state.lastProcessedBlock = to;
      saveRelayerState(stateFile, state);
      from = to + 1;
    }
  }

  console.log(`Polling SigRequested/SigCompleted from block ${state.lastProcessedBlock + 1} every ${pollMs}ms...`);

  while (true) {
    try {
      await pollOnce();
      await retryStuck();
    } catch (err) {
      console.error(`${C.red}[relayer] Poll loop error: ${(err as Error).message}${C.reset}`);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
