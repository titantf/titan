// titan-cosmetics: weapons under a statue skin, Golden or Ice
// (titantf/titan#1549, skin_statue.sp).
//
// Golden: every weapon gets the gold tint, and the one in the hands is drawn in
// real gold: a copy (skin_copy.sp) over it that others see, and one on the
// player's hands in first person. The best gold there is of it (SkinWeapons_Look):
// TF2's own Australium look where the model has one (skin_stock.sp), else a gold
// model of our own (skin_cast.sp), else a war paint of TF2 in the gold tint
// (skin_paint.sp). First person can not be tinted, so there it is the Golden
// Wrench's metal. That one is rough, and rough gold is better than a plain weapon
// (#1549), so no weapon goes without. On a barrel or drum that turns the copy
// stands still.
// A copy cannot turn from one gold into another, so there is one of each once
// both are needed. The weapon itself is never hidden: it draws the muzzle flash,
// the beam and the whole first person view. A weapon switch points the same
// copies at the next weapon: at most one for each of the three weapons in third
// and in first person, so 6 entities for a player, 3 for a bot, and none while the
// server is near its limit (Titan_CanSpawnEntity). The copies are not drawn while
// there is nothing to cover: a weapon the game hides (a stun), an item taunt.
// A look a few times a second keeps up with a bottle that breaks, a bitten
// sandvich, a Caber that blew up and a stun; no event tells of those.
//
// What a weapon looks like now, for the log and the checks: skin_weapons_check.sp.
// Weapons that are worn (boots, shields) are in skin_worn.sp. The Huntsman in
// first person is in skin_bow.sp: no copy can cover it there.
//
// An Australium robot's weapon is made gold here as well (skin_robot.sp).
//
// Ice: no stock item carries the ice material, so weapons get the tint of the
// hats and no entity. The game does not tint the first person view: it stays.
//
// "Skin Covers Weapons" in !skins (setting skinWeapons, on for everyone): off,
// the weapons keep their own look.

#define SKIN_WEAPON_SLOTS 6
#define SKIN_WEAPON_ENDS (SKIN_END_ALWAYS | SKIN_END_SWITCH)
#define SKIN_WEAPON_LOOK_SECONDS 0.2
/** The looks a weapon's copy can have, one copy each: gold metal, our own gold model, TF2's own gold as either item, and the paint for each weapon slot. */
#define SKIN_WEAPON_METAL 0
#define SKIN_WEAPON_CAST 1
#define SKIN_WEAPON_STOCK_8 2
#define SKIN_WEAPON_STOCK_2 3
/** The paint of the first weapon slot, then the second and the third: they are different items, so each slot keeps its own copy. */
#define SKIN_WEAPON_PAINT 4
#define SKIN_WEAPON_PAINTS 3
#define SKIN_WEAPON_COPIES (SKIN_WEAPON_PAINT + SKIN_WEAPON_PAINTS)
/** What the player's own game shows of a Caber that blew up. TF2 has it ready for every Caber. */
#define SKIN_CABER_EXPLODED "models/workshop/weapons/c_models/c_caber/c_caber_exploded.mdl"

stock const int s_iLookFlags[SKIN_WEAPON_COPIES] = { 0, SKIN_COPY_CAST, SKIN_COPY_STOCK, SKIN_COPY_STOCK, SKIN_COPY_PAINT, SKIN_COPY_PAINT, SKIN_COPY_PAINT };
stock const int s_iLookItem[SKIN_WEAPON_COPIES] = { 0, 0, SKIN_STOCK_ITEM_8, SKIN_STOCK_ITEM_2, 0, 0, 0 };

/** The player turned "Skin Covers Weapons" off. */
static bool s_bOff[MAXPLAYERS + 1];
/** The copies others see, and the ones the player sees in first person: 0 is world, which no copy is. */
int g_iWeaponWorld[MAXPLAYERS + 1][SKIN_WEAPON_COPIES];
int g_iWeaponView[MAXPLAYERS + 1][SKIN_WEAPON_COPIES];

void SkinWeapons_Init()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			SkinWeapons_OnClient(client);
		}
	}
	CreateTimer(SKIN_WEAPON_LOOK_SECONDS, Timer_SkinWeaponsLook, _, TIMER_REPEAT);
}

