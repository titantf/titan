"use client";

// "Use on all classes", "Choose classes" and "Update the other classes" in the
// footer of a slot's window: the same for a TF2 item (./spread-row, #1912) and
// for one of titan.tf (./slot-spread, #7004).

import type { TfClass } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { CheckIcon } from "lucide-react";

import { ActionRow } from "@/components/site/footer-actions";
import { classTitle } from "@/components/tf2/classes";
import { ClassFaces } from "@/components/tf2/slot-card";

/** Why there is nothing left to do, or the other classes that have it. */
function rowNote(done: string | undefined, wearers: readonly TfClass[]) {
	if (done) {
		return (
			<>
				<CheckIcon aria-hidden className="size-3.5 shrink-0" />
				{done}
			</>
		);
	}
	return wearers.length > 0 ? (
		<>
			Also on
			<ClassFaces classes={wearers} />
			<span className="sr-only">{wearers.map(classTitle).join(", ")}</span>
		</>
	) : null;
}

export function ClassRow({
	busy,
	choose = "Choose classes",
	disabled = false,
	done,
	looks,
	onAll,
	onChoose,
	onUpdate,
	wearers,
}: {
	/** A save is on its way. */
	busy: boolean;
	/** What opens the panel with the classes. */
	choose?: string;
	/** What the classes have is not known yet. */
	disabled?: boolean;
	/** Why there is nothing left to do; undefined while there is. */
	done: string | undefined;
	/** How many other classes have the item with another look. */
	looks: number;
	onAll: () => void;
	/** Undefined where there is nothing to choose. */
	onChoose: (() => void) | undefined;
	onUpdate: () => void;
	/** The other classes that have it. */
	wearers: readonly TfClass[];
}) {
	return (
		<ActionRow label="Other classes" note={rowNote(done, wearers)}>
			{done ? null : (
				<Button
					busy={busy}
					disabled={disabled}
					onClick={onAll}
					variant="secondary"
				>
					Use on all classes
				</Button>
			)}
			{onChoose ? (
				<Button onClick={onChoose} variant="outline">
					{choose}
				</Button>
			) : null}
			{looks > 0 && !done ? (
				<Button busy={busy} onClick={onUpdate} variant="outline">
					{looks === 1
						? "Update the other class"
						: `Update the other ${looks} classes`}
				</Button>
			) : null}
		</ActionRow>
	);
}
