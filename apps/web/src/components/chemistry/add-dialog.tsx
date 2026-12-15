"use client";

import type { ChemistryProgressView } from "@hype/contracts/chemistry";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { useAddCopies } from "./hooks";

const clamp = (n: number, max: number) =>
	Math.max(0, Math.min(max, Math.floor(Number.isFinite(n) ? n : 0)));

/** Pour copies into a running set: stepper, "Add all", running total, confirm. */
export function AddCopiesDialog({
	onOpenChange,
	run,
}: {
	onOpenChange: (open: boolean) => void;
	run: ChemistryProgressView | null;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={run !== null}>
			<DialogContent className="sm:max-w-md">
				{run ? (
					<AddCopiesForm onDone={() => onOpenChange(false)} run={run} />
				) : null}
			</DialogContent>
		</Dialog>
	);
}

function AddCopiesForm({
	onDone,
	run,
}: {
	onDone: () => void;
	run: ChemistryProgressView;
}) {
	const [includeProtected, setIncludeProtected] = useState(false);
	const room = run.needed - run.added;
	const available = run.eligible + (includeProtected ? run.protectedCopies : 0);
	const max = Math.min(room, available);
	const [count, setCount] = useState(max);
	const value = clamp(count, max);
	const add = useAddCopies(onDone);
	const { name } = run.target;
	const copies = (n: number) => `${n} ${n === 1 ? "copy" : "copies"}`;

	return (
		<>
			<DialogHeader>
				<DialogTitle>Add copies of {name}</DialogTitle>
				<DialogDescription>
					You own {copies(run.eligible)} you can add
					{run.protectedCopies > 0
						? `, plus ${run.protectedCopies} favourited or equipped`
						: ""}
					. The set takes {room} more.
				</DialogDescription>
			</DialogHeader>
			<div className="space-y-4">
				<div className="flex items-center gap-2">
					<Button
						aria-label="One fewer"
						disabled={value <= 1}
						onClick={() => setCount(value - 1)}
						size="icon"
						variant="outline"
					>
						<MinusIcon />
					</Button>
					<Label className="sr-only" htmlFor="chem-count">
						Copies to add
					</Label>
					<Input
						className="w-24 text-center font-display text-lg tabular-nums"
						id="chem-count"
						inputMode="numeric"
						max={max}
						min={1}
						onChange={(e) => setCount(Number(e.target.value))}
						type="number"
						value={value}
					/>
					<Button
						aria-label="One more"
						disabled={value >= max}
						onClick={() => setCount(value + 1)}
						size="icon"
						variant="outline"
					>
						<PlusIcon />
					</Button>
					<Button
						disabled={max === 0 || value === max}
						onClick={() => setCount(max)}
						variant="secondary"
					>
						Add all
					</Button>
				</div>
				{run.protectedCopies > 0 ? (
					<div className="flex items-start gap-2">
						<Checkbox
							checked={includeProtected}
							id="chem-protected"
							onCheckedChange={(checked) => {
								setIncludeProtected(checked === true);
								setCount(
									Math.min(
										room,
										run.eligible + (checked === true ? run.protectedCopies : 0)
									)
								);
							}}
						/>
						<Label
							className="font-normal leading-snug"
							htmlFor="chem-protected"
						>
							Also add my favourited copies and the copy I have equipped
						</Label>
					</div>
				) : null}
				<p className="font-display text-2xl tabular-nums">
					{run.added + value} of {run.needed}
				</p>
				<p className="text-muted-foreground text-sm">
					{value > 0
						? `Pour ${copies(value)} of ${name} into the ${run.rarity} set? They are destroyed and cannot come back out.`
						: "You have no copies of this item to add."}
				</p>
			</div>
			<DialogFooter>
				<Button
					disabled={value < 1 || add.isPending}
					onClick={() =>
						add.mutate({ count: value, id: run.id, includeProtected })
					}
				>
					Add {copies(value)}
				</Button>
			</DialogFooter>
		</>
	);
}
