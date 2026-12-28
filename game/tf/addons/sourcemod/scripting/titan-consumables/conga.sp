// titan-consumables: the Conga Line (titantf/titan#1244). The user starts the
// stock conga taunt, forced server-side the way titan-cosmetics' !taunt does it
// (CTFPlayer::PlayTauntSceneFromItem with a temporary tf_wearable_vm, gamedata
// tf2.titan). For CONGA_SECONDS seconds any living human on RED or BLU joins
// with !conga (sm_conga, so it can be bound to a key), or with their own Conga
// taunt. Whoever stops taunting, dies or leaves is out of the line and may join
// again. Once CONGA_PARTY_SIZE players dance at the same time, everyone in the
// line gets a burst of confetti and a little XP; later joiners get theirs when
// they join. Once per player and line; the server caps the XP reason.
// Cloaked, disguised, stunned, airborne, kart and already taunting players
// cannot join: the reason is told and nothing happens to them. The dancers stop
// the taunt themselves (jump), as with any stock conga.
// One line per server at a time. Refused (not spent) while one runs, during the
// server cooldown (titan_consumables_congaline_cooldown, from the last start)
// and when the user cannot taunt. Ends with the round and the map. Off in MvM,
// Attack on Teufort and Dodgeball (Slots_ModeAllows). Nobody takes damage.

#define CONGA_SECONDS 20
#define CONGA_PARTY_SIZE 5
#define CONGA_TAUNT 1118 // item definition of the stock Conga taunt (every class)
#define CONGA_XP_MILLI (50 * 1000)
#define CONGA_GAMEDATA "tf2.titan"

static Handle s_hCongaTaunt;                // CTFPlayer::PlayTauntSceneFromItem (null = item refused)
static bool s_bConga;                       // a line is open
static bool s_bCongaParty;                  // it reached CONGA_PARTY_SIZE
static int s_iCongaLeft;                    // seconds until it closes
static int s_iCongaBest;                    // most dancers at the same time
static int s_iCongaPaid;                    // rewards given in this line
static int s_iCongaAt;                      // GetTime() of the last start (0 = never)
static int s_iCongaSerial;                  // ticks only the line its timer was made for
static int s_iCongaMember[MAXPLAYERS + 1];  // userid of the dancer in this client slot (0 = none)
static int s_iCongaPaidTo[MAXPLAYERS + 1];  // userid already rewarded in this line (0 = none)

void Conga_Init()
{
	RegConsoleCmd("sm_conga", Command_Conga, "Join the running Conga Line");
	HookEvent("teamplay_round_win", Event_CongaRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_stalemate", Event_CongaRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Event_CongaRoundEnd, EventHookMode_PostNoCopy);
	Conga_PrepareTaunt();
}

/** The taunt call. Without it only this item is off, never the whole plugin. */
static void Conga_PrepareTaunt()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "gamedata/%s.txt", CONGA_GAMEDATA);
	if (!FileExists(path))
	{
		LogError("Conga Line is off: %s is missing", path);
		return;
	}
	GameData conf = new GameData(CONGA_GAMEDATA);
	StartPrepSDKCall(SDKCall_Player);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CTFPlayer::PlayTauntSceneFromItem"))
	{
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_SetReturnInfo(SDKType_Bool, SDKPass_Plain);
		s_hCongaTaunt = EndPrepSDKCall();
	}
	delete conf;
	if (s_hCongaTaunt == null)
	{
		LogError("Conga Line is off: CTFPlayer::PlayTauntSceneFromItem was not found (gamedata %s)", CONGA_GAMEDATA);
	}
}

/** Runs on every map start (Globals_OnMapStart). */
void Conga_Precache()
{
	Conga_Stop("map start");
}

void Conga_OnMapEnd()
{
	Conga_Stop("map end");
}

/** Plugin unload. The dancers keep a plain stock taunt that they can stop. */
void Conga_OnPluginEnd()
{
	Conga_Stop("plugin unload");
}

/** Closes the line, without a chat line. */
static void Conga_Stop(const char[] reason)
{
	if (!s_bConga)
	{
		return;
	}
	LogMessage("Conga Line: ended (%s) with %d dancing, best %d, %d rewarded", reason, Conga_Count(), s_iCongaBest, s_iCongaPaid);
	s_bConga = false;
	s_iCongaSerial++;
	Conga_Clear();
}

static void Conga_Clear()
{
	s_bCongaParty = false;
	s_iCongaBest = 0;
	s_iCongaPaid = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_iCongaMember[i] = 0;
		s_iCongaPaidTo[i] = 0;
	}
}

