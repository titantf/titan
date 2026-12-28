// Site alerts (legacy `alert` table; alert.php / external/admin/alert.php):
// id 1 = global priority alert shown on every page, id 2 = home page alert.
// Also the cross-promotion switches (new, `SitePromo`), served with them.
import type { SitePromo, SitePromos } from "@hype/contracts/admin";
import {
	type mongoose,
	SITE_ALERT_KEYS,
	SITE_PROMO_KEYS,
	type SiteAlertColor,
	type SiteAlertKey,
	SiteAlertModel,
	type SiteAlertVideoType,
	type SitePromoKey,
	SitePromoModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { renderMarkdown } from "../../lib/sanitize";
import { AdminError } from "./errors";

export interface SiteAlertInput {
	background: string;
	color: SiteAlertColor;
	icon: string;
	message: string;
	title: string;
	videoLink: string;
	videoType: SiteAlertVideoType;
}

export interface SiteAlertView extends SiteAlertInput {
	/** Alert is shown only when title AND message are non-empty (legacy rule). */
	active: boolean;
	key: SiteAlertKey;
	/** Sanitized HTML of `message`. */
	messageHtml: string;
	/** Changes on every save; clients key their "dismissed" flag on it. */
	version: string;
}

const EMPTY: SiteAlertInput = {
	background: "",
	color: "primary",
	icon: "",
	message: "",
	title: "",
	videoLink: "",
	videoType: "none",
};

interface AlertDoc extends Partial<SiteAlertInput> {
	key: SiteAlertKey;
	version?: Date | null;
}

function toView(key: SiteAlertKey, doc: AlertDoc | null): SiteAlertView {
	const data: SiteAlertInput = {
		background: doc?.background ?? EMPTY.background,
		color: doc?.color ?? EMPTY.color,
		icon: doc?.icon ?? EMPTY.icon,
		message: doc?.message ?? EMPTY.message,
		title: doc?.title ?? EMPTY.title,
		videoLink: doc?.videoLink ?? EMPTY.videoLink,
		videoType: doc?.videoType ?? EMPTY.videoType,
	};
	return {
		...data,
		active: data.title.trim() !== "" && data.message.trim() !== "",
		key,
		messageHtml: data.message ? renderMarkdown(data.message) : "",
		version: (doc?.version ?? new Date(0)).toISOString(),
	};
}

type AlertViews = Record<SiteAlertKey, SiteAlertView> & {
	promos: SitePromos;
};

interface PromoDoc {
	_id: SitePromoKey;
	enabled?: boolean;
	updatedAt?: Date | null;
}

function toPromo(key: SitePromoKey, doc: PromoDoc | null): SitePromo {
	return {
		enabled: doc?.enabled === true,
		key,
		updatedAt: doc?.updatedAt ? doc.updatedAt.toISOString() : null,
	};
}

/** The public alerts are read by every page load of the web shell. */
export const ALERTS_CACHE_MS = 10_000;
let alertsCache: { at: number; value: Promise<AlertViews> } | null = null;

async function loadAlerts(): Promise<AlertViews> {
	const [docs, promoDocs] = await Promise.all([
		SiteAlertModel.find({
			key: { $in: [...SITE_ALERT_KEYS] },
		}).lean<AlertDoc[]>(),
		SitePromoModel.find({ _id: { $in: [...SITE_PROMO_KEYS] } }).lean<
			PromoDoc[]
		>(),
	]);
	const byKey = new Map(docs.map((d) => [d.key, d]));
	const promoByKey = new Map(promoDocs.map((d) => [d._id, d]));
	const alerts = Object.fromEntries(
		SITE_ALERT_KEYS.map((k) => [k, toView(k, byKey.get(k) ?? null)])
	) as Record<SiteAlertKey, SiteAlertView>;
	const promos = Object.fromEntries(
		SITE_PROMO_KEYS.map((k) => [k, toPromo(k, promoByKey.get(k) ?? null)])
	) as SitePromos;
	return { ...alerts, promos };
}

/**
 * Both site alerts and the promotions, cached in-process for
 * `ALERTS_CACHE_MS` (cleared by `updateAlert` / `setPromo`; other instances
 * catch up within the TTL).
 */
export function getAlerts(now = Date.now()): Promise<AlertViews> {
	if (alertsCache && now - alertsCache.at < ALERTS_CACHE_MS) {
		return alertsCache.value;
	}
	const value = loadAlerts();
	alertsCache = { at: now, value };
	value.catch(() => {
		alertsCache = null;
	});
	return value;
}

export function clearAlertsCache(): void {
	alertsCache = null;
}

const YOUTUBE_ID = /^[\w-]{6,20}$/;
const TWITCH_LOGIN = /^\w{3,25}$/;

/** Validate cross-field rules and normalise the input. */
export function normaliseAlert(
	key: SiteAlertKey,
	input: SiteAlertInput
): SiteAlertInput {
	if (key === "home" && input.color === "gradient") {
		throw new AdminError(
			400,
			"INVALID_COLOR",
			"The animated gradient is only available for the global alert"
		);
	}
	const videoLink = input.videoType === "none" ? "" : input.videoLink.trim();
	if (input.videoType === "youtube" && !YOUTUBE_ID.test(videoLink)) {
		throw new AdminError(400, "INVALID_VIDEO", "Invalid YouTube video id");
	}
	if (input.videoType === "twitch" && !TWITCH_LOGIN.test(videoLink)) {
		throw new AdminError(400, "INVALID_VIDEO", "Invalid Twitch username");
	}
	return {
		...input,
		// Legacy stored literal "\n" sequences and stripped "\r".
		message: input.message.replaceAll("\\n", "\n").replaceAll("\r", ""),
		title: input.title.trim(),
		videoLink,
	};
}

/** The stored alert is still the one with version `seen` (never saved: epoch). */
function versionFilter(seen: Date | null) {
	if (!seen) {
		return {};
	}
	return { version: seen.getTime() === 0 ? { $in: [null, seen] } : seen };
}

/**
 * Save an alert (bumps `version` so users who dismissed it see it again).
 * With `loadedVersion`, the version the form was opened with, it saves only
 * when nobody saved since; else 409 ALERT_CHANGED with the alert as it is now.
 */
export async function updateAlert(
	key: SiteAlertKey,
	input: SiteAlertInput,
	updatedBy: string | mongoose.Types.ObjectId,
	loadedVersion?: string
): Promise<SiteAlertView> {
	const data = normaliseAlert(key, input);
	const seen = loadedVersion ? new Date(loadedVersion) : null;
	// Always later than the one it replaces, also within one millisecond.
	const version = new Date(Math.max(Date.now(), (seen?.getTime() ?? 0) + 1));
	const doc = await SiteAlertModel.findOneAndUpdate(
		{ key, ...versionFilter(seen) },
		{ $set: { ...data, updatedBy, version } },
		{ returnDocument: "after", upsert: !seen || seen.getTime() === 0 }
	)
		.lean<AlertDoc>()
		.catch((error: unknown) => {
			// The upsert found no alert of that version, but there is one.
			if (seen && isDuplicateKeyError(error)) {
				return null;
			}
			throw error;
		});
	clearAlertsCache();
	if (!doc) {
		const now = await SiteAlertModel.findOne({ key }).lean<AlertDoc>();
		throw new AdminError(
			409,
			"ALERT_CHANGED",
			"This alert was saved again after you opened it. Your text was not saved.",
			{ details: { alert: toView(key, now) } }
		);
	}
	return toView(key, doc);
}

/**
 * Turn a promotion on or off (explicit target state). Returns the saved
 * switch and the previous state, for the staff audit entry.
 */
export async function setPromo(
	key: SitePromoKey,
	enabled: boolean,
	updatedBy: string | mongoose.Types.ObjectId
): Promise<{ previous: boolean; promo: SitePromo }> {
	const before = await SitePromoModel.findOneAndUpdate(
		{ _id: key },
		{ $set: { enabled, updatedBy } },
		{ returnDocument: "before", upsert: true }
	).lean<PromoDoc>();
	const doc = await SitePromoModel.findById(key).lean<PromoDoc>();
	clearAlertsCache();
	return { previous: before?.enabled === true, promo: toPromo(key, doc) };
}
