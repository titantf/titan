"use client";

import { SettingsSkeleton } from "@/components/core/setting-controls";
import { QueryError } from "@/components/site/query-state";
import { useHoldWindows } from "@/lib/hold-windows";

import { ConfirmForm } from "./confirm-form";
import { TwoStepShield } from "./shield";
import { methodsOf, useTwoStep } from "./use-two-step";

/** The check that opens staff tools on this session, then goes to `next`. */
export function SessionCheck({ next }: { next: string }) {
	useHoldWindows(true);
	const { data, error, refetch } = useTwoStep();
	return (
		<section
			aria-labelledby="session-check-title"
			className="mx-auto w-full max-w-sm space-y-5 rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="flex items-center gap-4">
				<TwoStepShield className="h-14 w-[3.1rem]" state="on" />
				<div className="min-w-0 space-y-1">
					<h1
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="session-check-title"
					>
						Confirm it's you
					</h1>
					<p className="text-muted-foreground text-sm">
						Staff tools open after your second step, once per sign-in.
					</p>
				</div>
			</div>
			{data ? (
				<ConfirmForm
					action={null}
					methods={methodsOf(data)}
					// A full load: every page now sees the staff role again.
					onConfirmed={() => window.location.replace(next)}
				/>
			) : null}
			{error && !data ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load your second step"
				/>
			) : null}
			{data || error ? null : <SettingsSkeleton rows={1} />}
		</section>
	);
}
