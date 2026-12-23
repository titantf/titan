import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { CheckIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";

import { padCode } from "@/components/casino/format";
import { FairRow, ProvablyFairCard } from "@/components/casino/provably-fair";
import type { SafeVerify } from "@/components/casino/types";
import { UserChip } from "@/components/casino/user-chip";
import { VerifyForm } from "@/components/casino/verify-form";
import { Credits } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Check an ended Break the Safe round: paste its hash to reveal the server seed, public seed and PIN, then rebuild the SHA-256 hash yourself with the snippet.",
	path: "/arcade/breakthesafe/fair",
	title: "Break the Safe fairness",
});

const HASH_RE = /^[a-f0-9]{64}$/i;

function Result({ hash, result }: { hash: string; result: SafeVerify | null }) {
	if (!(result?.found && result.ended)) {
		return (
			<p className="text-muted-foreground text-sm">
				The round has either not yet ended or does not exist.
			</p>
		);
	}
	return (
		<div className="space-y-2">
			<p
				className={`flex items-center gap-2 font-medium ${result.valid ? "text-success" : "text-destructive"}`}
			>
				{result.valid ? (
					<CheckIcon className="size-4" />
				) : (
					<XIcon className="size-4" />
				)}
				{result.valid ? "Verified" : "Hash mismatch"}
				<span className="break-all font-mono text-muted-foreground text-xs">
					{hash}
				</span>
			</p>
			<dl className="divide-y">
				<FairRow label="Round" value={result.number} />
				<FairRow
					label="Date"
					value={
						<>
							{result.startedAt ? (
								<ViewerDate at={result.startedAt} format="time" />
							) : (
								"—"
							)}{" "}
							→{" "}
							{result.endedAt ? (
								<ViewerDate at={result.endedAt} format="time" />
							) : (
								"—"
							)}
						</>
					}
				/>
				<FairRow label="Server seed" value={result.serverSeed} />
				<FairRow label="Public seed" value={result.publicSeed} />
				<FairRow label="Code" value={padCode(result.code ?? 0)} />
				<FairRow
					label="Recomputed hash"
					value={<span className="text-success">{result.recomputedHash}</span>}
				/>
				<FairRow label="Safe" value={<Credits cents={result.pot ?? 0} />} />
				<FairRow
					label="Status"
					value={
						result.status === "unlocked" ? (
							<span className="flex items-center gap-1.5 font-sans text-sm">
								Unlocked by <UserChip user={result.winner} />
							</span>
						) : (
							<span className="text-destructive">Exploded</span>
						)
					}
				/>
			</dl>
		</div>
	);
}

export default async function BreakTheSafeFairPage({
	searchParams,
}: {
	searchParams: Promise<{ hash?: string }>;
}) {
	const { hash } = await searchParams;
	const valid = typeof hash === "string" && HASH_RE.test(hash);
	const result = valid
		? await apiGetOrNull<SafeVerify>("/api/casino/safe/verify", { hash })
		: null;
	return (
		<div className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Break the Safe", path: "/arcade/breakthesafe" },
					{ name: "Provably fair", path: "/arcade/breakthesafe/fair" },
				])}
			/>
			<Card>
				<CardHeader>
					<CardTitle>Verify hash</CardTitle>
					<CardDescription>
						Paste the hash of an ended round to reveal and check its seeds.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<VerifyForm
						action="/arcade/breakthesafe/fair"
						defaultValue={valid ? hash : ""}
					/>
					{valid ? <Result hash={hash} result={result} /> : null}
					{hash && !valid ? (
						<p className="text-destructive text-sm">
							That is not a valid hash.
						</p>
					) : null}
				</CardContent>
			</Card>
			<ProvablyFairCard
				snippet={`const round = 123;
const serverSeed = "9f5a2ca4ca5fc30d1735b09914f90eea";
const publicSeed = "8509873841";
const code = 2145;
// Node.js
const hash = require("crypto")
  .createHash("sha256")
  .update(\`\${serverSeed}-\${publicSeed}-\${round}-\${code}\`)
  .digest("hex");
console.log(\`The code of round #\${round} is \${code} with the hash \${hash}\`);`}
				variables={[
					[
						"serverSeed",
						"16 cryptographically secure random bytes (hex), revealed when the round ends",
					],
					[
						"publicSeed",
						"Five random numbers from 01 to 99, concatenated — shown during the round",
					],
					["round", "The safe number"],
					[
						"code",
						"The 4-digit code that unlocks the safe (0–9999, hashed without padding)",
					],
					[
						"hash",
						"sha256 of everything above joined with '-' — published when the round starts",
					],
				]}
			>
				All outcomes are decided at the start of a round: the hash is published
				before anyone plays, so the code cannot be changed afterwards. Replicate
				any past round with the snippet below.
			</ProvablyFairCard>
		</div>
	);
}
