"use client";

import {
	type EmailUnsubscribeTarget,
	emailTargetName,
} from "@hype/contracts/email-topics";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { errorMessage } from "@/components/core/use-settings";
import { QueryError } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";

type Target = EmailUnsubscribeTarget;

/** What the link turns off, after "Stop getting". */
const LABELS: Partial<Record<Target, string>> = {
	account:
		"account activity emails (gifts, trade offers and trades, market sales, support replies)",
	recap: "recap emails (monthly recap, season results, birthday)",
};
const labelOf = (target: Target) => LABELS[target] ?? emailTargetName(target);

const PATH = "/api/core/email/unsubscribe";

/** Confirm step of an unsubscribe link; signed-out players can use it too. */
export function UnsubscribeForm({ token }: { token: string }) {
	const link = useQuery({
		enabled: token !== "",
		queryFn: () => api.get<{ category: Target }>(PATH, { t: token }),
		queryKey: ["core", "email-unsubscribe", token],
		retry: false,
	});
	const unsubscribe = useMutation({
		mutationFn: () =>
			api.post<{ category: Target }>(`${PATH}?t=${encodeURIComponent(token)}`),
	});
	const settings = (
		<Link
			className={buttonVariants({ variant: "outline" })}
			href="/settings/general"
		>
			Email settings
		</Link>
	);

	// Only the server knows a bad link; any other fault says nothing about it.
	const refused = link.error instanceof ApiError && link.error.status === 400;
	if (token === "" || refused) {
		return (
			<div className="space-y-4 text-sm">
				<p>
					This unsubscribe link is not valid. You can turn emails off in your
					settings instead.
				</p>
				{settings}
			</div>
		);
	}
	if (link.isError) {
		return (
			<QueryError
				error={link.error}
				onRetry={() => link.refetch()}
				title="Couldn't check your link"
			/>
		);
	}
	if (!link.data) {
		return <p className="text-muted-foreground text-sm">Checking your link…</p>;
	}
	if (unsubscribe.isSuccess) {
		return (
			<div className="space-y-4 text-sm">
				<p>
					Done. You will not get {labelOf(link.data.category)} any more.
					Receipts and notices about your account still arrive.
				</p>
				{settings}
			</div>
		);
	}
	return (
		<div className="space-y-4 text-sm">
			<p>Stop getting {labelOf(link.data.category)}?</p>
			{unsubscribe.isError ? (
				<p className="text-destructive">{errorMessage(unsubscribe.error)}</p>
			) : null}
			<div className="flex gap-2">
				<Button
					busy={unsubscribe.isPending}
					onClick={() => unsubscribe.mutate()}
				>
					Unsubscribe
				</Button>
				{settings}
			</div>
		</div>
	);
}
