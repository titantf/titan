import type { Metadata } from "next";

import { ProvablyFairCard } from "@/components/casino/provably-fair";
import { SoloFairCheck } from "@/components/casino/solo/solo-fair";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Check a round of Plinko after it ended: enter its number to see the server seed, the public seed and the way of the ball, then work out both the way and the SHA-256 hash yourself.",
	path: "/arcade/plinko/fair",
	title: "Plinko fairness",
});

export default async function PlinkoFairPage({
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
					{ name: "Plinko", path: "/arcade/plinko" },
					{ name: "Provably fair", path: "/arcade/plinko/fair" },
				])}
			/>
			<SoloFairCheck game="plinko" number={number} />
			<ProvablyFairCard
				snippet={`const round = 118;
const serverSeed = "9f5a2ca4ca5fc30d1735b09914f90eea";
const publicSeed = "8509873841";
// Node.js
const { createHash, createHmac } = require("crypto");
const draw = (i) => {
  const hmac = createHmac("sha256", serverSeed)
    .update(\`\${publicSeed}:\${i}:\${round}\`)
    .digest("hex");
  return Number.parseInt(hmac.slice(0, 13), 16) / 2 ** 52;
};
// 1 is right, 0 is left
const path = Array.from({ length: 12 }, (_, row) => (draw(row) < 0.5 ? 0 : 1));
const slot = path.reduce((sum, step) => sum + step, 0);
const result = path.join(",");
const hash = createHash("sha256")
  .update(\`\${serverSeed}-\${publicSeed}-\${round}-\${result}\`)
  .digest("hex");
console.log(\`Slot \${slot + 1} of 13 with the hash \${hash}\`);`}
				variables={[
					[
						"serverSeed",
						"16 random bytes from a secure generator (hex), shown after the round",
					],
					["publicSeed", "Ten random digits, shown before you bet"],
					["round", "The number of the round"],
					[
						"result",
						"The twelve steps of the ball: 1 is right, 0 is left. The slot is the number of steps to the right",
					],
					[
						"hash",
						"sha256 of the server seed, the public seed, the round and the result joined with '-', shown before you bet",
					],
				]}
			>
				The way of the ball is worked out of the seeds before you bet, and its
				hash is shown first, so it cannot be changed afterwards. The ball goes
				left or right with the same chance at every row. At every risk the slots
				pay back 36/37 of the bets on average. The 1/37 that is missing, about
				2.7%, is what the table keeps.
			</ProvablyFairCard>
		</div>
	);
}
