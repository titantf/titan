"use client";

import type { ProgressionAdminOverview } from "@hype/contracts/progression";
import { Switch } from "@hype/ui/components/switch";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/lib/api-client";
import { toast } from "@/lib/toast";

export type AdminOverview = ProgressionAdminOverview;

export const BASE = "/api/progression/admin";

/** Saves, says so, and reloads the page's data. */
export function useAdminMutation<T>(
	fn: (input: T) => Promise<unknown>,
	ok: string
) {
	const router = useRouter();
	return useMutation({
		mutationFn: fn,
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Request failed"),
		onSuccess: () => {
			toast.success(ok);
			router.refresh();
		},
	});
}

/**
 * Moves on the tap and goes back when the save fails (#1533). The page's own
 * value follows with the reload.
 */
export function EnabledSwitch({
	enabled,
	label,
	onSwitch,
}: {
	enabled: boolean;
	/** Names its row for a screen reader: a list has one switch per row. */
	label: string;
	onSwitch: (enabled: boolean) => Promise<unknown>;
}) {
	const [known, setKnown] = useState(enabled);
	const [shown, setShown] = useState(enabled);
	if (known !== enabled) {
		setKnown(enabled);
		setShown(enabled);
	}
	return (
		<Switch
			aria-label={label}
			checked={shown}
			onCheckedChange={(next) => {
				setShown(next);
				onSwitch(next).catch(() => setShown(!next));
			}}
		/>
	);
}
