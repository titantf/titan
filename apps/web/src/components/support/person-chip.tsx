import type { Person } from "@hype/contracts/support";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { LevelNum } from "@/components/core/num";
import { smallAvatar } from "@/lib/avatar";

const COLOR = /^[0-9a-f]{3,8}$/i;

export function PersonAvatar({
	person,
	className,
}: {
	person: Pick<Person, "avatar" | "name">;
	className?: string;
}) {
	return (
		<Avatar className={cn("size-8", className)}>
			{person.avatar ? (
				<AvatarImage alt={person.name} src={smallAvatar(person.avatar)} />
			) : null}
			<ClassAvatarFallback seed={person.name} />
		</Avatar>
	);
}

/** Avatar + name (legacy name colour) + level / staff badge. */
export function PersonChip({
	person,
	staff,
	meta,
}: {
	person: Person;
	staff?: boolean;
	meta?: ReactNode;
}) {
	const color = COLOR.test(person.nameColor)
		? `#${person.nameColor}`
		: undefined;
	return (
		<div className="flex min-w-0 items-center gap-2.5">
			<PersonAvatar person={person} />
			<div className="min-w-0 leading-tight">
				<div className="flex items-center gap-1.5">
					<span className="truncate font-medium text-sm" style={{ color }}>
						{person.name}
					</span>
					{staff ? (
						<Badge className="h-4 px-1 text-[10px]" variant="secondary">
							Staff
						</Badge>
					) : null}
				</div>
				<div className="text-muted-foreground text-xs">
					Level <LevelNum value={person.level} />
					{meta ? <> · {meta}</> : null}
				</div>
			</div>
		</div>
	);
}
