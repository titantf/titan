// A weapon of ours stays in the player's hands when TF2 hands out their kit
// again (titantf/titan#7007). Shared by titan-robotweapons, titan-legends and
// titan-tf2loadout.
//
// Every upgrade bought in Mann vs. Machine, a resupply and a spawn run TF2's
// CTFPlayer::Regenerate. It looks at each weapon and wearable the player has,
// asks CTFPlayer::ItemsMatch whether that is the one of their own TF2 loadout,
// takes away what is not and gives their own. So our weapon went at every
// upgrade and came back a moment later, in turns with TF2's. Here the plugin
// that gave a weapon answers that question for it: it is the right one while the
// plugin still wants it there, and it is not once the player picked another.
//
// What the plugin does:
//   TitanKeep_Start(judge)   once; `judge(client)` calls TitanKeep_Say for each
//                            thing it gave that the player still has.
//   TitanKeep_Begin(client)  first thing in post_inventory_application: what is
//                            still missing is given there and then (no timer), so
//                            TF2's weapon is never sent to anybody.
//   TitanKeep_BackInHands    after weapons were given: the slot that was out is out again.
// A plugin says nothing about the things of another: who gets a slot is decided
// by what each of them claims (TitanLegends_KitSlots, TitanRobotWeapons_KitSlots).
#if defined _titan_keep_weapon_included
 #endinput
#endif
#define _titan_keep_weapon_included

#include <dhooks>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/tf2>

// tf_econ_data (vendored; no include in the repo), optional.
native int TF2Econ_GetItemLoadoutSlot(int defindex, TFClassType playerClass);

/** From the start of TF2's item (CEconItemView) to its item number. */
#define TITANKEEP_ITEM_NUMBER 4
/** Things of one plugin a player has on at once: weapons, what is worn with them, hats. */
#define TITANKEEP_MAX 16
/** EFL_KILLME: the thing is gone at the end of this frame. */
#define TITANKEEP_KILLED 1

/** Say (TitanKeep_Say) which of the things you gave this player are still right. */
typedef TitanKeepJudge = function void (int client);

static DynamicDetour s_hKeepDetour;
static TitanKeepJudge s_fnKeepJudge;
/* The kit TF2 hands out now: whose, in which tick, and what was said about it. */
static int s_iKeepClient;
static int s_iKeepTick;
static int s_iKeepCount;
static Address s_KeepItem[TITANKEEP_MAX];
static int s_iKeepSlot[TITANKEEP_MAX];
static bool s_bKeep[TITANKEEP_MAX];
/* The slot of the weapon that was out when the kit began, -1 none. */
static int s_iKeepOut;
/* It is an upgrade or a resupply, no spawn. */
static bool s_bKeepRefill;

/** In AskPluginLoad2. */
stock void TitanKeep_MarkOptional()
{
	MarkNativeAsOptional("TF2Econ_GetItemLoadoutSlot");
}

/** False when TF2's question can not be answered (gamedata): the weapons are then made again at every kit, in the same frame. */
stock bool TitanKeep_Start(TitanKeepJudge judge)
{
	s_fnKeepJudge = judge;
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		s_hKeepDetour = DynamicDetour.FromConf(conf, "CTFPlayer::ItemsMatch");
		delete conf;
	}
	if (s_hKeepDetour == null || !s_hKeepDetour.Enable(Hook_Pre, TitanKeep_OnItemsMatch))
	{
		LogError("CTFPlayer::ItemsMatch is not there (tf2.titan.txt): custom weapons are made again at every upgrade and resupply");
		return false;
	}
	return true;
}

/** The player has this weapon or wearable on, and nothing took it away in this frame. */
stock bool TitanKeep_Stands(int client, int entity)
{
	return entity > MaxClients && IsValidEntity(entity) && HasEntProp(entity, Prop_Send, "m_hOwnerEntity")
		&& GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client
		&& !(GetEntProp(entity, Prop_Data, "m_iEFlags") & TITANKEEP_KILLED);
}

/** As TitanKeep_Stands, for the reference kept of it: the entity, -1 when they do not have it any more. */
stock int TitanKeep_Standing(int client, int ref)
{
	int entity = ref == INVALID_ENT_REFERENCE ? INVALID_ENT_REFERENCE : EntRefToEntIndex(ref);
	return entity != INVALID_ENT_REFERENCE && TitanKeep_Stands(client, entity) ? entity : -1;
}

