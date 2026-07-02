/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ROUTER_ADDRESS: string;
  readonly VITE_FACTORY_ADDRESS: string;
  readonly VITE_WETH_ADDRESS: string;
  readonly VITE_USDG_ADDRESS: string;
  readonly VITE_EXPLORER_URL: string;
  readonly VITE_SITE_URL: string;
  readonly VITE_CHAIN_ID: string;
  readonly VITE_RPC_URL: string;
  readonly VITE_WALLETCONNECT_ID: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
