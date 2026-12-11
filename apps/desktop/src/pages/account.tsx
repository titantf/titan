import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	BellIcon,
	LogInIcon,
	LogOutIcon,
	RefreshCwIcon,
	ShieldIcon,
	WifiOffIcon,
} from "lucide-react";
import { useCallback } from "react";

import { PageBody, PageHeader, Stat } from "../components/page";
import { formatCredits, formatNumber, timeAgo } from "../lib/format";
import { keys, useAccount, useCommand, useEvent } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";

export function AccountPage() {
	const account = useAccount();
	const client = useQueryClient();
	const signIn = useCommand("start_sign_in", [], {
		success: () => "Continue in your browser. You'll be brought back here.",
	});
	const signOut = useCommand("sign_out", [keys.account, keys.notifications]);
	const me = account.data;
	const notifications = useQuery({
		enabled: Boolean(me),
		queryFn: () => call("get_notifications"),
		queryKey: keys.notifications,
	});

	const onAuthChanged = useCallback(() => {
		client.invalidateQueries({ queryKey: keys.account });
		client.invalidateQueries({ queryKey: keys.notifications });
	}, [client]);
	useEvent("auth://changed", onAuthChanged);

	if (account.isPending) {
		return (
			<>
				<PageHeader title="Account" />
				<PageBody>
					<Skeleton className="h-40" />
				</PageBody>
			</>
		);
	}

	// A failed load (offline, 5xx) is not "signed out": `get_account` answers
	// null only without a session (or on a 401). Offering sign-in here would
	// replace — and revoke — a working session.
	if (account.isError && me === undefined) {
		return (
			<>
				<PageHeader title="Account" />
				<PageBody className="space-y-4">
					<Alert role="alert">
						<WifiOffIcon />
						<AlertTitle>Can't reach Titan</AlertTitle>
						<AlertDescription>
							<span className="block">
								Your session is kept. Retry once Titan is reachable again.
							</span>
							<span className="mt-1 block font-mono text-xs">
								{errorMessage(account.error)}
							</span>
						</AlertDescription>
					</Alert>
					<div className="flex gap-2">
						<Button
							disabled={account.isFetching}
							onClick={() => account.refetch()}
						>
							<RefreshCwIcon data-icon="inline-start" />
							Retry
						</Button>
						<Button
							disabled={signOut.isPending}
							onClick={() => signOut.mutate(undefined)}
							variant="outline"
						>
							<LogOutIcon data-icon="inline-start" />
							Sign out
						</Button>
					</div>
				</PageBody>
			</>
		);
	}

	if (!me) {
		return (
			<>
				<PageHeader
					description="Optional. Content and servers work without an account."
					title="Account"
				/>
				<PageBody className="flex items-center justify-center">
					<div className="max-w-sm space-y-4 text-center">
						<div className="mx-auto flex size-12 items-center justify-center rounded-full border">
							<ShieldIcon className="size-5" />
						</div>
						<div>
							<h2 className="font-medium">Sign in with Steam</h2>
							<p className="text-muted-foreground mt-1 text-sm">
								Opens titan.tf in your browser. Your session is stored in the
								system keychain, never in plain files.
							</p>
						</div>
						<Button
							disabled={signIn.isPending}
							onClick={() => signIn.mutate(undefined)}
						>
							<LogInIcon data-icon="inline-start" />
							Sign in through Steam
						</Button>
					</div>
				</PageBody>
			</>
		);
	}

	const { balances } = me;
	return (
		<>
			<PageHeader
				actions={
					<Button onClick={() => signOut.mutate(undefined)} variant="outline">
						<LogOutIcon data-icon="inline-start" />
						Sign out
					</Button>
				}
				title="Account"
			/>
			<PageBody className="space-y-6">
				<div className="flex items-center gap-4">
					<Avatar className="size-14">
						{me.user.image ? <AvatarImage alt="" src={me.user.image} /> : null}
						<AvatarFallback>
							{me.user.name.slice(0, 2).toUpperCase()}
						</AvatarFallback>
					</Avatar>
					<div>
						<div className="flex items-center gap-2">
							<h2 className="text-lg font-semibold">{me.user.name}</h2>
							{me.plus ? <Badge>Titan+</Badge> : null}
							{me.user.role === "user" ? null : (
								<Badge variant="outline">{me.user.role}</Badge>
							)}
						</div>
						<p className="selectable text-muted-foreground font-mono text-xs">
							{me.user.steamId}
						</p>
					</div>
				</div>
				<div className="grid grid-cols-4 gap-3">
					<Stat label="Credits" value={formatCredits(balances.credits ?? 0)} />
					<Stat label="Gems" value={formatNumber(balances.gems ?? 0)} />
					<Stat
						label="Lucky coins"
						value={formatNumber(balances.luckycoins ?? 0)}
					/>
					<Stat label="Tokens" value={formatNumber(balances.tokens ?? 0)} />
				</div>
				<section className="space-y-2">
					<h2 className="flex items-center gap-2 text-sm font-medium">
						<BellIcon className="size-4" />
						Unread notifications
						<Badge variant="secondary">{me.unreadNotifications}</Badge>
					</h2>
					<ul className="divide-y rounded-lg border">
						{(notifications.data ?? []).map((n) => (
							<li
								className="flex items-start justify-between gap-4 px-4 py-3"
								key={n.id}
							>
								<div className="min-w-0">
									<div className="text-sm font-medium">{n.title}</div>
									<div className="text-muted-foreground truncate text-sm">
										{n.message}
									</div>
								</div>
								<span className="text-muted-foreground shrink-0 text-xs">
									{timeAgo(n.createdAt)}
								</span>
							</li>
						))}
						{notifications.isError ? (
							<li
								className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
								role="alert"
							>
								<span className="text-destructive">
									Couldn't load notifications:{" "}
									{errorMessage(notifications.error)}
								</span>
								<Button
									onClick={() => notifications.refetch()}
									size="sm"
									variant="outline"
								>
									<RefreshCwIcon />
									Try again
								</Button>
							</li>
						) : null}
						{notifications.data?.length === 0 ? (
							<li className="text-muted-foreground px-4 py-6 text-center text-sm">
								You're all caught up.
							</li>
						) : null}
					</ul>
				</section>
			</PageBody>
		</>
	);
}