public Action Timer_SkinWeaponsLook(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_eSkinMode[client] == SkinMode_Golden && !s_bOff[client] && SkinWeapons_Dressed(client))
		{
			SkinWeapons_Cover(client);
			SkinWorn_Cover(client);
		}
		else if (SkinRobot_On(client))
		{
			SkinRobot_Look(client);
		}
	}
	return Plugin_Continue;
}

/** Bots too: the server checks put the skins on them. */
void SkinWeapons_OnClient(int client)
{
	SDKHook(client, SDKHook_WeaponSwitchPost, SkinWeapons_OnSwitch);
}

void SkinWeapons_Reset(int client)
{
	s_bOff[client] = false;
	SkinBow_Reset(client);
	for (int i = 0; i < SKIN_WEAPON_COPIES; i++)
	{
		g_iWeaponWorld[client][i] = INVALID_ENT_REFERENCE;
		g_iWeaponView[client][i] = INVALID_ENT_REFERENCE;
	}
}

bool SkinWeapons_On(int client)
{
	return !s_bOff[client];
}

/** The saved switch, on when nothing is saved; a change from the website shows at once. */
void SkinWeapons_Load(int client)
{
	if (!g_bApi || !Cosmetics_IsHuman(client))
	{
		return;
	}
	int value = 1;
	bool off = TitanAPI_GetSetting(client, "skinWeapons", value) && value == 0;
	if (off != s_bOff[client])
	{
		s_bOff[client] = off;
		SkinWeapons_Reapply(client);
	}
}

/** The row in !skins. */
void SkinWeapons_Toggle(int client)
{
	s_bOff[client] = !s_bOff[client];
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "skinWeapons", s_bOff[client] ? 0 : 1);
	}
	Cosmetics_Reply(client, s_bOff[client] ? "Golden and Ice skins leave your weapons as they are." : "Golden and Ice skins cover your weapons too.");
	SkinWeapons_Reapply(client);
}

/** A statue skin shows on the living player now. */
static bool SkinWeapons_Dressed(int client)
{
	return IsClientInGame(client) && IsPlayerAlive(client) && SkinApply_LeavesStatue(client) && SkinApply_Showing(client);
}

static void SkinWeapons_Reapply(int client)
{
	if (SkinWeapons_Dressed(client))
	{
		SkinCopy_RemoveFor(client, SKIN_END_SWITCH);
		SkinWeapons_Put(client, SkinStatue_Kind(client));
	}
}

/** `titan_gold_stock` changed: hats and weapons of a golden player are dressed again, the body stays. */
void SkinWeapons_OnStock(int client)
{
	if (SkinWeapons_Dressed(client) && g_eSkinMode[client] == SkinMode_Golden)
	{
		SkinCopy_RemoveFor(client, SKIN_END_SKIN);
		SkinCovers_Put(client, STATUE_GOLD);
		SkinWeapons_Put(client, STATUE_GOLD);
	}
}

/** Every weapon of the player looks like the statue `kind`, or keeps the player's own colour when switched off. */
void SkinWeapons_Put(int client, int kind)
{
	if (s_bOff[client])
	{
		SkinWeapons_Remove(client);
		return;
	}
	SkinWeapons_Color(client, g_iStatueTint[kind][0], g_iStatueTint[kind][1], g_iStatueTint[kind][2]);
	if (kind == STATUE_GOLD)
	{
		for (int slot = 0; slot < SKIN_WEAPON_SLOTS; slot++)
		{
			int weapon = GetPlayerWeaponSlot(client, slot);
			if (Titan_IsValidEnt(weapon) && SkinWeapons_IsOwnGold(weapon))
			{
				SetEntityRenderColor(weapon, 255, 255, 255, 255);
			}
		}
		SkinWeapons_Cover(client);
		SkinWorn_Cover(client);
	}
}

/** With TF2's own gold switched on, a weapon that is gold by itself stays as it is. */
bool SkinWeapons_IsOwnGold(int weapon)
{
	return SkinStock_On() && SkinStock_IsGold(weapon);
}

/** Weapons back in the colour the player chose (white when none). Their copies end with the skin (SKIN_END_*). */
void SkinWeapons_Remove(int client)
{
	SkinWeapons_Color(client, g_Cos[client].bodyR, g_Cos[client].bodyG, g_Cos[client].bodyB);
}

