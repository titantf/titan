// titan-consumables: the Bounty Balloon (titantf/titan#1247). A stock
// Balloonicorn floats over the head of a random active enemy of the user for
// BALLOON_SECONDS. The enemy who kills them in that time pops it: confetti, a
// party horn, a chat line and base XP (`xp:partyItem`, the shared capped
// reason of the party items). If nobody does, the carrier gets the XP.
// Only normal kills count. Any other death (their own, the map, a teammate)
// lets the balloon go without XP, so it cannot be dodged for the bounty. Never
// tied to a Spy, an AFK player or a bot; a carrier who leaves, changes team,
// goes AFK or turns Spy passes it to another enemy. Hidden while its carrier
// is (Titan_IsHidden: spells and perks), and never drawn for the carrier.
// Looks, sounds and XP only: no damage or health changes. One per server at a
// time, server cooldown titan_consumables_bountyballoon_cooldown. Refused (not
// spent) when no active enemy is alive. Ends with the round and with the map.
// Off in MvM, Attack on Teufort and Dodgeball (Slots_ModeAllows).

#define BALLOON_MODEL "models/player/items/all_class/pet_balloonicorn.mdl"
#define BALLOON_ANIMATION "Idle01"
#define BALLOON_SCALE "1.5"
#define BALLOON_HEIGHT 105.0
#define BALLOON_SECONDS 45
#define BALLOON_XP_MILLI 50000 // base 50 XP (contract `partyItem`)

static int s_iBalloonCarrier;    // userid of the carrier (0 = no balloon)
static int s_iBalloonTeam;       // the team it is tied on
static int s_iBalloonProp = INVALID_ENT_REFERENCE;
static int s_iBalloonLeft;       // seconds until the carrier keeps the bounty
static int s_iBalloonAt;         // GetTime() of the last one (0 = never)
static int s_iBalloonSerial;     // ticks only the balloon its timer was made for

void Balloon_Init()
{
	HookEvent("player_death", Event_BalloonDeath);
}

/** Runs on every map start (Globals_OnMapStart): the balloon ends with the map. */
void Balloon_Precache()
{
	s_iBalloonCarrier = 0;
	s_iBalloonProp = INVALID_ENT_REFERENCE;
	s_iBalloonSerial++;
	PrecacheModel(BALLOON_MODEL);
}

/** Runs on plugin end: no balloon stays over a head. */
void Balloon_RemoveAll()
{
	Balloon_End();
}

/** May carry it: an active living human of `team` who is not a Spy. */
static bool Balloon_CanCarry(int client, int team)
{
	return Cons_IsHuman(client) && IsPlayerAlive(client) && GetClientTeam(client) == team
		&& TF2_GetPlayerClass(client) != TFClass_Spy && !Potato_IsAfk(client)
		&& !Showdown_Fighting(client) && !PlayerBoss_IsOn(client); // the others cannot fight those as usual
}

/** A random player of `team` who may carry it, other than `skip` and nobody hidden. 0 = nobody. */
static int Balloon_Pick(int team, int skip = 0)
{
	int players[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != skip && Balloon_CanCarry(i, team) && !Titan_IsHidden(i))
		{
			players[count++] = i;
		}
	}
	return count > 0 ? players[GetRandomInt(0, count - 1)] : 0;
}

/** The team `client` plays against; 0 when they are not on RED or BLU. */
static int Balloon_EnemyTeam(int client)
{
	int team = GetClientTeam(client);
	return team == 2 ? 3 : team == 3 ? 2 : 0;
}

