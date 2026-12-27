"use client";

import type { PetEggStock } from "@hype/contracts/pets/api";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { EggIcon } from "lucide-react";
import { useState } from "react";

import { SettingChoice } from "@/components/core/setting-choice";
import { KindRow } from "@/components/inventory/chest-kinds";
import { useFlags } from "@/hooks/use-flags";

import { HatchDialog } from "./hatch-dialog";
import { useOwnPets } from "./pet-api";
import { usePetsShown } from "./use-pets-shown";

function EggKind({ egg: { count, id, item } }: { egg: PetEggStock }) {
	const [open, setOpen] = useState(false);
	return (
		<KindRow kind={{ ...item, count }}>
			<Button
				className="max-sm:w-full"
				onClick={() => setOpen(true)}
				size="sm"
				variant="secondary"
			>
				<EggIcon />
				See odds and hatch
			</Button>
			<HatchDialog
				egg={{ function: item.function, id, itemId: item.itemId }}
				onOpenChange={setOpen}
				open={open}
			/>
		</KindRow>
	);
}

/**
 * The eggs a player can hatch (#1997), a number of them or all at once, like
 * the kinds of chest above their list, and the choice to let new ones hatch by
 * themselves (#2281). Wrapped eggs are left out. Nothing for a player under 18.
 */
export function EggKinds({ className }: { className?: string }) {
	const shown = usePetsShown();
	const { minor } = useFlags();
	const eggs = useOwnPets(shown && !minor).data?.eggs ?? [];
	return !shown || minor ? null : (
		<div className={cn("flex flex-col gap-4", className)}>
			{eggs.length > 0 && (
				<section aria-label="Eggs to hatch">
					<ul className="divide-y rounded-xl bg-card">
						{eggs.map((egg) => (
							<EggKind egg={egg} key={egg.item.itemId} />
						))}
					</ul>
				</section>
			)}
			<div className="rounded-xl bg-card px-4">
				<SettingChoice name="autoHatchEggs" />
			</div>
		</div>
	);
}
