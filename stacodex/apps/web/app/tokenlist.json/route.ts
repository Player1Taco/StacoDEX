import { WETH, USDG, SITE_URL } from "@/lib/addresses";
import { CHAIN_ID } from "@/lib/chains";

export const dynamic = "force-dynamic";

export async function GET() {
  const tokens = [
    {
      chainId: CHAIN_ID,
      address: WETH,
      symbol: "WETH",
      name: "Wrapped Ether",
      decimals: 18,
    },
    ...(USDG
      ? [
          {
            chainId: CHAIN_ID,
            address: USDG,
            symbol: "USDG",
            name: "Global Dollar",
            decimals: 6,
          },
        ]
      : []),
  ];

  const list = {
    name: "StacoDEX Default List",
    timestamp: new Date().toISOString(),
    version: { major: 1, minor: 0, patch: 0 },
    keywords: ["stacodex", "robinhood chain", "default"],
    logoURI: `${SITE_URL}/icon.svg`,
    tokens,
  };
  return Response.json(list);
}
