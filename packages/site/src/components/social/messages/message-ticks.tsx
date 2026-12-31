"use client";

// Under the viewer's own messages (#249): one tick is sent, two ticks are
// read. The server leaves `readAt` out when either player has read ticks off,
// and then a message only ever says "Sent".
import type { PrivateMessage } from "@hype/contracts/private-messages";
import { CheckCheckIcon, CheckIcon } from "lucide-react";

import { IconTip } from "@/components/mvm/options/tip";
import { formatDateTime } from "@/lib/format";

/** Two ticks, or one. A guild or group chat draws them too (groups/). */
export function TickIcon({ read }: { read: boolean }) {
	return read ? (
		<CheckCheckIcon className="size-4" />
	) : (
		<CheckIcon className="size-4" />
	);
}

export function MessageTicks({ message }: { message: PrivateMessage }) {
	const { at, readAt } = message;
	return readAt ? (
		<IconTip
			className="text-brand-text hover:text-brand-text"
			label="Read"
			text={`Read ${formatDateTime(readAt)}`}
		>
			<TickIcon read />
		</IconTip>
	) : (
		<IconTip label="Sent" text={`Sent ${formatDateTime(at)}`}>
			<TickIcon read={false} />
		</IconTip>
	);
}
