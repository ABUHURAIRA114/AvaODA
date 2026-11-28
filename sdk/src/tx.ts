import { hexlify, keccak256, type Provider } from "ethers";
import {
  concatBytes,
  encodeAddress,
  encodeBytes,
  encodeList,
  encodeUint,
} from "./rlp.js";

export interface TxParams {
  chainId: number | bigint;
  nonce: number | bigint;
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasLimit: number | bigint;
  to: string;
  value: bigint;
  data: string;
}

export interface SigRequestedEventArgs {
  destChainId: number | bigint;
  nonce: number | bigint;
  to: string;
  value: bigint;
  data: string;
  gasLimit: number | bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  txHash: string;
}

/**
 * Build raw unsigned EIP-1559 transaction bytes and keccak256 hash.
 * Format: 0x02 || rlp([chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, data, []])
 */
export function buildUnsignedTx(params: TxParams): { raw: string; hash: string } {
  const list = encodeList([
    encodeUint(params.chainId),
    encodeUint(params.nonce),
    encodeUint(params.maxPriorityFeePerGas),
    encodeUint(params.maxFeePerGas),
    encodeUint(params.gasLimit),
    encodeAddress(params.to),
    encodeUint(params.value),
    encodeBytes(params.data || "0x"),
    new Uint8Array([0xc0]), // empty accessList
  ]);

  const rawBytes = concatBytes([new Uint8Array([0x02]), list]);
  const raw = hexlify(rawBytes);
  const hash = keccak256(raw);
  return { raw, hash };
}

/**
 * Assemble a signed EIP-1559 transaction ready for broadcast:
 * 0x02 || rlp([chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, data, [], yParity, r, s])
 */
export function assembleSigned(
  params: TxParams,
  yParity: number,
  r: string,
  s: string
): string {
  if (yParity !== 0 && yParity !== 1) {
    throw new Error(`Invalid yParity: ${yParity} (expected 0 or 1)`);
  }
  const list = encodeList([
    encodeUint(params.chainId),
    encodeUint(params.nonce),
    encodeUint(params.maxPriorityFeePerGas),
    encodeUint(params.maxFeePerGas),
    encodeUint(params.gasLimit),
    encodeAddress(params.to),
    encodeUint(params.value),
    encodeBytes(params.data || "0x"),
    new Uint8Array([0xc0]),
    encodeUint(yParity),
    encodeUint(BigInt(r)),
    encodeUint(BigInt(s)),
  ]);

  const rawBytes = concatBytes([new Uint8Array([0x02]), list]);
  return hexlify(rawBytes);
}

/**
 * Rebuild TxParams from a SigRequested event's args and assert its unsigned hash matches args.txHash.
 */
export function buildTxParamsFromEvent(logArgs: SigRequestedEventArgs): TxParams {
  const params: TxParams = {
    chainId: Number(logArgs.destChainId),
    nonce: Number(logArgs.nonce),
    maxPriorityFeePerGas: BigInt(logArgs.maxPriorityFeePerGas),
    maxFeePerGas: BigInt(logArgs.maxFeePerGas),
    gasLimit: BigInt(logArgs.gasLimit),
    to: logArgs.to,
    value: BigInt(logArgs.value),
    data: logArgs.data || "0x",
  };

  const { hash } = buildUnsignedTx(params);
  if (hash.toLowerCase() !== String(logArgs.txHash).toLowerCase()) {
    throw new Error(
      `Rebuilt txHash mismatch: expected ${logArgs.txHash}, got ${hash}`
    );
  }
  return params;
}

/**
 * Quote EIP-1559 gas parameters with headroom (maxFeePerGas = 2 * baseFee + priority)
 * so delayed relayer broadcast does not stall on stale base fee.
 */
export async function quoteGas(destProvider: Provider): Promise<{
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}> {
  const [latestBlock, feeData] = await Promise.all([
    destProvider.getBlock("latest"),
    destProvider.getFeeData(),
  ]);

  const baseFee =
    latestBlock?.baseFeePerGas ??
    feeData.gasPrice ??
    1_000_000_000n;
  const maxPriorityFeePerGas =
    feeData.maxPriorityFeePerGas && feeData.maxPriorityFeePerGas > 0n
      ? feeData.maxPriorityFeePerGas
      : 1_000_000_000n;

  let maxFeePerGas = baseFee * 2n + maxPriorityFeePerGas;
  if (maxFeePerGas < maxPriorityFeePerGas) {
    maxFeePerGas = maxPriorityFeePerGas;
  }
  if (maxFeePerGas === 0n) {
    maxFeePerGas = 1_000_000_000n;
  }

  return { maxFeePerGas, maxPriorityFeePerGas };
}
