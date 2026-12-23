"use client";

import { useEffect } from "react";

import { SettingsSkeleton } from "@/components/core/setting-controls";
import { QueryError } from "@/components/site/query-state";
import { useHoldWindows } from "@/lib/hold-windows";

import {
	rememberDestination,
	rememberedDestination,
	setupPathTo,
} from "./destination";
import { FirstMethod } from "./first-method";
import { isSettingUp, MethodSetupCard } from "./method-setup-card";
import { useMethodSetup } from "./use-method-setup";
import { hasMethod, useTwoStep } from "./use-two-step";

/**
 * The setup itself on /two-step: every step in place, then on to the page the
 * person wanted. That is a full load, so every page sees the staff role again.
 */
export function SetupFlow({
	accountName,
	destination,
}: {
	accountName: string;
	/** Where to go on to; null when the link in the email opened this tab. */
	destination: string | null;
}) {
	// A new gift waits until the setup is done, it would cover the steps.
	useHoldWindows(true);
	const { data: status, error, refetch } = useTwoStep();
	const method = useMethodSetup({ refresh: false });
	const working = isSettingUp(method) || method.busy;
	// Set up in another tab meanwhile: nothing is left to do here.
	const elsewhere = Boolean(status && hasMethod(status) && !working);
	const goOn = () =>
		window.location.replace(destination ?? rememberedDestination());
	useEffect(() => {
		if (elsewhere) {
			window.location.replace(destination ?? rememberedDestination());
		}
	}, [destination, elsewhere]);

	if (isSettingUp(method)) {
		return (
			<MethodSetupCard
				accountName={accountName}
				doneLabel="Continue"
				method={method}
				onSaved={goOn}
			/>
		);
	}
	if (!status && error) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load your two-step sign-in"
			/>
		);
	}
	if (!status || elsewhere) {
		return <SettingsSkeleton rows={1} />;
	}
	return (
		<div className="rounded-xl bg-card p-4 sm:p-5">
			<FirstMethod
				back={setupPathTo(destination)}
				method={method}
				onSend={() =>
					rememberDestination(destination ?? rememberedDestination())
				}
				status={status}
			/>
		</div>
	);
}
