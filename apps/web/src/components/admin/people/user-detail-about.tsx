"use client";

import type { AdminUserDetail } from "@hype/contracts/admin";
import type { ReactNode } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { RolePill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { Num } from "@/components/core/num";

import { dayCount, joinDate, plusState, roleEnd } from "./people-format";
import { immunitySummary, staffFlagsSummary } from "./sourcemod-flags";

type Detail = AdminUserDetail;

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="mt-0.5 break-words">{children}</dd>
		</div>
	);
}

const muted = (text: string) => (
	<span className="text-muted-foreground">{text}</span>
);

/** Titan Plus in words: none, ended, until a date, for life, or the staff perk. */
function PlusFact({ profile }: { profile: NonNullable<Detail["profile"]> }) {
	const plus = plusState(profile);
	switch (plus.kind) {
		case "active":
			return (
				<>
					<StaffTime date={plus.until} dateOnly relative={false} />
					<span className="block text-muted-foreground text-xs">
						{dayCount(plus.daysLeft)} left
					</span>
				</>
			);
		case "ended":
			return (
				<>
					{muted("Ended")}
					<StaffTime date={plus.until} dateOnly />
				</>
			);
		case "lifetime":
			return "For life";
		case "staff":
			return "Comes with the staff role";
		default:
			return muted("None");
	}
}

/** Who the player is: profile facts, all times on the viewer's clock. */
export function AboutPanel({ data }: { data: Detail }) {
	const { user, profile } = data;
	return (
		<Panel>
			<PanelTitle title="About" />
			<dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 text-sm md:grid-cols-3">
				<Fact label="Username">
					{profile?.username ? `@${profile.username}` : muted("None")}
				</Fact>
				<Fact label="Score">
					<span className="tabular-nums">
						<Num value={profile?.score ?? 0} />
					</span>
				</Fact>
				<Fact label="Country">{profile?.country || muted("Unknown")}</Fact>
				<Fact label="Joined">
					<StaffTime
						date={joinDate(profile?.joinedAt, user.createdAt)}
						dateOnly
						empty="Unknown"
					/>
				</Fact>
				<Fact label="Last seen on the website">
					<StaffTime date={profile?.lastSeenWebAt} />
				</Fact>
				<Fact label="Last played">
					<StaffTime date={profile?.lastPlayedAt} />
				</Fact>
				<Fact label="Titan+">
					{profile ? <PlusFact profile={profile} /> : muted("None")}
				</Fact>
				<Fact label="Where now">{profile?.status || muted("Offline")}</Fact>
				<Fact label="User id">
					<span className="tabular-nums">{user.id}</span>
				</Fact>
			</dl>
		</Panel>
	);
}

/** The staff role in plain words. Left out for players without one. */
export function StaffRolePanel({ data }: { data: Detail }) {
	const { staff, user } = data;
	if (!staff && user.role === "user") {
		return null;
	}
	const end = roleEnd(staff?.expiresAt);
	return (
		<Panel>
			<PanelTitle
				actions={<RolePill role={user.role} />}
				hint={
					staff
						? "What the role allows on the game servers, and when it ends"
						: "This role was set without game server flags. It never ends by itself."
				}
				title="Staff role"
			/>
			{staff ? (
				<dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 text-sm md:grid-cols-3">
					<Fact label="Nickname">{staff.nickname || muted("None")}</Fact>
					<Fact label="Ends">
						{end.kind === "permanent" ? (
							"Permanent"
						) : (
							<>
								<StaffTime date={staff.expiresAt} relative={false} />
								<span className="block text-muted-foreground text-xs">
									{end.kind === "ended"
										? "Ended"
										: `${dayCount(end.daysLeft)} left`}
								</span>
							</>
						)}
					</Fact>
					<div className="col-span-2 min-w-0 md:col-span-1">
						<dt className="text-muted-foreground text-xs">
							On the game servers
						</dt>
						<dd className="mt-0.5 break-words">
							{staffFlagsSummary(staff.flags)}
							<span className="block text-muted-foreground text-xs">
								{immunitySummary(staff.flags)}
							</span>
							<span className="block text-muted-foreground text-xs tabular-nums">
								Flags {staff.flags || "none"}
							</span>
						</dd>
					</div>
				</dl>
			) : null}
		</Panel>
	);
}
