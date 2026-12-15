"use client";

import { DatabaseIcon } from "lucide-react";

import { BackLine, RecheckLine } from "@/components/core/api-down-lines";
import { FollowLine } from "@/components/core/follow-line";
import { MaintenanceScreen } from "@/components/core/maintenance-screen";
import {
	apiDownTitle,
	BACK_SOON,
	detailLine,
	UNPLANNED_TITLE,
} from "@/lib/api-down-copy";
import { useReloadWhenApiBack } from "@/lib/use-reload-when-api-back";

/**
 * What an error boundary shows when the error means the API is down
 * (lib/api-down.ts `isApiDownError`): "titan.tf is importing data." when a
 * planned stop is set (with what an import is), else "titan.tf is
 * updating."; "Back about 16:30 SGT (your time)." or "Back soon."; where to
 * follow along (Discord, Steam group); no ref. The copy comes from `/readyz`
 * (lib/use-reload-when-api-back.ts); until its first answer the lines keep
 * their place, invisible, so nothing moves. Reloads by itself when the API
 * is back and says when it checks again.
 */
export function ApiDownScreen({ errorBoundary }: { errorBoundary: string }) {
	const { secondsLeft, status } = useReloadWhenApiBack();
	const known = status !== null;
	const detail = status === null ? null : detailLine(status);
	return (
		<MaintenanceScreen
			description={
				<div className="space-y-2">
					{detail ? <p>{detail}</p> : null}
					<p className={known ? undefined : "invisible"}>
						{status === null ? BACK_SOON : <BackLine until={status.until} />}
					</p>
					<FollowLine />
				</div>
			}
			errorBoundary={errorBoundary}
			icon={<DatabaseIcon />}
			title={
				<span className={known ? undefined : "invisible"}>
					{status === null ? UNPLANNED_TITLE : apiDownTitle(status)}
				</span>
			}
		>
			<p
				aria-live="polite"
				className="text-muted-foreground text-xs tabular-nums"
				data-api-down-recheck=""
				role="status"
			>
				<RecheckLine secondsLeft={secondsLeft} />
			</p>
		</MaintenanceScreen>
	);
}
