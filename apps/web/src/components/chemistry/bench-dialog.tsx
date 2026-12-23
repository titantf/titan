"use client";

import type {
	ChemistryProgressView,
	ChemistrySetView,
} from "@hype/contracts/chemistry";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";

import { Bench } from "./bench";
import { benchNote } from "./set-note";

/**
 * Your bench, over the item window of a set that cannot start yet: complete
 * or abandon a set here, then start the one you came for.
 */
export function BenchDialog({
	blocked,
	onOpenChange,
	onStart,
	open,
	runs,
	starting,
}: {
	blocked: ChemistrySetView["blocked"];
	onOpenChange: (open: boolean) => void;
	onStart: () => void;
	open: boolean;
	runs: ChemistryProgressView[];
	starting: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>Your bench</DialogTitle>
					<DialogDescription>{benchNote(blocked)}</DialogDescription>
				</DialogHeader>
				<Bench className="xl:grid-cols-3" runs={runs} />
				{blocked ? null : (
					<DialogFooter>
						<Button disabled={starting} onClick={onStart}>
							Start this set
						</Button>
					</DialogFooter>
				)}
			</DialogContent>
		</Dialog>
	);
}
