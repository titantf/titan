"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { errorMessage } from "@/components/core/use-settings";
import { api } from "@/lib/api-client";

type Category = "account" | "recap" | "news";

const LABELS: Record<Category, string> = {
	account:
		"account activity emails (gifts, trade offers and trades, market sales, support replies)",
	news: "news emails",
	recap: "recap emails (monthly recap, season results, birthday)",
};

const PATH = "/api/core/email/unsubscribe";

/** Confirm step of an unsubscribe link; signed-out players can use it too. */
export function UnsubscribeForm({ token }: { token: string }) {
	const link = useQuery({
		enabled: token !== "",
		queryFn: () => api.get<{ category: Category }>(PATH, { t: token }),
		queryKey: ["core", "email-unsubscribe", token],
		retry: false,
	});
	const unsubscribe = useMutation({
		mutationFn: () =>
			api.post<{ category: Category }>(
				`${PATH}?t=${encodeURIComponent(token)}`
			),
	});
	const settings = (
		<Link
			className={buttonVariants({ variant: "outline" })}
			href="/settings/general"
		>
			Email settings
		</Link>
	);

	if (token === "" || link.isError) {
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
	if (!link.data) {
		return <p className="text-muted-foreground text-sm">Checking your link…</p>;
	}
	if (unsubscribe.isSuccess) {
		return (
			<div className="space-y-4 text-sm">
				<p>
					Done. You will not get {LABELS[link.data.category]} any more. Receipts
					and notices about your account still arrive.
				</p>
				{settings}
			</div>
		);
	}
	return (
		<div className="space-y-4 text-sm">
			<p>Stop getting {LABELS[link.data.category]}?</p>
			{unsubscribe.isError ? (
				<p className="text-destructive">{errorMessage(unsubscribe.error)}</p>
			) : null}
			<div className="flex gap-2">
				<Button
					disabled={unsubscribe.isPending}
					onClick={() => unsubscribe.mutate()}
				>
					Unsubscribe
				</Button>
				{settings}
			</div>
		</div>
	);
}
