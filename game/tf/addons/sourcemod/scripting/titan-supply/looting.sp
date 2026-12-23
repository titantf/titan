// Hold-[RELOAD] looting (legacy OnPlayerRunCmd part of titan/event.sp and the
// Timer_Pickup*/Timer_Search* timers), the loot hint panel (Timer_LootPanel)
// and the supply drop camera (hold M2 + M3). Taking damage cancels a supply
// chest search (owner seq 2085, Looting_CancelsOnDamage). Loot sounds are
// heard only by players with `lootSounds` on (Util_LootSound).

#define LOOT_NONE 0
#define LOOT_FRAGMENT 1
#define LOOT_ITEMDROP 2
#define LOOT_SUPPLYCHEST 3
#define LOOT_FAUCET 4
#define LOOT_ODDITY 5

#define LOOTING_CANCEL_NOTICE 1.5

int g_iLootKind[MAXPLAYERS + 1];
/** Engine time (keeps counting across map changes) until which the loot panel leaves the "cancelled" notice on screen. */
float g_flLootCancelNotice[MAXPLAYERS + 1];
/** Third person for looting / the drop camera (#1043), and whether the player had it on before either started. */
bool g_bLootCamera[MAXPLAYERS + 1];
bool g_bCameraWasOn[MAXPLAYERS + 1];
/** The one live Timer_Looting of each player; an older timer stops itself. */
Handle g_hLootTimer[MAXPLAYERS + 1];

void Looting_Init()
{
	CreateTimer(0.3, Timer_LootPanel, _, TIMER_REPEAT);
	HookEvent("player_hurt", Event_LootingHurt);
	HookEvent("player_death", Event_LootingStop);
	HookEvent("player_spawn", Event_LootingStop);
	HookEvent("player_team", Event_LootingStop);
	HookEvent("teamplay_round_win", Event_LootingRoundEnd, EventHookMode_PostNoCopy);
}

void Looting_Reset(int client)
{
	g_iPickupItem[client] = INVALID_ENT_REFERENCE;
	g_flPickupTime[client] = 0.0;
	g_iLootKind[client] = LOOT_NONE;
	g_iLastButtons[client] = 0;
	g_bViewingDrop[client] = false;
	g_flLootCancelNotice[client] = 0.0;
	g_bLootCamera[client] = false;
	g_bCameraWasOn[client] = false;
	g_hLootTimer[client] = null;
	g_flFragmentReady[client] = 0.0;
}

/** Called before looting or the drop camera turns third person on: remember the player's own camera. */
static void Looting_CameraCapture(int client)
{
	if (!g_bLootCamera[client] && !g_bViewingDrop[client])
	{
		g_bCameraWasOn[client] = g_bThirdPerson[client] || GetEntProp(client, Prop_Send, "m_nForceTauntCam") != 0;
	}
}

/** Once neither looting nor the drop camera needs it, back to first person unless the player chose third person. */
static void Looting_CameraRestore(int client)
{
	if (!g_bLootCamera[client] && !g_bViewingDrop[client] && !g_bCameraWasOn[client] && !g_bThirdPerson[client]
		&& IsClientInGame(client))
	{
		Util_SetThirdPerson(client, false);
	}
}

static void Looting_CameraOn(int client)
{
	Looting_CameraCapture(client);
	g_bLootCamera[client] = true;
	Util_SetThirdPerson(client, true);
}

static void Looting_CameraOff(int client)
{
	if (g_bLootCamera[client])
	{
		g_bLootCamera[client] = false;
		Looting_CameraRestore(client);
	}
}

/** Hold M2 + M3: watch the supply drop from its own position. */
static void Looting_DropViewOn(int client, int drop)
{
	Looting_CameraCapture(client);
	g_bViewingDrop[client] = true;
	SetClientViewEntity(client, drop);
	SetEntityMoveType(client, MOVETYPE_NONE);
	Util_SetThirdPerson(client, true);
}

static void Looting_DropViewOff(int client)
{
	if (!g_bViewingDrop[client])
	{
		return;
	}
	g_bViewingDrop[client] = false;
	if (!IsClientInGame(client))
	{
		return;
	}
	SetClientViewEntity(client, client);
	if (IsPlayerAlive(client) && GetEntityMoveType(client) == MOVETYPE_NONE)
	{
		SetEntityMoveType(client, MOVETYPE_WALK);
	}
	Looting_CameraRestore(client);
}

