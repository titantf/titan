// titan-cosmetics: the Fox Tail (Titan+, every class; titantf/titan#368), next to Golden and Ice in !skins.
// Original art by Titan's Designer, made from scratch in code (scripts/game/fox-tail).
//
// One small model for all nine classes: a wearable merged onto the pelvis of the player's own model, which stays
// visible, so the team colours, hats, animations and hitboxes are the player's own. Its other bones swing.
//
// skin_apply.sp puts it on and takes it off with the other skins: off on death, while disguised or cloaked and
// with the class; not drawn in the wearer's own first person view, as any `tf_wearable`. A Spy disguised as a player
// with the tail has it too, for their enemies (from disguise.sp). Who does not have the files is not sent it: they see
// the player without a tail, not an error sign (skin_viewers.sp). A first join downloads it only when somebody
// had it on here lately (skin_offered.sp, #1690).
//
// game/server/setup-fox-tail.sh puts the files on the server. Without them the menu does not offer the tail and
// a saved one shows nothing.

/**
 * The item that carries the model: Buttler, an all class cosmetic that hides no body group. SKIN_WEARABLE_ITEM is
 * a coat that takes the Soldier's grenades off, which shows here because the body stays visible.
 */
#define SKIN_TAIL_ITEM 30728

#define SKIN_TAIL_MODEL "models/titan/fox_tail/fox_tail.mdl"
static const char s_sModel[] = SKIN_TAIL_MODEL;
static const char s_sMaterials[] = "materials/models/titan/fox_tail";
/** The model's index while it is on this server and precached (this map); 0 for not. */
static int s_iModel;
/** This map does not offer its files: only Titan Launcher's players see it. */
static bool s_bTailLeftOut;
/** The disguise copied a tail; kept until it ends, also when the target dies or leaves. */
static bool s_bCopied[MAXPLAYERS + 1];
static int s_iCopy[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

void SkinTail_OnMapStart()
{
	s_iModel = 0;
	char material[PLATFORM_MAX_PATH];
	FormatEx(material, sizeof(material), "%s/fox_tail.vmt", s_sMaterials);
	if (FileExists(s_sModel, true) && FileExists(material, true))
	{
		s_iModel = PrecacheModel(s_sModel, true);
	}
	s_bTailLeftOut = SkinTail_Ready() && !SkinOffered_Model(s_sModel, SKIN_FOX_TAIL, 0);
	if (SkinTail_Ready() && !s_bTailLeftOut)
	{
		Titan_AddFolderDownloads(s_sMaterials);
	}
	LogMessage("Fox Tail skin: %s.", SkinTail_Ready() ? "ready" : "off, its files are not on this server");
	SkinOffered_Log(); // the last of our skins
}

/** The server has the tail, so the menu offers it. */
bool SkinTail_Ready()
{
	return s_iModel > 0;
}

/** Its files come only from Titan Launcher on this map (Hook_SkinFiles). */
bool SkinTail_LeftOut()
{
	return s_bTailLeftOut;
}

/** The menu value of the tail. */
bool SkinTail_Is(const char[] skin)
{
	return StrEqual(skin, SKIN_FOX_TAIL);
}

/** Puts the tail on the player. The body is never hidden for it. */
void SkinTail_Put(int client)
{
	if (!SkinTail_Ready())
	{
		return;
	}
	int wearable = SkinTail_Give(client);
	if (wearable != -1)
	{
		g_iSkinWearable[client] = EntIndexToEntRef(wearable);
		g_eSkinMode[client] = SkinMode_Tail;
	}
}

/** The tail on the bones of `client`, sent to who has its files; -1 when it can't be made now. */
static int SkinTail_Give(int client)
{
	int wearable = SkinApply_GiveWearable(client, s_iModel, SKIN_TAIL_ITEM);
	if (wearable != -1)
	{
		Effects_SetFlags(wearable);
		SDKHook(wearable, SDKHook_SetTransmit, Hook_SkinFiles);
	}
	return wearable;
}

/* ------------------------------ on a disguise ------------------------------ */

/** The disguise is on, or its target lives and may have changed. */
void SkinTail_Copy(int spy, int target, bool first)
{
	s_bCopied[spy] = SkinTail_CopyOf(spy, target);
	SkinTail_CopyDraw(spy);
	if (first && s_bCopied[spy])
	{
		LogMessage("Disguise: %N copies the Fox Tail of %N for the enemy team, %s", spy, target,
			EntRefToEntIndex(s_iCopy[spy]) > MaxClients ? "on" : Titan_ShowsDisguise(spy) ? "NOT on" : "after the cloak");
	}
}

/** `target` has the tail on this life and the disguise is of their class. TF2 draws nothing worn on a disguise as a Spy. */
static bool SkinTail_CopyOf(int spy, int target)
{
	int cls = GetEntProp(spy, Prop_Send, "m_nDisguiseClass");
	if (!SkinTail_Ready() || cls == view_as<int>(TFClass_Spy) || cls != Skin_ClassIndex(target) || Cosmetics_NoSkinMode()
		|| !SkinTail_Is(g_sSkinLive[target]))
	{
		return false;
	}
	return !IsPlayerAlive(target) || Titan_IsHidden(target) || g_eSkinMode[target] == SkinMode_Tail;
}

/** The disguise shows now: the tail goes on when it is missing. The body is never hidden for it. */
void SkinTail_CopyDraw(int spy)
{
	if (!s_bCopied[spy] || !Titan_ShowsDisguise(spy))
	{
		SkinTail_CopyHide(spy);
		return;
	}
	if (EntRefToEntIndex(s_iCopy[spy]) > MaxClients)
	{
		return;
	}
	int wearable = SkinTail_Give(spy);
	if (wearable != -1)
	{
		SkinCopy_Disguise(wearable);
		SetEntProp(wearable, Prop_Send, "m_iTeamNum", GetEntProp(spy, Prop_Send, "m_nDisguiseTeam"));
		s_iCopy[spy] = EntIndexToEntRef(wearable);
	}
}

/** Cloaked on top of the disguise: it goes at once. */
void SkinTail_CopyHide(int spy)
{
	int wearable = EntRefToEntIndex(s_iCopy[spy]);
	s_iCopy[spy] = INVALID_ENT_REFERENCE;
	if (wearable <= MaxClients || !IsValidEntity(wearable))
	{
		return;
	}
	if (IsClientInGame(spy) && GetEntPropEnt(wearable, Prop_Send, "m_hOwnerEntity") == spy)
	{
		TF2_RemoveWearable(spy, wearable);
	}
	else
	{
		RemoveEntity(wearable);
	}
}

/** The disguise ends: nothing of the copied tail stays. */
void SkinTail_CopyEnd(int spy)
{
	s_bCopied[spy] = false;
	SkinTail_CopyHide(spy);
}

/** `entity` is the tail that the enemies of `spy` see: not a stray item (disguise_skin.sp). */
bool SkinTail_IsCopy(int spy, int entity)
{
	return EntRefToEntIndex(s_iCopy[spy]) == entity;
}
