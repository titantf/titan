// titan-cosmetics: the statue skins, Golden (titantf/titan#1346) and Ice
// (#1487): a gold or ice body, hats and weapons the whole time, a gold or ice
// statue on death.
//
// Alive: the class's statue model (the stock class model pointed at our gold
// and ice statue materials; made by scripts/game/golden-models.py, on disk from
// game/server/setup-golden.sh, in the downloads table when somebody had it
// on lately, skin_offered.sp) is a wearable merged onto the hidden class model, the
// way the robot skins show (skin_apply.sp), and it hides the body parts a hat
// hides. Without a wearable it is the player's custom model; a class whose
// statue model is not on the server gets a tint on the body. Hats and other
// cosmetics: skin_covers.sp. Weapons (#1549), with a switch of their own:
// skin_weapons.sp. Off while disguised or cloaked.
//
// Gold and ice are one model, models/titan/statue/, so a player downloads each
// body once (#1659): skin 8 is ice, every other one gold. A game takes the skin
// of a wearable from its item: SKIN_WEARABLE_ITEM has none, which is 0 on RED and
// 1 on BLU, both gold; STATUE_ICE_ITEM has skin 8 for both teams.
//
// Death: covers off, the statue model becomes the custom model, which the
// ragdoll is made from, and the ragdoll is swapped for the gold or ice statue
// (include/titan/common/ragdoll.inc), which covers the hats too. The next
// spawn takes it off and puts the skin on again. Ice keeps the class's own model
// there: a ragdoll has its team's skin, gold on ours, and the game's ice covers any model.
//
// Silver (#1677): the same with models/titan/silver/. TF2 has no silver statue,
// so the body falls as a normal ragdoll in the silver model; its hats have their
// own colours again. Hats and weapons: a war paint of TF2 (skin_paint.sp).
//
// Log: what a living statue player really wears, read back from the player 1
// and 10 seconds after it goes on, once per class and map; an error when that
// is not the statue model. The console commands that try it on bots: skin_statue_check.sp.

#include <titan/gold-body>

/**
 * "Israphel's Eleemosynary Expression", a medal for every class: the ice body is a wearable of this item for
 * its skin, 8 on both teams. Its own model never shows. Not one of the medals we give (medal_data.sp).
 */
#define STATUE_ICE_ITEM 9722
/** The same as ICE_SKIN in scripts/game/golden-models.py. */
#define STATUE_ICE_SKIN 8

static const char s_sDir[][] = { "models/titan/statue/", "models/titan/statue/", "models/titan/silver/" };
static const char s_sVmt[][] = {
	"materials/models/titan/gold2/gold2.vmt", "materials/models/titan/ice2/ice2.vmt", "materials/models/titan/silver/silver.vmt",
};
/** The class's statue model is on this server and precached (this map). */
static bool s_bReady[sizeof(s_sDir)][10];
/** Classes whose living statue body is logged already, one bit per class and kind (this map). */
static int s_iLogged[MAXPLAYERS + 1];
/** The player's own model has the ice skin forced by us, and what was forced before that. */
static bool s_bForced[MAXPLAYERS + 1];
static int s_iForcedBefore[MAXPLAYERS + 1][2];

void SkinStatue_Init()
{
	RegServerCmd("sm_golden_check", Command_SkinStatueCheck, "Put the Golden skin on the living bots for 3 seconds and log what they wear (#1346)");
	RegServerCmd("sm_ice_check", Command_SkinStatueCheck, "Put the Ice skin on the living bots for 3 seconds and log what they wear (#1487)");
	RegServerCmd("sm_silver_check", Command_SkinStatueCheck, "Put the Silver skin on the living bots for 3 seconds and log what they wear (#1677)");
}

void SkinStatue_Reset(int client)
{
	s_iLogged[client] = 0;
	SkinStatueCheck_Reset(client);
	s_bForced[client] = false;
	SkinCopy_Reset(client);
	SkinWeapons_Reset(client);
}