/** Stop a loot in progress and the drop camera, and give the player their own view back. */
void Looting_Stop(int client)
{
	if (g_iLootKind[client] != LOOT_NONE)
	{
		Looting_StopSounds(client, g_iLootKind[client]);
	}
	g_flPickupTime[client] = 0.0;
	g_iPickupItem[client] = INVALID_ENT_REFERENCE;
	g_iLootKind[client] = LOOT_NONE;
	g_hLootTimer[client] = null;
	Looting_DropViewOff(client);
	Looting_CameraOff(client);
}

/** Death, respawn (class change) and team change end any loot and the drop camera. */
public void Event_LootingStop(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client) && !IsFakeClient(client))
	{
		Looting_Stop(client);
	}
}

public void Event_LootingRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Looting_StopAll();
}

/** Round end and plugin unload (a plugin update loads at map change): nobody stays in the loot camera. */
void Looting_StopAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			Looting_Stop(client);
		}
	}
}

static void Looting_TargetName(int entity, char[] name, int maxlen)
{
	name[0] = '\0';
	if (entity > 0 && IsValidEntity(entity) && HasEntProp(entity, Prop_Data, "m_iName"))
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, maxlen);
	}
}

static int Looting_KindOf(int client, int target, float &seconds)
{
	char name[64];
	Looting_TargetName(target, name, sizeof(name));
	if (StrContains(name, "FloorLoot_SupplyDrop_Fragment") != -1)
	{
		seconds = LOOTING_TIME_FRAGMENT;
		return LOOT_FRAGMENT;
	}
	if (StrContains(name, "FloorLoot_ItemDrop") != -1)
	{
		seconds = LOOTING_TIME_FRAGMENT;
		return LOOT_ITEMDROP;
	}
	if (StrContains(name, "RareSpawn_SupplyChest") != -1)
	{
		seconds = LOOTING_TIME_SUPPLYCHEST;
		return LOOT_SUPPLYCHEST;
	}
	if (StrContains(name, "RareSpawn_SupplyFaucet") != -1)
	{
		seconds = Faucet_LootSeconds(target);
		return LOOT_FAUCET;
	}
	if (StrContains(name, "Oddity_") != -1 && g_hOddityPicked[client].FindValue(EntIndexToEntRef(target)) == -1)
	{
		seconds = LOOTING_TIME_ODDITY;
		return LOOT_ODDITY;
	}
	return LOOT_NONE;
}

/** Start/stop sounds and animations of a loot kind (legacy per-kind branches). */
static void Looting_Begin(int client, int kind)
{
	switch (kind)
	{
		case LOOT_ITEMDROP:
		{
			Util_StopSound(client, "ui/item_gift_wrap_unwrap.wav");
			Util_LootSound("ui/item_gift_wrap_unwrap.wav", client);
			Util_PlayAnimation(client, "crouch_ITEM1");
		}
		case LOOT_SUPPLYCHEST:
		{
			Util_StopSound(client, "ui/item_open_crate.wav");
			Util_LootSound("ui/item_open_crate.wav", client);
			Util_PlayAnimation(client, "competitive_loserstate_idle");
		}
		case LOOT_FAUCET:
		{
			Util_StopSound(client, "misc/hologram_start.wav");
			Util_LootSound("misc/hologram_start.wav", client);
			Util_PlayAnimation(client, "taunt_cyoa_PDA_idle");
		}
		case LOOT_ODDITY:
		{
			Util_PlayAnimation(client, "taunt_cyoa_PDA_idle");
		}
		default:
		{
			Util_PlayAnimation(client, "crouch_ITEM1");
		}
	}
}

static void Looting_StopSounds(int client, int kind)
{
	switch (kind)
	{
		case LOOT_ITEMDROP:
		{
			Util_StopSound(client, "ui/item_gift_wrap_unwrap.wav");
		}
		case LOOT_SUPPLYCHEST:
		{
			Util_StopSound(client, "ui/item_open_crate.wav");
		}
		case LOOT_FAUCET:
		{
			Util_StopSound(client, "misc/hologram_start.wav");
		}
	}
}

static void Looting_Release(int client)
{
	Looting_Stop(client);
	if (IsPlayerAlive(client))
	{
		Util_PlayAnimation(client, "stand_MELEE");
	}
}

/**
 * Loot kinds that taking damage cancels. Owner seq 2085 asked for supply
 * chests only: fragments, item drops and oddities take a few seconds at most,
 * and a faucet is a team objective broken by one player for the whole team.
 */
static bool Looting_CancelsOnDamage(int kind)
{
	return kind == LOOT_SUPPLYCHEST;
}

