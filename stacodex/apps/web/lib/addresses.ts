export const ROUTER = (process.env.NEXT_PUBLIC_ROUTER_ADDRESS ||
  "0x0000000000000000000000000000000000000000") as `0x${string}`;
export const FACTORY = (process.env.NEXT_PUBLIC_FACTORY_ADDRESS ||
  "0x0000000000000000000000000000000000000000") as `0x${string}`;
export const WETH = (process.env.NEXT_PUBLIC_WETH_ADDRESS ||
  "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73") as `0x${string}`;
export const USDG = (process.env.NEXT_PUBLIC_USDG_ADDRESS || "") as
  | `0x${string}`
  | "";
export const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL || "https://robinhoodchain.blockscout.com";
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://stacodex.example";
export const DEPLOYED = ROUTER !== "0x0000000000000000000000000000000000000000";
export const FEE_COLLECTOR = "0x896C20Da40c2A4df9B7C98B16a8D5A95129161a5";
export const ZERO = "0x0000000000000000000000000000000000000000" as `0x${string}`;
