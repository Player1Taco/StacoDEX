import { createPublicClient, http } from "viem";
import { activeChain, RPC_URL } from "./chains";

/**
 * Server-only viem client (API routes, SSR pages, sitemap). Never bundle
 * this into client components — the browser side goes through wagmi.
 *
 * Deliberately returns the INFERRED client type rather than the bare
 * `PublicClient` alias: the unparameterized alias makes viem's readContract
 * overloads resolve to a variant that demands `authorizationList`, which
 * breaks type-checking on perfectly valid calls.
 */
let _client: ReturnType<typeof createPublicClient> | null = null;

export function serverClient() {
  if (!_client) {
    _client = createPublicClient({
      chain: activeChain,
      transport: http(RPC_URL, { batch: true }),
    });
  }
  return _client;
}
