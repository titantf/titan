"use client";

import type { BulkJob } from "@hype/contracts/bulk-jobs";
import { Button } from "@hype/ui/components/button";
import {
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { EggIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";

import { bulkTitle, kindNote } from "@/components/bulk-jobs/bulk-words";
import { useMarkSeen } from "@/components/bulk-jobs/use-bulk-jobs";
import { OpeningFooter } from "@/components/inventory/chest-reel/opening-footer";
import { formatNumberFull } from "@/lib/format";

import { HatchStage } from "./hatch-stage";
import { focusTitle, HatchedPet, HatchedTitle } from "./hatched-pet";
import { useOwnPets } from "./pet-api";
import { useEggHatching } from "./use-egg-hatching";
import { useHatching } from "./use-hatching";

/** "Hatching 12 eggs", then "You hatched an Epic Seal" or "Hatched 12 eggs". */
function Title({ job, settled }: { job: BulkJob; settled: boolean }) {
	const pet = job.best?.pet;
	if (!settled) {
		return job.done === 1
			? "Hatching your egg"
			: `Hatching ${formatNumberFull(job.done)} eggs`;
	}
	if (!pet || job.total > 1) {
		return bulkTitle(job);
	}
	return <HatchedTitle pet={pet} unusual={job.best?.unusual ?? null} />;
}

/** After the hatching: the pet's own window, the next egg, done. */
function Actions({
	copyId,
	onClose,
	onInspect,
}: {
	/** The one pet that hatched. */
	copyId: string | undefined;
	onClose: () => void;
	onInspect: (copyId: string) => void;
}) {
	const pets = useOwnPets();
	const { busy, hatch } = useEggHatching();
	// Not while the list is read again: it may still count the egg just used.
	const egg = pets.isFetching ? undefined : pets.data?.eggs[0];
	return (
		<>
			{copyId ? (
				<Button onClick={() => onInspect(copyId)} variant="ghost">
					Open pet
				</Button>
			) : null}
			{egg || busy ? (
				<Button
					busy={busy}
					onClick={() =>
						egg ? hatch({ count: 1, itemId: egg.item.itemId }) : undefined
					}
					variant="secondary"
				>
					<EggIcon />
					Hatch another
				</Button>
			) : null}
			<Button onClick={onClose}>Done</Button>
		</>
	);
}

/**
 * What a hatching gave (#1997), inside the result window of bulk jobs: one
 * animation for the whole job, of its rarest pet, then every pet. All of them
 * are in the inventory before the egg on the screen moves.
 */
export function EggsResult({
	children,
	job,
	lines,
	onClose,
	onInspect,
}: {
	/** Every pet of a batch, rarest first. */
	children: ReactNode;
	job: BulkJob;
	/** What did not hatch, and why. */
	lines: ReactNode;
	onClose: () => void;
	/** Opens a pet's own window. */
	onInspect: (copyId: string) => void;
}) {
	const { finish, phase } = useHatching({
		rarity: job.best?.pet?.rarity,
		// One that hatched by itself (#2281) needs no animation any more.
		seen: job.seen || job.auto,
		unusual: Boolean(job.best?.unusual),
	});
	const markSeen = useMarkSeen();
	const settled = phase === "done";
	const unseen = settled && !job.seen;
	// Closed before the pet was there: the toast offers the result again.
	useEffect(() => {
		if (unseen) {
			markSeen(job.id);
		}
	}, [job.id, markSeen, unseen]);

	const { best } = job;
	const pet = best?.pet;
	const alone = job.total === 1;
	const batch = alone ? null : children;
	return (
		<>
			<DialogHeader>
				<DialogTitle
					className="outline-none"
					key={settled ? "done" : "hatching"}
					ref={settled ? focusTitle : undefined}
					tabIndex={-1}
				>
					<Title job={job} settled={settled} />
				</DialogTitle>
				<DialogDescription>
					{alone && pet ? "It is in your inventory." : kindNote(job)}
				</DialogDescription>
			</DialogHeader>
			{best && pet && !settled ? (
				<HatchStage
					eggImage={best.eggImage}
					item={best.item}
					pet={pet}
					phase={phase}
					unusual={best.unusual}
				/>
			) : null}
			{settled ? (
				<>
					{best && pet ? (
						<HatchedPet
							alone={alone}
							copyId={best.copyId}
							item={best.item}
							onLeave={onClose}
							pet={pet}
							unusual={best.unusual}
						/>
					) : null}
					{lines}
					{batch}
				</>
			) : null}
			<OpeningFooter label="Skip the animation" settled={settled}>
				{settled ? (
					<Actions
						copyId={alone ? best?.copyId : undefined}
						onClose={onClose}
						onInspect={onInspect}
					/>
				) : (
					<Button onClick={finish} variant="secondary">
						Skip
					</Button>
				)}
			</OpeningFooter>
		</>
	);
}
