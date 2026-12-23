"use client";

import type { TwoStepChanged, TwoStepStatus } from "@hype/contracts/two-step";
import { Button } from "@hype/ui/components/button";

import { ConfirmButton } from "@/components/core/confirm-button";
import {
	SettingRow,
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { countLabel, formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

import { rememberDestination, SECURITY_PATH } from "./destination";
import { FirstMethod } from "./first-method";
import { isSettingUp, MethodSetupCard } from "./method-setup-card";
import { TWO_STEP_API } from "./passkey-browser";
import { LAST_METHOD_NOTE, PasskeysCard } from "./passkeys-card";
import { recoveryCodesLevel } from "./recovery-codes";
import { StatusCard } from "./status-card";
import { useMethodSetup } from "./use-method-setup";
import { useTwoStep, useTwoStepChange } from "./use-two-step";

const RECOVERY_NOTE = {
	low: "Almost used up. Make new ones soon.",
	none: "None left. Make new ones now, so a lost phone does not lock you out.",
	ok: "Each works once, when you cannot use your phone or passkey.",
} as const;

/** The authenticator app: set up, moved to another phone, or removed. */
function AppCard({
	app,
	busy,
	last,
	onRemove,
	onStart,
}: {
	app: TwoStepStatus["app"];
	busy: boolean;
	last: boolean;
	onRemove: () => void;
	onStart: () => void;
}) {
	return (
		<SettingsCard id="authenticator-app" title="Authenticator app">
			<SettingRow
				description={
					app
						? "A new phone gets a new key. The old one works until the first code of the new one."
						: "An app on your phone that shows a new 6-digit code every 30 seconds."
				}
				label={app ? `On since ${formatDate(app.enabledAt)}` : "Not set up"}
			>
				<Button disabled={busy} onClick={onStart} size="sm" variant="outline">
					{app ? "Move to a new phone" : "Set up"}
				</Button>
				{app ? (
					<ConfirmButton
						confirmLabel="Remove"
						description={
							last
								? LAST_METHOD_NOTE
								: "You can no longer confirm with codes from the app. Delete titan.tf in the app too."
						}
						destructive
						disabled={busy}
						label="Remove the authenticator app"
						onConfirm={onRemove}
						title="Remove the authenticator app?"
					>
						Remove
					</ConfirmButton>
				) : null}
			</SettingRow>
		</SettingsCard>
	);
}

/** How many recovery codes are left, and new ones. */
function RecoveryCard({
	busy,
	onNew,
	recovery,
}: {
	busy: boolean;
	onNew: () => void;
	recovery: NonNullable<TwoStepStatus["recovery"]>;
}) {
	const level = recoveryCodesLevel(recovery.left);
	return (
		<SettingsCard id="recovery-codes" title="Recovery codes">
			<SettingRow
				description={
					<span className={level === "ok" ? undefined : "text-warning"}>
						{RECOVERY_NOTE[level]}
					</span>
				}
				label={
					<span className="tabular-nums">
						{recovery.left} of {countLabel(recovery.total, "code")} left
					</span>
				}
			>
				<ConfirmButton
					confirmLabel="Make new codes"
					description="You get 10 new codes. The old ones stop working at once."
					disabled={busy}
					onConfirm={onNew}
					title="Make new recovery codes?"
				>
					Make new codes
				</ConfirmButton>
			</SettingRow>
		</SettingsCard>
	);
}

/**
 * Settings, Security (#484): the status, then the setup in progress, the
 * fresh recovery codes, or everything that is set up. The server decides
 * what needs a check first; the "Confirm it's you" dialog asks for it.
 */
export function SecuritySettings({ accountName }: { accountName: string }) {
	const { data: status, error, refetch } = useTwoStep();
	const method = useMethodSetup();
	const remove = useTwoStepChange(
		(path: string) => api.delete<TwoStepChanged>(`${TWO_STEP_API}${path}`),
		{ onChanged: () => toast.success("Removed") }
	);
	const newCodes = useTwoStepChange(
		() => api.post<TwoStepChanged>(`${TWO_STEP_API}/recovery-codes`),
		{ onChanged: (changed) => method.showCodes(changed, true) }
	);

	if (!status) {
		return error ? (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load your two-step sign-in"
			/>
		) : (
			<SettingsSkeleton rows={2} />
		);
	}
	if (isSettingUp(method)) {
		return (
			<MethodSetupCard
				accountName={accountName}
				method={method}
				onSaved={method.codesSaved}
			/>
		);
	}

	const methods = status.passkeys.length + (status.app ? 1 : 0);
	const busy = method.busy || remove.isPending || newCodes.isPending;
	return (
		<>
			<StatusCard status={status}>
				<FirstMethod
					back={SECURITY_PATH}
					method={method}
					onSend={() => rememberDestination(SECURITY_PATH)}
					status={status}
				/>
			</StatusCard>
			{methods > 0 ? (
				<>
					<AppCard
						app={status.app}
						busy={busy}
						last={methods === 1}
						onRemove={() => remove.mutate("/app")}
						onStart={method.startApp}
					/>
					<PasskeysCard
						adding={method.addingPasskey}
						busy={busy}
						last={methods === 1}
						onAdd={method.addPasskey}
						onRemove={(id) => remove.mutate(`/passkeys/${id}`)}
						passkeys={status.passkeys}
					/>
				</>
			) : null}
			{methods > 0 && status.recovery ? (
				<RecoveryCard
					busy={busy}
					onNew={() => newCodes.mutate()}
					recovery={status.recovery}
				/>
			) : null}
		</>
	);
}
