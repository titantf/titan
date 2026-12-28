// titan-cosmetics: a body for a player whose game does not have our skin files (titantf/titan#2074).
//
// A skin hides the class model under it, for everyone at once. TF2's own robot skins are in every game. Ours
// (models/titan/, models/player/civilian/) come from Titan Launcher or from the server, and a game without them drew
// nobody there: that player could shoot and not be seen. So while a skin of ours covers a hidden body and somebody here
// lacks the files (custom_taunts_viewers.sp), a stand-in goes on the same bones: the stock class model in the same
// team's colours. Those without the files get the stand-in and not the skin, everyone else the skin and not the
// stand-in. The same for the skin that a disguised Spy copies (disguise_model.sp), for the enemies of the Spy only.
//
// The stand-in is a worn item with another model, exactly like the skin itself. It was a prop held to the player: players'
// PCs put a prop on the player's bones only while its move type is NONE (#1671), it had another one, and a player with
// the Golden skin was seen as hats and a weapon without a body (#2075).
//
// A skin that is the player's own model can't differ per viewer, and a stand-in may not be possible (the server is near
// its entity limit): then the skin stays off until the next spawn and everyone sees the class model. It stays saved.
//
// A model that this map does not offer (skin_offered.sp) is only in the games of Titan Launcher's players: everyone else
// gets the stand-in. Their bodies on the ground are the class's own then (SkinViewers_MayOwn).
//
// Not covered: a body on the ground, hats and weapons in gold, silver or ice (the body is there without them), and a
// download that itself failed, which the server can't know.

/** The stand-in of this player, and the skin it stands in for. */
static int s_iStand[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iOver[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** The skin is a disguise's: only the enemies of the Spy see it. */
static bool s_bDisguise[MAXPLAYERS + 1];
/** The skin's model is not offered on this map. */
static bool s_bLeftOut[MAXPLAYERS + 1];
/** One log line per player and map when there can be no stand-in. */
static bool s_bRefused[MAXPLAYERS + 1];
/** What the log told of last: one line per class and reason, not one per spawn. */
static int s_iTold[MAXPLAYERS + 1];

/** What titan-server knows of the player's launcher (titan-server/packwarn.sp): its Titan Core pack has the files too. */
void SkinViewers_Read(int client)
{
	int core = 0;
	bool known = g_bApi && Cosmetics_IsHuman(client) && TitanAPI_GetSetting(client, "contentCore", core);
	TauntViewers_SetCore(client, known && core != 0);
}

/** The player's game has a skin model of ours, one that this map leaves out or any other. */
static bool SkinViewers_Has(int viewer, bool leftOut)
{
	return leftOut ? TauntViewers_HasCore(viewer) : TauntViewers_Has(viewer);
}

/** Somebody in the game does not have the model. */
static bool SkinViewers_AnyLacks(bool leftOut)
{
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (IsClientInGame(viewer) && !SkinViewers_Has(viewer, leftOut))
		{
			return true;
		}
	}
	return false;
}

/** The player's own model, or their body on the ground, may become this skin: it would be the same one for everyone. */
bool SkinViewers_MayOwn(const char[] model)
{
	return !SkinOffered_IsLeftOut(model) || !SkinViewers_AnyLacks(true);
}

/** A model file of ours, not one of TF2's. */
static bool SkinViewers_IsOurs(const char[] model)
{
	return StrContains(model, "models/titan/", false) == 0 || StrContains(model, "models/player/civilian/", false) == 0;
}

/** The skin entity shows a model of ours; `leftOut`: one that this map does not offer. */
static bool SkinViewers_ShowsOurs(int skin, bool &leftOut)
{
	char model[PLATFORM_MAX_PATH];
	int table = FindStringTable("modelprecache");
	int index = GetEntProp(skin, Prop_Send, "m_nModelIndexOverrides", _, 0);
	if (table == INVALID_STRING_TABLE || index <= 0 || index >= GetStringTableNumStrings(table))
	{
		return false;
	}
	ReadStringTable(table, index, model, sizeof(model));
	leftOut = SkinOffered_IsLeftOut(model);
	return SkinViewers_IsOurs(model);
}

/** The entity that covers the hidden body with a model of ours, -1 for none. */
static int SkinViewers_Skin(int client, bool &disguise, bool &leftOut)
{
	SkinMode mode = g_eSkinMode[client];
	disguise = mode == SkinMode_None;
	if (mode == SkinMode_Prop || mode == SkinMode_Tail || !IsPlayerAlive(client))
	{
		return -1;
	}
	int skin = disguise ? DisguiseModel_Skin(client) : EntRefToEntIndex(g_iSkinWearable[client]);
	return skin > MaxClients && IsValidEntity(skin) && SkinViewers_ShowsOurs(skin, leftOut) ? skin : -1;
}

/** The skin is the player's own model, of ours, with no way to show somebody else another one. */
static bool SkinViewers_IsOwnModel(int client, bool &leftOut)
{
	if (!IsPlayerAlive(client) || Titan_IsHidden(client))
	{
		return false;
	}
	if (SkinApply_LeavesStatue(client))
	{
		if (EntRefToEntIndex(g_iSkinWearable[client]) > MaxClients || !SkinStatue_WearsModel(client))
		{
			return false;
		}
		char model[PLATFORM_MAX_PATH];
		GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
		leftOut = SkinOffered_IsLeftOut(model);
		return true;
	}
	if (g_eSkinMode[client] != SkinMode_CustomModel || !SkinViewers_IsOurs(g_sSkinLive[client]))
	{
		return false;
	}
	leftOut = SkinOffered_IsLeftOut(g_sSkinLive[client]);
	return true;
}

/** Puts the stand-in there, or takes it away. When a skin goes on, and from Timer_Disguise for everyone. */
void SkinViewers_Check(int client)
{
	bool disguise, leftOut;
	int skin = SkinViewers_Skin(client, disguise, leftOut);
	bool own = SkinViewers_IsOwnModel(client, leftOut);
	if ((skin == -1 && !own) || !SkinViewers_AnyLacks(leftOut))
	{
		SkinViewers_Remove(client);
		return;
	}
	if (own)
	{
		SkinViewers_Refuse(client, "the skin is the player's own model");
		SkinApply_Remove(client);
		return;
	}
	int stand = EntRefToEntIndex(s_iStand[client]);
	if (stand <= MaxClients || s_iOver[client] != EntIndexToEntRef(skin))
	{
		SkinViewers_Remove(client);
		int cls = disguise ? GetEntProp(client, Prop_Send, "m_nDisguiseClass") : Skin_ClassIndex(client);
		stand = SkinViewers_Make(client, cls, disguise);
		if (stand == -1)
		{
			SkinViewers_Refuse(client, "no stand-in could be made");
			if (disguise)
			{
				DisguiseModel_Hide(client);
			}
			else
			{
				SkinApply_Remove(client);
			}
			return;
		}
		s_iStand[client] = EntIndexToEntRef(stand);
		s_iOver[client] = EntIndexToEntRef(skin);
		s_bDisguise[client] = disguise;
		s_bLeftOut[client] = leftOut;
		Effects_SetFlags(skin);
		SDKHook(skin, SDKHook_SetTransmit, Hook_SkinFiles);
		SkinViewers_Tell(client, cls);
	}
	SkinViewers_Dress(client, stand);
}

/** For the next report of a player nobody sees: who got the class model, and why. */
static void SkinViewers_Tell(int client, int cls)
{
	int what = cls * 4 + (s_bLeftOut[client] ? 2 : 0) + (s_bDisguise[client] ? 1 : 0);
	if (s_iTold[client] == what)
	{
		return;
	}
	s_iTold[client] = what;
	int here = 0, lack = 0;
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (viewer != client && IsClientInGame(viewer) && !IsFakeClient(viewer))
		{
			here++;
			lack += SkinViewers_Has(viewer, s_bLeftOut[client]) ? 0 : 1;
		}
	}
	LogMessage("Skins: %d of %d other players here do not have the files of a %s%s: they see the class model (class %d).", lack, here,
		s_bDisguise[client] ? "disguise's skin" : "skin", s_bLeftOut[client] ? ", which this map does not offer" : "", cls);
}

