// titan-consumables: items in a Slender Fortress round (#1731). An item works
// while the round runs; every refusal says the real reason and spends nothing.
// The Entry Ticket is for a player who waits (also dead, or as a ghost), the
// Escape Ticket for one who is still in the round. A ghost flies about in the round
// but is out of it: no field, dust or warp (#2742). What a respawn cannot do here is
// in slender_pure.sp (#2743, #2744), with the death cam (#3261) and the sizes (#3262).

#include <titan/slender-map>
#include "slender_pure.sp"

#define SLENDER_ENTRY "Item_EntryTicket"
#define SLENDER_ESCAPE "Item_EscapeTicket"

/** Seconds after the Entry Ticket until the player must be in the round (a ghost is respawned first). */
#define SLENDER_ENTRY_CHECK 1.0

static float s_flSlenderBegan; // when this round began to run
static bool s_bSlenderPage;    // somebody found a page in it

void Slender_Init()
{
	LogMessage("Slender: who is alone with bots can escape with a ticket after %d seconds and the first page (#6317)", SLENDER_ALONE_SECONDS);
}

public void SF2_OnRoundStateChange(int oldState, int newState)
{
	if (TitanSlender_RoundRuns(view_as<TitanSlenderRound>(newState)) && !TitanSlender_RoundRuns(view_as<TitanSlenderRound>(oldState)))
	{
		s_flSlenderBegan = GetGameTime();
		s_bSlenderPage = false;
	}
}

public void SF2_OnClientCollectPage(int page, int client)
{
	s_bSlenderPage = true;
}

/** Refuses an item while no Slender round runs. False when this is not a Slender map. */
bool Slender_RefuseRound(int client, const char[] fn)
{
	if (!Gamemode_IsSF2())
	{
		return false;
	}
	TitanSlenderRound state = TitanSlender_Round();
	char name[16], reason[32];
	TitanSlender_RoundName(state, name, sizeof(name));
	FormatEx(reason, sizeof(reason), "slender_round_%s", name);
	switch (state)
	{
		case TitanSlender_Waiting:
			Cons_Refuse(client, fn, false, reason, "The Slender round has not started: the server waits for players. The item was not consumed.");
		case TitanSlender_Intro:
			Cons_Refuse(client, fn, false, reason, "The Slender round is just starting. Try again in a few seconds. The item was not consumed.");
		case TitanSlender_Outro:
			Cons_Refuse(client, fn, false, reason, "This Slender round is over. Try again when the next one runs. The item was not consumed.");
		default:
			Cons_Refuse(client, fn, false, reason, "No Slender round is running. The item was not consumed.");
	}
	return true;
}

/** May a dead player pick this item in the !c panel? */
bool Slender_WorksDead(const char[] fn)
{
	return StrEqual(fn, SLENDER_ENTRY) && Gamemode_IsSF2();
}

static SlenderItem Slender_ItemOf(const char[] fn)
{
	if (StrEqual(fn, "Item_Reanimate"))
	{
		return SlenderItem_Reanimator;
	}
	if (StrEqual(fn, "Item_SpaceWarp"))
	{
		return SlenderItem_Warp;
	}
	if (StrEqual(fn, "Item_InflatableHead") || StrEqual(fn, "Item_InflatableHands") || StrEqual(fn, "Item_InflatableTorso"))
	{
		return SlenderItem_Size;
	}
	return Aoe_IndexOf(fn) != -1 || StrEqual(fn, "Item_GlowingDust") ? SlenderItem_Place : SlenderItem_Other;
}

/** The boss has this player: the kill follows when the camera ends. */
static bool Slender_InDeathCam(int client)
{
	return GetFeatureStatus(FeatureType_Native, "SF2_IsClientInDeathCam") == FeatureStatus_Available && SF2_IsClientInDeathCam(client);
}

static SlenderStop Slender_StopOf(int client, SlenderItem item)
{
	if (!Gamemode_IsSF2())
	{
		return SlenderStop_None;
	}
	return Slender_Stops(item, SF2_IsClientInGhostMode(client), SF2_IsClientProxy(client), SF2_DidClientEscape(client),
		Slender_InDeathCam(client), !SF2_IsClientEliminated(client));
}

