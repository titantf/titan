// titan-cosmetics: weapons under a statue skin, Golden or Ice
// (titantf/titan#1549, skin_statue.sp).
//
// Golden: every weapon gets the gold tint, and the one in the hands is drawn in
// real gold: a copy (skin_copy.sp) over it that others see, and one on the
// player's hands in first person. The weapon itself is never hidden: it draws
// the muzzle flash, the beam and the whole first person view. A weapon switch
// points the same copies at the next weapon, so a player costs 2 entities, a bot
// 1. The copies are not drawn while there is nothing to cover: a weapon that
// cannot be covered cleanly (SkinWeapons_Fits), a weapon the game hides (a stun),
// an item taunt. Those keep the tint alone, so two shapes never show at once.
// A look a few times a second keeps up with a bottle that breaks, a bitten
// sandvich and a stun; no event tells of those.
//
// Ice: no stock item carries the ice material, so weapons get the tint of the
// hats and no entity. The game does not tint the first person view: it stays.
//
// "Skin Covers Weapons" in !skins (setting skinWeapons, on for everyone): off,
// the weapons keep their own look.

#define SKIN_WEAPON_SLOTS 6
#define SKIN_WEAPON_ENDS (SKIN_END_ALWAYS | SKIN_END_SWITCH)
#define SKIN_WEAPON_LOOK_SECONDS 0.2
/** Loch-n-Load: the one grenade launcher without a drum that turns. */
#define SKIN_ITEM_LOCH_N_LOAD 308

/** The player turned "Skin Covers Weapons" off. */
static bool s_bOff[MAXPLAYERS + 1];
/** The copy others see, and the one the player sees in first person. */
static int s_iWorld[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iView[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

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
	s_iWorld[client] = INVALID_ENT_REFERENCE;
	s_iView[client] = INVALID_ENT_REFERENCE;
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
		SkinWeapons_Cover(client);
	}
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
	// Weapons that are worn, and what hangs on a weapon (a Botkiller's head, festive lights).
	static const char worn[][] = { "tf_wearable", "tf_wearable_vm", "tf_wearable_demoshield", "tf_wearable_razorback" };
	for (int i = 0; i < sizeof(worn); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, worn[i])) != -1)
		{
			if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && !SkinCopy_Owns(client, entity)
				&& (i >= 2 || SkinCovers_IsWeapon(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"))
					|| GetEntPropEnt(entity, Prop_Send, "m_hWeaponAssociatedWith") != -1))
			{
				SetEntityRenderMode(entity, RENDER_NORMAL);
				SetEntityRenderColor(entity, r, g, b, 255);
			}
		}
	}
}

/** The weapon in the hands, or -1. */
static int SkinWeapons_Active(int client)
{
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	return Titan_IsValidEnt(weapon) && HasEntProp(weapon, Prop_Send, "m_iWorldModelIndex") ? weapon : -1;
}

