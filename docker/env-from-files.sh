#!/bin/sh
# Container entrypoint: Docker/Kubernetes secrets as files.
#
# For every NAME_FILE=/path in the environment, export NAME=<file contents>
# (trailing newlines stripped) and drop NAME_FILE, then exec the command.
# Works for any variable (BETTER_AUTH_SECRET_FILE, DATABASE_URL_FILE,
# POLAR_WEBHOOK_SECRET_FILE, ...), so no app needs its own *_FILE support.
# Refuses to start when both NAME and NAME_FILE are set, or the file is
# unreadable, so a typo never silently falls back to a default.
set -eu

for name in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)_FILE=.*$/\1/p'); do
	file=$(printenv "${name}_FILE" || true)
	[ -n "$file" ] || continue
	if [ -n "$(printenv "$name" || true)" ]; then
		echo "env-from-files: both $name and ${name}_FILE are set" >&2
		exit 64
	fi
	if [ ! -r "$file" ]; then
		echo "env-from-files: ${name}_FILE=$file is not readable" >&2
		exit 66
	fi
	value=$(cat "$file")
	export "$name=$value"
	unset "${name}_FILE"
done

exec "$@"
