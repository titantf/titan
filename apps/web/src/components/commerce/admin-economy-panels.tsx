"use client";

// The panels of the staff economy page (admin-economy.tsx): money in and out,
// the countries table and the biggest holders.
import type {
	EconomyCountry,
	EconomyHolder,
	EconomyOverview,
} from "@hype/contracts/economy";
import { ECONOMY_RANGE_LABELS } from "@hype/contracts/economy";
import type { LedgerCurrency } from "@hype/contracts/ledger";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftRightIcon, CrownIcon, GlobeIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { Panel, PanelTitle, StatTile } from "@/components/admin/kit/surface";
import { formatNumberFull } from "@/lib/format";

import {
	CURRENCY_LABELS,
	formatAmount,
	formatSigned,
	LEDGER_GROUP_LABELS,
	signTone,
} from "./exchange/ledger-format";

/** Countries listed before "Show all". */
const COUNTRIES_SHOWN = 12;

const count = (n: number, one: string, many: string) =>
	`${formatNumberFull(n)} ${n === 1 ? one : many}`;

/** Width of a bar, as a share of the biggest one. */
const share = (value: number, max: number) =>
	`${max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0}%`;

/** What came in, what went out and why, for the selected currency and range. */
export function FlowsPanel({ overview }: { overview: EconomyOverview }) {
	const { currency, flows } = overview;
	const label = CURRENCY_LABELS[currency];
	const max = Math.max(0, ...flows.groups.flatMap((g) => [g.in, g.out]));
	return (
		<Panel className="space-y-4">
			<PanelTitle
				hint={`${ECONOMY_RANGE_LABELS[overview.range]}, ${overview.country ?? "whole world"}`}
				icon={ArrowLeftRightIcon}
				title={`${label} in and out`}
			/>
			<div className="grid gap-3 sm:grid-cols-3">
				<StatTile
					className="bg-tint"
					hint={count(flows.entries, "ledger entry", "ledger entries")}
					label="Came in"
					value={formatAmount(currency, flows.in)}
				/>
				<StatTile
					className="bg-tint"
					hint={count(flows.players, "player", "players")}
					label="Went out"
					value={formatAmount(currency, flows.out)}
				/>
				<StatTile
					className="bg-tint"
					hint={flows.net >= 0 ? "More came in" : "More went out"}
					label="Net"
					value={
						<span className={signTone(flows.net)}>
							{formatSigned(currency, flows.net)}
						</span>
					}
				/>
			</div>
			{flows.groups.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No {label.toLowerCase()} moved in this range.
				</p>
			) : (
				<ul className="space-y-2.5">
					{flows.groups.map((g) => (
						<li
							className="grid grid-cols-[6rem_1fr] items-center gap-3 text-sm sm:grid-cols-[8rem_1fr_7rem]"
							key={g.group}
						>
							<span className="font-medium">
								{LEDGER_GROUP_LABELS[g.group]}
							</span>
							<span className="space-y-1">
								<span
									className="block h-2 rounded-full bg-success"
									style={{ width: share(g.in, max) }}
									title={`In: ${formatAmount(currency, g.in)}`}
								/>
								<span
									className="block h-2 rounded-full bg-destructive"
									style={{ width: share(g.out, max) }}
									title={`Out: ${formatAmount(currency, g.out)}`}
								/>
							</span>
							<span className="col-start-2 text-muted-foreground text-xs tabular-nums sm:col-start-auto sm:text-right">
								+{formatAmount(currency, g.in)} / −
								{formatAmount(currency, g.out)}
							</span>
						</li>
					))}
				</ul>
			)}
			{flows.reasons.length === 0 ? null : (
				<div className="-mx-4 overflow-x-auto md:-mx-5">
					<table className="w-full min-w-[36rem] text-sm">
						<caption className="sr-only">
							What moved the most {label.toLowerCase()}
						</caption>
						<thead className="text-left text-muted-foreground text-xs">
							<tr>
								<th className="px-4 py-2 font-medium md:px-5">What happened</th>
								<th className="px-2 py-2 text-right font-medium">Entries</th>
								<th className="px-2 py-2 text-right font-medium">In</th>
								<th className="px-2 py-2 text-right font-medium">Out</th>
								<th className="px-4 py-2 text-right font-medium md:px-5">
									Net
								</th>
							</tr>
						</thead>
						<tbody>
							{flows.reasons.map((r) => (
								<tr className="even:bg-tint/50" key={r.reason}>
									<td className="px-4 py-2 md:px-5">
										<span className="block">{r.text}</span>
										<span className="text-muted-foreground text-xs">
											{LEDGER_GROUP_LABELS[r.group]}
										</span>
									</td>
									<td className="px-2 py-2 text-right tabular-nums">
										{formatNumberFull(r.entries)}
									</td>
									<td className="px-2 py-2 text-right tabular-nums">
										{formatAmount(currency, r.in)}
									</td>
									<td className="px-2 py-2 text-right tabular-nums">
										{formatAmount(currency, r.out)}
									</td>
									<td
										className={cn(
											"px-4 py-2 text-right tabular-nums md:px-5",
											signTone(r.net)
										)}
									>
										{formatSigned(currency, r.net)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</Panel>
	);
}

/** Every country: players, held now and the range's in and out. */
export function CountriesPanel({
	countries,
	currency,
	onPick,
	selected,
}: {
	countries: EconomyCountry[];
	currency: LedgerCurrency;
	onPick: (country: string) => void;
	selected: string | null;
}) {
	const [all, setAll] = useState(false);
	const shown = all ? countries : countries.slice(0, COUNTRIES_SHOWN);
	return (
		<Panel flush>
			<PanelTitle
				className="p-4 md:p-5"
				hint={`${count(countries.length, "country", "countries")}, the most ${CURRENCY_LABELS[currency].toLowerCase()} held first. Pick one to see only its players.`}
				icon={GlobeIcon}
				title="By country"
			/>
			<div className="overflow-x-auto">
				<table className="w-full min-w-[36rem] text-sm">
					<caption className="sr-only">Economy by country</caption>
					<thead className="text-left text-muted-foreground text-xs">
						<tr>
							<th className="px-4 py-2 font-medium md:px-5">Country</th>
							<th className="px-2 py-2 text-right font-medium">Players</th>
							<th className="px-2 py-2 text-right font-medium">Held</th>
							<th className="px-2 py-2 text-right font-medium">In</th>
							<th className="px-2 py-2 text-right font-medium">Out</th>
							<th className="px-4 py-2 text-right font-medium md:px-5">Net</th>
						</tr>
					</thead>
					<tbody>
						{shown.map((c) => (
							<tr
								className={cn(
									"even:bg-tint/50",
									c.country === selected && "bg-brand/15 even:bg-brand/15"
								)}
								key={c.country}
							>
								<td className="px-4 py-1.5 md:px-5">
									<button
										aria-pressed={c.country === selected}
										className="text-left font-medium hover:underline"
										onClick={() => onPick(c.country)}
										type="button"
									>
										{c.country}
									</button>
								</td>
								<td className="px-2 py-1.5 text-right tabular-nums">
									{formatNumberFull(c.players)}
								</td>
								<td className="px-2 py-1.5 text-right tabular-nums">
									{formatAmount(currency, c.total)}
								</td>
								<td className="px-2 py-1.5 text-right tabular-nums">
									{formatAmount(currency, c.in)}
								</td>
								<td className="px-2 py-1.5 text-right tabular-nums">
									{formatAmount(currency, c.out)}
								</td>
								<td
									className={cn(
										"px-4 py-1.5 text-right tabular-nums md:px-5",
										signTone(c.net)
									)}
								>
									{formatSigned(currency, c.net)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			{countries.length > COUNTRIES_SHOWN ? (
				<div className="p-3 text-center">
					<Button onClick={() => setAll((v) => !v)} size="sm" variant="ghost">
						{all ? "Show fewer" : `Show all ${countries.length} countries`}
					</Button>
				</div>
			) : null}
		</Panel>
	);
}

/** The ten biggest holders at the last balance read; each opens their ledger. */
export function TopHoldersPanel({
	currency,
	place,
	top,
}: {
	currency: LedgerCurrency;
	place: string;
	top: EconomyHolder[];
}) {
	const label = CURRENCY_LABELS[currency].toLowerCase();
	return (
		<Panel className="space-y-3">
			<PanelTitle
				hint={`${place}, at the last balance read. Open one to see their ledger.`}
				icon={CrownIcon}
				title={`Most ${label} held`}
			/>
			{top.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					Nobody holds any {label} here.
				</p>
			) : (
				<ol className="space-y-1">
					{top.map((h, i) => (
						<li key={h.userId}>
							<Link
								className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-tint"
								href={`/admin/commerce/ledger/${h.userId}` as Route}
							>
								<span className="w-5 text-right text-muted-foreground text-xs tabular-nums">
									{i + 1}
								</span>
								<Person
									avatar={h.avatar}
									className="flex-1"
									name={h.name || "No name"}
									size="sm"
									sub={h.country}
								/>
								<span className="font-medium tabular-nums">
									{formatAmount(currency, h.balance)}
								</span>
							</Link>
						</li>
					))}
				</ol>
			)}
		</Panel>
	);
}
