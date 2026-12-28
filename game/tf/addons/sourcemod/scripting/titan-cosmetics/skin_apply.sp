// titan-cosmetics: putting a skin on a live player and taking it off
// (titantf/titan#716, #109). A skin goes on the moment it is picked, on every
// spawn and resupply, and when a spy's disguise or cloak ends. It comes off
// the moment it is cleared. Nothing here changes the class (m_iClass) or
// respawns the player, so health, ammo, charge and buildings stay.
//
// Two ways to show a skin (Skin_BonesMatch, skin_data.sp); a prop has its own
// (skin_prop.sp, #367):
//   - Bone merge: a skin built on the player's own class skeleton (that
//     class's robot, giant robot, plain or fitted model) is a wearable merged onto
//     the bones of the player's own class model. The class model stays
//     underneath, hidden, so animations and hitboxes are the class's own.
//   - Custom model: a skin with its own skeleton becomes the player's model
//     with class animations, plus the same wearable on top (the method used
//     before #716).
//
// Spy (#109): the hidden player model also hid the disguise, so a disguised
// spy with a skin was invisible. A disguised spy now shows the plain class
// model, so enemies see the disguise as in stock TF2, and the skin comes back
// when the disguise drops. While cloaked (not disguised) the skin wearable is
// taken off and the player stays hidden, so nothing shows through the cloak.
//
// Golden (#1346) and Ice (#1487) are bone merges too, of the class's statue
// models, with their own hats, weapons, death and log lines: skin_statue.sp.
// Silver (#1677) is one more, but its body falls like any other skin's.
//
// Those and the fitted models are files of ours: who does not have them sees
// the class model instead (skin_viewers.sp, #2074).
//
// The Fox Tail (#368) is a wearable merged onto the player's own model, which
// stays visible: only the wearable goes on and comes off (skin_tail.sp).
//
// Death: a bone merged skin becomes the custom model for the ragdoll, so the
// body looks like the skin; a Dead Ringer's fake death does the same, so it
// cannot be told apart. The next spawn starts clean.

#define SKIN_RENDERFX_HIDDEN 6
#define SKIN_WEARABLE_ITEM 30601
/** The item level Rafmod (the sigsegv extension of the MvM servers) gives its own helper wearables. */
#define SKIN_HELPER_LEVEL TITAN_SKIN_HELPER_LEVEL

enum SkinMode
{
	SkinMode_None = 0,      // nothing of ours on the player
	SkinMode_BoneMerge,     // class model hidden, skin wearable on its bones
	SkinMode_CustomModel,   // skin as the custom model (+ wearable)
	SkinMode_Golden,        // Golden (skin_statue.sp): statue model, gold statue ragdoll on death
	SkinMode_Ice,           // Ice (skin_statue.sp): the same in ice
	SkinMode_Silver,        // Silver (skin_statue.sp): the same in silver, no statue ragdoll
	SkinMode_Prop,          // a prop (skin_prop.sp) in place of the hidden class model
	SkinMode_Tail           // Fox Tail (skin_tail.sp): a wearable only, the class model stays visible
}

SkinMode g_eSkinMode[MAXPLAYERS + 1];
#include "titan-cosmetics/skin_slender.sp" // needs the mode
int g_iSkinWearable[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** The skin model of this life ("Random" resolved once per spawn or pick). */
char g_sSkinLive[MAXPLAYERS + 1][SKIN_VALUE_MAX];

void SkinApply_Reset(int client)
{
	SkinViewers_Reset(client);
	SkinOffered_Reset(client);
	SkinProp_Kill(client);
	g_eSkinMode[client] = SkinMode_None;
	g_iSkinWearable[client] = INVALID_ENT_REFERENCE;
	g_sSkinLive[client][0] = '\0';
	SkinStatue_Reset(client);
}

/** Golden, Ice or Silver is on: the player looks like a statue, and the body they leave does too. */
bool SkinApply_LeavesStatue(int client)
{
	SkinMode mode = g_eSkinMode[client];
	return mode == SkinMode_Golden || mode == SkinMode_Ice || mode == SkinMode_Silver;
}

/** Skins may show on this player now: alive, on a team, a mode with skins, not a BLU boss or a proxy of a Slender boss. */
bool SkinApply_Allowed(int client)
{
	if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) < 2 || Cosmetics_NoSkinMode()
		|| SkinSlender_IsProxy(client))
	{
		return false;
	}
	return !(Cosmetics_BossMode() && GetClientTeam(client) == view_as<int>(TFTeam_Blue));
}

bool SkinApply_Disguised(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Disguised);
}

