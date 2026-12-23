// @hype/tf-stage: TF2 class models wearing real TF2 items, drawn with
// three.js. Importing this module does not load three.js: the stage imports
// it on demand (kit.ts), so it stays out of a page's main bundle.
// biome-ignore-all lint/performance/noBarrelFile: the package's one public entry (package.json "exports"), so pages import the stage's API from "@hype/tf-stage" and never its internal files

// The class list and the item pick are the Steam reader's, one shape for both.
export {
	type ItemPick,
	TF_CLASSES,
	type TfClass,
} from "@hype/tf-equipped";
export {
	catalogFiles,
	classFiles,
	indexFiles,
	mapFiles,
	SKIN_TEAMS,
	skinFiles,
} from "./asset-list";
export {
	AssetError,
	assetBase,
	catalogUrl,
	classModelUrl,
	clipIndexUrl,
	clipsUrl,
	DEFAULT_ASSET_BASE,
	fetchDataFile,
	iconUrl,
	isFullUrl,
	itemModelUrl,
	skinIndexUrl,
	skinTextureUrl,
	stanceUrl,
} from "./assets";
export { coverFit } from "./backdrop";
export {
	CAMERA_PRESETS,
	type CameraPreset,
	clampLens,
	lensZoom,
	presetShot,
	type Shot,
	shotAt,
	type Vec3,
	withLens,
	zoomed,
} from "./camera";
export {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	entryFor,
	fetchCatalog,
	type Outfit,
	outfitFor,
	toItems,
} from "./catalog";
export {
	CLASS_HEIGHTS,
	CLASS_YAW,
	HELD_ORDER,
	type HeldSlot,
	isTfClass,
	STAGE_YAW,
} from "./classes";
export {
	CLIP_CATEGORIES,
	type ClipCategory,
	type ClipInfo,
	holdsWeapon,
} from "./clips";
export type { StageItem } from "./dress";
export { type VideoMethod, videoMethods } from "./export";
export { dropFlyaways } from "./flyaways";
export { FRAME_SAFE, keepInFrame } from "./framing";
export { VIEW_IDS, type ViewId } from "./free-view";
export { GAZE_PITCH, GAZE_YAW } from "./gaze";
export { hasWebGL, loadStageKit, type StageKit } from "./kit";
export {
	isLightId,
	LIGHT_IDS,
	LIGHTS,
	type LightId,
	type LightPreset,
	type MapLight,
} from "./lighting";
export { isLookId, LOOK_IDS, LOOKS, type LookId } from "./look";
export { createMapSet, type MapSet } from "./map-set";
export {
	fetchMaps,
	findSpot,
	MAPS_INDEX_VERSION,
	type MapInfo,
	type MapSpot,
	type MapsIndex,
	mapFileUrl,
	mapInfoSchema,
	mapSpotSchema,
	mapsIndexSchema,
	mapsIndexUrl,
	mapUrl,
} from "./maps";
export type { MercPose } from "./merc-build";
export {
	createMercStage,
	type MercSpec,
	type MercStage,
	type MercStageOptions,
} from "./merc-stage";
export { type OwnOutfit, ownOutfitOf } from "./outfit-of";
export {
	createPlayStage,
	type MercReach,
	type PlayMerc,
	type PlayMercSpec,
	type PlayPlace,
	type PlayStage,
} from "./play-stage";
export {
	addMerc,
	frontMarks,
	MARK_SPACING,
	type NewMerc,
	nextMercId,
	normalizeFacing,
	placeMerc,
	removeMerc,
	setCameraPath,
	setMap,
	setMercClass,
	setMercClip,
	setMercGaze,
	setMercHeld,
	setMercLoadout,
	setMercPose,
	setMercTeam,
	setShot,
	zoomShot,
} from "./scene-edit";
export {
	createSceneEditor,
	EDIT_TOOLS,
	type EditTool,
	type SceneEditor,
	type SceneEditorEvents,
	type SceneEditorOptions,
	TURN_STEP,
} from "./scene-editor";
export {
	backgroundSchema,
	cameraKeySchema,
	gazeSchema,
	hexColorSchema,
	isSameOriginPath,
	type LoadoutItem,
	loadoutItemSchema,
	MAX_SCENE_MERCS,
	MAX_SCENE_SECONDS,
	MAX_ZOOM,
	MIN_ZOOM,
	parseScene,
	SCENE_SCHEMA_VERSION,
	type SceneBackground,
	type SceneCameraKey,
	type SceneDoc,
	type SceneGaze,
	type SceneInput,
	type SceneMap,
	type SceneMerc,
	type SceneProp,
	STAGE_EXTENT,
	sceneMapSchema,
	sceneMercSchema,
	scenePropSchema,
	sceneSchema,
} from "./scene-schema";
export {
	type CameraMove,
	createSfmStage,
	type MercPlace,
	type SceneClipOptions,
	type SceneLoad,
	type SfmStage,
	type SfmStageOptions,
} from "./sfm-stage";
export {
	isTeamId,
	paintForTeam,
	TEAM_COLORS,
	TEAM_IDS,
	type TeamId,
} from "./team";
export { startTicking } from "./ticker";
export {
	AVATAR_IN_BOX,
	createUnusual,
	UNUSUAL_BOX,
	type UnusualEffect,
} from "./unusual-effects";
export {
	UNUSUAL_BY_TF_ID,
	UNUSUAL_EFFECT_IDS,
	type UnusualEffectId,
	unusualId,
} from "./unusual-ids";
