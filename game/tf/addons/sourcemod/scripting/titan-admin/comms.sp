// titan-admin: mutes, gags and silences that hold until they end.
//
// SourceMod's basecomm forgets them when the player reconnects and at every
// map change, knows no length and one server only. Here each one gets an end:
// the minutes after the name (`sm_gag <player> <minutes>`, also `sm_mute` and
// `sm_silence`), else COMMS_DEFAULT_MINUTES. Until then it is put back after
// a reconnect or a map change, and then it is taken off.
//
// By staff on an official server: `admin.comms` tells the website, and the
// `comms` section carries it to every titan server. By a player vote or the
// server console: this server only. Lifting one always tells the website.
//
// For a whole group (`sm_mute @all`) it is quiet on this server only: a longer
// mute of one player stays, and `sm_unmute @all` lifts only what a group got.
//
// `s_hHolds` keeps what changed on this server, so it counts at once and also
// while the API is down. When the website has answered, its section decides,
// so an ungag on another server works here too. It is also in a file: each
// plugin update loads this plugin anew at the next map change (hold-file.inc).

#define BASECOMM_LIBRARY "basecomm"
#define COMMS_SECTION "comms"
#define COMMS_GAG 0
#define COMMS_MUTE 1
#define COMMS_KINDS 2
/** Same as NETWORK_GAG_MS on the website (services/chat/network-gags.ts). */
#define COMMS_DEFAULT_MINUTES 60
/** Same as ADMIN_COMMS_MAX_MINUTES in the contract. */
#define COMMS_MAX_MINUTES 10080
/** An ungag here beats an older website answer this long, at most. */
#define COMMS_LIFTED_SECONDS 3600
/** This long after the website accepted a change, its section decides. */
#define COMMS_SETTLE_SECONDS 60
#define COMMS_CHECK_SECONDS 5.0
/** A player who just joined does not see a chat line sent at once. */
#define COMMS_TELL_SECONDS 8.0
/** s_iChange: lifted in this frame (a positive value is the minutes of a new one). */
#define COMMS_LIFTED -1
/** CommsHold.sent of a mute for a whole group: it never goes to the website. */
#define COMMS_GROUP -1
/** The file of s_hHolds. */
#define COMMS_HOLD_FILE "comms"

/** A change made on this server. `on` false: lifted, whatever the section still says. */
enum struct CommsHold
{
	bool on;
	int end;    // unix seconds
	int sent;   // when the website accepted it, 0 = not (yet), COMMS_GROUP = stays here
	bool asked; // the website was told and has not answered yet
}

bool g_bBaseComm;

static StringMap s_hHolds;                             // "<kind>:<SteamID64>" → CommsHold
static bool s_bUnsaved;                                // s_hHolds is newer than its file
static bool s_bApplying;                               // the change comes from here, not from staff
static bool s_bFrame;                                  // Comms_OnFrame is on its way
static int s_iMinutes;                                 // length typed in the command that runs now
static bool s_bSilence;                                // that command is sm_silence
static bool s_bGroup;                                  // that command is for a whole group, such as @all
static bool s_bHeld[MAXPLAYERS + 1][COMMS_KINDS];      // muted or gagged with a known end
static bool s_bTelling[MAXPLAYERS + 1];                // Timer_CommsTell is on its way
static int s_iChange[MAXPLAYERS + 1][COMMS_KINDS];     // changed in this frame, 0 = no
static int s_iStaff[MAXPLAYERS + 1];                   // userid of the staff member who did it

void Comms_Init()
{
	s_hHolds = new StringMap();
	Comms_LoadHolds();
	AddCommandListener(Comms_OnCommand, "sm_mute");
	AddCommandListener(Comms_OnCommand, "sm_gag");
	AddCommandListener(Comms_OnCommand, "sm_silence");
	AddCommandListener(Comms_OnCommand, "sm_unmute");
	AddCommandListener(Comms_OnCommand, "sm_ungag");
	AddCommandListener(Comms_OnCommand, "sm_unsilence");
	CreateTimer(COMMS_CHECK_SECONDS, Timer_CommsCheck, _, TIMER_REPEAT);
}