static void SkinWeapons_Color(int client, int r, int g, int b)
{
	for (int slot = 0; slot < SKIN_WEAPON_SLOTS; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (Titan_IsValidEnt(weapon))
		{
			SetEntityRenderMode(weapon, RENDER_NORMAL);
			SetEntityRenderColor(weapon, r, g, b, 255);
		}
	}
	SkinWorn_Color(client, r, g, b);
}

/** The weapon in the hands, or -1. */
int SkinWeapons_Active(int client)
{
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	return Titan_IsValidEnt(weapon) && HasEntProp(weapon, Prop_Send, "m_iWorldModelIndex") ? weapon : -1;
}

/** The model others see of `weapon`: another plugin's, else its own. Below 1: none that can be named here. */
int SkinWeapons_Model(int weapon)
{
	if (HasEntProp(weapon, Prop_Send, "m_iDetonated") && GetEntProp(weapon, Prop_Send, "m_iDetonated") != 0)
	{
		return PrecacheModel(SKIN_CABER_EXPLODED);
	}
	int own = GetEntProp(weapon, Prop_Send, "m_nModelIndexOverrides", _, 0);
	return own != 0 ? own : GetEntProp(weapon, Prop_Send, "m_iWorldModelIndex");
}

/** An item taunt put the weapon away for its own prop. */
static bool SkinWeapons_Stowed(int client)
{
	if (!TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		return false;
	}
	int item = GetEntProp(client, Prop_Send, "m_iTauntItemDefIndex") & 0xFFFF;
	return item != 0 && item != 0xFFFF;
}

/** Hands that hold the weapon's own model in first person: not the old view models with the weapon built in (PDAs, sapper, watch). */
static bool SkinWeapons_HasHands(int client)
{
	int view = GetEntPropEnt(client, Prop_Send, "m_hViewModel");
	if (!Titan_IsValidEnt(view))
	{
		return false;
	}
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(view, Prop_Data, "m_ModelName", model, sizeof(model));
	return StrContains(model, "_arms", false) != -1 || StrContains(model, "c_engineer_gunslinger", false) != -1;
}

/**
 * Which copy (SKIN_WEAPON_*) shows `weapon` in gold, and the model it shows: TF2's own gold, else a gold model
 * of our own, else the paint, or the metal where there is none (no tf2attributes here: HK Idle). -1 only for one
 * that is gold by itself. In first person the paint is the metal (SkinWeapons_First).
 */
int SkinWeapons_Look(int weapon, int model, int &shown)
{
	shown = model;
	if (SkinWeapons_IsOwnGold(weapon))
	{
		return -1;
	}
	int item = SkinStock_On() ? SkinStock_Item(weapon, model) : 0;
	if (item != 0)
	{
		return item == SKIN_STOCK_ITEM_8 ? SKIN_WEAPON_STOCK_8 : SKIN_WEAPON_STOCK_2;
	}
	int cast = SkinCast_Of(weapon, model);
	shown = cast != 0 ? cast : model;
	if (cast != 0)
	{
		return SKIN_WEAPON_CAST;
	}
	return SkinPaint_On() ? SKIN_WEAPON_PAINT + SkinWeapons_Slot(weapon) : SKIN_WEAPON_METAL;
}

/** Which paint copy is this weapon's: by its slot, the last one for anything else (a PDA, a Spy's disguise). */
static int SkinWeapons_Slot(int weapon)
{
	int owner = GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity");
	for (int slot = 0; slot < SKIN_WEAPON_PAINTS - 1 && 0 < owner <= MaxClients; slot++)
	{
		if (GetPlayerWeaponSlot(owner, slot) == weapon)
		{
			return slot;
		}
	}
	return SKIN_WEAPON_PAINTS - 1;
}

/** The look in first person: the paint needs a tint, which the game does not draw there. */
int SkinWeapons_First(int look)
{
	return look >= SKIN_WEAPON_PAINT ? SKIN_WEAPON_METAL : look;
}

/** Why no copy may lie over `weapon` right now, whatever gold there is of it; empty when one may. */
void SkinWeapons_Bare(int client, int weapon, int model, char[] why, int size)
{
	why[0] = '\0';
	if (model <= 0)
	{
		strcopy(why, size, "its model has no name here");
	}
	else if (SkinWeapons_Stowed(client))
	{
		strcopy(why, size, "put away for a taunt");
	}
	else if ((GetEntProp(weapon, Prop_Send, "m_fEffects") & SKIN_EF_NODRAW) != 0)
	{
		strcopy(why, size, "hidden by the game");
	}
}

