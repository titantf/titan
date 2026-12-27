"use client";

import {
	craftFee,
	type FreeableLock,
	freed,
	lockOf,
	type Picks,
	type Slot,
	slotFor,
	slotsOf,
	validatePicks,
} from "@hype/contracts/blueprint-rules";
import type {
	Blueprint,
	CraftRecord,
	CraftRequest,
	CraftViewer,
	OwnedItem,
} from "@hype/contracts/blueprints";
import { type ReactNode, useState } from "react";

import { BackButton } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { formatCredits } from "@/lib/format";

import { BlueprintSheet } from "./blueprint-sheet";
import { CraftConfirmDialog } from "./craft-confirm-dialog";
import { CraftHistory } from "./craft-history";
import { CraftResult } from "./craft-result";
import { CraftingRules } from "./crafting-rules";
import { autoFill, craftableTimes } from "./fill";
import type { OnFree } from "./free-lock";
import { craftHint, type GoneReason, takesWeapons } from "./labels";
import type { SheetPhase } from "./output-drawing";
import { blueprintItemOf } from "./owned";
import { PoolChances } from "./pool-chances";
import { SlotItems } from "./slot-items";
import {
	SignInToCraft,
	WorkbenchActions,
	WorkbenchNotes,
} from "./workbench-notes";

/** One of three blocks, by who is looking and whether the sheet is open. */
function Pick3({
	signedIn,
	editing,
	whenEditing,
	whenDone,
	whenSignedOut,
}: {
	signedIn: boolean;
	editing: boolean;
	whenEditing: ReactNode;
	whenDone: ReactNode;
	whenSignedOut: ReactNode;
}) {
	if (!signedIn) {
		return whenSignedOut;
	}
	return editing ? whenEditing : whenDone;
}

/**
 * The workbench: one blueprint as a sheet, the player's items that fit the
 * slot being filled, and what can come out. Slots are filled by hand or with
 * "Fill for me"; the craft itself goes through the confirm dialog. `pending`
 * and `result` come from the craft request (the server rolls the result).
 */
