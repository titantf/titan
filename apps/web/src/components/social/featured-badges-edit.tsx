"use client";

// The button beside your profile header's badge row that opens its picker
// (#1430).
import { Button } from "@hype/ui/components/button";
import { PencilIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import type { PickerCoin } from "./featured-badges-picker";
import type { StaffLevels } from "./profile-medals-staff";

/** Loaded on first open: other players never need it. */
const FeaturedBadgesPicker = dynamic(
	() => import("./featured-badges-picker").then((m) => m.FeaturedBadgesPicker),
	{ ssr: false }
);

export function FeaturedBadgesEdit({
	bare,
	...picker
}: {
	/** No row yet: the button says what it is for. */
	bare: boolean;
	coins: PickerCoin[];
	levels: StaffLevels;
	saved: readonly string[];
	steamId: string;
}) {
	const [open, setOpen] = useState(false);
	const [opened, setOpened] = useState(false);
	return (
		<>
			<Button
				aria-label={bare ? undefined : "Edit featured badges"}
				onClick={() => {
					setOpened(true);
					setOpen(true);
				}}
				size={bare ? "sm" : "icon-sm"}
				title="Edit featured badges"
				variant={bare ? "outline" : "ghost"}
			>
				<PencilIcon />
				{bare ? "Feature your badges" : null}
			</Button>
			{opened ? (
				<FeaturedBadgesPicker {...picker} onOpenChange={setOpen} open={open} />
			) : null}
		</>
	);
}
