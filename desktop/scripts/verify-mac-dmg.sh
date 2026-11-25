#!/usr/bin/env bash
# Monte un DMG Stério et vérifie que l’application qu’il contient est
# signée ad hoc (identité « - »). Une app sans signature est refusée :
# macOS la dirait endommagée.
#
# Sans option, le volume est détaché à la fin.
# Avec --keep, il reste monté et la sortie standard reçoit deux lignes
# prêtes pour GITHUB_ENV :
#   STERIO_DMG_MOUNT=/Volumes/…
#   STERIO_EXECUTABLE=/Volumes/…/Sterio.app/Contents/MacOS/Sterio
# Tout le reste va sur la sortie d’erreur, pour ne pas polluer ce fichier.

set -euo pipefail

keep=0
if [[ "${1:-}" == "--keep" ]]; then
  keep=1
  shift
fi

dmg="${1:-}"
if [[ -z "$dmg" || ! -f "$dmg" ]]; then
  echo "Échec : DMG introuvable (${dmg:-chemin absent})." >&2
  exit 1
fi

mount=""

cleanup() {
  status=$?
  trap - EXIT
  if [[ "$keep" -eq 1 && "$status" -eq 0 ]]; then
    exit 0
  fi
  if [[ -n "$mount" ]]; then
    hdiutil detach "$mount" >/dev/null 2>&1 || hdiutil detach -force "$mount" >/dev/null 2>&1 || true
  fi
  exit "$status"
}
trap cleanup EXIT

attach_out="$(hdiutil attach -nobrowse -readonly "$dmg")"
printf '%s\n' "$attach_out" >&2

while IFS= read -r line; do
  if [[ "$line" != *"/Volumes/"* ]]; then
    continue
  fi
  candidate="$(printf '%s\n' "$line" | sed -E 's/^.*(\/Volumes\/.*)$/\1/' | sed -E 's/[[:space:]]+$//')"
  if [[ -n "$candidate" && -d "$candidate/Sterio.app" ]]; then
    mount="$candidate"
    break
  fi
done <<< "$attach_out"

if [[ -z "$mount" ]]; then
  echo "Échec : Sterio.app introuvable dans le volume du DMG." >&2
  exit 1
fi

app="${mount}/Sterio.app"
# --verbose écrit sur la sortie standard : on l’envoie sur l’erreur
# pour que --keep ne produise que les deux lignes de chemins.
codesign --verify --deep --strict --verbose=2 "$app" >&2

sign_info="$(codesign -dv --verbose=4 "$app" 2>&1 || true)"
printf '%s\n' "$sign_info" >&2
if ! printf '%s\n' "$sign_info" | grep -F -q 'Signature=adhoc'; then
  echo "Échec : Signature=adhoc absent." >&2
  echo "Ce contrôle attend une signature ad hoc, pas une absence de signature." >&2
  exit 1
fi

binary="${app}/Contents/MacOS/Sterio"
if [[ ! -f "$binary" ]]; then
  echo "Échec : binaire absent : ${binary}" >&2
  exit 1
fi

if [[ "$keep" -eq 1 ]]; then
  printf 'STERIO_DMG_MOUNT=%s\n' "$mount"
  printf 'STERIO_EXECUTABLE=%s\n' "$binary"
fi
