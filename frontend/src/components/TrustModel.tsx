export default function TrustModel() {
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-4 text-avax-red">Security & Trust Model</h2>

        <div className="space-y-4">
          <div className="bg-green-900/20 border border-green-700/30 rounded-lg p-4">
            <h3 className="font-semibold text-green-400 mb-2">✓ What IS guaranteed on-chain</h3>
            <ul className="text-sm text-gray-300 space-y-1 list-disc list-inside">
              <li>Every derived address is deterministically computed from the owner and group public key via ecrecover.</li>
              <li>The contract only accepts a signature that recovers to the derived address (finalizeSignature ecrecover check).</li>
              <li>The on-chain txHash matches the exact destination EIP-1559 transaction built on-chain from the request parameters.</li>
              <li>VaultDemo rules (recipient, cap, cooldown) are enforced before any signature is requested.</li>
              <li>All requests and signatures are logged as events — a full public audit trail.</li>
              <li>Fee reclaim is available after request expiry, and admin cannot withdraw locked fees.</li>
            </ul>
          </div>

          <div className="bg-red-900/20 border border-red-700/30 rounded-lg p-4">
            <h3 className="font-semibold text-red-400 mb-2">⚠ What DEPENDS on the operator</h3>
            <ul className="text-sm text-gray-300 space-y-1 list-disc list-inside">
              <li>The signer service is a <strong>single operator</strong> holding the group private key.</li>
              <li>The operator could sign off-contract transactions for any derived address (i.e., bypass the contract entirely).</li>
              <li>The contract guarantees a correct request→signature link and audit trail — it does NOT prevent a dishonest operator.</li>
              <li>The relayer's gas top-up is a capped demo feature from a single sponsor wallet.</li>
            </ul>
          </div>

          <div className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50">
            <h3 className="font-semibold text-gray-200 mb-2">Roadmap to trust minimization</h3>
            <ul className="text-sm text-gray-400 space-y-1 list-disc list-inside">
              <li><strong>Threshold ECDSA (t-of-n):</strong> Replace the single key with a distributed key generation scheme where t out of n operators must cooperate.</li>
              <li><strong>TEEs (Trusted Execution Environments):</strong> Run the signer in Intel SGX or ARM TrustZone so even the operator cannot extract the key.</li>
              <li><strong>Bonded operators:</strong> Require operators to stake collateral that is slashed if off-contract signatures are detected.</li>
              <li><strong>Timelocked admin:</strong> Add a governance timelock to group key rotation, chain configuration, and fee changes.</li>
              <li><strong>Avalanche L1 deployment:</strong> Deploy the signer contract on a custom Avalanche L1 using Interchain Messaging (ICM) for native cross-chain authority.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
