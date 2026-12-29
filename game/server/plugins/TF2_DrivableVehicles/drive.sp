// The driver: speed, turning, brake, horn and sounds.

/** One command of the driver: speed, turning, brake, horn, and Reload to turn a tipped vehicle back up. */
void DriveVehicle(int client, int iVehicle, int buttons)
{
	float fAngle[3];
	GetEntPropVector(iVehicle, Prop_Send, "m_angRotation", fAngle);

	if (fAngle[0] >= 60.0 || fAngle[0] <= -60.0 || fAngle[2] >= 45.0 || fAngle[2] <= -45.0)
	{
		if (g_fPlayerData[client][0] != 0.0)
		{
			g_fPlayerData[client][0] = 0.0;
			StopVehicleSounds(iVehicle); // the engine sound has a loop: it plays until it is stopped
		}
		if (buttons & IN_RELOAD)
		{
			fAngle[0] = TurnToLevel(fAngle[0]);
			fAngle[2] = TurnToLevel(fAngle[2]);
			AnglesNormalize(fAngle);
			TeleportEntity(iVehicle, NULL_VECTOR, fAngle, NULL_VECTOR);
		}
		return;
	}

	float fNow = GetGameTime();
	float fSpeed = g_fPlayerData[client][0];

	if (buttons & (IN_FORWARD | IN_BACK))
	{
		if (buttons & IN_FORWARD)
		{
			fSpeed += 1.0;
		}
		if (buttons & IN_BACK)
		{
			fSpeed -= 1.0;
		}
	}
	else if (fSpeed > 0.0)
	{
		fSpeed -= 0.5;
	}
	else if (fSpeed < 0.0)
	{
		fSpeed += 0.5;
	}

	if (fSpeed == 0.0)
	{
		// Once: every stop is a message to all players.
		if (g_fPlayerData[client][2] != 0.0)
		{
			StopSound(iVehicle, SNDCHAN_AUTO, g_strVehicleSound[0]);
			g_fPlayerData[client][2] = 0.0;
		}
	}
	else if (g_fPlayerData[client][2] <= fNow)
	{
		StopSound(iVehicle, SNDCHAN_AUTO, g_strVehicleSound[0]);
		EmitSoundToAll(g_strVehicleSound[0], iVehicle, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, SpeedVolume(fSpeed, 100.0));
		g_fPlayerData[client][2] = fNow + 4.0;
	}

	float fTurn = SquareRoot(FloatAbs(fSpeed / 250.0));
	if (fSpeed <= 0.0)
	{
		fTurn = -fTurn;
	}
	if (buttons & IN_MOVELEFT)
	{
		fAngle[1] += fTurn;
	}
	if (buttons & IN_MOVERIGHT)
	{
		fAngle[1] -= fTurn;
	}

	if (buttons & IN_JUMP)
	{
		if (fSpeed >= 3.0 || fSpeed <= -3.0)
		{
			if (fSpeed >= 5.0)
			{
				fSpeed -= 5.0;
			}
			else if (fSpeed <= -5.0)
			{
				fSpeed += 5.0;
			}
			if (g_fPlayerData[client][4] <= fNow)
			{
				EmitSoundToAll(g_strVehicleSound[2], iVehicle, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, SpeedVolume(fSpeed, 50.0));
				g_fPlayerData[client][4] = fNow + 0.05;
			}
		}
		else if (g_fPlayerData[client][4] != 0.0)
		{
			StopSound(iVehicle, SNDCHAN_AUTO, g_strVehicleSound[2]);
			g_fPlayerData[client][4] = 0.0;
		}
	}

	if (buttons & IN_RELOAD && g_fPlayerData[client][3] <= fNow)
	{
		EmitSoundToAll(g_strVehicleSound[1], iVehicle, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, 0.8);
		g_fPlayerData[client][3] = fNow + 1.0;
	}

	g_fPlayerData[client][0] = fSpeed;

	float fPitch = DegToRad(fAngle[0]);
	float fYaw = DegToRad(fAngle[1]);
	float fVelocity[3];
	fVelocity[0] = fSpeed * Cosine(fPitch) * Cosine(fYaw);
	fVelocity[1] = fSpeed * Cosine(fPitch) * Sine(fYaw);
	fVelocity[2] = -40.0;
	TeleportEntity(iVehicle, NULL_VECTOR, fAngle, fVelocity);
}

/** One degree closer to 0, and no further: an axis that is level stays level. */
float TurnToLevel(float fDegrees)
{
	if (fDegrees > 1.0)
	{
		return fDegrees - 1.0;
	}
	return fDegrees < -1.0 ? fDegrees + 1.0 : 0.0;
}

void StopVehicleSounds(int iVehicle)
{
	for (int i = 0; i < sizeof(g_strVehicleSound); i++)
	{
		StopSound(iVehicle, SNDCHAN_AUTO, g_strVehicleSound[i]);
	}
}

float SpeedVolume(float fSpeed, float fScale)
{
	float fVolume = SquareRoot(SquareRoot(FloatAbs(fSpeed)) / fScale);
	return fVolume > 1.0 ? 1.0 : fVolume;
}
