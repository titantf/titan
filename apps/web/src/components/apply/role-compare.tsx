import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, MinusIcon } from "lucide-react";

import { ABILITIES, STAFF_ROLES } from "./staff-roles";

function Cell({ on, tone }: { on: boolean; tone: string }) {
	return (
		<td className="w-24 px-2 py-2.5 text-center sm:w-32">
			{on ? (
				<span
					className={cn(
						"inline-grid size-6 place-items-center rounded-full",
						tone
					)}
				>
					<CheckIcon aria-label="Yes" className="size-3.5" strokeWidth={3} />
				</span>
			) : (
				<MinusIcon
					aria-label="No"
					className="mx-auto size-4 text-muted-foreground/60"
				/>
			)}
		</td>
	);
}

/**
 * Moderator vs Admin, tool by tool (docs/staff-roles.md). Rows are grouped;
 * filled ticks in each role's colour, a dash where the role can't. Hero is
 * not a staff role and has no tools, so it is not in the table.
 */
export function RoleCompare() {
	const [mod, admin] = STAFF_ROLES;
	if (!(mod && admin)) {
		return null;
	}
	return (
		<section aria-labelledby="compare-title" className="space-y-3">
			<div className="space-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="compare-title"
				>
					Moderator or admin?
				</h2>
				<p className="max-w-prose text-muted-foreground text-sm">
					Admins can do everything a moderator can, plus the tools that change
					servers, the site and the shop. Every staff action is logged.
				</p>
			</div>
			<div className="overflow-hidden rounded-2xl bg-card">
				<table className="w-full text-sm">
					<thead>
						<tr>
							<th className="px-4 py-3 text-left font-medium text-muted-foreground">
								<span className="sr-only">Tool</span>
							</th>
							{[mod, admin].map((r) => (
								<th className="px-2 py-3" key={r.position} scope="col">
									<span
										className={cn(
											"inline-flex rounded-full px-2.5 py-1 font-display font-extrabold text-xs uppercase tracking-wide",
											r.tone.fill
										)}
									>
										{r.title}
									</span>
								</th>
							))}
						</tr>
					</thead>
					{ABILITIES.map((group) => (
						<tbody key={group.title}>
							<tr className="bg-tint">
								<th
									className="px-4 py-2 text-left font-semibold text-muted-foreground text-xs uppercase tracking-wide"
									colSpan={3}
									scope="colgroup"
								>
									{group.title}
								</th>
							</tr>
							{group.items.map((a) => (
								<tr className="even:bg-tint/50" key={a.label}>
									<th className="px-4 py-2.5 text-left font-normal" scope="row">
										{a.label}
										{a.note ? (
											<span className="block text-muted-foreground text-xs">
												{a.note}
											</span>
										) : null}
									</th>
									<Cell on={a.moderator} tone={mod.tone.fill} />
									<Cell on={a.admin} tone={admin.tone.fill} />
								</tr>
							))}
						</tbody>
					))}
				</table>
			</div>
			<p className="text-muted-foreground text-xs">
				Balances, staff roles and sponsored server billing stay with the owners.
				Neither role can change them.
			</p>
		</section>
	);
}
