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
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftRightIcon, CrownIcon, GlobeIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { Panel, PanelTitle, StatTile } from "@/components/admin/kit/surface";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { formatNumberFull } from "@/lib/format";

import {
	CURRENCY_LABELS,
	formatAmount,
	LEDGER_GROUP_LABELS,
	signTone,
} from "./exchange/ledger-format";
import { SignedAmount } from "./exchange/signed-amount";

/** Countries listed before "Show all". */
const COUNTRIES_SHOWN = 12;

const count = (n: number, one: string, many: string) =>
	`${formatNumberFull(n)} ${n === 1 ? one : many}`;

/** Width of a bar, as a share of the biggest one. */
const share = (value: number, max: number) =>
	`${max > 0 && value > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0}%`;

/** Three amounts side by side: "+$9,999.99" has to fit in a third of the panel. */
const FLOW_SIZE = "text-lg @2xl:text-xl";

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
			{/* This panel shares its row on a computer: the tiles go by its own width. */}
			<div className="@container">
				<div className="grid gap-3 @xl:grid-cols-3">
					<StatTile
						className="bg-tint"
						hint={count(flows.entries, "ledger entry", "ledger entries")}
						label="Came in"
						value={
							<CurrencyAmount
								amount={flows.in}
								className={FLOW_SIZE}
								currency={currency}
							/>
						}
					/>
					<StatTile
						className="bg-tint"
						hint={count(flows.players, "player", "players")}
						label="Went out"
						value={
							<CurrencyAmount
								amount={flows.out}
								className={FLOW_SIZE}
								currency={currency}
							/>
						}
					/>
					<StatTile
						className="bg-tint"
						hint={flows.net >= 0 ? "More came in" : "More went out"}
						label="Net"
						value={
							<span className={cn(FLOW_SIZE, signTone(flows.net))}>
								<SignedAmount currency={currency} delta={flows.net} />
							</span>
						}
					/>
				</div>
			</div>
			{flows.groups.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No {label.toLowerCase()} moved in this range.
				</p>
			) : (
				<ul className="space-y-2.5">
					{flows.groups.map((g) => (
						<li
							className="grid grid-cols-[6rem_1fr] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]"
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
							<span className="col-start-2 text-muted-foreground text-xs tabular-nums">
								<CurrencyAmount
									amount={g.in}
									currency={currency}
									sign={g.in > 0 ? "+" : ""}
								/>
								{" / "}
								<CurrencyAmount
									amount={g.out}
									currency={currency}
									sign={g.out > 0 ? "-" : ""}
								/>
							</span>
						</li>
					))}
				</ul>
			)}
			{flows.reasons.length === 0 ? null : (
				<div className="-mx-4 md:-mx-5">
					<StackTable
						aria-label={`What moved the most ${label.toLowerCase()}`}
						stack="xl"
					>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4 md:pl-5">What happened</TableHead>
								<TableHead className="text-right">Entries</TableHead>
								<TableHead className="text-right">In</TableHead>
								<TableHead className="text-right">Out</TableHead>
								<TableHead className="pr-4 text-right md:pr-5">Net</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{flows.reasons.map((r) => (
								<TableRow key={r.reason}>
									<StackCell className="whitespace-normal pl-4 md:pl-5" lead>
										<span className="block">{r.text}</span>
										<span className="text-muted-foreground text-xs">
											{LEDGER_GROUP_LABELS[r.group]}
										</span>
									</StackCell>
									<StackCell
										className="text-right tabular-nums"
										label="Entries"
									>
										{formatNumberFull(r.entries)}
									</StackCell>
									<StackCell className="text-right tabular-nums" label="In">
										<CurrencyAmount amount={r.in} currency={currency} />
									</StackCell>
									<StackCell className="text-right tabular-nums" label="Out">
										<CurrencyAmount amount={r.out} currency={currency} />
									</StackCell>
									<StackCell
										className={cn(
											"pr-4 text-right tabular-nums md:pr-5",
											signTone(r.net)
										)}
										label="Net"
									>
										<SignedAmount currency={currency} delta={r.net} />
									</StackCell>
								</TableRow>
							))}
						</TableBody>
					</StackTable>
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
	if (countries.length === 0) {
		return (
			<Panel className="space-y-3">
				<PanelTitle icon={GlobeIcon} title="By country" />
				<p className="text-muted-foreground text-sm">
					No country has any {CURRENCY_LABELS[currency].toLowerCase()} to show
					yet.
				</p>
			</Panel>
		);
	}
	return (
		<Panel flush>
			<PanelTitle
				className="p-4 md:p-5"
				hint={`${count(countries.length, "country", "countries")}, the most ${CURRENCY_LABELS[currency].toLowerCase()} held first. Pick one to see only its players.`}
				icon={GlobeIcon}
				title="By country"
			/>
			<StackTable aria-label="Economy by country" stack="xl">
				<TableHeader>
					<TableRow>
						<TableHead className="pl-4 md:pl-5">Country</TableHead>
						<TableHead className="text-right">Players</TableHead>
						<TableHead className="text-right">Held</TableHead>
						<TableHead className="text-right">In</TableHead>
						<TableHead className="text-right">Out</TableHead>
						<TableHead className="pr-4 text-right md:pr-5">Net</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{shown.map((c) => (
						<TableRow
							className={cn(
								c.country === selected && "bg-brand/15 even:bg-brand/15"
							)}
							key={c.country}
						>
							<StackCell className="whitespace-normal pl-4 md:pl-5" lead>
								<button
									aria-pressed={c.country === selected}
									className="text-left font-medium hover:underline"
									onClick={() => onPick(c.country)}
									type="button"
								>
									{c.country}
								</button>
							</StackCell>
							<StackCell className="text-right tabular-nums" label="Players">
								{formatNumberFull(c.players)}
							</StackCell>
							<StackCell className="text-right tabular-nums" label="Held">
								<CurrencyAmount amount={c.total} currency={currency} />
							</StackCell>
							<StackCell className="text-right tabular-nums" label="In">
								<CurrencyAmount amount={c.in} currency={currency} />
							</StackCell>
							<StackCell className="text-right tabular-nums" label="Out">
								<CurrencyAmount amount={c.out} currency={currency} />
							</StackCell>
							<StackCell
								className={cn(
									"pr-4 text-right tabular-nums md:pr-5",
									signTone(c.net)
								)}
								label="Net"
							>
								<SignedAmount currency={currency} delta={c.net} />
							</StackCell>
						</TableRow>
					))}
				</TableBody>
			</StackTable>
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
									steamId={h.steamId}
									sub={h.country}
								/>
								<span className="font-medium tabular-nums">
									<CurrencyAmount amount={h.balance} currency={currency} />
								</span>
							</Link>
						</li>
					))}
				</ol>
			)}
		</Panel>
	);
}
