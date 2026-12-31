import type { Metadata } from "next";

import { ProvablyFairCard } from "@/components/casino/provably-fair";
import { SoloFairCheck } from "@/components/casino/solo/solo-fair";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Check a round of Mines after it ended: enter its number to see the server seed, the public seed and where the mines were, then work out both the board and the SHA-256 hash yourself.",
	path: "/arcade/mines/fair",
	title: "Mines fairness",
});

export default async function MinesFairPage({
	searchParams,
}: {
	searchParams: Promise<{ number?: string | string[] }>;
}) {
	const { number } = await searchParams;
	return (
		<div className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Mines", path: "/arcade/mines" },
					{ name: "Provably fair", path: "/arcade/mines/fair" },
				])}
			/>
			<SoloFairCheck game="mines" number={number} />
			<ProvablyFairCard
				snippet={`const round = 118;
const serverSeed = "9f5a2ca4ca5fc30d1735b09914f90eea";
const publicSeed = "8509873841";
// Node.js
const { createHash, createHmac } = require("crypto");
const mines = 3;
const draw = (i) => {
  const hmac = createHmac("sha256", serverSeed)
    .update(\`\${publicSeed}:\${i}:\${round}\`)
    .digest("hex");
  return Number.parseInt(hmac.slice(0, 13), 16) / 2 ** 52;
};
const tiles = Array.from({ length: 25 }, (_, i) => i);
for (let i = 24; i > 0; i -= 1) {
  const j = Math.floor(draw(i) * (i + 1));
  [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
}
const result = tiles.join(",");
const hash = createHash("sha256")
  .update(\`\${serverSeed}-\${publicSeed}-\${round}-\${result}\`)
  .digest("hex");
console.log(\`Mines on \${tiles.slice(0, mines)} with the hash \${hash}\`);`}
				variables={[
					[
						"serverSeed",
						"16 random bytes from a secure generator (hex), shown after the round",
					],
					["publicSeed", "Ten random digits, shown before you bet"],
					["round", "The number of the round"],
					["mines", "The number of mines you picked"],
					[
						"result",
						"All 25 tiles in the order the seeds give them, counted from 0, left to right and from the top. The first ones are the mines, as many as you picked",
					],
					[
						"hash",
						"sha256 of the server seed, the public seed, the round and the result joined with '-', shown before you bet",
					],
				]}
			>
				The order of the tiles is worked out of the seeds before you bet, for
				every number of mines, and its hash is shown first, so the mines cannot
				move afterwards. A cash-out pays 36/37 divided by the chance to find
				that many gems. The 1/37 that is missing, about 2.7%, is what the table
				keeps.
			</ProvablyFairCard>
		</div>
	);
}
