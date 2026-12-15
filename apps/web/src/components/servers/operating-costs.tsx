"use client";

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
import type { RefObject } from "react";

import { formatMoney } from "@/lib/format";

type Currency = "EUR" | "SGD" | "USD";

interface CostRow {
	currency: Currency;
	/** What one month costs, in `currency`. */
	monthly: number;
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

/** What Titan pays for today, from the providers' own bills. */
export const OPERATING_COSTS: readonly CostRow[] = [
	{
		currency: "EUR",
		monthly: 38.13,
		provider: "Hetzner Cloud",
		service: "Website, API and database",
	},
	{
		currency: "USD",
		monthly: 0,
		note: "Paid by Azure sponsorship credits",
		provider: "Microsoft Azure",
		service: "Game server (Hong Kong)",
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

const toSgd = (row: CostRow, months: number) =>
	row.monthly * months * TO_SGD[row.currency];

/** Sum of every row in SGD, for `months` months. */
export function totalSgd(months: number): number {
	return OPERATING_COSTS.reduce((sum, row) => sum + toSgd(row, months), 0);
}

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
								<TableHead>Provider</TableHead>
								<TableHead className="text-right">Monthly</TableHead>
								<TableHead className="text-right">Monthly (SGD)</TableHead>
								<TableHead className="text-right">Annual (SGD)</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody className="text-xs tabular-nums">
							{OPERATING_COSTS.map((row) => (
								<TableRow key={`${row.service}-${row.provider}`}>
									<TableCell className="font-sans">{row.service}</TableCell>
									<TableCell className="font-sans">
										{row.provider}
										{row.note ? (
											<span className="block text-muted-foreground">
												{row.note}
											</span>
										) : null}
									</TableCell>
									<TableCell className="text-right">
										{formatMoney(row.monthly, row.currency)}
									</TableCell>
									<TableCell className="text-right">
										{formatMoney(toSgd(row, 1), "SGD")}
									</TableCell>
									<TableCell className="text-right">
										{formatMoney(toSgd(row, 12), "SGD")}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
						<TableFooter className="text-xs tabular-nums">
							<TableRow>
								<TableCell colSpan={3}>Total</TableCell>
								<TableCell className="text-right">
									{formatMoney(totalSgd(1), "SGD")}
								</TableCell>
								<TableCell className="text-right">
									{formatMoney(totalSgd(12), "SGD")}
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
