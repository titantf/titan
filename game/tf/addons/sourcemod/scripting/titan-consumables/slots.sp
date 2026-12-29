// titan-consumables: the 8 consumable slots (legacy Command_Consumable,
// Item_Comsumable and the gating of T_Item_Comsumable). Slots are read from
// the items `loadout` snapshot section, counts from `inventory.consumables`.
//
// #41: !c never waits on the backend. The count is the snapshot (loaded on
// connect, refreshed by the revs bridge when the site changes it) minus the
// units this server spent that the snapshot does not show yet. A use is
// queued in the durable outbox (its event id is the idempotency key) and its
// effect runs in the same frame; a refusal gives the unit back to the count.
// Server-side consumables (chests, eggs, Golden Key, quest alter, Party Pack,
// Contract Booster) still wait for the result, which carries their grants.
// The gate's per-item rules are in slots_rules.sp, the emit in slots_emit.sp,
// the panel of !c in slots_menu.sp.

// Slot CONS_PICK (row CONS_SLOTS) is the consumable picked in the inventory
// that is in no slot (#1316): it goes through the same Slots_Use as !c.
#define CONS_PICK (CONS_SLOTS + 1)

char g_sSlotRef[MAXPLAYERS + 1][CONS_PICK][CONS_REF_LEN];
char g_sSlotName[MAXPLAYERS + 1][CONS_PICK][96];
char g_sSlotQuality[MAXPLAYERS + 1][CONS_PICK][24];
char g_sSlotFunction[MAXPLAYERS + 1][CONS_PICK][48];

enum struct ConsumePending
{
	int userid;
	int slot;          // 1..8
	int target;        // reanimate target userid (0 = none)
	char session[80];
	char itemRef[CONS_REF_LEN];
	char func[48];
	char name[96];
	char quality[24];
	char choice[PLATFORM_MAX_PATH]; // the pick of the item's menu: a map, a class or a weather ("" = none)
	int state;         // CONSUME_* below
	float queuedAt;    // GetEngineTime() of the emit (titan-perf.log)
}

#define CONSUME_WAIT      0 // effect runs on the result (server-side items, or lost on a reload)
#define CONSUME_APPLIED   1 // effect ran when it was queued
#define CONSUME_REFUNDING 2 // the effect could not run: store.consume.undelivered was queued

#define CONSUME_WAIT_LOCK 60.0 // TitanEmit_Immediate deadline: a lost result never locks for longer

StringMap g_Pending;   // eventId → ConsumePending
StringMap g_Spent[MAXPLAYERS + 1];    // itemRef → units queued here that the snapshot still counts
StringMap g_Settled[MAXPLAYERS + 1];  // itemRef → of those, applied by the server (gone at the next inventory refresh)
float g_flWaitUntil[MAXPLAYERS + 1];  // a server-side consume of this player awaits its result (#804 pending lock)

void Slots_Init()
{
	g_Pending = new StringMap();
	for (int i = 1; i <= MAXPLAYERS; i++)
	{
		g_Spent[i] = new StringMap();
		g_Settled[i] = new StringMap();
	}
	RegConsoleCmd("sm_c", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_con", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_cons", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_consum", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_consume", Command_Consumable, "Use a consumable: sm_c [1-8]");
	RegConsoleCmd("sm_consumable", Command_Consumable, "Use a consumable: sm_c [1-8]");
}

void Slots_ResetClient(int client)
{
	for (int i = 0; i < CONS_PICK; i++)
	{
		g_sSlotRef[client][i][0] = '\0';
	}
	g_Spent[client].Clear();
	g_Settled[client].Clear();
	g_flWaitUntil[client] = 0.0;
}

/** A unit of `itemRef` was queued (+1) or given back by a refusal (-1). */
void Slots_AddSpent(int client, const char[] itemRef, int units)
{
	int spent = 0;
	g_Spent[client].GetValue(itemRef, spent);
	spent += units;
	if (spent > 0)
	{
		g_Spent[client].SetValue(itemRef, spent);
	}
	else
	{
		g_Spent[client].Remove(itemRef);
	}
}

