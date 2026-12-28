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

import { GotItems } from "@/components/inventory/got-items";

import { useT } from "@/i18n/provider";
import { BundleItems } from "./bundle-dialog";
import type { BuyMysteryboxResult } from "./types";

/** A bundle just bought: what came out of it, and what to do with it (#2058). */
export function BundleBought({
	onClose,
	result,
}: {
	onClose: () => void;
	/** Null: closed. */
	result: BuyMysteryboxResult | null;
}) {
	const t = useT();
	return (
		<Dialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={result !== null}
		>
			<DialogContent className="sm:max-w-2xl">
				{result ? (
					<>
						<DialogHeader>
							<DialogTitle>{t("Bought")}</DialogTitle>
							<DialogDescription className="break-words">
								{t("Everything in {name} is in your inventory.", {
									name: result.name,
								})}
							</DialogDescription>
						</DialogHeader>
						<div className="-mx-1 max-h-[min(55dvh,32rem)] overflow-y-auto px-1 max-md:max-h-none max-md:shrink-0 max-md:overflow-visible">
							<BundleItems contents={result.items} />
						</div>
						<DialogFooter>
							<Button onClick={onClose} variant="outline">
								{t("Done")}
							</Button>
							<GotItems items={result.got} onLeave={onClose} />
						</DialogFooter>
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