/** The statue skin that is on: STATUE_ICE, STATUE_SILVER, else STATUE_GOLD (ask SkinApply_LeavesStatue first). */
int SkinStatue_Kind(int client)
{
	return g_eSkinMode[client] == SkinMode_Ice ? STATUE_ICE : g_eSkinMode[client] == SkinMode_Silver ? STATUE_SILVER : STATUE_GOLD;
}

/** Map start: statue models whose files are all on the server are precached, and offered when they were worn lately. */
void SkinStatue_OnMapStart()
{
	SkinTaunt_OnMapStart();
	SkinOffered_OnMapStart();
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iLogged[client] = 0;
	}
	bool offered[sizeof(s_sDir)];
	for (int kind = 0; kind < sizeof(s_sDir); kind++)
	{
		offered[kind] = SkinStatue_Precache(kind);
	}
	// Gold and ice are one model: who gets it for one may see the other.
	offered[STATUE_GOLD] = offered[STATUE_GOLD] || offered[STATUE_ICE];
	offered[STATUE_ICE] = offered[STATUE_GOLD];
	for (int kind = 0; kind < sizeof(s_sDir); kind++)
	{
		if (offered[kind] && FileExists(s_sVmt[kind], true))
		{
			AddFileToDownloadsTable(s_sVmt[kind]);
		}
	}
}

/** True when this map offers a model of the kind. */
static bool SkinStatue_Precache(int kind)
{
	static const char parts[][] = { ".mdl", ".vvd", ".dx90.vtx", ".phy" };
	char path[PLATFORM_MAX_PATH];
	int ready = 0;
	bool offered = false;
	bool material = FileExists(s_sVmt[kind], true);
	for (int c = 1; c < sizeof(g_sClassFile); c++)
	{
		s_bReady[kind][c] = material;
		for (int i = 0; i < sizeof(parts) && s_bReady[kind][c]; i++)
		{
			FormatEx(path, sizeof(path), "%s%s%s", s_sDir[kind], g_sClassFile[c], parts[i]);
			s_bReady[kind][c] = FileExists(path, true);
		}
		if (!s_bReady[kind][c])
		{
			continue;
		}
		FormatEx(path, sizeof(path), "%s%s.mdl", s_sDir[kind], g_sClassFile[c]);
		offered = SkinOffered_Model(path, g_sStatueSkin[kind], c) || offered;
		s_bReady[kind][c] = PrecacheModel(path, true) > 0;
		ready += s_bReady[kind][c] ? 1 : 0;
	}
	LogMessage("%s skin: %d of 9 statue models ready.", g_sStatueSkin[kind], ready);
	return offered;
}

/** The statue model of the player's class into `model`; false when that class has none on this server. */
static bool SkinStatue_Model(int client, int kind, char[] model, int maxlen)
{
	return SkinStatue_ModelOf(view_as<int>(TF2_GetPlayerClass(client)), kind, model, maxlen);
}

/** The same for a class, 1 to 9: a disguise is of another one than the Spy is (disguise_skin.sp). */
bool SkinStatue_ModelOf(int cls, int kind, char[] model, int maxlen)
{
	if (cls <= 0 || cls >= sizeof(g_sClassFile) || !s_bReady[kind][cls])
	{
		return false;
	}
	FormatEx(model, maxlen, "%s%s.mdl", s_sDir[kind], g_sClassFile[cls]);
	return true;
}

static bool SkinStatue_IsModel(const char[] model)
{
	for (int kind = 0; kind < sizeof(s_sDir); kind++)
	{
		if (StrContains(model, s_sDir[kind], false) == 0)
		{
			return true;
		}
	}
	return false;
}

