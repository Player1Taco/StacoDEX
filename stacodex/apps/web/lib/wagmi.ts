import { createConfig, http } from "wagmi";
import { injected, walletConnect } from "wagmi/connectors";
import { robinhoodChain, robinhoodTestnet, activeChain, RPC_URL } from "./chains";

const wcId = process.env.NEXT_PUBLIC_WALLETCONNECT_ID;

// Both chains registered CONCRETELY. A computed key over the activeChain
// union ({ [activeChain.id]: … }) degrades transports to { [x: number]: … },
// which collapses the whole Config type — and with it every write hook's
// inference. Literal ids keep the config, and therefore Register, precise.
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
              url: process.env.NEXT_PUBLIC_SITE_URL || "https://stacodex.example",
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
  ssr: true,
});

// Register the config so wagmi hooks infer chain/account across the app —
// without this, writeContractAsync's types demand explicit chain + account.
declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