/** The weapon in the hands in gold, for others and in first person; no copy shows when it cannot be covered now, or is gold itself. */
void SkinWeapons_Cover(int client)
{
	int weapon = SkinWeapons_Active(client);
	int model = weapon == -1 ? 0 : SkinWeapons_Model(weapon);
	char why[32] = "no weapon";
	if (weapon != -1)
	{
		SkinWeapons_Bare(client, weapon, model, why, sizeof(why));
	}
	int shown = 0;
	int look = why[0] == '\0' && !SkinRobot_IsReal(client, weapon) ? SkinWeapons_Look(weapon, model, shown) : -1;
	SkinWeapons_AimAll(client, g_iWeaponWorld[client], weapon, shown, look, SKIN_COPY_OVER);
	if (!IsFakeClient(client))
	{
		SkinWeapons_AimAll(client, g_iWeaponView[client], weapon, shown, look != -1 && SkinWeapons_HasHands(client) && !SkinBow_Is(weapon) ? SkinWeapons_First(look) : -1, SKIN_COPY_VIEW);
	}
}

/** The copy for `look` (SKIN_WEAPON_*, -1 for none) shows `weapon` with the model of index `model`; the others are not drawn. */
static void SkinWeapons_AimAll(int client, int refs[SKIN_WEAPON_COPIES], int weapon, int model, int look, int flags)
{
	for (int i = 0; i < SKIN_WEAPON_COPIES; i++)
	{
		refs[i] = SkinWeapons_Aim(client, refs[i], i == look ? weapon : -1, model, flags | s_iLookFlags[i], s_iLookItem[i]);
	}
}

/** The copy `ref`, or a new one when it is gone, shows `weapon`; with -1 it is not drawn. Its reference. */
static int SkinWeapons_Aim(int client, int ref, int weapon, int model, int flags, int item)
{
	int copy = EntRefToEntIndex(ref);
	bool live = SkinCopy_Owns(client, copy);
	if (weapon == -1)
	{
		if (live)
		{
			SkinCopy_Show(copy, false);
		}
		return ref;
	}
	if (live && (flags & SKIN_COPY_PAINT) != 0 && !SkinPaint_Fits(copy, weapon, model))
	{
		// Another weapon in this slot: another item, which only a new copy can be.
		SkinCopy_Remove(client, copy);
		live = false;
	}
	if (live)
	{
		SkinCopy_Retarget(client, copy, weapon, model);
	}
	else
	{
		copy = SkinCopy_Make(client, weapon, model, STATUE_GOLD, SKIN_WEAPON_ENDS, flags, item);
		if (copy == -1)
		{
			return INVALID_ENT_REFERENCE;
		}
		ref = EntIndexToEntRef(copy);
	}
	// Not on TF2's own gold: linked, the copy would take its skin from the weapon's item.
	if ((flags & SKIN_COPY_STOCK) == 0 && GetEntPropEnt(copy, Prop_Send, "m_hWeaponAssociatedWith") != weapon)
	{
		SetEntPropEnt(copy, Prop_Send, "m_hWeaponAssociatedWith", weapon);
	}
	SkinCopy_Show(copy, true);
	return ref;
}

/** Another weapon in the hands, one just picked up from the ground too. */
public void SkinWeapons_OnSwitch(int client, int weapon)
{
	if (SkinRobot_On(client))
	{
		SkinRobot_Look(client);
		return;
	}
	if (s_bOff[client] || !SkinWeapons_Dressed(client))
	{
		return;
	}
	int kind = SkinStatue_Kind(client);
	int active = SkinWeapons_Active(client);
	if (active != -1 && (kind != STATUE_GOLD || !SkinWeapons_IsOwnGold(active)))
	{
		SkinCopy_Tint(active, kind);
	}
	if (kind == STATUE_GOLD)
	{
		SkinWeapons_Cover(client);
	}
}

/** A taunt starts or ends. Its item is known a frame after the start. */
void SkinWeapons_OnTaunt(int client)
{
	if (!s_bOff[client] && g_eSkinMode[client] == SkinMode_Golden)
	{
		RequestFrame(Frame_SkinWeaponsTaunt, GetClientUserId(client));
	}
}

public void Frame_SkinWeaponsTaunt(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && !s_bOff[client] && g_eSkinMode[client] == SkinMode_Golden && SkinWeapons_Dressed(client))
	{
		SkinWeapons_Cover(client);
	}
}