export function Workbench({
	blueprint,
	inventory,
	viewer,
	limit,
	pending,
	result,
	gone,
	initialPicks,
	history,
	onBack,
	onCraft,
	onFree,
	onAgain,
}: {
	blueprint: Blueprint;
	inventory: OwnedItem[];
	viewer: CraftViewer | null;
	/** Crafts left today, or null without a limit. */
	limit: number | null;
	pending: boolean;
	result: CraftRecord | null;
	/** Why picked items are gone, by row id (from a refused craft). */
	gone?: Record<string, GoneReason>;
	initialPicks?: Picks;
	history: CraftRecord[];
	onBack: () => void;
	onCraft: (request: CraftRequest, items: OwnedItem[]) => void;
	/** Unequip an item, remove its heart or its listing. */
	onFree: OnFree;
	/** Clear the result to craft the same blueprint again. */
	onAgain: () => void;
}) {
	const [picks, setPicks] = useState<Picks>(initialPicks ?? {});
	const [activeKey, setActiveKey] = useState<string | null>(null);
	const [confirmOpen, setConfirmOpen] = useState(false);

	const working: SheetPhase = pending ? "crafting" : "edit";
	const phase: SheetPhase = result ? "revealed" : working;
	const editing = phase === "edit";
	const signedIn = viewer !== null;
	const viewerName = viewer?.name ?? "";
	const slots = slotsOf(blueprint);
	const check = validatePicks(blueprint, picks, inventory);
	const isOpen = (slot: Slot) => Boolean(check.issues[slot.key]);
	const active =
		slots.find((s) => s.key === activeKey && isOpen(s)) ?? slots.find(isOpen);
	// As they are in the inventory now: what one counts for can change.
	const items = slots.flatMap(({ key }) => {
		const pick = picks[key];
		return pick ? [inventory.find(({ id }) => id === pick.id) ?? pick] : [];
	});
	const times = craftableTimes(blueprint, inventory, limit ?? undefined);
	// With what is picked by hand it can work where "Fill for me" alone can not.
	const fillable = autoFill(blueprint, inventory, picks).complete;
	const lost = items.filter((item) => !inventory.some((i) => i.id === item.id));
	const stuck = inventory.filter(
		(row) => lockOf(row) && items.some((item) => item.id === row.id)
	);
	const fee = check.ok ? craftFee(blueprint, items) : 0;
	const todo = craftHint({
		empty: slots.length - items.length,
		limit,
		lost: lost.length,
		ok: check.ok,
		slots: slots.length,
	});
	const price =
		fee > 0 ? ` It costs ${formatCredits(fee, { unit: true })}.` : "";
	const hint = pending ? "Crafting…" : `${todo}${price}`;

	const onSlot = (slot: Slot) => {
		setActiveKey(slot.key);
		setPicks(({ [slot.key]: _taken, ...rest }) => rest);
	};
	const put = (slot: Slot | undefined, item: OwnedItem) => {
		if (!slot) {
			return;
		}
		setPicks((prev) => ({ ...prev, [slot.key]: item }));
		const next = slots.find(
			(s) => s.input === slot.input && s.key !== slot.key && isOpen(s)
		);
		setActiveKey(next?.key ?? null);
	};
	// An item freed from its last lock goes straight into a slot it fits, unless
	// the player has to put it in by hand.
	const free = (item: OwnedItem, lock: FreeableLock) => {
		onFree(item, lock);
		const now = freed(item, lock);
		if (!now.byHand) {
			put(slotFor(blueprint, now, picks, inventory, active?.key), now);
		}
	};
	const again = () => {
		setPicks({});
		setActiveKey(null);
		onAgain();
	};
	const craft = () =>
		onCraft(
			{
				blueprintId: blueprint.id,
				fee,
				inputs: Object.fromEntries(
					Object.entries(picks).map(([key, item]) => [key, item.id])
				),
			},
			items
		);

	return (
		<PageContainer className="space-y-4">
			<BackButton onClick={onBack}>All blueprints</BackButton>
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
				<div className="space-y-4">
					<BlueprintSheet
						activeKey={editing && signedIn ? (active?.key ?? null) : null}
						blueprint={blueprint}
						fee={fee}
						gone={gone}
						issues={editing ? check.issues : {}}
						limit={limit}
						onSlot={onSlot}
						phase={phase}
						picks={picks}
						result={result}
						viewerName={viewer ? viewer.name : null}
					/>
					<Pick3
						editing={!result}
						signedIn={signedIn}
						whenDone={
							result ? (
								<CraftResult
									craft={result}
									limit={limit}
									onAgain={again}
									onBack={onBack}
									timesLeft={times}
									viewerName={viewerName}
								/>
							) : null
						}
						whenEditing={
							<>
								{editing ? (
									<WorkbenchNotes
										blueprint={blueprint}
										gone={gone}
										inventory={inventory}
										limit={limit}
										lost={lost}
										onFree={free}
										stuck={stuck}
										times={times || Number(fillable)}
									/>
								) : null}
								<WorkbenchActions
									canClear={items.length > 0}
									canCraft={check.ok && limit !== 0}
									hint={hint}
									onClear={() => setPicks({})}
									onCraft={() => setConfirmOpen(true)}
									onFill={() =>
										setPicks(autoFill(blueprint, inventory, picks).picks)
									}
									pending={pending}
									replace={lost.length > 0}
								/>
							</>
						}
						whenSignedOut={<SignInToCraft />}
					/>
				</div>
				{/* One column on a phone: the rules go last, after the chances. */}
				<div className="max-lg:contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:space-y-4">
					<Pick3
						editing={editing}
						signedIn={signedIn}
						whenDone={<CraftHistory history={history} />}
						whenEditing={
							<SlotItems
								inventory={inventory}
								onFree={free}
								onPick={(item) => put(active, item)}
								picks={picks}
								slot={active ?? null}
							/>
						}
						whenSignedOut={null}
					/>
					<div className="max-lg:order-last">
						<CraftingRules
							daily={blueprint.dailyLimit !== null}
							free={blueprint.output.kind === "fixed"}
							paid={blueprint.output.kind === "pool"}
							usesUp={Boolean(blueprintItemOf(blueprint))}
							weapons={takesWeapons(blueprint)}
						/>
					</div>
				</div>
				<div className="lg:col-start-1">
					<PoolChances
						got={result?.result.itemId}
						inputs={items}
						output={blueprint.output}
					/>
				</div>
			</div>
			{signedIn ? (
				<CraftConfirmDialog
					blueprint={blueprint}
					items={items}
					onConfirm={craft}
					onOpenChange={setConfirmOpen}
					open={confirmOpen}
					viewerName={viewerName}
				/>
			) : null}
		</PageContainer>
	);
}
