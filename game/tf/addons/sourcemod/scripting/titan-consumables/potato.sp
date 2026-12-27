// titan-consumables: the Hot Potato (titantf/titan#935, #1320). A ticking
// potato (a stock burning particle on the head, a beep every second and a
// "Hot Potato N s" label over the holder that everyone sees) lands on a random
// active human on RED or BLU: alive, not AFK (titan/afk.inc), never a spectator
// or a bot, never the user unless nobody else may hold it. Hitting another
// active human passes it on (POTATO_PASS_GRACE seconds after the last pass,
// so it cannot bounce back at once); AFK players never catch it. Every pass
// and every hand-off is called out in chat and logged. After POTATO_FUSE
// seconds whoever holds it goes off in a blast of confetti with a party horn
// (party.sp's particle and sound): looks and sounds only, nobody takes damage.
// A holder who dies, leaves, goes to spectate or goes AFK hands it to another
// active player, named in chat; with nobody left it fizzles out. One potato
// per server at a time. Refused (not spent) while one ticks, with nobody
// active to catch it and during the server cooldown
// (titan_consumables_hotpotato_cooldown, from the last toss). Ends with the
// map. Off in MvM, Attack on Teufort and Dodgeball (Slots_ModeAllows).

#define POTATO_FUSE 30
#define POTATO_PASS_GRACE 1.0
#define POTATO_AFK_SECONDS 30 // idle this long = AFK, even before idlesystem flags them
#define POTATO_MARKER "superrare_burning1"
#define POTATO_BEEP "player/cyoa_pda_beep8.wav"
#define POTATO_ANNOTATION 9352 // show_annotation id (the piñata uses 9351)

static int s_iPotatoHolder;      // userid of the holder (0 = no potato)
static int s_iPotatoParticle = INVALID_ENT_REFERENCE;
static int s_iPotatoLeft;        // seconds until it goes off
static int s_iPotatoPasses;
static float s_flPotatoPassedAt; // GetEngineTime() of the last pass
static int s_iPotatoAt;          // GetTime() of the last toss (0 = never)
static int s_iPotatoSerial;      // ticks only the potato its timer was made for

void Potato_Init()
{
	HookEvent("player_hurt", Event_PotatoHurt);
}

/** Runs on every map start (Globals_OnMapStart): the potato ends with the map. */
void Potato_Precache()
{
	s_iPotatoHolder = 0;
	s_iPotatoParticle = INVALID_ENT_REFERENCE;
	s_iPotatoSerial++;
	PrecacheSound(POTATO_BEEP);
	Titan_PrecacheParticle(POTATO_MARKER);
}

/** AFK (`!afk` or the idle detector), or POTATO_AFK_SECONDS without input (also showdown.sp). */
bool Potato_IsAfk(int client)
{
	if (TitanAfk_Is(client))
	{
		return true;
	}
	return GetFeatureStatus(FeatureType_Native, "IdleSys_GetIdleTime") == FeatureStatus_Available
		&& IdleSys_GetIdleTime(client) >= POTATO_AFK_SECONDS;
}

/** May hold the potato: an active (not AFK) living human on RED or BLU. */
static bool Potato_CanHold(int client)
{
	return Cons_IsHuman(client) && IsPlayerAlive(client) && GetClientTeam(client) >= 2 && !Potato_IsAfk(client);
}

/** Why `client` (0 = gone) may no longer hold it, for chat and the log. */
static void Potato_DropReason(int client, char[] reason, int maxlen)
{
	if (!Cons_IsHuman(client))
	{
		strcopy(reason, maxlen, "left");
	}
	else if (GetClientTeam(client) < 2)
	{
		strcopy(reason, maxlen, "went to spectate");
	}
	else if (!IsPlayerAlive(client))
	{
		strcopy(reason, maxlen, "died");
	}
	else
	{
		strcopy(reason, maxlen, "went AFK");
	}
}

/** A random player who may hold it, other than `skip`; `skip` itself when nobody else may. 0 = nobody. */
static int Potato_Pick(int skip)
{
	int players[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != skip && Potato_CanHold(i))
		{
			players[count++] = i;
		}
	}
	if (count > 0)
	{
		return players[GetRandomInt(0, count - 1)];
	}
	return Potato_CanHold(skip) ? skip : 0;
}