/** Refusals before the consume: the Bounty Balloon is not spent. */
bool Balloon_CheckUsable(int client)
{
	if (Cons_RefusePayless(client, "Bounty Balloon"))
	{
		return false;
	}
	int left = Cons_CooldownLeft(s_iBalloonAt, g_cvBalloonCooldown);
	int team = Balloon_EnemyTeam(client);
	if (s_iBalloonCarrier != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040A Bounty Balloon is already out there. The item was not consumed.");
	}
	else if (left > 0)
	{
		Cons_PrintCooldown(client, "Bounty Balloon", left);
	}
	else if (team == 0 || Balloon_Pick(team) == 0)
	{
		Titan_PrintPlain(client, "\x07FF4040No active enemy is alive to carry a Bounty Balloon. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: the balloon is tied to a random active enemy. False = refund. */
bool Balloon_Apply(int client)
{
	int team = Balloon_EnemyTeam(client);
	if (s_iBalloonCarrier != 0 || team == 0 || Cons_CooldownLeft(s_iBalloonAt, g_cvBalloonCooldown) > 0)
	{
		return false;
	}
	int carrier = Balloon_Pick(team);
	if (carrier == 0 || !Balloon_Tie(carrier))
	{
		return false;
	}
	s_iBalloonTeam = team;
	s_iBalloonAt = GetTime();
	s_iBalloonLeft = BALLOON_SECONDS;
	s_iBalloonSerial++;
	CreateTimer(1.0, Timer_BalloonTick, s_iBalloonSerial, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	char name[TITAN_CHAT_NAME_BYTES], target[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	TitanChat_StyledName(carrier, target, sizeof(target));
	Titan_PrintPlainAll("%s tied a \x07FF69B4Bounty Balloon\x01 to %s! Kill them within %d seconds to pop it for bonus XP.",
		name, target, BALLOON_SECONDS);
	LogMessage("Bounty Balloon: %L tied it to %L", client, carrier);
	return true;
}

/** Ties the balloon over `carrier`. False when there is no room for the prop. */
static bool Balloon_Tie(int carrier)
{
	Balloon_RemoveProp();
	if (!Cons_CanSpawnEntity())
	{
		return false;
	}
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop <= MaxClients)
	{
		return false;
	}
	float pos[3], ang[3];
	GetClientAbsOrigin(carrier, pos);
	GetClientAbsAngles(carrier, ang);
	pos[2] += BALLOON_HEIGHT;
	ang[0] = 0.0;
	ang[2] = 0.0;
	DispatchKeyValue(prop, "targetname", "titan_bounty_balloon");
	DispatchKeyValue(prop, "model", BALLOON_MODEL);
	DispatchKeyValue(prop, "modelscale", BALLOON_SCALE);
	DispatchKeyValue(prop, "DefaultAnim", BALLOON_ANIMATION);
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "disableshadows", "1");
	DispatchSpawn(prop);
	TeleportEntity(prop, pos, ang, NULL_VECTOR);
	Titan_SetParent(carrier, prop);
	SDKHook(prop, SDKHook_SetTransmit, Hook_BalloonTransmit);
	s_iBalloonProp = EntIndexToEntRef(prop);
	s_iBalloonCarrier = GetClientUserId(carrier);
	PrintHintText(carrier, "You carry a Bounty Balloon! Stay alive for %d s to keep the XP.", s_iBalloonLeft > 0 ? s_iBalloonLeft : BALLOON_SECONDS);
	return true;
}

/** Not drawn for the carrier (it would float in their view), nor for anyone while they are hidden. */
public Action Hook_BalloonTransmit(int entity, int client)
{
	int carrier = GetClientOfUserId(s_iBalloonCarrier);
	return carrier == 0 || client == carrier || Titan_IsHidden(carrier) ? Plugin_Handled : Plugin_Continue;
}

public Action Timer_BalloonTick(Handle timer, int serial)
{
	if (serial != s_iBalloonSerial || s_iBalloonCarrier == 0)
	{
		return Plugin_Stop;
	}
	if (!Gamemode_IsRoundActive())
	{
		LogMessage("Bounty Balloon: the round ended with %d s left", s_iBalloonLeft);
		Balloon_End();
		return Plugin_Stop;
	}
	int carrier = GetClientOfUserId(s_iBalloonCarrier);
	if (!Balloon_CanCarry(carrier, s_iBalloonTeam))
	{
		int next = Balloon_Pick(s_iBalloonTeam, carrier);
		if (next == 0 || !Balloon_Tie(next))
		{
			Balloon_FloatAway("nobody active was left to carry it");
			return Plugin_Stop;
		}
		char nextName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(next, nextName, sizeof(nextName));
		Titan_PrintPlainAll("The \x07FF69B4Bounty Balloon\x01 drifted over to %s! %d s left.", nextName, s_iBalloonLeft);
		LogMessage("Bounty Balloon: moved on to %L (%d s left)", next, s_iBalloonLeft);
		carrier = next;
	}
	s_iBalloonLeft--;
	if (s_iBalloonLeft > 0)
	{
		if (s_iBalloonLeft <= 10 || s_iBalloonLeft % 5 == 0)
		{
			PrintHintText(carrier, "You carry a Bounty Balloon! Stay alive for %d s to keep the XP.", s_iBalloonLeft);
		}
		return Plugin_Continue;
	}
	Balloon_End();
	Balloon_Pay(carrier);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(carrier, name, sizeof(name));
	Titan_PrintPlainAll("Nobody popped the \x07FF69B4Bounty Balloon\x01, so %s keeps the bounty!", name);
	LogMessage("Bounty Balloon: %L outlasted it", carrier);
	return Plugin_Stop;
}

/** player_death of the carrier: an enemy's kill pops it, any other death lets it go. */
public void Event_BalloonDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (s_iBalloonCarrier == 0 || event.GetInt("userid") != s_iBalloonCarrier
		|| (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int killer = GetClientOfUserId(event.GetInt("attacker"));
	if (!Cons_IsValid(victim))
	{
		return;
	}
	if (!Cons_IsValid(killer) || killer == victim || GetClientTeam(killer) == s_iBalloonTeam)
	{
		Balloon_FloatAway("its carrier died without a killer");
		return;
	}
	float pos[3];
	GetClientAbsOrigin(victim, pos);
	pos[2] += BALLOON_HEIGHT;
	Balloon_End();
	if (Cons_CanSpawnEntity())
	{
		Cons_Particle(pos, PARTY_CONFETTI, 3.0);
	}
	EmitGameSoundToAll(PARTY_HORN, SOUND_FROM_WORLD, SND_NOFLAGS, -1, pos);
	Balloon_Pay(killer);
	char killerName[TITAN_CHAT_NAME_BYTES], victimName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(killer, killerName, sizeof(killerName));
	TitanChat_StyledName(victim, victimName, sizeof(victimName));
	Titan_PrintPlainAll("%s popped the \x07FF69B4Bounty Balloon\x01 over %s and took the bounty!", killerName, victimName);
	LogMessage("Bounty Balloon: %L popped it over %L", killer, victim);
}

/** Base XP through titan-economy (boosts and caps are the server's); bots get none. */
static void Balloon_Pay(int client)
{
	if (Cons_IsHuman(client) && GetFeatureStatus(FeatureType_Native, "TitanEconomy_AwardXP") == FeatureStatus_Available)
	{
		TitanEconomy_AwardXP(client, BALLOON_XP_MILLI, "partyItem");
	}
}

static void Balloon_FloatAway(const char[] reason)
{
	Balloon_End();
	Titan_PrintPlainAll("The \x07FF69B4Bounty Balloon\x01 floated away: %s.", reason);
	LogMessage("Bounty Balloon: floated away (%s)", reason);
}

static void Balloon_RemoveProp()
{
	int prop = EntRefToEntIndex(s_iBalloonProp);
	s_iBalloonProp = INVALID_ENT_REFERENCE;
	if (prop > MaxClients)
	{
		RemoveEntity(prop);
	}
}

static void Balloon_End()
{
	Balloon_RemoveProp();
	s_iBalloonCarrier = 0;
	s_iBalloonLeft = 0;
	s_iBalloonSerial++;
}