/** Items that would do nothing for this player, or reach into the round from outside it. */
bool Slender_CheckPlayer(int client, const char[] fn)
{
	switch (Slender_StopOf(client, Slender_ItemOf(fn)))
	{
		case SlenderStop_Ghost:
			Cons_Refuse(client, fn, false, "slender_ghost", "You cannot use this item as a ghost. Leave ghost mode first. The item was not consumed.");
		case SlenderStop_Proxy:
			Cons_Refuse(client, fn, false, "slender_proxy", "You play for the boss right now, and a Space Warp would end that. The item was not consumed.");
		case SlenderStop_Escaped:
			Cons_Refuse(client, fn, false, "slender_escaped", "You already escaped, and a Space Warp would only bring you back here. The item was not consumed.");
		case SlenderStop_Caught:
			Cons_Refuse(client, fn, false, "slender_reanimator", "A Reanimator cannot bring anybody back into a Slender round. An Entry Ticket brings you in. The item was not consumed.");
		case SlenderStop_DeathCam:
			Cons_Refuse(client, fn, false, "slender_deathcam", "The boss has you, so this item cannot help you now. The item was not consumed.");
		case SlenderStop_Size:
			Cons_Refuse(client, fn, false, "slender_size", "The Slender round gives you your normal size back at once. Use this while you wait for the next round, and not as a ghost. The item was not consumed.");
		default:
			return true;
	}
	return false;
}

/** The user of a Space Warp became a ghost or proxy, escaped or was caught while it charged. */
bool Slender_StopsWarp(int client)
{
	return Slender_StopOf(client, SlenderItem_Warp) != SlenderStop_None;
}

/** The fields of others leave a ghost alone (#2745): the mode set its gravity, speed and size. */
bool Slender_IsGhost(int client)
{
	return Gamemode_IsSF2() && SF2_IsClientInGhostMode(client);
}

/** The speed of a Magic Circle. The mode sets the speed itself in each tick and only looks at the buff of an ally (#3263). */
void Slender_SpeedUp(int client, float seconds)
{
	TF2_AddCondition(client, TFCond_HalloweenSpeedBoost, seconds);
	if (Gamemode_IsSF2())
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, seconds);
	}
}

/** The mode sets the gravity to 1.0 each time somebody presses or lets go of jump or duck. What an item holds low stays low. */
void Slender_KeepGravity(int client)
{
	float held = Aoe_HeldGravity(client);
	if (held == 0.0)
	{
		held = MoonBoots_HeldGravity(client);
	}
	// Asked for each player in each frame: nearly always no item holds anything, so that comes first.
	if (held <= 0.0 || !Gamemode_IsSF2() || GetEntityGravity(client) != 1.0 || !IsPlayerAlive(client) || SF2_IsClientInGhostMode(client))
	{
		return;
	}
	SetEntityGravity(client, held);
}

/** The others who are still in the round and did not get out, bots too. `players`: how many of them are real players. */
static int Slender_OthersInside(int client, int &players)
{
	int others;
	players = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && IsClientInGame(i) && IsPlayerAlive(i) && TitanSlender_InRound(i) && !SF2_DidClientEscape(i))
		{
			others++;
			players += Cons_IsHuman(i) ? 1 : 0;
		}
	}
	return others;
}

