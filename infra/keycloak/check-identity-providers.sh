#!/usr/bin/env bash
# Proves the sign-in with Google and Apple (#177) the chart sets up actually lands on
# a running Keycloak, and asks the providers for the e-mail address only (#538) — and
# that the same Job hardens the live realm (#578, #579, #581, #584) and, once an SMTP
# relay is given, verifies addresses and lets a password be reset (#589).
#
# Nothing else can see it before staging does. The providers are configured by the
# keycloak-setup Job, a bash script inside a Helm template; Apple is not even part
# of Keycloak, but an extension the Deployment fetches at start. A typo in either is
# a deploy that fails — or worse, a button that leads nowhere — the day the owner
# creates the Secrets. So this:
#
#   1. renders the chart with both providers forced on;
#   2. fetches the Apple extension from the URL the chart pins and checks its
#      SHA-256, exactly as the init container does;
#   3. starts the pinned Keycloak image with that jar, under the name and path the
#      Job talks to;
#   4. runs the rendered Job script — twice, since it runs on every deploy — with
#      dummy credentials;
#   5. reads back the realm and the sign-in page;
#   6. registers an account and waits for the verification mail, on a throwaway relay.
#
#   infra/keycloak/check-identity-providers.sh          # ports 18098 and 18097, or set PORT and MAIL_PORT
#
# Requires docker, helm, yq, openssl and curl. Run from anywhere.

set -euo pipefail

PORT="${PORT:-18098}"
MAIL_PORT="${MAIL_PORT:-18097}"
MAIL_IMAGE="axllent/mailpit:v1.35.1"
MAIL="librarius-mail-check-$$"
NETWORK="librarius-idp-check-$$"
KEYCLOAK="librarius-keycloak"          # the host name the rendered Job calls
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"

failures=0
check() { # check <description> <haystack> <expected-substring>
  if printf '%s' "$2" | grep -qF -- "$3"; then
    echo "  ok    $1"
  else
    echo "  FAIL  $1"
    echo "        expected to find: $3"
    echo "        got: $(printf '%s' "$2" | head -c 300)"
    failures=$((failures + 1))
  fi
}
refute() { # refute <description> <haystack> <unexpected-substring>
  if printf '%s' "$2" | grep -qF -- "$3"; then
    echo "  FAIL  $1"
    echo "        did not expect: $3"
    failures=$((failures + 1))
  else
    echo "  ok    $1"
  fi
}

