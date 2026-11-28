import { useEffect, useState } from 'react';
import { Contract, ContractFactory, JsonRpcProvider, parseEther } from 'ethers';
import { getChainById, quoteGas } from '@avasoda/sdk';
import { getAuthorizedWallet, getWalletError, getWalletErrorCode, type WalletState } from '../hooks/useWallet';
import { fetchConfig, fundLocalDerivedAddress } from '../lib/api';
import VaultDemoAbi from '@shared/abi/VaultDemo.json';
import VaultBytecodeJson from '@shared/bytecode/VaultDemo.json';
import SodaSignerAbi from '@shared/abi/SodaSigner.json';
import { DEFAULT_DEST_CHAIN_ID, IS_LOCAL } from '../lib/network';

interface Props {
  wallet: WalletState;
  goToTracker: (id: string) => void;
}

export default function VaultDemo({ wallet, goToTracker }: Props) {
  // Deploy form
  const [allowedRecipient, setAllowedRecipient] = useState('');
  const [maxPerReq, setMaxPerReq] = useState('0.005');
  const [cooldownSec, setCooldownSec] = useState('30');
  const [deploying, setDeploying] = useState(false);

  // Deployed vault
  const [vaultAddr, setVaultAddr] = useState(localStorage.getItem('avasoda.vault') || '');
  const [vaultDerived, setVaultDerived] = useState('');
  const [fundAmount, setFundAmount] = useState('0.01');

  // Actions
  const [revertMsg, setRevertMsg] = useState('');
  const [payResult, setPayResult] = useState('');
  const [error, setError] = useState('');
  const [acting, setActing] = useState(false);

  useEffect(() => {
    if (!vaultAddr || !wallet.signer) return;
    const vault = new Contract(vaultAddr, VaultDemoAbi as any, wallet.signer);
    Promise.all([
      vault.vaultAddress('0x' + '00'.repeat(32)),
      vault.allowedRecipient(),
    ])
      .then(([derived, recipient]) => {
        setVaultDerived(derived);
        setAllowedRecipient(recipient);
      })
      .catch((err: any) => setError(err.message || 'Failed to load vault state'));
  }, [vaultAddr, wallet.signer]);

  const handleDeploy = async () => {
    if (!wallet.address) return;
    setDeploying(true);
    setError('');
    try {
      const deployment = await fetchConfig();
      if (!deployment?.sodaSigner) throw new Error('No deployment config');

      const { address: owner, provider, signer } = await getAuthorizedWallet();
      if (await provider.getCode(deployment.sodaSigner) === '0x') {
        throw new Error('SodaSigner is not deployed at the configured address on this network.');
      }
      const factory = new ContractFactory(VaultDemoAbi as any, VaultBytecodeJson.bytecode, signer);
      const vault = await factory.deploy(
        deployment.sodaSigner,
        owner,
        allowedRecipient || owner,
        parseEther(maxPerReq),
        BigInt(cooldownSec)
      );
      await vault.waitForDeployment();
      const addr = await vault.getAddress();
      setVaultAddr(addr);
      localStorage.setItem('avasoda.vault', addr);

      const vaultContract = new Contract(addr, VaultDemoAbi as any, signer);
      const derived = await vaultContract.vaultAddress('0x' + '00'.repeat(32));
      setVaultDerived(derived);
    } catch (err: any) {
      const code = getWalletErrorCode(err);
      setError(
        code === 4100
          ? getWalletError(err)
          : err.reason || err.message || 'Deploy failed'
      );
    } finally {
      setDeploying(false);
    }
  };

  const handleFund = async () => {
    if (!wallet.address || !vaultAddr) return;
    setActing(true);
    try {
      const { signer } = await getAuthorizedWallet();
      const tx = await signer.sendTransaction({ to: vaultAddr, value: parseEther(fundAmount) });
      await tx.wait();
      setPayResult(`Funded vault with ${fundAmount} AVAX`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActing(false);
    }
  };

  const handleFundDerived = async () => {
    if (!wallet.address || !vaultDerived) return;
    setActing(true);
    setError('');
    try {
      if (IS_LOCAL) {
        await fundLocalDerivedAddress(vaultDerived);
      } else {
        const { signer } = await getAuthorizedWallet();
        const tx = await signer.sendTransaction({
          to: vaultDerived,
          value: parseEther('0.01'),
        });
        await tx.wait();
      }
      setPayResult('Funded vault-derived address with 0.01 AVAX');
    } catch (err: any) {
      setError(err.reason || err.message || 'Derived-address funding failed');
    } finally {
      setActing(false);
    }
  };

  const handlePay = async (toAllowed: boolean) => {
    if (!wallet.address || !vaultAddr) return;
    setActing(true);
    setRevertMsg('');
    setPayResult('');
    setError('');
    try {
      const deployment = await fetchConfig();
      const { signer } = await getAuthorizedWallet();
      const vault = new Contract(vaultAddr, VaultDemoAbi as any, signer);
      const recipient = toAllowed
        ? await vault.allowedRecipient()
        : '0x000000000000000000000000000000000000dEaD';
      const chain = getChainById(DEFAULT_DEST_CHAIN_ID);
      if (!chain) throw new Error('Destination chain configuration missing');
      const q = await quoteGas(new JsonRpcProvider(chain.rpc));

      if (!toAllowed) {
        // Use staticCall to show revert reason without spending gas
        try {
          await vault.pay.staticCall(recipient, parseEther('0.001'), DEFAULT_DEST_CHAIN_ID, 21000, q.maxFeePerGas, q.maxPriorityFeePerGas);
          setPayResult('Unexpected: call did not revert');
        } catch (err: any) {
          const reason = err.reason || err.revert?.args?.[0] || err.shortMessage || err.message || 'Unknown revert';
          setRevertMsg(reason);
        }
      } else {
        const tx = await vault.pay(recipient, parseEther('0.001'), DEFAULT_DEST_CHAIN_ID, 21000, q.maxFeePerGas, q.maxPriorityFeePerGas);
        const receipt = await tx.wait();
        const event = receipt.logs
          .map((l: any) => { try { return vault.interface.parseLog(l); } catch { return null; } })
          .find((p: any) => p?.name === 'VaultPayRequested');
        if (event) {
          setPayResult(`VaultPayRequested #${event.args.requestId}`);
          goToTracker(event.args.requestId.toString());
        }
      }
    } catch (err: any) {
      setError(err.reason || err.message || 'Pay failed');
    } finally {
      setActing(false);
    }
  };

  if (!wallet.address) {
    return (
      <div className="card-glass rounded-xl p-8 text-center">
        <p className="text-gray-400">Connect your wallet to try the Vault Demo.</p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="card-glass rounded-xl p-6">
        <h2 className="text-xl font-semibold mb-2">Vault Demo</h2>
        <p className="text-sm text-gray-400 mb-6">
          A smart contract that owns a derived address and can only ever pay one recorded recipient.
          Requests to anyone else revert on {IS_LOCAL ? 'the local host chain' : 'Avalanche'} <strong>before any signature exists</strong>.
        </p>

        {!vaultAddr ? (
          <div className="space-y-4">
            <div>
              <label className="text-xs text-gray-400 block mb-1">Allowed Recipient (leave empty = your address)</label>
              <input value={allowedRecipient} onChange={(e) => setAllowedRecipient(e.target.value)}
                placeholder="0x..." className="w-full bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm font-mono text-gray-200 focus:border-avax-red outline-none" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Max Per Request (AVAX)</label>
                <input value={maxPerReq} onChange={(e) => setMaxPerReq(e.target.value)}
                  className="w-full bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm text-gray-200 focus:border-avax-red outline-none" />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Cooldown (seconds)</label>
                <input value={cooldownSec} onChange={(e) => setCooldownSec(e.target.value)}
                  className="w-full bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm text-gray-200 focus:border-avax-red outline-none" />
              </div>
            </div>
            <button onClick={handleDeploy} disabled={deploying}
              className="w-full avax-gradient px-4 py-3 rounded-lg font-medium hover:opacity-90 transition disabled:opacity-50">
              {deploying ? 'Deploying Vault...' : 'Create Vault'}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-avax-darker/50 rounded-lg p-4 border border-avax-border/50 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Vault Contract</span><span className="font-mono text-xs">{vaultAddr.slice(0,14)}...</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Vault Derived Addr</span><span className="font-mono text-xs text-avax-red">{vaultDerived.slice(0,14)}...</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Allowed Recipient</span><span className="font-mono text-xs">{(allowedRecipient || wallet.address!).slice(0,14)}...</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Max/Request</span><span>{maxPerReq} AVAX</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Cooldown</span><span>{cooldownSec}s</span></div>
            </div>

            <div className="flex gap-2">
              <input value={fundAmount} onChange={(e) => setFundAmount(e.target.value)} placeholder="AVAX"
                className="flex-1 bg-avax-darker border border-avax-border rounded-lg px-3 py-2 text-sm text-gray-200 focus:border-avax-red outline-none" />
              <button onClick={handleFund} disabled={acting}
                className="bg-avax-card border border-avax-border px-4 py-2 rounded-lg text-sm hover:bg-avax-border transition disabled:opacity-50">
                Fund Vault
              </button>
              <button onClick={handleFundDerived} disabled={acting || !vaultDerived}
                className="bg-avax-card border border-avax-red/40 px-4 py-2 rounded-lg text-sm hover:bg-avax-border transition disabled:opacity-50">
                Fund Derived Address
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <button onClick={() => handlePay(true)} disabled={acting}
                className="bg-green-700/30 border border-green-600/50 px-4 py-3 rounded-lg text-sm font-medium text-green-300 hover:bg-green-700/50 transition disabled:opacity-50">
                Pay Allowed Recipient ✓
              </button>
              <button onClick={() => handlePay(false)} disabled={acting}
                className="bg-red-700/30 border border-red-600/50 px-4 py-3 rounded-lg text-sm font-medium text-red-300 hover:bg-red-700/50 transition disabled:opacity-50">
                Try Wrong Recipient ✗
              </button>
            </div>

            {payResult && (
              <div className="bg-green-900/20 border border-green-700/30 rounded-lg px-4 py-3 text-sm text-green-300">
                {payResult}
              </div>
            )}

            {revertMsg && (
              <div className="bg-red-900/30 border border-red-600/50 rounded-xl px-5 py-4 text-center">
                <div className="text-2xl mb-2">🛡️</div>
                <div className="text-lg font-bold text-red-400 mb-1">Transaction Refused</div>
                <div className="text-red-300 font-mono text-sm mb-2">"{revertMsg}"</div>
                <div className="text-xs text-gray-400">
                  Refused on {IS_LOCAL ? 'the local host chain' : 'Avalanche'} before any signature existed.
                  The signer never saw this request.
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="bg-red-900/30 border border-red-700/50 rounded-lg px-3 py-2 text-sm text-red-300 mt-4">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
