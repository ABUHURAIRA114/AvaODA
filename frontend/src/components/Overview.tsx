import { IS_LOCAL } from '../lib/network';

const STEPS = [
  { step: '1', title: IS_LOCAL ? 'Request on local host' : 'Request on Avalanche', desc: 'Owner calls requestSignature(). Contract derives address, builds the EIP-1559 tx hash on-chain, and emits SigRequested.', color: 'text-avax-red' },
  { step: '2', title: 'Signer Signs', desc: 'Off-chain signer reads the request, re-derives everything, signs the stored hash with the derived key, and calls finalizeSignature().', color: 'text-yellow-400' },
  { step: '3', title: IS_LOCAL ? 'Host chain verifies' : 'Avalanche verifies', desc: 'Contract runs ecrecover and only accepts the signature if it recovers to the derived address. Emits SigCompleted.', color: 'text-green-400' },
  { step: '4', title: 'Relayer Broadcasts', desc: 'Relayer rebuilds the signed tx from on-chain data, tops up gas if needed (capped), and broadcasts to the destination chain.', color: 'text-blue-400' },
];

const INCIDENTS = [
  { name: 'Kelp DAO', date: 'Apr 2026', loss: '~$292M', what: 'Attackers forged a cross-chain message and released 116,500 rsETH, about 18% of the token’s supply. The bridge relied on a single verifier.', url: 'https://www.coindesk.com/tech/2026/04/19/2026-s-biggest-crypto-exploit-kelp-dao-hit-for-usd292-million-with-wrapped-ether-stranded-across-20-chains' },
  { name: 'Verus bridge', date: '2026', loss: '$11.58M+', what: 'A fake cross-chain transfer message let a hacker move funds out of the Ethereum bridge.', url: 'https://cointelegraph.com/news/verus-ethereum-bridge-reportedly-exploited-for-millions' },
  { name: 'Taiko bridge', date: 'Jun 2026', loss: '~$1.7M', what: 'Forged cross-chain proofs made fake withdrawals look real on Ethereum. The network had to be halted.', url: 'https://www.coindesk.com/tech/2026/06/22/taiko-halts-its-ethereum-layer-2-network-after-a-bridge-exploit-token-dives-10' },
];

const VIDEOS = [
  { id: 'hV7JuhA3_Y4', title: 'This Hack Just Broke DeFi… And Exposed Everything' },
  { id: 'kByRrUsnoTE', title: 'KelpDAO’s hack triggered a DeFi run on the bank, and the contagion is still spreading' },
  { id: 'fAgKB4Nr_m0', title: 'KelpDAO exploit submerges Aave (Galaxy Grid)' },
];

const PARTS = [
  { title: 'SodaSigner contract', desc: 'The coordinator on Avalanche. Derives addresses, enforces chain, gas and fee limits, builds the unsigned EIP-1559 transaction, and verifies signatures with ecrecover. Unclaimed fees on expired requests can be reclaimed.' },
  { title: 'Signer service', desc: 'Watches for requests, rebuilds everything itself, and refuses anything expired, over the value limit, on a blocked chain, or with a mismatched hash. Then signs and calls finalizeSignature().' },
  { title: 'Relayer', desc: 'Sends the signed transaction to the destination chain and tracks it until confirmed. Gas top-ups are capped per request and per day. Exposes a REST API used by the Tracker.' },
  { title: 'Vault contract', desc: 'A contract that owns a derived address and can only spend by its own rules: one allowed recipient, a per-payment cap, and a cooldown. A bad payment is rejected before any signature request exists.' },
  { title: 'SDK', desc: 'TypeScript derivation and EIP-1559 encoding that match the contract exactly, so every layer can double-check the others.' },
  { title: 'Frontend', desc: 'My Accounts shows your derived address, Send creates a request, Tracker follows it to the destination chain, and Vault Demo shows the rules in action.' },
];

const GUARANTEED = [
  'Every derived address is deterministic and can be recomputed by anyone.',
  'The exact transaction hash is fixed on-chain before signing.',
  'Signatures that don’t match the derived address are rejected.',
  'Vault rules run before a request is created.',
  'Every request, signature and refund is auditable from events.',
];

const TRUSTED = [
  'One operator holds the group key and could sign outside the contract.',
  'The relayer and sponsor wallet are centralized (they can delay, not forge).',
  'No key rotation or timelock yet. This is a testnet proof of concept.',
];

