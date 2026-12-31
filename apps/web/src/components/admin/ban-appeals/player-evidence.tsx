"use client";

import type { BanAppealEvidence } from "@hype/contracts/admin-ban-appeals";
import type { Route } from "next";
import Link from "next/link";

import { CASE_LINK, CaseSection } from "@/components/admin/kit/case-card";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { Fold } from "@/components/core/fold";

/** Reports against the player that staff have on record. */
export function PlayerEvidence({
	evidence,
}: {
	evidence: readonly BanAppealEvidence[];
}) {
	return (
		<CaseSection title="Evidence">
			{evidence.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No reports against this player.
				</p>
			) : (
				<Fold>
					<ul className="grid gap-3 text-sm">
						{evidence.map((e) => (
							<li className="min-w-0" key={e.id}>
								<div className="flex flex-wrap items-baseline justify-between gap-x-3">
									<Link
										className={`${CASE_LINK} font-medium`}
										href={e.href as Route}
									>
										{e.title}
									</Link>
									<StaffTime
										className="text-muted-foreground text-xs"
										date={e.createdAt}
										dateOnly
										line
										relative={false}
									/>
								</div>
								{e.text ? (
									<p className="whitespace-pre-wrap break-words text-muted-foreground">
										{e.text}
									</p>
								) : null}
							</li>
						))}
					</ul>
				</Fold>
			)}
		</CaseSection>
	);
}