/** One of our statue models is the player's custom model now. */
bool SkinStatue_WearsModel(int client)
{
	char current[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", current, sizeof(current));
	return SkinStatue_IsModel(current);
}

static void SkinStatue_SetModel(int client, const char[] model)
{
	SetVariantString(model);
	AcceptEntityInput(client, "SetCustomModel");
	SetEntProp(client, Prop_Send, "m_bUseClassAnimations", model[0] != '\0' ? 1 : 0);
}

/** The player's own model in the ice skin, for the ice body without a wearable; or as it was before that. */
static void SkinStatue_ForceIce(int client, bool on)
{
	if (on == s_bForced[client])
	{
		return;
	}
	s_bForced[client] = on;
	if (on)
	{
		s_iForcedBefore[client][0] = GetEntProp(client, Prop_Send, "m_bForcedSkin");
		s_iForcedBefore[client][1] = GetEntProp(client, Prop_Send, "m_nForcedSkin");
	}
	SetEntProp(client, Prop_Send, "m_bForcedSkin", on ? 1 : s_iForcedBefore[client][0]);
	SetEntProp(client, Prop_Send, "m_nForcedSkin", on ? STATUE_ICE_SKIN : s_iForcedBefore[client][1]);
}

/** Puts the statue `model` on the player's bones, in the skin of `kind`; -1 when it cannot. */
int SkinStatue_GiveBody(int client, int kind, const char[] model)
{
	return SkinApply_GiveWearable(client, PrecacheModel(model, true), kind == STATUE_ICE ? STATUE_ICE_ITEM : SKIN_WEARABLE_ITEM, kind == STATUE_ICE);
}

/** The statue body hides the same parts as the class model under it (a helmet below a hat). */
void SkinStatue_CopyBody(int client)
{
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	if (wearable > MaxClients && IsValidEntity(wearable))
	{
		SetEntProp(wearable, Prop_Send, "m_nBody", GetEntProp(client, Prop_Data, "m_nBody"));
	}
}

void SkinStatue_Put(int client, int kind)
{
	int r = g_iStatueTint[kind][0], g = g_iStatueTint[kind][1], b = g_iStatueTint[kind][2];
	g_eSkinMode[client] = kind == STATUE_ICE ? SkinMode_Ice : kind == STATUE_SILVER ? SkinMode_Silver : SkinMode_Golden;
	SetEntityRenderMode(client, RENDER_NORMAL);
	SetEntityRenderColor(client, r, g, b, 255);
	SkinWeapons_Put(client, kind);
	SkinCovers_Put(client, kind);
	char model[PLATFORM_MAX_PATH];
	if (SkinStatue_Model(client, kind, model, sizeof(model)))
	{
		// Made after the tint: the statue material is the gold or ice already.
		int wearable = SkinStatue_GiveBody(client, kind, model);
		if (wearable != -1)
		{
			g_iSkinWearable[client] = EntIndexToEntRef(wearable);
			SkinStatue_Shade(wearable, kind);
			SkinStatue_CopyBody(client);
			SetEntProp(client, Prop_Send, "m_nRenderFX", SKIN_RENDERFX_HIDDEN);
		}
		else
		{
			SkinStatue_SetModel(client, model);
			SkinStatue_ForceIce(client, kind == STATUE_ICE);
			SkinStatue_Shade(client, kind);
		}
	}
	SkinStatue_Watch(client, kind);
	SkinViewers_Check(client);
}

/** The colour of a body in the material of `kind`: white, only gold has a shade (titan/gold-body). */
void SkinStatue_Shade(int entity, int kind)
{
	SetEntityRenderColor(entity, 255, 255, 255, 255);
	Titan_GoldBodyShade(entity, kind == STATUE_GOLD);
}

/** Takes the statue skin off (SkinApply_Remove, which removed the wearable already). */
void SkinStatue_Remove(int client)
{
	if (SkinStatue_WearsModel(client))
	{
		SkinStatue_SetModel(client, "");
	}
	SkinStatue_ForceIce(client, false);
	SkinCovers_Remove(client, SKIN_END_SKIN);
	SkinWeapons_Remove(client);
	SetEntProp(client, Prop_Send, "m_nRenderFX", 0);
	// The body colour the player chose (white when none), as on every resupply.
	Titan_ColorBody(client, g_Cos[client].bodyR, g_Cos[client].bodyG, g_Cos[client].bodyB, 255);
	g_eSkinMode[client] = SkinMode_None;
}

/** Death, or a Dead Ringer's fake one: the engine makes the ragdoll after player_death, so it becomes the statue next frame. */
void SkinStatue_OnDeath(int client, bool feign)
{
	int kind = SkinStatue_Kind(client);
	// The ragdoll wears the player's own hats: they must be there and plain white under the statue material.
	SkinCovers_Remove(client, SKIN_END_DEATH);
	SkinWeapons_Remove(client);
	if (!feign)
	{
		SkinApply_KillWearable(client);
		SetEntProp(client, Prop_Send, "m_nRenderFX", 0);
		char model[PLATFORM_MAX_PATH];
		if (SkinStatue_Model(client, kind, model, sizeof(model)) && !SkinApply_ForeignModel(client))
		{
			if (kind != STATUE_ICE && SkinViewers_MayOwn(model))
			{
				SkinStatue_SetModel(client, model);
			}
			SetEntityRenderColor(client, 255, 255, 255, 255);
		}
	}
	else if (kind == STATUE_SILVER)
	{
		SkinStatue_FeignSilver(client);
	}
	// The kind goes with the user id: a fake death's cloak takes the skin off in between.
	RequestFrame(Frame_SkinStatueRagdoll, GetClientUserId(client) * sizeof(g_sStatueSkin) + kind);
}

/**
 * A Dead Ringer's fake death in silver: there is no silver statue to swap the body for, so the hidden player
 * gets the silver model as their own and the body is made from that. From here on it is a skin with a custom
 * model (skin_apply.sp): that one stays on through the cloak, and comes off when the cloak ends.
 */
static void SkinStatue_FeignSilver(int client)
{
	char model[PLATFORM_MAX_PATH];
	if (!SkinStatue_Model(client, STATUE_SILVER, model, sizeof(model)) || SkinApply_ForeignModel(client) || !SkinViewers_MayOwn(model))
	{
		return;
	}
	SkinApply_KillWearable(client);
	SetEntProp(client, Prop_Send, "m_nRenderFX", SKIN_RENDERFX_HIDDEN);
	SkinStatue_SetModel(client, model);
	Titan_ColorBody(client, g_Cos[client].bodyR, g_Cos[client].bodyG, g_Cos[client].bodyB, 255);
	g_eSkinMode[client] = SkinMode_CustomModel;
}

public void Frame_SkinStatueRagdoll(int data)
{
	int client = GetClientOfUserId(data / sizeof(g_sStatueSkin));
	int kind = data % sizeof(g_sStatueSkin);
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	bool statue = kind == STATUE_SILVER ? SkinStatue_WearsModel(client) : kind == STATUE_ICE ? Titan_IceRagdoll(client) : Titan_GoldRagdoll(client);
	if (IsFakeClient(client))
	{
		LogMessage("%s skin: a bot died as %s, statue ragdoll: %s, hats and weapons normal under it: %s.", g_sStatueSkin[kind],
			g_sClassNames[Skin_ClassIndex(client)], statue ? "yes" : "no", SkinCovers_Clean(client) && SkinWeapons_Clean(client) ? "yes" : "no");
	}
}

/**
 * The model the living player shows, into `model`, read back from the player:
 * the skin wearable's while it hides the class model, else the custom model.
 * True when that is the statue model of the skin that is on, in its gold or its ice.
 */
bool SkinStatue_Shows(int client, char[] model, int maxlen)
{
	model[0] = '\0';
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	bool worn = wearable > MaxClients && IsValidEntity(wearable) && GetEntPropEnt(wearable, Prop_Send, "m_hOwnerEntity") == client;
	bool hidden = GetEntProp(client, Prop_Send, "m_nRenderFX") == SKIN_RENDERFX_HIDDEN;
	if (worn && hidden)
	{
		int table = FindStringTable("modelprecache");
		int index = GetEntProp(wearable, Prop_Send, "m_nModelIndexOverrides", _, 0);
		if (table != INVALID_STRING_TABLE && index > 0 && index < GetStringTableNumStrings(table))
		{
			ReadStringTable(table, index, model, maxlen);
		}
	}
	else if (!hidden)
	{
		GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, maxlen);
	}
	int kind = SkinStatue_Kind(client);
	return StrContains(model, s_sDir[kind], false) == 0 && SkinStatue_ShowsIce(client) == (kind == STATUE_ICE);
}

