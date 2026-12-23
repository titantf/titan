import { roleMarkFor } from "@hype/contracts/role-marks";
import { RoleMark } from "@hype/site/components/social/role-mark";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { LogOutIcon, SquareUserIcon, WifiOffIcon } from "lucide-react";

import { AccountSessions } from "../components/account-sessions";
import { AnswerAge } from "../components/age-question";
import { AuthorAvatar } from "../components/chat-author";
import { CurrencyFigure } from "../components/currency-figure";
import { LevelChip } from "../components/level-chip";
import { LoadError } from "../components/load-error";
import { PageBody, PageHeader, Stat } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import { accountRole } from "../lib/account-role";
import { needsAge } from "../lib/age";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "../lib/format";
import { keys, useAccount, useCommand } from "../lib/queries";
import { openSitePage } from "../lib/site-pages";

const BALANCES = [
	{
		currency: "credits",
		exact: formatCreditsFull,
		label: "Credits",
		short: formatCredits,
	},
	{
		currency: "gems",
		exact: formatNumberFull,
		label: "Gems",
		short: formatNumber,
	},
	{
		currency: "luckycoins",
		exact: formatNumberFull,
		label: "Lucky coins",
		short: formatNumber,
	},
] as const;

/** One balance: the coin art and amount, the exact figure on hover. */
function BalanceStat({
	amount,
	of: { currency, exact, label, short },
}: {
	amount: number;
	of: (typeof BALANCES)[number];
}) {
	const full = exact(amount);
	const value = short(amount);
	return (
		<Stat
			full={full === value ? undefined : full}
			label={label}
			value={<CurrencyFigure currency={currency} value={value} />}
		/>
	);
}

export function AccountPage() {
	const account = useAccount();
	const signOut = useCommand("sign_out", [keys.account]);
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
					<LoadError
						error={account.error}
						icon={<WifiOffIcon />}
						query={account}
						title="Can't reach Titan"
					>
						You're still signed in. Your account shows here once titan.tf
						answers.
					</LoadError>
					<Button
						disabled={signOut.isPending}
						onClick={() => signOut.mutate(undefined)}
						variant="outline"
					>
						<LogOutIcon data-icon="inline-start" />
						Sign out
					</Button>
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
				<PageBody className="flex flex-col items-center justify-center">
					<SignInPrompt />
				</PageBody>
			</>
		);
	}

	const { balances } = me;
	const { steamId } = me.user;
	const mark = roleMarkFor(accountRole(me), me.plus);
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
				{needsAge(me) ? (
					<section className="rounded-3xl bg-card p-5">
						<AnswerAge />
					</section>
				) : null}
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
							{mark ? <RoleMark className="size-4.5" kind={mark} /> : null}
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
							onClick={() => openSitePage(`/u/${steamId}`)}
							variant="secondary"
						>
							<SquareUserIcon data-icon="inline-start" />
							Profile
						</Button>
					) : null}
				</section>
				<div className="grid grid-cols-3 gap-3">
					{BALANCES.map((balance) => (
						<BalanceStat
							amount={balances[balance.currency] ?? 0}
							key={balance.currency}
							of={balance}
						/>
					))}
				</div>
				<AccountSessions />
			</PageBody>
		</>
	);
}
