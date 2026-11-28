import { IS_LOCAL } from '../lib/network';

export default function Overview() {
  return (
    <div className="space-y-6">
      <div className="text-center py-8">
        <h1 className="text-4xl font-bold mb-3">
          <span className="text-avax-red">Ava</span>ODA
        </h1>
        <p className="text-lg text-gray-300 max-w-2xl mx-auto">
          {IS_LOCAL
            ? 'Local Hardhat demo across two test chains. No real AVAX is used or moved.'
            : 'Avalanche smart contracts and agents that own accounts on other chains, with every signature verified on-chain and no bridge.'}
        </p>
      </div>

      {/* Flow Diagram */}
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-6 text-center">How It Works</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { step: '1', title: IS_LOCAL ? 'Request on local host' : 'Request on Avalanche', desc: 'Owner calls requestSignature(). Contract derives address, builds the EIP-1559 tx hash on-chain, and emits SigRequested.', color: 'text-avax-red' },
            { step: '2', title: 'Signer Signs', desc: 'Off-chain signer reads the request, re-derives everything, signs the stored hash with the derived key, and calls finalizeSignature().', color: 'text-yellow-400' },
            { step: '3', title: IS_LOCAL ? 'Host chain verifies' : 'Avalanche verifies', desc: 'Contract runs ecrecover and only accepts the signature if it recovers to the derived address. Emits SigCompleted.', color: 'text-green-400' },
            { step: '4', title: 'Relayer Broadcasts', desc: 'Relayer rebuilds the signed tx from on-chain data, tops up gas if needed (capped), and broadcasts to the destination chain.', color: 'text-blue-400' },
          ].map(({ step, title, desc, color }) => (
            <div key={step} className="relative">
              <div className="bg-avax-darker/50 rounded-lg p-4 h-full border border-avax-border/50">
                <div className={`text-3xl font-bold ${color} mb-2`}>{step}</div>
                <h3 className="font-semibold text-white mb-2">{title}</h3>
                <p className="text-sm text-gray-400">{desc}</p>
              </div>
              {step !== '4' && (
                <div className="hidden md:block absolute top-1/2 -right-3 text-gray-600 text-xl">→</div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Why Avalanche */}
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4">{IS_LOCAL ? 'Local demo network' : 'Why Avalanche?'}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(IS_LOCAL
            ? [
                { title: 'Host chain', desc: 'MetaMask connects to local Hardhat at 127.0.0.1:8545 (chain ID 31337).' },
                { title: 'Destination chain', desc: 'The relayer broadcasts to the second local Hardhat node at 127.0.0.1:8546 (chain ID 31338).' },
                { title: 'No real funds', desc: 'Local AVAX is test data held only in the local Hardhat ledgers.' },
                { title: 'Local activity', desc: 'Requests, signatures, and transfers are visible in Tracker and Activity.' },
              ]
            : [
            { title: '~1-2s Finality', desc: 'Requests finalize in seconds, not minutes. Faster derived-authority flows.' },
            { title: 'Low Fees', desc: 'Each request costs ~0.001 AVAX. Thousands of derived signatures per dollar.' },
            { title: 'Core Wallet', desc: 'Native Avalanche wallet support with clean EVM integration.' },
            { title: 'Avalanche L1 Roadmap', desc: 'Future: deploy the signer contract on a custom Avalanche L1 with Interchain Messaging for native cross-chain authority.' },
            ]).map(({ title, desc }) => (
            <div key={title} className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50">
              <h3 className="font-medium text-avax-red mb-1">{title}</h3>
              <p className="text-sm text-gray-400">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
