// The parts the Settings page (pages/settings.tsx) is built from: a row with
// its name and description from the settings index (so the search names it
// the same), a section's title and card, the Updates action and the
// concurrency slider.
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Progress } from "@hype/ui/components/progress";
import { Slider } from "@hype/ui/components/slider";
import { cn } from "cn";
import { RotateCcwIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";

import { useCommand } from "../lib/queries";
import { markOfSetting, marksInGroup } from "../lib/setting-dates";
import {
	SETTINGS,
	type SettingKey,
	type SettingsGroup,
	settingAnchor,
} from "../lib/settings-index";
import { downloadPercent, useUpdateStatus } from "../lib/updates";
import { NewIn, NewSetting } from "./new-setting";
import { useRestartToUpdate } from "./update-prompt";

export const MAX_CONCURRENCY = 16;

/** Ids of a settings row's label and control (`<Label htmlFor>` + `aria-labelledby`). */
export const rowIds = (id: string) => ({ control: id, label: `${id}-label` });

export function Row({
	children,
	description,
	id,
	setting,
}: {
	children: ReactNode;
	/** Live text in place of the index's description (a path, a state). */
	description?: ReactNode;
	/** Id of the row's main control, which the label names. */
	id?: string;
	setting: SettingKey;
}) {
	const info = SETTINGS[setting];
	return (
		<div
			className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 py-3"
			id={settingAnchor(setting)}
		>
			<div className="min-w-48 flex-1">
				{/* Beside the label: the control's name stays the setting's. */}
				<div className="flex items-center gap-2">
					<Label
						htmlFor={id ? rowIds(id).control : undefined}
						id={id ? rowIds(id).label : undefined}
					>
						{info.label}
					</Label>
					<NewSetting id={markOfSetting(setting)} />
				</div>
				<p className="mt-1 text-muted-foreground text-xs">
					{description ?? info.description}
				</p>
			</div>
			<div className="flex shrink-0 flex-wrap items-center gap-2">
				{children}
			</div>
		</div>
	);
}

/** A section's rows on one card. Room keeps them apart, not lines. */
export function RowCard({ children }: { children: ReactNode }) {
	return (
		<div className="mt-2.5 rounded-[20px] bg-card px-5 py-2">{children}</div>
	);
}

export function SectionTitle({
	children,
	className,
	group,
	id,
}: {
	children: ReactNode;
	className?: string;
	/** Its settings in the index: the title is marked while one is new. */
	group: SettingsGroup;
	id: string;
}) {
	return (
		<div className={cn("flex items-center gap-2 px-1", className)}>
			<h2
				className="font-medium text-muted-foreground text-xs uppercase tracking-wider"
				id={id}
			>
				{children}
			</h2>
			<NewIn ids={marksInGroup(group)} />
		</div>
	);
}

/** The Updates row's control: check, how far the download is, or restart. */
export function UpdateAction() {
	const status = useUpdateStatus().data;
	const restart = useRestartToUpdate();
	const check = useCommand("check_for_update");
	if (status?.phase === "ready") {
		return (
			<Button
				busy={restart.isPending}
				onClick={() => restart.mutate(undefined)}
			>
				<RotateCcwIcon data-icon="inline-start" />
				Restart to update
			</Button>
		);
	}
	if (status?.phase === "downloading") {
		return (
			<Progress
				aria-label="Update download"
				className="w-40"
				value={downloadPercent(status.downloaded, status.total)}
			/>
		);
	}
	return (
		<Button
			busy={check.isPending}
			disabled={!status?.configured || status.phase === "checking"}
			onClick={() => check.mutate(undefined)}
			variant="outline"
		>
			Check for updates
		</Button>
	);
}

/** Base UI hands a one-thumb slider's value over as a number or a list. */
const thumbValue = (next: number | readonly number[], fallback: number) =>
	typeof next === "number" ? next : (next[0] ?? fallback);

/**
 * Download concurrency as a slider from 1 to 16 with the number beside it,
 * as titan.tf's settings show stepped numbers. Dragging or the arrow keys
 * move it at once; the change is saved when the thumb is let go, not on
 * every step.
 */
export function ConcurrencySlider({
	disabled,
	onChange,
	value,
}: {
	disabled?: boolean;
	onChange: (value: number) => void;
	value: number;
}) {
	// Where the thumb is while it moves; the saved value otherwise.
	const [moving, setMoving] = useState<number | null>(null);
	const shown = moving ?? value;
	return (
		<div className="flex w-80 items-center gap-3">
			<Slider
				className="min-w-0 flex-1 py-2"
				disabled={disabled}
				max={MAX_CONCURRENCY}
				min={1}
				onValueChange={(next) => setMoving(thumbValue(next, shown))}
				onValueCommitted={(next) => {
					const picked = thumbValue(next, shown);
					setMoving(null);
					if (picked !== value) {
						onChange(picked);
					}
				}}
				step={1}
				thumbLabel={SETTINGS.concurrency.label}
				value={[shown]}
			/>
			<span
				aria-hidden="true"
				className="w-6 shrink-0 text-right text-sm tabular-nums"
			>
				{shown}
			</span>
		</div>
	);
}
