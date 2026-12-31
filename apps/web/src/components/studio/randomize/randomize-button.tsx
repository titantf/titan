"use client";

// The Randomize button of the creator tools (#1660), the same in the Mission
// Maker, the HUD builder, the film tab and the loadout builder. A press rolls
// everything that is not locked. The arrow beside it opens the tool's options,
// a dice for each part and the locks. Every roll can be taken back, and
// nothing is saved by itself.

import { Button } from "@hype/ui/components/button";
import { PopoverTitle } from "@hype/ui/components/popover";
import { PopoverSheet } from "@hype/ui/components/popover-sheet";
import { SheetBody, SheetFooter } from "@hype/ui/components/sheet-parts";
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronDownIcon,
	DicesIcon,
	LockIcon,
	LockOpenIcon,
	Undo2Icon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Tip } from "@/components/mvm/options/tip";
import { TOUCH_ICON, TOUCH_ROW } from "@/components/mvm/touch";
import { isTextBox } from "@/components/mvm/use-edit-keys";
import { toast } from "@/lib/toast";

import { useKept } from "./use-kept";
import { isRollKey, useRollKeys } from "./use-roll-keys";

export interface RollPart {
	id: string;
	name: string;
}

export interface RandomizeProps {
	/** Whether the newest change is a roll that `onUndo` takes back. */
	canUndo: boolean;
	/** The tool's options, above the parts. */
	children?: ReactNode;
	className?: string;
	/** Only the dice, without its word, on a phone. */
	compact?: boolean;
	/** While what it rolls with is still loading. */
	disabled?: boolean;
	/** Where a roll is saved at once: no D and Ctrl+Z, only the buttons. */
	noKeys?: boolean;
	/** Rolls these parts and says what it did; null when it could not. A tool
	 * that has to load something first answers later. */
	onRoll: (
		parts: readonly string[],
		locked: readonly string[]
	) => string | null | Promise<string | null>;
	onUndo: () => void;
	/** The tool has its own Ctrl+Z. */
	ownUndoKey?: boolean;
	parts: readonly RollPart[];
	/** Which tool this is; its locks are kept under this name. */
	tool: string;
}

/** The parts to keep, kept in this browser per tool. */
function useLocks(tool: string, parts: readonly RollPart[]) {
	const [kept, keep] = useKept(`${tool}.locks`);
	const all = kept.split(",");
	const locked = parts.map(({ id }) => id).filter((id) => all.includes(id));
	return {
		isLocked: (id: string) => locked.includes(id),
		toggle: (id: string) =>
			keep(
				(locked.includes(id)
					? locked.filter((other) => other !== id)
					: [...locked, id]
				).join(",")
			),
	};
}

