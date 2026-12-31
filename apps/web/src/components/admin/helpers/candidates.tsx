"use client";

import {
	HELPER_RULES,
	type HelperCandidate,
	type HelperCandidates as HelperList,
} from "@hype/contracts/helpers";
import { roleLevelName, roleLevelNeed } from "@hype/contracts/role-levels";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { HandHeartIcon } from "lucide-react";
import { useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { formatViewerDate } from "@/lib/utc";

import { ThankersDialog } from "./thankers-dialog";

const CANDIDATE_LEVEL = HELPER_RULES.candidateLevel;

function Row({ item, onShow }: { item: HelperCandidate; onShow: () => void }) {
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg px-2.5 py-2 hover:bg-tint">
			<Person
				avatar={item.user.avatar}
				className="min-w-48 flex-1"
				id={item.user.id}
				name={item.user.name}
				steamId={item.user.steamId}
				sub={item.user.steamId}
			/>
			<span className="flex w-40 items-center gap-2">
				<StaffLevelBadge
					decorative
					kind="helper"
					level={item.level}
					size={28}
				/>
				<span className="min-w-0 text-sm">
					<span className="block font-medium">
						{roleLevelName("helper", item.level)}, level {item.level}
					</span>
					{item.byHand ? (
						<span className="block text-muted-foreground text-xs">
							Set by staff
						</span>
					) : null}
				</span>
			</span>
			<span className="w-40 text-sm tabular-nums">
				<span className="block">
					{formatNumberFull(item.count)}{" "}
					{item.count === 1 ? "newcomer" : "newcomers"}
				</span>
				{item.lastThanksAt ? (
					<span className="block text-muted-foreground text-xs">
						Last on {formatViewerDate(item.lastThanksAt)}
					</span>
				) : null}
			</span>
			<Button onClick={onShow} size="sm" variant="outline">
				Who thanked them
			</Button>
		</li>
	);
}

/** /admin/helpers: the most thanked players first. */
export function HelperCandidates() {
	const [shown, setShown] = useState<HelperCandidate["user"] | null>(null);
	const [open, setOpen] = useState(false);
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<HelperList>("/api/admin/helpers"),
		queryKey: ["admin", "helpers"],
	});
	const need = roleLevelNeed("helper", data?.minLevel ?? CANDIDATE_LEVEL);
	return (
		<>
			<QueryState
				empty={
					<EmptyState
						hint={`A player is listed from level ${data?.minLevel ?? CANDIDATE_LEVEL} on: ${need.toLowerCase()}.`}
						icon={HandHeartIcon}
						title="No candidates yet"
					/>
				}
				error={firstLoadError({ data, error })}
				isEmpty={!data?.items.length}
				loading={isPending}
				onRetry={() => refetch()}
				skeleton={<SkeletonList className="h-14" count={5} />}
			>
				<Panel className="p-1.5" flush>
					<ul>
						{data?.items.map((item) => (
							<Row
								item={item}
								key={item.user.id}
								onShow={() => {
									setShown(item.user);
									setOpen(true);
								}}
							/>
						))}
					</ul>
				</Panel>
			</QueryState>
			{shown ? (
				<ThankersDialog
					name={shown.name}
					onOpenChange={setOpen}
					open={open}
					userId={shown.id}
				/>
			) : null}
		</>
	);
}
