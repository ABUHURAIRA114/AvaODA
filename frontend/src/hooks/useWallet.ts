import { useState, useEffect, useCallback } from 'react';
import { BrowserProvider, Contract, JsonRpcProvider, formatEther, parseEther, type Signer } from 'ethers';
import {
  HOST_CHAIN_ID,
  HOST_CHAIN_NAME,
  HOST_CHAIN_PARAMS,
} from '../lib/network';

export interface WalletState {
  address: string | null;
  chainId: number | null;
  balance: string;
  balanceError: string | null;
  signer: Signer | null;
  provider: BrowserProvider | null;
  isCore: boolean;
  isConnecting: boolean;
  error: string | null;
}

export function getInjectedWalletProvider(): any | null {
  const injected = (window as any).ethereum;
  if (!injected) return null;
  const providers = Array.isArray(injected.providers) ? injected.providers : [];
  return (
    providers.find((provider: any) => provider.isMetaMask) ||
    providers.find((provider: any) => provider.isAvalanche || provider.isCore) ||
    injected
  );
}

export function getWalletErrorCode(err: any): number | undefined {
  const candidates = [
    err?.code,
    err?.error?.code,
    err?.info?.error?.code,
    err?.cause?.code,
    err?.cause?.error?.code,
  ];
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null || candidate === '') continue;
    const code = Number(candidate);
    if (Number.isInteger(code)) return code;
  }
  return undefined;
}

export function getWalletError(err: any): string {
  const code = getWalletErrorCode(err);
  if (code === 4100) {
    return `MetaMask rejected this site's account authorization (4100). In MetaMask, disconnect ${window.location.origin} from Connected sites, reconnect here, and approve the account shown in the wallet. This is not a balance error.`;
  }
  return err?.message || 'Connection failed';
}

async function requestAuthorizedAccount(ethereum: any): Promise<string> {
  if (ethereum.isMetaMask) {
    try {
      await ethereum.request({
        method: 'wallet_requestPermissions',
        params: [{ eth_accounts: {} }],
      });
    } catch (err: any) {
      const code = Number(err?.code ?? err?.info?.error?.code ?? err?.error?.code);
      if (code !== 4200 && code !== -32601) throw err;
    }
  }

  const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
  const address = accounts?.[0];
  if (!address) throw new Error('No wallet account was authorized for this site.');

  const authorizedAccounts = await ethereum.request({ method: 'eth_accounts' });
  if (!authorizedAccounts?.some((account: string) => account.toLowerCase() === address.toLowerCase())) {
    throw new Error('The selected wallet account is not authorized for this site. Reconnect your wallet and approve account access.');
  }
  return address;
}

export async function getAuthorizedWallet() {
  const ethereum = getInjectedWalletProvider();
  if (!ethereum) throw new Error('No wallet detected. Install Core or MetaMask.');

  const address = await requestAuthorizedAccount(ethereum);

  const provider = new BrowserProvider(ethereum);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== HOST_CHAIN_ID) {
    throw new Error(`Switch MetaMask to ${HOST_CHAIN_NAME} before sending a transaction.`);
  }

  const signer = await provider.getSigner(address);
  return { address, provider, signer };
}

