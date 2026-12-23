// The blog and the patch notes. Legacy tables: blog, blog_view, patch,
// patch_view. Conventions as in ./social.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* BlogPost — legacy `blog`.                                                   */
/* -------------------------------------------------------------------------- */
const blogPostSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid
		banner: { default: "", type: String }, // banner (image URL)
		content: { default: "", type: String }, // content (markdown)
		createdAt: { default: Date.now, type: Date },
		/** Feed post (kind "blog") that carries the likes — legacy post type 9 with message = blog id. */
		feedPostId: { ref: "Post", type: ObjectId },
		patchId: { ref: "Patch", type: ObjectId }, // patch_id (0 = none)
		pinned: { default: false, type: Boolean }, // pinned (home news)
		/** Publish date; reset when a draft is first published. */
		publishedAt: { default: Date.now, type: Date }, // date
		title: { default: "", type: String }, // title
		updatedAt: { default: Date.now, type: Date },
		viewCount: { default: 0, min: 0, type: Number }, // COUNT(blog_view)
		visible: { default: false, type: Boolean }, // visible
		/** (new) Discord announcement claimed/sent (first publish only). */
		announcedAt: { type: Date },
	},
	{ collection: "blog_posts", versionKey: false }
);
blogPostSchema.plugin(legacyPlugin);
blogPostSchema.index({ visible: 1, publishedAt: -1 });
blogPostSchema.index({ visible: 1, pinned: 1, publishedAt: -1 });
// Staff news manager (drafts and published together, so no `visible` prefix):
// by date, by views, and by title A to Z without regard to case (the query
// passes the same collation; see services/social/staff-news.ts).
blogPostSchema.index({ publishedAt: -1, _id: -1 });
blogPostSchema.index({ viewCount: -1, _id: -1 });
blogPostSchema.index(
	{ title: 1, _id: 1 },
	{ collation: { locale: "en", strength: 2 }, name: "title_ci_1__id_1" }
);

export const BlogPostModel = defineModel("BlogPost", blogPostSchema);
export type BlogPost = InferSchemaType<typeof blogPostSchema>;

/* -------------------------------------------------------------------------- */
/* BlogView — legacy `blog_view` (one row per viewer).                         */
/* -------------------------------------------------------------------------- */
const blogViewSchema = new Schema(
	{
		blogId: { ref: "BlogPost", required: true, type: ObjectId }, // blog_id
		createdAt: { default: Date.now, type: Date }, // date
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "blog_views", versionKey: false }
);
blogViewSchema.index({ blogId: 1, userId: 1 }, { unique: true });

export const BlogViewModel = defineModel("BlogView", blogViewSchema);
export type BlogView = InferSchemaType<typeof blogViewSchema>;

/* -------------------------------------------------------------------------- */
/* Patch — legacy `patch` (patch notes).                                       */
/* -------------------------------------------------------------------------- */
const patchSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", type: ObjectId }, // steamid
		authorSteamId: { type: String }, // steamid
		banner: { default: "", type: String }, // banner
		blogId: { ref: "BlogPost", type: ObjectId }, // blog_id (0 = none)
		content: { default: "", type: String }, // content (markdown; legacy double-escaped → unescaped on import)
		createdAt: { default: Date.now, type: Date },
		/** Feed post (kind "patch") carrying the likes — legacy post type 10. */
		feedPostId: { ref: "Post", type: ObjectId },
		/** Version string used in the URL (/patches/<number>), e.g. "2.5". */
		number: { required: true, trim: true, type: String }, // number
		pinned: { default: false, type: Boolean }, // pinned
		publishedAt: { default: Date.now, type: Date }, // date (reset on first publish)
		title: { default: "", type: String }, // title
		updatedAt: { default: Date.now, type: Date },
		viewCount: { default: 0, min: 0, type: Number }, // COUNT(patch_view)
		visible: { default: false, type: Boolean }, // visible
		/** (new) Discord announcement claimed/sent (first publish only). */
		announcedAt: { type: Date },
	},
	{ collection: "patches", versionKey: false }
);
patchSchema.plugin(legacyPlugin);
patchSchema.index({ number: 1 }, { unique: true });
patchSchema.index({ visible: 1, publishedAt: -1 });
patchSchema.index({ visible: 1, pinned: 1, publishedAt: -1 });
// Staff news manager (see the blog indexes above), plus the version order:
// numbers compared as numbers, so "2.10" sorts above "2.9".
patchSchema.index({ publishedAt: -1, _id: -1 });
patchSchema.index({ viewCount: -1, _id: -1 });
patchSchema.index(
	{ title: 1, _id: 1 },
	{ collation: { locale: "en", strength: 2 }, name: "title_ci_1__id_1" }
);
patchSchema.index(
	{ number: -1, _id: -1 },
	{
		collation: { locale: "en", numericOrdering: true },
		name: "number_numeric_-1__id_-1",
	}
);

export const PatchModel = defineModel("Patch", patchSchema);
export type Patch = InferSchemaType<typeof patchSchema>;

/* -------------------------------------------------------------------------- */
/* PatchView — legacy `patch_view` (unique per (patch, viewer)).               */
/* -------------------------------------------------------------------------- */
const patchViewSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date }, // date
		patchId: { ref: "Patch", required: true, type: ObjectId }, // patch_id
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
	},
	{ collection: "patch_views", versionKey: false }
);
patchViewSchema.index({ patchId: 1, userId: 1 }, { unique: true });

export const PatchViewModel = defineModel("PatchView", patchViewSchema);
export type PatchView = InferSchemaType<typeof patchViewSchema>;
