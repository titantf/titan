import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { CheckIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";

import { padTicket } from "@/components/casino/format";
import { FairRow, ProvablyFairCard } from "@/components/casino/provably-fair";
import { RoundPlayer } from "@/components/casino/round-player";
import type { LotteryVerify } from "@/components/casino/types";
import { VerifyForm } from "@/components/casino/verify-form";
import { Credits, Num } from "@/components/core/num";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Verify a Titan lottery draw: paste its server seed hash to check the result, and work out the winning ticket from the seeds with the HMAC-SHA256 snippet.",
	path: "/arcade/lottery/fair",
	title: "Lottery fairness",
});

const HASH_RE = /^[a-f0-9]{64}$/i;

function Result({ result }: { result: LotteryVerify | null }) {
	if (!result?.found) {
		return (
			<p className="text-muted-foreground text-sm">
				No lottery uses this hash.
			</p>
		);
	}
	if (!result.ended) {
		return (
			<p className="text-muted-foreground text-sm">
				Lottery #{result.number} has not been drawn yet. Its server seed is
				revealed after the draw.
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
				{result.valid
					? "Server seed matches the published hash"
					: "Seed mismatch"}
			</p>
			<dl className="divide-y">
				<FairRow label="Lottery" value={result.number} />
				<FairRow label="Server seed" value={result.serverSeed} />
				<FairRow label="Seed hash" value={result.serverSeedHash} />
				<FairRow label="Client seed" value={result.clientSeed} />
				<FairRow
					label="Tickets"
					value={<Num value={result.ticketCount ?? 0} />}
				/>
				<FairRow
					label="Winning index"
					value={result.winningIndex ?? "— (no tickets, rolled over)"}
				/>
				<FairRow
					label="Winning ticket"
					value={result.winningTicket ? padTicket(result.winningTicket) : "—"}
				/>
				<FairRow
					label="Prize pool"
					value={<Credits cents={result.pot ?? 0} />}
				/>
				<FairRow
					label="Winner"
					value={
						result.winner ? (
							<span className="font-sans text-sm">
								<RoundPlayer player={result.winner} />
							</span>
						) : (
							"—"
						)
					}
				/>
			</dl>
		</div>
	);
}

export default async function LotteryFairPage({
	searchParams,
}: {
	searchParams: Promise<{ hash?: string }>;
}) {
	const { hash } = await searchParams;
	const valid = typeof hash === "string" && HASH_RE.test(hash);
	const result = valid
		? await apiGetOrNull<LotteryVerify>("/api/casino/lottery/verify", { hash })
		: null;
	return (
		<div className="space-y-4">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Lottery", path: "/arcade/lottery" },
					{ name: "Provably fair", path: "/arcade/lottery/fair" },
				])}
			/>
			<Card>
				<CardHeader>
					<CardTitle>Verify hash</CardTitle>
					<CardDescription>
						Paste a lottery's server seed hash to check its draw.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<VerifyForm
						action="/arcade/lottery/fair"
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
				snippet={`const crypto = require("crypto");
const serverSeed = "…";   // revealed after the draw
const clientSeed = "…";   // public from the start
const lotteryNumber = 42; // nonce
const tickets = 1234;     // tickets sold
const hmac = crypto.createHmac("sha256", serverSeed)
  .update(\`\${clientSeed}:\${lotteryNumber}\`).digest("hex");
const roll = parseInt(hmac.slice(0, 13), 16) / 2 ** 52;
const index = Math.floor(roll * tickets);
// The winner is the index-th ticket when all tickets are sorted by number.`}
				variables={[
					[
						"serverSeed",
						"32 random bytes; sha256(serverSeed) is published when the lottery opens",
					],
					["clientSeed", "16 random bytes, public for the whole week"],
					["lotteryNumber", "The lottery number (used as nonce)"],
					["tickets", "Total tickets sold — each ticket is one equal chance"],
					[
						"index",
						"Position of the winning ticket in ascending ticket-number order",
					],
				]}
			>
				The draw is committed when the lottery opens: the server seed hash is
				public before any ticket is sold, so the result cannot be changed
				afterwards.
			</ProvablyFairCard>
		</div>
	);
}