/** Hidden (titan/hidden.inc) in any way but a disguise alone. */
bool SkinApply_Cloaked(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Cloaked) || TF2_IsPlayerInCondition(client, TFCond_DeadRingered)
		|| TF2_IsPlayerInCondition(client, TFCond_Stealthed) || TF2_IsPlayerInCondition(client, TFCond_StealthedUserBuffFade);
}

/** A state that must not show the skin: disguised, cloaked or invisible. */
bool SkinApply_SpyHides(int client)
{
	return Titan_IsHidden(client);
}

/** The skin is on and visible right now. */
bool SkinApply_Showing(int client)
{
	return g_eSkinMode[client] != SkinMode_None && !SkinApply_SpyHides(client);
}

/** Another plugin's custom model is on the player (a legend robot, a Halloween model): leave it alone. */
bool SkinApply_ForeignModel(int client)
{
	char current[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", current, sizeof(current));
	if (current[0] == '\0')
	{
		return false;
	}
	if (SkinApply_LeavesStatue(client))
	{
		return !SkinStatue_WearsModel(client);
	}
	// The silver model stays on through a Dead Ringer's cloak (SkinStatue_FeignSilver).
	return !(g_eSkinMode[client] == SkinMode_CustomModel && (StrEqual(current, g_sSkinLive[client], false) || SkinStatue_WearsModel(client)));
}

/** Puts the skin on, or takes it off, to match the saved choice and the player's state. `reroll` picks "Random" anew. */
void SkinApply_Refresh(int client, bool reroll)
{
	if (!IsClientInGame(client))
	{
		return;
	}
	if (SkinApply_Allowed(client) && !SkinApply_Disguised(client) && SkinApply_Cloaked(client) && !reroll)
	{
		// Cloak only: keep the player hidden and take the wearable off.
		SkinApply_Conceal(client);
		return;
	}
	SkinApply_Remove(client);
	if (reroll)
	{
		SkinApply_Resolve(client);
	}
	if (g_sSkinLive[client][0] == '\0' || !SkinApply_Allowed(client) || SkinApply_Disguised(client))
	{
		return;
	}
	if (SkinApply_ForeignModel(client))
	{
		return;
	}
	SkinApply_Put(client);
	if (SkinApply_Cloaked(client))
	{
		SkinApply_Conceal(client);
	}
}

/** The model for this life: the saved skin of the current class, a fresh Random pick, or "". */
void SkinApply_Resolve(int client)
{
	char model[SKIN_VALUE_MAX];
	Skin_Current(client, model, sizeof(model));
	SkinOffered_OnWear(client, model, Skin_ClassIndex(client));
	if (StrEqual(model, "Random") && !Skin_PickRandom(Skin_ClassIndex(client), model, sizeof(model)))
	{
		model[0] = '\0';
	}
	SkinFitted_Resolve(model, sizeof(model), Skin_ClassIndex(client));
	strcopy(g_sSkinLive[client], SKIN_VALUE_MAX, model);
}

void SkinApply_Put(int client)
{
	int statue = Skin_Statue(g_sSkinLive[client]);
	if (statue != -1)
	{
		SkinStatue_Put(client, statue);
		return;
	}
	if (SkinTail_Is(g_sSkinLive[client]))
	{
		SkinTail_Put(client);
		return;
	}
	char model[SKIN_VALUE_MAX];
	strcopy(model, sizeof(model), g_sSkinLive[client]);
	int index = PrecacheModel(model, true);
	if (index <= 0)
	{
		LogError("Skin model %s could not be precached; %N's body stays visible.", model, client);
		return;
	}
	if (SkinProp_Is(model))
	{
		SkinProp_Put(client, model, index);
		return;
	}
	bool merge = Skin_BonesMatch(model, Skin_ClassIndex(client));
	if (!merge && !Titan_ModelAnimates(model))
	{
		LogError("Skin model %s has no animations and is not built on this class: %N would T-pose, not put on.", model, client);
		return;
	}
	int wearable = SkinApply_GiveWearable(client, index);
	if (merge && wearable != -1)
	{
		g_eSkinMode[client] = SkinMode_BoneMerge;
	}
	else
	{
		// Own skeleton, or no wearable could be made: the skin becomes the player's model.
		SetVariantString(model);
		AcceptEntityInput(client, "SetCustomModel");
		SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);
		g_eSkinMode[client] = SkinMode_CustomModel;
	}
	if (wearable != -1)
	{
		g_iSkinWearable[client] = EntIndexToEntRef(wearable);
		// The body is hidden only once the wearable draws the skin in its place (#890).
		SetEntProp(client, Prop_Send, "m_nRenderFX", SKIN_RENDERFX_HIDDEN);
	}
	SkinViewers_Check(client);
}

