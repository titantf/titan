"use client";

// Where a Workshop item goes when accepted, and its price there (#1352):
// the picker the Item Designer submits with, and the panel on a submission
// that its creator (while pending) and moderators change it in. The list is
// the API's live one (`GET /api/workshop/destinations`).
import {
	DEFAULT_DESTINATION,
	WORKSHOP_DEFAULT_PRICE,
	WORKSHOP_PRICE_MAX,
	type WorkshopCurrency,
	type WorkshopDestination,
	type WorkshopDestinations,
	type WorkshopPlacement,
	type WorkshopPlacementChange,
	type WorkshopPlacementView,
} from "@hype/contracts/workshop-destinations";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryError } from "@/components/site/query-state";
import { SIDE_TITLE } from "@/components/site/section-title";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorMessage } from "./client";
import { Choice, Field } from "./submission-fields";

export const destinationsQuery = {
	queryFn: () => api.get<WorkshopDestinations>("/api/workshop/destinations"),
	queryKey: ["workshop", "destinations"],
	staleTime: 60_000,
};

/** The picker's value: the price as typed. */
export interface PlacementDraft {
	currency: WorkshopCurrency | null;
	destination: string;
	price: string;
}

export const DEFAULT_PLACEMENT_DRAFT: PlacementDraft = {
	currency: "credits",
	destination: DEFAULT_DESTINATION,
	price: "",
};

const CURRENCY_LABEL: Record<WorkshopCurrency, string> = {
	credits: "Credits",
	gems: "Gems",
};

/** The destination's currency the draft uses: its pick, else the first. */
function currencyOf(
	draft: PlacementDraft,
	destination: WorkshopDestination | undefined
): WorkshopCurrency | null {
	const currencies = destination?.currencies ?? [];
	if (draft.currency && currencies.includes(draft.currency)) {
		return draft.currency;
	}
	return currencies[0] ?? null;
}

/** What the API takes: credits in cents, gems whole. */
export function placementOfDraft(
	draft: PlacementDraft,
	destinations: readonly WorkshopDestination[]
): WorkshopPlacement {
	const destination = destinations.find((d) => d.id === draft.destination);
	const currency = currencyOf(draft, destination);
	const typed = Number.parseFloat(draft.price);
	if (!(currency && Number.isFinite(typed) && typed > 0)) {
		return { currency, destination: draft.destination, price: 0 };
	}
	const price = Math.round(currency === "credits" ? typed * 100 : typed);
	return {
		currency,
		destination: draft.destination,
		price: Math.min(price, WORKSHOP_PRICE_MAX[currency]),
	};
}

function typedPrice(p: WorkshopPlacement): string {
	if (p.price <= 0) {
		return "";
	}
	return p.currency === "credits"
		? (p.price / 100).toFixed(2)
		: String(p.price);
}

const draftOf = (p: WorkshopPlacement): PlacementDraft => ({
	currency: p.currency,
	destination: p.destination,
	price: typedPrice(p),
});

/** What Save sends: the draft, and the pick its form was opened with (#6151). */
const placementChange = (
	draft: PlacementDraft,
	{ currency, destination, price }: WorkshopPlacement,
	destinations: readonly WorkshopDestination[]
): WorkshopPlacementChange => ({
	...placementOfDraft(draft, destinations),
	seen: { currency, destination, price },
});

export function DestinationFields({
	destinations,
	onChange,
	value,
}: {
	destinations: readonly WorkshopDestination[];
	onChange: (value: PlacementDraft) => void;
	value: PlacementDraft;
}) {
	const ids = { currency: useId(), destination: useId(), price: useId() };
	const destination = destinations.find((d) => d.id === value.destination);
	const currency = currencyOf(value, destination);
	const labels = new Map(destinations.map((d) => [d.id, d.label]));
	const sold = destination?.kind === "shop" || destination?.kind === "chest";
	return (
		<div className="grid gap-3 sm:grid-cols-2">
			<Field
				hint={destination?.description}
				htmlFor={ids.destination}
				label="Destination"
			>
				<Choice
					id={ids.destination}
					label={(id) => labels.get(id) ?? id}
					onChange={(id) => onChange({ ...value, destination: id })}
					options={destinations.map((d) => d.id)}
					value={value.destination}
				/>
			</Field>
			{currency ? (
				<div className="grid content-start gap-3 sm:grid-cols-2">
					<Field
						hint={
							sold ? (
								<>
									Left empty:{" "}
									<CurrencyAmount
										amount={WORKSHOP_DEFAULT_PRICE}
										currency="credits"
									/>
								</>
							) : undefined
						}
						htmlFor={ids.price}
						label={`Price (${CURRENCY_LABEL[currency]})`}
					>
						<Input
							id={ids.price}
							inputMode={currency === "credits" ? "decimal" : "numeric"}
							min="0"
							onChange={(e) => onChange({ ...value, price: e.target.value })}
							step={currency === "credits" ? "0.01" : "1"}
							type="number"
							value={value.price}
						/>
					</Field>
					{(destination?.currencies.length ?? 0) > 1 ? (
						<Field htmlFor={ids.currency} label="Currency">
							<Choice
								id={ids.currency}
								label={(c) => CURRENCY_LABEL[c as WorkshopCurrency] ?? c}
								onChange={(c) =>
									onChange({ ...value, currency: c as WorkshopCurrency })
								}
								options={destination?.currencies ?? []}
								value={currency}
							/>
						</Field>
					) : null}
				</div>
			) : (
				<p className="self-center text-muted-foreground text-sm">
					No price: it is a reward there, not sold.
				</p>
			)}
		</div>
	);
}

