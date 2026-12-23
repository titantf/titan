import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, MinusIcon } from "lucide-react";

import { REQUIREMENT_ROWS } from "./role-requirements";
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

/** What a role asks for, or a dash when it doesn't ask. */
function NeedCell({ value }: { value: string | null }) {
	return (
		<td className="w-24 px-2 py-2.5 text-center tabular-nums sm:w-32">
			{value ?? (
				<MinusIcon
					aria-label="Not needed"
					className="mx-auto size-4 text-muted-foreground/60"
				/>
			)}
		</td>
	);
}

function GroupRow({ title }: { title: string }) {
	return (
		<tr className="bg-tint">
			<th
				className="px-4 py-2 text-left font-semibold text-muted-foreground text-xs uppercase tracking-wide"
				colSpan={3}
				scope="colgroup"
			>
				{title}
			</th>
		</tr>
	);
}

function RowLabel({ label, note }: { label: string; note?: string }) {
	return (
		<th className="px-4 py-2.5 text-left font-normal" scope="row">
			{label}
			{note ? (
				<span className="block text-muted-foreground text-xs">{note}</span>
			) : null}
		</th>
	);
}

/**
 * Moderator vs Admin: what each asks for (./role-requirements.ts), then tool
 * by tool (docs/staff-roles.md). Rows are grouped;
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
					servers, the site and the shop. Admin comes after Moderator, so it
					asks for time and work as a moderator too. Every staff action is
					logged.
				</p>
			</div>
			<div className="overflow-hidden rounded-2xl bg-card">
				<table className="w-full text-sm">
					<thead>
						<tr>
							<th className="px-4 py-3 text-left font-medium text-muted-foreground">
								<span className="sr-only">Requirement or tool</span>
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
					<tbody>
						<GroupRow title="To apply" />
						{REQUIREMENT_ROWS.map((r) => (
							<tr className="even:bg-tint/50" key={r.label}>
								<RowLabel label={r.label} note={r.note} />
								<NeedCell value={r.moderator} />
								<NeedCell value={r.admin} />
							</tr>
						))}
					</tbody>
					{ABILITIES.map((group) => (
						<tbody key={group.title}>
							<GroupRow title={group.title} />
							{group.items.map((a) => (
								<tr className="even:bg-tint/50" key={a.label}>
									<RowLabel label={a.label} note={a.note} />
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
