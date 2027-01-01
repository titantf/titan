// What players share with other sites through Login with Titan (#539): the
// check before a site learns who a player is, and the list players manage in
// Settings, Connections.
import type { LoginGrant } from "@hype/auth/plugins/login-with-titan";
import { DomainError } from "@hype/contracts/errors";
import type {
	ConnectedAppList,
	OauthConsentInfo,
} from "@hype/contracts/oauth-apps";
import {
	mongoose,
	OauthAccessTokenModel,
	type OauthClientDoc,
	OauthClientModel,
	OauthConsentModel,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { log } from "evlog";

import { banLockoutOf } from "../../lib/ban-gate";
import { shownName } from "../core/user-cards";
import { appNotFound } from "./apps";

interface AccountDoc {
	_id: mongoose.Types.ObjectId;
	role?: string | null;
	steamId?: string | null;
}

/** The account exists and no active site ban locks it out. */
export async function accountInGoodStanding(
	userId: string | mongoose.Types.ObjectId
): Promise<boolean> {
	const user = await UserModel.findById(userId)
		.select("role steamId")
		.lean<AccountDoc>();
	return Boolean(
		user && !(await banLockoutOf({ ...user, id: String(user._id) }))
	);
}

/** The app when it is on and its owner may use titan.tf, else null. */
export async function usableApp(
	clientId: string
): Promise<OauthClientDoc | null> {
	const app = await OauthClientModel.findOne({
		clientId,
		disabled: { $ne: true },
	}).lean<OauthClientDoc>();
	return app && (await accountInGoodStanding(app.userId)) ? app : null;
}

/** May this app learn who this player is, right now? */
export async function loginGrantAllowed({
	clientId,
	userId,
}: LoginGrant): Promise<boolean> {
	if (!(clientId && mongoose.isValidObjectId(userId))) {
		return false;
	}
	const [app, consent, playerOk] = await Promise.all([
		usableApp(clientId),
		OauthConsentModel.exists({ clientId, userId }),
		accountInGoodStanding(userId),
	]);
	return Boolean(app && consent && playerOk);
}

interface ConsentDoc {
	clientId: string;
	createdAt?: Date | null;
	scopes?: string[];
}

export async function connectedApps(userId: string): Promise<ConnectedAppList> {
	const consents = await OauthConsentModel.find({ userId })
		.sort({ _id: 1 })
		.lean<ConsentDoc[]>();
	const apps = await OauthClientModel.find({
		clientId: { $in: consents.map((row) => row.clientId) },
	}).lean<OauthClientDoc[]>();
	return {
		apps: apps
			.map((app) => {
				const own = consents.filter((row) => row.clientId === app.clientId);
				const since = own[0]?.createdAt ?? app.createdAt;
				return {
					clientId: app.clientId,
					connectedAt: since.toISOString(),
					name: app.name,
					sharesProfile: own.some((row) => row.scopes?.includes("profile")),
					website: app.uri ?? "",
				};
			})
			.sort((a, b) => b.connectedAt.localeCompare(a.connectedAt)),
	};
}

/** Takes the consent back: the app's tokens for this player go with it. */
export async function disconnectApp(
	userId: string,
	clientId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const { deletedCount } = await OauthConsentModel.deleteMany(
			{ clientId, userId },
			{ session }
		);
		if (deletedCount === 0) {
			throw new DomainError(
				404,
				"APP_NOT_CONNECTED",
				"This app is not connected to your account."
			);
		}
		await OauthAccessTokenModel.deleteMany({ clientId, userId }, { session });
	});
	log.info({ action: "oauth_app.disconnected", clientId, userId });
}

/** What the consent page shows: the app that asks and what it would get. */
export async function consentInfo(
	clientId: string,
	userId: string
): Promise<OauthConsentInfo> {
	const [app, user] = await Promise.all([
		usableApp(clientId),
		UserModel.findById(userId).select("image name steamId").lean<{
			image?: string | null;
			name?: string | null;
			steamId?: string | null;
		}>(),
	]);
	if (!(app && user)) {
		throw appNotFound();
	}
	const owner = await ProfileModel.findOne({ userId: app.userId })
		.select("name steamId")
		.lean<{ name?: string; steamId: string }>();
	return {
		app: {
			clientId: app.clientId,
			name: app.name,
			owner: owner
				? { name: shownName(owner.name) || "Unknown", steamId: owner.steamId }
				: null,
			website: app.uri ?? "",
		},
		player: {
			avatar: user.image ?? null,
			name: shownName(user.name),
			steamId: user.steamId ?? null,
		},
	};
}
