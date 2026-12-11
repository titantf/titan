"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { SETTINGS_TABS, SettingsNav } from "@/components/core/settings-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { toast } from "@/lib/toast";

import { CodeGateDialog, useCodeGate } from "./code-gate";
import type { RecoveryActions } from "./lost-phone";
import { PreviewActions } from "./preview-actions";
import { PreviewBar, PreviewSignIn } from "./preview-parts";
import { recoveryRemovesAt } from "./prompt-state";
import type { PreviewState } from "./sample-two-step";
import {
	SAMPLE_NEW_CODES,
	SAMPLE_PLAYER,
	SAMPLE_SETUP,
	sampleRecovery,
	sampleStatus,
} from "./sample-two-step";
import { SecuritySettingsView } from "./security-settings-view";
import {
	SECURITY_HREF,
	StaffTwoStepBanner,
	StaffTwoStepBlocked,
} from "./staff-notice";
import type { RecoveryRequest, TwoStepStatus } from "./types";
import { useSampleServer } from "./use-sample-server";

/** Settings with the new "Security" tab in front of "Sessions". */
const TABS = SETTINGS_TABS.flatMap((tab) =>
	tab.href === "/settings/sessions"
		? [{ href: SECURITY_HREF as string, title: "Security" }, tab]
		: [tab]
);

function SettingsFrame({ children }: { children: ReactNode }) {
	return (
		<PageContainer>
			<PageHeader
				description="Manage your profile, privacy, appearance, in-game preferences and devices."
				title="Settings"
			/>
			<div className="grid grid-cols-1 gap-6 md:grid-cols-[180px_minmax(0,1fr)]">
				<aside className="min-w-0 md:sticky md:top-16 md:self-start">
					<SettingsNav activeHref={SECURITY_HREF} tabs={TABS} />
				</aside>
				<div className="min-w-0 space-y-4">{children}</div>
			</div>
		</PageContainer>
	);
}

const startsOn = (state: PreviewState) =>
	state === "on" || state === "sale" || state === "recovery";

/**
 * Two-step verification on sample data (dev preview, no API call). Every
 * action works on the sample: turn it on with the sample code, save the
 * backup codes, switch checks off (asks for a code), forget devices, try a
 * sale, type wrong codes until it locks.
 */
export function TwoStepPreview({
	now,
	state,
}: {
	/** Start of the current hour, computed once on the server. */
	now: number;
	state: PreviewState;
}) {
	const staff = state.startsWith("staff");
	const server = useSampleServer(now);
	const gate = useCodeGate();
	const [status, setStatus] = useState<TwoStepStatus>(() =>
		sampleStatus(now, { enabled: startsOn(state), required: staff })
	);
	const [setup, setSetup] = useState(
		state === "setup" || state === "codes" ? SAMPLE_SETUP : null
	);
	const [freshCodes, setFreshCodes] = useState<readonly string[] | null>(
		state === "codes" ? SAMPLE_SETUP.backupCodes : null
	);
	const [starting, setStarting] = useState(false);
	const [request, setRequest] = useState<RecoveryRequest | null>(
		state === "recovery" ? sampleRecovery(now) : null
	);
	const patch = (part: Partial<TwoStepStatus>) =>
		setStatus((prev) => ({ ...prev, ...part }));

	const recovery: RecoveryActions = {
		onCancel: () => {
			setRequest(null);
			toast.success("Request cancelled. Two-step verification stays on.");
		},
		onRequest: () =>
			setRequest({
				...sampleRecovery(now),
				from: "this device",
				removesAt: recoveryRemovesAt(now),
				requestedAt: new Date(now).toISOString(),
			}),
		request,
	};

	let page: ReactNode;
	if (state === "sign-in") {
		page = (
			<PreviewSignIn now={now} recovery={recovery} verify={server.verify} />
		);
	} else if (state === "staff-blocked") {
		page = <StaffTwoStepBlocked roleLabel="moderator" />;
	} else if (state === "sale" || state === "staff-banner") {
		page = (
			<PageContainer className="space-y-4">
				{state === "staff-banner" ? (
					<StaffTwoStepBanner roleLabel="moderator" />
				) : null}
				<PageHeader
					className="pb-1"
					description="Sell an item from your inventory to other players."
					title="Market"
				/>
				<PreviewActions
					choices={status.protection}
					enabled={status.enabled}
					gate={gate}
					lastVerifiedAt={server.lastVerifiedAt}
					now={now}
					verify={server.verify}
				/>
				<CodeGateDialog gate={gate} now={now} recovery={recovery} />
			</PageContainer>
		);
	} else {
		page = (
			<SettingsFrame>
				<SecuritySettingsView
					freshCodes={freshCodes}
					now={now}
					onCancelSetup={() => setSetup(null)}
					onCodesSaved={() => {
						setFreshCodes(null);
						setSetup(null);
						toast.success("Backup codes saved");
					}}
					onForgetAll={() => patch({ devices: [] })}
					onForgetDevice={(id) =>
						patch({ devices: status.devices.filter((d) => d.id !== id) })
					}
					onNewCodes={async (req) => {
						const refused = await server.verify(req);
						if (!refused) {
							setFreshCodes(SAMPLE_NEW_CODES);
							patch({ backupCodesLeft: SAMPLE_NEW_CODES.length });
						}
						return refused;
					}}
					onSaveProtection={async (next, req) => {
						const refused = req ? await server.verify(req) : null;
						if (!refused) {
							patch({ protection: next });
							toast.success("Saved");
						}
						return refused;
					}}
					onStart={() => {
						setStarting(true);
						setTimeout(() => {
							setSetup(SAMPLE_SETUP);
							setStarting(false);
						}, 400);
					}}
					onTurnOff={async (req) => {
						const refused = await server.verify(req);
						if (!refused) {
							setStatus(sampleStatus(now, { enabled: false, required: staff }));
							setRequest(null);
							toast.success("Two-step verification is off");
						}
						return refused;
					}}
					onVerifySetup={async (code) => {
						const refused = await server.verify({
							code,
							kind: "totp",
							rememberDevice: false,
						});
						if (!refused) {
							setStatus({
								...sampleStatus(now, { enabled: true, required: staff }),
								backupCodesLeft: SAMPLE_SETUP.backupCodes.length,
								devices: [],
								enabledAt: new Date(now).toISOString(),
								lastUsedAt: new Date(now).toISOString(),
							});
							setFreshCodes(SAMPLE_SETUP.backupCodes);
						}
						return refused;
					}}
					player={SAMPLE_PLAYER}
					recovery={recovery}
					roleLabel="moderator"
					setup={setup}
					starting={starting}
					status={status}
				/>
			</SettingsFrame>
		);
	}
	return (
		<>
			<PreviewBar state={state} />
			{page}
		</>
	);
}
