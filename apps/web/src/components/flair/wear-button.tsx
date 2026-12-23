"use client";

import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { CheckIcon, ShirtIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { toast } from "@/lib/toast";

import { useMyFlair } from "./use-my-flair";

/** Wear one profile item at once (#1525): it has no preset or slot to pick. */
export function useWearFlair(id: string) {
	const { equip, mine } = useMyFlair();
	const wear = async () => {
		const { findFlairItem } = await import("@hype/contracts/flair-catalog");
		const kind = findFlairItem(id)?.kind;
		if (!kind) {
			return;
		}
		try {
			await equip.mutateAsync({ itemId: id, kind });
			toast.success("Equipped", { description: "It shows on your profile." });
		} catch {
			// useMyFlair already said what went wrong.
		}
	};
	return {
		pending: equip.isPending,
		wear,
		worn: Object.values(mine.data?.equipped ?? {}).includes(id),
	};
}

function WearIcon({ pending, worn }: { pending: boolean; worn: boolean }) {
	if (pending) {
		return <Spinner />;
	}
	return worn ? <CheckIcon /> : <ShirtIcon />;
}

/**
 * "Wear it" for a profile item the player owns, wherever they see it: worn on
 * the press, without a trip to the Loadout. "Wearing it" while it is on.
 */
export function WearButton({
	id,
	...look
}: Pick<ComponentProps<typeof Button>, "className" | "size" | "variant"> & {
	id: string;
}) {
	const { pending, wear, worn } = useWearFlair(id);
	return (
		<Button disabled={worn || pending} onClick={wear} {...look}>
			<WearIcon pending={pending} worn={worn} />
			{worn ? "Wearing it" : "Wear it"}
		</Button>
	);
}
