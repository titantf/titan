import type { Metadata } from "next";

import { ProvablyFairCard } from "@/components/casino/provably-fair";
import { SoloFairCheck } from "@/components/casino/solo/solo-fair";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Check a round of Slide after it ended: enter its number to see the server seed, the public seed and where the reel stopped, then work out both the result and the SHA-256 hash yourself.",
	path: "/arcade/slide/fair",
	title: "Slide fairness",
});

export default async function SlideFairPage({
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
					{ name: "Slide", path: "/arcade/slide" },
					{ name: "Provably fair", path: "/arcade/slide/fair" },
				])}
			/>
			<SoloFairCheck game="slide" number={number} />
			<ProvablyFairCard
				snippet={`const round = 118;
const serverSeed = "9f5a2ca4ca5fc30d1735b09914f90eea";
const publicSeed = "8509873841";
// Node.js
const { createHash, createHmac } = require("crypto");
const hmac = createHmac("sha256", serverSeed)
  .update(\`\${publicSeed}:\${round}\`)
  .digest("hex");
const u = Number.parseInt(hmac.slice(0, 13), 16) / 2 ** 52;
const stop = Math.floor(3600 / (37 * (1 - u)));
const result = Math.min(10000, Math.max(100, stop));
const hash = createHash("sha256")
  .update(\`\${serverSeed}-\${publicSeed}-\${round}-\${result}\`)
  .digest("hex");
console.log(\`Stopped at \${result / 100}x with the hash \${hash}\`);`}
				variables={[
					[
						"serverSeed",
						"16 random bytes from a secure generator (hex), shown after the round",
					],
					["publicSeed", "Ten random digits, shown before you bet"],
					["round", "The number of the round"],
					["result", "Where the reel stops in hundredths: 231 is 2.31x"],
					[
						"hash",
						"sha256 of the server seed, the public seed, the round and the result joined with '-', shown before you bet",
					],
				]}
			>
				The place where the reel stops is worked out of the seeds before you
				bet, and its hash is shown first, so it cannot be changed afterwards.
				The reel gets to a target with a chance of 36/37 divided by that target.
				The 1/37 that is missing, about 2.7%, is what the table keeps.
			</ProvablyFairCard>
		</div>
	);
}