/** Why `client` cannot start the taunt now ("" and true = they can). */
static bool Conga_CanDance(int client, char[] reason, int maxlen)
{
	reason[0] = '\0';
	if (GetClientTeam(client) < 2 || !IsPlayerAlive(client))
	{
		strcopy(reason, maxlen, "You must be alive to dance.");
	}
	else if (Showdown_Fighting(client) || PlayerBoss_IsOn(client))
	{
		strcopy(reason, maxlen, "You cannot dance during a Showdown or as a boss.");
	}
	else if (TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		strcopy(reason, maxlen, "Finish your taunt first.");
	}
	else if (Titan_IsHidden(client) || TF2_IsPlayerInCondition(client, TFCond_CloakFlicker))
	{
		strcopy(reason, maxlen, "You cannot dance while cloaked or disguised.");
	}
	else if (TF2_IsPlayerInCondition(client, TFCond_Dazed) || TF2_IsPlayerInCondition(client, TFCond_Charging)
		|| TF2_IsPlayerInCondition(client, TFCond_HalloweenKart) || TF2_IsPlayerInCondition(client, TFCond_HalloweenGhostMode)
		|| TF2_IsPlayerInCondition(client, TFCond_GrappledToPlayer) || TF2_IsPlayerInCondition(client, TFCond_GrappledByPlayer))
	{
		strcopy(reason, maxlen, "You cannot dance right now.");
	}
	else if (!(GetEntityFlags(client) & FL_ONGROUND))
	{
		strcopy(reason, maxlen, "You must stand on the ground to dance.");
	}
	return reason[0] == '\0';
}

/** Plays the stock conga taunt. False = the game refused it (no room, in water, ...). */
static bool Conga_Play(int client)
{
	if (s_hCongaTaunt == null || !Cons_CanSpawnEntity())
	{
		return false;
	}
	int offset = FindSendPropInfo("CTFWearable", "m_Item");
	if (offset <= 0)
	{
		return false;
	}
	int entity = CreateEntityByName("tf_wearable_vm");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return false;
	}
	SetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex", CONGA_TAUNT);
	SetEntProp(entity, Prop_Send, "m_bInitialized", 1);
	SetEntProp(entity, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(entity, Prop_Send, "m_iEntityLevel", 1);
	DispatchSpawn(entity);
	Address item = GetEntityAddress(entity) + view_as<Address>(offset);
	SDKCall(s_hCongaTaunt, client, item);
	RemoveEntity(entity);
	return TF2_IsPlayerInCondition(client, TFCond_Taunting);
}

/** `client` is in the line and still taunting. */
static bool Conga_IsMember(int client)
{
	return s_iCongaMember[client] != 0 && Cons_IsHuman(client) && s_iCongaMember[client] == GetClientUserId(client)
		&& IsPlayerAlive(client) && TF2_IsPlayerInCondition(client, TFCond_Taunting);
}

/** `client` dances the stock conga on their own (their own taunt, or !taunt). */
static bool Conga_DancesStock(int client)
{
	return Cons_IsHuman(client) && IsPlayerAlive(client) && TF2_IsPlayerInCondition(client, TFCond_Taunting)
		&& !Showdown_Fighting(client) && !PlayerBoss_IsOn(client)
		&& GetEntProp(client, Prop_Send, "m_iTauntItemDefIndex") == CONGA_TAUNT;
}

/** The dancers now; whoever stopped, died or left is dropped. */
static int Conga_Count()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Conga_IsMember(i))
		{
			count++;
		}
		else
		{
			s_iCongaMember[i] = 0;
		}
	}
	return count;
}

/** `client` dances: they are in the line, and the party starts when it is long enough. */
static void Conga_Add(int client)
{
	s_iCongaMember[client] = GetClientUserId(client);
	int count = Conga_Count();
	LogMessage("Conga Line: %L joined (%d dancing, %d s left)", client, count, s_iCongaLeft);
	if (!s_bCongaParty && count < CONGA_PARTY_SIZE)
	{
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, name, sizeof(name));
		Titan_PrintPlainAll("%s joined the \x07FF8C00Conga Line\x01! %d of %d dancers.", name, count, CONGA_PARTY_SIZE);
	}
	Conga_CheckParty(count);
}

/** CONGA_PARTY_SIZE or more at once: everyone in the line who has none yet gets the reward. */
static void Conga_CheckParty(int count)
{
	if (count > s_iCongaBest)
	{
		s_iCongaBest = count;
	}
	if (!s_bCongaParty)
	{
		if (count < CONGA_PARTY_SIZE)
		{
			return;
		}
		s_bCongaParty = true;
		EmitGameSoundToAll(PARTY_HORN);
		Titan_PrintPlainAll("The \x07FF8C00Conga Line\x01 is %d dancers long! Confetti%s for everyone in it. Type \x07FF8C00!conga\x01 to join them, %d s left.",
			count, TitanNoPay_Is() ? "" : " and XP", s_iCongaLeft);
		LogMessage("Conga Line: reached %d dancers with %d s left", count, s_iCongaLeft);
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Conga_IsMember(i) && s_iCongaPaidTo[i] != s_iCongaMember[i])
		{
			Conga_Reward(i);
		}
	}
}

