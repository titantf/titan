// titan-effects: Ubercharge Music, one track at a time for each listener (#4326).
//
// The track plays from the Medic only: from the patient as well, everybody near
// heard it twice. Each listener's track is remembered with its Medic, so the next
// charge (a Vaccinator has up to four in a row) stops it before the new one starts.

/** The track sent last to each listener, "" = none, and the Medic it plays from. */
static char s_sUberTrack[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
static int s_iUberMedic[MAXPLAYERS + 1];
static float s_fUberStart[MAXPLAYERS + 1];
/** Charges with music on this map, and tracks that a newer one stopped (one log line at map end). */
static int s_iUberCharges;
static int s_iUberStops;

static void UberMusic_Forget(int listener)
{
	s_sUberTrack[listener][0] = '\0';
	s_iUberMedic[listener] = 0;
	s_fUberStart[listener] = 0.0;
}

/** Stops the track a listener hears, for them only. False when they had none. */
bool UberMusic_Silence(int listener)
{
	if (s_sUberTrack[listener][0] == '\0')
	{
		return false;
	}
	if (Effects_IsHuman(listener))
	{
		Sound_Precache(s_sUberTrack[listener]);
		EmitSoundToClient(listener, s_sUberTrack[listener], s_iUberMedic[listener], SNDCHAN_UBERMUSIC, _, SND_STOP);
	}
	UberMusic_Forget(listener);
	return true;
}

/** A Medic's charge: the track for everyone with Server Music on who can take it. */
void UberMusic_Play(const char[] sound, int medic)
{
	Worn_UsedSound(sound);
	Sound_Precache(sound);
	s_iUberCharges++;
	float now = GetGameTime();
	float from[3], at[3];
	GetClientAbsOrigin(medic, from);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Effects_IsHuman(i) || g_Settings[i].mute || !g_Settings[i].music)
		{
			continue;
		}
		GetClientAbsOrigin(i, at);
		float since = s_sUberTrack[i][0] == '\0' ? -1.0 : now - s_fUberStart[i];
		if (!UberMusic_Takes(s_iUberMedic[i] == medic, since, GetVectorDistance(from, at)))
		{
			continue;
		}
		if (UberMusic_Silence(i) && since < UBERMUSIC_LENGTH)
		{
			s_iUberStops++;
		}
		strcopy(s_sUberTrack[i], sizeof(s_sUberTrack[]), sound);
		s_iUberMedic[i] = medic;
		s_fUberStart[i] = now;
		EmitSoundToClient(i, sound, medic, SNDCHAN_UBERMUSIC, _, _, g_Settings[i].volume, 100);
	}
}

/** A player leaves: their music stops for everyone, and their own slot is free again. */
void UberMusic_OnClientDisconnect(int client)
{
	UberMusic_Forget(client);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (s_iUberMedic[i] == client)
		{
			UberMusic_Silence(i);
		}
	}
}

void UberMusic_StopAll()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		UberMusic_Silence(i);
	}
}

void UberMusic_OnMapEnd()
{
	if (s_iUberCharges > 0)
	{
		LogMessage("Ubercharge Music: %d charges with music on this map, %d playing tracks stopped for a newer one", s_iUberCharges, s_iUberStops);
	}
	s_iUberCharges = 0;
	s_iUberStops = 0;
	UberMusic_StopAll();
}