static void SkinViewers_Refuse(int client, const char[] why)
{
	if (!s_bRefused[client])
	{
		s_bRefused[client] = true;
		LogMessage("Skins: off for now, everyone sees the class model: a player here does not have its files and %s (class %d).", why, Skin_ClassIndex(client));
	}
}

/** The stock model of class `cls` on the bones of the hidden body; -1 when it can't be made now. */
static int SkinViewers_Make(int client, int cls, bool disguise)
{
	if (cls < 1 || cls >= sizeof(g_sClassFile))
	{
		return -1;
	}
	char model[PLATFORM_MAX_PATH];
	FormatEx(model, sizeof(model), "models/player/%s.mdl", g_sClassFile[cls]);
	int index = PrecacheModel(model, true);
	int stand = index > 0 ? SkinApply_GiveWearable(client, index) : -1;
	if (stand == -1)
	{
		return -1;
	}
	if (disguise)
	{
		SkinCopy_Disguise(stand);
	}
	Effects_SetFlags(stand);
	SDKHook(stand, SDKHook_SetTransmit, Hook_SkinStand);
	return stand;
}

/** `entity` is the stand-in on this player: ours, not a hat of theirs. */
bool SkinViewers_Owns(int client, int entity)
{
	return s_iStand[client] != INVALID_ENT_REFERENCE && EntRefToEntIndex(s_iStand[client]) == entity;
}

