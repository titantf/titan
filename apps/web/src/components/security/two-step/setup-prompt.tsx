"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { fetchMe, useMe } from "@/hooks/use-me";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { ConfirmForm } from "./confirm-form";
import { ACTION_PATH } from "./destination";
import { methodsOf, useTwoStep } from "./use-two-step";

/**
 * The dialog for a staff button while nothing is set up (#484). The setup
 * needs a Steam sign-in and maybe the inbox, so it has its own tab; this page
 * keeps what the person was doing, follows along and then finishes it.
 */
export function SetupPrompt({ onDone }: { onDone: () => void }) {
	const queryClient = useQueryClient();
	const me = useMe().data;
	const [who] = useState(() => me?.user.id);
	const [opened, setOpened] = useState(false);
	const { data: status, error, refetch } = useTwoStep({ follow: opened });
	const open = status?.state === "ok";
	const finish = useEffectEvent(async () => {
		const now = await queryClient
			.fetchQuery({ queryFn: fetchMe, queryKey: ME_QUERY_KEY, staleTime: 0 })
			.catch(() => null);
		if (now?.user.id === who) {
			onDone();
		} else {
			// Another account signed in over there: this page is not theirs.
			window.location.reload();
		}
	});
	useEffect(() => {
		if (open) {
			finish();
		}
	}, [open]);

	if (status?.state === "confirm") {
		return (
			<ConfirmForm
				action={null}
				methods={methodsOf(status)}
				onConfirmed={onDone}
			/>
		);
	}
	if (error && !status) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load your two-step sign-in"
			/>
		);
	}
	return (
		<div className="space-y-3">
			<a
				className={buttonVariants({
					className: "h-11 w-full",
					variant: opened ? "outline" : "default",
				})}
				href={ACTION_PATH}
				onClick={() => setOpened(true)}
				rel="noopener"
				target="_blank"
			>
				<ExternalLinkIcon />
				{opened ? "Open the setup again" : "Set it up"}
			</a>
			<p
				aria-live="polite"
				className="flex items-center gap-2 text-muted-foreground text-sm"
				role="status"
			>
				{opened ? (
					<>
						<Spinner aria-hidden="true" role="presentation" />
						Finish it in the other tab. This page then goes on by itself.
					</>
				) : (
					"It opens in a new tab and takes about two minutes. This page stays as it is."
				)}
			</p>
		</div>
	);
}
