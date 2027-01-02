#!/bin/zsh
# Veröffentlicht den Mitteilungs-Dienst bei Cloudflare. Nur mit Stephans Okay: FREIGABE=ja server/veroeffentlichen.sh   Nur bauen: PROBE=ja server/veroeffentlichen.sh
# Schlüssel liegen nur in _privat/ (vapid-privat.txt, verwaltung.txt) und werden nie angezeigt. Liegt dort auch github-karten.txt, geht der Kartenwecker an (README, „Kartenwecker“). Muster: Rauhnächte/veroeffentlichen.sh
set -euo pipefail
cd "$(dirname "$0")"; P=../_privat
[[ "${FREIGABE:-}" == "ja" || "${PROBE:-}" == "ja" ]] || { echo "Abbruch: nur mit FREIGABE=ja (Stephans Okay)"; exit 1; }
WRANGLER="/Users/stephanhandel/KI Projekte/Kühlschrank Eltern/seite/node_modules/.bin/wrangler"
for f in vapid-privat vapid-oeffentlich verwaltung; do [[ -s "$P/$f.txt" ]] || { echo "Fehler: _privat/$f.txt fehlt"; exit 1; }; done
grep -qF "$(tr -d '\n' < $P/vapid-oeffentlich.txt)" wrangler.jsonc || { echo "Fehler: VAPID_PUBLIC_KEY passt nicht zu _privat"; exit 1; }
[[ "${PROBE:-}" == "ja" ]] && { "$WRANGLER" deploy --dry-run; exit 0; }
umask 077; trap 'rm -f $P/secrets.json' EXIT; trap 'exit 130' INT TERM HUP
node -e 'const fs=require("fs"),l=f=>fs.readFileSync(`../_privat/${f}.txt`,"utf8").trim();g=fs.existsSync("../_privat/github-karten.txt")?{GITHUB_KARTEN:l("github-karten")}:{};fs.writeFileSync("../_privat/secrets.json",JSON.stringify({VAPID_PRIVATE_KEY:l("vapid-privat"),MITTEILUNGEN_VERWALTUNG:l("verwaltung"),...g}),{mode:0o600})'
"$WRANGLER" deploy --secrets-file $P/secrets.json
echo "https://powder-mitteilungen.stephanhandel.workers.dev/" > $P/adresse.txt
