import type { HistoryOwner, ItemHistory } from "@hype/contracts/item-history";
import { HistoryPlayerChip } from "./history-parts";
import { DateText } from "./item-papers";

/** How each owner came to hold the copy. */
const HOW: Record<HistoryOwner["how"], string> = {
	created: "First owner",
	sold: "Bought it",
	traded: "Got it in a trade",
	won: "Won it",
};

function OwnerRow({ owner }: { owner: HistoryOwner }) {
	const now = owner.until === null;
	return (
		<li className="rounded-2xl bg-tint px-3 py-2 text-sm">
			<p className="flex min-w-0 items-center gap-2">
				{owner.player ? (
					<HistoryPlayerChip className="min-w-0" player={owner.player} />
				) : (
					<span className="text-muted-foreground">An unknown player</span>
				)}
				{now ? (
					<span className="ml-auto shrink-0 rounded-full bg-brand/15 px-2 py-0.5 font-semibold text-brand-text text-xs">
						Owner now
					</span>
				) : null}
			</p>
			<p className="text-muted-foreground text-xs">
				{HOW[owner.how]}
				{" · "}
				{owner.recorded ? null : "since at least "}
				<DateText iso={owner.from} />
				{owner.until ? (
					<>
						{" to "}
						<DateText iso={owner.until} />
					</>
				) : null}
			</p>
		</li>
	);
}

/**
 * Everyone who has held this copy, newest first, with the dates they held
 * it, read from the copy's trade, sale, win and unboxing records. A private
 * owner stays masked for everyone but themself and staff.
 */
export function PastOwners({ history }: { history: ItemHistory }) {
	const { owners, stats } = history;
	if (owners.length === 0) {
		return null;
	}
	return (
		<section
			aria-labelledby="past-owners-title"
			className="rounded-3xl bg-card p-4 sm:p-6"
		>
			<h2
				className="pb-2 font-display font-extrabold text-2xl uppercase leading-none"
				id="past-owners-title"
			>
				Owners
			</h2>
			{stats.owners > owners.length ? (
				<p className="pb-2 text-muted-foreground text-sm">
					The latest {owners.length} of {stats.owners} owners.
				</p>
			) : null}
			<ol className="max-h-[32rem] space-y-1 overflow-y-auto">
				{owners.map((owner) => (
					<OwnerRow key={`${owner.from}-${owner.how}`} owner={owner} />
				))}
			</ol>
		</section>
	);
}
