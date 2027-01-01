"use client";

import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import { Skeleton } from "@hype/ui/components/skeleton";
import type { ReactNode } from "react";

import { QueryError } from "@/components/site/query-state";

import { Bench } from "./bench";
import { useChemistry } from "./hooks";
import { HowItWorks, Shelf, UnopenedSets } from "./sections";
import { shelfNote } from "./set-note";
import { BuySet } from "./shop";

function Section({
	children,
	id,
	title,
	note,
}: {
	children: ReactNode;
	id: string;
	note?: ReactNode;
	title: string;
}) {
	return (
		<section aria-labelledby={id} className="space-y-4">
			<div className="space-y-1">
				<h2 className="font-display font-semibold text-xl" id={id}>
					{title}
				</h2>
				{note ? <p className="text-muted-foreground text-sm">{note}</p> : null}
			</div>
			{children}
		</section>
	);
}

/** The same on every visit, so it stands while the sets load or fail to. */
function HowSection() {
	return (
		<Section id="chem-how" title="How it works">
			<HowItWorks />
		</Section>
	);
}

/** The bench and the unopened sets while they load. */
function ChemistrySkeleton() {
	return (
		<div className="space-y-10">
			<Section
				id="chem-bench"
				note={`Up to ${CHEMISTRY_RULES.maxActive} sets at a time.`}
				title="Your bench"
			>
				<Skeleton className="h-6 w-full max-w-md" />
			</Section>
			<Section id="chem-unopened" title="Unopened sets">
				<Skeleton className="h-6 w-full max-w-72" />
				<Skeleton className="h-9 w-full max-w-sm" />
			</Section>
			<HowSection />
		</div>
	);
}

/** /chemistry: the bench, unopened sets, the shelf and how it works. */
export function ChemistryPage() {
	const query = useChemistry();
	if (query.isPending) {
		return <ChemistrySkeleton />;
	}
	// A refresh that failed keeps the bench on screen.
	if (!query.data) {
		return (
			<div className="space-y-10">
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load your Chemistry Sets"
				/>
				<HowSection />
			</div>
		);
	}
	const { active, completed, unopened } = query.data;
	return (
		<div className="space-y-10">
			<Section
				id="chem-bench"
				note={`${active.length} of ${CHEMISTRY_RULES.maxActive} places in use.`}
				title="Your bench"
			>
				{active.length > 0 ? (
					<Bench runs={active} />
				) : (
					<p className="text-muted-foreground">
						No set is running. Start one from your unopened sets below.
					</p>
				)}
			</Section>
			<Section id="chem-unopened" title="Unopened sets">
				{unopened.length > 0 ? (
					<UnopenedSets sets={unopened} />
				) : (
					<p className="text-muted-foreground">
						You have no unopened Chemistry Sets.
					</p>
				)}
				<BuySet />
			</Section>
			{completed.length > 0 ? (
				<Section
					id="chem-shelf"
					note={shelfNote(completed.length)}
					title="Crafted"
				>
					<Shelf crafts={completed} />
				</Section>
			) : null}
			<HowSection />
		</div>
	);
}
