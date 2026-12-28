// The clock of a run in the center panel (titantf/titan#1653, #4164), like the one of a jump server, for
// every plugin with a run timer: MvM and Deathrun now, jump, surf and bhop maps later. The plugin makes
// the text and decides how often it is drawn; the texts of times are in titan/run-times.inc.
//
//   RunClock_Init()                    once, in OnPluginStart
//   RunClock_Reset(client)             when a player leaves, and for everyone on a new map
//   RunClock_Send(client, text, now)   each draw: it is sent when it changed, or before the panel fades
//
// A hint of another plugin or of the game ("New Item: ...") stays RUNCLOCK_OTHER_HINT seconds before
// the clock is back. The game plays a sound with every hint: a clock is silent.
#if defined _titan_run_clock_included
 #endinput
#endif
#define _titan_run_clock_included

#include <sdktools>

#define RUNCLOCK_TEXT 160        // room for the text
#define RUNCLOCK_AGAIN 3.0       // an unchanged text is sent again before the panel fades
#define RUNCLOCK_OTHER_HINT 4.0
#define RUNCLOCK_SOUND "UI/hint.wav"

static bool s_bRunClockSending;                      // the hint is the clock itself
static float s_flRunClockOther[MAXPLAYERS + 1];      // until then another hint is on the screen
static float s_flRunClockSent[MAXPLAYERS + 1];
static char s_sRunClockText[MAXPLAYERS + 1][RUNCLOCK_TEXT];

stock void RunClock_Init()
{
	UserMsg hint = GetUserMessageId("HintText");
	if (hint != INVALID_MESSAGE_ID)
	{
		HookUserMessage(hint, RunClock_OnHint);
	}
}

stock void RunClock_Reset(int client)
{
	s_flRunClockOther[client] = 0.0;
	s_flRunClockSent[client] = 0.0;
	s_sRunClockText[client][0] = '\0';
}

/** Shows `text` to the player; `now` is GetEngineTime(). */
stock void RunClock_Send(int client, const char[] text, float now)
{
	if (now < s_flRunClockOther[client]
		|| (StrEqual(text, s_sRunClockText[client]) && now - s_flRunClockSent[client] < RUNCLOCK_AGAIN))
	{
		return;
	}
	strcopy(s_sRunClockText[client], RUNCLOCK_TEXT, text);
	s_flRunClockSent[client] = now;
	s_bRunClockSending = true;
	PrintHintText(client, "%s", text);
	s_bRunClockSending = false;
	StopSound(client, SNDCHAN_STATIC, RUNCLOCK_SOUND);
}

/** A hint of another plugin or of the game gets its time on the screen. */
public Action RunClock_OnHint(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	if (s_bRunClockSending)
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < count; i++)
	{
		s_flRunClockOther[players[i]] = GetEngineTime() + RUNCLOCK_OTHER_HINT;
	}
	return Plugin_Continue;
}
