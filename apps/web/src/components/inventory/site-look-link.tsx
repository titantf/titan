import { siteItemOfFunction } from "@hype/contracts/site-items";
import { Button } from "@hype/ui/components/button";
import { ShirtIcon } from "lucide-react";
import Link from "next/link";

import { EquipButton, type EquipItem } from "./equip-button";

/** Flair is worn at once, so there is no slot to ask for. */
const noStep = () => undefined;

/**
 * Put a site look (#933) on: Flair is worn right here, a Wardrobe piece shows
 * in the Loadout's Cosmetics. Nothing for any other item.
 */
export function SiteLookButton({ item }: { item: EquipItem }) {
	const look = siteItemOfFunction(item.function);
	if (!look) {
		return null;
	}
	if (look.source === "flair") {
		return <EquipButton item={item} onEquip={noStep} />;
	}
	return (
		<Button
			nativeButton={false}
			render={<Link href="/loadout?tab=cosmetics" />}
			size="sm"
			variant="outline"
		>
			<ShirtIcon />
			See it in your Loadout
		</Button>
	);
}