/**
 * Gives the skin wearable (the item definition `item`, merged onto the player's bones) showing `modelIndex`; -1 when it
 * cannot. A game shows the skin number of `item`, for most the team's (skin_statue.sp needs another one). `asHat`: see
 * SkinApply_GiveItem.
 */
int SkinApply_GiveWearable(int client, int modelIndex, int item = SKIN_WEARABLE_ITEM, bool asHat = false)
{
	int wearable = SkinApply_GiveItem(client, item, _, asHat);
	if (wearable != -1)
	{
		// Vision mode 0 (none); the client falls back to it in Pyro, Halloween and Romevision (#890).
		SetEntProp(wearable, Prop_Send, "m_nModelIndexOverrides", modelIndex, _, 0);
		SkinApply_HideName(wearable);
	}
	return wearable;
}

/**
 * Keeps the item name of a wearable of ours off the screen (titantf/titan#1594). After every upgrade
 * bought, in the upgrade station and on the inspect key, Rafmod lists the name of each worn item that is
 * not for the player's class ("Golden Wrench" for a gold copy). It passes over items of this level.
 *
 * Call it last, once the item is on the player and has its definition: when the game asks an item of this
 * level for its model or skin, Rafmod clears the definition, and with it the gold metal. The game asks
 * while it equips the item, not after. All 4 bytes are written; clients get 8 bits and use none of them.
 */
void SkinApply_HideName(int wearable)
{
	char netClass[64];
	GetEntityNetClass(wearable, netClass, sizeof(netClass));
	int offset = FindSendPropInfo(netClass, "m_iEntityLevel");
	if (offset > 0)
	{
		SetEntData(wearable, offset, SKIN_HELPER_LEVEL, 4);
	}
}

/**
 * Puts a plain wearable of the item definition `item` on the player; -1 when it cannot.
 * `tf_wearable` goes on the body, `tf_wearable_vm` on the view model (first person).
 *
 * `asHat`: for an item that is a weapon, or not the plain hat (titantf/titan#1594). Rafmod notes the newest wearable of each
 * loadout slot when it is put on, by its definition, and takes it for the player's own weapon there: after
 * the next upgrade of that slot it listed the wearable's name ("Golden Wrench" for any melee weapon),
 * whatever its level. So the item is put on as a plain hat, and is itself again before any client sees it.
 * The model it has then is the hat's: the caller sets m_nModelIndexOverrides.
 */
int SkinApply_GiveItem(int client, int item, const char[] classname = "tf_wearable", bool asHat = false)
{
	if (g_hSDKEquipWearable == null || !Titan_CanSpawnEntity())
	{
		return -1;
	}
	int wearable = -1;
	if (Cosmetics_HasTF2Items())
	{
		Handle spec = TF2Items_CreateItem(OVERRIDE_ALL | FORCE_GENERATION);
		char name[32]; // the native takes no const string
		strcopy(name, sizeof(name), classname);
		TF2Items_SetClassname(spec, name);
		TF2Items_SetItemIndex(spec, item);
		TF2Items_SetQuality(spec, 6);
		TF2Items_SetLevel(spec, 1);
		wearable = TF2Items_GiveNamedItem(client, spec);
		delete spec;
	}
	else
	{
		// Without TF2Items: the same plain item the zombie skin builds (zombie.sp).
		wearable = CreateEntityByName(classname);
		if (wearable > MaxClients && IsValidEntity(wearable))
		{
			char netClass[64];
			GetEntityNetClass(wearable, netClass, sizeof(netClass));
			SetEntData(wearable, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), item);
			SetEntData(wearable, FindSendPropInfo(netClass, "m_bInitialized"), 1);
			SetEntData(wearable, FindSendPropInfo(netClass, "m_iEntityQuality"), 6);
			SetEntData(wearable, FindSendPropInfo(netClass, "m_iEntityLevel"), 1);
			DispatchSpawn(wearable);
		}
	}
	if (wearable <= MaxClients || !IsValidEntity(wearable))
	{
		return -1;
	}
	if (asHat)
	{
		SetEntProp(wearable, Prop_Send, "m_iItemDefinitionIndex", SKIN_WEARABLE_ITEM);
	}
	SDKCall(g_hSDKEquipWearable, client, wearable);
	if (asHat)
	{
		SetEntProp(wearable, Prop_Send, "m_iItemDefinitionIndex", item);
	}
	SetEntProp(wearable, Prop_Send, "m_bValidatedAttachedEntity", 1);
	return wearable;
}

