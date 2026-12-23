"use client";

import type {
	ConfirmMethod,
	TwoStepChanged,
	TwoStepStatus,
} from "@hype/contracts/two-step";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { TWO_STEP_API } from "./passkey-browser";
import { twoStepErrorMessage } from "./prompt-state";

const TWO_STEP_KEY = ["core", "two-step"] as const;
const FOLLOW_MS = 4000;

/**
 * What the signed-in staff account has set up. It is read again on return to
 * the tab, because part of a setup may happen in another one; `follow` keeps
 * reading while the person is busy there.
 */
export const useTwoStep = ({ follow = false }: { follow?: boolean } = {}) =>
	useQuery({
		queryFn: () => api.get<TwoStepStatus>(TWO_STEP_API),
		queryKey: TWO_STEP_KEY,
		refetchInterval: follow ? livePoll(FOLLOW_MS) : false,
		refetchOnWindowFocus: "always",
	});

/** An authenticator app or a passkey is set up. */
export const hasMethod = ({ app, passkeys }: TwoStepStatus): boolean =>
	app !== null || passkeys.length > 0;

/** What the account can confirm with. */
export function methodsOf(status: TwoStepStatus): ConfirmMethod[] {
	const methods: ConfirmMethod[] = [];
	if (status.passkeys.length > 0) {
		methods.push("passkey");
	}
	if (status.app) {
		methods.push("app");
	}
	if ((status.recovery?.left ?? 0) > 0) {
		methods.push("recovery");
	}
	return methods;
}

/** Reads the status again, after a refusal that may come from a change. */
export function useReadAgain() {
	const queryClient = useQueryClient();
	return () => {
		queryClient
			.invalidateQueries({ queryKey: TWO_STEP_KEY })
			.catch(() => undefined);
	};
}

/**
 * One change of the second step (add, remove, new codes). The answer holds
 * the new status; the menu, the banner and the server's pages follow it. A
 * refusal says why, and the status is read again. `refresh: false` is for the
 * setup page, which the server would leave before the recovery codes are read.
 */
export function useTwoStepChange<T = void>(
	change: (input: T) => Promise<TwoStepChanged>,
	{
		onChanged,
		refresh = true,
	}: {
		onChanged?: (changed: TwoStepChanged, input: T) => void;
		refresh?: boolean;
	} = {}
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const readAgain = useReadAgain();
	const router = useRouter();
	return useMutation({
		mutationFn: change,
		onError: (error) => {
			toast.error(twoStepErrorMessage(error));
			readAgain();
		},
		onSuccess: (changed, input) => {
			onChanged?.(changed, input);
			queryClient.setQueryData(TWO_STEP_KEY, changed.status);
			invalidateMe().catch(() => undefined);
			if (refresh) {
				router.refresh();
			}
		},
	});
}

/** A step of the first setup that answers with the new status. */
function useSetupStep<T = void>(step: (input: T) => Promise<TwoStepStatus>) {
	const queryClient = useQueryClient();
	const readAgain = useReadAgain();
	return useMutation({
		mutationFn: step,
		onError: readAgain,
		onSuccess: (status) => {
			queryClient.setQueryData(TWO_STEP_KEY, status);
		},
	});
}

/** Sends the one-time code to the account's email. */
export const useSendEmailCode = () =>
	useSetupStep(() => api.post<TwoStepStatus>(`${TWO_STEP_API}/setup-email`));

/** Uses the code from that email. */
export const useEmailCode = () =>
	useSetupStep((code: string) =>
		api.post<TwoStepStatus>(`${TWO_STEP_API}/setup-email/confirm`, { code })
	);
