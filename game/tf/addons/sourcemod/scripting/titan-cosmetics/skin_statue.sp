// titan-cosmetics: the statue skins, Golden (titantf/titan#1346) and Ice
// (#1487): a gold or ice body, hats and weapons the whole time, a gold or ice
// statue on death.
//
// Alive: the class's statue model (the stock class model pointed at a gold
// or ice statue material of ours; models/titan/gold/ and
// models/titan/ice2/, made by scripts/game/golden-models.py, on disk from
// game/server/setup-golden.sh, in the downloads table from
// SkinStatue_OnMapStart) is a wearable merged onto the hidden class model, the
// way the robot skins show (skin_apply.sp), and it hides the body parts a hat
// hides. Without a wearable it is the player's custom model; a class whose
// statue model is not on the server gets a tint on the body. Hats and other
// cosmetics: skin_covers.sp. Weapons (#1549), with a switch of their own:
// skin_weapons.sp. Off while disguised or cloaked.
//
// Death: covers off, the statue model becomes the custom model, which the
// ragdoll is made from, and the ragdoll is swapped for the gold or ice statue
// (include/titan/common/ragdoll.inc), which covers the hats too. The next
// spawn takes it off and puts the skin on again.
//
// Log: what a living statue player really wears, read back from the player 1
// and 10 seconds after it goes on, once per class and map; an error when that
// is not the statue model. `sm_golden_check` and `sm_ice_check` (server
// console) put the skin and a hat on the living bots for 3 seconds, log the
// same, take it off and look that hats and weapons are normal again.

#define SKIN_STATUE_CHECK_SECONDS 3.0
/** Ghastly Gibus, a hat of every class: bots wear none. */
#define SKIN_STATUE_TEST_HAT 116

static const char s_sDir[][] = { "models/titan/gold/", "models/titan/ice2/" };
static const char s_sVmt[][] = { "materials/models/titan/gold/gold.vmt", "materials/models/titan/ice2/ice2.vmt" };
/** TFClassType -> the statue model's file name (<dir><name>.mdl). */
static const char s_sClass[][] = { "", "scout", "sniper", "soldier", "demo", "medic", "heavy", "pyro", "spy", "engineer" };
/** The class's statue model is on this server, precached and in the downloads table (this map). */
static bool s_bReady[2][10];
/** Classes whose living statue body is logged already, one bit per class and kind (this map). */
static int s_iLogged[MAXPLAYERS + 1];
static int s_iTestHat[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

void SkinStatue_Init()
{
	RegServerCmd("sm_golden_check", Command_SkinStatueCheck, "Put the Golden skin on the living bots for 3 seconds and log what they wear (#1346)");
	RegServerCmd("sm_ice_check", Command_SkinStatueCheck, "Put the Ice skin on the living bots for 3 seconds and log what they wear (#1487)");
}

void SkinStatue_Reset(int client)
{
	s_iLogged[client] = 0;
	s_iTestHat[client] = INVALID_ENT_REFERENCE;
	SkinCopy_Reset(client);
	SkinWeapons_Reset(client);
}

/** The statue skin that is on: STATUE_ICE, else STATUE_GOLD (ask SkinApply_LeavesStatue first). */
int SkinStatue_Kind(int client)
{
	return g_eSkinMode[client] == SkinMode_Ice ? STATUE_ICE : STATUE_GOLD;
}

/** Map start: statue models whose files are all on the server go into the downloads table and are precached. */
void SkinStatue_OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iLogged[client] = 0;
	}
	for (int kind = 0; kind < sizeof(s_sDir); kind++)
	{
		SkinStatue_Precache(kind);
	}
}

static void SkinStatue_Precache(int kind)
{
	static const char parts[][] = { ".mdl", ".vvd", ".dx90.vtx", ".phy" };
	char path[PLATFORM_MAX_PATH];
	int ready = 0;
	bool material = FileExists(s_sVmt[kind], true);
	for (int c = 1; c < sizeof(s_sClass); c++)
	{
		s_bReady[kind][c] = material;
		for (int i = 0; i < sizeof(parts) && s_bReady[kind][c]; i++)
		{
			FormatEx(path, sizeof(path), "%s%s%s", s_sDir[kind], s_sClass[c], parts[i]);
			s_bReady[kind][c] = FileExists(path, true);
		}
		if (!s_bReady[kind][c])
		{
			continue;
		}
		for (int i = 0; i < sizeof(parts); i++)
		{
			FormatEx(path, sizeof(path), "%s%s%s", s_sDir[kind], s_sClass[c], parts[i]);
			AddFileToDownloadsTable(path);
		}
		FormatEx(path, sizeof(path), "%s%s.mdl", s_sDir[kind], s_sClass[c]);
		s_bReady[kind][c] = PrecacheModel(path, true) > 0;
		ready += s_bReady[kind][c] ? 1 : 0;
	}
	if (ready > 0)
	{
		AddFileToDownloadsTable(s_sVmt[kind]);
	}
	LogMessage("%s skin: %d of 9 statue models ready.", g_sStatueSkin[kind], ready);
}

