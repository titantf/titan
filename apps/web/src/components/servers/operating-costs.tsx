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

/** Legacy servers.php operating-costs modal (static figures). */
const OPERATING_COSTS = [
	["Website", "Contabo", "11.99", "15.95", "143.88", "191.40", "USD"],
	["Database", "Contabo", "11.99", "15.95", "143.88", "191.40", "USD"],
	["Servers (SG)", "LeaseWeb", "44.55", "44.55", "534.60", "534.60", "SGD"],
	["Servers (SG)", "OVH", "65.99", "87.77", "791.88", "1053.24", "USD"],
	["Servers (EU/US)", "Hetzner", "21.70", "31.47", "260.40", "377.64", "EUR"],
	["CDN", "DigitalOcean", "5", "6.65", "60", "79.80", "USD"],
	["DNS", "CloudFlare", "0", "0", "0", "0", "USD"],
	["Domain", "Gandi", "1.8", "1.8", "21.6", "21.6", "SGD"],
] as const;

/** Footer total of one figure column (2 to 5), summed from the rows above. */
function costTotal(column: 2 | 3 | 4 | 5): string {
	const total = OPERATING_COSTS.reduce(
		(sum, row) => sum + Number(row[column]),
		0
	);
	return formatMoney(total, "USD");
}

/**
 * The Operating costs dialog (legacy servers.php modal). A chunk of its own:
 * costs-card.tsx loads it the first time the button is pressed.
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
								<TableHead className="text-right">Annual</TableHead>
								<TableHead className="text-right">Annual (SGD)</TableHead>
								<TableHead>Currency</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody className="text-xs tabular-nums">
							{OPERATING_COSTS.map((row) => (
								<TableRow key={`${row[0]}-${row[1]}`}>
									<TableCell className="font-sans">{row[0]}</TableCell>
									<TableCell className="font-sans">{row[1]}</TableCell>
									<TableCell className="text-right">{row[2]}</TableCell>
									<TableCell className="text-right">{row[3]}</TableCell>
									<TableCell className="text-right">{row[4]}</TableCell>
									<TableCell className="text-right">{row[5]}</TableCell>
									<TableCell>{row[6]}</TableCell>
								</TableRow>
							))}
						</TableBody>
						<TableFooter className="text-xs tabular-nums">
							<TableRow>
								<TableCell colSpan={2}>Total</TableCell>
								<TableCell className="text-right">{costTotal(2)}</TableCell>
								<TableCell className="text-right">{costTotal(3)}</TableCell>
								<TableCell className="text-right">{costTotal(4)}</TableCell>
								<TableCell className="text-right">{costTotal(5)}</TableCell>
								<TableCell />
							</TableRow>
						</TableFooter>
					</Table>
				</div>
				<h3 className="font-medium text-sm">Revenue for Mar 2023</h3>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead />
							<TableHead className="text-right">USD</TableHead>
							<TableHead className="text-right">SGD</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody className="text-xs tabular-nums">
						<TableRow>
							<TableCell className="font-sans">Ads</TableCell>
							<TableCell className="text-right">36.77</TableCell>
							<TableCell className="text-right">48.9</TableCell>
						</TableRow>
						<TableRow>
							<TableCell className="font-sans">PnL</TableCell>
							<TableCell className="text-right text-destructive">
								-$126.71
							</TableCell>
							<TableCell className="text-right text-destructive">
								-$168.53
							</TableCell>
						</TableRow>
					</TableBody>
				</Table>
			</DialogContent>
		</Dialog>
	);
}