/**
 * player_hurt: any health loss cancels a supply chest search, whatever the
 * source (enemy, own rockets, fall, afterburn, bleed, world). Fully blocked
 * hits (uber, friendly fire off) lose no health and never get here.
 * The timer sees LOOT_NONE on its next tick and stops; the player has to let
 * go of [RELOAD] and press it again to restart the full search.
 */
public void Event_LootingHurt(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client <= 0 || event.GetInt("damageamount") <= 0 || !Looting_CancelsOnDamage(g_iLootKind[client]))
	{
		return;
	}
	Looting_Release(client);
	if (event.GetInt("health") <= 0)
	{
		return;
	}
	g_flLootCancelNotice[client] = GetEngineTime() + LOOTING_CANCEL_NOTICE;
	SetHudTextParams(-1.0, 0.53, LOOTING_CANCEL_NOTICE, 255, 64, 64, 255);
	ShowSyncHudText(client, g_hPickupHud, "Looting cancelled: you took damage");
	PrintToChat(client, "\x07FF4040Supply chest looting was cancelled because you took damage.");
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return Plugin_Continue;
	}
	int last = g_iLastButtons[client];
	int held = buttons;
	if ((buttons & IN_RELOAD) && !(last & IN_RELOAD) && g_iPickupItem[client] == INVALID_ENT_REFERENCE && IsPlayerAlive(client))
	{
		int target = Util_GetAimTarget(client, LOOTING_DISTANCE);
		float seconds;
		int kind = target > 0 ? Looting_KindOf(client, target, seconds) : LOOT_NONE;
		if (kind == LOOT_FRAGMENT && Fragments_Wait(client) > 0.0)
		{
			// Not seen as pressed yet: a player who keeps holding starts once the wait is over.
			held &= ~IN_RELOAD;
		}
		else if (kind != LOOT_NONE)
		{
			g_iPickupItem[client] = EntIndexToEntRef(target);
			g_flPickupTime[client] = seconds;
			g_iLootKind[client] = kind;
			Titan_SwitchToSlot(client, TFWeaponSlot_Melee);
			Looting_CameraOn(client);
			Looting_Begin(client, kind);
			// Timer_Looting runs only while it is the player's g_hLootTimer (#1098).
			g_hLootTimer[client] = CreateTimer(0.1, Timer_Looting, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
		}
	}
	else if (!(buttons & IN_RELOAD) && (last & IN_RELOAD) && g_iLootKind[client] != LOOT_NONE)
	{
		Looting_Release(client);
	}
	bool camera = (buttons & IN_ATTACK2) && (buttons & IN_ATTACK3);
	int drop = camera && IsPlayerAlive(client) ? SupplyDrop_Current() : -1;
	if (drop != -1 && !g_bViewingDrop[client])
	{
		Looting_DropViewOn(client, drop);
	}
	else if (drop == -1 && g_bViewingDrop[client])
	{
		Looting_DropViewOff(client);
	}
	g_iLastButtons[client] = held;
	return Plugin_Continue;
}

public Action Timer_Looting(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || timer != g_hLootTimer[client])
	{
		return Plugin_Stop;
	}
	if (!IsPlayerAlive(client) || g_iLootKind[client] == LOOT_NONE)
	{
		Looting_Stop(client);
		return Plugin_Stop;
	}
	int pickup = EntRefToEntIndex(g_iPickupItem[client]);
	int target = Util_GetAimTarget(client, LOOTING_DISTANCE);
	if (pickup <= 0 || target != pickup)
	{
		Looting_Stop(client);
		return Plugin_Stop;
	}
	if (g_flPickupTime[client] >= 0.1)
	{
		g_flPickupTime[client] -= 0.1;
		Looting_ShowProgress(client, pickup);
		return Plugin_Continue;
	}
	int kind = g_iLootKind[client];
	g_iLootKind[client] = LOOT_NONE;
	g_iPickupItem[client] = INVALID_ENT_REFERENCE;
	g_hLootTimer[client] = null;
	Looting_CameraOff(client);
	switch (kind)
	{
		case LOOT_FRAGMENT:
		{
			Fragments_Collect(client, pickup);
		}
		case LOOT_ITEMDROP:
		{
			ItemDrop_Collect(client, pickup);
		}
		case LOOT_SUPPLYCHEST:
		{
			SupplyChest_Collect(client, pickup);
		}
		case LOOT_FAUCET:
		{
			Faucet_Collect(client, pickup);
		}
		case LOOT_ODDITY:
		{
			Oddity_Collect(client, pickup);
		}
	}
	return Plugin_Stop;
}

