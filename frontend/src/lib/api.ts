import { JsonRpcProvider, Contract } from 'ethers';
import SodaSignerAbi from '@shared/abi/SodaSigner.json';
import { IS_LOCAL } from './network';

const RELAYER_URL = import.meta.env.VITE_RELAYER_URL || (IS_LOCAL ? 'http://127.0.0.1:8787' : '');
const HOST_RPC = import.meta.env.VITE_HOST_RPC_URL || 'https://api.avax-test.network/ext/bc/C/rpc';

let _deployment: any = null;
let _hostProvider: JsonRpcProvider | null = null;
let _sodaRead: Contract | null = null;

export async function fetchConfig() {
  if (_deployment) return _deployment;
  const envAddr = import.meta.env.VITE_SODA_ADDRESS;
  if (envAddr) {
    _deployment = { sodaSigner: envAddr };
    return _deployment;
  }
  try {
    const res = await fetch(`${RELAYER_URL}/config`);
    const data = await res.json();
    _deployment = data.deployment;
    return _deployment;
  } catch {
    return null;
  }
}

export function getHostProvider(): JsonRpcProvider {
  if (!_hostProvider) {
    _hostProvider = new JsonRpcProvider(HOST_RPC);
  }
  return _hostProvider;
}

export async function getSodaContract(): Promise<Contract> {
  if (_sodaRead) return _sodaRead;
  const deployment = await fetchConfig();
  const provider = getHostProvider();
  if (deployment?.sodaSigner) {
    _sodaRead = new Contract(deployment.sodaSigner, SodaSignerAbi as any, provider);
  } else {
    throw new Error('Deployment config not available');
  }
  return _sodaRead;
}

export async function fetchHealth() {
  const res = await fetch(`${RELAYER_URL}/health`);
  return res.json();
}

export async function fetchRequest(id: string) {
  const res = await fetch(`${RELAYER_URL}/requests/${id}`);
  return res.json();
}

export async function fetchRequests(owner?: string) {
  const url = owner ? `${RELAYER_URL}/requests?owner=${owner}` : `${RELAYER_URL}/requests`;
  const res = await fetch(url);
  return res.json();
}

export async function fundLocalDerivedAddress(address: string): Promise<string> {
  const res = await fetch(`${RELAYER_URL}/local/fund-derived`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to fund local derived address.');
  return data.txHash;
}

export { RELAYER_URL, HOST_RPC };
