"use client";

// Admin: who a finished season paid. One row per top 100 place, with the
// reward it got, or why it was skipped (banned or deleted account). The
// payout itself runs in the season-rollover job, once per season and player.
// While a season runs, the same table is a dry run on the real standings:
// who would be paid, and what, if it ended now.
import type { SeasonsResponse } from "@hype/contracts/progression";
import {
	placeText,
	type SeasonPayoutRow,
	type SeasonPayoutsResponse,
} from "@hype/contracts/season-rewards";
import { Badge } from "@hype/ui/components/badge";
import { OptionSelect } from "@hype/ui/components/option-select";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { SeasonRewardWords } from "@/components/seasons/reward-words";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { formatViewerDateTime } from "@/lib/utc";

import { Section, SectionEmpty } from "./section";

const SKIP_TEXT: Record<NonNullable<SeasonPayoutRow["skip"]>, string> = {
	banned: "banned",
	deleted: "account gone",
	excluded: "left out of seasons",
};

/** "Season 7: Scrap Rush"; a season without a name of its own is "Season 7". */
function seasonLabel({ name, number }: { name: string; number: number }) {
	const plain = `Season ${number}`;
	return name === plain ? plain : `${plain}: ${name}`;
}

function skipText(row: SeasonPayoutRow, preview: boolean): string {
	const lead = preview ? "Not paid" : "Skipped";
	return row.skip ? `${lead}: ${SKIP_TEXT[row.skip]}` : lead;
}

function Totals({ of: t }: { of: SeasonPayoutsResponse["totals"] }) {
	return (
		<>
			{formatNumberFull(t.paid)} paid:{" "}
			<CurrencyAmount amount={t.gems} currency="gems" />,{" "}
			<CurrencyAmount amount={t.creditsCents} currency="credits" />,{" "}
			<CurrencyAmount amount={t.xp} currency="xp" /> and{" "}
			{formatNumberFull(t.chests)} chests
		</>
	);
}

function statusText(data: SeasonPayoutsResponse): ReactNode {
	if (data.preview) {
		const chests = data.preview.chestsReady
			? ""
			: " A reward chest is missing from the store, so the payout would stop until it is back.";
		return (
			<>
				Still running. If it ended now: <Totals of={data.totals} />.{chests}
			</>
		);
	}
	if (data.season.status === "active") {
		return "Still running. The top 100 are paid when it ends.";
	}
	return data.season.rewardsPaidAt ? (
		<>
			Paid {formatViewerDateTime(data.season.rewardsPaidAt)}.{" "}
			<Totals of={data.totals} />.
		</>
	) : (
		"Ended. The payout runs within minutes, in the season-rollover job."
	);
}

function PayoutRows({
	preview,
	rows,
}: {
	preview: boolean;
	rows: SeasonPayoutRow[];
}) {
	const rewardLabel = preview ? "Reward if it ended now" : "Reward";
	return (
		<StackTable stack="xl">
			<TableHeader>
				<TableRow>
					<TableHead className="w-16">Place</TableHead>
					<TableHead>Player</TableHead>
					<TableHead>{rewardLabel}</TableHead>
					{preview ? null : <TableHead className="w-40">When</TableHead>}
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((r) => (
					<TableRow key={`${r.rank}-${r.player.steamId}`}>
						<StackCell className="font-mono" label="Place">
							{placeText(r.rank)}
						</StackCell>
						<StackCell lead>
							<Link
								className="font-medium hover:underline"
								href={`/u/${r.player.steamId}` as Route}
							>
								{r.player.name}
							</Link>
						</StackCell>
						<StackCell className="whitespace-normal" label={rewardLabel}>
							{r.status === "paid" && r.reward ? (
								<SeasonRewardWords reward={r.reward} />
							) : (
								<Badge variant="outline">{skipText(r, preview)}</Badge>
							)}
						</StackCell>
						{preview ? null : (
							<StackCell className="text-muted-foreground" label="When">
								{formatViewerDateTime(r.at)}
							</StackCell>
						)}
					</TableRow>
				))}
			</TableBody>
		</StackTable>
	);
}

export function SeasonRewardsAdmin() {
	const seasons = useQuery({
		queryFn: () => api.get<SeasonsResponse>("/api/progression/seasons"),
		queryKey: ["progression", "seasons"],
	});
	const items = seasons.data?.items ?? [];
	const [picked, setPicked] = useState<string>("");
	const number = picked || (items[0] ? String(items[0].number) : "");
	const payouts = useQuery({
		enabled: number !== "",
		queryFn: () =>
			api.get<SeasonPayoutsResponse>(
				`/api/progression/admin/seasons/${number}/rewards`
			),
		queryKey: ["progression-admin", "season-rewards", number],
	});
	const { data } = payouts;

	return (
		<Section
			action={
				items.length > 0 ? (
					<OptionSelect
						aria-label="Season"
						className="w-44"
						onValueChange={setPicked}
						options={items.map((s) => ({
							label: seasonLabel(s),
							value: String(s.number),
						}))}
						value={number}
					/>
				) : null
			}
			description={data ? statusText(data) : "Top 100 payouts per season."}
			title="Season rewards"
		>
			{payouts.isError || seasons.isError ? (
				<SectionEmpty>Could not load the payouts.</SectionEmpty>
			) : null}
			{data && data.items.length === 0 ? (
				<SectionEmpty>
					{data.preview
						? "Nobody has season XP yet."
						: "Nobody has been paid for this season."}
				</SectionEmpty>
			) : null}
			{data && data.items.length > 0 ? (
				<PayoutRows preview={data.preview !== null} rows={data.items} />
			) : null}
			{data || payouts.isError || seasons.isError ? null : (
				<SectionEmpty>Loading...</SectionEmpty>
			)}
		</Section>
	);
}
