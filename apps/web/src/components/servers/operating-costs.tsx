"use client";

import type { ServerCostsResponse } from "@hype/contracts/servers";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import type { RefObject } from "react";

import { api } from "@/lib/api-client";
import { formatMoney } from "@/lib/format";

type Currency = "EUR" | "SGD" | "USD";

interface CostRow {
	currency: Currency;
	/** What one month costs, in `currency`; null while it is not known. */
	monthly: number | null;
	/** Shown under the provider, e.g. what pays for it. */
	note?: string;
	provider: string;
	service: string;
}

/** SGD per unit: ECB reference rates of 27 Nov 2026 (1 EUR = 1.0957 USD = 1.4132 SGD). */
const TO_SGD: Record<Currency, number> = {
	EUR: 1.4132,
	SGD: 1,
	USD: 1.4132 / 1.0957,
};

const GAME_SERVERS = "Game servers";

/**
 * What Titan runs on today, from the providers' own bills. The game servers
 * have no typed-in price: costRows() fills in the live one.
 */
export const OPERATING_COSTS: readonly CostRow[] = [
	{
		currency: "EUR",
		monthly: 38.13,
		provider: "Hetzner Cloud",
		service: "Website, API and database",
	},
	{
		currency: "USD",
		monthly: null,
		note: "Azure list prices, paid by sponsorship credits",
		provider: "Microsoft Azure",
		service: GAME_SERVERS,
	},
	{
		currency: "USD",
		monthly: 1.42,
		provider: "Cloudflare R2",
		service: "Game downloads and backups",
	},
	{
		currency: "USD",
		monthly: 0,
		note: "Free plan",
		provider: "Cloudflare",
		service: "DNS",
	},
	{
		currency: "SGD",
		monthly: 1.8,
		note: "S$21.60 a year",
		provider: "Gandi",
		service: "Domain",
	},
];

/** The rows, with this month's game server cost from `/api/servers/costs`. */
export function costRows(costs: ServerCostsResponse | undefined): CostRow[] {
	const monthly = costs?.available ? costs.forecastCents / 100 : null;
	return OPERATING_COSTS.map((row) =>
		row.service === GAME_SERVERS ? { ...row, monthly } : row
	);
}

const toSgd = (row: CostRow, months: number) =>
	(row.monthly ?? 0) * months * TO_SGD[row.currency];

/** Sum of every known row in SGD, for `months` months. */
export function totalSgd(rows: readonly CostRow[], months: number): number {
	return rows.reduce((sum, row) => sum + toSgd(row, months), 0);
}

/**
 * What the sum is called. Without the live price of the game servers, by far
 * the largest cost, it is not the total.
 */
export const totalLabel = (rows: readonly CostRow[]): string =>
	rows.some((row) => row.monthly === null)
		? "Total without the game servers"
		: "Total";

/** A row's amount, or "Unknown" while its cost has not loaded. */
const amount = (row: CostRow, value: number, currency: Currency) =>
	row.monthly === null ? "Unknown" : formatMoney(value, currency);

/**
 * The Operating costs dialog. A chunk of its own: play/costs-link.tsx loads it
 * the first time its link is pressed.
 */
export function OperatingCostsView({
	finalFocus,
	onOpenChange,
	open,
}: {
	finalFocus: RefObject<HTMLElement | null>;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	// The same read as the Server costs card on the Play page.
	const { data } = useQuery({
		queryFn: () => api.get<ServerCostsResponse>("/api/servers/costs"),
		queryKey: ["servers", "costs"],
		retry: false,
	});
	const rows = costRows(data);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl" finalFocus={finalFocus}>
				<DialogHeader>
					<DialogTitle>Operating costs</DialogTitle>
					<DialogDescription>
						What it costs to keep the website and game servers running.
					</DialogDescription>
				</DialogHeader>
				<div className="overflow-x-auto">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Service</TableHead>
								<TableHead className="max-sm:hidden">Provider</TableHead>
								<TableHead className="text-right max-sm:hidden">
									Monthly
								</TableHead>
								<TableHead className="text-right">Monthly (SGD)</TableHead>
								<TableHead className="text-right">Annual (SGD)</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody className="text-xs tabular-nums">
							{rows.map((row) => (
								<TableRow key={`${row.service}-${row.provider}`}>
									<TableCell className="whitespace-normal">
										{row.service}
										<span className="block text-muted-foreground sm:hidden">
											{row.provider}
										</span>
										{row.note ? (
											<span className="block text-muted-foreground sm:hidden">
												{row.note}
											</span>
										) : null}
									</TableCell>
									<TableCell className="max-sm:hidden">
										{row.provider}
										{row.note ? (
											<span className="block text-muted-foreground">
												{row.note}
											</span>
										) : null}
									</TableCell>
									<TableCell className="text-right max-sm:hidden">
										{amount(row, row.monthly ?? 0, row.currency)}
									</TableCell>
									<TableCell className="text-right">
										{amount(row, toSgd(row, 1), "SGD")}
									</TableCell>
									<TableCell className="text-right">
										{amount(row, toSgd(row, 12), "SGD")}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
						<TableFooter className="text-xs tabular-nums">
							<TableRow>
								<TableCell className="whitespace-normal">
									{totalLabel(rows)}
								</TableCell>
								<TableCell className="max-sm:hidden" colSpan={2} />
								<TableCell className="text-right">
									{formatMoney(totalSgd(rows, 1), "SGD")}
								</TableCell>
								<TableCell className="text-right">
									{formatMoney(totalSgd(rows, 12), "SGD")}
								</TableCell>
							</TableRow>
						</TableFooter>
					</Table>
				</div>
				<p className="text-muted-foreground text-xs">
					Euro and US dollar bills are shown in SGD at 1 EUR = S$1.41 and 1 USD
					= S$1.29.
				</p>
			</DialogContent>
		</Dialog>
	);
}
