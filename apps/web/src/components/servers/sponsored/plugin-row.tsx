"use client";

import type { SponsoredPlugin } from "@hype/contracts/sponsored-plugin-uploads";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { formatBytes } from "@/lib/format";

import {
	useRemoveSponsoredPlugin,
	useWithdrawSponsoredPlugin,
} from "./plugin-queries";
import { canRemovePlugin, sponsoredPluginState } from "./plugin-state";

/** One uploaded plugin: its state, and taking it back or off the server. */
export function SponsoredPluginRow({
	item,
	serverId,
}: {
	item: SponsoredPlugin;
	serverId: string;
}) {
	const remove = useRemoveSponsoredPlugin(serverId);
	const withdraw = useWithdrawSponsoredPlugin(serverId);
	const { label, text, tone } = sponsoredPluginState(item);
	const { createdAt, files, name, uploadedBy, version } = item;
	return (
		<li className="space-y-2 rounded-lg bg-tint px-3 py-3">
			<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
				<div className="min-w-0 flex-1 basis-48">
					<p className="break-words font-medium text-sm">
						{name}
						{version ? ` ${version}` : ""}
					</p>
					<p className="break-words text-muted-foreground text-xs tabular-nums">
						{uploadedBy} <RelativeTime date={createdAt} />,{" "}
						{files
							.map((file) => `${file.name} (${formatBytes(file.size)})`)
							.join(", ")}
					</p>
				</div>
				<StatusPill tone={tone}>{label}</StatusPill>
			</div>
			{text ? <p className="break-words text-sm">{text}</p> : null}
			{item.state === "waiting" ? (
				<ConfirmButton
					busy={withdraw.isPending}
					className="h-11 px-4 md:h-9"
					confirmLabel="Withdraw"
					description="Its files are deleted and staff no longer see it."
					destructive
					label={`Withdraw ${name}`}
					onConfirm={() => withdraw.mutate(item)}
					title={`Withdraw ${name}?`}
				>
					Withdraw
				</ConfirmButton>
			) : null}
			{canRemovePlugin(item) ? (
				<ConfirmButton
					busy={remove.isPending}
					className="h-11 px-4 md:h-9"
					confirmLabel="Remove"
					description="It leaves your server at the next map change. To use it again, upload it again for staff to check."
					destructive
					label={`Remove ${name}`}
					onConfirm={() => remove.mutate(item)}
					title={`Remove ${name}?`}
				>
					Remove
				</ConfirmButton>
			) : null}
		</li>
	);
}