/** The server applied a queued unit: the next inventory refresh shows it. */
void Slots_Settle(int client, const char[] itemRef)
{
	int settled = 0;
	g_Settled[client].GetValue(itemRef, settled);
	g_Settled[client].SetValue(itemRef, settled + 1);
}

/** A fresh `inventory` section arrived: the applied units are in it now. */
void Slots_OnInventory(int client)
{
	if (g_Settled[client].Size == 0)
	{
		return;
	}
	StringMapSnapshot keys = g_Settled[client].Snapshot();
	char itemRef[CONS_REF_LEN];
	int settled;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, itemRef, sizeof(itemRef));
		settled = 0;
		g_Settled[client].GetValue(itemRef, settled);
		Slots_AddSpent(client, itemRef, -settled);
	}
	delete keys;
	g_Settled[client].Clear();
}

/** The final result of this player's server-side consume arrived (or the player left). */
void Slots_ClearWait(int client)
{
	g_flWaitUntil[client] = 0.0;
}

/** Cache the equipped consumables of a player (on load and on loadout/inventory updates). */
void Slots_Load(int client)
{
	if (!g_bApi || !Cons_IsHuman(client))
	{
		return;
	}
	char fmt[96], base[96], path[128];
	g_cvSlotPath.GetString(fmt, sizeof(fmt));
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		Format(base, sizeof(base), fmt, i + 1);
		Format(path, sizeof(path), "%s.itemRef", base);
		if (!TitanAPI_GetString(client, path, g_sSlotRef[client][i], sizeof(g_sSlotRef[][])))
		{
			g_sSlotRef[client][i][0] = '\0';
			continue;
		}
		Format(path, sizeof(path), "%s.name", base);
		TitanAPI_GetString(client, path, g_sSlotName[client][i], sizeof(g_sSlotName[][]));
		Format(path, sizeof(path), "%s.quality", base);
		TitanAPI_GetString(client, path, g_sSlotQuality[client][i], sizeof(g_sSlotQuality[][]));
		Format(path, sizeof(path), "%s.function", base);
		TitanAPI_GetString(client, path, g_sSlotFunction[client][i], sizeof(g_sSlotFunction[][]));
	}
}

/** Units owned of the item in a slot: the snapshot minus the units spent here that it does not show yet. */
static int Slots_Count(int client, int index)
{
	char path[64];
	Format(path, sizeof(path), "inventory.consumables.%s", g_sSlotRef[client][index]);
	int count = 0, spent = 0;
	TitanAPI_GetInt(client, path, count);
	g_Spent[client].GetValue(g_sSlotRef[client][index], spent);
	return count - spent;
}

public Action Command_Consumable(int client, int args)
{
	if (!Cons_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args > 0)
	{
		char arg[16];
		GetCmdArgString(arg, sizeof(arg));
		TrimString(arg);
		int slot = StringToInt(arg);
		if (slot >= 1 && slot <= CONS_SLOTS && strlen(arg) == 1)
		{
			Slots_Use(client, slot);
		}
		else
		{
			Titan_PrintToChat(client, "Please use a number from 1 to 8 to indicate the consumable slot you want to use, for example !c 1.");
		}
		return Plugin_Handled;
	}
	SlotsMenu_Show(client);
	return Plugin_Handled;
}

static bool Slots_IsAoe(const char[] fn)
{
	return Aoe_IndexOf(fn) != -1;
}

/** Consumables that spawn entities (they need edict room; the rest never do, #39). */
bool Slots_Spawns(const char[] fn)
{
	return Slots_IsAoe(fn) || StrEqual(fn, "Item_MerasmusEgg") || StrEqual(fn, "Item_MonoculusEgg")
		|| StrEqual(fn, "Item_SkeletonHordeEgg") || StrEqual(fn, "Item_HorsemannEgg") || StrEqual(fn, "Item_Pinata")
		|| StrEqual(fn, "Item_MedalShower") || StrEqual(fn, CRUMPKIN_FUNCTION) || StrEqual(fn, ARMAGEDDON_FUNCTION) || Spectacle_Spawns(fn) || StrEqual(fn, "Item_GlowingDust") || LegendEgg_Slot(fn) != 0 || Field_Spawns(fn) || Summon_Is(fn) || StrEqual(fn, ZOMBIEEGG_FUNCTION);
}

