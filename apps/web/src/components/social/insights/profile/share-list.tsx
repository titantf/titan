"use client";

// Rows of "what, how many, how much of the whole" on the Insights page
// (#924): countries, the places views came from, links.
import { Button } from "@hype/ui/components/button";
import { type ReactNode, useState } from "react";

import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";

/** Rows before "Show all". */
const SHORT = 6;

const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "United States"; a code without a name stays as it is. */
function countryName(code: string): string {
	try {
		return REGION_NAMES.of(code) ?? code;
	} catch {
		return code;
	}
}

export interface ShareRow {
	key: string;
	label: ReactNode;
	n: number;
}

export const countryRows = (
	countries: { code: string; n: number }[]
): ShareRow[] =>
	countries.map(({ code, n }) => ({
		key: code,
		label: (
			<>
				<Flag code={code} />
				<span className="truncate">{countryName(code)}</span>
			</>
		),
		n,
	}));

const shareText = (n: number, total: number) => {
	const percent = Math.round((n / total) * 100);
	return percent === 0 ? "<1%" : `${percent}%`;
};

export function ShareList({
	rows,
	empty,
}: {
	empty: string;
	rows: ShareRow[];
}) {
	const [all, setAll] = useState(false);
	const total = rows.reduce((sum, row) => sum + row.n, 0);
	if (total === 0) {
		return <p className="text-muted-foreground text-sm">{empty}</p>;
	}
	return (
		<div className="space-y-2">
			<ol className="space-y-2.5">
				{(all ? rows : rows.slice(0, SHORT)).map((row) => (
					<li className="space-y-1" key={row.key}>
						<div className="flex items-center justify-between gap-3 text-sm">
							<span className="flex min-w-0 items-center gap-2">
								{row.label}
							</span>
							<span className="shrink-0 tabular-nums">
								<Num value={row.n} />{" "}
								<span className="text-muted-foreground">
									{shareText(row.n, total)}
								</span>
							</span>
						</div>
						<div aria-hidden className="h-1.5 rounded-full bg-tint">
							<div
								className="h-full rounded-full bg-chart-1"
								style={{ width: `${(row.n / total) * 100}%` }}
							/>
						</div>
					</li>
				))}
			</ol>
			{rows.length > SHORT ? (
				<Button
					className="-ml-2"
					onClick={() => setAll((open) => !open)}
					size="sm"
					variant="ghost"
				>
					{all ? "Show fewer" : `Show all ${rows.length}`}
				</Button>
			) : null}
		</div>
	);
}
