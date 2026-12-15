"use client";

import { Badge } from "@hype/ui/components/badge";
import { MonitorIcon, SmartphoneIcon } from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { SettingsCard } from "@/components/core/setting-controls";
import { RelativeTime } from "@/components/site/relative-time";
import { formatDate } from "@/lib/format";

import { REMEMBER_DAYS } from "./prompt-state";
import type { RememberedDevice } from "./types";

/**
 * Devices that skip the code at sign-in, in the row style of Settings,
 * Sessions. "Forget" makes the next sign-in on that device ask again; it
 * does not sign the device out (that is Sessions).
 */
export function DevicesCard({
	devices,
	onForget,
	onForgetAll,
}: {
	devices: readonly RememberedDevice[];
	onForget: (id: string) => void;
	onForgetAll: () => void;
}) {
	return (
		<SettingsCard
			action={
				<ConfirmButton
					confirmLabel="Forget all"
					description="Every device asks for a code at its next sign-in. Nobody is signed out."
					disabled={devices.length === 0}
					onConfirm={onForgetAll}
					title="Forget all devices?"
				>
					Forget all
				</ConfirmButton>
			}
			description={`These devices skip the code at sign-in for ${REMEMBER_DAYS} days. Trades, withdrawals and the other checks still ask.`}
			id="remembered-devices"
			title="Remembered devices"
		>
			{devices.length === 0 ? (
				<p className="py-4 text-muted-foreground text-sm">
					No device is remembered. Tick "Remember this device" when you enter a
					code at sign-in, on a device that is yours.
				</p>
			) : null}
			{devices.map((device) => {
				const kind = `${device.browser} on ${device.os}`;
				const title = device.name || kind;
				return (
					<div
						className="flex flex-wrap items-center gap-3 py-3"
						key={device.id}
					>
						<div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-tint text-muted-foreground">
							{device.mobile ? (
								<SmartphoneIcon aria-label="Phone" className="size-4" />
							) : (
								<MonitorIcon aria-label="Computer" className="size-4" />
							)}
						</div>
						<div className="min-w-0 flex-1 space-y-0.5">
							<div className="flex items-center gap-2 font-medium text-sm">
								<span className="truncate">{title}</span>
								{device.current ? (
									<Badge variant="secondary">This device</Badge>
								) : null}
							</div>
							<p className="text-muted-foreground text-xs">
								{kind}
								{device.country ? ` · ${device.country}` : ""}
								{" · last sign-in "}
								<RelativeTime date={device.lastUsedAt} />
							</p>
							<p className="text-muted-foreground text-xs">
								Remembered <RelativeTime date={device.rememberedAt} /> · asks
								again on {formatDate(device.expiresAt)}
							</p>
						</div>
						<ConfirmButton
							confirmLabel="Forget"
							description={
								device.current
									? "This device asks for a code the next time you sign in. You stay signed in now."
									: `${title} asks for a code at its next sign-in. It is not signed out: do that in Settings, Sessions.`
							}
							label={`Forget ${title}`}
							onConfirm={() => onForget(device.id)}
							title="Forget this device?"
						>
							Forget
						</ConfirmButton>
					</div>
				);
			})}
		</SettingsCard>
	);
}