/**
 * Legacy gating of T_Item_Comsumable, in the legacy order. Every refusal tells
 * the player why and is logged (#39); "rule" = a game rule, "fault" = ours.
 */
bool Slots_CheckUsable(int client, const char[] fn)
{
	bool boss = Gamemode_IsBossMode();
	bool reanimate = StrEqual(fn, "Item_Reanimate");
	bool alive = IsPlayerAlive(client);
	if (boss && reanimate && Reanimate_TeamLimitReached())
	{
		Cons_Refuse(client, fn, false, "team_cap", "The team has reached the reanimator limit this round.");
	}
	else if (boss && (StrEqual(fn, "Item_PocketRTD") || StrEqual(fn, LUCKYRTD_FUNCTION)))
	{
		Cons_Refuse(client, fn, false, "mode", "You cannot use this item here.");
	}
	else if (boss && reanimate && Reanimate_UsedThisRound(client))
	{
		Cons_Refuse(client, fn, false, "once_per_round", "You can only use this item once per round.");
	}
	else if (boss && Reanimate_IsPending(client))
	{
		Cons_Refuse(client, fn, false, "reanimation_pending", "You have a pending reanimation.");
	}
	else if (alive && reanimate)
	{
		Titan_PrintPlain(client, "\x07FF4040You cannot use this item while alive.");
		Cons_Log(client, fn, "refuse kind=rule reason=alive");
	}
	else if (Gamemode_IsJailbreak())
	{
		Cons_Refuse(client, fn, false, "mode", "You cannot use this item here.");
	}
	else if (Slots_IsAoe(fn) && !alive)
	{
		Cons_Refuse(client, fn, false, "dead", "You cannot use this item while dead.");
	}
	else if (Slots_IsAoe(fn) && Aoe_IsActive(client, fn))
	{
		Cons_Refuse(client, fn, false, "active", "You cannot spawn another one until your previous one wears off.");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && (Gamemode_IsFF2() || Gamemode_IsVSH()) && TF2_GetClientTeam(client) == TFTeam_Blue)
	{
		Cons_Refuse(client, fn, false, "boss", "You cannot use this item as a boss.");
	}
	else if (Gamemode_RespawnEndsVip(client, fn))
	{
		Cons_Refuse(client, fn, false, "vip", "You are the VIP: this item would end that. The item was not consumed.");
	}
	else if (Gamemode_RespawnEndsGiant(client, fn))
	{
		Cons_Refuse(client, fn, false, "giant", "You are the giant robot: this item would end that. The item was not consumed.");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && Player_IsTeleporting(client))
	{
		Cons_Refuse(client, fn, false, "teleporting", "You are already phasing away..");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && alive && GetEntPropEnt(client, Prop_Send, "m_hGroundEntity") == -1)
	{
		Cons_Refuse(client, fn, false, "airborne", "You must be on the ground to use this.");
	}
	else if (StrEqual(fn, "Item_SpaceWarp") && !alive)
	{
		Cons_Refuse(client, fn, false, "dead", "You must be alive to use this.");
	}
	else if (Slots_Spawns(fn) && !Cons_CanSpawnEntity(client))
	{
		// told and logged by the entity-limit check (Slots_Use already tried to make room)
	}
	else if (!Slots_IgnoresRound(fn) && (reanimate || !Gamemode_IsDodgeball()) && !Gamemode_IsRoundActive())
	{
		if (Gamemode_HasNoRounds())
		{
			Cons_Refuse(client, fn, false, "mode", "This item does not work in this game mode. The item was not consumed.");
		}
		else if (!Slender_RefuseRound(client, fn))
		{
			Cons_Refuse(client, fn, false, "round_not_running", "You cannot use consumables while a round is not running.");
		}
	}
	else if (Slots_BridgeMissing(fn))
	{
		Cons_Refuse(client, fn, true, "bridge_missing", "This item needs a game mode plugin that is not running on this server right now. The item was not consumed.");
		LogError("%s cannot be used: its bridge plugin is not loaded on this server", fn);
	}
	else if (!Results_IsKnownFunction(fn))
	{
		Cons_Refuse(client, fn, true, "unknown_item", "This server does not know this item yet (it needs a plugin update). The item was not consumed.");
		LogError("%s cannot be used: titan-consumables does not know this function", fn);
	}
	else if (!Slots_ModeAllows(fn))
	{
		Cons_Refuse(client, fn, false, "mode", "This item is not meant to be used here. The item was not consumed.");
	}
	else if ((StrEqual(fn, "Item_Nuke") || StrEqual(fn, "Item_DudNuke") || StrEqual(fn, ARMAGEDDON_FUNCTION)) && Nuke_CooldownLeft() > 0)
	{
		Nuke_PrintCooldown(client);
		Cons_Log(client, fn, "refuse kind=rule reason=cooldown");
	}
	else if (StrEqual(fn, "Item_ThanosSnap") && World_SnapUsed())
	{
		Cons_Refuse(client, fn, false, "snap_used", "Thanos Snap was already used on this map. The item was not consumed.");
	}
	else if (Slots_CheckBatch(client, fn))
	{
		return true;
	}
	else
	{
		Cons_Log(client, fn, "refuse kind=rule reason=item_rule"); // the item's own check told the player
	}
	return false;
}

