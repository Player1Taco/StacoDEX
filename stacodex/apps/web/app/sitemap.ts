import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/addresses";
import { DEFAULT_TOKENS } from "@/lib/tokens";

export default function sitemap(): MetadataRoute.Sitemap {
  const base: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/pool`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/leaderboard`, changeFrequency: "hourly", priority: 0.8 },
    { url: `${SITE_URL}/tokens`, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE_URL}/agents`, changeFrequency: "weekly", priority: 0.9 },
  ];
  const tokens = DEFAULT_TOKENS.filter((t) => !t.isNative).map((t) => ({
    url: `${SITE_URL}/tokens/${t.address}`,
    changeFrequency: "daily" as const,
    priority: 0.6,
  }));
  return [...base, ...tokens];
}
