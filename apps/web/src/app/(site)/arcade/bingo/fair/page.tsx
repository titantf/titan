import type { BingoVerification } from "@hype/contracts/bingo";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { CheckIcon, XIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { FairRow, ProvablyFairCard } from "@/components/casino/provably-fair";
import { VerifyForm } from "@/components/casino/verify-form";
import { ViewerDate } from "@/components/core/viewer-date";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Check a bingo draw after it is over: paste its hash to see both seeds and all 75 numbers in their order, then rebuild the hash yourself.",
	path: "/arcade/bingo/fair",
	title: "Bingo fairness",
});

const HASH_RE = /^[a-f0-9]{64}$/i;

function Check({ no, ok, yes }: { no: string; ok: boolean; yes: string }) {
	const text = ok ? yes : no;
	return (
		<p
			className={`flex items-center gap-2 font-medium ${ok ? "text-success" : "text-destructive"}`}
		>
			{ok ? <CheckIcon className="size-4" /> : <XIcon className="size-4" />}
			<span>{text}</span>
		</p>
	);
}

function Result({ result }: { result: BingoVerification | null }) {
	if (!result) {
		return (
			<p className="text-muted-foreground text-sm">
				The round has either not yet ended or does not exist.
			</p>
		);
	}
	return (
		<div className="space-y-2">
			<Check no="Hash mismatch" ok={result.matches} yes="Verified" />
			<Check
				no="A card does not come from the seed"
				ok={result.cardsMatch}
				yes={
					result.cards === 1
						? "The card comes from the seed"
						: `All ${result.cards} cards come from the seed`
				}
			/>
			<dl className="divide-y">
				<FairRow label="Draw" value={result.number} />
				<FairRow
					label="Date"
					value={<ViewerDate at={result.settledAt} format="time" />}
				/>
				<FairRow label="First full line" value={`Number ${result.lineBall}`} />
				<FairRow label="First full card" value={`Number ${result.fullBall}`} />
				<FairRow label="Order of the numbers" value={result.order.join(",")} />
				<FairRow label="Server seed" value={result.serverSeed} />
				<FairRow label="Public seed" value={result.publicSeed} />
				<FairRow label="Hash before the draw" value={result.hash} />
				<FairRow label="Recomputed hash" value={result.computedHash} />
			</dl>
		</div>
	);
}

export default async function BingoFairPage({
	searchParams,
}: {
	searchParams: Promise<{ hash?: string }>;
}) {
	const { hash } = await searchParams;
	const valid = typeof hash === "string" && HASH_RE.test(hash);
	const result = valid
		? await apiGetOrNull<BingoVerification>("/api/casino/bingo/verify", {
				hash,
			})
		: null;
	return (
		<div className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Bingo", path: "/arcade/bingo" },
					{ name: "Provably fair", path: "/arcade/bingo/fair" },
				])}
			/>
			<Card>
				<CardHeader>
					<CardTitle>Verify hash</CardTitle>
					<CardDescription>
						Paste the hash of a draw that is over to see and check its seeds.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<VerifyForm
						action="/arcade/bingo/fair"
						defaultValue={valid ? hash : ""}
					/>
					{valid ? <Result result={result} /> : null}
					{hash && !valid ? (
						<p className="text-destructive text-sm">
							That is not a valid hash.
						</p>
					) : null}
				</CardContent>
			</Card>
			<ProvablyFairCard
				snippet={`const draw = 123;
const serverSeed = "9f5a2ca4ca5fc30d1735b09914f90eea";
const publicSeed = "8509873841";
const order = "17,3,62,..."; // all 75 numbers
// Node.js
const hash = require("crypto")
  .createHash("sha256")
  .update(\`\${serverSeed}-\${publicSeed}-\${draw}-\${order}\`)
  .digest("hex");
console.log(\`Draw \${draw} has the hash \${hash}\`);`}
				variables={[
					[
						"serverSeed",
						"16 random bytes from a secure generator (hex), shown after the draw",
					],
					["publicSeed", "Ten random digits, shown while cards are on sale"],
					["draw", "The number of the draw"],
					["order", "All 75 numbers in the order they are called"],
					[
						"hash",
						"sha256 of everything above joined with '-', shown before the first card",
					],
				]}
			>
				All 75 numbers are put in a random order when a draw opens, and the hash
				is shown before anybody has a card, so the order cannot be changed
				afterwards. The cards come from the server seed too.{" "}
				<Link
					className="underline underline-offset-2"
					href={"/docs/casino/provably-fair#bingo" as Route}
				>
					How to deal them again
				</Link>
			</ProvablyFairCard>
		</div>
	);
}