/** The body takes the ice skin in every game: by the item of its wearable, or forced on the player's own model. */
static bool SkinStatue_ShowsIce(int client)
{
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	if (wearable > MaxClients && IsValidEntity(wearable))
	{
		return GetEntProp(wearable, Prop_Send, "m_iItemDefinitionIndex") == STATUE_ICE_ITEM;
	}
	return GetEntProp(client, Prop_Send, "m_bForcedSkin") != 0 && GetEntProp(client, Prop_Send, "m_nForcedSkin") == STATUE_ICE_SKIN;
}

/** Looks at the living player 1 and 10 seconds from now, once per class, kind and map. */
static void SkinStatue_Watch(int client, int kind)
{
	int bit = SkinStatue_LogBit(Skin_ClassIndex(client), kind);
	if ((s_iLogged[client] & bit) != 0)
	{
		return;
	}
	s_iLogged[client] |= bit;
	int data = GetClientUserId(client) * sizeof(g_sStatueSkin) + kind;
	CreateTimer(1.0, Timer_SkinStatueWatch, data, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(10.0, Timer_SkinStatueWatch, data, TIMER_FLAG_NO_MAPCHANGE);
}

/** The living body of the player is logged again when a statue skin goes on. */
void SkinStatue_LogAgain(int client)
{
	s_iLogged[client] = 0;
}

static int SkinStatue_LogBit(int cls, int kind)
{
	return 1 << (cls + 10 * kind);
}

public Action Timer_SkinStatueWatch(Handle timer, int data)
{
	int client = GetClientOfUserId(data / sizeof(g_sStatueSkin));
	int kind = data % sizeof(g_sStatueSkin);
	if (client == 0 || !IsClientInGame(client))
	{
		return Plugin_Stop;
	}
	int cls = Skin_ClassIndex(client);
	if (!IsPlayerAlive(client) || !SkinApply_LeavesStatue(client) || SkinStatue_Kind(client) != kind)
	{
		// Dead, disguised, cloaked or taken off meanwhile: the next time it goes on is looked at instead.
		s_iLogged[client] &= ~SkinStatue_LogBit(cls, kind);
		return Plugin_Stop;
	}
	char model[PLATFORM_MAX_PATH], map[64], weapon[192];
	bool shows = SkinStatue_Shows(client, model, sizeof(model));
	GetCurrentMap(map, sizeof(map));
	int r, g, b, a, hats;
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	bool worn = wearable > MaxClients && IsValidEntity(wearable);
	GetEntityRenderColor(worn ? wearable : client, r, g, b, a);
	int done = SkinCovers_Count(client, kind, hats);
	bool armed = SkinWeapons_Shows(client, kind, weapon, sizeof(weapon));
	char look[24];
	char skin[24];
	strcopy(skin, sizeof(skin), SkinStatue_ShowsIce(client) ? "in skin 8, ice" : "in the team's skin");
	strcopy(look, sizeof(look), kind == STATUE_SILVER ? "in silver" : kind == STATUE_ICE ? "in ice or tinted" : SkinStock_On() ? "in the gold tint" : "in gold");
	if (shows)
	{
		LogMessage("%s skin: living %s, %s on %s, shows %s %s (%s, colour %d %d %d), %d of %d hats %s (%d with our own model), weapon %s: %s.", g_sStatueSkin[kind],
			IsFakeClient(client) ? "bot" : "player", g_sClassNames[cls], map, model, skin, worn ? "merged on the hidden class model" : "custom model",
			r, g, b, done, hats, look, kind == STATUE_SILVER ? 0 : SkinCovers_CountCast(client),
			armed ? "as chosen" : "NOT as chosen", weapon);
	}
	else
	{
		LogError("%s skin: living %s, %s on %s, does NOT show it: shows \"%s\" %s, skin wearable %s, class model render effect %d, statue model %s.",
			g_sStatueSkin[kind], IsFakeClient(client) ? "bot" : "player", g_sClassNames[cls], map, model, skin, worn ? "on" : "missing",
			GetEntProp(client, Prop_Send, "m_nRenderFX"), s_bReady[kind][cls] ? "ready" : "not on this server");
	}
	return Plugin_Stop;
}

// Here and not in titan-cosmetics.sp, which is at the line limit.
#include "titan-cosmetics/skin_statue_check.sp"
