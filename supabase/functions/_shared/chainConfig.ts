
// Unified chain configuration for all API services
// NOTE on `etherscan`: this used to be a per-chain domain (api.basescan.org,
// api.bscscan.com, ...). Those V1 endpoints were deprecated 2025-08-15.
// Etherscan's V2 API unifies all chains behind https://api.etherscan.io/v2/api
// with a `chainid` query param — that's why `goplus` (the numeric EVM chain
// ID) is reused for `chainid` in etherscanAPI.ts instead of a per-chain URL.
//
// `coingeckoPlatform` is CoinGecko's own "asset platform" id for the
// /coins/{platform}/contract/{address} endpoint. It is NOT the same slug
// system as `gecko` (GeckoTerminal's network id) — the two products use
// different slugs for the same chains (e.g. bsc vs binance-smart-chain,
// arbitrum vs arbitrum-one). Both were verified live 2026-09-14.
export const CHAIN_MAP = {
  ethereum: {
    name: 'Ethereum',
    tag: 'ETH', // the network label on a token card (symbol below is the chain's gas coin)
    moralis: '0x1',
    goplus: '1',
    gecko: 'eth',
    coingeckoPlatform: 'ethereum',
    etherscan: 'https://api.etherscan.io',
    symbol: 'ETH',
    isEVM: true
  },
  bsc: {
    name: 'BNB Chain',
    tag: 'BNB',
    moralis: '0x38',
    goplus: '56',
    gecko: 'bsc',
    coingeckoPlatform: 'binance-smart-chain',
    etherscan: 'https://api.bscscan.com',
    symbol: 'BNB',
    isEVM: true
  },
  arbitrum: {
    name: 'Arbitrum',
    tag: 'ARB',
    moralis: '0xa4b1',
    goplus: '42161',
    gecko: 'arbitrum',
    coingeckoPlatform: 'arbitrum-one',
    etherscan: 'https://api.arbiscan.io',
    symbol: 'ETH',
    isEVM: true
  },
  optimism: {
    name: 'Optimism',
    tag: 'OP',
    moralis: '0xa',
    goplus: '10',
    gecko: 'optimism',
    coingeckoPlatform: 'optimistic-ethereum',
    etherscan: 'https://api-optimistic.etherscan.io',
    symbol: 'ETH',
    isEVM: true
  },
  base: {
    name: 'Base',
    tag: 'BASE',
    moralis: '0x2105',
    goplus: '8453',
    gecko: 'base',
    coingeckoPlatform: 'base',
    etherscan: 'https://api.basescan.org',
    symbol: 'ETH',
    isEVM: true
  },
  polygon: {
    name: 'Polygon',
    tag: 'POL',
    moralis: '0x89',
    goplus: '137',
    gecko: 'polygon_pos',
    coingeckoPlatform: 'polygon-pos',
    etherscan: 'https://api.polygonscan.com',
    symbol: 'MATIC',
    isEVM: true
  },
  solana: {
    name: 'Solana',
    tag: 'SOL',
    moralis: null,
    goplus: null,
    gecko: 'solana',
    coingeckoPlatform: 'solana',
    etherscan: null,
    symbol: 'SOL',
    isEVM: false,
    rpc: 'https://api.mainnet-beta.solana.com'
  }
};

// Check if chain is Solana
export const isSolanaChain = (chainId: string): boolean => {
  return chainId === 'solana' || chainId === 'sol';
};

// Get chain config by moralis chain ID
export const getChainConfigByMoralisId = (chainId: string): any => {
  return Object.values(CHAIN_MAP).find(chain => chain.moralis === chainId);
};

// Get chain config by name
export const getChainConfigByName = (name: string): any => {
  return CHAIN_MAP[name.toLowerCase() as keyof typeof CHAIN_MAP];
};

// Normalize chain ID to moralis format (or 'solana' for Solana)
export const normalizeChainId = (chainId: string): string => {
  // If already in hex format, return as is
  if (chainId.startsWith('0x')) {
    return chainId;
  }
  
  // Handle Solana explicitly
  if (chainId.toLowerCase() === 'solana' || chainId.toLowerCase() === 'sol') {
    return 'solana';
  }
  
  // Convert common formats
  const chainMap: Record<string, string> = {
    '1': '0x1',
    'eth': '0x1',
    'ethereum': '0x1',
    '56': '0x38',
    'bsc': '0x38',
    '137': '0x89',
    'polygon': '0x89',
    '42161': '0xa4b1',
    'arbitrum': '0xa4b1',
    '10': '0xa',
    'optimism': '0xa',
    '8453': '0x2105',
    'base': '0x2105'
  };
  
  return chainMap[chainId.toLowerCase()] || chainId;
};
