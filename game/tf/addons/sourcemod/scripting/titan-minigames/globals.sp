// titan-minigames: shared state and helpers.

bool g_bApi;

/** Humans in game (legacy GetConnectedPlayerCount / GetPlayerCount). */
int Minigames_HumanCount()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i))
		{
			count++;
		}
	}
	return count;
}

/** TF2 HUD notification (legacy ShowGameMessage via game_text_tf). */
void Minigames_GameMessage(const char[] message, const char[] icon, float duration)
{
	int entity = CreateEntityByName("game_text_tf");
	if (entity == -1)
	{
		return;
	}
	DispatchKeyValue(entity, "message", message);
	DispatchKeyValue(entity, "display_to_team", "0");
	DispatchKeyValue(entity, "icon", icon);
	DispatchKeyValue(entity, "targetname", "titan_minigame_message");
	DispatchKeyValue(entity, "background", "0");
	DispatchSpawn(entity);
	AcceptEntityInput(entity, "Display", entity, entity);
	Titan_KillEntityIn(entity, duration);
}

/** Decode standard base64 (OpenTDB `encode=base64`) into `out` (NUL-terminated). */
int Minigames_DecodeBase64(const char[] input, char[] out, int maxlen)
{
	int buffer = 0, bits = 0, written = 0;
	for (int i = 0; input[i] != '\0'; i++)
	{
		int c = input[i];
		int value;
		if (c >= 'A' && c <= 'Z')
		{
			value = c - 'A';
		}
		else if (c >= 'a' && c <= 'z')
		{
			value = c - 'a' + 26;
		}
		else if (c >= '0' && c <= '9')
		{
			value = c - '0' + 52;
		}
		else if (c == '+')
		{
			value = 62;
		}
		else if (c == '/')
		{
			value = 63;
		}
		else
		{
			continue;   // '=' padding and whitespace
		}
		buffer = (buffer << 6) | value;
		bits += 6;
		if (bits >= 8)
		{
			bits -= 8;
			if (written < maxlen - 1)
			{
				out[written++] = (buffer >> bits) & 0xFF;
			}
		}
	}
	out[written] = '\0';
	return written;
}
