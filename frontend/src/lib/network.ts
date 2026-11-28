export const IS_LOCAL = import.meta.env.VITE_DEPLOYMENT_NETWORK === 'local';

export const HOST_CHAIN_ID = IS_LOCAL ? 31337 : 43113;
export const HOST_CHAIN_NAME = IS_LOCAL ? 'AvaSODA Local Hardhat' : 'Avalanche Fuji Testnet';
export const HOST_CHAIN_BADGE = IS_LOCAL ? 'LOCAL DEMO · NO REAL AVAX' : 'Fuji Testnet';
export const DEFAULT_DEST_CHAIN_ID = IS_LOCAL ? 31338 : 43113;

export const HOST_CHAIN_PARAMS = IS_LOCAL
  ? {
      chainId: '0x7a69',
      chainName: HOST_CHAIN_NAME,
      nativeCurrency: { name: 'Local AVAX', symbol: 'AVAX', decimals: 18 },
      rpcUrls: ['http://127.0.0.1:8545'],
    }
  : {
      chainId: '0xA869',
      chainName: HOST_CHAIN_NAME,
      nativeCurrency: { name: 'AVAX', symbol: 'AVAX', decimals: 18 },
      rpcUrls: ['https://api.avax-test.network/ext/bc/C/rpc'],
      blockExplorerUrls: ['https://testnet.snowtrace.io'],
    };

export const DESTINATION_CHAINS = IS_LOCAL
  ? [{ key: 'local-dest', chainId: 31338, label: 'Local destination (Hardhat)' }]
  : [
      { key: 'fuji', chainId: 43113, label: 'Avalanche Fuji (self-destination)' },
      { key: 'base-sepolia', chainId: 84532, label: 'Base Sepolia' },
    ];

export const ACCOUNT_DESTINATIONS = IS_LOCAL
  ? [{ key: 'local-dest', chainId: 31338, name: 'Local destination (Hardhat)', explorer: '' }]
  : [
      { key: 'fuji', chainId: 43113, name: 'Avalanche Fuji', explorer: 'https://testnet.snowtrace.io' },
      { key: 'base-sepolia', chainId: 84532, name: 'Base Sepolia', explorer: 'https://sepolia.basescan.org' },
    ];
