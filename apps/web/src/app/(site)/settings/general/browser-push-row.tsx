"use client";

import type { WebPushConfig } from "@hype/contracts/push";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { SettingRow } from "@/components/core/setting-controls";
import { errorMessage } from "@/components/core/use-settings";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import {
	browserPushState,
	type PushState,
	turnOffPush,
	turnOnPush,
} from "@/lib/browser-push";
import { toast } from "@/lib/toast";

const DESCRIPTIONS: Record<PushState, string> = {
	blocked:
		"Notifications are blocked. Allow them for this site in your browser's settings, then come back here.",
	install:
		"On iPhone and iPad, add Titan to your home screen first: tap Share, then Add to Home Screen. Open Titan from there and turn notifications on here.",
	off: "Also when Titan is closed. Your browser asks for permission first.",
	on: "Also when Titan is closed. Quiet while the launcher runs on this computer.",
	unsupported: "This browser can't show notifications.",
};

/** The launcher shows the site inside itself and has notifications of its own. */
const insideLauncher = () => document.querySelector("[data-launcher]") !== null;

/**
 * "This browser" (#1532): the browser asks for permission only after a click
 * on "Turn on". Not shown while the server has no keys for web push.
 */
export function BrowserPushRow() {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	const userId = me?.user.id ?? "";
	const stateKey = ["browser-push", userId] as const;
	const config = useQuery({
		queryFn: () => api.get<WebPushConfig>("/api/core/web-push"),
		queryKey: ["core", "web-push"],
		staleTime: Number.POSITIVE_INFINITY,
	});
	const state = useQuery({
		enabled: userId !== "",
		queryFn: async () => (insideLauncher() ? null : browserPushState(userId)),
		queryKey: stateKey,
		// Back from the browser's own permission settings.
		refetchOnWindowFocus: "always",
	});
	const publicKey = config.data?.publicKey;
	const change = useMutation({
		mutationFn: (on: boolean) =>
			on && publicKey ? turnOnPush(userId, publicKey) : turnOffPush(userId),
		onError: (error) => {
			toast.error(errorMessage(error));
			queryClient
				.invalidateQueries({ queryKey: stateKey })
				.catch(() => undefined);
		},
		onSuccess: (next) => queryClient.setQueryData(stateKey, next),
	});
	const now = state.data;
	if (!(publicKey && now)) {
		return null;
	}
	return (
		<SettingRow
			description={DESCRIPTIONS[now]}
			id="setting-browser-notifications"
			label="This browser"
		>
			{now === "off" ? (
				<Button
					disabled={change.isPending}
					onClick={() => change.mutate(true)}
					size="sm"
					variant="outline"
				>
					Turn on
				</Button>
			) : null}
			{now === "on" ? (
				<Switch
					aria-label="This browser"
					checked={!change.isPending}
					disabled={change.isPending}
					onCheckedChange={() => change.mutate(false)}
				/>
			) : null}
		</SettingRow>
	);
}
