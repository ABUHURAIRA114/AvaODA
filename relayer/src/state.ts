import fs from "node:fs";

export type RelayerRequestStatus =
  | "requested"
  | "signed"
  | "funded"
  | "broadcast"
  | "confirmed"
  | "nonce_mismatch"
  | "topup_capped"
  | "expired"
  | "reclaimed"
  | "error";

export interface TrackedRequest {
  id: string;
  owner: string;
  derived: string;
  path: string;
  destChainId: number;
  nonce: number;
  to: string;
  value: string;
  data: string;
  gasLimit: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  expiry: number;
  txHash: string;
  fee: string;
  requestTxHash?: string;
  finalizeTxHash?: string;
  destTxHash?: string;
  signature?: {
    yParity: number;
    r: string;
    s: string;
  };
  status: RelayerRequestStatus;
  error?: string;
  retries?: number;
  timestamps: {
    requestedAt?: number;
    signedAt?: number;
    fundedAt?: number;
    broadcastAt?: number;
    confirmedAt?: number;
  };
}

export interface RelayerState {
  lastProcessedBlock: number;
  requests: Record<string, TrackedRequest>;
  dailyTopups: Record<string, string>; // key: `${derived.toLowerCase()}:${YYYY-MM-DD}` -> wei string
}

export function loadRelayerState(stateFile: string, fallbackBlock: number): RelayerState {
  if (fs.existsSync(stateFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, "utf8")) as RelayerState;
      return {
        lastProcessedBlock: parsed.lastProcessedBlock ?? fallbackBlock,
        requests: parsed.requests ?? {},
        dailyTopups: parsed.dailyTopups ?? {},
      };
    } catch {
      // fall through
    }
  }
  return {
    lastProcessedBlock: fallbackBlock,
    requests: {},
    dailyTopups: {},
  };
}

export function saveRelayerState(stateFile: string, state: RelayerState) {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");
}
