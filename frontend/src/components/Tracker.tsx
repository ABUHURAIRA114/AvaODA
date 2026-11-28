import { useState, useEffect, useRef } from 'react';
import { Contract } from 'ethers';
import { getAuthorizedWallet, type WalletState } from '../hooks/useWallet';
import { fetchConfig, fetchRequest } from '../lib/api';
import SodaSignerAbi from '@shared/abi/SodaSigner.json';
import VaultDemoAbi from '@shared/abi/VaultDemo.json';
import { IS_LOCAL } from '../lib/network';

interface Props {
  wallet: WalletState;
  initialId: string;
}

const STEPS = ['Requested', `Signed & Verified on ${IS_LOCAL ? 'Local' : 'Fuji'}`, 'Broadcast', 'Confirmed'];

function elapsedSeconds(start: number, end: number): string {
  return Math.max(0, (end - start) / 1000).toFixed(1);
}

function totalElapsedSeconds(requestedAt: number, signedAt: number, confirmedAt: number): string {
  const requestToSigned = Math.max(0, signedAt - requestedAt);
  const signedToConfirmed = Math.max(0, confirmedAt - signedAt);
  return ((requestToSigned + signedToConfirmed) / 1000).toFixed(1);
}

export default function Tracker({ wallet, initialId }: Props) {
  const [requestId, setRequestId] = useState(initialId || '');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [canReclaim, setCanReclaim] = useState(false);
  const [reclaiming, setReclaiming] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = async (id: string) => {
    try {
      const res = await fetchRequest(id);
      if (typeof res.error === 'string') { setError(res.error); setData(null); }
      else { setData(res); setError(''); }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch request');
    }
  };

  const handleReclaim = async () => {
    if (!wallet.address || !requestId) return;
    setError('');
    setReclaiming(true);
    try {
      const cfg = await fetchConfig();
      if (!cfg?.sodaSigner) throw new Error('Deployment not configured');
      const { signer } = await getAuthorizedWallet();
      const soda = new Contract(cfg.sodaSigner, SodaSignerAbi as any, signer);
      if (data.owner.toLowerCase() === wallet.address.toLowerCase()) {
        await (await soda.reclaimFee(requestId)).wait();
      } else {
        const vault = new Contract(data.owner, VaultDemoAbi as any, signer);
        const [vaultOwner, vaultSoda] = await Promise.all([vault.owner(), vault.soda()]);
        if (
          vaultOwner.toLowerCase() !== wallet.address.toLowerCase() ||
          vaultSoda.toLowerCase() !== cfg.sodaSigner.toLowerCase()
        ) {
          throw new Error('Connected wallet is not the owner of this SodaSigner vault.');
        }
        await (await vault.reclaim(requestId)).wait();
      }
      await fetchData(requestId);
    } catch (err: any) {
      setError(err.reason || err.message || 'Failed to reclaim fee');
    } finally {
      setReclaiming(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setCanReclaim(false);

    if (data?.status !== 'expired' || !wallet.address) return;
    if (data.owner?.toLowerCase() === wallet.address.toLowerCase()) {
      setCanReclaim(true);
      return;
    }
    if (!wallet.provider) return;
    const connectedAddress = wallet.address;
    const provider = wallet.provider;

    const checkVaultOwner = async () => {
      try {
        const cfg = await fetchConfig();
        if (!cfg?.sodaSigner) throw new Error('Deployment not configured');
        const vault = new Contract(data.owner, VaultDemoAbi as any, provider);
        const [vaultOwner, vaultSoda] = await Promise.all([vault.owner(), vault.soda()]);
        if (!cancelled) {
          setCanReclaim(
            vaultOwner.toLowerCase() === connectedAddress.toLowerCase() &&
            vaultSoda.toLowerCase() === cfg.sodaSigner.toLowerCase()
          );
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(`Could not verify vault reclaim permission: ${err.message || 'unknown error'}`);
        }
      }
    };

    void checkVaultOwner();
    return () => { cancelled = true; };
  }, [data?.owner, data?.status, wallet.address, wallet.provider]);

  useEffect(() => {
    if (!requestId) return;
    fetchData(requestId);
    intervalRef.current = setInterval(() => fetchData(requestId), 2500);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [requestId]);

  const getStepIndex = () => {
    if (!data) return -1;
    switch (data.status) {
      case 'confirmed': return 3;
      case 'broadcast': return 2;
      case 'signed': case 'funded': return 1;
      case 'requested': return 0;
      default: return -1;
    }
  };

  const stepIndex = getStepIndex();

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4">Request Tracker</h2>

        <div className="flex gap-2 mb-6">
          <input
            type="text"
            value={requestId}
            onChange={(e) => setRequestId(e.target.value)}
            placeholder="Request ID (e.g., 1)"
            className="flex-1 bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm text-gray-200 focus:border-avax-red outline-none"
          />
          <button
            onClick={() => fetchData(requestId)}
            className="bg-avax-card border border-avax-border px-4 py-2 rounded-lg text-sm hover:bg-avax-border transition"
          >
            Track
          </button>
        </div>

        {error && (
          <div className="bg-red-900/30 border border-red-700/50 rounded-lg px-3 py-2 text-sm text-red-300 mb-4">
            {error}
          </div>
        )}

        {data && (
          <div className="space-y-6">
            {/* Stepper */}
            <div className="flex items-center gap-2">
              {STEPS.map((step, i) => (
                <div key={step} className="flex items-center gap-2 flex-1">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                    i <= stepIndex
                      ? 'bg-green-500 text-white'
                      : 'bg-avax-border text-gray-500'
                  }`}>
                    {i <= stepIndex ? '✓' : i + 1}
                  </div>
                  <span className={`text-xs ${i <= stepIndex ? 'text-green-400' : 'text-gray-500'}`}>
                    {step}
                  </span>
                  {i < STEPS.length - 1 && (
                    <div className={`flex-1 h-0.5 ${i < stepIndex ? 'bg-green-500' : 'bg-avax-border'}`} />
                  )}
                </div>
              ))}
            </div>

            {/* Status badges */}
            {(data.status === 'expired' || data.status === 'reclaimed' || data.status === 'nonce_mismatch' || data.status === 'topup_capped') && (
              <div className={`rounded-lg px-3 py-2 text-sm border ${
                data.status === 'expired' ? 'bg-yellow-900/30 border-yellow-700/50 text-yellow-300' :
                data.status === 'reclaimed' ? 'bg-gray-900/30 border-gray-700/50 text-gray-300' :
                data.status === 'nonce_mismatch' ? 'bg-orange-900/30 border-orange-700/50 text-orange-300' :
                'bg-purple-900/30 border-purple-700/50 text-purple-300'
              }`}>
                Status: {data.status.replace('_', ' ')} {data.error && `— ${data.error}`}
              </div>
            )}

            {data.status === 'expired' && canReclaim && (
                <button
                  onClick={handleReclaim}
                  disabled={reclaiming}
                  className="bg-yellow-700/30 border border-yellow-600/50 px-4 py-2 rounded-lg text-sm text-yellow-300 hover:bg-yellow-700/50 transition disabled:opacity-50"
                >
                  {reclaiming ? 'Reclaiming...' : 'Reclaim fee'}
                </button>
              )}

            {/* Details */}
            <div className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">ID</span><span>#{data.id}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Owner</span><span className="font-mono text-xs">{data.owner?.slice(0,10)}...</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Derived</span><span className="font-mono text-xs">{data.derived?.slice(0,10)}...</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Dest Chain</span><span>{data.destChainId}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">TxHash (unsigned)</span><span className="font-mono text-xs">{data.txHash?.slice(0,18)}...</span></div>

              {data.signature && (
                <>
                  <div className="border-t border-avax-border/30 pt-2 mt-2">
                    <div className="flex justify-between"><span className="text-gray-500">r</span><span className="font-mono text-xs">{data.signature.r?.slice(0,18)}...</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">s</span><span className="font-mono text-xs">{data.signature.s?.slice(0,18)}...</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">yParity</span><span>{data.signature.yParity}</span></div>
                  </div>
                  <div className="bg-green-900/20 border border-green-700/30 rounded-lg px-3 py-2 mt-2">
                    <span className="text-green-400 text-xs font-medium">
                      ✓ Signature verified on-chain (ecrecover == derived address)
                    </span>
                    {data.links?.finalizeTx && (
                      <a href={data.links.finalizeTx} target="_blank" rel="noopener noreferrer" className="block text-xs text-avax-red hover:underline mt-1">
                        View finalize tx on Snowtrace →
                      </a>
                    )}
                  </div>
                </>
              )}

              {data.links?.destTx && (
                <div className="border-t border-avax-border/30 pt-2">
                  <a href={data.links.destTx} target="_blank" rel="noopener noreferrer" className="text-xs text-avax-red hover:underline">
                    View destination tx →
                  </a>
                </div>
              )}
              {IS_LOCAL && data.destTxHash && (
                <div className="border-t border-avax-border/30 pt-2">
                  <div className="text-gray-500">Local destination transaction</div>
                  <span className="font-mono text-xs break-all">{data.destTxHash}</span>
                </div>
              )}

              {/* Timestamps / elapsed */}
              {data.timestamps && (
                <div className="border-t border-avax-border/30 pt-2 text-xs text-gray-500">
                  {data.timestamps.requestedAt && data.timestamps.signedAt && (
                    <div>Request → Signed: {elapsedSeconds(data.timestamps.requestedAt, data.timestamps.signedAt)}s</div>
                  )}
                  {data.timestamps.signedAt && data.timestamps.confirmedAt && (
                    <div>Signed → Confirmed: {elapsedSeconds(data.timestamps.signedAt, data.timestamps.confirmedAt)}s</div>
                  )}
                  {data.timestamps.requestedAt && data.timestamps.confirmedAt && (
                    <div className="text-green-400">
                      Total: {totalElapsedSeconds(
                        data.timestamps.requestedAt,
                        data.timestamps.signedAt || data.timestamps.requestedAt,
                        data.timestamps.confirmedAt
                      )}s
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
