"use client";

import { limitLeft } from "@hype/contracts/blueprint-rules";
import type { Blueprint, CraftRecord } from "@hype/contracts/blueprints";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";

import { BlueprintsFrame, BlueprintsSkeleton } from "./blueprints-skeleton";
import { BlueprintsView } from "./blueprints-view";
import { useCraft, useCrafting, useFreeItem } from "./use-crafting";
import { Workbench } from "./workbench";

const LIST = "/blueprints" as Route;

/**
 * /blueprints and /blueprints/<id> (#1658): every recipe of the server, or one
 * of them on the workbench. A visitor sees both, with a sign-in button.
 */
export function BlueprintsPage({
	blueprints,
	open,
}: {
	blueprints: Blueprint[];
	/** The blueprint on the workbench; without it, the list. */
	open?: string;
}) {
	const router = useRouter();
	const signedIn = Boolean(useMe().data);
	const crafting = useCrafting(signedIn);
	const [result, setResult] = useState<CraftRecord | null>(null);
	const craft = useCraft(({ record }) => setResult(record));
	const freeItem = useFreeItem();

	if (signedIn && crafting.isPending) {
		return <BlueprintsSkeleton />;
	}
	if (crafting.error && !crafting.data) {
		return (
			<BlueprintsFrame note="Craft items out of items you own.">
				<QueryError
					error={crafting.error}
					onRetry={() => crafting.refetch()}
					title="Couldn't load your items"
				/>
			</BlueprintsFrame>
		);
	}
	const state = crafting.data ?? null;
	const blueprint = blueprints.find(({ id }) => id === open);
	if (!blueprint) {
		return (
			<BlueprintsView
				blueprints={blueprints}
				onOpen={({ id }) =>
					router.push(`/blueprints/${encodeURIComponent(id)}` as Route)
				}
				state={state}
			/>
		);
	}
	return (
		<Workbench
			blueprint={blueprint}
			history={state?.history ?? []}
			inventory={state?.inventory ?? []}
			key={blueprint.id}
			limit={limitLeft(blueprint, state?.craftedToday ?? {})}
			onAgain={() => setResult(null)}
			onBack={() => router.push(LIST)}
			onCraft={(request) => craft.mutate(request)}
			onFree={(item, lock) => freeItem.mutate({ item, lock })}
			pending={craft.isPending}
			result={result}
			viewer={state?.viewer ?? null}
		/>
	);
}
