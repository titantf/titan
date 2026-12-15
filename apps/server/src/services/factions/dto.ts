// Wire shapes of the factions package (explicit DTOs, string ids, ISO dates).

import type {
	FactionPendingDto,
	FactionPlayer,
	FactionSummary,
	FactionTagRef,
} from "@hype/contracts/factions";
import {
	FACTION_MEMBER_CAP,
	type FactionJoinMode,
	type FactionPendingKind,
	type FactionRank,
} from "@hype/contracts/factions-limits";
import type { mongoose } from "@hype/db";
import { createdIsoOf, isoOrNull } from "@hype/db/lib/created-at";

type ObjectId = mongoose.Types.ObjectId;

export interface FactionLean {
	_id: ObjectId;
	color: string;
	createdAt?: Date;
	description?: string;
	emblem: string;
	joinMode: FactionJoinMode;
	memberCount?: number;
	name: string;
	nameKey: string;
	ownerId: ObjectId;
	playtime?: number;
	score?: number;
	statsAt?: Date | null;
	tag: string;
}

export interface MemberLean {
	_id: ObjectId;
	factionId: ObjectId;
	joinedAt?: Date;
	rank: FactionRank;
	steamId?: string;
	userId: ObjectId;
}

export interface PendingLean {
	_id: ObjectId;
	byId?: ObjectId | null;
	createdAt?: Date;
	expiresAt: Date;
	factionId: ObjectId;
	kind: FactionPendingKind;
	steamId?: string;
	userId: ObjectId;
}

/** Seconds to hours with one decimal. */
export const hours = (seconds: number): number =>
	Math.round((seconds / 3600) * 10) / 10;

const HEX_COLOR = /^#?[0-9a-f]{3,8}$/i;

/** A plain hex colour with its `#`, or "" (name colours are user data). */
export const safeColor = (value: string | null | undefined): string => {
	if (!(value && HEX_COLOR.test(value))) {
		return "";
	}
	return value.startsWith("#") ? value : `#${value}`;
};

/** A pending request without a stored expiry counts as already expired. */
const EXPIRED = new Date(0).toISOString();

export function toSummary(
	f: FactionLean,
	position: number | null = null
): FactionSummary {
	return {
		color: f.color,
		createdAt: createdIsoOf(f),
		emblem: f.emblem,
		id: String(f._id),
		joinMode: f.joinMode,
		memberCap: FACTION_MEMBER_CAP,
		memberCount: f.memberCount ?? 0,
		name: f.name,
		playtimeHours: hours(f.playtime ?? 0),
		position,
		score: f.score ?? 0,
		tag: f.tag,
	};
}

export const toTagRef = (f: Pick<FactionLean, "color" | "name" | "tag">) =>
	({ color: f.color, name: f.name, tag: f.tag }) satisfies FactionTagRef;

export function toPendingDto(
	p: PendingLean,
	player: FactionPlayer
): FactionPendingDto {
	return {
		createdAt: createdIsoOf(p),
		expiresAt: isoOrNull(p.expiresAt) ?? EXPIRED,
		id: String(p._id),
		kind: p.kind,
		player,
	};
}

/** Summary projection (everything the list and the chips need). */
export const SUMMARY_FIELDS =
	"name nameKey tag color emblem joinMode memberCount score playtime statsAt ownerId createdAt";
