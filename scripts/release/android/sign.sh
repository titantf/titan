#!/usr/bin/env bash
# Signs the APK of build.sh with the app's own key (#3077) and checks that the
# result carries the certificate in certificate.sha256. Players' phones only
# take an update with this same certificate, so the key is never replaced.
#   sign.sh <folder with one APK> <out>
# Needs ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD.
set -euo pipefail
umask 077
in="${1:?usage: sign.sh <in> <out>}"
out="${2:?usage: sign.sh <in> <out>}"
here=$(cd "$(dirname "$0")" && pwd)

files=("$in"/*.apk)
[ "${#files[@]}" -eq 1 ] || { echo "::error::expected one APK, found ${#files[@]}"; exit 1; }
apk="$out/$(basename "${files[0]}")"
mkdir -p "$out"

key=$(mktemp)
trap 'rm -f "$key"' EXIT
base64 -d <<< "$ANDROID_KEYSTORE_BASE64" > "$key"

tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -n 1)
"$tools/zipalign" -c -P 16 4 "${files[0]}"
"$tools/apksigner" sign --ks "$key" --ks-type PKCS12 --ks-key-alias titan \
	--ks-pass env:ANDROID_KEYSTORE_PASSWORD --v4-signing-enabled false \
	--in "${files[0]}" --out "$apk"

got=$("$tools/apksigner" verify --print-certs "$apk" |
	grep -oiE 'certificate SHA-256 digest: [0-9a-f]{64}' | grep -oE '[0-9a-f]{64}$' | sort -u)
want=$(tr -d '[:space:]' < "$here/certificate.sha256")
if [ "$got" != "$want" ]; then
	echo "::error::the APK carries certificate $got, not $want"
	exit 1
fi
cd "$out"
sha256sum -- *.apk > SHA256SUMS
cat SHA256SUMS