void SkinApply_KillWearable(int client)
{
	SkinProp_Kill(client);
	int wearable = EntRefToEntIndex(g_iSkinWearable[client]);
	g_iSkinWearable[client] = INVALID_ENT_REFERENCE;
	if (wearable <= MaxClients || !IsValidEntity(wearable))
	{
		return;
	}
	SkinViewers_OnGone(client, wearable);
	if (IsClientInGame(client) && GetEntPropEnt(wearable, Prop_Send, "m_hOwnerEntity") == client)
	{
		TF2_RemoveWearable(client, wearable);
	}
	else
	{
		RemoveEntity(wearable);
	}
}

/** Cloaked: the skin wearable comes off and the player model stays hidden, so the cloak hides everything. */
void SkinApply_Conceal(int client)
{
	if (g_eSkinMode[client] == SkinMode_None)
	{
		return;
	}
	if (SkinApply_LeavesStatue(client) || g_eSkinMode[client] == SkinMode_Tail)
	{
		SkinApply_Remove(client);
		return;
	}
	SkinApply_KillWearable(client);
	SetEntProp(client, Prop_Send, "m_nRenderFX", SKIN_RENDERFX_HIDDEN);
}

/** Takes off everything this plugin put on: wearable, its own custom model, the hidden render. */
void SkinApply_Remove(int client)
{
	SkinApply_KillWearable(client);
	if (g_eSkinMode[client] == SkinMode_None)
	{
		return;
	}
	if (SkinApply_LeavesStatue(client))
	{
		SkinStatue_Remove(client);
		return;
	}
	if (g_eSkinMode[client] == SkinMode_Tail)
	{
		g_eSkinMode[client] = SkinMode_None; // the body was never hidden
		return;
	}
	if (g_eSkinMode[client] == SkinMode_CustomModel && !SkinApply_ForeignModel(client))
	{
		SetVariantString("");
		AcceptEntityInput(client, "SetCustomModel");
		SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 0);
	}
	SetEntProp(client, Prop_Send, "m_nRenderFX", 0);
	g_eSkinMode[client] = SkinMode_None;
}

/**
 * Death, or a Dead Ringer's fake one: the ragdoll is made from the player's
 * model, so a bone merged skin becomes the custom model now and the body
 * looks like the skin. A real death also clears the hidden render; the next
 * spawn takes everything off and puts it on again (Skin_OnInventory).
 * A prop leaves the class's own body, for both, and so does a skin that
 * somebody here can't have (SkinViewers_MayOwn).
 */
void SkinApply_OnDeath(int client, bool feign)
{
	if (g_eSkinMode[client] == SkinMode_None)
	{
		return;
	}
	if (SkinApply_LeavesStatue(client))
	{
		SkinStatue_OnDeath(client, feign);
		return;
	}
	if (g_eSkinMode[client] == SkinMode_Tail)
	{
		SkinApply_Remove(client);
		return;
	}
	SkinApply_KillWearable(client);
	if (g_eSkinMode[client] == SkinMode_BoneMerge && !SkinApply_ForeignModel(client) && SkinViewers_MayOwn(g_sSkinLive[client]))
	{
		SetVariantString(g_sSkinLive[client]);
		AcceptEntityInput(client, "SetCustomModel");
		SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);
		g_eSkinMode[client] = SkinMode_CustomModel;
	}
	SetEntProp(client, Prop_Send, "m_nRenderFX", feign ? SKIN_RENDERFX_HIDDEN : 0);
}

/**
 * A dance of another plugin has its own model on the player, so a skin that was picked, or put on again at a resupply
 * locker, waited for its end (SkinApply_ForeignModel).
 */
public void Frame_SkinAfterTaunt(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsClientInGame(client) && g_eSkinMode[client] == SkinMode_None && g_sSkinLive[client][0] != '\0'
		&& SkinApply_Allowed(client) && !TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		SkinApply_Refresh(client, false);
	}
}

/** Disguise, cloak and Halloween invisibility start or end, a taunt too. Not on a dead player: dying clears them, after the ragdoll got the skin. */
void SkinApply_OnCondition(int client, TFCond condition, bool added)
{
	if (!IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Titan_HidesCondition(condition))
	{
		if (Titan_IsHidden(client))
		{
			SkinCopy_RemoveFor(client, SKIN_END_HIDE);
		}
		if (condition == TFCond_Disguised)
		{
			Skin_OnDisguise(client, added);
		}
		SkinApply_Refresh(client, false);
	}
	else if (condition == TFCond_Taunting)
	{
		if (!added)
		{
			SkinCopy_RemoveFor(client, SKIN_END_TAUNT);
			RequestFrame(Frame_SkinAfterTaunt, GetClientUserId(client));
		}
		SkinWeapons_OnTaunt(client);
	}
	else if (SkinProp_UberCondition(condition))
	{
		SkinProp_OnUber(client);
	}
}
