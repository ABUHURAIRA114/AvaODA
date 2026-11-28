import { useState, useEffect } from 'react';
import { parseEther } from 'ethers';
import { getAuthorizedWallet, type WalletState } from '../hooks/useWallet';
import { fundLocalDerivedAddress, getSodaContract } from '../lib/api';
import { ACCOUNT_DESTINATIONS, IS_LOCAL } from '../lib/network';

interface Props { wallet: WalletState; }

export default function MyAccounts({ wallet }: Props) {
  const [derivedAddr, setDerivedAddr] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [funding, setFunding] = useState(false);
  const [fundMessage, setFundMessage] = useState('');
  const [fundError, setFundError] = useState('');

  useEffect(() => {
    if (!wallet.address) { setDerivedAddr(''); return; }
    setLoading(true);
    getSodaContract()
      .then(async (soda) => {
        const path = '0x' + '00'.repeat(32);
        const addr = await soda.deriveAddress(wallet.address, path);
        setDerivedAddr(addr);
      })
      .catch(() => setDerivedAddr('Error loading'))
      .finally(() => setLoading(false));
  }, [wallet.address]);

  const copy = () => {
    navigator.clipboard.writeText(derivedAddr);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const fundDerived = async () => {
    if (!wallet.address || !derivedAddr || derivedAddr === 'Error loading') return;
    setFunding(true);
    setFundMessage('');
    setFundError('');
    try {
      if (IS_LOCAL) {
        await fundLocalDerivedAddress(derivedAddr);
      } else {
        const { signer } = await getAuthorizedWallet();
        const tx = await signer.sendTransaction({
          to: derivedAddr,
          value: parseEther('0.01'),
        });
        await tx.wait();
      }
      setFundMessage(`Funded the derived address with 0.01 ${IS_LOCAL ? 'local ' : ''}AVAX.`);
    } catch (err: any) {
      setFundError(err.reason || err.message || 'Failed to fund derived address.');
    } finally {
      setFunding(false);
    }
  };

  if (!wallet.address) {
    return (
      <div className="card-glass rounded-xl p-8 text-center">
        <p className="text-gray-400">Connect your wallet to view your derived accounts.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4">Your Derived Address</h2>

        {loading ? (
          <div className="animate-pulse h-10 bg-avax-border/30 rounded-lg" />
        ) : (
          <div className="space-y-4">
            <div className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50">
              <div className="text-xs text-gray-500 mb-1">Owner (your wallet)</div>
              <div className="font-mono text-sm text-gray-200 break-all">{wallet.address}</div>
            </div>

            <div className="text-center text-gray-500 text-lg">↓ derived via ecrecover ↓</div>

            <div className="bg-avax-darker/50 rounded-lg p-4 border border-avax-red/30">
              <div className="text-xs text-avax-red mb-1">Derived Address (path: default)</div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm text-white break-all flex-1">{derivedAddr}</span>
                <button
                  onClick={copy}
                  className="text-xs bg-avax-card border border-avax-border px-2 py-1 rounded hover:bg-avax-border transition"
                >
                  {copied ? '✓' : 'Copy'}
                </button>
              </div>
            </div>

            <button
              onClick={fundDerived}
              disabled={funding || !wallet.signer || !derivedAddr || derivedAddr === 'Error loading'}
              className="bg-avax-card border border-avax-border px-4 py-2 rounded-lg text-sm hover:bg-avax-border transition disabled:opacity-50"
            >
              {funding ? 'Funding...' : 'Fund derived address (0.01 AVAX)'}
            </button>
            <p className="text-xs text-gray-500">
              {IS_LOCAL
                ? 'Local demo only: this funds the local Hardhat ledger, not real Avalanche.'
                : 'The derived address needs funds for the transfer value and destination gas.'}
            </p>
            {fundMessage && <p className="text-sm text-green-400">{fundMessage}</p>}
            {fundError && <p className="text-sm text-red-300">{fundError}</p>}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ACCOUNT_DESTINATIONS.map((chain) => (
                <div key={chain.key} className="bg-avax-darker/50 rounded-lg p-3 border border-avax-border/50">
                  <div className="text-xs text-gray-500 mb-1">{chain.name}</div>
                  {chain.explorer ? (
                    <a
                      href={`${chain.explorer}/address/${derivedAddr}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-avax-red hover:underline"
                    >
                      View on Explorer →
                    </a>
                  ) : (
                    <span className="text-xs text-gray-500">Local only</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Honest note */}
        <div className="mt-6 bg-yellow-900/20 border border-yellow-700/30 rounded-lg p-3">
          <p className="text-xs text-yellow-300/80">
            <strong>Note:</strong> A normal MetaMask address already works on every EVM chain.
            Derived accounts are most valuable for <strong>contracts and agents</strong> that
            need deterministic cross-chain identities controlled by on-chain logic.
          </p>
        </div>
      </div>
    </div>
  );
}