export function RandomizeButton({
	canUndo,
	children,
	className,
	compact,
	disabled: off,
	noKeys = false,
	onRoll,
	onUndo,
	ownUndoKey,
	parts,
	tool,
}: RandomizeProps) {
	// While a roll that has to load something is under way.
	const [rolling, setRolling] = useState(false);
	const { isLocked, toggle } = useLocks(tool, parts);
	const free = parts.filter(({ id }) => !isLocked(id)).map(({ id }) => id);
	const toastId = `randomize-${tool}`;
	const undo = useRef(onUndo);
	useEffect(() => {
		undo.current = onUndo;
	});
	// The toast's Undo is for the roll: a later change takes it away.
	useEffect(() => {
		if (!canUndo) {
			return;
		}
		return () => {
			toast.dismiss(toastId);
		};
	}, [canUndo, toastId]);

	const tell = (said: string | null) => {
		if (said) {
			toast.success(said, {
				action: { label: "Undo", onClick: () => undo.current() },
				id: toastId,
			});
		}
	};
	const roll = (ids: readonly string[]) => {
		if (off || rolling) {
			return;
		}
		if (ids.length === 0) {
			toast.info("Every part is locked. Unlock one to roll it.", {
				id: toastId,
			});
			return;
		}
		const locked = parts.filter(({ id }) => isLocked(id)).map(({ id }) => id);
		const answer = onRoll(ids, locked);
		if (answer instanceof Promise) {
			setRolling(true);
			answer
				.then(tell, () => toast.error("That didn't work. Roll again."))
				.finally(() => setRolling(false));
		} else {
			tell(answer);
		}
	};
	const rollFree = () => roll(free);
	useRollKeys({
		...(noKeys ? {} : { roll: rollFree }),
		...(noKeys || ownUndoKey || !canUndo ? {} : { undo: onUndo }),
	});

	const options = (
		<>
			{children}
			<ul aria-label="Parts" className="space-y-1">
				{parts.map((part) => (
					<PartRow
						disabled={off}
						key={part.id}
						locked={isLocked(part.id)}
						name={part.name}
						onLock={() => toggle(part.id)}
						onRoll={() => roll([part.id])}
						rolling={rolling}
					/>
				))}
			</ul>
		</>
	);
	const buttons = (
		<>
			<Button
				busy={rolling}
				className={cn("flex-1", TOUCH_ROW)}
				disabled={off || free.length === 0}
				onClick={rollFree}
			>
				<DicesIcon aria-hidden />
				{free.length === parts.length ? "Randomize all" : "Randomize unlocked"}
			</Button>
			<Button
				aria-label="Undo the last roll"
				className={TOUCH_ICON}
				disabled={!canUndo}
				onClick={onUndo}
				size="icon"
				variant="secondary"
			>
				<Undo2Icon aria-hidden />
			</Button>
		</>
	);

	return (
		<div className={cn("flex gap-px", className)} data-randomize={tool}>
			<Tip text={noKeys ? "Randomize" : "Randomize (D)"}>
				<Button
					aria-label="Randomize"
					busy={rolling}
					className={cn("flex-1 rounded-r-none", TOUCH_ROW)}
					disabled={off}
					onClick={rollFree}
					variant="secondary"
				>
					<DicesIcon aria-hidden />
					<span className={cn(compact && "max-sm:hidden")}>Randomize</span>
				</Button>
			</Tip>
			<PopoverSheet
				align="end"
				className="max-h-[min(34rem,var(--available-height))] w-80 max-w-[calc(100vw-1.5rem)] gap-0 overflow-hidden p-0"
				collisionPadding={12}
				label={<ChevronDownIcon aria-hidden />}
				onKeyDown={(event) => {
					if (
						!noKeys &&
						isRollKey(event.nativeEvent) &&
						!(event.repeat || isTextBox(event.target))
					) {
						event.preventDefault();
						rollFree();
					}
				}}
				title="Randomize"
				trigger={
					<Button
						aria-label="Randomize options"
						className={cn("rounded-l-none", TOUCH_ICON)}
						size="icon"
						variant="secondary"
					/>
				}
			>
				{(sheet) =>
					sheet ? (
						<>
							<SheetBody className="space-y-3 px-3 pb-3">{options}</SheetBody>
							<SheetFooter className="flex gap-1.5">{buttons}</SheetFooter>
						</>
					) : (
						<>
							<div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
								<PopoverTitle className="font-semibold">Randomize</PopoverTitle>
								{options}
							</div>
							<div className="flex gap-1.5 bg-muted/50 p-2">{buttons}</div>
						</>
					)
				}
			</PopoverSheet>
		</div>
	);
}

/** One part: roll only this, and the lock that keeps it as it is. */
function PartRow({
	disabled,
	locked,
	name,
	onLock,
	onRoll,
	rolling,
}: {
	disabled: boolean | undefined;
	locked: boolean;
	name: string;
	onLock: () => void;
	onRoll: () => void;
	/** While a roll is under way. */
	rolling: boolean;
}) {
	return (
		<li className="flex gap-1">
			<Button
				aria-label={`Randomize only ${name}`}
				busy={rolling}
				className={cn("min-w-0 flex-1 justify-between", TOUCH_ROW)}
				disabled={disabled || locked}
				onClick={onRoll}
				variant="ghost"
			>
				<span className="flex-1 truncate text-left">{name}</span>
				<DicesIcon aria-hidden className="text-muted-foreground" />
			</Button>
			<Button
				aria-label={`Keep ${name}`}
				aria-pressed={locked}
				className={cn(
					TOUCH_ICON,
					locked ? "text-foreground" : "text-muted-foreground"
				)}
				onClick={onLock}
				size="icon"
				variant={locked ? "secondary" : "ghost"}
			>
				{locked ? <LockIcon aria-hidden /> : <LockOpenIcon aria-hidden />}
			</Button>
		</li>
	);
}
