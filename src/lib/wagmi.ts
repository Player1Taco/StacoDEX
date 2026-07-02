import { createConfig, http } from "wagmi";
import { injected, walletConnect } from "wagmi/connectors";
import { robinhoodChain, robinhoodTestnet, activeChain, RPC_URL } from "./chains";

const wcId = import.meta.env.VITE_WALLETCONNECT_ID;

export const wagmiConfig = createConfig({
  chains: [robinhoodChain, robinhoodTestnet],
  connectors: [
    injected(),
    ...(wcId
      ? [
          walletConnect({
            projectId: wcId,
            metadata: {
              name: "StacoDEX",
              description: "Stocks & tacos. The degen DEX on Robinhood Chain.",
              url: import.meta.env.VITE_SITE_URL || "https://stacodex.example",
              icons: [],
            },
          }),
        ]
      : []),
  ],
  transports: {
    [robinhoodChain.id]:
      activeChain.id === robinhoodChain.id ? http(RPC_URL) : http(),
    [robinhoodTestnet.id]:
      activeChain.id === robinhoodTestnet.id ? http(RPC_URL) : http(),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
