"use client";

// "Use on all classes", "Choose classes" and "Update the other classes" under
// what a slot holds: the same row for a TF2 item (./spread-row, #1912) and for
// one of titan.tf (./slot-spread, #7004).

import type { TfClass } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { CheckIcon } from "lucide-react";

import { classTitle } from "@/components/tf2/classes";
import { ClassFaces } from "@/components/tf2/slot-card";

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
		<section aria-label="Other classes" className="space-y-2">
			<div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
				<h3 className="font-medium text-sm">Other classes</h3>
				{wearers.length > 0 ? (
					<>
						<ClassFaces classes={wearers} />
						<span className="sr-only">
							{wearers.map(classTitle).join(", ")}
						</span>
					</>
				) : null}
			</div>
			<div className="flex flex-wrap items-center gap-2">
				{done ? (
					<p className="flex items-center gap-1.5 text-muted-foreground text-sm">
						<CheckIcon aria-hidden className="size-4 shrink-0" />
						{done}
					</p>
				) : (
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
			</div>
		</section>
	);
}