/** The team, body parts and colour that the hidden body has now. The game draws the ubercharge on worn items itself. */
static void SkinViewers_Dress(int client, int stand)
{
	bool disguise = s_bDisguise[client];
	int team = disguise ? GetEntProp(client, Prop_Send, "m_nDisguiseTeam") : GetClientTeam(client);
	if (GetEntProp(stand, Prop_Send, "m_iTeamNum") != team)
	{
		SetEntProp(stand, Prop_Send, "m_iTeamNum", team);
	}
	SetEntProp(stand, Prop_Send, "m_nBody", disguise ? GetEntProp(client, Prop_Send, "m_iDisguiseBody") : GetEntProp(client, Prop_Data, "m_nBody"));
	int r, g, b, a;
	GetEntityRenderColor(client, r, g, b, a);
	SetEntityRenderMode(stand, GetEntityRenderMode(client));
	SetEntityRenderColor(stand, r, g, b, a);
}

/** Only who lacks the files gets it, and nobody who looks out of the player's own eyes: it would be in their view. */
public Action Hook_SkinStand(int entity, int viewer)
{
	Effects_SetFlags(entity);
	int client = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (viewer < 1 || viewer > MaxClients || client < 1 || client > MaxClients || !IsClientInGame(viewer) || !IsClientInGame(client)
		|| SkinViewers_Has(viewer, s_bLeftOut[client]) || TauntStand_For(client, viewer) || !Titan_SeesFromOutside(viewer, client))
	{
		return Plugin_Handled;
	}
	return s_bDisguise[client] && !Titan_SeesDisguise(GetClientTeam(client), GetClientTeam(viewer)) ? Plugin_Handled : Plugin_Continue;
}

/** The skin itself, only while there is a stand-in for it. The Fox Tail always, a Spy's copy too: the body under it is there. */
public Action Hook_SkinFiles(int entity, int viewer)
{
	Effects_SetFlags(entity);
	int client = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	bool over = client >= 1 && client <= MaxClients && EntRefToEntIndex(s_iOver[client]) == entity;
	bool leftOut = over ? s_bLeftOut[client] : SkinTail_LeftOut();
	return viewer >= 1 && viewer <= MaxClients && !SkinViewers_Has(viewer, leftOut) ? Plugin_Handled : Plugin_Continue;
}

/** The skin goes: what stood in for it goes at the same time. */
void SkinViewers_OnGone(int client, int skin)
{
	if (s_iOver[client] != INVALID_ENT_REFERENCE && EntRefToEntIndex(s_iOver[client]) == skin)
	{
		SkinViewers_Remove(client);
	}
}

void SkinViewers_Remove(int client)
{
	int skin = EntRefToEntIndex(s_iOver[client]), stand = EntRefToEntIndex(s_iStand[client]);
	s_iOver[client] = INVALID_ENT_REFERENCE;
	s_iStand[client] = INVALID_ENT_REFERENCE;
	s_bLeftOut[client] = false;
	if (skin > MaxClients && IsValidEntity(skin))
	{
		SDKUnhook(skin, SDKHook_SetTransmit, Hook_SkinFiles);
	}
	if (stand <= MaxClients || !IsValidEntity(stand))
	{
		return;
	}
	if (IsClientInGame(client) && GetEntPropEnt(stand, Prop_Send, "m_hOwnerEntity") == client)
	{
		TF2_RemoveWearable(client, stand);
	}
	else
	{
		RemoveEntity(stand);
	}
}

void SkinViewers_Reset(int client)
{
	SkinViewers_Remove(client);
	s_bRefused[client] = false;
	s_iTold[client] = 0;
}

/** From SkinProp_OnPluginEnd. Without this plugin nobody is told apart: a skin that somebody here can't see comes off. */
void SkinViewers_OnPluginEnd(int client)
{
	if (s_iStand[client] != INVALID_ENT_REFERENCE && IsClientInGame(client))
	{
		SkinApply_Remove(client);
	}
	SkinViewers_Remove(client);
}

/** For the server test: the stand-in, -1 for none. */
stock int SkinViewers_Entity(int client)
{
	return EntRefToEntIndex(s_iStand[client]);
}

/** The natives other plugins ask about skins (AskPluginLoad2). */
void SkinViewers_CreateNatives()
{
	CreateNative("TitanSkin_GoldRobot", Native_GoldRobot);
	CreateNative("TitanSkin_LacksFiles", Native_SkinLacksFiles);
	CreateNative("TitanSkin_IsModel", Native_SkinIsModel);
}

/** Another plugin's model on the player, also one that went over the skin, is not theirs (SkinApply_ForeignModel). */
public any Native_SkinIsModel(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	return client >= 1 && client <= MaxClients && IsClientInGame(client) && g_eSkinMode[client] == SkinMode_CustomModel
		&& !SkinApply_ForeignModel(client);
}

/**
 * For another plugin whose model of ours can't differ per viewer and is in the downloads table. Only a player whose
 * game answered: one who is joining has not seen anything yet.
 */
public any Native_SkinLacksFiles(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	return client >= 1 && client <= MaxClients && IsClientInGame(client) && TauntViewers_Lacks(client);
}
