import express from "express";
import cors from "cors";
import { Contract, JsonRpcProvider, isAddress } from "ethers";
import { CHAINS, getExplorerTxUrl } from "../../sdk/src/index.js";
import type { DeploymentInfo } from "../../sdk/src/node.js";
import type { RelayerState, TrackedRequest } from "./state.js";

export interface ApiContext {
  hostProvider: JsonRpcProvider;
  hostChainId: number;
  sodaRead: Contract;
  deployment: DeploymentInfo;
  sponsorAddress: string;
  getState: () => RelayerState;
  fundLocalDerived?: (address: string) => Promise<string>;
}

function attachLinks(req: TrackedRequest, hostChainId: number) {
  return {
    ...req,
    links: {
      requestTx: req.requestTxHash ? getExplorerTxUrl(hostChainId, req.requestTxHash) : "",
      finalizeTx: req.finalizeTxHash ? getExplorerTxUrl(hostChainId, req.finalizeTxHash) : "",
      destTx: req.destTxHash ? getExplorerTxUrl(req.destChainId, req.destTxHash) : "",
    },
  };
}

export function createApiServer(ctx: ApiContext) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use((req, _res, next) => {
    console.log(`[api] ${req.method} ${req.url}`);
    next();
  });

  app.get("/health", async (_req, res) => {
    try {
      const hostBlock = await ctx.hostProvider.getBlockNumber();
      res.json({
        ok: true,
        hostBlock,
        hostChainId: ctx.hostChainId,
        sodaAddress: await ctx.sodaRead.getAddress(),
        sponsorAddress: ctx.sponsorAddress,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  app.post("/local/fund-derived", async (req, res) => {
    if (!ctx.fundLocalDerived || ctx.hostChainId !== 31337) {
      return res.status(404).json({ error: "Local destination funding is only available in local mode." });
    }

    const address = req.body?.address;
    if (typeof address !== "string" || !isAddress(address)) {
      return res.status(400).json({ error: "A valid derived address is required." });
    }

    try {
      const txHash = await ctx.fundLocalDerived(address);
      res.json({ txHash });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get("/config", (_req, res) => {
    res.json({
      deployment: ctx.deployment,
      chains: CHAINS,
    });
  });

  app.get("/requests/:id", async (req, res) => {
    try {
      const idStr = String(req.params.id);
      const idBig = BigInt(idStr);
      const onChain = await ctx.sodaRead.getRequest(idBig);
      const onChainStatus = Number(onChain.status);
      if (onChainStatus === 0) {
        return res.status(404).json({ error: `Request #${idStr} not found` });
      }

      const state = ctx.getState();
      const tracked = state.requests[idStr];
      const nowSec = Math.floor(Date.now() / 1000);

      let merged: TrackedRequest = tracked
        ? { ...tracked }
        : {
            id: idStr,
            owner: onChain.owner,
            derived: onChain.derived,
            path: "0x" + "00".repeat(32),
            destChainId: Number(onChain.destChainId),
            nonce: Number(onChain.nonce),
            to: "",
            value: "0",
            data: "0x",
            gasLimit: "0",
            maxFeePerGas: "0",
            maxPriorityFeePerGas: "0",
            expiry: Number(onChain.expiry),
            txHash: onChain.txHash,
            fee: onChain.fee.toString(),
            status:
              onChainStatus === 3
                ? "reclaimed"
                : onChainStatus === 2
                  ? "signed"
                  : nowSec > Number(onChain.expiry)
                    ? "expired"
                    : "requested",
            timestamps: {},
          };

      if (onChainStatus === 3) {
        merged.status = "reclaimed";
      } else if (
        onChainStatus === 1 &&
        nowSec > Number(onChain.expiry) &&
        merged.status === "requested"
      ) {
        merged.status = "expired";
      }

      res.json({
        ...attachLinks(merged, ctx.hostChainId),
        onChainStatus,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get("/requests", async (req, res) => {
    try {
      const owner = req.query.owner ? String(req.query.owner).toLowerCase() : "";
      const state = ctx.getState();
      let list = Object.values(state.requests);
      if (owner) {
        list = list.filter((r) => r.owner.toLowerCase() === owner);
      }
      list.sort((a, b) => Number(b.id) - Number(a.id));
      res.json({
        requests: list.slice(0, 50).map((r) => attachLinks(r, ctx.hostChainId)),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return app;
}
