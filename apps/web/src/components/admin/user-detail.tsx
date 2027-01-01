"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { AdminUserDetail } from "@hype/contracts/admin";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useQuery } from "@tanstack/react-query";
import { ShieldIcon } from "lucide-react";
import { useMemo, useState } from "react";

import {
	PLAYER_TAB_LABEL,
	PLAYER_TABS,
	type PlayerTab,
	playerPages,
} from "@/config/player-pages";
import { usePageTab } from "@/hooks/use-page-tab";
import { api } from "@/lib/api-client";

import { AnticheatPanel } from "./anticheat/anticheat-panel";
import { CheaterListsPanel } from "./cheater-lists/cheater-lists-panel";
import { CommunityTitlesPanel } from "./community-titles-panel";
import { CreatorTagCard } from "./creator-tag-card";
import { EmptyState, StatTile } from "./kit/surface";
import { AccountMoveNotice } from "./people/account-move-notice";
import { LinkedAccountsPanel } from "./people/linked-accounts-panel";
import {
	canModerate,
	type PlayerAction,
	playerActions,
	type Viewer,
} from "./people/player-actions";
import { PlayerDialogs } from "./people/player-dialogs";
import { PlayerHeader } from "./people/player-header";
import { ledgerHref, staffLogHref } from "./people/player-links";
import { PlayerLinksPanel } from "./people/player-links-panel";
import { BanNotice, SeasonExcludedNotice } from "./people/player-notices";
import { StrikesPanel } from "./people/strikes-panel";
import { AboutPanel, StaffRolePanel } from "./people/user-detail-about";
import {
	BalanceAmount,
	BanHistoryPanel,
	currencyLabel,
	LedgerPanel,
	SessionsPanel,
	StaffActivityPanel,
} from "./people/user-detail-sections";
import { RoleLevelsPanel } from "./role-levels-panel";
import { ShadowBanPanel } from "./shadow-bans/shadow-ban-panel";
import { TradeBanPanel } from "./trade-bans/trade-ban-panel";

interface TabProps {
	data: AdminUserDetail;
	name: string;
	viewer: Viewer;
}

function Balances({ balances }: Pick<AdminUserDetail, "balances">) {
	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			{Object.entries(balances).map(([currency, amount]) => (
				<StatTile
					className="@container"
					key={currency}
					label={currencyLabel(currency)}
					value={
						// A long amount ("$179.2K") has to fit half a phone.
						<span className="@[11.5rem]:text-3xl @[9.25rem]:text-2xl text-xl">
							<BalanceAmount amount={amount} currency={currency} />
						</span>
					}
				/>
			))}
		</div>
	);
}

function EconomyTab({ data, viewer }: Omit<TabProps, "name">) {
	const { id } = data.user;
	const admin = hasRole(viewer.role, "admin");
	return (
		<>
			<Balances balances={data.balances} />
			<LedgerPanel
				data={data}
				fullLedger={admin ? (currency) => ledgerHref(id, currency) : undefined}
			/>
		</>
	);
}

function StaffTab({ data, name, viewer }: TabProps) {
	const { logs, staff, user } = data;
	return (
		<>
			{staff || user.role !== "user" || logs.length > 0 ? null : (
				<EmptyState
					hint="This player has no staff role and never acted as staff."
					icon={ShieldIcon}
					title="Not on the team"
				/>
			)}
			<StaffRolePanel data={data} />
			<RoleLevelsPanel
				canEdit={hasRole(viewer.role, "root") && viewer.id !== user.id}
				userId={user.id}
				userName={name}
			/>
			<CommunityTitlesPanel
				canEdit={hasRole(viewer.role, "root") && viewer.id !== user.id}
				userId={user.id}
				userName={name}
			/>
			<StaffActivityPanel
				data={data}
				fullLog={
					hasRole(viewer.role, "admin") ? staffLogHref(user.id) : undefined
				}
			/>
		</>
	);
}

function TabBody({ data, name, tab, viewer }: TabProps & { tab: PlayerTab }) {
	const { user } = data;
	switch (tab) {
		case "account":
			return (
				<>
					<LinkedAccountsPanel accounts={data.accounts} />
					<SessionsPanel data={data} />
					<CreatorTagCard
						canEdit={hasRole(viewer.role, "admin") && canModerate(data, viewer)}
						userId={user.id}
					/>
				</>
			);
		case "economy":
			return <EconomyTab data={data} viewer={viewer} />;
		case "moderation":
			return (
				<>
					<StrikesPanel
						name={name}
						staff={hasRole(user.role, "mod")}
						userId={user.id}
					/>
					<TradeBanPanel name={name} userId={user.id} />
					<ShadowBanPanel name={name} userId={user.id} />
					<AnticheatPanel player={{ userId: user.id }} />
					<CheaterListsPanel userId={user.id} />
					<BanHistoryPanel data={data} />
				</>
			);
		case "staff":
			return <StaffTab data={data} name={name} viewer={viewer} />;
		default:
			return (
				<>
					<Balances balances={data.balances} />
					<AboutPanel data={data} />
				</>
			);
	}
}

/**
 * A player's staff page (#1702): who it is and the actions on top, then the
 * records in tabs with an address each (config/player-pages.ts).
 */
export function UserDetail({
	initial,
	viewerRole,
	viewerId,
}: {
	initial: AdminUserDetail;
	viewerRole: string;
	viewerId: string;
}) {
	const { id } = initial.user;
	const { data, refetch } = useQuery({
		initialData: initial,
		queryFn: () => api.get<AdminUserDetail>(`/api/admin/users/${id}`),
		queryKey: ["admin", "user", id],
	});
	const pages = useMemo(() => playerPages(id), [id]);
	const [tab, select] = usePageTab(pages, "overview", "Admin");
	const [action, setAction] = useState<PlayerAction | null>(null);
	const viewer = { id: viewerId, role: viewerRole };
	const { user, profile } = data;
	const name = profile?.name || user.name;

	return (
		<div className="space-y-5">
			<PlayerHeader
				actions={playerActions(data, viewer)}
				data={data}
				name={name}
				onAction={setAction}
			/>
			<AccountMoveNotice
				data={data}
				isRoot={hasRole(viewerRole, "root")}
				onDone={() => {
					refetch();
				}}
			/>
			<BanNotice data={data} />
			<SeasonExcludedNotice user={user} />
			<Tabs onValueChange={(next) => select(next as PlayerTab)} value={tab}>
				<TabsScroller>
					<TabsList>
						{PLAYER_TABS.map((key) => (
							<TabsTrigger key={key} value={key}>
								{PLAYER_TAB_LABEL[key]}
							</TabsTrigger>
						))}
					</TabsList>
				</TabsScroller>
				<TabsContent className="space-y-5 pt-3" value={tab}>
					<TabBody data={data} name={name} tab={tab} viewer={viewer} />
					<PlayerLinksPanel tab={tab} user={user} viewerRole={viewerRole} />
				</TabsContent>
			</Tabs>
			<PlayerDialogs
				action={action}
				data={data}
				isRoot={hasRole(viewerRole, "root")}
				name={name}
				onClose={() => setAction(null)}
				onDone={() => {
					refetch();
				}}
			/>
		</div>
	);
}