static void Conga_Reward(int client)
{
	s_iCongaPaidTo[client] = s_iCongaMember[client];
	s_iCongaPaid++;
	if (Cons_CanSpawnEntity())
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		pos[2] += 40.0;
		Cons_Particle(pos, PARTY_CONFETTI, 3.0);
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanEconomy_AwardXP") == FeatureStatus_Available)
	{
		TitanEconomy_AwardXP(client, CONGA_XP_MILLI, "partyItem");
	}
}

/** Refusals before the consume: the Conga Line is not spent. */
bool Conga_CheckUsable(int client)
{
	char reason[80];
	if (s_hCongaTaunt == null)
	{
		Titan_PrintPlain(client, "\x07FF4040The Conga Line does not work on this server right now. The item was not consumed.");
	}
	else if (s_bConga)
	{
		Titan_PrintPlain(client, "\x07FF4040A Conga Line is already going. Type !conga to join it. The item was not consumed.");
	}
	else if (Cons_CooldownLeft(s_iCongaAt, g_cvCongaCooldown) > 0)
	{
		Cons_PrintCooldown(client, "Conga Line", Cons_CooldownLeft(s_iCongaAt, g_cvCongaCooldown));
	}
	else if (!Conga_CanDance(client, reason, sizeof(reason)))
	{
		Titan_PrintPlain(client, "\x07FF4040%s The item was not consumed.", reason);
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: the user starts to dance. False = refund. */
bool Conga_Apply(int client)
{
	char reason[80];
	if (s_bConga || Cons_CooldownLeft(s_iCongaAt, g_cvCongaCooldown) > 0 || !Conga_CanDance(client, reason, sizeof(reason)))
	{
		return false;
	}
	if (!Conga_Play(client))
	{
		Titan_PrintPlain(client, "\x07FF4040There is no room to dance here. Try another spot.");
		LogMessage("Conga Line: the game refused the taunt of %L, refunded", client);
		return false;
	}
	Conga_Clear();
	s_bConga = true;
	s_iCongaAt = GetTime();
	s_iCongaLeft = CONGA_SECONDS;
	s_iCongaBest = 1;
	s_iCongaSerial++;
	s_iCongaMember[client] = GetClientUserId(client);
	CreateTimer(1.0, Timer_CongaTick, s_iCongaSerial, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s started a \x07FF8C00Conga Line\x01! Type \x07FF8C00!conga\x01 to join in the next %d seconds. With %d dancers everyone in it gets confetti%s.",
		name, CONGA_SECONDS, CONGA_PARTY_SIZE, TitanNoPay_Is() ? "" : " and XP"); // #4500
	LogMessage("Conga Line: %L started it (%d s to join)", client, CONGA_SECONDS);
	return true;
}

/** sm_conga: join the open line. */
public Action Command_Conga(int client, int args)
{
	if (!Cons_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char reason[80];
	if (!s_bConga)
	{
		Titan_PrintPlain(client, "\x07FF4040There is no Conga Line to join right now.");
	}
	else if (Conga_IsMember(client))
	{
		Titan_PrintPlain(client, "You are already in the Conga Line.");
	}
	else if (Conga_DancesStock(client))
	{
		Conga_Add(client);
	}
	else if (!Conga_CanDance(client, reason, sizeof(reason)))
	{
		Titan_PrintPlain(client, "\x07FF4040%s", reason);
	}
	else if (!Conga_Play(client))
	{
		Titan_PrintPlain(client, "\x07FF4040There is no room to dance here. Try another spot.");
	}
	else
	{
		Conga_Add(client);
	}
	return Plugin_Handled;
}

public Action Timer_CongaTick(Handle timer, int serial)
{
	if (serial != s_iCongaSerial || !s_bConga)
	{
		return Plugin_Stop;
	}
	s_iCongaLeft--;
	if (s_iCongaLeft <= 0)
	{
		Conga_TimeUp();
		return Plugin_Stop;
	}
	Conga_Count(); // drops the players who left, so a slot is free for its next player
	for (int i = 1; i <= MaxClients; i++)
	{
		if (s_iCongaMember[i] == 0 && Conga_DancesStock(i))
		{
			Conga_Add(i);
		}
	}
	int count = Conga_Count();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (s_iCongaMember[i] == 0)
		{
			continue;
		}
		if (s_bCongaParty)
		{
			PrintHintText(i, "Conga Line: %d dancers! %d s", count, s_iCongaLeft);
		}
		else
		{
			PrintHintText(i, "Conga Line: %d of %d dancers. %d s", count, CONGA_PARTY_SIZE, s_iCongaLeft);
		}
	}
	return Plugin_Continue;
}

static void Conga_TimeUp()
{
	if (s_bCongaParty)
	{
		Titan_PrintPlainAll("The \x07FF8C00Conga Line\x01 is over. It was %d dancers long!", s_iCongaBest);
	}
	else
	{
		Titan_PrintPlainAll("The \x07FF8C00Conga Line\x01 is over. It had %d of the %d dancers it needed.", s_iCongaBest, CONGA_PARTY_SIZE);
	}
	Conga_Stop("time is up");
}

public void Event_CongaRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Conga_Stop("round end");
}