static bool Potato_Ticking()
{
	return s_iPotatoHolder != 0;
}

/** Refusals before the consume: the Hot Potato is not spent. */
bool Potato_CheckUsable(int client)
{
	if (Potato_Ticking())
	{
		Titan_PrintPlain(client, "\x07FF4040A Hot Potato is already ticking. The item was not consumed.");
	}
	else if (Cons_CooldownLeft(s_iPotatoAt, g_cvHotPotatoCooldown) > 0)
	{
		Cons_PrintCooldown(client, "Hot Potato", Cons_CooldownLeft(s_iPotatoAt, g_cvHotPotatoCooldown));
	}
	else if (Potato_Pick(client) == 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Nobody active is alive to catch a Hot Potato. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: the potato lands on a random active player. False = refund. */
bool Potato_Apply(int client)
{
	if (Potato_Ticking() || Cons_CooldownLeft(s_iPotatoAt, g_cvHotPotatoCooldown) > 0)
	{
		return false;
	}
	int holder = Potato_Pick(client);
	if (holder == 0)
	{
		return false;
	}
	s_iPotatoAt = GetTime();
	s_iPotatoLeft = POTATO_FUSE;
	s_iPotatoPasses = 0;
	s_iPotatoSerial++;
	Potato_Give(holder);
	CreateTimer(1.0, Timer_PotatoTick, s_iPotatoSerial, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	char name[TITAN_CHAT_NAME_BYTES], target[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	TitanChat_StyledName(holder, target, sizeof(target));
	Titan_PrintPlainAll("%s tossed a \x07FF8C00Hot Potato\x01 to %s! Hit someone to pass it on before it goes off in %d seconds.",
		name, target, POTATO_FUSE);
	LogMessage("Hot Potato: %L tossed it to %L (random active player, AFK skipped)", client, holder);
	return true;
}

/** `holder` gets the potato: the marker and the label move to them. */
// Game rule, not a cosmetic (#1446): the marker and the label stay on a cloaked or disguised holder.
static void Potato_Give(int holder)
{
	Potato_RemoveMarker();
	s_iPotatoHolder = GetClientUserId(holder);
	s_flPotatoPassedAt = GetEngineTime();
	int particle = Titan_AttachParticle(holder, POTATO_MARKER, 0.0, "head");
	s_iPotatoParticle = particle == -1 ? INVALID_ENT_REFERENCE : EntIndexToEntRef(particle);
	EmitSoundToAll(POTATO_BEEP, holder);
	PrintHintText(holder, "You have the Hot Potato! Hit someone to pass it on. %d s", s_iPotatoLeft);
	Potato_Annotate(holder);
}

/** The "Hot Potato N s" label over the holder, for everyone; refreshed every tick. */
static void Potato_Annotate(int holder)
{
	Event annotation = CreateEvent("show_annotation");
	if (annotation == null)
	{
		return;
	}
	char text[48];
	Format(text, sizeof(text), "Hot Potato: %d s", s_iPotatoLeft);
	float pos[3];
	GetClientAbsOrigin(holder, pos);
	annotation.SetString("text", text);
	annotation.SetString("play_sound", "misc/null.wav");
	annotation.SetFloat("worldPosX", pos[0]);
	annotation.SetFloat("worldPosY", pos[1]);
	annotation.SetFloat("worldPosZ", pos[2] + 90.0);
	annotation.SetFloat("lifetime", 1.5);
	annotation.SetInt("id", POTATO_ANNOTATION);
	annotation.SetInt("follow_entindex", holder);
	annotation.Fire();
}

static void Potato_HideAnnotation()
{
	Event hide = CreateEvent("hide_annotation");
	if (hide != null)
	{
		hide.SetInt("id", POTATO_ANNOTATION);
		hide.Fire();
	}
}

void Potato_RemoveMarker()
{
	int particle = EntRefToEntIndex(s_iPotatoParticle);
	s_iPotatoParticle = INVALID_ENT_REFERENCE;
	if (particle > MaxClients)
	{
		RemoveEntity(particle);
	}
}

/** player_hurt: the holder hit another active player: it passes to them. */
public void Event_PotatoHurt(Event event, const char[] name, bool dontBroadcast)
{
	if (!Potato_Ticking() || event.GetInt("attacker") != s_iPotatoHolder
		|| GetEngineTime() - s_flPotatoPassedAt < POTATO_PASS_GRACE)
	{
		return;
	}
	int from = GetClientOfUserId(s_iPotatoHolder);
	int to = GetClientOfUserId(event.GetInt("userid"));
	if (to == from || !Potato_CanHold(to))
	{
		return;
	}
	s_iPotatoPasses++;
	Potato_Give(to);
	char fromName[TITAN_CHAT_NAME_BYTES], toName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(from, fromName, sizeof(fromName));
	TitanChat_StyledName(to, toName, sizeof(toName));
	Titan_PrintPlainAll("%s passed the \x07FF8C00Hot Potato\x01 to %s! %d s left.", fromName, toName, s_iPotatoLeft);
	LogMessage("Hot Potato: %L passed it to %L (pass %d, %d s left)", from, to, s_iPotatoPasses, s_iPotatoLeft);
}

public Action Timer_PotatoTick(Handle timer, int serial)
{
	if (serial != s_iPotatoSerial || !Potato_Ticking())
	{
		return Plugin_Stop;
	}
	int holder = GetClientOfUserId(s_iPotatoHolder);
	if (!Potato_CanHold(holder))
	{
		if (!Potato_HandOff(holder))
		{
			return Plugin_Stop;
		}
		holder = GetClientOfUserId(s_iPotatoHolder);
	}
	s_iPotatoLeft--;
	if (s_iPotatoLeft > 0)
	{
		EmitSoundToAll(POTATO_BEEP, holder);
		PrintHintText(holder, "You have the Hot Potato! Hit someone to pass it on. %d s", s_iPotatoLeft);
		Potato_Annotate(holder);
		return Plugin_Continue;
	}
	Potato_End();
	float pos[3];
	GetClientAbsOrigin(holder, pos);
	pos[2] += 40.0;
	Cons_Particle(pos, PARTY_CONFETTI, 3.0);
	EmitGameSoundToAll(PARTY_HORN, holder);
	PrintHintText(holder, "The Hot Potato went off on you!");
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(holder, name, sizeof(name));
	Titan_PrintPlainAll("The \x07FF8C00Hot Potato\x01 went off on %s in a blast of confetti!", name);
	LogMessage("Hot Potato: went off on %L after %d passes", holder, s_iPotatoPasses);
	return Plugin_Stop;
}

/** The holder (0 = gone) may no longer hold it: it moves to another active player. False = it fizzled out. */
static bool Potato_HandOff(int holder)
{
	char reason[24];
	Potato_DropReason(holder, reason, sizeof(reason));
	int next = Potato_Pick(holder);
	if (next == 0)
	{
		Potato_End();
		Titan_PrintPlainAll("The \x07FF8C00Hot Potato\x01 fizzled out: nobody active was left to hold it.");
		LogMessage("Hot Potato: fizzled out after %d passes (holder %s, nobody active left)", s_iPotatoPasses, reason);
		return false;
	}
	s_iPotatoPasses++;
	Potato_Give(next);
	char nextName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(next, nextName, sizeof(nextName));
	Titan_PrintPlainAll("The \x07FF8C00Hot Potato\x01 holder %s, so it bounced to %s! %d s left.", reason, nextName, s_iPotatoLeft);
	if (Cons_IsHuman(holder))
	{
		LogMessage("Hot Potato: %L %s, handed to %L (%d s left)", holder, reason, next, s_iPotatoLeft);
	}
	else
	{
		LogMessage("Hot Potato: holder %s, handed to %L (%d s left)", reason, next, s_iPotatoLeft);
	}
	return true;
}

static void Potato_End()
{
	Potato_RemoveMarker();
	Potato_HideAnnotation();
	s_iPotatoHolder = 0;
	s_iPotatoSerial++;
}
