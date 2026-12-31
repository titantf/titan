import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { CheckIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { Mono, PlayerChip } from "@/components/coinflip/bits";
import { FairRow, Glossary, VerifyHashForm } from "@/components/coinflip/fair";
import { COINFLIP_LINKS } from "@/components/coinflip/nav";
import { StakeAmount } from "@/components/coinflip/stake-amount";
import type { CoinflipVerification } from "@/components/coinflip/types";
import { ViewerDate } from "@/components/core/viewer-date";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Check a finished Titan coinflip: paste its hash to see the server seed, public seed and winning side, then recompute the SHA-256 hash with the Node.js snippet.",
	path: "/arcade/coinflips/fair",
	title: "Coinflip fairness",
});

const HASH = /^[a-f0-9]{64}$/i;

const SNIPPET = `import { createHash } from "node:crypto";

const serverSeed = "XqrcvCHlG0hTJ0QQ";
const publicSeed = "M4ihqgCqPsDiRmW3";
const win = 1; // 1 = red, 2 = blue

const hash = createHash("sha256")
  .update(\`\${serverSeed}-\${win}-\${publicSeed}\`)
  .digest("hex");

console.log(\`The winning side is \${win} with a hash of \${hash}\`);`;

export default async function CoinflipFairPage({
	searchParams,
}: {
	searchParams: Promise<{ hash?: string }>;
}) {
	const { hash } = await searchParams;
	const valid = typeof hash === "string" && HASH.test(hash);
	const result = valid
		? await apiGetOrNull<CoinflipVerification>("/api/coinflip/coinflips/fair", {
				hash,
			})
		: null;
	return (
		<PageContainer className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Coinflips", path: "/arcade/coinflips" },
					{ name: "Provably fair", path: "/arcade/coinflips/fair" },
				])}
			/>
			<PageHeader
				description="Check any finished coinflip against the hash published when it was created."
				title="Coinflip fairness"
			/>
			<CasinoSubNav links={COINFLIP_LINKS} />
			<Card>
				<CardHeader>
					<CardTitle className="text-sm">Verify hash</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<VerifyHashForm
						basePath="/arcade/coinflips/fair"
						defaultHash={hash}
					/>
					{hash && !result ? (
						<p className="text-muted-foreground text-sm">
							The round has either not yet ended or does not exist.
						</p>
					) : null}
					{result ? (
						<div>
							<p
								className={
									result.matches
										? "flex items-center gap-1.5 font-medium text-success"
										: "flex items-center gap-1.5 font-medium text-destructive"
								}
							>
								{result.matches ? (
									<CheckIcon className="size-4" />
								) : (
									<XIcon className="size-4" />
								)}
								{result.matches ? "Verified" : "Hash mismatch"}
							</p>
							<dl className="divide-y">
								<FairRow label="Round">#{result.number}</FairRow>
								<FairRow label="Date">
									<ViewerDate at={result.createdAt} format="time" /> to{" "}
									<ViewerDate at={result.endedAt} format="time" />
								</FairRow>
								<FairRow label="Server seed">
									<Mono>{result.serverSeed}</Mono>
								</FairRow>
								<FairRow label="Public seed">
									<Mono>{result.publicSeed}</Mono>
								</FairRow>
								<FairRow label="Winning side">
									{result.winningSideName} ({result.win})
								</FairRow>
								<FairRow label="Hash (generated now)">
									<Mono>{result.computedHash}</Mono>
								</FairRow>
								<FairRow label="Total">
									<StakeAmount cents={result.total} coins={result.coins * 2} />
								</FairRow>
								<FairRow label="Winner">
									<PlayerChip player={result.winner} />
								</FairRow>
							</dl>
						</div>
					) : null}
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle className="text-sm">Provably fair</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3 text-sm">
					<p>
						Every casino game uses a provably fair system: the outcome of a
						round is decided, and locked in with a SHA-256 hash, before anyone
						joins, so nobody can manipulate it afterwards.
					</p>
					<p>
						Replicate any past outcome with the snippet below: replace the seeds
						and winning side with the round you want to check and compare the
						printed hash with the one shown on the lobby.
					</p>
					<section
						aria-label="Verification code"
						className="overflow-x-auto rounded-md border bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring"
						// biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-reachable
						tabIndex={0}
					>
						<pre className="p-3 font-mono text-xs">{SNIPPET}</pre>
					</section>
					<Glossary
						items={[
							[
								"serverSeed",
								"A random string of 16 characters, revealed after the flip",
							],
							[
								"publicSeed",
								"A random string of 16 characters, shown from the start",
							],
							["win", "Either 1 (red) or 2 (blue), decides the winning side"],
							["hash", "Everything above combined together generates the hash"],
						]}
					/>
				</CardContent>
			</Card>
		</PageContainer>
	);
}