/** What was given before a plugin update still counts. */
static void Comms_LoadHolds()
{
	HoldFile_Load(s_hHolds, COMMS_HOLD_FILE, sizeof(CommsHold), CommsHold::end);
	StringMapSnapshot keys = s_hHolds.Snapshot();
	char key[48];
	CommsHold hold;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		if (s_hHolds.GetArray(key, hold, sizeof(hold)) && hold.asked)
		{
			// Its answer went to the plugin before this one; titan-api still sends the event.
			hold.asked = false;
			hold.sent = GetTime();
			s_hHolds.SetArray(key, hold, sizeof(hold));
		}
	}
	delete keys;
}

void Comms_SaveHolds()
{
	if (s_bUnsaved)
	{
		s_bUnsaved = false;
		HoldFile_Save(s_hHolds, COMMS_HOLD_FILE, sizeof(CommsHold), CommsHold::end);
	}
}

void Comms_Reset(int client)
{
	s_iStaff[client] = 0;
	s_bTelling[client] = false;
	for (int kind = 0; kind < COMMS_KINDS; kind++)
	{
		s_bHeld[client][kind] = false;
		s_iChange[client][kind] = 0;
	}
}

void Comms_OnClientDisconnect(int client)
{
	Comms_Send(client);
	Comms_Reset(client);
}

static int Comms_Now()
{
	return g_bApi ? TitanAPI_Now() : GetTime();
}

/** The key of a player in s_hHolds; false until Steam confirmed the account. */
static bool Comms_Key(int client, int kind, char[] key, int maxlen)
{
	char steamId[32];
	if (!GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		return false;
	}
	FormatEx(key, maxlen, "%d:%s", kind, steamId);
	return true;
}

static void Comms_Hold(const char[] key, bool on, int end, int sent = 0)
{
	CommsHold hold;
	hold.on = on;
	hold.end = end;
	hold.sent = sent;
	hold.asked = false;
	s_hHolds.SetArray(key, hold, sizeof(hold));
	s_bUnsaved = true;
}

/** Whether the player is muted or gagged now, and until when. */
static bool Comms_Wanted(int client, int kind, const char[] key, int &end)
{
	CommsHold hold;
	int now = Comms_Now();
	if (s_hHolds.GetArray(key, hold, sizeof(hold)))
	{
		bool settled = hold.sent > 0 && now - hold.sent >= COMMS_SETTLE_SECONDS && g_bApi && TitanAPI_IsOnline();
		if (hold.end > now && !settled)
		{
			end = hold.end;
			return hold.on;
		}
		s_hHolds.Remove(key);
		s_bUnsaved = true;
	}
	return g_bApi && TitanAPI_GetInt(client, kind == COMMS_GAG ? "comms.gagUntil" : "comms.muteUntil", end) && end > now;
}

/** Give basecomm the state the player should have. */
void Comms_Sync(int client)
{
	if (!g_bBaseComm || !Admin_IsHuman(client))
	{
		return;
	}
	char key[48];
	for (int kind = 0; kind < COMMS_KINDS; kind++)
	{
		if (!Comms_Key(client, kind, key, sizeof(key)))
		{
			return;
		}
		int end;
		bool wanted = Comms_Wanted(client, kind, key, end);
		bool active = kind == COMMS_GAG ? BaseComm_IsClientGagged(client) : BaseComm_IsClientMuted(client);
		if (wanted == active)
		{
			s_bHeld[client][kind] = active;
		}
		else if (wanted)
		{
			Comms_Apply(client, kind, true);
			if (!s_bTelling[client])
			{
				s_bTelling[client] = true;
				CreateTimer(COMMS_TELL_SECONDS, Timer_CommsTell, GetClientUserId(client));
			}
		}
		else if (s_bHeld[client][kind])
		{
			Comms_Apply(client, kind, false);
			PrintToChat(client, "%sYou can use %s again.", TITAN_CHAT_TAG, kind == COMMS_GAG ? "the chat" : "voice chat");
		}
		else
		{
			// Muted before this plugin was loaded: it ends too.
			Comms_Hold(key, true, Comms_Now() + COMMS_DEFAULT_MINUTES * 60);
			s_bHeld[client][kind] = true;
		}
	}
}

void Comms_SyncAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Comms_Sync(client);
	}
}

static void Comms_Apply(int client, int kind, bool on)
{
	s_bApplying = true;
	if (kind == COMMS_GAG)
	{
		BaseComm_SetClientGag(client, on);
	}
	else
	{
		BaseComm_SetClientMute(client, on);
	}
	s_bApplying = false;
	s_bHeld[client][kind] = on;
}

