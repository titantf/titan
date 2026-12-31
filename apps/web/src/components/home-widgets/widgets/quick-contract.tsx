"use client";

import type { ContractsHub } from "@hype/contracts/contracts-hub";
import { Button } from "@hype/ui/components/button";
import { useEffect, useState } from "react";

import { pressLock } from "@/components/bulk-jobs/press-lock";
import { ClaimButton } from "@/components/contracts-hub/claim-button";
import { displayState } from "@/components/contracts-hub/hub-model";
import { useContractsHub } from "@/components/contracts-hub/use-contracts-hub";
import { useHubActions } from "@/components/contracts-hub/use-hub-actions";

import { type TodoActionProps, TodoLink, useTodoButton } from "./quick-button";

function ClaimReady({ hub, todo }: TodoActionProps & { hub: ContractsHub }) {
	const { onClaim, pending } = useHubActions(hub);
	const [lock] = useState(pressLock);
	const look = useTodoButton(todo, "Claim");
	useEffect(() => {
		if (pending.length === 0) {
			lock.done();
		}
	}, [lock, pending]);
	const now = Date.parse(hub.now);
	const ready = hub.contracts.filter((c) => displayState(c, now) === "ready");
	if (ready.length === 0 && pending.length === 0) {
		return <TodoLink todo={todo} />;
	}
	return (
		<ClaimButton
			{...look}
			busy={pending.length > 0}
			contracts={ready}
			nowMs={now}
			onClaim={(ids) => lock.press(() => onClaim(ids))}
		/>
	);
}

/**
 * Claims every finished contract from the home page (#2049), the way the
 * contracts page does: a bonus that is still open is shown first.
 */
export function QuickContract({ one, todo }: TodoActionProps) {
	const hub = useContractsHub();
	const look = useTodoButton(todo, "Claim");
	if (hub.data) {
		return <ClaimReady hub={hub.data} one={one} todo={todo} />;
	}
	return hub.isPending ? <Button {...look} busy /> : <TodoLink todo={todo} />;
}
