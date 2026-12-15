import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	ExternalLinkIcon,
	LogOutIcon,
	RefreshCwIcon,
	WifiOffIcon,
} from "lucide-react";

import { AccountSessions } from "../components/account-sessions";
import { AuthorAvatar } from "../components/chat-author";
import { LevelChip } from "../components/level-chip";
import { PageBody, PageHeader, Stat } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "../lib/format";
import { keys, useAccount, useCommand } from "../lib/queries";
import { errorMessage } from "../lib/tauri";

const ROLE_LABEL: Record<string, string> = {
	admin: "Admin",
	mod: "Mod",
	root: "Chief Admin",
};

export function AccountPage() {
	const account = useAccount();
	const signOut = useCommand("sign_out", [keys.account]);
	const openSite = useCommand("open_site");
	const me = account.data;

	if (account.isPending) {
		return (
			<>
				<PageHeader title="Account" />
				<PageBody>
					<Skeleton className="h-40 rounded-3xl" />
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
							<span className="mt-1 block text-xs">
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
					description="Optional. Downloads and servers work without an account."
					title="Account"
				/>
				<PageBody className="flex items-center justify-center">
					<SignInPrompt />
				</PageBody>
			</>
		);
	}

	const { balances } = me;
	const { steamId } = me.user;
	const role =
		me.user.role === "user" ? null : (ROLE_LABEL[me.user.role] ?? me.user.role);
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
			<PageBody className="space-y-4">
				<section className="flex items-center gap-4 rounded-3xl bg-card p-5">
					<AuthorAvatar
						author={{ avatar: me.user.image ?? "", name: me.user.name }}
						className="size-16"
					/>
					<div className="min-w-0 flex-1">
						<div className="flex min-w-0 items-center gap-2">
							<h2 className="truncate font-display font-extrabold text-2xl leading-tight tracking-tight">
								{me.user.name}
							</h2>
							{me.plus ? (
								<span className="shrink-0 rounded-full bg-brand/15 px-2 py-0.5 font-semibold text-brand-text text-xs">
									Titan+
								</span>
							) : null}
							{role ? (
								<span className="shrink-0 rounded-full bg-foreground px-2 py-0.5 font-semibold text-background text-xs">
									{role}
								</span>
							) : null}
						</div>
						<div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
							<LevelChip level={me.level} long />
							{steamId ? (
								<span className="selectable tabular-nums">
									Steam ID {steamId}
								</span>
							) : null}
						</div>
					</div>
					{steamId ? (
						<Button
							className="shrink-0 rounded-full"
							onClick={() => openSite.mutate({ path: `/u/${steamId}` })}
							variant="secondary"
						>
							<ExternalLinkIcon data-icon="inline-start" />
							Profile on titan.tf
						</Button>
					) : null}
				</section>
				<div className="grid grid-cols-4 gap-3">
					<Stat
						full={formatCreditsFull(balances.credits ?? 0)}
						label="Credits"
						value={formatCredits(balances.credits ?? 0)}
					/>
					<Stat
						full={formatNumberFull(balances.gems ?? 0)}
						label="Gems"
						value={formatNumber(balances.gems ?? 0)}
					/>
					<Stat
						full={formatNumberFull(balances.luckycoins ?? 0)}
						label="Lucky coins"
						value={formatNumber(balances.luckycoins ?? 0)}
					/>
					<Stat
						full={formatNumberFull(balances.tokens ?? 0)}
						label="Tokens"
						value={formatNumber(balances.tokens ?? 0)}
					/>
				</div>
				<AccountSessions />
			</PageBody>
		</>
	);
}