/** The picker while a form loads the live list, or when that failed. */
export function DestinationPicker({
	onChange,
	value,
}: {
	onChange: (value: PlacementDraft) => void;
	value: PlacementDraft;
}) {
	const { data, error, refetch } = useQuery(destinationsQuery);
	if (!data) {
		return error ? (
			<QueryError
				className="bg-tint"
				error={error}
				onRetry={refetch}
				title="Couldn't load where it can go"
			/>
		) : (
			<Skeleton className="h-16 w-full" />
		);
	}
	return (
		<DestinationFields
			destinations={data.destinations}
			onChange={onChange}
			value={value}
		/>
	);
}

const placementPath = (submissionId: string) =>
	`/api/workshop/submissions/${submissionId}/placement`;

/** Where a submission goes, and the store item once accepting made it. */
export const placementQuery = (submissionId: string, result: string) => ({
	queryFn: () => api.get<WorkshopPlacementView>(placementPath(submissionId)),
	queryKey: ["workshop", "placement", submissionId, result],
});

/** When the item goes to its destination, in the tense of its review. */
function placementNote(result: string, placed: boolean): string {
	if (placed) {
		return "It was put there when it was accepted.";
	}
	if (result === "accepted") {
		return "It is accepted.";
	}
	return result === "closed" || result === "closed_mod"
		? "It is closed, so it does not go there."
		: "It goes there the moment it is accepted.";
}

/**
 * A submission's destination and price. Its creator (while pending) and
 * moderators change it here; accepting puts the item there.
 */
export function PlacementPanel({
	result,
	submissionId,
}: {
	/** Its review result: read again once it is accepted or closed. */
	result: string;
	submissionId: string;
}) {
	const client = useQueryClient();
	const path = placementPath(submissionId);
	const saved = placementQuery(submissionId, result);
	const placement = useQuery(saved);
	const destinations = useQuery(destinationsQuery);
	const [draft, setDraft] = useState<PlacementDraft | null>(null);
	// The pick the form was opened with: `view` may be read again meanwhile.
	const [opened, setOpened] = useState<WorkshopPlacement | null>(null);
	const save = useMutation({
		mutationFn: (body: WorkshopPlacementChange) =>
			api.put<WorkshopPlacementView>(path, body),
		onError: (error) => {
			toast.error(errorMessage(error));
			if (error instanceof ApiError && error.status === 409) {
				// Changed or decided by somebody else: show what it is now.
				setDraft(null);
				client.invalidateQueries({ queryKey: saved.queryKey });
			}
		},
		onSuccess: (data) => {
			client.setQueryData(saved.queryKey, data);
			setDraft(null);
			toast.success("Destination saved.");
		},
	});
	if (placement.isLoading) {
		return <Skeleton className="h-20 w-full" />;
	}
	const view = placement.data;
	if (!view) {
		return null;
	}
	return (
		<section className="space-y-3">
			<h2 className={SIDE_TITLE}>Where it goes</h2>
			<div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-card p-4">
				<div className="space-y-1">
					<p className="font-medium text-sm">
						{view.label}
						{view.live ? "" : " (not available any more)"}
					</p>
					<p className="text-sm">
						{view.currency && view.price > 0 ? (
							<CurrencyAmount amount={view.price} currency={view.currency} />
						) : (
							"No price"
						)}
					</p>
					<p className="text-muted-foreground text-xs">
						{placementNote(result, Boolean(view.placedAt))}
					</p>
				</div>
				{view.canEdit && !draft ? (
					<Button
						onClick={() => {
							setOpened(view);
							setDraft(draftOf(view));
						}}
						size="sm"
						type="button"
						variant="outline"
					>
						Change
					</Button>
				) : null}
			</div>
			{draft && !destinations.data ? (
				<DestinationPicker onChange={setDraft} value={draft} />
			) : null}
			{draft && destinations.data ? (
				<form
					className="grid gap-3 rounded-2xl bg-card p-4"
					onSubmit={(event) => {
						event.preventDefault();
						save.mutate(
							placementChange(
								draft,
								opened ?? view,
								destinations.data.destinations
							)
						);
					}}
				>
					<DestinationFields
						destinations={destinations.data.destinations}
						onChange={setDraft}
						value={draft}
					/>
					<div className="flex justify-end gap-2">
						<Button
							onClick={() => setDraft(null)}
							type="button"
							variant="ghost"
						>
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							Save
						</Button>
					</div>
				</form>
			) : null}
		</section>
	);
}