/** The model others see of `weapon`: another plugin's, else its own. Below 1: none that can be named here. */
static int SkinWeapons_Model(int weapon)
{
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

/**
 * A copy lies exactly over `weapon`. Not on a weapon whose parts the player's own game moves: the copy
 * stands still, so both shapes would show. That is a barrel or drum that turns (miniguns, grenade
 * launchers), the Dragon's Fury's slide, the charge in an Ubersaw or Vita-Saw and a Caber that blew up.
 */
static bool SkinWeapons_Fits(int weapon)
{
	char name[64];
	GetEntityClassname(weapon, name, sizeof(name));
	int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	if (StrEqual(name, "tf_weapon_minigun") || StrEqual(name, "tf_weapon_rocketlauncher_fireball"))
	{
		return false;
	}
	if (StrEqual(name, "tf_weapon_grenadelauncher"))
	{
		return item == SKIN_ITEM_LOCH_N_LOAD;
	}
	if (StrEqual(name, "tf_weapon_bonesaw"))
	{
		return item != 37 && item != 173 && item != 1003;
	}
	return !StrEqual(name, "tf_weapon_stickbomb") || GetEntProp(weapon, Prop_Send, "m_iDetonated") == 0;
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

/** The weapon in the hands in gold metal, for others and in first person; no copy shows when it cannot be covered now. */
static void SkinWeapons_Cover(int client)
{
	int weapon = SkinWeapons_Active(client);
	int model = weapon == -1 ? 0 : SkinWeapons_Model(weapon);
	bool cover = model > 0 && !SkinWeapons_Stowed(client) && SkinWeapons_Fits(weapon)
		&& (GetEntProp(weapon, Prop_Send, "m_fEffects") & SKIN_EF_NODRAW) == 0;
	s_iWorld[client] = SkinWeapons_Aim(client, s_iWorld[client], cover ? weapon : -1, model, SKIN_COPY_OVER);
	if (!IsFakeClient(client))
	{
		s_iView[client] = SkinWeapons_Aim(client, s_iView[client], cover && SkinWeapons_HasHands(client) ? weapon : -1, model, SKIN_COPY_VIEW);
	}
}

/** The copy `ref`, or a new one when it is gone, shows `weapon`; with -1 it is not drawn. Its reference. */
static int SkinWeapons_Aim(int client, int ref, int weapon, int model, int flags)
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
	if (live)
	{
		SkinCopy_Retarget(client, copy, weapon, model);
	}
	else
	{
		copy = SkinCopy_Make(client, weapon, model, STATUE_GOLD, SKIN_WEAPON_ENDS, flags);
		if (copy == -1)
		{
			return INVALID_ENT_REFERENCE;
		}
		ref = EntIndexToEntRef(copy);
	}
	if (GetEntPropEnt(copy, Prop_Send, "m_hWeaponAssociatedWith") != weapon)
	{
		SetEntPropEnt(copy, Prop_Send, "m_hWeaponAssociatedWith", weapon);
	}
	SkinCopy_Show(copy, true);
	return ref;
}

/** Another weapon in the hands, one just picked up from the ground too. */
public void SkinWeapons_OnSwitch(int client, int weapon)
{
	if (s_bOff[client] || !SkinWeapons_Dressed(client))
	{
		return;
	}
	int kind = SkinStatue_Kind(client);
	int active = SkinWeapons_Active(client);
	if (active != -1)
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

/** The copy `ref` draws `weapon` in gold metal. */
static bool SkinWeapons_IsCovered(int client, int ref, int weapon)
{
	int copy = EntRefToEntIndex(ref);
	return SkinCopy_Owns(client, copy) && SkinCopy_IsShown(copy) && GetEntPropEnt(copy, Prop_Send, "m_hWeaponAssociatedWith") == weapon
		&& SkinCopy_IsGold(copy, SkinWeapons_Model(weapon));
}

/** The weapon in the hands looks like the statue `kind`, as the switch asks. `text` says how, for the log. */
bool SkinWeapons_Shows(int client, int kind, char[] text, int size)
{
	int weapon = SkinWeapons_Active(client);
	if (weapon == -1)
	{
		strcopy(text, size, "no weapon in the hands");
		return false;
	}
	char name[64];
	GetEntityClassname(weapon, name, sizeof(name));
	if (s_bOff[client])
	{
		FormatEx(text, size, "%s in its own look (switched off)", name);
		return true;
	}
	int color[4];
	GetEntityRenderColor(weapon, color[0], color[1], color[2], color[3]);
	bool tinted = color[0] == g_iStatueTint[kind][0] && color[1] == g_iStatueTint[kind][1] && color[2] == g_iStatueTint[kind][2];
	bool gold = kind == STATUE_GOLD && SkinWeapons_IsCovered(client, s_iWorld[client], weapon);
	bool first = kind == STATUE_GOLD && SkinWeapons_IsCovered(client, s_iView[client], weapon);
	bool tintOnly = kind != STATUE_GOLD || !SkinWeapons_Fits(weapon);
	FormatEx(text, size, "%s %s%s%s", name, tinted ? "tinted" : "NOT tinted",
		gold ? ", in gold metal" : kind == STATUE_GOLD && tintOnly ? ", no metal on moving parts" : "", first ? ", in first person too" : "");
	return tinted && color[3] == 255 && gold == !tintOnly;
}

/** No copy is left and every weapon shows in full: nothing of a statue skin is on them. */
bool SkinWeapons_Clean(int client)
{
	int color[4];
	for (int slot = 0; slot < SKIN_WEAPON_SLOTS; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (!Titan_IsValidEnt(weapon))
		{
			continue;
		}
		GetEntityRenderColor(weapon, color[0], color[1], color[2], color[3]);
		if (color[0] != g_Cos[client].bodyR || color[1] != g_Cos[client].bodyG || color[2] != g_Cos[client].bodyB || color[3] != 255)
		{
			return false;
		}
	}
	return !SkinCopy_Any(client);
}
