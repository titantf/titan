import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { BirthdayBadge } from "@/components/birthday/birthday-badge";
import { TaggedName } from "@/components/name-tags/tagged-name";
import type { NameTags } from "@/components/name-tags/types";
import { nameColorStyle } from "@/lib/name-color";
import type { FlairContext } from "./flair-model";
import {
	nameplateClass,
	nameStyleClass,
	ownerAttr,
	wornId,
} from "./flair-model";

/**
 * A player's display name: the existing coloured name (Titan+ colour through
 * `nameColorStyle`, same element and classes the callers used), plus the
 * player's nameplate strip behind it and name style on the text.
 *
 * An equipped name style wins over the Titan+ colour: the style paints the
 * text itself (`-webkit-text-fill-color`), and the colour stays underneath,
 * so it comes back when the style is hidden (quiet look in lists, or "Show
 * other players' flair" off). Without flair this is the plain coloured span.
 *
 * `tags` are the name tags of the player's loadout: one in front of the name,
 * one after it (components/name-tags). They sit inside the same span, so a
 * caller's `truncate` still cuts one line.
 */
export function PlayerName({
	birthday = false,
	...props
}: PlayerNameProps & {
	/** On their birthday: the birthday badge right after the name (a sibling, so a truncated name never hides it). */
	birthday?: boolean;
}) {
	if (!birthday) {
		return <FlairName {...props} />;
	}
	return (
		<>
			<FlairName {...props} />
			<BirthdayBadge label={props.context === "profile"} />
		</>
	);
}

interface PlayerNameProps {
	children: ReactNode;
	className?: string;
	context?: FlairContext;
	flair?: FlairLoadout | null;
	nameColor?: string | null;
	steamId?: string | null;
	tags?: NameTags | null;
}

function FlairName({
	children,
	className,
	context = "list",
	flair,
	nameColor,
	steamId,
	tags,
}: PlayerNameProps) {
	const style = wornId(flair, "nameStyle");
	// Nameplates are a list piece; the profile header shows the banner instead.
	const plate = context === "list" ? wornId(flair, "nameplate") : undefined;
	const tagged = (name: ReactNode) =>
		tags?.front || tags?.back ? (
			<TaggedName
				name={typeof children === "string" ? children : ""}
				roomy={context === "profile"}
				tags={tags}
			>
				{name}
			</TaggedName>
		) : (
			name
		);
	if (!(style || plate)) {
		return (
			<span className={className} style={nameColorStyle(nameColor)}>
				{tagged(children)}
			</span>
		);
	}
	return (
		<span
			className={cn(plate && "flair-plate-host", className)}
			data-flair-context={context}
			data-flair-owner={ownerAttr(steamId)}
			style={nameColorStyle(nameColor)}
		>
			{plate ? (
				<span aria-hidden className={nameplateClass(plate)} data-flair-art="" />
			) : null}
			{tagged(
				style ? (
					<span className={nameStyleClass(style)}>{children}</span>
				) : (
					children
				)
			)}
		</span>
	);
}
