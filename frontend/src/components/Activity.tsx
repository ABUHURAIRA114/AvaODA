import { useState, useEffect } from 'react';
import type { WalletState } from '../hooks/useWallet';
import { getSodaContract } from '../lib/api';
import { IS_LOCAL } from '../lib/network';

interface Props {
  wallet: WalletState;
  onTrackRequest: (id: string) => void;
}

interface EventItem {
  name: string;
  id: string;
  owner?: string;
  derived?: string;
  blockNumber: number;
  txHash: string;
}

export default function Activity({ wallet, onTrackRequest }: Props) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const soda = await getSodaContract();
        const latest = await soda.runner?.provider?.getBlockNumber();
        if (!latest) return;
        const from = Math.max(0, latest - 500);
        const [reqLogs, compLogs] = await Promise.all([
          soda.queryFilter(soda.filters.SigRequested(), from, latest),
          soda.queryFilter(soda.filters.SigCompleted(), from, latest),
        ]);

        if (cancelled) return;
        const items: EventItem[] = [];
        for (const log of reqLogs) {
          const args = (log as any).args;
          items.push({
            name: 'SigRequested',
            id: args.id?.toString() || '',
            owner: args.owner,
            derived: args.derived,
            blockNumber: log.blockNumber,
            txHash: log.transactionHash,
          });
        }
        for (const log of compLogs) {
          const args = (log as any).args;
          items.push({
            name: 'SigCompleted',
            id: args.id?.toString() || '',
            derived: args.derived,
            blockNumber: log.blockNumber,
            txHash: log.transactionHash,
          });
        }
        items.sort((a, b) => b.blockNumber - a.blockNumber);
        setEvents(items.slice(0, 50));
      } catch (err) {
        console.warn('Activity load error:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
    const interval = setInterval(load, 10000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  return (
    <div className="card-glass rounded-xl p-6">
      <h2 className="text-xl font-semibold mb-4">Activity Feed</h2>
      {loading ? (
        <div className="animate-pulse space-y-2">
          {[1,2,3].map(i => <div key={i} className="h-10 bg-avax-border/20 rounded" />)}
        </div>
      ) : events.length === 0 ? (
        <p className="text-gray-500 text-sm">No recent events found.</p>
      ) : (
        <div className="space-y-2">
          {events.map((ev, i) => (
            <div key={`${ev.txHash}-${i}`} className="bg-avax-darker/50 rounded-lg p-3 border border-avax-border/50 flex items-center gap-3 text-sm">
              <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                ev.name === 'SigCompleted' ? 'bg-green-900/30 text-green-400' : 'bg-blue-900/30 text-blue-400'
              }`}>
                {ev.name === 'SigCompleted' ? '✓ Completed' : '→ Requested'}
              </span>
              <button
                onClick={() => onTrackRequest(ev.id)}
                className="text-gray-400 hover:text-white"
              >
                #{ev.id} · Track
              </button>
              <span className="text-gray-600 text-xs">block {ev.blockNumber}</span>
              <span className="flex-1" />
              {IS_LOCAL ? (
                <span className="text-xs text-gray-500 font-mono">{ev.txHash.slice(0, 10)}...</span>
              ) : (
                <a href={`https://testnet.snowtrace.io/tx/${ev.txHash}`} target="_blank" rel="noopener noreferrer"
                  className="text-xs text-avax-red hover:underline">
                  Snowtrace →
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