/** Tell a player who is still muted or gagged how long it lasts. */
public Action Timer_CommsTell(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Admin_IsHuman(client))
	{
		return Plugin_Stop;
	}
	s_bTelling[client] = false;
	char key[48];
	for (int kind = 0; kind < COMMS_KINDS; kind++)
	{
		int end;
		if (s_bHeld[client][kind] && Comms_Key(client, kind, key, sizeof(key)) && Comms_Wanted(client, kind, key, end))
		{
			int minutes = (end - Comms_Now() + 59) / 60;
			PrintToChat(client, "%sYou can't use %s for %d more min.", TITAN_CHAT_TAG, kind == COMMS_GAG ? "the chat" : "voice chat", minutes);
		}
	}
	return Plugin_Stop;
}

public Action Timer_CommsCheck(Handle timer)
{
	Comms_SyncAll();
	Comms_SaveHolds();
	return Plugin_Continue;
}

/* ------------------------- mutes and gags given here ------------------------- */

/** Before basecomm runs the command: remember the minutes after the name. */
public Action Comms_OnCommand(int client, const char[] command, int argc)
{
	s_iMinutes = 0;
	s_bSilence = StrEqual(command, "sm_silence", false);
	s_bGroup = CommsGroup_Begin(client, argc);
	if (s_bGroup)
	{
		Comms_NextFrame(); // forgets it
	}
	if (argc < 2 || (client != 0 && !CheckCommandAccess(client, command, ADMFLAG_CHAT)))
	{
		return Plugin_Continue;
	}
	char arg[16];
	int minutes;
	GetCmdArg(2, arg, sizeof(arg));
	if (StringToIntEx(arg, minutes) == strlen(arg) && minutes > 0)
	{
		s_iMinutes = minutes > COMMS_MAX_MINUTES ? COMMS_MAX_MINUTES : minutes;
		Comms_NextFrame();
	}
	return Plugin_Continue;
}

public void BaseComm_OnClientMute(int client, bool muteState)
{
	Comms_OnChange(client, COMMS_MUTE, muteState);
}

public void BaseComm_OnClientGag(int client, bool gagState)
{
	Comms_OnChange(client, COMMS_GAG, gagState);
}

static void Comms_OnChange(int client, int kind, bool on)
{
	char key[48];
	if (s_bApplying || !Admin_IsHuman(client) || !Comms_Key(client, kind, key, sizeof(key)))
	{
		return;
	}
	int minutes = s_iMinutes > 0 ? s_iMinutes : COMMS_DEFAULT_MINUTES;
	if (s_bGroup)
	{
		Comms_OnGroupChange(client, kind, key, on, minutes);
		return;
	}
	Comms_Hold(key, on, Comms_Now() + (on ? minutes * 60 : COMMS_LIFTED_SECONDS));
	s_bHeld[client][kind] = on;
	s_iChange[client][kind] = on ? minutes : COMMS_LIFTED;
	Comms_NextFrame();
}

/**
 * One player of a group: what they got on their own stays, and Comms_Sync gives it back when the group's is lifted.
 * s_iChange stays 0, so the website is not told.
 */
static void Comms_OnGroupChange(int client, int kind, const char[] key, bool on, int minutes)
{
	int end, until = Comms_Now() + minutes * 60;
	CommsHold hold;
	if (on)
	{
		CommsGroup_Muted(minutes);
		s_bHeld[client][kind] = true;
		if (!Comms_Wanted(client, kind, key, end) || end < until)
		{
			Comms_Hold(key, true, until, COMMS_GROUP);
		}
		return;
	}
	if (s_hHolds.GetArray(key, hold, sizeof(hold)) && hold.on && hold.sent == COMMS_GROUP)
	{
		s_hHolds.Remove(key);
		s_bUnsaved = true;
	}
	s_bHeld[client][kind] = false;
	if (Comms_Wanted(client, kind, key, end))
	{
		CommsGroup_Kept();
	}
}

/**
 * A staff member in game logged an action on `target` (log.sp). basecomm logs
 * right after its forwards; a player vote uses the natives, which log nothing.
 */
