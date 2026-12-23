"use client";

import type {
	ChemistryCraftView,
	ChemistryProgressView,
} from "@hype/contracts/chemistry";
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ItemTile } from "@/components/inventory/item-tile";
import { ItemImg } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { qualityColor } from "@/lib/items";

import { AddCopiesDialog } from "./add-dialog";
import { Flask } from "./flask";
import { useAbandonSet, useCompleteSet } from "./hooks";

/** The bench: each running set is a flask that fills as copies go in. */
export function Bench({
	className,
	runs,
}: {
	/** The grid of flasks. */
	className?: string;
	runs: ChemistryProgressView[];
}) {
	const [adding, setAdding] = useState<ChemistryProgressView | null>(null);
	const [abandoning, setAbandoning] = useState<ChemistryProgressView | null>(
		null
	);
	const [crafted, setCrafted] = useState<ChemistryCraftView | null>(null);
	const complete = useCompleteSet((res) => setCrafted(res.craft));
	const abandon = useAbandonSet();

	return (
		<div>
			<ul
				className={cn(
					"grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5",
					className
				)}
			>
				{runs.map((run) => {
					const full = run.added >= run.needed;
					return (
						<li
							className="grid grid-cols-[6rem_1fr] items-end gap-4 sm:grid-cols-1 sm:justify-items-center"
							key={run.id}
						>
							<div className="relative w-24 sm:w-32">
								<Flask
									added={run.added}
									needed={run.needed}
									rarity={run.rarity}
								/>
								<div className="absolute inset-x-0 bottom-[18%] mx-auto size-10 sm:size-12">
									<ItemImg
										alt=""
										className="size-full object-contain"
										image={run.target.image}
									/>
								</div>
							</div>
							<div className="space-y-2 sm:text-center">
								<p className="font-medium leading-tight">
									<span style={{ color: qualityColor(run.rarity) }}>
										{run.rarity}
									</span>{" "}
									<ColouredText text={run.target.name} />
								</p>
								<p className="font-display text-2xl tabular-nums">
									{run.added} of {run.needed}
								</p>
								<div className="flex flex-wrap gap-2 sm:justify-center">
									{full ? (
										<Button
											disabled={complete.isPending}
											onClick={() => complete.mutate(run.id)}
										>
											Complete
										</Button>
									) : (
										<Button onClick={() => setAdding(run)}>Add copies</Button>
									)}
									<Button onClick={() => setAbandoning(run)} variant="ghost">
										Abandon
									</Button>
								</div>
							</div>
						</li>
					);
				})}
			</ul>
			{/* The bench top the flasks stand on (desktop). */}
			<div
				aria-hidden="true"
				className="mt-2 hidden h-3 rounded-sm bg-muted sm:block"
			/>

			<AddCopiesDialog
				onOpenChange={(open) => (open ? null : setAdding(null))}
				run={adding}
			/>
			<ConfirmDialog
				confirmLabel="Abandon set"
				description={
					abandoning
						? `The ${abandoning.added} copies you added and the set itself are lost. Nothing is returned.`
						: null
				}
				destructive
				hold
				onConfirm={() => {
					if (abandoning) {
						abandon.mutate(abandoning.id);
					}
					setAbandoning(null);
				}}
				onOpenChange={(open) => (open ? null : setAbandoning(null))}
				open={abandoning !== null}
				title={
					abandoning
						? `Abandon the ${abandoning.rarity} set for ${plainText(abandoning.target.name)}?`
						: "Abandon this set?"
				}
			/>
			<Dialog
				onOpenChange={(open) => (open ? null : setCrafted(null))}
				open={crafted !== null}
			>
				<DialogContent className="sm:max-w-sm">
					<DialogHeader>
						<DialogTitle>Crafted</DialogTitle>
						<DialogDescription>
							{crafted
								? `A ${crafted.rarity} ${plainText(crafted.item.name)} is now in your inventory.`
								: null}
						</DialogDescription>
					</DialogHeader>
					{crafted ? (
						<div className="flex justify-center py-2">
							<ItemTile
								item={crafted.item}
								preview={false}
								size="lg"
								tooltip={false}
							/>
						</div>
					) : null}
				</DialogContent>
			</Dialog>
		</div>
	);
}
