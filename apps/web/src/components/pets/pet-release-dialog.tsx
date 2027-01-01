"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";

import { useReleasePet } from "./pet-api";

/** The last question before a pet goes for good (#3610). */
export function PetReleaseDialog({
	name,
	onGone,
	onOpenChange,
	open,
	petId,
}: {
	/** Its name, or its species without one. */
	name: string;
	/** After the release. */
	onGone?: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	petId: string;
}) {
	const release = useReleasePet(petId, () => {
		onOpenChange(false);
		onGone?.();
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Release {name}?</DialogTitle>
					<DialogDescription>
						It leaves your inventory for good. It turns up on a game server
						later, with its name and level, and the first player who wins it
						over keeps it.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button
						onClick={() => onOpenChange(false)}
						type="button"
						variant="outline"
					>
						Keep it
					</Button>
					<Button
						busy={release.isPending}
						onClick={() => release.mutate({})}
						type="button"
						variant="destructive"
					>
						Release
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
