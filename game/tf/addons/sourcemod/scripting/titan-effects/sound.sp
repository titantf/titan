// titan-effects: sound helpers that respect each listener's content pack and
// volume (legacy titan/item/type/function.sp). Custom sounds only reach
// listeners whose `mute` setting is off (the content pack is installed).

#define SNDCHAN_DISPENSER (SNDCHAN_USER_BASE + 14)
#define SNDCHAN_SPAWNMUSIC (SNDCHAN_USER_BASE + 15)
#define SNDCHAN_UPGRADEMUSIC (SNDCHAN_USER_BASE + 16)
#define SNDCHAN_ROUNDMUSIC (SNDCHAN_USER_BASE + 17)
#define SNDCHAN_ROUNDSTART (SNDCHAN_USER_BASE + 18)
#define SNDCHAN_UBERMUSIC (SNDCHAN_USER_BASE + 19)

/** Last voice line per speaker, stopped before the next one (legacy g_sSpeakVoice_Path). */
char g_sVoicePath[MAXPLAYERS + 1][PLATFORM_MAX_PATH];

/** PrecacheSound returns at once for an already precached sample. */
void Sound_Precache(const char[] sound)
{
	if (sound[0] != '\0')
	{
		PrecacheSound(sound);
	}
}

/** Only to `client` (REM, previews, entrance themes, mention sounds), at `scale` of their volume. */
void Sound_ToClient(const char[] sound, int client, const char[] fallback = "", float scale = 1.0)
{
	if (!Effects_IsHuman(client))
	{
		return;
	}
	Worn_UsedSound(sound);
	if (!g_Settings[client].mute)
	{
		Sound_Precache(sound);
		EmitSoundToClient(client, sound, _, _, _, _, g_Settings[client].volume * scale, 100);
	}
	else if (fallback[0] != '\0')
	{
		EmitSoundToClient(client, fallback, _, _, _, _, g_Settings[client].volume * scale, 100);
	}
}

/** A voice line from `speaker` to everyone (stops the speaker's previous line). */
void Sound_Voice(const char[] sound, int speaker, const char[] fallback = "")
{
	if (Effects_IsHuman(speaker))
	{
		Sound_StopVoice(speaker);
		strcopy(g_sVoicePath[speaker], sizeof(g_sVoicePath[]), sound);
	}
	Worn_UsedSound(sound);
	Sound_Precache(sound);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Effects_IsHuman(i))
		{
			continue;
		}
		if (!g_Settings[i].mute)
		{
			EmitSoundToClient(i, sound, speaker, SNDCHAN_VOICE, _, _, g_Settings[i].volume, 100);
		}
		else if (fallback[0] != '\0')
		{
			EmitSoundToClient(i, fallback, speaker, SNDCHAN_VOICE, _, _, g_Settings[i].volume, 100);
		}
	}
}

/** Taunt Music, attached to `entity`, for everyone with Server Music on. */
void Sound_Body(const char[] sound, int entity, const char[] fallback = "")
{
	Worn_UsedSound(sound);
	Sound_Precache(sound);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Effects_IsHuman(i))
		{
			continue;
		}
		if (!g_Settings[i].mute && g_Settings[i].music)
		{
			EmitSoundToClient(i, sound, entity, _, _, _, g_Settings[i].volume, 100);
		}
		else if (fallback[0] != '\0')
		{
			EmitSoundToClient(i, fallback, entity, _, _, _, g_Settings[i].volume, 100);
		}
	}
}

/** Dispenser theme channel (stoppable per dispenser). */
void Sound_Dispenser(const char[] sound, int entity)
{
	Worn_UsedSound(sound);
	Sound_Precache(sound);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Effects_IsHuman(i) && !g_Settings[i].mute && g_Settings[i].music)
		{
			EmitSoundToClient(i, sound, entity, SNDCHAN_DISPENSER, _, _, g_Settings[i].volume, 100);
		}
	}
}

void Sound_StopVoice(int client)
{
	if (g_sVoicePath[client][0] == '\0' || !IsClientInGame(client))
	{
		return;
	}
	static const int channels[] = { SNDCHAN_AUTO, SNDCHAN_WEAPON, SNDCHAN_VOICE, SNDCHAN_ITEM, SNDCHAN_BODY, SNDCHAN_STREAM, SNDCHAN_VOICE_BASE, SNDCHAN_USER_BASE };
	for (int i = 0; i < sizeof(channels); i++)
	{
		StopSound(client, channels[i], g_sVoicePath[client]);
	}
}

void Sound_ClearVoice(int client)
{
	g_sVoicePath[client][0] = '\0';
}

/**
 * Legacy content-pack check before a voice item: tells the player why they
 * cannot hear it. Returns true when the sound may be played.
 */
bool Sound_CheckContent(int client, const char[] what)
{
	if (!g_Settings[client].mute)
	{
		return true;
	}
	if (g_Settings[client].installed)
	{
		PrintToChat(client, C_RED ... MSG_CONTENT_OUTDATED, what);
	}
	else
	{
		PrintToChat(client, C_RED ... MSG_CONTENT_MISSING, what);
	}
	return false;
}
