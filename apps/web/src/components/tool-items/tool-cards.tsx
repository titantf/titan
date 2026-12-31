"use client";

// The two cards a tool item has in the inspect view, the same for Paint Cans
// (#1357) and the Title Resizer (#1676): the tool's own card with its Use
// button, and the line of a copy a tool was used on, with the way back.
import type { InventoryRow } from "@hype/contracts/inventory";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { HoldButton } from "@/components/core/micro/hold-button";
import {
	useActionError,
	useInvalidateInventory,
} from "@/components/inventory/hooks";
import { toast } from "@/lib/toast";

/** A tool you own: what it does, and Use. `children` is its picker. */
export function ToolCard({
	busy,
	icon,
	name,
	text,
	use,
	onUse,
	children,
}: {
	/** What it was used for is still being saved. */
	busy?: boolean;
	icon: ReactNode;
	name: string;
	text: string;
	/** The Use button's icon and words. */
	use: ReactNode;
	onUse: () => void;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center gap-3 rounded-lg bg-tint p-3">
			{icon}
			<div className="min-w-0 flex-1">
				<p className="font-medium text-sm">{name}</p>
				<p className="text-muted-foreground text-xs">{text}</p>
			</div>
			<Button busy={busy} className="max-sm:w-full" onClick={onUse} size="sm">
				{use}
			</Button>
			{children}
		</div>
	);
}

/** What a tool did to a copy, and undoing it for the copy's owner. */
export function ToolMarkLine({
	icon,
	line,
	owned,
	hold,
	done,
	undo,
	onDone,
}: {
	icon: ReactNode;
	/** "Title Size: 125%". */
	line: string;
	owned: boolean;
	/** The words on the button: "Hold to reset size". */
	hold: string;
	/** The toast after it. */
	done: string;
	undo: () => Promise<{ item: InventoryRow }>;
	onDone: () => void;
}) {
	const invalidate = useInvalidateInventory();
	const remove = useMutation({
		mutationFn: undo,
		onError: useActionError(),
		onSuccess: () => {
			toast.success(done);
			onDone();
			invalidate();
		},
	});
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-tint px-3 py-2.5">
			<p className="flex min-w-0 flex-1 items-center gap-2 text-sm">
				{icon}
				<span className="min-w-0 break-words">{line}</span>
			</p>
			{owned ? (
				<HoldButton
					busy={remove.isPending}
					disabled={remove.isPending}
					onConfirm={() => remove.mutate()}
					size="sm"
					variant="ghost"
				>
					{hold}
				</HoldButton>
			) : null}
		</div>
	);
}