export function useWallet() {
  const [state, setState] = useState<WalletState>({
    address: null,
    chainId: null,
    balance: '',
    balanceError: null,
    signer: null,
    provider: null,
    isCore: false,
    isConnecting: false,
    error: null,
  });

  const updateBalance = useCallback(async (provider: BrowserProvider, address: string) => {
    try {
      const bal = await provider.getBalance(address);
      setState(prev => prev.address?.toLowerCase() === address.toLowerCase()
        ? { ...prev, balance: formatEther(bal), balanceError: null }
        : prev);
    } catch (err: any) {
      setState(prev => prev.address?.toLowerCase() === address.toLowerCase()
        ? { ...prev, balance: '', balanceError: getWalletError(err) }
        : prev);
    }
  }, []);

  const connect = useCallback(async () => {
    const ethereum = getInjectedWalletProvider();
    if (!ethereum) {
      setState(prev => ({ ...prev, error: 'No wallet detected. Install Core or MetaMask.' }));
      return;
    }

    setState(prev => ({ ...prev, isConnecting: true, error: null }));
    try {
      await requestAuthorizedAccount(ethereum);

      try {
        await ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: HOST_CHAIN_PARAMS.chainId }],
        });
      } catch (switchErr: any) {
        if (switchErr.code === 4902) {
          await ethereum.request({
            method: 'wallet_addEthereumChain',
            params: [HOST_CHAIN_PARAMS],
          });
          await ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: HOST_CHAIN_PARAMS.chainId }],
          });
        } else {
          throw switchErr;
        }
      }

      const { address: activeAddress, provider, signer } = await getAuthorizedWallet();
      const isCore = !!ethereum.isAvalanche || !!ethereum.isCore;

      setState({
        address: activeAddress,
        chainId: HOST_CHAIN_ID,
        balance: '',
        balanceError: null,
        signer,
        provider,
        isCore,
        isConnecting: false,
        error: null,
      });
      void updateBalance(provider, activeAddress);
    } catch (err: any) {
      setState(prev => ({
        ...prev,
        isConnecting: false,
        error: getWalletError(err),
      }));
    }
  }, [updateBalance]);

  const disconnect = useCallback(() => {
    setState({
      address: null,
      chainId: null,
      balance: '',
      balanceError: null,
      signer: null,
      provider: null,
      isCore: false,
      isConnecting: false,
      error: null,
    });
  }, []);

  // Listen for account/chain changes
  useEffect(() => {
    const ethereum = getInjectedWalletProvider();
    if (!ethereum) return;

    const handleAccountsChanged = async (accounts: string[]) => {
      if (accounts.length === 0) {
        disconnect();
      } else if (state.provider) {
        try {
          const signer = await state.provider.getSigner(accounts[0]);
          setState(prev => ({
            ...prev,
            address: accounts[0],
            balance: '',
            balanceError: null,
            signer,
            error: null,
          }));
          void updateBalance(state.provider, accounts[0]);
        } catch (err: any) {
          setState(prev => ({
            ...prev,
            address: accounts[0],
            balance: '',
            balanceError: null,
            signer: null,
            error: getWalletError(err),
          }));
        }
      }
    };

    const handleChainChanged = async (chainIdHex: string) => {
      const chainId = Number(chainIdHex);
      if (chainId !== HOST_CHAIN_ID) {
        setState(prev => ({
          ...prev,
          chainId,
          balance: '',
          balanceError: null,
          signer: null,
          provider: null,
          error: `Switch MetaMask to ${HOST_CHAIN_NAME} to use this deployment.`,
        }));
        return;
      }

      if (!state.address) {
        setState(prev => ({ ...prev, chainId }));
        return;
      }

      try {
        const provider = new BrowserProvider(ethereum);
        const signer = await provider.getSigner(state.address);
        setState(prev => ({
          ...prev,
          chainId,
          balance: '',
          balanceError: null,
          signer,
          provider,
          error: null,
        }));
        void updateBalance(provider, state.address);
      } catch (err: any) {
        setState(prev => ({
          ...prev,
          chainId,
          balance: '',
          balanceError: null,
          signer: null,
          provider: null,
          error: getWalletError(err),
        }));
      }
    };

    ethereum.on('accountsChanged', handleAccountsChanged);
    ethereum.on('chainChanged', handleChainChanged);
    return () => {
      ethereum.removeListener('accountsChanged', handleAccountsChanged);
      ethereum.removeListener('chainChanged', handleChainChanged);
    };
  }, [state.address, state.provider, disconnect, updateBalance]);

  return { ...state, connect, disconnect, updateBalance: () => state.provider && state.address && updateBalance(state.provider, state.address) };
}