const ROADMAP = [
  ['Threshold ECDSA', 'no single key holder'],
  ['TEE signing', 'key hidden from the operator'],
  ['Bonded operators', 'cheating costs collateral'],
  ['Timelocked admin', 'changes are announced first'],
  ['Avalanche L1 + Interchain Messaging', 'native cross-chain authority'],
];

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

      {/* Problem + Solution */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card-glass rounded-xl p-6">
          <h2 className="text-xl font-semibold mb-3 text-yellow-400">The problem</h2>
          <p className="text-white font-medium">
            Contracts and AI agents on Avalanche can’t act on other chains without giving up control.
          </p>
          <p className="text-gray-300 mt-2 text-sm">
            Users, liquidity and apps are spread across Ethereum, Base and other chains. To reach them today, you pick one:
          </p>
          <ul className="mt-3 space-y-2 text-sm text-gray-300 list-disc pl-5">
            <li><span className="text-white">A bridge.</span> Lock assets on one side and trust a third party to mint on the other. Bridges are the biggest source of stolen funds in crypto.</li>
            <li><span className="text-white">A secret key on a server.</span> Simple, but one leak empties everything.</li>
            <li><span className="text-white">A person approving every payment.</span> Safe, but it defeats the point of automation.</li>
          </ul>
          <p className="text-gray-300 mt-3 text-sm">
            None of these can enforce rules like “only pay this person, up to this amount.”
          </p>
        </div>
        <div className="card-glass rounded-xl p-6">
          <h2 className="text-xl font-semibold mb-3 text-avax-red">Our solution</h2>
          <p className="text-white font-medium">
            AvaODA gives every Avalanche account or contract its own address on other chains, without keeping a private key inside the contract.
          </p>
          <p className="text-gray-300 mt-2 text-sm">
            That address can only sign when the Avalanche contract approves. From the user’s side:
          </p>
          <ul className="mt-3 space-y-2 text-sm text-gray-300 list-disc pl-5">
            <li>Sign one request on Avalanche saying what to send and where.</li>
            <li>A signer approves it, and the Avalanche contract checks the signature belongs to that address.</li>
            <li>The payment lands on the other chain, sent from that address.</li>
          </ul>
          <p className="text-gray-300 mt-3 text-sm">
            The owner can be a person or a smart contract, so a vault or agent can hold funds on other chains with rules
            (allowed recipient, limit, cooldown) enforced on-chain. Every action leaves an Avalanche transaction behind
            it, so the audit trail is complete. No bridge.
          </p>
        </div>
      </div>

      {/* Real incidents */}
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-1">This is happening right now</h2>
        <p className="text-sm text-gray-400 mb-4">
          Here are some examples of global issues happening right now because of this problem. By June 2026, bridge
          attacks had already drained $340.7 million across 14 major exploits this year.{' '}
          <a href="https://www.dextools.io/news/crypto-bridge-hacks-340-million-2026-peckshield-alert-june-2026" target="_blank" rel="noreferrer" className="text-avax-red hover:underline">Source</a>
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {INCIDENTS.map(({ name, date, loss, what, url }) => (
            <a key={name} href={url} target="_blank" rel="noreferrer" className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50 hover:border-avax-red/60 block">
              <div className="flex items-baseline justify-between mb-1">
                <h3 className="font-medium text-white">{name}</h3>
                <span className="text-yellow-400 font-semibold">{loss}</span>
              </div>
              <div className="text-xs text-gray-500 mb-2">{date}</div>
              <p className="text-sm text-gray-400">{what}</p>
            </a>
          ))}
        </div>
        <p className="text-sm text-gray-400 mt-4">
          The Kelp DAO hack spread beyond one bridge. More than $13 billion left DeFi platforms in the two days after it.
          Older cases tell the same story: Ronin (~$625M, stolen keys), Wormhole (~$325M) and Nomad (~$190M).
        </p>

        <h3 className="font-medium text-white mt-6 mb-3">Watch it happen</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {VIDEOS.map(({ id, title }) => (
            <div key={id}>
              <div className="aspect-video rounded-lg overflow-hidden border border-avax-border/50 bg-black">
                <iframe
                  className="w-full h-full"
                  src={`https://www.youtube-nocookie.com/embed/${id}`}
                  title={title}
                  loading="lazy"
                  allow="accelerometer; encrypted-media; picture-in-picture"
                  allowFullScreen
                />
              </div>
              <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer" className="text-xs text-gray-400 hover:text-white mt-2 block">
                {title}
              </a>
            </div>
          ))}
        </div>

        <p className="text-sm text-gray-300 mt-6">
          AvaODA has no bridge and no pool of locked funds to drain, and every signature is checked on-chain before
          anything is sent. The remaining risk is the signer key, which is why threshold signing is our next step.
        </p>
      </div>

      {/* Flow Diagram */}
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-6 text-center">How It Works</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {STEPS.map(({ step, title, desc, color }) => (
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
        <p className="text-sm text-gray-400 mt-5 text-center max-w-3xl mx-auto">
          Each address is derived as <code className="text-gray-200">P + t·G</code>, where P is the group public key
          and t is a tweak hashed from the chain, contract, owner and path. Anyone can recompute it.
        </p>
      </div>

      {/* What's inside */}
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4">What’s Inside</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PARTS.map(({ title, desc }) => (
            <div key={title} className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50">
              <h3 className="font-medium text-avax-red mb-1">{title}</h3>
              <p className="text-sm text-gray-400">{desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Trust */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card-glass rounded-xl p-6">
          <h2 className="text-xl font-semibold mb-3 text-green-400">Guaranteed on-chain</h2>
          <ul className="space-y-2 text-sm text-gray-300 list-disc pl-5">
            {GUARANTEED.map((g) => <li key={g}>{g}</li>)}
          </ul>
        </div>
        <div className="card-glass rounded-xl p-6">
          <h2 className="text-xl font-semibold mb-3 text-yellow-400">Still trusted today</h2>
          <ul className="space-y-2 text-sm text-gray-300 list-disc pl-5">
            {TRUSTED.map((t) => <li key={t}>{t}</li>)}
          </ul>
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
              ]
          ).map(({ title, desc }) => (
            <div key={title} className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50">
              <h3 className="font-medium text-avax-red mb-1">{title}</h3>
              <p className="text-sm text-gray-400">{desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Roadmap */}
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4">What’s Next</h2>
        <ul className="divide-y divide-avax-border/50">
          {ROADMAP.map(([what, why]) => (
            <li key={what} className="flex flex-col sm:flex-row sm:justify-between gap-1 py-2 text-sm">
              <span className="text-white">{what}</span>
              <span className="text-gray-400">{why}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}