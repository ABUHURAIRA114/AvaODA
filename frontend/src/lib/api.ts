import { JsonRpcProvider, Contract } from 'ethers';
import SodaSignerAbi from '@shared/abi/SodaSigner.json';
import { IS_LOCAL } from './network';

const RELAYER_URL = import.meta.env.VITE_RELAYER_URL || (IS_LOCAL ? 'http://127.0.0.1:8787' : '');
const HOST_RPC = import.meta.env.VITE_HOST_RPC_URL || 'https://api.avax-test.network/ext/bc/C/rpc';

let _deployment: any = null;
let _hostProvider: JsonRpcProvider | null = null;
let _sodaRead: Contract | null = null;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('json')) {
    throw new Error(
      `Relayer returned a non-JSON response (HTTP ${res.status}). ` +
      'Check that VITE_RELAYER_URL is the public base URL of the relayer service, then rebuild the frontend.'
    );
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Relayer request failed (HTTP ${res.status}).`);
  }
  return data as T;
}

export async function fetchConfig() {
  if (_deployment) return _deployment;
  const envAddr = import.meta.env.VITE_SODA_ADDRESS;
  if (envAddr) {
    _deployment = { sodaSigner: envAddr };
    return _deployment;
  }
  try {
    const data = await fetchJson<{ deployment?: unknown }>(`${RELAYER_URL}/config`);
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
  return fetchJson(`${RELAYER_URL}/health`);
}

export async function fetchRequest(id: string) {
  return fetchJson<Record<string, unknown>>(`${RELAYER_URL}/requests/${id}`);
}

export async function fetchRequests(owner?: string) {
  const url = owner ? `${RELAYER_URL}/requests?owner=${owner}` : `${RELAYER_URL}/requests`;
  return fetchJson(url);
}

export async function fundLocalDerivedAddress(address: string): Promise<string> {
  const data = await fetchJson<{ txHash: string }>(`${RELAYER_URL}/local/fund-derived`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  return data.txHash;
}

export { RELAYER_URL, HOST_RPC };
