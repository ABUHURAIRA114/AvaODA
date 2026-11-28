import { useState } from 'react';
import { useWallet } from './hooks/useWallet';
import Overview from './components/Overview';
import MyAccounts from './components/MyAccounts';
import SendTab from './components/SendTab';
import Tracker from './components/Tracker';
import VaultDemo from './components/VaultDemo';
import Activity from './components/Activity';
import TrustModel from './components/TrustModel';
import { HOST_CHAIN_BADGE } from './lib/network';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'accounts', label: 'My Accounts' },
  { id: 'send', label: 'Send' },
  { id: 'tracker', label: 'Tracker' },
  { id: 'vault', label: 'Vault Demo' },
  { id: 'activity', label: 'Activity' },
  { id: 'trust', label: 'Trust Model' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export default function App() {
  const wallet = useWallet();
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [trackingId, setTrackingId] = useState<string>('');

  const goToTracker = (id: string) => {
    setTrackingId(id);
    setActiveTab('tracker');
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-avax-border bg-avax-dark/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="text-2xl font-bold">
              <span className="text-avax-red">Ava</span>
              <span className="text-white">ODA</span>
            </div>
            {/* <span className="text-xs bg-avax-red/20 text-avax-red px-2 py-0.5  font-medium">
              {HOST_CHAIN_BADGE}
            </span> */}
          </div>
          <div className="flex items-center gap-3">
            {wallet.address ? (
              <div className="flex items-center gap-2">
                <span className={`text-sm ${wallet.balanceError ? 'text-amber-400' : 'text-gray-400'}`}>
                  {wallet.balance
                    ? `${parseFloat(wallet.balance).toFixed(4)} AVAX`
                    : wallet.balanceError ? 'Balance unavailable' : 'Loading balance...'}
                </span>
                <span className="bg-avax-card border border-avax-border px-3 py-1.5 rounded-lg text-sm font-mono">
                  {wallet.isCore && <span className="text-avax-red mr-1">●</span>}
                  {wallet.address.slice(0, 6)}...{wallet.address.slice(-4)}
                </span>
                <button
                  onClick={wallet.disconnect}
                  className="text-xs text-gray-500 hover:text-avax-red transition"
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <button
                onClick={wallet.connect}
                disabled={wallet.isConnecting}
                className="avax-gradient px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition disabled:opacity-50"
              >
                {wallet.isConnecting ? 'Connecting...' : 'Connect Wallet'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Tab Bar */}
      <nav className="border-b border-avax-border bg-avax-darker/50">
        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-3 text-sm font-medium whitespace-nowrap transition border-b-2 ${
                activeTab === tab.id
                  ? 'border-avax-red text-avax-red'
                  : 'border-transparent text-gray-400 hover:text-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Error banner */}
      {wallet.error && (
        <div className="max-w-7xl mx-auto px-4 mt-4">
          <div className="bg-red-900/30 border border-red-700/50 rounded-lg px-4 py-3 text-sm text-red-300">
            {wallet.error}
          </div>
        </div>
      )}
      {wallet.balanceError && wallet.address && (
        <div className="max-w-7xl mx-auto px-4 mt-4">
          <div role="status" className="bg-yellow-900/20 border border-yellow-700/40 rounded-lg px-4 py-3 text-sm text-yellow-300">
            Wallet connected, but the balance could not be loaded: {wallet.balanceError}
          </div>
        </div>
      )}
      {!import.meta.env.VITE_RELAYER_URL && (
        <div className="max-w-7xl mx-auto px-4 mt-4">
          <div role="status" className="bg-yellow-900/20 border border-yellow-700/40 rounded-lg px-4 py-3 text-sm text-yellow-300">
            Frontend preview only: the Fuji signer and relayer/API are not hosted yet. Requests will not be signed or broadcast.
          </div>
        </div>
      )}

      {/* Content */}
      <main className="max-w-7xl mx-auto px-4 py-6 flex-1 w-full">
        {activeTab === 'overview' && <Overview />}
        {activeTab === 'accounts' && <MyAccounts wallet={wallet} />}
        {activeTab === 'send' && <SendTab wallet={wallet} goToTracker={goToTracker} />}
        {activeTab === 'tracker' && <Tracker wallet={wallet} initialId={trackingId} />}
        {activeTab === 'vault' && <VaultDemo wallet={wallet} goToTracker={goToTracker} />}
        {activeTab === 'activity' && <Activity wallet={wallet} onTrackRequest={goToTracker} />}
        {activeTab === 'trust' && <TrustModel />}
      </main>

      {/* Footer */}
      <footer className="border-t border-avax-border py-4 text-center text-xs text-gray-500">
        AvaSODA — {HOST_CHAIN_BADGE} | Demo — Single Operator Trust Model |{' '}
        <a href="https://github.com/derek2403/frontier" target="_blank" rel="noopener noreferrer" className="text-avax-red hover:underline">
          Inspired by SODA
        </a>
      </footer>
    </div>
  );
}