cleanup() {
  docker rm -f "$KEYCLOAK-$$" "$MAIL" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# ── 1. Render ─────────────────────────────────────────────────────────────────
echo "Rendering the chart with both providers and the mail relay on"
helm template librarius "$REPO/infra/helm/librarius" \
  --set postgres.existingSecret=check --set keycloak.existingSecret=check >"$WORK/default.yaml"
# The setting, as the Job (`verifyEmail=`) or the realm file (`"verifyEmail"`) writes it: the
# login theme's messages, in the same rendered chart, hold a `verifyEmailMessage` of their own.
mail_settings=(-e 'verifyEmail[="]' -e smtpServer)
check "without a relay, the realm's mail settings are left alone" \
  "$(grep -c "${mail_settings[@]}" "$WORK/default.yaml" || true)" "0"
helm template librarius "$REPO/infra/helm/librarius" \
  --set postgres.existingSecret=check --set keycloak.existingSecret=check \
  --set keycloak.smtp.enabled=true \
  --set keycloak.identityProviders.google.enabled=true \
  --set keycloak.identityProviders.apple.enabled=true >"$WORK/rendered.yaml"
check "with one, they are written" \
  "$(grep -q "${mail_settings[@]}" "$WORK/rendered.yaml" && echo written)" "written"

yq -r 'select(.kind == "Job") | .spec.template.spec.containers[0].args[0]' \
  "$WORK/rendered.yaml" >"$WORK/setup.sh"
image="$(yq -r 'select(.kind == "Job") | .spec.template.spec.containers[0].image' "$WORK/rendered.yaml")"
init_env() {
  yq -r "select(.kind == \"Deployment\" and .metadata.name == \"librarius-keycloak\")
         | .spec.template.spec.initContainers[0].env[] | select(.name == \"$1\") | .value" \
    "$WORK/rendered.yaml"
}
jar_url="$(init_env URL)"
jar_sha="$(init_env SHA256)"
bash -n "$WORK/setup.sh"
echo "  ok    the Job script parses"

# ── 2. The Apple extension, as the init container fetches it ─────────────────
echo "Fetching $jar_url"
mkdir -p "$WORK/providers"
curl -fsSL --retry 3 -o "$WORK/providers/apple-identity-provider.jar" "$jar_url"
actual="$(sha256sum "$WORK/providers/apple-identity-provider.jar" | cut -d' ' -f1)"
if [ "$actual" != "$jar_sha" ]; then
  echo "  FAIL  the jar's SHA-256 is $actual, the chart pins $jar_sha"
  exit 1
fi
echo "  ok    its SHA-256 is the one the chart pins"
chmod -R a+rX "$WORK/providers"

# ── 3. Keycloak, where the Job expects it ─────────────────────────────────────
host_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

echo "Starting $image on :$PORT"
docker network create "$NETWORK" >/dev/null
# Keycloak refuses a relay that does not encrypt: this one has a certificate of its own, which
# Keycloak is told to trust.
mkdir -p "$WORK/tls"
MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=mail" \
  -addext "subjectAltName=DNS:mail" -keyout "$WORK/tls/mail.key" -out "$WORK/tls/mail.pem" 2>/dev/null
chmod -R a+rX "$WORK/tls"
MSYS_NO_PATHCONV=1 docker run -d --name "$MAIL" --network "$NETWORK" --network-alias mail \
  -p "$MAIL_PORT:8025" -v "$(host_path "$WORK/tls"):/tls:ro" \
  -e MP_SMTP_TLS_CERT=/tls/mail.pem -e MP_SMTP_TLS_KEY=/tls/mail.key \
  -e MP_SMTP_AUTH="check-user:check=pass" "$MAIL_IMAGE" >/dev/null
MSYS_NO_PATHCONV=1 docker run -d --name "$KEYCLOAK-$$" --network "$NETWORK" \
  --network-alias "$KEYCLOAK" -p "$PORT:8081" \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  -v "$(host_path "$REPO/infra/keycloak"):/opt/keycloak/data/import:ro" \
  -v "$(host_path "$WORK/providers"):/opt/keycloak/providers:ro" \
  -v "$(host_path "$WORK/tls/mail.pem"):/tls/mail.pem:ro" -e KC_TRUSTSTORE_PATHS=/tls/mail.pem \
  "$image" start-dev --import-realm --http-port 8081 --http-relative-path /auth >/dev/null

base="http://localhost:$PORT/auth"
for _ in $(seq 1 90); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$base/realms/librarius")" = "200" ] && break
  sleep 2
done
if [ "$(curl -s -o /dev/null -w '%{http_code}' "$base/realms/librarius")" != "200" ]; then
  echo "  FAIL  the realm never came up"
  docker logs "$KEYCLOAK-$$" | tail -40
  exit 1
fi

# ── 4. The Job, twice ─────────────────────────────────────────────────────────
# Dummy credentials: nothing here talks to Google or Apple. The key has the shape of
# a .p8 file, CRLF line breaks included, which the Job has to flatten. Its armour is
# assembled from two halves so that no key-shaped literal sits in the repository for
# gitleaks to stop on.
armour=" PRIVATE KEY-----"
fake_key="$(printf -- '-----BEGIN%s\r\nMIGTAgEA\r\nAwEHBHkw\r\n-----END%s' "$armour" "$armour")"
run_setup() {
  MSYS_NO_PATHCONV=1 docker run --rm --network "$NETWORK" --entrypoint /bin/bash \
    -e KC_ADMIN=admin -e KC_ADMIN_PASSWORD=admin -e API_ADMIN_SECRET=check-admin-secret \
    -e GOOGLE_CLIENT_ID=check.apps.googleusercontent.com -e GOOGLE_CLIENT_SECRET=check-google \
    -e APPLE_CLIENT_ID=fr.zelytra.pagivore.signin -e APPLE_TEAM_ID=ABCDE12345 \
    -e APPLE_KEY_ID=KEY1234567 \
    -e "APPLE_PRIVATE_KEY=$fake_key" \
    -e SMTP_HOST=mail -e SMTP_PORT=1025 -e SMTP_FROM=no-reply@pagivore.test \
    -e SMTP_USER=check-user -e "SMTP_PASSWORD=check=pass" \
    -v "$(host_path "$WORK/setup.sh"):/setup.sh:ro" "$image" /setup.sh
}
echo "Running the keycloak-setup Job"
first="$(run_setup 2>&1)" || { echo "$first"; echo "  FAIL  the Job failed"; exit 1; }
check "it creates the Google provider" "$first" "identity provider google created"
check "it creates the Apple provider"  "$first" "identity provider apple created"
second="$(run_setup 2>&1)" || { echo "$second"; echo "  FAIL  the Job failed on its second run"; exit 1; }
check "a second deploy updates them"   "$second" "identity provider apple updated"

# ── 5. Read it all back ───────────────────────────────────────────────────────
token="$(curl -sS -d grant_type=password -d client_id=admin-cli -d username=admin -d password=admin \
  "$base/realms/master/protocol/openid-connect/token" | yq -r '.access_token')"
api() { curl -sS -H "Authorization: Bearer $token" "$base/admin/realms/librarius/$1"; }

google="$(api identity-provider/instances/google)"
apple="$(api identity-provider/instances/apple)"
profile="$(api users/profile)"

echo "Reading the realm"
check "Google asks for the e-mail only"     "$(printf '%s' "$google" | yq -r '.config.defaultScope')" "openid email"
check "Apple asks for the e-mail only"      "$(printf '%s' "$apple" | yq -r '.config.defaultScope')" "email"
refute "Apple does not ask for the name"    "$(printf '%s' "$apple" | yq -r '.config.defaultScope')" "name"
check "Apple is the extension's provider"   "$(printf '%s' "$apple" | yq -r '.providerId')" "apple"
check "Apple carries the team and key ids"  "$(printf '%s' "$apple" | yq -r '.config.teamId + "/" + .config.keyId')" "ABCDE12345/KEY1234567"
check "Google trusts the verified e-mail"   "$(printf '%s' "$google" | yq -r '.trustEmail')" "true"
check "Apple trusts the verified e-mail"    "$(printf '%s' "$apple" | yq -r '.trustEmail')" "true"
check "the first name is optional"          "$(printf '%s' "$profile" | yq -r '.attributes[] | select(.name == "firstName") | has("required")')" "false"
check "the last name is optional"           "$(printf '%s' "$profile" | yq -r '.attributes[] | select(.name == "lastName") | has("required")')" "false"
# #865: a name typed at sign-up became the display name every member sees, without a word.
check "only an admin edits the first name"  "$(printf '%s' "$profile" | yq -r '.attributes[] | select(.name == "firstName") | .permissions.edit | join(",")')." "admin."
check "only an admin edits the last name"   "$(printf '%s' "$profile" | yq -r '.attributes[] | select(.name == "lastName") | .permissions.edit | join(",")')." "admin."
check "the e-mail stays required"           "$(printf '%s' "$profile" | yq -r '.attributes[] | select(.name == "email") | has("required")')" "true"

# The realm's security settings (#578, #579, #581, #584), applied by the same Job.
realm="$(curl -sS -H "Authorization: Bearer $token" "$base/admin/realms/librarius")"
web="$(api "clients?clientId=librarius-web" | yq -r '.[0]')"
echo "Reading the realm's security settings"
check "the web client refuses the password grant"  "$(printf '%s' "$web" | yq -r '.directAccessGrantsEnabled')" "false"
check "brute-force protection is on"               "$(printf '%s' "$realm" | yq -r '.bruteForceProtected')" "true"
check "an account locks after ten failures"        "$(printf '%s' "$realm" | yq -r '.failureFactor')" "10"
check "a password is ten characters at least"      "$(printf '%s' "$realm" | yq -r '.passwordPolicy')" "length(10)"
check "a password is not the username"             "$(printf '%s' "$realm" | yq -r '.passwordPolicy')" "notUsername"
check "a password is not the e-mail"               "$(printf '%s' "$realm" | yq -r '.passwordPolicy')" "notEmail"
check "a refresh token is used once"               "$(printf '%s' "$realm" | yq -r '.revokeRefreshToken')" "true"
check "sign-in events are kept"                    "$(printf '%s' "$realm" | yq -r '.eventsEnabled')" "true"
check "for thirty days"                            "$(printf '%s' "$realm" | yq -r '.eventsExpiration')" "2592000"
check "admin events are kept"                      "$(printf '%s' "$realm" | yq -r '.adminEventsEnabled')" "true"
check "an address is verified"                     "$(printf '%s' "$realm" | yq -r '.verifyEmail')" "true"
check "a forgotten password can be reset"          "$(printf '%s' "$realm" | yq -r '.resetPasswordAllowed')" "true"
check "mail leaves from the address given"         "$(printf '%s' "$realm" | yq -r '.smtpServer.from')" "no-reply@pagivore.test"
check "under the application's name"               "$(printf '%s' "$realm" | yq -r '.smtpServer.fromDisplayName')" "Pagivore"
check "over STARTTLS off port 465"                 "$(printf '%s' "$realm" | yq -r '.smtpServer.starttls + "/" + .smtpServer.ssl')" "true/false"

challenge="4Md_FO8pVFcpjDs3BIk-xjv1pQT3BzT0wTOgBsBgUGw"
query="client_id=librarius-web&response_type=code&scope=openid"
query="$query&redirect_uri=http%3A%2F%2Flocalhost%3A5173%2F"
query="$query&code_challenge_method=S256&code_challenge=$challenge"
login="$(curl -sS "$base/realms/librarius/protocol/openid-connect/auth?$query")"

echo "Reading the sign-in page"
check "it offers Google" "$login" 'id="social-google"'
check "it offers Apple"  "$login" 'id="social-apple"'
# The markup the theme dresses: Keycloak 26 changed it once, and both buttons silently went back
# to PatternFly's own square outline (#861).
check "their buttons are the ones the theme dresses" "$login" 'pf-v5-c-button pf-m-tertiary'
check "it offers to reset the password" "$login" "login-actions/reset-credentials"

# A member registers: the verification mail has to reach the relay, or nobody can sign up.
echo "Registering an account"
jar="$WORK/cookies"
form="$(curl -sS -c "$jar" "$base/realms/librarius/protocol/openid-connect/registrations?$query")"
check "the form asks for a username"      "$form" 'name="username"'
check "and an e-mail address"             "$form" 'name="email"'
refute "but for no first name"            "$form" 'name="firstName"'
refute "nor a last name"                  "$form" 'name="lastName"'
action="$(printf '%s' "$form" \
  | grep -o 'id="kc-register-form"[^>]*action="[^"]*"' | sed 's/.*action="//; s/"$//; s/&amp;/\&/g')"
registered="$(curl -sS -L -b "$jar" -c "$jar" "$action" \
  --data-urlencode username=mail-check --data-urlencode email=mail-check@example.org \
  --data-urlencode password=first-Secret-1 --data-urlencode password-confirm=first-Secret-1)"
check "it is asked to verify the address" "$registered" "mail-check@example.org"
mails=""
for _ in $(seq 1 15); do
  mails="$(curl -sS "http://localhost:$MAIL_PORT/api/v1/messages")"
  printf '%s' "$mails" | grep -q 'mail-check@example.org' && break
  sleep 1
done
check "the verification mail reaches it"  "$mails" "mail-check@example.org"
check "sent by the application"           "$mails" "no-reply@pagivore.test"

echo
if [ "$failures" -eq 0 ]; then
  echo "Identity providers and mail OK — set up by the chart's own Job."
else
  echo "$failures check(s) failed."
  exit 1
fi
