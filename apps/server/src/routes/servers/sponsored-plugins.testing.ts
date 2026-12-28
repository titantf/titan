// What the suites of sponsors' plugins share (./sponsored-plugins.test,
// ./admin/sponsored-plugins.test; titantf/titan#672): an upload as the page
// sends it, and the lists of both sides. The people and the sponsored server
// come from ./sponsored-maps.testing. Import that one first.
import {
	SPONSORED_PLUGIN_REVIEW_PATH,
	SPONSORED_PLUGIN_UPLOAD_PATH,
	type SponsoredPlugin,
	type SponsoredPluginList,
	type SponsoredPluginReview,
	type SponsoredPluginReviewList,
} from "@hype/contracts/sponsored-plugin-uploads";

import { fakeSmx } from "../../services/servers/plugin-uploads/smx-fixture.testing";
import { send } from "./admin/maps-commands.testing";
import { FRIEND_STEAM, mod, owner } from "./sponsored-maps.testing";

type App = typeof owner;
type Files = Record<string, Uint8Array | string>;

const API = "/api/servers";
const UPLOAD = SPONSORED_PLUGIN_UPLOAD_PATH.slice(API.length);
export const PLUGIN_REVIEWS = SPONSORED_PLUGIN_REVIEW_PATH.slice(API.length);
export const SOURCE = "public void OnPluginStart() {}\n";

/** A plugin with its source, as a sponsor sends it. */
export const plugin = (file = "rocket", version = "1.0"): Files => ({
	[`plugins/${file}.smx`]: fakeSmx({ author: "Ana", name: file, version }),
	[`scripting/${file}.sp`]: SOURCE,
});

export function upload(serverId: string, files: Files, app: App = owner) {
	const form = new FormData();
	for (const [name, content] of Object.entries(files)) {
		const bytes =
			typeof content === "string" ? content : new Uint8Array(content);
		form.append("files", new File([bytes], name.split("/").at(-1) ?? name));
	}
	form.set("paths", JSON.stringify(Object.keys(files)));
	return app.request(`${UPLOAD}?serverId=${serverId}`, {
		body: form,
		headers: { "idempotency-key": crypto.randomUUID() },
		method: "POST",
	});
}

/** An upload that waits for staff. */
export async function uploaded(
	serverId: string,
	files: Files = plugin(),
	app: App = owner
): Promise<SponsoredPlugin> {
	const res = await upload(serverId, files, app);
	if (res.status !== 201) {
		throw new Error(`not uploaded: ${res.status} ${await res.text()}`);
	}
	return (await res.json()) as SponsoredPlugin;
}

export const withdrawPlugin = (
	serverId: string,
	uploadId: string,
	app: App = owner
) => send(app, "DELETE", `/sponsored/${serverId}/plugins/${uploadId}`);

export const removePlugin = (
	serverId: string,
	uploadId: string,
	app: App = owner
) => send(app, "POST", `/sponsored/${serverId}/plugins/${uploadId}/remove`);

export async function pluginsOf(
	serverId: string,
	app: App = owner
): Promise<SponsoredPlugin[]> {
	const res = await send(app, "GET", `/sponsored/${serverId}/plugins`);
	if (res.status !== 200) {
		throw new Error(`no list: ${res.status}`);
	}
	return ((await res.json()) as SponsoredPluginList).items;
}

export async function pluginReviews(
	app = mod
): Promise<SponsoredPluginReview[]> {
	const res = await send(app, "GET", PLUGIN_REVIEWS);
	return ((await res.json()) as SponsoredPluginReviewList).items;
}

export const addCoAdmin = (serverId: string) =>
	send(owner, "PUT", `/sponsored/${serverId}/co-admins`, {
		steamIds: [FRIEND_STEAM],
	});