void Comms_OnStaffAction(int staff, int target)
{
	if (target <= 0 || target > MaxClients)
	{
		return;
	}
	// sm_silence calls no forward for what the player already has: give that the new length.
	if (g_bBaseComm && s_bSilence && s_iMinutes > 0 && Admin_IsHuman(target)
		&& BaseComm_IsClientGagged(target) && BaseComm_IsClientMuted(target))
	{
		for (int kind = 0; kind < COMMS_KINDS; kind++)
		{
			if (s_iChange[target][kind] == 0)
			{
				Comms_OnChange(target, kind, true);
			}
		}
	}
	if (s_bGroup)
	{
		CommsGroup_Tell(staff);
	}
	if (s_iChange[target][COMMS_GAG] != 0 || s_iChange[target][COMMS_MUTE] != 0)
	{
		s_iStaff[target] = GetClientUserId(staff);
	}
}

static void Comms_NextFrame()
{
	if (!s_bFrame)
	{
		s_bFrame = true;
		RequestFrame(Comms_OnFrame);
	}
}

/** By now it is known who did it: tell the website, and the staff member how long it lasts. */
public void Comms_OnFrame(any data)
{
	s_bFrame = false;
	s_iMinutes = 0;
	s_bGroup = false;
	int told;
	for (int target = 1; target <= MaxClients; target++)
	{
		int userId = s_iStaff[target];
		int minutes = s_iChange[target][COMMS_GAG] > 0 ? s_iChange[target][COMMS_GAG] : s_iChange[target][COMMS_MUTE];
		bool sent = Comms_Send(target);
		int staff = GetClientOfUserId(userId);
		if (minutes > 0 && staff > 0 && userId != told)
		{
			told = userId;
			PrintToChat(staff, "%sThis lasts %d min on %s. For another length, type the minutes after the name.",
				TITAN_CHAT_TAG, minutes, sent ? "every Titan server" : "this server");
		}
	}
}

/** Send what changed for the player in this frame. True when the website gets it. */
static bool Comms_Send(int client)
{
	bool staff = s_iStaff[client] != 0;
	bool sent;
	s_iStaff[client] = 0;
	for (int kind = 0; kind < COMMS_KINDS; kind++)
	{
		int change = s_iChange[client][kind];
		s_iChange[client][kind] = 0;
		if (change == COMMS_LIFTED || (change > 0 && staff))
		{
			sent = Comms_Emit(client, kind, change > 0 ? change : 0) || sent;
		}
	}
	if (sent)
	{
		TitanAPI_RequestFlush();
	}
	return sent;
}

/** Queue `admin.comms`; 0 minutes lifts it. */
static bool Comms_Emit(int client, int kind, int minutes)
{
	char steamId[32], key[48];
	CommsHold hold;
	if (!Admin_CanEmit() || !GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId))
		|| !Comms_Key(client, kind, key, sizeof(key)) || !s_hHolds.GetArray(key, hold, sizeof(hold)))
	{
		return false;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("kind", kind == COMMS_GAG ? "gag" : "mute");
	payload.SetInt("minutes", minutes);
	payload.SetString("targetSteamId", steamId);
	DataPack pack = new DataPack();
	pack.WriteString(key);
	pack.WriteCell(hold.on);
	pack.WriteCell(hold.end);
	bool queued = TitanAPI_EmitWithCallback(0, TITAN_EV_ADMIN_COMMS, payload, TITAN_EV_ADMIN_COMMS_FLAGS, Comms_OnResult, pack);
	delete payload;
	if (!queued)
	{
		delete pack;
		return false;
	}
	hold.asked = true;
	s_hHolds.SetArray(key, hold, sizeof(hold));
	s_bUnsaved = true;
	return true;
}

/** Accepted: the section decides soon. Anything else: the change stays on this server. */
public void Comms_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	if (status == TitanEvent_Retry)
	{
		return; // still queued
	}
	char key[48];
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	pack.ReadString(key, sizeof(key));
	bool on = view_as<bool>(pack.ReadCell());
	int end = pack.ReadCell();
	delete pack;
	CommsHold hold;
	// A later change of the same player waits for its own answer.
	if (s_hHolds.GetArray(key, hold, sizeof(hold)) && hold.on == on && hold.end == end)
	{
		hold.asked = false;
		if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
		{
			hold.sent = Comms_Now();
		}
		s_bUnsaved = true;
		s_hHolds.SetArray(key, hold, sizeof(hold));
	}
}
