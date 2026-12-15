"use client";

import { CheckIcon, LockIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { countLabel } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import type { InputNeed } from "./fill";
import { recipeText, sheetRows } from "./group";
import {
	CATEGORY_LABEL,
	missingText,
	outputPhrase,
	outputQuality,
	sheetNumber,
} from "./labels";
import type { Blueprint } from "./types";

/** What the list knows about one blueprint for the signed-in player. */
export interface BlueprintStatus {
	/** Crafts left today, or null without a limit. */
	limit: number | null;
	needs: InputNeed[];
	/** How many times it can be crafted right now. */
	times: number;
}

const COUNT =
	"absolute -top-1.5 -right-1.5 rounded-full bg-foreground px-1 font-semibold text-[10px] text-background tabular-nums leading-4";

function StatusLine({ status }: { status: BlueprintStatus }) {
	if (status.limit === 0) {
		return <span>Daily limit reached. It resets at 00:00 UTC.</span>;
	}
	if (status.times > 0) {
		return (
			<span className="flex items-center gap-1.5 text-foreground">
				<CheckIcon aria-hidden="true" className="size-3.5 text-success" />
				You have everything
				{status.limit === null ? "" : `, ${status.limit} left today`}
			</span>
		);
	}
	const locked = status.needs.reduce((sum, need) => sum + need.locked, 0);
	return (
		<span>
			Missing {missingText(status.needs)}
			{locked > 0 ? (
				<span className="mt-0.5 flex items-center gap-1.5">
					<LockIcon aria-hidden="true" className="size-3" />
					{countLabel(locked, "item")} that fit {locked === 1 ? "is" : "are"}{" "}
					locked
				</span>
			) : null}
		</span>
	);
}

/**
 * One blueprint in the list: its inputs as small outlines, an arrow, the
 * output, and whether the player can craft it now. The whole card opens the
 * workbench. `status` is null when signed out.
 */
export function BlueprintCard({
	blueprint,
	status,
	onOpen,
}: {
	blueprint: Blueprint;
	status: BlueprintStatus | null;
	onOpen: () => void;
}) {
	const { output } = blueprint;
	const quality = outputQuality(output);
	const ready = Boolean(status && status.times > 0);
	return (
		<button
			className="flex h-full w-full flex-col rounded-2xl bg-card p-4 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring"
			onClick={onOpen}
			type="button"
		>
			<span className="flex w-full items-start justify-between gap-3">
				<span className="min-w-0">
					<span className="block text-muted-foreground text-xs">
						{sheetNumber(blueprint.number)} ·{" "}
						{CATEGORY_LABEL[blueprint.category]}
					</span>
					<span className="mt-0.5 block font-semibold">{blueprint.name}</span>
				</span>
				{ready && status ? (
					<span className="shrink-0 text-right">
						<span className="block font-display font-extrabold text-2xl text-brand-text tabular-nums leading-none">
							× {status.times}
						</span>
						<span className="block text-[11px] text-muted-foreground">
							craftable now
						</span>
					</span>
				) : null}
			</span>
			<span aria-hidden="true" className="bp mt-4 flex items-center gap-3">
				<span className="flex min-w-0 flex-wrap gap-2.5">
					{sheetRows(blueprint).map(({ key, count, input }) => {
						const q = input.item?.quality ?? input.match.quality;
						return (
							<span
								className="bp-mini"
								data-any={input.item ? undefined : ""}
								key={key}
								style={(q ? { "--q": qualityColor(q) } : {}) as CSSProperties}
							>
								{input.item ? (
									<ItemImg alt="" image={input.item.image} size={44} />
								) : (
									<span className="font-semibold text-[10px] uppercase">
										{input.same ? "Same" : "Any"}
									</span>
								)}
								<span className={COUNT}>×{count}</span>
							</span>
						);
					})}
				</span>
				<span className="bp-arrow ml-auto w-8 shrink-0">
					<svg aria-hidden="true" viewBox="0 0 10 8">
						<path d="M10 4 0 0v8z" />
					</svg>
				</span>
				<span
					className="item-frame relative flex size-14 shrink-0 items-center justify-center p-1.5"
					{...itemFrame(quality)}
				>
					{output.kind === "fixed" ? (
						<ItemImg alt="" image={output.item.image} size={56} />
					) : (
						<span
							className="font-display font-extrabold text-3xl leading-none"
							style={{ color: qualityColor(quality) }}
						>
							?
						</span>
					)}
					{output.kind === "fixed" && output.quantity > 1 ? (
						<span className={COUNT}>×{output.quantity}</span>
					) : null}
				</span>
			</span>
			<span className="mt-3 block text-sm">
				{recipeText(blueprint)}
				<span className="text-muted-foreground"> makes </span>
				{outputPhrase(output)}
			</span>
			{status ? (
				<span className="mt-auto block pt-3 text-muted-foreground text-xs">
					<StatusLine status={status} />
				</span>
			) : null}
		</button>
	);
}