/** The statue model of the player's class into `model`; false when that class has none on this server. */
static bool SkinStatue_Model(int client, int kind, char[] model, int maxlen)
{
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	if (cls <= 0 || cls >= sizeof(s_sClass) || !s_bReady[kind][cls])
	{
		return false;
	}
	FormatEx(model, maxlen, "%s%s.mdl", s_sDir[kind], s_sClass[cls]);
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
	g_eSkinMode[client] = kind == STATUE_ICE ? SkinMode_Ice : SkinMode_Golden;
	SetEntityRenderMode(client, RENDER_NORMAL);
	SetEntityRenderColor(client, r, g, b, 255);
	SkinWeapons_Put(client, kind);
	SkinCovers_Put(client, kind);
	char model[PLATFORM_MAX_PATH];
	if (SkinStatue_Model(client, kind, model, sizeof(model)))
	{
		// Made after the tint, so it stays white: the statue material is the gold or ice already.
		int wearable = SkinApply_GiveWearable(client, PrecacheModel(model, true));
		if (wearable != -1)
		{
			g_iSkinWearable[client] = EntIndexToEntRef(wearable);
			SkinStatue_CopyBody(client);
			SetEntProp(client, Prop_Send, "m_nRenderFX", SKIN_RENDERFX_HIDDEN);
		}
		else
		{
			SkinStatue_SetModel(client, model);
			SetEntityRenderColor(client, 255, 255, 255, 255);
		}
	}
	SkinStatue_Watch(client, kind);
}

/** Takes the statue skin off (SkinApply_Remove, which removed the wearable already). */
void SkinStatue_Remove(int client)
{
	if (SkinStatue_WearsModel(client))
	{
		SkinStatue_SetModel(client, "");
	}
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
			SkinStatue_SetModel(client, model);
			SetEntityRenderColor(client, 255, 255, 255, 255);
		}
	}
	// The kind goes with the user id: a fake death's cloak takes the skin off in between.
	RequestFrame(Frame_SkinStatueRagdoll, GetClientUserId(client) * sizeof(g_sStatueSkin) + kind);
}

public void Frame_SkinStatueRagdoll(int data)
{
	int client = GetClientOfUserId(data / sizeof(g_sStatueSkin));
	int kind = data % sizeof(g_sStatueSkin);
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	bool statue = kind == STATUE_ICE ? Titan_IceRagdoll(client) : Titan_GoldRagdoll(client);
	if (IsFakeClient(client))
	{
		LogMessage("%s skin: a bot died as %s, statue ragdoll: %s, hats and weapons normal under it: %s.", g_sStatueSkin[kind],
			g_sClassNames[Skin_ClassIndex(client)], statue ? "yes" : "no", SkinCovers_Clean(client) && SkinWeapons_Clean(client) ? "yes" : "no");
	}
}

