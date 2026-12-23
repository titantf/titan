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
import { JACKPOT_LINKS } from "@/components/coinflip/nav";
import type { JackpotVerification } from "@/components/coinflip/types";
import { Credits } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Verify a Super Jackpot round: paste its hash to reveal the seeds and winning factor, and see how deposited item value becomes tickets and picks the winner.",
	path: "/arcade/jackpot/fair",
	title: "Super Jackpot fairness",
});

const HASH = /^[a-f0-9]{64}$/i;

const SNIPPET = `import { createHash } from "node:crypto";

const round = "123";
const serverSeed = "9f5a2ca4ca5fc30d1735b09914f90eea";
const publicSeed = "8509873841";
const winningFactor = "0.53639019466937";

const hash = createHash("sha256")
  .update(\`\${serverSeed}-\${publicSeed}-\${round}-\${winningFactor}\`)
  .digest("hex");

const sum = 1538.14; // total pot in $
const winningTicket = Math.floor(sum * 100 * Number(winningFactor)) / 100;

console.log(\`The winning ticket for round #\${round} is \${winningTicket} with the hash of \${hash}\`);`;

export default async function JackpotFairPage({
	searchParams,
}: {
	searchParams: Promise<{ hash?: string }>;
}) {
	const { hash } = await searchParams;
	const valid = typeof hash === "string" && HASH.test(hash);
	const result = valid
		? await apiGetOrNull<JackpotVerification>("/api/coinflip/jackpot/fair", {
				hash,
			}).catch(() => null)
		: null;
	return (
		<PageContainer className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Super Jackpot", path: "/arcade/jackpot" },
					{ name: "Provably fair", path: "/arcade/jackpot/fair" },
				])}
			/>
			<PageHeader
				description="Check any finished Super Jackpot round against the hash published when it started."
				title="Super Jackpot fairness"
			/>
			<CasinoSubNav links={JACKPOT_LINKS} />
			<Card>
				<CardHeader>
					<CardTitle className="text-sm">Verify hash</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<VerifyHashForm basePath="/arcade/jackpot/fair" defaultHash={hash} />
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
								<FairRow label="Round">#{result.round}</FairRow>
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
								<FairRow label="Winning factor">
									<Mono>{result.winningFactor}</Mono>
								</FairRow>
								<FairRow label="Hash (generated now)">
									<Mono>{result.computedHash}</Mono>
								</FairRow>
								<FairRow label="Total">
									<Credits cents={result.sum} />
								</FairRow>
								<FairRow label="Winning ticket">
									{(result.winningTicket / 100).toFixed(2)}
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
						Every round&apos;s outcome is fixed when the round starts and
						committed to with a SHA-256 hash, so it cannot be changed once
						players deposit.
					</p>
					<p>
						Deposited items are assigned tickets in the order they were
						deposited: for every $0.01 of item value the player receives 0.01
						tickets. The winning ticket is the pot total multiplied by the
						winning factor.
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
							["serverSeed", "Hex of 16 cryptographically secure random bytes"],
							[
								"publicSeed",
								"Concatenation of 5 pairs of random numbers, from 01 to 99",
							],
							["round", "The unique number assigned to that round"],
							[
								"winningFactor",
								"A number in [0, 1) used to pick the winning ticket",
							],
							["hash", "Everything above combined together generates the hash"],
							["sum", "The total value of the jackpot"],
							["winningTicket", "sum × winningFactor, truncated to the cent"],
						]}
					/>
				</CardContent>
			</Card>
		</PageContainer>
	);
}
