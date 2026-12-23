import { Button } from "@hype/ui/components/button";
import { HammerIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ResetClock } from "@/components/core/reset-clock";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

import { countLabel } from "@/lib/format";
import { freeableFor, needsOf } from "./fill";
import { LockedRows, type OnFree } from "./free-lock";
import { GONE_TEXT, missingText } from "./labels";
import type { Blueprint, GoneReason, OwnedItem } from "./types";

/** A quiet note under the sheet: why crafting is not possible right now. */
function Note({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div className="flex gap-3 rounded-2xl bg-warning/10 p-4" role="status">
			<TriangleAlertIcon
				aria-hidden="true"
				className="mt-0.5 size-4 shrink-0 text-warning"
			/>
			<div className="min-w-0 space-y-1 text-sm">
				<p className="font-medium">{title}</p>
				<div className="text-muted-foreground">{children}</div>
			</div>
		</div>
	);
}

/** Locked items named in the note; "Your items" has the rest. */
const SHOWN = 3;

/** The items that would fill the sheet, each with what frees it. */
function WouldFit({ items, onFree }: { items: OwnedItem[]; onFree: OnFree }) {
	const more = items.length - SHOWN;
	return (
		<>
			<p className="mt-1.5">These would fit once they are free:</p>
			<LockedRows items={items.slice(0, SHOWN)} onFree={onFree} />
			{more > 0 ? (
				<p className="mt-1.5">
					{countLabel(more, "more item")} under Your items.
				</p>
			) : null}
		</>
	);
}

/**
 * What stands in the way of a craft, most urgent first: a picked item that
 * is gone, the daily limit, a picked item that was locked since, or items
 * the player does not have yet.
 */
export function WorkbenchNotes({
	blueprint,
	inventory,
	limit,
	times,
	lost,
	stuck,
	gone = {},
	onFree,
}: {
	blueprint: Blueprint;
	inventory: OwnedItem[];
	limit: number | null;
	/** How many times the blueprint can be crafted right now. */
	times: number;
	/** Picked items that are no longer in the inventory. */
	lost: OwnedItem[];
	/** Picked items that were worn, listed or favourited since. */
	stuck: OwnedItem[];
	gone?: Record<string, GoneReason>;
	onFree: OnFree;
}) {
	if (lost.length > 0) {
		return (
			<Note title="An item you picked is no longer yours">
				{lost.map((item) => (
					<p key={item.id}>
						{item.quality} <ColouredText text={item.name} />{" "}
						{GONE_TEXT[gone[item.id] ?? "traded"]} while this sheet was open.
						Nothing was crafted and nothing was destroyed.
					</p>
				))}
			</Note>
		);
	}
	if (limit === 0) {
		return (
			<Note title="Daily limit reached">
				You have crafted this {blueprint.dailyLimit} times today. The limit
				resets at <ResetClock />.
			</Note>
		);
	}
	if (stuck.length > 0) {
		return (
			<Note title="An item you picked cannot go in now">
				<LockedRows items={stuck} onFree={onFree} />
			</Note>
		);
	}
	if (times > 0) {
		return null;
	}
	const needs = needsOf(blueprint, inventory);
	const locked = freeableFor(needs, inventory);
	return (
		<Note title="You cannot craft this yet">
			You are missing {missingText(needs)}.
			{locked.length > 0 ? <WouldFit items={locked} onFree={onFree} /> : null}
		</Note>
	);
}

/** "Fill for me", "Clear", what is still to do, and the Craft button. */
export function WorkbenchActions({
	hint,
	replace,
	canClear,
	canCraft,
	pending,
	onFill,
	onClear,
	onCraft,
}: {
	/** What is still to do, or that the sheet is ready. */
	hint: string;
	/** A picked item is gone: "Fill for me" reads "Replace for me". */
	replace: boolean;
	canClear: boolean;
	canCraft: boolean;
	pending: boolean;
	onFill: () => void;
	onClear: () => void;
	onCraft: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<Button disabled={pending} onClick={onFill} variant="secondary">
				{replace ? "Replace for me" : "Fill for me"}
			</Button>
			<Button disabled={pending || !canClear} onClick={onClear} variant="ghost">
				Clear
			</Button>
			<p
				aria-live="polite"
				className="ml-auto text-muted-foreground text-sm max-sm:w-full"
				role="status"
			>
				{hint}
			</p>
			<Button
				className="max-sm:w-full"
				disabled={!canCraft || pending}
				onClick={onCraft}
				size="lg"
			>
				<HammerIcon data-icon="inline-start" />
				Craft
			</Button>
		</div>
	);
}

/** Signed out: the sheet is read only, and this says how to start. */
export function SignInToCraft() {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4">
			<p className="text-sm">
				<span className="font-medium">Sign in to craft.</span>{" "}
				<span className="text-muted-foreground">
					The slots fill from your own inventory.
				</span>
			</p>
			<SteamSignInButton size="default" />
		</div>
	);
}