/**
 * The model the living player shows, into `model`, read back from the player:
 * the skin wearable's while it hides the class model, else the custom model.
 * True when that is the statue model of the skin that is on.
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
	return StrContains(model, s_sDir[SkinStatue_Kind(client)], false) == 0;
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
	char model[PLATFORM_MAX_PATH], map[64], weapon[128];
	bool shows = SkinStatue_Shows(client, model, sizeof(model));
	GetCurrentMap(map, sizeof(map));
	int r, g, b, a, hats;
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	bool worn = wearable > MaxClients && IsValidEntity(wearable);
	GetEntityRenderColor(worn ? wearable : client, r, g, b, a);
	int done = SkinCovers_Count(client, kind, hats);
	bool armed = SkinWeapons_Shows(client, kind, weapon, sizeof(weapon));
	if (shows)
	{
		LogMessage("%s skin: living %s, %s on %s, shows %s (%s, colour %d %d %d), %d of %d hats %s, weapon %s: %s.", g_sStatueSkin[kind],
			IsFakeClient(client) ? "bot" : "player", g_sClassNames[cls], map, model, worn ? "merged on the hidden class model" : "custom model",
			r, g, b, done, hats, kind == STATUE_GOLD ? "in gold metal" : "tinted",
			armed ? "as chosen" : "NOT as chosen", weapon);
	}
	else
	{
		LogError("%s skin: living %s, %s on %s, does NOT show it: shows \"%s\", skin wearable %s, class model render effect %d, statue model %s.",
			g_sStatueSkin[kind], IsFakeClient(client) ? "bot" : "player", g_sClassNames[cls], map, model, worn ? "on" : "missing",
			GetEntProp(client, Prop_Send, "m_nRenderFX"), s_bReady[kind][cls] ? "ready" : "not on this server");
	}
	return Plugin_Stop;
}

/** Bots wear no cosmetics: gives one a hat for a check. */
void SkinStatue_TestHat(int client)
{
	int hats = 0;
	SkinCovers_Count(client, STATUE_GOLD, hats);
	if (hats == 0)
	{
		int hat = SkinApply_GiveItem(client, SKIN_STATUE_TEST_HAT);
		s_iTestHat[client] = hat != -1 ? EntIndexToEntRef(hat) : INVALID_ENT_REFERENCE;
	}
}

public Action Command_SkinStatueCheck(int args)
{
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	int kind = StrEqual(command, "sm_ice_check", false) ? STATUE_ICE : STATUE_GOLD;
	int put = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsFakeClient(client) || !SkinApply_Allowed(client))
		{
			continue;
		}
		if (TF2_GetPlayerClass(client) == TFClass_Spy)
		{
			// A bot Spy disguises and cloaks on its own, which would hide the skin.
			TF2_RemovePlayerDisguise(client);
			TF2_RemoveCondition(client, TFCond_Cloaked);
		}
		if (SkinApply_SpyHides(client) || g_eSkinMode[client] != SkinMode_None || SkinApply_ForeignModel(client))
		{
			continue;
		}
		SkinStatue_TestHat(client);
		s_iLogged[client] = 0;
		strcopy(g_sSkinLive[client], SKIN_VALUE_MAX, g_sStatueSkin[kind]);
		SkinApply_Put(client);
		CreateTimer(SKIN_STATUE_CHECK_SECONDS, Timer_SkinStatueCheckOff, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		put++;
	}
	LogMessage("%s skin check: on %d living bots for %.0f seconds.", g_sStatueSkin[kind], put, SKIN_STATUE_CHECK_SECONDS);
	return Plugin_Handled;
}

/** End of the check: off and on again, then with nobody playing the bot dies too, to see its statue ragdoll. */
public Action Timer_SkinStatueCheckOff(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client))
	{
		return Plugin_Stop;
	}
	if (IsPlayerAlive(client) && SkinApply_LeavesStatue(client))
	{
		int kind = SkinStatue_Kind(client);
		SkinApply_Remove(client);
		LogMessage("%s skin: off a bot, %s: class model visible %s, hats normal %s, weapons normal %s.", g_sStatueSkin[kind], g_sClassNames[Skin_ClassIndex(client)],
			GetEntProp(client, Prop_Send, "m_nRenderFX") == 0 ? "yes" : "no", SkinCovers_Clean(client) ? "yes" : "no",
			SkinWeapons_Clean(client) ? "yes" : "no");
		SkinApply_Put(client);
	}
	bool empty = true;
	for (int other = 1; other <= MaxClients && empty; other++)
	{
		empty = !Cosmetics_IsHuman(other);
	}
	if (empty && IsPlayerAlive(client))
	{
		ForcePlayerSuicide(client);
		CreateTimer(1.0, Timer_SkinStatueCheckEnd, userid, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	return Timer_SkinStatueCheckEnd(timer, userid);
}

public Action Timer_SkinStatueCheckEnd(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client))
	{
		g_sSkinLive[client][0] = '\0';
		SkinApply_Remove(client);
		int hat = EntRefToEntIndex(s_iTestHat[client]);
		s_iTestHat[client] = INVALID_ENT_REFERENCE;
		if (hat > MaxClients && IsValidEntity(hat) && GetEntPropEnt(hat, Prop_Send, "m_hOwnerEntity") == client)
		{
			TF2_RemoveWearable(client, hat);
		}
	}
	return Plugin_Stop;
}
