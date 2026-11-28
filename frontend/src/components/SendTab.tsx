import { useState } from 'react';
import { Contract, JsonRpcProvider, parseEther, formatEther } from 'ethers';
import { getChainById, quoteGas } from '@avasoda/sdk';
import { getAuthorizedWallet, type WalletState } from '../hooks/useWallet';
import { getSodaContract, fetchConfig } from '../lib/api';
import SodaSignerAbi from '@shared/abi/SodaSigner.json';
import { DEFAULT_DEST_CHAIN_ID, DESTINATION_CHAINS } from '../lib/network';

interface Props {
  wallet: WalletState;
  goToTracker: (id: string) => void;
}

export default function SendTab({ wallet, goToTracker }: Props) {
  const [destChain, setDestChain] = useState(DEFAULT_DEST_CHAIN_ID);
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('0.002');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [feeWei, setFeeWei] = useState<bigint>(0n);

  const handleSend = async () => {
    if (!wallet.address) {
      setError('Connect your wallet first.');
      return;
    }
    if (!recipient.match(/^0x[0-9a-fA-F]{40}$/)) {
      setError('Invalid recipient address.');
      return;
    }

    setError('');
    setSending(true);
    try {
      const deployment = await fetchConfig();
      if (!deployment?.sodaSigner) throw new Error('Deployment not configured');

      const { signer } = await getAuthorizedWallet();
      const soda = new Contract(deployment.sodaSigner, SodaSignerAbi as any, signer);
      const onChainFee = await soda.fee();
      setFeeWei(onChainFee);
      const chain = getChainById(destChain);
      if (!chain) throw new Error('Destination chain is not configured');
      const q = await quoteGas(new JsonRpcProvider(chain.rpc));
      const path = '0x' + '00'.repeat(32);
      const params = {
        destChainId: destChain,
        to: recipient,
        value: parseEther(amount),
        data: '0x',
        gasLimit: 21000,
        maxFeePerGas: q.maxFeePerGas,
        maxPriorityFeePerGas: q.maxPriorityFeePerGas,
      };

      const tx = await soda.requestSignature(path, params, 300, { value: onChainFee });
      const receipt = await tx.wait();

      const parsed = receipt.logs
        .map((l: any) => { try { return soda.interface.parseLog(l); } catch { return null; } })
        .find((p: any) => p?.name === 'SigRequested');

      if (parsed) {
        goToTracker(parsed.args.id.toString());
      }
    } catch (err: any) {
      const reason = err.reason || err.revert?.args?.[0] || err.shortMessage || err.message || 'Transaction failed';
      setError(reason);
    } finally {
      setSending(false);
    }
  };

  if (!wallet.address) {
    return (
      <div className="card-glass rounded-xl p-8 text-center">
        <p className="text-gray-400">Connect your wallet to send transactions.</p>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4">Send via Derived Address</h2>

        <div className="space-y-4">
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Destination Chain</label>
            <select
              value={destChain}
              onChange={(e) => setDestChain(Number(e.target.value))}
              className="w-full bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm text-gray-200 focus:border-avax-red outline-none"
            >
              {DESTINATION_CHAINS.map((c) => (
                <option key={c.chainId} value={c.chainId}>{c.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs text-gray-400 mb-1 block">Recipient Address</label>
            <input
              type="text"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="0x..."
              className="w-full bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm font-mono text-gray-200 focus:border-avax-red outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-gray-400 mb-1 block">Amount</label>
            <input
              type="text"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm text-gray-200 focus:border-avax-red outline-none"
            />
          </div>

          {/* Quote */}
          <div className="bg-avax-darker/50 rounded-lg p-3 border border-avax-border/50 text-sm">
            <div className="flex justify-between text-gray-400">
              <span>Host fee</span>
              <span>{formatEther(feeWei)} AVAX</span>
            </div>
            <div className="flex justify-between text-gray-400">
              <span>Transfer</span>
              <span>{amount || '0'} native</span>
            </div>
            <div className="flex justify-between text-white font-medium mt-1 pt-1 border-t border-avax-border/30">
              <span>Total from wallet</span>
              <span>{(parseFloat(formatEther(feeWei)) + parseFloat(amount || '0')).toFixed(4)} AVAX</span>
            </div>
          </div>

          {error && (
            <div className="bg-red-900/30 border border-red-700/50 rounded-lg px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}

          <button
            onClick={handleSend}
            disabled={sending || !recipient}
            className="w-full avax-gradient px-4 py-3 rounded-lg font-medium hover:opacity-90 transition disabled:opacity-50"
          >
            {sending ? 'Submitting Request...' : 'Request Signature'}
          </button>
        </div>
      </div>
    </div>
  );
}
