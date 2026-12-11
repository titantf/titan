"use client";

import type { MapAdminRow } from "@hype/contracts/maps-admin";
import { cn } from "@hype/ui/lib/utils";

import { modeChip } from "../mode-meta";

/** The maps to pick from: cover, title, BSP name and what needs doing. */
export function MapAdminList({
	onSelect,
	rows,
	selected,
}: {
	onSelect: (name: string) => void;
	rows: MapAdminRow[];
	selected: string | null;
}) {
	return (
		<ul aria-label="Maps" className="space-y-1">
			{rows.map((row) => {
				const active = row.name === selected;
				return (
					<li key={row.name}>
						<button
							aria-current={active ? "true" : undefined}
							className={cn(
								"flex w-full items-center gap-3 rounded-lg p-1.5 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
								active
									? "bg-primary text-primary-foreground"
									: "hover:bg-tint-strong"
							)}
							onClick={() => onSelect(row.name)}
							type="button"
						>
							<span
								className={cn(
									"flex aspect-video w-16 shrink-0 items-center justify-center overflow-hidden rounded-md font-semibold text-[10px]",
									active
										? "bg-primary-foreground/15"
										: "bg-tint-strong text-muted-foreground"
								)}
								style={
									row.cover?.tint
										? { backgroundColor: row.cover.tint }
										: undefined
								}
							>
								{row.cover ? (
									// biome-ignore lint/performance/noImgElement: R2 media, not optimisable
									<img
										alt=""
										className="size-full object-cover"
										height={36}
										loading="lazy"
										src={row.cover.url}
										width={64}
									/>
								) : (
									modeChip(row.mode)
								)}
							</span>
							<span className="min-w-0 flex-1">
								<span className="block truncate font-medium text-sm">
									{row.title}
								</span>
								<span
									className={cn(
										"block truncate text-xs",
										active
											? "text-primary-foreground/75"
											: "text-muted-foreground"
									)}
								>
									{row.name}
								</span>
							</span>
							<RowState active={active} row={row} />
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/** One short fact per row, most urgent first. Words, not colour alone. */
function RowState({ active, row }: { active: boolean; row: MapAdminRow }) {
	if (row.pendingShots > 0) {
		return (
			<span className="shrink-0 rounded-md bg-brand px-1.5 py-0.5 font-semibold text-brand-foreground text-xs tabular-nums">
				{row.pendingShots} new
			</span>
		);
	}
	if (row.capture.status === "failed") {
		return (
			<span
				className={cn("shrink-0 text-xs", active ? "" : "text-destructive")}
			>
				Capture failed
			</span>
		);
	}
	if (row.approvedShots === 0) {
		return (
			<span
				className={cn(
					"shrink-0 text-xs",
					active ? "text-primary-foreground/75" : "text-muted-foreground"
				)}
			>
				No pictures
			</span>
		);
	}
	return null;
}
