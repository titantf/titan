"use client";

import type { AppSetup, TwoStepChanged } from "@hype/contracts/two-step";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { deviceName, makePasskey, TWO_STEP_API } from "./passkey-browser";
import { twoStepErrorMessage } from "./prompt-state";
import { useReadAgain, useTwoStepChange } from "./use-two-step";

/** New recovery codes, held only until the person says they saved them. */
export interface FreshCodes {
	codes: readonly string[];
	replaced: boolean;
}

async function sendPasskey(name: string): Promise<TwoStepChanged> {
	const response = await makePasskey();
	return api.post<TwoStepChanged>(`${TWO_STEP_API}/passkeys`, {
		name,
		response,
	});
}

/**
 * Adding an authenticator app or a passkey, for the setup page and Settings,
 * Security: what is on its way, and the recovery codes the first one brings.
 */
export function useMethodSetup({ refresh = true }: { refresh?: boolean } = {}) {
	const [app, setApp] = useState<AppSetup | null>(null);
	const [fresh, setFresh] = useState<FreshCodes | null>(null);
	const readAgain = useReadAgain();
	const showCodes = (changed: TwoStepChanged, replaced: boolean) => {
		if (changed.recoveryCodes) {
			setFresh({ codes: changed.recoveryCodes, replaced });
		}
	};
	const start = useMutation({
		mutationFn: () => api.post<AppSetup>(`${TWO_STEP_API}/app/start`),
		onError: (refused) => {
			toast.error(twoStepErrorMessage(refused));
			readAgain();
		},
		onSuccess: setApp,
	});
	const passkey = useTwoStepChange(sendPasskey, {
		onChanged: (changed) => {
			toast.success("Passkey added");
			showCodes(changed, false);
		},
		refresh,
	});
	const verify = useTwoStepChange(
		(code: string) =>
			api.post<TwoStepChanged>(`${TWO_STEP_API}/app/verify`, { code }),
		{
			onChanged: (changed) => {
				setApp(null);
				toast.success("Authenticator app connected");
				showCodes(changed, false);
			},
			refresh,
		}
	);
	return {
		addPasskey: (name = deviceName(navigator.userAgent)) =>
			passkey.mutate(name),
		addingPasskey: passkey.isPending,
		/** The authenticator app being connected. */
		app,
		busy: start.isPending || passkey.isPending || verify.isPending,
		cancelApp: () => setApp(null),
		codesSaved: () => setFresh(null),
		fresh,
		showCodes,
		startApp: () => start.mutate(),
		/** Null when the first code was right, else the refusal. */
		verifyApp: (code: string): Promise<string | null> =>
			verify.mutateAsync(code).then(() => null, twoStepErrorMessage),
	};
}

export type MethodSetup = ReturnType<typeof useMethodSetup>;