/** The menu of a slot was answered: the slot still holds `fn`, owned, and usable now. */
bool Slots_StillUsable(int client, int slot, const char[] fn)
{
	if (slot < 1 || slot > CONS_PICK || !Cons_IsHuman(client))
	{
		return false;
	}
	int index = slot - 1;
	if (!StrEqual(g_sSlotFunction[client][index], fn) || Slots_Count(client, index) <= 0)
	{
		Cons_Refuse(client, fn, false, "slot_changed", "You no longer have this item in that slot.");
		return false;
	}
	return Slots_CheckUsable(client, fn);
}

/**
 * The Emote Spray is a spray can, not a use-up item: the server never takes it
 * as a consumable (it is not in CONSUMABLE_FUNCTIONS), so using it only opens
 * titan-effects' spray menu and spends nothing. It was refused as unknown (#39).
 */
static void Slots_OpenSprays(int client)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanEffects_ShowSprayMenu") != FeatureStatus_Available)
	{
		Cons_Refuse(client, "Item_EmoteSpray", true, "bridge_missing", "Sprays are not running on this server right now. The item was not consumed.");
		return;
	}
	TitanEffects_ShowSprayMenu(client);
	Cons_Log(client, "Item_EmoteSpray", "use path=menu");
}

/** Use the consumable in `slot` (1..8, or CONS_PICK): gate locally, then emit `store.consume`. */
void Slots_Use(int client, int slot, bool roomRetried = false)
{
	int index = slot - 1;
	if (g_sSlotRef[client][index][0] == '\0')
	{
		Cons_Refuse(client, "", false, "empty_slot", "You do not have any items equipped in this slot.");
		return;
	}
	if (Slots_Count(client, index) <= 0)
	{
		char many[96];
		Titan_Plural(g_sSlotName[client][index], many, sizeof(many));
		Cons_Refuse(client, g_sSlotFunction[client][index], false, "none_left", "You do not have any %s.", many);
		return;
	}
	if (StrEqual(g_sSlotFunction[client][index], "Item_EmoteSpray"))
	{
		Slots_OpenSprays(client);
		return;
	}
	if (!roomRetried && Slots_Spawns(g_sSlotFunction[client][index]) && !Cons_HasRoom())
	{
		// Near the edict limit: clear clutter, then try once more when the engine can reuse the edicts (#39).
		int freed = Cons_FreeRoom();
		char what[48];
		Format(what, sizeof(what), "room freed=%d", freed);
		Cons_Log(client, g_sSlotFunction[client][index], what);
		if (freed > 0)
		{
			Titan_PrintPlain(client, "Making room on the server for your item...");
			CreateTimer(1.1, Timer_SlotsRoomRetry, (GetClientUserId(client) << 4) | slot, TIMER_FLAG_NO_MAPCHANGE);
			return;
		}
	}
	if (!Slots_CheckUsable(client, g_sSlotFunction[client][index]))
	{
		return;
	}
	if (!FailChance_Shown(client, slot))
	{
		return; // #310: told the chance to fail, the next use goes on
	}
	if (Slots_OpenChoice(client, slot, g_sSlotFunction[client][index]))
	{
		return;
	}
	if (StrEqual(g_sSlotFunction[client][index], TOURTICKET_FUNCTION))
	{
		TourTicket_Arm(client, Slots_WireSlot(slot), g_sSlotRef[client][index], g_sSlotName[client][index], g_sSlotQuality[client][index]);
		return;
	}
	Slots_Emit(client, slot, 0);
}

