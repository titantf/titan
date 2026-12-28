"use client";

import type { PetBookResponse } from "@hype/contracts/pets/api";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { useState } from "react";

import { completionPercent } from "@/components/inventory/constants";
import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { formatNumber } from "@/lib/format";

import { BookMarks, foundIn } from "./book-marks";

const DETAILS = "pet-progress-details";

/** The viewer's own pet book in four numbers, on top of the Petdex (#3608). */
export function PetProgress({ book }: { book: PetBookResponse }) {
	const [open, setOpen] = useState(false);
	const { colours, rarities, species, unusual } = book;
	const parts = [
		{ found: foundIn(species), title: "Species", total: species.length },
		{ found: foundIn(rarities), title: "Rarities", total: rarities.length },
		{ found: foundIn(colours), title: "Colours", total: colours.length },
		{
			found: unusual.found.length,
			title: "Unusual effects",
			total: unusual.total,
		},
	];
	return (
		<section aria-labelledby="pet-progress-title" className={PANEL}>
			<div className="flex items-center justify-between gap-3">
				<h2 className={PANEL_TITLE} id="pet-progress-title">
					Your pet book
				</h2>
				<Button
					aria-controls={DETAILS}
					aria-expanded={open}
					onClick={() => setOpen(!open)}
					size="sm"
					variant="secondary"
				>
					{open ? "Hide details" : "Show details"}
				</Button>
			</div>
			<ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4">
				{parts.map(({ found, title, total }) => (
					<li className="min-w-0 space-y-1.5" key={title}>
						<p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
							<span className="text-muted-foreground">{title}</span>
							<span className="font-medium tabular-nums">
								{formatNumber(found)}/{formatNumber(total)}
							</span>
						</p>
						<Progress
							aria-label={title}
							value={completionPercent(found, total)}
						/>
					</li>
				))}
			</ul>
			<div className="mt-4" hidden={!open} id={DETAILS}>
				{open ? <BookMarks book={book} /> : null}
			</div>
		</section>
	);
}