/** In the judge: a thing of ours stays (`keep`), or goes with this kit. */
stock void TitanKeep_Say(int client, int entity, bool keep)
{
	char netClass[64];
	if (s_iKeepCount >= TITANKEEP_MAX || !TitanKeep_Stands(client, entity) || !GetEntityNetClass(entity, netClass, sizeof(netClass)))
	{
		return;
	}
	int offset = FindSendPropInfo(netClass, "m_iItemDefinitionIndex");
	if (offset <= 0)
	{
		return;
	}
	s_KeepItem[s_iKeepCount] = GetEntityAddress(entity) + view_as<Address>(offset - TITANKEEP_ITEM_NUMBER);
	s_iKeepSlot[s_iKeepCount] = TitanKeep_LoadoutSlot(client, GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"));
	s_bKeep[s_iKeepCount++] = keep;
}

/** The slot of TF2's loadout an item is for, for the class they play; -1 = none or not known. */
static stock int TitanKeep_LoadoutSlot(int client, int defindex)
{
	return GetFeatureStatus(FeatureType_Native, "TF2Econ_GetItemLoadoutSlot") == FeatureStatus_Available
		? TF2Econ_GetItemLoadoutSlot(defindex, TF2_GetPlayerClass(client)) : -1;
}

/** The kit begins: what does the plugin say about the things this player has? */
static stock void TitanKeep_Ask(int client)
{
	s_iKeepClient = client;
	s_iKeepTick = GetGameTickCount();
	s_iKeepCount = 0;
	s_iKeepOut = TitanKeep_SlotOut(client);
	s_bKeepRefill = TitanKeep_Regenerates(client);
	Call_StartFunction(null, s_fnKeepJudge);
	Call_PushCell(client);
	Call_Finish();
}

/**
 * bool CTFPlayer::ItemsMatch(TFPlayerClassData_t *, CEconItemView *pCur, CEconItemView *pNew, CTFWeaponBase *):
 * the thing they have (pCur) is the one their loadout has (pNew) in its slot.
 */
public MRESReturn TitanKeep_OnItemsMatch(int client, DHookReturn ret, DHookParam params)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return MRES_Ignored;
	}
	if (s_iKeepClient != client || s_iKeepTick != GetGameTickCount())
	{
		TitanKeep_Ask(client);
	}
	if (s_iKeepCount == 0)
	{
		return MRES_Ignored;
	}
	Address have = view_as<Address>(params.Get(2));
	for (int i = 0; i < s_iKeepCount; i++)
	{
		if (s_KeepItem[i] != have)
		{
			continue;
		}
		bool match = false;
		if (s_bKeep[i])
		{
			Address own = view_as<Address>(params.Get(3));
			if (own == Address_Null)
			{
				return MRES_Ignored;
			}
			int number = LoadFromAddress(own + view_as<Address>(TITANKEEP_ITEM_NUMBER), NumberType_Int16) & 0xFFFF;
			// No number: they have nothing of their own there (a place for a hat), so ours is in nobody's way.
			match = number == 0xFFFF || TitanKeep_SameSlot(s_iKeepSlot[i], TitanKeep_LoadoutSlot(client, number));
		}
		ret.Value = match;
		return MRES_Supercede;
	}
	return MRES_Ignored;
}

/** Two slots of TF2's loadout are the same place. A hat fits in each of the three places for one. */
static stock bool TitanKeep_SameSlot(int ours, int theirs)
{
	return ours != -1 && (ours == theirs || (TitanKeep_IsHatSlot(ours) && TitanKeep_IsHatSlot(theirs)));
}

static stock bool TitanKeep_IsHatSlot(int slot)
{
	return slot == 7 || slot == 8 || slot == 10;
}

static stock bool TitanKeep_Regenerates(int client)
{
	return HasEntProp(client, Prop_Send, "m_bRegenerating") && GetEntProp(client, Prop_Send, "m_bRegenerating") != 0;
}

/** The kit TF2 hands this player now is an upgrade or a resupply, and no new life. */
stock bool TitanKeep_IsRefill(int client)
{
	return s_iKeepClient == client && s_iKeepTick == GetGameTickCount() ? s_bKeepRefill : TitanKeep_Regenerates(client);
}

/**
 * First thing in post_inventory_application: this kit is over, the next one is
 * asked about anew. Returns the slot that belongs in their hands (for
 * TitanKeep_BackInHands): with an upgrade or a resupply the one that was out when
 * the kit began, as TF2 took another when that weapon went; else the one TF2 chose.
 */
stock int TitanKeep_Begin(int client)
{
	int out = -1;
	if (s_iKeepClient == client && s_iKeepTick == GetGameTickCount())
	{
		if (s_bKeepRefill)
		{
			out = s_iKeepOut;
		}
		s_iKeepClient = 0;
	}
	return out != -1 ? out : TitanKeep_SlotOut(client);
}

/** The slot (0 to 2) of the weapon in their hands now, -1 for none of those. */
stock int TitanKeep_SlotOut(int client)
{
	int active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	for (int slot = 0; active > MaxClients && slot <= 2; slot++)
	{
		if (GetPlayerWeaponSlot(client, slot) == active)
		{
			return slot;
		}
	}
	return -1;
}

/** After weapons were given: the one of `slot` is in their hands. One that stayed there is not drawn again. */
stock void TitanKeep_BackInHands(int client, int slot)
{
	if (slot != -1 && TitanKeep_SlotOut(client) != slot)
	{
		Titan_SwitchToSlot(client, slot);
	}
}
