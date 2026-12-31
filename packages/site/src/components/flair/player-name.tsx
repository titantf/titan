import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { BirthdayBadge } from "@/components/birthday/birthday-badge";
import { ShownWidth } from "@/components/name-tags/shown-width";
import { TaggedName } from "@/components/name-tags/tagged-name";
import type { NameTags } from "@/components/name-tags/types";
import { WornTitle } from "@/components/name-tags/worn-title";
import { nameColorStyle } from "@/lib/name-color";

import { PlateArt, plateHost, StyledName } from "./art";
import { type FlairContext, ownerAttr, wornId } from "./flair-model";

/**
 * A player's display name: the existing coloured name (Titan+ colour through
 * `nameColorStyle`, same element and classes the callers used), plus the
 * player's nameplate strip behind it and name style on the text.
 *
 * `rainbow` is the Titan+ rainbow name of the chat (#168), a still gradient
 * (`.name-rainbow` in flair-names.css).
 *
 * An equipped name style wins over the Titan+ colours: the style paints the
 * text itself (`-webkit-text-fill-color`), and the colour stays underneath,
 * so it comes back when the style is hidden (quiet look in lists, or "Show
 * other players' flair" off). Without flair this is the plain coloured span.
 *
 * `tags` are the name tags of the player's loadout: one in front of the name,
 * one after it (components/name-tags). They sit inside the same span, so a
 * caller's `truncate` still cuts one line.
 *
 * A name given as text is shown as a reader sees it (`plainPlayerName`): a
 * Steam name like "<#ef8141>Name" reads "Name" on every page. A name that is
 * only codes stays as written, so it never shows empty. Other children (a
 * caller's own markup) are drawn as they are.
 */
export function PlayerName({
	birthday = false,
	line = false,
	title,
	...props
}: PlayerNameProps & {
	/** On their birthday: the birthday badge right after the name (a sibling, so a truncated name never hides it). */
	birthday?: boolean;
	/** In a row that is one cut line: the title shows whole or not at all, and only the name is ever cut with "…". */
	line?: boolean;
	/** The title they wear (#945), after the name and badge; the Titan+ one shimmers (#1256). */
	title?: TitleRef | null;
}) {
	if (!(birthday || title)) {
		return <FlairName {...props} />;
	}
	if (line) {
		// What does not fit wraps out of sight, as the tags do (`TaggedName`).
		return (
			<ShownWidth className="flex h-[1lh] max-w-full flex-wrap overflow-hidden">
				<FlairName
					{...props}
					className={cn("min-w-0 max-w-full truncate", props.className)}
					measured
				/>
				{birthday ? (
					<span className={LINE_PART} data-name-tag="birthday">
						<BirthdayBadge />
					</span>
				) : null}
				<span className={LINE_PART} data-name-tag="title">
					<WornTitle title={title} />
				</span>
			</ShownWidth>
		);
	}
	return (
		<>
			<FlairName {...props} />
			{birthday ? <BirthdayBadge label={props.context === "profile"} /> : null}
			<WornTitle
				// The profile header's name is a heading: the title stays body size.
				className={props.context === "profile" ? "text-[0.6em]" : undefined}
				title={title}
			/>
		</>
	);
}

/** Letters that are read from right to left: Hebrew, Arabic and their kin. */
const RIGHT_TO_LEFT =
	/[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u;

/** Only spaces and characters that draw nothing, such as the Hangul filler. */
const DRAWS_NOTHING = /^[\p{C}\p{Z}\p{M}\u115F\u1160\u2800\u3164\uFFA0]+$/u;

/** The name without colour codes. A name nobody can see gets a stand-in. */
const readable = (name: string, steamId?: string | null): string =>
	DRAWS_NOTHING.test(name)
		? steamId || "No name"
		: plainPlayerName(name) || name;

/**
 * A right-to-left name in a line of its own direction: without it, the number
 * or the time after the name is drawn in front of it.
 */
const inOwnDirection = (name: ReactNode): ReactNode =>
	typeof name === "string" && RIGHT_TO_LEFT.test(name) ? (
		<bdi>{name}</bdi>
	) : (
		name
	);

/** What stands after the name in a one-line row: it never shrinks. */
const LINE_PART = "h-[1lh] shrink-0 whitespace-nowrap";

/**
 * A box of its own, so the tags get the room inside the nameplate's edges.
 * Inline, they took the whole row and the row cut the nameplate's emblem off.
 */
const PLATE_WITH_TAGS = "inline-block max-w-full align-bottom";

interface PlayerNameProps {
	children: ReactNode;
	className?: string;
	context?: FlairContext;
	flair?: FlairLoadout | null;
	nameColor?: string | null;
	rainbow?: boolean;
	steamId?: string | null;
	tags?: NameTags | null;
}

function FlairName({
	children: given,
	className,
	context = "list",
	flair,
	measured = false,
	nameColor,
	rainbow = false,
	steamId,
	tags,
}: PlayerNameProps & {
	/** `ShownWidth` measures this name, with its tags and its plate. */
	measured?: boolean;
}) {
	const children = typeof given === "string" ? readable(given, steamId) : given;
	const style = wornId(flair, "nameStyle");
	const text = inOwnDirection(children);
	const drawn = rainbow ? <span className="name-rainbow">{text}</span> : text;
	// Nameplates are a list piece; the profile header shows the banner instead.
	const plate = context === "list" ? wornId(flair, "nameplate") : undefined;
	const nameText = measured ? "" : undefined;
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
			<span
				className={className}
				data-name-text={nameText}
				style={nameColorStyle(nameColor)}
			>
				{tagged(drawn)}
			</span>
		);
	}
	return (
		<span
			className={cn(
				plate && plateHost(plate),
				plate && (tags?.front || tags?.back) && PLATE_WITH_TAGS,
				className
			)}
			data-flair-context={context}
			data-flair-owner={ownerAttr(steamId)}
			data-name-text={nameText}
			style={nameColorStyle(nameColor)}
		>
			{plate ? <PlateArt id={plate} /> : null}
			{tagged(style ? <StyledName id={style}>{text}</StyledName> : drawn)}
		</span>
	);
}
