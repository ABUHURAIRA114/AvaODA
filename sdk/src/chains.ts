import chainsData from "../../shared/chains.json";

export interface ChainInfo {
  key: string;
  chainId: number;
  name: string;
  rpc: string;
  explorer: string;
  nativeSymbol: string;
  isDefault?: boolean;
  hostOnly?: boolean;
}

export const CHAINS: ChainInfo[] = chainsData.chains as ChainInfo[];

export function getDestinationChains(includeLocal = true): ChainInfo[] {
  return CHAINS.filter((c) => !c.hostOnly && (includeLocal || c.chainId !== 31338));
}

export function getChainById(chainId: number | bigint): ChainInfo | undefined {
  const id = Number(chainId);
  return CHAINS.find((c) => c.chainId === id);
}

export function getChainByKey(key: string): ChainInfo | undefined {
  return CHAINS.find((c) => c.key === key);
}

export function getExplorerTxUrl(chainId: number | bigint, txHash: string): string {
  const chain = getChainById(chainId);
  if (!chain || !chain.explorer) return "";
  return `${chain.explorer.replace(/\/$/, "")}/tx/${txHash}`;
}

export function getExplorerAddressUrl(chainId: number | bigint, address: string): string {
  const chain = getChainById(chainId);
  if (!chain || !chain.explorer) return "";
  return `${chain.explorer.replace(/\/$/, "")}/address/${address}`;
}
