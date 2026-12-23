"use client";

// "Open" on the birthday package (#1525): the item's own inventory window,
// where it is used, over the profile. Its code loads on the first press, so
// a profile's first load stays small (gifts/profile-bundle.test.ts).
import { Button } from "@hype/ui/components/button";
import { PackageOpenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

const InspectDialog = dynamic(
	() =>
		import("@/components/inventory/inspect-dialog").then(
			(m) => m.InspectDialog
		),
	{ ssr: false }
);

/**
 * `itemId` is the package's own copy in the player's inventory. Render it for
 * an opened package too: what came out shows after the server says "opened".
 */
export function OpenPackage({
	itemId,
	waiting,
}: {
	itemId: string;
	waiting: boolean;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	return (
		<>
			{waiting ? (
				<Button
					className="bday-gift-button shrink-0 text-[#121212] hover:text-[#121212]"
					onClick={() => setOpen(true)}
					size="sm"
				>
					<PackageOpenIcon /> Open
				</Button>
			) : null}
			{mounted ? (
				<InspectDialog
					id={open ? itemId : null}
					onOpenChange={(next) => {
						setOpen(next);
						if (!next) {
							// The page then says if it was opened.
							router.refresh();
						}
					}}
				/>
			) : null}
		</>
	);
}
