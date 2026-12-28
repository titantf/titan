"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { ApiError, api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";

import type { RegistryServer } from "./registry-list";
import { TokenDialog } from "./token-dialog";

export const REGISTRY_API = "/api/servers/admin/registry";

const hasCode = (error: unknown, code: string) =>
	error instanceof ApiError && error.code === code;

/** The change was made, but its answer, with the token, got lost on the way. */
export const tokenGotLost = (error: unknown) =>
	hasCode(error, "IDEMPOTENT_REPLAY_UNAVAILABLE");

interface TokenRequest {
	/** Also while the token before the last one still works (#3974). */
	again?: boolean;
	revoke?: boolean;
	server: RegistryServer;
}

/**
 * Makes the plugin tokens of the registry and shows each one once. A second
 * new token in a short time is asked for again: it can cut off a server that
 * still runs with the token before the last one.
 */
export function usePluginToken(refresh: () => void) {
	const [token, setToken] = useState<string | null>(null);
	const [second, setSecond] = useState<{
		open: boolean;
		server: RegistryServer;
	} | null>(null);
	const make = useMutation({
		mutationFn: ({ again, revoke, server }: TokenRequest) =>
			api.post<{ token: string }>(`${REGISTRY_API}/${server.id}/token`, {
				again,
				revoke,
			}),
		onError: (error, { server }) => {
			if (hasCode(error, "TOKEN_IN_GRACE")) {
				setSecond({ open: true, server });
				return;
			}
			if (tokenGotLost(error)) {
				toast.error(
					"A new token was made, but it did not reach this page. Press the button again to make another one."
				);
				refresh();
				return;
			}
			toast.error(errorMessage(error, "Request failed"));
		},
		onSuccess: (made) => {
			setToken(made.token);
			refresh();
		},
	});
	const dialogs = (
		<>
			{second ? (
				<ConfirmDialog
					confirmLabel="Make another anyway"
					description="A new token was made less than 15 minutes ago. If the server still runs with the token before that one, it goes offline at once and stays offline until it runs with the newest token. If you still have the newest token, put that one on the server instead."
					destructive
					onConfirm={() => make.mutate({ again: true, server: second.server })}
					onOpenChange={(open) => setSecond({ ...second, open })}
					open={second.open}
					title={`Make another plugin token for ${second.server.label} ${second.server.place.name}?`}
				/>
			) : null}
			<TokenDialog onClose={() => setToken(null)} token={token} />
		</>
	);
	return { busy: make.isPending, dialogs, make: make.mutate, show: setToken };
}