static void Looting_ShowProgress(int client, int pickup)
{
	if (GetClientButtons(client) & IN_SCORE)
	{
		return;
	}
	SetHudTextParams(-1.0, 0.53, 1.0, 255, 255, 255, 255);
	float left = g_flPickupTime[client];
	switch (g_iLootKind[client])
	{
		case LOOT_FRAGMENT:
		{
			ShowSyncHudText(client, g_hPickupHud, "Picking Up SUPPLY DROP FRAGMENT (%.1fs)", left);
		}
		case LOOT_ITEMDROP:
		{
			ShowSyncHudText(client, g_hPickupHud, "Picking Up ITEM DROP (%.1fs)", left);
		}
		case LOOT_SUPPLYCHEST:
		{
			ShowSyncHudText(client, g_hPickupHud, "Searching SUPPLY CHEST (%.1fs)", left);
		}
		case LOOT_FAUCET:
		{
			char name[16];
			Faucet_Name(pickup, name, sizeof(name));
			ShowSyncHudText(client, g_hPickupHud, "Breaking %s SUPPLY FAUCET (%.1fs)", name, left);
		}
		case LOOT_ODDITY:
		{
			ShowSyncHudText(client, g_hPickupHud, "Collecting (%.1fs)", left);
		}
	}
}

/** Legacy Timer_LootPanel: what the player is looking at and how to loot it. */
public Action Timer_LootPanel(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Titan_IsValidClient(client, false) || !IsPlayerAlive(client) || g_iPickupItem[client] != INVALID_ENT_REFERENCE
			|| GetEngineTime() < g_flLootCancelNotice[client])
		{
			continue;
		}
		char text[256], name[64];
		int target = Util_GetAimTarget(client, LOOTING_DISTANCE_SUPPLY_DROP);
		Looting_TargetName(target, name, sizeof(name));
		if (StrContains(name, "RareSpawn_SupplyDrop") != -1)
		{
			float pct = float(GetEntProp(target, Prop_Data, "m_iHealth")) / float(HEALTH_SUPPLY_DROP * Util_HealthScale()) * 100.0;
			Format(text, sizeof(text), Util_Holiday() == HOLIDAY_APRILFOOLS ? "Damage to Destroy BOMB\n%.1f%%" : "Damage to Loot Supply Drop\n%.1f%%", pct);
		}
		else if (StrContains(name, "RareSpawn_Vault") != -1)
		{
			float pct = float(GetEntProp(target, Prop_Data, "m_iHealth")) / float(HEALTH_VAULT * Util_HealthScale()) * 100.0;
			Format(text, sizeof(text), "Destroy to Loot VAULT\n%.1f%%", pct);
		}
		target = Util_GetAimTarget(client, LOOTING_DISTANCE);
		Looting_TargetName(target, name, sizeof(name));
		if (StrContains(name, "RareSpawn_SupplyChest") != -1)
		{
			strcopy(text, sizeof(text), "Hold [RELOAD] to Loot SUPPLY CHEST\n \n");
		}
		else if (StrContains(name, "RareSpawn_SupplyFaucet") != -1)
		{
			Faucet_PanelText(target, text, sizeof(text));
		}
		else if (StrContains(name, "FloorLoot_SupplyDrop_Fragment") != -1)
		{
			Fragments_PanelText(client, text, sizeof(text));
		}
		else if (StrContains(name, "FloorLoot_ItemDrop") != -1)
		{
			strcopy(text, sizeof(text), "Hold [RELOAD] to Pickup ITEM DROP\n \n");
		}
		else if (StrContains(name, "Oddity_") != -1)
		{
			strcopy(text, sizeof(text), g_hOddityPicked[client].FindValue(EntIndexToEntRef(target)) == -1
				? "Hold [RELOAD] to Collect ODDITY\n \n" : "You have already collected this oddity.\n \n");
		}
		if (text[0] == '\0' || (GetClientButtons(client) & IN_SCORE))
		{
			continue;
		}
		if (StrContains(text, "[RELOAD]") != -1 && IsValidEntity(target))
		{
			LootPrompt_Show(client, target, text);
			continue;
		}
		SetHudTextParams(-1.0, 0.53, 1.0, 255, 255, 255, 255);
		ShowSyncHudText(client, g_hPickupHud, "%s", text);
	}
	return Plugin_Continue;
}
