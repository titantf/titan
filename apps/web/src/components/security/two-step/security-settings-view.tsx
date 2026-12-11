"use client";

import { Button } from "@hype/ui/components/button";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { countLabel } from "@/lib/format";

import { backupCodesLevel } from "./backup-codes";
import { BackupCodesCard } from "./backup-codes-card";
import type { GatedRun } from "./code-gate";
import { CodeGateDialog, useCodeGate } from "./code-gate";
import { DevicesCard } from "./devices-card";
import type { RecoveryActions } from "./lost-phone";
import { RecoveryWaiting } from "./lost-phone";
import { RECOVERY_WAIT_DAYS } from "./prompt-state";
import type { ProtectionChoices } from "./protection";
import { lowersProtection } from "./protection";
import { ProtectionCard, WhatChangesCard } from "./protection-card";
import { SetupCard } from "./setup-card";
import { StaffTwoStepBanner } from "./staff-notice";
import { StatusCard } from "./status-card";
import type {
	TwoStepPlayer,
	TwoStepSetup,
	TwoStepStatus,
	VerifyFailure,
	VerifyRequest,
} from "./types";

export interface SecuritySettingsViewProps {
	/** Backup codes to show once (after setup or "Make new codes"), or null. */
	freshCodes: readonly string[] | null;
	now: number;
	onCancelSetup: () => void;
	/** "I saved them": drop the codes from memory and show the status. */
	onCodesSaved: () => void;
	onForgetAll: () => void;
	onForgetDevice: (id: string) => void;
	onNewCodes: GatedRun;
	/** `request` is null when the change protects more and needs no code. */
	onSaveProtection: (
		next: ProtectionChoices,
		request: VerifyRequest | null
	) => Promise<VerifyFailure | null>;
	/** "Turn on": ask the server for a setup (QR, key, backup codes). */
	onStart: () => void;
	onTurnOff: GatedRun;
	/** The first code of the setup. Null when it was right. */
	onVerifySetup: (code: string) => Promise<VerifyFailure | null>;
	player: TwoStepPlayer;
	recovery: RecoveryActions;
	/** "moderator", "admin": only read when `status.required`. */
	roleLabel?: string;
	/** The setup in progress (after "Turn on"), or null. */
	setup: TwoStepSetup | null;
	starting?: boolean;
	status: TwoStepStatus;
}

const BACKUP_NOTE = {
	low: "Almost used up. Make new ones soon.",
	none: `None left. Make new codes now: without them, a lost phone means a ${RECOVERY_WAIT_DAYS}-day wait.`,
	ok: "Each works once, when you cannot use your phone.",
} as const;

/**
 * Settings, Security. Draws only what it gets: the status, then either the
 * setup, the fresh backup codes, or (when it is on) backup codes, what asks
 * for a code and the remembered devices. Changes that protect less open the
 * code dialog first.
 */
export function SecuritySettingsView(props: SecuritySettingsViewProps) {
	const { status, now, recovery, player } = props;
	const gate = useCodeGate();
	const level = backupCodesLevel(status.backupCodesLeft);
	const staffOff = status.required && !status.enabled;

	const changeProtection = (next: ProtectionChoices) => {
		if (!lowersProtection(status.protection, next)) {
			props.onSaveProtection(next, null);
			return;
		}
		gate.open({
			description:
				"After this, the change is saved. Checks you switch off stop asking for a code right away.",
			run: (request) => props.onSaveProtection(next, request),
			title: "Enter your code to protect less",
		});
	};

	let body = (
		<StatusCard
			onStart={props.onStart}
			onTurnOff={() =>
				gate.open({
					description:
						"After this, signing in and every action on your account need only your Steam sign-in. Your backup codes and remembered devices are deleted.",
					run: props.onTurnOff,
					title: "Enter your code to turn it off",
				})
			}
			starting={props.starting}
			status={status}
		/>
	);
	if (props.freshCodes) {
		body = (
			<BackupCodesCard
				accountName={player.name}
				codes={props.freshCodes}
				now={now}
				onDone={props.onCodesSaved}
				replaced={props.setup === null}
			/>
		);
	} else if (props.setup) {
		body = (
			<SetupCard
				accountName={player.name}
				onCancel={props.onCancelSetup}
				onVerify={props.onVerifySetup}
				setup={props.setup}
			/>
		);
	}

	return (
		<>
			{staffOff ? (
				<StaffTwoStepBanner
					action={false}
					roleLabel={props.roleLabel ?? "staff member"}
				/>
			) : null}
			{recovery.request ? (
				<SettingsCard
					description="Was this you? Then wait. If not, cancel it and sign out the devices you do not know in Settings, Sessions."
					title="Someone asked to remove two-step verification"
				>
					<div className="py-3">
						<RecoveryWaiting
							now={now}
							onCancel={recovery.onCancel}
							request={recovery.request}
						/>
					</div>
				</SettingsCard>
			) : null}
			{body}
			{status.enabled || props.setup || props.freshCodes ? null : (
				<WhatChangesCard />
			)}
			{status.enabled && !props.freshCodes ? (
				<>
					<SettingsCard id="backup-codes" title="Backup codes">
						<SettingRow
							description={
								<span
									className={level === "ok" ? undefined : "text-warning"}
									role={level === "ok" ? undefined : "status"}
								>
									{BACKUP_NOTE[level]}
								</span>
							}
							label={
								<span className="tabular-nums">
									{status.backupCodesLeft} of{" "}
									{countLabel(status.backupCodesTotal, "code")} left
								</span>
							}
						>
							<Button
								onClick={() =>
									gate.open({
										description: `After this, you get 10 new backup codes. The ${countLabel(status.backupCodesLeft, "old code")} you have left stop working at once.`,
										run: props.onNewCodes,
										title: "Enter your code to make new backup codes",
									})
								}
								size="sm"
								variant="outline"
							>
								Make new codes
							</Button>
						</SettingRow>
					</SettingsCard>
					<ProtectionCard
						choices={status.protection}
						onChange={changeProtection}
					/>
					<DevicesCard
						devices={status.devices}
						onForget={props.onForgetDevice}
						onForgetAll={props.onForgetAll}
					/>
				</>
			) : null}
			<CodeGateDialog gate={gate} now={now} recovery={recovery} />
		</>
	);
}
