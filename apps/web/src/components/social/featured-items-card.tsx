"use client";

// The profile's Featured Items card (#1430): the items the player picked, or
// their rarest. On your own profile a button opens the picker.
import type { FeaturedItem } from "@hype/contracts/featured-items";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PencilIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { ItemTile } from "@/components/items/item-tile";

/** Loaded on first open: other players never need it. */
const FeaturedItemsPicker = dynamic(
	() => import("./featured-items-picker").then((m) => m.FeaturedItemsPicker),
	{ ssr: false }
);

export function FeaturedItemsCard({
	children,
	initial,
	own,
}: {
	/** The links under the items. */
	children: ReactNode;
	/** Read with the page on the server. */
	initial: FeaturedItem[];
	/** Your own profile: the edit button. */
	own: boolean;
}) {
	const router = useRouter();
	const [saved, setSaved] = useState<FeaturedItem[] | null>(null);
	const [open, setOpen] = useState(false);
	const [opened, setOpened] = useState(false);
	const items = saved ?? initial;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Featured Items</CardTitle>
				{own ? (
					<CardAction>
						<Button
							aria-label="Edit featured items"
							onClick={() => {
								setOpened(true);
								setOpen(true);
							}}
							size="icon-sm"
							title="Edit featured items"
							variant="ghost"
						>
							<PencilIcon />
						</Button>
					</CardAction>
				) : null}
			</CardHeader>
			<CardContent className="space-y-3">
				{items.length === 0 ? (
					<p className="text-muted-foreground text-sm">No featured items yet</p>
				) : (
					<div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8 lg:grid-cols-4">
						{items.map((item) => (
							<ItemTile
								copyId={item.copyId}
								item={{ ...item, itemId: item.itemId ?? item.id }}
								key={item.id}
								size="sm"
							/>
						))}
					</div>
				)}
				{children}
			</CardContent>
			{opened ? (
				<FeaturedItemsPicker
					onOpenChange={setOpen}
					onSaved={(shown) => {
						setSaved(shown);
						router.refresh();
					}}
					open={open}
				/>
			) : null}
		</Card>
	);
}