/**
 * titan-items' inventory "Use" button (forward TitanItems_OnItemUse) on a
 * consumable (#1149): the item goes through the same Slots_Use as !c (same
 * gate, cooldowns, mode rules and refusal lines). An equipped item is used
 * from its slot; one in no slot from the pick slot (#1316): slots are only a
 * shortcut. Each press writes one server log line with the result.
 */
public Action TitanItems_OnItemUse(int client, const char[] inventoryId, const char[] itemRef, const char[] type, const char[] itemFunction)
{
	if (!Cons_IsHuman(client) || StrContains(type, "Consumable", false) == -1)
	{
		return Plugin_Continue;
	}
	int slot = Slots_Holding(client, itemRef, itemFunction);
	if (slot == 0)
	{
		slot = Slots_Pick(client, itemRef, itemFunction);
	}
	Cons_Log(client, itemFunction, slot <= CONS_SLOTS ? "inventory use" : "inventory use unequipped");
	g_sConsLastLog[0] = '\0';
	Slots_Use(client, slot);
	LogMessage("Inventory Use: %L used %s (%s, %s): %s", client, g_sSlotName[client][slot - 1], itemFunction,
		slot <= CONS_SLOTS ? "from its slot" : "in no slot", g_sConsLastLog[0] != '\0' ? g_sConsLastLog : "choice menu opened");
	return Plugin_Handled;
}

/** Put an inventory item that is in no slot in the pick slot; its name and quality come from titan-items. */
static int Slots_Pick(int client, const char[] itemRef, const char[] itemFunction)
{
	int index = CONS_PICK - 1;
	strcopy(g_sSlotRef[client][index], sizeof(g_sSlotRef[][]), itemRef);
	strcopy(g_sSlotFunction[client][index], sizeof(g_sSlotFunction[][]), itemFunction);
	if (GetFeatureStatus(FeatureType_Native, "TitanItems_GetUsedItem") != FeatureStatus_Available
		|| !TitanItems_GetUsedItem(client, g_sSlotName[client][index], sizeof(g_sSlotName[][]), g_sSlotQuality[client][index], sizeof(g_sSlotQuality[][])))
	{
		int start = StrContains(itemFunction, "Item_") == 0 ? 5 : 0; // "Item_Nuke" reads "Nuke"
		strcopy(g_sSlotName[client][index], sizeof(g_sSlotName[][]), itemFunction[start]);
		strcopy(g_sSlotQuality[client][index], sizeof(g_sSlotQuality[][]), "Common");
	}
	return CONS_PICK;
}

/** The slot sent with `store.consume` (1..8). The pick slot sends 1: the server's unequip matches the item id too, so it empties nothing. */
int Slots_WireSlot(int slot)
{
	return slot > CONS_SLOTS ? 1 : slot;
}

/** The slot (1..8) that holds this item by item id (by function only without one, so another variant is never used); 0 when none. */
static int Slots_Holding(int client, const char[] itemRef, const char[] itemFunction)
{
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		if (itemRef[0] != '\0' && StrEqual(g_sSlotRef[client][i], itemRef, false))
		{
			return i + 1;
		}
	}
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		if (itemRef[0] == '\0' && itemFunction[0] != '\0' && g_sSlotRef[client][i][0] != '\0' && StrEqual(g_sSlotFunction[client][i], itemFunction))
		{
			return i + 1;
		}
	}
	return 0;
}

public Action Timer_SlotsRoomRetry(Handle timer, int data)
{
	int client = GetClientOfUserId(data >> 4);
	if (Cons_IsHuman(client))
	{
		Slots_Use(client, data & 15, true);
	}
	return Plugin_Stop;
}