/** The tickets' own rules; the round itself is checked before. */
bool Slender_CheckTicket(int client, const char[] fn)
{
	if (!Gamemode_IsSF2())
	{
		return true;
	}
	bool escaped = SF2_DidClientEscape(client);
	if (SF2_IsClientProxy(client))
	{
		Cons_Refuse(client, fn, false, "slender_proxy", "You play for the boss right now. Try again once you wait for the next round. The item was not consumed.");
		return false;
	}
	if (StrEqual(fn, SLENDER_ENTRY))
	{
		if (!SF2_IsClientEliminated(client))
		{
			Cons_Refuse(client, fn, false, escaped ? "slender_escaped" : "slender_in_round",
				escaped ? "You already escaped this round. The item was not consumed." : "You are already in this round. The item was not consumed.");
			return false;
		}
		if (GetClientTeam(client) < 2)
		{
			Cons_Refuse(client, fn, false, "slender_no_team", "Join a team first, then use the Entry Ticket. The item was not consumed.");
			return false;
		}
		return true;
	}
	if (escaped)
	{
		Cons_Refuse(client, fn, false, "slender_escaped", "You already escaped this round. The item was not consumed.");
		return false;
	}
	if (!IsPlayerAlive(client) || !TitanSlender_InRound(client))
	{
		Cons_Refuse(client, fn, false, "slender_not_in_round", "Only a player in the round can escape. The item was not consumed.");
		return false;
	}
	if (Slender_InDeathCam(client))
	{
		Cons_Refuse(client, fn, false, "slender_deathcam", "The boss has you, so this item cannot help you now. The item was not consumed.");
		return false;
	}
	int pages, players;
	if (Slender_EscapeLoses(TitanSlender_MapGoals(pages), Slender_OthersInside(client, players)))
	{
		Cons_Refuse(client, fn, false, "slender_last_no_exit", "This map has no exit and you are the last one in the round: if you leave, the round is lost. The item was not consumed.");
		return false;
	}
	return !Slender_AloneRefuses(client, fn, players, pages);
}

/** Alone with bots: not at once (#6317). Says what the ticket waits for. */
static bool Slender_AloneRefuses(int client, const char[] fn, int players, int pages)
{
	float seconds = GetGameTime() - s_flSlenderBegan;
	int left = SLENDER_ALONE_SECONDS - RoundToFloor(seconds);
	switch (Slender_AloneWaits(players, seconds, pages, s_bSlenderPage))
	{
		case SlenderAlone_Time:
			Cons_Refuse(client, fn, false, "slender_alone", "You are the only real player in this round, so the ticket works in %d seconds. The item was not consumed.", left);
		case SlenderAlone_Page:
			Cons_Refuse(client, fn, false, "slender_alone", "You are the only real player in this round, so the ticket works once the first page is found. The item was not consumed.");
		case SlenderAlone_Both:
			Cons_Refuse(client, fn, false, "slender_alone", "You are the only real player in this round, so the ticket works in %d seconds, once the first page is found too. The item was not consumed.", left);
		default:
			return false;
	}
	return true;
}

/** After the mode took a ticket: look whether it worked, else give the item back. */
void Slender_WatchTicket(int client, const char[] fn, const char[] eventId)
{
	if (!StrEqual(fn, SLENDER_ENTRY) && !StrEqual(fn, SLENDER_ESCAPE))
	{
		return;
	}
	DataPack pack;
	CreateDataTimer(SLENDER_ENTRY_CHECK, Slender_CheckDone, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(fn);
	pack.WriteString(eventId);
}

static Action Slender_CheckDone(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	if (client == 0 || !IsClientInGame(client) || !TitanSlender_IsRunning())
	{
		return Plugin_Stop;
	}
	char fn[48], eventId[80], round[16], what[64];
	pack.ReadString(fn, sizeof(fn));
	pack.ReadString(eventId, sizeof(eventId));
	bool entry = StrEqual(fn, SLENDER_ENTRY);
	TitanSlenderRound state = TitanSlender_Round();
	TitanSlender_RoundName(state, round, sizeof(round));
	bool worked = entry ? !SF2_IsClientEliminated(client) : SF2_DidClientEscape(client);
	FormatEx(what, sizeof(what), "%s round=%s", worked ? "slender_done" : "slender_failed", round);
	Cons_Log(client, fn, what);
	if (worked)
	{
		LogMessage("%s accepted: the player %s (round state %s).", entry ? "Entry Ticket" : "Escape Ticket",
			entry ? "is now in the running round" : "escaped", round);
	}
	else if (TitanSlender_RoundRuns(state))
	{
		LogError("%s did nothing in a running round (state %s); the item goes back.", fn, round);
		Results_Undelivered(client, eventId, fn);
	}
	return Plugin_Stop;
}
